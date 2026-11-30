import type { Row } from '../../game/core/types';
import type { NativeUI } from '../core/native';

export const BUFFIES_BUILD = {
  apk: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88',
  scene: '8afcac5efb93f74d290e7337b8dfca75abc471ab4a64bd88f31b4487204b2cea',
  icons: '9f54d2067fe07aa6e724b8e8f3c7821b32b24bf4f730b505be48e2094297a9da',
  common: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  portraits: '88773865ee4e26947de886eb49cc5c18ed1a85d4fdc81829f9409124a07fcf3d',
  tabIcons: { 'sc/emoji_1.sc': 'a2548ae10a8012c65f004a2609bf68aaf2876c435d2a0b1c2ee2624aeee108c4', 'sc/emoji_2.sc': '9d6ac5a9f6bd608b09b13d930a00a2126e1a600b380480aa6fcd2d0a2c7801c3' },
  data: 'b5c3c3ca03c69dda262b694fdb41b1f25bb6f522212f166ddce3f1f4faef657b',
  shopSetting: 191, clawSetting: 194, trophyFallback: 1000, paymentSetting: 192, paymentMarker: 73,
  cardTypes: { 13: 'gadget', 15: 'star_power', 16: 'hypercharge' },
} as const;

export interface BuffiesMachine {
  Name: string; Characters: string[]; BlingSkins: string[]; BlingIconExportName: string[];
  GachaPrice: string[]; FallbackForDonation: string[]; BuddyCards: string[]; PurchasePrice: string[];
  CardIconExportName: string[]; BuddySkin: string[]; InfoPopupSfx: string[];
  SkinGachaPrice: string; ShopScreen: string; ClawScreen: string; ClawMachinePanelExportName: string;
  BlingClawScreen: string; BlingMachinePanelExportName: string; ClawJoystickExportName: string;
  ClawButtonExportName: string; BlingClawJoystickExportName: string; BlingClawButtonExportName: string; Disabled: string;
}
export interface BuffiesData {
  apkSha256: string; sourceSha256: string; machines: BuffiesMachine[];
  cards: Record<string, Row>; characters: Record<string, Row>; tabIcons: Record<string, Row>;
  configs: Record<string, { custom?: { float: Record<string, number>; vector2: Record<string, [number, number]> } }>;
}
export interface BuffiesAssets { native: NativeUI; icons: NativeUI; common: NativeUI; clawCommon: NativeUI; portraits: NativeUI; tabIcons: Record<string, NativeUI>; data: BuffiesData }

export function validateBuffies({ native, icons, common, clawCommon, portraits, tabIcons, data }: BuffiesAssets) {
  for (const [graph, hash] of [[native, BUFFIES_BUILD.scene], [icons, BUFFIES_BUILD.icons], [common, BUFFIES_BUILD.common], [clawCommon, BUFFIES_BUILD.common], [portraits, BUFFIES_BUILD.portraits]] as const) {
    if (graph.data.source.sourceSha256 !== hash || graph.data.source.unresolved.length) throw new Error('Buffies display graph belongs to a different or incomplete build');
  }
  for (const name of ['popover_text_center', 'price_button2']) if (!(name in clawCommon.data.exports)) throw new Error(`Claw confirmation root is missing: ${name}`);
  for (const [source, hash] of Object.entries(BUFFIES_BUILD.tabIcons)) {
    const graph = tabIcons[source];
    if (!graph || graph.data.source.sourceSha256 !== hash || graph.data.source.unresolved.length) throw new Error('Buffies emotes belong to a different or incomplete build');
  }
  if (data.apkSha256 !== BUFFIES_BUILD.apk || data.sourceSha256 !== BUFFIES_BUILD.scene
      || data.machines.length !== 11 || Object.keys(data.cards).length !== 99 || Object.keys(data.characters).length !== 33) throw new Error('Buffies catalogue is incomplete or belongs to a different build');
  const roots = ['buddy_shop_locked_screen_center', 'buddy_shop_info_screen_center', 'buddy_shopcollected_trio', 'buddy_shop_tab', 'buddy_shop_screen_center', 'buddy_shop_screen_hud_top_left', 'buddy_shop_screen_hud_top_right'];
  for (const name of roots) if (!(name in native.data.exports)) throw new Error(`Buffies source root is missing: ${name}`);
  const names = new Set<string>();
  for (const machine of data.machines) {
    if (names.has(machine.Name) || machine.Characters.length !== 3 || machine.BuddyCards.length !== 9
        || machine.CardIconExportName.length !== 9 || machine.PurchasePrice.length !== 9
        || !(machine.ClawMachinePanelExportName in native.data.exports)) throw new Error(`Buffies machine is incomplete: ${machine.Name}`);
    names.add(machine.Name);
    for (const name of machine.Characters) {
      const character = data.characters[name];
      if (!character || !(character.IconExportName + '_small' in portraits.data.exports)) throw new Error(`Buffies character portrait is missing: ${name}`);
      const picto = data.tabIcons[name];
      if (!picto || picto.Character !== name || picto.IsPicto !== 'TRUE' || !tabIcons[picto.IconSWF]?.data.exports[picto.IconExportName]) throw new Error(`Buffies character pictogram is missing: ${name}`);
    }
    machine.BuddyCards.forEach((name, index) => {
      const card = data.cards[name];
      if (!card || !(card.MetaType in BUFFIES_BUILD.cardTypes) || !machine.Characters.includes(card.Target)
          || card.IconExportName !== machine.CardIconExportName[index] || !(card.IconExportName in icons.data.exports)) throw new Error(`Buffies card is incomplete: ${name}`);
    });
  }
}

export function buffiesEntry(trophies: number, ownedBuffieCount: number, hasBuddyBlingSkin: boolean, threshold: number = BUFFIES_BUILD.trophyFallback) {
  if (![trophies, ownedBuffieCount, threshold].every(v => Number.isSafeInteger(v) && v >= 0) || typeof hasBuddyBlingSkin !== 'boolean') throw new Error('Invalid Buffies account snapshot');
  return trophies >= threshold || ownedBuffieCount > 0 || hasBuddyBlingSkin;
}

export function buffiesRequiresPayment(setting192: number, marker73: number) {
  if (![setting192, marker73].every(Number.isSafeInteger)) throw new Error('Invalid Buffies payment snapshot');
  return setting192 === 1 || marker73 !== 0;
}
