// Very rough numbers for the page and the manual: how much plastic the hubs take, how long they take to
// print, and what the rods weigh. Typical values only; the slicer and the scales give the real figures.
export const DENSITY = { plastic: 1.25, wood: 0.6, fibreglass: 1.9 }; // g/cm³: PLA and PETG are about the same; dry wood dowel; solid fibreglass rod
export const ESTIMATE = { speed: 10, share: 40 }; // mm³ of plastic per second; per cent of the solid volume that is plastic (walls and infill)

// kinds: [{ count, volume }] with the solid volume of one hub in mm³
export function hubEstimate(kinds, { speed = ESTIMATE.speed, share = ESTIMATE.share } = {}) {
  const pieces = kinds.reduce((a, k) => a + k.count, 0);
  const solid = kinds.reduce((a, k) => a + k.count * k.volume, 0) / 1000; // cm³ as a solid
  const plastic = (solid * share) / 100; // cm³ really printed
  return { pieces, solid, plastic, kg: (plastic * DENSITY.plastic) / 1000, solidKg: (solid * DENSITY.plastic) / 1000, hours: (plastic * 1000) / Math.max(0.1, speed) / 3600 };
}
export const hubGrams = (volume) => (volume / 1000) * DENSITY.plastic; // one hub printed solid, mm³ to g

// rows: [{ cut, qty }] cut lengths in mm; solid round rod of diameter rodD
export function rodEstimate(rows, rodD) {
  const pieces = rows.reduce((a, r) => a + r.qty, 0);
  const length = rows.reduce((a, r) => a + r.qty * r.cut, 0); // mm
  const volume = (Math.PI * (rodD / 2) ** 2 * length) / 1000; // cm³
  return { pieces, metres: length / 1000, volume, wood: (volume * DENSITY.wood) / 1000, fibreglass: (volume * DENSITY.fibreglass) / 1000 };
}

export function duration(hours) {
  if (!(hours > 0)) return '0 h';
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 10) return `${hours.toFixed(1)} h`;
  if (hours < 48) return `${Math.round(hours)} h`;
  const days = Math.floor(hours / 24);
  return `${days} d ${Math.round(hours - days * 24)} h`;
}
export const kgText = (kg) => (kg < 10 ? kg.toFixed(1) : Math.round(kg).toString()) + ' kg';
