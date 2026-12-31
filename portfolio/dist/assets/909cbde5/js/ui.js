// Small helpers shared by the demos: building elements, choices, tooltips, number formats.

export const still = matchMedia('(prefers-reduced-motion: reduce)').matches || new URLSearchParams(location.search).has('still');

/** Keeps a number and its unit on one line: 30 °C, 59 kW. */
const together = (text) => text.replace(/(\d) (?=(?:°C|kWh?|bar)(?![a-z]))/g, '$1\u00a0');

const fill = (el, props, kids) => {
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((k) => k != null && k !== false).map((k) => (typeof k === 'string' ? together(k) : k)));
  return el;
};
/** h('p', { class: 'x' }, 'text') makes an HTML element. */
export const h = (tag, props, ...kids) => fill(document.createElement(tag), props, kids);
/** s('rect', { x: 1 }) makes an SVG element. */
export const s = (tag, props, ...kids) => fill(document.createElementNS('http://www.w3.org/2000/svg', tag), props, kids);

const nf0 = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const int = (v) => nf0.format(v);
export const dec = (v) => nf1.format(v);

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** A row of buttons where exactly one is on. */
export function choices(label, options, onPick, first = 0) {
  const buttons = options.map((text, i) =>
    h('button', { type: 'button', class: 'choice', 'aria-pressed': String(i === first), onclick: () => pick(i) }, text),
  );
  const pick = (i, quiet) => {
    buttons.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
    if (!quiet) onPick(i);
  };
  const el = h('div', { class: 'choices', role: 'group', 'aria-label': label }, buttons);
  el.pick = pick;
  el.clear = () => buttons.forEach((b) => b.setAttribute('aria-pressed', 'false'));
  return el;
}

let tipBox;
/** One tooltip for the whole page. Everything in it is also in a table or a sentence nearby. */
export const tip = {
  show(x, y, ...kids) {
    tipBox ??= document.body.appendChild(h('div', { class: 'tip', 'aria-hidden': 'true' }));
    tipBox.replaceChildren(...kids);
    tipBox.classList.add('is-on');
    const { offsetWidth: w, offsetHeight: ht } = tipBox;
    const left = clamp(x - w / 2, 8, innerWidth - w - 8);
    const top = y - ht - 14 < 8 ? y + 22 : y - ht - 14;
    tipBox.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  },
  hide() {
    tipBox?.classList.remove('is-on');
  },
};
addEventListener('scroll', () => tip.hide(), { passive: true });

/** Calls draw(width) now and every time the element changes width. */
export function onWidth(el, draw) {
  let was = 0;
  new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width);
    if (w && w !== was) {
      was = w;
      draw(w);
    }
  }).observe(el);
}

/** Calls start() shortly before the element scrolls into view. */
export function whenNear(el, start) {
  const io = new IntersectionObserver(
    ([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      start();
    },
    { rootMargin: '700px' },
  );
  io.observe(el);
}

/** A closed table with the numbers behind a chart. */
export function numbers(summary, head, rows) {
  return h(
    'details',
    { class: 'numbers' },
    h('summary', {}, summary),
    h(
      'div',
      { class: 'numbers__scroll', tabindex: '0', role: 'region', 'aria-label': summary },
      h('table', {}, h('thead', {}, h('tr', {}, head.map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c, i) => h(i ? 'td' : 'th', i ? {} : { scope: 'row' }, String(c))))))),
    ),
  );
}

/**
 * Horizontal bars with a label and a value on every row, so they need no axis.
 * `quiet` rows are the comparison. `signed` bars grow left and right from zero.
 */
