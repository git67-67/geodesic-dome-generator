// A small PDF writer: pages of text, lines, polygons and circles in millimetres (origin top left,
// y pointing down). Only the standard Helvetica fonts are used, so nothing is embedded.
// Glyph widths (1/1000 em) for codes 32..255 in WinAnsi, from the standard Adobe font metrics.
export const WIDTHS = {
  regular: [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],
  bold: [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556],
};
const PT = 72 / 25.4;
const num = (x) => (Math.round(x * 1000) / 1000).toString();

// characters outside Latin-1 that WinAnsi has at another code, and plain stand-ins for the rest
const WIN = { '\u20ac': 0x80, '\u2026': 0x85, '\u2018': 0x91, '\u2019': 0x92, '\u201c': 0x93, '\u201d': 0x94, '\u2022': 0x95, '\u2013': 0x96, '\u2014': 0x97 };
const PLAIN = { '\u2248': '~', '\u2264': '<=', '\u2265': '>=', '\u2192': '->', '\u2212': '-', '\u2243': '~', '\u03b8': 'theta', '\u2300': 'dia.', '\u2194': '<->' };
function encode(s) {
  let out = '';
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (c >= 32 && c < 127) out += ch;
    else if (WIN[ch] !== undefined) out += String.fromCharCode(WIN[ch]);
    else if (PLAIN[ch] !== undefined) out += PLAIN[ch];
    else if (c >= 160 && c <= 255) out += ch;
    else out += '?';
  }
  return out;
}
const escape = (s) => s.replace(/[\\()]/g, (c) => '\\' + c);

