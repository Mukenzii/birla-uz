// Adapted from mishanaer/qr e4f2bbc. See NOTICE.txt.
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const fade = (age: number, start: number, end: number) =>
  1 - clamp((age - start) / (end - start)) ** 3;
export function dotScale(age: number) {
  return (1 - Math.cos(Math.PI * clamp(age / 0.29))) / 2;
}
export function dotLight(age: number) {
  return clamp((age - 0.075) / 0.058) * fade(age, 0.16, 0.377);
}

export function finderLight(age: number) {
  return clamp((age - 0.48) / 0.23) ** 1.12 * fade(age, 0.833, 1.504);
}

// Time in seconds, angle in degrees and angular velocity in degrees/second.
// A shared tangent at each measured pose keeps rapid turns and the final stop smooth.
const spin = [
  [0, 0, 0],
  [0.027, 8, 510],
  [0.045, 34, 1600],
  [0.076, 90, 1980],
  [0.116, 180, 2130],
  [0.146, 240, 1770],
  [0.165, 270, 1580],
  [0.221, 360, 1440],
  [0.278, 435, 980],
  [0.296, 450, 840],
  [0.399, 540, 860],
  [0.445, 579, 650],
  [0.547, 630, 400],
  [0.696, 678, 260],
  [0.808, 702, 110],
  [1.065, 720, 0],
];
export function logoAngle(age: number) {
  const next = spin.findIndex(([time]) => time > age);
  if (next < 1) return 0;
  const [start, from, initialSpeed] = spin[next - 1];
  const [end, to, finalSpeed] = spin[next];
  const duration = end - start;
  const u = (age - start) / duration;
  const degrees =
    mix(from, to, u * u * (3 - 2 * u)) +
    u * (1 - u) * duration * ((1 - u) * initialSpeed - u * finalSpeed);
  return (degrees * Math.PI) / 180;
}
