import { AbsoluteFill, Easing, interpolate, Interactive, useCurrentFrame } from "remotion";
import { LAPTOP, Liquid, PHONE } from "./Liquid";

const INK = "#2b1042";
const VIOLET = "#5527b8";
const PAPER = "#fbf8ff";
const PIN = "494464";
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const pop = { ...clamp, easing: Easing.spring({ damping: 13 }) };
const glide = { ...clamp, easing: Easing.bezier(0.5, 0, 0.2, 1) };

const centered: React.CSSProperties = {
  position: "absolute", display: "flex", alignItems: "center", justifyContent: "center",
  textAlign: "center", lineHeight: 1.1, whiteSpace: "nowrap",
};
const card: React.CSSProperties = { ...centered, background: PAPER, borderRadius: 999, gap: 16 };

const LinkIcon = () => (
  <svg width="50" height="50" viewBox="0 0 24 24" fill="none" stroke={VIOLET} strokeWidth="2.6" strokeLinecap="round">
    <path d="M10 14a4.500 4.500 0 0 0 6.400 0l3.200-3.200a4.500 4.500 0 0 0-6.400-6.400L12 5.600M14 10a4.500 4.500 0 0 0-6.400 0l-3.200 3.200a4.500 4.500 0 0 0 6.400 6.400L12 18.400" />
  </svg>
);

