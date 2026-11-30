import type { NativeUI } from '../core/native';

export function mountProfileScroll(root: HTMLElement, native: NativeUI) {
  if (native.data.source.sourceSha256 !== '5b63f69318753578672bf4c64950fab2cb9821762decd71fbceb474ffe9026b1'
    || native.data.exports.popup_profile !== 449) throw new Error('Profile scroll source changed');
  const pane = root.querySelector<HTMLElement>('.native-profile-scroll');
  const anchor = root.querySelector<SVGGraphicsElement>('[data-native-path="popup_profile/scroll_area"]');
  const parent = anchor?.parentElement as unknown as SVGGraphicsElement | null;
  const ctm = parent?.getScreenCTM();
  if (!pane || !anchor || !parent || !ctm || !parent.closest('[mask]')) {
    throw new Error('Profile scroll mask binding is missing');
  }
  const inverse = new DOMMatrix([ctm.a, ctm.b, ctm.c, ctm.d, ctm.e, ctm.f]).inverse();
  const matrix = [inverse.a, inverse.b, inverse.c, inverse.d, inverse.e, inverse.f];
  if (!matrix.every(Number.isFinite)) throw new Error('Profile scroll transform is singular');
  const layer = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
  layer.dataset.profileScroll = '';
  layer.setAttribute('width', String(root.clientWidth));
  layer.setAttribute('height', String(root.clientHeight));
  layer.setAttribute('transform', `matrix(${matrix.join(' ')})`);
  layer.style.pointerEvents = 'auto';
  anchor.after(layer);
  layer.append(pane);
}
