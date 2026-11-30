import type { Row } from '../../game/core/types';
import { dailyQuestsUnlocked, nextTrophyReward } from '../../platform/progression/progression';
import type { ProfileStore } from '../../platform/profile/profile';
import { localQuests, type LocalQuest } from '../../platform/progression/local-quests';
import { type NativeAssets, viewport } from '../shell/native-assets';
import type { NativeUI } from '../core/native';
import { nativeHeader } from '../core/native-screens';

export const QUEST_BUILD = {
  version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  sceneSha256: 'd49de950975bf0e173f13b55285d4ec2e2b3ff03403bf2dcfbb7f61adc0bf87d',
  dailyIndex: 6, dailyTrophies: 40, seasonIndex: 33, seasonTrophies: 230,
} as const;
export interface QuestsData {
  build: { version: string; sha: string }; sceneSha256: string;
  unlocks: { daily: Row; season: Row };
  sessionInputs: { activeQuests: string; seasonNumbers: string; refreshDeadlines: string };
}
export function validateQuests(data: QuestsData, native: NativeUI, gameBuild: string) {
  if (data?.build?.sha !== gameBuild || gameBuild !== QUEST_BUILD.sha || data.build.version !== QUEST_BUILD.version || data.sceneSha256 !== QUEST_BUILD.sceneSha256 || native.data.source.sourceSha256 !== QUEST_BUILD.sceneSha256) throw new Error('Quest resources belong to a different APK build');
  for (const [kind, index, trophies, reward] of [['daily', QUEST_BUILD.dailyIndex, QUEST_BUILD.dailyTrophies, 'DailyQuestsFeature'], ['season', QUEST_BUILD.seasonIndex, QUEST_BUILD.seasonTrophies, 'QuestsFeature']] as const) {
    const row = data.unlocks?.[kind];
    if (!row || row.Name !== `TM_${index}` || row.Index !== String(index) || row.TrophyCount !== String(trophies) || row.RewardType !== reward || row.RewardCount !== '' || row.RewardExtraData !== '' || row.RewardData !== '') throw new Error(`Quest ${kind} unlock is invalid`);
  }
  if (!data.sessionInputs || Object.keys(data.sessionInputs).length !== 3 || (['activeQuests', 'seasonNumbers', 'refreshDeadlines'] as const).some(key => data.sessionInputs[key] !== 'unresolved')) throw new Error('Quest session schema is unsupported');
  for (const name of ['quests_popup', 'quests_season_locked', 'season_quest_container', 'quest_item', 'quests_hud_top_right']) if (native.data.exports[name] === undefined) throw new Error(`Quest interface is incomplete: ${name}`);
  const root = native.describe('quests_popup', 1);
  for (const name of ['container_ph', 'season_quests_locked', 'no_quest_txt', 'scroll_area', 'bg_pattern']) if (!root.some(entry => entry.path === `quests_popup/${name}`)) throw new Error(`Quest interface binding is missing: ${name}`);
}
const text = (assets: NativeAssets, key: string) => {
  const value = assets.texts[key];
  if (value === undefined) throw new Error(`Quest localization is missing: ${key}`);
  return value.replaceAll('\\n', '\n');
};
export function questAccessMessage(assets: NativeAssets, store: ProfileStore) {
  const peak = store.value.statistics.highestTrophies;
  const key = peak !== null && peak < QUEST_BUILD.dailyTrophies ? 'TID_BRAWL_PASS_QUESTS_INFO_LOCKED'
    : nextTrophyReward(store.value.progression) === QUEST_BUILD.dailyIndex ? 'TID_BRAWL_PASS_QUESTS_CLAIM_NEXT' : 'TID_BRAWL_PASS_QUESTS_CLAIM_TR_REWARDS';
  return text(assets, key).replaceAll('<TROPHIES>', String(QUEST_BUILD.dailyTrophies));
}
export function nativeQuests(assets: NativeAssets, store: ProfileStore) {
  if (!assets.quests || !dailyQuestsUnlocked(store.value.progression)) throw new Error('Quest view is not unlocked and loaded');
  const { native } = assets.quests, root = 'quests_popup', state = assets.state(native, root), { width, height } = viewport();
  for (const name of ['container_ph', 'season_quests_locked', 'scroll_area', 'no_quest_txt']) state.hidden.add(`${root}/${name}`);
  const objectives = localQuests(store.value.history, localStorage);
  const seasonOpen = store.value.progression?.claimed.includes(QUEST_BUILD.seasonIndex) === true;
  const stage = questStage(assets, objectives.daily, objectives.season, seasonOpen);
  return native.renderViewport(width, height, [{ name: root, x: width / 2, y: height / 2 }], state)
    + stage + nativeHeader(assets, text(assets, 'TID_QUESTS_TITLE'));
}

