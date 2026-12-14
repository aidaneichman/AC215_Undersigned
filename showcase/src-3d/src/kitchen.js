// The kitchen at the end of the lead pipe: a counter, a sink, a brass tap in front of a bright window, and the water.
// We come in out of the spout and leave down the drain.
import { THREE, V, mat, rod, box, canvasTex, clamp, softTex, lerp, smoothstep } from "./core.js";
import { makeFall } from "./water.js";

export function makeKitchen(G) {
  const root = new THREE.Group(); root.position.set(0, 6000, 0); root.visible = false; G.scene.add(root);
  const P = (x, y, z) => V(x, y + 6000, z), SKY = new THREE.Color("#7f9a97");
  const wallM = new THREE.MeshStandardMaterial({ color: 0x86a3a0, roughness: 0.95 }), stone = new THREE.MeshStandardMaterial({ color: 0x3b4450, roughness: 0.35, metalness: 0.1 }), wood = new THREE.MeshStandardMaterial({ color: 0xb98d5e, roughness: 0.6 }), white = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.5 }), steel = new THREE.MeshStandardMaterial({ color: 0xaeb9c6, roughness: 0.28, metalness: 0.9 }), leaf = new THREE.MeshStandardMaterial({ color: 0x4f8a57, roughness: 0.8 });
  // back wall, with a tiled strip above the counter
  const tiles = canvasTex(512, 256, (g) => { g.fillStyle = "#dfe7e6"; g.fillRect(0, 0, 512, 256); g.strokeStyle = "#b9c4c4"; g.lineWidth = 3; for (let x = 0; x <= 512; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke(); } for (let y = 0; y <= 256; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); } }); tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping; tiles.repeat.set(10, 1);
  root.add(box(160, 80, 1, wallM, 0, 34, -13), new THREE.Mesh(new THREE.PlaneGeometry(160, 8), new THREE.MeshStandardMaterial({ map: tiles, bumpMap: tiles, bumpScale: 2.2, roughness: 0.22, envMapIntensity: 1.3 })).translateY(4).translateZ(-12.4));
  // the window: the light comes from behind the tap
  const WXc = 9, pane = new THREE.Mesh(new THREE.PlaneGeometry(30, 26), new THREE.MeshBasicMaterial({ map: canvasTex(64, 256, (g) => { const l = g.createLinearGradient(0, 0, 0, 256); l.addColorStop(0, "#bfe0ff"); l.addColorStop(0.5, "#eef6ff"); l.addColorStop(0.62, "#cfe6c4"); l.addColorStop(1, "#8fbf86"); g.fillStyle = l; g.fillRect(0, 0, 64, 256); g.fillStyle = "rgba(96,150,92,.55)"; [[10, 150, 26], [40, 140, 30], [58, 162, 20]].forEach(([x, y, r]) => { g.beginPath(); g.ellipse(x, y, r * 0.5, r, 0, 0, 7); g.fill(); }); }), color: new THREE.Color(1.12, 1.12, 1.12) })); pane.position.set(WXc, 22.5, -12.3); root.add(pane);
  [[32.4, 1.4, 0, 13.6], [32.4, 1.4, 0, -13.6], [1.4, 28, -15.6, 0], [1.4, 28, 15.6, 0], [0.7, 26, 0, 0], [30, 0.7, 0, 3]].forEach(([w, h, dx, dy]) => root.add(box(w, h, 1.2, white, WXc + dx, 22.5 + dy, -12)));
  root.add(box(34, 1, 1.2, white, WXc, 8.6, -11.9)); // the sill, kept behind the tap's post
  { const pot = new THREE.Mesh(new THREE.CylinderGeometry(2, 1.5, 3, 20), new THREE.MeshStandardMaterial({ color: 0xc9774f, roughness: 0.8 })); pot.scale.setScalar(0.6); pot.position.set(WXc + 10, 10, -11.7); root.add(pot); for (let i = 0; i < 7; i++) { const l = new THREE.Mesh(new THREE.SphereGeometry(1.5, 10, 8), leaf); l.scale.set(0.5, 1.5, 0.3); l.scale.multiplyScalar(0.7); l.position.set(WXc + 10 + Math.sin(i * 2.4) * 1.1, 12.2 + (i % 3) * 0.6, -11.7 + Math.cos(i * 2.4) * 0.4); l.rotation.z = Math.sin(i * 2.4) * 0.6; root.add(l); } }
  // the counter, with a steel sink let into it
  const SW = 13, SD = 5.5, SH = 5.6, cz = -2.5; // the sink: half width, half depth, depth, centre
  [-1, 1].forEach((k) => root.add(box(100 - SW, 2, 22, stone, (k * (100 + SW)) / 2, -1, -2))); root.add(box(2 * SW, 2, 6, stone, 0, -1, 6), box(2 * SW, 2, 5, stone, 0, -1, -10.5), box(200, 34, 1, wood, 0, -19, 8.4));
  root.add(box(2 * SW, 0.5, 2 * SD, steel, 0, -SH, cz)); [[-SW + 0.25, 0, 0.5, 2 * SD], [SW - 0.25, 0, 0.5, 2 * SD], [0, -SD + 0.25, 2 * SW - 1, 0.5], [0, SD - 0.25, 2 * SW - 1, 0.5]].forEach(([x, z, w, d]) => root.add(box(w, SH - 0.06, d, steel, x, -SH / 2 - 0.03, cz + z))); /* the walls stand inside the opening, just under the counter top, so no two faces share a plane */
  [[-SW + 0.1, 0, 1.0, 2 * SD + 0.8], [SW - 0.1, 0, 1.0, 2 * SD + 0.8], [0, -SD + 0.1, 2 * SW - 0.8, 1.0], [0, SD - 0.1, 2 * SW - 0.8, 1.0]].forEach(([x, z, w, d]) => root.add(box(w, 0.14, d, steel, x, 0.07, cz + z))); // the rim lies on the counter
  { const d = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.3, 28), new THREE.MeshBasicMaterial({ color: 0x06080c })); d.position.set(0, -SH + 0.32, cz - 0.5); const r = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.22, 10, 28), steel); r.rotation.x = Math.PI / 2; r.position.copy(d.position); root.add(d, r); }
  // the tap
  const tipY = 8.2, tipZ = cz - 0.5, curve = new THREE.CatmullRomCurve3([V(0, 0, -10.2), V(0, 9, -10.2), V(0, 12.4, -9.2), V(0, 13, -7), V(0, 11.6, tipZ - 0.6), V(0, tipY, tipZ)], false, "catmullrom", 0.4);
  root.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.9, 20), mat.brass), new THREE.Mesh(new THREE.CylinderGeometry(1.7, 2.1, 1.4, 28), mat.brass).translateY(0.7).translateZ(-10.2));
  { const lip = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.22, 10, 24), mat.brass); lip.rotation.x = Math.PI / 2; lip.position.set(0, tipY, tipZ); root.add(lip, rod(V(0, 4.6, -10.2), V(-3.6, 5.6, -10.6), 0.42, mat.brass, 12)); const k = new THREE.Mesh(new THREE.SphereGeometry(0.8, 16, 12), mat.brass); k.position.set(-3.6, 5.6, -10.6); /* the handle is on the far side of the post, so nothing sits behind the water */ root.add(k); }
  // two cups and a board, for scale
  root.add(box(11, 0.7, 15, wood, -25, 7.2, -11.2).rotateX(-0.12)); [-33, -38].forEach((x, i) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.4, 3.4, 20), i ? white : new THREE.MeshStandardMaterial({ color: 0x2f6fae, roughness: 0.4 })); c.position.set(x, 1.7, -7 + i * 2); root.add(c); });
  // the water: a stream with the window behind it, a pool in the sink, rings where it lands
  const WY = -1.5, BY = -SH + 0.3; let lvl = 0; // the sink is nearly full, so you see the water land
  const pondM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: { value: 0 }, uA: { value: 0 } }, vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: "uniform float uT, uA; varying vec2 vUv; void main(){ float w = sin(vUv.x * 21. + uT * 1.3) * sin(vUv.y * 9. - uT * .9); vec3 c = mix(vec3(.24, .47, .74), vec3(.4, .64, .88), .5 + .5 * w * .5 + (vUv.y - .5) * .35); c += vec3(.5, .52, .5) * smoothstep(.62, .95, vUv.y) * smoothstep(.2, .45, vUv.x) * smoothstep(.95, .7, vUv.x) * (.6 + .4 * w) * .55; gl_FragColor = vec4(c, uA * .93); }" });
  const pond = new THREE.Mesh(new THREE.PlaneGeometry(2 * SW - 1, 2 * SD - 1), pondM); pond.rotation.x = -Math.PI / 2; pond.position.set(0, WY, cz); pond.renderOrder = 1; root.add(pond);
  const fall = makeFall({ drop: tipY - 0.15 - WY, r0: 0.66, r1: 0.36, rings: 4.6, order: 2 }); fall.group.position.set(0, WY, tipZ); root.add(fall.group);
  // light: the window behind, a soft fill from the room
  const sun = new THREE.DirectionalLight(0xfff4e2, 2.0); sun.position.set(14, 26, -30); sun.target.position.set(0, 2, 0); const fill = new THREE.DirectionalLight(0xffffff, 0.5); fill.position.set(-20, 30, 40); root.add(sun, sun.target, fill, fill.target, new THREE.HemisphereLight(0xffffff, 0xb9a58c, 0.55));
  const glare = new THREE.Mesh(new THREE.PlaneGeometry(70, 60), new THREE.MeshBasicMaterial({ map: softTex, color: 0xfff6e6, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false })); glare.position.set(WXc, 22, -11.6); root.add(glare);

  { const sunT = canvasTex(256, 256, (g) => { g.fillStyle = "#000"; g.fillRect(0, 0, 256, 256); g.filter = "blur(7px)"; g.fillStyle = "#fff"; g.beginPath(); g.moveTo(40, 20); g.lineTo(150, 20); g.lineTo(230, 236); g.lineTo(96, 236); g.closePath(); g.fill(); g.fillStyle = "#000"; g.beginPath(); g.moveTo(92, 20); g.lineTo(100, 20); g.lineTo(166, 236); g.lineTo(156, 236); g.closePath(); g.fill(); g.fillRect(0, 120, 256, 7); }, false);
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(46, 26), new THREE.MeshBasicMaterial({ map: sunT, color: 0xffe9c4, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false })); patch.rotation.x = -Math.PI / 2; patch.position.set(-12, 0.03, -1.5); root.add(patch); } // sun from the window, across the counter
  const A = { root };
  A.cams = {
    tap: () => [P(-12, 8.5, 25), P(-7.5, 6.6, -5)],
    spout: () => [P(0, tipY - 1.4, tipZ + 0.1), P(0, -SH, tipZ + 0.6)], // just under the spout, looking down at the sink
    drain: () => [P(0, -SH + 1.0, cz - 0.44), P(0, -SH - 4, cz - 0.5)], // close enough that the dark of the drain is all there is
  };
  /* ---- the way in: one shot up the inside of the tap, round the bend, out of the spout with the water, and back to where we watch from ---- */
  const inPts = [V(0, -22, -10.2), V(0, 0, -10.2), V(0, 9, -10.2), V(0, 12.4, -9.2), V(0, 13, -7), V(0, 11.6, tipZ - 0.6), V(0, tipY, tipZ)].map((p) => P(p.x, p.y, p.z));
  const boreM = new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { uT: { value: 0 } }, vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: "uniform float uT; varying vec2 vUv; void main(){ float rib = .5 + .5 * sin(vUv.x * 260. - uT * 9.); vec3 c = vec3(.062, .07, .088) * (.75 + .5 * rib); c += vec3(.5, .56, .6) * smoothstep(.72, 1., vUv.x) * (.25 + .75 * smoothstep(.2, .8, sin(vUv.y * 6.2832) * .5 + .5)); gl_FragColor = vec4(c, 1.); }" });
  const bore = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(inPts, false, "catmullrom", 0.4), 120, 0.8, 24), boreM); bore.visible = false; bore.raycast = () => {}; bore.parent || G.scene.add(bore);
  const tapCam = A.cams.tap(), flight = new THREE.CatmullRomCurve3([...inPts, P(0.1, 5.6, tipZ + 0.5), P(-1.6, 4.6, 4), P(-8, 7, 15), tapCam[0]], false, "catmullrom", 0.4), uAt = (y, from) => { let u = from; while (u < 1 && !(flight.getPointAt(u).y - 6000 < y) === (from > 0.2)) u += 0.002; return u; };
  const U_IN = (() => { let u = 0; while (flight.getPointAt(u).y < 6006.4) u += 0.002; return u; })(), U_OUT = (() => { let u = U_IN + 0.1; while (u < 1 && flight.getPointAt(u).y > 6000 + tipY) u += 0.002; return u; })(), T_IN = 2.9, T_PIPE = 0.95, UP_IN = V(0.02, 0.6, -1).normalize(), UPY = V(0, 1, 0), upv = V(), fp = V(), ft = V(), LAND = P(0, WY, tipZ - 0.3);
  let shotK = ""; A.shotLen = { spout: T_IN }; A.shotFree = {}; A.startShot = (id) => { shotK = id; bore.visible = true; }; A.endShot = () => { shotK = ""; bore.visible = false; };
  const shotIn = (c) => { const t = c.shotT, r = clamp((t - T_PIPE) / (T_IN - T_PIPE), 0, 1), u = t < T_PIPE ? lerp(U_IN, U_OUT, t / T_PIPE) : U_OUT + (1 - U_OUT) * (1 - Math.pow(1 - r, 2.6)) /* steady up the pipe, then out and slowing as we come round to look */, k = smoothstep(u, U_OUT + 0.01, U_OUT + 0.32), b = smoothstep(t, T_IN - 0.5, T_IN);
    flight.getPointAt(Math.min(u, 1), fp); flight.getPointAt(Math.min(1, u + 0.03), ft); ft.sub(fp).normalize().multiplyScalar(6).add(fp).lerp(LAND, smoothstep(u, U_OUT - 0.01, U_OUT + 0.06)).lerp(tapCam[1], smoothstep(u, U_OUT + 0.25, 1)); /* out of the spout we watch the water land, then settle on the usual view */
    c.pos.lerpVectors(fp, c.pos, b); c.tgt.lerpVectors(ft, c.tgt, b); c.up = upv.lerpVectors(UP_IN, UPY, smoothstep(k, 0.05, 0.8)).normalize(); c.fov = lerp(62, 38, smoothstep(u, U_OUT - 0.1, 1)); c.near = lerp(0.08, 0.5, smoothstep(u, U_OUT + 0.1, U_OUT + 0.3)); boreM.uniforms.uT.value = c.now; };
  A.update = (c) => { const { S, now, dt } = c;
    G.scene.background.copy(SKY); G.scene.fog.color.copy(SKY); G.scene.fog.near = 400; G.scene.fog.far = 900; 
    const tp = clamp(S.tap, 0, 1); pondM.uniforms.uT.value = now; const landed = tp > 0.97; lvl = tp < 0.05 ? 0 : Math.min(1, lvl + (landed ? dt / 2.2 : 0)); const e = lvl * lvl * (3 - 2 * lvl), wy = BY + (WY - BY) * e; /* the basin fills from the drain up, and only once the water has reached it */
    pond.position.y = wy; pond.visible = lvl > 0.001; pondM.uniforms.uA.value = Math.min(1, lvl * 8); fall.group.position.y = wy; fall.set(tp, now, dt, tipY - 0.15 - wy);
    if (shotK === "spout" && c.shotT >= 0) shotIn(c);
  };
  return A;
}
