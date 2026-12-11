// The PDF manual: a cover, a contents page, then one page for every rod, every triangle and every
// hub (the hub with a second page: a plan in true size, to lay the printed part on).
import { ESTIMATE, hubEstimate, rodEstimate, hubGrams, duration, kgText } from './estimate.js';
import { Pdf } from './pdf.js';
import { typeColor } from './palette.js';
import { pilotSize } from './drawing.js';
import { screwPlace } from './design.js';
import { DEG, dot, cross, norm, angleBetween } from './geometry.js';

const A4 = [210, 297], A3 = [297, 420];
const M = 15; // margin
const INK = '#14181d', MUTED = '#5b6570', RULE = '#b9c1c9', SOFT = '#eef1f4', ACCENT = '#1f5fbf';

const f1 = (x) => x.toFixed(1);
const deg = (x) => x.toFixed(1) + '°';
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const names = (list, max = 4) => (list.length > max ? list.slice(0, max).join(', ') + '…' : list.join(', '));

// shortens a string with … until it fits
function clip(page, s, width, size, bold) {
  let t = String(s);
  while (t.length > 1 && page.width(t, size, bold) > width) t = t.slice(0, -2) + '…';
  return t;
}

// ---------- small building blocks ----------
function header(page, ctx, title, right, sub) {
  page.text(M, M + 7, title, { size: 22, bold: true, color: INK });
  if (right) page.text(page.w - M, M + 7, right, { size: 22, bold: true, color: ACCENT, align: 'right' });
  if (sub) page.paragraph(M, M + 14, page.w - 2 * M, sub, { size: 10, color: MUTED, lead: 4.5 });
  page.line(M, M + 10.5, page.w - M, M + 10.5, { w: 0.4, color: INK });
}

function footer(page, ctx) {
  const n = ++ctx.n;
  page.line(M, page.h - 12, page.w - M, page.h - 12, { w: 0.2, color: RULE });
  page.text(M, page.h - 8, ctx.title, { size: 7.5, color: MUTED });
  page.text(page.w - M, page.h - 8, `Page ${n} of ${ctx.total}`, { size: 7.5, color: MUTED, align: 'right' });
}

// facts: [[label, value], ...] in two columns of text; returns the y below
function facts(page, x, y, rows, { labelW = 42, size = 9.5, width = 90 } = {}) {
  for (const [label, value] of rows) {
    page.text(x, y, label, { size, color: MUTED });
    y = page.paragraph(x + labelW, y, width - labelW, value, { size, lead: size * 0.45, bold: false, color: INK });
    y += 1.2;
  }
  return y;
}

// cols: [{ h, w, align }], rows: arrays of strings. Returns the y below the table.
function table(page, x, y, cols, rows, { size = 8.5, row = 5.2, headColor = INK } = {}) {
  const total = cols.reduce((a, c) => a + c.w, 0);
  let cx = x;
  for (const c of cols) {
    const tx = c.align === 'right' ? cx + c.w - 1.5 : c.align === 'center' ? cx + c.w / 2 : cx + 1.5;
    page.text(tx, y, clip(page, c.h, c.w - 2, size, true), { size, bold: true, color: headColor, align: c.align || 'left' });
    cx += c.w;
  }
  y += 1.8;
  page.line(x, y, x + total, y, { w: 0.35, color: INK });
  y += row - 1.6;
  rows.forEach((cells, i) => {
    if (i % 2 === 1) page.rect(x, y - row + 1.6, total, row, { fill: SOFT, stroke: false });
    cx = x;
    cols.forEach((c, j) => {
      const tx = c.align === 'right' ? cx + c.w - 1.5 : c.align === 'center' ? cx + c.w / 2 : cx + 1.5;
      page.text(tx, y, clip(page, cells[j] ?? '', c.w - 2, size), { size, align: c.align || 'left' });
      cx += c.w;
    });
    y += row;
  });
  page.line(x, y - row + 1.6, x + total, y - row + 1.6, { w: 0.2, color: RULE });
  return y - row + 6;
}

function note(page, x, y, width, words, size = 8.5) {
  return page.paragraph(x, y, width, words, { size, color: MUTED, lead: size * 0.46 });
}

