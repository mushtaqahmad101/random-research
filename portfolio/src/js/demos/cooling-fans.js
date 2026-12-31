// Five to nine fans, all at the same speed, all sending back water at 30 °C: how much power does each choice need?
import { evaluate, PLANT, speedGrid } from '../models/plant.js';
import { bars, h, int } from '../ui.js';

/** The slowest common speed at which `count` fans still reach the target. The fans that cool best per kilowatt come first. */
export function sameWater(count, weather = { temp: 26, humidity: 0.5 }) {
  const order = PLANT.wear.map((w, i) => [w / PLANT.fanPower[i], i]).sort((a, b) => b[0] - a[0]).map(([, i]) => i);
  const chosen = new Set(order.slice(0, count));
  for (const speed of speedGrid().filter((v) => v > 0)) {
    const r = evaluate(PLANT.wear.map((_, i) => (chosen.has(i) ? speed : 0)), weather);
    if (r.mixed <= PLANT.target) return { count, speed, power: r.power };
  }
  return null;
}

export default function start(root) {
  const rows = [5, 6, 7, 8, 9].map((n) => sameWater(n)).filter(Boolean);
  const best = Math.min(...rows.map((r) => r.power));
  root.replaceChildren(
    h('p', { class: 'panel-title chart-title num' }, 'Power needed for the same 30 °C water'),
    h('div', { class: 'bars--tall' }, bars(rows.map((r) => ({ name: `${r.count} fans at ${Math.round(r.speed * 100)}%`, value: r.power, quiet: r.power !== best })), { unit: ' kW', format: int })),
    h('p', { class: 'chart-note' }, 'With fewer than five fans the water stays too warm, even at full speed.'),
  );
}
