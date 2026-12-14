// Trees and bushes. Each kind is one merged shape (trunk, branches, a crown of several leaf masses) drawn many times.
// "far" shapes are light, for the 2,000 or so across the city. "near" shapes carry more leaf masses and real branches, for the street we land on.
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { THREE, canvasTex } from "./core.js";

let seed = 1234; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), col = new THREE.Color();
function paint(geo, fn) { const p = geo.attributes.position, n = geo.attributes.normal, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { fn(col, p.getX(i), p.getY(i), p.getZ(i), n.getY(i)); c.set([col.r, col.g, col.b], i * 3); } geo.setAttribute("color", new THREE.BufferAttribute(c, 3)); return geo; }
const BARK = [0.36, 0.3, 0.25];
// uv: the leaf picture fills v 0.12 to 1, the bark strip sits under it
function part(geo, leaf) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (leaf ? 2 : 1), leaf ? 0.14 + (uv.getY(i) % 1) * 0.84 : 0.05); return geo.index ? geo.toNonIndexed() : geo; }
function mass(r, x, y, z, detail, hue, sy = 1) { // one leaf mass: a lumpy ball, darker underneath, lighter where the sun lands
  let g = new THREE.IcosahedronGeometry(r, detail); g = mergeVertices(g, 1e-3); const p = g.attributes.position, a = R() * 9, b = R() * 9;
  for (let i = 0; i < p.count; i++) { const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i), k = 1 + 0.13 * Math.sin(vx * 2.6 / r + a) * Math.cos(vz * 2.9 / r + b) + 0.09 * Math.sin(vy * 4.1 / r + a * 2) + 0.05 * Math.sin((vx + vz) * 7 / r + b); p.setXYZ(i, vx * k, vy * k * sy, vz * k); }
  g.computeVertexNormals(); g.translate(x, y, z); const d = 0.86 + R() * 0.24;
  paint(g, (c, vx, vy, vz, ny) => { const lit = 0.56 + 0.44 * Math.max(0, ny * 0.6 + 0.4); c.setHSL(hue[0] + (R() - 0.5) * 0.012, hue[1], hue[2] * lit * d); });
  return part(g, true); }
function limb(a, b, r0, r1, sides = 6) { const d = new THREE.Vector3().subVectors(b, a), g = new THREE.CylinderGeometry(r1, r0, d.length(), sides, 1); g.translate(0, d.length() / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())); g.translate(a.x, a.y, a.z);
  paint(g, (c, x, y) => c.setRGB(BARK[0], BARK[1], BARK[2]).multiplyScalar(0.8 + 0.2 * Math.min(1, y / 3))); return part(g, false); }
const P = (x, y, z) => new THREE.Vector3(x, y, z);

