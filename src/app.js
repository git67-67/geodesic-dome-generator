// UI wiring.
import Module from 'manifold-3d/manifold.js';
import wasmBase64 from 'manifold-3d/manifold.wasm';
import * as G from './geometry.js';
import * as D from './design.js';
const { engraveDepth } = D;
import { buildHub, toTriangles, smoothData } from './hubsolid.js';
import { makeScad } from './scad.js';
import { stl, zip, csv, save } from './export.js';
import { buildManual } from './manual.js';
import { ESTIMATE, hubEstimate, rodEstimate, hubGrams, duration, kgText } from './estimate.js';
import { filletPairs, baseDepth } from './blend.js';
import { Viewer, drawDome, drawSelection, drawHub, domeFrame, typeColor, rampColor } from './view.js';
import { encodeDesign, decodeDesign } from './share.js';
import { rodDrawings, rodNote, pilotSize } from './drawing.js';
import { initHelp } from './help.js';

const $ = (id) => document.getElementById(id);
const STORE = 'dome-hub-workshop-v1';
// where design links point when the page cannot know its own address (set by the build)
const SHARE_BASE = '__SHARE_BASE__';
const PRESETS = [
  ['custom', 'Custom size'], [8, 'Dowel 8 mm'], [12, 'Dowel 12 mm'], [18, 'Dowel 18 mm'], [20, 'Round rod 20 mm'],
  [28, 'Broom-stick 28 mm'], [16, 'Aluminium tube 16 mm'], [25, 'PVC / alu pipe 25 mm'], [32, 'PVC pipe 32 mm'],
  [17.9, 'EMT conduit 1/2" (17.9 mm)'], [23.4, 'EMT conduit 3/4" (23.4 mm)'], [29.5, 'EMT conduit 1" (29.5 mm)'], [30, 'Bamboo about 30 mm'],
];
const NUMERIC = ['freq', 'diameter', 'longest', 'rodD', 'depth', 'clearance', 'endGap', 'wall', 'web', 'extra', 'screwD', 'csD', 'screwPos', 'pilot', 'centerD', 'centerDepth', 'blend', 'slope', 'bedChamfer', 'engrave', 'fillet', 'round', 'point', 'flat', 'chamfer', 'fn', 'stock', 'kerf', 'speed', 'share'];
const CHECKS = ['levelBase', 'same', 'labels'];
const CHOICES = ['source', 'cls', 'method', 'orientation', 'sizeMode', 'preset', 'screwSide', 'screwFrom', 'underside', 'labelSide'];
const DEFAULTS = {
  source: 'icosahedron', cls: '1', method: 'flat', orientation: 'vertex', freq: 3, cutHeight: 0.6, levelBase: false,
  sizeMode: 'diameter', diameter: 4000, longest: 1000, preset: '20', rodD: 20, depth: 40, clearance: 0.4, endGap: 0.5,
  wall: 3, web: 2, extra: 0, same: true, centerD: 0, centerDepth: 15, underside: 'simple', bedChamfer: 0, blend: 14, slope: 45, fillet: 15, round: 2, point: 118, flat: 1, chamfer: 1, labels: true, labelSide: 'top', engrave: 0, fn: 64, stock: 3000, kerf: 3, speed: ESTIMATE.speed, share: ESTIMATE.share,
  screwD: 3, csD: 6, screwSide: 'out', screwFrom: 'end', screwPos: 0, pilot: 0,
};

const state = { form: { ...DEFAULTS }, view: 'dome', tab: 'selection', selection: null, hub: 0, socket: 0, highlight: null };
try {
  const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
  if (saved.flatBase === false && !saved.underside) saved.underside = 'none'; // an older setting
  delete saved.flatBase;
  Object.assign(state.form, saved);
} catch { /* storage can be blocked; defaults are fine */ }

let M = null; // CSG kernel
let solidsBlocked = false;
const BLOCKED = 'The 3D solid modeller (WebAssembly) cannot run in this view. Open the downloaded HTML file in your browser to see and export hubs. The OpenSCAD export still works here, with the simple underside.';
let sphere, cuts, current; // current = everything derived from the form
let viewer = null;
const framed = { dome: '', hub: '' };
const cameras = {};

