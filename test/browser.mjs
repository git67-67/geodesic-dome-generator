// Drives the built page in a headless browser. Run `npm run build` first.
// Needs Playwright with Chromium (`npx playwright install chromium`).
// Screenshots go to $SHOTS (or a temporary folder, printed at the end).
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath, pathToFileURL } from 'url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = path.join(root, 'dist', 'dome-hub-workshop.html');
const url = pathToFileURL(html).href;
const shots = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'domehub-shots-'));
fs.mkdirSync(shots, { recursive: true });

let fails = 0, checks = 0;
const ok = (c, msg) => { checks++; if (!c) { fails++; console.log('FAIL', msg); } };

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [], requests = [];
async function open(width = 1440, height = 900, target = url) {
  const page = await browser.newPage({ viewport: { width, height }, acceptDownloads: true });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => { if (!/^(file|blob|data):/.test(r.url())) requests.push(r.url()); });
  await page.goto(target);
  await page.waitForSelector('body[data-solids]', { timeout: 30000 });
  await page.waitForTimeout(700);
  return page;
}
const page = await open();
// hubs are built in the background; every step waits until that is finished
const idle = (pg) => pg.waitForFunction(() => !document.body.dataset.busy, null, { timeout: 180000 });
const wait = async (ms = 900) => { await page.waitForTimeout(ms); await idle(page); };
const text = (sel) => page.innerText(sel);
const set = async (id, value) => { await page.fill('#' + id, String(value)); await wait(); };
const choose = async (id, value) => { await page.selectOption('#' + id, value); await wait(); };
const shot = (name, what = '#stage') => page.locator(what).screenshot({ path: path.join(shots, name + '.png') });
const download = async (selector) => {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 400000 }), page.click(selector)]);
  return { name: d.suggestedFilename(), data: fs.readFileSync(await d.path()) };
};

await page.screenshot({ path: path.join(shots, 'dome.png') });
ok((await text('#stats')).includes('Setback'), 'stats missing');

// ---------- hub view ----------
await page.click('#viewHub');
await wait(1500);
ok(/Screws [\d.]+ mm from the rod end \([\d.]+ mm from the node\)/.test(await text('#viewNote')), 'screw note: ' + (await text('#viewNote')));
await page.uncheck('#showRods');
await page.uncheck('#showDims');
await wait();
await shot('hub_top');
await page.check('#fromInside');
await wait();
await shot('hub_inside');

await choose('screwSide', 'in');
ok((await text('#viewNote')).includes('to rod'), 'inside screw note: ' + (await text('#viewNote')));
await shot('hub_inside_screws');
await page.uncheck('#fromInside');
await page.check('#section');
await wait();
await shot('section_screw_inside');
await choose('screwSide', 'out');
await shot('section_screw_outside');

await choose('screwFrom', 'node');
await set('screwPos', 45);
ok((await text('#viewNote')).includes('(45.0 mm from the node)'), 'position from node: ' + (await text('#viewNote')));
await set('screwPos', 5);
ok((await text('#warnings')).includes('moved'), 'no warning for an impossible screw position');
await choose('screwFrom', 'end');
await set('screwPos', 12);
ok((await text('#viewNote')).includes('Screws 12.0 mm from the rod end'), 'position from rod end: ' + (await text('#viewNote')));
await set('screwPos', 0);
await page.uncheck('#section');

await set('bedChamfer', 4);
await page.check('#fromInside');
await wait();
await shot('hub_inside_chamfer');
await set('bedChamfer', 0);
await page.uncheck('#fromInside');
await set('round', 0);
await set('point', 0);
await page.check('#section');
await wait();
await shot('section_flat_bore');
await page.uncheck('#section');
await set('round', 2);
await set('point', 118);