function questStage(assets: NativeAssets, daily: LocalQuest[], season: LocalQuest[], seasonOpen: boolean) {
  const native = assets.quests!.native;
  const column = (list: LocalQuest[], label: string) => {
    const container = 'season_quest_container';
    const state = { ...assets.state(native, container), fragments: new Map<string, string>() };
    state.hidden.add(`${container}/quest_category/button_add_quest`);
    state.text.set(`${container}/quest_category/group_header`, label);
    ['top', 'middle', 'bottom'].forEach((slot, index) => {
      const quest = list[index], path = `${container}/quest_item_${slot}`;
      if (!quest) { state.hidden.add(path); return; }
      const root = 'quest_item', item = assets.state(native, root), prefix = `${root}/inner`;
      item.frames.set(root, 'idle');
      item.text.set(`${prefix}/info_txt`, quest.title.toUpperCase());
      item.text.set(`${prefix}/txt`, `${quest.progress}/${quest.target}`);
      item.text.set(`${prefix}/reward_element/value_txt`, '500');
      item.frames.set(`${prefix}/reward_element`, 'resource');
      const rewardIcon = native.findPath(`${prefix}/reward_element/icon`)!;
      for (const name of native.data.clips[rewardIcon].names) if (name && name !== 'tokens') item.hidden.add(`${prefix}/reward_element/icon/${name}`);
      const icon = native.findPath(`${prefix}/icon_ph`)!;
      const box = native.sourceBounds(icon);
      item.images.set(`${prefix}/icon_ph`, { href: '/assets/native/profile/avatar.png', x: box[0], y: box[1], width: box[2] - box[0], height: box[3] - box[1] });
      const bar = native.findPath(`${prefix}/progress_bar`);
      if (bar !== undefined) item.frames.set(`${prefix}/progress_bar`, Math.floor(quest.progress / quest.target * (native.data.clips[bar].frames.length - 1)));
      for (const name of ['spacer', 'counter_txt', 'big_quest_bg', 'quest_completed', 'highlight', 'double', 'triple', 'quest_stage_bar', 'special_reward_title', 'premium_element', 'power_level_lock', 'timer_background', 'timer_txt', 'timer_icon', 'quest_timer', 'new_element', 'quest_reroll_icon', 'bp_exclusive_txt', 'brawler_quest_icon_ph', 'expired', 'icon_ph_brawler']) item.hidden.add(`${prefix}/${name}`);
      state.fragments.set(path, native.fragment(root, item));
    });
    return native.render(430, 460, [{ name: container, x: 0, y: 12 }], state);
  };
  const locked = assets.state(native, 'quests_season_locked');
  locked.text.set('quests_season_locked/trophies_required', String(QUEST_BUILD.seasonTrophies));
  const box = native.sourceBounds(native.data.exports.quests_season_locked);
  const fit = Math.min(430 / (box[2] - box[0]), 460 / (box[3] - box[1]));
  const seasonPanel = seasonOpen ? column(season, text(assets, 'TID_QUESTS_SEASON_TITLE'))
    : native.render(430, 460, [{ name: 'quests_season_locked', x: 215 - (box[0] + box[2]) * fit / 2, y: 230 - (box[1] + box[3]) * fit / 2, scale: fit }], locked);
  const scale = viewport().scale;
  const panel = `position:relative;flex:none;width:${430 * scale}px;height:${460 * scale}px;overflow:hidden`;
  return `<div class="native-quest-columns" style="position:absolute;inset:${90 * scale}px 0 0;overflow:auto;scrollbar-width:none;display:flex;align-items:flex-start;justify-content:center;gap:${18 * scale}px"><div style="${panel}">${column(daily, text(assets, 'TID_QUESTS_TITLE'))}</div><div style="${panel}">${seasonPanel}</div></div>`;
}