const mm = (x, d = 1) => `${x.toFixed(d)} mm`;
const metres = (x) => (x >= 1000 ? `${(x / 1000).toFixed(2)} m` : `${x.toFixed(0)} mm`);
const deg = (x) => `${x.toFixed(2)}°`;
const swatch = (c) => `<i class="sw" style="background:${c}"></i>`;
const say = (text) => {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(say.timer);
  say.timer = setTimeout(() => { t.hidden = true; }, 6000);
};
const table = (head, rows, cls = '') =>
  `<div class="scroll"><table class="${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;

// ---------- form ----------
function writeForm() {
  const f = state.form;
  for (const k of NUMERIC) $(k).value = f[k];
  for (const k of CHECKS) $(k).checked = f[k];
  for (const k of CHOICES) $(k).value = f[k];
  syncFormState();
}
function syncFormState() {
  $('freqOut').textContent = state.form.freq + 'V';
  $('freq').step = state.form.cls === '2' ? 2 : 1;
  $('freq').min = state.form.cls === '2' ? 2 : 1;
  $('diameterRow').hidden = state.form.sizeMode !== 'diameter';
  $('longestRow').hidden = state.form.sizeMode !== 'rod';
  const { underside } = state.form;
  $('blendRow').hidden = underside !== 'smooth';
  $('slopeRow').hidden = underside !== 'smooth';
  $('bedRow').hidden = underside !== 'simple';
  // names on the flat face need the simple underside
  $('labelSide').querySelectorAll('option').forEach((o) => { o.disabled = o.value !== 'top' && underside !== 'simple'; });
}
function readField(el) {
  const k = el.id, f = state.form;
  if (NUMERIC.includes(k)) {
    const v = parseFloat(el.value);
    if (!Number.isFinite(v) || v < 0) return false;
    if ((k === 'diameter' && v < 100) || (k === 'longest' && v < 20) || (k === 'rodD' && v < 2) || (k === 'depth' && v < 5) || (k === 'stock' && v < 50) || (k === 'speed' && v < 1) || (k === 'share' && v < 5)) return false;
    f[k] = v;
    if (k === 'rodD') { f.preset = 'custom'; $('preset').value = 'custom'; }
  } else if (CHECKS.includes(k)) f[k] = el.checked;
  else if (CHOICES.includes(k)) {
    f[k] = el.value;
    if (k === 'preset' && el.value !== 'custom') {
      f.rodD = parseFloat(el.value);
      $('rodD').value = f.rodD;
    }
    if (k === 'cls' && el.value === '2') {
      f.freq = Math.max(2, 2 * Math.round(f.freq / 2));
      $('freq').value = f.freq;
    }
  } else if (k === 'cut') f.cutHeight = cuts[Number(el.value)].height;
  else return false;
  syncFormState();
  return true;
}

// ---------- compute ----------
function maxFrequency(f) {
  const base = { icosahedron: 20, octahedron: 8, tetrahedron: 4, cube: 24, dodecahedron: 60, cuboctahedron: 32, icosidodecahedron: 80 }[f.source];
  const limit = 4600;
  const n = Math.floor(Math.sqrt(limit / (base * (f.cls === '2' ? 3 : 1))));
  return Math.max(f.cls === '2' ? 2 : 1, Math.min(12, f.cls === '2' ? 2 * n : n));
}

function compute() {
  const f = state.form;
  const maxF = maxFrequency(f);
  $('freq').max = maxF;
  if (f.freq > maxF) { f.freq = maxF; $('freq').value = maxF; }
  syncFormState();

  const key = [f.source, f.orientation, f.cls, f.freq, f.method].join('|');
  if (!sphere || sphere.key !== key) {
    sphere = { key, mesh: G.buildSphere({ source: f.source, orientation: f.orientation, cls: Number(f.cls), freq: f.freq, method: f.method }) };
    cuts = G.domeCuts(sphere.mesh);
  }
  let ci = 0;
  cuts.forEach((c, i) => { if (Math.abs(c.height - f.cutHeight) < Math.abs(cuts[ci].height - f.cutHeight)) ci = i; });
  $('cut').innerHTML = cuts.map((c, i) => {
    const label = c.full ? 'Full sphere' : `Dome, height ${(c.height * 100).toFixed(0)} % of Ø${c.uneven < 1e-6 ? ', flat base' : ''}`;
    return `<option value="${i}">${label}</option>`;
  }).join('');
  $('cut').value = ci;
  $('levelBase').disabled = cuts[ci].full;

  const topo = `${key}|${ci}|${f.levelBase}`;
  const model = current?.topo === topo ? current.model : G.analyze(G.applyCut(sphere.mesh, cuts[ci], f.levelBase));
  const hp = D.hubParams(f);
  const sb = D.setbacks(model, hp);
  const R = D.sphereRadius(model, sb, hp, { mode: f.sizeMode, diameter: f.diameter, longest: f.longest });
  const list = D.cutList(model, sb, hp, R);
  const plan = D.stockPlan(list.list, f.stock, f.kerf);
  const changedTopology = current?.topo !== topo;
  current = { topo, model, hp, sb, R, list, plan, rough: null };

  if (changedTopology) {
    state.highlight = null;
    state.hub = defaultHub(model);
    state.socket = 0;
    // show the angles of a typical hub straight away, on the side facing the camera
    const dir = G.norm([0.75, -1, 0.9]);
    const nodes = model.hubTypes[state.hub].nodes;
    const v = nodes.reduce((a, b) => (G.dot(model.V[b], dir) > G.dot(model.V[a], dir) ? b : a), nodes[0]);
    state.selection = { kind: 'hub', index: v };
  }
  try { localStorage.setItem(STORE, JSON.stringify(f)); } catch { /* optional */ }
  // the address bar follows the design, so a bookmark or reload keeps it
  try { history.replaceState(null, '', '#' + encodeDesign(f)); } catch { /* not allowed in some frames */ }
  $('linkOut').value = designLink();
  renderAll();
}

function defaultHub(model) {
  let best = 0;
  model.hubTypes.forEach((h, i) => {
    const score = (x) => (x.rim ? 0 : 1000) + x.sockets.length * 100 + x.count / 10;
    if (score(h) > score(model.hubTypes[best])) best = i;
  });
  return best;
}

function labelsFor(k) {
  const { model, hp } = current;
  if (!hp.labels) return null;
  const h = model.hubTypes[k];
  return { hub: h.name, struts: h.sockets.map((s) => model.strutTypes[s.type].name) };
}

// Building a hub takes a few seconds, so recent ones are kept. A hub is rebuilt only when
// something that changes its shape changes (not, say, the dome size or the rod stock).
const hubCache = new Map();
const hubKey = (k) => JSON.stringify([{ ...current.hp, pilot: 0 }, current.sb.per[k], current.model.hubTypes[k].sockets.map((s) => s.dir), labelsFor(k)]);
function builtHub(k) {
  const key = hubKey(k);
  let built = hubCache.get(key);
  if (!built) {
    const solid = buildHub(M, current.model.hubTypes[k], current.hp, current.sb.per[k], labelsFor(k));
    const parts = solid.decompose();
    built = { solid, tri: toTriangles(solid), volume: solid.volume(), parts: parts.filter((p) => p.volume() > 1).length };
    parts.forEach((p) => p.delete());
  } else hubCache.delete(key); // to move it to the newest place
  hubCache.set(key, built);
  while (hubCache.size > 24) {
    const oldest = hubCache.keys().next().value;
    hubCache.get(oldest).solid.delete();
    hubCache.delete(oldest);
  }
  return built;
}
// What the manual needs of a hub: its outline from above, the part that touches the bed, its volume.
function hubPlan(k) {
  const b = builtHub(k);
  if (!b.plan) {
    const { model, hp, sb } = current;
    const H = baseDepth(model.hubTypes[k].sockets, hp, sb.per[k]);
    const rings = (cs) => { const r = cs.toPolygons().map((ring) => ring.map((p) => [p[0], p[1]])); cs.delete(); return r; };
    b.plan = { outline: rings(b.solid.project()), foot: hp.flatBase ? rings(b.solid.slice(-H + 0.05)) : [], H, volume: b.volume, engrave: engraveDepth(hp) };
  }
  return b.plan;
}
// The PDF manual for the design as it is now; null when the design changes while it is being made.
async function manualBytes(job) {
  const { model, hp, R, sb, list } = job;
  const plans = [];
  for (let k = 0; k < model.hubTypes.length; k++) {
    say(`Manual: building hub ${k + 1} of ${model.hubTypes.length}…`);
    await pause();
    if (current !== job) return null;
    plans.push(hubPlan(k));
  }
  say('Manual: writing the pages…');
  await pause();
  if (current !== job) return null;
  const f = state.form;
  const src = `${G.SOURCES[f.source].split(' (')[0]} ${f.freq}V class ${f.cls === '2' ? 'II' : 'I'} geodesic ${model.rim.length ? 'dome' : 'sphere'}`;
  return buildManual({
    model, hp, R, sb, list, plans,
    title: 'Dome manual',
    subtitle: `${src}, ${(2 * R / 1000).toFixed(2)} m across`,
    link: designLink(),
    est: { speed: f.speed, share: f.share },
  });
}
let manualBusy = false;
async function saveManual() {
  if (!solidsReady() || manualBusy) return;
  manualBusy = true;
  try {
    const job = current;
    const bytes = await manualBytes(job);
    if (!bytes) { say('The design changed, so the manual was not made. Save it again.'); return; }
    await save('dome_manual.pdf', bytes, say);
  } catch (err) {
    console.warn(err);
    say('Could not make the manual: ' + (err?.message || err));
  } finally {
    manualBusy = false;
  }
}

function roughHubs() {
  if (!current.rough) {
    const hp = { ...current.hp, fn: 18, labels: false, screwD: 0, csD: 0, chamfer: 0, round: 0, point: 0 };
    current.rough = current.model.hubTypes.map((h, k) => {
      const solid = buildHub(M, h, hp, current.sb.per[k], null);
      const tri = toTriangles(solid);
      solid.delete();
      return tri;
    });
  }
  return current.rough;
}

function hubNeighbourNames(k) {
  const { model } = current;
  const nd = model.nodes[model.hubTypes[k].nodes[0]];
  return nd.spokes.map((s) => ({ strut: model.strutTypes[s.type].name, to: model.hubTypes[model.nodes[s.w].hubType].name }));
}

// ---------- colours ----------
function dihedralGroups() {
  const { model } = current;
  const values = [...new Set(model.edges.filter((e) => e.dihedral !== null).map((e) => e.dihedral.toFixed(2)))].map(Number).sort((a, b) => a - b);
  const lo = values[0] ?? 0, hi = values[values.length - 1] ?? 1;
  const color = (d) => (d === null ? '#8b949e' : rampColor(hi - lo < 1e-3 ? 0.5 : (d - lo) / (hi - lo)));
  return { values, color };
}
function colours() {
  const { model } = current;
  const mode = $('colorBy').value;
  const dim = '#9aa4ae';
  const h = state.highlight;
  const dg = dihedralGroups();
  const strut = model.edges.map((e) => {
    if (mode === 'angle') return h !== null && (e.dihedral === null || e.dihedral.toFixed(2) !== h) ? dim : dg.color(e.dihedral);
    if (mode === 'face') return dim;
    return h !== null && String(e.type) !== h ? dim : typeColor(e.type);
  });
  const face = model.faces.map((f) => (mode === 'face' ? (h !== null && String(f.type) !== h ? dim : typeColor(f.type)) : '#7fa6c9'));
  return { strut, face, mode, dg };
}

function renderLegend() {
  const { model } = current;
  const box = $('legend');
  if (state.view !== 'dome') {
    box.innerHTML = model.hubTypes.map((h, k) =>
      `<button type="button" data-hub="${k}" aria-pressed="${k === state.hub}"><b>${h.name}</b> ${h.sockets.length}-way ×${h.count}</button>`).join('');
    return;
  }
  const { mode, dg } = colours();
  let items;
  if (mode === 'angle') items = dg.values.map((v) => [v.toFixed(2), dg.color(v), `${v.toFixed(2)}°`]);
  else if (mode === 'face') items = model.faceTypes.map((t, i) => [String(i), typeColor(i), `${t.sides.map((s) => model.strutTypes[s].name).join('')} ×${t.count}`]);
  else items = model.strutTypes.map((t, i) => {
    const rows = current.list.list.filter((r) => r.type === i);
    const cut = rows.length === 1 ? mm(rows[0].cut) : `${rows.length} lengths`;
    return [String(i), typeColor(i), `<b>${t.name}</b> ${cut} ×${t.count}`];
  });
  box.innerHTML = items.map(([key, c, text]) => `<button type="button" data-key="${key}" aria-pressed="${state.highlight === key}">${swatch(c)}${text}</button>`).join('');
}

// ---------- 3D ----------
let pendingBuild = 0;
function render3d() {
  clearTimeout(pendingBuild);
  delete document.body.dataset.busy;
  if (!viewer) return;
  const f = current;
  const domeControls = state.view === 'dome';
  $('domeTools').hidden = !domeControls;
  $('hubTools').hidden = domeControls;
  $('viewDome').setAttribute('aria-pressed', domeControls);
  $('viewHub').setAttribute('aria-pressed', !domeControls);
  renderLegend();

  if (state.view === 'dome') {
    const c = colours();
    const real = $('realHubs').checked && !!M;
    drawDome(viewer, {
      model: f.model, hp: f.hp, R: f.R, sb: f.sb, strutColors: c.strut, faceColors: c.face,
      showFaces: $('showFaces').checked || c.mode === 'face', showNames: $('showNames').checked,
      realHubs: real, hubGeometries: real ? roughHubs() : null,
    });
    drawSelection(viewer, f.model, state.selection, f.R, mm);
    if (framed.dome !== f.topo) aim();
    $('viewNote').textContent = 'Drag to turn, scroll or pinch to zoom, click a hub, strut or face.';
    return;
  }

  if (!M) { viewer.reset(); $('viewNote').textContent = solidsBlocked ? BLOCKED : 'Loading the solid modeller…'; return; }
  const k = state.hub;
  const h = f.model.hubTypes[k];
  state.socket = Math.min(state.socket, h.sockets.length - 1);
  $('socket').innerHTML = h.sockets.map((s, i) => `<option value="${i}">socket ${i + 1} (${f.model.strutTypes[s.type].name})</option>`).join('');
  $('socket').value = state.socket;
  if (!hubCache.has(hubKey(k))) {
    // let the note appear before the page is busy building
    $('viewNote').textContent = `Building ${h.name}…`;
    document.body.dataset.busy = '1';
    pendingBuild = setTimeout(() => { builtHub(k); render3d(); }, 60);
    return;
  }
  const full = builtHub(k);
  let tri = full.tri;
  const section = $('section').checked;
  const u = h.sockets[state.socket].dir;
  const cutNormal = G.norm(G.cross(u, [0, 0, 1])); // vertical plane through the chosen socket
  if (section) {
    const half = full.solid.trimByPlane(cutNormal, 0);
    tri = toTriangles(half);
    half.delete();
  }
  const points = drawHub(viewer, {
    cutNormal: section ? cutNormal : null,
    model: f.model, k, hp: f.hp, setback: f.sb.per[k], tri, socket: state.socket,
    showRods: $('showRods').checked, showDims: $('showDims').checked, names: hubNeighbourNames(k),
  });
  const inside = $('fromInside').checked;
  const frameKey = `${f.topo}|${k}|${section}|${inside}|${section ? state.socket : ''}|${f.hp.rodD}|${f.hp.depth}`;
  if (framed.hub !== frameKey) {
    const dir = section ? G.add(G.mul(cutNormal, -1), [0, 0, 0.12]) : [0.45, -0.75, inside ? -0.85 : 0.75];
    viewer.fit(points, dir, 1.14);
    framed.hub = frameKey;
  }
  $('viewNote').textContent = full.parts > 1
    ? 'Warning: this hub falls apart into separate pieces. Check the hole sizes.'
    : `${h.name}: print ${h.count}, about ${(full.volume / 1000).toFixed(0)} cm³ solid each (${hubGrams(full.volume).toFixed(0)} g if printed solid). ${f.hp.flatBase ? 'Print on the flat inner face. ' : 'No underside padding: print with supports. '}${filletNote(k)}${screwNote(k)}The orange dot is the node.`;
}

function filletNote(k) {
  const { model, hp, sb } = current;
  if (!hp.fillet) return '';
  const radii = filletPairs(model.hubTypes[k].sockets, hp, sb.per[k]).map((p) => p.r);
  if (!radii.length) return 'No room for fillets here. ';
  const lo = Math.min(...radii), hi = Math.max(...radii);
  const size = hi - lo < 0.05 ? lo.toFixed(1) : `${lo.toFixed(1)}–${hi.toFixed(1)}`;
  return `Fillets ${size} mm${lo < hp.fillet - 0.05 ? ' (limited by socket length)' : ''}${hp.underside === 'smooth' && hp.blend ? `, spreading by up to ${hp.blend} mm more toward the bed` : ''}. `;
}

// where the screw holes of one hub are
function screwText(k) {
  const { hp, sb } = current;
  const { t, fromEnd } = D.screwPlace(hp, sb.per[k]);
  return `${mm(fromEnd)} from the rod end (${mm(t)} from the node)`;
}
function screwNote(k) {
  const { model, hp, sb } = current;
  if (!hp.screwD) return '';
  let text = `Screws ${screwText(k)}`;
  if (hp.screwThrough) text += ', from both sides (right through)';
  if (hp.screwBottom) {
    const h = model.hubTypes[k];
    const H = baseDepth(h.sockets, hp, sb.per[k]);
    const grip = h.sockets.flatMap((s) => (hp.screwThrough ? [false, true] : [hp.screwIn]).map((inner) => D.screwSeat(s.dir, hp, sb.per[k], H, inner).seat - hp.rb));
    const lo = Math.min(...grip), hi = Math.max(...grip);
    text += `; ${hp.csD ? 'head top' : 'hole opening'} to rod ${hi - lo < 0.05 ? lo.toFixed(1) : `${lo.toFixed(1)}–${hi.toFixed(1)}`} mm`;
  }
  return text + '. ';
}

function aim() {
  const close = $('closeUp').getAttribute('aria-pressed') === 'true';
  const fr = domeFrame(current.model, close ? state.selection : null);
  viewer.fit(fr.points, fr.dir, fr.margin);
  framed.dome = current.topo;
}

// ---------- panels ----------
function renderStats() {
  const { model, R, list, plan, hp } = current;
  const stats = [
    ['Sphere Ø', metres(2 * R)],
    [model.rim.length ? 'Dome height' : 'Height', metres(model.height * R)],
    ...(model.rim.length ? [['Floor Ø', metres(2 * model.baseRadius * R)]] : []),
    ['Struts', `${model.edges.length}`, `${model.strutTypes.length} lengths`],
    ['Hubs', `${model.V.length}`, `${model.hubTypes.length} kinds`],
    ['Rod needed', `${(list.total / 1000).toFixed(1)} m`, plan ? `${plan.bars} bars` : 'check sizes'],
    ['Setback', hp.same ? mm(current.sb.global) : `${Math.min(...current.sb.per).toFixed(1)}–${Math.max(...current.sb.per).toFixed(1)} mm`],
  ];
  $('stats').innerHTML = stats.map(([k, v, s]) => `<div><dt>${k}</dt><dd>${v}${s ? ` <small>${s}</small>` : ''}</dd></div>`).join('');
  $('warnings').innerHTML = D.warnings(model, current.sb, hp, list, R).map((w) => `<p class="${w.level}">${w.text}</p>`).join('');
  renderEstimate();
  queueVolumes();
}

// ---------- rough estimate: rods, filament and print time ----------
// Hub volumes come from quick, coarse builds (names left out). They are kept while the shape stays the same.
const volumeCache = new Map();
let volumeTimer = 0;
function volumeKey(k) {
  const { hp, model, sb } = current;
  return JSON.stringify([{ ...hp, fn: 24, labels: false }, sb.per[k], model.hubTypes[k].sockets.map((s) => s.dir)]);
}
// the volumes of all hub types, when each one has been worked out before (for the same shape)
function cachedVolumes() {
  const all = current.model.hubTypes.map((_, k) => volumeCache.get(volumeKey(k)));
  return all.every((v) => v !== undefined) ? all : undefined;
}
function roughVolume(k) {
  const { hp, model, sb } = current;
  const rough = { ...hp, fn: 24, labels: false };
  const key = volumeKey(k);
  let v = volumeCache.get(key);
  if (v === undefined) {
    const solid = buildHub(M, model.hubTypes[k], rough, sb.per[k], null);
    v = solid.volume();
    solid.delete();
    volumeCache.set(key, v);
    while (volumeCache.size > 80) volumeCache.delete(volumeCache.keys().next().value);
  }
  return v;
}
async function buildVolumes() {
  const job = current;
  if (!M || !job || job.volumes) return;
  const vols = [];
  try {
    for (let k = 0; k < job.model.hubTypes.length; k++) {
      await pause();
      if (current !== job) return;
      vols.push(roughVolume(k));
    }
  } catch (err) {
    console.warn(err);
    return;
  }
  job.volumes = vols;
  renderEstimate();
}
// wait until the settings stop changing, then work out the hub volumes
function queueVolumes() {
  clearTimeout(volumeTimer);
  if (current && !current.volumes) volumeTimer = setTimeout(buildVolumes, 700);
}
function renderEstimate() {
  if (!current.volumes) current.volumes = cachedVolumes();
  const { list, hp, model, volumes } = current;
  const f = state.form;
  const rods = rodEstimate(list.list, hp.rodD);
  const parts = [`<p><b>Rods</b> ${rods.pieces} pieces, ${rods.metres.toFixed(1)} m in all, ${(rods.volume / 1000).toFixed(1)} dm³ · about ${kgText(rods.wood)} in wood or ${kgText(rods.fibreglass)} in solid fibreglass</p>`];
  if (volumes) {
    const h = hubEstimate(model.hubTypes.map((t, k) => ({ count: t.count, volume: volumes[k] })), f);
    parts.push(`<p><b>Hubs</b> ${h.pieces} pieces · about ${kgText(h.kg)} of PLA or PETG and about ${duration(h.hours)} of printing</p>`);
  } else parts.push(`<p><b>Hubs</b> ${model.V.length} pieces · ${M ? 'estimating…' : solidsBlocked ? 'not available in this view' : 'waiting for the solid modeller…'}</p>`);
  parts.push(`<p class="note">Very rough: hubs ${f.share} % of the solid volume as plastic, ${f.speed} mm³/s; rods as solid round rod (wood 0.6, fibreglass 1.9 g/cm³).</p>`);
  $('estimate').innerHTML = parts.join('');
}

function strutDiagram(row) {
  const { hp, sb, model } = current;
  const dim = (x1, x2, y, text, cls = '') =>
    `<g class="dim ${cls}"><line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}"/><line x1="${x1}" y1="${y - 5}" x2="${x1}" y2="${y + 5}"/><line x1="${x2}" y1="${y - 5}" x2="${x2}" y2="${y + 5}"/><text x="${(x1 + x2) / 2}" y="${y - 6}">${text}</text></g>`;
  const n1 = 30, e1 = 130, m1 = 250, m2 = 510, e2 = 630, n2 = 730;
  const holes = row.screws
    ? [[e1, e1 + 70, row.screws[0]], [e2 - 70, e2, row.screws[1]]].map(([a, b, x], i) =>
      `<circle class="hole" cx="${i ? a : b}" cy="95" r="4.5"/>${dim(a, b, 134, `hole ${mm(x)}`, 'key')}`).join('')
    : '';
  const y = row.screws ? 172 : 142;
  return `<div class="scroll"><svg class="drawing" viewBox="0 0 760 ${y + 48}" role="img" aria-label="Strut ${row.id}: node to node ${mm(row.node)}, cut length ${mm(row.cut)}">
    <path class="hubshape" d="M${n1 - 16} 74H${m1}V116H${n1 - 16}Z M${m2} 74H${n2 + 16}V116H${m2}Z"/>
    <rect class="rod" x="${e1}" y="84" width="${e2 - e1}" height="22"/>
    <line class="axis" x1="${n1}" y1="95" x2="${n2}" y2="95"/>
    <circle class="node" cx="${n1}" cy="95" r="5"/><circle class="node" cx="${n2}" cy="95" r="5"/>
    <text class="mid" x="380" y="99">rod ${row.id}</text>
    ${dim(n1, n2, 24, `node to node ${mm(row.node)}`)}
    ${dim(e1, e2, 58, `CUT THE ROD ${mm(row.cut)}`, 'key')}
    ${holes}
    ${dim(n1, e1, y, `setback ${mm(row.setA)}`)}
    ${dim(e1, m1, y, `in hub ${mm(hp.depth)}`)}
    ${dim(m1, m2, y, `visible ${mm(row.visible)}`)}
    ${dim(m2, e2, y, `in hub ${mm(hp.depth)}`)}
    ${dim(e2, n2, y, `setback ${mm(row.setB)}`)}
    <text class="note" x="380" y="${y + 34}">cut = node to node − setback A − setback B − 2 × ${mm(hp.endGap)} end play · not to scale</text>
  </svg></div>`;
}

