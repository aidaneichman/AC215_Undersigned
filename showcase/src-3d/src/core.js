// Shared pieces: three.js setup, small helpers, the handful of materials every space uses.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
export { THREE };

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const { lerp, clamp, smoothstep } = THREE.MathUtils;
export const UP = V(0, 1, 0);
// one seeded random stream, so the world is the same on every load
export const rng = ((a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; })(7);
// the app's five verdict colors: adopted, partly, already in the rule, explained, declined
export const VC = { a: 0x3ddc97, p: 0xf5c451, r: 0xa98bff, e: 0x8b9bb4, d: 0xff5a52 };
export const WATER = 0x2f9bff, YELLOW = 0xf5c451, RED = 0xff3b30, GREEN = 0x2fcf86;
export const ease = {
  io: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  out: (t) => 1 - Math.pow(1 - t, 3),
  in: (t) => t * t * t,
  back: (t) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2),
};
export const seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1); // 0..1 progress of t through [a, b]

export const mat = {
  brass: new THREE.MeshStandardMaterial({ color: 0xc9a063, metalness: 0.9, roughness: 0.3 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x93a4b8, metalness: 0.85, roughness: 0.34 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1a222e, metalness: 0.6, roughness: 0.45 }),
  copper: new THREE.MeshStandardMaterial({ color: 0xd9824a, metalness: 0.85, roughness: 0.28 }),
  iron: new THREE.MeshStandardMaterial({ color: 0x2f6fae, metalness: 0.6, roughness: 0.3 }),
  white: new THREE.MeshStandardMaterial({ color: 0xf2f1ec, roughness: 0.55 }),
  yellow: new THREE.MeshStandardMaterial({ color: YELLOW, metalness: 0.25, roughness: 0.4, emissive: YELLOW, emissiveIntensity: 0.22 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xcfe6ff, roughness: 0.06, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.2, clearcoat: 1 }),
};
export const glow = (color, k = 1) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: k, roughness: 0.25 });

