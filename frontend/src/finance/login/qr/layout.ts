// Adapted from mishanaer/qr e4f2bbc. See NOTICE.txt.
import { encode, type QrCodeGenerateResult } from "uqr";


export const cardRadius = 0.173;
export const finderRings = [[7, 3], [5.6, 2.04], [3.3, 1]] as const;

export function encodeQr(value: string) {
  try {
    return encode(Array.from(new TextEncoder().encode(value)), {
      ecc: "H",
      minVersion: 4,
      maskPattern: 4,
      border: 0,
    });
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

export function makeLayout(image: QrCodeGenerateResult) {
  const n = image.size;
  const inset = 4 / (n + 8);
  const cell = (1 - 2 * inset) / n;
  // Bound the covered data area even when a longer value needs a denser matrix.
  const clear = 9;
  const start = (n - clear) / 2;
  // The encoder stores modules by row.
  const dots = Array.from({ length: n }, (_, c) =>
    image.data.flatMap((row, r) => {
      if (
        !row[c] ||
        (r < 7 && (c < 7 || c >= n - 7)) ||
        (c < 7 && r >= n - 7) ||
        (r >= start && r < start + clear && c >= start && c < start + clear)
      )
        return [];
      const x = inset + (c + 0.5) * cell;
      const y = inset + (r + 0.5) * cell;
      return [
        {
          x,
          y,
          distance: Math.hypot(x - 0.5, y - 0.5),
        },
      ];
    }),
  ).flat();
  const finders = [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ].map(([c, r]) => {
    const x = inset + (c + 3.5) * cell + cell * 0.104;
    const y = inset + (r + 3.5) * cell + cell * 0.104;
    return { x, y };
  });
  return { cell, dots, logoWidth: (clear - 3) * cell, finders };
}

type Outline = Pick<Path2D, "moveTo" | "lineTo" | "quadraticCurveTo" | "closePath">;

// The card and all three layers of each finder use the same continuous corner.
export function squircleOutline<T extends Outline>(
  left: number,
  top: number,
  side: number,
  radius: number,
  path: T,
) {
  const power = 2 / 3.264;
  const right = left + side;
  const bottom = top + side;
  path.moveTo(right - radius, top);
  for (const [quadrant, [cx, cy]] of [
    [right - radius, top + radius],
    [right - radius, bottom - radius],
    [left + radius, bottom - radius],
    [left + radius, top + radius],
  ].entries()) {
    for (let step = 0; step <= 32; step++) {
      const angle = ((quadrant - 1 + step / 32) * Math.PI) / 2;
      const x = Math.cos(angle),
        y = Math.sin(angle);
      path.lineTo(
        cx + radius * Math.sign(x) * Math.abs(x) ** power,
        cy + radius * Math.sign(y) * Math.abs(y) ** power,
      );
    }
  }
  path.closePath();
  return path;
}
