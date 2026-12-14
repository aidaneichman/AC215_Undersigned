// The pump hall: one long lit room under the street, and one water main running the whole length of it.
// Everything from the app's pages to milestone 5 is a station built onto that main, in the order of the talk, and the water runs the way the talk does (+x).
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PT, THREE, V, UP, mat, rod, ring, wheel, box, pool, canvasTex, glow, dotTex, softTex, clamp, lerp, seg, ease, rng, YELLOW, WATER, GREEN } from "./core.js";
import { makeFall } from "./water.js";
import { BREAKS } from "./scenes.js";
import { makeScreens } from "./screens.js";

const CI_END = [14, 30, 23, 20, 20, 20, 22, 82, 31, 25, 17, 20, 194, 373]; // seconds after the push when each of the 14 jobs finished, in the order the wheels stand (run 47227301070)
const CI_G = [[0, 7], [8, 9], [10, 11], [12, 13]]; // the four groups: pipeline, servers, pages, everything running
const NEW_TESTS = [87, 97, 100, 101]; const LATER = [36, 40, 42, 60, 84, 95, ...Array.from({ length: 36 }, (_, i) => 136 + i)]; // in today's 172 but written after the fix (evidence/tests_order.txt against evidence/v172/tests_order.txt) // the four tests added with the fix (evidence/oldcode_newtests.txt)

