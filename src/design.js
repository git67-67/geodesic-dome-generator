// Rod / hub sizing: setbacks, rod cut lengths, stock plan. All lengths in mm.
import { DEG, angleBetween } from './geometry.js';
import { baseDepth, bedInset0 } from './blend.js';

export const roundUpHalf = (x) => Math.ceil(x * 2 - 1e-6) / 2;

// Clean the raw form values and derive radii. Returns the values actually used.
export function hubParams(p) {
  const rodD = Math.max(2, p.rodD);
  const clearance = Math.max(0, p.clearance);
  const wall = Math.max(1, p.wall);
  const depth = Math.max(5, p.depth);
  const rb = (rodD + clearance) / 2;
  const screwD = Math.max(0, Math.min(p.screwD, rodD * 0.6));
  // 'smooth' blend, 'simple' straight sides, or 'none'; older settings only had a flat-face switch
  const underside = ['smooth', 'simple', 'none'].includes(p.underside) ? p.underside : p.flatBase === false ? 'none' : 'smooth';
  return {
    rodD, clearance, wall, depth, rb, screwD,
    // 90° countersink, never deeper than the socket wall
    csD: screwD > 0 && p.csD > screwD ? Math.min(p.csD, screwD + 2 * (wall - 0.4)) : 0,
    screwIn: p.screwSide === 'in',
    // 'through': a hole through both walls, opening on the outside and on the inner face
    screwThrough: p.screwSide === 'through',
    screwBottom: p.screwSide === 'in' || p.screwSide === 'through',
    screwFromNode: p.screwFrom === 'node',
    screwPos: Math.max(0, p.screwPos ?? 0),
    pilot: Math.max(0, Math.min(p.pilot ?? 0, screwD)),
    underside,
    blend: Math.max(0, Math.min(p.blend ?? 14, 60)),
    slope: Math.max(1, Math.min(p.slope ?? 45, 60)), // 0 exactly can leave a pinhole in the smooth shape
    round: Math.max(0, Math.min(p.round ?? 0, wall - 0.4)),
    point: p.point > 0 && p.point < 180 ? Math.max(60, p.point) : 0,
    ro: rb + wall,
    web: Math.max(0.4, p.web),
    extra: Math.max(0, p.extra),
    endGap: Math.max(0, p.endGap),
    same: !!p.same,
    centerD: Math.max(0, Math.min(p.centerD, rodD)),
    centerDepth: Math.max(0, p.centerDepth ?? 0),
    flatBase: underside !== 'none',
    fillet: Math.max(0, p.fillet ?? 0),
    flat: Math.max(0, Math.min(p.flat, wall * 0.6)),
    chamfer: Math.max(0, Math.min(p.chamfer, wall * 0.6)),
    labels: !!p.labels,
    // engraving depth in mm, 0 = automatic (0.8 mm, or a third of the wall when that is thinner)
    engrave: Math.max(0, Math.min(p.engrave ?? 0, 3)),
    // where the marks go: 'top', 'bottom' (the flat inner face, readable from inside the dome) or 'both'
    labelSide: ['top', 'bottom', 'both'].includes(p.labelSide) ? p.labelSide : 'top',
    // concave flare where the straight underside meets the print bed, mm, 0 = none (simple underside only)
    bedChamfer: underside === 'simple' ? Math.max(0, Math.min(p.bedChamfer ?? 0, 10)) : 0,
    fn: p.fn || 64,
  };
}

// How far the drill-point cone reaches past the end of the bore, toward the node.
export const tipLength = (hp) => (hp.point > 0 ? hp.rb / Math.tan(hp.point / 2 / DEG) : 0);

// Smallest node-to-rod-end distance at which no two bores come closer than `web`.
export function minSetback(sockets, hp) {
  const tip = tipLength(hp);
  let s = 0, limit = 'web';
  for (let i = 0; i < sockets.length; i++)
    for (let j = i + 1; j < sockets.length; j++) {
      const half = angleBetween(sockets[i].dir, sockets[j].dir) / 2 / DEG;
      const apart = hp.web / (2 * Math.sin(half));
      const v = Math.max(hp.rb / Math.tan(half) + apart, tip > 0 ? tip + apart : 0);
      if (v > s) { s = v; limit = { i, j, angle: 2 * half * DEG }; }
    }
  if (hp.centerD > 0)
    for (const sk of sockets) {
      const sn = -sk.dir[2], cs = Math.sqrt(1 - sn * sn);
      const v = Math.max((hp.centerD / 2 + hp.web + hp.rb * sn) / cs, tip > 0 ? tip + (hp.centerD / 2 + hp.web) / cs : 0);
      if (v > s) { s = v; limit = 'centre hole'; }
    }
  return { s, limit };
}

