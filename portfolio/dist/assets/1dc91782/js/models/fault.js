// Fault detection for an invented generator: 12 sensors, a model of what healthy looks like,
// and an alarm limit taken from the rarest healthy readings.
// The real project uses autoencoders. This page uses principal component analysis, which follows
// the same idea and learns in a few milliseconds. No DOM here: tests/fault.test.mjs runs it in Node.

/** Repeatable random numbers. */
export function random(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return { next, normal };
}

// Reading at load L (0..1) with the outside air A degrees away from 25 °C, and its noise.
// `limit` is the kind of fixed alarm limit a simple system would use.
export const SENSORS = [
  { id: 'ia', short: 'Phase A', say: 'The phase A current', name: 'Current, phase A', unit: 'A', part: 'alternator', digits: 0, noise: 6, at: (L) => 40 + 620 * L },
  { id: 'ib', short: 'Phase B', say: 'The phase B current', name: 'Current, phase B', unit: 'A', part: 'alternator', digits: 0, noise: 6, limit: 720, at: (L) => 41 + 624 * L },
  { id: 'ic', short: 'Phase C', say: 'The phase C current', name: 'Current, phase C', unit: 'A', part: 'alternator', digits: 0, noise: 6, at: (L) => 39 + 616 * L },
  { id: 'v', short: 'Voltage', say: 'The voltage', name: 'Voltage', unit: 'V', part: 'alternator', digits: 0, noise: 0.8, at: (L) => 401 - 5 * L },
  { id: 'wt', short: 'Windings', say: 'The winding temperature', name: 'Winding temperature', unit: '°C', part: 'alternator', digits: 0, noise: 1.1, at: (L, A) => 40 + 0.9 * A + 60 * L ** 1.4 },
  { id: 'fuel', short: 'Fuel flow', say: 'The fuel flow', name: 'Fuel flow', unit: 'L/h', part: 'injector', digits: 0, noise: 1.5, at: (L) => 22 + 96 * L },
  { id: 'exa', short: 'Left exhaust', say: 'The left exhaust', name: 'Exhaust, left bank', unit: '°C', part: 'injector', digits: 0, noise: 5, at: (L, A) => 300 + 190 * L + 0.7 * A },
  { id: 'exb', short: 'Right exhaust', say: 'The right exhaust', name: 'Exhaust, right bank', unit: '°C', part: 'injector', digits: 0, noise: 5, limit: 580, at: (L, A) => 304 + 188 * L + 0.7 * A },
  { id: 'cool', short: 'Coolant', say: 'The coolant', name: 'Coolant temperature', unit: '°C', part: 'radiator', digits: 0, noise: 0.7, limit: 98, at: (L, A) => 74 + 9 * L + 0.25 * A },
  { id: 'oilp', short: 'Oil pressure', say: 'The oil pressure', name: 'Oil pressure', unit: 'bar', part: 'oil', digits: 1, noise: 0.05, limit: 2.5, at: (L) => 4.9 - 0.6 * L },
  { id: 'oilt', short: 'Oil', say: 'The oil temperature', name: 'Oil temperature', unit: '°C', part: 'radiator', digits: 0, noise: 0.9, at: (L, A) => 82 + 16 * L + 0.3 * A },
  { id: 'vib', short: 'Vibration', say: 'The vibration', name: 'Vibration', unit: 'mm/s', part: 'injector', digits: 1, noise: 0.12, at: (L) => 2.2 + 1.6 * L },
];
const N = SENSORS.length;
const at = (id) => SENSORS.findIndex((s) => s.id === id);

/** What each fault does to the readings once it has fully developed. */
export const FAULTS = {
  radiator: { name: 'Radiator', long: 'Blocked radiator', shift: () => ({ cool: 13, oilt: 9, wt: 2 }) },
  injector: { name: 'Injector', long: 'Worn injector', shift: () => ({ exb: 62, exa: 6, fuel: 5, vib: 0.8 }) },
  alternator: { name: 'Phase cable', long: 'Loose phase cable', shift: (L) => ({ ib: 40 + 110 * L, ia: -12, wt: 7 }) },
  oil: { name: 'Oil pump', long: 'Worn oil pump', shift: () => ({ oilp: -1.3, oilt: 3, vib: 0.2 }) },
};

/** One set of readings. `grown` is how far the fault has developed, 0..1. */
export function readings(load, air, rng, fault = null, grown = 0) {
  const x = SENSORS.map((s) => s.at(load, air) + s.noise * rng.normal());
  if (fault) for (const [id, by] of Object.entries(FAULTS[fault].shift(load))) x[at(id)] += by * grown;
  return x;
}

