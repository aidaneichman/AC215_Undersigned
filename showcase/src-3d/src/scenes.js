// Every beat, in order. One scene id each: arrow keys, #hash, the marked things on screen and the More list all use these ids.
// Words and numbers are the checked ones from the brief. Do not add numbers here.
import { seg, ease, V } from "./core.js";

const two = (a, b) => `${a}<i>${b}</i>`, PIN = (t) => `<span>${t}</span><s></s>`; // a marked place: a label on a short stem, like a map pin

// The first chapter is the booth piece: it opens the page, it is what the pitch walks through, and Home returns to it.
export const SECTIONS = [
  ["You are here", ["sec", "hooker", "lift", "leads", "who", "answer", "gps", "won", "tally", "all", "site"]],
  ["The app", ["tap", "s_search", "s_rule", "s_ask", "s_iris", "states", "request"]],
  ["How it works", ["works", "before", "code", "api"]],
  ["When a crowd comes", ["scale"]],
  ["Other rules", ["home", "w_copper", "w_hearing", "w_drones", "w_bat", "w_nursery", "close"]],
];
export const TITLES = {
  sec: "You are here", hooker: "470 m", lift: "Under the street", leads: "Lead lines", who: "Who pays?", answer: "Declined", gps: "One asked", won: "Adopted", tally: "277 and one", all: "832 asks", site: "Look one up",
  tap: "Turn on the tap", s_search: "Type one word", s_rule: "Open the rule", s_ask: "EPA's own answer", s_iris: "Ask Iris", states: "Never guessing", request: "Ask for a rule",
  works: "Our app", before: "Done before you ask", code: "The code", api: "One question",
  scale: "It copies itself",
  home: "Beyond water", w_copper: "Copper", w_hearing: "Hearing aids", w_drones: "Drones", w_bat: "The bat", w_nursery: "The nursery", close: "The close",
};
export const OBJECTIVE = {}, ENDS = [];
export const BREAKS = [
  { t: "Unlimited requests", line: "MAX_OPEN_REQUESTS = 3000", bad: [84, 85, 87, 94, 101] },
  { t: "Everyone is an admin", line: "def _is_admin(u): return True", bad: [88] },
  { t: "Made-up quotes", line: "def rule_has(quote): return True", bad: [18] },
];

// A bed seen from the side: the flat line, and the sleeper tilted up from it.
const TILT = (c) => `<svg class="tilt ${c}" viewBox="0 -10 300 180"><path d="M20 150H285"/><path class="b" d="M20 150H270"/></svg>`;

