// One day of fan speeds: 48 plans, each solved in the browser with the same optimiser as the cooling board.
import { dayWeather, evaluate, fanKw, oneSpeed, optimise, PLANT } from '../models/plant.js';
import { bars, choices, clamp, dec, h, int, numbers, onWidth, s, still, tip } from '../ui.js';

const DAYS = [
  { name: 'Mild day', low: 14, high: 26, dew: 9 },
  { name: 'Hot day', low: 22, high: 43, dew: 15 },
  { name: 'Humid day', low: 27, high: 34, dew: 24 },
];
const SLOTS = 48;
const FANS = PLANT.wear.length;
const clock = (k) => `${String(Math.floor(k / 2)).padStart(2, '0')}:${k % 2 ? '30' : '00'}`;
const span = (plan) => {
  const v = plan.speeds.map((x) => Math.round(x * 100));
  return [Math.min(...v), Math.max(...v)];
};

/** One blue, from pale to deep, through the middle step so differences are easy to see. */
const shade = (t) => {
  const p = clamp(t, 0, 1) * 200;
  return p < 100 ? `color-mix(in oklab, var(--ramp-1) ${p.toFixed(0)}%, var(--ramp-0))` : `color-mix(in oklab, var(--ramp-2) ${(p - 100).toFixed(0)}%, var(--ramp-1))`;
};

const cache = new Map();
/** Solves the day a few half-hours at a time, so the page never freezes. */
function solve(day, onStep) {
  const known = cache.get(day.name);
  if (known) {
    onStep(known, 0, SLOTS);
    return () => {};
  }
  const slots = [];
  let raf = 0;
  const batch = still ? SLOTS : 2;
  const step = () => {
    const from = slots.length;
    for (let i = 0; i < batch && slots.length < SLOTS; i++) {
      const w = dayWeather((slots.length + 0.5) / 2, day);
      slots.push({ ...w, plan: optimise(w) });
    }
    if (slots.length === SLOTS) cache.set(day.name, slots);
    else raf = requestAnimationFrame(step);
    onStep(slots, from, slots.length);
  };
  step();
  return () => cancelAnimationFrame(raf);
}

