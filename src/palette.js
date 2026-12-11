// Colours for strut, face and hub kinds, shared by the 3D view and the PDF manual.
export const PALETTE = ['#2f7ed8', '#e8710a', '#14976f', '#c8478f', '#8466d6', '#a98208', '#d14b4b', '#2596b8', '#6f8f22', '#a5603a', '#5668c4', '#0b8378'];

function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h * 12) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return '#' + [f(0), f(8), f(4)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
export const typeColor = (i) => PALETTE[i] ?? hsl((i * 0.618034) % 1, 0.55, 0.5);
