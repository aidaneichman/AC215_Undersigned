// My team: a small 3D room where each teammate stands at the station for what they are doing in the app.
// Polls /api/team every 3 s; characters walk to a new station when their status changes.
import "./pages.css";
import "./account.css";
import "./team.css";
import * as THREE from "three";
import { initAuth, accountWidget, photo, signIn, toast, ready, onMe } from "./auth.js";
import { esc, siteHeader, initShared } from "./shared.js";
import { teamFetch, beat, devUser } from "./team-client.js";

const $ = (s, el = document) => el.querySelector(s);
const DEV = import.meta.env.DEV;
const main = $("#main");
const ORG_COLOR = { state: "#6ea8ff", utility: "#2fd4e6", trade: "#f59e6b", advocacy: "#ff7ab6", academic: "#94a3b8", other: "#8fb6ff" };
const orgColor = (t) => ORG_COLOR[t] || ORG_COLOR.other;

// ------------------------------------------------------------------ stations
// look: the point a character faces once they arrive. slots: where they stand (x, z).
const STATIONS = {
  map: { name: "Map table", idle: "At the map", look: [0, 1.4], label: [0, 3.05], slots: [[1.75, 0.2], [-1.75, 0.2], [2.1, 1.8], [-2.1, 1.8]] },
  coach: { name: "Writing desk", idle: "Drafting a comment", look: [-5.2, 3.2], label: [-5.2, 2.95], slots: [[-5.2, 0.85], [-3.6, 1.5], [-6.8, 1.5]] },
  research: { name: "Research corner", idle: "Reading the research", look: [-4.9, -4.2], label: [-4.9, -1.5], slots: [[-6.7, -3.0], [-3.1, -3.0], [-4.9, -2.3]] },
  rewrite: { name: "Rule text", idle: "Reading the rule text", look: [7.2, 1.5], label: [5.6, 2.95], slots: [[4.5, 1.6], [4.0, 0.3], [4.0, 2.8]] },
  org: { name: "Scorecards", idle: "Checking a scorecard", look: [4.9, -4.2], label: [4.9, -1.5], slots: [[6.7, -3.0], [3.1, -3.0], [4.9, -2.3]] },
  team: { name: "Lounge", idle: "In the lounge", look: [0, 6], label: [2.3, -1.25], slots: [[-2.3, -2.0], [2.3, -2.0], [-2.9, -1.0], [2.9, -1.0], [0, -1.9]] },
  sofa: { look: [0, 6], slots: [[0, -3.45], [-1.1, -3.45], [1.1, -3.45], [-2.5, -3.0], [2.5, -3.0]] },
  room: { name: "Team room", idle: "In the team room", look: null },
  wander: { idle: "Looking around", look: [0, 6], slots: [[-2.9, 3.1], [2.9, 3.1], [-3.6, 0.2], [3.4, -0.2], [0, 3.6], [-6.6, -0.6], [6.6, -0.5]] },
};
const PAGE_STATION = { map: "map", coach: "coach", heard: "research", methods: "research", rewrite: "rewrite", org: "org", team: "team" };
const stationOf = (m) => (!m.online ? "sofa" : m.status?.page === "team" && Array.isArray(m.status?.pos) ? "room" : PAGE_STATION[m.status?.page] || "wander");