export const Demo: React.FC = () => {
  const s = useCurrentFrame() / 60;
  const percent = Math.floor(interpolate(s, [7.6, 10.5], [0, 100], clamp));

  return (
    <AbsoluteFill style={{ fontFamily: 'ui-rounded, "Arial Rounded MT Bold", system-ui', fontWeight: 700, color: INK }}>
      <Liquid />

      {/* Devices are outlines, so the liquid can be seen passing straight through them. */}
      <Interactive.Div name="Laptop" style={{ position: "absolute", left: 80, top: 210, width: 780, height: 570, border: `14px solid ${INK}`, borderRadius: 52, opacity: interpolate(s, [11.2, 11.7, 12.2, 12.7], [1, 0.35, 0.35, 1], clamp) }} />
      <Interactive.Div name="Laptop base" style={{ position: "absolute", left: 30, top: 796, width: 880, height: 30, background: INK, borderRadius: "8px 8px 30px 30px", opacity: interpolate(s, [11.2, 11.7, 12.2, 12.7], [1, 0.35, 0.35, 1], clamp) }} />
      <Interactive.Div name="Phone" style={{ position: "absolute", left: 1025, top: 170, width: 360, height: 730, border: `14px solid ${INK}`, borderRadius: 70 }} />
      <Interactive.Div name="Phone speaker" style={{ position: "absolute", left: 1155, top: 208, width: 100, height: 16, background: INK, borderRadius: 99 }} />

      {/* Laptop drop */}
      <Interactive.Div name="Drop a file" style={{ ...centered, left: LAPTOP.x - 165, top: LAPTOP.y - 60, width: 330, height: 120, fontSize: 54, opacity: interpolate(s, [0, 1.5, 1.8, 12.6, 12.95], [1, 1, 0, 0, 1], clamp) }}>Drop a file</Interactive.Div>
      <Interactive.Div name="File ready" style={{ ...centered, left: LAPTOP.x - 165, top: LAPTOP.y - 60, width: 330, height: 120, fontSize: 60, opacity: interpolate(s, [2, 2.3, 11.1, 11.35], [0, 1, 1, 0], clamp), scale: interpolate(s, [2, 2.6], [0.6, 1], pop) }}>4.2 GB</Interactive.Div>
      <Interactive.Div name="Tab closed" style={{ ...centered, left: LAPTOP.x - 200, top: LAPTOP.y - 60, width: 400, height: 120, fontSize: 58, opacity: interpolate(s, [11.6, 11.8, 12.15, 12.35], [0, 1, 1, 0], clamp) }}>Tab closed</Interactive.Div>

      {/* File */}
      <Interactive.Div
        name="File"
        style={{
          ...card, left: 120, top: 860, width: 380, height: 130, fontSize: 46, borderRadius: 34,
          translate: interpolate(s, [0.5, 1.85], ["0px 160px", "160px -370px"], glide),
          scale: interpolate(s, [1.45, 1.95], [1, 0.12], glide),
          rotate: interpolate(s, [0.5, 1.2, 1.85], ["0deg", "-7deg", "0deg"], clamp),
          opacity: interpolate(s, [0.4, 0.55, 1.85, 1.95], [0, 1, 1, 0], clamp),
        }}
      >holiday.mp4</Interactive.Div>

      {/* Link, flying from laptop to phone */}
      <Interactive.Div
        name="Link"
        style={{
          ...card, left: 120, top: 690, width: 250, height: 100, fontSize: 52,
          translate: interpolate(s, [3.2, 3.75, 4.3], ["0px -22px", "470px -420px", "960px -290px"], { ...clamp, easing: Easing.bezier(0.45, 0.1, 0.35, 1) }),
          scale: interpolate(s, [2.5, 3, 4.75, 4.87, 5.05], [0, 1, 1, 0.86, 1], pop),
          opacity: interpolate(s, [5.05, 5.3], [1, 0], clamp),
        }}
      ><LinkIcon />Link</Interactive.Div>

      {/* PIN on the laptop */}
      <Interactive.Div name="PIN on laptop" style={{ ...card, left: 440, top: 668, width: 375, height: 92, fontSize: 48, scale: interpolate(s, [2.8, 3.3], [0, 1], pop), opacity: interpolate(s, [11.1, 11.35], [1, 0], clamp) }}>PIN {PIN}</Interactive.Div>

      {/* PIN on the phone */}
      <Interactive.Div name="PIN entry" style={{ ...centered, left: 1025, top: 400, width: 360, height: 260, flexDirection: "column", gap: 30, opacity: interpolate(s, [5.2, 5.45, 6.75, 6.95], [0, 1, 1, 0], clamp), scale: interpolate(s, [6.75, 6.95], [1, 0.7], glide) }}>
        <div style={{ fontSize: 62 }}>{s < 6.45 ? "PIN" : "Unlocked"}</div>
        <div style={{ display: "flex", gap: 7 }}>
          {PIN.split("").map((digit, i) => (
            <div key={i} style={{ ...centered, position: "static", width: 46, height: 72, borderRadius: 14, fontSize: 46, background: s < 6.45 ? PAPER : VIOLET, color: s < 6.45 ? INK : PAPER, scale: interpolate(s, [5.5 + i * 0.14, 5.58 + i * 0.14, 5.75 + i * 0.14], [1, 1.16, 1], clamp) }}>
              {s > 5.5 + i * 0.14 ? digit : ""}
            </div>
          ))}
        </div>
      </Interactive.Div>

      {/* Phone drop */}
      <Interactive.Div name="Progress" style={{ ...centered, left: PHONE.x - 130, top: PHONE.y - 50, width: 260, height: 100, fontSize: 66, opacity: interpolate(s, [7.3, 7.6, 10.6, 10.75], [0, 1, 1, 0], clamp) }}>{percent}%</Interactive.Div>
      <Interactive.Div name="Saved" style={{ ...centered, left: PHONE.x - 130, top: PHONE.y - 50, width: 260, height: 100, fontSize: 60, opacity: interpolate(s, [10.7, 10.85, 12.1, 12.35], [0, 1, 1, 0], clamp), scale: interpolate(s, [10.7, 11.2], [0.6, 1], pop) }}>Saved</Interactive.Div>

      {/* Cursor */}
      <Interactive.Svg
        name="Cursor" width="76" height="76" viewBox="0 0 24 24"
        style={{
          position: "absolute", left: 0, top: 0,
          translate: interpolate(s, [0.5, 1.85, 2.4, 3.05, 3.7], ["380px 1100px", "480px 560px", "480px 560px", "250px 720px", "250px 1100px"], glide),
          scale: interpolate(s, [3, 3.1, 3.2], [1, 0.8, 1], clamp),
        }}
      >
        <path d="M5 2.500 19.500 12l-6.600 1.300L9.300 19.500Z" fill={INK} stroke={PAPER} strokeWidth="1.600" strokeLinejoin="round" />
      </Interactive.Svg>
    </AbsoluteFill>
  );
};
