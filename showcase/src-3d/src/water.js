// Water falling from a spout onto a water surface, as one piece: a stream that narrows as it falls and ends exactly on the surface,
// a small flared foot where it lands, rings that spread from that same point, and a few drops thrown up round it.
// The group's origin is the landing point. Draw order is fixed (surface, rings, stream, foot, drops), so the stream is never hidden by the water it lands on.
import { THREE } from "./core.js";

const VS = "uniform float uT; varying vec3 vN; varying vec3 vV; varying vec2 vUv; void main(){ vec3 p = position; float a = uv.y * 26. - uT * 13.; p.x += sin(a) * .03 * (1. - uv.y * .4) * length(position.xz); p.z += cos(a * .8) * .03 * length(position.xz); vec4 mv = modelViewMatrix * vec4(p, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vUv = uv; gl_Position = projectionMatrix * mv; }";
const FS = "uniform float uT, uA; uniform vec3 uC0, uC1; varying vec3 vN; varying vec3 vV; varying vec2 vUv; void main(){ float f = 1. - abs(dot(normalize(vN), normalize(vV))); float s = .5 + .5 * sin(vUv.y * 9. + uT * 9. + sin(vUv.y * 31. - uT * 23.) * .8); vec3 c = mix(uC0, uC1, pow(f, 1.25)); c += vec3(.5) * smoothstep(.16, .03, abs(f - .38)) * (.65 + .35 * s); c += vec3(.1) * s * (1. - f); gl_FragColor = vec4(c, uA); }";

export function makeFall({ drop, r0, r1, rings, c0 = [0.62, 0.82, 0.97], c1 = [0.16, 0.44, 0.82], ringC = [0.9, 0.96, 1], order = 2, drops = 10 }) {
  const g = new THREE.Group(), U = { uT: { value: 0 }, uA: { value: 0.94 }, uC0: { value: new THREE.Vector3(...c0) }, uC1: { value: new THREE.Vector3(...c1) } };
  const mat = () => new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false });
  // the stream hangs from the spout: y = 0 at the top, -1 at the bottom, and it is stretched to length
  const prof = []; for (let i = 0; i <= 18; i++) { const t = i / 18; prof.push(new THREE.Vector2(r1 + (r0 - r1) * Math.pow(1 - t, 2.2), t - 1)); } // lathe wants y going up: t = 1 is the spout
  const stream = new THREE.Mesh(new THREE.LatheGeometry(prof, 24), mat()); stream.position.y = drop; stream.renderOrder = order + 1; g.add(stream);
  // while it is still falling the leading end is a rounded drop, not a cut pipe
  const tip = new THREE.Mesh(new THREE.SphereGeometry(r1, 20, 14), mat()); tip.scale.set(1, 1.7, 1); tip.renderOrder = order + 1; g.add(tip);
  // the foot: the stream spreads into the surface
  const fp = []; for (let i = 0; i <= 10; i++) { const t = i / 10; fp.push(new THREE.Vector2(r1 * (1 + 2.1 * Math.pow(1 - t, 2.6)), r1 * 1.5 * t)); }
  const foot = new THREE.Mesh(new THREE.LatheGeometry(fp, 28), mat()); foot.renderOrder = order + 2; g.add(foot);
  // rings on the surface, from the landing point outward
  const RU = { uT: { value: 0 }, uA: { value: 0 }, uR: { value: r1 / rings }, uC: { value: new THREE.Vector3(...ringC) } };
  const ring = new THREE.Mesh(new THREE.CircleGeometry(rings, 64), new THREE.ShaderMaterial({ uniforms: RU, transparent: true, depthWrite: false,
    vertexShader: "varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `uniform float uT, uA, uR; uniform vec3 uC; varying vec2 vP; void main(){ float r = length(vP) / ${rings.toFixed(3)}; float a = atan(vP.y, vP.x); float w = sin(r * 34. - uT * 7.5 + sin(a * 3. + uT) * .35); float crest = smoothstep(.55, 1., w), trough = smoothstep(-.4, -1., w); float fade = pow(1. - r, 1.6) * smoothstep(1., .92, r);
      float lip = smoothstep(uR * 3.4, uR * 1.9, r) * smoothstep(uR * .9, uR * 1.5, r); float al = (crest * .75 + lip * .9) * fade + trough * .22 * fade; vec3 c = mix(vec3(.05, .16, .34), uC, clamp((crest + lip) / max(crest + lip + trough * .3, .001), 0., 1.)); gl_FragColor = vec4(c, al * uA); }` }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.012 * rings; ring.renderOrder = order; g.add(ring);
  // drops thrown up round the landing point
  const dm = new THREE.MeshBasicMaterial({ color: new THREE.Color(ringC[0] * 0.86, ringC[1] * 0.93, ringC[2]), transparent: true, opacity: 0.85, depthWrite: false }), dg = new THREE.SphereGeometry(1, 8, 6);
  const ds = Array.from({ length: drops }, (_, i) => { const m = new THREE.Mesh(dg, dm); m.renderOrder = order + 3; m.userData = { a: i * 2.399, v: 0.55 + ((i * 7) % 5) * 0.13, ph: (i * 0.618) % 1, s: r1 * (0.1 + ((i * 3) % 4) * 0.035), T: 0.42 + ((i * 5) % 3) * 0.09 }; g.add(m); return m; });
  let on = 0;
  return { group: g, stream,
    // open: 0 shut, 1 running. The stream grows down from the spout, and the surface only answers once it has landed.
    set(open, now, dt = 0.016, d = drop) { U.uT.value = RU.uT.value = now; const len = Math.max(open, 0.001) * d; stream.position.y = d; tip.visible = open > 0.01 && open < 0.985; tip.position.y = d - len; stream.visible = open > 0.01; stream.scale.set(1, len, 1); const landed = open > 0.97 ? 1 : 0; on += (landed - on) * Math.min(1, dt * 7);
      foot.visible = ring.visible = on > 0.02; const pulse = 1 + 0.07 * Math.sin(now * 17) + 0.04 * Math.sin(now * 29); foot.scale.set(on * pulse, on * (0.85 + 0.15 * Math.sin(now * 23)), on * pulse); RU.uA.value = on;
      for (const m of ds) { const u = m.userData, t = ((now / u.T + u.ph) % 1), h = u.v * r1 * 7 * (t - t * t) * 4 * 0.5, rr = r1 * (1.3 + u.v * 3.2 * t); m.visible = on > 0.6; m.position.set(Math.cos(u.a) * rr, h, Math.sin(u.a) * rr); m.scale.setScalar(u.s * (1 - t * 0.5)); } } };
}
