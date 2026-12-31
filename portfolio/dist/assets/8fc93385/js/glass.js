// Liquid glass: a pane bends what lies behind it at its edges, like a thick piece of clear glass, and splits the light there a little.
// For each pane a small picture is drawn that says how far every point is moved (red: sideways, green: up and down). An SVG filter does the moving.
// Only Chrome, Edge and their relatives can use such a filter on what lies behind an element. The others keep the plain frosted glass from site.css.
const PANES = [
  { find: '.top__row', edge: 24, bend: 46, blur: 1.6 },
  { find: '.hero .facts', edge: 34, bend: 62, blur: 1.2 },
  { find: '.card__glass', edge: 26, bend: 44, blur: 5 },
  { find: '.card__kind', edge: 14, bend: 22, blur: 1.2 },
];
const SVG = 'http://www.w3.org/2000/svg';
const make = (name, attributes, ...inside) => {
  const el = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
  el.append(...inside);
  return el;
};

/** The picture of the movement for a pane with round corners: nothing in the middle, more and more towards the edge, always inwards. */
function drawMap(w, h, r, edge) {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const pen = canvas.getContext('2d');
  const image = pen.createImageData(w, h);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      const px = x + 0.5 - w / 2;
      const py = y + 0.5 - h / 2;
      const qx = Math.abs(px) - (w / 2 - r);
      const qy = Math.abs(py) - (h / 2 - r);
      const corner = qx > 0 && qy > 0;
      const long = corner ? Math.hypot(qx, qy) || 1 : 1;
      const depth = r - (corner ? long : Math.max(qx, qy)); // how far this point is from the edge
      const force = Math.max(0, 1 - Math.max(0, depth) / edge) ** 2.4;
      const nx = corner ? qx / long : qx > qy ? 1 : 0;
      const ny = corner ? qy / long : qx > qy ? 0 : 1;
      image.data[i] = 127.5 - Math.sign(px) * nx * force * 127;
      image.data[i + 1] = 127.5 - Math.sign(py) * ny * force * 127;
      image.data[i + 2] = 127;
      image.data[i + 3] = 255;
    }
  }
  pen.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

export function startGlass() {
  const able = /Chrome\//.test(navigator.userAgent) && CSS.supports('backdrop-filter', 'url(#a)') && 'ResizeObserver' in window;
  if (!able || matchMedia('(prefers-reduced-transparency: reduce)').matches) return;
  const shelf = make('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' });
  document.body.append(shelf);
  const only = (channel) => [0, 1, 2].map((row) => [0, 1, 2, 3, 4].map((col) => (row === channel && col === channel ? 1 : 0)).join(' ')).join(' ') + ' 0 0 0 1 0';
  let count = 0;

  const watch = new ResizeObserver((changes) => {
    for (const { target } of changes) fit(target);
  });
  const known = new WeakMap();
  function fit(el) {
    const { pane, id } = known.get(el);
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (!w || !h) return;
    const size = `${w}x${h}`;
    if (known.get(el).size === size) return;
    known.get(el).size = size;
    const r = Math.min(parseFloat(getComputedStyle(el, el.matches('.top__row') ? '::before' : null).borderTopLeftRadius) || 0, h / 2, w / 2);
    const moved = (channel, more) => [
      make('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: 2 * pane.bend * more, xChannelSelector: 'R', yChannelSelector: 'G', result: `m${channel}` }),
      make('feColorMatrix', { in: `m${channel}`, values: only(channel), result: `c${channel}` }),
    ];
    const filter = make('filter', { id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' },
      make('feImage', { href: drawMap(w, h, r, pane.edge), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' }),
      ...moved(0, 1), ...moved(1, 0.9), ...moved(2, 0.8), // blue bends a little less than red: the fringe of colour
      make('feBlend', { in: 'c0', in2: 'c1', mode: 'screen', result: 'two' }),
      make('feBlend', { in: 'two', in2: 'c2', mode: 'screen' }));
    document.getElementById(id)?.remove();
    shelf.append(filter);
    el.style.setProperty('--glass-lens', `blur(${pane.blur}px) url(#${id}) saturate(1.35)`);
  }
  for (const pane of PANES) {
    for (const el of document.querySelectorAll(pane.find)) {
      known.set(el, { pane, id: `glass-${++count}` });
      watch.observe(el);
    }
  }
}
