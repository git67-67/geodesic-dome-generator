// Geodesic geometry. Everything here lives on the unit sphere, Z is up.
export const PHI = (1 + Math.sqrt(5)) / 2;
export const DEG = 180 / Math.PI;

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => mul(a, 1 / len(a));
export const angleBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b))))) * DEG;
const mean = (pts) => mul(pts.reduce(add, [0, 0, 0]), 1 / pts.length);

export const SOURCES = {
  icosahedron: 'Icosahedron (20 triangles)',
  octahedron: 'Octahedron (8 triangles)',
  tetrahedron: 'Tetrahedron (4 triangles)',
  cube: 'Cube (squares split in 4)',
  dodecahedron: 'Dodecahedron (pentagons split in 5)',
  cuboctahedron: 'Cuboctahedron',
  icosidodecahedron: 'Icosidodecahedron',
};

function cyclic([a, b, c]) {
  return [[a, b, c], [c, a, b], [b, c, a]];
}
function signs(v) {
  let out = [[]];
  for (const x of v) {
    const next = [];
    for (const o of out) {
      next.push([...o, x]);
      if (x !== 0) next.push([...o, -x]);
    }
    out = next;
  }
  return out;
}

function seedVertices(name) {
  switch (name) {
    case 'icosahedron': return cyclic([0, 1, PHI]).flatMap(signs);
    case 'octahedron': return cyclic([0, 0, 1]).flatMap(signs);
    case 'tetrahedron': return [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
    case 'cube': return signs([1, 1, 1]);
    case 'dodecahedron': return [...signs([1, 1, 1]), ...cyclic([0, 1 / PHI, PHI]).flatMap(signs)];
    case 'cuboctahedron': return cyclic([1, 1, 0]).flatMap(signs);
    case 'icosidodecahedron':
      return [...cyclic([0, 0, PHI]).flatMap(signs), ...cyclic([0.5, PHI / 2, (PHI * PHI) / 2]).flatMap(signs)];
    default: throw new Error('unknown polyhedron ' + name);
  }
}

// Convex hull faces of a small, origin-centred polyhedron, wound counter-clockwise from outside.
function hullFaces(V) {
  const faces = [];
  const seen = new Set();
  for (let i = 0; i < V.length; i++)
    for (let j = i + 1; j < V.length; j++)
      for (let k = j + 1; k < V.length; k++) {
        let n = cross(sub(V[j], V[i]), sub(V[k], V[i]));
        if (len(n) < 1e-9) continue;
        n = norm(n);
        let d = dot(n, V[i]);
        if (d < 0) { n = mul(n, -1); d = -d; }
        if (d < 1e-9) continue;
        if (V.some((p) => dot(n, p) > d + 1e-7)) continue;
        const on = V.map((p, idx) => idx).filter((idx) => Math.abs(dot(n, V[idx]) - d) < 1e-7);
        const key = on.join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        const c = mean(on.map((idx) => V[idx]));
        const ex = norm(sub(V[on[0]], c));
        const ey = cross(n, ex);
        on.sort((a, b) =>
          Math.atan2(dot(sub(V[a], c), ey), dot(sub(V[a], c), ex)) -
          Math.atan2(dot(sub(V[b], c), ey), dot(sub(V[b], c), ex)));
        faces.push(on);
      }
  return faces;
}

function rotator(from, to) {
  const a = norm(from), b = norm(to);
  let axis = cross(a, b);
  const s = len(axis), c = dot(a, b);
  if (s < 1e-12) {
    if (c > 0) return (p) => p.slice();
    return (p) => [p[0], -p[1], -p[2]];
  }
  axis = mul(axis, 1 / s);
  return (p) => add(add(mul(p, c), mul(cross(axis, p), s)), mul(axis, dot(axis, p) * (1 - c)));
}

// Source polyhedron -> oriented, all-triangle base mesh on the unit sphere.
function baseMesh(source, orientation) {
  let V = seedVertices(source).map(norm);
  const polys = hullFaces(V);

  const big = polys.reduce((a, f) => (f.length > a.length ? f : a), polys[0]);
  let up;
  if (orientation === 'face') up = norm(mean(big.map((i) => V[i])));
  else if (orientation === 'edge') up = norm(mean([V[big[0]], V[big[1]]]));
  else up = V[big[0]];
  const rot = rotator(up, [0, 0, 1]);
  V = V.map(rot);
  // spin about Z so the result is deterministic and sits square to the axes
  const ref = V.filter((p) => Math.hypot(p[0], p[1]) > 1e-6).sort((a, b) => b[2] - a[2] || b[0] - a[0] || b[1] - a[1])[0];
  const th = -Math.atan2(ref[1], ref[0]);
  V = V.map((p) => [p[0] * Math.cos(th) - p[1] * Math.sin(th), p[0] * Math.sin(th) + p[1] * Math.cos(th), p[2]]);

  const F = [];
  for (const f of polys) {
    if (f.length === 3) F.push(f.slice());
    else {
      const c = V.length;
      V.push(norm(mean(f.map((i) => V[i]))));
      for (let i = 0; i < f.length; i++) F.push([f[i], f[(i + 1) % f.length], c]);
    }
  }
  return { V, F };
}

// Class II (triacon): every base edge becomes the diagonal of two new triangles
// that run between the two neighbouring face centres.
function classTwo({ V, F }) {
  V = V.slice();
  const centre = F.map((f) => {
    V.push(norm(mean(f.map((i) => V[i]))));
    return V.length - 1;
  });
  const half = new Map();
  F.forEach((f, fi) => {
    for (let e = 0; e < 3; e++) half.set(f[e] + '>' + f[(e + 1) % 3], fi);
  });
  const out = [];
  for (const [key, f1] of half) {
    const [a, b] = key.split('>').map(Number);
    if (a > b) continue;
    const f2 = half.get(b + '>' + a);
    out.push([a, centre[f2], centre[f1]], [b, centre[f1], centre[f2]]);
  }
  return { V, F: out };
}

function slerp(a, b, t) {
  const w = Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
  if (w < 1e-12) return a.slice();
  const s = Math.sin(w);
  return add(mul(a, Math.sin((1 - t) * w) / s), mul(b, Math.sin(t * w) / s));
}

function gridPoint(A, B, C, i, j, k, n, method) {
  if (method !== 'arc') return norm(add(add(mul(A, i), mul(B, j)), mul(C, k)));
  // equal-arc: average of the three great-circle constructions
  const one = (P, Q, R, p, q, r) => {
    if (q + r === 0) return P;
    const s = (q + r) / n;
    return norm(slerp(slerp(P, Q, s), slerp(P, R, s), r / (q + r)));
  };
  return norm(add(add(one(A, B, C, i, j, k), one(B, C, A, j, k, i)), one(C, A, B, k, i, j)));
}

function subdivide({ V, F }, n, method) {
  const out = [];
  const faces = [];
  const cells = new Map();
  const Q = 1e5;
  const insert = (p) => {
    const base = p.map((x) => Math.floor(x * Q));
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const hit = cells.get(`${base[0] + dx},${base[1] + dy},${base[2] + dz}`);
          if (hit !== undefined && len(sub(out[hit], p)) < 0.6 / Q) return hit;
        }
    out.push(p);
    cells.set(base.join(','), out.length - 1);
    return out.length - 1;
  };
  for (const [a, b, c] of F) {
    const A = V[a], B = V[b], C = V[c];
    const id = [];
    for (let j = 0; j <= n; j++) {
      id[j] = [];
      for (let k = 0; j + k <= n; k++) id[j][k] = insert(gridPoint(A, B, C, n - j - k, j, k, n, method));
    }
    for (let j = 0; j < n; j++)
      for (let k = 0; j + k < n; k++) {
        faces.push([id[j][k], id[j + 1][k], id[j][k + 1]]);
        if (j + k < n - 1) faces.push([id[j + 1][k], id[j + 1][k + 1], id[j][k + 1]]);
      }
  }
  return { V: out, F: faces };
}

