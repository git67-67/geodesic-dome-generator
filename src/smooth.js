// Smooth underside: the hub as if dipped in a thick liquid and set down on the print bed.
// The outer shape is one continuous field, so there are no joints or hard lines in it.
//
// Seen from above, the hub is the outline of its tubes with round fillets between them. Above the
// tube axes the field is the rounded top of that outline. Below the axes it is a meniscus that
// draws in toward the bed under each tube and spreads into a web between the tubes.
import { DEG } from './geometry.js';
import { bedHalfMin, filletPairs } from './blend.js';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// Everything about one hub that the field needs.
export function smoothShape(sockets, hp, setback, H) {
  const ro = hp.ro, mouth = setback + hp.depth, round = hp.round;
  const arms = sockets.map((s, index) => {
    const u = s.dir, cd = Math.hypot(u[0], u[1]);
    return { index, u, cd, sd: -u[2], hx: u[0] / cd, hy: u[1] / cd, az: Math.atan2(u[1], u[0]) };
  }).sort((a, b) => a.az - b.az);
  const filleted = new Map(filletPairs(sockets, hp, setback).map((p) => [`${p.i},${p.j}`, p.r]));
  const gaps = arms.map((a, i) => {
    const b = arms[(i + 1) % arms.length];
    let angle = b.az - a.az;
    if (angle <= 0) angle += 2 * Math.PI;
    const half = angle / 2;
    let r = 0, web = 0;
    if (angle < Math.PI - 0.09) {
      // fillet and web must end before the socket mouths
      const limit = (mouth * Math.min(a.cd, b.cd) - round - 2) * Math.tan(half) - ro;
      r = Math.max(0, Math.min(filleted.get(`${a.index},${b.index}`) || 0, limit));
      web = Math.max(r, Math.min(r + hp.blend, limit));
    }
    const mid = a.az + half;
    return { a, b, half, r, web, mx: Math.cos(mid), my: Math.sin(mid) };
  });
  return {
    ro, mouth, round, H, arms, gaps,
    narrow: bedHalfMin(hp), // least half width on the bed
    lean: Math.tan(hp.slope / DEG),
    pad: hp.centerD > 0 ? hp.centerD / 2 + 2.5 : 0, // footprint needed round the inside hole
    ease: 0.75 * ro, // length over which the tube axes bend into each other at the node
    near: 0.19 * ro,
  };
}

// How far the meniscus draws in at the bed, where the axis is E above the bed.
// Limited by the overhang angle, and so that the round tube never pokes through.
function drawIn(S, E, cd) {
  return Math.max(0, Math.min(0.5 * E * S.lean * 0.92, (0.8 * E * E * cd * cd) / (2 * S.ro), S.ro - S.narrow));
}

// Signed distance to the outer shape (negative inside). Close to a true distance, not exact.
export function smoothDistance(S, x, y, z) {
  const { ro, H, arms, gaps, ease, near } = S;
  const n = arms.length;
  const az = Math.atan2(y, x);
  let i = n - 1;
  for (let j = 0; j < n && arms[j].az <= az; j++) i = j;
  const gap = gaps[i], a = gap.a, b = gap.b;
  const dist = Math.hypot(x, y);

  // height of the tube axes here: the nearest tubes decide, blending smoothly between them
  let weight = 0, drop = 0, level = 0;
  let ga = 0, gb = 0, pa = 0, pb = 0;
  for (let j = 0; j < n; j++) {
    const c = arms[j];
    const p = x * c.hx + y * c.hy;
    const g = (p > 0 ? Math.abs(y * c.hx - x * c.hy) : dist) - ro;
    if (c === a) { ga = g; pa = p; }
    if (c === b) { gb = g; pb = p; }
    const w = Math.exp(-(g > 0 ? g : 0) / near - (p < 0 ? -p / (0.45 * ro) : 0));
    const soft = p >= ease ? p : p <= -ease ? 0 : ((p + ease) * (p + ease)) / (4 * ease);
    weight += w;
    drop += (w * soft * c.sd) / c.cd;
    level += w * c.cd;
  }
  const za = -drop / weight, cd = level / weight;
  const E = Math.max(1, za + H);
  const t = z >= za ? 0 : clamp01((za - z) / E);

  // plan outline: the two tubes bounding this sector, and the fillet (or web) between them
  let g = ga < gb ? ga : gb;
  const r = gap.r + (gap.web - gap.r) * t * t;
  if (r > 0.3) {
    const reach = (ro + r) / Math.sin(gap.half), along = (ro + r) / Math.tan(gap.half);
    if (pa < along && pb < along) g = Math.min(g, r - Math.hypot(x - gap.mx * reach, y - gap.my * reach));
  }
  if (S.pad) { // a smooth pad round the inside hole
    const q = dist - S.pad, k = 6, h = Math.max(k - Math.abs(g - q), 0);
    g = Math.min(g, q) - (h * h) / (4 * k);
  }

  let f;
  if (z >= za) f = Math.hypot(Math.max(g + ro, 0), (z - za) * cd) - ro;
  else f = g + drawIn(S, E, cd) * t * t;
  // stop a little past the socket mouths; they are shaped exactly afterwards
  const past = Math.max(x * a.u[0] + y * a.u[1] + z * a.u[2], x * b.u[0] + y * b.u[1] + z * b.u[2]) - (S.mouth + 2);
  return f > past ? f : past;
}