export function bars(items, { unit = '', format = int, signed = false, max = 0 } = {}) {
  const hi = Math.max(max, ...items.map((d) => d.value));
  const lo = signed ? Math.min(0, ...items.map((d) => d.value)) : 0;
  const at = (v) => (100 * (v - lo)) / (hi - lo || 1);
  return h(
    'ul',
    { class: signed ? 'bars bars--signed' : 'bars', style: signed ? `--zero:${at(0).toFixed(2)}%` : null },
    items.map((d) => {
      const from = Math.min(at(d.value), at(0));
      const size = Math.abs(at(d.value) - at(0));
      return h(
        'li',
        { class: [d.quiet && 'is-quiet', d.value < 0 && 'is-minus', signed && d.value >= 0 && 'is-plus', d.mark && 'is-mark'].filter(Boolean).join(' ') || null },
        h('span', { class: 'bars__name' }, d.name),
        h('span', { class: 'bars__track', 'aria-hidden': 'true' }, h('span', { class: 'bars__bar', style: `margin-left:${from.toFixed(2)}%;width:${size.toFixed(2)}%` })),
        h('span', { class: 'bars__value' }, (signed ? (d.value < 0 ? '−' : '+') : '') + format(Math.abs(d.value)) + unit),
      );
    }),
  );
}

/** Round axis steps such as 0, 2,000, 4,000. */
function ticks(max) {
  const raw = max / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((k) => k >= raw) ?? raw;
  const list = [];
  for (let v = 0; v <= max * 1.001; v += step) list.push(v);
  return list;
}

/** Upright bars over time. Hover, tap or use the arrow keys for the exact value. */
export function columns(items, { unit = '', height = 190, label = '' } = {}) {
  const box = h('div', { style: `height:${height}px`, class: 'chart chart--columns', tabindex: '0', role: 'img', 'aria-label': `${label}. ${items.length} bars. Use the left and right arrow keys for exact values.` });
  let geo;
  let at = -1;
  const draw = (width) => {
    const max = Math.max(...items.map((d) => d.value)) * 1.06;
    const marks = ticks(max);
    const left = 46;
    const bottom = height - 24;
    const y = (v) => bottom - (v / max) * (bottom - 12);
    const step = (width - left) / items.length;
    const bar = Math.min(24, Math.max(3, step - (step > 9 ? 4 : 2)));
    geo = { left, step, y };
    const every = Math.ceil(58 / step);
    box.replaceChildren(
      s(
        'svg',
        { width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' },
        marks.map((v) => [s('line', { class: 'grid', x1: left, x2: width, y1: y(v), y2: y(v) }), s('text', { class: 't', x: left - 8, y: y(v) + 5, 'text-anchor': 'end' }, int(v))]),
        items.map((d, i) => {
          const x = left + i * step + (step - bar) / 2;
          const top = y(d.value);
          const r = Math.min(4, bar / 2, bottom - top);
          return s('path', { class: d.mark ? 'col is-mark' : 'col', d: `M${x.toFixed(1)} ${bottom}V${(top + r).toFixed(1)}q0 ${-r} ${r} ${-r}h${(bar - 2 * r).toFixed(1)}q${r} 0 ${r} ${r}V${bottom}Z` });
        }),
        items.map((d, i) => (d.name && (items.some((q) => !q.name) || i % every === 0) ? s('text', { class: 't', x: left + (i + 0.5) * step, y: height - 5, 'text-anchor': i === 0 && step < 40 ? 'start' : i === items.length - 1 && step < 40 ? 'end' : 'middle' }, d.name) : null)),
      ),
    );
  };
  const point = (i, px, py) => {
    at = i;
    box.querySelectorAll('.col').forEach((c, k) => c.classList.toggle('is-on', k === i));
    tip.show(px, py, h('b', {}, items[i].long ?? items[i].name), h('span', {}, `${int(items[i].value)} ${unit}`));
  };
  const leave = () => {
    at = -1;
    box.querySelectorAll('.is-on').forEach((c) => c.classList.remove('is-on'));
    tip.hide();
  };
  box.addEventListener('pointermove', (e) => {
    const r = box.getBoundingClientRect();
    const i = Math.floor((e.clientX - r.left - geo.left) / geo.step);
    if (i < 0 || i >= items.length) leave();
    else point(i, r.left + geo.left + (i + 0.5) * geo.step, r.top + geo.y(items[i].value));
  });
  box.addEventListener('pointerleave', leave);
  box.addEventListener('blur', leave);
  box.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const i = at < 0 ? (d > 0 ? 0 : items.length - 1) : clamp(at + d, 0, items.length - 1);
    const r = box.getBoundingClientRect();
    point(i, r.left + geo.left + (i + 0.5) * geo.step, r.top + geo.y(items[i].value));
  });
  onWidth(box, draw);
  return box;
}