function panelSelection() {
  const { model, R, sb, hp, list } = current;
  const s = state.selection;
  if (!s) return '<p>Click a hub, strut or face in the 3D view.</p>';
  if (s.kind === 'hub') {
    const nd = model.nodes[s.index], k = nd.hubType, h = model.hubTypes[k];
    const rows = h.sockets.map((sk, i) => {
      const sp = nd.spokes[i];
      return `<tr><td>${i + 1}</td><td>${swatch(typeColor(sk.type))}${model.strutTypes[sk.type].name}</td><td>${model.hubTypes[model.nodes[sp.w].hubType].name}</td><td>${deg(sk.az)}</td><td>${deg(sk.gap)}</td><td>${sk.hasFace ? deg(sk.faceAngle) : 'open'}</td><td>${deg(sk.dip)}</td></tr>`;
    });
    return `<h3>Hub ${h.name} <small>${h.sockets.length}-way, ${h.count} needed${h.rim ? ', on the base rim' : ''}</small></h3>
      <p>Rod ends stop <b>${mm(sb.per[k])}</b> from the node. Socket mouths are <b>${mm(sb.per[k] + hp.depth)}</b> from the node.${hp.screwD ? ` Screw holes are ${screwText(k)}.` : ''}
      <button type="button" class="link" data-show-hub="${k}">Show this hub as a 3D part</button></p>
      ${table(['Socket', 'Strut', 'Goes to', 'Position round axis', 'Gap to next, seen from outside', 'Face angle to next', 'Dip below tangent'], rows, 'num')}`;
  }
  if (s.kind === 'strut') {
    const e = model.edges[s.index], row = list.edgeRow[s.index], t = model.strutTypes[e.type];
    const ends = [e.a, e.b].map((v) => model.hubTypes[model.nodes[v].hubType].name);
    return `<h3>Strut ${row.id} <small>between ${ends[0]} and ${ends[1]}, ${row.qty} of this length</small></h3>
      <dl class="facts">
        <div><dt>Angle between the two faces</dt><dd>${e.dihedral === null ? 'rim strut, one face' : deg(e.dihedral)}</dd></div>
        <div><dt>Panel edge bevel, each side</dt><dd>${e.bend === null ? '–' : deg(e.bend / 2)}</dd></div>
        <div><dt>Strut dips into the hub by</dt><dd>${deg(t.central / 2)}</dd></div>
        <div><dt>Angle seen from sphere centre</dt><dd>${deg(t.central)}</dd></div>
        <div><dt>Chord factor (length ÷ radius)</dt><dd>${e.chord.toFixed(5)}</dd></div>
      </dl>${strutDiagram(row)}`;
  }
  const face = model.faces[s.index], ft = model.faceTypes[face.type];
  const rows = [0, 1, 2].map((i) => {
    const e = model.edges[face.edges[i]], next = model.edges[face.edges[(i + 1) % 3]], prev = model.edges[face.edges[(i + 2) % 3]];
    const a = e.chord, b = prev.chord, c = next.chord; // corner at the start of side i lies between sides i and i-1
    const corner = Math.acos((a * a + b * b - c * c) / (2 * a * b)) * G.DEG;
    return `<tr><td>${model.strutTypes[e.type].name}</td><td>${mm(e.chord * R)}</td><td>${deg(corner)}</td><td>${e.dihedral === null ? 'rim' : deg(e.dihedral)}</td><td>${e.bend === null ? '–' : deg(e.bend / 2)}</td></tr>`;
  });
  return `<h3>Face ${ft.sides.map((i) => model.strutTypes[i].name).join('')} <small>${ft.count} faces of this shape</small></h3>
    ${table(['Side', 'Node to node', 'Corner angle at side start', 'Angle to neighbour face', 'Panel bevel'], rows, 'num')}`;
}

