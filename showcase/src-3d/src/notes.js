// The presenter window (same page with ?notes). It follows the stage and never shows in the shared tab.
import NOTES from "./notes.json";
import { TITLES } from "./scenes.js";
export function startNotes(order) {
  document.title = "Presenter notes"; document.body.className = "notes";
  document.body.innerHTML = `<div id="nt"><div id="nhead"><span id="nwho"></span><span id="nbeat"></span><span id="nclock" title="Click to reset">0:00</span></div><div id="nsay"></div><div id="ndo"></div><div id="nnext"></div><div id="nhelp">Arrows and space move the stage from here too. Click the clock to reset it.</div></div>`;
  const $ = (i) => document.getElementById(i), ch = "BroadcastChannel" in window ? new BroadcastChannel("underground") : null; let t0 = 0, cur = order[0];
  const show = (id) => { cur = id; const n = NOTES[id] || {}, i = order.indexOf(id), nx = order[i + 1], nn = NOTES[nx]; $("nwho").textContent = n.who || ""; $("nbeat").textContent = `${i + 1} of ${order.length} · ${TITLES[id] || id}`; $("nsay").textContent = n.say || ""; $("ndo").textContent = n.do || ""; $("ndo").style.display = n.do ? "" : "none";
    $("nnext").innerHTML = nx ? `<b>Next: ${nn?.who || ""}</b> ${TITLES[nx] || nx}` : "<b>Last beat.</b> Stay here for questions."; if (i > 0 && !t0) t0 = Date.now(); };
  const on = (m) => { if (m && m.t === "at") show(m.id); }, send = (m) => { m.n = Date.now() + Math.random(); ch?.postMessage(m); try { window.opener?.postMessage(m, "*"); } catch {} };
  if (ch) ch.onmessage = (e) => on(e.data); addEventListener("message", (e) => on(e.data));
  addEventListener("keydown", (e) => { if (e.repeat) return; if (["ArrowRight", " ", "PageDown"].includes(e.key)) { e.preventDefault(); send({ t: "go", d: 1 }); } if (["ArrowLeft", "PageUp"].includes(e.key)) send({ t: "go", d: -1 }); });
  $("nclock").onclick = () => { t0 = Date.now(); };
  setInterval(() => { const s = t0 ? Math.floor((Date.now() - t0) / 1000) : 0; $("nclock").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }, 250);
  show(cur); send({ t: "hello" });
}
