// The Science and Engineering Complex, built on its real footprint from the map.
// The massing follows the real building: a glassy two-level base that steps back to the south in planted terraces, and on top of it
// three separate lab volumes wrapped in a pale steel screen, with glazed gaps between them and a set-back plant level on each roof.
import { THREE, canvasTex, rng } from "./core.js";

export function makeSEC(foot, CL) {
  const g = new THREE.Group();
  // the building's own axes: u runs east along the long street face, v runs south from it
  const nearest = (x, z) => foot.reduce((b, p) => (Math.hypot(p[0] - x, p[1] - z) < Math.hypot(b[0] - x, b[1] - z) ? p : b)), o = nearest(-55.4, -29.2), e = nearest(93.9, -48.5); // the two ends of the street face
  const L = Math.hypot(e[0] - o[0], e[1] - o[1]), ux = (e[0] - o[0]) / L, uz = (e[1] - o[1]) / L, vx = -uz, vz = ux;
  const toUV = (p) => [(p[0] - o[0]) * ux + (p[1] - o[1]) * uz, (p[0] - o[0]) * vx + (p[1] - o[1]) * vz], toW = (q) => [o[0] + q[0] * ux + q[1] * vx, o[1] + q[0] * uz + q[1] * vz];
  const F = foot.map(toUV);
  const clip1 = (poly, inside, cross) => { const out = []; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], ia = inside(a), ib = inside(b); if (ia) out.push(a); if (ia !== ib) out.push(cross(a, b)); } return out; };
  const clip = (poly, u0, u1, v0, v1) => { const X = (k, c) => (a, b) => { const t = (c - a[k]) / (b[k] - a[k]); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
    let q = clip1(poly, (p) => p[0] >= u0, X(0, u0)); q = clip1(q, (p) => p[0] <= u1, X(0, u1)); q = clip1(q, (p) => p[1] >= v0, X(1, v0)); q = clip1(q, (p) => p[1] <= v1, X(1, v1)); return q.filter((p, i) => { const n = q[(i + 1) % q.length]; return Math.hypot(n[0] - p[0], n[1] - p[1]) > 0.05; }); };
  const solid = (uvPoly, y0, h, mats) => { if (uvPoly.length < 3) return null; const s = new THREE.Shape(uvPoly.map((q) => { const w = toW(q); return new THREE.Vector2(w[0], -w[1]); })); const geo = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }); geo.rotateX(-Math.PI / 2); geo.translate(0, y0, 0); const m = new THREE.Mesh(geo, mats); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  const rect = (u0, u1, v0, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];

  /* ---- surfaces, painted once. Depth and shadow are in the paint, so nothing thin has to be drawn from far away and nothing shimmers. ---- */
  const FLOOR = 3.9, PANEL = 2.6, PW = 64, PH = 128, NX = 8, NY = 2;
  const paintScreen = (mask) => (c, w, h) => { c.fillStyle = mask ? "#000" : "#e3e8ec"; c.fillRect(0, 0, w, h); let seed = 5; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const x = i * PW, y = j * PH, kind = (i + j * 3) % 4, tall = kind === 1 ? 0.46 : kind === 3 ? 0.3 : 0.38, ox = kind === 2 ? 6 : 9, top = y + PH * (0.24 + (kind === 3 ? 0.07 : 0)), hh = PH * tall, lit = r() < 0.3;
      if (mask) { if (lit) { c.fillStyle = "#fff"; c.fillRect(x + ox, top, PW - 2 * ox, hh); } continue; }
      // the sheet: a soft fold of light across each panel
      const sg = c.createLinearGradient(x, 0, x + PW, 0); sg.addColorStop(0, "#f2f5f7"); sg.addColorStop(0.5, "#dde3e8"); sg.addColorStop(1, "#cdd5dc"); c.fillStyle = sg; c.fillRect(x + 1, y, PW - 2, PH);
      // the opening: dark glass well behind the sheet, darkest under its top edge where the sheet shades it
      const og = c.createLinearGradient(0, top, 0, top + hh); og.addColorStop(0, "#3c5a70"); og.addColorStop(0.35, "#6f8fa6"); og.addColorStop(1, "#a9c3d2"); c.fillStyle = og; c.beginPath(); c.roundRect(x + ox, top, PW - 2 * ox, hh, 5); c.fill();
      c.fillStyle = "rgba(8,18,28,.5)"; c.fillRect(x + ox, top, PW - 2 * ox, 6); c.fillStyle = "rgba(8,18,28,.22)"; c.fillRect(x + ox, top, 4, hh); // the sheet's own shadow, thrown down and to the right
      c.fillStyle = "rgba(255,255,255,.75)"; c.fillRect(x + ox - 1, top + hh, PW - 2 * ox + 2, 3); // the lit lower lip
    }
    if (!mask) for (let j = 0; j < NY; j++) { c.fillStyle = "#93a0ac"; c.fillRect(0, j * PH, w, 5); c.fillStyle = "#f6f8fa"; c.fillRect(0, j * PH + 5, w, 4); } };
  const mkTex = (w, h, draw, uw, vh, srgb = true) => { const t = canvasTex(w, h, draw, srgb); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / uw, -1 / vh); t.offset.y = 1 / vh; t.anisotropy = 16; return t; };
  const scrT = mkTex(NX * PW, NY * PH, paintScreen(false), NX * PANEL, NY * FLOOR), scrE = mkTex(NX * PW, NY * PH, paintScreen(true), NX * PANEL, NY * FLOOR, false);
  const BAY = 1.5, GF = 4.5, paintGlass = (mask) => (c, w, h) => { c.fillStyle = mask ? "#000" : "#24506b"; c.fillRect(0, 0, w, h); let seed = 11; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 16; i++) { const x = i * 32, lit = r() < 0.42; if (mask) { if (lit) { c.fillStyle = "#fff"; c.fillRect(x + 2, 22, 28, 226); } continue; }
      const gg = c.createLinearGradient(0, 0, 0, h); const d = r() * 0.12; gg.addColorStop(0, `rgb(${70 + d * 200},${118 + d * 200},${150 + d * 160})`); gg.addColorStop(0.55, "#2b5a78"); gg.addColorStop(1, "#173449"); c.fillStyle = gg; c.fillRect(x + 2, 22, 28, 226);
      if (lit) { c.fillStyle = "rgba(255,226,170,.16)"; c.fillRect(x + 2, 110, 28, 138); } }
    if (!mask) { c.fillStyle = "#dfe5e9"; c.fillRect(0, 0, w, 20); c.fillStyle = "#7f8b96"; c.fillRect(0, 20, w, 4); c.fillStyle = "#c9d1d8"; for (let i = 0; i < 16; i++) c.fillRect(i * 32 - 1, 20, 3, h); } };
  const glsT = mkTex(512, 256, paintGlass(false), 16 * BAY, GF), glsE = mkTex(512, 256, paintGlass(true), 16 * BAY, GF, false);
  const WARM = 0xffc27a, clipM = (m) => { m.clippingPlanes = CL; return m; };
  const screenM = clipM(new THREE.MeshStandardMaterial({ map: scrT, emissiveMap: scrE, emissive: WARM, emissiveIntensity: 0, roughness: 0.42, metalness: 0.25, envMapIntensity: 0.8 }));
  const glassM = clipM(new THREE.MeshStandardMaterial({ map: glsT, emissiveMap: glsE, emissive: WARM, emissiveIntensity: 0, roughness: 0.16, metalness: 0.35, envMapIntensity: 1.6 }));
  const darkM = clipM(new THREE.MeshStandardMaterial({ color: 0x14344a, roughness: 0.12, metalness: 0.5, envMapIntensity: 1.8, emissive: WARM, emissiveIntensity: 0 }));
  const roofM = clipM(new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.9 })), paveM = clipM(new THREE.MeshStandardMaterial({ color: 0xd9d4c6, roughness: 0.95 })), plantM = clipM(new THREE.MeshStandardMaterial({ color: 0x6f9a52, roughness: 1 })), hedgeM = clipM(new THREE.MeshStandardMaterial({ color: 0x4f7d3f, roughness: 1 })), plantRoofM = clipM(new THREE.MeshStandardMaterial({ color: 0xcfd3d6, roughness: 0.7, metalness: 0.2 }));

  /* ---- massing ---- */
  const VOL = [{ u0: -4.4, u1: 43.5, vs: 55 }, { u0: 46.5, u1: 105.5, vs: 44.5 }, { u0: 108.5, u1: 150.6, vs: 44 }], Y1 = GF, Y2 = 2 * GF, YT = Y2 + 0.9 + 4 * FLOOR, T1 = 6, T2 = 13, GAP = 5, BIG = 400;
  solid(F, 0, Y1, [paveM, glassM]); // level 1: the whole footprint
  const planters = [];
  VOL.forEach((v, i) => { const a = i ? VOL[i - 1].u1 + (v.u0 - VOL[i - 1].u1) / 2 : -BIG, b = i < 2 ? v.u1 + (VOL[i + 1].u0 - v.u1) / 2 : BIG; v.a = a; v.b = b;
    solid(clip(F, a, b, -BIG, v.vs - T1), Y1, Y2 - Y1, [paveM, glassM]); // level 2 steps back
    // the lab volume: dark glass, then the steel screen standing off it, starting a little above the terrace so a line of shadow runs under it
    const u0 = v.u0 + GAP, u1 = v.u1 - GAP, core = clip(F, u0, u1, -BIG, v.vs - T2);
    solid(clip(F, u0 + 1.1, u1 - 1.1, 1.1, v.vs - T2 - 1.1), Y2, YT - Y2 - 0.5, [darkM, darkM]);
    const sh = solid(core, Y2 + 0.9, YT - Y2 - 0.9, [roofM, screenM]); v.core = core;
    solid(clip(F, u0 + 7, u1 - 7, 7, v.vs - T2 - 9), YT, 4.4, [plantRoofM, plantRoofM]); // plant level, set back
    // planted terraces on the two steps
    planters.push([clip(F, a + 1, b - 1, v.vs - T1 + 0.9, v.vs - 1.2), 0.05, Y1], [clip(F, u0 - 1.5, u1 + 1.5, v.vs - T2 + 1.0, v.vs - T1 - 1.2), Y1 + 0.05 - Y1, Y2]);
  });
  // level 1 roof south of level 2 is the lowest terrace: plant a strip of it. Level 2's roof likewise.
  planters.forEach(([poly, , y]) => { const m = solid(poly, y, 0.5, [plantM, hedgeM]); if (m) m.castShadow = false; });
  // the far west wing stays low, with a green roof
  { const m = solid(clip(F, -BIG, VOL[0].u0 - 1.5, 17.5, 52), Y1, 0.4, [plantM, hedgeM]); if (m) m.castShadow = false; }
  // glazed gaps between the volumes: lower and set back, so each volume reads on its own
  [[VOL[0].u1 - GAP, VOL[1].u0 + GAP, 40], [VOL[1].u1 - GAP, VOL[2].u0 + GAP, 36]].forEach(([a, b, vs]) => solid(clip(F, a - 0.2, b + 0.2, 2.2, vs - T2 - 3), Y2, YT - Y2 - 3.2, [darkM, glassM]));

  const top = YT + 4.4, c = toW([75, 20]);
  return { group: g, top, centre: c, toW, toUV, clip, F, VOL, Y1, Y2, YT,
    light(night, dusk) { const k = night * 0.5 + dusk * 1.0; glassM.emissiveIntensity = night * 0.75 + dusk * 0.8; screenM.emissiveIntensity = k * 1.05; darkM.emissiveIntensity = k * 0.12; screenM.color.setScalar(1 - 0.45 * dusk); } };
}