function panelCuts() {
  const { list, plan, hp } = current;
  const f = state.form;
  const rows = list.list.map((r) =>
    `<tr><td>${swatch(typeColor(r.type))}<b>${r.id}</b></td><td>${r.qty}</td><td class="strong">${r.cut.toFixed(1)}</td><td>${r.node.toFixed(1)}</td><td>${r.setA.toFixed(1)} + ${r.setB.toFixed(1)}</td><td>${r.visible.toFixed(1)}</td>${r.screws ? `<td>${r.screws.map((x) => x.toFixed(1)).join(' / ')}</td>` : ''}<td>${r.chord.toFixed(5)}</td><td class="wrap">${r.ends.join(', ')}</td></tr>`);
  const stock = plan
    ? `<h3>Stock plan <small>${plan.bars} bars of ${mm(f.stock, 0)}, ${(plan.waste * 100).toFixed(1)} % offcut and kerf</small></h3>
       ${table(['Bars', 'Cut from each bar', 'Left over'], plan.patterns.map((p) => `<tr><td>${p.bars}</td><td class="wrap">${p.text}</td><td>${mm(p.rest, 0)}</td></tr>`), 'num')}`
    : list.list.some((r) => r.cut <= 0)
      ? '<p class="bad">Some rods would have no length at all. Make the dome larger, lower the frequency or use thinner rod.</p>'
      : `<p class="bad">The longest rod is longer than your ${mm(f.stock, 0)} stock. Raise the frequency, shrink the dome or buy longer stock.</p>`;
  return `<div class="row"><h3>Rod cut list <small>${list.list.reduce((a, r) => a + r.qty, 0)} pieces, ${(list.total / 1000).toFixed(2)} m, lengths in mm</small></h3><button type="button" id="dlCsv">Save cut list (CSV)</button></div>
    ${table(['Rod', 'Qty', 'Cut length', 'Node to node', 'Setbacks', 'Visible', ...(hp.screwD ? ['Screw from each end'] : []), 'Chord factor', 'Between hubs'], rows, 'num')}
    <div class="row"><h3>Rod drawings <small>${hp.screwD ? 'where to drill the screw holes, mm' : 'lengths in mm'}</small></h3><button type="button" id="dlDrawings">Save drawings (SVG)</button></div>
    <p>${rodNote(hp)}</p>
    <div class="scroll">${rodDrawings(list.list, hp)}</div>
    <h3>Rod in its two hubs <small>the longest rod</small></h3>
    ${strutDiagram(list.list.reduce((a, r) => (r.cut > a.cut ? r : a)))}${stock}
    <p class="hint">Insert depth ${mm(hp.depth)}, end play ${mm(hp.endGap)} per end. Cut one test strut and fit it before cutting the rest.</p>`;
}