// ---------- the dome as a line drawing ----------
// opt: az, el (view), face(fi) -> {fill, alpha} | null, edge(ei) -> {color, w} | null, node(ni) -> {color, r} | null
function domePicture(page, box, model, R, opt = {}) {
  const a = (opt.az ?? 30) / DEG, e = (opt.el ?? 20) / DEG;
  const v = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)];
  const right = norm(cross([0, 0, 1], v)), up = cross(v, right);
  const P = model.V.map((p) => [dot(p, right), dot(p, up), dot(p, v)]);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of P) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const s = Math.min(box.w / (x1 - x0), box.h / (y1 - y0));
  const cx = box.x + box.w / 2 - ((x0 + x1) / 2) * s, cy = box.y + box.h / 2 + ((y0 + y1) / 2) * s;
  const X = (p) => cx + p[0] * s, Y = (p) => cy - p[1] * s;
  const seen = model.faces.map((f) => dot(f.normal, v) > 0.01);
  const order = model.faces.map((f, i) => i).filter((i) => seen[i])
    .sort((p, q) => model.faces[p].v.reduce((t, k) => t + P[k][2], 0) - model.faces[q].v.reduce((t, k) => t + P[k][2], 0));
  for (const i of order) {
    const f = model.faces[i], paint = opt.face?.(i);
    page.path(f.v.map((k) => [X(P[k]), Y(P[k])]), { fill: paint?.fill ?? '#f6f8fa', alpha: paint?.alpha ?? null, stroke: false });
  }
  const drawn = model.edges.map((e2, i) => ({ e2, i, st: opt.edge?.(i) })).filter(({ e2 }) => e2.faces.some((fi) => seen[fi]));
  for (const { e2, st } of drawn.filter((d) => !d.st))
    page.line(X(P[e2.a]), Y(P[e2.a]), X(P[e2.b]), Y(P[e2.b]), { w: 0.15, color: '#8c97a2' });
  for (const { e2, st } of drawn.filter((d) => d.st))
    page.line(X(P[e2.a]), Y(P[e2.a]), X(P[e2.b]), Y(P[e2.b]), { w: st.w ?? 0.7, color: st.color, cap: 'round' });
  if (opt.node) {
    model.V.forEach((p, i) => {
      const st = opt.node(i);
      if (st && dot(p, v) > -0.05) page.circle(X(P[i]), Y(P[i]), st.r ?? 1.1, { fill: st.color, stroke: true, w: 0.2, color: '#ffffff' });
    });
  }
  return { X, Y };
}

