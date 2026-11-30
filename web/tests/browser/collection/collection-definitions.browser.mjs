import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const WEB_DIR = resolve(fileURLToPath(new URL("../../", import.meta.url)), '..');
const OUTPUT = resolve(WEB_DIR, 'test-results/collection-definitions');
const SOURCE_UI = resolve(WEB_DIR, 'public/assets/native/ui.json');
const SOURCE_COLLECTION_UI = resolve(WEB_DIR, 'public/assets/native/current_collection/ui.json');
const APP_URL = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const SOURCE_UI_SHA256 = 'fc6d339d0e7fc9946b0adb40f735c3b1586f21728dfc0ea33076a320e1acfd94';
const SOURCE_COLLECTION_UI_SHA256 = 'cef3588a1e73c9802157e6d445050f72c6cd2ebae2e45667babcc4701500ae04';
const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 720 },
  { name: 'mobile', width: 844, height: 390 },
];
const sourceUiBytes = await readFile(SOURCE_UI);
assert.equal(createHash('sha256').update(sourceUiBytes).digest('hex'), SOURCE_UI_SHA256);
const sourceUi = JSON.parse(sourceUiBytes.toString('utf8'));
const sourceCollectionBytes = await readFile(SOURCE_COLLECTION_UI);
assert.equal(createHash('sha256').update(sourceCollectionBytes).digest('hex'), SOURCE_COLLECTION_UI_SHA256);
const sourceCollectionUi = JSON.parse(sourceCollectionBytes.toString('utf8'));
function sourceTextField(ui, path) {
  const [root, ...segments] = path.split('/');
  let id = ui.exports[root];
  assert.ok(Number.isInteger(id), `Native source export ${root} is missing`);
  for (const name of segments) {
    const clip = ui.clips[String(id)];
    assert.ok(clip, `Native source path ${path} stopped at clip ${id}`);
    const slot = clip.names.findIndex(candidate => candidate === name);
    assert.ok(slot >= 0, `Native source path ${path} has no child ${name}`);
    id = clip.children[slot];
  }
  const field = ui.texts[String(id)];
  assert.ok(field, `Native source path ${path} does not resolve to a TextField`);
  return { id, field };
}

async function auditRenderedTextSources(page, viewport) {
  const rendered = await page.locator('.native-collection svg text').evaluateAll(nodes => nodes.map(element => ({
    path: element.closest('[data-native-path]')?.getAttribute('data-native-path') ?? null,
    text: element.textContent,
    stroke: element.getAttribute('stroke'),
    computedStroke: getComputedStyle(element).stroke,
    strokeOpacity: getComputedStyle(element).strokeOpacity,
    strokeWidth: getComputedStyle(element).strokeWidth,
  })));
  const qualified = [];
  for (const mark of rendered) {
    assert.ok(mark.path, `${viewport.name}: rendered SVG text has no native source path`);
    const root = mark.path.split('/')[0];
    const graph = root === 'screen_header' ? sourceUi
      : Object.hasOwn(sourceCollectionUi.exports, root) ? sourceCollectionUi : null;
    assert.ok(graph, `${viewport.name}: rendered text path is outside the verified UI/collection graphs: ${mark.path}`);
    const { id, field } = sourceTextField(graph, mark.path);
    const applies = field.font_name === 'Lilita One' && (field.styles & 2) !== 0 && field.outline_color === 0;
    const outline = applies ? 0xff000000 : field.outline_color;
    const expectedStroke = `rgba(${outline >>> 16 & 255},${outline >>> 8 & 255},${outline & 255},${(outline >>> 24) / 255})`;
    assert.equal(mark.stroke?.replace(/\s/g, ''), expectedStroke, `${viewport.name}: ${mark.path} source outline changed`);
    if (!applies) continue;
    assert.match(mark.stroke ?? '', /^rgba\(0,\s*0,\s*0,\s*1\)$/i,
      `${viewport.name}: source-qualified ${mark.path} lacks opaque black markup stroke`);
    assert.match(mark.computedStroke, /^rgb\(0,\s*0,\s*0\)$/i);
    assert.equal(Number(mark.strokeOpacity), 1);
    assert.ok(Number.parseFloat(mark.strokeWidth) > 0);
    qualified.push({ path: mark.path, id, text: mark.text, font_name: field.font_name,
      styles: field.styles, has_outline_bit: true, outline_color: field.outline_color,
      markupStroke: mark.stroke, computedStroke: mark.computedStroke,
      strokeOpacity: mark.strokeOpacity, strokeWidth: Number.parseFloat(mark.strokeWidth) });
  }
  assert.ok(rendered.length > 0, `${viewport.name}: collection contains no rendered source text`);
  return { renderedTextNodeCount: rendered.length, sourceQualifiedTextNodes: qualified.length,
    uniqueSourceQualifiedFields: [...new Map(qualified.map(field => [field.path, field])).values()] };
}

