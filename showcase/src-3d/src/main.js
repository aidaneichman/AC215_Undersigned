// Undersigned, the booth piece: one 3D world that opens on the building the visitor is standing in.
// main.js is the stage manager: which beat we are on, the camera (guided or free), the words on screen, the pointer and the keys.
// The rule for words: on a step every word goes at once, the camera moves, and the new words come up only when it has arrived.
import { THREE, V, clamp, ease, smoothstep, boot } from "./core.js";
import { makeIris } from "./iris.js";
import { makeCity } from "./city.js";
import { makeTunnel } from "./tunnel.js";
import { makeKitchen } from "./kitchen.js";
import { makeHall } from "./hall.js";
import { makeScenes, SECTIONS, TITLES } from "./scenes.js";
import { DRAWERS, drawerHtml } from "./drawer.js";
import { makeCtl } from "./explore.js";

const COARSE = matchMedia("(pointer: coarse)"), IDLE_BACK = 75, LOOP = 60; // seconds with no input before any state returns to the opening, and how long one pass of the opening lasts
stage();

function stage() {
  const $ = (i) => document.getElementById(i);
  const G = boot(), { scene, cam } = G, iris = makeIris(); scene.add(iris.group);
  const W = { city: makeCity(G), tunnel: makeTunnel(G), kitchen: makeKitchen(G), hall: makeHall(G), brk: 0 }, booth = W.city.booth;
  const SCENES = makeScenes(W), BY = Object.fromEntries(SCENES.map((s) => [s.id, s])), order = SCENES.map((s) => s.id);

  /* ---------------- state ---------------- */
  const ZERO = { lift: 0, lead: 0, one: 0, cut: 0, night: 0, bloom: 0, focus: 0, gps: 0, wake: 0, glow: 0, tap: 0, dusk: 0, ink: 0, flat: 0, arc: 0, u: 0 };
  const S = { ...ZERO }, goal = { ...ZERO }; let liftV = 0;
  let cur = SCENES[0], prev = "", want = null, joinT = 0, t0 = 0, last = performance.now() / 1000, shake = 0, arriveAt = 0, shown = true, warming = false, attracting = 0, lastInput = last, idleOff = false, nightOn = false;
  const pos = V(), tgt = V(), fromP = V(), fromT = V(), goalP = V(), goalT = V(), midP = V(); let camT = 0, camD = 0, camEase = ease.io, useMid = false, look = 1;
  const ui = $("ui"), cap = $("cap"), fade = $("fade"), tagsEl = $("tags"), credit = $("credit"), foot = $("foot"), tip = $("tip"), where = $("where"), more = $("more"); let labels = [];
  const val = (g, st) => (typeof g === "function" ? g(st, prev) : g), clock = () => performance.now() / 1000;
  const ctl = makeCtl(cam, pos, tgt, { lim: () => (typeof cur.lim === "function" ? cur.lim() : cur.lim), fix: booth.fix });
  const poke = () => { lastInput = clock(); ctl.touch(lastInput); };

  // A press that starts on a marked place can still turn into a drag or a pinch, so it goes through the same handler as the canvas.
  function setLabels(L) { tagsEl.innerHTML = ""; labels = (L || []).map((l) => { const e = document.createElement(l.go || l.act ? "button" : "div"); e.className = "tag " + (l.c || "") + " " + (l.at || "above"); e.innerHTML = l.hf ? l.hf(0) : l.h; if (l.go || l.act) { e.onclick = (ev) => ev.stopPropagation(); e.onpointerdown = (ev) => { ev.preventDefault(); down(ev, () => { poke(); hideTip(); if (l.act === "pulse") secClick(); else enter(l.go); }); }; } tagsEl.appendChild(e); return { ...l, e }; }); }
  // Move the camera to a named view of a space. mid: a view to swing through on the way. look > 1 turns the eye to the new subject sooner than the body gets there.
  function moveCam(key, space, dur, easing = ease.io, mid, lk = 1) { const [p, t] = W[space].cams[key](); fromP.copy(pos); fromT.copy(tgt); goalP.copy(p); goalT.copy(t); camD = dur; camT = clock(); camEase = easing; look = lk;
    useMid = !!(mid && dur); if (useMid) midP.copy(W[space].cams[mid]()[0]); if (!dur) { pos.copy(p); tgt.copy(t); } }
  const hideText = () => { shown = false; ui.classList.add("moving"); };
  function showText() { const n = cur; shown = true; document.body.classList.remove("via");
    cap.className = (typeof n.pos === "function" ? n.pos(W) : n.pos) || "tl"; cap.innerHTML = typeof n.cap === "function" ? n.cap(W) : n.cap || "";
    credit.textContent = n.credit || ""; credit.className = n.credit ? "on" : ""; foot.innerHTML = (COARSE.matches ? (n.foot || "").replace("Scroll", "Pinch").replace("Click", "Tap") : n.foot) || ""; foot.className = n.foot ? "on" : "";
    setLabels(n.tags?.()); ui.classList.remove("moving"); }
  const setBody = (n, via) => { nightOn = n.nightAuto ? S.night > 0.5 : !!n.night; document.body.className = (nightOn ? "night " : "day ") + n.space + " at-" + n.id + " ready" + (via ? " via" : "") + (n.free ? " free" : "") + (idleOff ? " hold" : ""); };

  // how: "move" stays in the same space, "jump" lands in a new one (and then moves from inCam, when there is one), "instant" is for the list, the hash and tests
  function swap(n, how, inCam, via) {
    shutDrawer(true); hideTip(); closeMore(); ctl.release(); booth.hover.sec = booth.hover.ground = 0; W.tunnel.mark(-1); if (!(n.id === "all" && cur.space === "tunnel")) dropBead(); if (n.id !== "all" && W.tunnel.word) { setFind(""); findEl.blur(); }
    const jump = how !== "move"; prev = cur.id; cur = n; t0 = clock(); hideText();
    Object.assign(goal, ZERO, n.set);
    if (jump) { for (const k in S) S[k] = val(goal[k], 0); liftV = 0; Object.assign(S, n.start); if (n.space === "tunnel") { S.u = how === "instant" ? goal.u : via ? W.tunnel.U0 : n.from ?? 0.02; W.tunnel.speed = via ? via.v : 0; if (via) S.focus = S.gps = 0; } }
    W.tunnel.rush = false; if (jump) for (const k in W) if (k !== n.space) W[k].leave?.();
    for (const k in W) if (W[k].root) W[k].root.visible = k === n.space; if (n.space !== "tunnel") W.tunnel.calm.visible = false; if (n.space !== "city") W.city.sleep(); /* the worlds hang in the scene itself, so leaving the city has to put them away */
    setBody(n, via); iris.group.visible = !!n.iris;
    let d = 0; const from = how === "jump" ? inCam || n.camFrom : null;
    if (n.space === "tunnel") d = how === "instant" ? 0 : via ? (val(goal.u, 0) - W.tunnel.U0) / 0.52 + 0.2 : n.dur || 1.2;
    else if (n.cam) { if (how === "move") moveCam(n.cam, n.space, (d = (typeof n.dur === "function" ? n.dur(prev) : n.dur) || 1.2), ease[n.camEase] || ease.io, n.mid, n.look); else if (from) { moveCam(from, n.space, 0); moveCam(n.cam, n.space, (d = n.durIn || 1.0), ease.out); } else moveCam(n.cam, n.space, 0); }
    arriveAt = t0 + d; W[n.space].enter?.(n, how, prev);
    try { if (!warming && location.hash.slice(1) !== n.id) history.replaceState(null, "", "#" + n.id); } catch { /* a file page may refuse: the hash is only a convenience */ }
    if (!d && !warming) showText(); tell();
  }
  // The joins between spaces: an out-move in the old space, a short wash of water, and an in-move in the new one.
  const JOINS = {
    "who>answer": { shot: "dive", words: 0.45 }, // one unbroken shot, no wash: see city.js
    "tap>s_search": { out: () => moveCam("drain", "kitchen", 0.6, ease.in), dur: 0.6, inShot: "inlet" }, // down the drain into the dark, and out of a pipe in the roof of the hall
    "ci>home": { out: () => moveCam("riser", "hall", 0.65, ease.in), dur: 0.65, wash: "sky", in: "homeUp" },
  };
  // Go to a beat. A press during a move goes on from wherever the camera is. A press during a join changes where the join lands.
  function enter(id, o = {}) {
    const n = BY[id]; if (!n) return false; closeMore(); hideTip();
    if (attracting) return true; // the dip to dark before the opening is half a second: nothing else starts inside it
    if (id === "sec" && !o.instant) { if (cur.space !== "city" || cur.wt != null || joinT || shotOn) { attract(); return true; } booth.intro = false; } // from anywhere but the neighborhood, the opening starts over
    if (joinT) { if (shotOn && n.space === cur.space && clock() - shotT0 < W[cur.space].shotFree[shotOn]) { clearTimeout(joinT); joinT = 0; want = null; endShot(); swap(n, "move"); return true; } /* called off before Iris has gone in: carry on from here */ want = n; tell(); return true; }
    if (shotOn) endShot(); // a press during an arriving shot goes on from wherever the camera is
    if (o.instant) { swap(n, "instant"); return true; }
    if (n.space === cur.space && (n.wt == null) !== (cur.wt == null)) { // between the neighborhood and the worlds of the ending there is no path to fly: dip to dark
      hideText(); ctl.release(); want = n; fade.className = "deep on"; tell(); joinT = setTimeout(() => { const w = want; want = null; joinT = 0; swap(w, "instant"); requestAnimationFrame(() => fade.classList.remove("on")); }, 320); return true; }
    if (n.space === cur.space) { swap(n, "move"); return true; }
    hideText(); ctl.release(); want = n; const from = cur.id, j = JOINS[from + ">" + id], sh = j && j.shot, sp = W[cur.space], d = sh ? sp.shotLen[sh] : j ? j.dur : 0.14; if (sh) { shotOn = sh; shotT0 = clock(); sp.startShot(sh); } else if (j) j.out(); tell();
    if (!sh && !(j && j.inShot)) setTimeout(() => { if (joinT) fade.className = (j ? j.wash : "deep") + " on"; }, Math.max(0, d - (j && j.wash === "sky" ? 0.34 : 0.1)) * 1000);
    joinT = setTimeout(() => { const w = want, jj = JOINS[from + ">" + w.id], via = sh && w.space !== cur.space ? sp.shotOut(sh, W[w.space]) : null; want = null; joinT = 0; endShot(); if (w.space === cur.space) swap(w, "instant"); else { swap(w, "jump", via ? via.cam : jj && jj.in, via); const is = jj && jj.inShot, len = is && W[w.space].shotLen?.[is]; if (len) { hideText(); shotOn = is; shotT0 = clock(); W[w.space].startShot(is); arriveAt = t0 + len; inT = setTimeout(() => { inT = 0; endShot(); }, len * 1000); } if (jj && jj.words != null) arriveAt = t0 + jj.words; /* the words do not wait for the camera to stop */ } /* a shot can also start a space: the cut falls where both sides show the same thing */ requestAnimationFrame(() => fade.classList.remove("on")); }, d * 1000);
    return true;
  }
  let shotOn = "", shotT0 = 0, inT = 0; function endShot() { if (inT) { clearTimeout(inT); inT = 0; } if (!shotOn) return; W[cur.space].endShot?.(); shotOn = ""; cam.up.set(0, 1, 0); if (cam.near !== 0.5) { cam.near = 0.5; cam.updateProjectionMatrix(); } }

  /* ---------------- the opening: the SEC draws itself, the city fills in, and it loops until somebody touches it ---------------- */
  function startIntro() { booth.intro = true; swap(BY.sec, "instant"); moveCam("secNear", "city", 0); moveCam("sec", "city", 17.5, (x) => ease.io(Math.max(0, (x - 0.5) / 0.5)) * 0.94 + x * 0.06); arriveAt = t0 + BY.sec.textAt; hideText(); }
  function attract() { if (attracting) return; clearTimeout(joinT); joinT = 0; want = null; clearTimeout(clickT); endShot(); hideText(); closeMore(); hideTip(); ctl.release(); fade.className = "dark on";
    attracting = setTimeout(() => { attracting = 0; startIntro(); requestAnimationFrame(() => requestAnimationFrame(() => fade.classList.remove("on"))); }, 430); }
  const looping = () => cur.id === "sec" && booth.intro && lastInput < t0; // the opening, and nobody has touched it yet

  /* ---------------- the groups of wheels that open on the two testing slides ---------------- */
  // Right arrow opens them one after another and then goes on. A click on a group opens that one, and a click anywhere closes it.
  const drawer = $("drawer"), groups = () => (joinT || want ? 0 : DRAWERS[cur.id]?.length || 0);
  function openDrawer(i) { W.hall.open = i; document.body.classList.add("opened"); drawer.classList.remove("on"); drawer.innerHTML = `<div>${drawerHtml(cur.id, i)}</div><s></s>`; void drawer.offsetWidth; drawer.classList.add("on"); moveCam(`${cur.id}_${i}`, "hall", 0.75); }
  function shutDrawer(quiet) { if (W.hall.open < 0) return false; W.hall.open = -1; drawer.classList.remove("on"); document.body.classList.remove("opened"); if (!quiet) moveCam(cur.cam, "hall", 0.75); return true; }
  function step(d) { const n = groups(), o = W.hall.open; if (n && d > 0 && o < n - 1) return openDrawer(o + 1); if (n && d < 0 && o > 0) return openDrawer(o - 1); if (n && d < 0 && o === 0) return shutDrawer(); go(d); }
  const groupAt = (e) => { for (let i = 0; i < groups(); i++) { const [a, b] = W.hall.groupBox(cur.id, i).map((p) => p.project(cam)), x = (e.clientX / innerWidth) * 2 - 1, y = 1 - (e.clientY / innerHeight) * 2; if (x > a.x && x < b.x && y > a.y && y < b.y) return i; } return -1; };
  addEventListener("click", (e) => { if (e.target.closest?.("#hud,#more,.tag")) return; if (shutDrawer()) return; const i = groupAt(e); if (i >= 0) openDrawer(i); });
  addEventListener("mousemove", (e) => { if (cur.space !== "hall") return; const c = groups() && (W.hall.open >= 0 || groupAt(e) >= 0) ? "pointer" : ""; if (cv.style.cursor !== c) cv.style.cursor = c; });
  const at = () => (want || cur).id;
  // past the last beat the story starts over, so nobody can run off the end
  const go = (d) => { const i = order.indexOf(at()) + d; if (i >= order.length) return enter("sec"); enter(order[clamp(i, 0, order.length - 1)]); };

  /* ---------------- the pointer: free look in the neighborhood, a slide along the pipe, and the things that can be clicked ---------------- */
  const cv = G.renderer.domElement, ptrs = new Map(), ray3 = new THREE.Raycaster(), nd = new THREE.Vector2(); let downAt = 0, moved = 0, lastMoveT = 0, btn = 0, shiftK = false, pinch = null, lastTap = { t: -9, x: 0, y: 0 }, clickT = 0, mouse = null, tipT = 0;
  const freeOK = () => cur.free && cur.space === "city" && !joinT && !shotOn && !want && !attracting;
  const grab = () => { if (!ctl.on) { camD = 0; useMid = false; ctl.adopt(); ctl.spin = cur.spin || 0; } };
  const rayAt = (x, y) => { nd.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2); ray3.setFromCamera(nd, cam); return ray3.ray; };
  const NAMES = { a: ["Adopted", "#3ddc97", 141], p: ["Partly adopted", "#f5c451", 41], r: ["Already in the rule", "#a98bff", 56], e: ["Explained, no change", "#8b9bb4", 152], d: ["Declined", "#ff5a52", 442] };
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;"), SAID = { a: "EPA adopted it", p: "EPA adopted part of it", r: "EPA said the rule already requires it", e: "EPA explained, and changed nothing", d: "EPA declined" };
  const beadHtml = (i) => { const T = W.tunnel, a = T.ask(i), [name, c] = NAMES[a.v]; return `<em>${esc(a.t)}</em><span><i style="--c:${c}"></i><b>${name}</b></span>`; };
  // A picked bead: the request in large type, and how EPA answered it. Clicking another bead moves on to that one.
  const askEl = $("req"); let askOn = -1, askAt = null;
  function pickBead(i) { const T = W.tunnel, a = T.ask(i), [name, c] = NAMES[a.v]; if (cur.id !== "all" && !(cur.id === "answer" && i === T.FOCUS) && !((cur.id === "gps" || cur.id === "won") && i === T.GPS)) { swap(BY.all, "move"); arriveAt = t0; goal.focus = goal.gps = 0; }
    if (cur.id === "all") goal.u = clamp(T.uOf(i) - 0.034, 0.03, 0.93); T.select(i); askOn = i; hideTip(); askAt = mouse ? { ...mouse } : null;
    askEl.innerHTML = `<small>Request ${i + 1} of 832</small><p>${esc(a.t)}</p><div style="--c:${c}"><i></i><b>${SAID[a.v]}.</b>${a.c ? "<span>The rule text changed.</span>" : a.v === "a" || a.v === "p" ? "" : "<span>The rule text stayed the same.</span>"}</div><u>Click another dot, or anywhere else to close</u>`; document.body.classList.add("asking"); }
  const findEl = $("find"), foundEl = $("found"); function setFind(v) { if (findEl.value !== v) findEl.value = v; const n = W.tunnel.find(v); foundEl.textContent = v.trim() ? (n === 1 ? "1 request has it" : n + " requests have it") : ""; }
  findEl.addEventListener("input", () => { poke(); dropBead(); setFind(findEl.value); }); findEl.addEventListener("pointerdown", (e) => e.stopPropagation());
  function dropBead() { if (askOn < 0) return false; askOn = -1; W.tunnel.select(-1); document.body.classList.remove("asking"); return true; }
  function showTip(h, x, y, ms) { if (tip.dataset.h !== h) { tip.innerHTML = h; tip.dataset.h = h; } tip.classList.add("on"); const w = tip.offsetWidth, hh = tip.offsetHeight; tip.style.transform = `translate(${clamp(x + 16, 8, innerWidth - w - 8).toFixed(0)}px,${clamp(y + 20, 8, innerHeight - hh - 8).toFixed(0)}px)`; clearTimeout(tipT); if (ms) tipT = setTimeout(hideTip, ms); }
  function hideTip() { clearTimeout(tipT); tip.classList.remove("on"); }
  // Sliding along the pipe leaves the beat we were on: the words become the ones for all 832, and the camera stays where the hand put it.
  function scrub(du) { if (joinT || want || shotOn || !shown) return; const u = clamp(val(goal.u, 0) + du, 0.05, 0.93); dropBead(); if (cur.id !== "all") { swap(BY.all, "move"); arriveAt = t0; } goal.u = u; goal.focus = goal.gps = 0; }
  function secClick() { booth.pulse = clock(); if (freeOK()) { grab(); ctl.flyTo(V(W.city.cx, 0, W.city.cz), clamp(330 / ctl.d, 0.35, 1)); } }
  function tap(x, y, touch) {
    const now = clock(), dbl = now - lastTap.t < 0.34 && Math.hypot(x - lastTap.x, y - lastTap.y) < 34; lastTap = { t: dbl ? -9 : now, x, y };
    if (cur.space === "tunnel") { if (!shown || joinT) return; const T = W.tunnel, i = T.pickBead(rayAt(x, y)); T.mark(i); if (i === T.FOCUS && cur.id !== "answer") { dropBead(); enter("answer"); } else if (i === T.GPS && cur.id !== "gps" && cur.id !== "won") { dropBead(); enter("gps"); } else if (i === T.GPS && cur.id === "gps") enter("won"); else if (i >= 0) pickBead(i); else { dropBead(); hideTip(); } return; }
    if (!freeOK()) return; const pk = booth.pick(rayAt(x, y)); clearTimeout(clickT);
    if (dbl) { if (pk) { grab(); ctl.flyTo(pk.p, 0.45); } return; }
    if (!pk || cur.id === "who") return;
    // a single click waits a moment, so the first half of a double click does not lift the street
    if (pk.what === "sec" && S.lift < 0.5) clickT = setTimeout(secClick, 250); else if (cur.ground) { const to = cur.ground; clickT = setTimeout(() => { if (freeOK()) enter(to); }, 250); }
  }
  let pinAct = null;
  function down(e, act) { poke(); findEl.blur(); try { cv.setPointerCapture(e.pointerId); } catch {} ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinch = null; lastMoveT = e.timeStamp; hideTip(); closeMore();
    if (ptrs.size === 1) { downAt = clock(); moved = 0; btn = e.button; shiftK = e.shiftKey; pinAct = act || null; } else { moved = 99; pinAct = null; }
    if (freeOK()) { grab(); ctl.drag = true; cv.style.cursor = "grabbing"; } }
  cv.addEventListener("pointerdown", (e) => down(e));
  cv.addEventListener("pointermove", (e) => { const p = ptrs.get(e.pointerId); if (!p) { if (e.pointerType === "mouse") mouse = { x: e.clientX, y: e.clientY }; return; }
    poke(); const dx = e.clientX - p.x, dy = e.clientY - p.y, dtE = Math.max((e.timeStamp - lastMoveT) / 1000, 1 / 240); lastMoveT = e.timeStamp; p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
    if (cur.space === "tunnel") { if (cur.scrub && moved > 8 && ptrs.size === 1) scrub(dy * 0.0007 - dx * 0.0004); return; }
    if (!ctl.on || !freeOK()) return;
    if (ptrs.size === 1) { if (moved < 5) return; if (btn === 2 || btn === 1 || shiftK) ctl.pan(dx, dy, dtE); else ctl.orbit(dx, dy, dtE); }
    else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dist = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
      if (pinch) { ctl.pan(mx - pinch.mx, my - pinch.my, dtE); if (dist > 12 && pinch.dist > 12) ctl.zoom(pinch.dist / dist, mx, my); let da = ang - pinch.ang; da = Math.atan2(Math.sin(da), Math.cos(da)); if (Math.abs(da) < 0.5) ctl.twist(da); } pinch = { mx, my, dist, ang }; } });
  const up = (e) => { const p = ptrs.get(e.pointerId); if (!p) return; ptrs.delete(e.pointerId); pinch = null;
    if (ptrs.size) { moved = 99; return; } ctl.drag = false; ctl.letGo(e.timeStamp - lastMoveT > 90); cv.style.cursor = ""; mouse = e.pointerType === "mouse" ? { x: e.clientX, y: e.clientY } : null;
    const act = pinAct; pinAct = null; if (e.type !== "pointerup" || moved >= 9 || btn !== 0) return; if (act) act(); else if (clock() - downAt < 0.5) tap(e.clientX, e.clientY, e.pointerType !== "mouse"); };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up); cv.addEventListener("pointerleave", (e) => { if (e.pointerType !== "mouse") return; mouse = null; booth.hover.sec = booth.hover.ground = 0; W.tunnel.mark(-1); hideTip(); });
  cv.addEventListener("contextmenu", (e) => e.preventDefault());
  cv.addEventListener("wheel", (e) => { e.preventDefault(); poke(); const dy = clamp(e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1), -140, 140);
    if (cur.space === "tunnel") { if (cur.scrub) scrub(-dy * 0.00045); return; }
    if (!freeOK()) return; grab(); ctl.zoom(Math.exp(dy * (e.ctrlKey ? 0.0105 : 0.0023)), e.clientX, e.clientY); }, { passive: false });
  addEventListener("wheel", (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false }); // a pinch on the trackpad never zooms the page itself
  for (const t of ["gesturestart", "gesturechange"]) addEventListener(t, (e) => e.preventDefault());
  // what the mouse is resting on, worked out once a frame
  function hover() { if (!mouse || ptrs.size) return; const { x, y } = mouse, T = W.tunnel; let c = "";
    if (cur.space === "tunnel") { const i = shown && !joinT ? T.pickBead(rayAt(x, y)) : -1; if (askAt && Math.hypot(x - askAt.x, y - askAt.y) < 8) { T.mark(-1); cv.style.cursor = ""; return; } /* the camera is turning under a still pointer: no new tip until the hand moves */ askAt = null; T.mark(i); if (i >= 0) { c = "pointer"; if (i === askOn) hideTip(); else showTip(beadHtml(i), x, y); } else hideTip(); }
    else if (freeOK()) { const pk = cur.id === "who" ? null : booth.pick(rayAt(x, y)), sec = pk?.what === "sec" && S.lift < 0.5, gr = !!pk && !sec && !!cur.ground; booth.hover.sec = sec ? 1 : 0; booth.hover.ground = gr ? 1 : 0; c = sec || gr ? "pointer" : "grab";
      if (sec) showTip("<b>Science and Engineering Complex</b><span>You are standing in it.</span>", x, y); else if (gr) showTip(`<span>${S.lift > 0.5 ? "Click to put the street back" : "Click to lift the street"}</span>`, x, y); else hideTip(); }
    else if (cur.space !== "hall") { hideTip(); } else return;
    if (cv.style.cursor !== c) cv.style.cursor = c; }

  /* ---------------- one frame ---------------- */
  const ctx = { S, goal, iris, pos, tgt, shake: (a) => { shake = Math.max(shake, a); } }, v = V(), v2 = V(), v3 = V(), UPV = V(0, 1, 0), edgeY = [];
  function frame(now, fixed) {
    const dt = fixed || Math.min(0.05, Math.max(now - last, 0.0001)); last = now; const st = now - t0, k = (r) => 1 - Math.exp(-r * dt), sp = W[cur.space];
    for (const x in S) { if (x === "u" || x === "lift") continue; S[x] += (val(goal[x], st) - S[x]) * k(x === "ink" || x === "flat" || x === "arc" ? 14 : x === "cut" || x === "one" || (x === "lead" && !goal.lead) ? 9 : x === "tap" ? 3 : x === "night" || x === "bloom" ? 4.5 : 3); }
    { const w = cur.fall || 1.8, a = w * w * (val(goal.lift, st) - S.lift) - 2 * w * liftV; liftV += a * dt; S.lift += liftV * dt; if (S.lift < 0) { S.lift = 0; liftV = 0; } }
    if (cur.space !== "tunnel") {
      if (ctl.on) ctl.step(dt, now);
      else { const f = camD ? clamp((now - camT) / camD, 0, 1) : 1, e = camEase(f), e2 = look === 1 ? e : camEase(Math.min(1, f * look));
        if (useMid) { const a = (1 - e) * (1 - e), b = 2 * (1 - e) * e, c = e * e; pos.set(a * fromP.x + b * midP.x + c * goalP.x, a * fromP.y + b * midP.y + c * goalP.y, a * fromP.z + b * midP.z + c * goalP.z); } else pos.lerpVectors(fromP, goalP, e);
        tgt.lerpVectors(fromT, goalT, e2);
        if (cur.free && f >= 1 && !joinT && !shotOn && !want && !warming && cur.wt == null) { ctl.adopt(); ctl.spin = cur.spin || 0; } // the move is over: from here the camera is the visitor's, and it drifts until they take it
        else if (cur.sway && !joinT) { const a = Math.sin((now - t0) * 0.22) * cur.sway * ease.io(clamp((st - camD) / 3, 0, 1)); v.copy(pos).sub(tgt).applyAxisAngle(UPV, a); pos.copy(tgt).add(v); } } }
    booth.cutOn = ctl.on && cur.id !== "who"; scene.environmentIntensity = 0.45; Object.assign(ctx, { now, dt, st, sc: cur, prev, brk: W.brk, arrived: shown, joining: !!joinT, shotT: shotOn ? now - shotT0 : -1, fov: 0, near: 0.5, up: UPV }); sp.update(ctx);
    { const f = ctx.fov || (cur.space === "tunnel" ? 38 + 26 * Math.min(1, Math.abs(W.tunnel.speed) / 0.5) : 38), nr = ctx.near; if (Math.abs(cam.fov - f) > 0.02 || cam.near !== nr) { cam.fov += (f - cam.fov) * (ctx.fov ? 1 : k(5)); cam.near = nr; cam.updateProjectionMatrix(); } cam.up.copy(shotOn ? ctx.up : UPV); }
    if (cur.space === "city" && cur.wt == null && Math.abs(liftV) > 0.02) shake = Math.max(shake, Math.min(Math.abs(liftV) * 0.5, 0.28) * (S.lift < 0.25 ? 1 : 0.35));
    shake *= Math.exp(-6 * dt); const sk = shake * pos.distanceTo(tgt) * 0.011;
    cam.position.copy(pos); if (sk > 1e-4) cam.position.add(v.set(Math.sin(now * 91) + Math.sin(now * 57.3), Math.sin(now * 83.1) + Math.cos(now * 49.7), 0).multiplyScalar(sk * 0.5)); cam.lookAt(tgt); cam.updateMatrixWorld(); iris.tick(now, dt, cur.busy);
    G.render(warming ? 0.3 : S.bloom * (cur.space === "city" ? Math.max(smoothstep(S.night, 0.93, 1), S.dusk) : 1)); /* in daylight the white city would all glow */ sp.overlay?.(ctx);
    if (warming) return;
    if (!shown && now >= arriveAt && !joinT && !attracting) showText();
    if (cur.nightAuto && S.night > 0.5 !== nightOn) { nightOn = !nightOn; document.body.classList.toggle("night", nightOn); document.body.classList.toggle("day", !nightOn); }
    const lidY = W.city.lid.position.y;
    edgeY.length = 0; { const close = cur.id === "sec" && ctl.on && ctl.d < 240, bc = document.body.classList; if (bc.contains("close") !== close) bc.toggle("close", close); } /* zoomed right in, the headline steps aside */
    for (const l of labels) { const e = l.e; let on = shown && (l.on ? l.on(st) : st > (l.t0 ?? 0)), x, y;
      if (l.hf) { const h = l.hf(st); if (h !== l.hh) { l.hh = h; e.innerHTML = h; } } /* a label that reads a live number */ if (l.fix) { x = l.fix[0] * innerWidth; y = l.fix[1] * innerHeight; } else { v2.copy(typeof l.p === "function" ? l.p(now) : l.p); if (l.lid) v2.y += lidY; v3.copy(v2); v2.project(cam); x = ((v2.x + 1) / 2) * innerWidth; y = ((1 - v2.y) / 2) * innerHeight; const out = v2.z > 1 || Math.abs(v2.x) > 1.05 || Math.abs(v2.y) > 1.08;
        if (l.go || l.act) { // a marked place near the edge slides in, so it can always be pressed and never sits under the bar. One that is out of view altogether waits at the edge nearest to it.
          if (out) { if (l.edge) { v.copy(v3).applyMatrix4(cam.matrixWorldInverse); const L = Math.hypot(v.x, v.y) || 1; x = innerWidth * (0.5 + (v.x / L) * 2); y = innerHeight * (0.5 - (v.y / L) * 2); } else on = false; }
          const hw = (l.w ||= e.offsetWidth) / 2 + 14, y0 = innerHeight * 0.83, off = out || y > y0 + 2; y = clamp(y, innerHeight * (out ? 0.36 : 0.27), y0); x = clamp(x, hw, innerWidth - hw); { const gap = Math.max(50, innerHeight * 0.064); const hit = () => edgeY.find((o) => Math.abs(o[0] - x) < hw + o[2] && Math.abs(o[1] - y) < gap); let guard = 0, o = hit(); const dir = o && (y < o[1] ? (o[1] - gap > innerHeight * 0.2 ? -1 : 1) : o[1] + gap < y0 ? 1 : -1); while (o && guard++ < 6) { y = o[1] + dir * gap; o = hit(); } edgeY.push([x, y, hw]); } /* two that wait at the same edge do not sit on each other */ if (off !== l.off) { l.off = off; e.classList.toggle("off", off); } }
        else if (out) on = false; }
      e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,${l.at === "below" ? "0" : l.at === "mid" ? "-50%" : "-100%"})`; const o = on ? "1" : "0"; if (e.style.opacity !== o) { e.style.opacity = o; e.style.pointerEvents = on ? "" : "none"; } }
    hover();
    // nobody here: start the opening again
    if (!attracting && !joinT) { if (looping()) { if (now - t0 > LOOP) attract(); } else if (!idleOff && now - lastInput > IDLE_BACK) attract(); }
  }
  addEventListener("resize", () => { if (ctl.on || attracting) return; if (cur.cam && cur.space !== "tunnel" && cur.wt == null && !shotOn) moveCam(W.hall.open >= 0 ? `${cur.id}_${W.hall.open}` : cur.cam, cur.space, 0); });

  /* ---------------- the small bar at the bottom: home, back, next, and the list of the other parts ---------------- */
  const hud = $("hud"); function closeMore() { more.classList.remove("on"); }
  function openMore() { const c = SECTIONS.findIndex((s) => s[1].includes(at())); more.innerHTML = SECTIONS.map(([t, ids], i) => `<button data-i="${i}" class="${i === c ? "sel" : ""}"><b>${t}</b><span>${i ? ids.length + " steps" : "the start"}</span></button>`).join(""); more.classList.add("on"); }
  function tell() { if (warming) return; const id = at(), c = SECTIONS.find((s) => s[1].includes(id)); where.innerHTML = `<b>${TITLES[id] || ""}</b><span>${c[1].indexOf(id) + 1} / ${c[1].length}</span>`; }
  hud.addEventListener("click", (e) => { const a = e.target.closest("button")?.dataset.a; if (!a) return; poke(); if (a === "home") home(); else if (a === "prev") step(-1); else if (a === "next") step(1); else if (a === "more") more.classList.contains("on") ? closeMore() : openMore(); });
  more.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; poke(); closeMore(); enter(SECTIONS[+b.dataset.i][1][0]); });
  function home() { if (cur.id === "sec" && !joinT && !attracting) { booth.intro = false; ctl.release(); swap(BY.sec, "move"); } else enter("sec"); }

  /* ---------------- the stage, for keys and for tests ---------------- */
  const STAGE = {
    show: (id, o) => enter(id, o),
    breakApp: (n) => { W.brk = clamp((n | 0) - 1, 0, 2); if (at() === "burst" && !joinT) { swap(BY.burst, "move"); return true; } return enter("burst"); },
    get id() { return at(); }, get settled() { return !joinT && !attracting && cur.id === at(); }, get arrived() { return shown; }, get group() { return W.hall.open; }, get free() { return ctl.on; }, get intro() { return booth.intro; }, get dpr() { return G.dpr; },
    get idle() { return clock() - lastInput; }, set idleShift(s) { lastInput -= s; }, attract, home, step, poke, beadAt: (x, y) => W.tunnel.pickBead(rayAt(x, y)),
    order, state: S, frame, G, W, iris, ctl, pos, tgt, cam,
  };
  addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !window.STAGE) return; if (e.target === findEl) { poke(); if (e.key === "Escape" || e.key === "Enter") { if (e.key === "Escape") setFind(""); findEl.blur(); } return; } /* typing a word is not driving the story */ const key = e.key, K = key.length === 1 ? key.toLowerCase() : key; poke();
    const next = ["ArrowRight", " ", "PageDown", "Enter"].includes(key), back = ["ArrowLeft", "PageUp", "Backspace"].includes(key);
    if (next || back || key === "ArrowUp" || key === "ArrowDown" || key === "Home" || key === "End") e.preventDefault();
    if (e.repeat) return; // holding a key never runs on through the story
    if (more.classList.contains("on")) { closeMore(); if (key === "Escape" || K === "m") return; }
    if (next) step(1); else if (back) step(-1);
    else if (/^[123]$/.test(key) && (at() === "pick" || at() === "burst")) STAGE.breakApp(+key);
    else if (K === "f") document.documentElement.requestFullscreen?.().catch(() => {});
    else if (K === "m") openMore(); else if (K === "h" || key === "Home") home();
    else if (K === "l" && cur.ground && freeOK()) enter(cur.ground);
    else if (K === "i") { idleOff = !idleOff; document.body.classList.toggle("hold", idleOff); }
    else if (key === "Escape") { hideTip(); if (dropBead()) return; if (!shutDrawer() && cur.space === "city" && cur.id !== "sec") home(); }
  });
  addEventListener("hashchange", () => { const id = location.hash.slice(1); if (window.STAGE && BY[id] && id !== at()) enter(id); });
  addEventListener("mousedown", (e) => { if (e.target.closest?.("button")) e.preventDefault(); }); // a pressed button never keeps the keyboard, so space and the arrows always go to the story
  addEventListener("contextmenu", (e) => e.preventDefault());
  addEventListener("pointerdown", poke, true); addEventListener("touchstart", poke, { passive: true, capture: true });

  /* ---------------- if the graphics card drops the page, or a frame keeps failing, start clean: a booth has nobody to press reload ---------------- */
  const restart = (why) => { try { const t = +sessionStorage.getItem("us-restart") || 0; if (Date.now() - t < 15000) return; sessionStorage.setItem("us-restart", String(Date.now())); } catch {} console.warn("restarting:", why); try { history.replaceState(null, "", location.pathname); } catch {} location.reload(); };
  cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); $("load").classList.remove("off"); setTimeout(() => restart("context lost"), 1500); });
  cv.addEventListener("webglcontextrestored", () => restart("context restored"));
  let bad = 0; const safeFrame = (t) => { try { frame(t / 1000); bad = 0; } catch (err) { console.error(err); if (++bad > 30) restart("frame errors"); } };

  /* ---------------- warm every space behind the loading screen, then begin ---------------- */
  // Each beat is drawn a few times here, glow included, so no shader is built and no texture is sent to the graphics card in the middle of a move.
  const first = BY[location.hash.slice(1)]; warming = true;
  for (const s of SCENES) for (const b of s.id === "burst" ? [0, 1, 2] : [0]) { W.brk = b; swap(s, "instant"); for (const T of [0.03, 0.7, 1.6, 3.2]) { t0 = clock() - T; frame(clock(), 0.016); } }
  booth.intro = true; swap(BY.sec, "instant"); for (const T of [1, 3, 6, 8, 9.5, 11]) { t0 = clock() - T; frame(clock(), 0.3); } booth.hover.sec = booth.hover.ground = 1; frame(clock(), 0.3); booth.hover.sec = booth.hover.ground = 0; booth.intro = false;
  W.brk = 0; for (const k in W) W[k].reset?.(); warming = false; prev = "";
  Promise.resolve(W.hall.ready).then(() => { last = lastInput = clock(); if (first && first.id !== "sec") swap(first, "instant"); else { startIntro(); lastInput = t0 - 0.01; } G.renderer.setAnimationLoop(safeFrame); window.STAGE = STAGE; $("load").classList.add("off"); });
}
