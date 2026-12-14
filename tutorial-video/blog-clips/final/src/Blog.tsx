// Short looping clips for the blog, in the tutorial's look. All numbers are frames of the blog takes.
// GIFs pay for every pixel that changes, so: a still backdrop, short camera moves, dims that switch at once.
import React from "react";
import { AbsoluteFill } from "remotion";
import { Backdrop } from "./components/Backdrop";
import { Shot, type ShotProps } from "./components/Shot";
import { C } from "./theme";

const HOST = "undersigned.me";

export const changes: ShotProps = {
  take: "blogChanges", url: HOST + "/rewrite?rule=LCRI",
  segs: [[10, 57, 1.25], [57, 150, 1.4], [150, 231]],
  cam: [
    { at: 10, to: { x: 40, y: 60, w: 1500, h: 360 }, fill: 0.98, dur: 0 },
    { at: 60, to: { x: 315, y: 140, w: 760, h: 260 }, fill: 0.83, dur: 0 },
  ],
  spots: [{ at: 148, until: 231, box: "start.para", color: C.adopted, dim: 0.4 }],
  tags: [{ at: 152, until: 231, box: "start.para", side: "top", text: "Final rule: three business days", sub: "proposed: three calendar days", color: C.adopted }],
  captions: [{ at: 10, until: 231, text: "**Press** play: the proposal becomes the final rule", icon: "click" }],
};

const STAT = { x: 507, y: 210, w: 287, h: 75 }, R0 = { x: 209, y: 382, w: 294, h: 82 };
export const campaigns: ShotProps = {
  take: "blogCampaigns", url: HOST + "/rule/LCRI/campaigns",
  segs: [[0, 50], [50, 119, 0.6]],
  cam: [{ at: 0, to: { x: 200, y: -45, w: 1200, h: 685 }, fill: 1, dur: 0 }],
  spots: [
    { at: 6, until: 50, box: STAT, dim: 0.35 },
    { at: 50, until: 138, box: R0, color: C.adopted, dim: 0.35 },
  ],
  tags: [
    { at: 8, until: 48, box: STAT, side: "right", text: "form-letter campaigns", count: 51 },
    { at: 54, until: 138, box: R0, side: "right", text: "letters, one text", sub: "read once, counted for all", count: 160, color: C.adopted },
  ],
  captions: [{ at: 0, until: 138, text: "**Point** at a campaign: one letter stands for its copies", icon: "hover" }],
};

export const iris: ShotProps = {
  take: "blogIris", url: HOST + "/rule/LCRI",
  segs: [[14, 45], [45, 154, 2.1], [154, 255, 4], [255, 340]],
  cam: [
    { at: 14, to: { x: 1160, y: 100, w: 440, h: 460 }, fill: 0.86, dx: -160, dur: 0 },
    { at: 46, to: { x: 300, y: -40, w: 1300, h: 880 }, fill: 1, dur: 0 },
    { at: 258, to: { x: 1170, y: 120, w: 430, h: 420 }, fill: 0.8, dur: 0 },
  ],
  spots: [{ at: 280, until: 340, box: { x: 1190, y: 140, w: 280, h: 94 }, pad: 6, round: 10, dim: 0.35 }],
  tags: [{ at: 282, until: 340, box: { x: 1190, y: 140, w: 280, h: 94 }, side: "left", text: "Every claim links", sub: "to the ask it cites" }],
  note: [{ at: 50, until: 255, text: "A real reply, sped up" }],
  captions: [{ at: 14, until: 340, text: "**Ask** Iris: its sources light up on the map", icon: "click" }],
};

/** A clip on a still backdrop. No fades: the loop simply cuts back to the start. */
const Clip: React.FC<{ p: ShotProps }> = ({ p }) => (
  <AbsoluteFill>
    <Backdrop still />
    <Shot {...p} still loop />
  </AbsoluteFill>
);

// Light versions: the same shots, captured from a local light-themed copy of the app
export const changesLight: ShotProps = { ...changes, take: "blogChangesLight", light: true };
// this copy's Iris intro is shorter, so its suggestions sit 62 px higher: the opening frame moves up with them
export const irisLight: ShotProps = { ...iris, take: "blogIrisLight", light: true, cam: [{ ...iris.cam![0], to: { x: 1160, y: 38, w: 440, h: 460 } }, ...iris.cam!.slice(1)] };

// Coach, after the tutorial's Coach chapter: the tutorial's recorded check on the PFAS map, cut to about 9 s (an MP4, not a GIF)
export const coachLight: ShotProps = {
  take: "blogCoachLight", url: HOST + "/rule/PFAS", light: true,
  segs: [[0, 79, 1.2], [79, 300, 3], [300, 425]],
  cam: [
    { at: 0, to: { x: 1160, y: 20, w: 440, h: 440 }, fill: 0.86, dx: -160, dur: 0 },
    { at: 82, to: { x: 60, y: 20, w: 1540, h: 870 }, fill: 1, dur: 24 },
    { at: 302, to: { x: 1160, y: 40, w: 440, h: 560 }, fill: 0.94, dx: -230, dur: 24 },
  ],
  spots: [
    { at: 60, until: 79, box: "draft.go", color: C.blue, dim: 0.3 },
    { at: 316, until: 346, box: "result.body", color: C.adopted, dim: 0.3 },
    { at: 346, until: 360, box: "diff.b", dim: 0.2 },
  ],
  tags: [
    { at: 318, until: 346, box: "result.body", side: "left", text: "Rewritten to land", color: C.adopted },
    { at: 362, until: 425, box: "shown.body", side: "left", text: "Green added", sub: "red removed" },
  ],
  note: [{ at: 84, until: 300, text: "A real check, sped up" }],
  captions: [
    { at: 2, until: 79, text: "**Paste** a draft, then **press** Check it", icon: "type", pos: "bottomleft" },
    { at: 84, until: 298, text: "Coach **compares** it with past asks on the map", icon: "look" },
    { at: 304, until: 425, text: "**Show changes** to see every edit", icon: "click", pos: "bottomleft" },
  ],
};

export const BLOG: Record<string, ShotProps> = { BlogChanges: changes, BlogCampaigns: campaigns, BlogIris: iris, BlogChangesLight: changesLight, BlogIrisLight: irisLight, BlogCoachLight: coachLight };
export const BlogClip: React.FC<{ name: string }> = ({ name }) => <Clip p={BLOG[name]} />;
