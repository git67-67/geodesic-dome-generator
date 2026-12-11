// Tiny stroke font on a 4 x 6 grid, used to engrave hub and strut names.
// The same strokes go into the browser solid and into the OpenSCAD file.
const P = {
  A: ['0,0 0,4 2,6 4,4 4,0', '0,2 4,2'],
  B: ['0,0 0,6 3,6 4,5 4,4 3,3 0,3', '3,3 4,2 4,1 3,0 0,0'],
  C: ['4,6 0,6 0,0 4,0'],
  D: ['0,0 0,6 2,6 4,4 4,2 2,0 0,0'],
  E: ['4,6 0,6 0,0 4,0', '0,3 3,3'],
  F: ['4,6 0,6 0,0', '0,3 3,3'],
  G: ['4,6 0,6 0,0 4,0 4,3 2,3'],
  H: ['0,0 0,6', '4,0 4,6', '0,3 4,3'],
  I: ['1,0 3,0', '2,0 2,6', '1,6 3,6'],
  J: ['4,6 4,1 3,0 1,0 0,1'],
  K: ['0,0 0,6', '4,6 0,3 4,0'],
  L: ['0,6 0,0 4,0'],
  M: ['0,0 0,6 2,3 4,6 4,0'],
  N: ['0,0 0,6 4,0 4,6'],
  O: ['0,0 0,6 4,6 4,0 0,0'],
  P: ['0,0 0,6 4,6 4,3 0,3'],
  Q: ['0,0 0,6 4,6 4,0 0,0', '2,2 4,0'],
  R: ['0,0 0,6 4,6 4,3 0,3', '2,3 4,0'],
  S: ['4,6 0,6 0,3 4,3 4,0 0,0'],
  T: ['0,6 4,6', '2,6 2,0'],
  U: ['0,6 0,0 4,0 4,6'],
  V: ['0,6 2,0 4,6'],
  W: ['0,6 1,0 2,3 3,0 4,6'],
  X: ['0,0 4,6', '0,6 4,0'],
  Y: ['0,6 2,3 4,6', '2,3 2,0'],
  Z: ['0,6 4,6 0,0 4,0'],
  0: ['0,0 0,6 4,6 4,0 0,0', '0,0 4,6'],
  1: ['1,5 2,6 2,0', '1,0 3,0'],
  2: ['0,5 1,6 3,6 4,5 4,4 0,0 4,0'],
  3: ['0,6 4,6 2,3 4,2 4,1 3,0 0,0'],
  4: ['3,0 3,6 0,2 4,2'],
  5: ['4,6 0,6 0,3 3,3 4,2 4,1 3,0 0,0'],
  6: ['4,6 1,6 0,5 0,0 4,0 4,3 0,3'],
  7: ['0,6 4,6 1,0'],
  8: ['0,0 0,6 4,6 4,0 0,0', '0,3 4,3'],
  9: ['4,3 0,3 0,6 4,6 4,1 3,0 0,0'],
};

export const FONT = {};
for (const [ch, lines] of Object.entries(P)) {
  const segs = [];
  for (const line of lines) {
    const pts = line.split(' ').map((s) => s.split(',').map(Number));
    for (let i = 0; i + 1 < pts.length; i++) segs.push([...pts[i], ...pts[i + 1]]);
  }
  FONT[ch] = segs;
}

// Stroke rectangles of a word, centred on the origin: { cx, cy, length, width, angle }.
export function strokes(word, height) {
  const u = height / 6;
  const w = Math.max(0.6, height * 0.13);
  const total = (word.length * 5.5 - 1.5) * u;
  const out = [];
  [...word].forEach((ch, i) => {
    const ox = -total / 2 + i * 5.5 * u;
    for (const [x1, y1, x2, y2] of FONT[ch] || []) {
      out.push({
        cx: ox + ((x1 + x2) / 2) * u,
        cy: ((y1 + y2) / 2 - 3) * u,
        length: Math.hypot(x2 - x1, y2 - y1) * u + w,
        width: w,
        angle: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI,
      });
    }
  });
  return { rects: out, textWidth: total + w };
}
