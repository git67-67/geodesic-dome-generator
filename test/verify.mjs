// Geometry checks: published dome values, every source and class, and the hub solids themselves
// (one piece, rods fit, bores keep apart, screws fit, no support needed). Takes several minutes.
import Module from 'manifold-3d/manifold.js';
import { raw } from './defaults.mjs';
import * as G from '../src/geometry.js';
import * as D from '../src/design.js';
import { buildHub, toTriangles, holeState, hubFeatures } from '../src/hubsolid.js';
import { baseDepth, bedHalfMin, bedChamferSize, filletPairs, filletMesh } from '../src/blend.js';
import { smoothBody } from '../src/smooth.js';
import { encodeDesign, decodeDesign, BASE } from '../src/share.js';
import { rodDrawings } from '../src/drawing.js';
const { tipLength } = D;
const M = await Module(); M.setup();
let fails = 0, checks = 0;
const ok = (c, msg) => { checks++; if (!c) { fails++; if (fails < 80) console.log('FAIL', msg); } };
const near = (a, b, t = 1e-4) => Math.abs(a - b) <= t;

// 1. published values
const get = (o) => { const s = G.buildSphere({ source: 'icosahedron', orientation: 'vertex', cls: 1, method: 'flat', ...o }); return { s, a: G.analyze(s) }; };
for (const [f, chords] of [[1, [1.05146]], [2, [0.54653, 0.61803]], [3, [0.34862, 0.40355, 0.41241]], [4, [0.25318, 0.29453, 0.29524, 0.29859, 0.31287, 0.32492]]]) {
  const { a } = get({ freq: f });
  ok(a.strutTypes.length === chords.length && chords.every((c, i) => near(a.strutTypes[i].chord, c, 1e-5)), 'chords V' + f);
}
ok(near(get({ freq: 1 }).a.edges[0].dihedral, 138.1897, 1e-3), 'icosahedron dihedral');
ok(near(get({ source: 'octahedron', freq: 1 }).a.edges[0].dihedral, 109.4712, 1e-3), 'octahedron dihedral');
ok(near(get({ source: 'tetrahedron', freq: 1 }).a.edges[0].dihedral, 70.5288, 1e-3), 'tetrahedron dihedral');
ok(near(get({ freq: 1 }).a.hubTypes[0].sockets[0].dip, 31.7175, 1e-3), 'icosahedron dip');

// 2. every source / class / method / frequency
let combos = 0;
for (const source of Object.keys(G.SOURCES)) for (const orientation of ['vertex', 'face', 'edge'])
for (const cls of [1, 2]) for (const method of ['flat', 'arc']) for (const freq of cls === 1 ? [1, 2, 3, 5] : [2, 4]) {
  const tag = `${source} ${orientation} c${cls} ${method} v${freq}`;
  const s = G.buildSphere({ source, orientation, cls, method, freq });
  const full = G.analyze(s);
  ok(s.V.length - full.edges.length + s.F.length === 2, tag + ' euler');
  ok(full.edges.every((e) => e.faces.length === 2), tag + ' closed');
  ok(s.F.every(([a, b, c]) => G.dot(G.cross(G.sub(s.V[b], s.V[a]), G.sub(s.V[c], s.V[a])), s.V[a]) > 0), tag + ' outward');
  const cuts = G.domeCuts(s);
  for (const cut of cuts) for (const level of [false, true]) {
    if (level && cut.full) continue;
    combos++;
    const m = G.analyze(G.applyCut(s, cut, level));
    ok(m.V.length - m.edges.length + m.F.length === (cut.full ? 2 : 1), tag + ' euler cut');
    ok(!level || m.baseUneven < 1e-9, tag + ' level');
    // hub type + frame must reproduce the real strut directions at every node
    let worst = 0;
    m.nodes.forEach((nd, v) => {
      const h = m.hubTypes[nd.hubType];
      h.sockets.forEach((sk, i) => {
        const w = G.add(G.add(G.mul(nd.ex, sk.dir[0]), G.mul(nd.ey, sk.dir[1])), G.mul(nd.ez, sk.dir[2]));
        const real = G.norm(G.sub(m.V[nd.spokes[i].w], m.V[v]));
        worst = Math.max(worst, G.angleBetween(w, real));
        if (nd.spokes[i].type !== sk.type) worst = 999;
      });
    });
    ok(worst < 0.05, tag + ' hub frame error ' + worst);
  }
}
console.log('dome combinations checked:', combos);

