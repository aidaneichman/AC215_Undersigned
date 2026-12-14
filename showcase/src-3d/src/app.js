// What you click: the real app screens hung along one pipe, the three states, and the four valves of a rule request.
import { THREE, V, mat, rod, ring, wheel, box, canvasTex, glow, clamp, seg, ease, lerp, YELLOW, WATER } from "./core.js";
import imgSearch from "./assets/search.webp";
import imgRule from "./assets/rule.webp";
import imgAsk from "./assets/ask.webp";
import imgIris from "./assets/iris.webp";
import imgWaiting from "./assets/waiting.webp";
import imgEmpty from "./assets/empty.webp";

export function makeApp(G) {
  const root = new THREE.Group(); root.visible = false; G.scene.add(root);
  const key = new THREE.DirectionalLight(0xfff0dc, 2.4); key.position.set(-40, 70, 90); root.add(key, key.target, new THREE.HemisphereLight(0xa9c0e0, 0x10141c, 0.55));
  const NIGHT = new THREE.Color("#070a10"), SP = 84, WS = 48, HS = 27, PY = 14.6, PR = 0.7, FR = 0.76;
  const hf = () => Math.tan(THREE.MathUtils.degToRad(G.cam.fov / 2)) * G.cam.aspect, vf = () => Math.tan(THREE.MathUtils.degToRad(G.cam.fov / 2));
  const loader = new THREE.TextureLoader(), maxA = G.renderer.capabilities.getMaxAnisotropy();
  const tex = (src) => { const t = loader.load(src); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxA; return t; };
  const screen = (t, w, h) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, toneMapped: false }));
  const clampRing = (x) => { const r = ring(PR + 0.18, 0.2, mat.brass); r.rotation.y = Math.PI / 2; r.position.set(x, PY, 0); return r; };
  const hang = (x, w, h, y, t) => { // a framed picture hanging from the pipe on two rods
    const g = new THREE.Group(); g.position.set(x, y, 0); const s = screen(t, w, h); g.add(box(w + 1, h + 1, 0.5, mat.dark, 0, 0, -0.3), s);
    [-0.32, 0.32].forEach((k) => { g.add(rod(V(w * k, h / 2 + 0.4, -0.3), V(w * k, PY - y, -0.3), 0.16, mat.steel, 10)); root.add(clampRing(x + w * k)); });
    root.add(g); return g; };

  /* ---- the four screens ---- */
  [imgSearch, imgRule, imgAsk, imgIris].forEach((src, i) => hang(i * SP, WS, HS, 0, tex(src)));

  /* ---- the three states ---- */
  const SX0 = 4 * SP + 6, PW = 30, PH = PW * 450 / 878, PG = 3.5, SY = -3.5;
  // The failed state has no screenshot, so it is redrawn from the app's own markup and colors (outcome-graph/web/src/store.js and store.css): same words, same button.
  const retry = canvasTex(1024, 525, () => {}), drawRetry = () => { const c = retry.image, g = c.getContext("2d"); g.fillStyle = "#0c0f18"; g.fillRect(0, 0, 1024, 525);
    g.fillStyle = "rgba(255,107,107,0.07)"; g.strokeStyle = "rgba(255,107,107,0.4)"; g.lineWidth = 3; g.beginPath(); g.roundRect(70, 78, 884, 369, 30); g.fill(); g.stroke(); g.textBaseline = "middle";
    g.fillStyle = "#e7ebf3"; g.font = "650 50px Inter, system-ui, sans-serif"; g.fillText("Iris couldn't finish this answer", 122, 162);
    g.fillStyle = "#3ddc97"; g.beginPath(); g.roundRect(122, 222, 220, 96, 24); g.fill(); g.fillStyle = "#07120c"; g.font = "600 44px Inter, system-ui, sans-serif"; g.fillText("Retry", 174, 272);
    g.fillStyle = "#6f7a90"; g.font = "500 36px Inter, system-ui, sans-serif"; g.fillText("The map, sections and lists still work.", 122, 380); retry.needsUpdate = true; };
  drawRetry(); document.fonts?.load("600 50px Inter").then(drawRetry);
  [tex(imgWaiting), retry, tex(imgEmpty)].forEach((t, i) => hang(SX0 + (i - 1) * (PW + PG), PW, PH, SY, t));
  root.add(rod(V(-SP, PY, 0), V(SX0 + 62, PY, 0), PR, mat.steel, 20));
  // the pipe turns down and becomes the main with four valves
  const RX = SX0 + 150, RY = 0, RL = 52, glass = mat.glass;
  root.add(rod(V(RX - RL - 30, RY, 0), V(RX + RL + 30, RY, 0), 1.7, glass, 28));
  const water = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 1, 20), glow(WATER, 0.9)); water.rotation.z = Math.PI / 2; root.add(water);
  const VX = [-30, -10, 10, 30].map((x) => RX + x), valves = VX.map((x, i) => { const hand = i === 1 || i === 2, m = hand ? mat.yellow : mat.steel, g = new THREE.Group(); g.position.set(x, RY, 0);
    const body = new THREE.Mesh(new THREE.SphereGeometry(2.7, 32, 20), mat.brass); body.scale.set(0.8, 1, 1); g.add(body);
    [-2.3, 2.3].forEach((dx) => { const f = ring(2.0, 0.34, mat.brass); f.rotation.y = Math.PI / 2; f.position.x = dx; g.add(f); });
    g.add(rod(V(0, 0, 0), V(0, 0, 4.2), 0.42, mat.steel, 12)); const w = wheel(4.3, m, 6); w.position.z = 4.2; g.add(w); root.add(g); return { w, hand, x }; });
  const lamp = new THREE.PointLight(0x9fd0ff, 900, 160, 1.6); lamp.position.set(RX, 30, 40); root.add(lamp);

  const A = { root };
  A.cams = {};
  [0, 1, 2, 3].forEach((i) => (A.cams["s" + i] = () => { const d = WS / (FR * 2 * hf()), cy = PY + PR + 0.55 - d * vf(); return [V(i * SP, cy, d), V(i * SP, cy, 0)]; }));
  A.cams.states = () => { const d = (3 * PW + 2 * PG) / (0.94 * 2 * hf()), cy = SY - 2.2 - 0.05 * d * vf(); return [V(SX0, cy, d), V(SX0, cy, 0)]; };
  A.cams.request = () => { const d = 78 / (0.9 * 2 * hf()), cy = RY + d * vf() * 0.2; return [V(RX, cy + 3, d), V(RX, cy, 0)]; };
  A.stateTag = (i) => V(SX0 + (i - 1) * (PW + PG), SY - PH / 2 - 1.6, 0);
  A.valveTag = (i) => V(VX[i], RY - 6.2, 0);
  A.handTag = () => V(RX, RY - 11.4, 0);

  // the request: water reaches each valve, the steel ones turn by themselves, the yellow ones wait for a hand
  const STOPS = [[0.4, 1.2, 1.3, 2.1], [2.2, 2.9, 4.6, 5.6], [5.7, 6.4, 7.6, 8.6], [8.7, 9.4, 9.5, 10.3]]; // per valve: water sets off, arrives, wheel starts, wheel done
  A.update = ({ now, st, sc }) => {
    G.scene.background.copy(NIGHT); G.scene.fog.color.copy(NIGHT); G.scene.fog.near = 120; G.scene.fog.far = 520;
    const t = sc.id === "request" ? st : 99, x0 = RX - RL - 30; let front = x0;
    STOPS.forEach(([a, b, c, d], i) => { const from = i ? VX[i - 1] : x0; if (t >= a) front = lerp(from, VX[i], ease.io(seg(t, a, b))); const turn = ease.io(seg(t, c, d)); valves[i].w.rotation.z = -turn * Math.PI * 2.5;
      valves[i].w.scale.setScalar(valves[i].hand && t > b && t < c ? 1 + Math.sin(now * 5) * 0.03 : 1); });
    if (t >= 10.3) front = lerp(VX[3], RX + RL + 30, ease.io(seg(t, 10.3, 11.1)));
    water.scale.y = Math.max(front - x0, 0.01); water.position.set((front + x0) / 2, RY, 0);
  };
  return A;
}
