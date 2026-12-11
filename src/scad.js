// Writes a parametric OpenSCAD file: change the rod and the hubs and cut list follow.
// The smooth underside is the one exception: it cannot be written as OpenSCAD solids, so the web
// tool meshes it and puts the points in the file (see smoothData in hubsolid.js).
import { FONT } from './font.js';
import { bedHalfMin } from './blend.js';

const num = (x, d = 6) => {
  const s = Number(x).toFixed(d).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
};

// the numbers the smooth mesh depends on; the file compares them with its own before using it
const madeFor = (hp, setback) => [hp.ro, setback, hp.depth, hp.round, hp.fillet, hp.chamfer, hp.blend, hp.slope,
  bedHalfMin(hp), hp.centerD];

// `smooth`: one {points, faces, nameTop, setback} per hub type, 'preview' for a short listing
// without the point data, or nothing.
export function makeScad({ model, hp, R, title, smooth }) {
  const names = model.hubTypes.map((h) => h.name);
  const hubs = model.hubTypes.map((h) =>
    '  // ' + `${h.name}: ${h.sockets.length}-way, quantity ${h.count}${h.rim ? ', base rim' : ''}\n` +
    '  [\n' + h.sockets.map((s) =>
      `    [[${s.dir.map((x) => num(x, 8)).join(', ')}], "${model.strutTypes[s.type].name}"]`).join(',\n') + '\n  ]').join(',\n');
  const edgeKinds = new Map();
  for (const e of model.edges) {
    let a = model.nodes[e.a].hubType, b = model.nodes[e.b].hubType;
    if (a > b) [a, b] = [b, a];
    const key = `${e.type},${a},${b}`;
    if (!edgeKinds.has(key)) edgeKinds.set(key, { type: e.type, a, b, chord: e.chord, qty: 0 });
    edgeKinds.get(key).qty++;
  }
  const struts = [...edgeKinds.values()].sort((x, y) => x.type - y.type || x.a - y.a || x.b - y.b)
    .map((k) => `  ["${model.strutTypes[k.type].name}", ${num(k.chord, 8)}, ${k.a}, ${k.b}, ${k.qty}]`).join(',\n');
  const font = Object.entries(FONT).map(([ch, segs]) => `  ["${ch}", [${segs.map((s) => `[${s.join(',')}]`).join(',')}]]`).join(',\n');

  const preview = smooth === 'preview';
  const meshes = Array.isArray(smooth) ? smooth : [];
  const list = (rows) => `[${rows.map((r) => `[${r.join(',')}]`).join(',')}]`;
  const smoothData = preview
    ? `// The point data of the smooth shape is left out of this listing. It is long, and is put in
// when you save or copy the file.
smooth_made_for = [];
smooth_name_top = [];
smooth_points = [];
smooth_faces = [];`
    : `smooth_made_for = [${meshes.map((m) => `\n  [${madeFor(hp, m.setback).map((x) => num(x)).join(', ')}]`).join(',')}];
smooth_name_top = [${meshes.map((m) => num(m.nameTop, 4)).join(', ')}];
smooth_points = [${meshes.map((m, k) => `\n  // ${names[k]}\n  ${list(m.points)}`).join(',')}];
// faces are clockwise seen from outside, as OpenSCAD wants them
smooth_faces = [${meshes.map((m, k) => `\n  // ${names[k]}\n  ${list(m.faces.map((f) => [f[0], f[2], f[1]]))}`).join(',')}];`;

  return `// ${title}
// Parametric geodesic dome hubs. All lengths in mm.
// Hub frame: +Z points out of the dome, the origin is the theoretical node
// (the point where the strut centre lines meet).
// Rendering is much faster in OpenSCAD 2024 or newer with the Manifold backend.

/* [Output] */
part = "all"; // [all, ${names.join(', ')}]
print_orientation = true; // true: placed on the print bed (flat inner face down)
fn = ${hp.fn}; // facets per circle

/* [Rod] */
rod_d = ${num(hp.rodD)};
clearance = ${num(hp.clearance)}; // added to the bore diameter
insert_depth = ${num(hp.depth)};

/* [Hub] */
wall = ${num(hp.wall)};
web = ${num(hp.web)}; // least material between two bores
extra_setback = ${num(hp.extra)};
same_setback = ${hp.same}; // one node-to-rod-end distance for every hub
underside = "${hp.underside}"; // [smooth, simple, none]
bed_chamfer = ${num(hp.bedChamfer)}; // flat underside only: 45 degree chamfer on the bottom edge, so less of the hub touches the print bed, 0 = none
smooth_blend = ${num(hp.blend)}; // smooth underside only: how far it spreads between the tubes
smooth_overhang = ${num(hp.slope)}; // largest overhang from vertical, degrees (smooth underside only)
fillet_r = ${num(hp.fillet)}; // fillet between neighbouring tubes, 0 = none
mouth_round = ${num(hp.round)}; // rounded outer edge of each socket opening, 0 = sharp
drill_point = ${num(hp.point)}; // drill-bit cone at the bottom of each bore (degrees), 0 = flat
center_hole_d = ${num(hp.centerD)}; // hole facing the sphere centre, 0 = none
center_hole_depth = ${num(hp.centerDepth)}; // measured from the inner face, 0 = right through
flat_spot = ${num(hp.flat)}; // shaved off the outer side
chamfer = ${num(hp.chamfer)};
labels = ${hp.labels};
engrave_depth = ${num(hp.engrave)}; // engraving depth in mm, 0 = automatic
label_side = "${hp.labelSide}"; // [top, bottom, both] bottom = flat inner face, simple underside only

/* [Screws] */
screw_d = ${num(hp.screwD)}; // cross hole into each rod, 0 = none
countersink_d = ${num(hp.csD)}; // 90 degree countersink, 0 = none
screw_side = "${hp.screwThrough ? 'through' : hp.screwIn ? 'in' : 'out'}"; // [out, in, through] outside, from the inner (flat) face, or a hole right through both walls
screw_measured_from = "${hp.screwFromNode ? 'node' : 'rod end'}"; // [rod end, node]
screw_pos = ${num(hp.screwPos)}; // 0 = 40 % of the insert depth from the rod end

/* [Dome] */
dome_diameter = ${num(2 * R, 3)}; // sphere diameter measured node to node
end_gap = ${num(hp.endGap)}; // rod cut this much short at each end

/* [Hidden] */
$fn = fn;
rb = (rod_d + clearance) / 2;
ro = rb + wall;
// keep the values within what can be built
screw_dia = max(0, min(screw_d, 0.6 * rod_d));
sink_d = screw_dia > 0 && countersink_d > screw_dia ? min(countersink_d, screw_dia + 2 * (wall - 0.4)) : 0;
screw_r = max(screw_dia, sink_d) / 2;
flat_base = underside != "none"; // flat inner face to print on
screw_in = screw_side == "in"; // only on the inner face
screw_inner = screw_side != "out"; // a hole opens on the inner face
mouth_r = max(0, min(mouth_round, wall - 0.4));
tip = drill_point > 0 && drill_point < 180 ? rb / tan(max(60, drill_point) / 2) : 0;
hole_d = max(0, min(center_hole_d, rod_d));
engrave = engrave_depth > 0 ? min(engrave_depth, max(0.2, wall - 0.8)) : min(0.8, wall * 0.35);
marks_bottom = labels && underside == "simple" && label_side != "top";
marks_top = labels && (label_side != "bottom" || underside != "simple");
bed_c = underside == "simple" ? max(0, min(bed_chamfer, 10)) : 0;

// socket directions (unit vectors) and the strut that goes in each
hub_names = [${names.map((n) => `"${n}"`).join(', ')}];
hub_qty = [${model.hubTypes.map((h) => h.count).join(', ')}];
hubs = [
${hubs}
];

// strut, chord / sphere radius, hub index A, hub index B, quantity
struts = [
${struts}
];

// ---------- setback and rod lengths ----------
function angle_of(a, b) = acos(max(-1, min(1, a * b)));
function pair_setback(a, b) = let(t = angle_of(a, b) / 2, apart = web / (2 * sin(t)))
  max(rb / tan(t) + apart, tip > 0 ? tip + apart : 0);
function centre_setback(u) = hole_d > 0 ? let(cs = sqrt(1 - u[2] * u[2]))
  max((hole_d / 2 + web - rb * u[2]) / cs, tip > 0 ? tip + (hole_d / 2 + web) / cs : 0) : 0;
function hub_min(h) = max(concat(
  [for (i = [0 : len(h) - 1]) for (j = [i + 1 : 1 : len(h) - 1]) pair_setback(h[i][0], h[j][0])],
  [for (s = h) centre_setback(s[0])]));
function round_half(x) = ceil(x * 2 - 0.000001) / 2;
common_setback = round_half(max([for (h = hubs) hub_min(h)])) + extra_setback;
function setback(k) = same_setback ? common_setback : round_half(hub_min(hubs[k])) + extra_setback;
function rod_length(s) = s[1] * dome_diameter / 2 - setback(s[2]) - setback(s[3]) - 2 * end_gap;

// where the screw crosses the socket axis; the rod end sits setback + end_gap from the node
function screw_t(k) = let(
    rod_end = setback(k) + end_gap,
    wanted = screw_pos <= 0 ? rod_end + round(0.4 * insert_depth)
           : screw_measured_from == "node" ? screw_pos : rod_end + screw_pos,
    lo = rod_end + screw_dia / 2 + 1,
    hi = setback(k) + insert_depth - max(chamfer, mouth_r) - screw_r - 0.5)
  hi < lo ? (lo + hi) / 2 : max(lo, min(hi, wanted));
function screw_from_end(k) = round((screw_t(k) - setback(k) - end_gap) * 10) / 10;

echo("---- node to rod end (setback) ----");
for (k = [0 : len(hubs) - 1]) echo(str(hub_names[k], " x", hub_qty[k], ": setback ", setback(k), " mm, socket mouth ", setback(k) + insert_depth, " mm from node"));
echo("---- rod cut list ----");
for (s = struts) echo(str(s[4], " pcs strut ", s[0], " (", hub_names[s[2]], "-", hub_names[s[3]], "): cut ", round(rod_length(s) * 10) / 10, " mm",
  screw_dia > 0 ? str(", screw holes ", screw_from_end(s[2]), " and ", screw_from_end(s[3]), " mm from the ends") : ""));

// ---------- flat inner face and fillets ----------
rf = ro * cos(180 / fn) - 0.02; // just inside the faceted tube
arc_steps = max(6, round(fn / 4));
lift_steps = max(4, round(fn / 6));
function unit(v) = v / norm(v);
function level_len(u) = norm([u[0], u[1]]);
// distance from the node down to the flat face: just below the lowest tube mouth
function base_h(k) = max([for (s = hubs[k]) (setback(k) + insert_depth) * -s[0][2] + ro * level_len(s[0])]) + 0.2;

// only the corner points matter to hull()
module hull_points(pts) hull() polyhedron(points = pts, faces = [for (i = [0 : len(pts) - 3]) [i, i + 1, i + 2]]);

// Bed chamfer (flat underside): a 45 degree bevel on the bottom edge, so less of the hub touches the
// print bed. It is made of simple parts only: each footing below is a hull whose bottom ring is pulled
// in by the chamfer, and each fillet loses a cone (see bed_cone).
function bed_size(H) = bed_c > 0 ? min(bed_c, H - 1, rf - 1) : 0;

// Simple underside: straight down from the tube's centre line to the flat face, its two outer
// corners rounded like the mouth edge above them. With a chamfer the bottom ring is pulled in by c
// along the outline's normal, one chamfer height up. The back end, under the node, stays square: the
// footings overlap there.
module footing(u, mouth, H) {
  sd = -u[2];
  cd = level_len(u);
  w = [u[0], u[1], 0] / cd;
  lat = [-w[1], w[0], 0];
  c = bed_size(H);
  // the end face, at depth d below the node plane
  function xe(end, d) = max(0.1, (end - d * sd) / cd);
  // b = where the outline's normal points: 0 along the side, 90 along the end
  function slab(end, half, b) = [for (side = [-1, 1])
    for (p = c > 0
      ? [[0, 0, half], [end * cd, -end * sd, half], [xe(end, H - c), -(H - c), half], [0, -(H - c), half],
         [xe(end, H - c) - c * sin(b), -H, half - c * cos(b)], [0, -H, half - c]]
      : [[0, 0, half], [end * cd, -end * sd, half], [xe(end, H), -H, half], [0, -H, half]])
      w * p[0] + lat * side * p[2] + [0, 0, p[1]]];
  hull_points(mouth_r > 0
    ? [for (i = [0 : 6]) let(b = 90 * i / 6)
        for (p = slab(mouth - mouth_r + mouth_r * sin(b) - 0.02, rf - mouth_r * (1 - cos(b)), b)) p]
    : concat(slab(mouth - 0.02, rf, 0), slab(mouth - 0.02, rf, 90)));
}

// Smooth underside: a mesh made by the web tool for these sizes (point data at the end of the file).
bed_half = min(ro, max(2, 0.35 * ro,
  screw_inner && screw_dia > 0 ? screw_r + 1.2 : 0,
  hole_d > 0 ? min(6, ro * 0.6) / 2 + 0.8 : 0));
function smooth_now(k) = [ro, setback(k), insert_depth, mouth_r, max(0, fillet_r), chamfer,
  max(0, min(smooth_blend, 60)), max(1, min(smooth_overhang, 60)), bed_half, hole_d];
module smooth_body(k) {
  assert(len(smooth_points) > k,
    "This file has no smooth shape. In the web tool choose Smooth blend and save the file, or set underside to simple.");
  assert(norm(smooth_now(k) - smooth_made_for[k]) < 0.001,
    "The smooth shape was made for other sizes. Change them in the web tool and save the file again, or set underside to simple.");
  polyhedron(points = smooth_points[k], faces = smooth_faces[k], convexity = 10);
}

// Fillet between tubes a and b: a circular arc in the plane of the two axes, swept up to
// the crown, and dropped straight down to the flat face (or mirrored if there is none).
module fillet_solid(a, b, r, H) {
  theta = angle_of(a, b);
  na = arc_steps;
  nl = lift_steps;
  k0 = (rf + r) / tan(theta / 2);
  nn = unit(cross(a, b));
  mi = unit(b - (a * b) * a);
  mj = unit(a - (a * b) * b);
  pc = unit(a + b) * (rf + r) / sin(theta / 2);
  om = 180 - theta;
  path = concat([a * k0],
    [for (w = [0 : na]) pc - (mi * sin((1 - w / na) * om) + mj * sin(w / na * om)) * (r / sin(om))],
    [b * k0]);
  m = len(path);
  function level(l, c, sgn) = let(f = 90 * l / nl, p = path[c] * cos(f))
    (c == 0 || c == m - 1) ? p : p + nn * (sgn * sin(f) * rf);

  up_pts = [for (l = [0 : nl - 1]) for (c = [0 : m - 1]) level(l, c, 1)];
  function up(l, c) = l * m + c;
  node = nl * m;
  crown = node + 1;
  // lower half (only without a flat face) or the points on the flat face
  extra = flat_base
    ? concat([for (p = path) [p[0], p[1], -H]], [[0, 0, -H]])
    : concat([for (l = [1 : nl - 1]) for (c = [1 : m - 2]) level(l, c, -1)], [-nn * rf]);
  function base(c) = crown + 1 + c;
  foot = base(m);
  function down(l, c) = (l == 0 || c == 0 || c == m - 1) ? up(l, c) : crown + 1 + (l - 1) * (m - 2) + (c - 1);
  under_crown = crown + 1 + (nl - 1) * (m - 2);

  // one corner quad uses the other diagonal, so the two halves never share an inner edge
  function alt(l, c) = l == 0 && c == m - 2;
  upper = concat(
    [for (l = [0 : nl - 2]) for (c = [0 : m - 2]) [up(l, c), up(l, c + 1), alt(l, c) ? up(l + 1, c) : up(l + 1, c + 1)]],
    [for (l = [0 : nl - 2]) for (c = [0 : m - 2]) [alt(l, c) ? up(l, c + 1) : up(l, c), up(l + 1, c + 1), up(l + 1, c)]],
    [[up(nl - 1, 0), up(nl - 1, 1), crown], [up(nl - 1, 0), crown, node]],
    [for (c = [1 : m - 3]) [up(nl - 1, c), up(nl - 1, c + 1), crown]],
    [[up(nl - 1, m - 2), up(nl - 1, m - 1), node], [up(nl - 1, m - 2), node, crown]]);

  lower = flat_base ? concat(
    [for (c = [0 : m - 2]) [up(0, c + 1), up(0, c), base(c)]],
    [for (c = [0 : m - 2]) [up(0, c + 1), base(c), base(c + 1)]],
    [for (c = [0 : m - 2]) [foot, base(c + 1), base(c)]],
    [[foot, base(0), up(0, 0)], [foot, up(0, m - 1), base(m - 1)]],
    [for (l = [0 : nl - 2]) [foot, up(l, 0), up(l + 1, 0)]],
    [for (l = [0 : nl - 2]) [foot, up(l + 1, m - 1), up(l, m - 1)]],
    [[foot, up(nl - 1, 0), node], [foot, node, up(nl - 1, m - 1)]]
  ) : concat(
    [for (l = [0 : nl - 2]) for (c = [0 : m - 2]) [down(l, c), alt(l, c) ? down(l + 1, c) : down(l + 1, c + 1), down(l, c + 1)]],
    [for (l = [0 : nl - 2]) for (c = [0 : m - 2]) [alt(l, c) ? down(l, c + 1) : down(l, c), down(l + 1, c), down(l + 1, c + 1)]],
    [[down(nl - 1, 0), under_crown, down(nl - 1, 1)], [down(nl - 1, 0), node, under_crown]],
    [for (c = [1 : m - 3]) [down(nl - 1, c), under_crown, down(nl - 1, c + 1)]],
    [[down(nl - 1, m - 2), node, down(nl - 1, m - 1)], [down(nl - 1, m - 2), under_crown, node]]);

  // OpenSCAD wants faces clockwise seen from outside
  polyhedron(points = concat(up_pts, [[0, 0, 0], nn * rf], extra),
             faces = [for (f = concat(upper, lower)) [f[0], f[2], f[1]]], convexity = 6);
}

// radius of the fillet between two tubes, 0 where there is none
function pair_fillet(a, b, mouth) = let(
    theta = angle_of(a, b),
    open_side = a[0] * b[1] - a[1] * b[0] <= 0.087 * level_len(a) * level_len(b),
    // the fillet must end before the socket mouth
    r = min(fillet_r, (mouth - max(chamfer, mouth_r) - 1.5) * tan(theta / 2) - rf))
  fillet_r > 0 && !open_side && theta < 175 && r >= 1 ? r : 0;

// The fillet's outline is a circle in the plane of the two tubes; seen from above it is an ellipse.
// The cone that takes the 45 degree chamfer off its bottom is squashed the same way.
module bed_cone(a, b, r, H, c) {
  nn = unit(cross(a, b));
  pc = unit(a + b) * (rf + r) / sin(angle_of(a, b) / 2);
  translate([pc[0], pc[1], -H - 0.01]) rotate([0, 0, atan2(-nn[0], nn[1])]) scale([1, abs(nn[2]), 1])
    cylinder(h = c + 0.02, r1 = r + c + 0.01, r2 = r - 0.01);
}

module fillet_between(a, b, mouth, H) {
  r = pair_fillet(a, b, mouth);
  c = bed_size(H);
  if (r > 0) difference() {
    fillet_solid(a, b, r, H);
    if (c > 0) bed_cone(a, b, r, H, c);
  }
}

// ---------- geometry ----------
font = [
${font}
];

// turn the Z axis onto unit vector u
module along(u) rotate([0, acos(max(-1, min(1, u[2]))), atan2(u[1], u[0])]) children();

module word(str_, h, z0, z1) {
  u = h / 6;
  w = max(0.6, h * 0.13);
  total = (len(str_) * 5.5 - 1.5) * u;
  for (i = [0 : len(str_) - 1])
    for (g = font) if (g[0] == str_[i])
      for (s = g[1]) {
        l = norm([s[2] - s[0], s[3] - s[1]]) * u + w;
        translate([-total / 2 + i * 5.5 * u + (s[0] + s[2]) / 2 * u, ((s[1] + s[3]) / 2 - 3) * u, z0])
          rotate([0, 0, atan2(s[3] - s[1], s[2] - s[0])])
            translate([-l / 2, -w / 2, 0]) cube([l, w, z1 - z0]);
      }
}

function text_w(str_, h) = (len(str_) * 5.5 - 1.5) * h / 6 + max(0.6, h * 0.13);

// socket tube with a rounded outer edge at its mouth
module tube(length) {
  n = max(3, round(fn / 8));
  if (mouth_r > 0)
    rotate_extrude() polygon(concat([[0, 0], [ro, 0]],
      [for (i = [0 : n]) [ro - mouth_r + mouth_r * cos(90 * i / n), length - mouth_r + mouth_r * sin(90 * i / n)]],
      [[0, length]]));
  else cylinder(r = ro, h = length);
}

// rod bore, optionally ending in the same cone as a drill bit
module bore(sb) {
  long = insert_depth + ro + 2;
  if (tip > 0) hull() {
    translate([0, 0, sb]) cylinder(r = rb, h = long);
    translate([0, 0, sb - tip]) cylinder(r1 = 0, r2 = rb, h = tip);
  }
  else translate([0, 0, sb]) cylinder(r = rb, h = long);
}

// cross screw: square to the rod, from outside or from the inner face
module screw_hole(u, v, H, t) {
  if (screw_side != "in") screw_cut(u, v, H, t, false);
  if (screw_side != "out") screw_cut(u, v, H, t, true);
}
module screw_cut(u, v, H, t, inner) {
  way = inner ? -v : v;
  on_face = inner && flat_base;
  cd = level_len(u);
  sd = -u[2];
  face = on_face ? (H - t * sd) / cd : ro;
  // sunk enough on the tilted face that the head stays below it
  seat = on_face ? face - sink_d / 2 * (sd / cd) : ro;
  rs = screw_dia / 2;
  rc = sink_d / 2;
  stop = face + max(rs, rc) + 2;
  translate(u * t) along(way) {
    cylinder(r = rs, h = stop);
    if (sink_d > 0)
      rotate_extrude() polygon([[0, seat - (rc - rs)], [rs, seat - (rc - rs)], [rc, seat], [rc, stop], [0, stop]]);
  }
}

// strut letter position along the socket, kept clear of an outside screw
function label_t(k, w) = let(
    sb = setback(k),
    limit = sb + insert_depth - max(chamfer, mouth_r) - 0.3,
    spots = [for (f = [0.74, 0.25, 0.55]) let(x = sb + insert_depth * f)
      if (x - w / 2 >= sb && x + w / 2 <= limit &&
          (screw_dia <= 0 || screw_in || abs(x - screw_t(k)) >= w / 2 + screw_r + 0.8)) x])
  len(spots) > 0 ? spots[0] : sb + insert_depth * 0.74;

// text on the flat inner face, under a socket: x along the arm (outwards), read from below
function plan_screw(k, H, u) = (screw_t(k) - H * -u[2]) / level_len(u);
function under_name_x(k, u, w, H) = let(
    cd = level_len(u), sd = -u[2], sb = setback(k),
    limit = (sb + insert_depth - H * sd) / cd - bed_size(H),
    hole = hole_d > 0 ? hole_d / 2 + 0.8 : -1e9,
    spots = [for (f = [0.5, 0.72, 0.25, 0.9]) let(x = (sb + insert_depth * f) * cd)
      if (x - w / 2 >= hole && x + w / 2 <= limit - 0.5 &&
          (!(screw_inner && screw_dia > 0) || abs(x - plan_screw(k, H, u)) >= w / 2 + screw_r + 0.8)) x])
  len(spots) > 0 ? spots[0] : undef;
function under_strut_x(k, u, w, h, H, band) = let(
    cd = level_len(u), sd = -u[2], sb = setback(k),
    limit = (sb + insert_depth - H * sd) / cd - mouth_r - 0.5 - bed_size(H),
    lo = max(0.9 * h, hole_d > 0 ? hole_d / 2 + 1.2 : 0),
    spots = [for (f = [0.74, 0.55, 0.9, 0.4]) let(x = (sb + insert_depth * f) * cd)
      if (x - w / 2 >= lo && x + w / 2 <= limit &&
          (!(screw_inner && screw_dia > 0) || abs(x - plan_screw(k, H, u)) >= w / 2 + screw_r + 0.8) &&
          (len(band) == 0 || x + w / 2 <= band[0] - 1.2 || x - w / 2 >= band[1] + 1.2)) x])
  len(spots) > 0 ? spots[0] : undef;
module under_word(str_, h, u, x, H) {
  cd = level_len(u);
  w = [u[0], u[1], 0] / cd;
  y = cross([0, 0, -1], w);
  multmatrix([[w[0], y[0], 0, w[0] * x],
              [w[1], y[1], 0, w[1] * x],
              [w[2], y[2], -1, -H]])
    word(str_, h, -engrave, 1.5);
}

// the tubes, fillets and underside: everything before holes are made
module hub_body(h, mouth, H) {
  sphere(r = ro);
  for (s = h) along(s[0]) tube(mouth);
  if (underside == "simple") for (s = h) footing(s[0], mouth, H);
  for (i = [0 : len(h) - 1]) fillet_between(h[i][0], h[(i + 1) % len(h)][0], mouth, H);
}

module hub(k) {
  h = hubs[k];
  sb = setback(k);
  mouth = sb + insert_depth;
  text_h = min(8, ro * 0.9, insert_depth * 0.4);
  hub_h = min(6, ro * 0.6);
  sag = ro - sqrt(ro * ro - text_h * text_h / 4);
  hub_text_w = text_w(hub_names[k], hub_h);
  hub_half = norm([hub_text_w, hub_h]) / 2;
  hub_low = min(ro - flat_spot, sqrt(max(0, ro * ro - hub_half * hub_half)));
  H = base_h(k);
  bottom = flat_base ? -H : -ro;
  hole_top = bottom + center_hole_depth;
  through = hole_d > 0 && (center_hole_depth <= 0 || hole_top >= ro - flat_spot - 0.01);
  // a hole that leaves only a thin skin moves the hub name underneath
  name_on_top = hole_d <= 0 || (!through && hole_top <= ro - flat_spot - engrave - 0.8);
  // hub name on the flat face under the first socket: always for bottom marks, otherwise only
  // where the inside hole leaves no room for it on top
  under_name = flat_base && hub_h >= 3 && (marks_bottom || (marks_top && !name_on_top))
    ? under_name_x(k, h[0][0], hub_text_w, H) : undef;

  difference() {
    difference() {
      if (underside == "smooth") smooth_body(k);
      else hub_body(h, mouth, H);
      if (flat_spot > 0) translate([-2 * mouth, -2 * mouth, ro - flat_spot]) cube([4 * mouth, 4 * mouth, 2 * mouth]);
    }
    for (i = [0 : len(h) - 1]) {
      s = h[i];
      u = s[0];
      // v: square to the socket, pointing most nearly outward
      v0 = [-u[0] * u[2], -u[1] * u[2], 1 - u[2] * u[2]];
      v = v0 / norm(v0);
      along(u) bore(sb);
      if (chamfer > 0) along(u) translate([0, 0, mouth - chamfer]) cylinder(r1 = rb, r2 = rb + chamfer + 0.5, h = chamfer + 0.5);
      if (screw_dia > 0) screw_hole(u, v, H, screw_t(k));
      if (marks_bottom && text_h >= 3) {
        band = i == 0 && !is_undef(under_name) ? [under_name - hub_text_w / 2, under_name + hub_text_w / 2] : [];
        x = under_strut_x(k, u, text_w(s[1], text_h), text_h, H, band);
        if (!is_undef(x)) under_word(s[1], text_h, u, x, H);
      }
      if (marks_top && text_h >= 3) {
        y = cross(v, u);
        at = label_t(k, text_w(s[1], text_h));
        multmatrix([[u[0], y[0], v[0], u[0] * at],
                    [u[1], y[1], v[1], u[1] * at],
                    [u[2], y[2], v[2], u[2] * at]])
          word(s[1], text_h, ro - engrave - sag, ro + 1.5);
      }
    }
    if (hole_d > 0) {
      if (through) translate([0, 0, -(mouth + ro)]) cylinder(r = hole_d / 2, h = 2 * (mouth + ro));
      // start below the lowest point, so no thin skin is left over the opening
      else translate([0, 0, -H - 1]) cylinder(r = hole_d / 2, h = hole_top + H + 1);
    }
    if (!is_undef(under_name)) under_word(hub_names[k], hub_h, h[0][0], under_name, H);
    if (name_on_top && marks_top && hub_h >= 3) {
      // the smooth top is a little lower in places
      low = underside == "smooth" && len(smooth_name_top) > k ? min(hub_low, smooth_name_top[k]) : hub_low;
      word(hub_names[k], hub_h, low - engrave, ro + 1.5);
    }
  }
}

module placed(k) {
  if (!print_orientation) hub(k);
  else if (flat_base) translate([0, 0, base_h(k)]) hub(k);
  else translate([0, 0, ro - flat_spot]) rotate([180, 0, 0]) hub(k);
}

if (part == "all") {
  cols = ceil(sqrt(len(hubs)));
  pitch = 2 * (max([for (k = [0 : len(hubs) - 1]) setback(k)]) + insert_depth + ro) + 5;
  for (k = [0 : len(hubs) - 1])
    translate([(k % cols) * pitch, -floor(k / cols) * pitch, 0]) placed(k);
} else {
  for (k = [0 : len(hubs) - 1]) if (hub_names[k] == part) placed(k);
}
${meshes.length || preview ? `
// ---------- smooth underside, point data ----------
${smoothData}` : `
smooth_made_for = [];
smooth_name_top = [];
smooth_points = [];
smooth_faces = [];`}
`;
}
