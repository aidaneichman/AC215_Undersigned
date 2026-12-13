// Clips for the voice-over demo video: k8s.undersigned.me signed in as the demo account. No captions, tags or
// bottom band; the browser frame, cursor, camera and spotlights stay. Numbers are take frames.
import React from "react";
import { AbsoluteFill } from "remotion";
import { Backdrop } from "../components/Backdrop";
import { Shot, type ShotProps } from "../components/Shot";
import { C } from "../theme";

const HOST = "k8s.undersigned.me/rule/LCRI";

export const demoStaffIssues: ShotProps = {
  take: "demoStaffIssues", url: HOST + "/analysis", segs: [[0, 429]], bare: true,
  cam: [
    { at: 0, to: { x: 208, y: 180, w: 1184, h: 560 }, fill: 0.98, dur: 0 },
    { at: 280, to: { x: 208, y: 55, w: 1184, h: 640 }, fill: 0.98, dur: 70 },  // keeps the sticky tab bar whole
  ],
  spots: [
    { at: 50, until: 128, box: { x: 208, y: 190, w: 1184, h: 116 }, round: 14, dim: 0.4 },
    { at: 150, until: 244, box: { x: 1092, y: 440, w: 78, h: 286 }, round: 10, dim: 0.4 },
  ],
};

export const demoStaffCopilot: ShotProps = {
  take: "demoStaffCopilot", url: HOST + "/workspace", urls: [[88, HOST + "/workspace/issue/I004353"]], bare: true,
  // the draft streams at half speed; the idle stretch before the final hold (470 to 560) is cut
  segs: [[0, 347], [347, 390, 0.5], [390, 470], [560, 635]],
  cam: [
    { at: 0, to: { x: 208, y: 180, w: 1184, h: 560 }, fill: 0.98, dur: 0 },
    { at: 89, to: { x: 40, y: 85, w: 1520, h: 800 }, fill: 1, dur: 0 },
    { at: 140, to: { x: 1180, y: 191, w: 372, h: 520 }, fill: 0.92, dur: 36 },
    { at: 392, to: { x: 1180, y: 191, w: 372, h: 688 }, fill: 0.95, dur: 40 },
  ],
  spots: [
    { at: 36, until: 86, box: { x: 209, y: 456, w: 1182, h: 62 }, round: 10, dim: 0.35 },
    { at: 205, until: 330, box: { x: 1197, y: 370, w: 338, h: 280 }, round: 10, dim: 0.4 },
    { at: 420, until: 468, box: { x: 1192, y: 270, w: 360, h: 598 }, round: 12, dim: 0.3 },
  ],
};

export const DemoClip: React.FC<{ shot: ShotProps }> = ({ shot }) => (
  <AbsoluteFill style={{ backgroundColor: C.bg }}>
    <Backdrop />
    <Shot {...shot} />
  </AbsoluteFill>
);