// 3. hub solids: one piece, rods fit, rods never collide
// distance between two bores (cylinder plus drill-point cone), by sampling one surface
const toTriangle = (p, [a, b, c]) => {
  const side = (x, y) => (y[0] - x[0]) * (p[1] - x[1]) - (y[1] - x[1]) * (p[0] - x[0]);
  const w = [side(a, b), side(b, c), side(c, a)];
  if (w.every((v) => v >= 0) || w.every((v) => v <= 0)) return 0;
  return Math.min(...[[a, b], [b, c], [c, a]].map(([x, y]) => {
    const dx = y[0] - x[0], dy = y[1] - x[1];
    const t = Math.max(0, Math.min(1, ((p[0] - x[0]) * dx + (p[1] - x[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p[0] - x[0] - t * dx, p[1] - x[1] - t * dy);
  }));
};
const boreGap = (u, v, s0, d, r, tip) => {
  const ex = G.norm(G.cross(u, Math.abs(u[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), ey = G.cross(u, ex);
  const samples = [];
  for (let i = 0; i <= 20; i++) samples.push([s0 + d * (i / 20) ** 2, r]);
  if (tip > 0) for (let i = 0; i <= 12; i++) samples.push([s0 - tip + (tip * i) / 12, (r * i) / 12]);
  let best = 1e9;
  for (const [t, rr] of samples) for (let j = 0; j < 360; j++) {
    const a = j / G.DEG;
    const p = G.add(G.mul(u, t), G.add(G.mul(ex, rr * Math.cos(a)), G.mul(ey, rr * Math.sin(a))));
    const tv = G.dot(p, v), rad = G.len(G.sub(p, G.mul(v, tv)));
    let dist = Math.hypot(Math.max(s0 - tv, 0, tv - s0 - d), Math.max(rad - r, 0));
    if (tip > 0) dist = Math.min(dist, toTriangle([tv, rad], [[s0 - tip, 0], [s0, r], [s0, 0]]));
    best = Math.min(best, dist);
  }
  return best;
};
let tight = 1e9;
let hubs = 0;
// the straight-sided and bare undersides get the wide sweep; the smooth one has its own list below
const simpleCases = [
  ['icosahedron', 3, {}], ['icosahedron', 1, {}], ['icosahedron', 6, { rodD: 8, depth: 18, wall: 2 }],
  ['octahedron', 3, { rodD: 32, depth: 60, wall: 5, same: false }], ['tetrahedron', 4, { rodD: 12 }],
  ['dodecahedron', 2, { centerD: 8 }], ['cube', 2, { screwD: 0, labels: false, flat: 0, chamfer: 0 }],
  ['icosidodecahedron', 2, { rodD: 25, depth: 30 }], ['cuboctahedron', 3, { clearance: 0.2, web: 0.8 }],
  ['icosahedron', 3, { fillet: 0 }], ['icosahedron', 3, { fillet: 200 }], ['icosahedron', 4, { fillet: 3, fn: 96 }],
  ['icosahedron', 3, { centerD: 10, centerDepth: 0 }], ['icosahedron', 3, { centerD: 10, centerDepth: 15 }],
  ['icosahedron', 2, { centerD: 12, centerDepth: 200 }], ['icosahedron', 3, { underside: 'none' }],
  ['octahedron', 2, { underside: 'none', centerD: 6, centerDepth: 10 }], ['icosahedron', 8, { rodD: 6, depth: 12, wall: 1.5, fn: 32 }],
  ['icosahedron', 2, { rodD: 50, depth: 80, wall: 5 }], ['dodecahedron', 4, { chamfer: 0, screwD: 0, fillet: 30 }],
  ['icosahedron', 3, { round: 0 }], ['icosahedron', 3, { point: 0 }], ['icosahedron', 3, { point: 135, round: 10 }],
  ['icosahedron', 3, { screwSide: 'in' }], ['icosahedron', 3, { screwSide: 'in', csD: 0 }],
  ['icosahedron', 4, { screwSide: 'in', screwD: 4, csD: 8 }], ['icosahedron', 3, { screwSide: 'in', screwFrom: 'node', screwPos: 45 }],
  ['icosahedron', 3, { screwPos: 30 }], ['icosahedron', 3, { screwFrom: 'node', screwPos: 5 }],
  ['icosahedron', 3, { screwSide: 'in', centerD: 10, centerDepth: 0 }], ['icosahedron', 3, { screwSide: 'in', underside: 'none' }],
  ['icosahedron', 6, { screwSide: 'in', rodD: 8, depth: 18, wall: 2 }], ['octahedron', 3, { screwSide: 'in', rodD: 32, depth: 60, wall: 4 }],
  ['icosahedron', 1, { screwSide: 'in' }], ['tetrahedron', 2, { screwSide: 'in', screwPos: 28 }],
  // 45 degree bed chamfer: none, small, big, on small and large hubs, with the other options
  ['icosahedron', 3, { bedChamfer: 0 }], ['icosahedron', 3, { bedChamfer: 3 }], ['icosahedron', 3, { bedChamfer: 6 }], ['icosahedron', 3, { bedChamfer: 10 }],
  ['icosahedron', 3, { bedChamfer: 3, round: 0 }], ['icosahedron', 3, { bedChamfer: 4, fillet: 40 }], ['icosahedron', 3, { bedChamfer: 4, fillet: 0 }],
  ['octahedron', 3, { rodD: 32, depth: 60, wall: 5, same: false, bedChamfer: 8 }],
  ['icosahedron', 6, { rodD: 8, depth: 18, wall: 2, bedChamfer: 3 }], ['dodecahedron', 2, { centerD: 8, bedChamfer: 4 }], ['icosahedron', 3, { screwSide: 'in', bedChamfer: 5 }],
  // marks on the flat face, engraving depth
  ['icosahedron', 3, { labelSide: 'bottom' }], ['icosahedron', 3, { labelSide: 'both', engrave: 1.5 }], ['icosahedron', 3, { labelSide: 'bottom', engrave: 3 }],
  ['icosahedron', 3, { labelSide: 'bottom', centerD: 10, centerDepth: 0, screwSide: 'in' }], ['icosahedron', 3, { labelSide: 'bottom', centerD: 10, centerDepth: 15 }],
  ['icosahedron', 6, { labelSide: 'bottom', rodD: 8, depth: 18, wall: 2 }], ['octahedron', 3, { labelSide: 'both', rodD: 32, depth: 60, wall: 5, same: false, engrave: 2 }],
  ['icosahedron', 3, { labelSide: 'bottom', bedChamfer: 0 }], ['icosahedron', 3, { labelSide: 'top', engrave: 0.4 }], ['cube', 2, { labelSide: 'bottom', screwD: 0 }],
  ['icosahedron', 4, { labelSide: 'bottom', screwSide: 'in', bedChamfer: 6 }],
  // screws right through
  ['icosahedron', 3, { screwSide: 'through' }], ['icosahedron', 3, { screwSide: 'through', csD: 0 }], ['icosahedron', 4, { screwSide: 'through', screwD: 4, csD: 8 }],
  ['icosahedron', 3, { screwSide: 'through', screwFrom: 'node', screwPos: 45 }], ['icosahedron', 3, { screwSide: 'through', centerD: 10, centerDepth: 0 }],
  ['icosahedron', 6, { screwSide: 'through', rodD: 8, depth: 18, wall: 2 }], ['octahedron', 3, { screwSide: 'through', rodD: 32, depth: 60, wall: 4 }],
  ['icosahedron', 3, { screwSide: 'through', labelSide: 'bottom', bedChamfer: 5 }], ['icosahedron', 3, { screwSide: 'through', underside: 'none' }],
];
const smoothCases = [
  ['icosahedron', 3, {}], ['icosahedron', 1, {}], ['icosahedron', 4, { screwSide: 'in' }],
  ['octahedron', 3, { rodD: 32, depth: 60, wall: 5, same: false }], ['tetrahedron', 4, { rodD: 12, screwSide: 'in' }],
  ['dodecahedron', 2, { centerD: 8 }], ['icosahedron', 3, { screwSide: 'in', centerD: 10, centerDepth: 0 }],
  ['icosahedron', 3, { blend: 0 }], ['icosahedron', 3, { blend: 40, slope: 30 }], ['icosahedron', 3, { slope: 0 }], ['icosahedron', 3, { slope: 60 }],
  ['icosahedron', 6, { rodD: 8, depth: 18, wall: 2, screwSide: 'in' }], ['icosahedron', 3, { fillet: 0, round: 0, point: 0 }],
  ['icosahedron', 3, { fillet: 200, fn: 32 }], ['cube', 2, { screwD: 0, labels: false, flat: 0, chamfer: 0 }],
  ['icosidodecahedron', 2, { rodD: 25, depth: 30 }], ['icosahedron', 2, { rodD: 50, depth: 80, wall: 5, centerD: 12, centerDepth: 200 }],
  ['icosahedron', 3, { screwSide: 'through' }], ['icosahedron', 3, { labelSide: 'bottom' }], ['icosahedron', 3, { engrave: 1.5 }],
];
// ONLY=smooth skips the simple cases; GREP=<regex> keeps only the cases whose settings match (for quick re-runs)
const cases = [...(process.env.ONLY === 'smooth' ? [] : simpleCases).map(([a, b, c]) => [a, b, { underside: 'simple', ...c }]), ...smoothCases.map(([a, b, c]) => [a, b, { underside: 'smooth', ...c }])]
  .filter((c) => !process.env.GREP || new RegExp(process.env.GREP).test(JSON.stringify(c)));
let mouthWorst = 0;
const overhangWorst = { simple: 0, smooth: 0 };
// area (mm²) above the bed that faces down more steeply than the underside angle (at least 45°),
// leaving out the bores; the lower edge of a rounded mouth is counted separately
const overhang = (solid, h, hp, setback, H) => {
  const t = toTriangles(solid);
  const limit = hp.underside === 'smooth' ? Math.max(45, hp.slope) : 45;
  const steep = -Math.sin((limit + 1) / G.DEG), severe = -Math.sin((limit + 10) / G.DEG);
  let area = 0, mouth = 0, bad = 0;
  for (let i = 0; i < t.length; i += 9) {
    const p = [0, 3, 6].map((o) => [t[i + o], t[i + o + 1], t[i + o + 2]]);
    const n = G.cross(G.sub(p[1], p[0]), G.sub(p[2], p[0]));
    const a = G.len(n) / 2;
    if (a < 1e-9 || n[2] / (2 * a) > steep) continue;
    const c = G.mul(G.add(G.add(p[0], p[1]), p[2]), 1 / 3);
    if (c[2] < -H + 0.05) continue;
    let inBore = false, atMouth = false;
    for (const s of h.sockets) {
      const along = G.dot(c, s.dir);
      const radial = G.len(G.sub(c, G.mul(s.dir, along)));
      if (along > setback - tipLength(hp) - 0.1 && radial < hp.rb + hp.chamfer + 0.1) inBore = true;
      // rounded edge, and the 0.02 mm ledge where the footing stops short of the mouth
      if (along > setback + hp.depth - Math.max(hp.round, 0.05) - 0.05 && radial < hp.ro + 1) atMouth = true;
    }
    if (inBore) continue;
    if (atMouth) mouth += a;
    else { area += a; if (n[2] / (2 * a) <= severe) bad += a; }
  }
  return { area, mouth, bad };
};
const turnTo = (m, u) => m.rotate([0, Math.acos(u[2]) * G.DEG, Math.atan2(u[1], u[0]) * G.DEG]);
const ring = (r, z, n = 48) => Array.from({ length: n }, (_, j) => [r * Math.cos((2 * Math.PI * j) / n), r * Math.sin((2 * Math.PI * j) / n), z]);
const overlap = (solid, probe) => { const x = M.Manifold.intersection(solid, probe); const v = x.volume(); x.delete(); probe.delete(); return v; };
let clashes = 0, pinholes = 0;
for (const [source, freq, over] of cases) {
  const hp = D.hubParams({ ...raw, ...over });
  const s = G.buildSphere({ source, orientation: 'vertex', cls: 1, method: 'flat', freq });
  const cuts = G.domeCuts(s);
  const m = G.analyze(G.applyCut(s, cuts[Math.floor(cuts.length / 2)], false));
  const sb = D.setbacks(m, hp);
  m.hubTypes.forEach((h, k) => {
    hubs++;
    const tag = `${source} v${freq} ${h.name}`;
    const solid = buildHub(M, h, hp, sb.per[k], hp.labels ? { hub: h.name, struts: h.sockets.map((x) => m.strutTypes[x.type].name) } : null);
    ok(String(solid.status()) === 'NoError' || solid.status()?.value === 0, tag + ' status ' + solid.status());
    const parts = solid.decompose();
    const vols = parts.map((p) => p.volume()).sort((a, b) => b - a);
    // a second part with negative volume would be a closed cavity inside the hub
    ok(vols.every((v, i) => i === 0 || Math.abs(v) < 0.5), tag + ' pieces or cavities ' + vols.map((v) => v.toFixed(2)));
    parts.forEach((p) => p.delete());
    // each screw hole adds one tunnel, a through screw two (and a centre hole one); anything extra means two bores broke into each other
    const H = baseDepth(h.sockets, hp, sb.per[k]);
    const f = hubFeatures(hp, sb.per[k]);
    const tunnels = (hp.screwD > 0 ? h.sockets.length * (hp.screwThrough ? 2 : 1) : 0) + (holeState(hp, H, f.engrave).through ? 1 : 0);
    const clash = D.screwClash(h.sockets, hp, sb.per[k], H);
    if (clash) { clashes++; console.log('screw clash reported:', tag, JSON.stringify(over)); }
    else {
      let expected = tunnels;
      if (hp.underside === 'smooth' && solid.genus() !== tunnels) {
        // very rarely the smooth shape keeps a hairline channel of zero width (found by slicing); count it separately
        const bare = smoothBody(M, h.sockets, hp, sb.per[k], H);
        expected += bare.genus();
        if (bare.genus() > 0) pinholes++;
        bare.delete();
      }
      ok(solid.genus() === expected, `${tag} ${JSON.stringify(over)} genus ${solid.genus()} expected ${expected}`);
    }
    const box = solid.boundingBox();
    if (hp.flatBase) ok(near(box.min[2], -H, 0.01), `${tag} lowest point ${box.min[2]} is not the flat face ${-H}`);
    for (const p of filletPairs(h.sockets, hp, sb.per[k])) {
      const fm = filletMesh(h.sockets[p.i].dir, h.sockets[p.j].dir, p.r, hp, H);
      const one = M.Manifold.ofMesh(new M.Mesh({ numProp: 3, vertProperties: Float32Array.from(fm.points.flat()), triVerts: Uint32Array.from(fm.tris.flat()) }));
      ok(one.volume() > 0 && one.genus() === 0, `${tag} fillet mesh volume ${one.volume()} genus ${one.genus()}`);
      // every edge exactly once in each direction (OpenSCAD needs this)
      const edges = new Map();
      for (const t of fm.tris) for (let e = 0; e < 3; e++) { const key = `${t[e]}>${t[(e + 1) % 3]}`; edges.set(key, (edges.get(key) || 0) + 1); }
      ok([...edges].every(([key, n]) => n === 1 && edges.get(key.split('>').reverse().join('>')) === 1), `${tag} fillet mesh has a shared edge`);
      if (hp.flatBase) ok(fm.tris.every((t) => {
        const q = t.map((i) => fm.points[i]);
        return !q.every((x) => Math.abs(x[2] + H) < 1e-9) || G.cross(G.sub(q[1], q[0]), G.sub(q[2], q[0]))[2] <= 1e-9;
      }), `${tag} ${JSON.stringify(over)} fillet base folds over`);
      one.delete();
    }
    const dip = Math.max(...h.sockets.map((s) => s.dip));
    if (hp.flatBase && dip < 45) {
      const plain = buildHub(M, h, { ...hp, screwD: 0, centerD: 0 }, sb.per[k], null);
      const { area, mouth, bad } = overhang(plain, h, hp, sb.per[k], H);
      if (hp.underside !== 'none') overhangWorst[hp.underside] = Math.max(overhangWorst[hp.underside], area);
      if (hp.round <= 2) mouthWorst = Math.max(mouthWorst, mouth / h.sockets.length);
      // the simple underside (straight sides) makes no promise about overhangs; the smooth one does
      // a few triangles at the very edge of the bed may lean up to 10° too far; nothing may lean much further
      if (hp.underside === 'smooth') ok(bad < 1 && area < 8, `${tag} ${JSON.stringify(over)} needs support: ${area.toFixed(1)} mm², ${bad.toFixed(1)} mm² far too steep`);
      plain.delete();
    }
    // a drill bit with the same point must pass to the bottom of every bore
    const tip = tipLength(hp);
    // screws: the hole is open, the countersunk head fits and stays below the flat face
    h.sockets.forEach((sk) => {
      const u = sk.dir, s0 = sb.per[k];
      if (tip > 0) {
        const r = hp.rb - 0.05;
        const apex = [0, 0, s0 + 0.01 - r / Math.tan(hp.point / 2 / G.DEG)];
        ok(overlap(solid, turnTo(M.Manifold.hull([...ring(r, s0 + 0.01), ...ring(r, s0 + hp.depth), apex]), u)) < 0.05, `${tag} drill point blocked`);
      }
      if (hp.screwD > 0 && !clash) for (const inner of hp.screwThrough ? [false, true] : [hp.screwIn]) {
        const v = G.norm(G.sub([0, 0, 1], G.mul(u, u[2])));
        const way = inner ? G.mul(v, -1) : v;
        const { t, face, seat } = D.screwSeat(u, hp, s0, H, inner);
        const rs = hp.screwD / 2, rc = hp.csD / 2, from = G.mul(u, t);
        const pin = turnTo(M.Manifold.cylinder(face + 1, rs - 0.05, rs - 0.05, 24), way).translate(from);
        ok(overlap(solid, pin) < 0.02, `${tag} ${JSON.stringify(over)} screw hole blocked (${inner ? 'inside' : 'outside'})`);
        ok(seat - Math.max(0, rc - rs) - hp.rb > 0.2, `${tag} ${JSON.stringify(over)} nothing for the screw head to clamp: ${seat - (rc - rs) - hp.rb}`);
        if (hp.csD > 0) {
          const head = M.Manifold.hull([...ring(rs - 0.05, seat - (rc - rs), 24), ...ring(rc - 0.05, seat - 0.02, 24)]);
          ok(overlap(solid, turnTo(head, way).translate(from)) < 0.05, `${tag} ${JSON.stringify(over)} countersink head does not fit (${inner ? 'inside' : 'outside'})`);
          if (inner && hp.flatBase) {
            const e1 = G.norm(G.cross(way, u)), e2 = G.cross(way, e1);
            const lowest = Math.min(...Array.from({ length: 36 }, (_, j) => G.add(G.add(from, G.mul(way, seat)),
              G.add(G.mul(e1, rc * Math.cos(j * 10 / G.DEG)), G.mul(e2, rc * Math.sin(j * 10 / G.DEG))))[2]));
            ok(lowest >= -H - 1e-6, `${tag} screw head sticks out of the flat face by ${-H - lowest}`);
          }
        }
      }
    });
    h.sockets.forEach((sk) => {
      const u = sk.dir;
      const rod = M.Manifold.cylinder(hp.depth + 30, hp.rodD / 2, hp.rodD / 2, 48).translate([0, 0, sb.per[k] + 0.01])
        .rotate([0, Math.acos(u[2]) * G.DEG, Math.atan2(u[1], u[0]) * G.DEG]);
      const clash = M.Manifold.intersection(solid, rod);
      ok(clash.volume() < 0.05, tag + ' rod blocked ' + clash.volume());
      clash.delete(); rod.delete();
    });
    for (let i = 0; i < h.sockets.length; i++) for (let j = i + 1; j < h.sockets.length; j++)
      { const gap = boreGap(h.sockets[i].dir, h.sockets[j].dir, sb.per[k], hp.depth, hp.rb, tipLength(hp)); tight = Math.min(tight, gap - hp.web); ok(gap >= hp.web - 1e-3, tag + ' bores closer than web ' + gap); }
    solid.delete();
  });
}
console.log('hub solids checked:', hubs, ' tightest bore gap minus web (mm):', tight.toFixed(3), ' largest unsupported area (mm²): simple', overhangWorst.simple.toFixed(3), 'smooth', overhangWorst.smooth.toFixed(3));
console.log('smooth shapes with a hairline pinhole:', pinholes, ' screw clashes reported:', clashes, ' worst steep area at a rounded mouth, per socket (mm²):', mouthWorst.toFixed(2));
// footprint and material of the default hubs, with each underside
{
  const s = G.buildSphere({ source: 'icosahedron', orientation: 'vertex', cls: 1, method: 'flat', freq: 3 });
  const cuts = G.domeCuts(s);
  const m = G.analyze(G.applyCut(s, cuts[Math.floor(cuts.length / 2)], false));
  const k = m.hubTypes.findIndex((h) => h.sockets.length === 6);
  const result = {};
  for (const [underside, extra, label] of [['none', {}, 'none'], ['simple', { bedChamfer: 0 }, 'simple flat'], ['simple', { bedChamfer: 3 }, 'simple c3'], ['simple', { bedChamfer: 6 }, 'simple c6'], ['smooth', {}, 'smooth']]) {
    const hp = D.hubParams({ ...raw, underside, fn: 64, ...extra });
    const sb = D.setbacks(m, hp);
    const t0 = Date.now();
    const solid = buildHub(M, m.hubTypes[k], hp, sb.per[k], null);
    const t = toTriangles(solid), H = baseDepth(m.hubTypes[k].sockets, hp, sb.per[k]);
    let bed = 0;
    for (let i = 0; i < t.length; i += 9) if ([2, 5, 8].every((o) => Math.abs(t[i + o] + H) < 1e-3))
      bed += G.len(G.cross([t[i + 3] - t[i], t[i + 4] - t[i + 1], t[i + 5] - t[i + 2]], [t[i + 6] - t[i], t[i + 7] - t[i + 1], t[i + 8] - t[i + 2]])) / 2;
    console.log(`underside ${label}: ${m.hubTypes[k].name} volume ${(solid.volume() / 1000).toFixed(0)} cm³, footprint ${(bed / 100).toFixed(0)} cm², ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    result[label] = { v: solid.volume(), bed, parts: solid.decompose().map((x) => { const v = x.volume(); x.delete(); return v; }).length };
    solid.delete();
  }
  const bedsOf = () => JSON.stringify(Object.fromEntries(Object.entries(result).map(([a, b]) => [a, Math.round(b.bed)])));
  ok(result['simple c3'].bed < result['simple flat'].bed - 500 && result['simple c6'].bed < result['simple c3'].bed - 300, 'a chamfer should shrink the footprint: ' + bedsOf());
  ok(result['simple c3'].v < result['simple flat'].v && result['simple c6'].v < result['simple c3'].v, 'a chamfer should save material');
  ok(Object.values(result).every((r) => r.parts === 1), 'every underside is one piece: ' + JSON.stringify(Object.fromEntries(Object.entries(result).map(([a, b]) => [a, b.parts]))));
  // names on the flat face: they must cut into the flat face (and not into the top), at the chosen depth
  const hp0 = D.hubParams({ ...raw, underside: 'simple', fn: 64 });
  const sb0 = D.setbacks(m, hp0), H0 = baseDepth(m.hubTypes[k].sockets, hp0, sb0.per[k]);
  const naming = { hub: m.hubTypes[k].name, struts: m.hubTypes[k].sockets.map((x) => m.strutTypes[x.type].name) };
  const measure = (over, names) => { const sol = buildHub(M, m.hubTypes[k], D.hubParams({ ...raw, underside: 'simple', fn: 64, ...over }), sb0.per[k], names); const sec = sol.slice(-H0 + 0.1); const a = sec.area(); const v = sol.volume(); sec.delete(); sol.delete(); return { a, v }; };
  const noNames = measure({ labelSide: 'bottom' }, null);
  const bottom = measure({ labelSide: 'bottom' }, naming);
  const deep = measure({ labelSide: 'bottom', engrave: 2.4 }, naming);
  const onTop = measure({ labelSide: 'top' }, naming);
  const topNone = measure({ labelSide: 'top' }, null);
  ok(noNames.v - bottom.v > 20, `bottom names cut nothing: ${noNames.v - bottom.v}`);
  ok(noNames.a - bottom.a > 20, `bottom names do not show on the flat face: ${noNames.a - bottom.a}`);
  ok(deep.v < bottom.v - 10, `a deeper engraving should remove more: ${deep.v} against ${bottom.v}`);
  ok(Math.abs(onTop.a - topNone.a) < 1e-6 && topNone.v - onTop.v > 20, 'names on top must cut the top and leave the flat face alone');
  console.log(`bottom names remove ${(noNames.v - bottom.v).toFixed(0)} mm³ (${(noNames.v - deep.v).toFixed(0)} mm³ at 2.4 mm)`);
}
// per-hub setback and "size by longest rod"
for (const same of [true, false]) {
  const hp = D.hubParams({ ...raw, same });
  const s = G.buildSphere({ source: 'icosahedron', orientation: 'vertex', cls: 1, method: 'flat', freq: 4 });
  const m = G.analyze(G.applyCut(s, G.domeCuts(s)[3], false));
  const sb = D.setbacks(m, hp);
  const R = D.sphereRadius(m, sb, hp, { mode: 'rod', longest: 1000 });
  const cl = D.cutList(m, sb, hp, R);
  ok(near(Math.max(...cl.list.map((r) => r.cut)), 1000, 1e-6), 'longest rod ' + same);
  ok(cl.list.reduce((a, r) => a + r.qty, 0) === m.edges.length, 'cut list quantity');
  m.edges.forEach((e, i) => ok([e.a, e.b].map((v) => D.screwPlace(hp, sb.per[m.nodes[v].hubType]).fromEnd.toFixed(1)).sort().join()
    === cl.edgeRow[i].screws.map((x) => x.toFixed(1)).sort().join(), 'screw position in cut list'));
  m.edges.forEach((e, i) => ok(near(cl.edgeRow[i].cut, e.chord * R - sb.per[m.nodes[e.a].hubType] - sb.per[m.nodes[e.b].hubType] - 2 * hp.endGap, 0.06), 'edge cut'));
  const plan = D.stockPlan(cl.list, 3000, 3);
  ok(plan && plan.patterns.reduce((a, p) => a + p.bars, 0) === plan.bars, 'stock plan');
}
// both screw holes of a rod are on the same side and exactly in line (all nodes lie on the sphere)
{
  const s = G.buildSphere({ source: 'icosahedron', orientation: 'vertex', cls: 1, method: 'flat', freq: 4 });
  const m = G.analyze(s);
  let worst = 0;
  for (const e of m.edges) {
    const a = m.V[e.a], b = m.V[e.b], u = G.norm(G.sub(b, a));
    const side = (p, w) => G.norm(G.sub(G.norm(p), G.mul(w, G.dot(w, G.norm(p)))));
    worst = Math.max(worst, G.len(G.sub(side(a, u), side(b, G.mul(u, -1)))));
  }
  ok(worst < 1e-9, 'screw sides differ at the two ends of a rod: ' + worst);
}

// design links: every form survives a round trip, and bad input is refused
{
  const choices = { source: Object.keys(G.SOURCES), cls: ['1', '2'], method: ['flat', 'arc'], orientation: ['vertex', 'face', 'edge'], sizeMode: ['diameter', 'rod'],
    preset: ['custom', '20', '8'], screwSide: ['out', 'in', 'through'], screwFrom: ['end', 'node'], underside: ['smooth', 'simple', 'none'], labelSide: ['top', 'bottom', 'both'] };
  const forms = [{ ...BASE }, { ...BASE, freq: 7, rodD: 17.9, underside: 'simple', screwSide: 'in', same: false, labels: false, preset: 'custom', cls: '2', source: 'dodecahedron' },
    { ...BASE, blend: 0, slope: 60, pilot: 2.5, screwPos: 12.345678, diameter: 3500.5, underside: 'none', levelBase: true, cutHeight: 0.35 },
    { ...BASE, underside: 'simple', bedChamfer: 4.5, engrave: 1.2, labelSide: 'bottom', screwSide: 'through' },
    { ...BASE, underside: 'simple', bedChamfer: 10, engrave: 3, speed: 25, share: 60, labelSide: 'both', screwSide: 'in' }];
  for (const f of forms) {
    const link = 'https://example.org/page#' + encodeDesign(f);
    const back = decodeDesign(link, choices);
    ok(back && back.skipped === 0 && Object.keys(BASE).every((k) => (typeof f[k] === 'number' ? Math.abs(back.form[k] - f[k]) < 1e-5 : back.form[k] === f[k])), 'link round trip ' + encodeDesign(f));
    ok(decodeDesign(encodeDesign(f), choices)?.skipped === 0, 'code without address');
  }
  ok(encodeDesign(BASE) === 'd1', 'the starting design is just d1');
  // an old link (made before these options existed) must keep its meaning: no chamfer, names on top, automatic depth
  const old = decodeDesign('#d1~underside-simple~freq-5', choices);
  ok(old.form.bedChamfer === 0 && old.form.speed === 10 && old.form.share === 40 && old.form.labelSide === 'top' && old.form.engrave === 0 && old.form.underside === 'simple', 'old links keep their meaning');
  ok(encodeDesign({ ...BASE, underside: 'simple' }) === 'd1~underside-simple', 'link of the new default: ' + encodeDesign({ ...BASE, underside: 'simple' }));
  const wild = decodeDesign('#d1~bedChamfer-99~engrave-9~labelSide-left~screwSide-through', choices);
  ok(wild.skipped === 3 && wild.form.screwSide === 'through', 'out-of-range new settings are refused');
  ok(decodeDesign('hello', choices) === null && decodeDesign('#d2~freq-4', choices) === null, 'wrong format accepted');
  const bad = decodeDesign('#d1~freq-99~underside-wavy~nothing-1~rodD-abc~screwD-4', choices);
  ok(bad.skipped === 4 && bad.form.freq === BASE.freq && bad.form.underside === 'smooth' && bad.form.screwD === 4, 'bad entries are skipped, good ones kept');
  ok(decodeDesign('#d1~' + 'x'.repeat(50) + '-1', choices).skipped === 1, 'unknown key');
}

// rod drawings carry the numbers of the cut list
{
  const hp = D.hubParams({ ...raw });
  const s = G.buildSphere({ source: 'icosahedron', orientation: 'vertex', cls: 1, method: 'flat', freq: 3 });
  const m = G.analyze(G.applyCut(s, G.domeCuts(s)[2], false));
  const sb = D.setbacks(m, hp);
  const cl = D.cutList(m, sb, hp, 2000);
  const svg = rodDrawings(cl.list, hp, { paper: true });
  ok(svg.startsWith('<svg') && svg.endsWith('</svg>') && (svg.match(/class="hole"/g) || []).length === 2 * cl.list.length, 'drawing holes');
  for (const r of cl.list) ok(svg.includes(`cut length ${r.cut.toFixed(1)}`) && svg.includes(`>${r.screws[0].toFixed(1)}<`), 'drawing numbers for ' + r.id);
  const hp0 = D.hubParams({ ...raw, screwD: 0 });
  ok(!rodDrawings(D.cutList(m, D.setbacks(m, hp0), hp0, 2000).list, hp0).includes('class="hole"'), 'holes drawn with screws off');
  ok(!/[<>]\s*undefined|NaN/.test(svg), 'drawing has undefined or NaN');
}
console.log(`${checks - fails}/${checks} checks passed`);
process.exit(fails ? 1 : 0);
