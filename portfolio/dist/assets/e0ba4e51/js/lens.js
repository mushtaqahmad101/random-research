// The liquid zoom: letters near the mouse look as if a drop of clear glass lay on them.
// The text itself is never changed. The letters under the drop are drawn again, larger, on a small canvas above the page, and the originals are
// made see-through with a CSS highlight. So no line moves, and selecting, copying, searching and screen readers work as always.
const AREAS = '.top, .hero, .photo-band, .band, .foot, main'; // the drop looks for text in the area the mouse is in
const FLAT = 0.42; // the drop is wider than it is high, so mostly one line swells
const ZOOM = { text: 0.1, title: 0.07 }; // 0.1 means 10% larger in the middle of the drop
const SKIP = 'svg, .sr, script, style, noscript, textarea, input, select';

export function startLens() {
  if (!window.CSS?.highlights || !matchMedia('(hover: hover)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const hidden = new Highlight();
  CSS.highlights.set('lens', hidden);
  const canvas = Object.assign(document.createElement('canvas'), { className: 'lens' });
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  const pen = canvas.getContext('2d');
  const header = document.querySelector('.top');

  const drop = { x: 0, y: 0, r: 72, zoom: 0 }; // where the drop is, how large, and how strong it magnifies
  const aim = { x: 0, y: 0, r: 72, zoom: 0 };
  let area = null;
  let running = false;
  let pressed = false;
  let last = 0;

  // Text nodes per area, and the place of every letter inside its text node. Both are measured once and again after a change.
  let nodes = new WeakMap();
  const places = new WeakMap();
  new MutationObserver(() => (nodes = new WeakMap())).observe(document.body, { childList: true, subtree: true });
  const textsOf = (el) => {
    if (nodes.has(el)) return nodes.get(el);
    const list = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) if (walk.currentNode.data.trim() && !walk.currentNode.parentElement.closest(SKIP)) list.push(walk.currentNode);
    nodes.set(el, list);
    return list;
  };
  const range = document.createRange();
  const boxOf = (node) => {
    range.selectNodeContents(node);
    return range.getBoundingClientRect();
  };
  const lettersOf = (node, box) => {
    const known = places.get(node);
    if (known && known.text === node.data && Math.abs(known.w - box.width) < 0.5 && Math.abs(known.h - box.height) < 0.5) return known.letters;
    const letters = [];
    let at = 0;
    for (const sign of node.data) {
      const from = at;
      at += sign.length;
      range.setStart(node, from);
      range.setEnd(node, at);
      const b = range.getBoundingClientRect();
      if (b.width) letters.push({ sign, from, to: at, x: b.x + b.width / 2 - box.x, y: b.y - box.y, w: b.width });
    }
    places.set(node, { text: node.data, w: box.width, h: box.height, letters });
    return letters;
  };

  const clear = () => {
    hidden.clear();
    canvas.style.visibility = 'hidden';
  };

  function draw() {
    const { x, y, r, zoom } = drop;
    const scale = devicePixelRatio;
    const half = Math.ceil(r + 48);
    const left = Math.round(x - half);
    const top = Math.round(y - half);
    const side = Math.round(2 * half * scale);
    if (canvas.width !== side) {
      canvas.width = canvas.height = side;
      canvas.style.width = canvas.style.height = `${2 * half}px`;
    } else {
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, side, side);
    }
    canvas.style.transform = `translate(${left}px, ${top}px)`;
    canvas.style.visibility = 'visible';
    pen.textAlign = 'center';

    const under = area.matches('.top') ? 0 : header.getBoundingClientRect().bottom; // nothing shows through the header
    const covered = [];
    for (const node of textsOf(area)) {
      const box = boxOf(node);
      if (!box.width || box.right < x - r || box.left > x + r || box.bottom < y - r || box.top > y + r) continue;
      const css = getComputedStyle(node.parentElement);
      if (css.visibility === 'hidden') continue;
      pen.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
      pen.fillStyle = css.color;
      const rise = Math.round(pen.measureText('x').fontBoundingBoxAscent);
      const size = parseFloat(css.fontSize);
      const link = node.parentElement.closest('a');
      const look = link && getComputedStyle(link);
      const line = look?.textDecorationLine === 'underline' ? { gap: parseFloat(look.textUnderlineOffset) || size * 0.12, thick: parseFloat(look.textDecorationThickness) || Math.max(1, size / 16) } : null;
      let open = null;
      for (const l of lettersOf(node, box)) {
        const dx = box.x + l.x - x;
        const base = box.y + l.y + rise;
        const dy = base - size * 0.34 - y; // from the middle of the letter
        const u = (dx / r) ** 2 + (dy / (r * FLAT)) ** 2;
        if (u >= 1 || base < under + size) {
          open = null;
          continue;
        }
        // The drop makes a letter taller by the factor f and moves it sideways, away from the middle, just enough that neighbours never touch.
        // Letters keep their line, so a sentence stays straight and easy to read.
        const f = 1 + zoom * (1 - u) ** 2;
        const wide = f - (4 * zoom * (1 - u) * dx * dx) / (r * r);
        pen.setTransform(scale * wide, 0, 0, scale * f, scale * (x + dx * f - left), scale * (y + dy - top));
        pen.fillText(l.sign, 0, size * 0.34);
        if (line) pen.fillRect(-l.w / 2 - 0.5, size * 0.34 + line.gap, l.w + 1, line.thick);
        if (open && open[2] >= l.from - 1) open[2] = l.to;
        else covered.push((open = [node, l.from, l.to]));
      }
    }
    hidden.clear();
    for (const [node, from, to] of covered) hidden.add(new StaticRange({ startContainer: node, startOffset: from, endContainer: node, endOffset: to }));
  }

  function frame(now) {
    const step = Math.min(now - last, 48);
    last = now;
    const near = (time) => 1 - Math.exp(-step / time);
    drop.x += (aim.x - drop.x) * near(56); // it follows a little late, like something liquid
    drop.y += (aim.y - drop.y) * near(56);
    drop.r += (aim.r - drop.r) * near(120);
    drop.zoom += (aim.zoom - drop.zoom) * near(aim.zoom ? 110 : 80);
    if (!area?.isConnected || (!aim.zoom && drop.zoom < 0.004)) {
      drop.zoom = 0;
      running = false;
      clear();
      return;
    }
    draw();
    requestAnimationFrame(frame);
  }

  // Is there text close to the mouse, and how large is it?
  const sizeAt = (x, y) => {
    let best = null;
    for (const node of textsOf(area)) {
      const b = boxOf(node);
      const far = Math.max(b.left - x, x - b.right, b.top - y, y - b.bottom, 0);
      if (b.width && far < 12 && (!best || far < best.far)) best = { far, node };
    }
    return best ? parseFloat(getComputedStyle(best.node.parentElement).fontSize) : 0;
  };
  const off = () => (aim.zoom = 0);
  const look = (x, y, target) => {
    const next = target?.closest?.(AREAS);
    if (!next || pressed || !getSelection().isCollapsed || target.closest('textarea, input, select')) return off();
    if (next !== area) {
      if (drop.zoom) clear();
      area = next;
    }
    const size = sizeAt(x, y);
    if (!size) {
      Object.assign(aim, { x, y });
      return off();
    }
    Object.assign(aim, { x, y, r: Math.min(184, 56 + 2.2 * size), zoom: size > 32 ? ZOOM.title : ZOOM.text });
    if (!running) {
      if (!drop.zoom) Object.assign(drop, { x, y, r: aim.r });
      running = true;
      last = performance.now();
      requestAnimationFrame(frame);
    }
  };

  let mouse = null;
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    mouse = [e.clientX, e.clientY];
    look(e.clientX, e.clientY, e.target);
  }, { passive: true });
  document.addEventListener('scroll', () => mouse && look(...mouse, document.elementFromPoint(...mouse)), { passive: true });
  document.addEventListener('pointerdown', () => { pressed = true; off(); }, { passive: true });
  document.addEventListener('pointerup', () => (pressed = false), { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { mouse = null; off(); });
  addEventListener('beforeprint', () => { off(); clear(); });
}
