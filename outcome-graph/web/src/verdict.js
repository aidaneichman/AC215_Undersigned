// Beat the model: guess how EPA answered an ask, then see EPA's answer and what Sonnet guessed.
// Every ask, verdict, quote and model guess comes from verdict-data.json (built from the record
// and the cached backtest predictions in eval/). Nothing is generated at runtime.
import "./pages.css";
import "./account.css";
import "./verdict.css";
import { initAuth, accountWidget } from "./auth.js";
import { esc, fmt, siteHeader, initShared } from "./shared.js";
import D from "./verdict-data.json";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const Q = new URLSearchParams(location.search);
const STATIC = matchMedia("(prefers-reduced-motion: reduce)").matches || Q.has("static") || (Q.has("auto") && !Q.has("anim"));
const ROUNDS = 10;
const MIX = { declined: 4, moved: 3, no_change: 3 };

// the three answers the model was scored on, in on-screen order (left, down, right)
const CLS = {
  declined: { label: "Declined", sub: "EPA said no", key: "1", arrow: "←", color: "#ff6b6b" },
  no_change: { label: "No change", sub: "explained or already in the rule", key: "2", arrow: "↓", color: "#8b9bb4" },
  moved: { label: "Adopted", sub: "fully or partly", key: "3", arrow: "→", color: "#3ddc97" },
};
const ORDER = ["declined", "no_change", "moved"];
const IDX = { moved: 0, declined: 1, no_change: 2 }; // order of the stored probabilities
const VERDICT = {
  adopted: ["Adopted", "#3ddc97"], partly_adopted: ["Partly adopted", "#f5c451"],
  already_required: ["Already in the rule", "#a98bff"], clarified: ["Explained, no change", "#8b9bb4"],
  declined: ["Declined", "#ff6b6b"],
};
const SH = {
  state: ["#6ea8ff", "State agency"], utility: ["#2fd4e6", "Utility"], trade: ["#f59e6b", "Trade group"],
  advocacy: ["#ff7ab6", "Advocacy"], industry: ["#c084fc", "Industry"], federal: ["#facc15", "Federal"],
  academic: ["#94a3b8", "Academic"], local: ["#a3e635", "Local gov't"],
};
const PLAYERS = [
  { k: "you", name: "You", color: "#f4f7fb" },
  { k: "record", name: "The model", sub: "Sonnet + EPA's record", color: "#2fd4e6", tip: "Claude Sonnet, shown how EPA answered similar asks in its other rules. Never saw this rule's answers." },
  { k: "blind", name: "Sonnet alone", sub: "no record", color: "#8fb6ff", tip: "Claude Sonnet with only the ask, its topic and who backed it." },
  { k: "base", name: "Always “declined”", color: "#6f7a90", tip: `Declined is EPA's most common answer: ${Math.round(D.all.declined * 100)}% of all ${fmt(D.all.n)} asks. Each game deals 4 in 10.` },
];
const BY_ID = Object.fromEntries(D.asks.map((a) => [a.id, a]));

// ------------------------------------------------------------------ game state
let rounds = [], picks = [], i = 0, phase = "guess", lock = 0;
const seen = new Set();
const guessOf = (a, k, n) => (k === "you" ? picks[n] : k === "record" ? a.gr : k === "blind" ? a.gb : "declined");
const hit = (k, n) => guessOf(rounds[n], k, n) === rounds[n].cls;
const score = (k) => picks.reduce((s, _, n) => s + hit(k, n), 0);
const streak = () => { let s = 0; for (let n = picks.length - 1; n >= 0 && hit("you", n); n--) s++; return s; };

function shuffle(xs) { for (let j = xs.length - 1; j > 0; j--) { const r = Math.floor(Math.random() * (j + 1)); [xs[j], xs[r]] = [xs[r], xs[j]]; } return xs; }
function deal() {
  if (Q.has("demo") && !seen.size && D.demo.length >= ROUNDS) return D.demo.slice(0, ROUNDS).map((id) => BY_ID[id]);
  const out = [], topics = new Set();
  const first = !seen.size && BY_ID[Q.get("ask")]; // ?ask=<id> opens on one ask
  if (first) return [first, ...shuffle(D.asks.filter((x) => x.id !== first.id && x.ask.length <= 100)).slice(0, ROUNDS - 1)];
  for (const [cls, n] of Object.entries(MIX)) {
    let got = 0;
    for (const a of shuffle(D.asks.filter((x) => x.cls === cls && x.ask.length <= 100 && !seen.has(x.id)))) {
      const t = a.rule + a.topic;
      if (topics.has(t)) continue;
      topics.add(t); out.push(a);
      if (++got === n) break;
    }
  }
  return shuffle(out);
}