export default function start(root) {
  let day = DAYS[1];
  let slots = [];
  let stop = () => {};
  let width = 0;
  let geo;
  const chart = h('div', { class: 'chart chart--day', tabindex: '0', role: 'img' });
  const result = h('div', { class: 'versus' });
  const table = h('div');
  const head = h('p', { class: 'panel-title num' }, 'One day, planned every 30 minutes');
  const pick = choices('Kind of day', DAYS.map((d) => d.name), (i) => load(DAYS[i]), 1);
  root.replaceChildren(h('div', { class: 'panel' }, h('div', { class: 'panel__head' }, head, pick), chart, result, table));

  const cells = [];
  let line;
  let mark;

  function frame() {
    const left = width < 460 ? 26 : 44;
    const col = (width - left) / SLOTS;
    const row = clamp(col * 1.55, 14, 22);
    const top = 122;
    geo = { left, col, row, top, height: top + FANS * row + 26 };
    const g = geo;
    const y = tempY(g);
    cells.length = 0;
    for (let f = 0; f < FANS; f++) {
      for (let k = 0; k < SLOTS; k++) {
        cells.push(s('rect', { x: (g.left + k * g.col).toFixed(2), y: g.top + f * g.row, width: (g.col - (g.col > 9 ? 1.5 : 0.75)).toFixed(2), height: g.row - 2, class: 'cell' }));
      }
    }
    line = s('path', { class: 'line line--temp' });
    mark = s('rect', { class: 'mark', y: 16, width: g.col, height: g.top + FANS * g.row - 16, x: 0, display: 'none' });
    const lo = Math.round(day.low);
    const hi = Math.round(day.high);
    const noon = g.left + 30.5 * g.col;
    chart.replaceChildren(
      s(
        'svg',
        { width, height: g.height, viewBox: `0 0 ${width} ${g.height}`, 'aria-hidden': 'true' },
        s('text', { x: g.left, y: 13, class: 't t--name' }, 'Outside temperature'),
        s('line', { x1: g.left, x2: width, y1: y(day.low), y2: y(day.low), class: 'grid' }),
        line,
        s('text', { x: noon, y: y(day.high) - 9, class: 't t--strong', 'text-anchor': 'middle' }, `${hi} °C`),
        s('text', { x: g.left + 6.5 * g.col, y: y(day.low) - 8, class: 't t--strong', 'text-anchor': 'middle' }, `${lo} °C`),
        s('text', { x: g.left, y: g.top - 9, class: 't t--name' }, width < 300 ? 'Fan speed' : 'Speed of each fan'),
        Array.from({ length: FANS }, (_, f) => s('text', { x: g.left - 8, y: g.top + f * g.row + g.row / 2 + 3, class: 't', 'text-anchor': 'end' }, String(f + 1))),
        cells,
        mark,
        [0, 12, 24, 36, 48].map((k) => s('text', { x: g.left + k * g.col, y: g.height - 5, class: 't', 'text-anchor': k === 0 ? 'start' : k === 48 ? 'end' : 'middle' }, clock(k))),
      ),
      h('div', { class: 'scale', 'aria-hidden': 'true' }, h('span', {}, '25%'), h('span', { class: 'scale__bar' }), h('span', {}, '95%')),
    );
  }

  const tempY = (g) => (t) => g.top - 30 - ((t - day.low) / (day.high - day.low)) * (g.top - 72);

  function paint(from, to) {
    if (!geo) return;
    for (let k = from; k < to; k++) {
      for (let f = 0; f < FANS; f++) {
        const v = slots[k].plan.speeds[f];
        cells[f * SLOTS + k].style.fill = shade((v - 0.25) / 0.7);
      }
    }
    const y = tempY(geo);
    line.setAttribute('d', slots.map((d, k) => `${k ? 'L' : 'M'}${(geo.left + (k + 0.5) * geo.col).toFixed(1)} ${y(d.temp).toFixed(1)}`).join(''));
  }

  function sum() {
    const planned = slots.reduce((e, d) => e + d.plan.power / 2, 0);
    const speed = oneSpeed(dayWeather(15, day));
    const fixed = 24 * PLANT.wear.reduce((e, _, i) => e + fanKw(speed, i), 0);
    const less = Math.round((1 - planned / fixed) * 100);
    result.replaceChildren(
      h('p', { class: 'versus__say' }, h('b', { class: 'num' }, `${less}% less`), ' fan energy than one speed set for the hottest hour'),
      bars([
        { name: 'New plan every 30 minutes', value: planned },
        { name: `All fans at ${Math.round(speed * 100)}% all day`, value: fixed, quiet: true },
      ], { unit: ' kWh' }),
    );
    chart.setAttribute('aria-label', `${day.name}: outside temperature from ${day.low} to ${day.high} °C, and the planned speed of nine fans for each half hour. The plan uses ${int(planned)} kWh. One fixed speed uses ${int(fixed)} kWh. Use the left and right arrow keys to step through the day.`);
    table.replaceChildren(
      numbers(
        'Show the numbers',
        ['Time', 'Outside', 'Humidity', 'Water out', 'Fan power', ...PLANT.wear.map((_, i) => `Fan ${i + 1}`)],
        slots.filter((_, k) => k % 2 === 0).map((d, k) => [clock(k * 2), `${dec(d.temp)} °C`, `${int(d.humidity * 100)}%`, `${dec(d.plan.mixed)} °C`, `${int(d.plan.power)} kW`, ...d.plan.speeds.map((v) => `${int(v * 100)}%`)]),
      ),
    );
  }

  function load(next) {
    stop();
    day = next;
    slots = [];
    at = -1;
    tip.hide();
    if (width) frame();
    let first = true;
    stop = solve(day, (list, from, to) => {
      slots = list;
      paint(first ? 0 : from, to);
      first = false;
      if (to === SLOTS) sum();
    });
  }

  // Hover, tap or arrow keys
  let at = -1;
  function point(k, fan, x, y) {
    if (!slots[k]) return;
    at = k;
    mark.setAttribute('x', geo.left + k * geo.col - 0.75);
    mark.removeAttribute('display');
    const d = slots[k];
    const [lo, hi] = span(d.plan);
    tip.show(
      x,
      y,
      h('b', {}, `${clock(k)}, ${int(d.temp)} °C and ${int(d.humidity * 100)}% humidity`),
      h('span', {}, fan >= 0 ? `Fan ${fan + 1} at ${int(d.plan.speeds[fan] * 100)}%` : `Fans at ${lo} to ${hi}%`),
      h('span', {}, `${int(d.plan.power)} kW for all nine`),
    );
  }
  const leave = () => {
    at = -1;
    mark?.setAttribute('display', 'none');
    tip.hide();
  };
  chart.addEventListener('pointermove', (e) => {
    const r = chart.getBoundingClientRect();
    const k = Math.floor((e.clientX - r.left - geo.left) / geo.col);
    const f = Math.floor((e.clientY - r.top - geo.top) / geo.row);
    if (k < 0 || k >= SLOTS) return leave();
    point(k, f >= 0 && f < FANS ? f : -1, e.clientX, e.clientY);
  });
  chart.addEventListener('pointerleave', leave);
  chart.addEventListener('blur', leave);
  chart.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const k = at < 0 ? 30 : clamp(at + d, 0, SLOTS - 1);
    const r = chart.getBoundingClientRect();
    point(k, -1, r.left + geo.left + (k + 0.5) * geo.col, r.top + geo.top);
  });

  onWidth(chart, (w) => {
    width = w;
    frame();
    if (slots.length) paint(0, slots.length);
    else load(day);
  });
}