export function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
export const dotTex = canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "#fff"); r.addColorStop(0.45, "rgba(255,255,255,.7)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }, false);
export const softTex = canvasTex(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, "rgba(255,255,255,.55)"); r.addColorStop(0.5, "rgba(255,255,255,.18)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 128, 128); }, false);

const _d = V();
export function rod(a, b, r, material, radial = 16) { // a cylinder from a to b
  _d.copy(b).sub(a); const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, _d.length(), radial), material);
  m.position.copy(a).addScaledVector(_d, 0.5); m.quaternion.setFromUnitVectors(UP, _d.clone().normalize()); return m;
}
export function tube(points, r, material, n = 48, radial = 16) {
  const c = points.isCurve ? points : new THREE.CatmullRomCurve3(points); c.isCurve = true;
  const m = new THREE.Mesh(new THREE.TubeGeometry(c, n, r, radial), material); m.userData.curve = c; return m;
}
export function box(w, h, d, material, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); m.position.set(x, y, z); return m; }
export function ring(r, t, material) { return new THREE.Mesh(new THREE.TorusGeometry(r, t, 12, 48), material); }
// a hand wheel facing +z, spinning round z
export function wheel(r, material, spokes = 5) {
  const g = new THREE.Group(); g.add(ring(r, r * 0.11, material));
  for (let i = 0; i < spokes; i++) { const a = (i / spokes) * Math.PI * 2; g.add(rod(V(0, 0, 0), V(Math.cos(a) * r, Math.sin(a) * r, 0), r * 0.07, material, 8)); }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.2, r * 0.2, r * 0.3, 20), material); hub.rotation.x = Math.PI / 2; g.add(hub); return g;
}
// a soft pool of light on a floor
export function pool(r, color, opacity = 0.5) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 48), new THREE.MeshBasicMaterial({ map: softTex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; return m;
}

// A scale for point sprites, kept so point shaders have one place to be resized from.
export const PT = { value: 1 };

/* Glow. Profiling version 1 showed the full-size post-processing chain cost 18 of every 24 ms. Drawing the scene a second time for
   the glow was no better: every material then swaps between two shader programs each frame. So the picture is drawn once, straight
   to the screen. The finished frame is copied, thresholded, shrunk five times and added back up, and that is laid over the next
   frame. The screen's buffer is bound once a frame, and every step after the copy is a few thousand pixels. */
function makeGlow(renderer) {
  const tri = new THREE.BufferGeometry(); tri.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); tri.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  const oc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), qs = new THREE.Scene(), quad = new THREE.Mesh(tri); quad.frustumCulled = false; qs.add(quad);
  const VS = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }";
  const mk = (fs, more) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: "varying vec2 vUv; uniform sampler2D a; uniform sampler2D b; uniform vec2 px; uniform float k;\n" + fs, uniforms: { a: { value: null }, b: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } }, depthTest: false, depthWrite: false, ...more });
  const TAP4 = "(texture2D(a, vUv + px * vec2(-1., -1.)).rgb + texture2D(a, vUv + px * vec2(1., -1.)).rgb + texture2D(a, vUv + px * vec2(-1., 1.)).rgb + texture2D(a, vUv + px * vec2(1., 1.)).rgb)";
  // the copy holds what the screen shows (tone mapped, sRGB), so the threshold is on screen brightness and whiteness: a strong red or green stays its own colour, only what is nearly white glows
  const bright = mk(`void main(){ vec3 c = ${TAP4} * .25; float l = .5 * max(c.r, max(c.g, c.b)) + .5 * dot(c, vec3(.3333)); gl_FragColor = vec4(pow(c, vec3(2.2)) * smoothstep(k, k + .13, l), 1.); }`);
  const down = mk(`void main(){ gl_FragColor = vec4((texture2D(a, vUv).rgb * 4. + ${TAP4}) / 8., 1.); }`);
  const up = mk("void main(){ vec3 t = texture2D(b, vUv + px * vec2(-2., 0.)).rgb + texture2D(b, vUv + px * vec2(2., 0.)).rgb + texture2D(b, vUv + px * vec2(0., -2.)).rgb + texture2D(b, vUv + px * vec2(0., 2.)).rgb + 2. * (texture2D(b, vUv + px * vec2(-1., -1.)).rgb + texture2D(b, vUv + px * vec2(1., -1.)).rgb + texture2D(b, vUv + px * vec2(-1., 1.)).rgb + texture2D(b, vUv + px * vec2(1., 1.)).rgb); gl_FragColor = vec4(texture2D(a, vUv).rgb + t / 12., 1.); }");
  const lay = mk("void main(){ vec3 c = texture2D(a, vUv).rgb * k; gl_FragColor = vec4(pow(1. - exp(-c), vec3(1. / 2.2)), 1.); }", { blending: THREE.AdditiveBlending, transparent: true });
  const rt = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  const lv = [0, 1, 2, 3, 4].map(rt), ups = [0, 1, 2, 3].map(rt), zero = new THREE.Vector2(); let copy = null, fresh = false, tick = 0;
  const pass = (m, to, a, b) => { m.uniforms.a.value = a.texture || a; if (b) { m.uniforms.b.value = b.texture; m.uniforms.px.value.set(0.5 / b.width, 0.5 / b.height); } else { const i = a.image || a; m.uniforms.px.value.set(1 / i.width, 1 / i.height); } quad.material = m; renderer.setRenderTarget(to); renderer.render(qs, oc); };
  return {
    size(w, h) { copy?.dispose(); copy = new THREE.FramebufferTexture(w, h); copy.minFilter = copy.magFilter = THREE.LinearFilter; fresh = false; lv.forEach((t, i) => t.setSize(Math.ceil(w / (4 << i)), Math.ceil(h / (4 << i)))); ups.forEach((t, i) => t.setSize(Math.ceil(w / (4 << i)), Math.ceil(h / (4 << i)))); },
    // call with the finished picture still bound: lay the last frame's glow over it, then work out this frame's for the next
    after(strength) {
      if (strength <= 0.01) { fresh = false; tick = 0; return; }
      const even = !(tick++ & 1); if (even) renderer.copyFramebufferToTexture(copy, zero); // the work is spread over two frames: copy and shrink on one, add back up on the next
      if (fresh) { lay.uniforms.k.value = strength * 0.8; const ac = renderer.autoClear; renderer.autoClear = false; pass(lay, null, ups[0]); renderer.autoClear = ac; }
      if (even) { bright.uniforms.k.value = 0.84; pass(bright, lv[0], copy); for (let i = 1; i < 5; i++) pass(down, lv[i], lv[i - 1]); }
      else { pass(up, ups[3], lv[3], lv[4]); for (let i = 2; i >= 0; i--) pass(up, ups[i], lv[i], ups[i + 1]); fresh = true; }
      renderer.setRenderTarget(null);
    },
  };
}

const NOGLOW = new URLSearchParams(location.search).has("noglow");
export function boot() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  // About 3.4 million pixels are drawn whatever the screen: a laptop panel, a 1080p monitor or a 4K one. Worked out again when the window
  // changes or moves to another screen, so plugging in a monitor never leaves the page at the wrong size.
  const pick = () => THREE.MathUtils.clamp(Math.sqrt(3.4e6 / Math.max(innerWidth * innerHeight, 1)), 0.5, Math.min(devicePixelRatio || 1, 2)); let dpr = pick();
  renderer.setPixelRatio(dpr); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false; // a space asks for new shadows (G.shadows = true) only when something moved
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.86; renderer.localClippingEnabled = true;
  document.getElementById("gl").appendChild(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color("#cfe0ea"); scene.fog = new THREE.Fog(0xcfe0ea, 1500, 3600);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.45;
  const cam = new THREE.PerspectiveCamera(38, 1, 0.5, 9000), glowPass = makeGlow(renderer), buf = new THREE.Vector2();
  const G = { renderer, scene, cam, dpr, shadows: true, glow: glowPass };
  G.size = () => { G.dpr = dpr = pick(); renderer.setPixelRatio(dpr); renderer.setSize(innerWidth, innerHeight); renderer.getDrawingBufferSize(buf); glowPass.size(buf.x, buf.y); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); G.shadows = true; };
  G.render = (strength) => { renderer.shadowMap.needsUpdate = G.shadows; G.shadows = false; renderer.render(scene, cam); if (!NOGLOW) glowPass.after(strength); };
  addEventListener("resize", G.size); G.size();
  { let m; const watch = () => { m?.removeEventListener("change", onDpr); m = matchMedia(`(resolution: ${devicePixelRatio}dppx)`); m.addEventListener("change", onDpr); }, onDpr = () => { G.size(); watch(); }; watch(); } // moved to a screen with another pixel density
  return G;
}
