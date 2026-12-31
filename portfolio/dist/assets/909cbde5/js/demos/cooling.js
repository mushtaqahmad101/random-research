// Nine cooling towers: set the weather, switch towers off, and see the cheapest plan.
import { fanKw, maxHumidity, optimise, PLANT } from '../models/plant.js';
import { bars, choices, h, int, s, still } from '../ui.js';

const WEATHER = [
  { name: 'Mild day', temp: 20, hum: 55 },
  { name: 'Hot day', temp: 33, hum: 45 },
  { name: 'Humid day', temp: 31, hum: 68 },
];
const TOWERS = PLANT.wear.length;
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const AROUND = 2 * Math.PI * 27;

/** One sentence that explains the plan. */
export function explain(plan, out = []) {
  const working = TOWERS - out.filter(Boolean).length;
  const on = plan.speeds.filter((v) => v > 0).map((v) => Math.round(v * 100));
  if (!plan.reachable) return `${working < TOWERS ? `${WORDS[working]} ${working === 1 ? 'tower is' : 'towers are'} not enough in this weather` : 'It is too humid to reach 30 °C'}. With every fan at full speed the water still leaves at ${plan.mixed.toFixed(1)} °C.`;
  const [lo, hi] = [Math.min(...on), Math.max(...on)];
  const rest = working - on.length;
  const saved = Math.round((1 - plan.power / plan.fullPower) * 100);
  const all = working === TOWERS ? 'all nine' : `the ${WORDS[working].toLowerCase()} that work`;
  return `${WORDS[on.length]} ${on.length === 1 ? 'fan' : 'fans'} at ${lo === hi ? lo : `${lo} to ${hi}`}% ${on.length === 1 ? 'is' : 'are'} enough${rest ? `, and ${WORDS[rest].toLowerCase()} can stay off` : ''}. That is ${saved}% less power than running ${all} at full speed.`;
}

function tower(i, onClick) {
  const blades = [0, 72, 144, 216, 288].map((a) => s('path', { d: 'M30.8 26.6 28.4 15.4a15 15 0 0 1 8.6 1.4L33.6 27.4Z', transform: `rotate(${a} 32 32)` }));
  const wheel = s('svg', { viewBox: '0 0 64 64', class: 'tower__wheel', 'aria-hidden': 'true' }, blades, s('circle', { cx: 32, cy: 32, r: 4 }));
  const arc = s('circle', { cx: 32, cy: 32, r: 27, class: 'tower__arc', transform: 'rotate(-90 32 32)', 'stroke-dasharray': `0 ${AROUND}` });
  const ring = s('svg', { viewBox: '0 0 64 64', class: 'tower__ring', 'aria-hidden': 'true' }, s('circle', { cx: 32, cy: 32, r: 27, class: 'tower__track' }), arc);
  const speed = h('b', { class: 'num' });
  const power = h('span', {});
  const el = h('button', { type: 'button', class: 'tower', 'aria-pressed': 'false', onclick: onClick }, h('span', { class: 'tower__dial' }, ring, wheel), h('span', { class: 'tower__text' }, h('span', { class: 'tower__name' }, `Tower ${i + 1}`), speed, power));
  const spin = still ? null : wheel.animate([{ rotate: '0deg' }, { rotate: '360deg' }], { duration: 900, iterations: Infinity });
  return {
    el,
    spin,
    show(v, kw, out) {
      arc.setAttribute('stroke-dasharray', `${(v * AROUND).toFixed(1)} ${AROUND}`);
      speed.textContent = out ? 'Off' : `${Math.round(v * 100)}%`;
      power.textContent = `${int(kw)} kW`;
      el.classList.toggle('is-out', out);
      el.setAttribute('aria-pressed', String(out));
      el.setAttribute('aria-label', `Tower ${i + 1}, ${out ? 'out of service. Press to bring it back' : `fan at ${Math.round(v * 100)}%, ${int(kw)} kilowatts. Press to take it out of service`}`);
      if (spin) spin.updatePlaybackRate(out ? 0 : v * 1.5);
    },
  };
}

