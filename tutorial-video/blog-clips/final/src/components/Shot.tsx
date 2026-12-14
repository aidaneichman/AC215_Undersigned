import React from "react";
import { Audio, Video } from "@remotion/media";
import { AbsoluteFill, Easing, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { C, MONO, SANS } from "../theme";
import { boxOf, segsLength, TAKES, toScene, toTake, type Box, type Seg, type TakeName } from "../take";
import { Caption, type CaptionSpec } from "./Caption";

const PAGE = { w: 1600, h: 900 };
const BAR = 40;
// the whole browser window at rest
const REST = { cx: 800, cy: 450 - BAR / 2 + 18, s: 1.04 };

// Every "at" and "until" below is a frame of the take, so it can be read straight off the marks in src/takes/*.json
export type Cam = { at: number; to: string | Box | null; fill?: number; dur?: number; dx?: number; dy?: number };
export type Spot = { at: number; until: number; box: string | Box; pad?: number; round?: number; color?: string; dim?: number; shift?: [number, number] };
export type Tag = { at: number; until: number; box: string | Box; side: "left" | "right" | "top" | "bottom"; text: string; sub?: string; color?: string; count?: number; suffix?: string };
export type ShotProps = {
  take: TakeName; segs: Seg[]; url: string;
  cam?: Cam[]; spots?: Spot[]; tags?: Tag[]; captions?: CaptionSpec[];
  note?: { at: number; until: number; text: string }[];
  enter?: boolean; hideCursor?: boolean; blur?: number;
  still?: boolean;   // no slow camera drift (for GIFs, where every changed pixel costs)
  loop?: boolean;    // a looping GIF: dims switch at once, and whatever lasts to the end does not fade out
  light?: boolean;   // the page is light: the fade behind the captions goes to light, not black
};

const camera = (p: ShotProps, frame: number) => {
  const take = TAKES[p.take];
  let cur = { ...REST };
  for (const k of p.cam ?? []) {
    const start = toScene(p.segs, k.at), dur = k.dur ?? 30;
    let target = REST;
    if (k.to) {
      const b = boxOf(take, k.to);
      const fill = k.fill ?? 0.62;
      const s = Math.min(2.35, Math.max(REST.s, Math.min((1920 * fill) / b.w, (1080 * fill) / b.h)));
      target = { cx: b.x + b.w / 2 + (k.dx ?? 0), cy: b.y + b.h / 2 + (k.dy ?? 0), s };
      // keep the page covering the frame once it is larger than the frame
      const halfW = 960 / s, halfH = 540 / s;
      if (PAGE.w * s > 1920) target.cx = Math.max(halfW, Math.min(PAGE.w - halfW, target.cx));
      if (PAGE.h * s > 1080) target.cy = Math.max(halfH - BAR, Math.min(PAGE.h - halfH + 46 / s, target.cy));
    }
    const t = dur === 0 ? (frame >= start ? 1 : 0) : interpolate(frame, [start, start + dur], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.6, 0.02, 0.18, 1) });
    if (t <= 0) continue;
    cur = { cx: cur.cx + (target.cx - cur.cx) * t, cy: cur.cy + (target.cy - cur.cy) * t, s: cur.s * Math.pow(target.s / cur.s, t) };
  }
  return cur;
};

const Window: React.FC<{ url: string; children: React.ReactNode }> = ({ url, children }) => (
  <>
    <div style={{ position: "absolute", left: 0, top: -BAR, width: PAGE.w, height: PAGE.h + BAR, borderRadius: 16, boxShadow: "0 40px 120px rgba(0,0,0,0.7), 0 0 0 1.5px rgba(143,182,255,0.22)", background: "#0b0f19" }} />
    <div style={{ position: "absolute", left: 0, top: -BAR, width: PAGE.w, height: BAR, display: "flex", alignItems: "center" }}>
      <div style={{ display: "flex", gap: 8, marginLeft: 18 }}>{["#ff5f57", "#febc2e", "#28c840"].map((c) => <div key={c} style={{ width: 12, height: 12, borderRadius: 6, background: c }} />)}</div>
      <div style={{ position: "absolute", left: 500, width: 600, height: 26, borderRadius: 8, background: "#161d2c", display: "grid", placeItems: "center", fontFamily: MONO, fontSize: 14, color: C.ink2 }}>{url}</div>
    </div>
    <div style={{ position: "absolute", left: 0, top: 0, width: PAGE.w, height: PAGE.h, overflow: "hidden", borderRadius: "0 0 16px 16px" }}>{children}</div>
  </>
);

