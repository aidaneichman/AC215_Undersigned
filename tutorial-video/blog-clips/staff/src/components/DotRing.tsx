import { Easing, interpolate, useCurrentFrame } from "remotion";
import { C } from "../theme";

// the PFAS rule's real split: adopted 112, partly 29, already required 35, explained 94, declined 256
const SPLIT: [string, number][] = [[C.adopted, 112], [C.partly, 29], [C.already, 35], [C.explained, 94], [C.declined, 256]];
const COLS = 44;
const rand = (i: number) => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
const dots = (() => {
  const colors = SPLIT.flatMap(([c, n]) => Array.from({ length: Math.round(n / 2.2) }, () => c));
  const order = colors.map((c, i) => ({ c, k: rand(i) })).sort((a, b) => a.k - b.k);
  const out: { a: number; r: number; c: string; ringed: boolean }[] = [];
  let next = 0;
  for (let round = 0; round < 6 && next < order.length; round++) {
    for (let col = 0; col < COLS && next < order.length; col++) {
      if (rand(col * 31 + round * 7) < 0.17 * round) continue;   // outer rounds have gaps
      const c = order[next].c;
      out.push({ a: col / COLS, r: round, c, ringed: c === C.adopted && rand(next * 3 + 5) < 0.5 });
      next++;
    }
  }
  return out;
})();

/** A ring of asks: grey dots appear clockwise, then a sweep gives each one EPA's answer. Like the app's own opening. */
export const DotRing: React.FC<{ size: number; delay?: number; speed?: number }> = ({ size, delay = 0, speed = 1 }) => {
  const f = (useCurrentFrame() - delay) * speed;
  return (
    <svg width={size} height={size} viewBox="-500 -500 1000 1000" style={{ overflow: "visible", rotate: `${f * 0.06}deg` }}>
      {dots.map((d, i) => {
        const inn = interpolate(f, [d.a * 26 + d.r * 1.5, d.a * 26 + d.r * 1.5 + 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.16, 1, 0.3, 1) });
        const decided = f > 30 + d.a * 34;
        const ang = d.a * Math.PI * 2 - Math.PI / 2, r = 330 + d.r * 27 + (1 - inn) * 60;
        const x = Math.cos(ang) * r, y = Math.sin(ang) * r;
        const pop = decided ? interpolate(f, [30 + d.a * 34, 38 + d.a * 34], [1.7, 1], { extrapolateRight: "clamp" }) : 1;
        return (
          <g key={i} opacity={inn}>
            <circle cx={x} cy={y} r={9.5 * pop} fill={decided ? d.c : "#3c475e"} />
            {d.ringed && decided ? <circle cx={x} cy={y} r={14} fill="none" stroke="#fff" strokeWidth={2.5} /> : null}
          </g>
        );
      })}
    </svg>
  );
};
