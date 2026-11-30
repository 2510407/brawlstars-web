import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { type NativeData } from '../../../src/ui/core/native';
import { compileNativeLoop } from '../../../src/ui/core/native-motion';
import { passScreenMarkup, PASS_SCREEN_BUILD, validatePassScreen } from '../../../src/ui/progression/native-pass-screen';

const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/vault_pass_screen/ui.json', import.meta.url), 'utf8')) as NativeData;
const texts = JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8')) as Record<string, string>;

function withViewport<T>(run: () => T, viewWidth = 1024): T {
  const width = Object.getOwnPropertyDescriptor(globalThis, 'innerWidth');
  const height = Object.getOwnPropertyDescriptor(globalThis, 'innerHeight');
  Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: viewWidth });
  Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: 576 });
  try {
    return run();
  } finally {
    if (width) Object.defineProperty(globalThis, 'innerWidth', width);
    else Reflect.deleteProperty(globalThis, 'innerWidth');
    if (height) Object.defineProperty(globalThis, 'innerHeight', height);
    else Reflect.deleteProperty(globalThis, 'innerHeight');
  }
}

const CENTER = PASS_SCREEN_BUILD.roots.center;
const HEADER = PASS_SCREEN_BUILD.roots.header;
const HUD = PASS_SCREEN_BUILD.roots.hud;
const ANIMATION = `${HEADER}/header_anim`;

test('pass screen source identity, root bindings, labels and drift validation match the native graph', () => {
  assert.equal(graph.source.sourceSha256, PASS_SCREEN_BUILD.source);
  assert.deepEqual(graph.source.unresolved, []);
  const native = validatePassScreen(graph);
  for (const [name, id] of Object.entries(PASS_SCREEN_BUILD.ids)) {
    assert.equal(graph.exports[name], id);
    assert.ok(graph.clips[id], `${name} clip exists`);
    assert.ok(native.describe(name, 0).some(entry => entry.path === name));
  }
  const headerEntries = native.describe(HEADER, 4);
  for (const path of ['button_back', 'button_home', 'header_bgr', 'header_anim', 'header_anim/vault/button_info', 'header_anim/vault/TID_VAULT_PASS_VAULT']) {
    assert.ok(headerEntries.some(entry => entry.path === `${HEADER}/${path}`), path);
  }
  const animationId = headerEntries.find(entry => entry.path === ANIMATION)!.id;
  const animation = graph.clips[animationId];
  assert.deepEqual(animation.labels, PASS_SCREEN_BUILD.headerLabels);

  assert.throws(() => validatePassScreen({ ...graph, source: { ...graph.source, sourceSha256: 'changed' } }), /source build changed/);
  assert.throws(() => validatePassScreen({ ...graph, source: { ...graph.source, unresolved: ['unknown transform'] } }), /source build changed/);
  assert.throws(() => validatePassScreen({ ...graph, exports: { ...graph.exports, [CENTER]: -1 } }), /Pass export changed/);
  assert.throws(() => validatePassScreen({
    ...graph,
    clips: { ...graph.clips, [animationId]: { ...animation, labels: { ...animation.labels, idle_vault: 7 } } },
  }), /Pass timeline changed: idle_vault/);
});

test('track and vault use native roots and keep the authored track cards', () => {
  const native = validatePassScreen(graph);
  const track = withViewport(() => passScreenMarkup(native, texts, { width: 1024, height: 576 }, 'track'));
  const vault = withViewport(() => passScreenMarkup(native, texts, { width: 1024, height: 576 }, 'vault'));

  for (const svg of [track, vault]) {
    for (const root of [CENTER, HEADER, HUD]) assert.ok(svg.includes(`data-native-path="${root}"`), root);
    for (const path of [`${CENTER}/center_bg_top`, `${CENTER}/center_bg_bottom`, `${CENTER}/bg_pattern`, `${HEADER}/header_bgr`]) {
      assert.ok(svg.includes(`data-native-path="${path}"`), path);
    }
    for (const path of [
      `${CENTER}/scroll_area`, `${CENTER}/tail`,
      `${HUD}/button_upgrade`, `${HUD}/season_name_txt`, `${HUD}/season_banner`,
      `${ANIMATION}/track/header_gem_resource`, `${ANIMATION}/track/header_power_points_resource`,
      `${ANIMATION}/track/header_craft_resource`, `${ANIMATION}/track/header_cosmetic_coins_resource`, `${ANIMATION}/vault/key_resources`,
    ]) assert.ok(!svg.includes(`data-native-path="${path}"`), path);
  }
  assert.ok(track.includes('data-native-path="vault_pass_screen_header/header_anim"'));
  assert.notEqual(track, vault, 'the selected tab changes the authored header frame');
  assert.ok(track.includes('VAULT'));
  assert.ok(vault.includes('VAULT'));
});