// ---------- rods ----------
function rodPage(ctx, row, rowIndex) {
  const { model, hp, R } = ctx;
  const page = ctx.pdf.addPage(...A4);
  header(page, ctx, `Rod ${row.id}`, `× ${row.qty}`, `Strut ${model.strutTypes[row.type].name}, between hubs ${names(row.ends, 6)}. ${plural(row.qty, 'piece')}, ${(row.qty * row.cut / 1000).toFixed(2)} m of rod in all.`);
  const left = 22, right = page.w - 22, y = 58, h = 11;
  const scale = (right - left) / row.cut;
  const color = typeColor(row.type);
  // the rod, with the stretch that sits inside the hubs shaded
  page.rect(left, y - h / 2, right - left, h, { fill: '#ffffff', w: 0.5, color: INK });
  const inside = Math.min(hp.depth * scale, (right - left) / 2);
  page.rect(left, y - h / 2, inside, h, { fill: color, alpha: 0.25, stroke: false });
  page.rect(right - inside, y - h / 2, inside, h, { fill: color, alpha: 0.25, stroke: false });
  page.line(left - 6, y, right + 6, y, { w: 0.15, color: MUTED, dash: [3, 1, 0.6, 1] });
  page.text(left + 1.5, y - h / 2 - 1.5, `inside hub: ${hp.depth} mm`, { size: 7, color: MUTED });
  page.text(right - 1.5, y - h / 2 - 1.5, `inside hub: ${hp.depth} mm`, { size: 7, color: MUTED, align: 'right' });
  const dim = (x1, x2, yy, from, words, bold) => {
    page.line(x1, from, x1, yy + (yy > from ? 2 : -2), { w: 0.2, color: MUTED });
    page.line(x2, from, x2, yy + (yy > from ? 2 : -2), { w: 0.2, color: MUTED });
    page.line(x1, yy, x2, yy, { w: 0.3, color: INK });
    for (const [px, d] of [[x1, 1], [x2, -1]]) page.path([[px, yy], [px + d * 2.2, yy - 0.8], [px + d * 2.2, yy + 0.8]], { fill: INK, stroke: false });
    if (x2 - x1 > page.width(words, 8.5, bold) + 4) page.text((x1 + x2) / 2, yy - 1.4, words, { size: 8.5, bold, align: 'center' });
    else page.text((x1 + x2) / 2, yy + 4.6, words, { size: 8.5, bold, align: 'center' });
  };
  dim(left, right, y - 20, y - h / 2, `cut length ${f1(row.cut)} mm`, true);
  const holes = row.screws && hp.screwD > 0 ? row.screws : null;
  if (holes) {
    const xs = [left + holes[0] * scale, right - holes[1] * scale];
    for (const hx of xs) {
      page.circle(hx, y, Math.max(1.2, Math.min(hp.screwD * scale, 3.2)), { fill: '#ffffff', w: 0.5, color: INK });
      page.line(hx, y - h / 2 - 2, hx, y + h / 2 + 2, { w: 0.15, color: MUTED, dash: [3, 1, 0.6, 1] });
    }
    dim(left, xs[0], y + 22, y + h / 2 + 2, f1(holes[0]), true);
    dim(xs[0], xs[1], y + 22, y + h / 2 + 2, `between holes ${f1(row.cut - holes[0] - holes[1])}`);
    dim(xs[1], right, y + 22, y + h / 2 + 2, f1(holes[1]), true);
  }
  page.text(left, y + 34, `Horizontal scale 1:${Math.round(1 / scale)}; the thickness is not to scale. All lengths in mm.`, { size: 7.5, color: MUTED });

  // facts
  const set = (i) => ctx.sb.per[i];
  let fy = 110;
  const rows = [
    ['Cut length', `${f1(row.cut)} mm`],
    ['Node to node', `${f1(row.node)} mm (between the corners of the dome)`],
    ['Rod diameter', `Ø${hp.rodD} mm; the hub bore is Ø${(hp.rodD + hp.clearance).toFixed(2)} mm`],
    ['Insert depth', `${hp.depth} mm into each hub`],
    ['Setback', `${f1(row.setA)} mm at one end, ${f1(row.setB)} mm at the other: the distance from the node to where the rod ends`],
    ['Visible length', `${f1(row.visible)} mm between the hubs`],
  ];
  if (holes) {
    rows.push(['Screw holes', `Ø${hp.screwD} mm, drilled with a ${f1(pilotSize(hp))} mm pilot. ${f1(holes[0])} mm from one end and ${f1(holes[1])} mm from the other, both on the same side and in line.`]);
    rows.push(['The first end', `goes into ${names(row.endHubs[0], 6)}`]);
    rows.push(['The other end', `goes into ${names(row.endHubs[1], 6)}`]);
  }
  void set;
  fy = facts(page, M, fy, rows, { labelW: 34, width: page.w - 2 * M });
  // where it is used
  page.text(M, fy + 6, 'Where this rod is used', { size: 11, bold: true });
  domePicture(page, { x: M, y: fy + 9, w: page.w - 2 * M, h: page.h - 20 - (fy + 9) - 8 }, model, R, {
    edge: (ei) => {
      if (ctx.edgeRow[ei] === row) return { color: '#d1242f', w: 1.1 };
      if (model.edges[ei].type === row.type) return { color, w: 0.5 };
      return null;
    },
  });
  note(page, M, page.h - 17, page.w - 2 * M, `Red: this rod (${row.qty}). ${model.edges.filter((e2) => e2.type === row.type).length > row.qty ? `Blue: other rods of strut ${model.strutTypes[row.type].name} with a different cut length.` : ''}`);
  footer(page, ctx);
}

// ---------- triangles ----------
// ang[i] is the corner after side i, between side i and side i + 1: it sits at vertex i + 1
function trianglePicture(page, box, L, ang, sideNames) {
  const t0 = ang[2] / DEG;
  const P = [[0, 0], [L[0], 0], [L[2] * Math.cos(t0), L[2] * Math.sin(t0)]];
  const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
  const pad = 22;
  const s = Math.min((box.w - 2 * pad) / (Math.max(...xs) - Math.min(...xs)), (box.h - 2 * pad) / (Math.max(...ys) - Math.min(...ys)));
  const ox = box.x + box.w / 2 - ((Math.max(...xs) + Math.min(...xs)) / 2) * s, oy = box.y + box.h / 2 + ((Math.max(...ys) + Math.min(...ys)) / 2) * s;
  const Q = P.map((p) => [ox + p[0] * s, oy - p[1] * s]);
  page.path(Q, { fill: '#e6eefb', w: 0.7, color: INK, join: 'round' });
  const mid = [(Q[0][0] + Q[1][0] + Q[2][0]) / 3, (Q[0][1] + Q[1][1] + Q[2][1]) / 3];
  for (let i = 0; i < 3; i++) {
    const a = Q[i], b = Q[(i + 1) % 3];
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const out = norm([m[0] - mid[0], m[1] - mid[1], 0]);
    const tx = m[0] + out[0] * 9, ty = m[1] + out[1] * 9;
    page.text(tx, ty - 0.5, `${i + 1}: ${sideNames[i]}`, { size: 10, bold: true, align: 'center' });
    page.text(tx, ty + 4, `${f1(L[i])} mm`, { size: 8.5, align: 'center', color: MUTED });
  }
  for (let i = 0; i < 3; i++) {
    const v = Q[i], a = Q[(i + 1) % 3], b = Q[(i + 2) % 3];
    const aa = (Math.atan2(-(a[1] - v[1]), a[0] - v[0]) * 180) / Math.PI, ab = (Math.atan2(-(b[1] - v[1]), b[0] - v[0]) * 180) / Math.PI;
    const d = ((ab - aa + 540) % 360) - 180;
    const start = d > 0 ? aa : ab;
    page.arc(v[0], v[1], 7, start, start + Math.abs(d), { w: 0.5, color: ACCENT });
    const bis = ((start + Math.abs(d) / 2) * Math.PI) / 180;
    page.text(v[0] + Math.cos(bis) * 17, v[1] - Math.sin(bis) * 17 + 1.5, deg(ang[(i + 2) % 3]), { size: 9, bold: true, color: ACCENT, align: 'center' });
  }
}

