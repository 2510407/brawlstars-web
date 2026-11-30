import type { BrawlerData } from '../../game/core/types';
import { type NativeAssets, viewport } from '../shell/native-assets';

const ROOT = 'hero_stat_details';
const ATTACK_ROWS = ['stat_damage', 'stat_range', 'stat_reload', 'stat_special_info'];
const SUPER_ROWS = ['stat_super_1', 'stat_super_2', 'stat_super_3', 'stat_super_4'];
const HIDDEN = ['skin_subcategory_selector_container', 'trait_panel', 'unlock_gear_panel', 'unlock_item_panel', 'unlock_sp_panel', 'unlock_overcharge_panel', 'level_up_button', 'subcategory_selector', 'power_selector'];

export function nativeBrawlerInformation(assets: NativeAssets, brawler: BrawlerData) {
  const native = assets.brawlerDetails;
  if (!native) throw new Error('Native brawler detail graph has not been loaded');
  const { width, height } = viewport();
  const state = assets.state(native, ROOT);
  for (const name of HIDDEN) state.hidden.add(`${ROOT}/${name}`);
  state.text.set(`${ROOT}/title_txt`, brawler.name.toUpperCase());
  state.text.set(`${ROOT}/stat_health/label_txt`, assets.texts.TID_HERO_INFO_HEALTH);
  state.text.set(`${ROOT}/stat_health/txt`, brawler.character.Hitpoints);
  state.text.set(`${ROOT}/stat_speed/label_txt`, assets.texts.TID_HERO_INFO_HERO_SPEED);
  state.text.set(`${ROOT}/stat_speed/txt`, assets.info.speed(brawler));
  state.text.set(`${ROOT}/attack_label_txt`, assets.texts.TID_HERO_INFO_ABILITY_LABEL);
  state.text.set(`${ROOT}/super_label_txt`, assets.texts.TID_HERO_INFO_ULTI_LABEL);
  state.text.set(`${ROOT}/attack_name_txt`, assets.texts[brawler.attackCard!.TID]);
  state.text.set(`${ROOT}/super_name_txt`, assets.texts[brawler.superCard!.TID]);
  state.text.set(`${ROOT}/attack_description_txt`, assets.info.description(brawler, false) ?? '');
  state.text.set(`${ROOT}/super_description_txt`, assets.info.description(brawler, true) ?? '');
  for (const [superSkill, slots] of [[false, ATTACK_ROWS], [true, SUPER_ROWS]] as const) {
    const lines = assets.info.details(brawler, superSkill);
    slots.forEach((slot, index) => {
      const path = `${ROOT}/${slot}`, line = lines[index];
      if (!line) { state.hidden.add(path); return; }
      state.text.set(`${path}/label_txt`, line.label);
      state.text.set(`${path}/txt`, line.value);
      state.hidden.add(`${path}/info_icon`);
    });
  }
  state.actions.set(`${ROOT}/button_close`, 'close');
  return native.renderViewport(width, height, [{ name: ROOT, x: width / 2, y: height / 2 }], state);
}
