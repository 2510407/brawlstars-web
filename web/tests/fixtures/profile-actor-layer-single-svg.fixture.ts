import { NativeUI } from '../../src/ui/core/native';
import { nativeViewport } from '../../src/ui/core/native-viewport';
import { mountProfileActor } from '../../src/ui/profile/profile-actor-layer';

declare global {
  interface Window {
    __profileActorFixture?: {
      ready: boolean;
      render(rootFrame: string, cardFrame: string, mode: 'none' | 'transparent' | 'magenta'): void;
      decodeImages(): Promise<void>;
    };
  }
}

const native = await NativeUI.load('profile');
let canvas: HTMLCanvasElement | null = null;

function render(rootFrame: string, cardFrame: string, mode: 'none' | 'transparent' | 'magenta') {
  const stage = document.querySelector<HTMLElement>('#stage');
  const art = document.querySelector<HTMLElement>('#art');
  if (!stage || !art) throw new Error('Single-SVG profile fixture stage is missing');
  canvas?.remove();
  canvas = null;
  const { width, height } = nativeViewport(innerWidth, innerHeight);
  const state = { frames: new Map([
    ['popup_profile', rootFrame],
    ['popup_profile/battle_card', cardFrame],
  ]) };
  art.innerHTML = native.renderViewport(width, height, [{ name: 'popup_profile', x: width / 2, y: height / 2 }], state);
  if (mode === 'none') return;

  const actorCanvas = document.createElement('canvas');
  canvas = actorCanvas;
  actorCanvas.id = 'game';
  actorCanvas.width = innerWidth;
  actorCanvas.height = innerHeight;
  actorCanvas.style.width = '100%';
  actorCanvas.style.height = '100%';
  document.body.append(actorCanvas);
  if (mode === 'magenta') {
    const context = actorCanvas.getContext('2d');
    if (!context) throw new Error('Could not create the test-only 2D canvas');
    context.fillStyle = '#ff00ff';
    context.fillRect(0, 0, actorCanvas.width, actorCanvas.height);
  }
  mountProfileActor(stage, actorCanvas, native);
}

async function decodeImages() {
  const stage = document.querySelector<HTMLElement>('#stage');
  if (!stage) throw new Error('Single-SVG profile fixture stage is missing');
  await Promise.all([...new Set([...stage.querySelectorAll<SVGImageElement>('image')]
    .map(image => image.getAttribute('href')).filter((href): href is string => !!href))]
    .map(async href => {
      const image = new Image(); image.src = new URL(href, document.baseURI).href;
      await image.decode();
    }));
  await document.fonts?.ready;
}

window.__profileActorFixture = { ready: true, render, decodeImages };