// Lowest height of the top surface under a text of this size at the node.
export function smoothTop(sockets, hp, setback, H, width, height) {
  const S = smoothShape(sockets, hp, setback, H);
  let low = Infinity;
  for (const x of [-width / 2, 0, width / 2])
    for (const y of [-height / 2, 0, height / 2]) {
      let a = 0, b = 2 * S.ro;
      for (let i = 0; i < 30; i++) {
        const z = (a + b) / 2;
        if (smoothDistance(S, x, y, z) < 0) a = z;
        else b = z;
      }
      low = Math.min(low, a);
    }
  return low;
}

// Cross-section of one arm, square to its axis at distance tau from the node: the round upper half
// and the meniscus down to the bed. Returns [sideways, downward] pairs, pulled in by `inset`.
export function armSection(S, arm, tau, inset, steps) {
  const { ro, H } = S;
  const { cd, sd } = arm;
  const out = [];
  for (let k = 0; k <= steps; k++) {
    const th = (Math.PI * k) / steps;
    out.push([(ro - inset) * Math.cos(th), -(ro - inset) * Math.sin(th)]);
  }
  const bed = (H - tau * sd) / cd;
  for (let k = 1; k <= steps / 2; k++) {
    // the last row goes just below the bed, where it is trimmed off
    const w = k > steps / 2 - 1 ? bed + 1 : (bed * k) / (steps / 2 - 1);
    const E = Math.max(1, H - tau * sd + (w * sd * sd) / cd);
    const t = clamp01(w / cd / E);
    const q = Math.max(0.5, ro - drawIn(S, E, cd) * t * t - inset);
    out.push([q, w], [-q, w]);
  }
  return out;
}

const point = (arm, tau, side, down) => {
  const { u, cd, sd, hx, hy } = arm;
  return [u[0] * tau - hy * side - hx * sd * down, u[1] * tau + hx * side - hy * sd * down, u[2] * tau - cd * down];
};

// Takes the grid noise out of a freshly meshed surface without shrinking it (Taubin smoothing).
function relax(M, solid, rounds) {
  const mesh = solid.getMesh();
  const { triVerts: tris, vertProperties: props, numProp } = mesh;
  const count = props.length / numProp;
  let P = new Float64Array(count * 3);
  for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) P[3 * i + c] = props[i * numProp + c];
  const sum = new Float64Array(count * 3), degree = new Float64Array(count);
  for (let it = 0; it < rounds * 2; it++) {
    const step = it % 2 ? -0.53 : 0.5;
    sum.fill(0);
    degree.fill(0);
    for (let k = 0; k < tris.length; k += 3)
      for (let e = 0; e < 3; e++) {
        // every edge appears once in each direction, so this counts each neighbour once
        const i = tris[k + e], j = tris[k + ((e + 1) % 3)];
        sum[3 * i] += P[3 * j];
        sum[3 * i + 1] += P[3 * j + 1];
        sum[3 * i + 2] += P[3 * j + 2];
        degree[i]++;
      }
    for (let i = 0; i < count; i++)
      for (let c = 0; c < 3; c++) P[3 * i + c] += step * (sum[3 * i + c] / degree[i] - P[3 * i + c]);
  }
  const out = M.Manifold.ofMesh(new M.Mesh({ numProp: 3, vertProperties: Float32Array.from(P), triVerts: Uint32Array.from(tris) }));
  solid.delete();
  return out;
}

