import { AbsoluteFill, Easing, interpolate, Interactive, useCurrentFrame } from "remotion";
import { LAPTOP, World } from "./World";

const INK = "#2f357f";
const BLUE = "#464cb8";
const PIN = "494464";
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const pop = { ...clamp, easing: Easing.spring({ damping: 13 }) };
const glide = { ...clamp, easing: Easing.bezier(0.5, 0, 0.2, 1) };

const centered: React.CSSProperties = {
  position: "absolute", display: "flex", alignItems: "center", justifyContent: "center",
  textAlign: "center", lineHeight: 1.1, whiteSpace: "nowrap",
};
const card: React.CSSProperties = { ...centered, background: "#fff", borderRadius: 999, gap: 16 };

export const Demo: React.FC = () => {
  const s = useCurrentFrame() / 60;
  const percent = Math.floor(interpolate(s, [7.5, 10], [0, 100], clamp));
  const sway = Math.sin((s / 13) * Math.PI * 2);

  return (
    <AbsoluteFill style={{ fontFamily: '"DIN Alternate", Bahnschrift, system-ui', fontWeight: 700, color: INK, background: `linear-gradient(${120 + sway * 14}deg, #a7a6e7, #8fcae9 ${52 + sway * 8}%, #deb6e7)` }}>
      {/* Devices are outlines, so the plane can be seen leaving one and reaching the other. */}
      <Interactive.Div name="Laptop" style={{ position: "absolute", left: 80, top: 190, width: 780, height: 570, border: `12px solid ${INK}`, borderRadius: 46, background: "rgba(255,255,255,.16)", opacity: interpolate(s, [11.1, 11.5, 12.2, 12.6], [1, 0.3, 0.3, 1], clamp) }} />
      <Interactive.Div name="Laptop base" style={{ position: "absolute", left: 30, top: 774, width: 880, height: 26, background: INK, borderRadius: "8px 8px 28px 28px", opacity: interpolate(s, [11.1, 11.5, 12.2, 12.6], [1, 0.3, 0.3, 1], clamp) }} />
      <Interactive.Div name="Phone" style={{ position: "absolute", left: 1025, top: 170, width: 360, height: 730, border: `12px solid ${INK}`, borderRadius: 66, background: "rgba(255,255,255,.16)" }} />
      <Interactive.Div name="Phone speaker" style={{ position: "absolute", left: 1160, top: 204, width: 90, height: 13, background: INK, borderRadius: 99 }} />

      <World />

      <Interactive.Div name="Drop a file" style={{ ...centered, left: LAPTOP.x - 140, top: LAPTOP.y - 60, width: 280, height: 120, fontSize: 46, opacity: interpolate(s, [0, 1.5, 1.8, 12.7, 12.98], [1, 1, 0, 0, 1], clamp) }}>Drop a file</Interactive.Div>
      <Interactive.Div name="Tab closed" style={{ ...centered, left: LAPTOP.x - 200, top: LAPTOP.y - 60, width: 400, height: 120, fontSize: 62, opacity: interpolate(s, [11.5, 11.75, 12.05, 12.25], [0, 1, 1, 0], clamp) }}>Tab closed</Interactive.Div>

      <Interactive.Div
        name="File"
        style={{
          ...card, left: 120, top: 860, width: 360, height: 120, fontSize: 50, borderRadius: 26,
          translate: interpolate(s, [0.5, 1.85], ["0px 160px", "170px -380px"], glide),
          scale: interpolate(s, [1.45, 1.95], [1, 0.25], glide),
          rotate: interpolate(s, [0.5, 1.2, 1.85], ["0deg", "-7deg", "0deg"], clamp),
          opacity: interpolate(s, [0.4, 0.55, 1.85, 1.95], [0, 1, 1, 0], clamp),
        }}
      >holiday.mp4</Interactive.Div>

      <Interactive.Div
        name="Link"
        style={{
          ...card, left: 120, top: 640, width: 220, height: 92, fontSize: 52, color: "#fff", background: BLUE,
          translate: interpolate(s, [3.2, 3.75, 4.3], ["0px 0px", "470px -400px", "975px -240px"], { ...clamp, easing: Easing.bezier(0.45, 0.1, 0.35, 1) }),
          scale: interpolate(s, [2.5, 3, 4.75, 4.87, 5.05], [0, 1, 1, 0.86, 1], pop),
          opacity: interpolate(s, [5.05, 5.3], [1, 0], clamp),
        }}
      >Link</Interactive.Div>
      <Interactive.Div name="PIN on laptop" style={{ ...card, left: 470, top: 640, width: 350, height: 92, fontSize: 50, scale: interpolate(s, [2.8, 3.3], [0, 1], pop), opacity: interpolate(s, [6.6, 6.9], [1, 0], clamp) }}>PIN {PIN}</Interactive.Div>

      <Interactive.Div name="PIN entry" style={{ ...centered, left: 1025, top: 400, width: 360, height: 260, flexDirection: "column", gap: 30, opacity: interpolate(s, [5.2, 5.45, 6.8, 7], [0, 1, 1, 0], clamp) }}>
        <div style={{ fontSize: 64 }}>{s < 6.45 ? "PIN" : "Unlocked"}</div>
        <div style={{ display: "flex", gap: 7 }}>
          {PIN.split("").map((digit, i) => (
            <div key={i} style={{ ...centered, position: "static", width: 46, height: 72, borderRadius: 12, fontSize: 48, background: s < 6.45 ? "#fff" : BLUE, color: s < 6.45 ? INK : "#fff", scale: interpolate(s, [5.5 + i * 0.14, 5.58 + i * 0.14, 5.75 + i * 0.14], [1, 1.16, 1], clamp) }}>
              {s > 5.5 + i * 0.14 ? digit : ""}
            </div>
          ))}
        </div>
      </Interactive.Div>
      <Interactive.Div name="Progress" style={{ ...centered, left: 1055, top: 480, width: 300, height: 120, fontSize: 92, opacity: interpolate(s, [7.3, 7.6, 9.85, 10.05], [0, 1, 1, 0], clamp) }}>{percent}%</Interactive.Div>

      <Interactive.Svg
        name="Cursor" width="76" height="76" viewBox="0 0 24 24"
        style={{
          position: "absolute", left: 0, top: 0,
          translate: interpolate(s, [0.5, 1.85, 2.4, 3.05, 3.7], ["360px 1100px", "490px 530px", "490px 530px", "230px 680px", "230px 1100px"], glide),
          scale: interpolate(s, [3, 3.1, 3.2], [1, 0.8, 1], clamp),
        }}
      >
        <path d="M5 2.500 19.500 12l-6.600 1.300L9.300 19.500Z" fill={INK} stroke="#fff" strokeWidth="1.600" strokeLinejoin="round" />
      </Interactive.Svg>
    </AbsoluteFill>
  );
};
