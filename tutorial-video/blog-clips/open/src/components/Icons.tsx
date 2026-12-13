import { useCurrentFrame, interpolate } from "remotion";
import { C, SANS } from "../theme";

export type IconName = "click" | "scroll" | "hover" | "type" | "drag" | "keys" | "look";
const loop = (f: number, n: number) => (f % n) / n;

/** Small looping pictures of the gesture being taught. */
export const Gesture: React.FC<{ name: IconName; size?: number; keys?: string[] }> = ({ name, size = 64, keys = [] }) => {
  const f = useCurrentFrame();
  const s = { width: size, height: size, flex: "none" as const };
  if (name === "keys") {
    return (
      <div style={{ display: "flex", gap: 8 }}>
        {keys.map((k, i) => {
          const p = interpolate(loop(f + 30 - i * 5, 45), [0, 0.12, 0.25], [0, 1, 0], { extrapolateRight: "clamp" });
          return <div key={k} style={{ fontFamily: SANS, fontWeight: 700, fontSize: size * 0.42, color: C.ink, minWidth: size * 0.8, height: size * 0.8, padding: "0 12px", borderRadius: 14, display: "grid", placeItems: "center", background: "#1b2333", border: "2px solid #3a465f", borderBottomWidth: 2 + (1 - p) * 5, translate: `0px ${p * 5}px` }}>{k}</div>;
        })}
      </div>
    );
  }
  if (name === "type") {
    const n = Math.floor(loop(f, 60) * 5);
    return (
      <svg style={s} viewBox="0 0 64 64">
        <rect x="4" y="18" width="56" height="28" rx="9" fill="none" stroke={C.blue} strokeWidth="3.5" />
        {[0, 1, 2].map((i) => <rect key={i} x={13 + i * 10} y="28" width="6" height="8" rx="2" fill={C.ink} opacity={n > i ? 1 : 0} />)}
        <rect x={13 + Math.min(n, 3) * 10} y="25" width="3" height="14" fill={C.cyan} opacity={f % 20 < 11 ? 1 : 0} />
      </svg>
    );
  }
  if (name === "look") {
    const x = Math.sin(f / 14) * 5;
    return (
      <svg style={s} viewBox="0 0 64 64">
        <path d="M5 32 Q32 8 59 32 Q32 56 5 32Z" fill="none" stroke={C.blue} strokeWidth="3.5" />
        <circle cx={32 + x} cy="32" r="9" fill={C.cyan} /><circle cx={32 + x} cy="32" r="4" fill={C.bg} />
      </svg>
    );
  }
  // a mouse, for click, scroll, hover and drag
  const p = loop(f, 42);
  const press = name === "click" ? interpolate(p, [0, 0.15, 0.4], [0, 1, 0], { extrapolateRight: "clamp" }) : name === "drag" ? 1 : 0;
  const dx = name === "drag" ? Math.sin(p * Math.PI * 2) * 8 : name === "hover" ? Math.sin(p * Math.PI * 2) * 6 : 0;
  const wheel = name === "scroll" ? p * 12 : 0;
  return (
    <svg style={{ ...s, overflow: "visible" }} viewBox="0 0 64 64">
      <g transform={`translate(${dx} 0)`}>
        {press > 0 && name === "click" ? <circle cx="24" cy="18" r={8 + (1 - press) * 20} fill="none" stroke={C.cyan} strokeWidth="3" opacity={press} /> : null}
        <rect x="17" y="8" width="30" height="48" rx="15" fill="none" stroke={C.blue} strokeWidth="3.5" />
        <path d="M18 27 V23 A14 14 0 0 1 31 9.5 V27 Z" fill={C.cyan} opacity={press} />
        <line x1="32" y1="9" x2="32" y2="27" stroke={C.blue} strokeWidth="2.5" />
        {name === "scroll" ? <rect x="29" y={15 + wheel} width="6" height="10" rx="3" fill={C.cyan} opacity={1 - p * 0.7} /> : null}
      </g>
    </svg>
  );
};
