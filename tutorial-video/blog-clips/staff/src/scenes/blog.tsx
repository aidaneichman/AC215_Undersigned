// Short looping clips of the staff side for the blog. Numbers in "at", "until" and "segs" are take frames
// (see src/takes/staff-*.json). Names of the demo team are replaced on the page at capture time.
import React from "react";
import { AbsoluteFill } from "remotion";
import { Shot, type ShotProps } from "../components/Shot";
import { C, SANS } from "../theme";

const HOST = "…/rule/LCRI";

export const staffIssues: ShotProps = {
  take: "staffIssues", url: HOST + "/analysis", segs: [[0, 195]],
  cam: [
    { at: 0, to: { x: 208, y: 180, w: 1184, h: 560 }, fill: 0.98, dur: 0 },
    { at: 118, to: { x: 208, y: 250, w: 1184, h: 560 }, fill: 0.98, dur: 26 },
  ],
  spots: [
    { at: 22, until: 100, box: { x: 1092, y: 440, w: 78, h: 286 }, round: 10, dim: 0.4 },
    { at: 136, until: 192, box: { x: 209, y: 456, w: 1182, h: 260 }, round: 10, dim: 0.3 },
  ],
  tags: [{ at: 26, until: 100, box: { x: 1092, y: 440, w: 78, h: 286 }, side: "left", text: "A campaign counts once", color: C.cyan }],
  captions: [{ at: 4, until: 195, text: "**Rank** issues by backers, then **switch** the view", icon: "click" }],
};

export const staffWorkspace: ShotProps = {
  take: "staffWorkspace", url: HOST + "/workspace", segs: [[0, 239]],
  cam: [
    { at: 0, to: { x: 208, y: 300, w: 1184, h: 540 }, fill: 0.98, dur: 0 },
    { at: 110, to: { x: 40, y: 88, w: 1110, h: 560 }, fill: 1, dur: 0 },
  ],
  spots: [
    { at: 16, until: 104, box: { x: 1082, y: 426, w: 304, h: 404 }, round: 10, dim: 0.4 },
    { at: 128, until: 236, box: { x: 49, y: 271, w: 544, h: 288 }, round: 12, dim: 0.4 },
  ],
  captions: [
    { at: 4, until: 106, text: "**Track** each issue’s status and assignee", icon: "look" },
    { at: 112, until: 239, text: "**Open** one to read its quotes", icon: "click" },
  ],
};

export const staffCopilot: ShotProps = {
  take: "staffCopilot", url: HOST + "/workspace/issue", segs: [[0, 162], [162, 163, 0.025]],  // hold on the draft instead of scrolling it
  cam: [
    { at: 0, to: { x: 1180, y: 191, w: 372, h: 435 }, fill: 0.9, dur: 0 },
    { at: 122, to: { x: 1180, y: 300, w: 372, h: 470 }, fill: 0.92, dur: 24 },
  ],
  spots: [
    { at: 18, until: 108, box: { x: 1197, y: 356, w: 338, h: 254 }, round: 10, dim: 0.4 },
  ],
  captions: [
    { at: 4, until: 112, text: "**Weigh** four options and their evidence", icon: "look" },
    { at: 118, until: 163, text: "**Read** the draft the model wrote", icon: "click" },
  ],
};

// The same two shots on the light-theme takes (recorded with the same script, so every frame number matches)
export const staffIssuesLight: ShotProps = { ...staffIssues, take: "staffIssuesLight" };
export const staffCopilotLight: ShotProps = { ...staffCopilot, take: "staffCopilotLight" };

/** One clip. No fade, so the first frame (the still a reader sees first) shows the page. */
export const BlogClip: React.FC<{ shot: ShotProps; badge?: string }> = ({ shot, badge }) => {
  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <AbsoluteFill style={{ backgroundImage: "radial-gradient(900px 700px at 22% 18%, rgba(47,212,230,0.16), transparent 70%), radial-gradient(1000px 800px at 80% 82%, rgba(91,108,255,0.20), transparent 70%)" }} />
      <AbsoluteFill>
        <Shot {...shot} steady />
        {badge ? <div style={{ position: "absolute", right: 40, top: 36, fontFamily: SANS, fontSize: 30, fontWeight: 600, color: C.ink2, background: "rgba(9,13,22,0.92)", border: "2px solid rgba(255,255,255,0.18)", borderRadius: 14, padding: "6px 18px" }}>{badge}</div> : null}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