function facePage(ctx, ti) {
  const { model, hp, R } = ctx;
  const ft = model.faceTypes[ti];
  const page = ctx.pdf.addPage(...A4);
  const sideNames = ft.sides.map((s) => model.strutTypes[s].name);
  const L = ft.sides.map((s) => model.strutTypes[s].chord * R);
  const kinds = new Set(ft.sides).size === 1 ? 'equilateral' : new Set(ft.sides).size === 2 ? 'isosceles' : 'scalene';
  header(page, ctx, `Triangle ${sideNames.join('·')}`, `× ${ft.count}`, `${kinds === 'isosceles' ? 'An' : 'A'} ${kinds} triangle between node centres. ${plural(ft.count, 'panel')} of this kind.`);
  trianglePicture(page, { x: M, y: 32, w: page.w - 2 * M, h: 85 }, L, ft.angles, sideNames);
  page.text(M, 120, 'Seen from outside the dome, the sides 1, 2, 3 follow each other anticlockwise. Each angle sits at the end of its own side.', { size: 7.5, color: MUTED });

  // angles to the neighbouring faces, collected from the real faces
  const dih = [new Map(), new Map(), new Map()];
  model.faces.forEach((f) => {
    if (f.type !== ti) return;
    f.edges.forEach((ei, i) => {
      const e2 = model.edges[ei];
      const key = e2.faces.length < 2 ? 'open' : e2.dihedral.toFixed(1);
      dih[i].set(key, (dih[i].get(key) || 0) + 1);
    });
  });
  const dtext = (m) => [...m.entries()].map(([k, c]) => (k === 'open' ? `edge of the dome (${c}×)` : `${k}° (${c}×)`)).join(', ');
  const bend = (m) => [...m.keys()].filter((k) => k !== 'open').map((k) => f1((180 - +k) / 2) + '°').join(', ');
  const rows = [0, 1, 2].map((i) => [String(i + 1), sideNames[i], f1(L[i]), deg(ft.angles[i]), dtext(dih[i]), bend(dih[i]) || '-']);
  const cols = [{ h: 'Side', w: 12 }, { h: 'Strut', w: 14 }, { h: 'Length mm', w: 24, align: 'right' }, { h: 'Corner after', w: 26, align: 'right' }, { h: 'Angle to the next panel (dihedral)', w: 68 }, { h: 'Bevel each', w: 26, align: 'right' }];
  let y = table(page, M, 130, cols, rows, { row: 6.2 });
  y = note(page, M, y, page.w - 2 * M, 'The dihedral angle is the angle between this panel and its neighbour, measured through the dome (180° would be flat). Each panel needs half of the bend as bevel on that edge: bevel = (180° - dihedral) / 2.') + 2;
  // area from the three side lengths (Heron)
  const sp = (L[0] + L[1] + L[2]) / 2, area = Math.sqrt(sp * (sp - L[0]) * (sp - L[1]) * (sp - L[2])) / 1e6;
  y = facts(page, M, y + 3, [
    ['Area', `${area.toFixed(3)} m² each (node to node), ${(area * ft.count).toFixed(2)} m² for all ${ft.count}`],
    ['Perimeter', `${((L[0] + L[1] + L[2]) / 1000).toFixed(3)} m`],
  ], { labelW: 28, width: page.w - 2 * M });
  page.text(M, y + 6, 'Where this triangle is used', { size: 11, bold: true });
  domePicture(page, { x: M, y: y + 9, w: page.w - 2 * M, h: page.h - 20 - (y + 9) - 4 }, model, R, {
    face: (fi) => (model.faces[fi].type === ti ? { fill: typeColor(ti), alpha: 0.55 } : null),
  });
  void hp;
  footer(page, ctx);
}