export default function start(root) {
  const now = { temp: 33, hum: 45, out: Array(TOWERS).fill(false) };
  const towers = PLANT.wear.map((_, i) => tower(i, () => toggle(i)));
  const water = h('strong', { class: 'num' });
  const power = h('strong', { class: 'num' });
  const say = h('p', { class: 'say' });
  const live = h('p', { class: 'sr', 'aria-live': 'polite' });
  const compare = h('div', {});
  const waterBox = h('div', { class: 'result' }, h('span', {}, 'Water sent back'), water, h('small', {}, 'needed: 30\u00a0°C'));
  const reset = h('button', { type: 'button', class: 'choice choice--quiet', hidden: true, onclick: () => { now.out.fill(false); update(); tell(); pick.querySelector('button').focus(); } }, 'All towers back in service');

  const knob = (id, label, key, min, max, unit) => {
    const out = h('output', { for: id, class: 'num' });
    const input = h('input', { type: 'range', id, min, max, step: 1, value: now[key], oninput: () => { now[key] = Number(input.value); pick.clear(); update(); }, onchange: tell });
    return { el: h('div', { class: 'knob' }, h('label', { for: id }, label), out, input), set: (v) => { input.value = now[key]; out.textContent = `${Math.round(v)}${unit}`; input.setAttribute('aria-valuetext', out.textContent); } };
  };
  const temp = knob('air-temp', 'Outside air', 'temp', 5, 44, ' °C');
  const hum = knob('air-hum', 'Humidity', 'hum', 10, 95, '%');
  const pick = choices('Kind of day', WEATHER.map((w) => w.name), (i) => { now.temp = WEATHER[i].temp; now.hum = WEATHER[i].hum; update(); tell(); }, 1);

  root.replaceChildren(
    h('div', { class: 'cooling' },
      h('div', { class: 'cooling__set' }, pick, temp.el, hum.el),
      h('div', { class: 'towers', role: 'group', 'aria-label': 'Nine cooling towers' }, towers.map((t) => t.el)),
      h('div', { class: 'cooling__end' },
        waterBox,
        h('div', { class: 'result' }, h('span', {}, 'Fan power'), power, h('small', {}, 'all fans together')),
        h('div', { class: 'cooling__why' }, say, compare, reset),
      ),
      live,
    ),
  );

  function update() {
    const humidity = Math.min(now.hum / 100, maxHumidity(now.temp));
    const plan = optimise({ temp: now.temp, humidity, out: now.out });
    temp.set(now.temp);
    hum.set(humidity * 100);
    plan.speeds.forEach((v, i) => towers[i].show(v, fanKw(v, i), now.out[i]));
    water.textContent = `${plan.mixed.toFixed(1)} °C`;
    waterBox.classList.toggle('is-warn', !plan.reachable);
    power.textContent = `${Math.round(plan.power)} kW`;
    say.textContent = explain(plan, now.out);
    compare.replaceChildren(bars([{ name: 'This plan', value: plan.power }, { name: 'Every fan at full speed', value: plan.fullPower, quiet: true }], { unit: ' kW', max: 285 }));
    reset.hidden = !now.out.some(Boolean);
  }
  function tell() {
    live.textContent = say.textContent;
  }
  function toggle(i) {
    if (!now.out[i] && now.out.filter(Boolean).length === TOWERS - 1) {
      say.textContent = 'One tower has to stay in service.';
      tell();
      return;
    }
    now.out[i] = !now.out[i];
    update();
    tell();
  }
  update();

  // Fans only turn while someone can see them
  if (!still) new IntersectionObserver(([e]) => towers.forEach((t) => (e.isIntersecting ? t.spin.play() : t.spin.pause()))).observe(root);
}
