export type Vec3 = readonly [number, number, number];

export interface ScrollTween {
  readonly starts: Vec3;
  readonly targets: Vec3;
  readonly duration: number;
  readonly elapsed: number;
  readonly active: boolean;
  readonly value: Vec3;
}

const f32 = Math.fround;
const bitsBuffer = new ArrayBuffer(4);
const bitsView = new DataView(bitsBuffer);

function float32Bits(value: number): number {
  bitsView.setFloat32(0, value, false);
  return bitsView.getUint32(0, false);
}

function decodeFloat32(bits: number): { significand: bigint; exponent: number; negative: boolean } {
  const exponentBits = (bits >>> 23) & 0xff;
  const fraction = bits & 0x7fffff;
  return {
    significand: BigInt(exponentBits === 0 ? fraction : fraction | 0x800000),
    exponent: exponentBits === 0 ? -149 : exponentBits - 150,
    negative: (bits >>> 31) !== 0,
  };
}

function roundedQuotient(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const twiceRemainder = remainder * 2n;
  return twiceRemainder > denominator || (twiceRemainder === denominator && (quotient & 1n) !== 0n)
    ? quotient + 1n : quotient;
}

function roundExactToFloat32(signedInteger: bigint, exponent: number): number {
  if (signedInteger === 0n) return 0;
  const negative = signedInteger < 0n;
  const magnitude = negative ? -signedInteger : signedInteger;
  const topBit = magnitude.toString(2).length - 1;
  let unbiasedExponent = topBit + exponent;
  let encoded: number;

  if (unbiasedExponent >= -126) {
    const shift = topBit - 23;
    let significand = shift > 0
      ? roundedQuotient(magnitude, 1n << BigInt(shift))
      : magnitude << BigInt(-shift);
    if (significand === 0x1000000n) {
      significand >>= 1n;
      unbiasedExponent++;
    }
    if (unbiasedExponent > 127) encoded = 0x7f800000;
    else encoded = ((unbiasedExponent + 127) << 23) | Number(significand - 0x800000n);
  } else {
    const unitShift = exponent + 149;
    const subnormal = unitShift >= 0
      ? magnitude << BigInt(unitShift)
      : roundedQuotient(magnitude, 1n << BigInt(-unitShift));
    encoded = subnormal >= 0x800000n ? 0x00800000 : Number(subnormal);
  }
  return bitsView.setUint32(0, encoded | (negative ? 0x80000000 : 0), false), bitsView.getFloat32(0, false);
}

export function fusedMultiplyAdd32(a: number, b: number, c: number): number {
  for (const value of [a, b, c]) {
    if (!Number.isFinite(value) || !Number.isFinite(f32(value))) {
      throw new RangeError('FMA operands must be finite float32 values');
    }
  }
  const ab = decodeFloat32(float32Bits(a));
  const bb = decodeFloat32(float32Bits(b));
  const cb = decodeFloat32(float32Bits(c));
  let product = ab.significand * bb.significand;
  if (ab.negative !== bb.negative) product = -product;
  let addend = cb.significand;
  if (cb.negative) addend = -addend;
  const productExponent = ab.exponent + bb.exponent;
  const commonExponent = Math.min(productExponent, cb.exponent);
  const exact = (product << BigInt(productExponent - commonExponent))
    + (addend << BigInt(cb.exponent - commonExponent));
  if (exact === 0n && (ab.significand === 0n || bb.significand === 0n) && cb.significand === 0n
      && (ab.negative !== bb.negative) && cb.negative) {
    return -0;
  }
  return roundExactToFloat32(exact, commonExponent);
}

function checkedFloat32(value: number, label: string): number {
  const rounded = f32(value);
  if (!Number.isFinite(value) || !Number.isFinite(rounded)) {
    throw new RangeError(`${label} must be a finite float32 value`);
  }
  return rounded;
}

function tuple(values: Vec3, label: string): Vec3 {
  return [
    checkedFloat32(values[0], `${label}[0]`),
    checkedFloat32(values[1], `${label}[1]`),
    checkedFloat32(values[2], `${label}[2]`),
  ];
}

export function createScrollTween(starts: Vec3, targets: Vec3, duration: number): ScrollTween {
  return {
    starts: tuple(starts, 'starts'),
    targets: tuple(targets, 'targets'),
    duration: checkedFloat32(duration, 'duration'),
    elapsed: 0,
    active: true,
    value: tuple(starts, 'starts'),
  };
}

export function stepScrollTween(tween: ScrollTween, delta: number): ScrollTween {
  if (!tween.active) return tween;
  const dt = checkedFloat32(delta, 'delta');
  const elapsed = f32(tween.elapsed + dt);
  if (!Number.isFinite(elapsed)) throw new RangeError('elapsed update must remain finite');
  if (elapsed >= tween.duration) {
    return { ...tween, elapsed: 0, active: false, value: tween.targets };
  }

  const complement = f32(1 - f32(elapsed / tween.duration));
  const ease = fusedMultiplyAdd32(-complement, complement, 1);
  const value = [0, 1, 2].map(i => {
    const start = tween.starts[i]!, target = tween.targets[i]!;
    return fusedMultiplyAdd32(f32(target - start), ease, start);
  }) as unknown as Vec3;
  if (!value.every(Number.isFinite)) throw new RangeError('interpolated value must remain finite');
  return { ...tween, elapsed, active: true, value };
}