export function setbacks(model, hp) {
  const mins = model.hubTypes.map((h) => minSetback(h.sockets, hp));
  const global = roundUpHalf(Math.max(...mins.map((m) => m.s))) + hp.extra;
  const per = mins.map((m) => (hp.same ? global : roundUpHalf(m.s) + hp.extra));
  return { mins, per, global };
}

// ---------- cross screws ----------
export const screwRadius = (hp) => Math.max(hp.screwD, hp.csD) / 2;

// Where the screw crosses the socket axis. The rod end sits `setback + end play` from the node.
export function screwPlace(hp, setback) {
  const rodEnd = setback + hp.endGap;
  const wanted = !(hp.screwPos > 0) ? rodEnd + Math.round(0.4 * hp.depth) : hp.screwFromNode ? hp.screwPos : rodEnd + hp.screwPos;
  const lo = rodEnd + hp.screwD / 2 + 1;
  const hi = setback + hp.depth - Math.max(hp.chamfer, hp.round) - screwRadius(hp) - 0.5;
  const t = hi < lo ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, wanted));
  return { t, fromEnd: t - rodEnd, moved: hp.screwPos > 0 && Math.abs(t - wanted) > 0.01 };
}

// Along the screw hole, measured from the socket axis: the outer surface and the head seat.
// `inner`: the side that opens on the flat inner face (default: the screw side of the settings).
export function screwSeat(u, hp, setback, H, inner = hp.screwIn) {
  const { t } = screwPlace(hp, setback);
  if (!(inner && hp.flatBase)) return { t, face: hp.ro, seat: hp.ro };
  const cd = Math.hypot(u[0], u[1]), sd = -u[2];
  const face = (H - t * sd) / cd;
  // the hole is square to the rod, so sink the head enough that it stays below the face
  return { t, face, seat: face - (hp.csD / 2) * (sd / cd) };
}

// Does any screw hole run into another bore or the inside hole?
export function screwClash(sockets, hp, setback, H) {
  if (!(hp.screwD > 0)) return false;
  return sockets.some((s, i) => {
    const u = s.dir, cd = Math.hypot(u[0], u[1]), sd = -u[2];
    const v = [(u[0] / cd) * sd, (u[1] / cd) * sd, cd];
    const { t } = screwPlace(hp, setback);
    return (hp.screwThrough ? [1, -1] : [hp.screwIn ? -1 : 1]).some((way) => {
    const { seat } = screwSeat(u, hp, setback, H, way < 0);
    for (let k = 0; k <= 24; k++) {
      const l = hp.rb + ((seat - hp.rb) * k) / 24;
      const r = l > seat - (screwRadius(hp) - hp.screwD / 2) ? screwRadius(hp) : hp.screwD / 2;
      const p = [0, 1, 2].map((c) => u[c] * t + way * v[c] * l);
      const hitsBore = sockets.some((o, j) => {
        const along = p[0] * o.dir[0] + p[1] * o.dir[1] + p[2] * o.dir[2];
        return j !== i && along > setback - r && along < setback + hp.depth &&
          Math.hypot(p[0] - along * o.dir[0], p[1] - along * o.dir[1], p[2] - along * o.dir[2]) < hp.rb + r + 0.4;
      });
      const hitsHole = hp.centerD > 0 && Math.hypot(p[0], p[1]) < hp.centerD / 2 + r + 0.4 &&
        (hp.centerDepth <= 0 || p[2] < (hp.flatBase ? -H : -hp.ro) + hp.centerDepth + r);
      if (hitsBore || hitsHole) return true;
    }
    return false;
    });
  });
}

// Position of the engraved strut letter along its socket, kept clear of an outside screw.
export function labelPlace(hp, setback, width) {
  const screw = hp.screwD > 0 && !hp.screwIn ? screwPlace(hp, setback).t : null;
  const end = setback + hp.depth - Math.max(hp.chamfer, hp.round) - 0.3;
  for (const f of [0.74, 0.25, 0.55]) {
    const x = setback + hp.depth * f;
    if (x - width / 2 >= setback && x + width / 2 <= end && (screw === null || Math.abs(x - screw) >= width / 2 + screwRadius(hp) + 0.8)) return x;
  }
  return setback + hp.depth * 0.74;
}

// Engraving depth in use: the setting, kept clear of the far side of the wall, or the automatic one.
export const engraveDepth = (hp) => (hp.engrave > 0
  ? Math.min(hp.engrave, Math.max(0.2, hp.wall - 0.8))
  : Math.min(0.8, hp.wall * 0.35));
