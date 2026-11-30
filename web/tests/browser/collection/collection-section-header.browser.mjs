import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/collection-section-header-20261129';
const expectedBundleSha = process.env.BRAWL_EXPECTED_BUNDLE_SHA;
const sourceSnapshotPath = process.env.BRAWL_SOURCE_SNAPSHOT;
const sourceSnapshotRoot = process.env.BRAWL_SOURCE_SNAPSHOT_ROOT;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const runnerPath = fileURLToPath(import.meta.url);
const report = {
  status: 'running', url, expectedBundleSha256: expectedBundleSha ?? null,
  viewport: { width: 1600, height: 900 }, errors: [], consoleErrors: [], failedResponses: [],
  bundle: null, sourceSnapshot: null, checks: {},
};
await mkdir(output, { recursive: true });
report.runner = { path: path.relative(process.cwd(), runnerPath).replaceAll('\\', '/'), sha256: sha256(await readFile(runnerPath)) };

async function pinBundle() {
  if (!expectedBundleSha) return null;
  assert.match(expectedBundleSha, /^[a-f0-9]{64}$/);
  const response = await fetch(url);
  assert.ok(response.ok, `Compiled root returned HTTP ${response.status}`);
  const html = await response.text();
  const entries = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+\.js(?:\?[^"]*)?)"/g)].map(match => match[1]);
  assert.equal(entries.length, 1, `Expected one compiled JS entry, found ${entries.length}`);
  const entryUrl = new globalThis.URL(entries[0], url).href;
  const entryResponse = await fetch(entryUrl);
  assert.ok(entryResponse.ok, `Compiled entry returned HTTP ${entryResponse.status}`);
  const digest = sha256(Buffer.from(await entryResponse.arrayBuffer()));
  assert.equal(digest, expectedBundleSha, 'Served compiled entry does not match the requested release pin');
  return { entryUrl, sha256: digest };
}

async function snapshotSources() {
  if (!sourceSnapshotPath) return null;
  assert.ok(sourceSnapshotRoot, 'BRAWL_SOURCE_SNAPSHOT_ROOT is required with BRAWL_SOURCE_SNAPSHOT');
  const raw = await readFile(sourceSnapshotPath);
  const snapshot = JSON.parse(raw.toString('utf8'));
  assert.ok(snapshot.sourceHashes && typeof snapshot.sourceHashes === 'object', 'Source snapshot has no sourceHashes map');
  const entries = Object.entries(snapshot.sourceHashes);
  for (const [relativePath, expected] of entries) {
    const actual = sha256(await readFile(path.join(sourceSnapshotRoot, relativePath)));
    assert.equal(actual, expected, `Source snapshot mismatch: ${relativePath}`);
  }
  return {
    path: path.resolve(sourceSnapshotPath), sha256: sha256(raw),
    baselineReceipt: snapshot.baselineReceipt ?? null,
    baselineReceiptSha256: snapshot.baselineReceiptSha256 ?? null,
    sourceFileCount: entries.length, allSourceHashesVerified: true,
  };
}

report.bundle = await pinBundle();
report.sourceSnapshot = await snapshotSources();