// ---------- hubs ----------
function hubPage(ctx, k) {
  const { model, hp, R, sb, plans } = ctx;
  const h = model.hubTypes[k], plan = plans[k];
  const page = ctx.pdf.addPage(...A4);
  const n = h.sockets.length;
  const mouth = sb.per[k] + hp.depth;
  header(page, ctx, `Hub ${h.name}`, `× ${h.count}`, `${n}-way hub${h.rim ? ' on the base rim' : ''}. ${plural(h.count, 'piece')} to print.`);
  const est = ctx.est || ESTIMATE;
  const screwAt = hp.screwD > 0 ? screwPlace(hp, sb.per[k]) : null;
  const rows = [
    ['Printed', hp.flatBase ? 'on the flat inner face (inside of the dome down)' : 'outer face down, with support'],
    ['Setback', `${f1(sb.per[k])} mm from the node to the rod end`],
    ['Mouth', `${f1(mouth)} mm from the node to the opening of each bore`],
    ['Bore', `Ø${(hp.rodD + hp.clearance).toFixed(2)} mm, ${hp.depth} mm deep${hp.point ? `, ${hp.point}° drill point` : ''}`],
  ];
  if (plan) {
    rows.push(['Volume', `${(plan.volume / 1000).toFixed(1)} cm³ solid`]);
    const one = hubEstimate([{ count: 1, volume: plan.volume }], est), all = hubEstimate([{ count: h.count, volume: plan.volume }], est);
    rows.push(['Plastic', `about ${(one.kg * 1000).toFixed(0)} g of PLA or PETG (${hubGrams(plan.volume).toFixed(0)} g if solid), about ${duration(one.hours)} to print`]);
    rows.push(['All ' + h.count, `about ${kgText(all.kg)}, about ${duration(all.hours)} of printing`]);
  }
  if (screwAt) rows.push(['Screws', `Ø${hp.screwD} mm, ${f1(screwAt.fromEnd ?? 0)} mm from the rod end, ${hp.screwThrough ? 'right through' : hp.screwIn ? 'from the inner face' : 'from outside'}`]);
  if (hp.labels) rows.push(['Engraved', `"${h.name}" and the strut letters ${hp.labelSide === 'bottom' && hp.underside === 'simple' ? 'on the flat inner face' : hp.labelSide === 'both' && hp.underside === 'simple' ? 'on top and on the inner face' : 'on top'}, ${plan?.engrave ? plan.engrave.toFixed(1) : '0.8'} mm deep`]);
  let y = facts(page, M, 34, rows, { labelW: 24, width: 100 });
  // where it is used
  const hubNodes = new Set(h.nodes);
  domePicture(page, { x: 122, y: 28, w: 73, h: 68 }, model, R, {
    node: (i) => (hubNodes.has(i) ? { color: typeColor(k), r: 1.6 } : { color: '#c3cad2', r: 0.5 }),
  });
  page.text(158.5, 99, `${h.count} places in the dome`, { size: 7.5, color: MUTED, align: 'center' });
  y = Math.max(y, 104) + 4;

  // sockets
  const nextName = (s) => model.strutTypes[s.type].name;
  void nextName;
  const cols = [{ h: '#', w: 9, align: 'center' }, { h: 'Rod', w: 13 }, { h: 'Position', w: 24, align: 'right' }, { h: 'Gap to next', w: 26, align: 'right' }, { h: 'Face angle', w: 26, align: 'right' }, { h: 'Dip below horizontal', w: 38, align: 'right' }, { h: 'Plan length to mouth', w: 44, align: 'right' }];
  const srows = h.sockets.map((s, i) => {
    const cd = Math.hypot(s.dir[0], s.dir[1]);
    return [String(i + 1), model.strutTypes[s.type].name, deg(s.az), deg(s.gap), s.hasFace ? deg(s.faceAngle) : 'open', deg(s.dip), f1(mouth * cd) + ' mm'];
  });
  page.text(M, y, 'Sockets', { size: 11, bold: true });
  y = table(page, M, y + 4, cols, srows, { row: 5.6 });
  y = note(page, M, y, page.w - 2 * M, 'Position: the angle of the socket seen from outside the dome, counted anticlockwise from socket 1. Gap: the angle to the next socket seen from the same side. Face angle: the corner of the triangle between this socket and the next one. Dip: how far the rod axis points below horizontal; the hub is printed lying so that the node is above the flat face.') + 4;

  // angles between the axes in space
  page.text(M, y, 'Angle between any two rods (in space)', { size: 11, bold: true });
  const w0 = 14, wc = Math.min(18, (page.w - 2 * M - w0) / n);
  const mcols = [{ h: '', w: w0 }, ...h.sockets.map((s, i) => ({ h: `${i + 1} ${model.strutTypes[s.type].name}`, w: wc, align: 'right' }))];
  const mrows = h.sockets.map((a, i) => [`${i + 1} ${model.strutTypes[a.type].name}`, ...h.sockets.map((b, j) => (i === j ? '-' : f1(angleBetween(a.dir, b.dir)) + '°'))]);
  y = table(page, M, y + 4, mcols, mrows, { row: 5.4 });
  y = note(page, M, y, page.w - 2 * M, 'To check a printed hub, lay it flat on the next page: it shows the hub at full size, with the axis of every rod. Angles in the picture are the plan angles (the Gap column); they stay the same however the hub is laid down.');
  footer(page, ctx);
  planPage(ctx, k);
}