// Marks on the flat inner face exist only with the simple underside; with any other underside they stay on top.
export const marksBottom = (hp) => !!hp.labels && hp.underside === 'simple' && hp.labelSide !== 'top';
export const marksTop = (hp) => !!hp.labels && (hp.labelSide !== 'bottom' || hp.underside !== 'simple');

// Hub name on the flat face under the first socket: plan distance from the node, or null when
// there is no clear spot. It keeps clear of the inside hole and of a screw seat on that face.
export function underNamePlace(u, hp, setback, H, width) {
  const cd = Math.hypot(u[0], u[1]), sd = -u[2];
  const end = (setback + hp.depth - H * sd) / cd - bedInset0(hp, H);
  const screw = hp.screwBottom && hp.screwD > 0 ? (screwPlace(hp, setback).t - H * sd) / cd : null;
  const hole = hp.centerD > 0 ? hp.centerD / 2 + 0.8 : -Infinity;
  for (const f of [0.5, 0.72, 0.25, 0.9]) {
    const x = (setback + hp.depth * f) * cd;
    if (x - width / 2 >= hole && x + width / 2 <= end - 0.5 && (screw === null || Math.abs(x - screw) >= width / 2 + screwRadius(hp) + 0.8)) return x;
  }
  return null;
}

// Strut letter on the flat face under a socket, reading outward along the arm: plan distance from
// the node, or null. `band` is the stretch [from, to] the hub name uses on the same arm.
export function underStrutPlace(u, hp, setback, H, width, height, band) {
  const cd = Math.hypot(u[0], u[1]), sd = -u[2];
  const end = (setback + hp.depth - H * sd) / cd - hp.round - 0.5 - bedInset0(hp, H);
  const screw = hp.screwBottom && hp.screwD > 0 ? (screwPlace(hp, setback).t - H * sd) / cd : null;
  // far enough from the node that letters of neighbouring arms do not meet
  const lo = Math.max(0.9 * height, hp.centerD > 0 ? hp.centerD / 2 + 1.2 : 0);
  for (const f of [0.74, 0.55, 0.9, 0.4]) {
    const x = (setback + hp.depth * f) * cd;
    if (x - width / 2 >= lo && x + width / 2 <= end &&
        (screw === null || Math.abs(x - screw) >= width / 2 + screwRadius(hp) + 0.8) &&
        (!band || x + width / 2 <= band[0] - 1.2 || x - width / 2 >= band[1] + 1.2)) return x;
  }
  return null;
}

// Sphere radius from either a diameter or a wanted longest rod.
export function sphereRadius(model, sb, hp, size) {
  if (size.mode !== 'rod') return size.diameter / 2;
  let R = Infinity;
  for (const e of model.edges) {
    const a = sb.per[model.nodes[e.a].hubType], b = sb.per[model.nodes[e.b].hubType];
    R = Math.min(R, (size.longest + a + b + 2 * hp.endGap) / e.chord);
  }
  return R;
}

// One row per distinct rod: strut type plus the two hub types at its ends.
export function cutList(model, sb, hp, R) {
  const rows = new Map();
  const edgeRow = [];
  model.edges.forEach((e, ei) => {
    let a = model.nodes[e.a].hubType, b = model.nodes[e.b].hubType;
    if (a > b) [a, b] = [b, a];
    const node = e.chord * R;
    const cut = node - sb.per[a] - sb.per[b] - 2 * hp.endGap;
    let screws = hp.screwD > 0 ? [a, b].map((h) => screwPlace(hp, sb.per[h]).fromEnd) : null;
    // the end whose hole is nearer the rod end comes first
    let first = a, second = b;
    if (screws && screws[0] > screws[1]) { screws = [screws[1], screws[0]]; first = b; second = a; }
    const key = `${e.type}:${cut.toFixed(1)}:${screws ? screws.map((x) => x.toFixed(1)) : ''}`;
    let row = rows.get(key);
    if (!row) {
      rows.set(key, (row = {
        type: e.type, strut: model.strutTypes[e.type].name, chord: model.strutTypes[e.type].chord, node, cut,
        visible: node - sb.per[a] - sb.per[b] - 2 * hp.depth, setA: sb.per[a], setB: sb.per[b], screws, qty: 0, ends: new Set(),
        endHubs: [new Set(), new Set()],
      }));
    }
    row.qty++;
    row.ends.add(`${model.hubTypes[a].name}–${model.hubTypes[b].name}`);
    const either = !screws || screws[1] - screws[0] < 0.05; // the rod can go in either way round
    row.endHubs[0].add(first);
    row.endHubs[1].add(second);
    if (either) { row.endHubs[0].add(second); row.endHubs[1].add(first); }
    edgeRow[ei] = row;
  });
  const list = [...rows.values()].sort((a, b) => a.type - b.type || a.cut - b.cut);
  const perType = new Map();
  for (const r of list) perType.set(r.type, (perType.get(r.type) || 0) + 1);
  const seen = new Map();
  for (const r of list) {
    const n = (seen.get(r.type) || 0) + 1;
    seen.set(r.type, n);
    r.id = perType.get(r.type) > 1 ? `${r.strut}${n}` : r.strut;
    r.ends = [...r.ends].sort();
    r.endHubs = r.endHubs.map((set) => [...set].sort((x, y) => x - y).map((h) => model.hubTypes[h].name));
  }
  return { list, edgeRow, total: list.reduce((s, r) => s + r.cut * r.qty, 0) };
}