const KINDS = {
  // a broad street tree: maple or oak
  round(hi) { const hue = [0.27, 0.42, 0.36], g = [limb(P(0, 0, 0), P(0, 3.6, 0), 0.34, 0.24, hi ? 9 : 5)], n = hi ? 9 : 4, d = hi ? 2 : 1;
    g.push(mass(2.5, 0, 6.0, 0, d, hue, 0.92)); for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 + R(), r = 1.5 + R() * 0.5, rr = 1.9 + R() * 0.5, y = 4.7 + (i % 3) * 0.9 + R() * 0.3; g.push(mass(r, Math.cos(a) * rr, y, Math.sin(a) * rr, d, [hue[0] + (R() - 0.5) * 0.03, hue[1], hue[2] * (0.92 + R() * 0.2)], 0.9));
      if (hi && i % 2 === 0) g.push(limb(P(0, 2.6 + R() * 0.6, 0), P(Math.cos(a) * rr * 0.8, y - 0.5, Math.sin(a) * rr * 0.8), 0.15, 0.07, 5)); }
    if (hi) g.push(mass(1.5, 0.3, 7.9, -0.2, d, hue, 0.85)); return g; },
  // a narrow one: pear or linden
  tall(hi) { const hue = [0.24, 0.4, 0.38], g = [limb(P(0, 0, 0), P(0, 3.0, 0), 0.26, 0.18, hi ? 8 : 5)], d = hi ? 2 : 1;
    [[1.7, 4.2], [2.0, 5.9], [1.7, 7.6], [1.1, 9.0]].forEach(([r, y], i) => { g.push(mass(r, (R() - 0.5) * 0.5, y, (R() - 0.5) * 0.5, d, [hue[0] + (R() - 0.5) * 0.03, hue[1], hue[2] * (0.9 + i * 0.05)], 1.08)); });
    if (hi) for (let i = 0; i < 5; i++) { const a = i * 1.257 + R(), y = 4.4 + i * 0.8; g.push(mass(1.05, Math.cos(a) * 1.3, y, Math.sin(a) * 1.3, 2, [hue[0] + (R() - 0.5) * 0.03, hue[1], hue[2] * (0.88 + R() * 0.2)])); if (i % 2) g.push(limb(P(0, 2.4, 0), P(Math.cos(a) * 1.0, y - 0.4, Math.sin(a) * 1.0), 0.11, 0.05, 5)); }
    return g; },
  // an evergreen
  fir(hi) { const g = [limb(P(0, 0, 0), P(0, 2.0, 0), 0.24, 0.2, hi ? 8 : 5)], n = hi ? 6 : 4;
    for (let i = 0; i < n; i++) { const t = i / (n - 1), r = 2.5 * (1 - t * 0.78), h = 2.9 - t * 0.8, c = new THREE.ConeGeometry(r, h, hi ? 14 : 8, 2); const p = c.attributes.position; for (let j = 0; j < p.count; j++) { const y = p.getY(j); if (y < -h / 2 + 0.01) { const a = Math.atan2(p.getZ(j), p.getX(j)), k = 1 + 0.12 * Math.sin(a * (hi ? 7 : 4) + i); p.setX(j, p.getX(j) * k); p.setZ(j, p.getZ(j) * k); p.setY(j, y - 0.15 * Math.sin(a * 5 + i)); } } c.computeVertexNormals();
      c.translate(0, 2.4 + t * 6.2 + h / 2 - 1.2, 0); paint(c, (k, x, y, z, ny) => k.setHSL(0.36 + (R() - 0.5) * 0.01, 0.34, (0.2 + t * 0.05) * (0.7 + 0.3 * Math.max(0, ny + 0.5)))); g.push(part(c, true)); }
    return g; },
  // a garden bush
  bush(hi) { const hue = [0.29, 0.4, 0.31], g = [], n = hi ? 6 : 3, d = hi ? 2 : 1; for (let i = 0; i < n; i++) { const a = (i / n) * 6.283, rr = i ? 0.75 : 0; g.push(mass(0.75 + R() * 0.3, Math.cos(a) * rr, 0.62 + R() * 0.25, Math.sin(a) * rr, d, [hue[0] + (R() - 0.5) * 0.04, hue[1], hue[2] * (0.9 + R() * 0.25)], 0.85)); } return g; },
};

export function makeTrees(CL, T) {
  const leaf = canvasTex(512, 512, (g, s) => { g.fillStyle = "#b7b7b7"; g.fillRect(0, 0, s, s); let q = 77; const r = () => ((q = (q * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 5200; i++) { const x = r() * s, y = r() * s * 0.88, v = 158 + r() * 97; g.fillStyle = `rgb(${v * 0.96 | 0},${v | 0},${v * 0.86 | 0})`; g.beginPath(); g.ellipse(x, y, 3 + r() * 5, 1.6 + r() * 2.6, r() * 3.14, 0, 6.3); g.fill(); }
    g.fillStyle = "#d8d2cc"; g.fillRect(0, s * 0.9, s, s * 0.1); for (let i = 0; i < 60; i++) { g.fillStyle = "rgba(60,50,40,.25)"; g.fillRect(r() * s, s * 0.9, 1 + r() * 2, s * 0.1); } });
  leaf.wrapS = THREE.RepeatWrapping;
  const mat = new THREE.MeshStandardMaterial({ map: leaf, vertexColors: true, roughness: 0.95, clippingPlanes: CL });
  mat.onBeforeCompile = (sh) => { sh.uniforms.uT = T; sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uT;").replace("#include <begin_vertex>", "#include <begin_vertex>\n#ifdef USE_INSTANCING\n{ float ph = instanceMatrix[3].x * .21 + instanceMatrix[3].z * .17; float up = max(position.y - 1.6, 0.); transformed.x += (sin(uT * 1.1 + ph) + .4 * sin(uT * 2.7 + ph * 1.7 + position.y)) * .022 * up; transformed.z += cos(uT * .9 + ph * 1.3) * .016 * up; }\n#endif"); };
  const o = new THREE.Object3D(), c = new THREE.Color();
  // list: [x, z, size, turn, tint] in world units. Returns one mesh.
  function field(kind, hi, list) { const geo = mergeGeometries(KINDS[kind](hi)), m = new THREE.InstancedMesh(geo, mat, Math.max(list.length, 1)); m.count = list.length;
    list.forEach((t, i) => { o.position.set(t[0], t[5] || 0, t[1]); o.scale.set(t[2], t[2] * (0.92 + (t[4] % 0.2)), t[2]); o.rotation.y = t[3]; o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.setHSL(0.26, 0, 0.98 + t[4] * 0.3)); });
    m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false; return m; }
  return { field, mat };
}
