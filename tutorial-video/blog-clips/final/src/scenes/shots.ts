// Every piece of footage: which frames play, where the camera goes, and what is taught.
// All numbers in "at", "until" and "segs" are frames of the take (see the marks in src/takes/*.json).
import { C } from "../theme";
import type { ShotProps } from "../components/Shot";

const HOST = "outcome-graph-….run.app";

export const landing: ShotProps = {
  take: "landing", url: HOST, enter: true,
  segs: [[0, 102], [102, 168, 0.45], [168, 312], [312, 372, 0.8], [372, 453], [453, 600, 0.85], [600, 741, 1.25], [741, 915, 1.1], [915, 986, 0.8], [986, 1094]],
  cam: [
    { at: 100, to: { x: 264, y: 300, w: 560, h: 150 }, fill: 0.62, dx: 60 },
    { at: 168, to: { x: 264, y: 420, w: 640, h: 360 }, fill: 0.72, dx: 90 },
    { at: 300, to: { x: 264, y: 560, w: 543, h: 180 }, fill: 0.6, dx: 40 },
    { at: 372, to: null, dur: 34 },
    { at: 450, to: "cards.c0", fill: 0.42, dx: 150 },
    { at: 600, to: { x: 264, y: 190, w: 1072, h: 224 }, fill: 0.9, dur: 26 },
    { at: 690, to: { x: 264, y: 150, w: 1072, h: 430 }, fill: 0.9 },
    { at: 862, to: { x: 264, y: 180, w: 1072, h: 400 }, fill: 0.9 },
    { at: 984, to: null },
    { at: 1030, to: "cta.cta", fill: 0.24, dur: 24, dx: 120 },
  ],
  spots: [
    { at: 106, until: 124, box: "stats.s1", color: C.blue }, { at: 126, until: 145, box: "stats.s2", color: C.ink }, { at: 147, until: 167, box: "stats.s3", color: C.adopted },
    { at: 466, until: 510, box: "cards.bar", pad: 10, round: 10 }, { at: 513, until: 552, box: "cards.s1", color: C.adopted, round: 10 }, { at: 555, until: 594, box: "cards.s2", color: C.ink, round: 10 },
    { at: 750, until: 800, box: "scores.pct", color: C.declined, dim: 0.4, round: 10 },
    { at: 925, until: 975, box: "watch.chip", dim: 0.3 },
    { at: 1052, until: 1094, box: "cta.cta", color: C.blue },
  ],
  tags: [
    { at: 106, until: 124, box: "stats.s1", side: "bottom", text: "things people asked for", color: C.blue },
    { at: 126, until: 145, box: "stats.s2", side: "bottom", text: "comments EPA answered by name", color: C.ink },
    { at: 147, until: 167, box: "stats.s3", side: "bottom", text: "asks that changed a final rule", color: C.adopted },
    { at: 238, until: 296, box: "finderList.pct", side: "right", text: "of decided asks", sub: "went AWWA’s way", count: 36, suffix: "%", color: C.declined },
    { at: 466, until: 510, box: "cards.bar", side: "right", text: "Every ask, by EPA’s answer" },
    { at: 513, until: 552, box: "cards.s1", side: "right", text: "adopted", sub: "in part or in full", count: 27, suffix: "%", color: C.adopted },
    { at: 555, until: 594, box: "cards.s2", side: "right", text: "asks changed the rule", count: 107, color: C.ink },
  ],
  captions: [
    { at: 12, until: 98, text: "**Start** here: the home page counts every ask", icon: "look" },
    { at: 176, until: 290, text: "**Type** your organization to find its record", icon: "type" },
    { at: 304, until: 370, text: "Or **pick** your role for a starting point", icon: "click" },
    { at: 388, until: 448, text: "**Scroll** down for the rules", icon: "scroll" },
    { at: 456, until: 596, text: "**Hover** a card to read a rule at a glance", icon: "hover" },
    { at: 735, until: 860, text: "**Compare** how often each commenter got their way", icon: "look" },
    { at: 905, until: 980, text: "**Check** the watch list for upcoming rules", icon: "look" },
    { at: 1036, until: 1094, text: "**Click** Explore the PFAS record", icon: "click" },
  ],
};