function panelAngles() {
  const { model } = current;
  const groups = new Map();
  for (const e of model.edges) {
    const key = `${e.type}|${e.dihedral === null ? 'rim' : e.dihedral.toFixed(2)}`;
    if (!groups.has(key)) groups.set(key, { e, n: 0 });
    groups.get(key).n++;
  }
  const dr = [...groups.values()].sort((a, b) => a.e.type - b.e.type || (a.e.dihedral ?? 999) - (b.e.dihedral ?? 999)).map(({ e, n }) =>
    `<tr><td>${swatch(typeColor(e.type))}${model.strutTypes[e.type].name}</td><td>${n}</td><td>${e.dihedral === null ? 'rim (one face)' : deg(e.dihedral)}</td><td>${e.bend === null ? '–' : deg(e.bend)}</td><td>${e.bend === null ? '–' : deg(e.bend / 2)}</td></tr>`);
  const fr = model.faceTypes.map((t, i) =>
    `<tr><td>${swatch(typeColor(i))}${t.sides.map((s) => model.strutTypes[s].name).join(' · ')}</td><td>${t.count}</td><td>${t.angles.map(deg).join(' · ')}</td></tr>`);
  return `<h3>Angles between faces, along each strut</h3>
    ${table(['Strut', 'Count', 'Angle between faces', 'Bend from flat', 'Bevel per panel'], dr, 'num')}
    <h3>Face shapes</h3>
    ${table(['Sides, anticlockwise from outside', 'Count', 'Corner angles (after side 1, 2, 3)'], fr, 'num')}
    <p class="hint">Hub angles for each kind of hub are on the Hubs tab. Set “Colour by” to face angle to see them on the dome.</p>`;
}