async function measureHeaderControl(page, viewport, action, expectedPath) {
  const locator = page.locator(`.native-collection [data-action="${action}"]`);
  assert.equal(await locator.count(), 1, `${viewport.name}: expected one ${action} source control`);
  const control = await locator.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { tag: element.localName, path: element.getAttribute('data-native-path'), role: element.getAttribute('role'),
      bounds: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
  });
  assert.equal(control.tag, 'g', `${viewport.name}: ${action} is not the source SVG group`);
  assert.equal(control.path, expectedPath, `${viewport.name}: ${action} source path changed`);
  assert.equal(control.role, 'button', `${viewport.name}: ${action} lost button semantics`);
  const raw = control.bounds;
  const left = Math.max(0, raw.x), top = Math.max(0, raw.y);
  const right = Math.min(viewport.width, raw.x + raw.width), bottom = Math.min(viewport.height, raw.y + raw.height);
  const visibleBounds = { x: left, y: top, width: right - left, height: bottom - top };
  assert.ok(visibleBounds.width > 0 && visibleBounds.height > 0, `${viewport.name}: ${action} has no visible area`);
  const reachable = await locator.evaluate(element => {
    const box = element.getBoundingClientRect();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const hit = document.elementFromPoint(x, y);
    return !!hit && (hit === element || element.contains(hit));
  });
  assert.equal(reachable, true, `${viewport.name}: ${action} cannot receive pointer input at its center`);
  return { action, sourcePath: control.path, bounds: visibleBounds, sourceBounds: control.bounds };
}