export function buildSphere({ source, orientation, cls, freq, method }) {
  let base = baseMesh(source, orientation);
  let n = freq;
  if (cls === 2) {
    base = classTwo(base);
    n = Math.max(1, Math.round(freq / 2));
  }
  return subdivide(base, n, method);
}

function edgeList(F) {
  const map = new Map();
  F.forEach((f, fi) => {
    for (let e = 0; e < 3; e++) {
      const a = f[e], b = f[(e + 1) % 3];
      const key = a < b ? a + '_' + b : b + '_' + a;
      let rec = map.get(key);
      if (!rec) map.set(key, (rec = { a: Math.min(a, b), b: Math.max(a, b), faces: [] }));
      rec.faces.push(fi);
    }
  });
  return [...map.values()];
}

// A cut is usable when its rim is one closed loop without pinch points.
function rimInfo(F) {
  const rim = edgeList(F).filter((e) => e.faces.length === 1);
  const adj = new Map();
  for (const e of rim) {
    if (!adj.has(e.a)) adj.set(e.a, []);
    if (!adj.has(e.b)) adj.set(e.b, []);
    adj.get(e.a).push(e.b);
    adj.get(e.b).push(e.a);
  }
  if (!rim.length) return { ok: true, verts: [] };
  if ([...adj.values()].some((l) => l.length !== 2)) return { ok: false, verts: [] };
  const start = rim[0].a;
  let prev = -1, cur = start, steps = 0;
  do {
    const next = adj.get(cur)[0] === prev ? adj.get(cur)[1] : adj.get(cur)[0];
    prev = cur;
    cur = next;
    steps++;
  } while (cur !== start && steps <= adj.size);
  return { ok: steps === adj.size, verts: [...adj.keys()] };
}

