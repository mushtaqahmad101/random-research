// The generator demo: damage a part, watch the score climb, and see which sensors give the fault away.
import { FAULTS, learn, LIMIT, SENSORS, suspect, watch } from '../models/fault.js';
import { bars, choices, h, onWidth, s, still } from '../ui.js';

const ADVICE = {
  radiator: 'Check the radiator and coolant',
  injector: 'Check the injectors on the right bank',
  alternator: 'Check the phase B cable',
  oil: 'Check the oil pump',
};
const SHOWN = 90; // readings on the chart
const TOP = 9; // top of the chart: one healthy reading in a billion

export default function start(root) {
  const g = watch(learn());
  const trace = Array.from({ length: SHOWN }, () => g.step().rarity);

  const title = h('b', { class: 'num' });
  const detail = h('p', { class: 'state__text' });
  const evidence = h('div', { class: 'state__why' });
  const state = h('div', { class: 'state' }, h('div', { class: 'state__head' }, h('span', { class: 'state__mark', 'aria-hidden': 'true' }), title), detail, evidence);
  const live = h('p', { class: 'sr', 'aria-live': 'polite' });
  const chart = h('div', { class: 'chart chart--trace', role: 'img', 'aria-label': 'How rare the last readings are for a healthy generator, with the alarm limit at one in 10,000.' });

  const loadOut = h('output', { for: 'load', class: 'num' }, '60%');
  const load = h('input', { type: 'range', id: 'load', min: 30, max: 100, value: 60, 'aria-valuetext': '60%', oninput: () => {
    g.target = load.value / 100;
    loadOut.textContent = `${load.value}%`;
    load.setAttribute('aria-valuetext', `${load.value}%`);
    if (still) settle();
  } });
  const keys = Object.keys(FAULTS);
  const pick = choices('Condition of the generator', ['Healthy', ...keys.map((k) => FAULTS[k].name)], (i) => {
    g.set(i ? keys[i - 1] : null);
    if (still) settle();
  });
  const tiles = SENSORS.map((x) => {
    const value = h('b', { class: 'num' });
    const note = h('span', { class: 'sr' });
    return { value, note, el: h('li', {}, h('span', {}, x.short), value, note) };
  });

  root.replaceChildren(
    h('div', { class: 'generator' },
      h('div', { class: 'generator__set' }, h('div', {}, h('p', { class: 'set-name' }, 'Damage a part'), pick), h('div', { class: 'knob' }, h('label', { for: 'load' }, 'Load on the generator'), loadOut, load)),
      state,
      chart,
      h('ul', { class: 'sensors', 'aria-label': 'All 12 sensors' }, tiles.map((t) => t.el)),
      live,
    ),
  );

  let geo;
  onWidth(chart, (width) => {
    const height = 212;
    const small = width < 460;
    const left = small ? 68 : 112;
    const y = (v) => height - 12 - (Math.min(TOP, v) / TOP) * (height - 44);
    geo = { left, y, step: (width - left - 8) / (SHOWN - 1), line: s('path', { class: 'line', stroke: 'url(#heat)' }), dot: s('circle', { r: 5, class: 'dot' }) };
    chart.replaceChildren(
      s('svg', { width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' },
        s('defs', {}, s('linearGradient', { id: 'heat', gradientUnits: 'userSpaceOnUse', x1: 0, x2: 0, y1: y(LIMIT) - 1, y2: y(LIMIT) + 1 }, s('stop', { offset: 0, class: 'stop-hot' }), s('stop', { offset: 1, class: 'stop-cold' }))),
        s('text', { x: 0, y: 14, class: 't t--name' }, 'How rare is this in healthy running?'),
        [[0, 'normal', 'normal'], [2, '1 in 100', '1 in 100'], [6, '1 in a million', '1 in 10⁶'], [8, '1 in 100 million', '1 in 10⁸']].map(([v, name, short]) => [s('line', { class: 'grid', x1: left, x2: width, y1: y(v), y2: y(v) }), s('text', { class: 't', x: left - 8, y: y(v) + 5, 'text-anchor': 'end' }, small ? short : name)]),
        s('line', { class: 'limit', x1: left, x2: width, y1: y(LIMIT), y2: y(LIMIT) }),
        s('text', { class: 't t--strong', x: left + 4, y: y(LIMIT) - 7 }, 'Alarm limit: 1 in 10,000'),
        geo.line,
        geo.dot,
      ),
    );
    render(true);
  });

  let shown = '';
  let beat = 0;
  function render(force = false) {
    const { last } = g;
    if (geo) {
      const pts = trace.map((v, i) => [geo.left + i * geo.step, geo.y(v)]);
      geo.line.setAttribute('d', pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(''));
      const [x, y] = pts[pts.length - 1];
      geo.dot.setAttribute('cx', x.toFixed(1));
      geo.dot.setAttribute('cy', y.toFixed(1));
      geo.dot.classList.toggle('is-hot', trace[trace.length - 1] > LIMIT);
    }
    const slow = force || beat % 4 === 0; // numbers that change too fast can't be read
    if (slow) {
      const blamed = new Set(g.alarm ? last.why.filter((w) => w.share > 0.08).map((w) => w.id) : []);
      SENSORS.forEach((x, i) => {
        const bad = blamed.has(x.id);
        tiles[i].value.textContent = `${last.readings[i].toFixed(x.digits)}\u00a0${x.unit}`;
        tiles[i].note.textContent = bad ? ' (does not fit)' : '';
        tiles[i].el.classList.toggle('is-bad', bad);
      });
    }
    const part = g.alarm ? suspect(last.why) : null;
    const key = g.alarm ? `alarm ${part}` : 'healthy';
    if (key === shown && !(g.alarm && slow) && !force) return;
    state.classList.toggle('is-alarm', g.alarm);
    if (g.alarm && last.why.length) {
      const top = last.why[0];
      const f = (v) => `${v.toFixed(top.digits)}\u00a0${top.unit}`;
      const quiet = top.limit && (top.value > top.expected ? top.value < top.limit : top.value > top.limit);
      title.textContent = ADVICE[part];
      detail.textContent = `${top.say} is at ${f(top.value)}. For this load and weather it should be about ${f(top.expected)}.${quiet ? ` A fixed limit of ${f(top.limit).replace('.0', '')} would still be silent.` : ''}`;
      evidence.replaceChildren(bars(last.why.slice(0, 2).map((w) => ({ name: w.name, value: Math.max(0.01, w.share) * 100, mark: true })), { unit: '%', max: 100 }));
      if (key !== shown) live.textContent = `Alarm. ${title.textContent}. ${detail.textContent}`;
    } else if (key !== shown || force) {
      title.textContent = 'Healthy';
      detail.textContent = 'All 12 sensors fit the pattern the model learnt from healthy running.';
      evidence.replaceChildren(h('p', { class: 'state__idle' }, 'Damage a part to start. The fault builds up slowly.'));
      if (shown) live.textContent = 'Healthy again.';
    }
    shown = key;
  }

  const tick = () => {
    trace.push(g.step().rarity);
    trace.shift();
    beat++;
    render();
  };
  /** Without motion: jump straight to the end result. */
  function settle() {
    for (let i = 0; i < 60; i++) tick();
    render(true);
  }
  render(true);
  if (still) return;
  let timer = 0;
  new IntersectionObserver(([e]) => {
    clearInterval(timer);
    if (e.isIntersecting) timer = setInterval(() => document.hidden || tick(), 180);
  }).observe(root);
}