// in a loop, an overlay that reaches the last frame stays on, since the loop cuts back to the start
const until = (p: ShotProps, b: number) => (p.loop && b >= segsLength(p.segs) - 1 ? b + 60 : b);
const fade = (f: number, a: number, b: number, inn = 10, out = 10) =>
  interpolate(f, [a, a + inn, Math.max(a + inn + 1, b - out), Math.max(a + inn + 2, b)], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

const SpotLayer: React.FC<{ p: ShotProps; s: number }> = ({ p, s }) => {
  const f = useCurrentFrame();
  const take = TAKES[p.take];
  return (
    <svg width={PAGE.w} height={PAGE.h} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}>
      {(p.spots ?? []).map((sp, i) => {
        const a = toScene(p.segs, sp.at), b = until(p, toScene(p.segs, sp.until)), o = p.loop ? fade(f, a, b, 1, 1) : fade(f, a, b);
        if (o <= 0) return null;
        const box = boxOf(take, sp.box), pad = sp.pad ?? 8, r = sp.round ?? 14;
        const grow = interpolate(f, [a, a + 16], [26, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.16, 1, 0.3, 1) });
        const x = box.x - pad - grow, y = box.y - pad - grow, w = box.w + 2 * (pad + grow), h = box.h + 2 * (pad + grow);
        const len = 2 * (w + h);
        const draw = interpolate(f, [a, a + 22], [len, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.5, 0, 0.1, 1) });
        const hole = `M${x + r},${y} H${x + w - r} A${r},${r} 0 0 1 ${x + w},${y + r} V${y + h - r} A${r},${r} 0 0 1 ${x + w - r},${y + h} H${x + r} A${r},${r} 0 0 1 ${x},${y + h - r} V${y + r} A${r},${r} 0 0 1 ${x + r},${y} Z`;
        return (
          <g key={i} opacity={o}>
            <path d={`M-10,-50 H1610 V910 H-10 Z ${hole}`} fillRule="evenodd" fill={`rgba(3,5,10,${sp.dim ?? 0.5})`} />
            <path d={hole} fill="none" stroke={sp.color ?? C.cyan} strokeWidth={3.4 / s} strokeDasharray={len} strokeDashoffset={draw} strokeLinecap="round" />
          </g>
        );
      })}
    </svg>
  );
};

