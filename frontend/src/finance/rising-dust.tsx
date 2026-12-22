/*! Adapted from https://github.com/mishanaer/joipro
MIT License

Copyright (c) 2026 mishanaer

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

*/
import { useEffect, useRef } from "react";
import "./rising-dust.css";

/** A dust mote lives this long: fades in, peaks a little past half-way, fades out. */
const PARTICLE_LIFE = 0.7
const PARTICLE_PEAK = 0.55
/** Motes are born inside the banner, this far from every edge. */
const PARTICLE_INSET = 16
/** Births per second per square pixel of that area (46 a second on the reference banner). */
const PARTICLE_DENSITY = 46 / ((394 - PARTICLE_INSET * 2) * (104 - PARTICLE_INSET * 2))
/** They rise straight up at 3–10.8 px a second. */
const PARTICLE_SPEED_MIN = 3
const PARTICLE_SPEED_RANGE = 7.8
/** Radius at birth, 0.45–1.15 px; it halves over the mote's life. */
const PARTICLE_RADIUS_MIN = 0.45
const PARTICLE_RADIUS_RANGE = 0.7
/** The most motes drawn at once, whatever count is asked for. */
const PARTICLE_MAX = 1000

type Particle = { x: number; y: number; radius: number; alpha: number }

// Mote k is born at (k + jitter) / rate and everything about it is a hash of
// k, so the motes alive at any moment need no stored state.
function hash(index: number, channel: number) {
  let value = Math.imul(index ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(channel + 1, 0xc2b2ae35)
  value = Math.imul(value ^ (value >>> 15), 0x2c1b3c6d)
  value = Math.imul(value ^ (value >>> 12), 0x297a2d39)
  return ((value ^ (value >>> 15)) >>> 0) / 4294967296
}

/** `count` is how many motes are in the air at once; omit it for the reference density. */
function particlesAt(time: number, width: number, height: number, count?: number): Particle[] {
  const spanX = width - PARTICLE_INSET * 2
  const spanY = height - PARTICLE_INSET * 2
  if (spanX <= 0 || spanY <= 0) return []
  const rate = count === undefined ? PARTICLE_DENSITY * spanX * spanY : Math.min(count, PARTICLE_MAX) / PARTICLE_LIFE
  // Also turns away NaN.
  if (!(rate > 0)) return []
  const particles: Particle[] = []
  const first = Math.floor((time - PARTICLE_LIFE) * rate) - 1
  const last = Math.floor(time * rate)
  for (let index = first; index <= last; index += 1) {
    const age = time - (index + hash(index, 0)) / rate
    if (age < 0 || age >= PARTICLE_LIFE) continue
    const progress = age / PARTICLE_LIFE
    particles.push({
      x: PARTICLE_INSET + hash(index, 1) * spanX,
      y: PARTICLE_INSET + hash(index, 2) * spanY - (PARTICLE_SPEED_MIN + hash(index, 3) * PARTICLE_SPEED_RANGE) * age,
      radius: (PARTICLE_RADIUS_MIN + hash(index, 4) * PARTICLE_RADIUS_RANGE) * (1 - progress / 2),
      alpha: progress < PARTICLE_PEAK ? progress / PARTICLE_PEAK : (1 - progress) / (1 - PARTICLE_PEAK),
    })
  }
  return particles
}


export function RisingDust() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let visible = false;
    let width = 0, height = 0;
    const draw = (time: number) => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = "#fff";
      for (const p of particlesAt(time / 1000, width, height)) {
        ctx.globalAlpha = p.alpha;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!reduced.matches) frame = requestAnimationFrame(draw);
    };
    const update = () => {
      cancelAnimationFrame(frame);
      if (!visible || document.hidden) return;
      const ratio = window.devicePixelRatio || 1;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw(reduced.matches ? 0 : performance.now());
    };
    const resize = new ResizeObserver(update);
    const view = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    resize.observe(canvas);
    view.observe(canvas);
    reduced.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      view.disconnect();
      reduced.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return <canvas className="rising-dust" ref={ref} aria-hidden="true" />;
}