// ---------- tables and files ----------
await page.click('[data-tab="cuts"]');
await wait();
ok((await text('#panel')).includes('Screw from each end'), 'cut list has no screw column');
const csv = (await download('#dlCsv')).data.toString();
ok(csv.startsWith('rod,quantity,cut_length_mm') && csv.includes('screw_from_end_a_mm'), 'CSV header: ' + csv.split('\n')[0]);
const widths = new Set(csv.trim().split(/\r?\n/).map((l) => l.replace(/"[^"]*"/g, 'x').split(',').length));
ok(widths.size === 1, 'CSV rows differ in width');
await set('screwD', 0);
ok(!(await text('#panel')).includes('Screw from each end'), 'screw column shown with screws off');
await set('screwD', 3);

await choose('screwSide', 'in');
await page.click('[data-tab="scad"]');
await wait();
const scad = await text('#scadCode');
for (const line of ['underside = "simple";', 'bed_chamfer = 0;', 'smooth_overhang = 45;', 'smooth_blend = 14;', 'mouth_round = 2;', 'drill_point = 118;', 'countersink_d = 6;', 'screw_side = "in";', 'label_side = "top";', 'engrave_depth = 0;'])
  ok(scad.includes(line), 'OpenSCAD file misses ' + line);
ok(!scad.includes('left out of this listing') && scad.includes('module bed_cone') && !scad.includes('bed_round') && !scad.includes('linear_extrude'), 'the simple underside needs no mesh data and no layers');
await choose('screwSide', 'through');
await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
await choose('labelSide', 'bottom');
await set('engrave', 1.2);
await page.click('[data-tab="scad"]');
await wait();
const scad2 = await text('#scadCode');
ok(scad2.includes('screw_side = "through";') && scad2.includes('label_side = "bottom";') && scad2.includes('engrave_depth = 1.2;'), 'OpenSCAD file misses the new settings');
await page.click('#viewHub');
await wait(1500);
ok((await text('#viewNote')).includes('both sides (right through)'), 'note for through screws: ' + (await text('#viewNote')));
await set('engrave', 0);
await choose('labelSide', 'top');
await choose('screwSide', 'in');
await page.click('[data-tab="scad"]');
await wait();

// every STL in the ZIP must be closed and stand on the bed
const stlCheck = (buf) => {
  const n = buf.readUInt32LE(80);
  if (buf.length !== 84 + 50 * n) return 'bad length';
  const edges = new Map();
  let zmin = Infinity;
  for (let i = 0; i < n; i++) {
    const v = [0, 1, 2].map((k) => [0, 1, 2].map((c) => buf.readFloatLE(84 + 50 * i + 12 + 12 * k + 4 * c)));
    for (const p of v) zmin = Math.min(zmin, p[2]);
    const key = v.map((p) => p.map((x) => x.toFixed(4)).join());
    for (let k = 0; k < 3; k++) {
      const a = key[k], b = key[(k + 1) % 3];
      if (a === b) continue;
      const [e, d] = a < b ? [a + '|' + b, 1] : [b + '|' + a, -1];
      edges.set(e, (edges.get(e) || 0) + d);
    }
  }
  const open = [...edges.values()].filter((x) => x !== 0).length;
  return open ? `${open} open edges` : Math.abs(zmin) > 1e-3 ? 'not on the bed: ' + zmin : '';
};
const unzip = (buf) => {
  const files = new Map();
  for (let o = 0; buf.readUInt32LE(o) === 0x04034b50;) {
    const size = buf.readUInt32LE(o + 18), nameLength = buf.readUInt16LE(o + 26);
    const start = o + 30 + nameLength;
    files.set(buf.toString('utf8', o + 30, start), buf.subarray(start, start + size));
    o = start + size;
  }
  return files;
};
await choose('underside', 'smooth');
ok(await page.$eval('#labelSide option[value=bottom]', (o) => o.disabled), 'bottom marks should be unavailable with the smooth underside');
const files = unzip((await download('#topAll')).data);
const pdf = files.get('manual.pdf');
ok(pdf && pdf.subarray(0, 5).toString() === '%PDF-' && pdf.subarray(-6).toString().includes('%%EOF') && pdf.length > 50000, 'ZIP: manual.pdf missing or broken');
ok(files.get('README.txt')?.toString().includes('manual.pdf'), 'README does not mention the manual');
const zipScad = files.get('dome_hubs.scad')?.toString() || '';
ok(zipScad.includes('smooth_points = [') && !zipScad.includes('left out of this listing') && zipScad.length > 300000, 'ZIP: OpenSCAD file has no smooth mesh data');
ok(zipScad.includes('underside = "smooth";') && zipScad.includes('smooth_made_for = [') && !/NaN|undefined/.test(zipScad), 'ZIP: OpenSCAD file looks wrong');
ok(files.has('rod_drawings.svg') && files.get('rod_drawings.svg').toString().includes('class="hole"'), 'ZIP: rod drawings missing');
ok(files.get('README.txt')?.toString().includes('Design link:') && files.get('README.txt').toString().includes('smooth blend'), 'README: link or underside missing');
const stls = [...files.keys()].filter((f) => f.endsWith('.stl'));
ok(files.has('README.txt') && files.has('dome_hubs.scad') && files.has('cut_list.csv') && stls.length > 0, 'ZIP contents: ' + [...files.keys()]);
ok(files.get('README.txt')?.toString().includes('degree cone'), 'README says nothing about the drill point');
for (const f of stls) { const bad = stlCheck(files.get(f)); ok(!bad, `${f}: ${bad}`); }
console.log('STL files checked:', stls.length);

await page.click('[data-tab="help"]');
await wait();
ok((await text('#panel')).includes('Drill point and screws'), 'help text');
await page.click('#reset');
await wait();
await page.screenshot({ path: path.join(shots, 'full.png') });

// ---------- settings saved by an older version get the new defaults ----------
await page.evaluate(() => localStorage.setItem('dome-hub-workshop-v1', JSON.stringify({ rodD: 25, preset: 'custom', screwD: 4 })));
await page.goto(url);
await page.waitForSelector('body[data-solids="ready"]');
ok((await page.inputValue('#rodD')) === '25' && (await page.inputValue('#slope')) === '45' && (await page.inputValue('#csD')) === '6'
  && (await page.inputValue('#screwSide')) === 'out' && (await page.inputValue('#point')) === '118', 'old saved settings');
await page.evaluate(() => localStorage.setItem('dome-hub-workshop-v1', JSON.stringify({ flatBase: false })));
await page.goto(url);
await page.waitForSelector('body[data-solids="ready"]');
ok((await page.inputValue('#underside')) === 'none', 'an old "no flat face" setting should become underside none');
await page.click('#reset');
await wait();

// ---------- help icons ----------
ok((await page.locator('button.help').count()) >= 40, 'help icons missing');
await page.locator('#cls').scrollIntoViewIfNeeded();
await page.hover('label:has(#cls) button.help');
ok((await text('#helpTip')).includes('Class II (triacon)') && (await page.isVisible('#helpTip')), 'help text does not show on hover');
await page.mouse.move(5, 5);
await wait(200);
ok(!(await page.isVisible('#helpTip')), 'help text stays after the pointer leaves');
ok((await text('.licence')).includes('GNU Affero GPL v3'), 'licence line missing');

// ---------- underside styles ----------
await page.click('#viewHub');
await wait(1500);
const volumeOf = async () => {
  await page.waitForFunction(() => /about \d+ cm³/.test(document.querySelector('#viewNote')?.innerText || ''), null, { timeout: 60000 });
  return +(await text('#viewNote')).match(/about (\d+) cm³/)[1];
};
const simpleVolume = await volumeOf(); // the default: simple, flat, no chamfer
ok(await page.isVisible('#bedChamfer') && !(await page.isVisible('#slope')) && !(await page.isVisible('#blend')), 'only the chamfer input should show for the default underside');
ok((await text('#viewNote')).includes('Print on the flat inner face'), 'note for simple underside');
await shot('hub_simple_top');
await set('bedChamfer', 3);
const chamferVolume = await volumeOf();
ok(chamferVolume < simpleVolume, `a bed chamfer should use less material: ${chamferVolume} against ${simpleVolume}`);
await set('bedChamfer', 6);
const bigVolume = await volumeOf();
ok(bigVolume < chamferVolume, `a bigger chamfer should use less material: ${bigVolume} against ${chamferVolume}`);
await set('bedChamfer', 0);
await choose('underside', 'smooth');
const smoothVolume = await volumeOf();
ok(await page.isVisible('#blend') && await page.isVisible('#slope') && !(await page.isVisible('#bedChamfer')), 'blend and overhang inputs should show for the smooth underside');
await choose('underside', 'none');
const noneVolume = await volumeOf();
ok((await text('#viewNote')).includes('print with supports'), 'note for no underside: ' + (await text('#viewNote')));
ok(noneVolume < simpleVolume && noneVolume < smoothVolume, `volumes: none ${noneVolume}, simple ${simpleVolume}, smooth ${smoothVolume}`);
await choose('underside', 'smooth');
await set('blend', 0);
const thinVolume = await volumeOf();
ok(thinVolume < smoothVolume, `a blend of 0 should use less material: ${thinVolume} against ${smoothVolume}`);
await set('blend', 6);
const midVolume = await volumeOf();
ok(midVolume > thinVolume && midVolume <= smoothVolume, `a blend of 6 should lie between: ${thinVolume} < ${midVolume} <= ${smoothVolume}`);
await set('blend', 14);
await choose('underside', 'simple');
await page.click('#viewDome');
await wait(500);

// ---------- design link ----------
const code = await page.inputValue('#linkOut');
ok(/#d1~underside-simple$/.test(code), 'link for the starting design: ' + code);
await set('rodD', 25);
await set('freq', 4);
const link = await page.inputValue('#linkOut');
ok(/#d1~.*freq-4/.test(link) && link.includes('underside-simple') && link.includes('rodD-25'), 'link misses settings: ' + link);
ok((await page.evaluate(() => location.hash)).includes('underside-simple'), 'address bar does not follow the design');
const here = await page.evaluate(() => location.href.split('#')[0]);
const other = await open(1300, 800, link);
ok((await other.inputValue('#freq')) === '4' && (await other.inputValue('#underside')) === 'simple' && (await other.inputValue('#rodD')) === '25', 'opening a link does not restore the design');
ok((await other.inputValue('#linkOut')) === link, 'the restored design writes a different link');
await other.close();
// pasting a link into the box
await page.click('#reset');
await wait();
await page.fill('#linkIn', link + '~nonsense-9');
await page.click('#loadLink');
await wait();
ok((await page.inputValue('#freq')) === '4' && (await page.inputValue('#underside')) === 'simple', 'pasted link not loaded');
await page.fill('#linkIn', 'hello');
await page.click('#loadLink');
ok((await text('#toast')).includes('not a design link'), 'a bad link should say so');
await page.click('#reset');
await wait();

// ---------- rod drawings ----------
await page.click('[data-tab="cuts"]');
ok((await page.locator('#panel svg.rodsheet circle.hole').count()) >= 2, 'no screw holes drawn on the rod drawings');
const sheet = (await download('#dlDrawings'));
ok(sheet.name === 'rod_drawings.svg' && sheet.data.toString().includes('Rod drawings, lengths in mm'), 'drawings download');
await shot('rod_drawings', '#panel');

// ---------- hub weights and the PDF manual ----------
await page.click('[data-tab="hubs"]');
await wait();
const estimateText = async () => (await page.textContent('#estimate')).replace(/\s+/g, ' ');
await page.waitForFunction(() => document.querySelector('#estimate')?.innerText.includes('of printing'), null, { timeout: 300000 });
let est = await estimateText();
ok(/Rods \d+ pieces, [\d.]+ m in all, [\d.]+ dm³/.test(est) && /kg in wood/.test(est) && /kg in solid fibreglass/.test(est), 'rod estimate missing: ' + est);
ok(/Hubs \d+ pieces · about [\d.]+ kg of PLA or PETG and about [\d.]+ (h|min|d)/.test(est), 'hub estimate missing: ' + est);
const hoursOf = (t) => { const m = t.match(/about ([\d.]+) (min|h|d)(?: (\d+) h)? of printing/); return m ? (m[2] === 'min' ? +m[1] / 60 : m[2] === 'h' ? +m[1] : +m[1] * 24 + +(m[3] || 0)) : NaN; };
const kgOf = (t) => +t.match(/about ([\d.]+) kg of PLA/)[1];
const hours10 = hoursOf(est), kg40 = kgOf(est);
await set('speed', 20);
est = await estimateText();
ok(hoursOf(est) < hours10 * 0.6, `a faster print speed should shorten the time: ${hours10} h then ${hoursOf(est)} h`);
await set('share', 80);
est = await estimateText();
ok(kgOf(est) > kg40 * 1.6, `a bigger plastic share should weigh more: ${kg40} kg then ${kgOf(est)} kg`);
await set('speed', 10);
await set('share', 40);
ok(!(await text('#panel')).includes('Calculate weights'), 'the old weight table should be gone');
const manual = await download('#dlManual');
const pages = (manual.data.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
ok(manual.name === 'dome_manual.pdf' && manual.data.subarray(0, 5).toString() === '%PDF-' && pages === 19, `manual: ${manual.name}, ${pages} pages`);
fs.writeFileSync(path.join(shots, 'dome_manual.pdf'), manual.data);
await page.click('[data-tab="selection"]');

// ---------- every source and class, low and high frequency ----------
for (const source of await page.$$eval('#source option', (o) => o.map((x) => x.value))) {
  await page.selectOption('#source', source);
  for (const cls of ['1', '2']) {
    await page.selectOption('#cls', cls);
    for (const freq of [1, 2, 12]) {
      await page.$eval('#freq', (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, freq);
      await wait(300);
    }
  }
}
await page.click('#reset');
await wait();
await page.click('#viewDome');
await page.check('#realHubs');
await set('diameter', 1500);
await page.click('#closeUp');
await wait(3000);
await shot('real_hubs');
await page.click('#closeUp');
await page.click('#reset');

// ---------- phone width ----------
const phone = await open(390, 844);
ok((await phone.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'page scrolls sideways on a phone');
await phone.screenshot({ path: path.join(shots, 'phone.png'), fullPage: true });
ok(requests.length === 0, 'network requests: ' + requests.slice(0, 3));
ok(errors.length === 0, 'errors: ' + errors.slice(0, 5));

// ---------- a view that forbids WebAssembly still gives the OpenSCAD file ----------
const strict = path.join(shots, 'no-wasm.html');
fs.writeFileSync(strict, fs.readFileSync(html, 'utf8').replace('<meta charset="utf-8">',
  '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'">'));
errors.length = 0;
const blocked = await open(1200, 800, pathToFileURL(strict).href);
await blocked.click('#viewHub');
await blocked.waitForTimeout(300);
ok((await blocked.innerText('#viewNote')).includes('cannot run'), 'no message when WebAssembly is blocked');
await blocked.click('[data-tab="scad"]');
ok((await blocked.innerText('#scadCode')).length > 5000, 'OpenSCAD file missing when WebAssembly is blocked');
{
  await blocked.click('[data-tab="scad"]');
  const [d] = await Promise.all([blocked.waitForEvent('download', { timeout: 30000 }), blocked.click('#dlScad')]);
  const body = fs.readFileSync(await d.path(), 'utf8');
  ok(body.includes('underside = "simple";') && !body.includes('smooth_points = [\n'), 'without WebAssembly the file should use the simple underside');
}
fs.rmSync(strict);

await browser.close();
console.log(`${checks - fails}/${checks} browser checks passed. Screenshots: ${shots}`);
process.exit(fails ? 1 : 0);
