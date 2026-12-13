import React from "react";
import { Audio } from "@remotion/media";
import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { iris as irisWipe } from "@remotion/transitions/iris";
import { slide } from "@remotion/transitions/slide";
import { AbsoluteFill, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Backdrop } from "./components/Backdrop";
import { Shot, shotLength, type ShotProps } from "./components/Shot";
import { Chapter, CHAPTER, Intro, INTRO, Outro, OUTRO, ReadDot, READ_DOT } from "./scenes/Cards";
import * as S from "./scenes/shots";
import { C, HEIGHT, SANS, WIDTH } from "./theme";

type Item = { key: string; len: number; el: React.ReactNode; into?: "fade" | "iris" | "slide" | "cut"; chapter?: string };
const chapter = (n: number, title: string, learn: string, rail: string): Item => ({ key: `ch${n}`, len: CHAPTER, el: <Chapter n={n} title={title} learn={learn} />, into: "fade", chapter: rail });
const shot = (key: string, p: ShotProps, into: Item["into"] = "fade"): Item => ({ key, len: shotLength(p), el: <Shot {...p} />, into });

export const ITEMS: Item[] = [
  { key: "intro", len: INTRO, el: <Intro /> },
  chapter(1, "Start here", "Get around the home page", "Home"),
  shot("landing", S.landing),
  { ...shot("mapOpen", S.mapOpen, "iris"), chapter: "Map" },
  { key: "readDot", len: READ_DOT, el: <ReadDot />, into: "fade" },
  shot("mapHover", S.mapHover),
  { ...shot("inspect", S.inspect, "cut"), chapter: "Inspect" },
  chapter(4, "Filter and search", "Narrow 526 asks to the few you need", "Filter"),
  shot("filters", S.filters),
  chapter(5, "Ask Iris", "Get an answer with its sources", "Iris"),
  shot("iris", S.iris),
  chapter(6, "Check a draft", "See how your points fared before", "Coach"),
  shot("coach", S.coach),
  chapter(7, "Read the scores", "See who got their way", "Scores"),
  shot("scores", S.scores),
  chapter(8, "Explore more", "Everything else, in half a minute", "More"),
  ...S.more.map((p, i) => shot(`more${i}`, p, i ? "slide" : "fade")),
  { key: "outro", len: OUTRO, el: <Outro />, into: "fade" },
];
const TRANS = { fade: 12, iris: 22, slide: 14, cut: 0 } as const;

// where each scene starts on the finished timeline (transitions overlap the scenes on either side)
const STARTS: number[] = [];
let cursor = 0;
for (const it of ITEMS) { cursor -= it.into ? TRANS[it.into] : 0; STARTS.push(cursor); cursor += it.len; }
export const TOTAL = cursor;

const Rail: React.FC = () => {
  const f = useCurrentFrame();
  const marks = ITEMS.map((it, i) => ({ name: it.chapter, start: STARTS[i] })).filter((m) => m.name) as { name: string; start: number }[];
  const end = STARTS[ITEMS.length - 1];
  const o = interpolate(f, [INTRO - 10, INTRO + 8, end, end + 14], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div style={{ position: "absolute", left: 76, right: 76, bottom: 22, display: "flex", gap: 14, opacity: o }}>
      {marks.map((m, i) => {
        const stop = marks[i + 1]?.start ?? end, p = interpolate(f, [m.start, stop], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }), on = f >= m.start && f < stop;
        return (
          <div key={m.name} style={{ flex: 1 }}>
            <div style={{ fontFamily: SANS, fontSize: 24, fontWeight: on ? 700 : 500, color: on ? C.ink : C.ink3, marginBottom: 7 }}>{m.name}</div>
            <div style={{ height: 5, borderRadius: 3, background: "rgba(143,182,255,0.18)", overflow: "hidden" }}><div style={{ height: 5, width: `${p * 100}%`, background: C.cyan }} /></div>
          </div>
        );
      })}
    </div>
  );
};

const presentation = (kind: "fade" | "iris" | "slide") => (kind === "iris" ? irisWipe({ width: WIDTH, height: HEIGHT }) : kind === "slide" ? slide({ direction: "from-right" }) : fade());

export const Tutorial: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: C.bg }}>
    <Backdrop />
    <TransitionSeries>
      {ITEMS.flatMap((it) => [
        it.into && it.into !== "cut" ? <TransitionSeries.Transition key={it.key + "-t"} presentation={presentation(it.into) as never} timing={linearTiming({ durationInFrames: TRANS[it.into] })} /> : null,
        <TransitionSeries.Sequence key={it.key} name={it.key} durationInFrames={it.len}>
          {it.key.startsWith("more") || it.key === "mapOpen" ? <Backdrop /> : null}
          {it.el}
        </TransitionSeries.Sequence>,
      ])}
    </TransitionSeries>
    {ITEMS.map((it, i) => (it.into === "slide" || it.into === "iris" ? <Sequence key={it.key} from={Math.max(0, STARTS[i])} durationInFrames={30} layout="none" name="whoosh"><Audio src={staticFile("sfx/whoosh.wav")} volume={0.22} /></Sequence> : null))}
    <Rail />
  </AbsoluteFill>
);