const browser = await chromium.launch({ headless: true });
let page;
try {
  const context = await browser.newContext({ viewport: report.viewport, deviceScaleFactor: 1 });
  context.setDefaultTimeout(20000);
  await context.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({
    version: 1, name: 'Collection Header Check', selected: 'shelly', mode: 'GemGrab', arena: '',
    difficulty: 'Normal', trophies: { shelly: 23 }, wins: 4, played: 6, sound: false, music: false,
    volume: .35, history: [],
  })));
  page = await context.newPage();
  page.on('pageerror', error => report.errors.push(String(error)));
  page.on('console', message => {
    if (message.type() === 'error') report.consoleErrors.push({ text: message.text(), location: message.location() });
  });
  page.on('response', response => {
    if (response.status() >= 400 && !response.url().endsWith('/favicon.ico')) report.failedResponses.push({ status: response.status(), url: response.url() });
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.native-home');
  await page.locator('.native-home [data-action="brawlers"]').click();
  await page.waitForSelector('.native-collection');
  const header = page.locator('.native-collection-section-header');
  await header.waitFor({ state: 'visible' });
  const state = await page.evaluate(() => {
    const header = document.querySelector('.native-collection-section-header');
    const area = document.querySelector('.native-collection-scroll');
    const content = document.querySelector('.native-collection-content');
    const grid = document.querySelector('.native-collection-grid');
    const title = header?.querySelector('svg')?.textContent ?? '';
    const path = [...(header?.querySelectorAll('[data-native-path]') ?? [])].map(node => node.dataset.nativePath);
    const box = (node) => {
      const r = node.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    const sourceNode = (selector) => {
      const node = header?.querySelector(selector);
      if (!node) return null;
      const r = node.getBoundingClientRect();
      const b = typeof node.getBBox === 'function' ? node.getBBox() : null;
      return {
        tag: node.tagName,
        viewportBox: { x: r.x, y: r.y, width: r.width, height: r.height },
        localBox: b && { x: b.x, y: b.y, width: b.width, height: b.height },
        transform: node.getAttribute('transform'),
        fontFamily: node.getAttribute('font-family'),
        fontSize: node.getAttribute('font-size'),
        fill: node.getAttribute('fill'),
      };
    };
    return {
      sectionX: header?.dataset.nativeSectionX,
      title,
      nativePaths: path,
      oldGenericTitlePresent: !!document.querySelector('[data-native-path="screen_header/header_brawlers/title_brawlers_txt"]'),
      headerBox: box(header),
      svgBox: box(header.querySelector('svg')),
      sourceRoot: sourceNode('[data-native-path="separator_brawlers_class"]'),
      sourceText: sourceNode('[data-native-path="separator_brawlers_class/txt"]'),
      contentBox: box(content),
      firstCardBox: box(grid.firstElementChild),
      scroll: { clientWidth: area.clientWidth, scrollWidth: area.scrollWidth, scrollLeft: area.scrollLeft },
      scale: Number(document.querySelector('.native-collection').style.getPropertyValue('--ui-scale')),
      titleFont: (() => {
        const text = header?.querySelector('[data-native-path="separator_brawlers_class/txt"] text');
        return text ? { fontFamily: text.getAttribute('font-family'), fontSize: text.getAttribute('font-size'), fill: text.getAttribute('fill') } : null;
      })(),
    };
  });
  report.checks.initial = state;
  assert.equal(state.sectionX, '0');
  assert.match(state.title, /BRAWLERS/);
  assert.match(state.title, /111\/111/);
  assert.equal(state.oldGenericTitlePresent, false);
  assert.ok(state.nativePaths.includes('separator_brawlers_class/txt'));
  assert.ok(state.scroll.scrollWidth > state.scroll.clientWidth, 'collection content scrolls horizontally');
  assert.ok(Math.abs(state.headerBox.x) < 1, 'section header begins at the zero-inset scroll origin');
  assert.ok(Math.abs(state.firstCardBox.x - 60 * state.scale) < 2, 'first tile retains source tile padding independently');
  await page.screenshot({ path: `${output}/collection-header.png`, fullPage: false });

  const sorting = page.locator('.native-collection [data-action="sort-brawlers"]');
  const initialOrder = await page.locator('.source-collection').evaluateAll(cards => cards.slice(0, 5).map(card => card.dataset.value));
  await sorting.click();
  const sortOverlay = page.locator('.collection-sort-overlay');
  await sortOverlay.waitFor({ state: 'visible' });
  await sortOverlay.locator('[data-action="collection-sort-choice"][data-value="3"]').click();
  await sortOverlay.waitFor({ state: 'detached' });
  const sortedState = await page.evaluate(() => {
    const header = document.querySelector('.native-collection-section-header');
    const sorting = document.querySelector('.native-collection [data-action="sort-brawlers"]');
    const rect = header.getBoundingClientRect();
    return {
      title: header.querySelector('svg')?.textContent ?? '',
      headerBox: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      sortLabel: sorting?.textContent?.replace(/\s+/g, ' ').trim(),
      topIds: [...document.querySelectorAll('.source-collection')].slice(0, 5).map(card => card.dataset.value),
    };
  });
  report.checks.sort = { initialOrder, afterLeastTrophies: sortedState };
  assert.deepEqual(initialOrder, ['shelly', 'nita', 'colt', 'bull', 'brock']);
  assert.deepEqual(sortedState.topIds, ['nita', 'colt', 'bull', 'brock', 'elprimo']);
  assert.equal(sortedState.sortLabel, 'Least Trophies');
  assert.equal(sortedState.title.replace(/\s+/g, ''), state.title.replace(/\s+/g, ''), 'sorting leaves the section label intact');
  assert.equal(sortedState.headerBox.x, state.headerBox.x, 'sorting leaves the header anchor intact');
  await page.screenshot({ path: `${output}/collection-header-after-sort.png`, fullPage: false });

  const beforeX = state.headerBox.x;
  await page.locator('.native-collection-scroll').evaluate(node => { node.scrollLeft = 300; });
  await page.waitForFunction(() => document.querySelector('.native-collection-scroll').scrollLeft === 300);
  const after = await page.evaluate(() => {
    const header = document.querySelector('.native-collection-section-header').getBoundingClientRect();
    const card = document.querySelector('.source-collection').getBoundingClientRect();
    return { scrollLeft: document.querySelector('.native-collection-scroll').scrollLeft, headerX: header.x, firstCardX: card.x };
  });
  report.checks.horizontalScroll = { scrollLeft: after.scrollLeft, headerXBefore: beforeX, headerXAfter: after.headerX, firstCardXBefore: state.firstCardBox.x, firstCardXAfter: after.firstCardX };
  assert.equal(after.scrollLeft, 300);
  assert.ok(Math.abs(after.headerX - (sortedState.headerBox.x - 300)) < 2, 'source header scrolls with its owned section');
  assert.ok(Math.abs(after.firstCardX - (sortedState.headerBox.x + (state.firstCardBox.x - state.headerBox.x) - 300)) < 2, 'first card scrolls by the same amount');
  await page.screenshot({ path: `${output}/collection-header-after-scroll.png`, fullPage: false });

  const search = page.locator('#brawler-search');
  await search.fill('shelly');
  await page.waitForFunction(() => document.querySelector('.native-collection-section-header')?.dataset.sectionVisibleCount === '1');
  const oneVisible = await page.evaluate(() => {
    const area = document.querySelector('.native-collection-scroll');
    const header = document.querySelector('.native-collection-section-header');
    const svg = header.querySelector('svg.native-scene');
    return {
      visibleCards: [...area.querySelectorAll('.source-collection')].filter(card => !card.hidden).length,
      label: svg.textContent,
      headerWidth: header.getBoundingClientRect().width,
      scroll: { clientWidth: area.clientWidth, scrollWidth: area.scrollWidth, scrollLeft: area.scrollLeft },
      sectionVisibleCount: Number(header.dataset.sectionVisibleCount),
      sectionBackgroundWidth: Number(header.dataset.sectionBackgroundWidth),
      viewBox: svg.getAttribute('viewBox'),
      backgroundDisplay: header.querySelector('[data-native-path="separator_brawlers_class/bg"]').style.display,
    };
  });
  report.checks.searchOne = oneVisible;
  assert.equal(oneVisible.visibleCards, 1);
  assert.equal(oneVisible.sectionVisibleCount, 1);
  assert.equal(oneVisible.sectionBackgroundWidth, 234);
  assert.equal(oneVisible.label.replace(/\s+/g, ''), 'BRAWLERS111/111');
  assert.equal(oneVisible.viewBox, '0 0 1024 94');
  assert.equal(oneVisible.backgroundDisplay, '');
  assert.ok(oneVisible.scroll.scrollWidth <= oneVisible.scroll.clientWidth + 1, 'one search result adds no blank horizontal scroll');
  assert.ok(oneVisible.scroll.scrollLeft <= Math.max(0, oneVisible.scroll.scrollWidth - oneVisible.scroll.clientWidth) + 1, 'search clamps the old 300px scroll position');
  await page.screenshot({ path: `${output}/collection-header-search-one.png`, fullPage: false });

  await search.fill('no-such-brawler-7f42');
  await page.waitForFunction(() => document.querySelector('.native-collection-section-header')?.dataset.sectionVisibleCount === '0');
  const noVisible = await page.evaluate(() => {
    const area = document.querySelector('.native-collection-scroll');
    const header = document.querySelector('.native-collection-section-header');
    const svg = header.querySelector('svg.native-scene');
    return {
      visibleCards: [...area.querySelectorAll('.source-collection')].filter(card => !card.hidden).length,
      label: svg.textContent,
      scroll: { clientWidth: area.clientWidth, scrollWidth: area.scrollWidth, scrollLeft: area.scrollLeft },
      sectionVisibleCount: Number(header.dataset.sectionVisibleCount),
      sectionBackgroundWidth: Number(header.dataset.sectionBackgroundWidth),
      viewBox: svg.getAttribute('viewBox'),
      backgroundDisplay: header.querySelector('[data-native-path="separator_brawlers_class/bg"]').style.display,
      emptyMessageVisible: !document.querySelector('.collection-empty').hidden,
    };
  });
  report.checks.searchZero = noVisible;
  assert.equal(noVisible.visibleCards, 0);
  assert.equal(noVisible.sectionVisibleCount, 0);
  assert.equal(noVisible.sectionBackgroundWidth, 0);
  assert.equal(noVisible.label.replace(/\s+/g, ''), 'BRAWLERS111/111');
  assert.equal(noVisible.viewBox, '0 0 1024 94');
  assert.equal(noVisible.backgroundDisplay, 'none');
  assert.equal(noVisible.emptyMessageVisible, true);
  assert.ok(noVisible.scroll.scrollWidth <= noVisible.scroll.clientWidth + 1, 'zero results add no blank horizontal scroll');
  assert.ok(noVisible.scroll.scrollLeft <= Math.max(0, noVisible.scroll.scrollWidth - noVisible.scroll.clientWidth) + 1, 'zero-result scroll is clamped');
  await page.screenshot({ path: `${output}/collection-header-search-zero.png`, fullPage: false });
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.consoleErrors, []);
  assert.deepEqual(report.failedResponses, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = String(error?.stack ?? error);
  await page?.screenshot({ path: `${output}/failure.png`, fullPage: false }).catch(() => {});
  const diagnostics = await page?.evaluate(() => ({
    bodyText: document.body.innerText,
    route: window.__brawl?.screen,
    headerHtml: document.querySelector('.native-collection-section-header')?.outerHTML,
  })).catch(() => null);
  report.diagnostics = diagnostics;
  throw error;
} finally {
  await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close();
}