// ------------------------------------------------------------------ shell
function shell() {
  $("#main").innerHTML = `
    <aside class="vd-side">
      <div class="vd-kick" id="roundno"></div>
      <h1>Can you beat the model?</h1>
      <p class="vd-lede">Real requests to EPA. Guess the answer before you see it.</p>
      <div class="vd-board" id="board">${PLAYERS.map((p) => `
        <div class="vb-row" data-k="${p.k}" style="--c:${p.color}"${p.tip ? ` title="${esc(p.tip)}"` : ""}>
          <span class="vb-name">${p.name}${p.sub ? `<small>${p.sub}</small>` : ""}</span><b class="vb-n">0</b>
          <span class="vb-dots">${"<i></i>".repeat(ROUNDS)}</span>
        </div>`).join("")}
      </div>
      <div class="vd-streak" id="streak"><b>0</b><span>streak</span></div>
      <p class="vd-note" title="${esc(D.source)}">Model guesses are cached Sonnet predictions from our backtest. It saw EPA's other rules, never this one.</p>
    </aside>
    <section class="vd-stage" id="stage"></section>`;
}

function board(pop) {
  $("#roundno").textContent = phase === "done" ? "Final score" : `Round ${Math.min(i + 1, ROUNDS)} of ${ROUNDS}`;
  for (const p of PLAYERS) {
    const row = $(`.vb-row[data-k="${p.k}"]`);
    $(".vb-n", row).textContent = score(p.k);
    $$(".vb-dots i", row).forEach((d, n) => {
      const c = n >= picks.length ? "" : hit(p.k, n) ? "hit" : "miss";
      d.className = c + (pop && n === picks.length - 1 ? " pop" : "") + (n === i && phase === "guess" ? " now" : "");
    });
  }
  const order = PLAYERS.map((p) => score(p.k)), best = Math.max(...order);
  $$(".vb-row").forEach((r, n) => r.classList.toggle("lead", picks.length > 0 && order[n] === best));
  const s = streak(), el = $("#streak");
  $("b", el).textContent = s;
  el.classList.toggle("hot", s >= 3);
  if (pop && s > 0) { el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }
}

// ------------------------------------------------------------------ card
const chip = ([name, sh]) => `<span class="chip" style="--c:${SH[sh]?.[0] || "#94a3b8"}" title="${esc(SH[sh]?.[1] || sh)}"><i></i>${esc(name.length > 44 ? name.slice(0, 42).trimEnd() + "…" : name)}</span>`;

function bar(a, k) {
  if (k === "you") {
    const c = CLS[picks[i]];
    return `<span class="pb one"><em style="flex:1;--c:${c.color}" class="top">${c.label}</em></span>`;
  }
  const p = a[k], g = k === "record" ? a.gr : a.gb;
  return `<span class="pb">${ORDER.map((c) => {
    const v = p[IDX[c]];
    return v ? `<em style="flex:${Math.max(v, 4)};--c:${CLS[c].color}" class="${c === g ? "top" : ""}" title="${CLS[c].label} ${v}%">${c === g ? `${CLS[c].label} ${v}%` : v >= 16 ? v + "%" : ""}</em>` : "";
  }).join("")}</span>`;
}

function card(a) {
  const [vl, vc] = VERDICT[a.verdict];
  const R = D.rules[a.rule];
  return `
  <div class="vd-deck">
    ${i < ROUNDS - 2 ? '<div class="ghost g2"></div>' : ""}${i < ROUNDS - 1 ? '<div class="ghost g1"></div>' : ""}
    <div class="vd-drag" id="drag">
      <div class="vd-card" id="card" style="--v:${vc}">
        <div class="face front">
          <div class="c-top"><span class="rule">${esc(R.title)} · ${R.year}</span><span class="topic">${esc(a.topic)}</span></div>
          <div class="c-kick">Commenters asked EPA to</div>
          <div class="c-ask${a.ask.length > 80 ? " long" : ""}">${esc(a.ask)}</div>
          <div class="c-who">
            <div class="chips">${a.backers.map(chip).join("")}${a.more ? `<span class="chip more">+${a.more} more</span>` : ""}</div>
            <div class="c-count"><b>${fmt(a.for)}</b> commenter${a.for === 1 ? "" : "s"} asked for this${a.against ? ` · <b>${fmt(a.against)}</b> against` : ""}</div>
          </div>
          <div class="stamp" id="stamp"></div>
        </div>
        <div class="face back">
          <div class="b-head">
            <div><div class="c-kick">EPA's answer</div><div class="b-verdict">${vl}</div></div>
            <span class="b-chg ${a.changed ? "yes" : ""}"><i></i>${a.changed ? "Final rule text changed" : "Rule text did not change"}</span>
          </div>
          <blockquote class="b-quote">“${esc(a.quote)}”<cite>EPA response to comments${a.page ? `, p. ${fmt(a.page)}` : ""}</cite></blockquote>
          ${a.change ? `<div class="b-what"><b>${a.changed ? "What changed" : "In the final rule"}</b>${esc(a.change)}</div>` : ""}
          <div class="b-guess" id="guesses"></div>
        </div>
      </div>
    </div>
  </div>
  <div class="vd-ctl" id="ctl"></div>`;
}

