import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eigen, FAULTS, HOLD, inverse, learn, LIMIT, random, readings, suspect, tail, watch } from '../src/js/models/fault.js';

const model = learn();

test('eigenvectors are right', () => {
  const m = [[4, 1, 0.5], [1, 3, 0.2], [0.5, 0.2, 2]];
  const { values, vectors } = eigen(m);
  assert.ok(values[0] > values[1] && values[1] > values[2]);
  assert.ok(Math.abs(values.reduce((a, b) => a + b) - 9) < 1e-9);
  vectors.forEach((v, k) => m.forEach((row, i) => assert.ok(Math.abs(row.reduce((a, w, j) => a + w * v[j], 0) - values[k] * v[i]) < 1e-8)));
});

test('matrix inverse is right', () => {
  const m = [[4, 1, 0.5], [1, 3, 0.2], [0.5, 0.2, 2]];
  const inv = inverse(m);
  m.forEach((row, i) => m.forEach((_, j) => assert.ok(Math.abs(row.reduce((a, v, k) => a + v * inv[k][j], 0) - (i === j ? 1 : 0)) < 1e-12)));
});

test('one broken sensor is named, with the value it should have', () => {
  const rng = random(4);
  const x = readings(0.7, 5, rng);
  const true_ = x[8];
  x[8] += 14;
  const [first] = model.explain(x);
  assert.equal(first.id, 'cool');
  assert.ok(first.share > 0.9, `share ${first.share}`);
  assert.ok(Math.abs(first.expected - true_) < 2.5, `expected ${first.expected}, true ${true_}`);
  assert.deepEqual(model.explain(readings(0.7, 5, rng)), []);
});

test('tail fit recovers a known distribution', () => {
  const rng = random(3);
  const p = tail(Array.from({ length: 40000 }, () => -Math.log(1 - rng.next())));
  assert.ok(Math.abs(p.shape) < 0.08, `shape ${p.shape}`);
  assert.ok(Math.abs(Math.log10(p(9.21)) + 4) < 0.35, `one in 10,000: ${p(9.21)}`);
});

test('two directions explain healthy readings', () => {
  assert.ok(model.kept > 0.9, `kept ${model.kept}`);
});

test('healthy running at any load gives no alarm', () => {
  let above = 0;
  let alarms = 0;
  let total = 0;
  for (const [k, load] of [0.3, 0.45, 0.6, 0.8, 1.0].entries()) {
    const g = watch(model, 100 + k);
    g.target = load;
    for (const air of [-8, 0, 10]) {
      g.air = air;
      for (let i = 0; i < 2000; i++) {
        const r = g.step();
        total++;
        if (r.rarity > LIMIT) above++;
        if (g.alarm) alarms++;
      }
    }
  }
  assert.equal(alarms, 0, `alarms ${alarms}`);
  assert.ok(above / total < 0.001, `${above} of ${total} single readings above the limit`);
});

test('changing the load alone gives no alarm', () => {
  const g = watch(model, 5);
  const rng = random(9);
  for (let i = 0; i < 4000; i++) {
    if (i % 12 === 0) g.target = 0.3 + 0.7 * rng.next();
    g.step();
    assert.equal(g.alarm, false);
  }
});

test('every fault is found quickly and blamed on the right part', () => {
  for (const fault of Object.keys(FAULTS)) {
    for (const load of [0.35, 0.6, 0.95]) {
      for (let seed = 0; seed < 12; seed++) {
        const g = watch(model, seed);
        g.target = load;
        for (let i = 0; i < 40; i++) g.step();
        g.set(fault);
        let found = -1;
        for (let i = 0; i < 60; i++) {
          g.step();
          if (g.alarm && found < 0) found = i;
        }
        assert.ok(found >= 0 && found < 32, `${fault} at ${load}: found after ${found}`);
        assert.equal(suspect(g.last.why), fault, `${fault} at ${load}, seed ${seed}: ${g.last.why.slice(0, 4).map((w) => `${w.id} ${w.share.toFixed(2)}`)}`);
        g.set(null);
        for (let i = 0; i < 30; i++) g.step();
        assert.equal(g.alarm, false, `${fault} clears after the repair`);
      }
    }
  }
  assert.ok(HOLD > 1);
});

test('learning is fast enough for a page', () => {
  const t = performance.now();
  learn();
  assert.ok(performance.now() - t < 250);
  assert.equal(readings(0.5, 0, random(1)).length, 12);
});
