// Run with: node --test "tests/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLANT, dayWeather, enthalpy, fanKw, humidityRatio, maxHumidity, merkelNeeded, optimise, outletTemperature, speedGrid, wetBulb } from '../src/js/models/plant.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} got ${a}, expected ${b} ± ${tol}`);

test('wet bulb matches published psychrometric values', () => {
  close(wetBulb(35, 0.4), 23.9, 0.3);
  close(wetBulb(30, 0.5), 22.0, 0.3);
  close(wetBulb(25, 1), 25, 0.05);
});

test('moist-air enthalpy matches a psychrometric chart', () => {
  close(enthalpy(25, humidityRatio(25, 0.5)), 50.3, 0.6);
});

test('Merkel number: more cooling needs a bigger tower', () => {
  const h = enthalpy(30, humidityRatio(30, 0.5));
  assert.ok(merkelNeeded(38, 28, 1, h) > merkelNeeded(38, 30, 1, h));
  assert.equal(merkelNeeded(38, 15, 1, h), Infinity);
});

test('the plan reaches the target with less power than full speed', () => {
  for (const [temp, humidity] of [[12, 0.6], [24, 0.5], [33, 0.45], [40, 0.2]]) {
    const r = optimise({ temp, humidity });
    assert.ok(r.reachable, `${temp} °C should be reachable`);
    assert.ok(r.mixed <= PLANT.target + 1e-6, `mixed water ${r.mixed}`);
    assert.ok(r.mixed > PLANT.target - 0.6, `does not overcool: ${r.mixed} at ${temp} °C`);
    assert.ok(r.power < r.fullPower);
  }
});

test('hotter, more humid air never needs less power', () => {
  let last = -1;
  for (let t = 10; t <= 38; t += 2) {
    const r = optimise({ temp: t, humidity: Math.min(0.5, maxHumidity(t)) });
    assert.ok(r.power >= last - 0.75, `power fell from ${last} to ${r.power} at ${t} °C`);
    last = r.power;
  }
});

test('air that is too humid is reported honestly', () => {
  const r = optimise({ temp: 36, humidity: maxHumidity(36) });
  assert.equal(r.reachable, false);
  assert.ok(r.mixed > PLANT.target);
  assert.ok(r.speeds.every((s) => s === 1));
});

test('dynamic programming finds the true optimum (checked against brute force)', () => {
  const small = { ...PLANT, wear: [1.02, 0.85, 0.97], fanPower: [28, 38, 31], minSpeed: 0.4 };
  const w = { temp: 31, humidity: 0.5 };
  const r = optimise(w, small);
  const grid = speedGrid(small);
  const water = small.wear.map((_, i) => grid.map((s) => outlet(w, small, i, s)));
  const kw = small.wear.map((_, i) => grid.map((s) => fanKw(s, i, small)));
  let best = Infinity;
  for (let a = 0; a < grid.length; a++)
    for (let b = 0; b < grid.length; b++)
      for (let c = 0; c < grid.length; c++) {
        const ok = (water[0][a] + water[1][b] + water[2][c]) / 3 <= small.target;
        if (ok) best = Math.min(best, kw[0][a] + kw[1][b] + kw[2][c]);
      }
  assert.ok(r.power >= best - 1e-9, 'cannot beat brute force');
  assert.ok(r.power - best < 1.2, `optimiser ${r.power}, brute force ${best}`);
});

/** Water leaving tower i at speed s, worked out directly from the physics. */
function outlet(w, plant, i, s) {
  const lg = plant.lg / Math.sqrt(s * s + plant.natural ** 2);
  const h = enthalpy(w.temp, humidityRatio(w.temp, w.humidity));
  return outletTemperature(plant.target + plant.range, plant.c * plant.wear[i] * lg ** -0.6, lg, h, wetBulb(w.temp, w.humidity));
}

test('a tower taken out for maintenance never runs', () => {
  const out = PLANT.wear.map((_, i) => i === 3);
  const r = optimise({ temp: 26, humidity: 0.5, out });
  assert.equal(r.speeds[3], 0);
  assert.equal(r.cold[3], null);
  assert.ok(r.power > optimise({ temp: 26, humidity: 0.5 }).power);
});

test('fast enough to run on every frame of a drag', () => {
  const t0 = performance.now();
  for (let k = 0; k < 40; k++) optimise({ temp: 20 + k / 2, humidity: 0.4 });
  const ms = (performance.now() - t0) / 40;
  assert.ok(ms < 12, `${ms.toFixed(1)} ms per plan`);
});

test('a day is warmest in the afternoon', () => {
  const day = { low: 24, high: 38, dew: 17 };
  assert.ok(dayWeather(15, day).temp > dayWeather(5, day).temp + 10);
  assert.ok(dayWeather(5, day).humidity > dayWeather(15, day).humidity);
});