test('the three navigation actions remain local and information is vault-only', () => {
  const native = validatePassScreen(graph);
  const track = withViewport(() => passScreenMarkup(native, texts, { width: 1024, height: 576 }, 'track'));
  const vault = withViewport(() => passScreenMarkup(native, texts, { width: 1024, height: 576 }, 'vault'));
  for (const [path, action] of [[`${HEADER}/button_back`, 'close'], [`${HEADER}/button_home`, 'lobby'], [`${HUD}/open_vault_button`, 'pass-vault-toggle']]) {
    assert.ok(track.includes(`data-native-path="${path}" data-action="${action}"`), path);
    assert.ok(vault.includes(`data-native-path="${path}" data-action="${action}"`), path);
  }
  assert.ok(!track.includes('data-action="pass-information"'));
  assert.ok(vault.includes(`data-native-path="${ANIMATION}/vault/button_info" data-action="pass-information"`));
  assert.ok(track.includes('data-native-path="vault_pass_hud_left/open_vault_button"'));
  assert.ok(vault.includes('data-native-path="vault_pass_hud_left/open_vault_button"'));
});

test('rendered package artwork references are unique, resolved files in the source package', () => {
  const native = validatePassScreen(graph);
  const paths = new Set<string>();
  for (const tab of ['track', 'vault'] as const) {
    const svg = withViewport(() => passScreenMarkup(native, texts, { width: 1024, height: 576 }, tab));
    const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length, 'SVG identifiers remain unique across the three source roots');
    const resolved = new Set(ids);
    for (const [, reference] of svg.matchAll(/(?:href="#|url\(#)([^"\s)]+)/g)) assert.ok(resolved.has(reference), reference);
    for (const [, path] of svg.matchAll(/\bhref="(\/assets\/[^"#]+)"/g)) {
      assert.ok(path.startsWith('/assets/native/vault_pass_screen/'), path);
      paths.add(path);
    }
  }
  assert.ok(paths.size > 0);
  for (const path of paths) assert.ok(existsSync(new URL(`../public${path}`, new URL("../../", import.meta.url))), path);
});

test('animated tab changes sample nine source poses once across both header tracks', () => {
  const native = validatePassScreen(graph);
  const header = graph.clips[graph.exports[HEADER]];
  const animationId = header.children[header.names.indexOf('header_anim')];
  const animation = graph.clips[animationId];
  for (const [first, last] of [[0, 8], [12, 20]]) {
    const source = animation.frames.slice(first, last + 1);
    const tracks = compileNativeLoop(graph, animationId, { first, last, once: true });
    assert.equal(tracks.length, 2);
    for (const [trackIndex, track] of tracks.entries()) {
      assert.equal(track.once, true);
      assert.equal(track.samples.length, 9);
      assert.deepEqual(track.samples, source.map(frame => {
        const [, matrix, color] = frame[trackIndex];
        return { transform: `matrix(${graph.matrices[matrix].join(' ')})`, color };
      }));
    }
  }
  const animated = withViewport(() => passScreenMarkup(native, texts, { width: 1024, height: 576 }, 'vault', true));
  assert.equal([...animated.matchAll(/data-native-motion="/g)].length, 2);
  assert.ok(!animated.includes('data-native-loop='));
});

test('the source pose stays on the track label with native reward slots', () => {
  const native = validatePassScreen(graph);
  const svg = withViewport(() => passScreenMarkup(native, texts, { width: 1024, height: 576 }, 'track'));
  const header = graph.clips[graph.exports[HEADER]];
  const animation = graph.clips[header.children[header.names.indexOf('header_anim')]];
  const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const [child, matrix] of animation.frames[20]) {
    const transform = `matrix(${graph.matrices[matrix].join(' ')})`;
    const path = `${ANIMATION}/${animation.names[child]}`;
    assert.match(svg, new RegExp(`<g transform="${escapeRegex(transform)}"[^>]*><g data-native-path="${escapeRegex(path)}"`),
      `${path} uses the authored idle_track pose`);
  }
  for (const tier of [1,2,3]) assert.ok(svg.includes(`data-native-path="${CENTER}/tier_${tier}"`));
  assert.ok(!svg.includes('local-pass-'));
  assert.ok(!svg.includes('Neon Afterhours'));
  const odd = withViewport(() => passScreenMarkup(native, texts, { width: 1247, height: 576 }, 'track'), 1247);
  assert.ok(odd.includes(`transform="translate(623.5 0) scale(1)"><g data-native-path="${HEADER}"`), 'AB7B90 keeps the fractional header half-width');
  assert.ok(odd.includes(`transform="translate(623 288) scale(1)"><g data-native-path="${CENTER}"`), 'E59254 floors the attached centre root separately');
});
