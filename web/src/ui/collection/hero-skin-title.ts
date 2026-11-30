import type { Row } from '../../game/core/types';

export function heroSkinTitleTid(skin: Row) {
  return skin.ShopTID || undefined;
}

export function decodeHeroSkinTitle(text: string) {
  return text.replace(/\\n/g, '\n');
}