function panelHubs() {
  const { model, sb, hp } = current;
  return `<div class="row"><h3>Hub kinds</h3><span><button type="button" id="dlManual">Save manual (PDF)</button> <button type="button" id="dlAll">Save everything (ZIP)</button></span></div>` + model.hubTypes.map((h, k) => {
    const names = hubNeighbourNames(k);
    const lim = sb.mins[k].limit;
    const why = typeof lim === 'object' ? `sockets ${lim.i + 1} and ${lim.j + 1}, ${lim.angle.toFixed(1)}° apart, need ${sb.mins[k].s.toFixed(2)} mm` : `needs ${sb.mins[k].s.toFixed(2)} mm`;
    const rows = h.sockets.map((s, i) => `<tr><td>${i + 1}</td><td>${swatch(typeColor(s.type))}${names[i].strut}</td><td>${names[i].to}</td><td>${deg(s.az)}</td><td>${deg(s.gap)}</td><td>${s.hasFace ? deg(s.faceAngle) : 'open'}</td><td>${deg(s.dip)}</td><td>${s.dir.map((x) => x.toFixed(4)).join(', ')}</td></tr>`);
    return `<section class="hubcard"><div class="row"><h4>${h.name} <small>${h.sockets.length}-way × ${h.count}${h.rim ? ', base rim' : ''}</small></h4>
      <span><button type="button" data-show-hub="${k}">Show 3D</button> <button type="button" data-stl="${k}">Save STL</button></span></div>
      <p class="hint">Setback ${mm(sb.per[k])} (${why}). Mouth ${mm(sb.per[k] + hp.depth)} from node.${hp.screwD ? ` Screws ${screwText(k)}.` : ''}</p>
      ${table(['Socket', 'Strut', 'To', 'Round axis', 'Gap', 'Face angle', 'Dip', 'Direction x, y, z'], rows, 'num')}</section>`;
  }).join('');
}

// ---------- OpenSCAD file ----------
function scadFor(job, hp, smooth) {
  const f = job.form;
  const title = `${G.SOURCES[f.source].split(' (')[0]} ${f.freq}V class ${f.cls === '2' ? 'II' : 'I'} geodesic ${job.model.rim.length ? 'dome' : 'sphere'}`;
  return makeScad({ model: job.model, hp, R: job.R, title, smooth });
}
// what the OpenSCAD tab shows: everything but the long point data of a smooth underside
const scadListing = () => scadFor({ ...current, form: state.form }, current.hp, current.hp.underside === 'smooth' ? 'preview' : null);

// A smooth underside goes into the file as a mesh, which takes a few seconds for each hub kind.
const smoothCache = new Map();
const pause = () => new Promise((resolve) => setTimeout(resolve, 30));
let scadBusy = false;
// The whole file: { text, note, waited } or null if it cannot be made now.
async function scadFile() {
  // the form can change while we work, so keep what was asked for
  const job = { ...current, form: { ...state.form } };
  const { model, hp, sb } = job;
  if (hp.underside !== 'smooth') return { text: scadFor(job, hp), note: '', waited: false };
  if (solidsBlocked)
    return { text: scadFor(job, { ...hp, underside: 'simple' }), note: 'The smooth underside cannot be built in this view, so the file uses the simple one.', waited: false };
  if (!solidsReady()) return null;
  if (scadBusy) { say('The OpenSCAD file is still being built.'); return null; }
  scadBusy = true;
  let waited = false;
  try {
    const smooth = [];
    for (const [k, h] of model.hubTypes.entries()) {
      const key = JSON.stringify([{ ...hp, pilot: 0 }, sb.per[k], h.sockets.map((x) => x.dir), h.name]);
      let data = smoothCache.get(key);
      if (!data) {
        say(`Building the OpenSCAD file: ${h.name} (${k + 1} of ${model.hubTypes.length})…`);
        await pause();
        data = smoothData(M, h, hp, sb.per[k]);
        smoothCache.set(key, data);
        while (smoothCache.size > 40) smoothCache.delete(smoothCache.keys().next().value);
        waited = true;
      }
      smooth.push(data);
    }
    // rare hubs keep a few tiny folds in the mesh, which OpenSCAD 2021 may not accept
    const folded = smooth.map((d, k) => (d.crossing ? model.hubTypes[k].name : null)).filter(Boolean);
    const note = folded.length
      ? `The smooth shape of hub ${folded.join(', ')} has hair-thin folds. If OpenSCAD stops on it, use the STL file or a newer OpenSCAD.`
      : '';
    return { text: scadFor(job, hp, smooth), note, waited };
  } catch (err) {
    console.warn(err);
    say('Could not build the OpenSCAD file: ' + (err?.message || err));
    return null;
  } finally {
    scadBusy = false;
  }
}
async function saveScad() {
  const file = await scadFile();
  if (!file) return;
  await save('dome_hubs.scad', file.text, say);
  if (file.note) say(file.note);
}
function panelScad() {
  return `<div class="row"><h3>OpenSCAD file</h3><span><button type="button" id="copyScad">Copy code</button> <button type="button" id="dlScad">Save .scad</button></span></div>
    <p class="hint">Open it in OpenSCAD, press F6 to render, then export STL. ${current.hp.underside === 'smooth'
    ? 'The <b>smooth underside</b> is stored in the file as a mesh made for the sizes on this page. Change sizes here and save again; OpenSCAD stops with a message if they are changed there. A render takes about half a minute or more per hub. The point data is left out of the listing below, but is in the saved or copied file.'
    : 'Change <code>rod_d</code> or <code>insert_depth</code> at the top and the hubs, setback and cut list (shown in the console) update.'} FreeCAD users can try its OpenSCAD workbench, or import the STL files.</p>
    <pre id="scadCode" tabindex="0"></pre>`;
}

