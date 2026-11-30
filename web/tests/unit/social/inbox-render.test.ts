import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { INBOX_SCENE, inboxHeaderState, inboxUnavailableState, renderInboxHeader, renderUnavailableInbox } from '../../../src/ui/social/inbox-render';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';

const raw = JSON.parse(readFileSync(new URL('../../../../research/native/inbox-inputs/graph.json', import.meta.url), 'utf8'));
const localized: { tids: Record<'EN' | 'FR', Record<string, string>> } = JSON.parse(readFileSync(
  new URL('../../../../research/native/inbox-inputs/localization-candidates.json', import.meta.url), 'utf8'));
function fixture(): NativeData {
  return structuredClone({ ...raw, source: { sourceSha256: INBOX_SCENE.sourceSha256, version: 0, unresolved: [] },
    modifiers: {}, textures: {} }) as NativeData;
}

test('disconnected Inbox uses source title and tab labels without asserting empty/read/account state', () => {
  const data = fixture(), before = JSON.stringify(data), native = new NativeUI(data);
  for (const language of ['EN', 'FR'] as const) {
    const state = inboxUnavailableState(native, localized.tids[language]);
    assert.deepEqual([...state.text!], [
      ['inbox_popup/tab_0/bg/txt', localized.tids[language].TID_INBOX_TAB_0],
      ['inbox_popup/tab_1/bg/txt', localized.tids[language].TID_INBOX_TAB_1],
    ]);
    assert.ok(state.hidden!.has(INBOX_SCENE.empty));
    for (const tab of INBOX_SCENE.tabs) assert.ok(state.hidden!.has(`${tab}/ticker`));
    assert.ok(state.hidden!.has(INBOX_SCENE.title), 'Title belongs to screen_header');
    assert.ok(state.hidden!.has(INBOX_SCENE.close), 'Inner close is removed when the header exists');
    assert.ok(state.hidden!.has(INBOX_SCENE.back));
    assert.deepEqual([...state.actions!], []);
    assert.equal(state.frames, undefined, 'No runtime active-tab pose is inferred');
    assert.equal(state.text!.has(INBOX_SCENE.empty), false);
  }
  assert.equal(JSON.stringify(data), before, 'Source scene is unchanged');
});

test('source drift, missing bindings and missing localization fail before presenting a shell', () => {
  for (const mutate of [
    (data: NativeData) => { data.source.sourceSha256 = 'foreign'; },
    (data: NativeData) => { data.source.unresolved.push('missing'); },
    (data: NativeData) => { data.exports.inbox_popup++; },
    (data: NativeData) => { data.clips[33347].names[5] = 'different_tab'; },
    (data: NativeData) => { data.clips[4405].names[3] = 'different_close'; },
  ]) {
    const data = fixture(); mutate(data);
    assert.throws(() => inboxUnavailableState(new NativeUI(data), localized.tids.EN));
  }
  for (const key of ['TID_INBOX_TITLE', 'TID_INBOX_TAB_0', 'TID_INBOX_TAB_1']) {
    assert.throws(() => inboxUnavailableState(new NativeUI(fixture()), { ...localized.tids.EN, [key]: '' }), /localization/);
  }
});

test('invalid browser viewport is rejected before source rendering', () => {
  const native = new NativeUI(fixture());
  for (const [width, height] of [[0, 576], [1024, -1], [NaN, 576], [1024, Infinity]]) {
    assert.throws(() => renderUnavailableInbox(native, localized.tids.EN, width, height), /viewport/);
  }
});

test('Inbox separate common header uses source navigation and edge placement', () => {
  const data = JSON.parse(readFileSync(new URL('../../../public/assets/native/ui.json', import.meta.url), 'utf8')) as NativeData;
  const native = new NativeUI(data), before = JSON.stringify(data);
  const state = inboxHeaderState(native, localized.tids.EN, 1024);
  assert.equal(state.text!.get('screen_header/title_txt'), localized.tids.EN.TID_INBOX_TITLE);
  assert.deepEqual([...state.actions!], [['screen_header/button_back', 'close'], ['screen_header/button_home', 'lobby']]);
  for (const path of ['header_brawlers', 'tabs', 'fame_tier_ph', 'button_trophy_road', 'button_season_box']) assert.ok(state.hidden!.has(`screen_header/${path}`));
  assert.deepEqual(state.transforms!.get('screen_header/button_back')!.slice(4), [-512, 3]);
  assert.deepEqual(state.transforms!.get('screen_header/button_home')!.slice(4), [511, -1]);
  const descriptors = ['innerWidth', 'innerHeight'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  let svg: string;
  try {
    Object.defineProperties(globalThis, { innerWidth: { value: 1024, configurable: true }, innerHeight: { value: 576, configurable: true } });
    svg = renderInboxHeader(native, localized.tids.FR, 1024, 576);
  } finally {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
  assert.match(svg, /data-native-path="screen_header\/button_back"/);
  assert.match(svg, /data-native-path="screen_header\/button_home"/);
  assert.ok(svg.includes(localized.tids.FR.TID_INBOX_TITLE));
  assert.equal(JSON.stringify(data), before);
});

test('Inbox header rejects unknown source identities and title labels', () => {
  const data = JSON.parse(readFileSync(new URL('../../../public/assets/native/ui.json', import.meta.url), 'utf8')) as NativeData;
  assert.throws(() => inboxHeaderState(new NativeUI(data), {}, 1024), /title/);
  data.exports.screen_header++;
  assert.throws(() => inboxHeaderState(new NativeUI(data), localized.tids.EN, 1024), /source/);
});