// outline rings flipped for a hub that is printed outer face down
function planPage(ctx, k) {
  const { model, hp, sb, plans } = ctx;
  const h = model.hubTypes[k], plan = plans[k];
  const flip = !hp.flatBase;
  const mouth = sb.per[k] + hp.depth;
  const T = ([x, y]) => [x, flip ? -y : y];
  const axes = h.sockets.map((s) => {
    const cd = Math.hypot(s.dir[0], s.dir[1]);
    return { s, cd, d: T([s.dir[0] / cd, s.dir[1] / cd]), reach: mouth * cd };
  });
  let r = 0;
  for (const a of axes) r = Math.max(r, a.reach + 12);
  for (const ring of plan?.outline ?? []) for (const p of ring) r = Math.max(r, Math.hypot(p[0], p[1]) + 4);
  // paper: A4 when it fits, otherwise A3, otherwise shrunk
  const topRoom = 36, tableRoom = 12 + 6 * (h.sockets.length + 1);
  const need = (size) => Math.min(size[0] - 2 * M, size[1] - topRoom - tableRoom - 26) / 2;
  let size = A4, scale = 1;
  if (r > need(A4)) size = A3;
  if (r > need(size)) scale = need(size) / r;
  const page = ctx.pdf.addPage(...size);
  header(page, ctx, `Hub ${h.name}: plan in true size`, size === A3 ? 'A3' : null, '');
  page.text(M, M + 15.5, scale < 1
    ? `Does not fit at 1:1 even on A3. Drawn at ${(scale * 100).toFixed(0)} %: every length in the picture is ${(scale * 100).toFixed(0)} % of the real length.`
    : `Print at 100 % (actual size, not "fit to page"). The 50 mm scale bar must measure 50 mm. Lay the hub on the picture, ${hp.flatBase ? 'flat face down' : 'outer face down'}.`,
  { size: 9, color: scale < 1 ? '#d1242f' : MUTED });
  const cx = page.w / 2, cy = topRoom + 6 + (page.h - topRoom - tableRoom - 26) / 2;
  const X = (x) => cx + x * scale, Y = (y) => cy - y * scale;
  const toPage = (ring) => ring.map((p) => { const q = T(p); return [X(q[0]), Y(q[1])]; });
  if (plan) {
    page.rings(plan.outline.map(toPage), { fill: '#e9eef4', w: 0.35, color: '#3a4450' });
    page.rings(plan.foot.map(toPage), { fill: null, w: 0.3, color: '#c4372f', dash: [1.6, 1.1] });
  }
  // plan angles between neighbouring axes
  const ang = axes.map((a) => (Math.atan2(a.d[1], a.d[0]) * 180) / Math.PI);
  axes.forEach((a, i) => {
    const b = axes[(i + 1) % axes.length];
    const a0 = ang[i], a1 = ang[(i + 1) % axes.length];
    let sweep = flip ? ((a0 - a1 + 720) % 360) : ((a1 - a0 + 720) % 360);
    if (axes.length === 1) sweep = 360;
    const start = flip ? a1 : a0;
    const ra = (14 + (i % 2) * 5) * scale;
    page.arc(X(0), Y(0), ra, start, start + sweep, { w: 0.35, color: ACCENT });
    const mid = ((start + sweep / 2) * Math.PI) / 180;
    page.text(X(0) + Math.cos(mid) * (ra + 6.5 * scale), Y(0) - Math.sin(mid) * (ra + 6.5 * scale) + 1.2, deg(a.s.gap), { size: 8, bold: true, color: ACCENT, align: 'center' });
    void b;
  });
  // axes with a ruler along each
  axes.forEach((a, i) => {
    const col = typeColor(a.s.type);
    const L = a.reach + 7;
    page.line(X(0), Y(0), X(a.d[0] * L), Y(a.d[1] * L), { w: 0.45, color: col });
    const nx = -a.d[1], ny = a.d[0];
    for (let t = 10; t <= a.reach + 0.1; t += 10) {
      const big = t % 50 === 0;
      const tk = big ? 2.2 : 1.2;
      page.line(X(a.d[0] * t + nx * tk), Y(a.d[1] * t + ny * tk), X(a.d[0] * t - nx * tk), Y(a.d[1] * t - ny * tk), { w: 0.2, color: col });
      if (big) page.text(X(a.d[0] * t + nx * 4.4) - 0, Y(a.d[1] * t + ny * 4.4) + 1, String(t), { size: 6.5, color: col, align: 'center' });
    }
    // the mouth
    page.line(X(a.d[0] * a.reach + nx * 5), Y(a.d[1] * a.reach + ny * 5), X(a.d[0] * a.reach - nx * 5), Y(a.d[1] * a.reach - ny * 5), { w: 0.6, color: col });
    const lx = a.d[0] * (a.reach + 7) , ly = a.d[1] * (a.reach + 7);
    page.text(X(lx), Y(ly) + 1.5, `${i + 1}  ${model.strutTypes[a.s.type].name}`, { size: 9, bold: true, color: col, align: 'center' });
  });
  // the node
  page.line(X(-4), Y(0), X(4), Y(0), { w: 0.4 });
  page.line(X(0), Y(-4), X(0), Y(4), { w: 0.4 });
  page.circle(X(0), Y(0), 1.6 * scale, { w: 0.4 });
  // scale bar
  const bx = cx - 25, by = page.h - M - tableRoom - 14;
  page.line(bx, by, bx + 50 * scale, by, { w: 0.6 });
  page.line(bx, by - 2, bx, by + 2, { w: 0.6 });
  page.line(bx + 50 * scale, by - 2, bx + 50 * scale, by + 2, { w: 0.6 });
  page.text(cx, by + 6, '50 mm', { size: 8, align: 'center' });
  // table
  const cols = [{ h: '#', w: 10, align: 'center' }, { h: 'Rod', w: 14 }, { h: 'Plan angle', w: 28, align: 'right' }, { h: 'Gap to next', w: 28, align: 'right' }, { h: 'Plan length to mouth', w: 44, align: 'right' }, { h: 'Length to mouth', w: 38, align: 'right' }];
  const rows = axes.map((a, i) => [String(i + 1), model.strutTypes[a.s.type].name, deg(a.s.az), deg(a.s.gap), f1(a.reach) + ' mm', f1(mouth) + ' mm']);
  const tx = (page.w - cols.reduce((s, c) => s + c.w, 0)) / 2;
  table(page, tx, page.h - M - tableRoom + 2, cols, rows, { row: 5.4, size: 8 });
  page.text(page.w - M, page.h - 16, `Node (cross): above this point, ${plan ? f1(plan.H) : ''} mm over the flat face. Dashed red: what touches the build plate. Blue arcs: the angles between the rods, seen from ${flip ? 'the inner side' : 'outside'}.`, { size: 6.8, color: MUTED, align: 'right' });
  footer(page, ctx);
}

