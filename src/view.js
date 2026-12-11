// Three.js viewport: dome scene, hub scene, HTML labels.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { add, sub, mul, dot, cross, norm, len, DEG } from './geometry.js';
import { baseDepth, bedChamferSize } from './blend.js';
import { PALETTE, typeColor } from './palette.js';

export { PALETTE, typeColor };
export const rampColor = (t) => {
  const stops = ['#6a3d9a', '#2f7ed8', '#14976f', '#a9b52a', '#e8a20a'].map((c) => new THREE.Color(c));
  const x = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(x);
  return '#' + stops[i].clone().lerp(stops[i + 1], x - i).getHexString();
};

const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export class Viewer {
  constructor(canvasHost, labelHost, onPick) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    canvasHost.appendChild(this.renderer.domElement);
    this.labelHost = labelHost;
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.01, 50000);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener('change', () => this.invalidate());
    this.controls.addEventListener('start', () => { this.moved = true; });
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x56606c, 2.0));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(0.6, 0.9, 1);
    this.camera.add(sun);
    this.scene.add(this.camera);
    this.content = new THREE.Group();
    this.overlay = new THREE.Group();
    this.scene.add(this.content, this.overlay);
    this.labels = { base: [], over: [] };
    this.pickers = [];

    new ResizeObserver(() => this.resize(canvasHost)).observe(canvasHost);
    this.resize(canvasHost);

    let down = null;
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
      const r = el.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
      for (const p of this.pickers) {
        const hit = ray.intersectObject(p.object, false)[0];
        if (!hit) continue;
        onPick(p.kind, p.kind === 'face' ? hit.faceIndex : hit.instanceId);
        return;
      }
    });
  }

  resize(host) {
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.lastFit && !this.moved) this.fit(...this.lastFit);
    this.invalidate();
  }

  invalidate() {
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => {
      this.pending = false;
      this.render();
    });
  }

  // fade the far side of the dome so near and far struts can be told apart
  setDepthCue(radius) {
    this.cue = radius;
    this.scene.fog = radius ? new THREE.Fog(css('--stage'), 1, 2) : null;
  }

  render() {
    if (this.scene.fog) {
      const d = this.camera.position.distanceTo(this.controls.target);
      this.scene.fog.near = d - this.cue * 0.4;
      this.scene.fog.far = d + this.cue * 2.1;
    }
    this.renderer.render(this.scene, this.camera);
    const w = this.renderer.domElement.clientWidth, h = this.renderer.domElement.clientHeight;
    const p = new THREE.Vector3(), eye = this.camera.position;
    for (const l of [...this.labels.base, ...this.labels.over]) {
      p.copy(l.pos).project(this.camera);
      let show = p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05;
      if (show && l.normal) show = l.normal.dot(eye.clone().sub(l.pos).normalize()) > 0.3;
      l.el.style.display = show ? '' : 'none';
      if (show) l.el.style.transform = `translate(-50%,-50%) translate(${((p.x + 1) / 2) * w}px,${((1 - p.y) / 2) * h}px)`;
    }
  }

  clearGroup(g) {
    g.traverse((o) => {
      o.geometry?.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      if (o.isInstancedMesh) o.dispose();
    });
    g.clear();
  }

  setLabels(which, list) {
    for (const l of this.labels[which]) l.el.remove();
    this.labels[which] = list.map(({ pos, text, cls, normal }) => {
      const el = document.createElement('span');
      el.className = 'tag ' + (cls || '');
      el.textContent = text;
      this.labelHost.appendChild(el);
      return { el, pos: V3(pos), normal: normal ? V3(normal) : null };
    });
    this.invalidate();
  }

  reset() {
    this.setDepthCue(0);
    this.clearGroup(this.content);
    this.clearGroup(this.overlay);
    for (const p of this.pickers) p.object.geometry.dispose();
    this.pickers = [];
    this.setLabels('base', []);
    this.setLabels('over', []);
  }

  // Aim from `dir` so that every point is inside the picture and centred.
  fit(points, dir, margin = 1.1) {
    this.lastFit = [points, dir, margin];
    this.moved = false;
    const f = norm(dir);
    const r = norm(cross([0, 0, 1], f)), u = cross(f, r);
    const tv = Math.tan((this.camera.fov * Math.PI) / 360), th = tv * this.camera.aspect;
    const pts = points.map((p) => [dot(p, r), dot(p, u), dot(p, f)]);
    const mid = (i) => (Math.min(...pts.map((p) => p[i])) + Math.max(...pts.map((p) => p[i]))) / 2;
    let cx = mid(0), cy = mid(1), d = 0;
    const cz = mid(2);
    for (let pass = 0; pass < 4; pass++) {
      d = Math.max(...pts.map((p) => p[2] - cz + margin * Math.max(Math.abs(p[0] - cx) / th, Math.abs(p[1] - cy) / tv)));
      // re-centre using the perspective picture
      const sx = pts.map((p) => (p[0] - cx) / (d - p[2] + cz)), sy = pts.map((p) => (p[1] - cy) / (d - p[2] + cz));
      cx += ((Math.min(...sx) + Math.max(...sx)) / 2) * d;
      cy += ((Math.min(...sy) + Math.max(...sy)) / 2) * d;
    }
    d = Math.max(...pts.map((p) => p[2] - cz + margin * Math.max(Math.abs(p[0] - cx) / th, Math.abs(p[1] - cy) / tv)));
    const target = add(add(mul(r, cx), mul(u, cy)), mul(f, cz));
    this.controls.target.copy(V3(target));
    this.camera.position.copy(V3(add(target, mul(f, d))));
    this.camera.near = d / 200;
    this.camera.far = d * 30;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.invalidate();
  }
}

