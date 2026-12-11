// Dimensioned rod drawings: cut length and where to drill the screw holes. Lengths in mm.
// The drawings are not to scale: the holes sit close to the ends of long rods.

const f1 = (x) => x.toFixed(1);
const text = (x, y, words, cls = '') => `<text x="${x}" y="${y}"${cls ? ` class="${cls}"` : ''}>${words}</text>`;
const line = (x1, y1, x2, y2, cls) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${cls}"/>`;
// a dimension: extension lines from `from`, arrow heads, and the number above
function dim(x1, x2, y, from, words, cls = '') {
  const head = (x, way) => `<path class="head" d="M${x} ${y}l${way * 8} -3v6z"/>`;
  return `<g class="dim ${cls}">${line(x1, from, x1, y + (y > from ? 4 : -4), 'ext')}${line(x2, from, x2, y + (y > from ? 4 : -4), 'ext')}` +
    `${line(x1, y, x2, y, 'bar')}${head(x1, 1)}${head(x2, -1)}${text((x1 + x2) / 2, y - 5, words)}</g>`;
}

export const pilotSize = (hp) => (hp.pilot > 0 ? hp.pilot : Math.max(1, Math.round(hp.screwD * 1.4) / 2));

const ROW = 150;

const hubList = (names) => (names.length > 4 ? `${names.slice(0, 4).join(', ')}…` : names.join(', '));

// One rod.
function rodRow(row, hp, y) {
  const left = 40, right = 720, top = y + 58, bottom = y + 86, mid = (top + bottom) / 2;
  const holes = row.screws ? [left + 120, right - 120] : [];
  const out = [
    text(left, y + 18, `Rod ${row.id} · ${row.qty} piece${row.qty > 1 ? 's' : ''} · Ø${hp.rodD}`, 'title'),
    // the rod, broken in the middle
    `<path class="rod" d="M${left} ${top}H368l-6 ${bottom - top}H${left}Z M378 ${top}H${right}V${bottom}H372Z"/>`,
    line(left - 10, mid, right + 10, mid, 'centre'),
    dim(left, right, y + 42, top, `cut length ${f1(row.cut)}`, 'key'),
    ...(row.screws && row.screws[1] - row.screws[0] >= 0.05
      ? [text(left + 6, bottom + 14, `this end into ${hubList(row.endHubs[0])}`, 'end'), text(right - 6, bottom + 14, `this end into ${hubList(row.endHubs[1])}`, 'end last')]
      : [text(380, y + 18, `between ${hubList(row.ends)}`, 'end')]),
  ];
  if (holes.length) {
    for (const x of holes)
      out.push(`<circle class="hole" cx="${x}" cy="${mid}" r="5"/>`, line(x, mid - 10, x, mid + 10, 'centre'));
    const [a, b] = row.screws;
    const dimY = y + 124;
    out.push(
      dim(left, holes[0], dimY, bottom, f1(a), 'key'),
      dim(holes[0], holes[1], dimY, mid + 10, `between holes ${f1(row.cut - a - b)}`),
      dim(holes[1], right, dimY, bottom, f1(b), 'key'),
    );
  }
  return out.join('');
}

// All rods of the cut list as one SVG. With `paper` it carries its own black-on-white styles.
export function rodDrawings(list, hp, { paper = false } = {}) {
  const head = paper ? 66 : 0;
  const rows = list.map((r, i) => rodRow(r, hp, head + i * ROW));
  const height = head + list.length * ROW;
  const note = hp.screwD
    ? `Screw holes: Ø${pilotSize(hp)} pilot for a ${hp.screwD} mm screw. Drill both holes of a rod from the same side, in line; that side faces ${hp.screwThrough ? 'either way' : hp.screwIn ? 'into' : 'out of'} the dome.`
    : 'No screw holes.';
  const style = paper
    ? `<style>text{font:12px sans-serif;fill:#000;text-anchor:middle}.title{font-weight:bold;font-size:14px;text-anchor:start}.end{text-anchor:start;fill:#444}.last{text-anchor:end}.note{text-anchor:start}.rod{fill:#eee;stroke:#000;stroke-width:1.2}.centre{stroke:#000;stroke-width:.6;stroke-dasharray:9 3 2 3}.hole{fill:#fff;stroke:#000;stroke-width:1.2}.ext,.bar{stroke:#000;stroke-width:.6}.head{fill:#000}.key text{font-weight:bold}</style><rect width="760" height="${height}" fill="#fff"/>` +
      text(40, 24, 'Rod drawings, lengths in mm (not to scale)', 'title') + text(40, 46, note, 'note')
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="rodsheet" viewBox="0 0 760 ${height}"${paper ? ` width="190mm" height="${((height * 190) / 760).toFixed(1)}mm"` : ''} role="img" aria-label="Rod drawings with screw hole positions">${style}${rows.join('')}</svg>`;
}

export const rodNote = (hp) => (hp.screwD
  ? `Mark each hole from the rod end it belongs to. Drill both holes of a rod from the same side, in line: that side faces ${hp.screwThrough ? 'either way' : hp.screwIn ? 'into' : 'out of'} the dome. Pilot hole Ø${pilotSize(hp)} mm for a ${hp.screwD} mm screw.`
  : 'Screws are off, so the rods only need cutting.');