// All sensible places to cut the sphere into a dome, smallest first, full sphere last.
export function domeCuts({ V, F }) {
  const edges = edgeList(F);
  const meanEdge = edges.reduce((s, e) => s + len(sub(V[e.a], V[e.b])), 0) / edges.length;
  const tol = 0.22 * meanEdge;
  const levels = [...new Set(V.map((p) => Math.round(p[2] * 1e6) / 1e6))].sort((a, b) => b - a);
  const faceMin = F.map((f) => Math.min(V[f[0]][2], V[f[1]][2], V[f[2]][2]));
  const top = Math.max(...V.map((p) => p[2]));
  const cuts = [];
  let last = 0;
  for (const t of levels) {
    const keep = [];
    for (let i = 0; i < F.length; i++) if (faceMin[i] >= t - tol) keep.push(i);
    if (keep.length === last || keep.length < 3 || keep.length === F.length) continue;
    last = keep.length;
    const rim = rimInfo(keep.map((i) => F[i]));
    if (!rim.ok) continue;
    const zs = rim.verts.map((v) => V[v][2]);
    const zlo = Math.min(...zs), zhi = Math.max(...zs);
    if (zhi - zlo > 0.65 * meanEdge) continue;
    if ((top - zlo) / 2 < 0.2) continue; // tiny caps are not useful domes
    cuts.push({ faces: keep, height: (top - zlo) / 2, uneven: zhi - zlo, full: false });
  }
  const bottom = Math.min(...V.map((p) => p[2]));
  cuts.push({ faces: F.map((_, i) => i), height: (top - bottom) / 2, uneven: 0, full: true });
  return cuts;
}