// ---------- helpers ----------
const lambert = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0.05, ...extra });

function rodMatrix(a, b, radius) {
  const d = sub(b, a), L = len(d);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), V3(d).normalize());
  return new THREE.Matrix4().compose(V3(mul(add(a, b), 0.5)), q, new THREE.Vector3(radius, radius, L));
}
const unitRod = (sides = 10) => new THREE.CylinderGeometry(1, 1, 1, sides).rotateX(Math.PI / 2);

function instances(geometry, material, matrices, colors) {
  const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
  matrices.forEach((m, i) => {
    mesh.setMatrixAt(i, m);
    if (colors) mesh.setColorAt(i, new THREE.Color(colors[i]));
  });
  mesh.computeBoundingSphere();
  return mesh;
}

function line(points, color, dashed, unit = 1) {
  const g = new THREE.BufferGeometry().setFromPoints(points.map(V3));
  const mat = dashed
    ? new THREE.LineDashedMaterial({ color, dashSize: unit, gapSize: unit * 0.6, depthTest: false, transparent: true })
    : new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true });
  const l = new THREE.Line(g, mat);
  if (dashed) l.computeLineDistances();
  l.renderOrder = 5;
  return l;
}

// arc from unit direction a to unit direction b around centre c
function arc(c, a, b, r) {
  const theta = Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
  const perp = norm(sub(b, mul(a, dot(a, b))));
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const t = (theta * i) / 24;
    pts.push(add(c, mul(add(mul(a, Math.cos(t)), mul(perp, Math.sin(t))), r)));
  }
  return { pts, mid: pts[12], angle: theta * DEG };
}

function triangles(list, color, opacity) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(2), 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }));
  m.renderOrder = 2;
  return m;
}