export const mapOpen: ShotProps = {
  take: "map", url: HOST + "/rule/PFAS",
  segs: [[0, 262]],
  cam: [{ at: 0, to: { x: 500, y: 250, w: 600, h: 340 }, fill: 0.8, dur: 0 }, { at: 72, to: { x: 90, y: 60, w: 1010, h: 700 }, fill: 0.98, dur: 40 }, { at: 196, to: { x: 24, y: 560, w: 520, h: 260 }, fill: 0.72 }],
  note: [{ at: 4, until: 76, text: "2   Read the map" }],
  captions: [
    { at: 8, until: 72, text: "**Wait** a moment while the record loads", icon: "look", pos: "bottom" },
    { at: 100, until: 192, text: "**Watch** it fill in: asked in grey, then EPA’s answer", icon: "look" },
    { at: 208, until: 260, text: "**Close** the tip once you’ve read it", icon: "click" },
  ],
};

export const mapHover: ShotProps = {
  take: "map", url: HOST + "/rule/PFAS",
  segs: [[262, 425]],
  cam: [{ at: 262, to: { x: 330, y: 250, w: 820, h: 480 }, fill: 0.95, dur: 36 }],
  captions: [{ at: 274, until: 420, text: "**Hover** any dot to see the ask", icon: "hover", pos: "top" }],
};

export const inspect: ShotProps = {
  take: "map", url: HOST + "/rule/PFAS",
  segs: [[425, 443], [443, 640, 0.85], [640, 684, 0.5], [684, 932]],
  cam: [
    { at: 425, to: { x: 330, y: 250, w: 820, h: 480 }, fill: 0.95, dur: 0 },
    { at: 440, to: { x: 240, y: 470, w: 640, h: 300 }, fill: 0.8 },
    { at: 498, to: { x: 1160, y: 50, w: 440, h: 620 }, fill: 0.94, dx: -220, dur: 32 },
    { at: 640, to: { x: 1160, y: 380, w: 440, h: 500 }, fill: 0.95, dx: -220, dur: 22 },
    { at: 706, to: { x: 1160, y: 470, w: 440, h: 420 }, fill: 0.9, dx: -220 },
    { at: 812, to: null, dur: 30 },
  ],
  spots: [
    { at: 522, until: 570, box: "inspect.quote", color: C.adopted }, { at: 573, until: 622, box: "inspect.change", color: C.adopted },
    { at: 648, until: 684, box: "inspect2.ctx", dim: 0.35 }, { at: 846, until: 905, box: "org.rec", pad: 12, dim: 0.35 },
  ],
  tags: [
    { at: 522, until: 570, box: "inspect.quote", side: "left", text: "EPA’s own words", sub: "checked word for word", color: C.adopted },
    { at: 573, until: 622, box: "inspect.change", side: "left", text: "What changed", sub: "in the final rule", color: C.adopted },
    { at: 648, until: 684, box: "inspect2.ctx", side: "left", text: "The full paragraph", sub: "with the quote marked" },
    { at: 846, until: 905, box: "org.rec", side: "left", text: "How often EPA", sub: "went their way" },
  ],
  note: [{ at: 426, until: 496, text: "3   Inspect a dot" }],
  captions: [
    { at: 428, until: 494, text: "**Click** it to open Inspect", icon: "click", pos: "top" },
    { at: 592, until: 648, text: "**Show** the paragraph around the quote", icon: "click", pos: "bottomleft" },
    { at: 712, until: 776, text: "**Unfold** who asked for it", icon: "click", pos: "bottomleft" },
    { at: 780, until: 902, text: "**Click** a commenter to trace all its asks", icon: "click" },
  ],
};

