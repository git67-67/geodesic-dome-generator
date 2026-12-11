// Short explanations for the settings. Each one gets a small "?" next to its label; hover, focus or
// tap it to read the text. Keys are the ids of the inputs.
export const HELP = {
  source: 'The flat-sided solid the dome is made from. Its faces are cut into small triangles and pushed out onto a sphere. The icosahedron (20 triangles) gives the most even dome and is the usual choice. The others give fewer kinds of part but less even triangles.',
  freqOut: 'How many pieces each edge of the source solid is cut into. A higher frequency (3V, 4V …) gives a rounder dome with more and shorter struts, and usually more different strut lengths. 2V to 4V is common for a dome you build yourself.',
  cls: 'Class I: every face of the source solid is cut by lines parallel to its edges. The source\'s own edges stay as lines of struts. This is the classic geodesic dome and works at every frequency.\n\nClass II (triacon): first every edge of the source becomes the diagonal of two new triangles (the icosahedron gives 60 triangles), and these are then divided. The old edges disappear and the pattern looks different. In this tool it works in steps of two: 2V, 4V, 6V …; an odd frequency is rounded up.',
  method: 'Where the new corner points go before they are pushed out onto the sphere.\n\nChord split: equal steps along the straight line between two corners. Equal arc: equal steps in angle along the sphere.\n\nEqual arc gives more similar strut lengths, so fewer different rods. At 4V (icosahedron) chord split gives 6 lengths, longest 1.28 × shortest; equal arc gives 5 lengths, 1.16 ×. At 1V and 2V there is no difference.',
  orientation: 'Which part of the source solid points straight up: a corner, the middle of a face, or the middle of an edge. It changes which hubs sit at the top and how the cut at the bottom falls.',
  cut: 'Where the sphere is cut off to make a dome. A full sphere, or a dome of a chosen height. The cut leaves hubs on the base rim that have fewer sockets.',
  levelBase: 'Moves the lowest ring of nodes onto one level so the dome stands flat on the ground. Some cuts leave the base nodes at slightly different heights.',
  sizeMode: 'Choose whether you give the size of the whole sphere or the length of the longest rod. The other one is calculated.',
  diameter: 'Diameter of the full sphere through the nodes (centre lines of the struts meet at the nodes), in mm.',
  longest: 'Node to node length of the longest strut, in mm. The sphere is sized so that the longest rod comes out this long.',
  preset: 'The rod you build with. Choose a common size or "Custom" and type the outer diameter.',
  rodD: 'Outer diameter of the rod or tube, in mm. The hub socket is this plus the bore clearance.',
  depth: 'How far each rod is pushed into its hub socket, in mm. More depth holds better but needs bigger hubs.',
  clearance: 'Extra room in the socket so the rod fits after printing, in mm. 0.3 to 0.5 suits most printers. Test one hub first.',
  endGap: 'Play left between the rod end and the bottom of the socket on each side, in mm. It is taken off the rod length.',
  underside: 'The material under the tubes, so the hub can lie on its flat inner face when it is printed.\n\nFlat: straight sides down to the bed. Smooth blend: soft curves like thick liquid between the hub and the bed. None: only the tubes, needs supports.',
  blend: 'How far the smooth surface may spread between the tubes on the bed, in mm.',
  slope: 'Steepest lean from vertical of the smooth underside. 45° prints without supports.',
  bedChamfer: 'Optional 45° bevel round the bottom edge of the flat underside, in mm of height. Less of the hub touches the bed and the first layer does not squash outwards. 0 = off.',
  fillet: 'Radius of the curved web between two neighbouring tubes, in mm. It makes the hub stronger and nicer to print. 0 = no fillets. Small hubs get a smaller fillet automatically.',
  round: 'Radius on the outer edge of each socket opening, in mm. 0 = sharp edge.',
  point: 'Cone at the bottom of each socket, as the tip angle of a drill bit: 118° and 135° are common. You can then run a drill through the printed bore and reach the bottom. 0 = flat bottom.',
  centerD: 'Optional hole in the middle of the hub, pointing to the centre of the sphere, in mm. 0 = no hole.',
  centerDepth: 'How deep that hole goes, in mm. 0 = right through the hub.',
  screwD: 'Diameter of the screw holes across each socket, in mm. A screw through the hub wall into the rod stops it pulling out. 0 = no screws.',
  csD: 'Diameter of the countersink for the screw head, in mm. 0 = plain hole.',
  screwSide: 'Which side the screw goes in from: the outside of the hub, the flat inner face (for a neat dome outside), or right through both walls.',
  screwPos: 'Where the hole is along the rod, to the middle of the hole, in mm. 0 = automatic, 40 % of the insert depth from the rod end.',
  screwFrom: 'Measure the screw position from the end of the rod or from the node.',
  pilot: 'Diameter of the hole to drill in the rod itself, in mm. It is shown on the rod drawings. 0 = same as the screw core.',
  wall: 'Thickness of the hub wall around each rod, in mm. At least 3 for PLA or PETG.',
  web: 'Smallest wall between two neighbouring bores, in mm. Hubs are set back from the node until this is met.',
  extra: 'Extra setback added on every hub, in mm. It makes the hubs a bit bigger and the rods a bit shorter.',
  same: 'Uses the largest setback needed anywhere on every hub, so all hubs have the same size sockets and the rod length follows one simple rule.',
  flat: 'Flattens the top of the hub\'s centre sphere by this many mm. 0 = round.',
  chamfer: 'Bevel inside the socket mouth, in mm, so a rod goes in easily and a rough print edge does not catch.',
  labels: 'Engraves the hub name and the strut names so you can sort the parts.',
  labelSide: 'Where the names are engraved: on top of the tubes, on the flat inner face (readable from inside the dome) or both.',
  engrave: 'Depth of the engraved letters, in mm. 0 = automatic.',
  fn: 'How many flat facets make up a round hole or tube. More is smoother but makes bigger files and slower rendering.',
  stock: 'Length of the rod bars you buy, in mm. Used for the cutting plan.',
  kerf: 'Width of the saw cut, in mm. It is lost on every cut.',
  speed: 'How much plastic your printer lays down per second on average, in mm³/s. 10 is a normal value. Only used for the print time estimate.',
  share: 'How much of the hub\'s solid volume is really plastic (walls, top and bottom and infill), in %. About 40 for 3 walls and 15 % infill. Only used for the weight and time estimate.',
  realHubs: 'Draws the real hub shapes and rods instead of simple lines. Slower.',
  section: 'Cuts the hub open so you can see the bores, screw holes and drill points.',
  fromInside: 'Looks at the hub from below, at the flat inner face.',
};

