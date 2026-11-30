export type RewardBounds = readonly [number, number, number, number];
const f = Math.fround;
function finite32(value: number) {
  const result = f(value);
  if (!Number.isFinite(result)) throw new RangeError('Reward bounds must be finite float32 values');
  return result;
}

export function homeRewardScale(width: number, height: number, childWidth: number, childHeight: number) {
  const dimensions = [width, height, childWidth, childHeight].map(finite32);
  if (dimensions.some(value => value <= 0)) throw new RangeError('Reward dimensions must be positive');
  return Math.min(f(dimensions[1] / dimensions[3]), f(dimensions[0] / dimensions[2]));
}

export function homeRewardPosition(placeholder: RewardBounds, childAfterScale: RewardBounds) {
  const p = placeholder.map(finite32), c = childAfterScale.map(finite32);
  const axis = (first: number, second: number) => f(f(p[first] - c[first])
    + f(f(f(p[second] - p[first]) + f(c[first] - c[second])) * .5));
  return { x: axis(0, 2), y: axis(1, 3) };
}

export function fitHomeReward(placeholder: RewardBounds, child: RewardBounds) {
  const scale = homeRewardScale(placeholder[2] - placeholder[0], placeholder[3] - placeholder[1], child[2] - child[0], child[3] - child[1]);
  const scaled = child.map(value => f(f(value) * scale)) as [number, number, number, number];
  return { scale, ...homeRewardPosition(placeholder, scaled) };
}
