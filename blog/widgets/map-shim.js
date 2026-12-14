// Read-only Oversight map for the blog: answers the map page's server requests from the JSON files
// that blog/tools/build_map.py wrote to ./data/, so the page needs no server. Sign-in, Iris and Coach
// are off; links to other pages open the live site in a new tab.
(function () {
  const LIVE = "https://k8s.undersigned.me";
  const DATA = new URL("./data/", document.currentScript.src).href;
  const SHARDS = 64;
  const cache = {};
  const load = (name) => (cache[name] ||= window.__realFetch(DATA + name).then((r) => r.json()));
  const shard = (id) => [...id].reduce((s, c) => s + c.charCodeAt(0), 0) % SHARDS;
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  // The live page shows the tour on a first visit; in a blog post it would cover the map.
  try { localStorage.setItem("ov-tour", "1"); localStorage.setItem("ov-hint", "1"); } catch (e) { /* private mode */ }

  function outcome(verdict, side) {
    if (verdict === "partly_adopted") return "partly";
    if (verdict === "adopted") return side === "for" ? "won" : "lost";
    if (verdict === "declined") return side === "for" ? "lost" : "won";
    return "no_change";
  }

  // The same filter as the server's /api/asks (outcome-graph/src/server.py).
  async function asks(q) {
    const all = await load("asks.json");
    const want = q.get("ids") ? new Set(q.get("ids").split(",")) : null;
    const verdict = q.get("verdict"), changed = q.get("changed") === "true", group = q.get("group");
    const out = [];
    for (const a of all) {
      if (want && !want.has(a.id)) continue;
      if (verdict && a.verdict !== verdict) continue;
      if (changed && !a.changed) continue;
      if (group && !a.orgs.some((o) => o[1] === group)) continue;
      const sup = a.orgs.filter((o) => o[2] === "supports").sort((x, y) => y[3] - x[3]);
      let mine = group ? sup.filter((o) => o[1] === group) : [];
      let side = null, result = null;
      if (group) {
        const gFor = a.orgs.filter((o) => o[1] === group && o[2] === "supports").length;
        const gAgainst = a.orgs.filter((o) => o[1] === group && o[2] === "opposes").length;
        side = gFor >= gAgainst ? "for" : "against";
        result = outcome(a.verdict, side);
        if (side === "against") mine = a.orgs.filter((o) => o[1] === group && o[2] === "opposes");
      }
      out.push({
        id: a.id, label: a.label, verdict: a.verdict, changed: a.changed, code: a.code, quote: a.quote,
        final_rule_change: a.final_rule_change, asked_by: (mine.length ? mine : sup).slice(0, 3).map((o) => o[0]),
        asked_by_n: sup.length, group_n: mine.length, side, outcome: result, page: a.page,
      });
    }
    out.sort((x, y) => y.group_n - x.group_n || y.asked_by_n - x.asked_by_n || String(x.code || "").localeCompare(String(y.code || "")));
    return { total: out.length, asks: out.slice(0, 600) };
  }

  window.__realFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    if (!url.pathname.includes("/api/")) return window.__realFetch(input, init);
    const path = url.pathname.slice(url.pathname.indexOf("/api/"));
    const meta = await load("meta.json");
    if (path === "/api/dockets") return json(meta.dockets);
    if (path === "/api/health") return json(meta.health);
    if (path === "/api/config") return json(meta.config);
    // ?irisonly holds the loading screen, where Iris animates (used once to film her for the post)
    if (path === "/api/graph" && new URLSearchParams(location.search).has("irisonly")) return new Promise(() => {});
    if (path === "/api/graph") return new Response(await (await window.__realFetch(DATA + "graph.json")).text(), { headers: { "Content-Type": "application/json" } });
    if (path === "/api/asks") return json(await asks(url.searchParams));
    if (path.startsWith("/api/node/")) {
      const id = decodeURIComponent(path.slice("/api/node/".length));
      const part = await load(`nodes-${String(shard(id)).padStart(2, "0")}.json`);
      const hit = part[`${id}|${url.searchParams.get("offset") || 0}`];
      return hit ? json(hit) : json({ detail: "not in this copy" }, 404);
    }
    if (path === "/api/platform/me") return json({ me: null });
    return json({ detail: "This read-only copy has no server." }, 404);
  };
  if (navigator.sendBeacon) navigator.sendBeacon = () => true;

  // Links to the rest of the site open the live site in a new tab.
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    const href = a.getAttribute("href");
    if (href.startsWith("/") && !href.startsWith("//")) {
      e.preventDefault();
      window.open(LIVE + href, "_blank", "noopener");
    }
  }, true);

  // The ring would catch every scroll and swipe that crosses it. Pass them to the post instead;
  // pinch, or the wheel with Ctrl or Cmd held, still zooms.
  const onRing = (e) => e.target.closest && e.target.closest("#stage"), opts = { capture: true, passive: true };
  addEventListener("wheel", (e) => { if (onRing(e) && !e.ctrlKey && !e.metaKey) e.stopImmediatePropagation(); }, opts);
  addEventListener("touchstart", (e) => { if (onRing(e) && e.touches.length < 2) e.preventDefault = () => {}; }, opts);
  addEventListener("touchmove", (e) => { if (onRing(e) && e.touches.length < 2) e.stopImmediatePropagation(); }, opts);
})();
