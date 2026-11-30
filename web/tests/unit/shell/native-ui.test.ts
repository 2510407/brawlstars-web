import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData, layoutNativeText, TEXT_LAYOUT, nativeArgb, nativeTextOutline } from '../../../src/ui/core/native';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/native/ui.json', import.meta.url), 'utf8')) as NativeData;

test('source multiline flag wraps the two-line hero title instead of shrinking it to one line', () => {
  const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/main_ui_partition/brawler-detail-route-ui/ui.json', import.meta.url), 'utf8')) as NativeData;
  const field = graph.texts[6641];
  assert.equal(field.styles & 16, 16);
  assert.ok(field.bottom - field.top < field.font_size * TEXT_LAYOUT.multilineHeightRatio);
  const measure = (text: string, size: number) => text.length * size * 0.65;
  const result = layoutNativeText(field, 'TOUCHDOWN BULL', measure);
  assert.deepEqual(result.lines, ['TOUCHDOWN', 'BULL']);
  assert.equal(result.size, field.font_size);
});

test('an authored wrapping field keeps its font size when its name already fits one line', () => {
  const field = { left: 0, right: 160, top: 0, bottom: 28, font_size: 28, styles: 16 };
  const result = layoutNativeText(field, 'SHELLY', (text, size) => text.length * size * 0.5, size => size);
  assert.equal(result.size, 28);
  assert.deepEqual(result.lines, ['SHELLY']);
});

test('a tall authored single-line field does not acquire wrapping from its height', () => {
  const field = { left: 0, right: 100, top: 0, bottom: 200, font_size: 20, styles: 2 };
  const result = layoutNativeText(field, 'FIRST SECOND', (text, size) => text.length * size);
  assert.deepEqual(result.lines, ['FIRST SECOND']);
  assert.ok(result.size < field.font_size);
});

test('the target outlined Lilita PLAY field gets the native opaque black default', () => {
  const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/main_ui_partition/lobby-core/ui.json', import.meta.url), 'utf8')) as NativeData;
  const field = graph.texts[27938];
  assert.equal(field.font_name, 'Lilita One'); assert.equal(field.styles, 2); assert.equal(field.outline_color, 0);
  assert.equal(nativeTextOutline(field), 'rgba(0,0,0,1)');
  assert.equal(nativeTextOutline({ ...field, styles: 0 }), 'rgba(0,0,0,0)');
  assert.equal(nativeTextOutline({ ...field, font_name: 'Other provider' }), 'rgba(0,0,0,0)');
  assert.equal(nativeTextOutline({ ...field, outline_color: 0xff123456 }), 'rgba(18,52,86,1)');
  const native = new NativeUI({ ...graph, exports: { label: field.id } });
  const html = native.render(300, 100, [{ name: 'label', x: 0, y: 0 }], { text: new Map([['label', 'PLAY']]) });
  assert.ok(html.includes('stroke="rgba(0,0,0,1)"'));
});

test('packed source font colors keep ARGB channel order', () => {
  const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/battlelog/ui.json', import.meta.url), 'utf8')) as NativeData;
  const clip = graph.clips[graph.exports.battlelog_tvst_entry];
  const field = graph.texts[clip.children[clip.names.indexOf('trophy_txt')]];
  assert.equal(field.font_color, 0xffffcc33);
  assert.equal(nativeArgb(field.font_color), 'rgba(255,204,51,1)');
  assert.equal(nativeArgb(0x7fffffff), `rgba(255,255,255,${127 / 255})`);
});