/** Eigenvalues and eigenvectors of a symmetric matrix (Jacobi rotations), largest first. */
export function eigen(m) {
  const n = m.length;
  const a = m.map((r) => r.slice());
  const v = m.map((_, i) => m.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] ** 2;
    if (off < 1e-18) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-15) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) [a[k][p], a[k][q]] = [c * a[k][p] - s * a[k][q], s * a[k][p] + c * a[k][q]];
        for (let k = 0; k < n; k++) [a[p][k], a[q][k]] = [c * a[p][k] - s * a[q][k], s * a[p][k] + c * a[q][k]];
        for (let k = 0; k < n; k++) [v[k][p], v[k][q]] = [c * v[k][p] - s * v[k][q], s * v[k][p] + c * v[k][q]];
      }
    }
  }
  const order = a.map((_, i) => i).sort((i, j) => a[j][j] - a[i][i]);
  return { values: order.map((i) => a[i][i]), vectors: order.map((i) => v.map((r) => r[i])) };
}

/**
 * Fits the tail of the healthy scores with a generalised Pareto distribution
 * (peaks over threshold, probability-weighted moments) and returns a function
 * that says how likely a healthy generator is to score this high.
 */
export function tail(scores, share = 0.1) {
  const sorted = [...scores].sort((a, b) => a - b);
  const n = sorted.length;
  const cut = sorted[Math.floor(n * (1 - share))];
  const over = sorted.filter((s) => s > cut).map((s) => s - cut);
  const m = over.length;
  const a0 = over.reduce((a, b) => a + b, 0) / m;
  const a1 = over.reduce((a, y, i) => a + y * (1 - (i + 0.65) / m), 0) / m;
  // A negative shape would claim that rarer readings are impossible. Zero is the careful choice.
  const shape = Math.min(0.4, Math.max(0, 2 - a0 / (a0 - 2 * a1)));
  const scale = a0 * (1 - shape);
  const p = (x) => {
    if (x <= cut) {
      let lo = 0;
      let hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (sorted[mid] < x) lo = mid + 1;
        else hi = mid;
      }
      return Math.max(share, 1 - lo / n);
    }
    const z = 1 + (shape * (x - cut)) / scale;
    const s = Math.abs(shape) < 1e-6 ? Math.exp(-(x - cut) / scale) : z > 0 ? z ** (-1 / shape) : 0;
    return Math.max(1e-12, (m / n) * s);
  };
  return Object.assign(p, { cut, shape, scale });
}

/** Learns what healthy looks like from readings at many loads and air temperatures. */
export function learn({ samples = 1500, parts = 2, seed = 7 } = {}) {
  const rng = random(seed);
  const data = Array.from({ length: samples }, () => readings(0.25 + 0.8 * rng.next(), -12 + 26 * rng.next(), rng));
  const mean = SENSORS.map((_, i) => data.reduce((a, r) => a + r[i], 0) / samples);
  const sd = SENSORS.map((_, i) => Math.sqrt(data.reduce((a, r) => a + (r[i] - mean[i]) ** 2, 0) / (samples - 1)));
  const z = data.map((r) => r.map((v, i) => (v - mean[i]) / sd[i]));
  const cov = SENSORS.map((_, i) => SENSORS.map((__, j) => z.reduce((a, r) => a + r[i] * r[j], 0) / (samples - 1)));
  const { values, vectors } = eigen(cov);
  const kept = values.slice(0, parts).reduce((a, b) => a + b, 0) / N;

  // t2: how far along the healthy pattern (load, weather). q: how far away from the pattern.
  // Each direction is measured against its own healthy spread.
  const measure = (row) => {
    let t2 = 0;
    let q = 0;
    vectors.forEach((axis, k) => {
      const t = axis.reduce((s, w, i) => s + w * row[i], 0);
      if (k < parts) t2 += (t * t) / values[k];
      else q += (t * t) / values[k];
    });
    return { q, t2 };
  };
  const healthy = z.map(measure);
  const pq = tail(healthy.map((m) => m.q));
  const pt = tail(healthy.map((m) => m.t2));
  const scale = (x) => x.map((v, i) => (v - mean[i]) / sd[i]);

  /** Scores one set of readings. `rarity` 4 means one healthy reading in 10,000 looks this odd. */
  function score(x) {
    const m = measure(scale(x));
    // Fisher's method: two probabilities become one score with a chi-squared law, 4 degrees of freedom.
    const f = -2 * (Math.log(pq(m.q)) + Math.log(pt(m.t2)));
    return { ...m, rarity: -Math.log10(Math.exp(-f / 2) * (1 + f / 2)) };
  }

  /**
   * Finds the sensors behind an alarm. It removes the sensor that fits the others worst,
   * looks again, and stops as soon as the sensors that are left look healthy together.
   */
  function explain(x) {
    const v = scale(x);
    const left = SENSORS.map((_, i) => i);
    const blamed = [];
    while (blamed.length < 5) {
      const inv = inverse(left.map((i) => left.map((j) => cov[i][j])));
      const r = inv.map((row) => row.reduce((s, w, k) => s + w * v[left[k]], 0));
      const distance = r.reduce((s, w, k) => s + w * v[left[k]], 0);
      if (distance < left.length + 3.6 * Math.sqrt(2 * left.length)) break;
      const evidence = r.map((w, k) => (w * w) / inv[k][k]);
      const worst = evidence.indexOf(Math.max(...evidence));
      blamed.push({ i: left[worst], evidence: evidence[worst] });
      left.splice(worst, 1);
    }
    if (!blamed.length) return [];
    const inv = inverse(left.map((i) => left.map((j) => cov[i][j])));
    const weights = inv.map((row) => row.reduce((s, w, k) => s + w * v[left[k]], 0));
    const all = blamed.reduce((s, b) => s + b.evidence, 0);
    return blamed.map(({ i, evidence }) => {
      const usual = left.reduce((s, j, k) => s + cov[i][j] * weights[k], 0);
      const { id, name, say, unit, part, digits, limit } = SENSORS[i];
      return { id, name, say, unit, part, digits, limit, value: x[i], expected: mean[i] + sd[i] * usual, share: evidence / all };
    });
  }
  return { score, explain, kept, pq, pt, samples };
}