export function applyCut({ V, F }, cut, levelBase) {
  const used = new Map();
  const verts = [];
  const faces = cut.faces.map((fi) => F[fi].map((v) => {
    if (!used.has(v)) {
      used.set(v, verts.length);
      verts.push(V[v].slice());
    }
    return used.get(v);
  }));
  const rim = rimInfo(faces).verts;
  if (levelBase && rim.length) {
    const z = rim.reduce((s, v) => s + verts[v][2], 0) / rim.length;
    for (const v of rim) {
      const p = verts[v];
      const k = Math.sqrt(1 - z * z) / Math.hypot(p[0], p[1]);
      verts[v] = [p[0] * k, p[1] * k, z];
    }
  }
  return { V: verts, F: faces, rim };
}

export function letter(i) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return i < 26 ? A[i] : A[Math.floor(i / 26) - 1] + A[i % 26];
}

function clusterIndex(values, tol) {
  const order = values.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const idx = new Array(values.length);
  const reps = [];
  let prev = -Infinity;
  for (const [v, i] of order) {
    if (v - prev > tol) reps.push(v);
    prev = v;
    idx[i] = reps.length - 1;
  }
  return { idx, reps };
}

const wrap360 = (a) => ((a % 360) + 360) % 360;

// Types, angles and hub frames for a (possibly cut) triangle mesh on the unit sphere.
export function analyze({ V, F, rim = [] }) {
  const edges = edgeList(F);
  const lengths = edges.map((e) => len(sub(V[e.a], V[e.b])));
  const { idx, reps } = clusterIndex(lengths, 2e-6);
  const strutTypes = reps.map((chord, i) => ({ name: letter(i), chord, count: 0, central: 2 * Math.asin(chord / 2) * DEG }));
  const normals = F.map(([a, b, c]) => norm(cross(sub(V[b], V[a]), sub(V[c], V[a]))));
  const edgeMap = new Map();
  edges.forEach((e, i) => {
    e.type = idx[i];
    e.chord = lengths[i];
    strutTypes[e.type].count++;
    if (e.faces.length === 2) {
      e.bend = angleBetween(normals[e.faces[0]], normals[e.faces[1]]);
      e.dihedral = 180 - e.bend;
    } else {
      e.bend = null;
      e.dihedral = null;
    }
    edgeMap.set(e.a + '_' + e.b, i);
  });
  const edgeIndex = (a, b) => edgeMap.get(a < b ? a + '_' + b : b + '_' + a);

  // faces: type = cyclic order of strut letters, so mirror images stay separate
  const faceTypes = [];
  const faceKey = new Map();
  const faces = F.map((f, fi) => {
    const e = [0, 1, 2].map((i) => edgeIndex(f[i], f[(i + 1) % 3]));
    const t = e.map((i) => edges[i].type);
    const rots = [0, 1, 2].map((r) => [t[r], t[(r + 1) % 3], t[(r + 2) % 3]]);
    let best = 0;
    for (let r = 1; r < 3; r++)
      for (let i = 0; i < 3; i++) {
        if (rots[r][i] === rots[best][i]) continue;
        if (rots[r][i] < rots[best][i]) best = r;
        break;
      }
    const key = rots[best].join(',');
    if (!faceKey.has(key)) {
      const sides = rots[best].map((i) => reps[i]);
      // angle[i] sits between side i and the next side
      const angles = [0, 1, 2].map((i) => {
        const a = sides[i], b = sides[(i + 1) % 3], c = sides[(i + 2) % 3];
        return Math.acos((a * a + b * b - c * c) / (2 * a * b)) * DEG;
      });
      faceKey.set(key, faceTypes.length);
      faceTypes.push({ sides: rots[best], angles, count: 0 });
    }
    const type = faceKey.get(key);
    faceTypes[type].count++;
    return { v: f, edges: e, type, normal: normals[fi] };
  });

  // hubs
  const nbr = V.map(() => []);
  edges.forEach((e, i) => {
    nbr[e.a].push({ v: e.b, e: i });
    nbr[e.b].push({ v: e.a, e: i });
  });
  const faceCorner = new Set();
  for (const f of F) for (let i = 0; i < 3; i++) faceCorner.add(`${f[i]}:${f[(i + 1) % 3]}:${f[(i + 2) % 3]}`);

  const hubTypes = [];
  const vertOrder = V.map((_, i) => i).sort((a, b) => V[b][2] - V[a][2] || a - b);
  const nodes = new Array(V.length);
  for (const v of vertOrder) {
    const n = norm(V[v]);
    const helper = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const tx = norm(cross(helper, n));
    const ty = cross(n, tx);
    const spokes = nbr[v].map(({ v: w, e }) => {
      const u = norm(sub(V[w], V[v]));
      return { w, e, u, type: edges[e].type, az: wrap360(Math.atan2(dot(u, ty), dot(u, tx)) * DEG), dip: Math.asin(-dot(u, n)) * DEG };
    }).sort((a, b) => a.az - b.az);
    spokes.forEach((s, i) => {
      const next = spokes[(i + 1) % spokes.length];
      s.gap = spokes.length === 1 ? 360 : wrap360(next.az - s.az);
      s.faceAngle = angleBetween(s.u, next.u);
      s.hasFace = faceCorner.has(`${v}:${s.w}:${next.w}`);
    });
    const m = spokes.length;
    const rotated = (r) => spokes.map((_, i) => spokes[(i + r) % m]);
    const same = (seq, sockets) => seq.every((s, i) =>
      s.type === sockets[i].type && Math.abs(s.gap - sockets[i].gap) < 0.02 &&
      Math.abs(s.dip - sockets[i].dip) < 0.02 && s.hasFace === sockets[i].hasFace);
    let type = -1, seq = null;
    for (let t = 0; t < hubTypes.length && type < 0; t++) {
      if (hubTypes[t].sockets.length !== m) continue;
      for (let r = 0; r < m; r++) {
        const cand = rotated(r);
        if (same(cand, hubTypes[t].sockets)) { type = t; seq = cand; break; }
      }
    }
    if (type < 0) {
      let best = null, bestKey = null;
      for (let r = 0; r < m; r++) {
        const cand = rotated(r);
        const key = cand.map((s) => `${s.hasFace ? 0 : 1}|${String(s.type).padStart(3, '0')}|${s.gap.toFixed(1).padStart(6, '0')}`).join(';');
        if (bestKey === null || key < bestKey) { bestKey = key; best = cand; }
      }
      seq = best;
      let az = 0;
      const sockets = seq.map((s) => {
        const rec = { type: s.type, az, gap: s.gap, dip: s.dip, faceAngle: s.faceAngle, hasFace: s.hasFace };
        const a = az / DEG, d = s.dip / DEG;
        rec.dir = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), -Math.sin(d)];
        az += s.gap;
        return rec;
      });
      type = hubTypes.length;
      hubTypes.push({ name: 'H' + (type + 1), sockets, count: 0, nodes: [], rim: false });
    }
    hubTypes[type].count++;
    hubTypes[type].nodes.push(v);
    // local frame: +Z radially out, +X toward the first socket
    const first = seq[0].u;
    const ex = norm(sub(first, mul(n, dot(first, n))));
    nodes[v] = { hubType: type, ex, ey: cross(n, ex), ez: n, spokes: seq };
  }
  const rimSet = new Set(rim);
  for (const h of hubTypes) h.rim = h.nodes.some((v) => rimSet.has(v));

  const zs = V.map((p) => p[2]);
  const zmin = Math.min(...zs), zmax = Math.max(...zs);
  const rimZ = rim.map((v) => V[v][2]);
  return {
    V, F, edges, faces, strutTypes, faceTypes, hubTypes, nodes, rim, zmin, zmax,
    height: zmax - zmin,
    baseRadius: rim.length ? Math.max(...rim.map((v) => Math.hypot(V[v][0], V[v][1]))) : 0,
    baseUneven: rim.length ? Math.max(...rimZ) - Math.min(...rimZ) : 0,
  };
}
