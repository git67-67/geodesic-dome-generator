// Renders hubs with OpenSCAD and compares them with the hubs the browser builds:
// same volume, standing on the bed, same setback. Needs `openscad` on the PATH.
// Usage: node test/scadcheck.mjs [first case] [number of cases]
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import Module from 'manifold-3d/manifold.js';
import * as G from '../src/geometry.js';
import * as D from '../src/design.js';
import { buildHub, smoothData } from '../src/hubsolid.js';
import { makeScad } from '../src/scad.js';
import { raw } from './defaults.mjs';

const openscad = process.env.OPENSCAD || 'openscad';
try { execFileSync(openscad, ['--version'], { stdio: 'ignore' }); } catch {
  console.log('OpenSCAD not found, skipping. Set OPENSCAD=/path/to/openscad to run this check.');
  process.exit(0);
}
const M = await Module(); M.setup();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domehub-'));
const readStl = (file) => [...fs.readFileSync(file, 'utf8').matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].map((m) => [+m[1], +m[2], +m[3]]);
const stlVolume = (v) => {
  let s = 0;
  for (let i = 0; i < v.length; i += 3) s += G.dot(v[i], G.cross(v[i + 1], v[i + 2])) / 6;
  return s;
};

// source, frequency, settings that differ from the defaults (underside: simple, no chamfer), hub indices
const cases = [
  ['icosahedron', 3, { underside: 'smooth' }, [0, 1, 5]],
  ['icosahedron', 3, { underside: 'simple' }, [0, 1, 5]],
  ['octahedron', 2, { underside: 'simple', same: false, centerD: 8, centerDepth: 0, rodD: 16, depth: 30 }, [0, 1]],
  ['icosahedron', 2, { underside: 'simple', centerD: 10, fillet: 40 }, [0, 1]],
  ['icosahedron', 4, { underside: 'none', centerD: 6, centerDepth: 10 }, [1]],
  ['icosahedron', 3, { underside: 'simple', screwSide: 'in' }, [0, 5]],
  ['icosahedron', 3, { underside: 'simple', screwSide: 'in', screwFrom: 'node', screwPos: 45, point: 0, round: 0 }, [1]],
  ['icosahedron', 3, { underside: 'simple', screwSide: 'in', csD: 0, point: 135, centerD: 12, centerDepth: 200, screwPos: 30 }, [2]],
  ['icosahedron', 1, { underside: 'simple' }, [0, 1]],
  ['octahedron', 2, { screwSide: 'in', centerD: 10, centerDepth: 0 }, [0]],
  // names on the flat face, engraving depth, screws right through
  ['icosahedron', 3, { underside: 'simple', labelSide: 'bottom', engrave: 1.2 }, [0, 1]],
  ['icosahedron', 3, { underside: 'simple', screwSide: 'through' }, [0, 5]],
  ['icosahedron', 3, { underside: 'smooth', labelSide: 'bottom', engrave: 1.5, screwSide: 'through' }, [0]],
  // 45 degree bed chamfer on the flat underside
  ['icosahedron', 3, { underside: 'simple', bedChamfer: 3 }, [0, 1, 2, 5]],
  ['icosahedron', 3, { underside: 'simple', bedChamfer: 3, round: 0 }, [1]],
  ['icosahedron', 3, { underside: 'simple', bedChamfer: 6, screwSide: 'through', labelSide: 'both', csD: 0 }, [1]],
  ['octahedron', 2, { underside: 'simple', bedChamfer: 10, centerD: 8, centerDepth: 0, labelSide: 'bottom', screwSide: 'in' }, [0, 1]],
  ['icosahedron', 2, { underside: 'simple', bedChamfer: 4, fillet: 40, centerD: 10 }, [0, 1]],
];
const [first = 0, count = cases.length] = process.argv.slice(2).map(Number);
let fails = 0;
const fail = (msg) => { fails++; console.log('FAIL', msg); };
for (const [n, [source, freq, over, pick]] of cases.entries()) {
  if (n < first || n >= first + count) continue;
  const hp = D.hubParams({ ...raw, fn: 24, ...over });
  const s = G.buildSphere({ source, orientation: 'vertex', cls: 1, method: 'flat', freq });
  const cuts = G.domeCuts(s);
  const cut = cuts.reduce((a, c) => (Math.abs(c.height - 0.6) < Math.abs(a.height - 0.6) ? c : a));
  const m = G.analyze(G.applyCut(s, cut, false));
  const sb = D.setbacks(m, hp);
  const R = 2000;
  const file = path.join(dir, `case${n}.scad`);
  const smooth = hp.underside === 'smooth' ? m.hubTypes.map((h, k) => smoothData(M, h, hp, sb.per[k])) : null;
  fs.writeFileSync(file, makeScad({ model: m, hp, R, title: 'test', smooth }));
  console.log(`case ${n}: file ${(fs.statSync(file).size / 1e6).toFixed(2)} MB`);
  const rows = D.cutList(m, sb, hp, R).list;
  for (const k of pick.filter((k) => k < m.hubTypes.length)) {
    const h = m.hubTypes[k];
    const t = Date.now();
    const out = path.join(dir, `case${n}_${h.name}.stl`);
    const log = execFileSync('sh', ['-c', `"${openscad}" -o "${out}" -D 'part="${h.name}"' "${file}" 2>&1`], { encoding: 'utf8' });
    const solid = buildHub(M, h, hp, sb.per[k], { hub: h.name, struts: h.sockets.map((x) => m.strutTypes[x.type].name) });
    const v = readStl(out);
    const a = stlVolume(v), b = solid.volume(), diff = (100 * (a - b)) / b;
    const tag = `case ${n} ${source} v${freq} ${JSON.stringify(over)} ${h.name}`;
    console.log(tag, '| OpenSCAD', a.toFixed(1), 'browser', b.toFixed(1), 'diff %', diff.toFixed(4), `${(Date.now() - t) / 1000}s`);
    // the smooth mesh in the file is a little coarser than the one behind the STL
    if (!(Math.abs(diff) < (smooth ? 0.3 : 0.05))) fail(tag + ' volumes differ');
    // OpenSCAD places the part on the bed, so its lowest point must be z = 0
    const zmin = v.reduce((z, p) => Math.min(z, p[2]), Infinity);
    if (hp.flatBase && Math.abs(zmin) > 0.01) fail(`${tag} not standing on the bed, z = ${zmin}`);
    const warn = log.split('\n').filter((l) => /WARNING|ERROR/i.test(l));
    if (warn.length) fail(`${tag} ${warn.slice(0, 5).join(' / ')}`);
    if (!log.includes(`"${h.name} x${h.count}: setback ${sb.per[k]} mm`)) fail(`${tag} setback differs`);
    if (k === pick[0]) {
      // the cut list printed by OpenSCAD must show the same lengths
      const lengths = new Set(log.split('\n').map((l) => l.match(/cut (-?[\d.]+) mm/)?.[1]).filter(Boolean).map((x) => (+x).toFixed(1)));
      for (const r of rows) if (!lengths.has(r.cut.toFixed(1))) fail(`${tag} cut length ${r.cut.toFixed(1)} missing in OpenSCAD`);
      for (const r of rows.filter((r) => r.screws)) {
        const [p, q] = r.screws.map((x) => Math.round(x * 10) / 10);
        if (!log.includes(`screw holes ${p} and ${q} mm`) && !log.includes(`screw holes ${q} and ${p} mm`)) fail(`${tag} screw positions ${p}/${q} missing in OpenSCAD`);
      }
    }
    solid.delete();
  }
}
fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? `${fails} problems` : 'OpenSCAD and browser agree');
process.exit(fails ? 1 : 0);
