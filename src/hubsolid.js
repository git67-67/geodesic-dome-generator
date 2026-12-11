// Printable hub solid, built with the Manifold CSG kernel.
// Keep this in step with the OpenSCAD module in scad.js: same primitives, same order.
import { DEG, mul, sub, cross, norm } from './geometry.js';
import { strokes } from './font.js';
import { baseDepth, footingPoints, filletPairs, filletMesh, filletCone, bedChamferSize } from './blend.js';
import { smoothBody, smoothTop, smoothMesh } from './smooth.js';
import { tipLength, screwSeat, labelPlace, underNamePlace, underStrutPlace, engraveDepth, marksTop, marksBottom } from './design.js';

// Socket mouth distance and engraving sizes.
export function hubFeatures(hp, setback) {
  const textH = Math.min(8, hp.ro * 0.9, hp.depth * 0.4);
  const hubH = Math.min(6, hp.ro * 0.6);
  return {
    mouth: setback + hp.depth,
    textH,
    hubH,
    engrave: engraveDepth(hp),
  };
}

// Inside hole: does it go right through, and does it still leave material for the name on top?
export function holeState(hp, H, engrave) {
  if (!(hp.centerD > 0)) return { through: false, nameOnTop: true };
  const top = (hp.flatBase ? -H : -hp.ro) + hp.centerDepth;
  const through = hp.centerDepth <= 0 || top >= hp.ro - hp.flat - 0.01;
  return { through, nameOnTop: !through && top <= hp.ro - hp.flat - engrave - 0.8 };
}

// What the OpenSCAD file needs for the smooth underside of one hub type.
export function smoothData(M, hubType, hp, setback) {
  const H = baseDepth(hubType.sockets, hp, setback);
  const f = hubFeatures(hp, setback);
  const nameTop = smoothTop(hubType.sockets, hp, setback, H, strokes(hubType.name, f.hubH).textWidth, f.hubH);
  return { ...smoothMesh(M, hubType.sockets, hp, setback, H), nameTop, setback };
}

// OpenSCAD-compatible sphere, so both outputs tessellate identically.
function scadSphere(M, r, fn) {
  const rings = Math.floor((fn + 1) / 2);
  const pts = [];
  for (let i = 0; i < rings; i++) {
    const phi = (Math.PI * (i + 0.5)) / rings;
    for (let j = 0; j < fn; j++) {
      const th = (2 * Math.PI * j) / fn;
      pts.push([r * Math.sin(phi) * Math.cos(th), r * Math.sin(phi) * Math.sin(th), r * Math.cos(phi)]);
    }
  }
  return M.Manifold.hull(pts);
}

// Convex solid of revolution about Z from a [radius, height] outline.
function turned(M, outline, fn) {
  return M.Manifold.hull(outline.flatMap(([r, z]) => (r > 0
    ? Array.from({ length: fn }, (_, j) => [r * Math.cos((2 * Math.PI * j) / fn), r * Math.sin((2 * Math.PI * j) / fn), z])
    : [[0, 0, z]])));
}

// Faces that coincide on the flat face can leave behind pieces with no volume. Drop them.
function dropSlivers(M, solid) {
  const parts = solid.decompose();
  const real = parts.filter((p) => Math.abs(p.volume()) > 1e-3);
  let out = solid;
  if (real.length < parts.length) {
    out = M.Manifold.compose(real);
    solid.delete();
  }
  for (const p of parts) p.delete();
  return out;
}