// Mesh spacing: finer for small hubs, scaled with the facet setting.
export const gridSize = (hp) => Math.max(0.55, Math.min(2, hp.ro / 13)) * Math.max(0.8, Math.min(2.6, 64 / hp.fn));

// The finished outer shape (nothing drilled yet), sitting with its flat face at z = -H.
// It must be one piece without holes. The odd grid can leave a speck or a pinhole, so a slightly
// different grid, or a different overlap at the mouths, is tried then (which almost never happens).
export function smoothBody(M, sockets, hp, setback, H, tolerance = 0.04) {
  let body = null;
  for (const [scale, lap, fine] of [[1, 0.25, 1], [0.93, 0.4, 0.5], [1.08, 0.15, 2], [0.86, 0.55, 0.25], [0.97, 0.8, 3], [1.03, 0.25, 0]]) {
    if (body) body.delete();
    body = smoothBodyOnce(M, sockets, hp, setback, H, tolerance * fine, gridSize(hp) * scale, lap);
    if (body.genus() === 0) break;
  }
  return body;
}

function smoothBodyOnce(M, sockets, hp, setback, H, tolerance, edge, lap) {
  const { Manifold } = M;
  const S = smoothShape(sockets, hp, setback, H);
  const { ro, mouth, round } = S;

  const lo = [-ro - 3, -ro - 3], hi = [ro + 3, ro + 3];
  for (const a of S.arms)
    for (let c = 0; c < 2; c++) {
      const end = a.u[c] * (mouth + 2);
      lo[c] = Math.min(lo[c], end - ro - 4);
      hi[c] = Math.max(hi[c], end + ro + 4);
    }
  let body = Manifold.levelSet((p) => -smoothDistance(S, p[0], p[1], p[2]),
    { min: [lo[0], lo[1], -H - 2.5 * edge], max: [hi[0], hi[1], ro + 3] }, edge, 0, 0.02);
  body = relax(M, body, 4);
  const swap = (next) => { body.delete(); body = next; };
  swap(body.simplify(tolerance));

  // shape each mouth exactly: a flat face with a rounded edge
  const steps = Math.max(12, Math.round(hp.fn / 2));
  const roundSteps = round > 0 ? Math.max(3, Math.round(hp.fn / 8)) : 0;
  const trash = [];
  const keep = (m) => (trash.push(m), m);
  const cutters = [];
  const collars = [];
  for (const arm of S.arms) {
    const from = mouth - round - 1.2;
    const edgeLayers = [];
    for (let i = 0; i <= roundSteps; i++) {
      const bend = roundSteps ? ((Math.PI / 2) * i) / roundSteps : Math.PI / 2;
      edgeLayers.push([mouth - round + round * Math.sin(bend), round * (1 - Math.cos(bend))]);
    }
    const loft = (layers) => keep(Manifold.hull(layers.flatMap(([tau, inset]) =>
      armSection(S, arm, tau, inset, steps).map(([q, w]) => point(arm, tau, q, w)))));
    // trims the mesh so that nothing stands proud of the mouth shape ...
    const limit = loft([[from - 1, -0.1], ...edgeLayers.map(([tau, inset]) => [tau, inset - 0.1])]);
    // ... and an exact mouth that rises out of it, so no step shows where they meet
    const mouthEnd = loft([[from, lap], ...edgeLayers]);
    const reach = Math.hypot(ro, (H - from * arm.sd) / arm.cd) + 3;
    const turn = [0, Math.acos(arm.u[2]) * DEG, arm.az * DEG];
    const beyond = keep(keep(keep(Manifold.cylinder(round + 7, reach, reach, steps)).translate([0, 0, from])).rotate(turn));
    cutters.push(keep(beyond.subtract(limit)));
    collars.push(mouthEnd);
  }
  swap(Manifold.difference([body, ...cutters]));
  swap(Manifold.union([body, ...collars]));
  // trimmed last and only once: parts trimmed separately would overlap on the flat face
  swap(body.trimByPlane([0, 0, 1], -H));
  for (const m of trash) m.delete();
  // keep the one big piece; tiny specks next to it are leftovers of the grid
  const parts = body.decompose();
  if (parts.length > 1) {
    parts.sort((a, b) => b.volume() - a.volume());
    swap(parts.shift());
  }
  parts.forEach((p) => p.delete());
  return body;
}

