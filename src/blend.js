// Shapes shared by the hub styles: the flat inner face, the straight-sided underside and the
// fillets between tubes. scad.js contains the same formulas; change both together.
// The smooth underside has its own file, smooth.js.
import { DEG, add, mul, sub, dot, cross, norm, angleBetween } from './geometry.js';

// radius that stays just inside the faceted tube, so added parts merge cleanly
export const innerRadius = (hp) => hp.ro * Math.cos(Math.PI / hp.fn) - 0.02;

// distance from the node down to the flat inner face: just below the lowest tube mouth
export function baseDepth(sockets, hp, setback) {
  const mouth = setback + hp.depth;
  return Math.max(...sockets.map((s) => mouth * -s.dir[2] + hp.ro * Math.hypot(s.dir[0], s.dir[1]))) + 0.2;
}

// Smallest half width of the smooth footprint on the print bed. It must still hold whatever
// opens on the flat face: countersunk screws, or the hub name beside an inside hole.
export function bedHalfMin(hp) {
  const screw = hp.screwBottom && hp.screwD > 0 ? Math.max(hp.screwD, hp.csD) / 2 + 1.2 : 0;
  const name = hp.centerD > 0 ? Math.min(6, hp.ro * 0.6) / 2 + 0.8 : 0;
  return Math.min(hp.ro, Math.max(2, 0.35 * hp.ro, screw, name));
}

// Bed chamfer (flat underside, optional): a 45 degree bevel on the bottom edge, so less of the hub
// sticks to the print bed. Size in mm, 0 = none. It is made of simple parts only: every footing
// below is a hull whose bottom ring is pulled in by the chamfer, and every fillet loses a cone.
export const bedChamferSize = (hp, H) => (hp.underside === 'simple' && hp.bedChamfer > 0 ? Math.min(hp.bedChamfer, H - 1, innerRadius(hp) - 1) : 0);
// how far the flat face is pulled in from the outline at most (the name and screws keep clear of it)
export const bedInset0 = bedChamferSize;

// Simple underside: straight down from each tube's centre line to the flat face. Its two outer
// corners are rounded like the mouth edge above them. Returns the corner points of a convex solid.
// With a chamfer the bottom ring is pulled in by c along the outline's normal, one chamfer height up.
export function footingPoints(u, hp, setback, H) {
  const rf = innerRadius(hp);
  const sd = -u[2], cd = Math.hypot(u[0], u[1]);
  const h = [u[0] / cd, u[1] / cd];
  const mouth = setback + hp.depth;
  const c = bedChamferSize(hp, H);
  const at = (x, w, z) => [x * h[0] - w * h[1], x * h[1] + w * h[0], z];
  // end face at depth d below the node plane
  const xe = (end, d) => Math.max(0.1, (end - d * sd) / cd);
  // b = where the outline's normal points: 0 along the side, 90 degrees along the end
  const slab = (end, half, b) => {
    const ring = c > 0
      ? [[0, 0, half], [end * cd, -end * sd, half], [xe(end, H - c), -(H - c), half], [0, -(H - c), half],
        [xe(end, H - c) - c * Math.sin(b), -H, half - c * Math.cos(b)], [0, -H, half - c]]
      : [[0, 0, half], [end * cd, -end * sd, half], [xe(end, H), -H, half], [0, -H, half]];
    return [-1, 1].flatMap((side) => ring.map(([x, z, w]) => at(x, side * w, z)));
  };
  if (!(hp.round > 0)) return [...slab(mouth - 0.02, rf, 0), ...slab(mouth - 0.02, rf, Math.PI / 2)];
  const out = [];
  for (let i = 0; i <= 6; i++) {
    const b = ((Math.PI / 2) * i) / 6;
    out.push(...slab(mouth - hp.round + hp.round * Math.sin(b) - 0.02, rf - hp.round * (1 - Math.cos(b)), b));
  }
  return out;
}

// Where the cone goes that takes the chamfer off the bottom of a fillet. The fillet's outline is a
// circle in the plane of the two tubes; seen from above it is an ellipse, so the cone is squashed the
// same way: `turn` points its long axis along the plane's level direction, `squash` is the other axis.
export function filletCone(a, b, r, hp) {
  const half = angleBetween(a, b) / 2 / DEG;
  const pc = mul(norm(add(a, b)), (innerRadius(hp) + r) / Math.sin(half));
  const n = norm(cross(a, b));
  return { x: pc[0], y: pc[1], turn: Math.atan2(-n[0], n[1]) * DEG, squash: Math.abs(n[2]) };
}