test('empty native text paragraphs retain a separate baseline between visible lines', () => {
  const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/buffies_common/ui.json', import.meta.url), 'utf8')) as NativeData;
  const clip = graph.clips[graph.exports.popover_text_left], id = clip.children[clip.names.indexOf('text')], field = graph.texts[id];
  const native = new NativeUI({ ...graph, exports: { copy: id }, texts: { ...graph.texts, [id]: { ...field, bottom: 200 } } });
  const svg = native.render(500, 300, [{ name: 'copy', x: 0, y: 0 }], { text: new Map([['copy', 'One\n\nTwo']]), fixedTextSize: new Set(['copy']) });
  const lines = [...svg.matchAll(/<tspan x="[^"]+" y="([^"]+)">([^<]*)<\/tspan>/g)];
  assert.deepEqual(lines.map(line => line[2]), ['One', '', 'Two']);
  assert.equal(Number(lines[2][1]) - Number(lines[0][1]), field.font_size * 2 * TEXT_LAYOUT.lineHeight);
});

test('long replacement descriptions fit both dimensions of the authored text rectangle', () => {
  const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/brawler_info/ui.json', import.meta.url), 'utf8')) as NativeData;
  const root = graph.clips[graph.exports.hero_stat_details];
  const field = graph.texts[root.children[root.names.indexOf('super_description_txt')]];
  const measure = (text: string, size: number) => text.length * size * 0.6;
  const content = 'The Thunder Frogs combine into one big frog. '.repeat(9);
  const result = layoutNativeText(field, content, measure);
  assert.ok(result.size > 0 && result.size < field.font_size);
  assert.ok(result.lines.every(line => measure(line, result.size) <= field.right - field.left));
  assert.ok(result.size * (1 + (result.lines.length - 1) * TEXT_LAYOUT.lineHeight) <= field.bottom - field.top);
  assert.equal(result.lines.join(' ').trim(), content.trim());
  assert.equal(layoutNativeText(field, 'Short description', measure).size, field.font_size);
  const tallMetrics = layoutNativeText(field, content, measure, size => size * 1.5);
  assert.ok(tallMetrics.size * (1.5 + (tallMetrics.lines.length - 1) * TEXT_LAYOUT.lineHeight) <= field.bottom - field.top - TEXT_LAYOUT.bottomInset);
  assert.deepEqual(layoutNativeText({ ...field, right: field.left }, 'Unknown width', measure).lines, ['Unknown width']);
});

test('native UI exports resolve original shapes, text, masks and transforms', () => {
  assert.equal(DATA.source.sourceSha256, '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812');
  assert.equal(DATA.source.version, 6);
  assert.deepEqual(DATA.source.unresolved, []);
  const native = new NativeUI(DATA);
  for (const name of Object.keys(DATA.exports)) {
    const svg = native.render(1440, 900, [{ name, x: 720, y: 450 }]);
    assert.ok(svg.startsWith('<svg'));
    assert.ok(!/NaN|Infinity/.test(svg), name);
    assert.ok(svg.includes('data-native-path='), name);
  }
});

test('native layout uses the source bank transforms rather than identity fallback', () => {
  const clip = DATA.clips[DATA.exports.mainscreen_hud_left];
  const index = clip.names.indexOf('button_navi_brawlers');
  const element = clip.frames[0].find(entry => entry[0] === index)!;
  assert.deepEqual(DATA.matrices[element[1]], [1, 0, 0, 1, 55, -29]);
  assert.throws(() => new NativeUI({ ...DATA, source: { ...DATA.source, unresolved: ['missing matrix'] } }), /unresolved/);
});

test('all original shapes have a raster and original geometry is retained', () => {
  assert.equal(Object.keys(DATA.shapes).length, 1056);
  assert.equal(Object.keys(DATA.sprites ?? {}).length, 1056);
  for (const [id, sprite] of Object.entries(DATA.sprites!)) {
    assert.ok(sprite.width > 0 && sprite.height > 0, id);
    const bytes = readFileSync(new URL(`../public${sprite.path}`, new URL("../../", import.meta.url)));
    assert.equal(bytes.subarray(0, 4).toString(), 'RIFF');
    assert.equal(bytes.subarray(8, 12).toString(), 'WEBP');
  }
});

test('source victory text keeps the native matrix column order confirmed in libg.so', () => {
  const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/results/ui.json', import.meta.url), 'utf8')) as NativeData;
  const evidence = JSON.parse(readFileSync(new URL('../../../../research/native/matrix-layout-evidence.json', import.meta.url), 'utf8'));
  const root = 'battle_end_top_left/result_container';
  const native = new NativeUI(graph);
  const svg = native.render(1136, 720, [{ name: 'battle_end_top_left', x: 0, y: 0 }], {
    frames: new Map<string, string | number>([[root, 28], [`${root}/result`, 'victory']]),
    text: new Map([[`${root}/result/victory_txt`, 'VICTORY!']])
  });
  assert.ok(svg.includes(`matrix(${evidence.regressionSample.matrix.join(' ')})`));
  assert.ok(svg.includes('VICTORY!'));
});

test('native screen packages retain their source identity and resolve every SVG reference', () => {
  const packages = ['brawler_collection', 'background_basic', 'loading', 'events', 'results', 'brawler_info', 'battlelog', 'profile', 'profile_controls', 'navigation', 'shop', 'shop_icons', 'shop_oddities_background', ...Array.from({ length: 10 }, (_, i) => `trophy_world_${i + 1}`), 'trophy_world_future', 'trophy_world_common', 'trophy_world_minimap'];
  const renderedIds = new Set<string>();
  for (const name of packages) {
    const graph = JSON.parse(readFileSync(new URL(`../public/assets/native/${name}/ui.json`, new URL("../../", import.meta.url)), 'utf8')) as NativeData;
    const report = JSON.parse(readFileSync(new URL(`../../research/native/${name}-export-evidence.json`, new URL("../../", import.meta.url)), 'utf8'));
    assert.equal(graph.source.sourceSha256, report.sourceSha256);
    assert.deepEqual(graph.source.unresolved, []);
    assert.equal(Object.keys(graph.shapes).length, Object.keys(graph.sprites!).length);
    const native = new NativeUI(graph);
    for (const exportName of Object.keys(graph.exports)) {
      const svg = native.render(1136, 720, [{ name: exportName, x: 568, y: 360 }]);
      const ids = new Set([...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
      for (const id of ids) { assert.ok(!renderedIds.has(id), `SVG collision: ${id}`); renderedIds.add(id); }
      for (const match of svg.matchAll(/(?:href="#|url\(#)([^"\)]+)/g)) assert.ok(ids.has(match[1]), `Unresolved SVG reference: ${match[1]}`);
      assert.ok(!/NaN|Infinity/.test(svg));
    }
    for (const sprite of Object.values(graph.sprites!)) { const bytes = readFileSync(new URL(`../public${sprite.path}`, new URL("../../", import.meta.url))); assert.ok(bytes.subarray(8, 12).toString() === 'WEBP' || bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))); }
  }
});