const MAP = { x: 0, y: 0, w: 1600, h: 900 };
export const filters: ShotProps = {
  take: "filters", url: HOST + "/rule/PFAS", enter: true,
  segs: [[0, 173], [173, 350, 0.85], [350, 520], [520, 640, 1.2], [640, 905]],
  cam: [
    { at: 0, to: MAP, fill: 1, dur: 30 }, { at: 455, to: { x: 1160, y: 40, w: 440, h: 620 }, fill: 0.94, dx: -220 },
    { at: 634, to: { x: 700, y: 0, w: 480, h: 470 }, fill: 0.84 }, { at: 772, to: null }, { at: 832, to: "rules.nav", fill: 0.5 },
  ],
  spots: [
    { at: 126, until: 152, box: "reset.b", dim: 0.2 }, { at: 178, until: 222, box: "fAdopted.b", color: C.adopted, dim: 0.0 }, { at: 228, until: 260, box: "fDeclined.b", color: C.declined, dim: 0.0 },
    { at: 294, until: 330, box: "fChanged.b", color: "#ffffff", dim: 0.0 }, { at: 470, until: 512, box: "list.head", dim: 0.35 }, { at: 868, until: 905, box: { x: 24, y: 97, w: 230, h: 24 }, dim: 0.35 },
  ],
  tags: [
    { at: 182, until: 222, box: "fAdopted.b", side: "top", text: "adopted", count: 112, color: C.adopted }, { at: 232, until: 260, box: "fDeclined.b", side: "top", text: "declined", count: 256, color: C.declined },
    { at: 298, until: 330, box: { x: 33, y: 808, w: 470, h: 25 }, side: "top", text: "changed the rule", count: 107, color: "#ffffff" },
  ],
  captions: [
    { at: 22, until: 76, text: "**Scroll** to zoom in", icon: "scroll", pos: "top" }, { at: 78, until: 116, text: "**Drag** to move around", icon: "drag", pos: "top" },
    { at: 118, until: 154, text: "**Reset** the view", icon: "click", pos: "top" }, { at: 158, until: 262, text: "**Filter** the map by EPA’s answer", icon: "click", pos: "top" },
    { at: 268, until: 332, text: "**Show** only what changed the rule", icon: "click", pos: "top" }, { at: 336, until: 402, text: "**Choose** who argued it", icon: "click", pos: "top" },
    { at: 412, until: 456, text: "Then **see the list**", icon: "click", pos: "top" }, { at: 466, until: 606, text: "**Read** or copy every ask behind it", icon: "scroll", pos: "bottomleft" },
    { at: 642, until: 768, text: "**Search** topics, commenters or sections", icon: "type" }, { at: 784, until: 836, text: "**Pick** a result to jump to it", icon: "click" },
    { at: 846, until: 905, text: "**Switch** rules up here", icon: "click" },
  ],
};

export const iris: ShotProps = {
  take: "iris", url: HOST + "/rule/PFAS", enter: true,
  segs: [[0, 111, 0.9], [111, 318, 1.15], [318, 492]],
  cam: [
    { at: 8, to: { x: 940, y: 560, w: 660, h: 330 }, fill: 0.9 }, { at: 58, to: { x: 1160, y: 60, w: 440, h: 450 }, fill: 0.86, dx: -160 }, { at: 112, to: { x: 60, y: 20, w: 1540, h: 870 }, fill: 1 },
    { at: 238, to: { x: 1160, y: 60, w: 440, h: 640 }, fill: 0.94, dx: -220 }, { at: 424, to: null },
  ],
  spots: [{ at: 24, until: 52, box: { x: 1032, y: 730, w: 106, h: 124 }, round: 50 }, { at: 98, until: 112, box: "pick.q" }, { at: 336, until: 420, box: "answer.chip", pad: 5, round: 10, dim: 0.35 }],
  tags: [{ at: 24, until: 52, box: { x: 1032, y: 730, w: 106, h: 124 }, side: "left", text: "This is Iris" }, { at: 340, until: 420, box: "answer.chip", side: "left", text: "Every claim links", sub: "to its ask" }],
  note: [{ at: 118, until: 316, text: "A real reply, sped up" }, { at: 440, until: 492, text: "Signed out, you get 5 questions a day" }],
  captions: [
    { at: 6, until: 56, text: "**Click** Iris, or **press** /", icon: "click" }, { at: 62, until: 112, text: "**Pick** a question, or **type** your own", icon: "click", pos: "bottomleft" },
    { at: 122, until: 236, text: "**Watch** the map light up as Iris reads", icon: "look" }, { at: 250, until: 328, text: "**Read** the answer", icon: "look", pos: "bottomleft" },
    { at: 372, until: 432, text: "**Click** a chip to check the source", icon: "click", pos: "bottomleft" },
  ],
};

