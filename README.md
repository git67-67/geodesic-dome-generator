# Dome Hub Workshop

A geodesic dome and sphere calculator that runs in the browser, with 3D-printable hubs
for round rod.

**Use it:** download [`dist/dome-hub-workshop.html`](dist/dome-hub-workshop.html) and open it
in a browser. It is one file, works offline and sends nothing anywhere.

The live GitHub Pages version is available at
<https://git67-67.github.io/geodesic-dome-generator/>.

![The dome view](docs/dome.png)

## What it does

- **Domes and spheres** from 7 source polyhedra (icosahedron, octahedron, tetrahedron, cube,
  dodecahedron, cuboctahedron, icosidodecahedron), Class I and II, dome cut at your choice of height.
- **Numbers**: strut lengths, face angles, hub angles, rod cut list, stock-bar plan.
- **Hubs** for any rod diameter and insert depth, shown in 3D and exported as STL.
- **OpenSCAD file** with the same hubs, with the rod and hub settings as editable parameters.
- **Rod drawings**: every rod with its cut length and the dimensioned positions of its screw
  holes, as an SVG you can print.
- **PDF manual**: one page for every rod type (dimensions, count, where it is used), one for every
  triangle type (sides, corner angles, dihedral angles) and two for every hub type: its angles, and
  a plan at 1:1 scale to lay the printed hub on and check it. See below.
- **Rough estimate** at the top of the page: total rod length, volume and weight (wood or fibreglass),
  and the plastic and print time for all hubs (about 10 mm³/s, 40 % of the solid volume as plastic; both adjustable).
- **Design link**: the page address holds every setting, so a link (or the text after the `#`)
  brings back the whole design. Copy it, bookmark it or send it to someone.

![A hub](docs/hub.png)

## Hub features

| Feature | What you can set |
|---|---|
| Rod socket | diameter, insert depth, clearance, wall |
| Underside | **flat (simple)**, the default: a flat inner face with straight sides. **Smooth blend**: like a hub dipped in thick liquid and set on the bed, soft curves, no steps (a mesh, see below). **None**: needs supports |
| Bed chamfer | flat underside only, optional: a plain 45° bevel round the bottom edge, so less of the hub touches the bed. One size in mm, 0 = off |
| Smooth blend | blend size (how far it spreads between the tubes), largest overhang (45° prints without support) |
| Fillets | radius between neighbouring tubes |
| Mouth | rounded outer edge, chamfer inside |
| Bore end | drill-point cone (for cleaning with a drill bit) or flat |
| Screws | diameter, countersink, from outside, from inside (flat face) or right through, position from rod end or node, pilot hole in the rod |
| Inside hole | optional, blind or through |
| Names | hub and strut names engraved on top, on the flat inner face (readable from inside the dome) or both, with a depth setting (0 = automatic) |

![Underside of a hub](docs/hub-underside.png)
![A hub cut open: screws from inside and drill-point ends](docs/hub-section.png)

## PDF manual

**Save manual (PDF)** (also inside the ZIP) makes a printable manual for the dome you designed:

- a cover with the main numbers and the rough estimate, and a contents page with the design link,
- one page for every **rod type**: cut length, number of rods, insert zones, screw holes, and a
  picture of the dome with that rod marked,
- one page for every **triangle type**: the three sides, the three corner angles, the dihedral
  angles to its neighbours, area and a picture of where it sits,
- two pages for every **hub type**: the sockets with their angles to the node axis and to each
  other, volume and rough weight and print time, and a **plan at 1:1 scale**: the hub as seen from the print bed, with the
  rod directions, the angles between them and a 50 mm scale bar. Print that page at 100 % (no
  "fit to page"), lay the printed hub on it and check that the rods point where the lines run. Large
  hubs get an A3 page.

## OpenSCAD and the smooth underside