// superscript digits are drawn small and raised, since some viewers lack those glyphs
const SUP = { '\u00b2': '2', '\u00b3': '3', '\u00b9': '1' };
const SUP_SCALE = 0.62;
function rgb(color) {
  if (Array.isArray(color)) return color;
  const m = /^#?([0-9a-f]{6})$/i.exec(color);
  const n = m ? parseInt(m[1], 16) : 0;
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const col = (c) => rgb(c).map((x) => num(x)).join(' ');

export class Page {
  constructor(pdf, w, h) {
    this.pdf = pdf; this.w = w; this.h = h; this.ops = [];
  }
  // width of a string in mm
  width(s, size = 10, bold = false) {
    const table = bold ? WIDTHS.bold : WIDTHS.regular;
    let sum = 0;
    for (const ch of String(s)) {
      const sup = SUP[ch] !== undefined;
      sum += (table[encode(sup ? SUP[ch] : ch).charCodeAt(0) - 32] ?? 556) * (sup ? SUP_SCALE : 1);
    }
    return (sum / 1000) * size * (25.4 / 72);
  }
  // y is the baseline. align: left | center | right. size in points.
  text(x, y, s, { size = 10, bold = false, align = 'left', color = '#000000', mono = false } = {}) {
    const w = mono ? String(s).length * 0.6 * size * (25.4 / 72) : this.width(s, size, bold);
    const x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    const font = mono ? 'F3' : bold ? 'F2' : 'F1';
    // runs of ordinary text and of raised digits
    let body = '';
    for (const part of String(s).split(/([\u00b2\u00b3\u00b9])/)) {
      if (!part) continue;
      if (SUP[part] !== undefined) body += `/${font} ${num(size * SUP_SCALE)} Tf ${num(size * 0.38)} Ts (${SUP[part]}) Tj 0 Ts `;
      else body += `/${font} ${num(size)} Tf (${escape(encode(part))}) Tj `;
    }
    this.ops.push(`BT ${col(color)} rg ${num(x0 * PT)} ${num((this.h - y) * PT)} Td ${body}ET`);
  }
  // wraps to a width; returns the y after the last line
  paragraph(x, y, width, s, opts = {}) {
    const size = opts.size ?? 10, lead = opts.lead ?? size * 0.4;
    let line = '';
    for (const word of String(s).split(/\s+/)) {
      const test = line ? line + ' ' + word : word;
      if (line && this.width(test, size, opts.bold) > width) {
        this.text(x, y, line, opts);
        y += lead; line = word;
      } else line = test;
    }
    if (line) { this.text(x, y, line, opts); y += lead; }
    return y;
  }
  _stroke({ w = 0.25, color = '#000000', dash = null, cap = 'butt', join = 'miter' } = {}) {
    const c = { butt: 0, round: 1, square: 2 }[cap], j = { miter: 0, round: 1, bevel: 2 }[join];
    return `${num(w * PT)} w ${col(color)} RG ${c} J ${j} j ${dash ? `[${dash.map((d) => num(d * PT)).join(' ')}] 0 d` : '[] 0 d'}`;
  }
  line(x1, y1, x2, y2, o = {}) { this.path([[x1, y1], [x2, y2]], { ...o, close: false, fill: null }); }
  // points [[x, y], ...]; fill and stroke colours optional; alpha 0..1 for the fill
  path(points, { fill = null, stroke = true, close = true, alpha = null, ...style } = {}) {
    if (points.length < 2) return;
    let d = points.map(([x, y], i) => `${num(x * PT)} ${num((this.h - y) * PT)} ${i ? 'l' : 'm'}`).join(' ');
    if (close) d += ' h';
    const paint = fill && stroke ? (close ? 'B' : 'S') : fill ? (close ? 'f' : 'S') : 'S';
    const gs = alpha !== null && fill ? `/${this.pdf._alpha(alpha)} gs ` : '';
    this.ops.push(`q ${gs}${fill ? col(fill) + ' rg ' : ''}${this._stroke(style)} ${d} ${fill || stroke ? paint : 'n'} Q`);
  }
  // several closed rings painted as one shape with holes (even-odd rule)
  rings(rings, { fill = null, stroke = true, alpha = null, ...style } = {}) {
    let d = '';
    for (const pts of rings) {
      if (pts.length < 3) continue;
      d += pts.map(([x, y], i) => `${num(x * PT)} ${num((this.h - y) * PT)} ${i ? 'l' : 'm'}`).join(' ') + ' h ';
    }
    if (!d) return;
    const paint = fill && stroke ? 'B*' : fill ? 'f*' : 'S';
    const gs = alpha !== null && fill ? `/${this.pdf._alpha(alpha)} gs ` : '';
    this.ops.push(`q ${gs}${fill ? col(fill) + ' rg ' : ''}${this._stroke(style)} ${d}${paint} Q`);
  }
  rect(x, y, w, h, o = {}) { this.path([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], o); }
  circle(cx, cy, r, o = {}) {
    const k = 0.5522847498 * r;
    const P = (x, y) => `${num((cx + x) * PT)} ${num((this.h - (cy + y)) * PT)}`;
    const d = `${P(r, 0)} m ${P(r, k)} ${P(k, r)} ${P(0, r)} c ${P(-k, r)} ${P(-r, k)} ${P(-r, 0)} c ${P(-r, -k)} ${P(-k, -r)} ${P(0, -r)} c ${P(k, -r)} ${P(r, -k)} ${P(r, 0)} c h`;
    const { fill = null, stroke = true, alpha = null, ...style } = o;
    const paint = fill && stroke ? 'B' : fill ? 'f' : 'S';
    const gs = alpha !== null && fill ? `/${this.pdf._alpha(alpha)} gs ` : '';
    this.ops.push(`q ${gs}${fill ? col(fill) + ' rg ' : ''}${this._stroke(style)} ${d} ${paint} Q`);
  }
  // arc as a polyline; angles in degrees, anticlockwise on the page (mathematical, y up)
  arc(cx, cy, r, a0, a1, o = {}) {
    const n = Math.max(4, Math.ceil(Math.abs(a1 - a0) / 5));
    const pts = Array.from({ length: n + 1 }, (_, i) => {
      const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
      return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
    });
    this.path(pts, { ...o, close: false, fill: null });
  }
}

export class Pdf {
  constructor(info = {}) { this.pages = []; this.info = info; this.alphas = []; }
  addPage(w = 210, h = 297) { const p = new Page(this, w, h); this.pages.push(p); return p; }
  _alpha(a) {
    let i = this.alphas.indexOf(a);
    if (i < 0) i = this.alphas.push(a) - 1;
    return 'A' + i;
  }
  // the file as bytes
  save() {
    const objs = []; // object bodies; object n is objs[n - 1]
    const add = (body) => objs.push(body);
    add('<< /Type /Catalog /Pages 2 0 R >>');
    add(''); // pages, filled in below
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
    const gsFirst = objs.length + 1;
    this.alphas.forEach((a) => add(`<< /Type /ExtGState /ca ${num(a)} /CA 1 >>`));
    const gs = this.alphas.map((_, i) => `/A${i} ${gsFirst + i} 0 R`).join(' ');
    const kids = [];
    for (const p of this.pages) {
      const content = p.ops.join('\n');
      add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      const cid = objs.length;
      add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.w * PT)} ${num(p.h * PT)}] /Contents ${cid} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> /ExtGState << ${gs} >> >> >>`);
      kids.push(objs.length + ' 0 R');
    }
    objs[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`;
    const infoText = Object.entries(this.info).map(([k, v]) => `/${k} (${escape(encode(v))})`).join(' ');
    if (infoText) add(`<< ${infoText} >>`);
    let out = '%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n';
    const offsets = [];
    objs.forEach((body, i) => {
      offsets.push(out.length);
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
    out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R${infoText ? ` /Info ${objs.length} 0 R` : ''} >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
    return bytes;
  }
}
