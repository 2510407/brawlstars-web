import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173',
  output: process.env.BRAWL_OUTPUT ?? 'test-results/lobby-feed-controller',
  timeout: 30000,
};
const report = {
  status: 'running',
  testMode: 'DEV Vite direct-controller mount; not the production app route',
  url: CONFIG.url,
  checks: [],
  errors: [],
  failedRequests: [],
  badResponses: [],
  expectedFailures: [],
  nativeAndroidComparison: 'not-applicable: controller contract test, no Android screen comparison',
  execution: 'not-run-by-authoring-agent',
};

await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let page;

function watchNetwork(target) {
  target.on('pageerror', error => report.errors.push(error.message));
  target.on('requestfailed', request => report.failedRequests.push({
    url: request.url(), error: request.failure()?.errorText ?? 'unknown request failure',
  }));
  target.on('response', response => {
    if (response.status() >= 400) report.badResponses.push({ status: response.status(), url: response.url() });
  });
}

try {
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(CONFIG.timeout);
  await page.goto(`${CONFIG.url.replace(/\/$/, '')}/src/ui/core/native.ts`);
  watchNetwork(page);

  await page.evaluate(async () => {
    const [{ NativeUI }, { NativeLobbyFeedView }] = await Promise.all([
      import('/src/ui/core/native.ts'), import('/src/ui/lobby/native-lobby-feeds.ts'),
    ]);
    const scenes = await NativeUI.load('lobby_routes');
    const textResponse = await fetch('/assets/native/texts.json');
    if (!textResponse.ok) throw new Error(`Native localization returned HTTP ${textResponse.status}`);
    const texts = await textResponse.json();
    const host = document.createElement('div');
    host.id = 'controller-test-host';
    host.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;overflow:hidden;background:#111;z-index:2147483000';
    document.body.replaceChildren(host);

    const categoryEvents = [];
    const closeEvents = [];
    const tabs = [
      { category: 'community', label: 'COMMUNITY fixture label' },
      { category: 'esports', label: 'ESPORTS fixture label' },
      { category: 'news', label: 'NEWS fixture label' },
    ];
    const assets = {
      scenes,
      texts,
      backdrop: () => '<div data-fixture-backdrop style="position:absolute;inset:0;background:#19202b">Backdrop fixture</div>',
      esportsHeader: () => '<div data-fixture-esports-header style="position:absolute;top:0;right:0;color:white">ESPORTS header fixture</div>',
    };
    const view = new NativeLobbyFeedView(host, {
      route: 'news', assets, tabs, category: 'community', feed: { status: 'absent' },
      onCategory: category => categoryEvents.push(category),
      close: () => closeEvents.push('close'),
    });
    window.__lobbyControllerFixture = { view, host, tabs, categoryEvents, closeEvents, assets };
  });

  const host = page.locator('#controller-test-host');
  assert.equal(await host.evaluate(node => node.getBoundingClientRect().width), 1280, 'host fills viewport width');
  assert.equal(await host.evaluate(node => node.getBoundingClientRect().height), 720, 'host fills viewport height');
  assert.equal(await host.locator('[data-fixture-backdrop]').count(), 1);
  assert.equal(await host.locator('[data-feed-route="news"]').getAttribute('data-feed-state'), 'absent');
  assert.equal(await host.locator('[role="alert"]').count(), 0, 'absent data is not rendered as an error');
  assert.equal(await host.locator('[data-feed-content]').count(), 0, 'absent data adds no synthetic or native articles');

  const tabPaths = [
    ['popup_news_tabs/tab', 'COMMUNITY fixture label'],
    ['popup_news_tabs/tab_2', 'ESPORTS fixture label'],
    ['popup_news_tabs/tab_3', 'NEWS fixture label'],
  ];
  for (const [path, label] of tabPaths) {
    const tab = host.locator(`[data-native-path="${path}"]`);
    assert.equal(await tab.count(), 1, `${path} uses its reviewed source slot`);
    assert.equal((await tab.locator('text').textContent())?.trim(), label);
  }
  for (const path of ['popup_news_tabs/notification_tab_1', 'popup_news_tabs/notification_tab_2', 'popup_news_tabs/notification_tab_3']) {
    assert.equal(await host.locator(`[data-native-path="${path}"]`).count(), 0, `${path} notification is not invented`);
  }
  assert.equal(await host.locator('[data-native-path="popup_news_tabs/button_close"][data-action="feed:close"]').count(), 1);
  assert.equal(await host.locator('[data-native-path="popup_news_tabs/back_button"][data-action="feed:close"]').count(), 1);
  report.checks.push('Real lobby_routes graph mounts in a full-viewport host with explicit community/esports/news slots; absent feed shows no error or articles and no invented notifications');

  const originalCommunity = await host.locator('[data-native-path="popup_news_tabs/tab"]').innerHTML();
  const originalEsports = await host.locator('[data-native-path="popup_news_tabs/tab_2"]').innerHTML();
  assert.equal(await host.locator('[data-native-path="popup_news_tabs/tab/@0"]').count(), 1, 'source active frame contains child slot 0');
  assert.equal(await host.locator('[data-native-path="popup_news_tabs/tab_2/@2"]').count(), 1, 'source inactive frame contains child slot 2');
  await host.locator('[data-native-path="popup_news_tabs/tab_2"]').click();
  assert.deepEqual(await page.evaluate(() => window.__lobbyControllerFixture.categoryEvents), ['esports']);
  assert.notEqual(await host.locator('[data-native-path="popup_news_tabs/tab"]').innerHTML(), originalCommunity, 'old active slot changes to inactive frame');
  assert.notEqual(await host.locator('[data-native-path="popup_news_tabs/tab_2"]').innerHTML(), originalEsports, 'new active slot changes from inactive frame');
  assert.equal(await host.locator('[data-native-path="popup_news_tabs/tab/@2"]').count(), 1);
  assert.equal(await host.locator('[data-native-path="popup_news_tabs/tab_2/@0"]').count(), 1);
  assert.equal(await host.locator('[data-feed-route="news"]').getAttribute('data-feed-state'), 'absent');
  await host.locator('[data-native-path="popup_news_tabs/tab_3"]').click();
  assert.deepEqual(await page.evaluate(() => window.__lobbyControllerFixture.categoryEvents), ['esports', 'news']);
  assert.equal(await host.locator('[data-feed-content]').count(), 0);
  report.checks.push('Tab clicks follow the configured slot order, change native active/inactive artwork, and emit only the selected category');

  await page.evaluate(() => window.__lobbyControllerFixture.view.update({
    status: 'content', render: () => `<main data-fixture-content="scroll-preservation" style="width:1600px;font:20px sans-serif;color:white;background:#273247;padding:12px">${Array.from({ length: 48 }, (_, i) => `<p style="height:64px;margin:8px 0;border-bottom:1px solid white">Synthetic fixture row ${i + 1}</p>`).join('')}</main>`,
  }));
  const content = host.locator('[data-feed-content]');
  assert.equal(await content.locator('[data-fixture-content="scroll-preservation"]').count(), 1);
  const scrollSize = await content.evaluate(node => ({ client: node.clientHeight, scroll: node.scrollHeight }));
  assert.ok(scrollSize.scroll > scrollSize.client, `synthetic fixture content must overflow: ${JSON.stringify(scrollSize)}`);
  await content.evaluate(node => { node.scrollTop = 420; node.scrollLeft = 7; });
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.evaluate(() => window.__lobbyControllerFixture.view.resize());
  assert.equal(await host.evaluate(node => node.getBoundingClientRect().width), 1024, 'resized host tracks the new viewport');
  assert.deepEqual(await content.evaluate(node => ({ top: node.scrollTop, left: node.scrollLeft })), { top: 420, left: 7 }, 'resize keeps both scroll offsets');
  await page.evaluate(() => window.__lobbyControllerFixture.view.update({ status: 'content', render: () => `<main data-fixture-content="updated-same-category" style="width:1600px;height:4000px;color:white">Updated synthetic fixture</main>` }));
  assert.equal(await host.locator('[data-fixture-content="updated-same-category"]').count(), 1);
  assert.deepEqual(await content.evaluate(node => ({ top: node.scrollTop, left: node.scrollLeft })), { top: 420, left: 7 }, 'same-category update keeps both scroll offsets');
  report.checks.push('Long synthetic fixture content remains scrollable and preserves top/left offsets through resize and same-category update');

  await page.locator('[data-native-path="popup_news_tabs/tab"]').click();
  assert.equal(await host.locator('[data-feed-route="news"]').getAttribute('data-feed-state'), 'absent', 'changing category drops old feed snapshot');
  assert.equal(await host.locator('[data-feed-content]').count(), 0, 'old category HTML is discarded');
  assert.equal(await host.locator('[data-fixture-content]').count(), 0);
  report.checks.push('Category change discards the previous category snapshot and content DOM');

  await page.evaluate(() => window.__lobbyControllerFixture.view.update({ status: 'error' }));
  assert.equal(await host.locator('[data-feed-route="news"]').getAttribute('data-feed-state'), 'error');
  assert.equal(await host.locator('[role="alert"] h2').textContent(), 'Opening content failed', 'error uses real localized source copy');
  assert.ok((await host.locator('[role="alert"] p').textContent())?.trim(), 'localized error description is present');
  await page.evaluate(() => window.__lobbyControllerFixture.view.update({ status: 'loading' }));
  assert.equal(await host.locator('[data-feed-route="news"]').getAttribute('aria-busy'), 'true');
  assert.equal(await host.locator('[role="alert"]').count(), 0);
  report.checks.push('Only explicit error state shows localized failure copy; loading sets aria-busy and absent remains clear');

  await page.evaluate(() => window.__lobbyControllerFixture.view.update({ status: 'absent' }));
  await host.locator('[data-native-path="popup_news_tabs/button_close"]').click();
  assert.deepEqual(await page.evaluate(() => window.__lobbyControllerFixture.closeEvents), ['close'], 'close click invokes its callback exactly once');
  await page.evaluate(() => {
    const fixture = window.__lobbyControllerFixture;
    fixture.view.dispose();
    fixture.disposedHTML = fixture.host.innerHTML;
    fixture.view.update({ status: 'content', render: () => '<b>late update fixture</b>' });
  });
  assert.equal(await host.evaluate(node => node.innerHTML), await page.evaluate(() => window.__lobbyControllerFixture.disposedHTML), 'update after dispose leaves DOM untouched');
  assert.equal(await host.locator('text=late update fixture').count(), 0);
  report.checks.push('Close callback fires once, and update after dispose cannot replace the rendered DOM');

  assert.deepEqual(report.errors, [], 'no uncaught browser errors');
  assert.deepEqual(report.failedRequests, [], 'no failed network requests');
  assert.deepEqual(report.badResponses, [], 'no HTTP error responses');
  report.status = 'passed';
  report.execution = 'executed-by-parent';
} catch (error) {
  report.status = 'failed';
  report.error = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  report.networkErrorCount = report.failedRequests.length + report.badResponses.length;
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close();
  console.log(JSON.stringify(report));
}