const TagLayer: React.FC<{ p: ShotProps; s: number }> = ({ p, s }) => {
  const f = useCurrentFrame();
  const take = TAKES[p.take];
  return (
    <>
      {(p.tags ?? []).map((t, i) => {
        const a = toScene(p.segs, t.at), b = until(p, toScene(p.segs, t.until)), o = fade(f, a, b, 8, 8);
        if (o <= 0) return null;
        const box = boxOf(take, t.box), gap = 22 / s;
        const at = { left: [box.x - gap, box.y + box.h / 2], right: [box.x + box.w + gap, box.y + box.h / 2], top: [box.x + box.w / 2, box.y - gap], bottom: [box.x + box.w / 2, box.y + box.h + gap] }[t.side];
        const shift = { left: "-100% -50%", right: "0% -50%", top: "-50% -100%", bottom: "-50% 0%" }[t.side];
        const pop = interpolate(f, [a, a + 16], [0.7, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.spring({ damping: 12 }) });
        const n = t.count === undefined ? null : Math.round(interpolate(f, [a, a + 26], [0, t.count], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.2, 0.8, 0.2, 1) }));
        return (
          <div key={i} style={{ position: "absolute", left: at[0], top: at[1], translate: shift, opacity: o }}>
            <div style={{ scale: String(pop / s), transformOrigin: { left: "100% 50%", right: "0% 50%", top: "50% 100%", bottom: "50% 0%" }[t.side], width: "max-content" }}>
              <div style={{ fontFamily: SANS, padding: "14px 24px", borderRadius: 20, background: "rgba(9,13,22,0.95)", border: `2.5px solid ${t.color ?? C.cyan}`, boxShadow: "0 16px 50px rgba(0,0,0,0.6)", display: "flex", alignItems: "center", gap: 18 }}>
                {n !== null ? <div style={{ fontSize: 62, fontWeight: 800, letterSpacing: -2, color: t.color ?? C.cyan, fontVariantNumeric: "tabular-nums" }}>{n.toLocaleString("en-US")}{t.suffix ?? ""}</div> : null}
                <div>
                  <div style={{ fontSize: 36, fontWeight: 700, letterSpacing: -0.5, color: C.ink, whiteSpace: "nowrap" }}>{t.text}</div>
                  {t.sub ? <div style={{ fontSize: 28, color: C.ink2, whiteSpace: "nowrap", marginTop: 2 }}>{t.sub}</div> : null}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
};

const Cursor: React.FC<{ p: ShotProps; s: number }> = ({ p, s }) => {
  const f = useCurrentFrame();
  const take = TAKES[p.take];
  const tf = Math.max(0, Math.min(take.cursor.length - 1, toTake(p.segs, f)));
  const i = Math.floor(tf), k = tf - i, A = take.cursor[i], B = take.cursor[Math.min(i + 1, take.cursor.length - 1)];
  const x = A[0] + (B[0] - A[0]) * k, y = A[1] + (B[1] - A[1]) * k;
  const size = 34 / Math.pow(s, 0.75);
  return (
    <>
      {take.clicks.map((c, j) => {
        const d = tf - c.f;
        if (d < 0 || d > 20) return null;
        return <div key={j} style={{ position: "absolute", left: c.x, top: c.y, width: 100 / s, height: 100 / s, marginLeft: -50 / s, marginTop: -50 / s, borderRadius: "50%", border: `${4 / s}px solid ${C.cyan}`, scale: String(0.2 + (d / 20) * 0.9), opacity: 1 - d / 20 }} />;
      })}
      <svg width={size} height={size} viewBox="0 0 32 32" style={{ position: "absolute", left: x - size * 0.16, top: y - size * 0.1, overflow: "visible", scale: String(take.clicks.some((c) => tf - c.f >= 0 && tf - c.f < 5) ? 0.82 : 1), transformOrigin: "16% 10%", filter: "drop-shadow(0 3px 5px rgba(0,0,0,0.7))" }}>
        <path d="M5 3 L5 25 L11 19.5 L14.8 28 L18.6 26.3 L14.9 18 L23 18 Z" fill="#fff" stroke="#0a0f1a" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    </>
  );
};

/** Footage of the app in a browser window, with a moving camera and teaching overlays. */
export const Shot: React.FC<ShotProps> = (p) => {
  const f = useCurrentFrame();
  const cam = camera(p, f);
  const s = cam.s * (p.still ? 1 : 1 + Math.sin(f / 70) * 0.004);
  const take = TAKES[p.take];
  let at = 0;
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <AbsoluteFill style={{
        perspective: 2200,
        opacity: p.enter ? interpolate(f, [0, 12], [0, 1], { extrapolateRight: "clamp" }) : 1,
        filter: p.blur ? `blur(${p.blur}px) brightness(0.5)` : undefined,
      }}>
        <AbsoluteFill style={{
          transformOrigin: "50% 60%",
          rotate: p.enter ? interpolate(f, [0, 34], ["x 16deg", "x 0deg"], { extrapolateRight: "clamp", easing: Easing.bezier(0.16, 1, 0.3, 1) }) : undefined,
          scale: p.enter ? interpolate(f, [0, 34], [0.86, 1], { extrapolateRight: "clamp", easing: Easing.bezier(0.16, 1, 0.3, 1) }) : 1,
          translate: p.enter ? interpolate(f, [0, 34], ["0px 120px", "0px 0px"], { extrapolateRight: "clamp", easing: Easing.bezier(0.16, 1, 0.3, 1) }) : undefined,
        }}>
          <div style={{ position: "absolute", left: 0, top: 0, width: PAGE.w, height: PAGE.h, transformOrigin: "0 0", translate: `${960 - cam.cx * s}px ${540 - cam.cy * s}px`, scale: String(s) }}>
            <Window url={p.url}>
              {p.segs.map(([a, b, rate = 1], i) => {
                const len = Math.round((b - a) / rate), from = at;
                at += len;
                return (
                  <Sequence key={i} from={from} durationInFrames={len} layout="none" name={`${p.take} ${a}-${b}`}>
                    <Video src={staticFile(`takes/${take.name}.mp4`)} trimBefore={a} playbackRate={rate} muted style={{ position: "absolute", left: 0, top: 0, width: PAGE.w, height: PAGE.h }} />
                  </Sequence>
                );
              })}
              <SpotLayer p={p} s={s} />
            </Window>
            <TagLayer p={p} s={s} />
            {p.hideCursor ? null : <Cursor p={p} s={s} />}
          </div>
        </AbsoluteFill>
      </AbsoluteFill>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 190, background: p.light ? "linear-gradient(transparent, rgba(236,240,247,0.85) 50%, rgba(236,240,247,0.95) 75%)" : "linear-gradient(transparent, rgba(5,7,12,0.9) 50%, rgba(5,7,12,0.98) 75%)" }} />
      {(p.note ?? []).map((n, i) => {
        const a = toScene(p.segs, n.at), b = until(p, toScene(p.segs, n.until));
        return <div key={i} style={{ position: "absolute", left: 76, top: 84, opacity: fade(f, a, b), fontFamily: SANS, fontSize: 38, fontWeight: 700, whiteSpace: "pre", color: C.ink, background: "rgba(9,13,22,0.92)", border: "2px solid rgba(255,255,255,0.18)", borderRadius: 16, padding: "10px 22px" }}>{n.text}</div>;
      })}
      {(p.captions ?? []).map((c, i) => {
        const a = Math.round(toScene(p.segs, c.at)), b = Math.round(until(p, toScene(p.segs, c.until)));
        if (b <= a) return null;
        return <Sequence key={i} from={a} durationInFrames={b - a} layout="none" name={c.text.replace(/\*/g, "").slice(0, 30)}><Caption {...c} length={b - a} /></Sequence>;
      })}
      {p.hideCursor ? null : take.clicks.map((c, i) => {
        const inside = p.segs.some(([a, b]) => c.f >= a && c.f < b);
        return inside ? <Sequence key={i} from={Math.round(toScene(p.segs, c.f))} durationInFrames={20} layout="none" name="click"><Audio src={staticFile("sfx/mouse-click.wav")} volume={0.5} /></Sequence> : null;
      })}
    </AbsoluteFill>
  );
};

export const shotLength = (p: { segs: Seg[] }) => segsLength(p.segs);
