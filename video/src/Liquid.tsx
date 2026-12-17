import { useLayoutEffect, useRef } from "react";
import { Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { createPainter } from "../../public/liquid.js";

export const LAPTOP = { x: 470, y: 490, r: 165 };
export const PHONE = { x: 1205, y: 545 };

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const spring = { ...clamp, easing: Easing.spring({ damping: 11 }) };
const smooth = { ...clamp, easing: Easing.bezier(0.5, 0, 0.2, 1) };

export const Liquid: React.FC = () => {
  const ref = useRef<HTMLCanvasElement>(null);
  const paint = useRef<ReturnType<typeof createPainter>>(null);
  const s = useCurrentFrame() / 60;
  const { width, height, durationInFrames } = useVideoConfig();

  useLayoutEffect(() => {
    paint.current ??= createPainter(ref.current!);
    if (!paint.current) throw new Error("WebGL is unavailable, so the drops cannot be drawn");

    // Closes with the tab at 11.2 s, then forms again so the last frame meets the first.
    const main = LAPTOP.r
      * interpolate(s, [11.2, 11.8], [1, 0], smooth)
      + LAPTOP.r * interpolate(s, [12.2, 13], [0, 1], spring)
      + interpolate(s, [1.9, 2.05, 2.9], [0, 18, 0], { ...clamp, easing: Easing.inOut(Easing.ease) });
    const file = interpolate(s, [1.5, 1.9, 2.3], [0, 46, 0], clamp);
    const phone = interpolate(s, [6.9, 7.6], [0, 92], spring)
      + interpolate(s, [7.6, 10.5], [0, 40], clamp)
      - interpolate(s, [12.1, 12.8], [0, 132], smooth);

    const stream = interpolate(s, [7.3, 7.9, 10.2, 10.8], [0, 1, 1, 0], clamp);
    // Swellings travel along a continuous stream, so it reads as flowing and not as separate beads.
    const beads = Array.from({ length: 18 }, (_, i) => {
      const t = i / 17;
      return [
        interpolate(t, [0, 1], [LAPTOP.x + 130, PHONE.x - 60]),
        interpolate(t, [0, 1], [LAPTOP.y, PHONE.y]) + Math.sin(t * Math.PI) * 52 + Math.sin(t * 7 - s * 5) * 8,
        stream * (25 + 15 * Math.sin(t * 13 - s * 8)),
      ];
    });

    paint.current({
      width, height, scale: 1,
      // Swings back and forth, so the background loops without a jump.
      time: 3 * Math.sin((s * 60 / durationInFrames) * Math.PI * 2),
      radius: LAPTOP.r,
      drops: [
        [LAPTOP.x, LAPTOP.y, main],
        [interpolate(s, [1.2, 2], [300, LAPTOP.x], smooth), interpolate(s, [1.2, 2], [760, LAPTOP.y + 40], smooth), file],
        [PHONE.x, PHONE.y, phone],
        ...beads,
      ].filter((d) => d[2] > 0.5),
      ring: s > 10.7 ? [PHONE.x, PHONE.y, s - 10.7] : [LAPTOP.x, LAPTOP.y, s > 1.95 ? s - 1.95 : 10],
    });
  });

  return <canvas ref={ref} width={width} height={height} style={{ position: "absolute", inset: 0 }} />;
};
