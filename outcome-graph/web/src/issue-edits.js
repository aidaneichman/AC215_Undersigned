// Dialogs to rename, merge and split themes and issues (plan item F4). Each saves one row in the team's
// edit log and then calls `done` with the server's reply: { id, summary, issue }.
import { $, $$, api, esc, fmt, toast, modal } from "./ui.js";
import { plural } from "./queue.js";

export function editDialogs(API) {
  /** A form in a dialog. `read` turns the form into the edit to send, or returns a message when it cannot. */
  function ask(title, html, go, read, done) {
    const m = modal(`<h3>${esc(title)}</h3><form>${html}<div class="row-btns"><button type="button" class="sf-btn" data-close>Cancel</button><button class="sf-btn primary">${esc(go)}</button></div></form>`);
    const f = $("form", m.el);
    ($("input[name=label]", f) || $("button", f)).focus();
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const json = read(f);
      if (typeof json === "string") return toast(json);
      const r = await api(`${API}/edits`, { json });
      if (r._err) return toast(r._err);
      m.close(); toast(r.summary, true); done(r);
    });
    return m;
  }
  const field = (label, value = "") => `<label class="fld">${esc(label)}<input class="inp" name="label" maxlength="300" required value="${esc(value)}"></label>`;
  /** Which name the merged thing keeps: one of the old ones, or a new one typed in. */
  const pickName = (rows) => `<p>Keep which name?</p><div class="ws-choices">${rows.map((r, i) => `<label><input type="radio" name="into" value="${esc(r.id)}" ${i ? "" : "checked"}><span>${esc(r.name)} <small>${plural(r.n, "backer")}</small></span></label>`).join("")}</div><label class="fld">Or a new name<input class="inp" name="label" maxlength="300"></label>`;

  return {
    renameIssue: (x, done) => ask("Rename this issue", field("Name", x.label), "Rename", (f) => ({ kind: "rename_issue", issue: x.issue_id, label: f.label.value }), done),
    renameTheme: (t, built_at, done) => ask("Rename this theme", field("Name", t.name), "Rename", (f) => ({ kind: "rename_theme", theme: t.theme_id, label: f.label.value, built_at }), done),
    mergeIssues: (issues, done) => ask(`Merge ${plural(issues.length, "issue")}`, `${pickName(issues.map((i) => ({ id: i.issue_id, name: i.label, n: i.backers })))}<p>Their letters are counted together. Drafts and assignments of all of them are kept.</p>`, "Merge",
      (f) => ({ kind: "merge_issues", issue: f.into.value, issues: issues.map((i) => i.issue_id), label: f.label.value }), done),
    mergeThemes: (themes, built_at, done) => ask(`Merge ${plural(themes.length, "theme")}`, pickName(themes.map((t) => ({ id: t.theme_id, name: t.name, n: t.independent }))), "Merge",
      (f) => ({ kind: "merge_themes", theme: f.into.value, themes: themes.map((t) => t.theme_id), label: f.label.value, built_at }), done),
    splitTheme: (issues, done) => ask(`Move ${plural(issues.length, "issue")} to a new theme`, field("Name of the new theme"), "Move", (f) => ({ kind: "split_theme", issues: issues.map((i) => i.issue_id), label: f.label.value }), done),
    async splitIssue(x, done) {
      const r = await api(`${API}/issue/${encodeURIComponent(x.issue_id)}/claims`);
      if (r._err) return toast(r._err);
      const m = ask("Split this issue", `<p>Pick the claims that ask for something else. They become a new issue. Your draft and the assignee stay with this one.</p>
        <div class="ws-choices">${r.claims.map((c) => `<label><input type="checkbox" name="claim" value="${esc(c.claim_id)}" ${c.claim_id === r.named_by ? "disabled" : ""}><span>${esc(c.ask || c.quote)} <small>${esc(c.who)}${c.copies > 1 ? `, campaign of ${fmt(c.copies)}` : ""}${c.side === "against" ? ", against" : ""}${c.claim_id === r.named_by ? ". This claim names the issue, so it stays" : ""}</small></span></label>`).join("")}</div>${field("Name of the new issue")}`, "Split", (f) => {
        const claims = $$("input[name=claim]:checked", f).map((i) => i.value);
        return claims.length ? { kind: "split_issue", issue: r.issue_id, claims, label: f.label.value } : "Pick at least one claim.";
      }, done);
      $("[name=claim]:not([disabled])", m.el)?.focus();
    },
  };
}
