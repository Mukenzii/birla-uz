import { useLayoutEffect, useRef } from "react";
import { encodeQr, makeLayout, finderRings, squircleOutline, cardRadius } from "./layout";
import { dotLight, dotScale, finderLight, logoAngle } from "./motion";

export const telegramPath = "M21.9 3.8c.3-1.4-.7-2-1.8-1.5L2 9.3c-1.4.5-1.4 1.4-.2 1.8l4.6 1.5L17 6c.5-.3.9-.1.5.3l-8.6 7.8-.3 4.7c.5 0 .7-.2 1-.5l2.2-2.1 4.8 3.6c.9.6 1.6.3 1.9-.9z";

// Family QR renderer adapted from mishanaer/qr. Keep the modules visible while scanning.
export function TelegramQr({ value, label }: { value: string; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const play = useRef<() => void>(undefined);
  useLayoutEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    const code = encodeQr(value);
    if (!element || !ctx || !code) return;
    const { cell, dots, finders, logoWidth } = makeLayout(code);
    const card = squircleOutline(0, 0, 1, cardRadius, new Path2D());
    const rings = finderRings.map(([width, radius]) =>
      squircleOutline(-width / 2, -width / 2, width, radius, new Path2D()));
    const logo = new Path2D(telegramPath);
    const style = getComputedStyle(element.parentElement!);
    const blue = style.color;
    const paper = style.getPropertyValue("--qr-paper").trim();
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let born = 0;

    function draw(age: number) {
      ctx.setTransform(element.width, 0, 0, element.height, 0, 0);
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = paper;
      ctx.fill(card);
      const ink = (light: number) => light ? `color-mix(in srgb, ${blue} ${Math.round(light * 100)}%, black)` : "black";
      for (const dot of dots) {
        const delay = age - dot.distance * 0.9;
        const scale = delay < 0 ? 1 : 0.91 + 0.09 * dotScale(delay);
        ctx.fillStyle = ink(dotLight(delay));
        ctx.beginPath();
        ctx.arc(dot.x, dot.y, cell * 0.47 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
      const color = ink(finderLight(age));
      for (const finder of finders) {
        ctx.save();
        ctx.translate(finder.x, finder.y);
        ctx.scale(cell, cell);
        rings.forEach((ring, i) => {
          ctx.fillStyle = i === 1 ? paper : color;
          ctx.fill(ring);
        });
        ctx.restore();
      }
      ctx.translate(0.5, 0.5);
      ctx.scale(logoWidth / 24, logoWidth / 24);
      ctx.scale(Math.cos(logoAngle(age)), 1);
      ctx.translate(-12, -12);
      ctx.fillStyle = blue;
      ctx.fill(logo);
    }

    function animate(now: number) {
      const age = Math.max(0, (now - born) / 1000);
      draw(age);
      if (age < 1.51) frame = requestAnimationFrame(animate);
    }
    play.current = () => {
      if (motion.matches) return;
      cancelAnimationFrame(frame);
      born = performance.now();
      frame = requestAnimationFrame(animate);
    };
    draw(2);
    return () => {
      cancelAnimationFrame(frame);
      play.current = undefined;
    };
  }, [value]);
  return (
    <button type="button" className="login-qr-code" aria-label={label} onClick={() => play.current?.()}>
      <canvas ref={canvas} width={896} height={896} />
    </button>
  );
}