// ---------- cover and contents ----------
function coverPages(ctx) {
  const { model, hp, R, list, plans } = ctx;
  const page = ctx.pdf.addPage(...A4);
  page.text(M, 32, 'Dome manual', { size: 32, bold: true, color: INK });
  page.text(M, 42, ctx.subtitle, { size: 13, color: MUTED });
  page.line(M, 47, page.w - M, 47, { w: 0.5, color: INK });
  domePicture(page, { x: M, y: 52, w: page.w - 2 * M, h: 120 }, model, R, {
    edge: (ei) => ({ color: typeColor(model.edges[ei].type), w: 0.7 }),
    node: () => ({ color: '#14181d', r: 0.9 }),
  });
  const nodes = model.nodes.length, rods = model.edges.length, faces = model.faces.length;
  const est = ctx.est || ESTIMATE;
  const hubsAll = plans?.every(Boolean) ? hubEstimate(model.hubTypes.map((h, k) => ({ count: h.count, volume: plans[k].volume })), est) : null;
  const rodsAll = rodEstimate(list.list, hp.rodD);
  let y = 182;
  y = facts(page, M, y, [
    ['Size', `${(2 * R / 1000).toFixed(2)} m across, node to node (${(R / 1000).toFixed(2)} m radius), ${(model.height * R / 1000).toFixed(2)} m tall`],
    ['Parts', `${plural(nodes, 'hub')} of ${plural(model.hubTypes.length, 'kind')}, ${plural(rods, 'rod')} in ${plural(list.list.length, 'cut length')}, ${plural(faces, 'triangle')} of ${plural(model.faceTypes.length, 'kind')}`],
    ['Rods', `Ø${hp.rodD} mm, pushed ${hp.depth} mm into each hub, held by ${hp.screwD ? `Ø${hp.screwD} mm screws` : 'glue or friction'}`],
    ['Rod material', `${rodsAll.metres.toFixed(1)} m in all, ${(rodsAll.volume / 1000).toFixed(1)} dm³: about ${kgText(rodsAll.wood)} in wood or ${kgText(rodsAll.fibreglass)} in solid fibreglass`],
    ...(hubsAll ? [['Hub plastic', `about ${kgText(hubsAll.kg)} of PLA or PETG and about ${duration(hubsAll.hours)} of printing (very rough: ${est.share} % of the solid volume, ${est.speed} mm³/s)`]] : []),
  ], { labelW: 24, width: page.w - 2 * M, size: 10 });
  page.text(M, page.h - 20, 'The colour of a rod is its strut kind. Each part has its own page in this manual.', { size: 8, color: MUTED });
  footer(page, ctx);

  // contents
  const c = ctx.pdf.addPage(...A4);
  header(c, ctx, 'Contents', '', 'Every part of the dome with its quantity and the page that describes it.');
  let cy = 40;
  const rodStart = 3, faceStart = rodStart + list.list.length, hubStart = faceStart + model.faceTypes.length;
  c.text(M, cy, 'Rods', { size: 12, bold: true });
  cy = table(c, M, cy + 4, [{ h: 'Rod', w: 20 }, { h: 'Strut', w: 18 }, { h: 'Qty', w: 18, align: 'right' }, { h: 'Cut length mm', w: 36, align: 'right' }, { h: 'Between hubs', w: 60 }, { h: 'Page', w: 20, align: 'right' }],
    list.list.map((r, i) => [r.id, model.strutTypes[r.type].name, String(r.qty), f1(r.cut), names(r.ends, 5), String(rodStart + i)]), { row: 5.2 }) + 3;
  c.text(M, cy, 'Triangles', { size: 12, bold: true });
  cy = table(c, M, cy + 4, [{ h: 'Triangle', w: 32 }, { h: 'Qty', w: 16, align: 'right' }, { h: 'Sides mm', w: 70 }, { h: 'Angles', w: 44 }, { h: 'Page', w: 18, align: 'right' }],
    model.faceTypes.map((ft, i) => [ft.sides.map((s) => model.strutTypes[s].name).join('·'), String(ft.count), ft.sides.map((s) => f1(model.strutTypes[s].chord * R)).join(' / '), ft.angles.map((a) => a.toFixed(1) + '°').join(' / '), String(faceStart + i)]), { row: 5.2 }) + 3;
  c.text(M, cy, 'Hubs', { size: 12, bold: true });
  cy = table(c, M, cy + 4, [{ h: 'Hub', w: 20 }, { h: 'Rods', w: 18, align: 'right' }, { h: 'Qty', w: 18, align: 'right' }, { h: 'Setback mm', w: 30, align: 'right' }, { h: 'g if solid', w: 30, align: 'right' }, { h: 'Page', w: 20, align: 'right' }, { h: 'Plan', w: 20, align: 'right' }],
    model.hubTypes.map((h, k) => [h.name, String(h.sockets.length), String(h.count), f1(ctx.sb.per[k]), plans?.[k] ? hubGrams(plans[k].volume).toFixed(0) : '-', String(hubStart + 2 * k), String(hubStart + 2 * k + 1)]), { row: 5.2 }) + 3;
  cy = note(c, M, cy, page.w - 2 * M, 'Hub plans (the page after each hub) are drawn at full size: print them at 100 %, then lay the printed hub on the picture to check its angles. Rod pages give the cut length and the screw holes; triangle pages give the angles for cutting the panels.', 9) + 2;
  if (ctx.link && cy < c.h - 30) {
    c.text(M, cy + 4, 'Design link', { size: 11, bold: true });
    let ly = cy + 9;
    for (let i = 0; i < ctx.link.length && ly < c.h - 18; i += 95) { c.text(M, ly, ctx.link.slice(i, i + 95), { size: 6.8, mono: true, color: MUTED }); ly += 3.2; }
    c.text(M, ly + 2, 'Open this link (or paste it into the link box) in the dome tool to get this design back.', { size: 8, color: MUTED });
  }
  footer(c, ctx);
}

// inputs: model, hp, R, sb, list (rods), plans (one per hub kind: { outline, foot, H, volume, engrave }), title, subtitle, link
export function buildManual({ model, hp, R, sb, list, plans, title, subtitle, link, est }) {
  const pdf = new Pdf({ Title: title, Producer: 'Dome Hub Workshop', Subject: subtitle });
  const total = 2 + list.list.length + model.faceTypes.length + 2 * model.hubTypes.length;
  const ctx = { pdf, model, hp, R, sb, edgeRow: list.edgeRow, plans, title, subtitle, link, est, total, n: 0, list };
  coverPages(ctx);
  list.list.forEach((row, i) => rodPage(ctx, row, i));
  model.faceTypes.forEach((_, ti) => facePage(ctx, ti));
  model.hubTypes.forEach((_, k) => hubPage(ctx, k));
  return pdf.save();
}
