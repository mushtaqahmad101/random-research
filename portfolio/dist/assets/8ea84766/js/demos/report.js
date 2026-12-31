// The report demo on screen: pick a business, get eight slides, download the PowerPoint file.
import { buildReport, CLIENTS } from '../models/report.js';
import { choices, h, int, s, still } from '../ui.js';

const FONT = "'Sofia Sans', 'Segoe UI', sans-serif";
const HEAD = "'Sofia Sans Condensed', 'Arial Narrow', sans-serif";

/** Draws one slide as a picture. */
export function slideSvg(slide, name) {
  return s(
    'svg',
    { viewBox: '0 0 960 540', class: 'slide', ...(name ? { role: 'img', 'aria-label': name } : { 'aria-hidden': 'true' }) },
    s('rect', { width: 960, height: 540, fill: `#${slide.bg}` }),
    slide.shapes.map((d) =>
      d.box
        ? s('rect', { x: d.x.toFixed(1), y: d.y.toFixed(1), width: d.w.toFixed(1), height: d.h.toFixed(1), fill: `#${d.fill}` })
        : s('text', { x: d.align === 'right' ? d.x + d.w : d.align === 'center' ? d.x + d.w / 2 : d.x, y: d.y + d.size * 0.86, 'text-anchor': { left: 'start', right: 'end', center: 'middle' }[d.align], 'font-size': d.size, 'font-weight': d.head ? 800 : d.bold ? 700 : 400, 'font-family': d.head ? HEAD : FONT, fill: `#${d.color}` }, d.text),
    ),
  );
}

export default function start(root) {
  let report;
  let at = 1;
  let timers = [];
  let opening = 0; // turns to the first slide with numbers, unless the visitor picks one first
  const stage = h('div', { class: 'deck__stage' });
  const strip = h('div', { class: 'deck__strip', role: 'group', 'aria-label': 'All slides' });
  const count = h('p', { class: 'deck__count', 'aria-live': 'polite' });
  const facts = h('p', { class: 'deck__facts' });
  const go = (d) => show((at + d + report.slides.length) % report.slides.length);
  const arrow = (d, label) => h('button', { type: 'button', class: 'choice deck__arrow', 'aria-label': label, onclick: () => go(d) }, s('svg', { viewBox: '0 0 24 24', width: 22, height: 22, 'aria-hidden': 'true' }, s('path', { d: d < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7', fill: 'none', stroke: 'currentColor', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })));
  const save = h('button', { type: 'button', class: 'btn', onclick: download }, 'Download PowerPoint');
  root.replaceChildren(
    h(
      'div',
      { class: 'panel deck' },
      h('div', { class: 'panel__head' }, h('p', { class: 'panel-title num' }, 'Build a report for'), choices('Kind of business', CLIENTS.map((c) => c.name), (i) => build(CLIENTS[i]))),
      stage,
      h('div', { class: 'deck__bar' }, arrow(-1, 'Slide before'), count, arrow(1, 'Next slide')),
      strip,
      h('div', { class: 'deck__end' }, facts, save),
    ),
  );

  function show(i) {
    clearTimeout(opening);
    at = i;
    const slide = report.slides[i];
    stage.replaceChildren(slideSvg(slide, `Slide ${i + 1}: ${slide.shapes.filter((d) => d.text).map((d) => d.text).join('. ')}`));
    count.textContent = `Slide ${i + 1} of ${report.slides.length}`;
    [...strip.children].forEach((b, k) => (k === i ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
  }

  function build(client, quiet = false) {
    timers.forEach(clearTimeout);
    const t0 = performance.now();
    report = buildReport(client);
    const ms = Math.max(1, Math.round(performance.now() - t0));
    strip.replaceChildren(...report.slides.map((slide, i) => h('button', { type: 'button', class: 'deck__thumb', 'aria-label': `Slide ${i + 1}: ${slide.title}`, onclick: () => show(i) }, slideSvg(slide))));
    facts.textContent = `Read ${int(report.read)} rows, removed ${int(report.removed)} duplicates and drew ${report.slides.length} slides in ${ms} ms.`;
    if (still || quiet) return show(1);
    // Let the slides land one after another
    [...strip.children].forEach((b, i) => {
      b.classList.add('is-new');
      timers.push(setTimeout(() => b.classList.remove('is-new'), 90 * i + 30));
    });
    show(0);
    opening = setTimeout(() => show(1), 90 * report.slides.length + 250);
  }

  async function download() {
    const { makePptx } = await import('../models/pptx.js');
    const bytes = makePptx(report.slides, `Monthly search report, ${report.data.client.name}`);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }));
    h('a', { href: url, download: `demo-report-${report.data.client.name.toLowerCase().replace(/\s+/g, '-')}.pptx` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  stage.addEventListener('click', () => go(1));
  build(CLIENTS[0], true);
}
