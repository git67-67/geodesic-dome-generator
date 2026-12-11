// STL, ZIP and CSV writers, plus saving that works both offline and inside a claude.ai artifact.
const enc = new TextEncoder();

// Binary STL set on z = 0 for printing. With `flip` the hub is turned outer face down.
export function stl(tri, name, flip) {
  const t = Float32Array.from(tri);
  let zmin = Infinity;
  for (let i = 0; i < t.length; i += 3) {
    if (flip) {
      t[i + 1] = -t[i + 1];
      t[i + 2] = -t[i + 2];
    }
    zmin = Math.min(zmin, t[i + 2]);
  }
  for (let i = 2; i < t.length; i += 3) t[i] -= zmin;
  const n = t.length / 9;
  const buf = new ArrayBuffer(84 + n * 50);
  new Uint8Array(buf).set(enc.encode(name.slice(0, 79)));
  const dv = new DataView(buf);
  dv.setUint32(80, n, true);
  let o = 84;
  for (let i = 0; i < n; i++) {
    const p = t.subarray(i * 9, i * 9 + 9);
    const ax = p[3] - p[0], ay = p[4] - p[1], az = p[5] - p[2];
    const bx = p[6] - p[0], by = p[7] - p[1], bz = p[8] - p[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    for (const v of [nx / l, ny / l, nz / l, ...p]) { dv.setFloat32(o, v, true); o += 4; }
    o += 2;
  }
  return new Uint8Array(buf);
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Uncompressed ZIP.
export function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  const header = (size, fields) => {
    const dv = new DataView(new ArrayBuffer(size));
    let o = 0;
    for (const [bytes, value] of fields) {
      if (bytes === 2) dv.setUint16(o, value, true);
      else dv.setUint32(o, value, true);
      o += bytes;
    }
    return new Uint8Array(dv.buffer);
  };
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const local = header(30, [[4, 0x04034b50], [2, 20], [2, 0x0800], [2, 0], [2, 0], [2, 0x21], [4, crc], [4, data.length], [4, data.length], [2, name.length], [2, 0]]);
    parts.push(local, name, data);
    central.push(header(46, [[4, 0x02014b50], [2, 20], [2, 20], [2, 0x0800], [2, 0], [2, 0], [2, 0x21], [4, crc], [4, data.length], [4, data.length], [2, name.length], [2, 0], [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), name);
    offset += local.length + name.length + data.length;
  }
  const size = central.reduce((s, p) => s + p.length, 0);
  const end = header(22, [[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

export const csv = (rows) => rows.map((r) => r.map((c) => {
  const s = String(c);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join(',')).join('\r\n') + '\r\n';

// Inside a claude.ai artifact only the host may save files, and only some extensions.
const hosted = !!window.claude?.use;
const host = hosted ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
const HOST_OK = /\.(zip|csv|txt|json|md|svg|png)$/i;

export async function save(filename, data, say) {
  try {
    if (hosted) {
      const downloads = await host;
      if (!downloads) {
        say('Saving files is not available in this view. Copy the code from the OpenSCAD tab, or use the downloaded HTML file.');
        return;
      }
      let name = filename, body = data;
      if (!HOST_OK.test(name)) {
        body = zip([{ name: filename, data }]);
        name = filename + '.zip';
      }
      await downloads.save({ filename: name, data: new Blob([body]) });
      say('Saved ' + name);
      return;
    }
    const url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    say('Saved ' + filename);
  } catch (err) {
    say(err?.code === 'declined' ? 'Save cancelled.' : 'Could not save the file: ' + (err?.message || err));
  }
}