const report = {
  status: 'running', appUrl: APP_URL, runtimeBundle: null, cases: [], errors: [],
  scope: 'Current shared SVG definitions, native text styles, virtualization, focus, sorting, resize, and route cleanup. Screenshots are review artifacts; no historical pixel-equivalence claim.',
};
async function readBundle(page) {
  const scriptPath = await page.locator('script[src]').evaluateAll(nodes => nodes.map(node => node.getAttribute('src')))
    .then(paths => paths.find(path => /\/assets\/index-[^/]+\.js(?:$|\?)/.test(path ?? '')));
  assert.ok(scriptPath, 'Could not identify the served compiled bundle');
  const response = await fetch(new globalThis.URL(scriptPath, APP_URL));
  assert.ok(response.ok, `Bundle request returned ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { url: new globalThis.URL(scriptPath, APP_URL).pathname, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
}

async function auditCollection(page) {
  return page.evaluate(() => {
    const collection = document.querySelector('.native-collection');
    if (!collection) throw new Error('Native collection dialog is missing');
    const cards = [...collection.querySelectorAll('.source-collection')];
    const poolNodes = [...collection.querySelectorAll('svg[data-native-definition-pool]')];
    const pool = poolNodes[0] ?? null;
    const duplicateIds = (() => {
      const counts = new Map();
      for (const node of document.querySelectorAll('[id]')) counts.set(node.id, (counts.get(node.id) ?? 0) + 1);
      return [...counts.entries()].filter(([, count]) => count > 1).map(([id, count]) => ({ id, count }));
    })();
    const unresolvedReferences = [];
    let fragmentReferenceCount = 0;
    for (const svg of collection.querySelectorAll('svg')) {
      for (const node of [svg, ...svg.querySelectorAll('*')]) {
        for (const attribute of node.attributes) {
          const references = [];
          if (/^(?:xlink:)?href$/i.test(attribute.name) && attribute.value.startsWith('#')) {
            references.push(attribute.value.slice(1));
          }
          for (const match of attribute.value.matchAll(/url\(\s*(['"]?)#([^)'"\s]+)\1\s*\)/g)) references.push(match[2]);
          for (const id of references) {
            fragmentReferenceCount++;
            if (!document.getElementById(id)) unresolvedReferences.push(id);
          }
        }
      }
    }
    const scroll = collection.querySelector('.native-collection-scroll');
    const hydrated = cards.filter(card => card.dataset.cardHydrated === 'true');
    const poolIds = pool ? [...pool.querySelectorAll('defs [id]')].map(node => node.id) : [];
    return {
      dialogOpen: collection.matches(':modal'),
      cards: cards.length,
      names: cards.map(card => card.getAttribute('aria-label')),
      uniqueNames: new Set(cards.map(card => card.getAttribute('aria-label'))).size,
      hydratedCards: hydrated.length,
      hydratedNames: hydrated.map(card => card.getAttribute('aria-label')),
      lastCardHydrated: cards.at(-1)?.dataset.cardHydrated === 'true',
      svgCount: collection.querySelectorAll('svg').length,
      poolCount: poolNodes.length,
      poolPrefix: pool?.getAttribute('data-native-definition-pool') ?? null,
      poolWidth: pool?.getAttribute('width') ?? null,
      poolHeight: pool?.getAttribute('height') ?? null,
      poolAriaHidden: pool?.getAttribute('aria-hidden') ?? null,
      poolDefinitionCount: pool?.querySelectorAll('defs > g, defs > filter').length ?? 0,
      poolDefinitionIds: poolIds.length,
      poolDefinitionIdSamples: poolIds.sort().slice(0, 4),
      fragmentReferenceCount,
      unresolvedReferences,
      duplicateIds,
      scroll: scroll ? {
        left: scroll.scrollLeft,
        max: scroll.scrollWidth - scroll.clientWidth,
        width: scroll.scrollWidth,
        clientWidth: scroll.clientWidth,
      } : null,
    };
  });
}

function assertHealthy(state, label) {
  assert.equal(state.dialogOpen, true, `${label}: collection dialog is not open`);
  assert.equal(state.cards, 111, `${label}: semantic collection button count`);
  assert.equal(state.uniqueNames, 111, `${label}: collection accessible names are unique`);
  assert.equal(state.poolCount, 1, `${label}: expected exactly one attached definition pool`);
  assert.ok(state.poolPrefix, `${label}: definition pool prefix is absent`);
  assert.equal(state.poolWidth, '0', `${label}: pool SVG width`);
  assert.equal(state.poolHeight, '0', `${label}: pool SVG height`);
  assert.equal(state.poolAriaHidden, 'true', `${label}: pool accessibility state`);
  assert.ok(state.poolDefinitionCount > 0, `${label}: collection pool has no shared definitions`);
  assert.equal(state.unresolvedReferences.length, 0, `${label}: unresolved SVG fragments ${state.unresolvedReferences.slice(0, 3)}`);
  assert.deepEqual(state.duplicateIds, [], `${label}: duplicate document IDs`);
}

async function startHydrationMutationProbe(page) {
  return page.evaluateHandle(() => {
    const collection = document.querySelector('.native-collection');
    const pool = collection?.querySelector('svg[data-native-definition-pool]');
    if (!collection || !pool) throw new Error('Cannot monitor collection without its definition pool');
    const prefix = pool.getAttribute('data-native-definition-pool');
    const knownPoolIds = new Set([...pool.querySelectorAll('defs [id]')].map(node => node.id));
    const events = [];
    const asElements = nodes => [...nodes].filter(node => node.nodeType === 1);
    const idsIn = nodes => asElements(nodes).flatMap(node => [
      ...(node.id ? [node.id] : []), ...[...node.querySelectorAll('[id]')].map(child => child.id),
    ]);
    const sharedReferencesIn = svg => {
      const result = [];
      for (const node of [svg, ...svg.querySelectorAll('*')]) {
        for (const attribute of node.attributes) {
          if (/^(?:xlink:)?href$/i.test(attribute.name) && attribute.value.startsWith('#')) {
            const id = attribute.value.slice(1); if (id.startsWith(prefix)) result.push(id);
          }
          for (const match of attribute.value.matchAll(/url\(\s*(['"]?)#([^)'"\s]+)\1\s*\)/g)) {
            if (match[2].startsWith(prefix)) result.push(match[2]);
          }
        }
      }
      return result;
    };
    const observer = new MutationObserver(records => {
      for (const record of records) {
        const target = record.target;
        if (target.nodeType === 1 && target.localName === 'defs'
          && target.parentElement?.getAttribute('data-native-definition-pool') === prefix) {
          const addedIds = idsIn(record.addedNodes);
          for (const id of addedIds) knownPoolIds.add(id);
          if (addedIds.length) events.push({ kind: 'pool-definitions', ids: addedIds });
        }
        if (target.nodeType !== 1 || !target.matches('.source-collection')) continue;
        const addedSvg = asElements(record.addedNodes).map(node => node.matches('svg') ? node : node.querySelector('svg')).find(Boolean);
        if (!addedSvg) continue;
        const refs = sharedReferencesIn(addedSvg);
        events.push({ kind: 'card-art', name: target.getAttribute('aria-label'),
          sharedReferences: refs.length, missingWhenInserted: refs.filter(id => !knownPoolIds.has(id)) });
      }
    });
    observer.observe(collection, { childList: true, subtree: true });
    return { observer, events, prefix };
  });
}

async function stopHydrationMutationProbe(page, handle) {
  return page.evaluate(probe => {
    probe.observer.disconnect();
    const cards = probe.events.filter(event => event.kind === 'card-art');
    const definitionMutations = probe.events.filter(event => event.kind === 'pool-definitions');
    return {
      poolPrefix: probe.prefix,
      events: probe.events.length,
      cardArtInsertions: cards.length,
      definitionMutations: definitionMutations.length,
      newDefinitionIds: definitionMutations.flatMap(event => event.ids).length,
      allSharedReferencesWereDefinedBeforeCardInsertion: cards.every(event => event.missingWhenInserted.length === 0),
      missingAtInsertion: cards.flatMap(event => event.missingWhenInserted),
      sampleCardInsertions: cards.slice(0, 5).map(({ name, sharedReferences, missingWhenInserted }) => ({ name, sharedReferences, missingWhenInserted })),
    };
  }, handle);
}

async function scrollByUi(page, direction, maxScroll) {
  const area = page.locator('.native-collection-scroll');
  const box = await area.boundingBox();
  assert.ok(box, 'Collection scroll viewport is not visible');
  await page.mouse.move(box.x + Math.min(box.width / 2, 150), box.y + Math.min(box.height / 2, 100));
  for (let count = 0; count < 40; count++) {
    const current = await area.evaluate(element => element.scrollLeft);
    if (direction > 0 ? current >= maxScroll - 2 : current <= 2) break;
    await page.mouse.wheel(0, direction * 700);
    await page.waitForTimeout(55);
  }
  await page.waitForTimeout(350);
  return area.evaluate(element => ({ left: element.scrollLeft, max: element.scrollWidth - element.clientWidth }));
}

async function checkNoOldPrefix(page, prefix) {
  return page.evaluate(oldPrefix => {
    const ids = [...document.querySelectorAll('[id]')].filter(node => node.id.startsWith(oldPrefix)).map(node => node.id);
    const attributes = [];
    for (const node of document.querySelectorAll('*')) {
      for (const attribute of node.attributes) {
        if (attribute.value.includes(oldPrefix)) attributes.push({ tag: node.localName, name: attribute.name, value: attribute.value.slice(0, 120) });
      }
    }
    return { ids, attributes };
  }, prefix);
}

const browser = await chromium.launch({ headless: true });
await mkdir(OUTPUT, { recursive: true });
try {
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    page.on('pageerror', error => report.errors.push(`${viewport.name}: ${error.message}`));
    const entry = await page.goto(APP_URL, { waitUntil: 'networkidle' });
    assert.ok(entry?.ok(), `App entry returned ${entry?.status()}`);
    await page.waitForSelector('.native-home:not([hidden])');
    const runtimeBundle = await readBundle(page);
    if (report.runtimeBundle) assert.deepEqual(runtimeBundle, report.runtimeBundle, 'Served bundle changed between viewport cases');
    else report.runtimeBundle = runtimeBundle;

    await page.locator('.native-home [data-action="brawlers"]').click();
    await page.locator('.native-collection').waitFor({ state: 'visible' });
    await page.waitForTimeout(1400);
    const trigger = page.locator('.native-collection [data-action="sort-brawlers"]');
    await trigger.focus();
    const focusedTrigger = await trigger.evaluate(element => document.activeElement === element);
    assert.equal(focusedTrigger, true, `${viewport.name}: sort trigger did not receive focus`);

    const stateAtScreenshot = await auditCollection(page);
    assertHealthy(stateAtScreenshot, `${viewport.name} screenshot`);
    assert.equal(stateAtScreenshot.cards, 111);
    const textSourceAudit = await auditRenderedTextSources(page, viewport);
    const currentScreenshot = resolve(OUTPUT, `${viewport.name}-current.png`);
    await page.screenshot({ path: currentScreenshot, animations: 'disabled' });
    assert.equal(await page.locator('.native-collection .native-collection-scrollbar').count(), 0, `${viewport.name}: collection must not show a scrollbar`);
    const headerControls = [
      await measureHeaderControl(page, viewport, 'toggle-collection-quests', 'screen_header/header_brawlers/button_quests'),
      await measureHeaderControl(page, viewport, 'toggle-collection-favorites', 'screen_header/header_brawlers/button_fav_brawler'),
    ];
    const caseRecord = { viewport, screenshot: currentScreenshot, headerControls, textSourceAudit, focusedTrigger: focusedTrigger };
    report.cases.push(caseRecord);

    const initialPrefix = stateAtScreenshot.poolPrefix;
    const initialDefinitionIdSamples = stateAtScreenshot.poolDefinitionIdSamples;
    const mutationProbe = await startHydrationMutationProbe(page);
    const initialMax = stateAtScreenshot.scroll?.max ?? 0;
    assert.ok(initialMax > 0, `${viewport.name}: collection has no horizontal scroll range`);
    const endScroll = await scrollByUi(page, 1, initialMax);
    assert.ok(endScroll.left >= endScroll.max - 2, `${viewport.name}: UI scroll did not reach the last collection column`);
    const atEnd = await auditCollection(page);
    assertHealthy(atEnd, `${viewport.name} after end scroll`);
    assert.equal(atEnd.poolPrefix, initialPrefix, `${viewport.name}: scrolling replaced the active definition pool`);
    assert.equal(atEnd.lastCardHydrated, true, `${viewport.name}: last semantic card was not hydrated at the scroll end`);
    const hydrationTrace = await stopHydrationMutationProbe(page, mutationProbe);
    assert.ok(hydrationTrace.cardArtInsertions > 0, `${viewport.name}: scroll produced no dynamic card hydration`);
    assert.equal(hydrationTrace.allSharedReferencesWereDefinedBeforeCardInsertion, true,
      `${viewport.name}: hydrated card referenced a shared definition absent at its insertion point`);

    const returnScroll = await scrollByUi(page, -1, endScroll.max);
    assert.ok(returnScroll.left <= 2, `${viewport.name}: UI scroll did not return to the first column`);
    await page.waitForFunction(() => {
      const cards = [...document.querySelectorAll('.native-collection .source-collection')];
      return cards[0]?.dataset.cardHydrated === 'true' && cards.at(-1)?.dataset.cardHydrated === 'false';
    });
    const backAtStart = await auditCollection(page);
    assertHealthy(backAtStart, `${viewport.name} after return scroll`);
    assert.equal(backAtStart.lastCardHydrated, false, `${viewport.name}: last-card artwork was not released after scrolling back`);
    assert.equal(backAtStart.hydratedNames.includes(atEnd.names.at(-1)), false,
      `${viewport.name}: end-card artwork remained hydrated at the start position`);
    assert.equal(backAtStart.poolPrefix, initialPrefix);

    await page.setViewportSize({ width: viewport.width + 1, height: viewport.height + 1 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const resized = await auditCollection(page);
    assertHealthy(resized, `${viewport.name} after resize`);
    assert.equal(await page.locator('.native-collection').count(), 1);
    const resizeOldPrefixes = [];
    if (resized.poolPrefix !== backAtStart.poolPrefix) {
      resizeOldPrefixes.push(backAtStart.poolPrefix);
      assert.deepEqual(await checkNoOldPrefix(page, backAtStart.poolPrefix), { ids: [], attributes: [] },
        `${viewport.name}: resize left stale IDs from the prior pool`);
    }
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const restoredViewport = await auditCollection(page);
    assertHealthy(restoredViewport, `${viewport.name} after restoring viewport`);
    if (restoredViewport.poolPrefix !== resized.poolPrefix) {
      resizeOldPrefixes.push(resized.poolPrefix);
      assert.deepEqual(await checkNoOldPrefix(page, resized.poolPrefix), { ids: [], attributes: [] },
        `${viewport.name}: restoring viewport left stale IDs from its prior pool`);
    }
    const activePrefixAfterResize = restoredViewport.poolPrefix;

    const selectedCard = page.locator('.native-collection .source-collection[data-value="shelly"]');
    await selectedCard.click();
    await page.locator('.native-brawler-detail').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.native-collection svg[data-native-definition-pool]').count(), 1,
      `${viewport.name}: saved collection lost its pool while detail is open`);
    await page.keyboard.press('Escape');
    await page.locator('.native-brawler-detail').waitFor({ state: 'detached' });
    await page.locator('.native-collection').waitFor({ state: 'visible' });
    const returned = await auditCollection(page);
    assertHealthy(returned, `${viewport.name} after detail back`);
    assert.notEqual(returned.poolPrefix, activePrefixAfterResize, `${viewport.name}: detail back did not create a new pool`);
    assert.deepEqual(await checkNoOldPrefix(page, activePrefixAfterResize), { ids: [], attributes: [] }, `${viewport.name}: old pool IDs leaked after detail back`);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'inspect-brawler',
      `${viewport.name}: detail back did not restore card focus`);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-value')), 'shelly');

    const returnedPrefix = returned.poolPrefix;
    const sortAfterBack = page.locator('.native-collection [data-action="sort-brawlers"]');
    await sortAfterBack.click();
    await page.locator('[role="menu"]').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.locator('.collection-sort-overlay').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.native-collection [data-action="sort-brawlers"]')
      .evaluate(element => document.activeElement === element), true, `${viewport.name}: Escape did not restore sort focus`);
    await page.locator('.native-collection [data-action="sort-brawlers"]').click();
    await page.locator('[role="menu"]').waitFor({ state: 'visible' });
    await page.locator('[data-action="collection-sort-choice"][data-value="7"]').click();
    await page.locator('.collection-sort-overlay').waitFor({ state: 'detached' });
    const sortedNames = await page.locator('.native-collection .source-collection').evaluateAll(cards => cards.map(card => card.getAttribute('aria-label')));
    assert.equal(sortedNames.length, 111);
    assert.deepEqual(sortedNames, [...sortedNames].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))));
    assert.equal(await page.locator('.native-collection [data-action="sort-brawlers"]')
      .evaluate(element => document.activeElement === element), true, `${viewport.name}: sort selection did not preserve focus`);
    const afterSort = await auditCollection(page);
    assertHealthy(afterSort, `${viewport.name} after sort`);
    assert.notEqual(afterSort.poolPrefix, returnedPrefix, `${viewport.name}: collection refresh reused the disposed pool`);
    assert.deepEqual(await checkNoOldPrefix(page, returnedPrefix), { ids: [], attributes: [] }, `${viewport.name}: old pool IDs leaked after sort refresh`);

    const beforeClosePrefix = afterSort.poolPrefix;
    await page.locator('.native-collection [data-action="close"]').click();
    await page.locator('.native-collection').waitFor({ state: 'detached' });
    assert.deepEqual(await checkNoOldPrefix(page, beforeClosePrefix), { ids: [], attributes: [] }, `${viewport.name}: closing collection left pool IDs in the document`);
    await page.locator('.native-home [data-action="brawlers"]').click();
    await page.locator('.native-collection').waitFor({ state: 'visible' });
    await page.waitForTimeout(600);
    const reopened = await auditCollection(page);
    assertHealthy(reopened, `${viewport.name} after close/reopen`);
    assert.notEqual(reopened.poolPrefix, beforeClosePrefix, `${viewport.name}: reopen reused the closed pool prefix`);
    assert.deepEqual(await checkNoOldPrefix(page, beforeClosePrefix), { ids: [], attributes: [] }, `${viewport.name}: closed pool IDs leaked into reopened collection`);
    const reopenedNames = await page.locator('.native-collection .source-collection').evaluateAll(cards => cards.map(card => card.getAttribute('aria-label')));
    assert.deepEqual(reopenedNames, [...reopenedNames].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))));

    Object.assign(caseRecord, {
      initial: { semanticCards: stateAtScreenshot.cards, hydratedCards: stateAtScreenshot.hydratedCards,
        poolPrefix: initialPrefix, poolDefinitions: stateAtScreenshot.poolDefinitionCount, definitionIdSamples: initialDefinitionIdSamples },
      scrolledEnd: { left: endScroll.left, max: endScroll.max, lastCardHydrated: atEnd.lastCardHydrated,
        hydratedCards: atEnd.hydratedCards, poolDefinitions: atEnd.poolDefinitionCount, hydrationTrace },
      scrolledBack: { left: returnScroll.left, hydratedCards: backAtStart.hydratedCards },
      resize: { poolCountStayedOne: true, prefixes: [backAtStart.poolPrefix, resized.poolPrefix, restoredViewport.poolPrefix],
        replacedPoolCount: resizeOldPrefixes.length, previousPoolIdsRemoved: true },
      detailBack: { poolRecreated: returned.poolPrefix !== activePrefixAfterResize, oldIdsRemoved: true, cardFocusRestored: true },
      sort: { escapeRestoredFocus: true, alphabetical: true, poolRecreated: afterSort.poolPrefix !== returnedPrefix },
      closeReopen: { oldIdsRemoved: true, newPool: reopened.poolPrefix, sortPersisted: true },
      audits: { initial: stateAtScreenshot, atEnd, backAtStart, resized, restoredViewport, returned, afterSort, reopened },
    });
    await context.close();
  }
  assert.deepEqual(report.errors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.failure = String(error?.stack ?? error);
  process.exitCode = 1;
} finally {
  await writeFile(resolve(OUTPUT, 'verification.json'), JSON.stringify(report, null, 2));
  await browser.close();
  console.log(JSON.stringify(report, null, 2));
}