// ---------- dome ----------
export function drawDome(viewer, { model, hp, R, sb, strutColors, faceColors, showFaces, showNames, realHubs, hubGeometries }) {
  viewer.reset();
  const { V, edges, faces, nodes } = model;
  const g = viewer.content;
  const real = realHubs && hubGeometries;
  const rodR = real ? hp.rodD / 2 / R : Math.max(hp.rodD / 2 / R, 0.0065);

  const matrices = edges.map((e) => {
    let a = V[e.a], b = V[e.b];
    if (real) {
      const u = norm(sub(b, a));
      a = add(a, mul(u, (sb.per[nodes[e.a].hubType] + hp.endGap) / R));
      b = sub(b, mul(u, (sb.per[nodes[e.b].hubType] + hp.endGap) / R));
    }
    return rodMatrix(a, b, rodR);
  });
  viewer.setDepthCue(1);
  g.add(instances(unitRod(), real ? lambert(0xffffff) : new THREE.MeshBasicMaterial(), matrices, strutColors));

  if (real) {
    hubGeometries.forEach((tri, k) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(tri, 3));
      geo.computeVertexNormals();
      const mats = model.hubTypes[k].nodes.map((v) => {
        const n = nodes[v];
        return new THREE.Matrix4().makeBasis(V3(mul(n.ex, 1 / R)), V3(mul(n.ey, 1 / R)), V3(mul(n.ez, 1 / R))).setPosition(V3(V[v]));
      });
      g.add(instances(geo, lambert(css('--hubpart'), { flatShading: true }), mats));
    });
  } else {
    const mats = V.map((p) => new THREE.Matrix4().makeTranslation(p[0], p[1], p[2]));
    g.add(instances(new THREE.SphereGeometry(Math.max(rodR * 1.9, 0.011), 14, 10), lambert(css('--node')), mats));
  }

  const facePos = faces.map((f) => f.v.map((v) => V[v]));
  if (showFaces) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(facePos.flat(2), 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(faceColors.flatMap((c) => {
      const col = new THREE.Color(c);
      return [col.r, col.g, col.b, col.r, col.g, col.b, col.r, col.g, col.b];
    }), 3));
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, lambert(0xffffff, { vertexColors: true, transparent: true, opacity: 0.72, side: THREE.DoubleSide, flatShading: true, depthWrite: false })));
  }

  // floor ring under a dome
  if (model.rim.length) {
    const pts = [];
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      pts.push([Math.cos(a) * model.baseRadius, Math.sin(a) * model.baseRadius, model.zmin]);
    }
    const ring = line(pts, css('--muted'), true, 0.04);
    ring.material.depthTest = true;
    g.add(ring);
  }

  // pick targets (not part of the visible scene)
  const nodePick = instances(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial(), V.map((p) => new THREE.Matrix4().makeTranslation(p[0], p[1], p[2])));
  const strutPick = instances(unitRod(6), new THREE.MeshBasicMaterial(), edges.map((e) => rodMatrix(V[e.a], V[e.b], 0.018)));
  const faceGeo = new THREE.BufferGeometry();
  faceGeo.setAttribute('position', new THREE.Float32BufferAttribute(facePos.flat(2), 3));
  faceGeo.computeBoundingSphere();
  const facePick = new THREE.Mesh(faceGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  viewer.pickers = [{ kind: 'hub', object: nodePick }, { kind: 'strut', object: strutPick }, { kind: 'face', object: facePick }];

  if (showNames) {
    const labels = [];
    if (edges.length <= 400)
      edges.forEach((e) => {
        const m = mul(add(V[e.a], V[e.b]), 0.5);
        labels.push({ pos: m, text: model.strutTypes[e.type].name, cls: 'strut', normal: norm(m) });
      });
    V.forEach((p, v) => labels.push({ pos: mul(p, 1.025), text: model.hubTypes[nodes[v].hubType].name, cls: 'hub', normal: p }));
    viewer.setLabels('base', labels.slice(0, 900));
  }
  viewer.invalidate();
}