export function buildHub(M, hubType, hp, setback, labels) {
  const { Manifold } = M;
  const trash = [];
  const keep = (m) => (trash.push(m), m);
  const cyl = (h, r1, r2 = r1) => keep(Manifold.cylinder(h, r1, r2, hp.fn));
  const along = (m, u) => keep(m.rotate([0, Math.acos(Math.max(-1, Math.min(1, u[2]))) * DEG, Math.atan2(u[1], u[0]) * DEG]));
  const move = (m, v) => keep(m.translate(v));
  const f = hubFeatures(hp, setback);

  // engraving: strokes in a plane (x = reading direction, y = up, z = out of the surface)
  const text = (word, height, z0, z1, basis) => {
    const boxes = strokes(word, height).rects.map((s) => {
      let b = keep(Manifold.cube([s.length, s.width, z1 - z0]));
      b = move(b, [-s.length / 2, -s.width / 2, 0]);
      b = keep(b.rotate([0, 0, s.angle]));
      return move(b, [s.cx, s.cy, z0]);
    });
    const u = keep(Manifold.union(boxes));
    if (!basis) return u;
    const [x, y, z, o] = basis;
    return keep(u.transform([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, o[0], o[1], o[2], 1]));
  };

  const H = baseDepth(hubType.sockets, hp, setback);
  // the tubes, fillets and underside: everything before holes are made
  const outer = () => {
    if (hp.underside === 'smooth') return keep(smoothBody(M, hubType.sockets, hp, setback, H));
    const body = [keep(scadSphere(M, hp.ro, hp.fn))];
    // a tube whose outer edge at the mouth is rounded
    const roundSteps = Math.max(3, Math.round(hp.fn / 8));
    const tube = () => {
      if (!(hp.round > 0)) return cyl(f.mouth, hp.ro);
      const outline = [[hp.ro, 0]];
      for (let i = 0; i <= roundSteps; i++) {
        const b = ((Math.PI / 2) * i) / roundSteps;
        outline.push([hp.ro - hp.round + hp.round * Math.cos(b), f.mouth - hp.round + hp.round * Math.sin(b)]);
      }
      return keep(turned(M, outline, hp.fn));
    };
    for (const sk of hubType.sockets) body.push(along(tube(), sk.dir));
    if (hp.underside === 'simple')
      for (const sk of hubType.sockets) body.push(keep(Manifold.hull(footingPoints(sk.dir, hp, setback, H))));
    const c = bedChamferSize(hp, H);
    for (const p of filletPairs(hubType.sockets, hp, setback)) {
      const { points, tris } = filletMesh(hubType.sockets[p.i].dir, hubType.sockets[p.j].dir, p.r, hp, H);
      const mesh = new M.Mesh({ numProp: 3, vertProperties: Float32Array.from(points.flat()), triVerts: Uint32Array.from(tris.flat()) });
      let fillet = keep(Manifold.ofMesh(mesh));
      if (c > 0) {
        // 45 degree chamfer along the fillet's bottom edge: a cone, a little longer than the chamfer
        const k = filletCone(hubType.sockets[p.i].dir, hubType.sockets[p.j].dir, p.r, hp);
        const cone = keep(Manifold.cylinder(c + 0.02, p.r + c + 0.01, p.r - 0.01, hp.fn));
        const placed = move(keep(keep(cone.scale([1, k.squash, 1])).rotate([0, 0, k.turn])), [k.x, k.y, -H - 0.01]);
        fillet = keep(Manifold.difference(fillet, placed));
      }
      body.push(fillet);
    }
    return keep(Manifold.union(body));
  };
  let solid = outer();
  if (hp.flat > 0) solid = keep(solid.trimByPlane([0, 0, -1], -(hp.ro - hp.flat)));

  const cutters = [];
  const tip = tipLength(hp);
  const long = hp.depth + hp.ro + 2;
  const { through, nameOnTop } = holeState(hp, H, f.engrave);
  const onTop = !!labels && marksTop(hp), onBottom = !!labels && marksBottom(hp);
  // hub name on the flat face under the first socket: always for bottom marks, otherwise only
  // where the inside hole leaves no room for it on top
  const nameW = labels ? strokes(labels.hub, f.hubH).textWidth : 0;
  const nameX = hp.flatBase && f.hubH >= 3 && (onBottom || (onTop && !nameOnTop))
    ? underNamePlace(hubType.sockets[0].dir, hp, setback, H, nameW) : null;
  // text lying on the flat face: x along `h` (outwards), read from below
  const flatBasis = (u, x) => {
    const cd = Math.hypot(u[0], u[1]);
    const h = [u[0] / cd, u[1] / cd, 0];
    return [h, cross([0, 0, -1], h), [0, 0, -1], [h[0] * x, h[1] * x, -H]];
  };
  hubType.sockets.forEach((sk, i) => {
    const u = sk.dir;
    // the bore, optionally ending in the same cone as a drill bit
    const bore = tip > 0
      ? keep(Manifold.hull([keep(cyl(long, hp.rb).translate([0, 0, setback])), [0, 0, setback - tip]]))
      : move(cyl(long, hp.rb), [0, 0, setback]);
    cutters.push(along(bore, u));
    if (hp.chamfer > 0)
      cutters.push(along(move(cyl(hp.chamfer + 0.5, hp.rb, hp.rb + hp.chamfer + 0.5), [0, 0, f.mouth - hp.chamfer]), u));
    // v: the direction square to the socket that points most nearly outward
    const v = norm(sub([0, 0, 1], mul(u, u[2])));
    if (hp.screwD > 0) {
      for (const inner of hp.screwThrough ? [false, true] : [hp.screwIn]) {
        const way = inner ? mul(v, -1) : v;
        const { t, face, seat } = screwSeat(u, hp, setback, H, inner);
        const rs = hp.screwD / 2, rc = hp.csD / 2;
        const end = face + Math.max(rs, rc) + 2;
        cutters.push(move(along(cyl(end, rs), way), mul(u, t)));
        if (hp.csD > 0) {
          const sink = keep(turned(M, [[rs, seat - (rc - rs)], [rc, seat], [rc, end]], hp.fn));
          cutters.push(move(along(sink, way), mul(u, t)));
        }
      }
    }
    if (onTop && f.textH >= 3) {
      const sag = hp.ro - Math.sqrt(hp.ro * hp.ro - (f.textH * f.textH) / 4);
      const at = labelPlace(hp, setback, strokes(labels.struts[i], f.textH).textWidth);
      const basis = [u, cross(v, u), v, mul(u, at)];
      cutters.push(text(labels.struts[i], f.textH, hp.ro - f.engrave - sag, hp.ro + 1.5, basis));
    }
    if (onBottom && f.textH >= 3) {
      const band = i === 0 && nameX !== null ? [nameX - nameW / 2, nameX + nameW / 2] : null;
      const x = underStrutPlace(u, hp, setback, H, strokes(labels.struts[i], f.textH).textWidth, f.textH, band);
      if (x !== null) cutters.push(text(labels.struts[i], f.textH, -f.engrave, 1.5, flatBasis(u, x)));
    }
  });
  if (hp.centerD > 0) {
    // the hole starts on the inner side, facing the centre of the sphere
    const L = f.mouth + hp.ro;
    const top = (hp.flatBase ? -H : -hp.ro) + hp.centerDepth;
    if (through) cutters.push(move(cyl(2 * L, hp.centerD / 2), [0, 0, -L]));
    // start below the lowest point, so no thin skin is left over the opening
    else cutters.push(move(cyl(top + H + 1, hp.centerD / 2), [0, 0, -H - 1]));
  }
  if (nameX !== null) cutters.push(text(labels.hub, f.hubH, -f.engrave, 1.5, flatBasis(hubType.sockets[0].dir, nameX)));
  if (nameOnTop && onTop && f.hubH >= 3) {
    const width = nameW;
    const half = Math.hypot(width, f.hubH) / 2;
    let low = Math.min(hp.ro - hp.flat, Math.sqrt(Math.max(0, hp.ro * hp.ro - half * half)));
    if (hp.underside === 'smooth') low = Math.min(low, smoothTop(hubType.sockets, hp, setback, H, width, f.hubH));
    cutters.push(text(labels.hub, f.hubH, low - f.engrave, hp.ro + 1.5, null));
  }
  const result = dropSlivers(M, Manifold.difference([solid, ...cutters]));
  for (const t of trash) t.delete();
  return result;
}

// Triangle soup (flat array of xyz per corner) from a Manifold.
export function toTriangles(manifold) {
  const mesh = manifold.getMesh();
  const { triVerts, vertProperties, numProp } = mesh;
  const out = new Float32Array(triVerts.length * 3);
  for (let i = 0; i < triVerts.length; i++) {
    const v = triVerts[i] * numProp;
    out[i * 3] = vertProperties[v];
    out[i * 3 + 1] = vertProperties[v + 1];
    out[i * 3 + 2] = vertProperties[v + 2];
  }
  return out;
}
