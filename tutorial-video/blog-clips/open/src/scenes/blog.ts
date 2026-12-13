// Short looping clips for the blog. Same look as the tutorial; numbers in "at", "until" and "segs" are take frames.
// A GIF pays for every pixel that changes, so the camera mostly holds still on each page (a page change is a cut),
// and spotlights draw their outline without dimming the page.
import { C } from "../theme";
import type { ShotProps } from "../components/Shot";

const HOST = "undersigned.me";

// home -> search "lead" -> results -> the rule page and its sections most argued
export const tour: ShotProps = {
  take: "blogTour", url: HOST, still: true, noShade: true,
  segs: [[0, 208]],
  cam: [
    { at: 0, to: { x: 120, y: 110, w: 830, h: 340 }, fill: 0.9, dur: 0 },
    { at: 66, to: { x: 200, y: 70, w: 1200, h: 330 }, fill: 0.95, dur: 0 },
    { at: 100, to: { x: 190, y: 70, w: 900, h: 560 }, fill: 0.95, dur: 0 },
  ],
  spots: [{ at: 140, until: 206, box: { x: 458, y: 425, w: 334, h: 185 }, color: C.adopted, dim: 0 }],
  tags: [{ at: 146, until: 206, box: { x: 458, y: 425, w: 334, h: 185 }, side: "right", text: "Service lines", sub: "drew the most argument", color: C.adopted }],
  captions: [
    { at: 4, until: 65, text: "**Search** any federal rule", icon: "type" },
    { at: 67, until: 100, text: "**Open** the best match", icon: "click" },
    { at: 102, until: 148, text: "**See** the sections argued most", icon: "look" },
  ],
};

// a commenter's record: search the organization, open its report, read the agency's verdict on each ask
export const mycomment: ShotProps = {
  take: "blogMycomment", url: HOST, still: true,
  segs: [[0, 216]],
  cam: [
    { at: 0, to: { x: 440, y: 0, w: 960, h: 600 }, fill: 0.95, dur: 0 },
    { at: 82, to: { x: 240, y: 60, w: 1220, h: 280 }, fill: 0.95, dur: 0 },
    { at: 111, to: { x: 240, y: 60, w: 900, h: 420 }, fill: 0.95, dur: 0 },
  ],
  spots: [
    { at: 62, until: 82, box: "pal.row", pad: 4, round: 10, dim: 0 },
    { at: 90, until: 111, box: "org.row", pad: 4, round: 10, dim: 0 },
    { at: 118, until: 166, box: "report.stats", pad: 6, round: 12, dim: 0 },
  ],
  tags: [{ at: 122, until: 166, box: "report.stats", side: "bottom", text: "84 asks", sub: "each with the agency’s verdict" }],
  captions: [{ at: 4, until: 160, text: "**Find** your organization’s asks and verdicts", icon: "type" }],
};

// every ask on the rule, filtered to what the agency adopted, then to service lines
export const everyask: ShotProps = {
  take: "blogEveryask", url: HOST, still: true,
  segs: [[0, 162]],
  cam: [{ at: 0, to: { x: 235, y: 150, w: 1200, h: 460 }, fill: 1, dur: 0 }],
  spots: [
    { at: 38, until: 70, box: "grid.adopted", pad: 5, round: 10, color: C.adopted, dim: 0 },
    { at: 112, until: 160, box: { x: 1290, y: 312, w: 140, h: 340 }, pad: 4, round: 10, color: C.adopted, dim: 0 },
  ],
  tags: [{ at: 40, until: 70, box: "grid.adopted", side: "bottom", text: "adopted", count: 141, color: C.adopted }],
  captions: [{ at: 4, until: 160, text: "**Filter** every ask by the agency’s answer", icon: "click" }],
};

// Follow on the rule page; signed out, it asks you to sign in first
export const follow: ShotProps = {
  take: "blogFollow", url: HOST, still: true, noShade: true,
  segs: [[0, 60, 0.7], [60, 129]],
  cam: [
    { at: 0, to: { x: 235, y: 40, w: 1200, h: 560 }, fill: 1, dur: 0 },
    { at: 50, to: { x: 600, y: 420, w: 820, h: 480 }, fill: 0.95, dur: 9 },
  ],
  spots: [
    { at: 18, until: 47, box: "open.follow", pad: 6, round: 10, color: C.cyan, dim: 0 },
    { at: 66, until: 128, box: "toast.toast", pad: 6, round: 12, dim: 0 },
  ],
  tags: [{ at: 74, until: 128, box: "toast.toast", side: "top", text: "Once signed in", sub: "deadlines and the final rule reach your desk" }],
  captions: [{ at: 2, until: 128, text: "**Follow** a rule to track what happens next", icon: "click", pos: "top" }],
};