function controls() {
  const el = $("#ctl");
  if (phase === "guess") {
    el.innerHTML = `<div class="btns">${ORDER.map((c) => `
      <button type="button" class="ans" data-c="${c}" style="--c:${CLS[c].color}">
        <kbd>${CLS[c].key}</kbd><span><b>${CLS[c].label}</b><small>${CLS[c].sub}</small></span><kbd class="ar">${CLS[c].arrow}</kbd>
      </button>`).join("")}</div>`;
    return;
  }
  const you = hit("you", i), m = hit("record", i);
  const line = you && m ? "You and the model both got it." : you ? "You got it. The model missed." : m ? "The model got it. You missed." : "You both missed.";
  el.innerHTML = `<div class="after"><span class="say ${you ? "ok" : "no"}">${line}</span>
    <button type="button" class="next" id="next">${i === ROUNDS - 1 ? "See results" : "Next ask"}<kbd>Space</kbd></button></div>`;
}

function show(enter = true) {
  const a = rounds[i];
  $("#stage").innerHTML = card(a);
  controls();
  board(false);
  if (enter && !STATIC) $("#drag").classList.add("enter");
  drag();
}

function pick(cls, instant) {
  if (phase !== "guess" || Date.now() < lock) return;
  const a = rounds[i];
  picks[i] = cls; seen.add(a.id); phase = "reveal"; lock = Date.now() + (instant ? 0 : 650);
  $("#guesses").innerHTML = PLAYERS.slice(0, 3).map((p) => `
    <div class="g-row"><span class="g-name" style="--c:${p.color}"><i></i>${p.name}</span>${bar(a, p.k)}<span class="g-mark ${hit(p.k, i) ? "ok" : "no"}">${hit(p.k, i) ? "✓" : "✕"}</span></div>`).join("");
  const d = $("#drag");
  d.style.transform = ""; d.classList.remove("enter", "dragging");
  $("#card").classList.add("flipped", hit("you", i) ? "right" : "wrong");
  controls();
  if (instant || STATIC) board(false); else setTimeout(() => board(true), 520);
}

function next(instant) {
  if (phase !== "reveal" || Date.now() < lock) return;
  const go = () => { i++; if (i >= ROUNDS) { phase = "done"; results(); } else { phase = "guess"; show(!instant); } };
  if (instant || STATIC) return go();
  lock = Date.now() + 380;
  $("#drag").classList.add("leave");
  $("#ctl").classList.add("fade");
  setTimeout(go, 300);
}

// drag the card: left declined, right adopted, down no change
function drag() {
  const d = $("#drag"), stamp = $("#stamp");
  let sx = 0, sy = 0, on = false, dir = null;
  const read = (dx, dy) => (Math.abs(dx) > Math.abs(dy) * 0.9 ? (dx > 0 ? "moved" : "declined") : dy > 0 ? "no_change" : null);
  d.addEventListener("pointerdown", (e) => {
    if (phase !== "guess" || e.button) return;
    on = true; sx = e.clientX; sy = e.clientY; d.setPointerCapture(e.pointerId); d.classList.remove("enter"); d.classList.add("dragging");
  });
  d.addEventListener("pointermove", (e) => {
    if (!on) return;
    const dx = e.clientX - sx, dy = e.clientY - sy, dist = Math.hypot(dx, dy);
    d.style.transform = `translate(${dx}px, ${dy * 0.8}px) rotate(${dx / 28}deg)`;
    dir = dist > 24 ? read(dx, dy) : null;
    if (dir) { stamp.textContent = CLS[dir].label; stamp.style.setProperty("--c", CLS[dir].color); stamp.dataset.c = dir; }
    stamp.style.opacity = dir ? Math.min(1, (dist - 24) / 80) : 0;
    $$(".ans").forEach((b) => b.classList.toggle("aim", b.dataset.c === dir && dist > 100));
  });
  const up = (e) => {
    if (!on) return;
    on = false; d.classList.remove("dragging");
    const dist = Math.hypot(e.clientX - sx, e.clientY - sy);
    stamp.style.opacity = 0;
    if (dir && dist > 100) pick(dir); else { d.style.transform = ""; $$(".ans").forEach((b) => b.classList.remove("aim")); }
  };
  d.addEventListener("pointerup", up);
  d.addEventListener("pointercancel", up);
}

