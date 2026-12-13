import { Audio } from "@remotion/media";
import { AbsoluteFill, Easing, Interactive, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Backdrop } from "../components/Backdrop";
import { DotRing } from "../components/DotRing";
import { Shot } from "../components/Shot";
import { C, MONO, SANS } from "../theme";

const OUT = Easing.bezier(0.16, 1, 0.3, 1);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export const INTRO = 115;
export const Intro: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill name="Intro">
      <Backdrop />
      <AbsoluteFill style={{ display: "grid", placeItems: "center" }}><DotRing size={1000} /></AbsoluteFill>
      <AbsoluteFill style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", fontFamily: SANS, color: C.ink }}>
        <Interactive.Div name="Kicker" style={{ fontSize: 40, fontWeight: 600, color: C.blue, opacity: interpolate(f, [14, 28], [0, 1], clamp), translate: interpolate(f, [14, 32], ["0px 24px", "0px 0px"], { ...clamp, easing: OUT }) }}>How to use</Interactive.Div>
        <Interactive.Div name="Title" style={{ fontSize: 100, fontWeight: 800, letterSpacing: -5, lineHeight: 1.1, opacity: interpolate(f, [20, 34], [0, 1], clamp), scale: interpolate(f, [20, 44], [0.88, 1], { ...clamp, easing: OUT, output: "perceptual-scale" }) }}>Undersigned</Interactive.Div>
        <Interactive.Div name="Line" style={{ fontSize: 34, color: C.ink2, marginTop: 10, opacity: interpolate(f, [40, 56], [0, 1], clamp) }}>a quick tutorial</Interactive.Div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const CHAPTER = 46;