export const coach: ShotProps = {
  take: "coach", url: HOST + "/rule/PFAS?tab=coach", enter: true,
  segs: [[0, 129], [129, 377, 1.7], [377, 695]],
  cam: [
    { at: 4, to: { x: 1160, y: 0, w: 440, h: 420 }, fill: 0.8, dx: -120 }, { at: 132, to: { x: 60, y: 20, w: 1540, h: 870 }, fill: 1 }, { at: 346, to: { x: 1160, y: 40, w: 440, h: 560 }, fill: 0.94, dx: -230 },
    { at: 600, to: { x: 1160, y: 220, w: 440, h: 620 }, fill: 0.96, dx: -230 },
  ],
  spots: [
    { at: 28, until: 48, box: "tab.tab", dim: 0.3 }, { at: 108, until: 128, box: "draft.go", color: C.blue, dim: 0.3 }, { at: 388, until: 432, box: "result.body", color: C.adopted, dim: 0.3 },
    { at: 450, until: 470, box: "diff.b", dim: 0.2 }, { at: 566, until: 604, box: "points.c0", dim: 0.35 },
  ],
  tags: [
    { at: 388, until: 432, box: "result.body", side: "left", text: "Rewritten to land", color: C.adopted }, { at: 474, until: 518, box: "result.body", side: "left", text: "Green added", sub: "red removed" },
    { at: 566, until: 604, box: "points.c0", side: "left", text: "One card", sub: "per point you made" },
  ],
  note: [{ at: 136, until: 344, text: "A real check, sped up" }, { at: 640, until: 695, text: "Signed out, you get 2 checks a day" }],
  captions: [
    { at: 4, until: 44, text: "**Open** Coach", icon: "click", pos: "bottomleft" }, { at: 46, until: 102, text: "**Paste** a draft, or **try** the example", icon: "type", pos: "bottomleft" },
    { at: 104, until: 132, text: "**Press** Check it", icon: "click", pos: "bottomleft" }, { at: 148, until: 338, text: "Coach **compares** it with past asks on the map", icon: "look" },
    { at: 440, until: 528, text: "**Show changes** to see every edit", icon: "click", pos: "bottomleft" }, { at: 608, until: 690, text: "**Open** a point to see why", icon: "click", pos: "bottomleft" },
  ],
};

export const scores: ShotProps = {
  take: "scores", url: HOST + "/rule/PFAS?tab=score", enter: true,
  segs: [[0, 45], [45, 186, 0.85], [186, 258, 0.8]],
  cam: [{ at: 2, to: { x: 1160, y: 0, w: 440, h: 460 }, fill: 0.9, dx: -200 }, { at: 188, to: null }],
  spots: [{ at: 28, until: 46, box: "tab.tab", dim: 0.3 }, { at: 60, until: 96, box: "score.answer", dim: 0.35 }, { at: 108, until: 168, box: "score.r0", pad: 2, color: C.adopted, dim: 0.35 }],
  tags: [{ at: 60, until: 96, box: "score.answer", side: "left", text: "The short version" }, { at: 108, until: 168, box: "score.r0", side: "left", text: "Green: got their way", sub: "red: did not", color: C.adopted }],
  captions: [{ at: 4, until: 104, text: "**Open** Scores to see who got their way", icon: "click", pos: "bottomleft" }, { at: 150, until: 250, text: "**Click** a group to map its asks", icon: "click", pos: "bottom" }],
};

const clip = (take: ShotProps["take"], path: string, a: number, b: number, rate: number, text: string, icon: "click" | "drag" | "scroll" | "look" | "keys", keys?: string[]): ShotProps =>
  ({ take, url: HOST + path, enter: true, segs: [[a, b, rate]], captions: [{ at: a + 6, until: b, text, icon, keys }] });
export const more: ShotProps[] = [
  clip("palette", "", 4, 141, 1.3, "**Press** Ctrl K or ⌘ K to search from any page", "keys", ["Ctrl", "K"]),
  clip("org", "/org/american-water-works-association", 0, 195, 1.75, "**Open** a scorecard for one commenter’s full record", "look"),
  clip("odds", "/odds", 0, 180, 1.6, "Odds Lab: **drag** backers in and watch the odds", "drag"),
  clip("rematch", "/rematch", 0, 156, 1.5, "The Rematch: **click** a ribbon to compare two rules", "click"),
  clip("rewrite", "/rewrite", 8, 185, 1.7, "The Rewrite: **press** play to see the text change", "click"),
  clip("alliances", "/alliances", 4, 156, 1.5, "Alliance map: **click** a commenter to see its allies", "click"),
  clip("verdict", "/verdict", 6, 129, 1.25, "Beat the model: **guess** EPA’s answer", "click"),
  clip("heard", "/heard", 10, 168, 1.6, "Who gets heard: **scroll** through the findings", "scroll"),
  clip("methods", "/methods", 10, 132, 1.5, "Methods: **check** how it was built", "scroll"),
  clip("connect", "/connect", 0, 192, 1.8, "Use in Claude: **add** Oversight to your own chats", "look"),
];