// Which neighbouring tubes get a fillet, and how big it can be there.
export function filletPairs(sockets, hp, setback) {
  const out = [];
  if (!(hp.fillet > 0)) return out;
  const rf = innerRadius(hp);
  const mouth = setback + hp.depth;
  sockets.forEach((s, i) => {
    const j = (i + 1) % sockets.length;
    const a = s.dir, b = sockets[j].dir;
    const open = a[0] * b[1] - a[1] * b[0] <= 0.087 * Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1]);
    const theta = angleBetween(a, b);
    // the fillet must end before the socket mouth
    const r = Math.min(hp.fillet, (mouth - Math.max(hp.chamfer, hp.round) - 1.5) * Math.tan(theta / 2 / DEG) - rf);
    if (!open && theta < 175 && r >= 1) out.push({ i, j, r, theta });
  });
  return out;
}

// Closed triangle mesh of one fillet. In the plane of the two tube axes the outline is a
// circular arc; it is swept up (elliptically) to the crown, so it stays tangent to both tubes.
// Below that plane it drops straight to the flat face, or mirrors when there is no flat face.
export function filletMesh(a, b, r, hp, H) {
  const rf = innerRadius(hp);
  const na = Math.max(6, Math.round(hp.fn / 4)), nl = Math.max(4, Math.round(hp.fn / 6));
  const theta = angleBetween(a, b);
  const half = theta / 2 / DEG;
  const k0 = (rf + r) / Math.tan(half);
  const n = norm(cross(a, b));
  const mi = norm(sub(b, mul(a, dot(a, b)))), mj = norm(sub(a, mul(b, dot(a, b))));
  const pc = mul(norm(add(a, b)), (rf + r) / Math.sin(half));
  const om = (180 - theta) / DEG;
  const arc = [];
  for (let w = 0; w <= na; w++)
    arc.push(sub(pc, mul(add(mul(mi, Math.sin((1 - w / na) * om)), mul(mj, Math.sin((w / na) * om))), r / Math.sin(om))));
  const path = [mul(a, k0), ...arc, mul(b, k0)];
  const m = path.length;

  const points = [];
  const push = (p) => points.push(p) - 1;
  const level = (l, c, sign) => {
    const f = ((Math.PI / 2) * l) / nl;
    const p = mul(path[c], Math.cos(f));
    return c === 0 || c === m - 1 ? p : add(p, mul(n, sign * Math.sin(f) * rf));
  };
  const up = [];
  for (let l = 0; l < nl; l++) up.push(path.map((_, c) => push(level(l, c, 1))));
  const node = push([0, 0, 0]);
  const tris = [];

  // curved surface from the outline to the crown; `flip` mirrors the winding
  const shell = (rows, crown, flip) => {
    const t = (x, y, z) => tris.push(flip ? [x, z, y] : [x, y, z]);
    for (let l = 0; l < nl - 1; l++)
      for (let c = 0; c < m - 1; c++) {
        const [p, q, s, u] = [rows[l][c], rows[l][c + 1], rows[l + 1][c + 1], rows[l + 1][c]];
        // one corner quad uses the other diagonal, so the two halves never share an inner edge
        if (l === 0 && c === m - 2) {
          t(p, q, u);
          t(q, s, u);
        } else {
          t(p, q, s);
          t(p, s, u);
        }
      }
    const top = rows[nl - 1];
    t(top[0], top[1], crown);
    t(top[0], crown, node);
    for (let c = 1; c < m - 2; c++) t(top[c], top[c + 1], crown);
    t(top[m - 2], top[m - 1], node);
    t(top[m - 2], node, crown);
  };
  shell(up, push(mul(n, rf)), false);

  if (hp.flatBase) {
    const base = path.map((p) => push([p[0], p[1], -H]));
    const foot = push([0, 0, -H]);
    const row = up[0];
    for (let c = 0; c < m - 1; c++) {
      tris.push([row[c + 1], row[c], base[c]], [row[c + 1], base[c], base[c + 1]], [foot, base[c + 1], base[c]]);
    }
    tris.push([foot, base[0], row[0]], [foot, row[m - 1], base[m - 1]]);
    for (let l = 0; l < nl - 1; l++) tris.push([foot, up[l][0], up[l + 1][0]], [foot, up[l + 1][m - 1], up[l][m - 1]]);
    tris.push([foot, up[nl - 1][0], node], [foot, node, up[nl - 1][m - 1]]);
  } else {
    const down = [up[0]];
    for (let l = 1; l < nl; l++) down.push(path.map((_, c) => (c === 0 || c === m - 1 ? up[l][c] : push(level(l, c, -1)))));
    shell(down, push(mul(n, -rf)), true);
  }
  return { points, tris };
}