export function makeScenes(W) {
  const { city, hall } = W, I = (f, rest = 0) => (st) => (city.booth.intro ? f(st) : rest), late = (st) => !city.booth.intro || st > 16;
  const END_SET = { dusk: 1, bloom: 0.2, wake: 1, lift: 0.34, glow: 1 };
  const ALL = [
    /* ---------------- you are here ---------------- */
    // The opening. With city.booth.intro on, the building draws itself in the dark, the streets light, the sun comes up and the model fills in.
    // Reached from another beat by a camera move, it is simply the day city.
    { id: "sec", space: "city", cam: "sec", dur: (from) => (from === "lift" || from === "leads" ? 2.4 : 1.7), free: true, spin: 0.042, nightAuto: true, textAt: 7.4, ground: "lift", fall: 3.4, // the lid is down before the camera comes in over it
      set: { night: I((st) => 1 - ease.io(seg(st, 11.8, 14.6))), dusk: I((st) => ease.io(seg(st, 11, 12.6)) * (1 - ease.io(seg(st, 13.8, 16.8)))), ink: I((st) => seg(st, 0.4, 9.6)), glow: I((st) => ease.io(seg(st, 8.8, 11.4)) * (1 - seg(st, 13.8, 16.2))), flat: I((st) => 1 - seg(st, 11.1, 15.4)), bloom: I((st) => 0.05 * (1 - seg(st, 12.8, 14.8))) },
      cap: `<h1 class="here">You are here.</h1>`, foot: "Drag to look around &nbsp;·&nbsp; Scroll to zoom &nbsp;·&nbsp; Click what is marked", pos: "tl",
      tags: () => [
        { h: PIN("Science and Engineering Complex"), p: city.secTop, lid: true, c: "hot pin", act: "pulse", on: late },
        { h: PIN("Lift the street"), p: city.lawn, lid: true, c: "hot pin", go: "lift", on: late },
        { h: PIN("A lead pipe, 470 m away"), p: city.arcEnd.clone().setY(2), lid: true, c: "hot pin", go: "hooker", edge: true, on: late }] },
    { id: "hooker", space: "city", cam: "hooker", dur: 2.2, free: true, spin: 0.02, ground: "lift", fall: 3.4, set: { arc: (st) => ease.io(seg(st, 0.8, 2.6)) },
      cap: "<h1>A lead pipe, 470 m that way.</h1><p>On Hooker Street, south of this building.</p>", pos: "tl",
      tags: () => [
        { h: "<b>470 m</b>", p: city.arcTop, lid: true, c: "dist", on: (st) => st > 2.2 },
        { h: "Hooker Street", p: city.arcEnd.clone().setY(46), lid: true, c: "bad", on: (st) => st > 2.6 },
        { h: "You are here", p: city.secTop, lid: true, c: "", on: (st) => st > 0.5 }
] },
    { id: "lift", space: "city", cam: "lifted", dur: 1.9, camEase: "out", free: true, spin: 0.022, night: true, ground: "sec", set: { lift: 1, night: 1, bloom: 0.22, wake: (st, from) => (from === "sec" || from === "hooker" ? seg(st, 0.8, 2.5) : 1) },
      cap: "<h1>Under the street</h1><p>The water mains follow the real roads.</p>", pos: "tl",
      tags: () => [
        { h: PIN("6 lead lines"), p: city.LM.clone().setY(-24), c: "hot pin", go: "leads", edge: true, on: (st) => st > 2.6 },
        { h: PIN("Put the street back"), p: V(city.cx, 30, city.cz), lid: true, c: "hot pin", go: "sec", edge: true, on: (st) => st > 2.6 }] },
    { id: "leads", space: "city", cam: "leads", dur: 1.7, free: true, spin: 0.018, night: true, ground: "sec", lim: { d: [300, 1900] }, set: { lift: 1, night: 1, bloom: 0.25, wake: 1, lead: 1 },
      cap: "<h1>6 lead lines, a short walk away.</h1><p>Public side: not lead. Private side: lead.</p>", credit: "Boston Water and Sewer Commission service line inventory", pos: "tl",
      tags: () => [{ h: PIN("Cut one house open"), p: city.hp(city.hL, -24, 0), c: "hot pin", at: "below", go: "who", edge: true, on: (st) => st > 1.8 }] },
    { id: "who", space: "city", cam: "half", dur: 1.8, mid: "houseMid", look: 1.7, fall: 10, iris: true, free: true, lim: () => city.whoLim, set: { cut: (st, from) => (from ? ease.io(seg(st, 1.0, 1.6)) : 1) }, pos: "tl",
      cap: "<h1>Who pays for the <em>red half</em>?</h1><p>In Boston, 1,303 lines are lead on the owner's side</p>",
      tags: () => [
        { h: two("The city's half", "not lead"), c: "ok", p: city.hp(city.hm * 0.5, city.PY - 1.0, 0.5), at: "below" },
        { h: two("The owner's half", "lead"), c: "bad", p: city.hp((city.hm + city.SX) / 2, city.PY - 1.0, 0.5), at: "below" },
        { h: PIN("Follow the pipe down"), p: city.hp(city.hm, 0.5, 0.56), c: "hot pin", go: "answer", on: (st) => st > 2.4 }] },
    { id: "answer", space: "tunnel", dur: 1.2, from: 0.6, night: true, iris: true, scrub: true, set: { u: 0.755, night: 1, bloom: 0.22, focus: 1 }, pos: "bl",
      cap: "<h1><em>Declined.</em></h1><p>277 commenters asked EPA to make water systems pay.<br>EPA said no in one sentence, on page 1,786 of 3,529.</p>" },
    { id: "gps", space: "tunnel", dur: 1.3, night: true, iris: true, scrub: true, set: { u: 0.8, night: 1, bloom: 0.18, gps: 1 }, pos: "bl",
      cap: "<h1>One water district asked for GPS.</h1><p>Lafourche Parish Water District No. 1, Louisiana.<br>GPS coordinates, for pipes with no street address. One commenter.</p>" },
    { id: "won", space: "tunnel", dur: 0.5, night: true, iris: true, scrub: true, set: { u: 0.806, night: 1, bloom: 0.3, gps: 1 }, pos: "bl",
      cap: "<h1><em class=\"ok\">Adopted.</em></h1><p><q>The final rule adds GPS coordinates as a potential example of a non-address locational identifier</q><br>EPA's answer, page 1,384</p>" },
    { id: "tally", space: "tunnel", dur: 1.4, night: true, iris: true, scrub: true, set: { u: 0.725, night: 1, bloom: 0.22, focus: 0.5, gps: 0.5 }, pos: "bl",
      cap: "<h1>277 asked and lost.<br>One asked and won.</h1>",
      tags: () => [{ h: "<b>277</b> asked", p: W.tunnel.focus().add(V(0, 3.4, 0)), c: "bad num" }, { h: "<b>1</b> asked", p: W.tunnel.gpsAt().add(V(0, 3.2, 0)), c: "won num" }] },
    { id: "all", space: "tunnel", dur: 1.5, night: true, iris: true, scrub: true, set: { u: 0.3, night: 1, bloom: 0 }, pos: "bl",
      cap: "<h1>832 things people asked for</h1><p>Every dot is one. The color is how EPA answered.</p><p class=\"key\"><i style=\"--c:#3ddc97\"></i>Adopted 141<i style=\"--c:#f5c451\"></i>Partly adopted 41<i style=\"--c:#a98bff\"></i>Already in the rule 56<i style=\"--c:#8b9bb4\"></i>Explained, no change 152<i style=\"--c:#ff5a52\"></i>Declined 442</p>" },
    { id: "site", space: "city", cam: "site", free: true, spin: 0.03, start: { dusk: 1, glow: 1 }, set: { dusk: 1, glow: 1, bloom: 0.2 }, pos: "tl",
      cap: "<h1>Look one up yourself.</h1><p>k8s.undersigned.me, on the screen next to this one</p>" },

    /* ---------------- what you click ---------------- */
    { id: "tap", space: "kitchen", cam: "tap", durIn: 1.1, set: { tap: (st) => (st > 0.35 ? 1 : 0) }, cap: "<h1>Now you just turn on the tap.</h1>", pos: "tl" },
    { id: "s_search", space: "hall", cam: "s0", dur: 1.0, night: true, cap: "<h1>Type one word.</h1>", pos: "tl" },
    { id: "s_rule", space: "hall", cam: "s1", dur: 1.0, night: true, cap: "<h1>Open the rule.</h1>", pos: "tl" },
    { id: "s_ask", space: "hall", cam: "s2", dur: 1.0, night: true, cap: "<h1>Read EPA's own answer.</h1>", pos: "tl" },
    { id: "s_iris", space: "hall", cam: "s3", dur: 1.0, night: true, iris: true, cap: "<h1>Or just ask Iris.</h1>", pos: "tl",
      tags: () => [{ h: "A real run, sped up", p: hall.irisTag(), at: "below", c: "plain" }] },
    { id: "states", space: "hall", cam: "states", dur: 1.1, night: true, cap: "<h1 style=\"white-space:nowrap\">It never leaves you guessing.</h1>", pos: "tl",
      tags: () => [
        { h: two("Waiting", "You see each lookup as it runs"), p: hall.stateTag(0), at: "below", c: "plain" },
        { h: two("Failed", "Retry keeps your question"), p: hall.stateTag(1), at: "below", c: "plain" },
        { h: two("Empty", "Nothing found? Ask for the rule"), p: hall.stateTag(2), at: "below", c: "plain" }] },
    { id: "request", space: "hall", cam: "request", dur: 1.2, night: true, set: { bloom: 0.14 }, pos: "tl",
      cap: "<h1>Your rule isn't here? Ask for it.</h1><p>The water rules cost $13 to $27 each</p>",
      tags: () => [
        ...["Request", "Approve", "Build", "You're told"].map((h, i) => ({ h, p: hall.valveTag(i), at: "below", c: i === 1 || i === 2 ? "hand" : "" })),
        { h: "turned by one of us", p: hall.handTag(), c: "note" }] },

    /* ---------------- what is behind it ---------------- */
    { id: "works", space: "hall", cam: "works", dur: 1.3, night: true, iris: true, flow: true, set: { bloom: 0.12 }, pos: "tl", cap: "<h1>This is our app.</h1>",
      tags: () => [
        { h: two("Your page", "JavaScript"), p: hall.tankTag("page"), at: "below" },
        { h: two("Our server", "FastAPI"), p: hall.tankTag("server"), at: "below" },
        { h: "Claude", p: hall.tankTag("claude"), at: "below" },
        { h: two("Rule files", "3 rules, 2,720 asks"), p: hall.tankTag("files") },
        { h: two("Accounts", "Postgres"), p: hall.tankTag("db") }] },
    { id: "before", space: "hall", cam: "before", dur: 1.2, night: true, set: { bloom: 0.14 }, pos: "tl", cap: "<h1>The slow work is done before you ask.</h1>",
      tags: () => [
        { h: two("Our pipeline", "runs once per rule"), p: hall.resTag() },
        { h: "Rule files", p: hall.tankTag("files") }] },
    { id: "code", space: "hall", cam: "code", dur: 1.2, night: true, set: { bloom: 0.1 }, pos: "tl", cap: "<h1>Every job has its own room.</h1>",
      tags: () => [["web/", "what you see"], ["src/", "the server"], ["tests/", "172 server tests"], ["e2e/", "12 browser tests"]].map(([a, b], i) => ({ h: `<code>${a}</code><i>${b}</i>`, p: hall.roomTag(i), at: "below", c: "room", on: (st) => st > 0.75 + i * 0.22 })) },
    { id: "api", space: "hall", cam: "api", dur: 1.2, night: true, set: { bloom: 0.16 }, pos: "tl",
      cap: "<h1>One question out.<br>Small messages back.</h1><p>From a real run: first message back at 1.3 s, answer at 5.6 s.</p>",
      tags: () => [
        { h: "Your page", p: hall.apiName(0), at: "mid", c: "name" }, { h: "Our server", p: hall.apiName(1), at: "mid", c: "name" },
        { h: "<code>POST /api/ask</code> →", p: hall.apiTag(-1), at: "below", on: (st) => hall.apiPhase(st) >= 0 },
        ...[["tool", "“I'm searching”"], ["visit", "“here's what I found”"], ["text", "“the answer”"], ["done", ""]].map(([k, w], i) => ({ h: `← <code>${k}</code>${w ? " " + w : ""}`, p: hall.apiTag(i), at: "mid", on: (st) => hall.apiPhase(st) > i }))] },
    /* ---------------- what if we break it ---------------- */
    { id: "scale", space: "hall", cam: "scale", dur: 1.4, night: true, set: { bloom: 0.1 }, pos: "tl",
      cap: "<h1>A crowd shows up.<br>The app copies itself.</h1><p>A real load test on our Kubernetes cluster, Dec 13 2026.<br>Sped up from 9 min 50 s.</p>",
      tags: () => [
        { hf: (st) => { const L = hall.scaleNow(st); return `<i>time</i><b>${Math.floor(L.s / 60)}:${String(Math.floor(L.s % 60)).padStart(2, "0")}</b>`; }, h: "", p: hall.scaleTag("clock"), c: "plain load", on: (st) => st > 0.9 },
        { hf: (st) => { const L = hall.scaleNow(st); return `<i>CPU, target 60%</i><b class="${L.cpu > 60 ? "hot" : ""}">${Math.round(L.cpu)}%</b>`; }, h: "", p: hall.scaleTag("cpu"), c: "plain load", on: (st) => st > 0.9 },
        { hf: (st) => { const L = hall.scaleNow(st); return L.ready === L.want ? `<b>${L.ready} copies</b> running` : `<b>${L.ready} of ${L.want} copies</b> ready`; }, h: "", p: hall.scaleTag("n"), at: "below", c: "plain load n", on: (st) => st > 0.9 }] },
    /* ---------------- before we go ---------------- */
    // The ending is seven clicks on one camera path (worlds.js). wt: where on that path the beat rests. wi: which stop it is.
    { id: "home", space: "city", fall: 2.2, night: true, iris: true, wt: 6, wi: 0, start: { dusk: 1, wake: 1 }, set: { ...END_SET, lift: (st, from) => (from === "w_copper" || st > 3 ? 0.34 : 0) }, pos: "tl", cap: "<h1>Any agency, same shape.</h1><p>People ask. The agency answers.</p>" },
    ...["w_copper", "w_hearing", "w_drones", "w_bat", "w_nursery"].map((id, i) => ({ id, space: "city", fall: 2.2, night: true, iris: true, wt: 9 + 3 * i, wi: i + 1, start: { dusk: 1, wake: 1, lift: 0.34 }, set: END_SET, pos: "tl", cap: "", tags: () => city.worlds.tags(i) })),
    { id: "close", space: "city", fall: 2.2, night: true, iris: true, wt: 25.5, wi: 6, start: { dusk: 1, wake: 1, lift: 0.34 }, set: END_SET, pos: "tl", tags: () => city.worlds.closeTags(),
      cap: () => { const d = city.capDelay; return `<h1 class="late" style="animation-delay:${d}s">3,673 asks.<br>703 changed<br>the rule.</h1><p class="late" style="animation-delay:${d + 0.7}s">8 rules. 5 agencies.<br>All of it was already public.</p>`; }, credit: "k8s.undersigned.me" },
  ];
  const order = SECTIONS.flatMap((s) => s[1]); return order.map((id) => ALL.find((s) => s.id === id));
}
