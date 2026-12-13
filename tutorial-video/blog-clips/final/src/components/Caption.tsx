import { Easing, Interactive, interpolate, useCurrentFrame } from "remotion";
import { C, SANS } from "../theme";
import { Gesture, type IconName } from "./Icons";

export type CaptionSpec = { at: number; until: number; text: string; icon: IconName; keys?: string[]; pos?: "bottom" | "top" | "topleft" | "bottomleft" };

/** One instruction, as "**Click** a dot": the bold word is the action. Words rise in one by one. */
export const Caption: React.FC<CaptionSpec & { length: number }> = ({ text, icon, keys, pos = "bottom", length }) => {
  const f = useCurrentFrame();
  const words: { w: string; b: boolean }[] = [];
  text.split("**").forEach((part, i) => part.split(" ").filter(Boolean).forEach((w) => words.push({ w, b: i % 2 === 1 })));
  const left = pos === "topleft" || pos === "bottomleft";
  return (
    <div style={{ position: "absolute", left: left ? 76 : 0, right: 0, top: pos.startsWith("top") ? 84 : undefined, bottom: pos.startsWith("bottom") ? 96 : undefined, display: "flex", justifyContent: left ? "flex-start" : "center" }}>
      <Interactive.Div
        name="Caption"
        style={{
          display: "flex", alignItems: "center", gap: 24, padding: "18px 38px 18px 26px", borderRadius: 30, maxWidth: 1500,
          background: "rgba(9,13,22,0.93)", border: "2px solid rgba(143,182,255,0.36)", boxShadow: "0 22px 70px rgba(0,0,0,0.65)",
          opacity: interpolate(f, [0, 8, length - 9, length], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          translate: interpolate(f, [0, 16], ["0px 34px", "0px 0px"], { extrapolateRight: "clamp", easing: Easing.bezier(0.16, 1, 0.3, 1) }),
        }}
      >
        <Gesture name={icon} keys={keys} />
        <div style={{ fontFamily: SANS, fontSize: 46, lineHeight: 1.2, letterSpacing: -0.8, color: C.ink, display: "flex", flexWrap: "wrap", columnGap: 12 }}>
          {words.map((x, i) => (
            <span key={i} style={{
              fontWeight: x.b ? 800 : 500, color: x.b ? C.cyan : C.ink, display: "inline-block",
              opacity: interpolate(f, [4 + i * 1.6, 12 + i * 1.6], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
              translate: interpolate(f, [4 + i * 1.6, 16 + i * 1.6], ["0px 18px", "0px 0px"], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.16, 1, 0.3, 1) }),
            }}>{x.w}</span>
          ))}
        </div>
      </Interactive.Div>
    </div>
  );
};