function panelHelp() {
  return `<h3>How the lengths work</h3>
  <p>The <b>node</b> is the point where the centre lines of all struts at a corner meet. Dome size and chord factors are measured node to node. A rod cannot reach the node, because the other rods need the same space.</p>
  <p>The <b>setback</b> is the distance from the node to the end of the rod. For two sockets an angle θ apart, with bore radius r and at least w of material between the bores:</p>
  <p class="formula">setback ≥ r ÷ tan(θ/2) + w ÷ (2 · sin(θ/2))</p>
  <p>The tightest pair of sockets decides. The value is rounded up to 0.5 mm.</p>
  <p class="formula">rod cut length = node to node − setback A − setback B − 2 × end play</p>
  <h3>Hub frame</h3>
  <p>+Z points out of the dome. Dip is how far a socket tilts inward from the tangent plane. “Position round axis” is measured anticlockwise from socket 1, seen from outside.</p>
  <h3>Underside</h3>
  <p>The <b>underside</b> is the material under the tubes that lets a hub print on a flat inner face. <b>Flat (simple)</b> goes straight down from the tubes. Its <b>bed chamfer</b> is optional: a plain 45° bevel on the bottom edge, so less of the hub sticks to the bed and the first layer does not squash outwards. The size is the height of the bevel in mm, 0 is off. In OpenSCAD it is one hull per tube and one cone per fillet. <b>Smooth blend</b> shapes the underside like a thick liquid between the hub and the print bed, with no joints or hard edges. <b>Blend size</b> sets how far it spreads between the tubes on the bed, and <b>max overhang</b> how strongly it may draw in under the tubes (45° prints without support). It is a mesh, so the OpenSCAD file carries its points and it can only be changed in the web tool. <b>None</b> adds nothing: the hub is only tubes and fillets, and needs supports.</p>
  <h3>Names and engraving</h3>
  <p>Hub and strut names are engraved. <b>Names on</b> top puts them on the tubes; bottom puts them on the flat inner face, where you can read them from inside the dome (simple underside only; with another underside they stay on top); both does both. <b>Engraving depth</b> 0 is automatic: 0.8 mm, or a third of the wall when that is thinner. A bigger depth is cut shallower where the wall is thin.</p>
  <h3>Printing</h3>
  <p>With a smooth or simple underside, exported STL files lie on the flat face and need no supports for dips up to 45°. The tops of the sideways socket holes print as bridges; on large rods they may sag a little. Use several perimeters. Print one hub and test the fit before printing the set; adjust the clearance if the rod is tight or loose.</p>
  <h3>Drill point and screws</h3>
  <p>Printed holes are often a little undersize or rough. With a <b>drill point</b> angle set, each bore ends in the same cone as a drill bit, so you can run a drill through it and reach the bottom. The rod still stops at the setback distance, on the rim of the cone.</p>
  <p>Screws cross the socket square to the rod. They go in from outside, from the inner face, or right through both walls (a screw can then go in from either side). From inside, the countersink is sunk deep enough that the whole head stays below the flat face; the note under the hub view shows how much plastic the screw passes before it reaches the rod. The position is measured to the middle of the hole, from the end of the rod or from the node. Position 0 puts it 40 % of the insert depth past the rod end. A position that does not fit in the socket is moved, with a warning. The rod drawings on the Cut list tab show where to drill each rod. Both holes of a rod are on the same side, in line.</p>
  <h3>Fillets and inside hole</h3>
  <p>The fillet radius is measured in the plan of two neighbouring tubes. It is made smaller automatically where it would reach the socket mouth. A larger radius is stronger and uses more material. The inside hole faces the centre of the sphere; give it a depth for a blind hole, or 0 to go right through.</p>
  <h3>Design link</h3>
  <p>The link holds every setting on this page. Send it to someone or bookmark it. If opening a link shows the starting design instead, paste the whole link into <b>Open another</b> and press Load.</p>
  <p class="bad">These are geometry calculations only. They say nothing about strength, wind or snow load. Get a structure that people will sit or sleep under checked by someone qualified.</p>`;
}

function renderPanel() {
  const box = $('panel');
  const make = { selection: panelSelection, cuts: panelCuts, angles: panelAngles, hubs: panelHubs, scad: panelScad, help: panelHelp }[state.tab];
  box.innerHTML = make();
  if (state.tab === 'scad') $('scadCode').textContent = scadListing();
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === state.tab);
}

function renderAll() {
  renderStats();
  renderPanel();
  render3d();
}

// ---------- downloads ----------
const solidsReady = () => {
  if (M) return true;
  say(solidsBlocked ? BLOCKED : 'The solid modeller is still loading, try again in a moment.');
  return false;
};
const hubFileName = (k) => `hub_${current.model.hubTypes[k].name}_x${current.model.hubTypes[k].count}.stl`;
function saveStl(k) {
  if (!solidsReady()) return;
  save(hubFileName(k), stl(builtHub(k).tri, hubFileName(k), !current.hp.flatBase), say);
}
function cutCsv() {
  return csv([
    ['rod', 'quantity', 'cut_length_mm', 'node_to_node_mm', 'setback_a_mm', 'setback_b_mm', 'visible_mm', 'screw_from_end_a_mm', 'screw_from_end_b_mm', 'chord_factor', 'between_hubs'],
    ...current.list.list.map((r) => [r.id, r.qty, r.cut.toFixed(1), r.node.toFixed(1), r.setA.toFixed(1), r.setB.toFixed(1), r.visible.toFixed(1),
      r.screws ? r.screws[0].toFixed(1) : '', r.screws ? r.screws[1].toFixed(1) : '', r.chord.toFixed(6), r.ends.join(' ')]),
  ]);
}
const drawingFile = () => rodDrawings(current.list.list, current.hp, { paper: true });

let zipBusy = false;
async function saveAll() {
  if (!solidsReady() || zipBusy) return;
  zipBusy = true;
  try {
    // everything is gathered before any slow step, so that it all belongs to one design
    const job = current;
    const { model, hp, R, sb } = job;
    const readme = [
      'Geodesic dome hubs', '',
      `Sphere diameter (node to node): ${(2 * R).toFixed(1)} mm`,
      `Rod diameter: ${hp.rodD} mm, bore ${(hp.rodD + hp.clearance).toFixed(2)} mm, insert depth ${hp.depth} mm`,
      hp.point ? `Bores end in a ${hp.point} degree cone: they can be cleaned out with a ${(hp.rodD + hp.clearance).toFixed(1)} mm drill (or the nearest size).` : 'Bores have a flat end.',
      hp.screwD ? `Screw holes ${hp.screwD} mm${hp.csD ? `, countersunk to ${hp.csD} mm` : ''}, from ${hp.screwThrough ? 'both sides (right through)' : hp.screwIn ? 'the inner face' : 'outside'}. Pilot hole in the rods ${pilotSize(hp)} mm, see rod_drawings.svg.` : 'No screw holes.',
      `Underside: ${{ smooth: 'smooth blend', simple: 'simple, straight', none: 'none' }[hp.underside]}.`,
      `Design link: ${designLink()}`, 'manual.pdf: a page for every rod, triangle and hub; the hub plans are in true size (print at 100 %).',
      'Print quantities:', ...model.hubTypes.map((h, k) => `  ${h.name}: ${h.count} pieces, setback ${sb.per[k]} mm${hp.screwD ? `, screws ${screwText(k)}` : ''}`),
      '', hp.flatBase ? 'STL files are in millimetres, flat inner face down.' : 'STL files are in millimetres, outer face down. Print with supports.',
    ].join('\r\n');
    const cuts_ = cutCsv(), drawings = drawingFile();
    const stls = [];
    for (let k = 0; k < model.hubTypes.length; k++) {
      say(`Building hub ${k + 1} of ${model.hubTypes.length}…`);
      await pause();
      if (current !== job) { say('The design changed, so the ZIP was not made. Save it again.'); return; }
      stls.push({ name: 'stl/' + hubFileName(k), data: stl(builtHub(k).tri, hubFileName(k), !hp.flatBase) });
    }
    const file = await scadFile();
    if (!file) return;
    const manual = await manualBytes(job);
    if (!manual || current !== job) { say('The design changed, so the ZIP was not made. Save it again.'); return; }
    await save('dome_hubs.zip', zip([
      { name: 'README.txt', data: readme },
      { name: 'dome_hubs.scad', data: file.text },
      { name: 'cut_list.csv', data: cuts_ },
      { name: 'rod_drawings.svg', data: drawings },
      { name: 'manual.pdf', data: manual },
      ...stls,
    ]), say);
    if (file.note) say(file.note);
  } finally {
    zipBusy = false;
  }
}