// Vertices of triangles that cross or touch one another where they should not.
export function crossed(points, faces) {
  const cell = 2;
  const grid = new Map();
  const boxes = faces.map((f, i) => {
    const lo = [0, 1, 2].map((c) => Math.min(points[f[0]][c], points[f[1]][c], points[f[2]][c]));
    const hi = [0, 1, 2].map((c) => Math.max(points[f[0]][c], points[f[1]][c], points[f[2]][c]));
    for (let x = Math.floor(lo[0] / cell); x <= Math.floor(hi[0] / cell); x++)
      for (let y = Math.floor(lo[1] / cell); y <= Math.floor(hi[1] / cell); y++)
        for (let z = Math.floor(lo[2] / cell); z <= Math.floor(hi[2] / cell); z++) {
          const key = ((x + 2048) * 4096 + y + 2048) * 4096 + z + 2048;
          const list = grid.get(key);
          if (list) list.push(i);
          else grid.set(key, [i]);
        }
    return [lo, hi];
  });
  const E = 1e-7;
  // does the edge p-q pass through the triangle (or end on it)?
  const pierces = (p, q, a, b, c) => {
    const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2];
    const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2];
    const fx = c[0] - a[0], fy = c[1] - a[1], fz = c[2] - a[2];
    const hx = dy * fz - dz * fy, hy = dz * fx - dx * fz, hz = dx * fy - dy * fx;
    const det = ex * hx + ey * hy + ez * hz;
    if (Math.abs(det) < 1e-12) return false;
    const tx = p[0] - a[0], ty = p[1] - a[1], tz = p[2] - a[2];
    const u = (tx * hx + ty * hy + tz * hz) / det;
    if (u < -E || u > 1 + E) return false;
    const gx = ty * ez - tz * ey, gy = tz * ex - tx * ez, gz = tx * ey - ty * ex;
    const v = (dx * gx + dy * gy + dz * gz) / det;
    if (v < -E || u + v > 1 + E) return false;
    const t = (fx * gx + fy * gy + fz * gz) / det;
    return t > -E && t < 1 + E;
  };
  const bad = new Set();
  // the edges of f that do not touch a corner it shares with g, tested against g
  const through = (f, g) => [0, 1, 2].some((e) => {
    const i = f[e], j = f[(e + 1) % 3];
    return !g.includes(i) && !g.includes(j) && pierces(points[i], points[j], points[g[0]], points[g[1]], points[g[2]]);
  });
  for (const list of grid.values())
    for (let m = 0; m < list.length; m++)
      for (let n = m + 1; n < list.length; n++) {
        const [a, b] = [boxes[list[m]], boxes[list[n]]];
        if (a[1][0] < b[0][0] || b[1][0] < a[0][0] || a[1][1] < b[0][1] || b[1][1] < a[0][1] || a[1][2] < b[0][2] || b[1][2] < a[0][2]) continue;
        const f = faces[list[m]], g = faces[list[n]];
        if (f.filter((i) => g.includes(i)).length > 1) continue; // neighbours across an edge
        if (through(f, g) || through(g, f)) for (const i of [...f, ...g]) bad.add(i);
      }
  return bad;
}

