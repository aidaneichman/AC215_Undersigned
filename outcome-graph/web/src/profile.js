// Your profile: who you are (Iris uses it), your organization's record, your saved work, and the
// services Oversight connects to. Signed in only; signed out it offers Google sign-in.
import "./pages.css";
import "./account.css";
import { initAuth, accountWidget, authFetch, onMe, ready, signIn, signOut, me as getMe, saveProfile, toast, ORG_TYPES, photo } from "./auth.js";
import { esc, fmt, pct, siteHeader, initShared } from "./shared.js";

const $ = (s, el = document) => el.querySelector(s);
const SHORT = { "EPA-HQ-OW-2017-0300": "LCRR", "EPA-HQ-OW-2022-0114": "PFAS", "EPA-HQ-OW-2022-0801": "LCRI" };
const shortOf = (d) => SHORT[d] || d;
const ago = (t) => {
  const s = (Date.now() - new Date(t).getTime()) / 1000;
  return s < 3600 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};
const month = (d) => (d ? new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "long", year: "numeric" }) : "");
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
const ICON = {
  google: `<svg viewBox="0 0 24 24" width="18" height="18"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z"/><path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2L6.4 14z"/><path fill="#EA4335" d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10C7.2 7.7 9.4 6 12 6z"/></svg>`,
  linkedin: `<svg viewBox="0 0 24 24" width="18" height="18"><rect width="24" height="24" rx="4" fill="#0A66C2"/><path fill="#fff" d="M7.1 9.4h-2.6V19h2.6V9.4zM5.8 5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM19.5 13.5c0-2.6-1.4-4.3-3.7-4.3-1.3 0-2.2.7-2.6 1.4V9.4h-2.5V19h2.6v-5c0-1.3.5-2.2 1.7-2.2 1.1 0 1.6.8 1.6 2.2v5h2.9v-5.5z"/></svg>`,
  claude: `<svg viewBox="0 0 24 24" width="18" height="18"><rect width="24" height="24" rx="5" fill="#d97757"/><path fill="#fff" d="M12 4.5l1.3 5.2 5.2 1.3-5.2 1.3L12 17.5l-1.3-5.2L5.5 11l5.2-1.3z"/></svg>`,
  cal: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#8fb6ff" stroke-width="2"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>`,
  reg: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#3ddc97" stroke-width="2"><path d="M6 3.5h8l4 4V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20V3.5z"/><path d="M14 3.5V8h4M9 12h6M9 15.5h6"/></svg>`,
  web: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.6 5.7 3.6 9S14.5 18.3 12 21c-2.5-2.7-3.6-5.7-3.6-9S9.5 5.7 12 3z"/></svg>`,
  pin: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>`,
};

function avatar(u, size) {
  const src = photo();
  const initial = (u.name || u.email || "?").trim()[0].toUpperCase();
  return src ? `<img class="pf-av" style="--s:${size}px" src="${esc(src)}" alt="" referrerpolicy="no-referrer">`
    : `<span class="pf-av" style="--s:${size}px">${esc(initial)}</span>`;
}

async function orgCard(u) {
  const p = u.profile || {};
  let o = null;
  if (p.org_slug) o = await fetch(`/api/org/${encodeURIComponent(p.org_slug)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!o && u.org_name) o = (await fetch(`/api/orgs?q=${encodeURIComponent(u.org_name)}&limit=1`).then((r) => r.json()).catch(() => []))[0] || null;
  if (!o) {
    return `<div class="card pf-org empty-org"><h3>Your organization on the record</h3>
      <p class="sub">${u.org_name ? `We couldn't find ${esc(u.org_name)} among the commenters EPA answered by name on ${Object.values(SHORT).join(", ")}.` : "Add your organization and we'll show how EPA answered its comments."}</p>
      <button type="button" class="pf-btn" data-edit>${u.org_name ? "Pick a different organization" : "Add your organization"}</button></div>`;
  }
  const share = o.share != null ? Math.round(o.share * 100) : null;
  const col = share == null ? "#8b9bb4" : share >= 50 ? "#3ddc97" : share >= 35 ? "#f5c451" : "#ff6b6b";
  return `<a class="card pf-org" href="/org/${esc(o.slug)}">
    <div class="pf-org-top"><span class="sub"><b class="pf-eb">Your organization</b> ${esc(o.group_label)} · ${o.rules.map(esc).join(" · ")}</span><span class="pf-go">Full scorecard →</span></div>
    <div class="pf-org-mid">
      <div class="pf-ring" style="--p:${share ?? 0};--c:${col}"><b>${share == null ? "n/a" : share + "%"}</b></div>
      <div><h3>${esc(o.name)}</h3><p class="sub">${share == null ? "No decided asks yet." : `of ${fmt(o.decided)} decided asks went their way. EPA quoted them ${fmt(o.excerpts)} times.`}</p></div>
    </div></a>`;
}

function connections(u) {
  const p = u.profile || {};
  const org = (u.org_name || "");
  const rows = [
    ["google", "Google", `Signed in as ${esc(u.email)}`, `<span class="pf-ok">Connected</span>`],
    ["linkedin", "LinkedIn", p.linkedin ? esc(p.linkedin.replace(/^https?:\/\/(www\.)?/, "")) : "Show your LinkedIn on your profile", p.linkedin ? `<a class="pf-link" href="${esc(p.linkedin)}" target="_blank" rel="noopener">Open</a>` : `<button type="button" class="pf-link" data-edit="linkedin">Add</button>`],
    ["claude", "Claude", "Ask your own Claude about any rule, ask or commenter", `<a class="pf-link" href="/connect">Connect</a>`],
    ["cal", "Calendar", "Every comment deadline and final rule, kept up to date", `<a class="pf-link" href="webcal://${esc(location.host)}/calendar.ics">Subscribe</a>`],
    ["reg", "Regulations.gov", org ? `Comments filed by ${esc(org)}` : "Find the comments you filed", `<a class="pf-link" href="https://www.regulations.gov/search/comment?filter=${encodeURIComponent(org || u.name || "")}" target="_blank" rel="noopener">Search</a>`],
  ];
  return `<div class="card pf-conn"><h3>Connections</h3>${rows.map(([k, n, d, a]) => `<div class="pf-c"><span class="pf-ci">${ICON[k]}</span><span class="pf-cn"><b>${n}</b><span>${d}</span></span>${a}</div>`).join("")}</div>`;
}

async function render(m) {
  const main = $("#main");
  if (!m) {
    main.innerHTML = `<div class="pf-out card"><h1 class="big">Your profile</h1><p class="lede">Sign in to save your questions to Iris, your draft comments and the rules you follow, and to see how EPA answered your organization.</p><button type="button" class="pf-btn primary" id="pf-in">Sign in with Google</button></div>`;
    $("#pf-in").addEventListener("click", () => signIn());
    return;
  }
  const u = m.user, p = u.profile || {};
  const [convs, drafts, org] = await Promise.all([
    authFetch("/api/conversations").then((r) => (r.ok ? r.json() : [])).catch(() => []),
    authFetch("/api/drafts").then((r) => (r.ok ? r.json() : [])).catch(() => []),
    orgCard(u),
  ]);
  const orgName = (u.org_name || "");
  const role = [p.title || (u.org_type ? ORG_TYPES[u.org_type] : ""), orgName].filter(Boolean).join(" at ");
  const follows = m.follows || [];
  main.innerHTML = `
    <section class="pf-head">
      <div class="pf-cover"></div>
      <div class="pf-id">
        ${avatar(u, 96)}
        <div class="pf-name">
          <h1>${esc(u.name || u.email)}</h1>
          ${role ? `<div class="pf-role">${esc(role)}</div>` : `<button type="button" class="pf-add" data-edit>Add your role and organization</button>`}
          <div class="pf-meta">${p.location ? `<span>${ICON.pin}${esc(p.location)}</span>` : ""}<span>${esc(u.email)}</span>${u.since ? `<span>Joined ${month(u.since)}</span>` : ""}</div>
        </div>
        <div class="pf-actions">
          ${p.linkedin ? `<a class="pf-ico" href="${esc(p.linkedin)}" target="_blank" rel="noopener" title="LinkedIn">${ICON.linkedin}</a>` : ""}
          ${p.website ? `<a class="pf-ico" href="${esc(p.website)}" target="_blank" rel="noopener" title="${esc(host(p.website))}">${ICON.web}</a>` : ""}
          <button type="button" class="pf-btn" data-edit>Edit profile</button>
        </div>
      </div>
      ${p.bio ? `<p class="pf-bio">${esc(p.bio)}</p>` : ""}
    </section>

    <div class="pf-stats">
      <div><b>${fmt(convs.length)}</b><span>chats with Iris</span></div>
      <div><b>${fmt(drafts.length)}</b><span>draft comments</span></div>
      <div><b>${fmt(drafts.reduce((a, d) => a + (d.runs || 0), 0))}</b><span>coach checks</span></div>
      <div><b>${fmt(follows.length)}</b><span>rules followed</span></div>
    </div>

    <div class="pf-grid">
      <div class="pf-main">
        ${org}
        <div class="pf-lists">
          <div class="card pf-list"><h3>Chats with Iris</h3>${convs.length ? convs.slice(0, 6).map((c) => `<a class="pf-it" href="/rule/${esc(shortOf(c.docket))}?c=${esc(c.id)}"><span class="pf-tag">${esc(shortOf(c.docket))}</span><span class="pf-t">${esc(c.title)}</span><span class="pf-m">${ago(c.updated_at)}</span></a>`).join("") : `<p class="sub">None yet. Open a rule and ask Iris anything.</p>`}</div>
          <div class="card pf-list"><h3>Draft comments</h3>${drafts.length ? drafts.slice(0, 6).map((d) => `<a class="pf-it" href="/rule/${esc(shortOf(d.docket))}?draft=${esc(d.id)}"><span class="pf-tag">${esc(shortOf(d.docket))}</span><span class="pf-t">${esc(d.title)}…</span><span class="pf-m">${d.runs} check${d.runs === 1 ? "" : "s"}</span></a>`).join("") : `<p class="sub">None yet. Open a rule, then the Coach tab.</p>`}</div>
        </div>
      </div>
      <aside class="pf-side">
        ${connections(u)}
        <div class="card pf-follow"><h3>Following</h3>${follows.length ? `<div class="pf-chips">${follows.map((d) => `<a class="chip solid" href="/rule/${esc(shortOf(d))}">★ ${esc(shortOf(d))}</a>`).join("")}</div>` : `<p class="sub">Star a rule on the home page to follow it.</p>`}</div>
        <div class="card pf-acct"><h3>Today</h3><p class="sub">${m.left.ask} questions to Iris and ${m.left.coach} comment checks left.</p><button type="button" class="pf-btn" id="pf-out">Sign out</button></div>
      </aside>
    </div>`;
  main.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); editor(m, b.dataset.edit); }));
  $("#pf-out").addEventListener("click", async () => { await signOut(); location.href = "/"; });
}

function editor(m, focus) {
  const u = m.user, p = u.profile || {};
  const el = document.createElement("div");
  el.className = "pf-modal";
  el.innerHTML = `<div class="pf-back"></div><form class="pf-sheet" role="dialog" aria-label="Edit profile">
    <div class="pf-sh"><h2>Edit profile</h2><button type="button" class="pf-x" aria-label="Close">×</button></div>
    <div class="pf-body">
      <label>Name<input name="name" value="${esc(u.name || "")}" maxlength="80"></label>
      <label>Role or title<input name="title" value="${esc(p.title || "")}" maxlength="120" placeholder="Policy analyst, Water quality manager…"></label>
      <div class="pf-lab">What kind of commenter are you? <span>Iris uses this to point you at what groups like yours won and lost.</span></div>
      <div class="pf-types">${Object.entries(ORG_TYPES).map(([k, l]) => `<button type="button" data-t="${k}" class="${u.org_type === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <label class="pf-orgf">Organization<input name="org_name" value="${esc(u.org_name || "")}" maxlength="120" autocomplete="off" placeholder="Start typing: AWWA, NRDC, your utility…"><div class="pf-sug" hidden></div></label>
      <div class="pf-two"><label>Location<input name="location" value="${esc(p.location || "")}" maxlength="80" placeholder="City, state"></label>
      <label>Website<input name="website" value="${esc(p.website || "")}" maxlength="200" placeholder="yourorg.org"></label></div>
      <label>LinkedIn<input name="linkedin" value="${esc(p.linkedin || "")}" maxlength="200" placeholder="linkedin.com/in/your-name"></label>
      <label>About<textarea name="bio" rows="3" maxlength="400" placeholder="What you work on, in a sentence or two">${esc(p.bio || "")}</textarea><span class="pf-cnt"></span></label>
    </div>
    <div class="pf-sf"><button type="button" class="pf-btn" data-cancel>Cancel</button><button type="submit" class="pf-btn primary">Save</button></div>
  </form>`;
  document.body.appendChild(el);
  const f = $("form", el);
  let type = u.org_type || "", slug = p.org_slug || "";
  const close = () => { el.remove(); document.removeEventListener("keydown", esc_); };
  const esc_ = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", esc_);
  $(".pf-back", el).addEventListener("click", close);
  $(".pf-x", el).addEventListener("click", close);
  $("[data-cancel]", el).addEventListener("click", close);
  el.querySelectorAll(".pf-types button").forEach((b) => b.addEventListener("click", () => {
    type = type === b.dataset.t ? "" : b.dataset.t;
    el.querySelectorAll(".pf-types button").forEach((x) => x.classList.toggle("on", x.dataset.t === type));
  }));
  const bio = f.elements.bio, cnt = $(".pf-cnt", el);
  const count = () => { cnt.textContent = `${bio.value.length}/400`; };
  bio.addEventListener("input", count); count();
  // organization: suggest commenters EPA answered by name, so the profile links to their scorecard
  const oi = f.elements.org_name, sug = $(".pf-sug", el);
  let t;
  oi.addEventListener("input", () => {
    slug = "";
    clearTimeout(t);
    const q = oi.value.trim();
    if (q.length < 2) { sug.hidden = true; return; }
    t = setTimeout(async () => {
      const list = await fetch(`/api/orgs?q=${encodeURIComponent(q)}&limit=5`).then((r) => r.json()).catch(() => []);
      sug.hidden = !list.length;
      sug.innerHTML = list.map((o) => `<button type="button" data-s="${esc(o.slug)}" data-n="${esc(o.name)}"><b>${esc(o.name)}</b><span>${esc(o.group_label)} · ${o.rules.map(esc).join(", ")}</span></button>`).join("");
      sug.querySelectorAll("button").forEach((b) => b.addEventListener("mousedown", (e) => {
        e.preventDefault(); oi.value = b.dataset.n; slug = b.dataset.s; sug.hidden = true;
      }));
    }, 160);
  });
  oi.addEventListener("blur", () => setTimeout(() => { sug.hidden = true; }, 120));
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = (k) => f.elements[k].value.trim();
    const btn = $("[type=submit]", el);
    btn.disabled = true; btn.textContent = "Saving…";
    await saveProfile({
      name: v("name") || null, org_type: type || null, org_name: v("org_name") || null,
      profile: { title: v("title"), location: v("location"), website: v("website"), linkedin: v("linkedin"), bio: v("bio"), org_slug: slug },
    });
    const saved = getMe()?.user?.profile || {};
    if (v("linkedin") && !saved.linkedin) toast("That LinkedIn link didn't look right, so it wasn't saved.");
    else toast("Profile saved. Iris will use it.", true);
    close();
  });
  setTimeout(() => (f.elements[focus === "linkedin" ? "linkedin" : u.name ? "title" : "name"]).focus(), 30);
}

async function main() {
  siteHeader($("#top"));
  await initAuth();
  accountWidget($("#account"));
  initShared("profile");
  $("#main").innerHTML = `<div class="skel" style="height:220px;margin-top:20px"></div><div class="skel" style="height:90px;margin-top:16px"></div>`;
  let m = await ready;
  if (import.meta.env.DEV && location.search.includes("mock")) {  // local layout check only
    m = { user: { name: "Aidan Eichman", email: "aidan@example.edu", org_type: "academic", org_name: "AWWA", since: "2026-11-02",
      profile: { title: "Policy researcher", location: "Cambridge, MA", linkedin: "https://www.linkedin.com/in/example", website: "https://example.org", bio: "I study how agencies answer public comments on drinking water rules." } },
      follows: ["EPA-HQ-OW-2022-0114", "EPA-HQ-OW-2022-0801"], left: { ask: 58, coach: 14 } };
  }
  await render(m);
  if (m && new URLSearchParams(location.search).get("edit")) editor(m);
  onMe((x) => render(x));
}
main();