/** Inverse of a small matrix (Gauss-Jordan with pivoting). */
export function inverse(m) {
  const n = m.length;
  const a = m.map((r, i) => [...r, ...r.map((_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    for (let k = 0; k < 2 * n; k++) a[c][k] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c || !a[r][c]) continue;
      const f = a[r][c];
      for (let k = 0; k < 2 * n; k++) a[r][k] -= f * a[c][k];
    }
  }
  return a.map((r) => r.slice(n));
}

export const LIMIT = 4; // one healthy reading in 10,000
export const HOLD = 4; // readings in a row before the alarm

/** Follows one generator over time. */
export function watch(model, seed = 21) {
  const rng = random(seed);
  const st = { load: 0.6, target: 0.6, air: 6, fault: null, grown: 0, was: null, over: 0, under: 0, alarm: false, last: null, recent: [] };
  return Object.assign(st, {
    step() {
      st.load += clampStep(st.target - st.load, 0.05) + 0.006 * rng.normal();
      st.load = Math.min(1.03, Math.max(0.27, st.load));
      st.grown = st.fault ? Math.min(1, st.grown + 0.025) : Math.max(0, st.grown - 0.25);
      const x = readings(st.load, st.air, rng, st.fault ?? st.was, st.grown);
      const r = model.score(x);
      st.over = r.rarity > LIMIT ? st.over + 1 : 0;
      st.under = r.rarity < LIMIT * 0.6 ? st.under + 1 : 0;
      if (st.over >= HOLD) st.alarm = true;
      if (st.under >= HOLD) st.alarm = false;
      // Average the evidence over a few readings, so the named sensors don't flicker.
      st.recent = r.rarity > LIMIT * 0.6 ? [...st.recent.slice(-5), model.explain(x)] : [];
      const sum = new Map();
      for (const list of st.recent) for (const w of list) sum.set(w.id, (sum.get(w.id) ?? 0) + w.share / st.recent.length);
      const now = st.recent[st.recent.length - 1] ?? [];
      const why = now.map((w) => ({ ...w, share: sum.get(w.id) })).sort((a, b) => b.share - a.share);
      st.last = { ...r, why, load: st.load, readings: x };
      return st.last;
    },
    set(fault) {
      if (!fault && st.fault) st.was = st.fault;
      if (fault && fault !== st.fault) st.grown = 0;
      st.fault = fault;
    },
  });
}
const clampStep = (d, m) => Math.min(m, Math.max(-m, d));

/** Which part to look at: the part with the most evidence against it. */
export function suspect(why) {
  const sum = {};
  for (const w of why) sum[w.part] = (sum[w.part] ?? 0) + w.share;
  return Object.keys(sum).sort((a, b) => sum[b] - sum[a])[0] ?? null;
}