// Local demo app (the live site has no /my-comment yet): the rule page's "Find my comment", an organization, and the agency's answers
export const mycomment2: ShotProps = {
  take: "blogMycomment2", url: HOST, still: true, noShade: true,   // no dark band: the page is light now
  segs: [[0, 124], [124, 154, 3], [154, 208]],   // the scroll runs fast: every scrolled frame is a whole new GIF frame
  cam: [
    { at: 0, to: { x: 200, y: 60, w: 1000, h: 480 }, fill: 0.95, dur: 0 },
    { at: 35, to: { x: 400, y: 50, w: 800, h: 520 }, fill: 0.95, dur: 0 },
    { at: 124, to: { x: 400, y: 300, w: 800, h: 520 }, fill: 0.95, dur: 10 },   // moves while the page scrolls, so it costs no extra GIF frames
  ],
  spots: [
    { at: 10, until: 35, box: "ov.btn", pad: 5, round: 10, dim: 0 },
    { at: 80, until: 100, box: "choose.c0", pad: 4, round: 10, dim: 0 },
    { at: 104, until: 124, box: "found.chip0", pad: 5, round: 8, color: C.adopted, dim: 0 },
    { at: 158, until: 206, box: "scrolled.chip1", pad: 5, round: 8, color: C.adopted, dim: 0 },
    { at: 164, until: 206, box: "scrolled.chip2", pad: 5, round: 8, color: C.declined, dim: 0 },
  ],
  tags: [{ at: 166, until: 206, box: "scrolled.chip2", side: "right", text: "EPA’s verdict", sub: "on each request", color: C.declined }],
  captions: [{ at: 4, until: 150, text: "**Find** your comment and EPA’s answers to it", icon: "type" }],
};

// Local demo app, signed in as a pretend teammate: Follow, then the watchlist it lands on
export const follow2: ShotProps = {
  take: "blogFollow2", url: HOST, still: true, noShade: true,
  segs: [[0, 173]],
  cam: [
    { at: 0, to: { x: 200, y: 60, w: 1200, h: 300 }, fill: 0.95, dur: 0 },
    { at: 46, to: { x: 420, y: 600, w: 760, h: 300 }, fill: 0.95, dur: 9 },
    { at: 95, to: { x: 250, y: 60, w: 1100, h: 480 }, fill: 0.95, dur: 0 },
  ],
  spots: [
    { at: 16, until: 44, box: "open.follow", pad: 6, round: 10, dim: 0 },
    { at: 58, until: 94, box: "toast.toast", pad: 6, round: 12, color: C.adopted, dim: 0 },
    { at: 102, until: 171, box: { x: 264, y: 355, w: 720, h: 85 }, pad: 4, round: 10, color: C.adopted, dim: 0 },
    { at: 128, until: 171, box: { x: 1000, y: 211, w: 335, h: 385 }, pad: 4, round: 12, dim: 0 },
  ],
  tags: [{ at: 106, until: 171, box: { x: 264, y: 355, w: 720, h: 85 }, side: "bottom", text: "Followed", sub: "its deadlines and final rule reach your desk", color: C.adopted }],
  captions: [{ at: 2, until: 171, text: "**Follow** a rule to track what happens next", icon: "click", pos: "top" }],
};

// The dark capture of the same flow (kept in out/dark/), as the dark GIF had it: with the tutorial's bottom band
export const mycomment2dark: ShotProps = { ...mycomment2, take: "blogMycomment2Dark", noShade: false };

// For the voice-over demo video (k8s.undersigned.me): the same flow, paced slower, with no captions or tags and a still 2.5 s end
export const demoMycomment: ShotProps = {
  take: "blogDemoMycomment", url: HOST, still: true, noShade: true,
  segs: [[0, 429]],
  cam: [
    { at: 0, to: { x: 0, y: 0, w: 960, h: 440 }, fill: 0.95, dur: 0 },
    { at: 65, to: { x: 400, y: 50, w: 800, h: 520 }, fill: 0.95, dur: 0 },
    { at: 244, to: { x: 400, y: 300, w: 800, h: 520 }, fill: 0.95, dur: 46 },
  ],
  spots: [
    { at: 24, until: 64, box: "ov.btn", pad: 2, round: 10, dim: 0 },
    { at: 160, until: 190, box: "choose.c0", pad: 4, round: 10, dim: 0 },
    { at: 198, until: 240, box: "found.chip0", pad: 5, round: 8, color: C.adopted, dim: 0 },
    { at: 300, until: 352, box: "scrolled.chip1", pad: 5, round: 8, color: C.adopted, dim: 0 },
    { at: 308, until: 352, box: "scrolled.chip2", pad: 5, round: 8, color: C.declined, dim: 0 },
  ],
};

export const BLOG = { tour, mycomment, everyask, follow, mycomment2, follow2, mycomment2dark, "demo-mycomment": demoMycomment };
