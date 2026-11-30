export const NATIVE_VIEWPORT = {
  width: 1024,
  minimumHeight: 576,
  heightReciprocalBits: 0x3ae38e39,
} as const;
const HEIGHT_RECIPROCAL = new Float32Array(new Uint32Array([NATIVE_VIEWPORT.heightReciprocalBits]).buffer)[0];
const f = Math.fround;

export function nativeViewport(width: number, height: number, left = 0, right = 0) {
  if (![width, height, left, right].every(Number.isSafeInteger) || width <= 0 || height <= 0
      || left < 0 || right < 0 || left + right >= width) throw new Error('Invalid native viewport dimensions');
  const widthScale = f((width - left - right) / NATIVE_VIEWPORT.width);
  const scale = Math.ceil(f(f(height) / widthScale)) < NATIVE_VIEWPORT.minimumHeight
    ? f(f(height) * HEIGHT_RECIPROCAL) : widthScale;
  return { width: Math.ceil(f(f(width) / scale)), height: Math.ceil(f(f(height) / scale)), scale };
}