async function copyScad() {
  const file = await scadFile();
  if (!file) return;
  try {
    await navigator.clipboard.writeText(file.text);
    say(file.note || 'OpenSCAD code copied.');
  } catch {
    if (current.hp.underside === 'smooth') {
      // browsers only allow copying right after a click, and building takes longer than that
      say(file.waited ? 'The file is ready. Press Copy code again.' : 'Copying is blocked here. Use Save .scad instead.');
      return;
    }
    const range = document.createRange();
    range.selectNodeContents($('scadCode'));
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    say('Copying is blocked here. The code is selected, press Ctrl+C or Cmd+C.');
  }
}

// ---------- design link ----------
const designLink = () => `${SHARE_BASE.startsWith('http') ? SHARE_BASE : location.href.split('#')[0]}#${encodeDesign(state.form)}`;

async function copyLink() {
  try {
    await navigator.clipboard.writeText(designLink());
    say('Design link copied.');
  } catch {
    $('linkOut').focus();
    $('linkOut').select();
    $('linkOut').scrollIntoView({ block: 'nearest' });
    say('Copying is blocked here. The link is selected, press Ctrl+C or Cmd+C.');
  }
}

// Puts the design from a link (or code) into the form. Returns false if the text is not one.
function readDesign(text) {
  const words = Object.fromEntries(CHOICES.map((k) => [k, [...$(k).options].map((o) => o.value)]));
  const got = decodeDesign(text, words);
  if (!got) return false;
  const form = { ...DEFAULTS, ...got.form };
  if (![32, 48, 64, 96].includes(form.fn)) form.fn = 64;
  form.freq = Math.round(form.freq);
  if (form.cls === '2') form.freq = Math.max(2, 2 * Math.round(form.freq / 2));
  state.form = form;
  writeForm();
  say(got.skipped ? `Design loaded, but ${got.skipped} setting(s) in the link could not be read.` : 'Design loaded from the link.');
  return true;
}

// ---------- events ----------
function showHub(k) {
  state.view = 'hub';
  state.hub = k;
  state.socket = 0;
  render3d();
  $('stage').scrollIntoView({ block: 'nearest' });
}

function wire() {
  $('source').innerHTML = Object.entries(G.SOURCES).map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
  $('preset').innerHTML = PRESETS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
  writeForm();

  let timer;
  const form = $('settings');
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', (e) => {
    if (!readField(e.target)) return;
    clearTimeout(timer);
    // wait longer while a slow hub is on screen, so typing stays smooth
    timer = setTimeout(compute, state.view === 'hub' ? 600 : 180);
  });
  $('reset').addEventListener('click', () => {
    state.form = { ...DEFAULTS };
    writeForm();
    compute();
  });

  $('closeUp').addEventListener('click', (e) => {
    e.target.setAttribute('aria-pressed', e.target.getAttribute('aria-pressed') !== 'true');
    if (viewer) aim();
  });
  $('viewDome').addEventListener('click', () => { state.view = 'dome'; framed.dome = ''; render3d(); });
  $('viewHub').addEventListener('click', () => { state.view = 'hub'; framed.hub = ''; render3d(); });
  for (const id of ['colorBy', 'showFaces', 'showNames', 'realHubs', 'showRods', 'showDims', 'section', 'fromInside'])
    $(id).addEventListener('change', () => {
      if (id === 'colorBy') state.highlight = null;
      render3d();
    });
  $('socket').addEventListener('change', (e) => { state.socket = Number(e.target.value); render3d(); });
  $('dlHub').addEventListener('click', () => saveStl(state.hub));
  $('legend').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.hub !== undefined) { state.hub = Number(b.dataset.hub); state.socket = 0; }
    else state.highlight = state.highlight === b.dataset.key ? null : b.dataset.key;
    render3d();
  });

  document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { state.tab = b.dataset.tab; renderPanel(); }));
  $('panel').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.showHub !== undefined) showHub(Number(b.dataset.showHub));
    else if (b.dataset.stl !== undefined) saveStl(Number(b.dataset.stl));
    else if (b.id === 'dlCsv') save('cut_list.csv', cutCsv(), say);
    else if (b.id === 'dlDrawings') save('rod_drawings.svg', drawingFile(), say);
    else if (b.id === 'dlAll') saveAll();
    else if (b.id === 'dlManual') saveManual();
    else if (b.id === 'dlScad') saveScad();
    else if (b.id === 'copyScad') copyScad();
  });
  $('topScad').addEventListener('click', saveScad);
  $('topLink').addEventListener('click', copyLink);
  $('copyLink').addEventListener('click', copyLink);
  $('linkOut').addEventListener('focus', (e) => e.target.select());
  const openTyped = () => {
    if (readDesign($('linkIn').value)) { $('linkIn').value = ''; compute(); }
    else say('That is not a design link from this page.');
  };
  $('loadLink').addEventListener('click', openTyped);
  $('linkIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') openTyped(); });
  addEventListener('hashchange', () => { if (readDesign(location.hash)) compute(); });
  $('topAll').addEventListener('click', saveAll);

  const repaint = () => current && render3d();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', repaint);
  new MutationObserver(repaint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}

function start() {
  wire();
  if (location.hash.length > 1) readDesign(location.hash);
  try {
    viewer = new Viewer($('canvasHost'), $('tags'), (kind, index) => {
      if (state.view !== 'dome') return;
      state.selection = { kind, index };
      state.tab = 'selection';
      drawSelection(viewer, current.model, state.selection, current.R, mm);
      if ($('closeUp').getAttribute('aria-pressed') === 'true') aim();
      renderPanel();
    });
  } catch (err) {
    $('viewNote').textContent = 'This browser cannot show 3D (WebGL is unavailable). Tables and exports still work.';
    console.warn(err);
  }
  compute();

  const bin = Uint8Array.from(atob(wasmBase64), (c) => c.charCodeAt(0));
  Module({ wasmBinary: bin, locateFile: (p) => p })
    .then((m) => {
      m.setup();
      M = m;
      document.body.dataset.solids = 'ready';
      if (state.view === 'hub' || $('realHubs').checked) render3d();
      queueVolumes();
      renderEstimate();
    })
    .catch((err) => {
      console.warn(err);
      solidsBlocked = true;
      document.body.dataset.solids = 'blocked';
      say(BLOCKED);
      render3d();
    });
}

initHelp();
start();