// First-fit-decreasing packing of the cut list into stock bars.
export function stockPlan(list, stock, kerf) {
  const pieces = list.flatMap((r) => Array.from({ length: r.qty }, () => ({ id: r.id, len: r.cut })))
    .sort((a, b) => b.len - a.len);
  if (!pieces.length || pieces[0].len > stock || pieces[pieces.length - 1].len <= 0) return null;
  const bars = [];
  for (const p of pieces) {
    let bar = bars.find((b) => b.free >= p.len + kerf - 1e-9);
    if (!bar) {
      // the last piece of a bar needs no trailing kerf
      bar = { free: stock + kerf, pieces: [] };
      bars.push(bar);
    }
    bar.free -= p.len + kerf;
    bar.pieces.push(p);
  }
  const used = pieces.reduce((s, p) => s + p.len, 0);
  const patterns = new Map();
  for (const b of bars) {
    const counts = new Map();
    for (const p of b.pieces) counts.set(p.id, (counts.get(p.id) || 0) + 1);
    const text = [...counts].map(([id, n]) => `${n}× ${id}`).join(' + ');
    const rest = Math.max(0, b.free - kerf);
    const key = text + '|' + rest.toFixed(0);
    if (!patterns.has(key)) patterns.set(key, { text, rest, bars: 0 });
    patterns.get(key).bars++;
  }
  return { bars: bars.length, waste: 1 - used / (bars.length * stock), patterns: [...patterns.values()] };
}

export function warnings(model, sb, hp, cuts, R) {
  const out = [];
  const shortest = Math.min(...cuts.list.map((r) => r.cut));
  if (shortest <= 0) out.push({ level: 'bad', text: 'The hubs are bigger than the struts. Make the dome larger, lower the frequency or use thinner rod.' });
  else if (Math.min(...cuts.list.map((r) => r.visible)) < 0) out.push({ level: 'bad', text: 'The two sockets of the shortest strut touch or overlap. Reduce the insert depth or make the dome larger.' });
  else if (Math.min(...cuts.list.map((r) => r.visible)) < 2 * hp.rodD) out.push({ level: 'warn', text: 'Very little rod stays visible between hubs on the shortest strut.' });
  const dip = Math.max(...model.hubTypes.flatMap((h) => h.sockets.map((s) => s.dip)));
  if (hp.flatBase && dip > 45) out.push({ level: 'warn', text: `Sockets dip up to ${dip.toFixed(0)}°, so the socket mouths overhang by more than 45°. Print these hubs with supports.` });
  if (hp.underside === 'smooth' && hp.slope > 45) out.push({ level: 'warn', text: 'A largest overhang angle over 45° may need support.' });
  if (hp.screwD > 0) {
    const names = (test) => model.hubTypes.filter(test).map((h) => h.name).join(', ');
    const moved = names((h, k) => screwPlace(hp, sb.per[k]).moved);
    if (moved) out.push({ level: 'warn', text: `The screw position does not fit inside the socket on ${moved}, so it was moved.` });
    const clash = names((h, k) => screwClash(h.sockets, hp, sb.per[k], baseDepth(h.sockets, hp, sb.per[k])));
    if (clash) out.push({ level: 'bad', text: `A screw hole runs into another socket or the inside hole on ${clash}. Move the screws further from the node.` });
  }
  if (hp.depth < 1.5 * hp.rodD) out.push({ level: 'warn', text: `Insert depth is under 1.5 × rod diameter (${(1.5 * hp.rodD).toFixed(0)} mm). Pin or glue the rods.` });
  if (hp.wall < Math.max(2, 0.12 * hp.rodD)) out.push({ level: 'warn', text: 'The socket wall is thin for this rod size.' });
  if (model.baseUneven * R > 1) out.push({ level: 'warn', text: `The base nodes differ in height by ${(model.baseUneven * R).toFixed(0)} mm. Tick “Level the base” to flatten them.` });
  return out;
}