// ------------------------------------------------------------------ results
function results() {
  board(false);
  const S = Object.fromEntries(PLAYERS.map((p) => [p.k, score(p.k)]));
  const head = S.you > S.record ? "You beat the model." : S.you < S.record ? "The model wins this one." : "A tie with the model.";
  const both = rounds.filter((_, n) => !hit("you", n) && !hit("record", n)).length;
  const mark = (k, n) => `<i class="m ${hit(k, n) ? "hit" : "miss"}" style="--c:${PLAYERS.find((p) => p.k === k).color}" title="${PLAYERS.find((p) => p.k === k).name}: ${CLS[guessOf(rounds[n], k, n)].label}"></i>`;
  $("#stage").innerHTML = `
  <div class="vd-res${STATIC ? "" : " enter"}">
    <div class="r-head ${S.you > S.record ? "win" : S.you < S.record ? "lose" : ""}">${head}</div>
    <div class="r-tiles">${PLAYERS.map((p) => `<div class="r-tile${p.k === "you" ? " me" : ""}" style="--c:${p.color}"${p.tip ? ` title="${esc(p.tip)}"` : ""}><b>${S[p.k]}<small>/${ROUNDS}</small></b><span>${p.name}</span></div>`).join("")}</div>
    <div class="r-list">
      <div class="r-row r-hd"><span></span><span>The ask</span><span>EPA</span><span title="You, the model, Sonnet alone">You · Model · Alone</span></div>
      ${rounds.map((a, n) => { const [vl, vc] = VERDICT[a.verdict]; const bm = !hit("you", n) && !hit("record", n); return `
      <div class="r-row${bm ? " both" : ""}" title="${esc(a.quote)}">
        <span class="r-n">${n + 1}</span><span class="r-ask">${esc(a.ask)}</span>
        <span class="r-v" style="--c:${vc}"><i></i>${vl}</span>
        <span class="r-m">${mark("you", n)}${mark("record", n)}${mark("blind", n)}${bm ? "<em>both missed</em>" : ""}</span>
      </div>`; }).join("")}
    </div>
    <div class="r-foot">
      <span>${both ? `You and the model both missed ${both}.` : "No ask fooled you both."} Across all ${fmt(D.all.n)} asks the model gets ${Math.round(D.all.record * 100)}%, Sonnet alone ${Math.round(D.all.blind * 100)}%.</span>
      <button type="button" class="next" id="again">Play again<kbd>Enter</kbd></button>
    </div>
  </div>`;
}

function start() {
  rounds = deal(); picks = []; i = 0; phase = "guess"; lock = 0;
  show();
}

// ------------------------------------------------------------------ input
document.addEventListener("click", (e) => {
  const b = e.target.closest(".ans");
  if (b) return pick(b.dataset.c);
  if (e.target.closest("#next")) return next();
  if (e.target.closest("#again")) return start();
});
addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
  const k = e.key;
  if (phase === "guess") {
    const c = k === "1" || k === "ArrowLeft" ? "declined" : k === "2" || k === "ArrowDown" || k === "ArrowUp" ? "no_change" : k === "3" || k === "ArrowRight" ? "moved" : null;
    if (c) { e.preventDefault(); $(`.ans[data-c="${c}"]`)?.classList.add("aim"); pick(c); }
  } else if (k === " " || k === "Enter" || k === "ArrowRight") {
    e.preventDefault();
    if (phase === "reveal") next(); else if (k !== "ArrowRight") start();
  }
});

siteHeader($("#top"));
if (STATIC) document.body.classList.add("vd-static");
shell();
start();
// ?auto=mdn! plays those guesses at once (d declined, n no change, m adopted); a trailing ! stays on the reveal
const auto = Q.get("auto") || "";
[...auto.replace("!", "")].forEach((ch, n, all) => {
  pick({ d: "declined", n: "no_change", m: "moved" }[ch] || "declined", STATIC);
  if (!(auto.endsWith("!") && n === all.length - 1)) next(true);
});
try {
  await initAuth();
  accountWidget($("#account"));
} catch { /* the page plays fine signed out */ }
initShared("verdict");