// Removes needle-flat triangles (three corners almost in a line) by swapping their long edge.
export function flipFlat(points, faces, limit = 0.02) {
  const n = points.length;
  const height = (a, b, c) => {
    const p = points[a], q = points[b], r = points[c];
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
    const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const long = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(vx - ux, vy - uy, vz - uz));
    return long ? area2 / long : 0;
  };
  const normal = (a, b, c) => {
    const p = points[a], q = points[b], r = points[c];
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  const length = (a, b) => Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1], points[a][2] - points[b][2]);
  const owner = new Map(); // directed edge -> face
  const edges = (i, put) => {
    const f = faces[i];
    for (let e = 0; e < 3; e++) put(f[e] * n + f[(e + 1) % 3]);
  };
  faces.forEach((_, i) => edges(i, (k) => owner.set(k, i)));
  for (let pass = 0; pass < 8; pass++) {
    let changed = 0;
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      const low = height(...f);
      if (low >= limit) continue;
      let e = 0;
      for (let k = 1; k < 3; k++) if (length(f[k], f[(k + 1) % 3]) > length(f[e], f[(e + 1) % 3])) e = k;
      const a = f[e], b = f[(e + 1) % 3], c = f[(e + 2) % 3];
      const j = owner.get(b * n + a);
      const d = faces[j].find((v) => v !== a && v !== b);
      if (d === c || owner.has(c * n + d) || owner.has(d * n + c)) continue;
      if (!(Math.min(height(a, d, c), height(d, b, c)) > Math.min(low, height(...faces[j])))) continue;
      // the new triangles must face the way the old ones did, or the swap would fold the surface
      const ref = normal(...faces[j]);
      const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
      if (!(dot(normal(a, d, c), ref) > 0 && dot(normal(d, b, c), ref) > 0)) continue;
      edges(i, (k) => owner.delete(k));
      edges(j, (k) => owner.delete(k));
      faces[i] = [a, d, c];
      faces[j] = [d, b, c];
      edges(i, (k) => owner.set(k, i));
      edges(j, (k) => owner.set(k, j));
      changed++;
    }
    if (!changed) break;
  }
}

// Smooths away the few tiny folds left where surfaces meet. Returns how many corners are still bad.
export function uncross(points, faces, floor) {
  const near = points.map(() => new Set());
  for (const f of faces) for (let e = 0; e < 3; e++) { near[f[e]].add(f[(e + 1) % 3]); near[f[(e + 1) % 3]].add(f[e]); }
  let bad = crossed(points, faces);
  for (let round = 0; round < 12 && bad.size; round++) {
    for (const i of bad) {
      const mean = [0, 0, 0];
      for (const j of near[i]) for (let c = 0; c < 3; c++) mean[c] += points[j][c] / near[i].size;
      const flat = points[i][2] === floor; // stays on the flat face
      points[i] = points[i].map((x, c) => (c === 2 && flat ? x : Math.round((x + 0.5 * (mean[c] - x)) * 1e5) / 1e5));
    }
    bad = crossed(points, faces);
  }
  return bad.size;
}

// The outer shape of one hub as a plain mesh, for the OpenSCAD file (a little coarser than the
// STL, to keep that file small and quick to render). OpenSCAD joins points that coincide, which
// would open the mesh where two parts of it only touch, so such points are moved apart a hair.
export function smoothMesh(M, sockets, hp, setback, H, tolerance = 0.1) {
  const rough = smoothBody(M, sockets, hp, setback, H, tolerance);
  // the joins at the mouths leave a few needle-thin triangles, which OpenSCAD's renderer dislikes
  const body = rough.simplify(0.02);
  rough.delete();
  const { triVerts, vertProperties, numProp } = body.getMesh();
  const points = [];
  const used = new Set();
  for (let i = 0; i < vertProperties.length; i += numProp) {
    const p = [0, 1, 2].map((c) => Math.round(vertProperties[i + c] * 1e5) / 1e5);
    while (used.has(p.join())) p[0] = Math.round((p[0] + 2e-4) * 1e5) / 1e5;
    used.add(p.join());
    points.push(p);
  }
  const faces = [];
  for (let i = 0; i < triVerts.length; i += 3) faces.push([triVerts[i], triVerts[i + 1], triVerts[i + 2]]);
  body.delete();
  const floor = Math.min(...points.map((p) => p[2]));
  for (const p of points) if (p[2] - floor < 2e-4) p[2] = floor;
  flipFlat(points, faces);
  const crossing = uncross(points, faces, floor);
  return { points, faces, crossing };
}