export function initHelp(root = document) {
  const tip = document.createElement('div');
  tip.id = 'helpTip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.appendChild(tip);
  let current = null;
  const hide = () => { tip.hidden = true; current = null; };
  const show = (icon) => {
    current = icon;
    tip.textContent = icon.dataset.tip;
    tip.hidden = false;
    const r = icon.getBoundingClientRect(), w = Math.min(300, window.innerWidth - 16);
    tip.style.width = w + 'px';
    tip.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
    const h = tip.offsetHeight;
    tip.style.top = (r.bottom + h + 8 < window.innerHeight ? r.bottom + 6 : Math.max(8, r.top - h - 6)) + 'px';
  };
  for (const [id, text] of Object.entries(HELP)) {
    const control = root.getElementById(id);
    const label = control?.closest('label');
    if (!label) continue;
    const icon = document.createElement('button');
    icon.type = 'button';
    icon.className = 'help';
    icon.textContent = '?';
    icon.dataset.tip = text;
    icon.setAttribute('aria-label', 'Help: ' + (label.textContent || id).replace(/\?/g, '').trim().slice(0, 40));
    if (label.classList.contains('f')) {
      // keep the label text and the icon together in the first grid column
      const box = document.createElement('span');
      box.className = 'lt';
      while (label.firstChild && label.firstChild !== control && !(label.firstChild.nodeType === 1 && label.firstChild.matches('input,select,b'))) box.appendChild(label.firstChild);
      box.appendChild(icon);
      label.insertBefore(box, label.firstChild);
    } else label.appendChild(icon);
    icon.addEventListener('mouseenter', () => show(icon));
    icon.addEventListener('mouseleave', () => { if (document.activeElement !== icon) hide(); });
    icon.addEventListener('focus', () => show(icon));
    icon.addEventListener('blur', hide);
    icon.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (current === icon && document.activeElement !== icon) hide(); else show(icon); });
  }
  document.addEventListener('click', hide);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  window.addEventListener('scroll', hide, true);
}