const ago = (sec) => {
  if (!sec) return "not seen yet";
  const s = Math.max(0, Date.now() / 1000 - sec);
  if (s < 60) return "last seen just now";
  if (s < 3600) return `last seen ${Math.round(s / 60)} min ago`;
  if (s < 86400) return `last seen ${Math.round(s / 3600)} h ago`;
  return `last seen ${Math.round(s / 86400)} d ago`;
};
const agoIso = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86400)} d`;
};
const doing = (m) => {
  if (!m.online) return ago(m.seen);
  const st = STATIONS[stationOf(m)];
  return m.status?.label || st.idle;
};
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const first = (n) => String(n || "Someone").split(" ")[0];

// ------------------------------------------------------------------ 3D world
const SKIN = ["#f2c9a5", "#e0a880", "#c68a5e", "#9c6a44", "#f6d7bd", "#7a4f33"];
const HAIR = ["#23201f", "#4a3323", "#8a5a34", "#c9a25a", "#2d2f45", "#6b2f2a"];
const SHIRT = ["#7aa2f7", "#e58fb1", "#6fcfb0", "#e6b673", "#a898f0", "#5fc4dd", "#ef8f7a"];

let blobTex = null;
function blobTexture() {
  if (blobTex) return blobTex;
  const cv = document.createElement("canvas"); cv.width = cv.height = 64;
  const x = cv.getContext("2d"), gr = x.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, "rgba(0,0,0,0.85)"); gr.addColorStop(0.55, "rgba(0,0,0,0.35)"); gr.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return (blobTex = new THREE.CanvasTexture(cv));
}

function makeCharacter(m) {
  const h = hash(m.id);
  const mats = [];
  const mat = (color, extra = {}) => { const x = new THREE.MeshStandardMaterial({ color, roughness: 0.75, transparent: true, ...extra }); mats.push(x); return x; };
  const skin = mat(SKIN[h % SKIN.length]);
  const shirt = mat(SHIRT[(h >>> 3) % SHIRT.length]);
  const pants = mat("#2a3247");
  const hairM = mat(HAIR[(h >>> 6) % HAIR.length], { roughness: 0.9 });
  const accent = mat(orgColor(m.org_type), { emissive: orgColor(m.org_type), emissiveIntensity: 0.25 });
  const dark = mat("#11131a", { roughness: 0.4 });
  const mesh = (geo, material, parent, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, material); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };

  const g = new THREE.Group();
  const rig = new THREE.Group(); g.add(rig);
  const legs = [-1, 1].map((s) => { const p = new THREE.Group(); p.position.set(s * 0.14, 0.44, 0); rig.add(p); mesh(new THREE.CylinderGeometry(0.105, 0.095, 0.44, 12), pants, p, 0, -0.22, 0); mesh(new THREE.SphereGeometry(0.115, 12, 8), dark, p, 0, -0.42, 0.04).scale.set(1, 0.6, 1.35); return p; });
  mesh(new THREE.CapsuleGeometry(0.3, 0.42, 6, 16), shirt, rig, 0, 0.86, 0);
  mesh(new THREE.TorusGeometry(0.2, 0.06, 8, 20), accent, rig, 0, 1.2, 0).rotation.x = Math.PI / 2;
  const arms = [-1, 1].map((s) => { const p = new THREE.Group(); p.position.set(s * 0.34, 1.1, 0); p.rotation.z = s * 0.16; rig.add(p); mesh(new THREE.CapsuleGeometry(0.075, 0.3, 4, 10), shirt, p, 0, -0.22, 0); mesh(new THREE.SphereGeometry(0.085, 10, 8), skin, p, 0, -0.44, 0); return p; });
  const head = new THREE.Group(); head.position.y = 1.52; rig.add(head);
  mesh(new THREE.SphereGeometry(0.34, 28, 20), skin, head);
  const hair = mesh(new THREE.SphereGeometry(0.365, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.52), hairM, head, 0, 0.02, -0.02); hair.rotation.x = -0.42;
  const style = (h >>> 9) % 3;
  if (style === 1) mesh(new THREE.SphereGeometry(0.15, 14, 10), hairM, head, 0, 0.36, -0.16);
  if (style === 2) mesh(new THREE.SphereGeometry(0.33, 18, 12), hairM, head, 0, -0.1, -0.12).scale.set(1.05, 1.15, 0.8);
  const eyes = [-1, 1].map((s) => mesh(new THREE.SphereGeometry(0.042, 10, 8), dark, head, s * 0.125, 0.0, 0.305));
  eyes.forEach((e) => { e.castShadow = false; });
  [-1, 1].forEach((s) => { const c = mesh(new THREE.CircleGeometry(0.05, 12), mat("#ff9aa8", { opacity: 0.5 }), head, s * 0.2, -0.09, 0.275); c.castShadow = false; c.rotation.y = s * 0.6; });
  const hit = new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 1.2, 4, 8), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = 1; g.add(hit);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.54, 40), new THREE.MeshBasicMaterial({ color: orgColor(m.org_type), transparent: true, opacity: 0.5 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; g.add(ring);
  // soft contact shadow, and the "idea" bulb shown by emote 3
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.62, 32), new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, opacity: 0.5, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.015; g.add(blob);
  const bulb = new THREE.Group(); bulb.visible = false;
  bulb.add(new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), new THREE.MeshBasicMaterial({ color: "#ffd866" })));
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.1, 10), new THREE.MeshBasicMaterial({ color: "#6f7a90" })); base.position.y = -0.2; bulb.add(base);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), new THREE.MeshBasicMaterial({ color: "#f5c451", transparent: true, opacity: 0.18, depthWrite: false })); bulb.add(halo);

  return {
    id: m.id, g, rig, legs, arms, head, eyes, hit, ring, blob, bulb, mats, vx: 0, vz: 0, amp: 0, cycle: 0, dustT: 0, cheer: 0, idea: 0, baseOpacity: mats.map((x) => x.opacity),
    target: new THREE.Vector3(), station: null, face: 0, look: [0, 6], opacity: 1, wantOpacity: 1,
    wave: 0, phase: (h % 628) / 100, blink: 2 + (h % 30) / 10, born: 0, sit: 0, asleep: false, moving: false, wanderAt: 0,
  };
}

function buildRoom(scene) {
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
  const add = (geo, material, x, y, z, parent = scene) => { const o = new THREE.Mesh(geo, material); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o; };
  const box = (w, h, d, material, x, y, z, parent) => add(new THREE.BoxGeometry(w, h, d), material, x, y, z, parent);

  // floor slab with rounded corners
  const W = 8.4, D0 = -5.2, D1 = 4.4, R = 0.9;
  const sh = new THREE.Shape();
  sh.moveTo(-W + R, D0); sh.lineTo(W - R, D0); sh.quadraticCurveTo(W, D0, W, D0 + R); sh.lineTo(W, D1 - R); sh.quadraticCurveTo(W, D1, W - R, D1);
  sh.lineTo(-W + R, D1); sh.quadraticCurveTo(-W, D1, -W, D1 - R); sh.lineTo(-W, D0 + R); sh.quadraticCurveTo(-W, D0, -W + R, D0);
  const floor = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.35, bevelEnabled: false, curveSegments: 10 }), std("#111726", { roughness: 0.95 }));
  floor.rotation.x = Math.PI / 2; floor.position.y = 0; floor.receiveShadow = true; scene.add(floor);
  const grid = new THREE.GridHelper(40, 40, 0x8fb6ff, 0x8fb6ff); grid.material.transparent = true; grid.material.opacity = 0.045; grid.position.y = 0.006;
  grid.material.clippingPlanes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), W - 0.3), new THREE.Plane(new THREE.Vector3(-1, 0, 0), W - 0.3), new THREE.Plane(new THREE.Vector3(0, 0, 1), -D0 - 0.3), new THREE.Plane(new THREE.Vector3(0, 0, -1), D1 - 0.3)];
  scene.add(grid);
  const zone = (x, z, r, color = "#8fb6ff") => { const o = new THREE.Mesh(new THREE.CircleGeometry(r, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.05 })); o.rotation.x = -Math.PI / 2; o.position.set(x, 0.01, z); scene.add(o); };
  zone(0, 1.4, 2.7); zone(-5.2, 1.4, 2.2); zone(5.2, 1.5, 2.2); zone(-4.9, -3.1, 2.3); zone(4.9, -3.1, 2.3);

  const wood = std("#2b3550"), woodHi = std("#3a4768"), steel = std("#1b2233", { roughness: 0.5, metalness: 0.3 });
  const glow = (color, i = 1) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: i, roughness: 0.6 });

  // --- map table with a radial graph hologram
  add(new THREE.CylinderGeometry(0.5, 0.75, 0.75, 32), steel, 0, 0.375, 1.4);
  add(new THREE.CylinderGeometry(1.25, 1.25, 0.12, 48), wood, 0, 0.81, 1.4);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.1, 48), new THREE.MeshBasicMaterial({ color: "#8fb6ff", transparent: true, opacity: 0.16 })); disc.rotation.x = -Math.PI / 2; disc.position.set(0, 0.875, 1.4); scene.add(disc);
  const holo = new THREE.Group(); holo.position.set(0, 1.55, 1.4); scene.add(holo);
  const pts = [], cols = [], segs = [], segCols = [];
  const palette = Object.values(ORG_COLOR).map((c) => new THREE.Color(c));
  const hubs = [];
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; hubs.push(new THREE.Vector3(Math.cos(a) * 0.45, Math.sin(i * 1.7) * 0.12, Math.sin(a) * 0.45)); }
  hubs.forEach((hb, i) => {
    const c = palette[i % palette.length];
    pts.push(hb.x, hb.y, hb.z); cols.push(c.r, c.g, c.b); segs.push(0, 0, 0, hb.x, hb.y, hb.z); segCols.push(1, 1, 1, c.r, c.g, c.b);
    for (let k = 0; k < 7; k++) {
      const a = (i / 6) * Math.PI * 2 + (k - 3) * 0.14, r = 0.75 + ((k * 37 + i * 11) % 10) * 0.035;
      const p = new THREE.Vector3(Math.cos(a) * r, Math.sin(k * 2.1 + i) * 0.22, Math.sin(a) * r);
      pts.push(p.x, p.y, p.z); cols.push(c.r, c.g, c.b); segs.push(hb.x, hb.y, hb.z, p.x, p.y, p.z); segCols.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
  });
  const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); pg.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  holo.add(new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.11, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
  const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(segs, 3)); lg.setAttribute("color", new THREE.Float32BufferAttribute(segCols, 3));
  holo.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })));
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), new THREE.MeshBasicMaterial({ color: "#e7ebf3" })); holo.add(core);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 0.5, 1.2, 40, 1, true), new THREE.MeshBasicMaterial({ color: "#8fb6ff", transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  beam.position.set(0, 1.45, 1.4); scene.add(beam);
  const hl = new THREE.PointLight("#8fb6ff", 1.6, 6, 1.6); hl.position.set(0, 1.9, 1.4); scene.add(hl);

  // --- writing desk
  const desk = new THREE.Group(); desk.position.set(-5.2, 0, 1.75); scene.add(desk);
  box(2.3, 0.1, 1.0, woodHi, 0, 0.82, 0, desk);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => box(0.1, 0.78, 0.1, wood, a * 1.05, 0.39, b * 0.4, desk));
  const paper = box(0.5, 0.02, 0.66, glow("#dfe6f5", 0.35), -0.1, 0.885, 0, desk); paper.rotation.y = 0.15;
  for (let i = 0; i < 5; i++) { const l = box(0.34 - (i % 2) * 0.08, 0.005, 0.03, std("#56607a"), -0.1, 0.9, -0.2 + i * 0.09, desk); l.rotation.y = 0.15; l.castShadow = false; }
  box(0.3, 0.02, 0.4, std("#c9d2e6"), 0.55, 0.88, 0.1, desk).rotation.y = -0.3;
  add(new THREE.CylinderGeometry(0.13, 0.16, 0.04, 20), steel, -0.85, 0.89, -0.2, desk);
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 8), steel, -0.85, 1.14, -0.2, desk);
  const shade = add(new THREE.ConeGeometry(0.18, 0.2, 20, 1, true), glow("#f5c451", 0.9), -0.78, 1.42, -0.14, desk); shade.material.side = THREE.DoubleSide; shade.castShadow = false;
  const dl = new THREE.PointLight("#f5c451", 2.2, 3.5, 1.8); dl.position.set(-0.7, 1.3, 0); desk.add(dl);
  add(new THREE.CylinderGeometry(0.07, 0.06, 0.14, 14), std("#ff7ab6"), 0.9, 0.94, -0.25, desk);

  // --- research corner: bookshelf
  const shelf = new THREE.Group(); shelf.position.set(-4.9, 0, -4.35); scene.add(shelf);
  box(2.7, 2.5, 0.12, wood, 0, 1.25, -0.22, shelf);
  [-1.35, 1.35].forEach((x) => box(0.1, 2.5, 0.55, wood, x, 1.25, 0, shelf));
  const bookCols = ["#6ea8ff", "#2fd4e6", "#f59e6b", "#ff7ab6", "#94a3b8", "#3d4a6b", "#56607a", "#8fb6ff"];
  for (let r = 0; r < 4; r++) {
    box(2.7, 0.08, 0.55, woodHi, 0, 0.1 + r * 0.62, 0, shelf);
    let x = -1.2;
    for (let k = 0; x < 1.1; k++) {
      const s = (r * 7 + k * 13) % 11, w = 0.09 + (s % 3) * 0.035, hgt = 0.34 + (s % 4) * 0.045;
      if (s === 5 || s === 9) { x += 0.2; continue; }
      const b = box(w, hgt, 0.34, std(bookCols[(r * 3 + k * 5) % bookCols.length], { roughness: 0.7 }), x + w / 2, 0.14 + r * 0.62 + hgt / 2, 0.02, shelf);
      if (s === 3) b.rotation.z = 0.22;
      x += w + 0.015;
    }
  }
  box(2.7, 0.08, 0.55, woodHi, 0, 2.5, 0, shelf);

  // --- rule text: lectern and a tall document
  const lect = new THREE.Group(); lect.position.set(5.5, 0, 1.6); scene.add(lect);
  add(new THREE.CylinderGeometry(0.3, 0.36, 0.06, 24), steel, 0, 0.03, 0, lect);
  add(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 12), steel, 0, 0.53, 0, lect);
  const top = box(0.5, 0.05, 0.75, woodHi, 0, 1.06, 0, lect); top.rotation.z = 0.35;
  const doc = new THREE.Group(); doc.position.set(7.2, 0, 1.3); doc.rotation.y = -Math.PI / 2 + 0.5; scene.add(doc);
  box(1.9, 2.5, 0.06, std("#182036", { emissive: "#8fb6ff", emissiveIntensity: 0.07 }), 0, 1.5, 0, doc);
  box(1.0, 0.09, 0.02, glow("#e7ebf3", 0.6), -0.3, 2.45, 0.04, doc).castShadow = false;
  for (let i = 0; i < 11; i++) {
    const hot = i === 3 || i === 4 || i === 8, w = 1.5 - ((i * 5) % 4) * 0.16;
    box(w, 0.055, 0.02, glow(hot ? "#3ddc97" : "#6f7a90", hot ? 0.9 : 0.25), -0.75 + w / 2, 2.2 - i * 0.16, 0.04, doc).castShadow = false;
  }
  box(0.1, 0.25, 0.3, steel, -0.8, 0.125, 0, doc); box(0.1, 0.25, 0.3, steel, 0.8, 0.125, 0, doc);

  // --- scorecard wall
  const wall = new THREE.Group(); wall.position.set(4.9, 0, -4.5); scene.add(wall);
  box(3.0, 2.3, 0.1, std("#182036", { emissive: "#8fb6ff", emissiveIntensity: 0.05 }), 0, 1.45, 0, wall);
  box(0.1, 0.3, 0.3, steel, -1.2, 0.15, 0, wall); box(0.1, 0.3, 0.3, steel, 1.2, 0.15, 0, wall);
  const vc = ["#3ddc97", "#f5c451", "#ff6b6b"];
  for (let r = 0; r < 5; r++) {
    add(new THREE.CircleGeometry(0.1, 20), glow(Object.values(ORG_COLOR)[r], 0.7), -1.2, 2.25 - r * 0.38, 0.06, wall).castShadow = false;
    const parts = [0.9 - r * 0.12, 0.5 + ((r * 3) % 4) * 0.08, 0.35 + r * 0.07]; let x = -0.95;
    parts.forEach((w, i) => { box(w, 0.16, 0.03, glow(vc[i], 0.55), x + w / 2, 2.25 - r * 0.38, 0.06, wall).castShadow = false; x += w + 0.04; });
  }

  // --- lounge: sofa, rug, side table, plant
  const lounge = new THREE.Group(); lounge.position.set(0, 0, -3.7); scene.add(lounge);
  const sofaM = std("#34406a"), cushM = std("#3f4d7d");
  box(3.5, 0.34, 1.0, sofaM, 0, 0.27, 0, lounge);
  box(3.5, 0.75, 0.26, sofaM, 0, 0.72, -0.45, lounge);
  [-1.86, 1.86].forEach((x) => box(0.26, 0.6, 1.0, sofaM, x, 0.42, 0, lounge));
  [-1.1, 0, 1.1].forEach((x) => box(1.04, 0.12, 0.8, cushM, x, 0.49, 0.06, lounge));
  const rug = new THREE.Mesh(new THREE.CircleGeometry(1.9, 48), std("#1a2340", { roughness: 1 })); rug.rotation.x = -Math.PI / 2; rug.position.set(0, 0.012, 1.7); rug.receiveShadow = true; lounge.add(rug);
  const rugRing = new THREE.Mesh(new THREE.RingGeometry(1.7, 1.76, 64), new THREE.MeshBasicMaterial({ color: "#8fb6ff", transparent: true, opacity: 0.22 })); rugRing.rotation.x = -Math.PI / 2; rugRing.position.set(0, 0.016, 1.7); lounge.add(rugRing);
  add(new THREE.CylinderGeometry(0.2, 0.16, 0.36, 18), std("#3a4768"), -2.75, 0.18, 0.1, lounge);
  [0, 1, 2, 3, 4].forEach((i) => { const lf = add(new THREE.SphereGeometry(0.2, 12, 10), std("#3fae8c", { roughness: 0.9 }), -2.75 + Math.cos(i * 1.3) * 0.16, 0.62 + (i % 3) * 0.16, 0.1 + Math.sin(i * 1.3) * 0.16, lounge); lf.scale.set(0.8, 1.25, 0.8); });
  add(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 24), woodHi, 2.75, 0.5, 0.1, lounge);
  add(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 8), steel, 2.75, 0.25, 0.1, lounge);
  add(new THREE.CylinderGeometry(0.07, 0.06, 0.12, 14), std("#e7ebf3"), 2.7, 0.585, 0.12, lounge);

  return { holo, core, hl };
}

// circle colliders for furniture: [x, z, radius]
const COLLIDERS = [[0, 1.4, 1.3], [-6.0, 1.75, 0.62], [-5.2, 1.75, 0.62], [-4.4, 1.75, 0.62], [-5.9, -4.4, 0.75], [-4.9, -4.4, 0.75], [-3.9, -4.4, 0.75],
  [-1.5, -3.75, 0.72], [-0.5, -3.75, 0.72], [0.5, -3.75, 0.72], [1.5, -3.75, 0.72], [-2.75, -3.6, 0.3], [2.75, -3.6, 0.35],
  [3.8, -4.55, 0.7], [4.9, -4.55, 0.7], [6.0, -4.55, 0.7], [5.5, 1.6, 0.4], [6.75, 0.55, 0.45], [7.2, 1.3, 0.45], [7.6, 2.05, 0.45]];
const BOUNDS = [-7.9, 7.9, -4.75, 3.95];
// stations you can walk up to: at = centre, r = reach, ring = [x, z, radius] of the floor glow
const INTERACT = [
  { key: "map", at: [0, 1.4], r: 2.5, ring: [0, 1.4, 1.8], text: "open the map", href: "/rule/LCRI" },
  { key: "coach", at: [-5.2, 1.75], r: 1.9, ring: [-5.2, 1.6, 1.75], text: "open the coach", href: "/rule/LCRI?tab=coach" },
  { key: "rewrite", at: [6.2, 1.5], r: 2.2, ring: [5.7, 1.5, 1.75], text: "read the rule", href: "/rule/LCRI" },
  { key: "org", at: [4.9, -4.0], r: 2.1, ring: [4.9, -3.3, 1.7], text: "commenter scorecards", href: "/" },
  { key: "research", at: [-4.9, -4.0], r: 2.1, ring: [-4.9, -3.3, 1.7], text: "who gets heard", href: "/heard" },
];
const MOVE_KEYS = new Set(["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"]);
const clampPos = (x, z) => [Math.max(BOUNDS[0], Math.min(BOUNDS[1], x)), Math.max(BOUNDS[2], Math.min(BOUNDS[3], z))];

function createWorld(host, onSelect, { onMove = () => {}, onEmote = () => {} } = {}) {
  const canvas = document.createElement("canvas");
  host.prepend(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x070a11, 20, 44);
  const camera = new THREE.PerspectiveCamera(30, 2, 0.1, 140);
  scene.add(new THREE.HemisphereLight("#b9c8ff", "#0a0d16", 1.5));
  const sun = new THREE.DirectionalLight("#ffffff", 2.0); sun.position.set(-6, 12, 7); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.bias = -0.0004;
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 9, bottom: -9, near: 1, far: 34 }); scene.add(sun);
  const fill = new THREE.DirectionalLight("#8fb6ff", 0.5); fill.position.set(7, 5, -4); scene.add(fill);
  // ground far beyond the room, so the view is filled at any window shape
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshStandardMaterial({ color: "#0a0e18", roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.35; ground.receiveShadow = true; scene.add(ground);
  const room = buildRoom(scene);
  const rings = INTERACT.map((s) => { const o = new THREE.Mesh(new THREE.RingGeometry(s.ring[2] - 0.07, s.ring[2], 72), new THREE.MeshBasicMaterial({ color: "#8fb6ff", transparent: true, opacity: 0, depthWrite: false })); o.rotation.x = -Math.PI / 2; o.position.set(s.ring[0], 0.03, s.ring[1]); scene.add(o); return o; });

  // footstep dust
  const dust = Array.from({ length: 28 }, () => { const o = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: "#aab3c5", transparent: true, opacity: 0, depthWrite: false })); o.visible = false; o.life = 0; scene.add(o); return o; });
  let dustI = 0;
  const puff = (x, z) => { const o = dust[dustI++ % dust.length]; o.position.set(x + (Math.random() - 0.5) * 0.2, 0.07, z + (Math.random() - 0.5) * 0.2); o.life = 0.55; o.visible = true; };

  const chars = new Map();
  const labels = $(".tw-labels", host);
  const promptEl = $(".tw-prompt", host), cardEl = $(".tm-card", host);
  const stationEls = Object.values(STATIONS).filter((s) => s.label).map((s) => { const el = document.createElement("div"); el.className = "tw-st"; el.textContent = s.name; labels.append(el); return { el, p: new THREE.Vector3(s.label[0], 0, s.label[1]) }; });
  let selected = null, W = 1, H = 1, me = null, meId = null, zoom = 0.97, zoomS = 0.97, t0 = 0, now = 0, glideOff = false;
  const focus = new THREE.Vector3(0, 0.7, 0.2);
  const keys = {};
  const world = { dist: 20 };

  function resize() {
    W = host.clientWidth; H = host.clientHeight; if (!W || !H) return;
    renderer.setSize(W, H, false); camera.aspect = W / H;
    const t = Math.tan((camera.fov * Math.PI) / 360);
    world.dist = Math.max(8.9 / (t * camera.aspect), (6.2 / t) * 0.74, 14);
    camera.updateProjectionMatrix();
  }
  const project = (v) => { const p = v.clone().project(camera); return [(p.x * 0.5 + 0.5) * W, (-p.y * 0.5 + 0.5) * H]; };

  function playEmote(c, kind) {
    if (kind === "wave") c.wave = 2.4;
    else if (kind === "cheer") c.cheer = 1.5;
    else if (kind === "idea") c.idea = 3;
  }

  function sync(members, myId) {
    meId = myId;
    const byStation = {};
    [...members].sort((a, b) => (a.id < b.id ? -1 : 1)).forEach((m) => { (byStation[m.id === myId ? "me" : stationOf(m)] ||= []).push(m); });
    const seenIds = new Set();
    for (const [key, list] of Object.entries(byStation)) {
      const st = STATIONS[key] || STATIONS.room;
      list.forEach((m, i) => {
        seenIds.add(m.id);
        let c = chars.get(m.id), fresh = false;
        if (!c) {
          c = makeCharacter(m); fresh = true; chars.set(m.id, c); scene.add(c.g); scene.add(c.bulb);
          c.bubble = document.createElement("button"); c.bubble.type = "button"; c.bubble.className = "tw-b"; c.bubble.style.setProperty("--c", orgColor(m.org_type));
          c.bubble.addEventListener("click", () => onSelect(m.id)); labels.append(c.bubble);
        }
        const wasOnline = c.online, changed = c.station !== key;
        const isMe = key === "me", online = isMe || m.online;
        c.m = m; c.online = online; c.isMe = isMe;
        const sp = m.status?.page === "team" && Array.isArray(m.status?.pos) ? clampPos(+m.status.pos[0] || 0, +m.status.pos[1] || 0) : null;
        if (isMe) { if (fresh) { const p = sp || [0, -1.9]; c.target.set(p[0], 0, p[1]); me = c; } }
        else if (key === "room") c.target.set(sp[0], 0, sp[1]);
        else if (key === "wander") {
          if (changed || now > c.wanderAt) { const s = st.slots[(hash(m.id) + Math.floor(now / 7) + i) % st.slots.length]; c.target.set(s[0], 0, s[1]); c.wanderAt = now + 7 + (hash(m.id) % 5); }
        } else { const s = st.slots[i % st.slots.length]; c.target.set(s[0], 0, s[1]); }
        c.station = key; c.look = isMe || key === "room" ? null : st.look; c.asleep = !online; c.wantSit = key === "sofa" && i < 3;
        c.wantOpacity = online ? 1 : 0.42;
        if (fresh) { c.g.position.copy(c.target); c.opacity = -1; c.sit = c.wantSit ? 1 : 0; c.g.rotation.y = c.look ? Math.atan2(c.look[0] - c.target.x, c.look[1] - c.target.z) : 0; if (online) c.wave = 2.4; }
        else if (online && wasOnline === false) c.wave = 2.6;
        const ea = m.status?.emote_at;
        if (!isMe && online && m.status?.emote && ea && ea !== c.emoteAt) { c.emoteAt = ea; if (Math.abs(Date.now() / 1000 - ea) < 4) playEmote(c, m.status.emote); }
        const line = isMe ? "In the team room" : doing(m);
        const html = `<i></i><b>${esc(first(m.name))}${isMe ? " (you)" : ""}</b><span>${online ? "" : "zz · "}${esc(line)}</span>${!isMe && online && m.status?.detail ? `<em>${esc(m.status.detail)}</em>` : ""}`;
        if (c.html !== html) { c.html = html; c.bubble.innerHTML = html; c.bubble.classList.toggle("off", !online); c.bw = 0; }
      });
    }
    for (const [id, c] of chars) if (!seenIds.has(id)) { scene.remove(c.g); scene.remove(c.bulb); c.bubble.remove(); chars.delete(id); if (c === me) me = null; }
    if (me && !world.sentFirst) { world.sentFirst = true; sendPos(); }
  }

  // --- my character: keyboard, collisions, position beats
  function collide(p) {
    for (let pass = 0; pass < 2; pass++) {
      for (const [cx, cz, r] of COLLIDERS) { const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz), min = r + 0.34; if (d < min) { const k = min / (d || 0.001); p.x = cx + dx * k; p.z = cz + dz * k; } }
      for (const o of chars.values()) { if (o === me) continue; const dx = p.x - o.g.position.x, dz = p.z - o.g.position.z, d = Math.hypot(dx, dz); if (d < 0.6) { const k = 0.6 / (d || 0.001); p.x = o.g.position.x + dx * k; p.z = o.g.position.z + dz * k; } }
    }
    [p.x, p.z] = clampPos(p.x, p.z);
  }
  const myPos = () => [Math.round(me.g.position.x * 100) / 100, Math.round(me.g.position.z * 100) / 100];
  let lastSent = 0, wasMoving = false;
  function sendPos() { if (!me) return; lastSent = now; onMove(myPos()); }
  function emote(kind) { if (!me) return; playEmote(me, kind); onEmote(kind, myPos()); }

  // --- what am I standing next to
  let near = null, promptKey = "";
  function findNear() {
    if (!me) return null;
    const p = me.g.position; let best = null, bd = 1.45;
    for (const c of chars.values()) { if (c === me) continue; const d = Math.hypot(p.x - c.g.position.x, p.z - c.g.position.z); if (d < bd) { bd = d; best = { kind: "mate", c }; } }
    if (best) return best;
    bd = 1e9;
    INTERACT.forEach((s, i) => { const d = Math.hypot(p.x - s.at[0], p.z - s.at[1]); if (d < s.r && d < bd) { bd = d; best = { kind: "station", s, i }; } });
    return best;
  }
  function renderPrompt() {
    let key = "", html = "";
    if (near?.kind === "station") { key = near.s.key; html = `<a href="${esc(near.s.href)}"><kbd>E</kbd><span>${esc(near.s.text)}</span></a>`; }
    else if (near?.kind === "mate") {
      const m = near.c.m, inRoom = near.c.station === "room" || near.c.station === "team", href = near.c.online && !inRoom ? m.status?.href : "";
      const what = !near.c.online ? `is away, ${esc(ago(m.seen))}` : inRoom ? "is here in the team room" : `· ${esc(doing(m))}${m.status?.detail ? ` <em>${esc(m.status.detail)}</em>` : ""}`;
      key = m.id + what + href;
      html = `<${href ? `a href="${esc(href)}"` : "div"} class="mate"><span><b>${esc(first(m.name))}</b> ${what}</span><span class="act"><kbd>E</kbd>${href ? "join them" : "wave"}</span></${href ? "a" : "div"}>`;
    }
    if (key === promptKey) return;
    promptKey = key; promptEl.innerHTML = html; promptEl.classList.toggle("on", !!key);
  }
  function interact() {
    if (!near) return;
    if (near.kind === "station") { location.href = near.s.href; return; }
    const m = near.c.m, inRoom = near.c.station === "room" || near.c.station === "team";
    if (near.c.online && !inRoom && m.status?.href) location.href = m.status.href; else emote("wave");
  }

  const typing = (e) => { const el = e.target; return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || "")); };
  addEventListener("keydown", (e) => {
    if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "shift") { keys.shift = true; return; }
    if (MOVE_KEYS.has(k)) { keys[k] = true; glideOff = true; e.preventDefault(); return; }
    if (e.repeat) return;
    if (k === "e") interact();
    else if (k === "1") emote("wave"); else if (k === "2") emote("cheer"); else if (k === "3") emote("idea");
  });
  addEventListener("keyup", (e) => { const k = e.key.toLowerCase(); if (k === "shift") keys.shift = false; else keys[k] = false; });
  addEventListener("blur", () => { for (const k of Object.keys(keys)) keys[k] = false; });

  const tmp = new THREE.Vector3();
  function step(dt, t) {
    now = t; if (!t0) t0 = t;
    room.holo.rotation.y = t * 0.35; room.core.scale.setScalar(1 + Math.sin(t * 3) * 0.2); room.hl.intensity = 1.6 + Math.sin(t * 2.1) * 0.35;
    for (const c of chars.values()) {
      if (!c.t0) c.t0 = t;
      let speed = 0, wantFace = c.g.rotation.y;
      if (c.isMe) {
        const ix = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0), iz = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
        const il = Math.hypot(ix, iz), max = keys.shift ? 5.8 : 3.4;
        const wx = il ? (ix / il) * max : 0, wz = il ? (iz / il) * max : 0, k = 1 - Math.exp(-dt * (il ? 9 : 12));
        c.vx += (wx - c.vx) * k; c.vz += (wz - c.vz) * k;
        const bx = c.g.position.x, bz = c.g.position.z;
        c.g.position.x += c.vx * dt; c.g.position.z += c.vz * dt; collide(c.g.position);
        speed = Math.min(Math.hypot(c.vx, c.vz), Math.hypot(c.g.position.x - bx, c.g.position.z - bz) / Math.max(dt, 0.001) + 0.6);
        c.moving = speed > 0.3;
        if (c.moving && Math.hypot(c.vx, c.vz) > 0.3) wantFace = Math.atan2(c.vx, c.vz);
      } else {
        tmp.copy(c.target).sub(c.g.position); tmp.y = 0;
        const d = tmp.length(), inRoom = c.station === "room";
        c.moving = d > 0.05;
        if (c.moving) {
          speed = inRoom ? (d > 2.4 ? 5.8 : d > 0.5 ? 3.6 : 2.2) : 2.7;
          tmp.normalize();
          if (!inRoom) { // station walkers keep clear of the map table
            const tx = c.g.position.x, tz = c.g.position.z - 1.4, r = Math.hypot(tx, tz);
            if (r < 1.95 && d > 0.8) { const push = (1.95 - r) * 2.2; tmp.x += (tx / (r || 1)) * push; tmp.z += (tz / (r || 1)) * push; tmp.normalize(); }
          }
          c.g.position.addScaledVector(tmp, Math.min(d, speed * dt));
          wantFace = Math.atan2(tmp.x, tmp.z);
        } else if (c.look) wantFace = Math.atan2(c.look[0] - c.g.position.x, c.look[1] - c.g.position.z);
      }
      let df = wantFace - c.g.rotation.y; df = Math.atan2(Math.sin(df), Math.cos(df)); c.g.rotation.y += df * (1 - Math.exp(-dt * 11));
      const sitGoal = c.wantSit && !c.moving ? 1 : 0; c.sit += (sitGoal - c.sit) * Math.min(1, dt * 6);
      // walk cycle
      c.amp += ((c.moving ? 1 : 0) - c.amp) * (1 - Math.exp(-dt * 10));
      c.cycle += dt * (4.5 + speed * 1.7);
      const ph = c.cycle + c.phase, sw = Math.sin(ph) * (0.5 + Math.min(0.3, speed * 0.05)) * c.amp;
      c.legs[0].rotation.x = sw * (1 - c.sit) - c.sit * 1.5; c.legs[1].rotation.x = -sw * (1 - c.sit) - c.sit * 1.5;
      c.arms[0].rotation.x = -sw * 0.9; c.arms[1].rotation.x = sw * 0.9;
      c.rig.rotation.x = c.amp * Math.min(0.2, speed * 0.032);
      let jump = 0;
      if (c.cheer > 0) { c.cheer -= dt; jump = Math.abs(Math.sin((1.5 - c.cheer) * 6.3)) * 0.38 * Math.min(1, c.cheer * 4); }
      const bob = Math.abs(Math.sin(ph)) * 0.07 * c.amp + Math.sin(t * 2 + c.phase) * (c.asleep ? 0.012 : 0.028) * (1 - c.amp);
      c.rig.position.y = bob + jump + c.sit * 0.17; c.rig.position.z = c.sit * 0.12;
      c.blob.scale.setScalar(1 - jump * 0.8); c.blob.material.opacity = 0.5 * Math.max(0, c.opacity) * (1 - jump);
      const pop = Math.min(1, (t - c.t0) * 2.5 + 0.2); c.g.scale.setScalar(pop * (2 - pop) * (c === selected ? 1.04 : 1));
      if (c.amp > 0.6 && c.sit < 0.2) { c.dustT -= dt; if (c.dustT <= 0) { puff(c.g.position.x, c.g.position.z); c.dustT = speed > 4.5 ? 0.13 : 0.24; } }
      // arms: wave, cheer
      const up = c.cheer > 0 ? Math.min(1, c.cheer * 4) : 0;
      if (c.wave > 0) { c.wave -= dt; const k = Math.max(0, Math.min(1, c.wave * 3)); c.arms[1].rotation.z = 0.16 + k * 2.5 + Math.sin(t * 13) * 0.32 * k; c.arms[1].rotation.x *= 1 - k; }
      else c.arms[1].rotation.z += (0.16 + up * 2.6 - c.arms[1].rotation.z) * Math.min(1, dt * 10);
      c.arms[0].rotation.z += (-0.16 - up * 2.6 - c.arms[0].rotation.z) * Math.min(1, dt * 10);
      // idea bulb, beside the head so the name tag does not cover it
      if (c.idea > 0) { c.idea -= dt; const k = Math.min(1, (3 - c.idea) * 6, c.idea * 4); c.bulb.visible = true; c.bulb.scale.setScalar(Math.max(0.001, 1.5 * k * (1 + Math.sin(t * 9) * 0.07))); c.bulb.position.set(c.g.position.x + 0.62, 1.72 + Math.sin(t * 3) * 0.05, c.g.position.z); }
      else c.bulb.visible = false;
      // head and eyes
      const hy = c.asleep ? 0.15 : c.amp > 0.3 ? 0 : Math.sin(t * 0.55 + c.phase * 3) * 0.45 * (Math.sin(t * 0.23 + c.phase) > -0.2 ? 1 : 0.2);
      c.head.rotation.y += (hy - c.head.rotation.y) * Math.min(1, dt * 4);
      const hx = c.asleep ? 0.42 : c.station === "coach" && !c.moving ? 0.3 : 0; c.head.rotation.x += (hx - c.head.rotation.x) * Math.min(1, dt * 4);
      c.head.rotation.z = c.asleep ? 0.12 : 0;
      c.blink -= dt; if (c.blink < -0.12) c.blink = 2 + ((c.phase * 97 + t * 13) % 3);
      const ey = c.asleep || c.blink < 0 ? 0.12 : 1; c.eyes.forEach((e) => { e.scale.y = ey; });
      if (c.opacity < 0 || Math.abs(c.opacity - c.wantOpacity) > 0.003) { c.opacity = c.opacity < 0 ? c.wantOpacity : c.opacity + (c.wantOpacity - c.opacity) * Math.min(1, dt * 3); c.mats.forEach((x, i) => { x.opacity = c.baseOpacity[i] * c.opacity; }); }
      const hot = c === selected || (near?.kind === "mate" && near.c === c);
      c.ring.material.opacity = (hot ? 0.95 : c.isMe ? 0.7 : 0.4) * c.opacity; c.ring.scale.setScalar(hot ? 1.15 + Math.sin(t * 4) * 0.05 : 1);
    }
    for (const o of dust) if (o.visible) { o.life -= dt; if (o.life <= 0) { o.visible = false; continue; } const k = 1 - o.life / 0.55; o.scale.setScalar(0.6 + k * 1.6); o.position.y += dt * 0.35; o.material.opacity = (1 - k) * 0.26; }

    // position beats: about every 700 ms while moving, and once on stopping
    if (me) { if (me.moving && t - lastSent > 0.7) sendPos(); if (!me.moving && wasMoving) sendPos(); wasMoving = me.moving; }
    near = findNear(); renderPrompt();
    rings.forEach((r, i) => { const on = near?.kind === "station" && near.i === i; r.material.opacity += ((on ? 0.75 + Math.sin(t * 4) * 0.15 : 0) - r.material.opacity) * Math.min(1, dt * 8); r.visible = r.material.opacity > 0.01; });
    for (const c of chars.values()) c.bubble.classList.toggle("near", near?.kind === "mate" && near.c === c);

    // camera: fixed angle, damped follow of my character, short pull-in on load
    const k = 1 - Math.exp(-dt * 3.2);
    const fc = selected && !glideOff ? selected : me; // a picked teammate holds the camera until I walk
    const fx = fc ? fc.g.position.x * 0.55 : 0, fz = fc ? fc.g.position.z * 0.55 + 0.7 : 0.7;
    focus.x += (fx - focus.x) * k; focus.z += (fz - focus.z) * k;
    zoomS += (zoom - zoomS) * (1 - Math.exp(-dt * 6));
    const it = Math.min(1, (t - t0) / 2.1), ease = 1 - Math.pow(1 - it, 4);
    const el = 0.66 + (1 - ease) * 0.42, d = world.dist * zoomS * (1 + (1 - ease) * 1.1);
    camera.position.set(focus.x, focus.y + Math.sin(el) * d, focus.z + Math.cos(el) * d);
    camera.lookAt(focus);
    scene.fog.near = d + 2; scene.fog.far = d + 24;
    renderer.render(scene, camera);
    layoutLabels();
  }

  function layoutLabels() {
    for (const s of stationEls) { const [x, y] = project(s.p); s.el.style.transform = `translate(-50%,-50%) translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; }
    const placed = [];
    const list = [...chars.values()].map((c) => { tmp.copy(c.g.position); tmp.y = 2.05 + c.sit * 0.1 + (c.rig.position.y > 0.1 ? c.rig.position.y * 0.6 : 0); const [x, y] = project(tmp); if (!c.bw) { c.bw = c.bubble.offsetWidth; c.bh = c.bubble.offsetHeight; } return { c, x, y }; }).sort((a, b) => b.y - a.y);
    for (const o of list) {
      const w = o.c.bw, h = o.c.bh; const x = Math.max(w / 2 + 6, Math.min(W - w / 2 - 6, o.x)); let y = Math.max(h + 6, o.y);
      for (let k = 0; k < 14; k++) { const hitp = placed.find((p) => Math.abs(p.x - x) < (p.w + w) / 2 + 4 && Math.abs(p.y - p.h / 2 - (y - h / 2)) < (p.h + h) / 2 + 4); if (!hitp) break; y = Math.max(h + 6, hitp.y - hitp.h - 6); if (y === h + 6) break; }
      placed.push({ x, y, w, h });
      // ease toward the stacked spot so tags never snap
      o.c.by = o.c.by == null ? y : o.c.by + (y - o.c.by) * 0.35; o.c.bx = x;
      o.c.bubble.style.transform = `translate(-50%,-100%) translate(${x.toFixed(1)}px,${o.c.by.toFixed(1)}px)`;
      o.c.bubble.style.zIndex = String(Math.round(o.y));
    }
    // the teammate card rides next to its character
    if (selected && cardEl && !cardEl.hidden) {
      tmp.copy(selected.g.position); tmp.y = 1.1; const [x, y] = project(tmp), cw = cardEl.offsetWidth, ch = cardEl.offsetHeight;
      const left = x + 80 + cw > W - 12 ? x - 80 - cw : x + 80, cx = Math.max(12, Math.min(W - cw - 12, left)), cy = Math.max(76, Math.min(H - ch - 12, y - ch / 2));
      cardEl.style.transform = `translate(${cx.toFixed(1)}px,${cy.toFixed(1)}px)`;
    }
  }

  // picking (never moves the camera)
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const pick = (ev) => { const r = canvas.getBoundingClientRect(); ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); const hits = ray.intersectObjects([...chars.values()].map((c) => c.hit), false); return hits.length ? [...chars.values()].find((c) => c.hit === hits[0].object) : null; };
  canvas.addEventListener("pointermove", (ev) => { canvas.style.cursor = pick(ev) ? "pointer" : "default"; });
  canvas.addEventListener("click", (ev) => { const c = pick(ev); onSelect(c ? c.id : null); });
  canvas.addEventListener("wheel", (ev) => { const z = Math.max(0.6, Math.min(1.12, zoom + ev.deltaY * 0.0006)); if (z !== zoom) { zoom = z; ev.preventDefault(); } }, { passive: false });

  let raf = 0, last = 0;
  const frame = (ms) => { raf = requestAnimationFrame(frame); const t = ms / 1000, dt = Math.min(0.05, last ? t - last : 0.016); last = t; step(dt, t); };
  const start = () => { if (!raf && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  new ResizeObserver(resize).observe(host);

  Object.assign(world, { sync, emote, select: (id) => { const s = chars.get(id) || null; if (s !== selected) glideOff = false; selected = s; for (const c of chars.values()) c.bubble.classList.toggle("sel", c === selected); }, wave: (id) => { const c = chars.get(id); if (c) c.wave = 2.4; } });
  resize(); start();
  return world;
}

// ------------------------------------------------------------------ page states
let data = null, world = null, selectedId = null, feedSeen = null, pollTimer = 0;
const joinToken = new URLSearchParams(location.search).get("join");

const api = async (url, json) => {
  const r = await teamFetch(url, json === undefined ? {} : { json });
  if (r.status === 401) return { _401: true };
  if (!r.ok) { let msg = ""; try { msg = (await r.json()).detail || ""; } catch { /* no body */ } return { _err: typeof msg === "string" && msg ? msg : "That didn't work. Try again." }; }
  return r.json();
};

function renderSignIn() {
  main.innerHTML = `<section class="tm-empty"><div class="tm-hero"><span class="tm-kicker">My team</span><h1>Sign in to see your team</h1>
    <p>Teams share what they are reading, drafting and backing, so asks arrive at EPA with more than one name behind them.</p>
    <div class="row-btns" style="justify-content:center"><button type="button" class="tm-btn pri acct-in" id="tm-signin">Sign in</button></div>
    ${DEV ? `<p class="tm-dev">Local dev: add <code>?as=Aidan</code> to the URL to act as a pretend teammate in this tab.</p>` : ""}</div></section>`;
  $("#tm-signin").addEventListener("click", () => signIn());
}

async function renderEmpty() {
  let invite = null;
  if (joinToken) { const r = await teamFetch(`/api/team/invite/${encodeURIComponent(joinToken)}`).catch(() => null); if (r?.ok) invite = await r.json(); }
  const n = invite ? (Array.isArray(invite.members) ? invite.members.length : Number(invite.members) || 0) : 0;
  const by = invite?.by || invite?.inviter || invite?.invited_by;
  main.innerHTML = `<section class="tm-empty"><div class="tm-hero"><span class="tm-kicker">My team</span><h1>Work on a rule together</h1>
    <p>Asks backed by more than one kind of organization are adopted more often. A team sees who is reading what, shares notes, and stands behind the same asks.</p></div>
    ${joinToken ? `<div class="card tm-invite">${invite ? `<span class="tm-kicker">Invitation</span><h2>${by ? `${esc(first(by))} invited you to ${esc(invite.team)}` : `You are invited to ${esc(invite.team)}`}</h2>
      <p>${esc(invite.org || "")}${invite.org ? " · " : ""}${n} member${n === 1 ? "" : "s"}</p><button type="button" class="tm-btn pri" id="tm-join">Join ${esc(invite.team)}</button>` : `<h2>This invite link does not work</h2><p>Ask your teammate for a new one, or start a team below.</p>`}</div>` : ""}
    <div class="tm-choices">
      <form class="card tm-choice" id="tm-create"><h2>Start a team</h2><p>You get an invite link to send to teammates.</p>
        <label>Team name<input name="name" required maxlength="80" value="Undersigned"></label>
        <label>Organization<input name="org" maxlength="80" value="Harvard SEAS · AC215"></label>
        <button class="tm-btn pri">Start team</button></form>
      <form class="card tm-choice" id="tm-paste"><h2>Join with a link</h2><p>Paste the invite link a teammate sent you.</p>
        <label>Invite link<input name="link" required placeholder="${esc(location.origin)}/team?join=..."></label>
        <button class="tm-btn">Open invite</button></form>
    </div>${DEV ? `<p class="tm-dev">Local dev: you are ${esc(devUser() || "not signed in")}. Use <code>?as=Name</code> to switch.</p>` : ""}</section>`;
  $("#tm-create").addEventListener("submit", async (ev) => {
    ev.preventDefault(); const f = new FormData(ev.target);
    const r = await api("/api/team", { name: f.get("name").trim(), org: f.get("org").trim(), photo: photo() || undefined });
    if (r._err || r._401) return toast(r._err || "Sign in first.");
    apply(r.team ? r : await api("/api/team"));
  });
  $("#tm-paste").addEventListener("submit", (ev) => {
    ev.preventDefault(); const v = new FormData(ev.target).get("link").trim(); const tok = (v.match(/[?&]join=([^&#\s]+)/) || [])[1] || v;
    const u = new URL(location.href); u.searchParams.set("join", tok); location.href = u.toString();
  });
  $("#tm-join")?.addEventListener("click", async () => {
    const r = await api("/api/team/join", { token: joinToken, photo: photo() || undefined });
    if (r._err || r._401) return toast(r._err || "Sign in first.");
    const u = new URL(location.href); u.searchParams.delete("join"); history.replaceState(null, "", u.toString());
    beat(ROOM);
    apply(r.team ? r : await api("/api/team"));
  });
}

const avatar = (m, cls = "") => (m.photo ? `<img class="tm-av ${cls}" src="${esc(m.photo)}" alt="" referrerpolicy="no-referrer">` : `<span class="tm-av ${cls}" style="--c:${orgColor(m.org_type)}">${esc((m.name || "?")[0].toUpperCase())}</span>`);
const ROOM = { page: "team", label: "In the team room" };
const FEED_VERB = { stand: "stood with", note: "shared a note", draft: "shared a draft", find: "found" };

function renderShell() {
  document.body.classList.add("tm-immersive"); main.classList.add("tm-stage");
  main.innerHTML = `<div class="tm-world" id="tm-world"><div class="tw-labels"></div><div class="tw-vig"></div><div class="glass tm-card" id="tm-card" hidden></div><div class="tw-prompt" aria-live="polite"></div></div>
    <div class="hud hud-tl glass"><span class="tm-kicker" id="tm-org"></span><h1 id="tm-name"></h1><span class="tm-online" id="tm-online"></span></div>
    <div class="hud hud-tr"><button type="button" class="tm-btn pri" id="tm-invite-btn">Invite</button><div class="glass tm-pop" id="tm-pop" hidden></div></div>
    <section class="hud hud-bl glass tm-feed"><header><h2>Team feed</h2><button type="button" class="tm-link" id="tm-feed-toggle">Show more</button></header>
      <ol id="tm-feed"></ol>
      <form id="tm-compose" class="tm-compose"><input name="note" maxlength="240" placeholder="Share a note with the team" autocomplete="off"><button class="tm-btn">Share</button></form></section>
    <aside class="hud hud-br glass tm-roster"><ul id="tm-members"></ul><button type="button" class="tm-link" id="tm-leave">Leave team</button></aside>
    <div class="hud tw-hint"><kbd>WASD</kbd> to walk · <kbd>E</kbd> to interact · <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> to emote</div>`;
  $("#tm-feed-toggle").addEventListener("click", (ev) => { const open = $(".tm-feed").classList.toggle("open"); ev.target.textContent = open ? "Show less" : "Show more"; });
  const host = $("#tm-world");
  try { world = createWorld(host, select, { onMove: (pos) => beat({ ...ROOM, pos }), onEmote: (emote, pos) => teamFetch("/api/team/beat", { json: { ...ROOM, pos, emote, href: location.pathname } }).catch(() => {}) }); } catch (e) { console.warn(e); host.classList.add("no3d"); $(".tw-hint").textContent = "The room needs WebGL. The member list below shows the same activity."; }
  $("#tm-compose").addEventListener("submit", async (ev) => {
    ev.preventDefault(); const inp = ev.target.note, v = inp.value.trim(); if (!v) return;
    inp.value = ""; const r = await api("/api/team/post", { kind: "note", label: v, href: "" });
    if (r._err) { inp.value = v; return toast(r._err); }
    world?.wave(data.me.id); poll();
  });
  $("#tm-invite-btn").addEventListener("click", () => { const p = $("#tm-pop"); p.hidden = !p.hidden; if (!p.hidden) renderInvite(); });
  $("#tm-leave").addEventListener("click", async () => { if (!confirm(`Leave ${data.team.name}?`)) return; await api("/api/team/leave", {}); location.reload(); });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { $("#tm-pop").hidden = true; select(null); } });
}

function renderInvite(res) {
  const p = $("#tm-pop"), name = data.team.name;
  if (!res) {
    p.innerHTML = `<h3>Invite a teammate</h3><p>Makes a link you can send. Oversight never sends email for you.</p>
      <form id="tm-inv" class="tm-compose"><input name="email" type="email" placeholder="teammate@example.org" autocomplete="off"><button class="tm-btn pri">Get link</button></form>`;
    $("#tm-inv").addEventListener("submit", async (ev) => { ev.preventDefault(); const email = ev.target.email.value.trim(); const r = await api("/api/team/invite", email ? { email } : {}); if (r._err || r._401) return toast(r._err || "Sign in first."); renderInvite(r); });
    $("#tm-inv input").focus(); return;
  }
  const url = `${location.origin}${location.pathname}?join=${encodeURIComponent(res.token)}`;
  const mail = `mailto:${encodeURIComponent(res.email || "")}?subject=${encodeURIComponent(`Join ${name} on Oversight`)}&body=${encodeURIComponent(`Hi,\n\nI set up ${name} on Oversight so we can work on EPA comments together. Join with this link:\n\n${url}\n\n${first(data.me.name)}`)}`;
  p.innerHTML = `<h3>Invite link${res.email ? ` for ${esc(res.email)}` : ""}</h3><p>Anyone with this link can join ${esc(name)}.</p>
    <div class="tm-compose"><input id="tm-url" readonly value="${esc(url)}"><button type="button" class="tm-btn pri" id="tm-copy">Copy</button></div>
    <div class="row-btns"><a class="tm-btn" href="${esc(mail)}">Email it</a><button type="button" class="tm-btn" id="tm-again">Another</button></div>`;
  $("#tm-url").addEventListener("focus", (e) => e.target.select());
  $("#tm-copy").addEventListener("click", async (ev) => { try { await navigator.clipboard.writeText(url); } catch { $("#tm-url").select(); document.execCommand?.("copy"); } ev.target.textContent = "Copied"; setTimeout(() => { ev.target.textContent = "Copy"; }, 1500); });
  $("#tm-again").addEventListener("click", () => renderInvite());
}

function select(id) {
  selectedId = id && data.members.some((m) => m.id === id) ? id : null;
  world?.select(selectedId); renderCard();
  document.querySelectorAll("#tm-members li").forEach((li) => li.classList.toggle("sel", li.dataset.id === selectedId));
}

function renderCard() {
  const el = $("#tm-card"); if (!el) return;
  const m = data.members.find((x) => x.id === selectedId);
  if (!m) { el.hidden = true; el.dataset.k = ""; return; }
  const st = STATIONS[stationOf(m)], href = m.status?.href, mine = m.id === data.me.id;
  const k = JSON.stringify([m.id, m.online, m.status, m.photo, Math.round((m.seen || 0) / 60)]);
  if (el.dataset.k === k && !el.hidden) return;
  el.dataset.k = k; el.hidden = false;
  el.innerHTML = `<button type="button" class="tm-x" aria-label="Close">×</button>
    <div class="tm-card-top">${avatar(m, "lg")}<div><b>${esc(m.name)}${mine ? " (you)" : ""}</b><span>${esc(m.role === "owner" ? "Team owner" : "Member")} · &nbsp;${m.online ? `<i class="on"></i>online` : esc(ago(m.seen))}</span></div></div>
    <div class="tm-card-what"><span class="tm-kicker">${esc(m.online ? st.name || "Looking around" : "Last doing")}</span><b>${esc(m.status?.label || (m.online ? st.idle : "Nothing yet"))}</b>${m.status?.detail ? `<span>${esc(m.status.detail)}</span>` : ""}</div>
    ${href && !mine ? `<a class="tm-btn pri" href="${esc(href)}">Open what they're looking at</a>` : ""}`;
  $(".tm-x", el).addEventListener("click", () => select(null));
}

function renderFeed() {
  const ol = $("#tm-feed"), firstRun = feedSeen === null; feedSeen ||= new Set();
  const k = JSON.stringify(data.feed.map((f) => [f.id, agoIso(f.at)])); if (ol.dataset.k === k) return; ol.dataset.k = k;
  if (!data.feed.length) { ol.innerHTML = `<li class="tm-none">Nothing shared yet. Stand with an ask on the map, or share a note here.</li>`; return; }
  ol.innerHTML = data.feed.map((f) => {
    const it = f.item || {}, verb = FEED_VERB[f.kind], isNew = !firstRun && !feedSeen.has(f.id);
    const m = data.members.find((x) => x.id === f.user_id) || { name: f.name };
    const label = it.href ? `<a href="${esc(it.href)}">${esc(it.label || "")}</a>` : `<q>${esc(it.label || "")}</q>`;
    const body = verb ? `<b>${esc(first(f.name))}</b> ${verb}${it.label ? ": " : ""}${it.label ? label : ""}` : `<b>${esc(first(f.name))}</b> ${esc(it.label || f.kind)}`;
    return `<li class="${isNew ? "new" : ""}">${avatar(m)}<div><p>${body}</p>${it.detail ? `<span>${esc(it.detail)}</span>` : ""}</div><time>${agoIso(f.at)}</time></li>`;
  }).join("");
  data.feed.forEach((f) => feedSeen.add(f.id));
}

function renderTeam() {
  if (!$("#tm-world")) renderShell();
  const on = data.members.filter((m) => m.online).length, n = data.members.length;
  $("#tm-name").textContent = data.team.name; $("#tm-org").textContent = data.team.org || "My team";
  $("#tm-online").innerHTML = `<i class="${on ? "on" : ""}"></i>${on} of ${n} online`;
  document.title = `${data.team.name} · Oversight`;
  world?.sync(data.members, data.me.id);
  const ul = $("#tm-members");
  const html = data.members.map((m) => `<li data-id="${esc(m.id)}" class="${m.online ? "" : "off"}">${avatar(m)}<div><b>${esc(m.name)}${m.id === data.me.id ? " (you)" : ""}</b><span>${esc(doing(m))}${m.online && m.status?.detail ? ` · ${esc(m.status.detail)}` : ""}</span></div><i class="${m.online ? "on" : ""}"></i></li>`).join("");
  if (ul.dataset.k !== html) { ul.dataset.k = html; ul.innerHTML = html; ul.querySelectorAll("li").forEach((li) => li.addEventListener("click", () => select(li.dataset.id))); }
  if (selectedId && !data.members.some((m) => m.id === selectedId)) selectedId = null;
  ul.querySelectorAll("li").forEach((li) => li.classList.toggle("sel", li.dataset.id === selectedId));
  world?.select(selectedId); renderCard(); renderFeed();
}

function apply(r) {
  if (!r || r._err) return;
  if (r._401) { if (!$("#tm-signin")) renderSignIn(); return; }
  const had = !!data?.team; data = r;
  const mine = r.members?.find((x) => x.id === r.me?.id); if (mine) mine.online = true; // I am here, whatever the last poll says
  if (!r.team) { if (had) return location.reload(); if (!$(".tm-empty") || $("#tm-signin")) renderEmpty(); return; }
  renderTeam();
}
async function poll() { if (document.hidden) return; try { apply(await api("/api/team")); } catch { /* keep the last state on a network blip */ } }

// ------------------------------------------------------------------ boot
siteHeader($("#top"), { active: "teams" });
try { await initAuth(); accountWidget($("#account")); } catch { /* dev identities work without sign-in */ }
initShared("team");
await ready; // wait for Firebase to restore the signed-in user, or the first call goes out without a token
onMe(() => poll()); // signing in (or out) on this page re-checks at once
beat(ROOM);
await new Promise((r) => setTimeout(r, 150)); // let the first heartbeat land so we show up online
try { apply(await api("/api/team")); } catch { main.innerHTML = `<section class="tm-empty"><div class="tm-hero"><h1>Can't reach the team service</h1><p>Try again in a moment.</p></div></section>`; }
pollTimer = setInterval(poll, 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
if (DEV) { // screenshot hooks: ?select=Name opens a card, ?keys=d:1200,w:600 holds keys in turn, ?emote=idea
  const q = new URLSearchParams(location.search);
  if (q.has("select")) setTimeout(() => { const m = data?.members?.find((x) => first(x.name).toLowerCase() === q.get("select").toLowerCase()); if (m) select(m.id); }, 600);
  if (q.has("keys")) { let at = 1800; for (const part of q.get("keys").split(",")) { const [key, ms] = part.split(":"); setTimeout(() => dispatchEvent(new KeyboardEvent("keydown", { key })), at); at += +ms || 500; setTimeout(() => dispatchEvent(new KeyboardEvent("keyup", { key })), at); at += 60; } }
  if (q.has("invite")) setTimeout(() => $("#tm-invite-btn")?.click(), 4000);
  if (q.has("emote")) setTimeout(() => world?.emote(q.get("emote")), +q.get("at") || 5000);
}
