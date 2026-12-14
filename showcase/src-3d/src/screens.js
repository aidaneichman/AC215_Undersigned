// The app's real pages, as page images laid exactly over frames in the 3D hall.
// They are ordinary <img> elements, so they stay pixel sharp and never pass through the glow or the tone mapping.
// Each one is pinned to four points in the world: every frame its four corners are projected and the element is given the matching matrix3d.
import { THREE, V } from "./core.js";
import imgSearch from "./screens/search.webp";
import imgResults from "./screens/results.webp";
import imgRule from "./screens/rule.webp";
import imgAsk from "./screens/ask.webp";
import imgCards from "./screens/ask_cards.webp";
import box0 from "./screens/search_box_0.webp";
import box1 from "./screens/search_box_1.webp";
import box2 from "./screens/search_box_2.webp";
import box3 from "./screens/search_box_3.webp";
import box4 from "./screens/search_box_4.webp";
import iris1 from "./screens/iris_1.webp";
import iris2 from "./screens/iris_2.webp";
import iris3 from "./screens/iris_3.webp";
import iris4 from "./screens/iris_4.webp";
import iris5 from "./screens/iris_5.webp";
import emptyCard from "./screens/empty_card.webp";

/* a 3x3 projective map from one quad to another, the usual way: through the unit basis */
const adj = (m) => [m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4], m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5], m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3]];
const mul = (a, b) => { const c = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) c[3 * i + j] = a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j]; return c; };
const basis = (x1, y1, x2, y2, x3, y3, x4, y4) => { const m = [x1, x2, x3, y1, y2, y3, 1, 1, 1], a = adj(m), v = [a[0] * x4 + a[1] * y4 + a[2], a[3] * x4 + a[4] * y4 + a[5], a[6] * x4 + a[7] * y4 + a[8]]; return mul(m, [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]); };

export const IRIS_CUT = 905; // the Iris panel is shown down to this row of its 1350: the answer's last bullet holds a raw "[[topic:21.3.5]]", so the frame ends above it

export function makeScreens(G) {
  const host = document.getElementById("scr"), list = [], v = V(), q = new Float64Array(8);
  // w, h: the element's own size in CSS px. at: its centre in the world, ww: its width there (it faces +z). Returns the handle with the element in .el
  function add(key, w, h, at, ww, html) { const el = document.createElement("div"); el.className = "scr s-" + key; el.style.width = w + "px"; el.style.height = h + "px"; el.innerHTML = html; host.appendChild(el);
    const wh = (ww * h) / w, s = { key, el, w, h, at, ww, wh, inv: adj(basis(0, 0, w, 0, 0, h, w, h)), on: false, c: [V(at.x - ww / 2, at.y + wh / 2, at.z), V(at.x + ww / 2, at.y + wh / 2, at.z), V(at.x - ww / 2, at.y - wh / 2, at.z), V(at.x + ww / 2, at.y - wh / 2, at.z)] }; list.push(s); return s; }
  const img = (src, cls = "", style = "") => `<img class="${cls}" style="${style}" src="${src}" decoding="sync" draggable="false">`;

  const S = {};
  // 1. search: the box types the word, the results open, the best match lifts forward. The box is at x 20 to 680, y 328 to 388 of the 1200x675 page.
  S.search = (at, ww) => add("search", 1600, 900, at, ww, img(imgSearch, "full") + `<div class="box">${[box0, box1, box2, box3, box4].map((b, i) => img(b, "b" + i)).join("")}</div>` + img(imgResults, "full res") + `<div class="best">${img(imgResults)}</div>`);
  // 2. the rule page: push in on the 832 and the 131
  S.rule = (at, ww) => add("rule", 1600, 900, at, ww, img(imgRule, "full zoom") + `<div class="call">${img(imgRule, "", "left:0;top:0;width:1600px;height:900px;transform-origin:0 0;transform:translate(-697px,-510px) scale(1.874)")}</div>`);
  // 3. one ask: push in to the two cards, "They asked" first, then EPA's answer
  S.ask = (at, ww) => add("ask", 1600, 900, at, ww, img(imgAsk, "full page") + `<div class="cards">${img(imgCards)}<i class="veil"></i><i class="veil2"></i><i class="hl"></i></div>`);
  // 4. Iris: one real run, five moments of it
  S.iris = (at, ww) => add("iris", 836, IRIS_CUT, at, ww, [iris1, iris2, iris3, iris4, iris5].map((s, i) => img(s, "f" + i)).join(""));
  // the three states. Waiting is the same real run, mid-lookup. Failed has no capture, so it is set in the app's own words, colors and button (outcome-graph/web/src/store.js and store.css). Empty is the live app's own page for a search that finds nothing (captured 3 Dec 2026), cropped to the left of its card.
  S.waiting = (at, ww) => add("waiting", 754, 314, at, ww, img(iris3, "", "left:-20px;top:-456px;filter:brightness(1.75)"));
  S.failed = (at, ww) => add("failed", 600, 250, at, ww, `<div class="fail"><b>Iris couldn't finish this answer</b><u>Retry</u><span>The map, sections and lists still work.</span></div>`);
  S.empty = (at, ww) => add("empty", 477, 199, at, ww, img(emptyCard, "", "left:0;top:9px;width:477px;height:181px"));

  // Put every element where its frame is on screen. Called once a frame after the camera is set.
  S.place = (cam, show) => { const W = innerWidth, H = innerHeight;
    for (const s of list) { let ok = show, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      if (ok) for (let i = 0; i < 4; i++) { v.copy(s.c[i]).applyMatrix4(cam.matrixWorldInverse); if (v.z > -1) { ok = false; break; } v.applyMatrix4(cam.projectionMatrix); const x = (v.x + 1) * 0.5 * W, y = (1 - v.y) * 0.5 * H; q[i * 2] = x; q[i * 2 + 1] = y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      if (ok && (x1 < -40 || x0 > W + 40 || y1 < -40 || y0 > H + 40 || x1 - x0 < 24)) ok = false;
      if (ok !== s.on) { s.on = ok; s.el.style.visibility = ok ? "visible" : "hidden"; } if (!ok) continue;
      const t = mul(basis(q[0], q[1], q[2], q[3], q[4], q[5], q[6], q[7]), s.inv), k = 1 / t[8];
      s.el.style.transform = `matrix3d(${t[0] * k},${t[3] * k},0,${t[6] * k},${t[1] * k},${t[4] * k},0,${t[7] * k},0,0,1,0,${t[2] * k},${t[5] * k},0,1)`; } };
  // which step of its little play a screen is at: a class on the element, so the motion itself is CSS and runs on the compositor
  S.step = (s, n) => { if (s.n !== n) { s.n = n; s.el.dataset.n = n; } };
  S.hide = () => { for (const s of list) if (s.on) { s.on = false; s.el.style.visibility = "hidden"; } };
  // Decode every picture and let the browser draw each once, full size, behind the loading screen, so none is decoded or sent to the graphics card mid-move.
  S.ready = async () => { const imgs = [...host.querySelectorAll("img")]; await Promise.all(imgs.map((i) => i.decode().catch(() => {})));
    for (const s of list) { s.el.style.visibility = "visible"; s.el.style.transform = `scale(${Math.min(innerWidth / s.w, innerHeight / s.h)})`; s.el.dataset.n = 9; } host.style.visibility = "visible";
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
    for (const s of list) { s.el.style.visibility = "hidden"; s.on = false; s.n = -1; s.el.dataset.n = 0; } };
  S.list = list;
  return S;
}