export function makeHall(G) {
  const root = new THREE.Group(); root.visible = false; G.scene.add(root);
  const FY = -2, MY = 5, MR = 1.5, ZB = -74, ZF = 150, CY = 58, X0 = -110, X1 = 1730, BAY = 60;
  const SX = [0, 40, 80, 120], STX = 172, QX = 250, WX = 390, MX = 560, TX = 690, CIX = 830, DX = 965, RX = 1090, NX = 1210, M5X = [1340, 1430, 1520, 1610];
  const HAZE = new THREE.Color("#0a1019"), col = new THREE.Color();
  const hf = () => Math.tan(THREE.MathUtils.degToRad(19)) * G.cam.aspect, vf = Math.tan(THREE.MathUtils.degToRad(19));
  // a camera that fits `width` world units into `frac` of the screen width, looking at tgt from elevation el and azimuth az
  const fit = (tgt, width, frac, el = 0, az = 0) => { const d = width / (frac * 2 * hf()); return [V(tgt.x + d * Math.sin(az) * Math.cos(el), tgt.y + d * Math.sin(el), tgt.z + d * Math.cos(az) * Math.cos(el)), tgt.clone()]; };
  const near = (x, y, w) => fit(V(x, y + (w / 0.94) * 0.5625 * 0.3, 0), w, 0.94, 0.0); // close on one group of wheels, low in the frame, so a panel fits above it
  const glass = new THREE.MeshStandardMaterial({ color: 0xcfe6ff, roughness: 0.07, metalness: 0.1, transparent: true, opacity: 0.11, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 0.7 });
  const T = { value: 0 };

  /* ================= the room itself: built once, merged into a handful of meshes ================= */
  { const parts = { steel: [], brass: [], dark: [], lamp: [], shade: [] }, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const put = (k, g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.applyMatrix4(m4.compose(V(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), V(1, 1, 1))); parts[k].push(g); };
    const cyl = (r, l, n = 12) => new THREE.CylinderGeometry(r, r, l, n), L = X1 - X0, XM = (X0 + X1) / 2;
    const wallT = canvasTex(1024, 1024, (g, s) => { const l = g.createLinearGradient(0, 0, 0, s); l.addColorStop(0, "#0c1118"); l.addColorStop(0.4, "#1b2430"); l.addColorStop(1, "#1d2733"); g.fillStyle = l; g.fillRect(0, 0, s, s);
      g.fillStyle = "#14303a"; g.fillRect(0, s * 0.72, s, s * 0.28); g.fillStyle = "#7d6638"; g.fillRect(0, s * 0.72 - 6, s, 6);
      g.fillStyle = "rgba(0,0,0,.3)"; for (let i = 0; i < 4; i++) g.fillRect((i * s) / 4 + s / 8, 0, 3, s * 0.72); g.fillRect(0, s * 0.36, s, 3);
      g.globalCompositeOperation = "lighter"; g.save(); g.translate(s / 2, s * 0.3); g.scale(1, 1.5); const r = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.46); r.addColorStop(0, "rgba(255,206,150,.34)"); r.addColorStop(0.45, "rgba(255,190,130,.11)"); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(-s, -s, 2 * s, 2 * s); g.restore(); });
    wallT.wrapS = wallT.wrapT = THREE.RepeatWrapping; const wallM = new THREE.MeshBasicMaterial({ map: wallT });
    const uvw = (geo, ax) => { const p = geo.attributes.position, u = geo.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, (ax === "z" ? p.getZ(i) : p.getX(i)) / BAY + 0.5, (p.getY(i) - FY) / (CY - FY)); return geo; };
    // the back wall, with four openings for the rooms above the works
    const ws = new THREE.Shape([[X0, FY], [X1, FY], [X1, CY], [X0, CY]].map((p) => new THREE.Vector2(...p))); ROOMS().forEach((r) => ws.holes.push(new THREE.Path([[r.x0, r.y0], [r.x0, r.y1], [r.x1, r.y1], [r.x1, r.y0]].map((p) => new THREE.Vector2(...p)))));
    const back = new THREE.Mesh(uvw(new THREE.ShapeGeometry(ws)), wallM); back.position.z = ZB; root.add(back);
    const front = new THREE.Mesh(uvw(new THREE.PlaneGeometry(L, CY - FY).translate(XM, (CY + FY) / 2, 0)), wallM); front.rotation.y = Math.PI; front.position.set(2 * XM, 0, ZF); root.add(front);
    [X0, X1].forEach((x, i) => { const g = new THREE.PlaneGeometry(ZF - ZB, CY - FY).rotateY(i ? -Math.PI / 2 : Math.PI / 2).translate(x, (CY + FY) / 2, (ZF + ZB) / 2); root.add(new THREE.Mesh(uvw(g, "z"), wallM)); });
    const floorT = canvasTex(512, 512, (g, s) => { g.fillStyle = "#2b333e"; g.fillRect(0, 0, s, s); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${rng() < 0.5 ? "255,255,255" : "0,0,0"},${rng() * 0.035})`; g.fillRect(rng() * s, rng() * s, 2 + rng() * 14, 2 + rng() * 14); } g.fillStyle = "rgba(0,0,0,.42)"; g.fillRect(0, 0, s, 4); g.fillRect(0, 0, 4, s); });
    floorT.wrapS = floorT.wrapT = THREE.RepeatWrapping; floorT.repeat.set(L / 30, (ZF - ZB) / 30);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(L, ZF - ZB), new THREE.MeshStandardMaterial({ map: floorT, roughness: 0.6, metalness: 0.3, envMapIntensity: 0.6 })); floor.rotation.x = -Math.PI / 2; floor.position.set(XM, FY, (ZF + ZB) / 2); root.add(floor);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(L, ZF - ZB), new THREE.MeshBasicMaterial({ color: 0x0b1017 })); ceil.rotation.x = Math.PI / 2; ceil.position.set(XM, CY, (ZF + ZB) / 2); root.add(ceil);
    // bay by bay: a pier on the back wall, a roof beam, a hanging lamp with its pool of light, and a drop from the wall pipes
    const pools = [], inRooms = (x) => ROOMS().some((r) => x > r.x0 - 6 && x < r.x1 + 6);
    for (let x = X0 + BAY / 2; x < X1; x += BAY) {
      put("dark", new THREE.BoxGeometry(4, CY - FY, 3), x - BAY / 2, (CY + FY) / 2, ZB + 1.5); put("dark", new THREE.BoxGeometry(2.4, 2.6, ZF - ZB), x - BAY / 2, CY - 1.3, (ZF + ZB) / 2);
      [-34, 62].forEach((z) => { put("dark", cyl(0.25, 6, 6), x, CY - 3, z); put("shade", new THREE.CylinderGeometry(1.2, 4.2, 2.2, 24, 1, true), x, CY - 6.6, z); put("lamp", new THREE.CircleGeometry(3.9, 24), x, CY - 7.6, z, Math.PI / 2); pools.push([x, z]); });
      if (!inRooms(x + 14)) { put("steel", cyl(0.7, 20 - FY), x + 14, (20 + FY) / 2, ZB + 3.2); put("brass", new THREE.TorusGeometry(1.5, 0.22, 8, 20), x + 14, 7, ZB + 4.6); put("brass", new THREE.BoxGeometry(2.8, 0.26, 0.26), x + 14, 7, ZB + 4.6); put("brass", new THREE.BoxGeometry(0.26, 2.8, 0.26), x + 14, 7, ZB + 4.6); }
    }
    // background pipework along the back wall, and the saddles the main sits on
    [[20, 1.6, "steel", 3.2], [24.6, 1.0, "brass", 2.6], [13, 0.8, "steel", 2.4]].forEach(([y, r, k, off]) => { put(k, cyl(r, L, 14), XM, y, ZB + off, 0, 0, Math.PI / 2); for (let x = X0 + 10; x < X1; x += 20) put("brass", new THREE.TorusGeometry(r + 0.16, 0.2, 8, 16), x, y, ZB + off, 0, Math.PI / 2); });
    for (let x = X0 + 10; x < X1; x += 20) { if (Math.abs(x - WX) < 44 || SX.some((s) => Math.abs(x - s) < 14) || Math.abs(x - STX) < 22) continue; put("dark", new THREE.BoxGeometry(1.1, MY - MR - FY, 1.6), x, (MY - MR + FY) / 2, 0); put("brass", new THREE.TorusGeometry(MR + 0.2, 0.26, 10, 28), x, MY, 0, 0, Math.PI / 2); }
    // the way in from the kitchen drain: a down pipe from the roof into the main. And the way out to the street: a riser at the far end, under a round of daylight.
    put("steel", cyl(MR + 0.3, CY - MY, 20), -52, (CY + MY) / 2, 0); put("brass", new THREE.SphereGeometry(MR + 1, 20, 14), -52, MY, 0); put("brass", new THREE.TorusGeometry(MR + 0.6, 0.36, 10, 28), -52, MY + 9, 0, Math.PI / 2);
    put("steel", cyl(MR + 0.3, CY - MY, 20), M5X[0] - 46, (CY + MY) / 2, 0); put("brass", new THREE.SphereGeometry(MR + 1, 20, 14), M5X[0] - 46, MY, 0); put("lamp", new THREE.RingGeometry(MR + 0.5, 9, 40), M5X[0] - 46, CY - 0.2, 0, Math.PI / 2);
    const M = { steel: mat.steel, brass: mat.brass, dark: new THREE.MeshStandardMaterial({ color: 0x232c38, roughness: 0.7, metalness: 0.3 }), lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.86, 0.66).multiplyScalar(0.8), side: THREE.DoubleSide }), shade: new THREE.MeshStandardMaterial({ color: 0x1a222e, roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide }) };
    for (const k in parts) root.add(new THREE.Mesh(mergeGeometries(parts[k]), M[k]));
    const pg = mergeGeometries(pools.map(([x, z]) => new THREE.CircleGeometry(36, 24).rotateX(-Math.PI / 2).translate(x, FY + 0.04, z))); root.add(new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ map: softTex, color: 0xffc98f, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false })));
  }
  function ROOMS() { return [0, 1, 2, 3].map((i) => { const x0 = WX - 46 + i * 30; /* the wall's piers stand in the gaps between the rooms */ return { x0, x1: x0 + 22, y0: 26, y1: 45, x: x0 + 11 }; }); }

  /* ================= the main ================= */
  // Water is a plain bright material with pulses of light that travel +x. Each stretch has its own brightness and its own clock, so one stretch can stand empty, run slow or flood.
  const waters = [], waterM = (color = WATER) => { const u = { uPh: { value: 0 }, uLit: { value: 1 } }, m = new THREE.MeshBasicMaterial({ color }); m.userData = u;
    m.onBeforeCompile = (s) => { s.uniforms.uPh = u.uPh; s.uniforms.uLit = u.uLit; s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vWx;").replace("#include <project_vertex>", "#include <project_vertex>\nvWx = (modelMatrix * vec4(transformed, 1.)).x;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vWx; uniform float uPh, uLit;").replace("#include <map_fragment>", "diffuseColor.rgb *= (.74 + .3 * pow(fract(vWx / 24. - uPh), 5.)) * uLit;"); }; waters.push(m); return m; };
  const wGeo = new THREE.CylinderGeometry(1, 1, 1, 14).rotateZ(Math.PI / 2), stretch = (a, b, m, r = MR * 0.66) => { const w = new THREE.Mesh(wGeo, m); w.scale.set(b - a, r, r); w.position.set((a + b) / 2, MY, 0); root.add(w); return w; };
  { const g = new THREE.Mesh(new THREE.CylinderGeometry(MR, MR, X1 - X0, 20, 1, true).rotateZ(Math.PI / 2), glass); g.position.set((X0 + X1) / 2, MY, 0); root.add(g); }
  const wMain = waterM(), wWorks = waterM(), wReq = waterM(), wCi = waterM(), wDone = waterM(), wNext = waterM();
  [[X0, QX - 34], [QX + 34, WX - 39.5], [WX + 39.5, CIX - 62], [CIX + 56, DX - 54], [DX + 54, NX - 64], [NX + 62, X1]].forEach(([a, b]) => stretch(a, b, wMain)); stretch(WX - 28.5, WX - 7.5, wWorks); stretch(WX + 7.5, WX + 28.5, wWorks); /* the main stops at a fitting on each tank wall */
  const sReq = stretch(QX - 34, QX + 34, wReq), sCi = stretch(CIX - 62, CIX + 56, wCi), sDone = stretch(DX - 54, DX + 54, wDone), sNext = stretch(NX - 64, NX + 62, wNext);
  const front = (w, a, f) => { w.scale.x = Math.max(f - a, 0.01); w.position.x = (a + f) / 2; }; // fill a stretch from a to f

  /* ================= what you click: the app's pages, hung on the main ================= */
  const scr = makeScreens(G), WS = 24, HS = 13.5, SY = MY + 1.6, ZS = 2.6, backM = new THREE.MeshStandardMaterial({ color: 0x0c1016, roughness: 0.4, metalness: 0.5 }), rimM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x4f8fd0).multiplyScalar(0.55) });
  const frame = (x, y, w, h) => { root.add(box(w + 0.9, h + 0.9, 0.7, backM, x, y, ZS - 0.4), box(w + 1.3, h + 1.3, 0.2, rimM, x, y, ZS - 0.86)); [-0.36, 0.36].forEach((k) => { const c = ring(MR + 0.5, 0.32, mat.brass); c.rotation.y = Math.PI / 2; c.position.set(x + (w + 0.9) * 0.5 * (k > 0 ? 1 : -1) + (k > 0 ? 1.1 : -1.1), MY, 0); root.add(c); }); };
  const hung = [scr.search(V(SX[0], SY, ZS), WS), scr.rule(V(SX[1], SY, ZS), WS), scr.ask(V(SX[2], SY, ZS), WS)]; hung.forEach((s) => frame(s.at.x, SY, WS, HS));
  const HI = 14.6, irisS = scr.iris(V(SX[3] + 3.4, SY + HS / 2 - HI / 2, ZS), (HI * 836) / 905); frame(irisS.at.x, irisS.at.y, irisS.ww, irisS.wh);
  const stS = [scr.waiting(V(STX - 15.1, MY + 1.2, ZS), 13.3), scr.failed(V(STX, MY + 1.2, ZS), 13.3), scr.empty(V(STX + 15.1, MY + 1.2, ZS), 13.3)]; stS.forEach((s) => frame(s.at.x, s.at.y, s.ww, s.wh));
  const sCam = (x) => { const d = WS / (0.775 * 2 * hf()), cy = SY + HS / 2 - 0.61 * d * vf; return [V(x, cy, ZS + d), V(x, cy, ZS)]; };

  /* ---- ask for a rule: four valves ---- */
  const QV = [-24, -8, 8, 24].map((dx, i) => { const hand = i === 1 || i === 2, g = new THREE.Group(); g.position.set(QX + dx, MY, 0); const body = new THREE.Mesh(new THREE.SphereGeometry(2.5, 28, 18), mat.brass); body.scale.set(0.8, 1, 1); g.add(body);
    [-2.1, 2.1].forEach((d) => { const f = ring(1.9, 0.32, mat.brass); f.rotation.y = Math.PI / 2; f.position.x = d; g.add(f); }); g.add(rod(V(0, 0, 0), V(0, 0, 3.8), 0.4, mat.steel, 12)); const w = wheel(3.5, hand ? mat.yellow : mat.steel, 6); w.position.z = 3.8; g.add(w); root.add(g); return { w, hand, x: QX + dx }; });
  const Q_T = [[0.5, 0.8, 0.85, 1.2], [1.2, 1.45, 1.75, 2.05], [2.05, 2.2, 2.3, 2.5], [2.5, 2.62, 2.62, 2.85]]; // per valve: water sets off, arrives, wheel starts, wheel done

  /* ================= the works: five tanks ================= */
  const works = new THREE.Group(); works.position.x = WX; root.add(works);
  const TANK = { page: [-34, 0, 5.5, 13, 0x2f9bff], server: [0, 0, 7.5, 17, 0x2fd4e6], claude: [34, 0, 5.5, 13, 0xe08a5b], files: [14, -26, 5.5, 11, 0x3ddc97], db: [-14, -26, 5.5, 11, 0xa98bff] }, tanks = {}, geo = {};
  const tankGeo = (r, h) => (geo[r + "_" + h] ||= { sh: new THREE.CylinderGeometry(r, r, h, 48, 1, true), w: new THREE.CylinderGeometry(r * 0.955, r * 0.955, 1, 48), dome: new THREE.SphereGeometry(r, 40, 14, 0, 6.2832, 0, Math.PI / 2), t: new THREE.TorusGeometry(r, 0.42, 12, 56), b: new THREE.CylinderGeometry(r * 1.14, r * 1.25, 2, 48) });
  const LINES = { q: [[-34, MY, 0], [0, MY, 0]], c: [[0, MY, 0], [34, MY, 0]], f: [[0, 8, 0], [14, 8, -26]], d: [[0, 8, 0], [-14, 8, -26]] }, flowM = glow(WATER, 0.3), shadeM = new THREE.MeshBasicMaterial({ map: softTex, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false });
  const P = (k, u, o = V()) => { const [a, b] = LINES[k]; return o.set(lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)); };
  let dbPipe = null;
  function cluster(parent, own) { // one works: five tanks and their pipes. The copies in milestone 5 share the water, so they light together.
    Object.entries(TANK).forEach(([k, [x, z, r, h, c]]) => { const q = tankGeo(r, h), g = new THREE.Group(); g.position.set(x, 0, z);
      const first = !tanks[k], Tk = (tanks[k] ||= { x, z, r, h, c: new THREE.Color(c), lv: 0.62, lit: 1, ws: [], pools: [], m: new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.08, transparent: true, opacity: 0.97, roughness: 0.3 }) });
      const sh = new THREE.Mesh(q.sh, glass); sh.position.y = h / 2; const w = new THREE.Mesh(q.w, Tk.m); Tk.ws.push(w); const dome = new THREE.Mesh(q.dome, glass); dome.scale.y = 0.5; dome.position.y = h; g.add(sh, w, dome);
      [0, h].forEach((y) => { const t = new THREE.Mesh(q.t, mat.brass); t.rotation.x = Math.PI / 2; t.position.y = y; g.add(t); }); const b = new THREE.Mesh(q.b, mat.steel); b.position.y = -1; g.add(b);
      const sd = new THREE.Mesh(new THREE.CircleGeometry(r * 2.1, 24), shadeM); sd.rotation.x = -Math.PI / 2; sd.position.y = FY + 0.05; g.add(sd);
      const p = pool(r * 3.4, c, 0.5); p.position.y = FY + 0.07; g.add(p); Tk.pools.push(p); parent.add(g); if (first) Tk.g = g; });
    ["f", "d"].forEach((k) => { const [a0, b0] = LINES[k], A0 = V(...a0), B0 = V(...b0), d = B0.clone().sub(A0).normalize(), a = A0.clone().addScaledVector(d, 7.5), b = B0.clone().addScaledVector(d, -5.5), parent0 = parent; if (k === "d") { parent = new THREE.Group(); parent0.add(parent); if (parent0 === works) dbPipe = parent; } parent.add(rod(a, b, 1.25, glass, 16), rod(a, b, 0.75, flowM, 12)); /* from the server's wall to the small tank's wall, a fitting at each end */
      [a, b].forEach((p) => { const f = ring(1.5, 0.3, mat.brass); f.position.copy(p); f.quaternion.setFromUnitVectors(V(0, 0, 1), d); parent.add(f); }); parent = parent0; });
    [-39.5, -28.5, -7.5, 7.5, 28.5, 39.5].forEach((x) => { const f = ring(MR + 0.35, 0.34, mat.brass); f.rotation.y = Math.PI / 2; f.position.set(x, MY, 0); parent.add(f); });
    if (!own) ["q", "c"].forEach((k) => { const [a, b] = LINES[k]; parent.add(rod(V(...a), V(...b), 1.25, glass, 16), rod(V(...a), V(...b), 0.75, flowM, 12)); }); // a copy brings its own stretch of main
  }
  cluster(works, true);
  const BRK = [{ line: "q", u: 0.56 }, { line: "d", u: 0.66 }, { line: "c", u: 0.62 }].map((b) => ({ ...b, at: P(b.line, b.u).clone(), w: P(b.line, b.u).clone().add(V(WX, 0, 0)) }));
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1.15, 20, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.6, 1.6), depthTest: false })); ball.renderOrder = 30; ball.scale.setScalar(1.5); ball.visible = false; /* the white drop is always drawn in front of the tanks */ works.add(ball);
  const LEGS = [["q", 0, 1], ["c", 0, 1], ["c", 1, 0], ["f", 0, 1], ["f", 1, 0], ["c", 0, 1], ["c", 1, 0], ["q", 1, 0]]; // page > server > Claude > server > rule files > server > Claude > server > page

  /* ---- 172 lamps, one per server test ---- */
  const LN = 172, PER = 86, lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.54, 14, 10), new THREE.MeshBasicMaterial(), LN), lampP = [], lampS = new Float32Array(LN), lampC = Array.from({ length: LN }, () => new THREE.Color(0x1a2230));
  { const o = new THREE.Object3D(); for (let i = 0; i < LN; i++) { const row = Math.floor(i / PER), a = Math.PI * (0.07 + (0.86 * (i % PER)) / (PER - 1)), r = 52 + row * 3.8; lampP.push(V(Math.cos(a) * -r, FY + 0.5, Math.sin(a) * r * 0.6 + 2)); o.position.copy(lampP[i]); o.scale.setScalar(0.001); o.updateMatrix(); lamps.setMatrixAt(i, o.matrix); lamps.setColorAt(i, lampC[i]); } lamps.frustumCulled = false; works.add(lamps); }
  const C_OFF = new THREE.Color(0x1a2230), C_OK = new THREE.Color(0x1fb873).multiplyScalar(1.5), C_BAD = new THREE.Color(1, 0.02, 0.05).multiplyScalar(1.15), C_NEW = new THREE.Color(0xf5c451), T_FIX = 10, lm = new THREE.Matrix4(), lq = new THREE.Quaternion(), ls = V();
  function paintLamps(fn, dt) { // fn(i) -> [color, size]
    for (let i = 0; i < LN; i++) { const [c, s] = fn(i); lampC[i].lerp(c, 1 - Math.exp(-14 * dt)); lampS[i] += (s - lampS[i]) * (1 - Math.exp(-12 * dt)); lm.compose(lampP[i], lq, ls.setScalar(Math.max(lampS[i], 0.001))); lamps.setMatrixAt(i, lm); lamps.setColorAt(i, lampC[i]); }
    lamps.instanceMatrix.needsUpdate = true; lamps.instanceColor.needsUpdate = true; }

  /* ---- the burst (kept as it was: the strain, the bang, the crown of water, the red lamps) ---- */
  const burstG = new THREE.Group(); works.add(burstG);
  const U = { uT: T, uP: { value: 0 } };
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 1.25, 1, 48, 24, true), new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: "uniform float uT; varying vec2 vUv; void main(){ vUv = uv; vec3 p = position; float y = uv.y; p.x += sin(y*9. - uT*17.)*.22*y; p.z += cos(y*7. - uT*13.)*.22*y; gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.); }",
    fragmentShader: "uniform float uT,uP; varying vec2 vUv; void main(){ float s = .5 + .5*sin(vUv.x*56. + sin(vUv.y*11. - uT*19.)*2.4); float s2 = .5 + .5*sin(vUv.x*23. - vUv.y*6. + uT*9.); float a = pow(clamp(1. - vUv.y, 0., 1.), 1.25) * (.3 + .5*s*s + .3*s2) * clamp(uP, 0., 1.); gl_FragColor = vec4(mix(vec3(.35,.68,1.), vec3(.8,.92,1.), s*.5 + .1) * a * .5, a); }" }));
  jet.geometry.translate(0, 0.5, 0); burstG.add(jet);
  const crownPts = Array.from({ length: 30 }, (_, i) => { const t = i / 29; return new THREE.Vector2(1 + 19 * Math.pow(t, 0.9), t < 0.3 ? 1 - Math.pow((0.3 - t) / 0.3, 2) : 1 - 1.34 * Math.pow((t - 0.3) / 0.7, 2)); });
  const crown = new THREE.Mesh(new THREE.LatheGeometry(crownPts, 64), new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: "uniform float uT,uP; varying vec2 vUv; void main(){ float s = .5 + .5*sin(vUv.x*150. + sin(vUv.y*13. - uT*15.)*2.6); float g = smoothstep(.2, .62, .5 + .5*sin(vUv.x*38. + uT*2.4 + vUv.y*7.)); float ends = smoothstep(0., .08, vUv.y) * (1. - smoothstep(.8, 1., vUv.y)); float a = (.18 + .82*s*s) * (.35 + .65*g) * ends * clamp(uP, 0., 1.) * .4; gl_FragColor = vec4(mix(vec3(.25,.55,1.), vec3(.7,.88,1.), s*.5) * a, a); }" })); burstG.add(crown);
  const gap = new THREE.Group(); { const sl = new THREE.Mesh(new THREE.CylinderGeometry(MR + 0.1, MR + 0.1, 3.4, 20), new THREE.MeshBasicMaterial({ color: 0x05070b })); sl.rotation.z = Math.PI / 2; gap.add(sl); [-1, 1].forEach((d) => { const f = ring(1.9, 0.34, mat.brass); f.rotation.y = Math.PI / 2 + d * 0.5; f.position.set(d * 2.3, 0.3, 0); gap.add(f); const j = new THREE.Mesh(new THREE.ConeGeometry(1.6, 1.6, 9, 1, true), glass); j.rotation.z = d * Math.PI / 2; j.position.x = d * 1.5; gap.add(j); }); burstG.add(gap); }
  const core = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 1.15, 1, 28, 1, true), new THREE.MeshBasicMaterial({ color: 0x5aa6f0, transparent: true, opacity: 0.6, depthWrite: false })); core.geometry.translate(0, 0.5, 0); burstG.add(core);
  const SN = 3200, sp = new Float32Array(SN * 3), sv = new Float32Array(SN * 3), sl = new Float32Array(SN).fill(9), ss = new Float32Array(SN), sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(sp, 3)); sg.setAttribute("aS", new THREE.BufferAttribute(ss, 1));
  const spray = new THREE.Points(sg, new THREE.ShaderMaterial({ uniforms: { map: { value: dotTex }, uK: { value: 1 }, uPt: PT }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "attribute float aS; uniform float uK, uPt; varying float vA; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * mv; gl_PointSize = aS * uK * uPt / -mv.z; vA = clamp(aS, 0., 1.); }",
    fragmentShader: "uniform sampler2D map; varying float vA; void main(){ float a = texture2D(map, gl_PointCoord).a; gl_FragColor = vec4(vec3(.4,.68,1.) * a * .55, a * vA); }" })); spray.frustumCulled = false; burstG.add(spray);
  const MN = 46, mp = new Float32Array(MN * 3), ml = new Float32Array(MN).fill(9), mz = new Float32Array(MN), mg = new THREE.BufferGeometry(); mg.setAttribute("position", new THREE.BufferAttribute(mp, 3)); mg.setAttribute("aS", new THREE.BufferAttribute(mz, 1));
  const mist = new THREE.Points(mg, new THREE.ShaderMaterial({ uniforms: { map: { value: softTex }, uK: { value: 1 }, uPt: PT }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "attribute float aS; uniform float uK, uPt; varying float vA; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * mv; gl_PointSize = abs(aS) * uK * uPt / -mv.z; vA = aS; }",
    fragmentShader: "uniform sampler2D map; varying float vA; void main(){ float a = texture2D(map, gl_PointCoord).a; gl_FragColor = vec4(vec3(.5,.72,1.) * a * .16, a * .2); }" })); mist.frustumCulled = false; burstG.add(mist);
  const puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: "uniform float uT; varying vec2 vUv; void main(){ float r = distance(vUv, vec2(.5))*2.; float w = .5 + .5*sin(r*26. - uT*7.); float a = (1. - smoothstep(.8, 1., r)) * (.2 + .3*w*w*clamp(1.-r, 0., 1.)); gl_FragColor = vec4(vec3(.35,.62,1.)*a*1.6, a); }" })); puddle.rotation.x = -Math.PI / 2; burstG.add(puddle);
  const bulge = new THREE.Mesh(new THREE.SphereGeometry(1.7, 24, 16), glow(WATER, 0.7)); burstG.add(bulge);
  const shards = Array.from({ length: 9 }, (_, i) => { const m = i < 5 ? new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.3, 8, 10, 1.2 + rng()), mat.brass) : box(0.9 + rng(), 0.16, 0.7 + rng(), mat.steel); m.userData = { v: V((rng() - 0.5) * 34, 18 + rng() * 26, 6 + rng() * 22), w: V(rng() * 9, rng() * 9, rng() * 9) }; burstG.add(m); return m; });
  const leakG = new THREE.Group(); leakG.visible = false; works.add(leakG);
  const drip = new THREE.Mesh(new THREE.SphereGeometry(0.75, 18, 14), new THREE.MeshBasicMaterial({ color: 0xa9dcff })), puddle2 = new THREE.Mesh(new THREE.PlaneGeometry(17, 17), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: "varying vec2 vUv; void main(){ vec2 p = vUv * 2. - 1.; float a = atan(p.y, p.x); float r = length(p) / (.74 * (1. + .13 * sin(a * 3. + 1.) + .08 * sin(a * 5. + 2.3) + .04 * sin(a * 9.))); float al = smoothstep(1., .62, r); vec3 c = vec3(.07, .2, .38) + vec3(.16, .3, .46) * smoothstep(-.9, .9, p.y) * .55; c += vec3(.55, .7, .9) * exp(-pow(length((p - vec2(.05, .2)) * vec2(1.3, 2.6)), 2.)) * .3; gl_FragColor = vec4(c, al * .93); }" })), ripple = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 32), new THREE.MeshBasicMaterial({ color: 0xd6efff, transparent: true, opacity: 0 }));
  const clamp = new THREE.Mesh(new THREE.CylinderGeometry(MR + 0.75, MR + 0.75, 3.6, 28), mat.brass); clamp.rotation.z = Math.PI / 2;
  { puddle2.rotation.x = ripple.rotation.x = -Math.PI / 2; puddle2.position.set(0.2, FY - MY + 0.09, 1.2);  ripple.position.set(0.2, FY - MY + 0.12, 1.2);
    const crack = new THREE.Mesh(new THREE.CylinderGeometry(MR + 0.12, MR + 0.12, 0.7, 20), new THREE.MeshBasicMaterial({ color: 0x05070b })); crack.rotation.z = Math.PI / 2; leakG.add(crack, drip, puddle2, ripple, clamp);
    [-1, 1].forEach((d) => { const f = ring(MR + 0.5, 0.36, mat.brass); f.rotation.y = Math.PI / 2 + d * 0.16; f.rotation.z = d * 0.1; f.position.set(d * 0.95, d * 0.12, 0); leakG.add(f); }); }
  let emitAcc = 0;
  function gush(B, dir, power, dt) {
    emitAcc += power * 900 * dt; let n = Math.floor(emitAcc); emitAcc -= n;
    for (let i = 0; i < SN; i++) { const j = i * 3;
      if (sl[i] > 2.4) { if (n > 0) { n--; sl[i] = 0; const th = rng() * 6.283, sp0 = Math.pow(rng(), 0.6) * 0.42, v = 26 + rng() * 26; sp[j] = B.x; sp[j + 1] = B.y + 0.6; sp[j + 2] = B.z;
          sv[j] = (dir.x + Math.cos(th) * sp0) * v; sv[j + 1] = (dir.y + (rng() - 0.3) * 0.2) * v; sv[j + 2] = (dir.z + Math.sin(th) * sp0) * v; ss[i] = 0.7 + rng() * rng() * 2.6; } else ss[i] = 0; continue; }
      sl[i] += dt; sv[j + 1] -= 64 * dt; sp[j] += sv[j] * dt; sp[j + 1] += sv[j + 1] * dt; sp[j + 2] += sv[j + 2] * dt;
      if (sp[j + 1] < FY + 0.2) { sp[j + 1] = FY + 0.2; sv[j + 1] *= -0.22; sv[j] *= 0.45; sv[j + 2] *= 0.45; sl[i] = Math.max(sl[i], 1.9); } if (sl[i] > 1.9) ss[i] *= Math.exp(-5 * dt); }
    sg.attributes.position.needsUpdate = true; sg.attributes.aS.needsUpdate = true;
    for (let i = 0; i < MN; i++) { const j = i * 3; if (ml[i] > 2.6) { if (rng() < power * dt * 26) { ml[i] = 0; mp[j] = B.x + (rng() - 0.5) * 5; mp[j + 1] = B.y + 3 + rng() * 9; mp[j + 2] = B.z + 2 + rng() * 6; } else { mz[i] = 0; continue; } }
      ml[i] += dt; mp[j + 1] += dt * 2.2; mp[j] += dt * (i % 2 ? 1.6 : -1.6); mz[i] = (9 + ml[i] * 9) * Math.sin(Math.min(1, ml[i] / 2.6) * Math.PI); }
    mg.attributes.position.needsUpdate = true; mg.attributes.aS.needsUpdate = true;
  }
  const clearGush = () => { sl.fill(9); ss.fill(0); ml.fill(9); mz.fill(0); sp.fill(-999); sg.attributes.position.needsUpdate = sg.attributes.aS.needsUpdate = mg.attributes.aS.needsUpdate = true; emitAcc = 0; };

  /* ---- the pipeline, done before you ask: a reservoir that has already filled the rule files ---- */
  const RES = { x: 96, z: -42, r: 18, h: 30 }, resM = new THREE.MeshStandardMaterial({ color: 0x3ddc97, emissive: 0x2fcf86, emissiveIntensity: 0.1, transparent: true, opacity: 0.97, roughness: 0.3 }), resFlow = glow(0x3ddc97, 0.2), resPool = pool(RES.r * 3, 0x3ddc97, 0.2);
  { const g = new THREE.Group(); g.position.set(RES.x, 0, RES.z); const { r, h } = RES; const sh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 64, 1, true), glass); sh.position.y = h / 2;
    const w = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.97, r * 0.97, h * 0.8, 64), resM); w.position.y = h * 0.4; const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 14, 0, 6.2832, 0, Math.PI / 2), glass); dome.scale.y = 0.35; dome.position.y = h; g.add(sh, w, dome);
    [0, h * 0.5, h].forEach((y) => { const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.7, 12, 72), mat.brass); t.rotation.x = Math.PI / 2; t.position.y = y; g.add(t); });
    const b = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.08, r * 1.14, 2.4, 64), mat.steel); b.position.y = -1.2; g.add(b); resPool.position.y = FY + 0.06; g.add(resPool); works.add(g);
    const a = V(RES.x - r * 0.86, 6, RES.z + r * 0.4), e = V(14 + 4.4, 6, -26 - 1.6); a.addScaledVector(a.clone().sub(e).normalize(), -1.5); /* stop at the big tank's wall */ works.add(rod(a, e, 2.1, glass, 20), rod(a, e, 1.35, resFlow, 14)); [a, e].forEach((p) => { const f = ring(2.5, 0.5, mat.brass); f.position.copy(p); f.quaternion.setFromUnitVectors(V(0, 0, 1), e.clone().sub(a).normalize()); works.add(f); });
    [0.25, 0.75].forEach((u) => { const f = ring(2.3, 0.34, mat.brass); f.position.lerpVectors(a, e, u); f.quaternion.setFromUnitVectors(V(0, 0, 1), e.clone().sub(a).normalize()); works.add(f); }); }

  /* ---- the code: four rooms above the works, one for each job ---- */
  let roomCur; const rooms = ROOMS().map((r, i) => { const c = [0x5aa9ff, 0x45d6e6, 0x47d99a, 0xf1cf8d][i], w = r.x1 - r.x0, h = r.y1 - r.y0, D = 16;
    const bg = new THREE.BoxGeometry(w, h, D), cc = new Float32Array(bg.attributes.position.count * 3), n = bg.attributes.normal; for (let j = 0; j < n.count; j++) { const k = n.getY(j) > 0.5 ? 0.5 : n.getY(j) < -0.5 ? 1 : Math.abs(n.getX(j)) > 0.5 ? 0.62 : 0.8; cc.set([k, k, k], j * 3); } bg.setAttribute("color", new THREE.BufferAttribute(cc, 3));
    const shellM = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }), shell = new THREE.Mesh(bg, shellM); shell.position.set(r.x, (r.y0 + r.y1) / 2, ZB - D / 2); root.add(shell);
    const g = new THREE.Group(); g.position.set(r.x, r.y0, ZB - 7); root.add(g); const im = new THREE.MeshBasicMaterial({ color: 0xffffff }); let inst = null;
    if (i === 0) { const t = canvasTex(512, 352, (x) => { x.fillStyle = "#0e131c"; x.fillRect(0, 0, 512, 352); x.fillStyle = "#1b2433"; x.fillRect(0, 0, 512, 44); x.fillStyle = "#3ddc97"; x.beginPath(); x.arc(28, 22, 9, 0, 7); x.fill(); x.fillStyle = "#e7ebf3"; x.fillRect(40, 92, 300, 26); x.fillStyle = "#3ddc97"; x.fillRect(40, 132, 230, 26); x.fillStyle = "#56627a"; [190, 214, 238].forEach((y) => x.fillRect(40, y, 250, 10)); x.fillStyle = "#3ddc97"; x.fillRect(40, 280, 120, 40); x.strokeStyle = "#ff6b6b"; x.lineWidth = 12; x.beginPath(); x.arc(400, 200, 72, 0, 7); x.stroke(); }); im.map = t; g.add(new THREE.Mesh(new THREE.PlaneGeometry(13.4, 9.2), im).translateY(8)); }
    if (i === 1) { const tk = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 8.4, 32), im); tk.position.y = 6.2; g.add(tk); [2.2, 10.2].forEach((y) => { const t = new THREE.Mesh(new THREE.TorusGeometry(3.5, 0.3, 8, 32), mat.brass); t.rotation.x = Math.PI / 2; t.position.y = y; g.add(t); }); g.add(rod(V(0, 0, 0), V(0, 2, 0), 0.8, mat.steel, 10)); }
    if (i === 2) { inst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.36, 10, 8), im, 172); const o = new THREE.Object3D(); for (let j = 0; j < 172; j++) { const r = Math.floor(j / 22), n = r === 7 ? 18 : 22; o.position.set(((j % 22) - (n - 1) / 2) * 0.79, 2.6 + r * 1.29, 0); /* 7 rows of 22 and one of 18 */ o.updateMatrix(); inst.setMatrixAt(j, o.matrix); } g.add(inst); }
    if (i === 3) { inst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.62, 12, 10), im, 10); const o = new THREE.Object3D(); for (let j = 0; j < 10; j++) { o.position.set(((j % 5) - 2) * 2.5 - 2.5, 5 + Math.floor(j / 5) * 2.6, 0); o.updateMatrix(); inst.setMatrixAt(j, o.matrix); } g.add(inst); roomCur = cursor(1.5); roomCur.position.set(6.4, 9.6, 1); roomCur.visible = false; g.add(roomCur); }
    const spill = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.9, h * 2.2), new THREE.MeshBasicMaterial({ map: softTex, color: c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); spill.position.set(r.x, (r.y0 + r.y1) / 2, ZB + 0.6); root.add(spill);
    // the frame of the opening, the walkway under it, and the pipe that comes up into the room
    [[w + 1.4, 0.7, 0, h / 2 + 0.35], [w + 1.4, 0.7, 0, -h / 2 - 0.35], [0.7, h, -w / 2 - 0.35, 0], [0.7, h, w / 2 + 0.35, 0]].forEach(([a, b, dx, dy]) => root.add(box(a, b, 1.2, mat.steel, r.x + dx, (r.y0 + r.y1) / 2 + dy, ZB + 0.4)));
    root.add(rod(V(r.x, 24.6, ZB + 2.6), V(r.x, r.y0 + 0.2, ZB - 6), 0.6, mat.brass, 10));
    return { ...r, c: new THREE.Color(c), shellM, im, spill, lit: 0, tint: i === 0 ? 0xffffff : c }; });
  { const r = ROOMS(), a = r[0].x0 - 3, b = r[3].x1 + 3; root.add(box(b - a, 0.6, 5, mat.dark, (a + b) / 2, 25.2, ZB + 2.5), rod(V(a, 28.4, ZB + 4.8), V(b, 28.4, ZB + 4.8), 0.16, mat.steel, 6)); for (let x = a; x <= b + 0.1; x += (b - a) / 12) root.add(rod(V(x, 25.4, ZB + 4.8), V(x, 28.4, ZB + 4.8), 0.12, mat.steel, 6)); }
  function cursor(k) { const s = new THREE.Shape([[0, 0], [0, -3.4], [0.85, -2.65], [1.5, -3.95], [2.1, -3.65], [1.45, -2.4], [2.55, -2.4]].map((p) => new THREE.Vector2(p[0] * k, p[1] * k))), g = new THREE.Group();
    const w = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.5, 1.5), side: THREE.DoubleSide })), d = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshBasicMaterial({ color: 0x05070b, side: THREE.DoubleSide })); d.scale.setScalar(1.22); d.position.set(-0.22 * k, 0.3 * k, -0.06); g.add(d, w); return g; }

  /* ---- the API: the stretch of main between the page and the server ---- */
  const apiDrops = [0xffffff, 0x9fd4ff, 0x9fd4ff, 0xffffff, 0x8b9bb4].map((c, i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(i === 4 ? 0.62 : 1.0, 20, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i === 4 ? 1 : 1.7) })); m.visible = false; works.add(m); return m; });
  const API_T = [0.7, 1.35, 1.7, 2.05, 2.4], API_D = 0.75, API_LOOP = 6.5, AX0 = -27, AX1 = -8.6; // when each drop sets off: the question, then tool, visit, text, done

  /* ================= the tools: Iris between two taps ================= */
  const MZ = 10, mcpG = new THREE.Group(); mcpG.position.set(MX, 0, MZ); root.add(mcpG); /* the taps stand in front of the main, each on a short branch from it */
  const taps = [-1, 1].map((s) => { const g = new THREE.Group(); g.position.x = s * 23; mcpG.add(g);
    g.add(rod(V(0, FY, 0), V(0, 15, 0), 1.25, mat.brass, 20), rod(V(0, MY, -MZ), V(0, MY, 0), 0.9, mat.brass, 14)); { const f = ring(MR + 0.3, 0.32, mat.brass); f.position.set(0, MY, -MZ + MR); g.add(f); } const c = new THREE.QuadraticBezierCurve3(V(0, 15, 0), V(0, 22, 0), V(-s * 7, 20.5, 0)), c2 = new THREE.QuadraticBezierCurve3(V(-s * 7, 20.5, 0), V(-s * 10.5, 19.6, 0), V(-s * 10.5, 16, 0));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(c, 20, 1.25, 16), mat.brass), new THREE.Mesh(new THREE.TubeGeometry(c2, 20, 1.25, 16), mat.brass)); const lip = ring(1.35, 0.3, mat.brass); lip.rotation.x = Math.PI / 2; lip.position.set(-s * 10.5, 16, 0); g.add(lip);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.1, 1.6, 28), mat.steel); base.position.y = FY + 0.8; g.add(base); g.add(rod(V(0, 10, 0), V(0, 10, 3), 0.3, mat.steel, 10)); const w = wheel(3, mat.brass, 5); w.position.set(0, 10, 3); g.add(w);
    const WYT = FY + 1.72, st = makeFall({ drop: 15.8 - WYT, r0: 0.95, r1: 0.55, rings: 4.3, c0: [0.5, 0.78, 1], c1: [0.1, 0.42, 0.95], ringC: [0.82, 0.93, 1], order: 2 }); st.group.position.set(-s * 10.5, WYT, 0); g.add(st.group);
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 4.4, 1.6, 48, 1, true), mat.steel); basin.position.set(-s * 10.5, FY + 0.8, 0); const rim = new THREE.Mesh(new THREE.TorusGeometry(5.1, 0.2, 10, 56), mat.steel); rim.rotation.x = Math.PI / 2; rim.position.set(-s * 10.5, FY + 1.6, 0); /* brim full: the water stands level with the rim, so the landing is in plain view from the low camera */
    const wat = new THREE.Mesh(new THREE.CircleGeometry(5.0, 48), new THREE.MeshStandardMaterial({ color: 0x1f6fd0, emissive: WATER, emissiveIntensity: 0.22, roughness: 0.12, metalness: 0.2 })); wat.rotation.x = -Math.PI / 2; wat.position.set(-s * 10.5, FY + 1.7, 0); wat.renderOrder = 1; g.add(basin, rim, wat);
    const p = pool(15, 0x2f9bff, 0); p.position.set(-s * 10.5, FY + 0.06, 0); g.add(p); return { g, w, st }; });
  const plug = new THREE.Group(); { const o = taps[1].g; o.add(rod(V(0, 1.2, 0), V(6, 1.2, 0), 0.9, mat.brass, 14)); const f = ring(1.25, 0.34, mat.brass); f.rotation.y = Math.PI / 2; f.position.set(6, 1.2, 0); o.add(f);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 2.2, 18), mat.steel); cuff.rotation.z = Math.PI / 2; const hose = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(1, 0, 0), V(6, -0.3, 0.6), V(10, -1.6, 2), V(15, -2.6, 5), V(19, -2.7, 12), V(21, -2.7, 40), V(22, -2.7, 160)]), 80, 0.75, 10), mat.dark); plug.add(cuff, hose); plug.position.set(9, 1.2, 0); o.add(plug); }

  /* ================= three ways we check it: three stages of one pipe rig ================= */
  const rigs = []; { const part = (g, x, y, z, w = true) => { const b = new THREE.Mesh(new THREE.SphereGeometry(1.5, 20, 14), mat.brass); b.scale.x = 0.8; b.position.set(x, y, z); g.add(b); [-1.3, 1.3].forEach((d) => { const f = ring(1.15, 0.22, mat.brass); f.rotation.y = Math.PI / 2; f.position.set(x + d, y, z); g.add(f); }); g.add(rod(V(x - 3.2, y, z), V(x + 3.2, y, z), 0.8, mat.steel, 12)); let wh = null; if (w) { g.add(rod(V(x, y, z), V(x, y, z + 2.2), 0.22, mat.steel, 8)); wh = wheel(1.8, mat.steel, 5); wh.position.set(x, y, z + 2.2); g.add(wh); } return wh; };
    const bench = (g, w) => { g.add(box(w, 0.6, 8, mat.dark, 0, 3.3, 9)); [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => g.add(box(0.6, 3.3 - FY, 0.6, mat.dark, a * (w / 2 - 0.6), (3.3 + FY) / 2, 9 + b * 3.2))); };
    const RS = 2.1, mk = (dx, c) => { const g = new THREE.Group(); g.position.set(TX + dx, MY * (1 - RS), 0); g.scale.setScalar(RS); root.add(g); /* grown about the height of the main, so the third rig still meets it */ const lampM = new THREE.MeshBasicMaterial({ color: 0x1a2230 }), l = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 12), lampM), p = pool(20, c, 0); p.position.set(0, (FY + 0.06 - MY * (1 - RS)) / RS, 9); g.add(p); const r = { g, lampM, l, p, on: 0 }; rigs.push(r); return r; };
    const a = mk(-47, GREEN); bench(a.g, 9); a.ws = [part(a.g, 0, 5.2, 9)]; a.g.add(box(4, 0.5, 3, mat.steel, 0, 3.85, 9)); a.l.position.set(0, 10.5, 9); a.g.add(a.l, rod(V(4.6, 3.6, 6), V(4.6, 10.5, 6), 0.14, mat.steel, 6), rod(V(4.6, 10.5, 6), V(0, 10.5, 9), 0.14, mat.steel, 6));
    const b = mk(-12, GREEN); bench(b.g, 19); b.ws = [-5.4, 0, 5.4].map((x) => part(b.g, x, 5.2, 9)); [-2.7, 2.7].forEach((x) => { const f = ring(1.25, 0.3, mat.brass); f.rotation.y = Math.PI / 2; f.position.set(x, 5.2, 9); b.g.add(f); }); [-8.4, 8.4].forEach((x) => b.g.add(box(1, 1.2, 2.4, mat.steel, x, 3.9, 9))); b.l.position.set(0, 10.5, 9); b.g.add(b.l, rod(V(0, 6.7, 9), V(0, 10.5, 9), 0.14, mat.steel, 6));
    // the whole rig, plumbed into the main, with water through it and a cursor turning its valve
    const c = mk(36, WATER), wm = waterM(); c.wm = wm; const loop = new THREE.CatmullRomCurve3([V(-10.4, MY, 0.7), V(-10.4, MY, 3), V(-10.3, MY + 1.1, 6), V(-9.5, MY + 4, 8.4), V(-7.8, MY + 6.1, 9), V(-5.6, MY + 6.4, 9), V(0, MY + 6.4, 9), V(5.6, MY + 6.4, 9), V(7.8, MY + 6.1, 9), V(9.5, MY + 4, 8.4), V(10.3, MY + 1.1, 6), V(10.4, MY, 3), V(10.4, MY, 0.7)], false, "centripetal");
    c.g.add(new THREE.Mesh(new THREE.TubeGeometry(loop, 120, 1.05, 14), glass), new THREE.Mesh(new THREE.TubeGeometry(loop, 120, 0.62, 10), wm)); c.wheel = part(c.g, 0, MY + 6.4, 9); [-10.4, 10.4].forEach((x) => { const f = ring(1.2, 0.3, mat.brass); f.position.set(x, MY, 0.95); c.g.add(f); }); /* a collar where each end joins the main */
    { const fl = (FY - MY * (1 - RS)) / RS; c.g.add(rod(V(-5.6, fl, 9), V(-5.6, MY + 4.1, 9), 0.4, mat.steel, 12), box(3.4, 0.35, 3.4, mat.steel, -5.6, fl + 0.17, 9), box(4.2, 0.3, 4.2, mat.steel, -5.6, MY + 3.95, 9)); } /* the small tank stands on a post */
    const tk = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 4.6, 24), glass), tw = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 2.6, 24), glow(WATER, 0.5)); tk.position.set(-5.6, MY + 6.4, 9); tw.position.set(-5.6, MY + 5.4, 9); c.g.add(tk, tw); [MY + 4.1, MY + 8.7].forEach((y) => { const t = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.2, 8, 24), mat.brass); t.rotation.x = Math.PI / 2; t.position.set(-5.6, y, 9); c.g.add(t); });
    c.cur = cursor(1.05); c.g.add(c.cur); c.click = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.4, 1.4), transparent: true, opacity: 0, depthWrite: false })); c.click.position.set(0, MY + 6.4, 11.6); c.g.add(c.click); c.l.position.set(5.6, MY + 10.2, 9); c.g.add(c.l, rod(V(5.6, MY + 6.4, 9), V(5.6, MY + 10.2, 9), 0.14, mat.steel, 6)); }

  /* ================= CI: 14 valves on the main ================= */
  const CVX = [...Array.from({ length: 8 }, (_, i) => -57 + i * 5.4), -8, -1.6, 10.5, 16.9, 31, 41], CEND = 52, CI_T0 = 0.75, CI_LEN = 1.45, ciOpen = (i) => CI_T0 + (CI_END[i] / CI_END[13]) * CI_LEN; let ciFront = -62;
  const ciV = CVX.map((x, i) => { const k = i > 11 ? 1.45 : i > 7 ? 1.12 : 1, g = new THREE.Group(); g.position.set(CIX + x, MY, 0); g.scale.setScalar(k); const b = new THREE.Mesh(new THREE.SphereGeometry(2.1, 20, 14), mat.brass); b.scale.x = 0.8; g.add(b, rod(V(0, 0, 0), V(0, 0, 3), 0.3, mat.steel, 8));
    const w = wheel(2.45, mat.steel, 5); w.position.z = 3; g.add(w); const l = new THREE.Mesh(new THREE.SphereGeometry(0.9, 14, 10), new THREE.MeshBasicMaterial({ color: 0x1a2230 })); l.position.y = 4.6; g.add(l); const p = pool(i > 11 ? 10 : 7, GREEN, 0); p.position.set(0, (FY - MY + 0.06) / k, 5 / k); g.add(p); root.add(g); return { w, l, x, p }; });
  const ciEnd = new THREE.Mesh(new THREE.SphereGeometry(1.5, 20, 14), new THREE.MeshBasicMaterial({ color: 0x1a2230 })); ciEnd.visible = false; /* 14 lamps, one for each check, and no more */ ciEnd.position.set(CIX + CEND, MY + 5.4, 0); root.add(ciEnd, rod(V(CIX + CEND, MY, 0), V(CIX + CEND, MY + 4, 0), 0.3, mat.steel, 8)); { const f = ring(MR + 0.5, 0.4, mat.brass); f.rotation.y = Math.PI / 2; f.position.set(CIX + CEND, MY, 0); root.add(f); }

  /* ================= milestone 4, all running: four big valves, and the water let through ================= */
  const DVX = [-42, -14, 14, 42], D_T = (i) => 0.7 + i * 0.32, D_ALL = D_T(3) + 0.5;
  const dV = DVX.map((dx, i) => { const g = new THREE.Group(); g.position.set(DX + dx, MY, 0); const body = new THREE.Mesh(new THREE.SphereGeometry(3.6, 28, 18), mat.brass); body.scale.set(0.8, 1, 1); g.add(body); [-3, 3].forEach((d) => { const f = ring(2.5, 0.44, mat.brass); f.rotation.y = Math.PI / 2; f.position.x = d; g.add(f); });
    g.add(rod(V(0, 0, 0), V(0, 0, 5.4), 0.55, mat.steel, 12), rod(V(0, 3, 0), V(0, 9.4, 0), 0.4, mat.steel, 10)); const w = wheel(5.6, mat.brass, 6); w.position.z = 5.4; g.add(w);
    const l = new THREE.Mesh(new THREE.SphereGeometry(1.5, 20, 14), new THREE.MeshBasicMaterial({ color: 0x1a2230 })); l.position.y = 10.6; g.add(l); const p = pool(22, 0x4fb4ff, 0); p.position.set(0, FY - MY + 0.07, 6); g.add(p);
    const rp = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 0.85, 1.3), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })); rp.position.z = 5.6; g.add(rp); root.add(g); return { w, l, p, rp, x: DX + dx }; });
  const RN = 70, rush = new THREE.InstancedMesh(new THREE.SphereGeometry(0.34, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.8, 2.2) }), RN), rx = Array.from({ length: RN }, () => [rng() * 216 - 108, rng() * 6.28, 0.25 + rng() * 0.55, 60 + rng() * 70]); rush.frustumCulled = false; root.add(rush);

  /* ================= three pressure gauges ================= */
  const GY = MY + 11.5, GR = 8.4, GX = [-30, 0, 30];
  const dial = canvasTex(512, 512, (g) => { g.fillStyle = "#f3f1ea"; g.beginPath(); g.arc(256, 256, 256, 0, 7); g.fill(); const A0 = Math.PI * 0.75, A1 = Math.PI * 2.25;
    g.lineWidth = 34; g.strokeStyle = "#d9d5c9"; g.beginPath(); g.arc(256, 256, 196, A0, A1); g.stroke(); g.strokeStyle = "#f5c451"; g.beginPath(); g.arc(256, 256, 196, lerp(A0, A1, 0.62), A1); g.stroke();
    g.strokeStyle = "#1a222e"; g.lineCap = "butt"; for (let i = 0; i <= 10; i++) { const a = lerp(A0, A1, i / 10); g.lineWidth = i % 5 ? 6 : 12; g.beginPath(); g.moveTo(256 + Math.cos(a) * 150, 256 + Math.sin(a) * 150); g.lineTo(256 + Math.cos(a) * 176, 256 + Math.sin(a) * 176); g.stroke(); } });
  const needles = GX.map((x) => { const g = new THREE.Group(); g.position.set(RX + x, GY, 0); const face = new THREE.Mesh(new THREE.CircleGeometry(GR, 48), new THREE.MeshBasicMaterial({ map: dial, color: 0xd8d8d8 })); face.position.z = 1.4;
    const bez = ring(GR, 0.7, mat.brass); bez.position.z = 1.3; const back = new THREE.Mesh(new THREE.CylinderGeometry(GR + 0.3, GR + 0.3, 2.4, 48), mat.dark); back.rotation.x = Math.PI / 2;
    const n = new THREE.Group(); n.position.z = 1.6; const arm = box(0.4, GR * 0.82, 0.12, new THREE.MeshBasicMaterial({ color: 0x1a222e }), 0, GR * 0.3, 0), hub = new THREE.Mesh(new THREE.CircleGeometry(0.85, 20), new THREE.MeshBasicMaterial({ color: 0x1a222e })); hub.position.z = 0.1; n.add(arm, hub); g.add(face, bez, back, n, rod(V(0, -GR, 0), V(0, MY - GY, 0), 0.7, mat.brass, 12));
    const j = new THREE.Mesh(new THREE.SphereGeometry(MR + 0.9, 20, 14), mat.brass); j.position.y = MY - GY; g.add(j); const p = pool(22, YELLOW, 0); p.position.set(0, FY - GY + 0.06, 5); g.add(p); root.add(g); return n; });

  /* ================= a crowd shows up: copies of the server tank switch on =================
     A real load test on the Kubernetes cluster, 13 Dec 2026. Each row: seconds in, CPU as a percent of what one copy asks for (the target is 60), copies ready, copies wanted. */
  const LOAD = [[0, 2, 2, 2], [89, 41, 2, 2], [100, 114, 2, 4], [111, 145, 3, 4], [122, 93, 4, 5], [144, 93, 5, 5], [167, 46, 5, 5], [311, 67, 5, 6], [322, 67, 6, 6], [367, 48, 6, 6], [389, 8, 6, 6], [501, 1, 4, 4], [568, 8, 2, 2], [590, 8, 2, 2]];
  const SC_STEP = 1.25, SC_T0 = 1.4, SC_HOLD = 2.6, SC_LEN = (LOAD.length - 1) * SC_STEP, scNow = { s: 0, cpu: 2, ready: 2, want: 2, done: false };
  { // the sample we are at. Every sample gets the same time on screen, and the clock shows the real time of each
    const at = (st) => { const u = Math.max(0, ((st - SC_T0) % (SC_LEN + SC_HOLD + SC_T0)) / SC_STEP), i = Math.min(LOAD.length - 2, Math.floor(u)), f = Math.min(1, Math.max(0, u - i)), a = LOAD[i], b = LOAD[i + 1], end = u >= LOAD.length - 1;
      scNow.s = end ? 590 : lerp(a[0], b[0], f); scNow.cpu = end ? 8 : lerp(a[1], b[1], ease.io(f)); scNow.ready = end ? 2 : a[2]; scNow.want = end ? 2 : a[3]; scNow.done = end; return scNow; };
    scNow.at = at; }
  const scG = new THREE.Group(); scG.position.set(RX, 0, 20); root.add(scG); const SCN = 6, SCR = 5.5, SCH = 11, scX = (i) => (i - (SCN - 1) / 2) * 17, scT = [];
  needles.forEach((n, i) => { if (i !== 1) n.parent.visible = false; else n.parent.children[n.parent.children.length - 1].visible = false; }); // one gauge stays: it reads the CPU. Its yellow band starts at the target
  { const q = tankGeo(SCR, SCH); for (let i = 0; i < SCN; i++) { const g = new THREE.Group(); g.position.set(scX(i), FY, 0); const m = new THREE.MeshStandardMaterial({ color: 0x2fd4e6, emissive: 0x2fd4e6, emissiveIntensity: 0.1, transparent: true, opacity: 0.97, roughness: 0.3 });
      const sh = new THREE.Mesh(q.sh, glass); sh.position.y = SCH / 2; const w = new THREE.Mesh(q.w, m); const dome = new THREE.Mesh(q.dome, glass); dome.scale.y = 0.5; dome.position.y = SCH; g.add(sh, w, dome);
      [0, SCH].forEach((y) => { const t = new THREE.Mesh(q.t, mat.brass); t.rotation.x = Math.PI / 2; t.position.y = y; g.add(t); }); const b = new THREE.Mesh(q.b, mat.steel); b.position.y = -1; g.add(b);
      g.add(rod(V(0, SCH + SCR * 0.5, 0), V(0, MY - FY + 9, -6), 0.55, mat.brass, 10), rod(V(0, MY - FY + 9, -6), V(0, MY - FY, -20), 0.55, mat.brass, 10)); // its feed, down from the main
      scG.add(g); scT.push({ w, m, lv: i < 2 ? 0.7 : 0, lit: i < 2 ? 1 : 0 }); } }
  const SCD = 72, scDrops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe6f3ff).multiplyScalar(2) }), SCD), scPh = Array.from({ length: SCD }, () => rng()), scO = new THREE.Object3D(); scDrops.frustumCulled = false; scG.add(scDrops);
  const scApi = { scaleNow: (st) => scNow.at(st), scaleTag: (k) => (k === "cpu" ? V(RX + 19, GY - 1.5, 2) : k === "clock" ? V(RX - 17, GY - 1.5, 2) : V(RX, FY - 1.2, 20 + SCR + 6)) };

  /* ================= answers can change: the water slows and turns back ================= */
  const NM = [-22, 24], N_L = -64, ND = 40, nDrops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe6f3ff).multiplyScalar(2.2) }), ND), nx = new Float32Array(ND), nOff = Array.from({ length: ND }, () => [(rng() - 0.5) * 1.2, (rng() - 0.5) * 1.2]); nDrops.frustumCulled = false; root.add(nDrops);
  { const f = ring(MR + 1.0, 0.42, mat.brass); f.rotation.y = Math.PI / 2; f.position.set(NX + NM[0], MY, 0); root.add(f); }
  const nValve = new THREE.Group(), nWheel = wheel(4.2, mat.yellow, 6); { nValve.position.set(NX + NM[1], MY, 0); const body = new THREE.Mesh(new THREE.SphereGeometry(3, 28, 18), mat.brass); body.scale.set(0.8, 1, 1); nValve.add(body, rod(V(0, 0, 0), V(0, 0, 4.6), 0.45, mat.steel, 12)); [-2.5, 2.5].forEach((d) => { const f = ring(2.2, 0.36, mat.brass); f.rotation.y = Math.PI / 2; f.position.x = d; nValve.add(f); }); nWheel.position.z = 4.6; nValve.add(nWheel); root.add(nValve); }
  const sNextB = stretch(NX + NM[1], NX + 62, wNext);
  const nFront = (t) => (t < 1.3 ? lerp(N_L, NM[1] + 20, ease.out(seg(t, 0.2, 1.3))) : lerp(NM[1] + 20, NM[1] - 13, ease.io(seg(t, 1.5, 2.5)))) + (t > 2.5 ? Math.sin((t - 2.5) * 1.3) * 0.8 : 0);

  /* ================= milestone 5: the works, copied down the hall ================= */
  const copies = M5X.map((x) => { const g = new THREE.Group(); g.position.set(x, 0, 0); g.visible = false; root.add(g); cluster(g, true); return g; });

  /* ================= light ================= */
  const keyL = new THREE.DirectionalLight(0xfff2e0, 1.7); keyL.position.set(-60, 120, 90); const lampL = new THREE.PointLight(0xffd9a8, 620, 220, 1.5), red = new THREE.PointLight(0xff3020, 0, 110, 1.5), flash = new THREE.PointLight(0xcfe8ff, 0, 160, 1.4);
  root.add(keyL, keyL.target, new THREE.HemisphereLight(0xa9c0e0, 0x141a22, 0.6), lampL, red); /* the white flash light is left out: every light here is paid for by every pixel of the hall */

  /* ================= cameras and label anchors ================= */
  const A = { root, BRK, ready: scr.ready() };
  A.cams = {
    s0: () => sCam(SX[0]), s1: () => sCam(SX[1]), s2: () => sCam(SX[2]), s3: () => sCam(SX[3]),
    inlet: () => [V(-40, 22, 30), V(SX[0] - 6, MY + 2, 0)], // out of the down pipe, looking along the main to the first page
    states: () => fit(V(STX, MY + 0.9, ZS), 44.6, 0.97),
    request: () => fit(V(QX, MY + 6, 0), 66, 0.86, 0.0),
    works: () => fit(V(WX, 9, -8), 86, 0.64, 0.2, -0.1), run: () => fit(V(WX, 8, -8), 86, 0.62, 0.17, 0.08),
    before: () => fit(V(WX + 60, 15, -34), 122, 0.86, 0.14, -0.12),
    code: () => fit(V(WX + 10, 35, ZB), 120, 0.93, 0.0),
    api: () => fit(V(WX - 17.6, MY + 7.1, 0), 50, 0.9, 0.02),
    mcp: () => fit(V(MX + 5, 13.5, 0), 84, 0.66, 0.02),
    rigs: () => fit(V(TX - 1, MY + 9, 6), 128, 0.94, 0.03),
    tests: () => fit(V(WX, 12, 6), 116, 0.93, 0.26), burst: () => fit(V(WX, 12, 6), 116, 0.93, 0.26), missed: () => fit(V(WX - 4, 12.5, 6), 118, 0.93, 0.26, -0.06),
    ci: () => fit(V(CIX - 2, MY + 8.2, 0), 116, 0.95, 0.0), done: () => fit(V(DX, MY + 6.5, 0), 124, 0.94, 0.02),
    risks: () => fit(V(RX, MY + 5.6, 0), 96, 0.93), scale: () => fit(V(RX - 11, MY + 9.5, 10), 126, 0.94, 0.1), next: () => fit(V(NX + 1, MY + 7, 0), 88, 0.93, 0.0),
    ms5: () => [V(M5X[0] - 78, 30, 86), V(M5X[1] + 30, 6, -6)],
    ci_0: () => near(CIX + (CVX[0] + CVX[7]) / 2, MY, 66), ci_1: () => near(CIX + (CVX[8] + CVX[9]) / 2, MY, 46), ci_2: () => near(CIX + (CVX[10] + CVX[11]) / 2, MY, 46), ci_3: () => near(CIX + (CVX[12] + CVX[13]) / 2, MY, 46),
    tests_0: () => near(TX - 47, MY - 2, 78), tests_1: () => near(TX - 12, MY - 2, 78), tests_2: () => near(TX + 36, MY + 12, 78),
    riser: () => [V(M5X[0] - 46, CY - 14, 12), V(M5X[0] - 46, CY + 6, 0)], // up the riser, into the round of daylight
  };
  A.stateTag = (i) => V(stS[i].at.x, stS[i].at.y - stS[i].wh / 2 - 0.9, ZS);
  A.irisTag = () => V(SX[3] - 9.4, SY - 4.4, ZS);
  A.valveTag = (i) => V(QV[i].x, MY - 5, 0); A.handTag = () => V(QX, MY + 6.2, 0);
  A.tankTag = (k) => { const Tk = tanks[k]; return ["files", "db"].includes(k) ? V(WX + Tk.x, Tk.h + Tk.r * 0.5 + 2.4, Tk.z) : V(WX + Tk.x, FY, Tk.z + Tk.r + 4.5); };
  A.resTag = () => V(WX + RES.x, RES.h + RES.r * 0.35 + 3, RES.z);
  A.roomTag = (i) => V(rooms[i].x, 23.4, ZB + 5);
  A.apiName = (i) => (i ? V(WX - 3.5, MY + 5.2, 8) : V(WX - 31.5, MY + 4.2, 6));
  A.apiTag = (i) => (i < 0 ? V(WX - 17.8, MY - 1.75, 0) : V(WX - 17.8, MY + 11.3 - i * 3.0, 0));
  A.apiPhase = (st) => { let n = -1; API_T.forEach((a, i) => { if (st >= a) n = i; }); return n; }; // -1 nothing yet, 0 the question is out, 1..4 that many messages back
  A.mcpTag = (i) => (i === 2 ? V(MX + 23 + 16, 5.4, 15) : V(MX + (i ? 1 : -1) * 12.5, FY - 1.0, 15));
  A.rigTag = (i) => V(TX + [-45, -12, 36][i], FY - 0.6, 14);
  A.ciTag = (i) => (i === 14 ? V(CIX + CEND - 16, MY + 11.5, 0) : V(CIX + CVX[i] + (i === 12 ? -4 : i === 13 ? 2 : 0), MY - 5.8, 0));
  A.open = -1; // the group of wheels that is open on the two testing slides
  A.ciGroupTag = (i) => V(CIX + (CVX[CI_G[i][0]] + CVX[CI_G[i][1]]) / 2, MY - 6.2, 0);
  A.groupBox = (id, i) => (id === "ci" ? [V(CIX + CVX[CI_G[i][0]] - 4.6, MY - 12, 0), V(CIX + CVX[CI_G[i][1]] + 4.6, MY + 8.5, 0)] : [V(TX + [-63, -31, 13][i], FY - 10, 14), V(TX + [-31, 13, 60][i], MY + 26, 14)]);
  A.ciDone = (st) => st > CI_T0 + CI_LEN + 0.25;
  A.doneTag = (i) => V(dV[i].x, MY - 7.6, 6);
  Object.assign(A, scApi); A.riskTag = (i) => V(RX + GX[i], MY - 2.6, 3);
  A.nextTag = (i) => V(NX + NM[i], MY - (i ? 7 : 4.6), 0);
  A.reset = () => { clearGush(); scr.hide(); ciFront = -62; };

  const irisP = V(WX + 50, 16, 10), tmp = V(), dir = V(), o3 = new THREE.Object3D(); let ta = -1, wasArr = false, wasId = "";
  const NEAR = { tests: WX, pick: WX, burst: WX, missed: WX, works: WX, before: WX + 50, code: WX + 24, run: WX, api: WX - 17, mcp: MX, rigs: TX, ci: CIX, done: DX, risks: RX, scale: RX, next: NX, request: QX, states: STX };
  A.update = (c) => { const { now, dt, st, sc, prev, iris, pos, tgt, brk, arrived } = c, id = sc.id, k = (r) => 1 - Math.exp(-r * dt);
    G.scene.background.copy(HAZE); G.scene.fog.color.copy(HAZE); G.scene.fog.near = 150; G.scene.fog.far = id === "ms5" ? 900 : 640; T.value = now; spray.material.uniforms.uK.value = mist.material.uniforms.uK.value = G.renderer.domElement.height * 0.5;
    if (id !== wasId) { wasId = id; wasArr = false; ta = -1; } if (arrived && !wasArr) { wasArr = true; ta = now; } const sa = ta < 0 ? -1 : now - ta; // seconds since the words came up
    lampL.position.set(tgt.x, 34, 34); lampL.intensity = 620; // one warm lamp travels with the camera, so whatever we look at stands in a pool of light
    waters.forEach((m) => { m.userData.uPh.value = (m.userData.uPh.value + dt * (m === wDone ? 0.5 + 2.2 * doneK : m === wNext ? nextV : 0.5)) % 1000; });

    /* the pages */
    const s = sa; const after = (...ids) => ids.includes(id); scr.step(hung[0], after("s_rule", "s_ask") ? 6 : id !== "s_search" || s < 0.15 ? 0 : s < 0.3 ? 1 : s < 0.45 ? 2 : s < 0.6 ? 3 : s < 0.85 ? 4 : s < 1.2 ? 5 : 6);
    scr.step(hung[1], after("s_ask", "s_iris") || (id === "s_rule" && s > 0.25) ? 1 : 0); scr.step(hung[2], after("s_iris", "states") ? 2 : id !== "s_ask" || s < 0.1 ? 0 : s < 0.75 ? 1 : 2);
    scr.step(irisS, id !== "s_iris" ? (id === "states" || id === "request" ? 4 : 0) : s < 0.5 ? 0 : s < 1.1 ? 1 : s < 1.7 ? 2 : s < 2.4 ? 3 : 4);

    /* the request: water reaches each valve, the steel ones turn by themselves, the yellow ones wait for a hand */
    { const t = id === "request" ? st : 99, x0 = QX - 34; let f = x0; Q_T.forEach(([a, b, c2, d], i) => { const from = i ? QV[i - 1].x : x0; if (t >= a) f = lerp(from, QV[i].x, ease.io(seg(t, a, b))); QV[i].w.rotation.z = -ease.io(seg(t, c2, d)) * Math.PI * 2.5; QV[i].w.scale.setScalar(QV[i].hand && t > b && t < c2 ? 1 + Math.sin(now * 9) * 0.04 : 1); });
      if (t >= 2.85) f = lerp(QV[3].x, QX + 34, ease.io(seg(t, 2.85, 3.2))); front(sReq, x0, f); }

    /* tanks: how full, how lit */
    const B = BREAKS[brk], bp = BRK[brk], DRAIN = { q: ["page", "server"], d: ["server", "db"], c: ["server", "claude"] }, RUN = ["db", "server", "files", "page", "claude"]; let flowLit = 1;
    Object.entries(tanks).forEach(([key, Tk]) => { let lv = 0.62, lit = 1, rate = 4;
      if (id === "run") { const i = RUN.indexOf(key), a = 1.25 + i * 0.26, f = ease.out(seg(st, a, a + 0.5)); lv = 0.62 * f; lit = 0.06 + 0.94 * f; rate = st < 1 ? 30 : 12; }
      if (id === "before") { lit = key === "files" ? 1.25 : 0.3; if (key === "files") lv = 0.86; }
      if (id === "code") lit = 0.35;
      if (id === "burst" && DRAIN[bp.line].includes(key)) { lv = 0.62 - 0.36 * seg(st, 0.4, 9); rate = 6; }
      Tk.lv += (lv - Tk.lv) * k(rate); Tk.lit += (lit - Tk.lit) * k(rate); const y = Math.max(Tk.lv + (Tk.lv > 0.05 ? Math.sin(now * 1.1 + Tk.x) * 0.012 : 0), 0.001);
      Tk.ws.forEach((w) => { w.scale.y = Tk.h * y; w.position.y = (Tk.h * y) / 2; w.visible = Tk.lv > 0.01; }); Tk.m.emissiveIntensity = 0.08 * Tk.lit; Tk.m.color.copy(Tk.c).multiplyScalar(0.12 + 0.88 * Math.min(Tk.lit, 1)); Tk.pools.forEach((p) => (p.material.opacity = 0)); /* no halo on the floor: the tanks are lit by the lamps */ });
    if (id === "run") flowLit = 0.08 + 0.92 * ease.out(seg(st, 1.5, 2.3)); if (id === "before" || id === "code") flowLit = 0.3; flowM.emissiveIntensity += (0.3 * flowLit - flowM.emissiveIntensity) * k(8); flowM.color.setHex(WATER).multiplyScalar(0.15 + 0.85 * flowLit); wWorks.userData.uLit.value = flowM.emissiveIntensity / 0.3;
    { const on = id === "before" ? 1 : 0.25, e = resM.emissiveIntensity + (0.34 * on - resM.emissiveIntensity) * k(4); resM.emissiveIntensity = e; resFlow.emissiveIntensity = e * 2.2; resPool.material.opacity = 0; }
    /* the white drop: one question */
    const a = st % 6.4, li = Math.floor(a / 0.62); ball.visible = !!sc.flow && li < 8 && st > 0.5; if (ball.visible) { const [ln, u0, u1] = LEGS[li]; P(ln, lerp(u0, u1, ease.io(a / 0.62 - li)), ball.position); }
    tanks.db.g.visible = dbPipe.visible = id !== "api"; /* the accounts tank would sit between the two we are talking about */
    /* the rooms */
    roomCur.visible = id === "code";
    rooms.forEach((r, i) => { const want = id === "code" ? 0.1 + 0.9 * ease.out(seg(st, 0.55 + i * 0.22, 0.95 + i * 0.22)) : 0.03; r.lit += (want - r.lit) * k(9); r.shellM.color.copy(r.c).multiplyScalar(0.03 + 0.52 * r.lit); r.im.color.setHex(r.tint).multiplyScalar(0.03 + 0.95 * r.lit); r.spill.material.opacity = 0; });
    /* lamps */
    paintLamps((i) => {
      if (id === "pick") return i < (st - 0.7) * 194 ? [C_OK, 1] : [C_OFF, st > 0.4 ? 1 : 0];
      if (id === "burst") { const j = B.bad.indexOf(i); return j >= 0 && st > 1.45 + j * 0.14 ? [C_BAD, 1.3] : [C_OK, 1]; }
      if (id === "missed") { const j = NEW_TESTS.indexOf(i); if (LATER.includes(i)) return [C_OFF, 0]; /* tests written after this moment are left out of it */ if (j < 0) return [C_OK, 1]; const on = T_FIX + 0.45 + j * 0.22; return st < on ? [C_OFF, 1] : [C_NEW, st < on + 0.25 ? 1.5 : 1.15]; }
      if (leakHold > 0 && id === "ci") { const j = NEW_TESTS.indexOf(i); return j < 0 ? [C_OK, 1] : 2.5 - leakHold > 0.3 + j * 0.2 ? [C_NEW, 1.15] : [C_OFF, 1]; }
      return [C_OFF, 0]; }, dt);
    /* the burst */
    const bursting = id === "burst", power = bursting ? (st < 0.4 ? 0 : 1) : 0; U.uP.value = power;
    burstG.visible = bursting || (prev === "burst" && st < 1.5); if (bursting && st < 0.1) clearGush(); red.intensity = flash.intensity = 0;
    if (burstG.visible) { dir.set(bp.line === "d" ? 0.12 : 0, 0.9, 0.4).normalize(); gush(bp.at, dir, power, dt);
      const strain = bursting ? seg(st, 0, 0.4) : 0, H = 30 * power * (0.94 + 0.06 * Math.sin(now * 23));
      crown.visible = power > 0.02; crown.position.copy(bp.at); crown.quaternion.setFromUnitVectors(UP, dir); crown.scale.set(0.5 + 0.5 * power, Math.max(H * 0.88, 0.01), 0.5 + 0.5 * power);
      gap.visible = bursting && st > 0.4; gap.position.copy(bp.at); gap.rotation.y = bp.line === "d" ? Math.atan2(26, -14) : 0;
      jet.visible = core.visible = power > 0.02; jet.position.copy(bp.at); jet.scale.set(0.6 + 0.4 * power, Math.max(H, 0.01), 0.6 + 0.4 * power); jet.quaternion.setFromUnitVectors(UP, dir); core.position.copy(bp.at); core.quaternion.copy(jet.quaternion); core.scale.set(power, H * 0.62, power);
      bulge.visible = bursting && st < 0.4; bulge.position.copy(bp.at); bulge.scale.setScalar(1 + strain * 0.55 + Math.sin(now * 70) * 0.05 * strain);
      const pr = bursting ? 46 * ease.out(seg(st, 0.45, 5)) : 0; puddle.visible = pr > 0.2; puddle.position.set(bp.at.x, FY + 0.1, bp.at.z + 6); puddle.scale.setScalar(Math.max(pr, 0.01));
      shards.forEach((m) => { const t = st - 0.4, u = m.userData; m.visible = bursting && t > 0; if (!m.visible) return; const tl = (u.v.y + Math.sqrt(u.v.y * u.v.y + 128 * (bp.at.y - FY))) / 64, tt = Math.min(t, tl), y = Math.max(bp.at.y + u.v.y * tt - 32 * tt * tt, FY + 0.2); m.position.set(bp.at.x + u.v.x * tt, y, bp.at.z + u.v.z * tt); m.rotation.set(u.w.x * tt, u.w.y * tt, u.w.z * tt); });
      red.position.copy(bp.w).add(tmp.set(0, 7, 9)); red.intensity = bursting && st > 0.4 ? 420 * (0.55 + 0.45 * Math.sin(now * 11)) * (1 - 0.6 * seg(st, 1.5, 3)) : 150 * strain; flash.position.copy(bp.w).add(tmp.set(0, 3, 4)); flash.intensity = bursting ? 90 * Math.exp(-Math.max(st - 0.4, 0) * 6) * (st > 0.4 ? 1 : 0) + 20 * power : 0;
      if (bursting) { if (st > 0.4 && st - dt <= 0.4) c.shake(2.2); if (st < 0.4) c.shake(0.12 * strain); else if (st < 1.5) c.shake(0.16);
        // the camera: close on the pipe for the bang, then back to see the lamps
        const w = ease.io(seg(st, 0, 0.32)) * (1 - ease.io(seg(st, 0.85, 1.5))); lampL.intensity = 620 * (1 - 0.7 * w); if (w > 0.001) { pos.lerp(tmp.copy(bp.w).add(V(-9, 9, 44)), w); tgt.lerp(tmp.copy(bp.w).add(V(0, 8, 0)), w); }
        const kick = st > 0.4 ? 0.14 * Math.exp(-(st - 0.4) * 6) : -0.04 * strain; pos.add(tmp.copy(pos).sub(tgt).multiplyScalar(kick)); } }
    /* the leak no lamp sees: a cracked joint, a drip, a puddle. When the fix is named a clamp closes over it. */
    { const leaking = id === "missed"; if (leaking) { leakHold = 2.5; leakFixed = ease.io(seg(st, T_FIX, T_FIX + 0.35)); } else if (id === "ci" && leakHold > 0) { leakHold = Math.max(0, leakHold - dt); leakFixed = Math.min(1, leakFixed + dt * 3); } else leakHold = 0; /* it drips until the fix is named: about 10 s in, or the next press if that comes first */
      const fixed = leakFixed, show = leaking || leakHold > 0; leakG.visible = show; if (show) { leakG.position.copy(BRK[0].at); clamp.scale.set(1, Math.max(fixed, 0.001), 1); clamp.visible = fixed > 0.01;
        const t = (st % 0.9) / 0.9, fall = Math.max(0, t - 0.3) / 0.7; drip.visible = leaking && st < T_FIX + 0.2; drip.position.set(0.2, lerp(-1.7, FY - MY + 0.4, fall * fall), 0.9); drip.scale.set(1, t < 0.3 ? 0.5 + t * 2.4 : 1.3, 1).multiplyScalar(t < 0.3 ? t / 0.3 : 1);
        if (leaking) puddle2.scale.setScalar(lerp(0.3, 1, ease.out(seg(st, 0, 6)))); ripple.visible = false; } }
    /* the API close-up: the drops keep going round, the labels stay once they have come up */
    { const t = st % API_LOOP; apiDrops.forEach((m, i) => { const u = (t - API_T[i]) / API_D; m.visible = id === "api" && u > 0 && u < 1; if (m.visible) m.position.set(i === 0 ? lerp(AX0, AX1, ease.io(u)) : lerp(AX1, AX0, ease.io(u)), MY, 0); }); }
    /* the two taps */
    { const open = id === "mcp" ? ease.io(seg(st, 2.0, 2.6)) : 1; taps.forEach((t, i) => { t.w.rotation.z = i ? Math.sin(now * 0.7 + 2) * 0.5 : -open * Math.PI * 2; t.st.set(i ? 1 : open, now + i * 1.7, dt); }); } /* Iris turns the stage tap on herself */ plug.position.x = 9.2 + 2.6 * (0.5 + 0.5 * Math.cos(now * 1.1));
    /* the three rigs */
    rigs.forEach((r, i) => { const on = id === "tests" ? ease.out(seg(st, 0.6 + i * 0.3, 1.0 + i * 0.3)) : 0.25; const op = id === "tests" && A.open === i; r.on += ((id === "tests" && A.open >= 0 && !op ? 0.12 : on) - r.on) * k(8); r.sp = (r.sp || 0) + ((op ? 1 : 0) - (r.sp || 0)) * k(3); r.ws?.forEach((w, j) => { w.rotation.z = -r.sp * Math.PI * 2 * (j % 2 ? -1 : 1); }); r.lampM.color.copy(C_OFF).lerp(C_OK, r.on); r.p.material.opacity = 0;
      if (r.wm) { r.wm.userData.uLit.value = 0.25 + 0.95 * r.on; const u = (now * 0.5) % 1, press = u > 0.5 && u < 0.62; r.cur.position.set(1.2 + 5 * (1 - ease.io(seg(u, 0.1, 0.5))) * (u < 0.9 ? 1 : 0) + (u >= 0.9 ? 5 * ease.io(seg(u, 0.9, 1)) : 0), MY + 5.6 - 1.6 * (1 - ease.io(seg(u, 0.1, 0.5))), 11.8); r.cur.scale.setScalar(press ? 0.86 : 1);
        r.click.material.opacity = u > 0.5 && u < 0.85 ? 0.9 * (1 - seg(u, 0.5, 0.85)) : 0; r.click.scale.setScalar(1 + 3.4 * seg(u, 0.5, 0.85)); if (r.wheel) r.wheel.rotation.z = -(Math.floor(now * 0.5) + ease.io(seg(u, 0.5, 0.8))) * 1.2; } });
    /* CI */
    { const run = id === "ci" ? st : 99; let target = 56; for (let i = 13; i >= 0; i--) if (run < ciOpen(i)) target = CVX[i]; /* once all 14 are open the water runs on through the last ring */
      if (run < 0.2) ciFront = -62; ciFront += (target - ciFront) * k(target === 56 ? 9 : 14); front(sCi, CIX - 62, CIX + ciFront);
      ciV.forEach((v, i) => { const o = ease.io(seg(run, ciOpen(i), ciOpen(i) + 0.3)); const gi = CI_G.findIndex(([a, b]) => i >= a && i <= b), op = id === "ci" && A.open === gi; v.sp = (v.sp || 0) + ((op ? 1 : 0) - (v.sp || 0)) * k(2.6 + (i % 4) * 0.5); v.w.rotation.z = -(o + v.sp) * Math.PI * 2; v.l.material.color.copy(C_OFF).lerp(C_OK, o * (id === "ci" && A.open >= 0 && !op ? 0.25 : 1)); v.p.material.opacity = 0.1 * o; });
      const done = seg(run, CI_T0 + CI_LEN + 0.1, CI_T0 + CI_LEN + 0.4); ciEnd.material.color.copy(C_OFF).lerp(C_OK, done).multiplyScalar(1 + done * 1.6); }
    /* done: the four valves open one after another, and the main floods */
    { const t = id === "done" ? st : 99, x0 = DX - 54; let f = x0 + 6; dV.forEach((v, i) => { const o = ease.io(seg(t, D_T(i), D_T(i) + 0.42)), nextX = i < 3 ? dV[i + 1].x - 4 : DX + 54; if (i === 0) f = lerp(x0, v.x - 4, ease.out(seg(t, 0.3, 0.7))); if (o > 0) f = lerp(v.x - 4, nextX, ease.io(seg(t, D_T(i) + 0.1, D_T(i) + 0.42)));
        v.w.rotation.z = -o * Math.PI * 3; v.l.material.color.copy(C_OFF).lerp(C_OK, o); v.p.material.opacity = (0.16 + 0.2 * doneK) * o * (0.85 + 0.15 * Math.sin(now * 3 + i)); const rp = seg(t, D_T(i) + 0.25, D_T(i) + 1.0); v.rp.material.opacity = t < 50 && rp > 0 && rp < 1 ? 0.8 * (1 - rp) : 0; v.rp.scale.setScalar(5 + 12 * ease.out(rp)); });
      front(sDone, x0, f); doneK += ((t > D_ALL - 0.2 && t < 50 ? 1 : t >= 50 ? 0.25 : 0) - doneK) * k(5); wDone.userData.uLit.value = 0.9 + 0.5 * doneK; if (id === "done" && st > D_ALL - 0.12 && st - dt <= D_ALL - 0.12) c.shake(0.7);
      const show = id === "done" && st > D_ALL - 0.2; for (let i = 0; i < RN; i++) { const r = rx[i]; if (show) r[0] += r[3] * dt; if (r[0] > 108) r[0] -= 216; o3.position.set(DX + r[0], MY + Math.cos(r[1]) * r[2], Math.sin(r[1]) * r[2]); o3.scale.set(show ? 11 : 0.001, show ? 1.3 : 0.001, show ? 1.3 : 0.001); o3.updateMatrix(); rush.setMatrixAt(i, o3.matrix); } rush.instanceMatrix.needsUpdate = true; }
    /* gauges */
    if (id === "scale") { const L = scNow.at(st), k4 = k(4); scT.forEach((T, i) => { const ready = i < L.ready, want = i < L.want; T.lv += ((ready ? 0.72 : want ? 0.3 + 0.12 * Math.sin(now * 7) : 0) - T.lv) * k4; T.lit += ((ready ? 1 : want ? 0.35 : 0) - T.lit) * k4; T.w.visible = T.lv > 0.01; T.w.scale.y = Math.max(0.01, T.lv * SCH); T.w.position.y = (T.lv * SCH) / 2; T.m.emissiveIntensity = 0.08 + 0.5 * T.lit * (ready ? 1 : 0.6 + 0.4 * Math.sin(now * 9)); });
      // the crowd: drops down each feed into every copy that is ready, more of them the harder the copies work
      const per = SCD / SCN, busy = Math.min(1, Math.max(0.04, (L.cpu * 2) / (60 * 1.6))); for (let i = 0; i < SCD; i++) { const tk = Math.floor(i / per), on = tk < L.ready && (i % per) / per < busy, u = (scPh[i] + now * 0.9) % 1; if (!on) { scO.position.set(0, -500, 0); } else if (u < 0.55) { scO.position.set(scX(tk), lerp(MY, MY + 9, u / 0.55), lerp(-20, -6, u / 0.55)); } else { const f = (u - 0.55) / 0.45; scO.position.set(scX(tk), lerp(MY + 9, FY + SCH + SCR * 0.5, f), lerp(-6, 0, f)); } scO.updateMatrix(); scDrops.setMatrixAt(i, scO.matrix); } scDrops.instanceMatrix.needsUpdate = true; }
    needles.forEach((n, i) => { if (id === "scale" && i === 1) { n.rotation.z = lerp(Math.PI * 0.75, -Math.PI * 0.75, Math.min(1.03, Math.max(0.02, (0.62 * scNow.cpu) / 60)) + Math.sin(now * 11) * 0.008); return; } const rise = ease.back(seg(st, 0.7 + i * 0.25, 1.5 + i * 0.25)), v = id === "risks" ? 0.06 + 0.76 * rise : 0.82; n.rotation.z = lerp(Math.PI * 0.75, -Math.PI * 0.75, v + Math.sin(now * 9 + i * 2) * 0.012 + Math.sin(now * 1.3 + i) * 0.02); });
    /* answers can change: the valve at May 2026 goes half closed. Water still gets past it, but less. */
    { const t = id === "next" ? st : 99, shut = ease.io(seg(t, 1.5, 2.3)); front(sNext, NX + N_L, NX + NM[1]); nWheel.rotation.z = shut * Math.PI * 1.25; sNextB.scale.y = sNextB.scale.z = MR * 0.66 * (1 - 0.5 * shut); nextV = 0.9 - 0.5 * shut;
      if (t < 0.1) for (let i = 0; i < ND; i++) nx[i] = N_L + rng() * 124;
      for (let i = 0; i < ND; i++) { const past = nx[i] > NM[1]; nx[i] += (past ? 60 - 42 * shut : 60) * dt; if (nx[i] > 60) nx[i] = N_L + rng() * 6; if (!past && nx[i] > NM[1] - 1 && shut > 0.5 && i % 2) nx[i] = N_L + rng() * 6; /* half of them do not get through */
        const kk = past ? 1 - 0.5 * shut : 1; lm.compose(tmp.set(NX + nx[i], MY + nOff[i][0] * kk, nOff[i][1] * kk), lq, Math.abs(nx[i] - NM[1]) < 3.4 ? ls.setScalar(0.001) : ls.set(2.6, 1, 1)); nDrops.setMatrixAt(i, lm); } nDrops.instanceMatrix.needsUpdate = true; }
    /* the copies */
    copies.forEach((g, i) => { const e = id === "ms5" ? ease.back(seg(st, 0.8 + i * 0.3, 1.5 + i * 0.3)) : 0; g.visible = e > 0.001; g.scale.setScalar(Math.max(e, 0.001)); });
    /* Iris */
    if (sc.iris) { let p = tmp.set(WX + 24, 28, 14), look = pos, sz = 3;
      if (id === "mcp") { const go = ease.io(seg(st, 1.4, 1.9)) * (1 - ease.io(seg(st, 2.9, 3.5))); p = tmp.set(MX - 15.5 * go, 11.5 + Math.sin(now * 1.6) * 0.5 - 1.2 * go, MZ + 2 + 4 * go); look = go > 0.3 ? dir.set(MX - 23, 10, MZ + 3) : dir.set(MX + (Math.sin(now * 0.55) > 0 ? -12 : 12), 12, MZ); sz = 3.6; irisP.copy(p); }
      else if (id === "s_iris") { p = tmp.set(SX[3] - 9.4, SY + 1.6 + Math.sin(now * 1.6) * 0.25, ZS + 1); look = dir.set(irisS.at.x, SY, ZS); sz = 1.9; irisP.copy(p); }
      else { if (id === "burst") { p = tmp.set(WX + 50, 9, 14); look = bp.w; } if (id === "pick") p = tmp.set(WX - 49, 19.5, 10); if (id === "missed") look = BRK[0].w; irisP.lerp(p, Math.abs(irisP.x - p.x) > 150 ? 1 : k(5)); sz = 3.6; }
      iris.group.position.copy(irisP); if (id !== "mcp" && id !== "s_iris") iris.group.position.y += Math.sin(now * 1.6) * 0.6; iris.group.scale.setScalar(sz); iris.look(look, pos); }
  };
  let doneK = 0, nextV = 0.5, leakHold = 0, leakFixed = 0;
  // the page images follow the camera. They show while we are in the hall and not behind the wash of a join.
  A.overlay = (c) => scr.place(G.cam, !c.joining);
  A.leave = () => scr.hide();
  /* ---- the way in from the kitchen drain: down a dark pipe and out of its open end under the roof, then round to the first page ---- */
  { const IX = -34, IZ = 24, darkM = new THREE.MeshBasicMaterial({ color: 0x06080c, side: THREE.BackSide, fog: false }), tube = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 60, 40, 1, true), darkM); tube.position.set(IX, CY + 28, IZ); tube.visible = false; root.add(tube);
    { const st = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 14, 28, 1, true), mat.steel); st.position.set(IX, CY + 5, IZ); const rm = new THREE.Mesh(new THREE.TorusGeometry(3.3, 0.3, 10, 36), mat.brass); rm.rotation.x = Math.PI / 2; rm.position.set(IX, CY - 1.9, IZ); root.add(st, rm); }
    const s0 = A.cams.s0(), fl = new THREE.CatmullRomCurve3([V(IX, CY + 44, IZ), V(IX, CY + 10, IZ), V(IX, CY - 2, IZ), V(IX + 4, 34, IZ + 10), V(s0[0].x - 10, s0[0].y + 6, s0[0].z - 4), s0[0]], false, "catmullrom", 0.4), U_OUT = (() => { let u = 0; while (u < 1 && fl.getPointAt(u).y > CY - 2) u += 0.002; return u; })(), T = 2.7, T_PIPE = 0.8, UPD = V(0.02, 0.6, -1).normalize(), UPY = V(0, 1, 0), up = V(), fp = V(), ft = V(), sm = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    let on = false; A.shotLen = { inlet: T }; A.shotFree = {}; A.startShot = () => { on = true; tube.visible = true; }; A.endShot = () => { on = false; tube.visible = false; };
    A.overlay = (c) => scr.place(G.cam, !c.joining && !(on && c.shotT < T_PIPE + 0.05)); /* the pages are laid over the picture, so they wait until we are out of the pipe */
    const upd0 = A.update; A.update = (c) => { upd0(c); if (!on || c.shotT < 0) return; const t = c.shotT, u = t < T_PIPE ? (U_OUT * t) / T_PIPE : U_OUT + (1 - U_OUT) * ease.out(sm(t, T_PIPE, T) * 0.5 + 0.5 * Math.min(1, (t - T_PIPE) / (T - T_PIPE))), k = sm(u, U_OUT - 0.05, U_OUT + 0.24), b = sm(t, T - 0.5, T);
      fl.getPointAt(Math.min(u, 1), fp); fl.getPointAt(Math.min(1, u + 0.03), ft); ft.sub(fp).normalize().multiplyScalar(30).add(fp).lerp(s0[1], k);
      c.pos.lerpVectors(fp, c.pos, b); c.tgt.lerpVectors(ft, c.tgt, b); c.up = up.lerpVectors(UPD, UPY, sm(k, 0.05, 0.8)).normalize(); c.fov = 38; c.near = 0.5; }; }
  return A;
}
