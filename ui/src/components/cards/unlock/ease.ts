export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** Smoothstep from a to b. */
export const smooth = (a: number, b: number, x: number) => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
export const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3.4;
