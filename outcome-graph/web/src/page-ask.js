// The Ask page, /ask/<KEY-code-n>: one request, who backed it, what EPA said, and what the final text did.
import { mountChrome, api, esc, fmt, date, chip, toast, irisPanel, ICON, TYPES, demo } from "./chrome.js";
import { docketCredit } from "./credit.js";
import "./page-ask.css";

const pid = decodeURIComponent(location.pathname.split("/")[2] || "");
const key = pid.split("-")[0];
const ui = mountChrome({ active: `rule:${key}`, crumbs: [{ label: key, href: `/rules/${key}` }, { label: pid }], rule: { key } });

const TYPE_ORDER = ["utility", "trade", "state", "local", "advocacy", "industry", "federal", "academic", "labor", "other", "individual", "unknown", "campaign"];

function diffHTML(s) {
  return esc(s).replace(/\[-([\s\S]*?)-\]|\{\+([\s\S]*?)\+\}/g, (_, del, add) => (del != null ? `<del>${del}</del>` : `<ins>${add}</ins>`));
}

function finalBlock(a) {
  const f = a.final, sec = f.section;
  const secLink = sec ? `<a href="/rules/${a.rule.key}?sec=${encodeURIComponent(sec.num)}">§ ${esc(sec.num)}</a> <span class="muted">${esc(sec.title)}</span>` : "";
  if (f.state === "unchanged") {
    return { src: secLink, body: `<div class="state"><span class="state-k">Unchanged</span>EPA made no text change for this ask.${sec && sec.edits ? ` <span class="muted">§ ${esc(sec.num)} has ${fmt(sec.edits)} edits made for other reasons.</span>` : ""}</div>` };
  }
  const edited = a.tstate === "edited";
  const stateK = edited ? `<span class="state-k edited">Edited, not as asked</span>` : `<span class="state-k changed">Changed</span>`;
  const notAsked = edited ? ` <span class="muted">EPA did not adopt this ask. The edit is EPA's own wording of the change.</span>` : "";
  if (f.state === "nosection") {
    return { src: "", body: a.tstate !== "none"
      ? `<div class="state">${stateK}EPA reports a change: ${esc(a.answer.frc || "")}${notAsked} <span class="muted">No rule section is linked, so there is no text diff to show.</span></div>`
      : `<div class="state"><span class="state-k">Unchanged</span>EPA made no text change for this ask. <span class="muted">No rule section is linked to it.</span></div>` };
  }
  if (f.state === "changed-nodiff" || f.state === "edited-nodiff") {
    return { src: secLink, body: `<div class="state">${stateK}${esc(a.answer.frc || "EPA reports a text change.")}${notAsked} <span class="muted">The proposed and final text of this section did not diff cleanly.</span></div>` };
  }
  const edits = f.edits.map((e) => {
    const op = { added: "Added", removed: "Removed", modified: "Revised" }[e.op] || e.op;
    let body;
    if (e.op === "modified" && e.diff) body = `<p class="dtext">${diffHTML(e.diff)}</p>`;
    else if (e.op === "removed") body = `<p class="dtext del">${esc(e.proposed || "")}</p>`;
    else body = `<p class="dtext add">${esc(e.final || "")}</p>`;
    return `<div class="edit"><div class="edit-h"><span class="op op-${e.op}">${op}</span>${e.marker ? `<span class="mono muted">${esc(e.marker)}</span>` : ""}</div><div class="clamp sm">${body}</div></div>`;
  }).join("");
  const more = f.more > 0 ? `<a class="more" href="/rule/${a.rule.key}?n=sec:${encodeURIComponent(sec.num)}">${fmt(f.more)} more ${f.more === 1 ? "edit" : "edits"} in § ${esc(sec.num)}, in Oversight</a>` : "";
  return { src: secLink, body: `${edited ? `<div class="state"><span class="state-k edited">Edited, not as asked</span>EPA did not adopt this ask, but edited the text it is about.</div>` : ""}
    ${a.answer.frc ? `<p class="frc"><span class="muted">EPA's summary of the change:</span> ${esc(a.answer.frc)}</p>` : ""}
    <div class="edits-note muted">${f.edits.length === 1 ? "The edit" : `The ${f.edits.length} edits`} in this section closest to the ask</div>${edits}${more}` };
}

function askedBlock(a) {
  const x = a.asked;
  if (x.kind === "ask") return { src: `<span class="muted">${esc(x.note)}</span>`, body: `<p class="asked-plain">${esc(x.text)}</p>` };
  const who = x.slug ? `<a href="/org/${esc(x.slug)}">${esc(x.org)}</a>` : esc(x.org);
  const src = `${who}${x.url ? ` · <a href="${esc(x.url)}" target="_blank" rel="noopener">comment ${esc(x.record_id.split("-").pop())} ${ICON.ext}</a>` : ""}${x.date ? ` · ${date(x.date)}` : ""}`;
  const body = x.kind === "context"
    ? `<div class="clamp"><p class="passage"><span class="ctx">${esc(x.before)}</span><mark>${esc(x.text)}</mark><span class="ctx">${esc(x.after)}</span></p></div>`
    : `<div class="clamp"><p class="passage"><mark>${esc(x.text)}</mark></p></div>`;
  const note = `<div class="bnote muted">${esc(x.note)}${x.others > 0 ? ` ${fmt(x.others)} other ${x.others === 1 ? "backer excerpt is" : "backer excerpts are"} linked to this ask.` : ""}</div>`;
  return { src, body: body + linkLine(a) + note };
}

// Which rule section this passage is about, and who said so: the letter's own citation, or the MS3 section linker.
const secA = (a, n) => `<a href="/rules/${a.rule.key}?sec=${encodeURIComponent(n)}">§ ${esc(n)}</a>`;
function linkLine(a) {
  const L = a.asked.link;
  if (!L) return "";
  const rows = [];
  if (L.cited.length) {
    const c = L.cited[0];
    rows.push(`<div class="lk-r"><span class="lk-k">Cited in the letter</span><span>${secA(a, c.sec)} ${c.title ? `<span class="muted">${esc(c.title)}</span>` : ""} <span class="mono muted">“${esc(c.raw)}”</span></span></div>`);
  }
  const m = L.model;
  if (m) {
    const shown = a.section && a.section.num;
    const vs = !shown || m.agrees ? "" : m.shown_rank ? ` The section on this page (§&nbsp;${esc(shown)}) is its rank ${fmt(m.shown_rank)}.` : ` The section on this page (§&nbsp;${esc(shown)}) is not in its top 5.`;
    const why = !m.sure && a.section && a.section.via === "topic" ? " It was unsure, so the section on this page stays on EPA's topic link." : "";
    rows.push(`<div class="lk-r"><span class="lk-k">Linked by our section linker</span><span class="lk-v">${secA(a, m.sec)}
        <span class="lk-s num" title="Cosine score of the excerpt against the section's closest paragraph">score ${m.score.toFixed(2)}</span><span class="lk-s">rank 1 of ${fmt(m.of)}</span>${m.sure ? "" : `<span class="lk-s unsure" title="The top two sections are ${m.margin.toFixed(3)} apart, under the model's cutoff">unsure</span>`}<span class="muted lk-ti" title="${esc(m.title || "")}">${esc(m.title || "")}</span></span></div>
      <div class="lk-r lk-alt"><span class="lk-k">Next picks</span><span>${m.alts.map((t) => `${secA(a, t.sec)} <span class="num muted">${t.score.toFixed(2)}</span>`).join(`<i>·</i>`)}</span></div>
      <div class="lk-f muted">Fine-tuned bge-small run on the highlighted excerpt, ${L.acc1 ? `${Math.round(100 * L.acc1)}% first-pick accuracy on held-out cited passages` : "tested on held-out passages"}.${vs}${why}</div>`);
  } else if (!L.ran) {
    rows.push(`<div class="lk-f muted">Our section linker has not been run on ${esc(a.rule.key)}, so this passage has no model link.</div>`);
  }
  return rows.length ? `<div class="lk">${rows.join("")}</div>` : "";
}

function render(a) {
  document.title = `${a.text} · Undersigned`;
  ui.setCrumbs([{ label: a.rule.key, href: `/rules/${a.rule.key}` }, { label: `${a.code} · ${a.topic}` }]);
  ui.setRule({ key: a.rule.key, docket: a.rule.docket });
  const b = a.backers;
  const types = Object.entries(b.types).sort((x, y) => TYPE_ORDER.indexOf(x[0]) - TYPE_ORDER.indexOf(y[0]));
  const maxT = Math.max(1, ...types.map((t) => t[1]));
  const ver = a.verify;
  const asked = askedBlock(a), fin = finalBlock(a);
  const prop = (k, v) => `<div class="pr"><div class="pr-k">${k}</div><div class="pr-v">${v}</div></div>`;
  const backersV = !b.recorded ? `<span class="muted">Not recorded for ${esc(a.rule.key)}</span>`
    : b.n === 0 ? `<span class="muted">None on record</span>`
    : `<div><b class="num">${fmt(b.n)}</b> ${b.n === 1 ? "commenter" : "commenters"}${b.opposed ? `<span class="muted"> · ${fmt(b.opposed)} opposed</span>` : ""}</div>
       <div class="tbars">${types.map(([t, n]) => `<div class="tb"><span>${esc(TYPES[t] || t)}</span><i style="width:${Math.max(4, (56 * n) / maxT)}px"></i><em class="num">${fmt(n)}</em></div>`).join("")}</div>
       ${b.named.length ? `<div class="names">${b.named.slice(0, 4).map((o) => `<a href="/org/${esc(o.slug)}">${esc(o.name)}</a>`).join("")}</div>` : ""}`;
  const campV = a.campaign ? `Form-letter group, <b class="num">${fmt(a.campaign.size)}</b> letters`
    : a.rule.key === "LCRI" ? `<span class="muted">None detected</span>` : `<span class="muted">Not computed for ${esc(a.rule.key)}</span>`;
  const lm = a.asked.link?.model;
  const viaHint = !a.section ? "" : a.section.via === "topic" ? `From EPA's response topic ${esc(a.code)}${a.section.all.length > 1 ? `, also § ${a.section.all.slice(1).map(esc).join(", § ")}` : ""}`
    : a.section.via === "model" && lm ? `Linked by our section linker, score ${lm.score.toFixed(2)}`
    : esc(a.section.via_label);
  const secV = a.section ? `<a href="/rules/${a.rule.key}?sec=${encodeURIComponent(a.section.num)}">§ ${esc(a.section.num)}</a> <span class="muted">${esc(a.section.title)}</span>
      <div class="hint via-${esc(a.section.via)}">${viaHint}</div>`
    : `<span class="muted">None linked</span>`;
  const commentV = a.asked.date ? date(a.asked.date) : `<span class="muted">Window ${date(a.rule.proposed_on)} to ${date(a.rule.comments_close)}</span>`;
  const verV = `<div class="verline"><span>${ver.confirm ? `Verified by <b class="num">${fmt(ver.confirm)}</b>` : `<span class="muted">Not verified yet</span>`}${ver.flag ? ` · <span class="flagged">${fmt(ver.flag)} flagged</span>` : ""}${ver.demo ? " " + demo : ""}</span></div>
     <div class="verbtns"><button type="button" class="b ${ver.mine === "confirm" ? "on" : ""}" data-v="confirm">${ICON.check}${ver.mine === "confirm" ? "Confirmed" : "Confirm link"}</button></div>`;

  const mixed = a.similar.some((s) => s.why === "section") && a.similar.some((s) => s.why === "topic");
  const sims = a.similar.length ? a.similar.map((s) => `<a class="srow" href="/ask/${esc(s.id)}">${chip(s.verdict)}<span class="st" title="${esc(s.text)}">${mixed ? `<span class="sw">${s.why === "section" ? "Same section" : "Same topic"}</span>` : ""}${esc(s.text)}</span><span class="so" title="${esc(s.org || "")}">${esc(s.org || "")}</span><span class="sb num">${s.backers ? fmt(s.backers) : "<span class='muted'>0</span>"}</span></a>`).join("")
    : `<div class="empty">No other asks share this topic or section.</div>`;

  ui.main.innerHTML = `<div class="ap"><div class="ap-wrap">
    <header class="ap-head">
      <div class="ap-title"><h1>${esc(a.text)}</h1>
        <div class="ap-meta">${chip(a.verdict, { lg: true })}<span class="tag${a.tstate === "edited" ? " tag-edit" : ""}">${esc(a.tlabel)}</span><span class="muted">${esc(a.rule.title)}</span></div></div>
      <div class="ap-acts">
        <button type="button" class="b" data-act="share">${ICON.share}Share</button>
        <button type="button" class="b ${a.watching ? "on" : ""}" data-act="watch">${ICON.eye}${a.watching ? "Watching" : "Watch"}</button>
        <button type="button" class="b ${ver.mine === "flag" ? "on" : ""}" data-act="flag">${ICON.flag}${ver.mine === "flag" ? "Flagged" : "Flag"}</button>
      </div>
    </header>
    <div class="flagbox" hidden><b>What is wrong with this link?</b><textarea class="inp" rows="2" placeholder="For example: the EPA quote answers a different ask, or the section is wrong"></textarea>
      <div class="fbtns"><button type="button" class="b" data-act="flag-cancel">Cancel</button><button type="button" class="b primary" data-act="flag-send">Flag link</button></div></div>
    <div class="ap-grid">
      <aside class="props">
        ${prop("Rule", `<a href="/rules/${a.rule.key}">${esc(a.rule.key)}</a> <span class="muted">${esc(a.rule.title)}</span>`)}
        ${prop("Docket", `<a class="mono" href="https://www.regulations.gov/docket/${esc(a.rule.docket)}" target="_blank" rel="noopener">${esc(a.rule.docket)}</a>`)}
        ${prop("Section", secV)}
        ${prop("EPA topic", `<span class="mono">${esc(a.code)}</span> ${esc(a.topic)}`)}
        ${prop("Backers", backersV)}
        ${prop("Campaign", campV)}
        ${prop("Commented", commentV)}
        ${prop("Final rule", a.rule.fr_url ? `<a href="${esc(a.rule.fr_url)}" target="_blank" rel="noopener">${date(a.rule.final_on)}</a>` : date(a.rule.final_on))}
        ${prop("Link check", verV)}
      </aside>
      <div class="center">
        <section class="blk"><div class="blk-h"><h2>They asked</h2><div class="src">${asked.src}</div></div>${asked.body}</section>
        <section class="blk"><div class="blk-h"><h2>EPA answered</h2><div class="src">${a.answer.page ? `Response to Comments, ${a.answer.pdf ? `<a href="${esc(a.answer.pdf)}" target="_blank" rel="noopener">page ${fmt(a.answer.page)} ${ICON.ext}</a>` : `page ${fmt(a.answer.page)}`}` : `<span class="muted">Page not located</span>`}</div></div>
          ${a.answer.quote ? `<blockquote class="quote" style="--c:var(--${{ adopted: "adopted", partly_adopted: "partly", declined: "declined", clarified: "clarified", already_required: "already" }[a.verdict] || "clarified"})">${esc(a.answer.quote)}</blockquote>` : `<p class="muted">No quote recorded.</p>`}
          ${a.answer.context ? `<details class="ctxd"><summary>Surrounding text in the response document</summary><p>${esc(a.answer.context)}</p></details>` : ""}
        </section>
        <section class="blk"><div class="blk-h"><h2>Final text</h2><div class="src">${fin.src}</div></div>${fin.body}</section>
        <section class="sims"><div class="sims-h"><h2>Similar asks on this ${a.similar.some((s) => s.why === "section") ? (a.similar.some((s) => s.why === "topic") ? "topic and section" : "section") : "topic"}</h2><span class="muted num">${fmt(a.similar.length)}</span></div>
          <div class="srow shead"><span>Outcome</span><span class="st">Ask</span><span class="so">Top backer</span><span class="sb">Backers</span></div>${sims}</section>
        ${docketCredit(a.rule, "muted")}
      </div>
    </div></div><aside class="ap-iris"></aside></div>`;

  irisPanel(ui.main.querySelector(".ap-iris"), {
    scope: `this ask, ${a.rule.key} ${a.code}`, docket: a.rule.docket, ruleKey: a.rule.key,
    context: `The user is reading one ask: [[${a.nid}]] "${a.text}" on ${a.rule.title}. Answer about this ask and cite asks by id.`,
    suggestions: ["Who backed this, and who opposed it?", "Did similar asks on this section get adopted?", "Why did EPA answer this way?"],
  });

  // a long passage opens on click
  ui.main.querySelectorAll(".clamp").forEach((c) => {
    if (c.scrollHeight > c.clientHeight + 8) {
      c.classList.add("cut");
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "lnk"; btn.textContent = c.classList.contains("sm") ? "Show the whole paragraph" : "Show the full passage";
      btn.addEventListener("click", () => { c.classList.remove("cut"); c.classList.add("open"); btn.remove(); });
      c.after(btn);
    }
  });

  const need = () => { if (!a.signed_in) { toast("Sign in to do that. Reading and sharing work without an account."); return true; } return false; };
  const on = (sel, f) => ui.main.querySelectorAll(sel).forEach((x) => x.addEventListener("click", f));
  on('[data-act="share"]', async () => {
    const url = `${location.origin}/ask/${a.id}`;
    try { await navigator.clipboard.writeText(url); toast("Link copied. It opens without an account."); } catch { toast(url); }
  });
  on('[data-act="watch"]', async () => { if (need()) return; const r = await api(`/api/asks/${a.id}/watch`, { method: "POST" }); a.watching = r.watching; render(a); toast(r.watching ? "Watching this ask" : "Stopped watching"); });
  const box = ui.main.querySelector(".flagbox");
  on('[data-act="flag"]', async () => {
    if (need()) return;
    if (a.verify.mine === "flag") { a.verify = await api(`/api/asks/${a.id}/verify`, { json: { action: "clear" } }); render(a); return; }
    box.hidden = !box.hidden; if (!box.hidden) box.querySelector("textarea").focus();
  });
  on('[data-act="flag-cancel"]', () => { box.hidden = true; });
  on('[data-act="flag-send"]', async () => {
    a.verify = await api(`/api/asks/${a.id}/verify`, { json: { action: "flag", reason: box.querySelector("textarea").value } });
    render(a); toast("Flagged. Thanks, this goes to review.");
  });
  on('[data-v="confirm"]', async () => {
    if (need()) return;
    a.verify = await api(`/api/asks/${a.id}/verify`, { json: { action: a.verify.mine === "confirm" ? "clear" : "confirm" } });
    render(a);
  });
}

api(`/api/asks/${encodeURIComponent(pid)}`).then(render).catch((e) => {
  ui.main.innerHTML = `<div class="ap-miss"><h1>${esc(e.status === 404 ? "No ask with that id" : "Could not load this ask")}</h1><p class="muted">${esc(pid)}</p><p><a class="b" href="/">Back to the rules</a></p></div>`;
});
