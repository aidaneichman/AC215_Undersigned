// Is the copied demo profile signed in on k8s? Prints who and which team, and saves one screenshot. Read-only.
import path from "node:path";
import { openTake } from "./lib.mjs";
const K8S = "https://k8s.undersigned.me";
const T = await openTake("demo-probe", { userDataDir: "C:\\Users\\aadil\\undersigned-capture-fresh" });
await T.page.goto(K8S + "/rule/LCRI/analysis", { waitUntil: "networkidle2", timeout: 90000 });
for (let i = 0; i < 30; i++) { await T.skip(.3); await T.settle(400); }
const info = await T.page.evaluate(async () => {
  const keys = Object.keys(localStorage).filter((k) => k.startsWith("firebase:authUser"));
  let user = null;
  try { const u = JSON.parse(localStorage.getItem(keys[0])); user = { hasName: !!u.displayName, name: u.displayName, uidLen: (u.uid || "").length, token: !!u.stsTokenManager }; } catch {}
  const dbs = (await indexedDB.databases?.())?.map((d) => d.name) || [];
  let idbUser = null;
  if (dbs.includes("firebaseLocalStorageDb")) idbUser = await new Promise((ok) => { const r = indexedDB.open("firebaseLocalStorageDb"); r.onsuccess = () => { try { const q = r.result.transaction("firebaseLocalStorage").objectStore("firebaseLocalStorage").getAll(); q.onsuccess = () => ok(q.result.map((x) => ({ key: String(x.fbase_key).slice(0, 30), hasUser: !!x.value?.uid }))); q.onerror = () => ok("err"); } catch (e) { ok(String(e)); } }; r.onerror = () => ok("open err"); });
  const me = await fetch("/api/me").then((r) => r.status).catch(() => "x");
  const head = document.querySelector("header, .sf-nav, nav")?.innerText?.replace(/\S+@\S+/g, "<email>").slice(0, 200);
  return { dbs, idbUser, me, head, keys: keys.length, user, title: document.title, h1: document.querySelector("h1")?.textContent };
});
console.log(JSON.stringify(info));
await T.page.screenshot({ path: path.join(T.dir, "analysis.jpg"), type: "jpeg", quality: 70 });
await T.done();