// what the camera should look at: the whole dome, or the neighbourhood of the selection
export function domeFrame(model, selection) {
  const { V, edges, faces, nodes } = model;
  if (!selection) return { points: V, dir: [0.75, -1, 0.55], margin: 1.08 };
  let points, normal;
  if (selection.kind === 'hub') {
    const p = V[selection.index];
    points = nodes[selection.index].spokes.map((s) => add(p, mul(sub(V[s.w], p), 0.75)));
    normal = norm(p);
  } else {
    const ids = selection.kind === 'strut' ? edges[selection.index].faces.flatMap((f) => faces[f].v) : faces[selection.index].v;
    points = ids.map((v) => V[v]);
    normal = norm(points.reduce(add));
  }
  // a strut is read best from along its own line, which shows the face angle in profile
  if (selection.kind === 'strut') {
    const e = edges[selection.index];
    let along = norm(sub(V[e.b], V[e.a]));
    if (dot(along, [0.75, -1, 0.55]) < 0) along = mul(along, -1);
    return { points, dir: norm(add(mul(along, 1), mul(normal, 0.45))), margin: 1.2 };
  }
  const tilt = Math.abs(normal[2]) > 0.85 ? [0, -0.55, 0] : [0, 0, 0.15];
  return { points, dir: norm(add(normal, tilt)), margin: 1.15 };
}

export function drawSelection(viewer, model, selection, R, fmtLen) {
  viewer.clearGroup(viewer.overlay);
  const g = viewer.overlay, labels = [];
  if (!selection) { viewer.setLabels('over', []); return; }
  const { V, edges, faces, nodes, hubTypes, strutTypes } = model;
  const ink = css('--ink');
  const mark = ink;

  if (selection.kind === 'hub') {
    const v = selection.index, p = V[v], nd = nodes[v], h = hubTypes[nd.hubType];
    const spokes = nd.spokes;
    const rad = 0.52 * Math.min(...spokes.map((s) => edges[s.e].chord));
    const ball = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.065, 16, 12), new THREE.MeshBasicMaterial({ color: mark, depthTest: false, transparent: true }));
    ball.position.copy(V3(p));
    ball.renderOrder = 6;
    g.add(ball);
    spokes.forEach((s, i) => {
      g.add(line([p, add(p, mul(s.u, edges[s.e].chord))], mark));
      const next = spokes[(i + 1) % spokes.length];
      if (h.sockets[i].hasFace) {
        const a = arc(p, s.u, next.u, rad * (i % 2 ? 1 : 0.9));
        g.add(line(a.pts, ink));
        labels.push({ pos: a.mid, text: a.angle.toFixed(1) + '°', cls: 'angle' });
      }
    });
    // tangent plane, outward axis and the dip of the first strut
    const n = nd.ez;
    const circle = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      circle.push(add(p, mul(add(mul(nd.ex, Math.cos(a)), mul(nd.ey, Math.sin(a))), rad * 1.35)));
    }
    g.add(line(circle, css('--muted'), true, rad * 0.12));
    g.add(line([p, add(p, mul(n, rad * 1.5))], ink, true, rad * 0.1));
    const flat = norm(sub(spokes[0].u, mul(n, dot(spokes[0].u, n))));
    g.add(line([p, add(p, mul(flat, rad * 1.7))], ink));
    const dip = arc(p, flat, spokes[0].u, rad * 1.6);
    g.add(line(dip.pts, css('--measure')));
    labels.push({ pos: dip.mid, text: 'dip ' + dip.angle.toFixed(2) + '°', cls: 'angle key' });
    labels.push({ pos: add(p, mul(n, rad * 1.65)), text: h.name, cls: 'hub' });
  } else if (selection.kind === 'strut') {
    const e = edges[selection.index];
    const a = V[e.a], b = V[e.b], m = mul(add(a, b), 0.5), along = norm(sub(b, a));
    g.add(instances(unitRod(), new THREE.MeshBasicMaterial({ color: mark, depthTest: false, transparent: true }), [rodMatrix(a, b, 0.011)]));
    g.add(triangles(e.faces.map((f) => faces[f].v.map((v) => V[v])), mark, 0.16));
    if (e.faces.length === 2) {
      const into = e.faces.map((f) => {
        const o = V[faces[f].v.find((v) => v !== e.a && v !== e.b)];
        const d = sub(o, m);
        return norm(sub(d, mul(along, dot(d, along))));
      });
      const r = e.chord * 0.34;
      const arcD = arc(m, into[0], into[1], r);
      into.forEach((d) => g.add(line([m, add(m, mul(d, r * 1.35))], ink)));
      g.add(line(arcD.pts, ink));
      labels.push({ pos: arcD.mid, text: e.dihedral.toFixed(2) + '°', cls: 'angle key' });
    }
    labels.push({ pos: mul(m, 1.06), text: `${strutTypes[e.type].name}  ${fmtLen(e.chord * R)}`, cls: 'strut' });
  } else if (selection.kind === 'face') {
    const f = faces[selection.index];
    const pts = f.v.map((v) => V[v]);
    const c = mul(pts.reduce(add), 1 / 3);
    g.add(triangles([pts], mark, 0.22));
    g.add(line([...pts, pts[0]], mark));
    for (let i = 0; i < 3; i++) {
      const p = pts[i], u = norm(sub(pts[(i + 1) % 3], p)), w = norm(sub(pts[(i + 2) % 3], p));
      const a = arc(p, u, w, edges[f.edges[i]].chord * 0.2);
      g.add(line(a.pts, ink));
      labels.push({ pos: add(p, mul(sub(c, p), 0.45)), text: a.angle.toFixed(2) + '°', cls: 'angle' });
      const mid = mul(add(p, pts[(i + 1) % 3]), 0.5);
      labels.push({ pos: mul(mid, 1.015), text: strutTypes[edges[f.edges[i]].type].name, cls: 'strut' });
    }
  }
  viewer.setLabels('over', labels);
}

