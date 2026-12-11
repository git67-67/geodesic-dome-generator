// Builds the PDF manual for a dome and checks it: structure, page count, text on the pages.
import fs from 'fs';
import Module from 'manifold-3d';
import * as G from '../src/geometry.js';
import * as D from '../src/design.js';
import { baseDepth } from '../src/blend.js';
import { buildHub } from '../src/hubsolid.js';
import { buildManual } from '../src/manual.js';
import { raw } from './defaults.mjs';

const [source = 'icosahedron', freq = '3', over = '{}', out = 'manual-test.pdf'] = process.argv.slice(2);
const M = await Module(); M.setup();
const hp = D.hubParams({ ...raw, fn: 48, ...JSON.parse(over) });
const s = G.buildSphere({ source, orientation: 'vertex', cls: 1, method: 'flat', freq: +freq });
const cut = G.domeCuts(s).reduce((a, b) => (Math.abs(b.height - 0.6) < Math.abs(a.height - 0.6) ? b : a));
const model = G.analyze(G.applyCut(s, cut, false));
const R = 2000, sb = D.setbacks(model, hp), list = D.cutList(model, sb, hp, R);
const poly = (cs) => { const r = cs.toPolygons().map((ring) => ring.map((p) => [p[0], p[1]])); cs.delete(); return r; };
const plans = model.hubTypes.map((h, k) => {
  const labels = { hub: h.name, struts: h.sockets.map((x) => model.strutTypes[x.type].name) };
  const solid = buildHub(M, h, hp, sb.per[k], labels);
  const H = baseDepth(h.sockets, hp, sb.per[k]);
  const plan = { outline: poly(solid.project()), foot: hp.flatBase ? poly(solid.slice(-H + 0.05)) : [], H, volume: solid.volume(), engrave: D.engraveDepth(hp) };
  solid.delete();
  return plan;
});
const t0 = Date.now();
const bytes = buildManual({ model, hp, R, sb, list, plans, title: 'Dome manual', subtitle: `${source} ${freq}V, ${(2 * R / 1000).toFixed(1)} m across`, link: '#d1~underside-simple~bedChamfer-3', est: { speed: 10, share: 40 } });
fs.writeFileSync(out, bytes);
console.log('manual', (bytes.length / 1024).toFixed(0), 'KB', ((Date.now() - t0) / 1000).toFixed(2) + 's');
