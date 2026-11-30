import type { NativeUI } from '../core/native';

const AREA = 'popup_profile/battle_card/hero_item/hero_area';

export function mountProfileActor(root: HTMLElement, canvas: HTMLCanvasElement, native: NativeUI) {
  if (native.data.source.sourceSha256 !== '5b63f69318753578672bf4c64950fab2cb9821762decd71fbceb474ffe9026b1'
    || native.data.exports.popup_profile !== 449) throw new Error('Profile actor source changed');
  const area = root.querySelector<SVGGraphicsElement>(`[data-native-path="${AREA}"]`);
  const placeholder = root.querySelector<SVGGraphicsElement>(`[data-native-path="${AREA}/hero_ph"]`);
  const ctm = area?.getScreenCTM();
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!area || !placeholder || !ctm || width <= 0 || height <= 0) {
    throw new Error('Profile actor display binding is missing');
  }
  const inverse = new DOMMatrix([ctm.a, ctm.b, ctm.c, ctm.d, ctm.e, ctm.f]).inverse();
  const values = [inverse.a, inverse.b, inverse.c, inverse.d, inverse.e, inverse.f];
  if (!values.every(Number.isFinite)) throw new Error('Profile actor display transform is singular');
  let anchor: Element = placeholder;
  while (anchor.parentNode !== area) {
    const parent = anchor.parentNode;
    if (!(parent instanceof Element) || !area.contains(parent)) throw new Error('Profile actor placeholder hierarchy changed');
    anchor = parent;
  }
  const layer = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
  layer.dataset.profileActor = '';
  layer.setAttribute('width', String(width));
  layer.setAttribute('height', String(height));
  layer.setAttribute('transform', `matrix(${values.join(' ')})`);
  anchor.after(layer);
  layer.append(canvas);
}