// ---------- hub ----------
// Lines along the sharp edges of a triangle soup (angle in degrees). Hair-thin triangles are left
// out: their normals are noise, and they would draw short stray lines across smooth surfaces.
// `band` = [low, high]: edges lying wholly between these heights are left out (the layered steps of
// a bed chamfer); edges on the bed itself, at the low end, stay.
function sharpEdges(tri, angle, thin = 0.1, band = null) {
  const key = (i) => `${Math.round(tri[i] * 500)},${Math.round(tri[i + 1] * 500)},${Math.round(tri[i + 2] * 500)}`;
  const count = tri.length / 9;
  const normals = new Float32Array(count * 3), good = new Uint8Array(count);
  const ends = new Map();
  for (let t = 0; t < count; t++) {
    const o = t * 9;
    const a = [tri[o], tri[o + 1], tri[o + 2]], b = [tri[o + 3], tri[o + 4], tri[o + 5]], c = [tri[o + 6], tri[o + 7], tri[o + 8]];
    const n = cross(sub(b, a), sub(c, a));
    const area2 = len(n), longest = Math.max(len(sub(b, a)), len(sub(c, a)), len(sub(c, b)));
    good[t] = longest > 0 && area2 / longest > thin ? 1 : 0;
    if (area2 > 0) for (let k = 0; k < 3; k++) normals[t * 3 + k] = n[k] / area2;
    const ids = [key(o), key(o + 3), key(o + 6)];
    for (let e = 0; e < 3; e++) {
      const [p, q] = [ids[e], ids[(e + 1) % 3]];
      const id = p < q ? `${p}|${q}` : `${q}|${p}`;
      const seen = ends.get(id);
      if (seen) seen.faces.push(t);
      else ends.set(id, { faces: [t], at: [o + 3 * e, o + 3 * ((e + 1) % 3)] });
    }
  }
  const limit = Math.cos((angle * Math.PI) / 180);
  const out = [];
  for (const { faces, at } of ends.values()) {
    if (faces.length !== 2) continue;
    const [f, g] = faces;
    if (!good[f] || !good[g]) continue;
    if (band && tri[at[0] + 2] > band[0] && tri[at[0] + 2] < band[1] && tri[at[1] + 2] > band[0] && tri[at[1] + 2] < band[1]) continue;
    const d = normals[3 * f] * normals[3 * g] + normals[3 * f + 1] * normals[3 * g + 1] + normals[3 * f + 2] * normals[3 * g + 2];
    if (d <= limit) out.push(tri[at[0]], tri[at[0] + 1], tri[at[0] + 2], tri[at[1]], tri[at[1] + 1], tri[at[1] + 2]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(out), 3));
  return geo;
}

