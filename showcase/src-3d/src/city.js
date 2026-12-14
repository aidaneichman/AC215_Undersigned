// The neighborhood round the SEC as one lid, the pipes under it, and one home cut open.
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { THREE, V, UP, lerp, clamp, smoothstep, rng, mat, canvasTex, dotTex, rod, box, seg, ease } from "./core.js";
import D from "./data.json";
import { makeSEC } from "./sec.js";
import { makeWorlds } from "./worlds.js";
import { makeTrees } from "./trees.js";

export function makeCity(G) {
  const { scene } = G, R = D.R, root = new THREE.Group(); scene.add(root);
  const lid = new THREE.Group(), net = new THREE.Group(); root.add(lid, net);
  const cut = new THREE.Plane(V(0, 0, 1), 1e6), CL = [cut];
  const mid = (q) => [q.reduce((s, p) => s + p[0], 0) / q.length, q.reduce((s, p) => s + p[1], 0) / q.length];
  const secB = D.b.find((b) => b.s), [cx, cz] = mid(secB.p), sh = 30;
  { const i = D.b.findIndex((b) => !b.s && b.a < 200 && Math.hypot(mid(b.p)[0] - cx - 28, mid(b.p)[1] - cz - 101) < 25); if (i >= 0) D.b.splice(i, 1); } // one small shed stood alone on the SEC lawn

  /* ---- lights and sky ---- */
  const sun = new THREE.DirectionalLight(0xffe9cc, 3.6); sun.position.set(-560, 520, 420); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -720, right: 720, top: 720, bottom: -720, near: 50, far: 2200 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 1.2;
  const fill = new THREE.DirectionalLight(0xbcd6ff, 0.55); fill.position.set(500, 300, -400);
  const hemi = new THREE.HemisphereLight(0xcfe4ff, 0xa89a84, 0.62); root.add(sun, sun.target, fill, hemi);
  const skyU = { uTop: { value: new THREE.Color("#7fb0dc") }, uHor: { value: new THREE.Color("#e6eef2") }, uNight: { value: 0 }, uDusk: { value: 0 }, uBlue: { value: 1 } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), new THREE.ShaderMaterial({ uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: "uniform vec3 uTop,uHor; uniform float uNight,uDusk,uBlue; varying vec3 vP; void main(){ vec3 n = normalize(vP); float h = clamp(n.y,0.,1.); vec3 c = mix(uHor,uTop,pow(h,.55)); vec3 d = mix(vec3(.99,.68,.42), vec3(.9,.45,.3), smoothstep(0., .07, h)); d = mix(d, vec3(.55,.3,.42), smoothstep(.04, .2, h)); d = mix(d, vec3(.16,.16,.38), smoothstep(.1, .38, h)); d = mix(d, vec3(.03,.045,.14), smoothstep(.3, .8, h)); d += vec3(.9,.35,.08) * pow(max(dot(n, normalize(vec3(-.82,.05,-.56))),0.), 10.) * .8; c = mix(c, d, uDusk); c = mix(c, c * vec3(.16,.3,.62), smoothstep(0., .55, uNight) * uBlue); c = mix(c, vec3(.0035,.005,.009), smoothstep(.35, 1., uNight)); gl_FragColor = vec4(c,1.); }" }));
  sky.renderOrder = -10; root.add(sky);

  /* ---- street mains follow the real roads ---- */
  const segs = []; D.r.forEach((r) => { if (/motorway|trunk/.test(r.k)) return; let d = rng() * 90; for (let j = 1; j < r.p.length; j++) { const a = r.p[j - 1], b = r.p[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > 0.5 && Math.hypot(...a) < R - 8 && Math.hypot(...b) < R - 8) segs.push([a[0], a[1], b[0], b[1], , , d]); d += L; } });
  const near = (p) => { let best = [1e9]; for (const s of segs) { const dx = s[2] - s[0], dz = s[3] - s[1], t = clamp(((p[0] - s[0]) * dx + (p[1] - s[1]) * dz) / (dx * dx + dz * dz), 0, 1), x = s[0] + dx * t, z = s[1] + dz * t, d = Math.hypot(p[0] - x, p[1] - z); if (d < best[0]) best = [d, x, z]; } return best; };
  // the homes whose owner's side is lead, from the city's records
  const lead = D.l.filter((l) => l.home === "L").map((l) => { const b = D.b.map((b) => [Math.hypot(mid(b.p)[0] - l.p[0], mid(b.p)[1] - l.p[1]), b]).sort((a, b) => a[0] - b[0])[0][1], c = mid(b.p), n = near(c); return { c, n: [n[1], n[2]], b }; });
  // The home we cut open is a stand-in: an ordinary small house well away from every home on the lead list, so the camera never goes to a real address from the records.
  const inWay = (b) => { if (!H || b === H.b || (b.a < 330 && b.h < 13)) return false; const c = mid(b.p), dx = H.c[0] - H.n[0], dz = H.c[1] - H.n[1], L = Math.hypot(dx, dz), rx = c[0] - H.n[0], rz = c[1] - H.n[1], lx = (rx * dx + rz * dz) / L, lz = (-rx * dz + rz * dx) / L; return lz > 6 && lz < 150 && lx > -50 && lx < L + 90; }; /* big blocks standing where the camera comes down in front of the cut-open house */
  const LMX = lead.reduce((s, l) => s + l.c[0], 0) / lead.length, LMZ = lead.reduce((s, l) => s + l.c[1], 0) / lead.length;
  const H = D.b.filter((b) => !b.s && b.a < 330 && b.h < 13).map((b) => ({ b, c: mid(b.p) })).filter((h) => Math.hypot(h.c[0] - LMX, h.c[1] - LMZ) < 420 && lead.every((l) => l.b !== h.b && Math.hypot(h.c[0] - l.c[0], h.c[1] - l.c[1]) > 130)).slice(0, 80).map((h) => { const n = near(h.c); return { ...h, n: [n[1], n[2]] }; }).sort((a, b) => Math.abs(Math.hypot(a.c[0] - a.n[0], a.c[1] - a.n[1]) - 24) - Math.abs(Math.hypot(b.c[0] - b.n[0], b.c[1] - b.n[1]) - 24))[0];

  const sec = makeSEC(secB.p, CL);
  /* ---- where the trees stand: along the streets, in the parks, in back yards. Worked out first, so the ground can be painted with their shade. ---- */
  const TT = { value: 0 }, inPoly = (x, z, q) => { let r = false; for (let a = 0, b = q.length - 1; a < q.length; b = a++) if (q[a][1] > z !== q[b][1] > z && x < ((q[b][0] - q[a][0]) * (z - q[a][1])) / (q[b][1] - q[a][1]) + q[a][0]) r = !r; return r; };
  const BB = D.b.map((b) => { const xs = b.p.map((p) => p[0]), zs = b.p.map((p) => p[1]); return [Math.min(...xs) - 2.5, Math.max(...xs) + 2.5, Math.min(...zs) - 2.5, Math.max(...zs) + 2.5]; });
  const RW = { motorway: 20, trunk: 16, primary: 15, secondary: 13, tertiary: 11 }, hx = (H.c[0] - H.n[0]), hz = (H.c[1] - H.n[1]), hl = Math.hypot(hx, hz), toLocal = (x, z) => [((x - H.n[0]) * hx + (z - H.n[1]) * hz) / hl, (-(x - H.n[0]) * hz + (z - H.n[1]) * hx) / hl];
  const TREES = []; { const grow = (b, x, z) => { const q = D.b[b].p; let m = 1e9; for (let i = 0; i < q.length; i++) { const a = q[i], c = q[(i + 1) % q.length], dx = c[0] - a[0], dz = c[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1); m = Math.min(m, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)); } return m; };
    const put = (x, z, s, kind, clear = 2.2, road = true) => { if (Math.hypot(x, z) > R - 14) return; const [lx, lz] = toLocal(x, z); if (lx > -16 && lx < hl + 16 && lz > -5 && lz < 5) return; /* nothing half in the cut */ if (lx > -3 && lx < hl + 9 && lz <= -5 && lz > -24) return; if (lz <= -5 && lz > -110 && Math.abs(lx - (hl * 0.2 - 0.254 * (3 - lz))) < 5 + 0.09 * (3 - lz)) return; /* and nothing stands right behind Iris */ /* the front garden is planted by hand below */
      for (let i = 0; i < BB.length; i++) { const b = BB[i]; if (x > b[0] && x < b[1] && z > b[2] && z < b[3] && (inPoly(x, z, D.b[i].p) || grow(i, x, z) < clear)) return; } if (road && near([x, z])[0] < 5.2) return; TREES.push([x, z, s, rng() * 6.283, rng() * 0.5 - 0.25, 0, kind]); };
    D.r.forEach((r, ri) => { if (["motorway", "trunk", "motorway_link"].includes(r.k)) return; const kind = ri % 9 === 4 ? "fir" : ri % 3 === 1 ? "tall" : "round", off = (RW[r.k] || 9) / 2 + 2.6; for (let j = 1; j < r.p.length; j++) { const [a, b] = [r.p[j - 1], r.p[j]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L; for (let t = 9; t < L; t += 21 + rng() * 17) { const sd = rng() < 0.5 ? 1 : -1; put(a[0] + ((b[0] - a[0]) * t) / L + nx * off * sd, a[1] + ((b[1] - a[1]) * t) / L + nz * off * sd, 0.82 + rng() * 0.42, kind, 2.2, false); } } });
    D.k.forEach((q) => { const xs = q.map((p) => p[0]), zs = q.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), n = Math.min(26, Math.ceil(((x1 - x0) * (z1 - z0)) / 1500)); for (let i = 0; i < n * 3; i++) { const x = lerp(x0, x1, rng()), z = lerp(z0, z1, rng()); if (i < n * 2 ? inPoly(x, z, q) : false) put(x, z, 0.9 + rng() * 0.55, ["round", "round", "tall", "fir"][i % 4]); } });
    D.b.forEach((b, bi) => { if (b.s || b.a > 420 || b.h > 13) return; const c = mid(b.p), n = near(c), dx = c[0] - n[1], dz = c[1] - n[2], L = Math.hypot(dx, dz) || 1, w = Math.sqrt(b.a) / 2; if (L > 70) return;
      if (rng() < 0.6) put(c[0] + (dx / L) * (w + 5 + rng() * 3) + (rng() - 0.5) * 6, c[1] + (dz / L) * (w + 5 + rng() * 3) + (rng() - 0.5) * 6, 0.75 + rng() * 0.45, ["round", "tall", "fir", "round"][bi % 4]);
      for (let i = 0; i < 2; i++) if (rng() < 0.7) put(c[0] - (dx / L) * (w + 1.6) + (-dz / L) * (rng() - 0.5) * w * 2.2, c[1] - (dz / L) * (w + 1.6) + (dx / L) * (rng() - 0.5) * w * 2.2, 0.8 + rng() * 0.5, "bush", 0.9); });
    // the street we land on, planted by hand: a street tree across the road, a young one in the front garden, a low hedge
    { const at = (lx, lz) => [H.n[0] + (hx * lx - hz * lz) / hl, H.n[1] + (hz * lx + hx * lz) / hl], add = (lx, lz, sz, kind, turn) => { const w = at(lx, lz); TREES.push([w[0], w[1], sz, turn, (lx * 0.13) % 0.25, 0, kind]); };
      add(-9.5, -15, 1.0, "round", 1.2); add(hl - 8.2, -12.5, 0.74, "tall", 0.4); add(7.6, -34, 0.95, "tall", 3); [[7.9, -7.2, 0.9], [9.3, -7.6, 1.05], [12.6, -7.3, 0.95], [-8.2, -7.5, 1.0], [-9.8, -8.1, 0.85]].forEach(([x, z, k], i) => add(x, z, k, "bush", i)); }
    // the SEC: a row along the lawn in front, and small trees on its terraces
    if (sec) { const W2 = (u, v) => sec.toW([u, v]); for (let u = 52; u < 146; u += 13) { const w = W2(u, 101); put(w[0], w[1], 0.95 + rng() * 0.2, "round"); } [[49, 60], [49, 80], [147, 62], [147, 84]].forEach(([u, v]) => { const w = W2(u, v); put(w[0], w[1], 0.9, "tall"); });
      sec.VOL.forEach((v) => { for (let u = v.a + 5; u < v.b - 4; u += 8.5) { const a = W2(u + rng() * 2, v.vs - 3.2), b = W2(u + 3 + rng() * 2, v.vs - 9.5); if (inPoly(a[0], a[1], secB.p)) TREES.push([a[0], a[1], 0.34 + rng() * 0.1, rng() * 6, rng() * 0.4 - 0.2, sec.Y1 + 0.5, "round"]); if (u > v.u0 + 4 && u < v.u1 - 6) TREES.push([b[0], b[1], 0.3 + rng() * 0.1, rng() * 6, rng() * 0.4 - 0.2, sec.Y2 + 0.5, "tall"]); } }); }
  }

  /* ---- the ground ---- */
  function groundTexture() {
    return canvasTex(4096, 4096, (g, s) => { const k = s / (2 * R), X = (x) => (x + R) * k;
      g.fillStyle = "#cdc7b9"; g.fillRect(0, 0, s, s);
      const poly = (q) => { g.beginPath(); q.forEach((p, i) => g[i ? "lineTo" : "moveTo"](X(p[0]), X(p[1]))); };
      g.lineJoin = g.lineCap = "round";
      // yards round the houses, paved aprons round the big blocks, then the parks
      D.b.forEach((b) => { if (b.s) return; const home = b.a < 420 && b.h < 13; poly(b.p); g.closePath(); g.strokeStyle = g.fillStyle = home ? "#a6bd86" : "#d9d4c8"; g.lineWidth = (home ? 17 : 9) * k; g.stroke(); g.fill(); });
      g.fillStyle = "#93b274"; D.k.forEach((q) => { poly(q); g.fill(); });
      // the lawn in front of the SEC, with its paths
      { const Wp = (u, v) => sec.toW([u, v]), box = (u0, u1, v0, v1) => poly([Wp(u0, v0), Wp(u1, v0), Wp(u1, v1), Wp(u0, v1)]); g.fillStyle = "#ddd8cb"; box(-22, 154, -9, 104); g.fill(); g.fillStyle = "#98b677"; box(48, 148, 55, 98); g.fill(); g.fillStyle = "#98b677"; box(-18, 40, 60, 98); g.fill(); g.fillStyle = "#a3bd83"; box(-30, 175, 108, 168); g.fill(); g.strokeStyle = "#e6e1d4"; g.lineWidth = 2.2 * k; [[20, 108, 60, 168], [120, 108, 90, 168], [-30, 136, 175, 136]].forEach(([a, b, c, d]) => { poly([Wp(a, b), Wp(c, d)]); g.stroke(); });
        g.strokeStyle = "#e6e1d4"; g.lineWidth = 2.6 * k; [[48, 55, 148, 98], [148, 55, 48, 98], [98, 55, 98, 98], [-18, 60, 40, 98], [48, 76, 148, 76]].forEach(([a, b, c, d]) => { poly([Wp(a, b), Wp(c, d)]); g.stroke(); }); }
      // grass is never one flat colour
      { let q = 9; const r = () => ((q = (q * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 2600; i++) { const x = r() * s, y = r() * s, d = g.getImageData(x, y, 1, 1).data; if (d[1] > d[0] + 12 && d[1] > d[2] + 20) { g.fillStyle = r() < 0.5 ? "rgba(120,160,90,.25)" : "rgba(190,205,140,.22)"; g.beginPath(); g.ellipse(x, y, (4 + r() * 14) * k, (3 + r() * 9) * k, r() * 3, 0, 7); g.fill(); } } }
      // the river: stitch the outer ways into rings, then fill, with a pale bank so it reads as water
      const ws = D.w.map((w) => w.slice()), same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.3, rings = [];
      while (ws.length) { let r = ws.pop(), go = true; while (go && !same(r[0], r[r.length - 1])) { go = false; for (let i = 0; i < ws.length; i++) { const w = ws[i], e = r[r.length - 1]; if (same(w[0], e)) { r = r.concat(w.slice(1)); ws.splice(i, 1); go = true; break; } if (same(w[w.length - 1], e)) { r = r.concat(w.slice().reverse().slice(1)); ws.splice(i, 1); go = true; break; } } } if (r.length > 3) rings.push(r); }
      rings.forEach((r) => { poly(r); g.strokeStyle = "#e9e2cf"; g.lineWidth = 9 * k; g.stroke(); g.fillStyle = "#2f7fbd"; g.fill(); });
      // streets: a sidewalk each side, a curb line, the roadway, and a centre line on the bigger ones
      const wd = RW; g.lineCap = "round";
      D.r.forEach((r) => { g.strokeStyle = "#e6e2d8"; g.lineWidth = ((wd[r.k] || 9) + 6.4) * k; poly(r.p); g.stroke(); });
      D.r.forEach((r) => { g.strokeStyle = "#9c968a"; g.lineWidth = ((wd[r.k] || 9) + 1.3) * k; poly(r.p); g.stroke(); });
      D.r.forEach((r) => { g.strokeStyle = "#b1aea7"; g.lineWidth = (wd[r.k] || 9) * k; poly(r.p); g.stroke(); });
      g.setLineDash([5 * k, 6 * k]); g.lineCap = "butt"; D.r.forEach((r) => { if (!wd[r.k]) return; g.strokeStyle = "#ece7d6"; g.lineWidth = 0.55 * k; poly(r.p); g.stroke(); }); g.setLineDash([]);
      // shade under every tree
      TREES.forEach((t) => { if (t[5]) return; const rr = (t[6] === "bush" ? 1.3 : 3.1) * t[2] * k, gr = g.createRadialGradient(X(t[0]) + rr * 0.25, X(t[1]) + rr * 0.2, 0, X(t[0]) + rr * 0.25, X(t[1]) + rr * 0.2, rr); gr.addColorStop(0, "rgba(40,48,30,.34)"); gr.addColorStop(1, "rgba(40,48,30,0)"); g.fillStyle = gr; g.fillRect(X(t[0]) - rr * 2, X(t[1]) - rr * 2, rr * 4, rr * 4); });
      // soft contact shadow round every building
      const c2 = document.createElement("canvas"); c2.width = c2.height = s; const h = c2.getContext("2d"); h.fillStyle = "#2a2118";
      D.b.forEach((b) => { if (inWay(b)) return; h.beginPath(); b.p.forEach((p, i) => h[i ? "lineTo" : "moveTo"](X(p[0]), X(p[1]))); h.fill(); });
      g.filter = "blur(11px)"; g.globalAlpha = 0.55; g.drawImage(c2, 0, 0); g.filter = "blur(3px)"; g.globalAlpha = 0.35; g.drawImage(c2, 0, 0); g.filter = "none"; g.globalAlpha = 1;
    });
  }
  const gt = groundTexture(); gt.anisotropy = 16;
  const top = new THREE.Mesh(new THREE.CircleGeometry(R, 160), new THREE.MeshStandardMaterial({ map: gt, roughness: 0.95, clippingPlanes: CL, side: THREE.DoubleSide })); top.rotation.x = -Math.PI / 2; top.receiveShadow = true;
  const strata = canvasTex(64, 256, (g) => { [["#6f5a42", 0, 40], ["#8a7355", 40, 70], ["#7b6549", 110, 60], ["#5c4a37", 170, 86]].forEach(([c, y, h]) => { g.fillStyle = c; g.fillRect(0, y, 64, h); }); });
  const slab = new THREE.Mesh(new THREE.CylinderGeometry(R, R - 10, 16, 160, 1, true), new THREE.MeshStandardMaterial({ map: strata, roughness: 1, clippingPlanes: CL, side: THREE.DoubleSide })); slab.position.y = -8;
  const under = new THREE.Mesh(new THREE.CircleGeometry(R - 10, 160), new THREE.MeshStandardMaterial({ color: 0x4a3c30, roughness: 1, clippingPlanes: CL })); under.rotation.x = Math.PI / 2; under.position.y = -16;
  lid.add(top, slab, under);

  /* ---- buildings ---- */
  const shade = (geo, base, y0, h) => { const p = geo.attributes.position, c = new Float32Array(p.count * 3), k = new THREE.Color(); for (let i = 0; i < p.count; i++) { const f = 0.74 + 0.26 * clamp((p.getY(i) - y0) / Math.min(h, 12), 0, 1); k.copy(base).multiplyScalar(f); c.set([k.r, k.g, k.b], i * 3); } geo.setAttribute("color", new THREE.BufferAttribute(c, 3)); geo.deleteAttribute("uv"); return geo.index ? geo.toNonIndexed() : geo; };
  const ext = (q, h, y = 0) => { const s = new THREE.Shape(q.map((p) => new THREE.Vector2(p[0], -p[1]))); const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g; };
  function gable(q, h) { // a pitched roof along the footprint's longest side
    let best = 0, a = 0; q.forEach((p, i) => { const n = q[(i + 1) % q.length], l = Math.hypot(n[0] - p[0], n[1] - p[1]); if (l > best) { best = l; a = Math.atan2(n[1] - p[1], n[0] - p[0]); } });
    const co = Math.cos(a), si = Math.sin(a), u = q.map((p) => [p[0] * co + p[1] * si, -p[0] * si + p[1] * co]), x0 = Math.min(...u.map((p) => p[0])), x1 = Math.max(...u.map((p) => p[0])), z0 = Math.min(...u.map((p) => p[1])), z1 = Math.max(...u.map((p) => p[1])), zm = (z0 + z1) / 2, e = 0.4, Hh = h + Math.min(3.4, (z1 - z0) * 0.36);
    const w = (x, y, z) => [x * co - z * si, y, x * si + z * co], A = w(x0 - e, h, z0 - e), B = w(x1 + e, h, z0 - e), C = w(x1 + e, h, z1 + e), E = w(x0 - e, h, z1 + e), F = w(x0 - e, Hh, zm), Gg = w(x1 + e, Hh, zm);
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([A, F, Gg, A, Gg, B, C, Gg, F, C, F, E, A, E, F, B, Gg, C].flat()), 3)); g.computeVertexNormals(); return g;
  }
  const walls = [];
  const wallsWay = [];
  const PAINT = [[0.1, 0.16, 0.86], [0.13, 0.3, 0.84], [0.58, 0.14, 0.8], [0.3, 0.12, 0.78], [0.08, 0.06, 0.9], [0.07, 0.24, 0.78], [0.02, 0.2, 0.8], [0.55, 0.06, 0.88]]; /* clapboard colours for the homes */
  D.b.forEach((b, bi) => { const home = b.a < 420 && b.h < 13, pc = PAINT[(bi * 7) % PAINT.length], c = home ? new THREE.Color().setHSL(pc[0], pc[1], pc[2] + (rng() - 0.5) * 0.04) : new THREE.Color().setHSL(0.09 + rng() * 0.03, 0.1 + rng() * 0.1, 0.8 + rng() * 0.12), rc = new THREE.Color().setHSL(0.045 + rng() * 0.04, 0.34, 0.4 + rng() * 0.12);
    if (b.s || b === H.b) return; (inWay(b) ? wallsWay : walls).push(shade(ext(b.p, b.h), c, 0, b.h)); if (b.a < 330 && b.h < 13) walls.push(shade(gable(b.p, b.h), rc, b.h - 8, 8)); });
  const cityWay = wallsWay.length ? new THREE.Mesh(mergeGeometries(wallsWay), null) : null; /* shown everywhere except while we are down at the house */
  const city = new THREE.Mesh(mergeGeometries(walls), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, clippingPlanes: CL, side: THREE.DoubleSide })); city.castShadow = city.receiveShadow = true; lid.add(city); if (cityWay) { cityWay.material = city.material; cityWay.castShadow = cityWay.receiveShadow = true; lid.add(cityWay); }
  lid.add(sec.group); // the SEC, on its real footprint: see sec.js
  // lit windows for the evening: small warm panes along the walls, switched on only at dusk
  const WSC = { value: 1 }; /* from far away the lit panes are drawn larger, so the blocks still carry their light */
  const WDAY = { value: new THREE.Vector3(-1, 0, 0) }; /* by day the panes are a quiet grey blue, a little darker than the wall; x < 0 means lit, at dusk */
  const wins = (() => { const pts = [], drs = [], inP = (x, z, q) => { let r = false; for (let a = 0, b = q.length - 1; a < q.length; b = a++) if (q[a][1] > z !== q[b][1] > z && x < ((q[b][0] - q[a][0]) * (z - q[a][1])) / (q[b][1] - q[a][1]) + q[a][0]) r = !r; return r; };
    D.b.forEach((b) => { if (b.s || b === H.b) return; const floors = Math.max(1, Math.floor((b.h - 0.6) / 3.3)), c0 = mid(b.p), rn = near(c0), door = b.p.reduce((best, p, i) => { const n = b.p[(i + 1) % b.p.length], L = Math.hypot(n[0] - p[0], n[1] - p[1]), d = Math.hypot((p[0] + n[0]) / 2 - rn[1], (p[1] + n[1]) / 2 - rn[2]); return L > 4 && d < best[1] ? [i, d] : best; }, [-1, 1e9]); /* the door is on the wall nearest the street */ b.p.forEach((p, i) => { const n = b.p[(i + 1) % b.p.length], dx = n[0] - p[0], dz = n[1] - p[1], L = Math.hypot(dx, dz); if (L < 5) return; let nx = dz / L, nz = -dx / L; if (inP((p[0] + n[0]) / 2 + nx * 0.4, (p[1] + n[1]) / 2 + nz * 0.4, b.p)) { nx = -nx; nz = -nz; }
      const home = b.a < 420 && b.h < 13; if (home && i === door[0]) drs.push([p[0] + dx * 0.5 + nx * 0.08, 1.05, p[1] + dz * 0.5 + nz * 0.08, Math.atan2(-dz, dx)]);
      for (let t = 2.2; t < L - 1.6; t += 3.6) for (let f = 0; f < floors; f++) if (!(home && i === door[0] && f === 0 && Math.abs(t - L / 2) < 1.9) && rng() < (home ? 0.8 : 0.4) && pts.length < 14000) pts.push([p[0] + (dx * t) / L + nx * 0.1, 1.9 + f * 3.3, p[1] + (dz * t) / L + nz * 0.1, Math.atan2(-dz, dx)]); }); });
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 1.6, 0.14), new THREE.MeshBasicMaterial({ clippingPlanes: CL }), pts.length), o = new THREE.Object3D(), c = new THREE.Color(); pts.forEach((q, i) => { o.position.set(q[0], q[1], q[2]); o.rotation.y = q[3]; o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.setRGB(1, 0.72 + rng() * 0.14, 0.36 + rng() * 0.16).multiplyScalar(1.5 + rng())); }); m.material.onBeforeCompile = (sh) => { sh.uniforms.uDay = WDAY; sh.uniforms.uWS = WSC; sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uWS;").replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed.xy *= uWS;"); sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uDay;").replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uDay.rgb, step(0., uDay.r));"); }; lid.add(m);
    const dm = new THREE.InstancedMesh(new THREE.BoxGeometry(1.15, 2.1, 0.16), new THREE.MeshStandardMaterial({ roughness: 0.6, clippingPlanes: CL }), drs.length), DC = [0x7a3b2e, 0x2f4a6b, 0x3f5f4a, 0x5a4636, 0x8a2f2f, 0xe8e4da]; drs.forEach((q, i) => { o.position.set(q[0], q[1], q[2]); o.rotation.y = q[3]; o.updateMatrix(); dm.setMatrixAt(i, o.matrix); dm.setColorAt(i, c.set(DC[i % DC.length])); }); lid.add(dm); return m; })();
  { const tr = makeTrees(CL, TT), near = (t) => Math.hypot(t[0] - H.c[0], t[1] - H.c[1]) < 80; for (const k of ["round", "tall", "fir", "bush"]) { const all = TREES.filter((t) => t[6] === k); lid.add(tr.field(k, false, all.filter((t) => !near(t))), tr.field(k, true, all.filter(near))); } }
  // every street lit, for the close: the roads again, as light, spreading out from the SEC
  const roadTex = canvasTex(2048, 2048, (g, s) => { const k = s / (2 * R), X = (x) => (x + R) * k; g.fillStyle = "#000"; g.fillRect(0, 0, s, s); g.strokeStyle = "#fff"; g.lineCap = g.lineJoin = "round"; D.r.forEach((r) => { g.lineWidth = (/motorway|trunk|primary/.test(r.k) ? 7 : 4.5) * k; g.beginPath(); r.p.forEach((p, i) => g[i ? "lineTo" : "moveTo"](X(p[0]), X(p[1]))); g.stroke(); }); }, false);
  const glowU = { map: { value: roadTex }, uK: { value: 1 }, uW: { value: 0 }, uC: { value: new THREE.Vector2(0.5 + cx / (2 * R), 0.5 - cz / (2 * R)) } };
  const streets = new THREE.Mesh(new THREE.CircleGeometry(R, 96), new THREE.ShaderMaterial({ uniforms: glowU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: "uniform sampler2D map; uniform float uW, uK; uniform vec2 uC; varying vec2 vUv; void main(){ float a = texture2D(map,vUv).r; float d = distance(vUv,uC)*2.; float on = smoothstep(uW, uW-.07, d); float front = exp(-pow((d-uW)/.04,2.)); gl_FragColor = vec4(vec3(1.,.52,.16)*(.17+front*.4)*uK, a*on); }" }));
  streets.rotation.x = -Math.PI / 2; streets.position.y = 0.35; streets.visible = false; root.add(streets); /* on the root, so the streets can glow while the lid itself is hidden in the opening drawing */

  /* ---- under the lid: the pipes ---- */
  const T = { value: 0 }, LEADU = { value: 0 }, WAKE = { value: 0 }, C0 = { value: new THREE.Vector2(cx, cz) }, YP = -26;
  const bed = new THREE.Mesh(new THREE.CircleGeometry(R, 120), new THREE.MeshStandardMaterial({ color: 0x0b1018, roughness: 0.75, metalness: 0.1 })); bed.rotation.x = -Math.PI / 2; bed.position.y = -34; net.add(bed);
  function flowMat(col, glowC, speed) { const m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.25, metalness: 0.5 });
    m.onBeforeCompile = (s) => { s.uniforms.uT = T; s.uniforms.uL = LEADU; s.uniforms.uW = WAKE; s.uniforms.uC = C0; s.uniforms.uG = { value: new THREE.Color(glowC) };
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aD; varying float vD; varying float vR; uniform vec2 uC;").replace("#include <begin_vertex>", `#include <begin_vertex>\nvD = aD.x + (position.y + .5) * aD.y; vR = distance((modelMatrix * instanceMatrix * vec4(position,1.)).xz, uC) / ${R.toFixed(1)};`);
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uT,uW,uL; uniform vec3 uG; varying float vD; varying float vR;").replace("#include <emissivemap_fragment>", `float f = fract(vD / 90. - uT * ${speed.toFixed(2)}); float on = smoothstep(uW, uW - .05, vR); float front = exp(-pow((vR - uW) / .03, 2.)); diffuseColor.rgb *= (.25 + .75 * on) * (1. - .45 * uL); totalEmissiveRadiance += uG * (mix(.16 + 1.9 * pow(f, 14.), .07, uL) * on + front * 2.6 * (1. - uL));`); }; return m; }
  function pipes(list, r, material, y) { const g = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true), m = new THREE.InstancedMesh(g, material, list.length), a = new Float32Array(list.length * 2), o = new THREE.Object3D();
    list.forEach((s, i) => { const A = V(s[0], s[4] ?? y, s[1]), B = V(s[2], s[5] ?? y, s[3]), d = B.clone().sub(A), L = d.length(); o.position.copy(A).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(UP, d.normalize()); o.scale.set(r, L + r * 0.6, r); o.updateMatrix(); m.setMatrixAt(i, o.matrix); a.set([s[6] ?? 0, L], i * 2); });
    g.setAttribute("aD", new THREE.InstancedBufferAttribute(a, 2)); m.frustumCulled = false; return m; }
  net.add(pipes(segs, 1.6, flowMat(0x2b6cb0, 0x2f9bff, 0.45), YP));
  { const g = new THREE.SphereGeometry(1.85, 10, 8), j = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x274a6e, roughness: 0.3, metalness: 0.6 }), segs.length), o = new THREE.Object3D(); segs.forEach((s, i) => { o.position.set(s[0], YP, s[1]); o.updateMatrix(); j.setMatrixAt(i, o.matrix); }); net.add(j); }
  const sv = []; D.b.forEach((b) => { const c = mid(b.p), n = near(c); if (n[0] < 60) { sv.push([n[1], n[2], c[0], c[1], YP, YP, rng() * 90]); sv.push([c[0], c[1], c[0], c[1] + 0.01, YP, YP + 9, 0]); } });
  net.add(pipes(sv, 0.45, flowMat(0x6b7f96, 0x3a78b5, 0.3), YP));
  const hot = new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff2a1c, emissiveIntensity: 0 }), LG = new THREE.Group(); net.add(LG);
  const beamM = new THREE.MeshBasicMaterial({ color: 0xff4a3d, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  const beams = lead.map((l) => { const m = [lerp(l.n[0], l.c[0], 0.45), lerp(l.n[1], l.c[1], 0.45)], A = V(m[0], YP, m[1]), B = V(l.c[0], YP, l.c[1]), k = rod(A, B, 3.2, hot, 14); const up = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 1, 10, 1, true), beamM); up.position.set(l.c[0], YP, l.c[1]);
    const halo = new THREE.Mesh(new THREE.CircleGeometry(26, 40), new THREE.MeshBasicMaterial({ map: dotTex, color: 0xff3b30, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false })); halo.rotation.x = -Math.PI / 2; halo.position.set(l.c[0], -33.6, l.c[1]); LG.add(k, up, halo); return { up, halo }; });
  const LM = lead.reduce((s, l) => s.add(V(l.c[0] / lead.length, 0, l.c[1] / lead.length)), V());
  // light spilling out of the gap as the lid lets go
  const spill = new THREE.Mesh(new THREE.CylinderGeometry(R - 4, R - 4, 1, 120, 1, true), new THREE.MeshBasicMaterial({ map: canvasTex(8, 128, (g) => { const l = g.createLinearGradient(0, 0, 0, 128); l.addColorStop(0, "rgba(255,255,255,0)"); l.addColorStop(0.5, "#fff"); l.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = l; g.fillRect(0, 0, 8, 128); }, false), color: 0x7fc4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  net.add(spill);
  const underLight = new THREE.PointLight(0x4aa8ff, 0, 1400, 1.2); underLight.position.set(cx, -8, cz); root.add(underLight); // lights live on the root and are dimmed, never hidden: hiding one makes every material rebuild its shader
  // soil that lets go of the underside as it rises
  const CN = 700, crumbG = new THREE.IcosahedronGeometry(1, 0), crumbs = new THREE.InstancedMesh(crumbG, new THREE.MeshStandardMaterial({ color: 0x6b553f, roughness: 1 }), CN); crumbs.frustumCulled = false; root.add(crumbs);
  const cr = Array.from({ length: CN }, () => { const edge = rng() < 0.6, a = rng() * Math.PI * 2, r = edge ? R - 14 - rng() * 30 : Math.sqrt(rng()) * (R - 20); return { x: Math.cos(a) * r, z: Math.sin(a) * r, s: 1.2 + rng() * rng() * 5, at: rng(), y: 0, v: 0, on: 0, rx: rng() * 6, ry: rng() * 6 }; });
  const co = new THREE.Object3D(); let lastLift = 0;
  function crumbStep(S, dt) { const ly = lid.position.y, vy = (S.lift - lastLift) * 215 / Math.max(dt, 1e-3), rising = S.lift > lastLift + 1e-5; lastLift = S.lift;
    for (let i = 0; i < CN; i++) { const c = cr[i]; if (S.lift < 0.004) c.on = 0;
      if (c.on === 0 && rising && S.lift > 0.004 + c.at * 0.85) { c.on = 1; c.y = ly - 16; c.v = Math.min(vy, 30) * 0.5; }
      if (c.on === 1) { c.v -= 150 * dt; c.y += c.v * dt; c.rx += dt * 3; if (c.y < -33) { c.on = 2; c.y = -33.4; } }
      co.position.set(c.x, c.on ? c.y : -9999, c.z); co.rotation.set(c.rx, c.ry, 0); co.scale.setScalar(c.on === 2 ? c.s * 0.6 : c.s); co.updateMatrix(); crumbs.setMatrixAt(i, co.matrix); }
    crumbs.instanceMatrix.needsUpdate = true; }

  /* ---- one real home, cut open ---- */
  const hA = V(H.n[0], 0, H.n[1]), hB = V(H.c[0], 0, H.c[1]), hd = hB.clone().sub(hA).normalize(), hL = hA.distanceTo(hB), zN = V().crossVectors(hd, UP); // zN points at the viewer
  const frame = new THREE.Matrix4().makeBasis(hd, UP, zN), hp = (x, y, z) => hA.clone().addScaledVector(hd, x).add(V(0, y, 0)).addScaledVector(zN, z);
  const hc = new THREE.Group(), above = new THREE.Group(); [hc, above].forEach((g) => { g.position.copy(hA); g.quaternion.setFromRotationMatrix(frame); }); root.add(hc); lid.add(above);
  const hm = hL * 0.46, PY = -2.1, W = 5.5, HW = 6.1, HR = 8.9, DP = 4.6, TK = 0.34, SX = hL - 3.2; // SX: where the sink is
  {
    const clip = (m) => { m = m.clone(); m.clippingPlanes = CL; return m; };
    const wallM = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.8 }), cutM = new THREE.MeshStandardMaterial({ color: 0x39424e, roughness: 0.9 }), inM = new THREE.MeshStandardMaterial({ color: 0xe9e3d6, roughness: 0.9, side: THREE.DoubleSide }), roofM = new THREE.MeshStandardMaterial({ color: 0xb98f78, roughness: 0.85 }), woodM = new THREE.MeshStandardMaterial({ color: 0xcfae82, roughness: 0.7 }), softM = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.8 }), paneM = new THREE.MeshStandardMaterial({ color: 0xa9d4ee, emissive: 0x9ccbe8, emissiveIntensity: 0.55, roughness: 0.2 }), concM = new THREE.MeshStandardMaterial({ color: 0xb4b0a6, roughness: 0.95 }), concIn = new THREE.MeshStandardMaterial({ color: 0x8f8b82, roughness: 1, side: THREE.DoubleSide });
    const pent = (w, hw, hr, y0) => [[-w, y0], [w, y0], [w, hw], [0, hr], [-w, hw]].map((p) => new THREE.Vector2(p[0], p[1]));
    const shell = () => { const s = new THREE.Shape(pent(W, HW, HR, 0)); s.holes.push(new THREE.Path(pent(W - TK, HW - TK * 0.4, HR - TK * 1.25, TK).reverse())); return new THREE.ExtrudeGeometry(s, { depth: DP, bevelEnabled: false }); };
    const house = new THREE.Group(); house.position.x = hL; above.add(house);
    const add = (m, sh = true) => { m.castShadow = sh; m.receiveShadow = true; house.add(m); return m; };
    const back = add(new THREE.Mesh(shell(), [cutM, wallM])); back.position.z = -DP;
    add(new THREE.Mesh(shell(), [clip(wallM), clip(wallM)])); // the front half goes when the cut arrives
    const face = new THREE.ShapeGeometry(new THREE.Shape(pent(W - 0.02, HW, HR - 0.02, 0)));
    const bw = add(new THREE.Mesh(face, inM)); bw.position.z = -DP + 0.02; const fw = add(new THREE.Mesh(face, clip(wallM))); fw.position.z = DP - 0.02; fw.material.side = THREE.DoubleSide;
    const sl = Math.hypot(W + 0.7, HR - HW + 0.4), ang = Math.atan2(HR - HW, W);
    [-1, 1].forEach((s) => { [[-DP - 0.4, 0, roofM], [0, DP + 0.4, clip(roofM)]].forEach(([z0, z1, m]) => { const r = add(box(sl, 0.26, z1 - z0, m, (s * (W + 0.5)) / 2 - s * 0.1, (HW + HR) / 2 + 0.12, (z0 + z1) / 2)); r.rotation.z = -s * ang; }); });
    add(box(2 * (W - TK), 0.24, DP, woodM, 0, 3.3, -DP / 2));
    const F0 = TK, F1 = 3.42; // floor heights
    [[2.4, F0 + 1.6, 1.5, 1.4], [-2.6, F1 + 1.3, 1.3, 1.3], [2.6, F1 + 1.3, 1.3, 1.3]].forEach(([x, y, w, h]) => { add(box(w + 0.22, h + 0.22, 0.06, softM, x, y, -DP + 0.05), false); add(box(w, h, 0.08, paneM, x, y, -DP + 0.07), false); });
    [[-2.6, 1.7, 1.2, 1.3], [2.6, 5.0, 1.3, 1.3], [-2.6, 5.0, 1.3, 1.3]].forEach(([x, y, w, h]) => add(box(w, h, 0.1, clip(paneM), x, y, DP + 0.02), false)); add(box(1.3, 2.3, 0.1, clip(roofM), 1.6, TK + 1.15, DP + 0.02), false);
    // kitchen: an open counter, so the red pipe can be seen reaching the sink
    const kx = SX - hL; add(box(3.4, 0.12, 1.2, softM, kx + 0.2, F0 + 1.02, -0.72)); [[-1.4, -0.2], [1.4, -0.2], [-1.4, -1.2], [1.4, -1.2]].forEach(([dx, z]) => add(box(0.1, 1.0, 0.1, softM, kx + 0.2 + dx, F0 + 0.5, z)));
    add(box(1.15, 0.34, 0.86, mat.white, kx, F0 + 0.9, -0.66));
    const tapC = new THREE.QuadraticBezierCurve3(V(kx, F0 + 1.08, -1.05), V(kx, F0 + 2.0, -1.05), V(kx, F0 + 1.55, -0.6)); add(new THREE.Mesh(new THREE.TubeGeometry(tapC, 24, 0.1, 14), mat.brass)); add(box(0.34, 0.1, 0.1, mat.brass, kx, F0 + 1.36, -1.05));
    const streamM = new THREE.MeshStandardMaterial({ color: 0x4aa8ff, emissive: 0x2f9bff, emissiveIntensity: 0.9, roughness: 0.1, transparent: true, opacity: 0.92 });
    const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.045, 1, 12), streamM); stream.position.set(kx, F0 + 1.28, -0.6); house.add(stream); house.userData.stream = stream;
    [[0, -0.33, 0.9, 0.05], [0, 0.33, 0.9, 0.05], [-0.45, 0, 0.05, 0.71], [0.45, 0, 0.05, 0.71]].forEach(([dx, dz, w, d]) => add(box(w, 0.07, d, mat.steel, kx + dx, F0 + 1.1, -0.66 + dz), false));
    const basin = box(0.85, 0.02, 0.61, new THREE.MeshStandardMaterial({ color: 0x7fc4f2, emissive: 0x2f9bff, emissiveIntensity: 0.25, roughness: 0.05, transparent: true, opacity: 0.8 }), kx, F0 + 1.085, -0.66); house.add(basin); house.userData.basin = basin; house.userData.tapY = F0 + 1.55;
    const splash = Array.from({ length: 12 }, (_, i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.026 + (i % 3) * 0.01, 8, 6), streamM); m.userData = { a: i * 2.4, v: 0.5 + (i % 4) * 0.16, ph: i / 12 }; house.add(m); return m; }); house.userData.splash = splash; house.userData.kx = kx; house.userData.sinkY = F0 + 1.08;
    add(box(1.0, 2.0, 0.9, softM, kx + 2.9, F0 + 1.0, -DP + 0.8)); // fridge
    add(box(1.9, 0.1, 1.1, woodM, 3.0, F0 + 0.85, -2.2)); [[-0.8, -0.4], [0.8, -0.4], [-0.8, 0.4], [0.8, 0.4]].forEach(([dx, dz]) => add(box(0.09, 0.85, 0.09, woodM, 3.0 + dx, F0 + 0.42, -2.2 + dz))); [1.9, 4.1].forEach((x) => { add(box(0.5, 0.5, 0.5, softM, x, F0 + 0.25, -2.2)); });
    add(box(2.3, 0.5, 1.7, softM, -3.2, F1 + 0.25, -3.5)); add(box(0.7, 0.2, 1.3, mat.white, -4.0, F1 + 0.6, -3.5)); add(box(1.3, 2.0, 0.7, woodM, 3.9, F1 + 1.0, -DP + 0.7));
    add(rod(V(1.2, F1, -3.9), V(1.2, F1 + 1.5, -3.9), 0.04, mat.dark, 6)); const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), new THREE.MeshStandardMaterial({ color: 0xfff0d0, emissive: 0xffd9a0, emissiveIntensity: 1.6 })); bulb.position.set(1.2, F1 + 1.6, -3.9); house.add(bulb);
    const l1 = new THREE.PointLight(0xffe2bd, 26, 16, 1.6); l1.position.set(-0.5, F0 + 2.2, -1.6); const l2 = new THREE.PointLight(0xffe2bd, 18, 14, 1.6); l2.position.set(0.5, F1 + 1.8, -1.8); house.add(l1, l2); house.userData.lights = [l1, l2];
    above.userData.house = house;
    // below ground: the soil face with a basement let into it
    const bx0 = hL - W, bx1 = hL + W, BD = -3.1, sx0 = -70, sx1 = 110, sy0 = -42;
    const ss = new THREE.Shape([[sx0, 0], [sx1, 0], [sx1, sy0], [sx0, sy0]].map((p) => new THREE.Vector2(...p))); ss.holes.push(new THREE.Path([[bx0, 0], [bx0, BD], [bx1, BD], [bx1, 0]].map((p) => new THREE.Vector2(...p))));
    const sg = new THREE.ShapeGeometry(ss), uv = sg.attributes.uv, sp = sg.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, (sp.getX(i) - sx0) / (sx1 - sx0), 1 - sp.getY(i) / sy0);
    const soilT = canvasTex(2048, 512, (g) => { const gr = g.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, "#5d4a36"); gr.addColorStop(0.07, "#5d4a36"); gr.addColorStop(0.08, "#8a7254"); gr.addColorStop(0.45, "#7a6448"); gr.addColorStop(0.46, "#6a563f"); gr.addColorStop(1, "#3a2e24"); g.fillStyle = gr; g.fillRect(0, 0, 2048, 512);
      for (let i = 0; i < 420; i++) { const y = 46 + rng() * 460; g.fillStyle = `rgba(${rng() < 0.6 ? "236,222,196" : "40,30,22"},${0.1 + rng() * 0.16})`; g.beginPath(); g.ellipse(rng() * 2048, y, 2 + rng() * 5, 1.5 + rng() * 3, rng() * 3, 0, 7); g.fill(); } });
    const soil = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ map: soilT, roughness: 1 })); soil.position.z = -0.02; hc.add(soil);
    const bs = new THREE.Shape([[bx0, 0.02], [bx1, 0.02], [bx1, BD], [bx0, BD]].map((p) => new THREE.Vector2(...p))); bs.holes.push(new THREE.Path([[bx0 + 0.4, -0.3], [bx0 + 0.4, BD + 0.4], [bx1 - 0.4, BD + 0.4], [bx1 - 0.4, -0.3]].map((p) => new THREE.Vector2(...p))));
    const bm = new THREE.Mesh(new THREE.ExtrudeGeometry(bs, { depth: DP, bevelEnabled: false }), [cutM, concM]); bm.position.z = -DP; hc.add(bm);
    const bb = new THREE.Mesh(new THREE.PlaneGeometry(2 * W, -BD), concIn); bb.position.set(hL, BD / 2, -DP + 0.02); hc.add(bb);
    const boiler = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.7, 24), mat.white); boiler.position.set(hL + 2.6, BD + 0.4 + 0.85, -2.6); hc.add(boiler);
    const bl = new THREE.PointLight(0xffe2bd, 0, 10, 1.6); bl.position.copy(hp(hL + 0.5, -1.0, -1.4)); root.add(bl); hc.userData.bl = bl;
    const pit = new THREE.Mesh(new THREE.PlaneGeometry(700, 320), new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 1 })); pit.rotation.x = -Math.PI / 2; pit.position.set(20, sy0 + 0.5, 158); hc.add(pit);
  }
  const leadM = new THREE.MeshStandardMaterial({ color: 0x8c2a24, emissive: 0xff2a1c, emissiveIntensity: 1.2, roughness: 0.5, metalness: 0.3 }), PZ = 0.56, PR = 0.36;
  // the way in: s is the distance along the centre line, from the lid (0) down the shaft, round the bend and along the lead pipe. Local to the house frame.
  const HY = 0.3, HR0 = 0.5, BORE0 = 0.42, BORE1 = 0.325, BR = 0.6, LS = HY - (PY + BR), LB = (Math.PI / 2) * BR, SEND = LS + LB + (SX - 0.45 - hm - BR), BU = { uL: { value: V() }, uR: { value: BORE1 }, uDay: { value: 1 }, uT: { value: 0 } };
  const pathL = (s, p, t) => { if (s < LS) { p.set(hm, HY - s, PZ); t?.set(0, -1, 0); } else if (s < LS + LB) { const a = (s - LS) / BR; p.set(hm + BR - BR * Math.cos(a), PY + BR - BR * Math.sin(a), PZ); t?.set(Math.sin(a), -Math.cos(a), 0); } else { p.set(hm + BR + (s - LS - LB), PY, PZ); t?.set(1, 0, 0); } return p; };
  const boreR = (s) => lerp(BORE0, BORE1, smoothstep(s, LS * 0.35, LS + LB * 0.5));
  { const P = (x, y, z = PZ) => V(x, y, z);
    const open = (a, b, r, m, n = 28) => { const d = b.clone().sub(a), o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), n, 1, true), m); o.position.copy(a).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(UP, d.normalize()); return o; }; /* no end caps: the bore runs through these */
    hc.add(open(P(0, PY), P(hm - 0.66, PY), PR, mat.copper)); hc.add(open(P(hm + BR, PY), P(SX, PY), PR, leadM)); /* both stop inside the valve body, clear of the bend */ hc.add(rod(P(SX, PY), P(SX, 0.2), PR * 0.8, leadM, 24)); const riser = rod(P(SX, 0.2), P(SX, 1.0), PR * 0.8, leadM, 24); hc.add(riser); hc.userData.riser = riser;
    const el = new THREE.Mesh(new THREE.SphereGeometry(PR * 1.05, 20, 16), leadM); el.position.copy(P(SX, PY)); hc.add(el);
    const main = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 6, 40), mat.iron); main.rotation.x = Math.PI / 2; main.position.set(0, PY, -1); hc.add(main);
    const rg = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.22, 12, 40), new THREE.MeshStandardMaterial({ color: 0xbfd6ea, metalness: 0.8, roughness: 0.3 })); rg.position.set(0, PY, 2); hc.add(rg);
    const wat = new THREE.Mesh(new THREE.CircleGeometry(1.35, 40), new THREE.MeshBasicMaterial({ color: 0x1c5c96 })); wat.position.set(0, PY, 2.01); hc.add(wat);
    const j = new THREE.Mesh(new THREE.SphereGeometry(0.74, 32, 20, 0, Math.PI * 2, 0.74, Math.PI - 0.74), mat.iron); /* open at the top, where the shaft comes in */ j.position.copy(P(hm, PY)); hc.add(j); 
    // the curb stop: an iron box up to the street with a round lid. Iris goes in here, so the inside is real: a shaft, a bend, and the bore of the owner's pipe.
    const tubeM = new THREE.MeshStandardMaterial({ color: 0x24507f, metalness: 0.6, roughness: 0.38 }); hc.add(open(P(hm, PY + 0.3), P(hm, HY - 0.06), HR0, tubeM)); hc.userData.joint = j;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(HR0 + 0.14, HR0 + 0.14, 0.1, 72, 1, true), tubeM); collar.position.copy(P(hm, HY - 0.05)); const lip = new THREE.Mesh(new THREE.TorusGeometry(BORE0 + 0.035, 0.05, 12, 72), new THREE.MeshStandardMaterial({ color: 0x9fb4c8, metalness: 0.85, roughness: 0.3 })); lip.rotation.x = Math.PI / 2; lip.position.copy(P(hm, HY)); hc.add(lip); /* a worn steel lip round the mouth */ const rimTop = new THREE.Mesh(new THREE.RingGeometry(BORE0, HR0 + 0.14, 72), tubeM); rimTop.rotation.x = -Math.PI / 2; rimTop.position.copy(P(hm, HY)); hc.add(collar, rimTop);
    const hinge = new THREE.Group(); hinge.position.copy(P(hm, HY + 0.01, PZ - HR0 - 0.1)); const lidG = new THREE.Group(); lidG.position.set(0, 0, HR0 + 0.1); hinge.add(lidG); hc.add(hinge); hc.userData.hinge = hinge; hc.userData.lidG = lidG;
    { const lm = new THREE.MeshStandardMaterial({ color: 0x2c5f95, metalness: 0.65, roughness: 0.35 }); const disc = new THREE.Mesh(new THREE.CylinderGeometry(HR0 + 0.1, HR0 + 0.12, 0.09, 32), lm); disc.position.y = 0.045; lidG.add(disc);
      const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.1, 5), mat.brass); nut.position.y = 0.13; lidG.add(nut); const rimR = new THREE.Mesh(new THREE.TorusGeometry(HR0 - 0.02, 0.035, 8, 32), lm); rimR.rotation.x = Math.PI / 2; rimR.position.y = 0.09; lidG.add(rimR);
      for (let i = 0; i < 2; i++) { const b = box(0.2, 0.05, 0.085, mat.brass, (i ? 1 : -1) * 0.3, 0.11, 0); lidG.add(b); } for (let i = 0; i < 2; i++) lidG.add(box(0.05, 0.03, 0.3, mat.dark, 0, 0.1, (i ? 1 : -1) * 0.3));
      hinge.add(box(0.26, 0.09, 0.12, tubeM, 0, 0.03, -0.02)); }
    // the inside, seen only from inside: dark iron, lit by daylight at the mouth and by Iris further down
    const pos = [], uv = [], idx = [], RADN = 56, ds = 0.05, NSEG = Math.round(SEND / ds), q = V(), tg = V(), nb = V(), ZL = V(0, 0, 1);
    for (let i = 0; i <= NSEG; i++) { const s = (i / NSEG) * SEND; pathL(s, q, tg); nb.crossVectors(tg, ZL); const r = boreR(s); for (let a = 0; a <= RADN; a++) { const th = (a / RADN) * Math.PI * 2, c = Math.cos(th) * r, sn = Math.sin(th) * r; pos.push(q.x + nb.x * sn, q.y + nb.y * sn, q.z + c); uv.push(a / RADN, s); } }
    for (let i = 0; i < NSEG; i++) for (let a = 0; a < RADN; a++) { const k = i * (RADN + 1) + a; idx.push(k, k + 1, k + RADN + 1, k + 1, k + RADN + 2, k + RADN + 1); }
    const bg = new THREE.BufferGeometry(); bg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); bg.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); bg.setIndex(idx);
    const bore = new THREE.Mesh(bg, new THREE.ShaderMaterial({ uniforms: BU, side: THREE.BackSide,
      vertexShader: "varying vec3 vW; varying vec2 vUv; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: `uniform vec3 uL; uniform float uR, uDay, uT; varying vec3 vW; varying vec2 vUv; void main(){ float d = distance(vW, cameraPosition) / uR, dl = distance(vW, uL) / uR; float s = vUv.y / uR;
        float m = .72 + .28 * sin(s * 2.6 + sin(vUv.x * 12.566) * .9 + sin(vUv.x * 31.4 + s) * .35); float j = smoothstep(.93, 1., sin(s * .9)); 
        float k = .8 + .2 * sin(vUv.x * 6.2832 * 5. + sin(s * .7) * 2.) * sin(vUv.x * 6.2832 * 2. + 1.); vec3 c = (vec3(.043, .054, .074) * (1.15 + 1.2 / (1. + dl * dl * .02)) + vec3(.012, .022, .04) * smoothstep(4., 0., d)) * (1. - uT * .2 * (.5 + .5 * sin(s * 23. + sin(vUv.x * 25.13) * .8))) * mix(m, .86, smoothstep(2., 9., d)) * k * (1. - .3 * j);
        c += vec3(.3, .35, .4) * uDay * exp(-vUv.y / .4) * (.4 + .6 * m) * (.6 + .4 * sin(vUv.x * 6.2832 + 1.));
        c = mix(c, vec3(.0016, .0022, .0038), clamp((d - 5.5) / 13.5, 0., 1.)); gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` })); bore.frustumCulled = false; hc.add(bore); const endCap = new THREE.Mesh(new THREE.CircleGeometry(0.34, 20), new THREE.MeshBasicMaterial({ color: 0x010203 })); endCap.rotation.y = -Math.PI / 2; endCap.position.copy(P(hm + BR + SEND - LS - LB - 0.01, PY)); hc.add(endCap);
  }

  const A = { R, cx, cz, sh, lead, LM, hL, hm, PY, SX, hp, lid, root, cut, secTop: V(cx + 6, sec.top + 8, cz - 14), sec };
  const sinkP = (dx, y, z) => hp(SX + dx, y, z);

  /* ---- the booth: the SEC as a line drawing, the arc to the lead pipe, and what the free camera needs to know ---- */
  // Every hard edge of the SEC model, as thin rods. They are drawn in order, a few pens at once, from the ground up.
  const INK = { uInk: { value: 0 }, uA: { value: 0 }, uR: { value: 1 }, uHot: { value: 0 }, uDet: { value: 1 } }; let inkMesh;
  // The drawing has three passes, like a hand that knows the building: the mass, the terraces stepping down to the lawn, then the detail
  // pouring in (the lattice screens window by window, the glass bays, the plant rooms, the trees). Every line sits on the model, so the fill lines up.
  { const SEG = [], seen = new Set(), add = (a, b, t0, t1, w, k) => SEG.push({ a, b, t0, t1, w, k, n: NRM }); let NRM = null; sec.group.updateMatrixWorld(true);
    const P3 = (u, v, y) => { const w = sec.toW([u, v]); return [w[0], y, w[1]]; }, { VOL, Y1, Y2, YT, F } = sec, FLOOR = 3.9, PANEL = 2.6, T1 = 6, T2 = 13, GAP = 5, BIG = 400;
    // pass 1 and 2: every hard edge of the model. Planted terraces are held back for the second pass.
    const mass = [], terr = [];
    sec.group.traverse((m) => { if (!m.isMesh) return; const green = [].concat(m.material).some((x) => x.color && (x.color.getHex() === 0x6f9a52 || x.color.getHex() === 0x4f7d3f)), e = new THREE.EdgesGeometry(m.geometry, 28).attributes.position;
      for (let i = 0; i < e.count; i += 2) { const a = [e.getX(i), e.getY(i), e.getZ(i)], b = [e.getX(i + 1), e.getY(i + 1), e.getZ(i + 1)]; if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.6) continue; const k = [a, b].map((p) => p.map((v) => v.toFixed(1)).join()).sort().join("|"); if (seen.has(k)) continue; seen.add(k); (green ? terr : mass).push(a[1] > b[1] + 0.01 ? [b, a] : [a, b]); } });
    const key = (q) => { const u = sec.toUV([(q[0][0] + q[1][0]) / 2, (q[0][2] + q[1][2]) / 2]); return Math.round(Math.min(q[0][1], q[1][1]) / 2.2) * 1e4 + (q[1][1] - q[0][1] > 1 ? 5000 : 0) + u[0] + u[1] * 0.01; }; mass.sort((p, q) => key(p) - key(q));
    { const PENS = 5, M = Math.ceil(mass.length / PENS); mass.forEach((q, i) => { const t = ((i % M) / M) * 0.26; add(q[0], q[1], t, t + 0.26 / M, 0.2, 0); }); }
    terr.sort((p, q) => sec.toUV([p[0][0], p[0][2]])[0] - sec.toUV([q[0][0], q[0][2]])[0]); terr.forEach((q, i) => { const t = 0.25 + (i / terr.length) * 0.13; add(q[0], q[1], t, t + 0.012, 0.17, 0); });
    // the pale stair bands that zig-zag from the upper terrace down to the lawn
    VOL.forEach((v, i) => { const ua = v.u0 + GAP + 6 + i * 3, ub = ua + 15, t = 0.3 + i * 0.03; for (const o of [0, 1.6]) { add(P3(ua + o, v.vs - T2 + 0.6, Y2 + 0.1), P3(ub + o, v.vs - T1 - 0.3, Y1 + 0.6), t, t + 0.035, 0.2, 0); add(P3(ub + o, v.vs - T1 + 0.5, Y1 + 0.1), P3(ua + o, v.vs - 0.2, 0.6), t + 0.035, t + 0.07, 0.2, 0); add(P3(ua + o, v.vs - 0.2, 0.6), P3(ua + o + 9, v.vs + 7, 0.15), t + 0.07, t + 0.09, 0.2, 0); } });
    // pass 3: the steel screens, one window at a time, sweeping along each lab block
    const along = (poly, each, skip) => { let ar = 0; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; ar += p[0] * q[1] - q[0] * p[1]; }); const sg = ar > 0 ? 1 : -1;
      poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 0.5 || (skip && skip(p, q))) return; const o0 = sec.toW([0, 0]), o1 = sec.toW([((q[1] - p[1]) / L) * sg, (-(q[0] - p[0]) / L) * sg]); NRM = [o1[0] - o0[0], 0, o1[1] - o0[1]]; each(p, q, L, (f) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]); }); NRM = null; };
    VOL.forEach((v, vi) => { const yb = Y2 + 0.9, span = v.u1 - v.u0;
      along(v.core, (p, q, L, at) => { const n = Math.max(1, Math.round(L / PANEL));
        for (let j = 0; j < 4; j++) { const y = yb + j * FLOOR, m = at(0.5), tl = 0.4 + vi * 0.02 + j * 0.012; if (j) add(P3(...p, y), P3(...q, y), tl, tl + 0.05, 0.1, 1);
          for (let i = 0; i < n; i++) { const kind = (i + j * 3) % 4, tall = kind === 1 ? 0.46 : kind === 3 ? 0.3 : 0.38, ox = kind === 2 ? 0.1 : 0.15, a = at((i + ox) / n), b = at((i + 1 - ox) / n), y1 = y + FLOOR * (1 - 0.24 - (kind === 3 ? 0.07 : 0)), y0 = y1 - FLOOR * tall;
            const sw = ((a[0] + b[0]) / 2 - v.u0) / span, t = 0.44 + vi * 0.025 + clamp(sw, 0, 1) * 0.3 + (3 - j) * 0.022 + ((i * 7 + j * 3) % 5) * 0.003, d = 0.006;
            add(P3(...a, y0), P3(...b, y0), t, t + d, 0.085, 1); add(P3(...b, y0), P3(...b, y1), t + d, t + 2 * d, 0.085, 1); add(P3(...b, y1), P3(...a, y1), t + 2 * d, t + 3 * d, 0.085, 1); add(P3(...a, y1), P3(...a, y0), t + 3 * d, t + 4 * d, 0.085, 1); } } }); });
    // the glass base: a mullion every other bay on both levels, in one sweep from west to east
    const mull = (poly, y0, y1, step, T0, T1s, skip) => along(poly, (p, q, L, at) => { const n = Math.floor(L / step); for (let i = 1; i <= n; i++) { const a = at(i / (n + 1)), t = T0 + clamp(a[0] / 150, 0, 1) * (T1s - T0); add(P3(...a, y0), P3(...a, y1), t, t + 0.012, 0.075, 1); } }, skip);
    mull(F, 0.2, Y1, 3, 0.6, 0.84);
    VOL.forEach((v) => mull(sec.clip(F, v.a, v.b, -BIG, v.vs - T1), Y1, Y2, 3, 0.64, 0.88, (p, q) => Math.abs(p[0] - q[0]) < 0.01 && (Math.abs(p[0] - v.a) < 0.01 || Math.abs(p[0] - v.b) < 0.01)));
    // the glazed gaps between the blocks, and the louvres of the plant rooms on the roofs
    [[VOL[0].u1 - GAP, VOL[1].u0 + GAP, 40], [VOL[1].u1 - GAP, VOL[2].u0 + GAP, 36]].forEach(([a, b, vs], gi) => { const poly = sec.clip(F, a - 0.2, b + 0.2, 2.2, vs - T2 - 3), top = YT - 3.2; mull(poly, Y2, top, 1.5, 0.78 + gi * 0.03, 0.82 + gi * 0.03);
      for (let k = 1; k < 4; k++) along(poly, (p, q) => { const y = Y2 + ((top - Y2) * k) / 4, t = 0.8 + gi * 0.03 + k * 0.01; add(P3(...p, y), P3(...q, y), t, t + 0.03, 0.075, 1); }); });
    VOL.forEach((v, vi) => { const poly = sec.clip(F, v.u0 + GAP + 7, v.u1 - GAP - 7, 7, v.vs - T2 - 9); for (let k = 1; k < 5; k++) along(poly, (p, q) => { const y = YT + k * 0.88, t = 0.84 + vi * 0.02 + k * 0.008; add(P3(...p, y), P3(...q, y), t, t + 0.03, 0.07, 1); }); });
    // the trees round it, nearest first: a trunk and the outline of the crown, seen from both sides
    { const near = TREES.map((t) => [t, Math.hypot(t[0] - cx, t[1] - cz)]).filter((q) => q[1] < 150 && q[0][6] !== "bush").sort((p, q) => p[1] - q[1]).slice(0, 110);
      near.forEach(([t, d], n) => { const s = t[2] * (t[5] ? 1 : 0.58), y0 = t[5] || 0, x = t[0], z = t[1], T = 0.86 + (n / near.length) * 0.12, fir = t[6] === "fir", tall = t[6] === "tall", cy = y0 + (tall ? 6.3 : 6.0) * s, rx = (tall ? 2.0 : 3.4) * s, ry = (tall ? 3.9 : 3.0) * s, top = y0 + (fir ? 2 : tall ? 2.6 : 3.2) * s;
        add([x, y0, z], [x, top, z], T, T + 0.01, 0.07, 1);
        for (const [ax, az] of [[Math.cos(t[3]), Math.sin(t[3])], [-Math.sin(t[3]), Math.cos(t[3])]]) { if (fir) { const h = y0 + 11 * s, r = 2.6 * s; add([x - ax * r, top, z - az * r], [x, h, z], T + 0.01, T + 0.016, 0.07, 1); add([x, h, z], [x + ax * r, top, z + az * r], T + 0.016, T + 0.022, 0.07, 1); add([x + ax * r, top, z + az * r], [x - ax * r, top, z - az * r], T + 0.022, T + 0.026, 0.07, 1); continue; }
          const N = 10; for (let k = 0; k < N; k++) { const a0 = (k / N) * 6.283, a1 = ((k + 1) / N) * 6.283; add([x + ax * Math.cos(a0) * rx, cy + Math.sin(a0) * ry, z + az * Math.cos(a0) * rx], [x + ax * Math.cos(a1) * rx, cy + Math.sin(a1) * ry, z + az * Math.cos(a1) * rx], T + 0.01 + k * 0.0016, T + 0.01 + (k + 1) * 0.0016, 0.07, 1); } } }); }
    const n = SEG.length, g = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true), aT = new Float32Array(n * 3), aN = new Float32Array(n * 3), o = new THREE.Object3D(), d = V();
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.86, 0.93, 1), transparent: true, fog: false, toneMapped: false });
    m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, INK);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aT, aN; varying float vT, vK; uniform float uR, uDet;").replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed.xz *= aT.z > .5 ? max(uR, 1.) : uDet > .5 ? max(uR, 1.) : uR * 1.7; vT = mix(aT.x, aT.y, position.y + .5); vK = aT.z; { vec4 wc = modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.); if (dot(aN, aN) > .5 && dot(aN, cameraPosition - wc.xyz) < 0.) vT = 9.; }");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vT, vK; uniform float uInk, uA, uHot, uDet;").replace("#include <color_fragment>", "#include <color_fragment>\nif (vT > uInk || (vK > .5 && uDet < .5)) discard; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .66, .12), uHot); float hd = smoothstep(.006, 0., uInk - vT) * step(uInk, .999); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.25, 1.05, .55), hd); diffuseColor.a *= uA * (vK > .5 ? .8 : 1.);"); };
    inkMesh = new THREE.InstancedMesh(g, m, n); INK.count = n;
    SEG.forEach((q, i) => { const a = V(...q.a), b = V(...q.b); d.copy(b).sub(a); const L = d.length(); o.position.copy(a).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(UP, d.normalize()); o.scale.set(q.w, L + q.w, q.w); o.updateMatrix(); inkMesh.setMatrixAt(i, o.matrix); aT.set([q.t0, q.t1, q.k], i * 3); if (q.n) aN.set(q.n, i * 3); });
    g.setAttribute("aN", new THREE.InstancedBufferAttribute(aN, 3));
    g.setAttribute("aT", new THREE.InstancedBufferAttribute(aT, 3)); inkMesh.frustumCulled = false; inkMesh.visible = false; inkMesh.userData.keep = true; inkMesh.renderOrder = 3; root.add(inkMesh); }
  // The arc: from the roof of the SEC to the street 470 m south. It lands on the road, never on a home.
  const ARC = { value: 0 }, marks = new THREE.Group(); marks.userData.keep = true; lid.add(marks); marks.visible = false; let arcEnd, arcTop, ringM;
  { const south = lead.filter((l) => l.c[1] > cz + 300 && Math.abs(l.c[0] - cx) < 160).sort((a, b) => Math.hypot(a.c[0] - cx, a.c[1] - cz) - Math.hypot(b.c[0] - cx, b.c[1] - cz))[0] || lead[0];
    // The service point on Hooker Street is at 42.35925 N, 71.12567 W and the SEC at 42.36339 N, 71.12665 W, which is the map's origin: 466 m apart.
    // Same projection as prep.py. The arc lands on the nearest point of the street itself, not on a home.
    const KX = 111320 * Math.cos((42.36339 * Math.PI) / 180), want = [(-71.12567 + 71.12665) * KX, (42.36339 - 42.35925) * 110950], nr = near(want), e = nr[0] < 30 ? [nr[1], nr[2]] : want;
    arcEnd = V(e[0], 0.6, e[1]); const a0 = V(cx + 6, sec.top + 1, cz + 8); arcTop = a0.clone().lerp(arcEnd, 0.5); arcTop.y = 150;
    const curve = new THREE.QuadraticBezierCurve3(a0, V(arcTop.x, 2 * 150 - (a0.y + arcEnd.y) / 2, arcTop.z), arcEnd), am = new THREE.MeshBasicMaterial({ color: 0xf5c451, toneMapped: false, fog: false });
    am.onBeforeCompile = (sh) => { sh.uniforms.uArc = ARC; sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vS;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvS = uv.x;"); sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vS; uniform float uArc;").replace("#include <color_fragment>", "#include <color_fragment>\nif (vS > uArc) discard;"); };
    const tb = new THREE.Mesh(new THREE.TubeGeometry(curve, 96, 2.4, 10), am); tb.frustumCulled = false; marks.add(tb);
    ringM = new THREE.Mesh(new THREE.RingGeometry(13, 17, 56), new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, toneMapped: false, fog: false, depthWrite: false })); ringM.rotation.x = -Math.PI / 2; ringM.position.copy(arcEnd).setY(1.2); marks.add(ringM);
    const pole = rod(V(arcEnd.x, 0, arcEnd.z), V(arcEnd.x, 38, arcEnd.z), 1.1, new THREE.MeshBasicMaterial({ color: 0xff3b30, toneMapped: false, fog: false }), 8); marks.add(pole); marks.userData.ring = ringM; }
  // A ring of light on the rim of the lid, for when the pointer is on the ground: this lifts.
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R + 1.5, 2.6, 8, 160), new THREE.MeshBasicMaterial({ color: 0xf5c451, transparent: true, opacity: 0, toneMapped: false, fog: false, depthWrite: false })); rim.rotation.x = Math.PI / 2; rim.userData.keep = true; rim.visible = false; lid.add(rim);
  // How high the roofs stand, on a coarse grid, so the free camera can be kept out of them.
  const HG = 5, HN = Math.ceil((2 * R) / HG) + 2, hgrid = new Float32Array(HN * HN);
  D.b.forEach((b) => { const xs = b.p.map((p) => p[0]), zs = b.p.map((p) => p[1]), h = b.s ? sec.top + 3 : b.h + (b.a < 330 && b.h < 13 ? 3.6 : 0), i0 = Math.max(0, Math.floor((Math.min(...xs) + R) / HG) - 1), i1 = Math.min(HN - 1, Math.ceil((Math.max(...xs) + R) / HG) + 1), j0 = Math.max(0, Math.floor((Math.min(...zs) + R) / HG) - 1), j1 = Math.min(HN - 1, Math.ceil((Math.max(...zs) + R) / HG) + 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = i * HG - R, z = j * HG - R; if (inPoly(x, z, b.p) || inPoly(x + 4, z, b.p) || inPoly(x - 4, z, b.p) || inPoly(x, z + 4, b.p) || inPoly(x, z - 4, b.p)) hgrid[j * HN + i] = Math.max(hgrid[j * HN + i], h); } });
  const heightAt = (x, z) => { const fx = clamp((x + R) / HG, 0, HN - 1.001), fz = clamp((z + R) / HG, 0, HN - 1.001), i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, k = j * HN + i; return Math.max(lerp(lerp(hgrid[k], hgrid[k + 1], a), lerp(hgrid[k + HN], hgrid[k + HN + 1], a), b), 0); };
  const secBox = new THREE.Box3().setFromObject(sec.group).expandByScalar(5), box2 = new THREE.Box3(), hit = V(), hit2 = V();
  const secMid = V(), B2 = { hover: { sec: 0, ground: 0 }, hv: { sec: 0, ground: 0 }, pulse: -100, intro: false, dim: 1 };
  // the nearest height the free camera may have at (x, z): above the roofs, and when the lid is up, either in the gap under it or above it
  // The camera keeps clear of what stands near it, not only of what is under it: a wall a few metres off would fill a corner of the picture with one blank face.
  const hNear = (x, z) => { let h = heightAt(x, z); for (let k = 0; k < 8; k++) { const a = k * 0.7854; h = Math.max(h, heightAt(x + Math.cos(a) * 16, z + Math.sin(a) * 16) * 0.96, heightAt(x + Math.cos(a + 0.39) * 32, z + Math.sin(a + 0.39) * 32) * 0.8); } return h; };
  B2.fix = (x, z, y) => { const ly = lid.position.y, inR = Math.hypot(x, z) < R + 25, top = ly + (inR ? heightAt(x, z) : 0) + 5; if (ly < 50) return Math.max(y, inR ? top : 5); /* lifted: under the lid, or outside it and no higher than a line that rises away from its edge, so the pipes are always in view and the lid is never between the camera and what it looks at */ const lo = ly - 32, r = Math.hypot(x, z); return Math.max(Math.min(y, inR ? lo : lo + (r - R - 25) * 1.7), -17); };
  // what the pointer is on: the SEC, or the ground (the lid, or the bed under it once it is up)
  B2.pick = (ray) => { const ly = lid.position.y; let best = null, bt = 1e9; box2.copy(secBox); box2.min.y += ly; box2.max.y += ly; if (ray.intersectBox(box2, hit)) { best = "sec"; bt = hit.distanceTo(ray.origin); }
    for (const y of ly > 50 ? [ly, ly - 16, -34] : [ly]) { const t = (y - ray.origin.y) / ray.direction.y; if (t > 0 && t < bt) { hit2.copy(ray.origin).addScaledVector(ray.direction, t); if (Math.hypot(hit2.x, hit2.z) < R) { best = "ground"; bt = t; hit.copy(hit2); } } }
    return best ? { what: best, p: hit.clone() } : null; };
  const grown = lid.children.filter((o) => !o.userData.keep && o !== top && o !== slab && o !== under && o !== sec.group);
  // In free look, whatever stands within a few metres of the camera is cut away (stippled at the edge), so a neighbour's wall never fills the corner of the picture. The SEC is never cut.
  const CUT = { value: new THREE.Vector4(0, 0, 0, 0) }; { const done = new Set(); grown.forEach((o) => o.traverse((m) => { if (!m.isMesh) return; [].concat(m.material).forEach((mt) => { if (!mt || done.has(mt) || !(mt.isMeshStandardMaterial || mt.isMeshBasicMaterial)) return; done.add(mt); const old = mt.onBeforeCompile, key = mt.customProgramCacheKey?.bind(mt);
      mt.onBeforeCompile = (sh, r) => { old?.call(mt, sh, r); sh.uniforms.uCut = CUT;
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vCutW;").replace("#include <project_vertex>", "{ vec4 cw = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\ncw = instanceMatrix * cw;\n#endif\nvCutW = (modelMatrix * cw).xyz; }\n#include <project_vertex>");
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vCutW; uniform vec4 uCut;").replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (uCut.w > 0.) { float cd = distance(vCutW.xz, uCut.xz); if (cd < uCut.w) { float kk = smoothstep(uCut.w * .9, uCut.w, cd); if (fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) >= kk) discard; } }"); };
      mt.customProgramCacheKey = () => (key ? key() : "") + "|cut"; mt.needsUpdate = true; }); })); }
  function booth(c) { const { S, now, dt, sc, pos } = c, k = 1 - Math.exp(-9 * dt), up = 1 - S.flat;
    lid.visible = S.flat < 0.997; const g1 = ease.out(seg(up, 0, 0.55)), g2 = ease.out(seg(up, 0.28, 1)); if (sec.group.scale.y !== Math.max(g1, 0.001) || grown[0].scale.y !== Math.max(g2, 0.001)) { sec.group.scale.y = Math.max(g1, 0.001); grown.forEach((o) => (o.scale.y = Math.max(g2, 0.001))); G.shadows = true; }
    B2.dim = smoothstep(up, 0, 0.3); CUT.value.set(pos.x, pos.y, pos.z, B2.cutOn && lid.position.y < 1 ? clamp(Math.hypot(pos.x - cx, pos.z - cz) * 0.5, 0, 75) : 0);
    for (const h of ["sec", "ground"]) B2.hv[h] += (B2.hover[h] - B2.hv[h]) * k;
    const pu = now - B2.pulse, pulse = pu < 6.2 ? seg(pu, 0, 3.6) : 0, pa = pu < 6.2 ? 1 - seg(pu, 5.2, 6.2) : 0, introA = S.ink > 0.001 ? clamp(S.flat * 2.2 + 0.0, 0, 1) : 0;
    const a = Math.max(introA, pa, B2.hv.sec * 0.9); INK.uA.value = a; INK.uInk.value = introA >= pa && introA > 0.01 ? S.ink : pa > 0.01 ? pulse : 1; inkMesh.visible = a > 0.01; inkMesh.position.y = lid.position.y; INK.uHot.value = introA > 0.01 ? 0 : 1; INK.uDet.value = introA > 0.01 || pa > 0.01 ? 1 : 0; /* a hover lights the mass alone, a click or the opening draws all of it */ INK.uR.value = clamp(pos.distanceTo(secMid.set(cx, 20 + lid.position.y, cz)) / 210, 0.4, 6) * (1 + 0.25 * INK.uHot.value);
    ARC.value = S.arc; marks.visible = S.arc > 0.004; if (marks.visible) { const r = marks.userData.ring, p = (now * 0.7) % 1; r.scale.setScalar(0.7 + p * 1.6); r.material.opacity = (1 - p) * seg(S.arc, 0.9, 1); marks.children[2].visible = S.arc > 0.96; }
    rim.material.opacity = B2.hv.ground * (0.55 + 0.25 * Math.sin(now * 5)); rim.visible = B2.hv.ground > 0.01;
  }
  Object.assign(A, { booth: B2, arcEnd, arcTop, H, lawn: (() => { const w = sec.toW([30, 140]); return V(w[0], 1, w[1]); })() });
  A.cams = {
    city: () => [V(cx + 78, 34, cz + 236), V(cx + 4, 9, cz + 4)],
    lifted: () => [V(-560, 345, 860), V(0, 76, 0)],
    leads: () => [V(LM.x - 250, 235, LM.z + 560), V(LM.x + 30, -8, LM.z + 40)],
    house: () => [hp(hL * 0.46, 4.2, 37), hp(hL * 0.46, 1.4, 0)],
    houseMid: () => [hp(hL * 0.46, 150, 210), hp(hL, 0, 0)], // the swing down to the house passes over this point, in front of the cut and above the roofs
    half: () => [hp(hL * 0.46, 2.2, 27), hp(hL * 0.46, 0.9, 0)],
    intoPipe: () => [hp((hm + hL - W) / 2, PY, 1.6), hp((hm + hL - W) / 2, PY, 0)],
    homeUp: () => [V(cx - 420, 170, cz + 620), V(cx, 70, cz)],
    home: () => A.cams.city(),
    sec: () => [V(cx + 265, 118, cz + 372), V(cx + 6, 16, cz + 14)], // where the opening drawing comes to rest, and where Home returns to
    secNear: () => [V(cx + 68, 52, cz + 196), V(cx + 4, 10, cz + 2)],
    hooker: () => { const e = A.arcEnd, dx = e.x - cx, dz = e.z - cz, L = Math.hypot(dx, dz); return [V(cx - (dx / L) * 520 - (dz / L) * 330, 330, cz - (dz / L) * 520 + (dx / L) * 330), V(cx + dx * 0.42 + (dz / L) * 60, 30, cz + dz * 0.42 - (dx / L) * 60)]; }, // from behind the SEC and off to one side, so the arc runs away to the right of the words
    site: () => [V(cx + 120, 46, cz + 300), V(cx + 4, 14, cz + 4)],
    tapIn: () => [sinkP(0.02, 1.8, 0.1), sinkP(0, 1.72, -0.6)],
    tap: () => [sinkP(1.25, 2.3, 3.5), sinkP(0.95, 1.5, -0.7)],
    homeIris: () => V(cx + 88, 30, cz + 62),
  };
  { const t = hp(hL * 0.46, 2, 0); A.whoLim = { d: [9, 75], pol: [1.12, 1.585], az: [Math.atan2(zN.x, zN.z), 0.62], R: 14, c: [t.x, t.z], floor: false, minY: 0.9 }; } // at the cut-open house the free camera stays in front of the cut
  const worlds = makeWorlds(G, { R, lidY: () => lid.position.y }); let wT = 0, wFrom = 0, wDur = 1, wSnap = false; A.worlds = worlds; A.capDelay = 0.3;
  // the seven clicks of the ending all rest on one path. A press moves along it from wherever we are, forward or back; a jump from the menu or the address lands settled.
  A.sleep = () => { if (worlds.root.visible) { worlds.hide(); sky.visible = true; WSC.value = 1; } };
  A.enter = (n, how) => { if (n.wt == null) return; if (how === "move" && worlds.root.visible) wFrom = wT; else if (how === "jump" && n.id === "home") wFrom = wT = 0; else { wFrom = wT = n.wt; wSnap = true; } wDur = n.id === "home" && wFrom < 1 ? 6 : clamp(Math.abs(n.wt - wFrom) * 1.35, 1.2, 6); A.capDelay = wSnap ? 0.3 : n.id === "close" ? 15.5 : wDur; };
  A.irisAt = (now) => hp(hL * 0.2, 3.4 + Math.sin(now * 1.6) * 0.25, 3); A.irisLook = () => hp((hm + hL - W) / 2, PY, 0);

  /* ---- who > dive, one shot: Iris flies to the curb stop, the lid turns and opens, she drops in, and the camera follows her down the shaft, round the bend and along the bore.
     She shrinks all the way and the camera stays the same number of body lengths behind, so on screen she keeps her size and the pipe grows round her.
     A view along a round pipe from its centre line looks the same at any size, so the last frame here is the first frame of the tunnel. ---- */
  const TUN = { R: 11, d: 12, rt: 2.5, up: 1.5, ahead: 20 }, KJ = BORE1 / TUN.R, S0 = 0.34, SJ = LS + LB + 3.3, T_DROP = 1.15, T_RUN = 0.9; // KJ: Iris's size where the bore becomes the tunnel
  const pl = new THREE.PointLight(0xbfe2ff, 0, 3, 1.6); root.add(pl);
  const sI = V(), sC = V(), sT = V(), sA = V(), sFw = V(), sRt = V(), sUp = V(), sQ = V(), cP0 = V(), cT0 = V(), HOV = () => hp(hm, 1.25, PZ), CA = () => hp(hm - 0.5, 2.0, 5.2), CB = () => hp(hm, 5.25, PZ + 2.1), TA = () => hp(hm, 0.75, PZ);
  const irisScale = (s) => S0 * Math.pow(KJ / S0, clamp(s / SJ, 0, 1)), pathW = (s, out) => { pathL(Math.max(s, 0), sQ); if (s < 0) sQ.y -= s; return out.copy(hp(sQ.x, sQ.y, sQ.z)); };
  A.shotLen = { dive: T_DROP + T_RUN }; A.shotFree = { dive: T_DROP - 0.1 }; // until shotFree the presenter can still call it off
  A.joinSpeed = () => (SJ * 1.65) / T_RUN * 1.12 / BORE1; // camera speed at the join, in pipe radii per second
  function shotDive(c, t) { const { pos, tgt, iris, now, dt } = c; if (!shot.on) { shot.on = true; cP0.copy(pos); cT0.copy(tgt); shot.i0 = iris.group.position.clone(); shot.s0 = iris.group.scale.x; }
    const hinge = hc.userData.hinge, lidG = hc.userData.lidG; lidG.rotation.y = -2.3 * ease.io(seg(t, 0.5, 1.0)); hinge.rotation.x = -2.0 * ease.back(seg(t, 0.98, 1.3));
    const tau = clamp((t - T_DROP) / T_RUN, 0, 1), sIr = SJ * (0.35 * tau + 0.65 * tau * tau), a = ease.io(seg(t, 0, 0.85));
    let sc;
    if (t < T_DROP) { // to the lid, a look at us, a small rise before the drop
      sI.lerpVectors(shot.i0, HOV(), a); sI.y += Math.sin(a * Math.PI) * 0.5 + Math.sin(now * 5) * 0.03 * a + 0.3 * ease.io(seg(t, 1.05, T_DROP)); sc = lerp(shot.s0, S0 * 1.06, a);
      pos.lerpVectors(cP0, CA(), ease.io(seg(t, 0, 0.95))).lerp(CB(), ease.io(seg(t, 0.9, T_DROP))); tgt.lerpVectors(cT0, sA.lerpVectors(TA(), sI, ease.io(seg(t, 1.0, T_DROP))), ease.io(seg(t, 0, 0.95))); sUp.set(0, 1, 0);
      iris.look(t > 0.45 && t < 1.2 ? TA() : pos, pos); c.fov = 38; BU.uL.value.copy(sI);
    } else {
      const k = irisScale(sIr); sc = k * (1 + 0.06 * (1 - tau)); pathW(sIr - 1.25 * (1 - ease.out(seg(tau, 0, 0.3))), sI); // she starts the drop from just above the mouth
      const sCam = sIr - TUN.d * k, w = ease.io(seg(tau, 0, 0.36)); pathW(sCam, sC); // the camera's place on the centre line, behind her. Above the mouth that line runs straight up.
      pos.lerpVectors(CB(), sC, w);
      // where she sits in the frame: on the line at first, then right of centre and a little high, as in the tunnel
      pathW(sCam + TUN.ahead * k, sA); const off = ease.io(seg(tau, 0.5, 0.95)); tgt.lerpVectors(sI, sA, off);
      const roll = ease.io(seg(tau, 0.0, 0.26)) * (1 - ease.io(seg(tau, 0.55, 0.92))); sUp.set(0, 1, 0).addScaledVector(zN, -1.4 * roll).normalize();
      sFw.copy(tgt).sub(pos).normalize(); sRt.crossVectors(sFw, sUp).normalize(); sT.crossVectors(sRt, sFw);
      if (off > 0) { sQ.copy(pos).addScaledVector(sFw, TUN.d * k).addScaledVector(sRt, TUN.rt * k).addScaledVector(sT, TUN.up * k); sI.lerp(sQ, off); }
      iris.look(pos, pos, sT, 0.25); c.fov = 38 + 14 * ease.io(seg(tau, 0.25, 0.9)); c.near = clamp(pos.distanceTo(sI) * 0.2, 0.004, 0.5);
      pathW(sCam + TUN.ahead * k, BU.uL.value); const inside = ease.io(seg(tau, 0.2, 0.55)); shot.inside = inside;
      pl.position.copy(BU.uL.value); pl.distance = 80 * k; pl.intensity = 55 * Math.pow(k, 1.6) * inside;
    }
    c.up = sUp; iris.awake(); iris.group.position.copy(sI); iris.group.scale.setScalar(sc);
  }
  A.shotOut = (id, to) => ({ v: (A.joinSpeed() * to.R) / to.LEN }); // hand the tunnel our speed, in its own units
  let shot = null; A.startShot = (id) => { shot = { id, on: false, inside: 0 }; }; A.endShot = () => { shot = null; pl.intensity = 0; hc.userData.joint.visible = true; hc.userData.hinge.rotation.x = 0; hc.userData.lidG.rotation.y = 0; };

  const col2 = new THREE.Color(), DUSKF = new THREE.Color("#c9744a"), DAYF = new THREE.Color("#e6eef2"), NIGHT = new THREE.Color("#05070b"), col = new THREE.Color();
  A.update = (c) => { const { S, goal, now, dt, sc, st, iris, pos, shake } = c;
    if (sc.id === "lift" && st < 0.14 && S.lift < 0.05) shake(0.55);
    T.value = TT.value = now; lid.position.y = S.lift * 215; const lifted = S.lift > 0.004; if (Math.abs(S.lift - lastLift) > 1e-4 || Math.abs(S.cut - (A._c ?? -1)) > 1e-3 || Math.abs(S.dusk - (A._d ?? -1)) > 1e-3 || st < 0.2) { G.shadows = true; A._c = S.cut; A._d = S.dusk; }
    if (cityWay) cityWay.visible = !(sc.id === "who" || S.cut > 0.02);
    net.visible = lifted; hc.visible = goal.cut > 0 || S.cut > 0.02;
    skyU.uBlue.value = sc.id === "who" ? 0 : 1; /* landing at the house, the sky goes straight from night to day */ col.copy(DAYF).lerp(DUSKF, S.dusk).lerp(col2.set(0x1c3a70), smoothstep(S.night, 0, 0.55) * skyU.uBlue.value).lerp(NIGHT, smoothstep(S.night, 0.35, 1)); scene.background.copy(col); scene.fog.color.copy(col); scene.fog.near = 1500; scene.fog.far = 3800; skyU.uNight.value = S.night;
    sun.intensity = lerp(lerp(3.6, 1.9, S.dusk), 0.7, S.night); sun.position.set(lerp(-560, -900, S.dusk), lerp(520, 190, S.dusk), lerp(420, 520, S.dusk)); hemi.color.set(0xcfe4ff).lerp(col2.set(0x4a5c9a), S.dusk); if (S.dusk > 0.5) { WDAY.value.x = -1; wins.material.color.setScalar(S.dusk * (0.3 + 0.7 * S.glow)); } else { const k = (1 - 0.8 * S.night) * (1 - S.dusk); WDAY.value.set(0.5 * k, 0.57 * k, 0.65 * k); wins.material.color.setScalar(1); } sun.color.set(0xffe9cc).lerp(col.set(0xff8a3c), S.dusk).lerp(col.set(0xbfd0ff), S.night); fill.intensity = lerp(0.55, 0.12, S.night); hemi.intensity = lerp(lerp(0.62, 0.3, S.dusk), 0.2, S.night); skyU.uDusk.value = S.dusk; scene.environmentIntensity = lerp(0.45, 0.2, S.dusk);
    sec.light(S.night, S.dusk); booth(c); if (B2.dim < 0.999) { sun.intensity *= B2.dim; hemi.intensity *= B2.dim; fill.intensity *= B2.dim; scene.environmentIntensity *= B2.dim; }
    if (S.cut > 0.02) { cut.normal.copy(zN).negate(); cut.constant = zN.dot(hA) + (1 - S.cut) * 60; } else { cut.constant = 1e6; cut.normal.set(0, 0, 1); }
    above.userData.house.userData.lights.forEach((l, i) => (l.intensity = (i ? 18 : 26) * S.cut)); hc.userData.bl.intensity = 9 * S.cut;
    WAKE.value = S.wake * 1.75; LEADU.value = Math.min(S.lead, 1); /* when the lead pipes are named, every blue one settles to the same even mid blue, with no pulse */ hot.emissiveIntensity = S.lead * (2.2 + Math.sin(now * 3) * 0.7); LG.visible = S.lead > 0.02 || S.one > 0.02;
    beams.forEach((b, i) => { const mine = lead[i] === H ? S.one : 0, h = Math.max(S.lead, mine) * 110; b.up.visible = h > 1; b.up.scale.set(mine > S.lead ? 0.6 : 1, Math.max(h, 0.01), mine > S.lead ? 0.6 : 1); b.up.position.y = YP + h / 2; b.halo.scale.setScalar(S.lead * (0.85 + 0.15 * Math.sin(now * 2.4 + i))); });
    leadM.emissiveIntensity = 0.9 + Math.sin(now * 2.6) * 0.45;
    const gap = Math.max(lid.position.y - 16 + 34, 0.01), early = smoothstep(S.lift, 0.0, 0.012) * (1 - smoothstep(S.lift, 0.08, 0.32));
    spill.visible = lifted && early > 0.01; spill.scale.y = gap; spill.position.y = -34 + gap / 2; spill.material.opacity = early * 0.9;
    underLight.intensity = lifted ? 2400 * Math.min(S.wake * 2, 1) * (1 - 0.92 * Math.min(S.lead, 1)) * Math.min(1, S.lift * 4) : 0; underLight.position.y = 40;
    streets.visible = S.glow > 0.01; glowU.uW.value = S.glow * 2.3; streets.position.y = lid.position.y + 0.35; glowU.uK.value = sc.id === "sec" ? 3.2 : 1;
    if (lifted || lastLift > 0) crumbStep(S, dt); crumbs.visible = lifted && S.dusk < 0.02; /* no soil in the air over the closing shot */
    const hs = above.userData.house.userData, tp = clamp(S.tap, 0, 1), len = (hs.tapY - hs.sinkY) * tp; hs.stream.visible = hs.basin.visible = tp > 0.02;
    hs.stream.scale.set(1 + Math.sin(now * 31) * 0.08, Math.max(len, 0.01), 1 + Math.cos(now * 27) * 0.08); hs.stream.position.y = hs.tapY - len / 2;
    hc.userData.riser.visible = S.tap < 0.25;
    hs.splash.forEach((m) => { const u = m.userData, t = (now * 1.6 + u.ph) % 1; m.visible = tp > 0.9; m.position.set(hs.kx + Math.cos(u.a) * u.v * t * 0.45, hs.sinkY + (1.5 * t - 2.6 * t * t) * 0.45, -0.66 + Math.sin(u.a) * u.v * t * 0.3); });
    if (sc.wt != null) { const f = seg(st, 0, wDur); wT = wSnap ? sc.wt : lerp(wFrom, sc.wt, sc.id === "home" && wFrom < 1 ? f : ease.io(f)); worlds.update(c, wT, A.cams.city(), sc.wi, Math.abs(wT - sc.wt) < 0.01, wSnap); wSnap = false;
      const k = worlds.dark; c.near = lerp(0.5, 12, k); WSC.value = 1 + 1.3 * k; wins.material.color.setRGB(1 - 0.25 * k, 1 - 0.5 * k, 1 - 0.78 * k); /* warm points of light, not white */ { const st2 = 1 - 0.45 * (worlds.stage || 0); scene.environmentIntensity = 0.45 * (1 - 0.86 * k) * st2; sun.intensity *= (1 - 0.975 * k) * st2; hemi.intensity *= (1 - 0.93 * k) * st2; hemi.groundColor.set(0xa89a84).lerp(col2.set(0x4a2c18), k); fill.intensity *= 1 - 0.96 * k; } /* at this distance the city is dark warm ground with points of light */ scene.fog.near = lerp(1500, 12000, k); scene.fog.far = lerp(3800, 30000, k); skyU.uNight.value = k; scene.background.lerp(col2.set(0x03060f), k); scene.fog.color.copy(scene.background); sky.visible = k < 0.999; } // the slab becomes one small disc in the dark, so the haze has to let go of it
    else if (worlds.root.visible) A.sleep();
    else if (sc.iris && !shot) { iris.group.position.copy(A.irisAt(now)); iris.group.scale.setScalar(1.15); iris.look(A.irisLook(), pos); }
    if (shot) { shotDive(c, c.shotT); const d = shot.inside; if (d > 0) { sun.intensity *= lerp(1, 0.14, d); hemi.intensity *= lerp(1, 0.48, d); fill.intensity *= 1 - d; scene.environmentIntensity = 0.45; } }
    BU.uDay.value = 1; BU.uT.value = shot ? ease.io(seg(c.shotT, T_DROP + T_RUN - 0.6, T_DROP + T_RUN - 0.05)) : 0; // the tunnel's ribs come up in the bore before the handover
  };
  return A;
}
