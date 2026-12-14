// Only on localhost: the stage listens to the MCP server in stage.mjs. "/" types to Iris, hold V to talk.
export function start(S) {
  const es = new EventSource("/events"), box = document.getElementById("ask"), inp = box.querySelector("input");
  es.onmessage = (m) => { const e = JSON.parse(m.data); if (e.t === "show") S.show(e.scene); if (e.t === "break") S.breakApp(e.n); if (e.t === "say") S.say(e.text); if (e.t === "card") S.card(e.topic); if (e.t === "evidence") S.evidence(e); if (e.t === "status") S.status(e.text); };
  es.onerror = () => S.status(""); // the server went away: never leave "thinking" on screen
  const send = (q) => { if (q.trim()) fetch("/say", { method: "POST", body: JSON.stringify({ q, scene: S.id }) }).catch(() => S.status("")); };
  const close = () => { box.classList.remove("on"); inp.value = ""; inp.blur(); };
  addEventListener("keydown", (e) => {
    if (e.target === inp) { if (e.key === "Enter") { send(inp.value); close(); } if (e.key === "Escape") close(); e.stopPropagation(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "/") { e.preventDefault(); box.classList.add("on"); inp.focus(); }
    if (e.key.toLowerCase() === "v" && !e.repeat && rec && !talking) { heard = ""; talking = true; try { rec.start(); S.status("Listening"); } catch { talking = false; } } }, true);
  addEventListener("keyup", (e) => { if (e.key.toLowerCase() === "v" && rec && talking && e.target !== inp) rec.stop(); });
  const R = window.SpeechRecognition || window.webkitSpeechRecognition; let rec, heard = "", talking = false;
  if (R) { rec = new R(); rec.continuous = true; rec.interimResults = true; rec.lang = "en-US"; rec.onresult = (e) => { heard = [...e.results].map((r) => r[0].transcript).join(" "); S.status(heard); }; rec.onerror = () => { talking = false; S.status(""); };
    rec.onend = () => { talking = false; if (heard) send(heard); else S.status(""); }; }
}
