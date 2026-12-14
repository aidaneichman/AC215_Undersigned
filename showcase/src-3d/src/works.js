// Our app drawn as a water works, and the stations round it: the pipeline, the API, the tools, the tests, CI, the worries, what is next.
import { PT, THREE, V, UP, mat, rod, ring, wheel, box, pool, canvasTex, glow, dotTex, softTex, clamp, lerp, seg, ease, rng, YELLOW, WATER, GREEN, RED } from "./core.js";
import { BREAKS } from "./scenes.js";

const CI_END = [18, 20, 22, 23, 23, 26, 27, 28, 36, 38, 45, 79, 227, 447]; // seconds after the push when each of the 14 jobs finished (evidence/ci.json)
const NEW_TESTS = [82, 91, 94, 95]; // the four tests added with the fix (evidence/oldcode_newtests.txt)

export function makeWorks(G) {
  const root = new THREE.Group(); root.visible = false; G.scene.add(root);
  const NIGHT = new THREE.Color("#070a10"), col = new THREE.Color(), FY = -2;
  const keyL = new THREE.DirectionalLight(0xfff2e0, 1.5); keyL.position.set(-60, 120, 90); root.add(keyL, keyL.target, new THREE.HemisphereLight(0xa9c0e0, 0x0c1016, 0.42));
  const hf = () => Math.tan(THREE.MathUtils.degToRad(G.cam.fov / 2)) * G.cam.aspect;
  // a camera that fits `width` world units into `frac` of the screen width, looking at tgt from elevation el and azimuth az
  const fit = (tgt, width, frac, el = 0, az = 0) => { const d = width / (frac * 2 * hf()); return [V(tgt.x + d * Math.sin(az) * Math.cos(el), tgt.y + d * Math.sin(el), tgt.z + d * Math.cos(az) * Math.cos(el)), tgt.clone()]; };
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1400, 96), new THREE.MeshStandardMaterial({ color: 0x121924, roughness: 0.38, metalness: 0.45 })); floor.rotation.x = -Math.PI / 2; floor.position.y = FY; root.add(floor);
  const glass = mat.glass, station = (ids, x = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.userData.ids = ids; root.add(g); return g; };

  /* ================= the five tanks ================= */
  const TANK = { page: [-34, 0, 5.5, 13, 0x2f9bff], server: [0, 0, 7.5, 17, 0x2fd4e6], claude: [34, 0, 5.5, 13, 0xe08a5b], files: [14, -26, 5.5, 11, 0x3ddc97], db: [-14, -26, 5.5, 11, 0xa98bff] };
  const tanksG = station(["works", "before", "run", "pick", "burst", "missed", "ms5"]), tanks = {}, geo = {};
  const tankGeo = (r, h) => (geo[r + "_" + h] ||= { sh: new THREE.CylinderGeometry(r, r, h, 64, 1, true), w: new THREE.CylinderGeometry(r * 0.955, r * 0.955, 1, 64), dome: new THREE.SphereGeometry(r, 48, 20, 0, 6.2832, 0, Math.PI / 2), t: new THREE.TorusGeometry(r, 0.42, 14, 64), b: new THREE.CylinderGeometry(r * 1.14, r * 1.25, 2, 64) });
  function cluster(parent) { // one works: five tanks and four pipes. The copies in ms5 share the water materials, so they light together.
    Object.entries(TANK).forEach(([k, [x, z, r, h, c]]) => { const q = tankGeo(r, h), g = new THREE.Group(); g.position.set(x, 0, z);
      const first = !tanks[k], T = (tanks[k] ||= { x, z, r, h, c: new THREE.Color(c), lv: 0.62, lit: 1, ws: [], pools: [], m: new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.2, transparent: true, opacity: 0.88, roughness: 0.1 }) });
      const sh = new THREE.Mesh(q.sh, glass); sh.position.y = h / 2; const w = new THREE.Mesh(q.w, T.m); T.ws.push(w); const dome = new THREE.Mesh(q.dome, glass); dome.scale.y = 0.5; dome.position.y = h; g.add(sh, w, dome);
      [0, h].forEach((y) => { const t = new THREE.Mesh(q.t, mat.brass); t.rotation.x = Math.PI / 2; t.position.y = y; g.add(t); }); const b = new THREE.Mesh(q.b, mat.steel); b.position.y = -1; g.add(b);
      const p = pool(r * 3.4, c, 0.5); p.position.y = FY + 0.06; g.add(p); T.pools.push(p); parent.add(g); if (first) T.g = g; });
    Object.values(LINES).forEach(([a, b]) => { parent.add(rod(V(...a), V(...b), 1.25, glass, 24)); const w = rod(V(...a), V(...b), 0.75, flowM, 14); parent.add(w); });
  }
  const LINES = { q: [[-34, 4, 0], [0, 4, 0]], c: [[0, 4, 0], [34, 4, 0]], f: [[0, 7, 0], [14, 7, -26]], d: [[0, 7, 0], [-14, 7, -26]] }, flowM = glow(WATER, 0.55);
  const P = (k, u, o = V()) => { const [a, b] = LINES[k]; return o.set(lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)); };
  cluster(tanksG);
  // shut-off valves, one per line, and the spot on each line where it can burst
  const SHUT = { q: 0.27, d: 0.36, c: 0.3, f: 0.36 }, shut = {}; Object.entries(SHUT).forEach(([k, u]) => { const g = new THREE.Group(); g.position.copy(P(k, u)); const b = new THREE.Mesh(new THREE.SphereGeometry(1.7, 24, 16), mat.brass); g.add(b, rod(V(0, 0, 0), V(0, 0, 2.6), 0.26, mat.steel, 10)); const w = wheel(2.1, mat.brass, 5); w.position.z = 2.6; g.add(w); tanksG.add(g); shut[k] = { g, w }; });
  const BRK = [{ line: "q", u: 0.56 }, { line: "d", u: 0.66 }, { line: "c", u: 0.62 }].map((b) => ({ ...b, at: P(b.line, b.u).clone() }));
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1.15, 24, 18), new THREE.MeshBasicMaterial({ color: 0xffffff })); ball.visible = false; tanksG.add(ball);
  const LEGS = [["q", 0, 1], ["c", 0, 1], ["c", 1, 0], ["f", 0, 1], ["f", 1, 0], ["c", 0, 1], ["c", 1, 0], ["q", 1, 0]]; // page > server > Claude > server > rule files > server > Claude > server > page

  /* ---- 130 lamps, one per server test ---- */
  const LN = 130, lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.62, 18, 14), new THREE.MeshBasicMaterial(), LN), lampP = [], lampS = new Float32Array(LN), lampC = Array.from({ length: LN }, () => new THREE.Color(0x1a2230));
  { const o = new THREE.Object3D(); for (let i = 0; i < LN; i++) { const row = Math.floor(i / 65), a = Math.PI * (0.07 + (0.86 * (i % 65)) / 64), r = 52 + row * 3.8; lampP.push(V(Math.cos(a) * -r, FY + 0.5, Math.sin(a) * r * 0.6 + 2)); o.position.copy(lampP[i]); o.updateMatrix(); lamps.setMatrixAt(i, o.matrix); lamps.setColorAt(i, lampC[i]); } lamps.frustumCulled = false; tanksG.add(lamps); }
  const C_OFF = new THREE.Color(0x1a2230), C_OK = new THREE.Color(0x1fb873).multiplyScalar(1.5), C_BAD = new THREE.Color(1, 0.02, 0.05).multiplyScalar(1.15), C_NEW = new THREE.Color(0x7dffc0).multiplyScalar(1.7), lm = new THREE.Matrix4(), lq = new THREE.Quaternion(), ls = V();
  function paintLamps(fn, dt) { // fn(i) -> [color, size]
    for (let i = 0; i < LN; i++) { const [c, s] = fn(i); lampC[i].lerp(c, 1 - Math.exp(-14 * dt)); lampS[i] += (s - lampS[i]) * (1 - Math.exp(-12 * dt)); lm.compose(lampP[i], lq, ls.setScalar(Math.max(lampS[i], 0.001))); lamps.setMatrixAt(i, lm); lamps.setColorAt(i, lampC[i]); }
    lamps.instanceMatrix.needsUpdate = true; lamps.instanceColor.needsUpdate = true; }

  /* ---- the burst ---- */
  const burstG = new THREE.Group(); tanksG.add(burstG);
  const U = { uT: { value: 0 }, uP: { value: 0 } };
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 1.25, 1, 48, 24, true), new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: "uniform float uT; varying vec2 vUv; void main(){ vUv = uv; vec3 p = position; float y = uv.y; p.x += sin(y*9. - uT*17.)*.22*y; p.z += cos(y*7. - uT*13.)*.22*y; gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.); }",
    fragmentShader: "uniform float uT,uP; varying vec2 vUv; void main(){ float s = .5 + .5*sin(vUv.x*56. + sin(vUv.y*11. - uT*19.)*2.4); float s2 = .5 + .5*sin(vUv.x*23. - vUv.y*6. + uT*9.); float a = pow(clamp(1. - vUv.y, 0., 1.), 1.25) * (.3 + .5*s*s + .3*s2) * clamp(uP, 0., 1.); gl_FragColor = vec4(mix(vec3(.35,.68,1.), vec3(.9,.97,1.), s*.6 + .2) * a * .95, a); }" }));
  jet.geometry.translate(0, 0.5, 0); burstG.add(jet);
  // the crown: the water that goes up comes down again as one ragged sheet
  const crownPts = Array.from({ length: 30 }, (_, i) => { const t = i / 29; return new THREE.Vector2(1 + 19 * Math.pow(t, 0.9), t < 0.3 ? 1 - Math.pow((0.3 - t) / 0.3, 2) : 1 - 1.34 * Math.pow((t - 0.3) / 0.7, 2)); });
  const crown = new THREE.Mesh(new THREE.LatheGeometry(crownPts, 64), new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: "uniform float uT,uP; varying vec2 vUv; void main(){ float s = .5 + .5*sin(vUv.x*150. + sin(vUv.y*13. - uT*15.)*2.6); float g = smoothstep(.2, .62, .5 + .5*sin(vUv.x*38. + uT*2.4 + vUv.y*7.)); float ends = smoothstep(0., .08, vUv.y) * (1. - smoothstep(.8, 1., vUv.y)); float a = (.18 + .82*s*s) * (.35 + .65*g) * ends * clamp(uP, 0., 1.) * .62; gl_FragColor = vec4(mix(vec3(.3,.62,1.), vec3(.85,.95,1.), s*.5) * a, a); }" })); burstG.add(crown);
  const gap = new THREE.Group(); { const sl = new THREE.Mesh(new THREE.CylinderGeometry(1.36, 1.36, 3.4, 20), new THREE.MeshBasicMaterial({ color: 0x05070b })); sl.rotation.z = Math.PI / 2; gap.add(sl); [-1, 1].forEach((d) => { const f = ring(1.75, 0.34, mat.brass); f.rotation.y = Math.PI / 2 + d * 0.5; f.position.set(d * 2.3, 0.3, 0); gap.add(f); const j = new THREE.Mesh(new THREE.ConeGeometry(1.5, 1.6, 9, 1, true), mat.glass); j.rotation.z = d * Math.PI / 2; j.position.x = d * 1.5; gap.add(j); }); burstG.add(gap); }
  const core = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 1.15, 1, 28, 1, true), new THREE.MeshBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.82, depthWrite: false })); core.geometry.translate(0, 0.5, 0); burstG.add(core);
  const SN = 3200, sp = new Float32Array(SN * 3), sv = new Float32Array(SN * 3), sl = new Float32Array(SN).fill(9), ss = new Float32Array(SN), sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(sp, 3)); sg.setAttribute("aS", new THREE.BufferAttribute(ss, 1));
  const spray = new THREE.Points(sg, new THREE.ShaderMaterial({ uniforms: { map: { value: dotTex }, uK: { value: 1 }, uPt: PT }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "attribute float aS; uniform float uK, uPt; varying float vA; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * mv; gl_PointSize = aS * uK * uPt / -mv.z; vA = clamp(aS, 0., 1.); }",
    fragmentShader: "uniform sampler2D map; varying float vA; void main(){ float a = texture2D(map, gl_PointCoord).a; gl_FragColor = vec4(vec3(.55,.8,1.) * a * .9, a * vA); }" })); spray.frustumCulled = false; burstG.add(spray);
  const MN = 46, mp = new Float32Array(MN * 3), ml = new Float32Array(MN).fill(9), mz = new Float32Array(MN), mg = new THREE.BufferGeometry(); mg.setAttribute("position", new THREE.BufferAttribute(mp, 3)); mg.setAttribute("aS", new THREE.BufferAttribute(mz, 1));
  const mist = new THREE.Points(mg, new THREE.ShaderMaterial({ uniforms: { map: { value: softTex }, uK: { value: 1 }, uPt: PT }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "attribute float aS; uniform float uK, uPt; varying float vA; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * mv; gl_PointSize = abs(aS) * uK * uPt / -mv.z; vA = aS; }",
    fragmentShader: "uniform sampler2D map; varying float vA; void main(){ float a = texture2D(map, gl_PointCoord).a; gl_FragColor = vec4(vec3(.5,.72,1.) * a * .16, a * .2); }" })); mist.frustumCulled = false; burstG.add(mist);
  const puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: "uniform float uT; varying vec2 vUv; void main(){ float r = distance(vUv, vec2(.5))*2.; float w = .5 + .5*sin(r*26. - uT*7.); float a = (1. - smoothstep(.8, 1., r)) * (.2 + .3*w*w*clamp(1.-r, 0., 1.)); gl_FragColor = vec4(vec3(.35,.62,1.)*a*1.6, a); }" })); puddle.rotation.x = -Math.PI / 2; burstG.add(puddle);
  const bulge = new THREE.Mesh(new THREE.SphereGeometry(1.5, 24, 16), glow(WATER, 1.2)); burstG.add(bulge);
  const shards = Array.from({ length: 9 }, (_, i) => { const m = i < 5 ? new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.3, 8, 10, 1.2 + rng()), mat.brass) : box(0.9 + rng(), 0.16, 0.7 + rng(), mat.steel); m.userData = { v: V((rng() - 0.5) * 34, 18 + rng() * 26, 6 + rng() * 22), w: V(rng() * 9, rng() * 9, rng() * 9) }; burstG.add(m); return m; });
  const red = new THREE.PointLight(0xff3020, 0, 110, 1.5), flash = new THREE.PointLight(0xcfe8ff, 0, 160, 1.4); burstG.add(red, flash);
  const drip = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xbfe4ff).multiplyScalar(2) })), dripPool = pool(5, 0x6fb6ff, 0.0); dripPool.position.y = FY + 0.08; tanksG.add(drip, dripPool);
  let emitAcc = 0;
  function gush(B, dir, power, dt, now) {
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

  /* ================= the pipeline, done before you ask ================= */
  const resG = station(["before"]), RES = { x: 50, z: -92, r: 26, h: 36 };
  { const g = new THREE.Group(); g.position.set(RES.x, 0, RES.z); const { r, h } = RES; const sh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 96, 1, true), glass); sh.position.y = h / 2;
    const w = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.97, r * 0.97, h * 0.8, 96), new THREE.MeshStandardMaterial({ color: 0x3ddc97, emissive: 0x2fcf86, emissiveIntensity: 0.3, transparent: true, opacity: 0.86, roughness: 0.1 })); w.position.y = h * 0.4;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 64, 20, 0, 6.2832, 0, Math.PI / 2), glass); dome.scale.y = 0.35; dome.position.y = h; g.add(sh, w, dome);
    [0, h * 0.5, h].forEach((y) => { const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.7, 14, 96), mat.brass); t.rotation.x = Math.PI / 2; t.position.y = y; g.add(t); });
    const b = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.08, r * 1.14, 2.4, 96), mat.steel); b.position.y = -1.2; g.add(b); const p = pool(r * 3, 0x3ddc97, 0.5); p.position.y = FY + 0.06; g.add(p); resG.add(g);
    const a = V(RES.x - r * 0.62, 5, RES.z + r * 0.78), e = V(14 + 3.2, 5, -26 - 4.6); resG.add(rod(a, e, 2.3, glass, 24), rod(a, e, 1.5, glow(0x3ddc97, 0.7), 16));
    [0.25, 0.75].forEach((u) => { const f = ring(2.5, 0.36, mat.brass); f.position.lerpVectors(a, e, u); f.quaternion.setFromUnitVectors(V(0, 0, 1), e.clone().sub(a).normalize()); resG.add(f); }); }

  /* ================= the API: one pipe, close up ================= */
  const AZ = 190, apiG = station(["api"], 0, AZ), APY = 11;
  [[-24, 6, 16, 0x2f9bff], [24, 8, 20, 0x2fd4e6]].forEach(([x, r, h, c]) => { const q = tankGeo(r, h), g = new THREE.Group(); g.position.x = x; const sh = new THREE.Mesh(q.sh, glass); sh.position.y = h / 2; const w = new THREE.Mesh(q.w, new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.2, transparent: true, opacity: 0.88, roughness: 0.1 })); w.scale.y = h * 0.62; w.position.y = h * 0.31;
    const dome = new THREE.Mesh(q.dome, glass); dome.scale.y = 0.5; dome.position.y = h; g.add(sh, w, dome); [0, h].forEach((y) => { const t = new THREE.Mesh(q.t, mat.brass); t.rotation.x = Math.PI / 2; t.position.y = y; g.add(t); }); const b = new THREE.Mesh(q.b, mat.steel); b.position.y = -1; const p = pool(r * 3.4, c, 0.5); p.position.y = FY + 0.06; g.add(b, p); apiG.add(g); });
  apiG.add(rod(V(-24, APY, 0), V(24, APY, 0), 1.7, glass, 24), rod(V(-24, APY, 0), V(24, APY, 0), 0.5, glow(WATER, 0.5), 12)); [-17.2, 15.2].forEach((x) => { const f = ring(1.9, 0.34, mat.brass); f.rotation.y = Math.PI / 2; f.position.set(x, APY, 0); apiG.add(f); });
  const apiDrops = [0xffffff, 0x9fd4ff, 0x9fd4ff, 0xffffff, 0x8b9bb4].map((c, i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(i === 4 ? 0.7 : 1.2, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i === 4 ? 1 : 1.7) })); m.visible = false; apiG.add(m); return m; });
  const API_T = [0.5, 1.9, 2.6, 3.3, 4.0], API_D = 1.2, API_LOOP = 10; // when each drop sets off: the question, then tool, visit, text, done

  /* ================= the tools: Iris between two taps ================= */
  const MX = 170, mcpG = station(["mcp"], MX), taps = [-1, 1].map((s) => { const g = new THREE.Group(); g.position.x = s * 23; mcpG.add(g);
    g.add(rod(V(0, FY, 0), V(0, 15, 0), 1.25, mat.brass, 24)); const c = new THREE.QuadraticBezierCurve3(V(0, 15, 0), V(0, 22, 0), V(-s * 7, 20.5, 0)), c2 = new THREE.QuadraticBezierCurve3(V(-s * 7, 20.5, 0), V(-s * 10.5, 19.6, 0), V(-s * 10.5, 16, 0));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(c, 24, 1.25, 20), mat.brass), new THREE.Mesh(new THREE.TubeGeometry(c2, 24, 1.25, 20), mat.brass)); const lip = ring(1.35, 0.3, mat.brass); lip.rotation.x = Math.PI / 2; lip.position.set(-s * 10.5, 16, 0); g.add(lip);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.1, 1.6, 32), mat.steel); base.position.y = FY + 0.8; g.add(base); g.add(rod(V(0, 9, 0), V(0, 9, 3), 0.3, mat.steel, 10)); const w = wheel(3, mat.brass, 5); w.position.set(0, 9, 3); g.add(w);
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, 1, 16, 1, true), glow(WATER, 1.3)); st.geometry.translate(0, -0.5, 0); st.position.set(-s * 10.5, 16, 0); st.scale.y = 16 - FY - 1.2; g.add(st);
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 4.4, 1.6, 40), mat.steel); basin.position.set(-s * 10.5, FY + 0.8, 0); const wat = new THREE.Mesh(new THREE.CircleGeometry(4.7, 40), glow(WATER, 0.8)); wat.rotation.x = -Math.PI / 2; wat.position.set(-s * 10.5, FY + 1.62, 0); g.add(basin, wat);
    const p = pool(15, 0x2f9bff, 0.45); p.position.set(-s * 10.5, FY + 0.06, 0); g.add(p); return { g, w, st }; });
  // the spare outlet on the public one, and a hose that can plug in
  const plug = new THREE.Group(); { const o = taps[1].g; o.add(rod(V(0, 5, 0), V(6, 5, 0), 0.9, mat.brass, 16)); const f = ring(1.25, 0.34, mat.brass); f.rotation.y = Math.PI / 2; f.position.set(6, 5, 0); o.add(f);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 2.2, 20), mat.steel); cuff.rotation.z = Math.PI / 2; const hose = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(1, 0, 0), V(7, -0.4, 0.5), V(12, -4, 1), V(15, FY - 4.5, 1)]), 30, 0.75, 12), mat.dark); plug.add(cuff, hose); plug.position.set(9, 5, 0); o.add(plug); }

  /* ================= CI: 14 valves on one main ================= */
  const CX = -190, ciG = station(["ci"], CX), CY = 8, CVX = [...Array.from({ length: 12 }, (_, i) => -56 + i * 5.4), 15, 39], CEND = 52;
  ciG.add(rod(V(-62, CY, 0), V(CEND, CY, 0), 2.3, glass, 24)); const ciWater = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 1, 16), glow(WATER, 0.9)); ciWater.rotation.z = Math.PI / 2; ciG.add(ciWater);
  const ciV = CVX.map((x, i) => { const k = i > 11 ? 1.45 : 1, g = new THREE.Group(); g.position.set(x, CY, 0); g.scale.setScalar(k); const b = new THREE.Mesh(new THREE.SphereGeometry(2.1, 24, 16), mat.brass); b.scale.x = 0.8; g.add(b, rod(V(0, 0, 0), V(0, 0, 3), 0.3, mat.steel, 10));
    const w = wheel(2.45, mat.steel, 5); w.position.z = 3; g.add(w); const l = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 12), new THREE.MeshBasicMaterial({ color: 0x1a2230 })); l.position.y = 5; g.add(l); const p = pool(i > 11 ? 10 : 7, GREEN, 0); p.position.set(0, (FY - CY + 0.06) / k, 5 / k); g.add(p); ciG.add(g); return { w, l, x, p }; });
  const ciEnd = new THREE.Mesh(new THREE.SphereGeometry(2.6, 28, 20), new THREE.MeshBasicMaterial({ color: 0x1a2230 })); ciEnd.position.set(CEND + 2.2, CY, 0); ciG.add(ciEnd); { const f = ring(2.1, 0.4, mat.brass); f.rotation.y = Math.PI / 2; f.position.set(CEND - 0.6, CY, 0); ciG.add(f); }
  const CI_T0 = 0.7, CI_LEN = 3.7, ciOpen = (i) => CI_T0 + (CI_END[i] / CI_END[13]) * CI_LEN; let ciFront = -62;

  /* ================= three pressure gauges ================= */
  const RXS = -400, riskG = station(["risks"], RXS), GY = 13, GR = 10, GX = [-34, 0, 34];
  const dial = canvasTex(512, 512, (g) => { g.fillStyle = "#f3f1ea"; g.beginPath(); g.arc(256, 256, 256, 0, 7); g.fill(); const A0 = Math.PI * 0.75, A1 = Math.PI * 2.25;
    g.lineWidth = 34; g.strokeStyle = "#d9d5c9"; g.beginPath(); g.arc(256, 256, 196, A0, A1); g.stroke(); g.strokeStyle = "#f5c451"; g.beginPath(); g.arc(256, 256, 196, lerp(A0, A1, 0.62), A1); g.stroke();
    g.strokeStyle = "#1a222e"; g.lineCap = "butt"; for (let i = 0; i <= 10; i++) { const a = lerp(A0, A1, i / 10); g.lineWidth = i % 5 ? 6 : 12; g.beginPath(); g.moveTo(256 + Math.cos(a) * 150, 256 + Math.sin(a) * 150); g.lineTo(256 + Math.cos(a) * 176, 256 + Math.sin(a) * 176); g.stroke(); } });
  const needles = GX.map((x, i) => { const g = new THREE.Group(); g.position.set(x, GY, 0); const face = new THREE.Mesh(new THREE.CircleGeometry(GR, 64), new THREE.MeshBasicMaterial({ map: dial, color: 0xd8d8d8 })); face.position.z = 0.05;
    const bez = ring(GR, 0.8, mat.brass), back = new THREE.Mesh(new THREE.CylinderGeometry(GR + 0.4, GR + 0.4, 2.4, 64), mat.dark); back.rotation.x = Math.PI / 2; back.position.z = -1.3; const stub = rod(V(0, 0, -2), V(0, 0, -40), 1.5, mat.brass, 20);
    const n = new THREE.Group(); n.position.z = 0.3; const arm = box(0.44, GR * 0.82, 0.14, new THREE.MeshBasicMaterial({ color: 0x1a222e }), 0, GR * 0.3, 0), hub = new THREE.Mesh(new THREE.CircleGeometry(0.95, 24), new THREE.MeshBasicMaterial({ color: 0x1a222e })); hub.position.z = 0.1; n.add(arm, hub); g.add(face, bez, back, stub, n);
    const p = pool(24, YELLOW, 0.2); p.position.set(0, FY - GY + 0.06, 4); g.add(p); riskG.add(g); return n; });

  /* ================= answers can change ================= */
  const NX = -620, nextG = station(["next"], NX), NY = 9, NL = 62, NM = [-24, 26];
  nextG.add(rod(V(-NL - 40, NY, 0), V(NL + 40, NY, 0), 2.6, glass, 28)); const nWater = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 1, 20), new THREE.MeshStandardMaterial({ color: WATER, emissive: WATER, emissiveIntensity: 0.45, transparent: true, opacity: 0.5, roughness: 0.2, depthWrite: false })); nWater.rotation.z = Math.PI / 2; nextG.add(nWater);
  NM.forEach((x, i) => [-0.9, 0.9].forEach((d) => { const f = ring(3.3, 0.5, i ? mat.yellow : mat.brass); f.rotation.y = Math.PI / 2; f.position.set(x + d, NY, 0); nextG.add(f); }));
  const ND = 44, nDrops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 12, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe6f3ff).multiplyScalar(2.2) }), ND), nx = new Float32Array(ND), nOff = Array.from({ length: ND }, () => [(rng() - 0.5) * 1.6, (rng() - 0.5) * 1.6]); nDrops.frustumCulled = false; nextG.add(nDrops);
  const N_L = -NL - 40, nFront = (t) => (t < 2.6 ? lerp(N_L, NM[1] + 20, ease.out(seg(t, 0.3, 2.6))) : lerp(NM[1] + 20, NM[1] - 13, ease.io(seg(t, 3.4, 6.2)))) + (t > 6.2 ? Math.sin((t - 6.2) * 1.3) * 0.8 : 0);

  /* ================= milestone 5: the works, copied ================= */
  const M5X = [-176, -88, 88, 176], copies = M5X.map((x) => { const g = new THREE.Group(); g.position.set(x, 0, 0); g.userData.ids = ["ms5"]; g.visible = false; root.add(g); cluster(g); return g; });

  /* ================= cameras and label anchors ================= */
  const A = { root, BRK };
  A.cams = {
    works: () => fit(V(0, 7, -8), 86, 0.66, 0.3, -0.14), run: () => fit(V(0, 5, -8), 86, 0.6, 0.27, 0.1),
    before: () => fit(V(-26, 30, -56), 186, 0.84, 0.34, -0.7), api: () => fit(V(0, 10, AZ), 70, 0.8, 0.08, 0),
    tests: () => fit(V(0, 9, 6), 110, 0.95, 0.34, 0), missed: () => fit(V(-4, 11, 6), 116, 0.93, 0.34, -0.08),
    mcp: () => fit(V(MX + 4, 7.5, 0), 84, 0.78, 0.05, 0), ci: () => fit(V(CX - 5, CY + 7, 0), 120, 0.95, 0.1, 0),
    risks: () => fit(V(RXS, 4.5, 0), 100, 0.93, 0.0, 0), next: () => fit(V(NX + 1, 8, 0), 84, 0.93, 0.05, 0),
    ms5: () => [V(-268, 30, 84), V(-52, 4, -8)],
  };
  A.tankTag = (k) => { if (k === "files2") k = "files"; const T = tanks[k]; return ["files", "db"].includes(k) ? V(T.x, T.h + T.r * 0.5 + 2.4, T.z) : V(T.x, FY, T.z + T.r + 4.5); };
  A.resTag = () => V(RES.x, RES.h + RES.r * 0.35 + 3.5, RES.z);
  A.apiTag = (i) => (i < 0 ? V(0, APY + 4.4, AZ) : V(0, APY - 2.6 - i * 3.3, AZ));
  A.apiPhase = (st) => { const t = st % API_LOOP; let n = -1; API_T.forEach((a, i) => { if (t >= a) n = i; }); return st < 0.4 ? -1 : n; }; // -1 nothing yet, 0 the question is out, 1..4 that many messages back
  A.mcpTag = (i) => (i === 2 ? V(MX + 23 + 17, FY - 1.6, 5) : V(MX + (i ? 1 : -1) * 12.5, FY - 1.6, 5));
  A.ciTag = (i) => (i === 14 ? V(CX + CEND - 9, CY + 7.5, 0) : V(CX + CVX[i] + (i === 12 ? -5 : i === 13 ? 5 : 0), CY - 6.6, 0));
  A.ciDone = (st) => st > CI_T0 + CI_LEN + 0.7;
  A.riskTag = (i) => V(RXS + GX[i], GY - GR - 2.6, 0);
  A.nextTag = (i) => V(NX + NM[i], NY - 5.6, 0);
  A.ms5Tag = (i) => V(M5X[i], FY - 3, 16);

  const irisP = V(), irisHome = V(50, 15, 10), tmp = V(), dir = V();
  A.update = (c) => { const { now, dt, st, sc, prev, iris, pos, tgt, brk } = c, id = sc.id, k = (r) => 1 - Math.exp(-r * dt);
    G.scene.background.copy(NIGHT); G.scene.fog.color.copy(NIGHT); G.scene.fog.near = id === "ms5" ? 200 : 110; G.scene.fog.far = id === "ms5" ? 1000 : 430; U.uT.value = now; spray.material.uniforms.uK.value = mist.material.uniforms.uK.value = G.renderer.domElement.height * 0.5;
    root.children.forEach((g) => { const ids = g.userData.ids; if (ids) g.visible = ids.includes(id) || (ids.includes(prev) && st < 2.6); });
    /* tanks: how full, how lit */
    const B = BREAKS[brk], bp = BRK[brk], s = st, DRAIN = { q: ["page", "server"], d: ["server", "db"], c: ["server", "claude"] };
    const RUN = ["db", "server", "files", "page", "claude"]; let flowLit = 1;
    Object.entries(tanks).forEach(([key, T]) => { let lv = 0.62, lit = 1, rate = 3;
      if (id === "run") { const i = RUN.indexOf(key), a = 1.7 + i * 0.45, f = i < 0 ? 0 : ease.out(seg(st, a, a + 0.8)); lv = 0.62 * f; lit = 0.06 + 0.94 * f; rate = st < 1 ? 30 : 9; }
      if (id === "before") { lit = key === "files" ? 1.25 : 0.3; if (key === "files") lv = 0.86; }
      if (id === "burst" && DRAIN[bp.line].includes(key)) { lv = 0.62 - 0.36 * seg(s, 0.4, 9); rate = 6; }
      T.lv += (lv - T.lv) * k(rate); T.lit += (lit - T.lit) * k(rate); const y = Math.max(T.lv + (T.lv > 0.05 ? Math.sin(now * 1.1 + T.x) * 0.012 : 0), 0.001);
      T.ws.forEach((w) => { w.scale.y = T.h * y; w.position.y = (T.h * y) / 2; w.visible = T.lv > 0.01; }); T.m.emissiveIntensity = 0.2 * T.lit; T.m.color.copy(T.c).multiplyScalar(0.12 + 0.88 * Math.min(T.lit, 1)); T.pools.forEach((p) => (p.material.opacity = 0.5 * Math.min(T.lit, 1.2) * Math.min(1, T.lv * 3))); });
    if (id === "run") flowLit = 0.08 + 0.92 * ease.out(seg(st, 2.2, 3.4)); if (id === "before") flowLit = 0.3; flowM.emissiveIntensity += (0.55 * flowLit - flowM.emissiveIntensity) * k(6); flowM.color.setHex(WATER).multiplyScalar(0.15 + 0.85 * flowLit);
    /* the white drop: one question */
    const a = st % 7.2, li = Math.floor(a / 0.7); ball.visible = !!sc.flow && li < 8 && st > 0.6; if (ball.visible) { const [ln, u0, u1] = LEGS[li]; P(ln, lerp(u0, u1, ease.io(a / 0.7 - li)), ball.position); }
    /* lamps */
    if (tanksG.visible) paintLamps((i) => {
      if (id === "pick") return i < (st - 0.5) * 130 ? [C_OK, 1] : [C_OFF, 1];
      if (id === "burst") { const j = B.bad.indexOf(i); return j >= 0 && s > 1.6 + j * 0.28 ? [C_BAD, 1.25] : [C_OK, 1]; }
      if (id === "missed") { const j = NEW_TESTS.indexOf(i); if (j < 0) return [C_OK, 1]; const on = 4.6 + j * 0.45; return st < on ? [C_OFF, 1] : [st < on + 0.4 ? C_NEW : C_OK, st < on + 0.3 ? 2.2 : 1.25]; }
      return [C_OFF, 0]; }, dt);
    /* the burst */
    const bursting = id === "burst", power = bursting ? (s < 0.4 ? 0 : 1) : 0; U.uP.value = power;
    burstG.visible = bursting || (prev === "burst" && st < 1.5); if (bursting && s < 0.1) clearGush();
    if (burstG.visible) { dir.set(bp.line === "d" ? 0.12 : 0, 0.9, 0.4).normalize(); gush(bp.at, dir, bursting ? power : 0, dt, now);
      const strain = bursting ? seg(s, 0, 0.4) : 0, H = 30 * power * (0.94 + 0.06 * Math.sin(now * 23));
      crown.visible = power > 0.02; crown.position.copy(bp.at); crown.quaternion.setFromUnitVectors(UP, dir); crown.scale.set(0.5 + 0.5 * power, Math.max(H * 0.88, 0.01), 0.5 + 0.5 * power);
      gap.visible = bursting && s > 0.4; gap.position.copy(bp.at); gap.rotation.y = bp.line === "d" ? Math.atan2(26, -14) : 0;
      jet.visible = core.visible = power > 0.02; jet.position.copy(bp.at); jet.scale.set(0.6 + 0.4 * power, Math.max(H, 0.01), 0.6 + 0.4 * power); jet.quaternion.setFromUnitVectors(UP, dir); core.position.copy(bp.at); core.quaternion.copy(jet.quaternion); core.scale.set(power, H * 0.62, power);
      bulge.visible = bursting && s < 0.4; bulge.position.copy(bp.at); bulge.scale.setScalar(1 + strain * 0.55 + Math.sin(now * 70) * 0.05 * strain);
      const pr = bursting ? 46 * ease.out(seg(s, 0.45, 5)) : 0; puddle.visible = pr > 0.2; puddle.position.set(bp.at.x, FY + 0.1, bp.at.z + 6); puddle.scale.setScalar(Math.max(pr, 0.01));
      shards.forEach((m) => { const t = s - 0.4, u = m.userData; m.visible = bursting && t > 0; if (!m.visible) return; let y = bp.at.y + u.v.y * t - 32 * t * t; const tl = (u.v.y + Math.sqrt(u.v.y * u.v.y + 128 * (bp.at.y - FY))) / 64, tt = Math.min(t, tl); y = Math.max(bp.at.y + u.v.y * tt - 32 * tt * tt, FY + 0.2); m.position.set(bp.at.x + u.v.x * tt, y, bp.at.z + u.v.z * tt); m.rotation.set(u.w.x * tt, u.w.y * tt, u.w.z * tt); });
      red.position.copy(bp.at).add(tmp.set(0, 7, 9)); red.intensity = bursting && s > 0.4 ? (power > 0.1 ? 900 * (0.55 + 0.45 * Math.sin(now * 11)) : 380) : 300 * strain; flash.position.copy(bp.at).add(tmp.set(0, 3, 4)); flash.intensity = bursting ? 800 * Math.exp(-Math.max(s - 0.4, 0) * 6) * (s > 0.4 ? 1 : 0) + 260 * power : 0;
      if (bursting) { if (s > 0.4 && s - dt <= 0.4) c.shake(2.2); if (s < 0.4) c.shake(0.12 * strain); else if (power > 0.3) c.shake(0.16);
        // the camera: close on the pipe for the bang, then back to see the lamps
        const w = ease.io(seg(s, 0, 0.35)) * (1 - ease.io(seg(s, 1.3, 2.4))); if (w > 0.001) { pos.lerp(tmp.copy(bp.at).add(V(-9, 9, 44)), w); tgt.lerp(tmp.copy(bp.at).add(V(0, 8, 0)), w); }
        const kick = s > 0.4 ? 0.14 * Math.exp(-(s - 0.4) * 6) : -0.04 * strain; pos.add(tmp.copy(pos).sub(tgt).multiplyScalar(kick)); } }
    Object.entries(shut).forEach(([key, v]) => { v.w.rotation.z = bursting && key === bp.line ? 0 : 0; });
    /* the leak no lamp sees */
    const leaking = id === "missed"; drip.visible = leaking; dripPool.material.opacity += ((leaking ? 0.55 : 0) - dripPool.material.opacity) * k(3);
    if (leaking) { const p0 = BRK[0].at, t = (st % 1.7) / 1.7, y0 = p0.y - 1.3, fall = Math.max(0, t - 0.35) / 0.65; drip.position.set(p0.x, lerp(y0, FY + 0.3, fall * fall), p0.z); drip.scale.set(1, t < 0.35 ? 0.4 + t * 2.4 : 1.25, 1).multiplyScalar(t < 0.35 ? t / 0.35 : 1); dripPool.position.set(p0.x, FY + 0.08, p0.z); dripPool.scale.setScalar(1 + (fall >= 1 ? 0 : 0) + 0.12 * Math.sin(now * 3.7)); }
    /* the API close-up */
    if (id === "api") { const t = st % API_LOOP; apiDrops.forEach((m, i) => { const u = (t - API_T[i]) / API_D; m.visible = st > 0.4 && u > 0 && u < 1; if (m.visible) m.position.set(i === 0 ? lerp(-17, 15, ease.io(u)) : lerp(15, -17, ease.io(u)), APY, 0); }); } else apiDrops.forEach((m) => (m.visible = false));
    /* the two taps */
    if (id === "mcp" || mcpG.visible) { taps.forEach((t, i) => { t.w.rotation.z = Math.sin(now * 0.7 + i * 2) * 0.5; t.st.scale.x = t.st.scale.z = 1 + Math.sin(now * 23 + i) * 0.06; }); plug.position.x = 9.2 + 2.6 * (0.5 + 0.5 * Math.cos(now * 1.1)); }
    /* CI */
    if (ciG.visible) { const run = id === "ci" ? st : 99; let target = CEND; for (let i = 13; i >= 0; i--) if (run < ciOpen(i)) target = CVX[i];
      if (run < 0.2) ciFront = -62; ciFront += (target - ciFront) * k(target === CEND ? 5 : 9); ciWater.scale.y = Math.max(ciFront + 62, 0.01); ciWater.position.set((ciFront - 62) / 2, CY, 0);
      ciV.forEach((v, i) => { const o = ease.io(seg(run, ciOpen(i), ciOpen(i) + 0.45)); v.w.rotation.z = -o * Math.PI * 2; v.l.material.color.copy(C_OFF).lerp(C_OK, o).multiplyScalar(1 + o * 1.2); v.p.material.opacity = 0.42 * o; });
      const done = seg(run, CI_T0 + CI_LEN + 0.3, CI_T0 + CI_LEN + 0.8); ciEnd.material.color.copy(C_OFF).lerp(C_OK, done).multiplyScalar(1 + done * 1.4); }
    /* gauges */
    if (riskG.visible) needles.forEach((n, i) => { const rise = ease.back(seg(st, 1.0 + i * 0.35, 2.2 + i * 0.35)), v = id === "risks" ? 0.06 + 0.76 * rise : 0.82; n.rotation.z = lerp(Math.PI * 0.75, -Math.PI * 0.75, v + Math.sin(now * 9 + i * 2) * 0.012 + Math.sin(now * 1.3 + i) * 0.02); });
    /* the pipe where the water turns back */
    if (nextG.visible) { const t = id === "next" ? st : 99, f = nFront(t), turned = t > 3.4; nWater.scale.y = Math.max(f - N_L, 0.01); nWater.position.set((f + N_L) / 2, NY, 0);
      if (t < 0.15) for (let i = 0; i < ND; i++) nx[i] = N_L - rng() * 90;
      for (let i = 0; i < ND; i++) { const back = turned && nx[i] > NM[0] + 1.5; let v = back ? -5 : turned ? 15 * clamp((NM[0] - nx[i]) / 22, 0.1, 1) : 30; nx[i] += v * dt;
        if (!back && turned && nx[i] > NM[0] - 0.6) nx[i] = N_L - rng() * 16; if (back && nx[i] < NM[0] + 2) nx[i] = f - rng() * 4; if (!turned && nx[i] > f - 1) nx[i] = Math.min(nx[i], f - 1);
        if (turned && i % 2 === 0 && nx[i] < NM[0] - 30 && rng() < dt * 0.4) nx[i] = f - rng() * 20; // keep some water in the stretch that is flowing back
        lm.compose(tmp.set(nx[i], NY + nOff[i][0], nOff[i][1]), lq, nx[i] < f && nx[i] > N_L + 2 ? ls.set(2.6, 1, 1) : ls.setScalar(0.001)); nDrops.setMatrixAt(i, lm); } nDrops.instanceMatrix.needsUpdate = true; }
    /* the copies */
    copies.forEach((g, i) => { const e = id === "ms5" ? ease.back(seg(st, 1.3 + i * 0.3, 2.3 + i * 0.3)) : 0; g.visible = e > 0.001; g.scale.setScalar(Math.max(e, 0.001)); });
    /* Iris */
    if (sc.iris) { let p = irisHome, look = pos, sz = 3;
      if (id === "mcp") { p = tmp.set(MX, 10.5 + Math.sin(now * 1.6) * 0.5, 2); look = V(MX + (Math.sin(now * 0.55) > 0 ? -12 : 12), 12, 0); sz = 3.6; irisP.copy(p); }
      else { if (id === "burst") { p = brk === 2 ? tmp.set(52, 16, 6) : tmp.set(-52, 16, 6); look = bp.at; } if (id === "missed") look = BRK[0].at;
        irisP.lerp(p, st < 0.05 && prev !== "pick" && prev !== "burst" && prev !== "missed" && prev !== "works" ? 1 : k(5)); }
      iris.group.position.copy(irisP); iris.group.position.y += id === "mcp" ? 0 : Math.sin(now * 1.6) * 0.6; iris.group.scale.setScalar(sz); iris.look(look, pos); }
  };
  return A;
}
