// Bundles the page, its code and the WebAssembly kernel into one HTML file.
import { build } from 'esbuild';
import fs from 'fs';

const out = await build({
  entryPoints: ['src/app.js'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  minify: true,
  write: false,
  loader: { '.wasm': 'base64' },
  external: ['node:module'],
  define: { 'import.meta.url': '"about:blank"' },
  legalComments: 'eof',
});
const js = out.outputFiles[0].text;
const page = fs.readFileSync('src/page.html', 'utf8');
// the libraries' licences travel with the single file
const licence = (name) => fs.readFileSync(`node_modules/${name}/LICENSE`, 'utf8').trim();
const notices = `<!--
Dome Hub Workshop, Copyright (C) 2026 Mira Sonnet. GNU Affero General Public License, version 3 or later.
This file contains three.js (MIT) and Manifold (Apache-2.0).

three.js
${licence('three')}

Manifold
${licence('manifold-3d')}
-->`;
// ARTIFACT_URL: set it when the page will live somewhere that cannot read its own address,
// so that design links point there. Without it, links use the page's own address.
const shareBase = /^https:\/\/[\w./-]+$/.test(process.env.ARTIFACT_URL || '') ? process.env.ARTIFACT_URL : '';
// SOURCE_URL: where the source code can be found (shown in the page, as the AGPL asks for pages offered as a service)
const source = /^https:\/\/[\w./~-]+$/.test(process.env.SOURCE_URL || '') ? ` <a href="${process.env.SOURCE_URL}" target="_blank" rel="noopener">Source code</a>.` : '';
const wrap = (base) => `${page.replace('<!--SOURCE-->', source)}\n${notices}\n<script>${js.replaceAll('__SHARE_BASE__', () => base)}</script>\n`;
const body = wrap('');
// dist/: the stand-alone page that works offline. build/: the same page without the document
// skeleton, for hosts that add their own.
fs.mkdirSync('build', { recursive: true });
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('build/artifact.html', wrap(shareBase));
const cut = body.indexOf('<div class="app">');
fs.writeFileSync('dist/dome-hub-workshop.html',
  `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<style>[hidden]{display:none!important}</style>\n${body.slice(0, cut)}</head>\n<body>\n${body.slice(cut)}</body>\n</html>\n`);
// GitHub Pages serves index.html directly.
fs.writeFileSync('index.html', fs.readFileSync('dist/dome-hub-workshop.html', 'utf8'));
console.log('built dist/dome-hub-workshop.html', (body.length / 1e6).toFixed(2), 'MB');