export function drawHub(viewer, { model, k, hp, setback, tri, socket, showRods, showDims, names, cutNormal }) {
  viewer.reset();
  const g = viewer.content;
  const h = model.hubTypes[k];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(tri, 3));
  // smooth shading on the curves, sharp corners kept sharp
  g.add(new THREE.Mesh(toCreasedNormals(geo, Math.PI / 6), lambert(css('--hubpart'), { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));
  const bed = bedChamferSize(hp, baseDepth(h.sockets, hp, setback));
  const H = bed > 0 ? baseDepth(h.sockets, hp, setback) : 0;
  g.add(new THREE.LineSegments(sharpEdges(tri, 35, 0.1, bed > 0 ? [-H + 0.01, -H + bed + 0.02] : null), new THREE.LineBasicMaterial({ color: css('--hubedge') })));

  const mouth = setback + hp.depth, reach = mouth + Math.max(hp.depth * 0.7, hp.rodD * 1.5);
  const mark = css('--measure'), ink = css('--ink');
  const labels = [];
  h.sockets.forEach((s, i) => {
    const u = s.dir, col = typeColor(s.type);
    if (cutNormal && dot(u, cutNormal) < -0.1) return; // this half has been cut away
    if (showRods) {
      const rod = new THREE.Mesh(unitRod(32), lambert(col, { transparent: true, opacity: 0.5, depthWrite: false }));
      rod.applyMatrix4(rodMatrix(mul(u, setback + hp.endGap), mul(u, reach), hp.rodD / 2));
      g.add(rod);
    }
    g.add(line([[0, 0, 0], mul(u, setback)], mark, true, Math.max(1, setback / 8)));
    labels.push({ pos: mul(u, reach * 1.06), text: `${names[i].strut} → ${names[i].to}`, cls: 'strut' + (i === socket ? ' key' : '') });
  });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(Math.max(1.2, hp.rodD * 0.09), 16, 12), new THREE.MeshBasicMaterial({ color: mark, depthTest: false, transparent: true }));
  ball.renderOrder = 6;
  g.add(ball);

  if (showDims) {
    // dimension chain beside one socket, offset toward the outer side
    const u = h.sockets[socket].dir;
    const v = norm(sub([0, 0, 1], mul(u, u[2])));
    const off = mul(v, hp.ro * 2.1), tick = mul(v, hp.ro * 0.22);
    const at = (t) => add(mul(u, t), off);
    g.add(line([at(0), at(mouth)], ink));
    for (const t of [0, setback, mouth]) {
      g.add(line([mul(u, t), add(at(t), tick)], css('--muted'), true, Math.max(1, hp.ro / 6)));
      g.add(line([sub(at(t), tick), add(at(t), tick)], ink));
    }
    labels.push({ pos: [0, 0, 0], text: 'node', cls: 'angle key below' });
    labels.push({ pos: add(at(setback / 2), mul(tick, 2.2)), text: `setback ${setback.toFixed(1)}`, cls: 'angle key' });
    labels.push({ pos: add(at(setback + hp.depth / 2), mul(tick, 2.2)), text: `depth ${hp.depth.toFixed(1)}`, cls: 'angle' });
  }
  viewer.setLabels('base', labels);
  viewer.invalidate();
  // points the camera should keep in view
  const points = labels.map((l) => l.pos);
  for (let i = 0; i < tri.length; i += 3 * 17) points.push([tri[i], tri[i + 1], tri[i + 2]]);
  return points;
}