export const Chapter: React.FC<{ n: number; title: string; learn: string }> = ({ n, title, learn }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill name={`Chapter ${n}`}>
      <Backdrop />
      <Audio src={staticFile("sfx/whoosh.wav")} volume={0.25} />
      <AbsoluteFill style={{ fontFamily: SANS, color: C.ink, justifyContent: "center", paddingLeft: 190 }}>
        <div style={{ position: "absolute", right: 150, top: 150 }}>
          <svg width="780" height="780" viewBox="-390 -390 780 780">
            {Array.from({ length: 48 }, (_, i) => {
              const a = (i / 48) * Math.PI * 2 - Math.PI / 2, on = i / 48 <= n / 8;
              const r = interpolate(f, [i * 0.35, i * 0.35 + 14], [250, 340], { ...clamp, easing: OUT });
              return <circle key={i} cx={Math.cos(a) * r} cy={Math.sin(a) * r} r={on ? 13 : 7} fill={on ? C.cyan : "#2b3548"} opacity={interpolate(f, [i * 0.35, i * 0.35 + 8], [0, 1], clamp)} />;
            })}
            <text x="0" y="112" textAnchor="middle" fontFamily={SANS} fontWeight="800" fontSize="320" letterSpacing="-14" fill={C.ink} opacity={interpolate(f, [4, 14], [0, 1], clamp)}>{n}</text>
          </svg>
        </div>
        <Interactive.Div name="Title" style={{ fontSize: 124, fontWeight: 800, letterSpacing: -4, lineHeight: 1.08, maxWidth: 900, opacity: interpolate(f, [3, 12], [0, 1], clamp), translate: interpolate(f, [3, 22], ["-60px 0px", "0px 0px"], { ...clamp, easing: OUT }) }}>{title}</Interactive.Div>
        <Interactive.Div name="Learn" style={{ fontSize: 46, color: C.ink2, marginTop: 26, maxWidth: 900, opacity: interpolate(f, [9, 19], [0, 1], clamp), translate: interpolate(f, [9, 27], ["-40px 0px", "0px 0px"], { ...clamp, easing: OUT }) }}>{learn}</Interactive.Div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const READ_DOT = 205;
const ANSWERS: [string, string][] = [["Adopted", C.adopted], ["Partly adopted", C.partly], ["Already in the rule", C.already], ["Explained, no change", C.explained], ["Declined", C.declined]];
/** What a dot, its color and its ring mean. */
export const ReadDot: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill name="How to read a dot">
      <Backdrop />
      <Sequence layout="absolute-fill" durationInFrames={READ_DOT}><Shot take="map" segs={[[262, 268, 6 / READ_DOT]]} url="" blur={14} hideCursor /></Sequence>
      <AbsoluteFill style={{ fontFamily: SANS, color: C.ink, alignItems: "center" }}>
        <Interactive.Div name="Heading" style={{ marginTop: 160, fontSize: 92, fontWeight: 800, letterSpacing: -3, opacity: interpolate(f, [4, 16], [0, 1], clamp), translate: interpolate(f, [4, 24], ["0px 30px", "0px 0px"], { ...clamp, easing: OUT }) }}>How to read a dot</Interactive.Div>
        <div style={{ position: "relative", height: 64, width: 1600, marginTop: 14, fontSize: 48, color: C.ink2, textAlign: "center" }}>
          {[["One dot is one thing commenters asked for.", 14, 62], ["Its color is EPA’s answer.", 66, 138], ["A white ring means it changed the final rule.", 142, READ_DOT]].map(([t, a, b]) => (
            <div key={t as string} style={{ position: "absolute", inset: 0, opacity: interpolate(f, [a as number, (a as number) + 10, (b as number) - 6, b as number], [0, 1, 1, b === READ_DOT ? 1 : 0], clamp) }}>{t}</div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 70, marginTop: 120 }}>
          {ANSWERS.map(([label, color], i) => {
            const t0 = 70 + i * 9, on = f >= t0;
            const pop = on ? interpolate(f, [t0, t0 + 14], [1.35, 1], { ...clamp, easing: OUT }) : interpolate(f, [18 + i * 4, 34 + i * 4], [0, 1], { ...clamp, easing: OUT });
            const ring = i === 0 ? interpolate(f, [146, 168], [0, 1], { ...clamp, easing: Easing.bezier(0.5, 0, 0.1, 1) }) : 0;
            return (
              <div key={label} style={{ width: 240, textAlign: "center", opacity: i === 0 ? 1 : interpolate(f, [142, 156], [1, 0.28], clamp) }}>
                <svg width="200" height="200" viewBox="-100 -100 200 200" style={{ overflow: "visible" }}>
                  <circle r={62 * pop} fill={on ? color : "#46526b"} />
                  <circle r="84" fill="none" stroke="#fff" strokeWidth="9" strokeDasharray={528} strokeDashoffset={528 * (1 - ring)} transform="rotate(-90)" strokeLinecap="round" opacity={ring > 0 ? 1 : 0} />
                </svg>
                <div style={{ fontSize: 38, fontWeight: 700, color, lineHeight: 1.15, opacity: interpolate(f, [t0 + 2, t0 + 12], [0, 1], clamp) }}>{label}</div>
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
      {ANSWERS.map((_, i) => <Sequence key={i} from={70 + i * 9} durationInFrames={20} layout="none"><Audio src={staticFile("sfx/switch.wav")} volume={0.22} /></Sequence>)}
      <Sequence from={148} durationInFrames={50} layout="none"><Audio src={staticFile("sfx/ding.wav")} volume={0.22} /></Sequence>
    </AbsoluteFill>
  );
};

export const OUTRO = 150;
const RECAP: [string, string, string][] = [["Find", "a rule or organization", C.blue], ["Inspect", "any dot for EPA’s words", C.adopted], ["Ask", "Iris about the record", C.cyan], ["Check", "a draft with Coach", C.partly]];
export const Outro: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill name="Outro">
      <Backdrop />
      <AbsoluteFill style={{ display: "grid", placeItems: "center", opacity: 0.22 }}><DotRing size={1500} speed={1.3} /></AbsoluteFill>
      <AbsoluteFill style={{ fontFamily: SANS, color: C.ink, alignItems: "center", justifyContent: "center" }}>
        <Interactive.Div name="Heading" style={{ fontSize: 100, fontWeight: 800, letterSpacing: -3.5, opacity: interpolate(f, [4, 16], [0, 1], clamp), translate: interpolate(f, [4, 26], ["0px 40px", "0px 0px"], { ...clamp, easing: OUT }) }}>Now try it yourself</Interactive.Div>
        <div style={{ display: "flex", gap: 34, marginTop: 70 }}>
          {RECAP.map(([a, b, c], i) => (
            <div key={a} style={{ width: 390, padding: "38px 34px", borderRadius: 30, background: "rgba(14,19,31,0.94)", border: "2px solid rgba(143,182,255,0.25)", opacity: interpolate(f, [16 + i * 7, 28 + i * 7], [0, 1], clamp), translate: interpolate(f, [16 + i * 7, 40 + i * 7], ["0px 60px", "0px 0px"], { ...clamp, easing: OUT }) }}>
              <div style={{ width: 34, height: 34, borderRadius: 17, background: c }} />
              <div style={{ fontSize: 60, fontWeight: 800, letterSpacing: -1.5, marginTop: 22 }}>{a}</div>
              <div style={{ fontSize: 34, color: C.ink2, marginTop: 6, lineHeight: 1.25 }}>{b}</div>
            </div>
          ))}
        </div>
        <Interactive.Div name="Address" style={{ fontFamily: MONO, fontSize: 32, color: C.blue, marginTop: 74, opacity: interpolate(f, [56, 70], [0, 1], clamp) }}>outcome-graph-658318685216.us-central1.run.app</Interactive.Div>
        <Interactive.Div name="Credit" style={{ fontSize: 34, color: C.ink2, marginTop: 16, opacity: interpolate(f, [62, 76], [0, 1], clamp) }}>Oversight, by Undersigned</Interactive.Div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
