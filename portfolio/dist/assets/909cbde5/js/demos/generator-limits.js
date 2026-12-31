// Why a fixed limit misses a fault: exhaust temperature against load, healthy readings and a worn injector.
import { random, readings, SENSORS } from '../models/fault.js';
import { h, int, numbers, onWidth, s, tip } from '../ui.js';

const EXHAUST = SENSORS.findIndex((x) => x.id === 'exb');
const LIMIT = SENSORS[EXHAUST].limit;

function sample(fault, count, seed) {
  const rng = random(seed);
  return Array.from({ length: count }, (_, i) => {
    const load = 0.3 + (0.7 * (i + rng.next())) / count;
    return { load, temp: readings(load, -4 + 8 * rng.next(), rng, fault, 1)[EXHAUST], bad: Boolean(fault) };
  });
}

export default function start(root) {
  const points = [...sample(null, 130, 5), ...sample('injector', 26, 11)];
  const chart = h('div', { class: 'chart chart--scatter', role: 'img', 'aria-label': `Exhaust temperature against load. Healthy readings rise from about ${int(360)} to ${int(490)} °C with the load. A worn injector runs about 60 °C hotter at every load, but still stays below the fixed limit of ${LIMIT} °C.` });
  const table = numbers('Show some of the numbers', ['Load', 'Healthy', 'Worn injector', 'Fixed limit'], [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map((L) => {
    const quiet = { normal: () => 0, next: () => 0.5 };
    return [`${int(L * 100)}%`, `${int(readings(L, 0, quiet)[EXHAUST])} °C`, `${int(readings(L, 0, quiet, 'injector', 1)[EXHAUST])} °C`, `${LIMIT} °C`];
  }));
  root.replaceChildren(
    h('div', { class: 'panel__head' }, h('p', { class: 'panel-title num' }, 'Exhaust temperature at every load'), h('ul', { class: 'legend' }, h('li', {}, h('span', { class: 'key' }), 'Healthy'), h('li', {}, h('span', { class: 'key key--hot' }), 'Worn injector'))),
    chart,
    table,
  );
  onWidth(chart, (width) => {
    const height = Math.max(300, Math.min(400, width * 0.5));
    const left = 52;
    const bottom = height - 44;
    const x = (load) => left + 8 + ((load - 0.28) / 0.74) * (width - left - 16);
    const y = (t) => bottom - ((t - 340) / 280) * (bottom - 14);
    const dots = points.map((p) => s('circle', { cx: x(p.load).toFixed(1), cy: y(p.temp).toFixed(1), r: 5, class: p.bad ? 'spot spot--hot' : 'spot' }));
    chart.replaceChildren(
      s('svg', { width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' },
        [400, 450, 500, 550, 600].map((t) => [s('line', { class: 'grid', x1: left, x2: width, y1: y(t), y2: y(t) }), s('text', { class: 't', x: left - 8, y: y(t) + 5, 'text-anchor': 'end' }, String(t))]),
        [0.4, 0.6, 0.8, 1].map((L) => s('text', { class: 't', x: x(L), y: bottom + 20, 'text-anchor': 'middle' }, `${int(L * 100)}%`)),
        s('text', { class: 't t--name', x: width, y: height - 4, 'text-anchor': 'end' }, 'Load on the generator'),
        s('text', { class: 't t--name', x: 0, y: 12 }, '°C'),
        s('line', { class: 'limit', x1: left, x2: width, y1: y(LIMIT), y2: y(LIMIT) }),
        s('text', { class: 't t--strong', x: left + 6, y: y(LIMIT) - 8 }, `Fixed limit: ${LIMIT} °C`),
        dots,
      ),
    );
    chart.onpointermove = (e) => {
      const r = chart.getBoundingClientRect();
      const [px, py] = [e.clientX - r.left, e.clientY - r.top];
      let best = -1;
      let near = 26 ** 2;
      points.forEach((p, i) => {
        const d = (x(p.load) - px) ** 2 + (y(p.temp) - py) ** 2;
        if (d < near) [near, best] = [d, i];
      });
      dots.forEach((d, i) => d.classList.toggle('is-on', i === best));
      if (best < 0) tip.hide();
      else tip.show(r.left + x(points[best].load), r.top + y(points[best].temp), h('b', {}, points[best].bad ? 'Worn injector' : 'Healthy'), h('span', {}, `${int(points[best].temp)} °C at ${int(points[best].load * 100)}% load`));
    };
    chart.onpointerleave = () => {
      dots.forEach((d) => d.classList.remove('is-on'));
      tip.hide();
    };
  });
}