The flat and none undersides, including the 45° bed chamfer, bottom names and through screws,
are written as OpenSCAD code, so every size can be changed in the file. The chamfer is one hull per tube
and one cone per fillet: no layers, no offsets, no mesh work, so OpenSCAD renders a hub in 5 to 15 seconds. The smooth underside is a freely shaped surface that OpenSCAD cannot make from solids, so
the web tool meshes it and puts the points in the `.scad` file. That file is made for the sizes on the
page: change a size there and save again (OpenSCAD stops with a message if you change one in the
file). Rendering takes about half a minute per hub in OpenSCAD 2021. Newer versions with the Manifold
backend are much faster. The STL files are always exact; use them if OpenSCAD gives trouble.

## How the rod lengths work

The **node** is where the centre lines of the struts meet. The **setback** is the distance
from the node to the end of a rod.

```
rod cut length = node to node − setback A − setback B − 2 × end play
```

The setback is the smallest value at which no two sockets come closer than the minimum
wall between them. The cut list also shows where the screw hole goes on each rod end.

## Printing

Hubs export flat face down. With the flat or smooth underside they need no supports for
sockets that dip up to 45°. The optional bed chamfer makes the footprint on the bed smaller (about 12 %
less at 3 mm) and takes the sharp corner off the first layer. The smooth underside has no hard edges at all.
The estimate is very rough: it takes 40 % of the solid volume as plastic (walls, top and bottom, and infill),
1.25 g/cm³ for PLA and PETG, and 10 mm³/s. Your slicer gives the real figures. Rods are counted as solid:
wood 0.6, fibreglass 1.9 g/cm³.
Use several perimeters. **Print one hub and test the fit before
you print the set**, and change the clearance if the rod is too tight or too loose.

## Safety

This tool calculates geometry only. It says nothing about strength, wind or snow load.
Have any structure that people will use checked by someone qualified.

## Build and test

Needs Node.js 20 or newer.

```
npm install
npm run build          # writes dist/dome-hub-workshop.html
npm test               # geometry and hub solids, takes several minutes
npm run test:scad      # compares with OpenSCAD (skipped if not installed)
npm run test:manual    # builds a PDF manual (manual-test.pdf) and checks it
npx playwright install chromium
npm run test:browser   # drives the page in a headless browser
```

## Layout

| File | Contents |
|---|---|
| `src/geometry.js` | polyhedra, subdivision, cuts, strut and hub types |
| `src/design.js` | hub settings, setback, screw positions, cut list, warnings |
| `src/blend.js` | flat underside, bed chamfer and fillet shapes |
| `src/estimate.js` | the rough filament, time and rod estimates |
| `src/smooth.js` | the smooth underside (a distance field meshed with Manifold) |
| `src/hubsolid.js` | the hub solid (Manifold) |
| `src/scad.js` | the OpenSCAD export |
| `src/share.js` | design links |
| `src/drawing.js` | dimensioned rod drawings |
| `src/manual.js`, `src/pdf.js` | the PDF manual and the small PDF writer behind it |
| `src/view.js` | 3D views (three.js) |
| `src/app.js`, `src/page.html` | user interface |
| `src/export.js` | STL, ZIP and CSV writers |
| `src/font.js` | stroke letters for the engraving |

`src/hubsolid.js` and `src/blend.js` describe the same solid as `src/scad.js`.
Change them together and run `npm run test:scad`. The format of design links (`d1`) must never
change; if the settings change, add a new format and keep reading the old one.

## Licence

GNU Affero General Public License, version 3 or later, see [LICENSE](LICENSE). Copyright (C) 2026 Mira Sonnet.
You may use, change and share it. If you give a changed version to others, or let them use it as an online
service, you must give them its source code under the same licence. Libraries used (MIT, Apache-2.0, Boost):
see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

If you put the page online, build it with `SOURCE_URL=https://your.address/repo npm run build` to show a
"Source code" link in the page, as the licence asks for pages offered as a service.
