import { viewport, type NativeAssets } from '../shell/native-assets';
import type { Profile } from '../../platform/profile/profile';
import { settingsAudioLevel, settingsSliderGeometry, settingsSliderX, type AudioChannel } from './settings-layout';
import { escape } from '../core/icons';

export function settingsPanelState(assets: NativeAssets, profile: Profile) {
  const state = assets.state(assets.settingsUI, 'settings_popup'), p = 'settings_popup/';
  for (const name of ['button_sfx', 'button_music', 'friends_bg', 'TID_SETTINGS_LOCATION',
    'button_fb_connect', 'button_google_connect', 'button_legal_jp', 'button_birthday',
    'button_random_reward_rates', 'button_companion', 'TID_COMPANION_TOGGLE',
    'button_ads', 'TID_SETTINGS_CONSENT_CHOICES', 'button_personalized_offers',
    'button_info_personalized_offers', 'TID_PERSONALIZED_OFFERS', 'button_privacy_settings',
    'button_thirdparty', 'button_api', 'player_id_txt']) state.hidden.add(p + name);
  state.hidden.add(p + 'button_faq/number_of_entrys');
  state.text.set(p + 'button_language/Text', 'English');
  state.text.set(p + 'button_country/Text', '—');
  state.text.set(p + 'title_scstore_txt', assets.texts.TID_SETTINGS_SC_STORE_TITLE ?? '');
  state.text.set(p + 'button_mute_settings/TID_SETTINGS_JP_LEGAL_NOTICE', assets.texts.TID_SETTINGS_MUTE_SETTINGS_BUTTON);
  state.frames.set(p + 'button_haptics', profile.haptics ? 'active' : 'inactive');
  state.text.set(p + 'button_haptics/text_on', assets.texts.TID_SETTINGS_ON);
  state.text.set(p + 'button_haptics/text_off', assets.texts.TID_SETTINGS_OFF);
  state.actions.set(p + 'button_haptics', 'settings-haptics');
  state.actions.set(p + 'button_mute_settings', 'social-settings');
  state.actions.set(p + 'button_edit_controls', 'controls');
  state.actions.set(p + 'button_credits', 'credits');
  state.frames.set(p + 'button_sc_id', 'active');
  state.actions.set(p + 'button_sc_id', 'settings-unavailable:button_sc_id');
  for (const name of ['button_country', 'button_language', 'button_parentsguide',
    'button_terms', 'button_privacy', 'button_faq', 'button_receipts']) {
    state.actions.set(p + name, `settings-unavailable:${name}`);
  }
  for (const channel of ['sound', 'music'] as const) {
    const value = settingsAudioLevel(profile, channel), geometry = settingsSliderGeometry(assets.settingsUI, channel);
    state.transforms.set(p + `slider_${channel}`, [1, 0, 0, 1, settingsSliderX(geometry, value), geometry.y]);
    state.frames.set(p + `icon_${channel}_off`, value > 0 ? 'idle' : 'max');
    state.frames.set(p + `icon_${channel}_on`, value > 0 ? 'max' : 'idle');
    state.actions.set(p + `icon_${channel}_off`, `settings-audio:${channel}:0`);
    state.actions.set(p + `icon_${channel}_on`, `settings-audio:${channel}:100`);
  }
  return state;
}

export function settingsPanelArt(assets: NativeAssets, profile: Profile, width: number, height: number) {
  return assets.settingsUI.renderViewport(width, height,
    [{ name: 'settings_popup', x: width / 2, y: height / 2 }], settingsPanelState(assets, profile));
}

export function settingsPanelInputs(assets: NativeAssets, profile: Profile, width: number, height: number) {
  const sliders = (['sound', 'music'] as AudioChannel[]).map(channel => {
    const g = settingsSliderGeometry(assets.settingsUI, channel), label = assets.texts[channel === 'sound' ? 'TID_SETTINGS_SFX' : 'TID_SETTINGS_MUSIC'];
    const w = g.right - g.left + g.handleWidth;
    return `<foreignObject x="${width / 2 + g.left - g.handleWidth / 2}" y="${height / 2 + g.y - 32}" width="${w}" height="64"><input xmlns="http://www.w3.org/1999/xhtml" class="native-settings-range" type="range" min="0" max="100" step="1" value="${settingsAudioLevel(profile, channel)}" aria-label="${escape(label)}" data-setting="${channel}Volume" style="--settings-thumb-width:${g.handleWidth}px"/></foreignObject>`;
  }).join('');
  const { scale } = viewport();
  return `<svg class="native-scene native-settings-inputs" viewBox="0 0 ${innerWidth / scale} ${innerHeight / scale}" preserveAspectRatio="none">${sliders}</svg>`;
}
