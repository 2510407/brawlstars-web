/** WebGL readback rows are bottom-up and composited RGBA is premultiplied.
 * ImageData wants top-down straight-alpha RGBA. Reuse caller-owned buffers.
 */
export function copyCanvasRGBA(source: Uint8Array, target: Uint8ClampedArray, width: number, height: number) {
  const stride = width * 4;
  if (source.length !== stride * height || target.length !== source.length) throw new RangeError('Invalid RGBA readback size');
  for (let row = 0; row < height; row++) {
    const start = (height - row - 1) * stride;
    target.set(source.subarray(start, start + stride), row * stride);
  }
  for (let i = 0; i < target.length; i += 4) {
    const alpha = target[i + 3];
    if (alpha > 0 && alpha < 255) {
      const unpremultiply = 255 / alpha;
      target[i] = Math.round(target[i] * unpremultiply);
      target[i + 1] = Math.round(target[i + 1] * unpremultiply);
      target[i + 2] = Math.round(target[i + 2] * unpremultiply);
    }
  }
}
