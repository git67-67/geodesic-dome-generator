// A whole design as a short piece of text for links, like "d1~freq-4~rodD-18~underside-simple".
// Only settings that differ from BASE are written. BASE is the starting point of format "d1" and
// must never change, so that old links keep meaning the same thing. When the page's starting
// values change, leave this table alone.
export const BASE = Object.freeze({
  source: 'icosahedron', cls: '1', method: 'flat', orientation: 'vertex', freq: 3, cutHeight: 0.6, levelBase: false,
  sizeMode: 'diameter', diameter: 4000, longest: 1000, preset: '20', rodD: 20, depth: 40, clearance: 0.4, endGap: 0.5,
  wall: 3, web: 2, extra: 0, same: true, centerD: 0, centerDepth: 15, underside: 'smooth', blend: 14, slope: 45, fillet: 15,
  round: 2, point: 118, flat: 1, chamfer: 1, labels: true, fn: 64, stock: 3000, kerf: 3,
  screwD: 3, csD: 6, screwSide: 'out', screwFrom: 'end', screwPos: 0, pilot: 0,
  // added later; these values mean what links made before them always meant
  bedChamfer: 0, engrave: 0, labelSide: 'top', speed: 10, share: 40,
});

// smallest and largest value a link may set
const RANGE = {
  freq: [1, 12], cutHeight: [0, 1], diameter: [100, 1e6], longest: [20, 1e5], rodD: [2, 500], depth: [5, 2000],
  fn: [32, 96], stock: [50, 1e6], bedChamfer: [0, 10], engrave: [0, 3], speed: [1, 100], share: [5, 100],
};

const same = (a, b) => (typeof b === 'number' ? Math.abs(a - b) < 1e-9 : a === b);
const short = (x) => String(Math.round(x * 1e6) / 1e6);

export function encodeDesign(form) {
  const parts = ['d1'];
  for (const [key, base] of Object.entries(BASE)) {
    const value = form[key];
    if (value === undefined || same(value, base)) continue;
    parts.push(`${key}-${typeof base === 'boolean' ? (value ? 1 : 0) : typeof base === 'number' ? short(value) : value}`);
  }
  return parts.join('~');
}

// Accepts a whole link or just the code. `choices` lists the allowed words for each text setting.
// Returns the complete form, or null if this is not a design. Unknown or bad entries are skipped
// and counted in `skipped`.
export function decodeDesign(text, choices) {
  let code = String(text).trim();
  code = code.slice(code.indexOf('#') + 1);
  try { code = decodeURIComponent(code); } catch { return null; }
  const [version, ...parts] = code.split('~');
  if (version !== 'd1') return null;
  const form = { ...BASE };
  let skipped = 0;
  for (const part of parts) {
    const dash = part.indexOf('-');
    const key = part.slice(0, dash), word = part.slice(dash + 1);
    if (dash < 1 || !Object.hasOwn(BASE, key) || word === '') { skipped++; continue; }
    if (typeof BASE[key] === 'boolean') {
      if (word === '0' || word === '1') form[key] = word === '1';
      else skipped++;
    } else if (typeof BASE[key] === 'number') {
      const value = Number(word);
      const [lo, hi] = RANGE[key] || [0, 1e6];
      if (Number.isFinite(value) && value >= lo && value <= hi) form[key] = value;
      else skipped++;
    } else if (choices[key]?.includes(word)) form[key] = word;
    else skipped++;
  }
  return { form, skipped };
}
