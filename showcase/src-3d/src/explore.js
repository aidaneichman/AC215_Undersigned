// The free camera: Google Earth by hand. Drag turns the world round the point you look at, scroll and pinch zoom towards
// the pointer, right-drag or two fingers slide the ground, and everything keeps a little momentum when you let go.
// It owns the same two vectors the stage uses (pos, tgt), so a guided move can always start from wherever it was left.
import { THREE, V, clamp } from "./core.js";

const DEF = { d: [45, 1900], pol: [0.1, 1.5], R: 760, c: [0, 0], az: null, floor: true };

export function makeCtl(cam, pos, tgt, env) {
  // env.lim(): the limits of the scene we are in. env.fix(x, z, y): the nearest height the camera may have there.
  const C = { on: false, az: 0, pol: 1, d: 300, dGoal: 300, vAz: 0, vPol: 0, spin: 0, spinK: 0, touched: -1e9, off: 0, drag: false };
  const vPan = V(), anchor = V(), fly = V(), rt = V(), fw = V(), ray = new THREE.Raycaster(), nd = new THREE.Vector2(), tmp = V(); let hasAnchor = false, flying = false;
  const L = () => ({ ...DEF, ...(env.lim() || {}) });
  C.adopt = () => { tmp.copy(pos).sub(tgt); C.d = C.dGoal = Math.max(tmp.length(), 1); C.pol = Math.acos(clamp(tmp.y / C.d, -1, 1)); C.az = Math.atan2(tmp.x, tmp.z); C.vAz = C.vPol = 0; vPan.set(0, 0, 0); C.off = 0; hasAnchor = flying = false; C.on = true; C.spinK = 0; };
  C.release = () => { C.on = false; C.drag = false; };
  C.touch = (now) => { C.touched = now; };
  // the point on the level of the target that is under a place on the screen
  C.ground = (x, y, out) => { nd.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2); ray.setFromCamera(nd, cam); const o = ray.ray.origin, d = ray.ray.direction, t = (tgt.y - o.y) / d.y; if (!(t > 0) || t > C.d * 8) return null; return out.copy(o).addScaledVector(d, t); };
  C.ray = (x, y) => { nd.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2); ray.setFromCamera(nd, cam); return ray.ray; };
  C.orbit = (dx, dy, dtE) => { const a = -dx * 0.0052, p = -dy * 0.0044; C.az += a; C.pol += p; const k = 0.5; C.vAz += (a / dtE - C.vAz) * k; C.vPol += (p / dtE - C.vPol) * k; flying = false; };
  C.pan = (dx, dy, dtE) => { const s = (C.d * 2 * Math.tan((cam.fov * Math.PI) / 360)) / innerHeight; rt.set(Math.cos(C.az), 0, -Math.sin(C.az)); fw.set(-Math.sin(C.az), 0, -Math.cos(C.az)); tmp.set(0, 0, 0).addScaledVector(rt, -dx * s).addScaledVector(fw, (dy * s) / Math.max(0.3, Math.cos(C.pol))); tgt.add(tmp); vPan.lerp(tmp.divideScalar(dtE), 0.5); flying = false; };
  C.zoom = (factor, x, y) => { C.dGoal = C.dGoal * factor; hasAnchor = !!(x != null && C.ground(x, y, anchor)); flying = false; };
  C.twist = (a) => { C.az += a; };
  C.letGo = (stale) => { if (stale) { C.vAz = C.vPol = 0; vPan.set(0, 0, 0); } };
  C.flyTo = (p, k = 0.45) => { fly.copy(p); fly.y = tgt.y; flying = true; hasAnchor = false; C.dGoal = C.d * k; C.vAz = C.vPol = 0; vPan.set(0, 0, 0); };
  C.step = (dt, now) => {
    const lim = L(), idle = now - C.touched;
    if (!C.drag) { C.az += C.vAz * dt; C.pol += C.vPol * dt; tgt.addScaledVector(vPan, dt); const f = Math.exp(-4.2 * dt); C.vAz *= f; C.vPol *= f; vPan.multiplyScalar(Math.exp(-5.5 * dt)); }
    C.spinK += ((C.spin && idle > 3.5 ? 1 : 0) - C.spinK) * (1 - Math.exp(-(idle > 3.5 ? 0.7 : 6) * dt)); C.az += C.spin * C.spinK * dt;
    if (flying) { const k = 1 - Math.exp(-5 * dt); tgt.x += (fly.x - tgt.x) * k; tgt.z += (fly.z - tgt.z) * k; if (Math.hypot(fly.x - tgt.x, fly.z - tgt.z) < 0.3) flying = false; }
    C.dGoal = clamp(C.dGoal, lim.d[0], lim.d[1]);
    const dNew = Math.exp(Math.log(C.d) + (Math.log(C.dGoal) - Math.log(C.d)) * (1 - Math.exp(-11 * dt)));
    if (hasAnchor) { const f = dNew / C.d; tgt.x = anchor.x + (tgt.x - anchor.x) * f; tgt.z = anchor.z + (tgt.z - anchor.z) * f; if (Math.abs(dNew - C.dGoal) < 0.01 * C.dGoal) hasAnchor = false; }
    C.d = dNew;
    if (C.pol < lim.pol[0]) { C.pol = lim.pol[0]; C.vPol = 0; } if (C.pol > lim.pol[1]) { C.pol = lim.pol[1]; C.vPol = 0; }
    if (lim.az) { let a = C.az - lim.az[0]; a = Math.atan2(Math.sin(a), Math.cos(a)); if (Math.abs(a) > lim.az[1]) { C.az = lim.az[0] + Math.sign(a) * lim.az[1]; C.vAz = 0; } }
    { const dx = tgt.x - lim.c[0], dz = tgt.z - lim.c[1], r = Math.hypot(dx, dz); if (r > lim.R) { tgt.x = lim.c[0] + (dx / r) * lim.R; tgt.z = lim.c[1] + (dz / r) * lim.R; vPan.set(0, 0, 0); } }
    const sp = Math.sin(C.pol); pos.set(tgt.x + C.d * sp * Math.sin(C.az), tgt.y + C.d * Math.cos(C.pol), tgt.z + C.d * sp * Math.cos(C.az));
    if (lim.floor) { const need = env.fix(pos.x, pos.z, pos.y) - pos.y; C.off += (need - C.off) * (1 - Math.exp(-(Math.abs(need) > Math.abs(C.off) ? 16 : 5) * dt)); pos.y += C.off; } else if (lim.minY != null) pos.y = Math.max(pos.y, lim.minY);
  };
  return C;
}
