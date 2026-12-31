// A small cooling plant: moist-air physics, a Merkel tower model and an exact optimiser.
// The plant is invented. The equations are the standard textbook ones.
// Pure functions only, no DOM, so tests/plant.test.mjs can run it in Node.

const P_ATM = 101.325; // kPa
const CP_W = 4.186; // kJ/kg K

/** Saturation vapour pressure in kPa (Magnus). */
export const pSat = (t) => 0.61094 * Math.exp((17.625 * t) / (t + 243.04));

/** Humidity ratio in kg water per kg dry air. rh is 0..1. */
export const humidityRatio = (t, rh) => {
  const pv = Math.min(rh * pSat(t), P_ATM * 0.9);
  return (0.62198 * pv) / (P_ATM - pv);
};

/** Enthalpy of moist air in kJ per kg dry air. */
export const enthalpy = (t, w) => 1.006 * t + w * (2501 + 1.86 * t);

const hSat = (t) => enthalpy(t, humidityRatio(t, 1));

/** Thermodynamic wet-bulb temperature by bisection. */
export function wetBulb(t, rh) {
  const w = humidityRatio(t, rh);
  const h = enthalpy(t, w);
  let lo = -20;
  let hi = t;
  for (let k = 0; k < 40; k++) {
    const m = (lo + hi) / 2;
    const ws = humidityRatio(m, 1);
    if (enthalpy(m, ws) - (ws - w) * CP_W * m > h) hi = m;
    else lo = m;
  }
  return (lo + hi) / 2;
}

/** Highest humidity that still happens outdoors: dew point stays at or below 29 °C. */
export const maxHumidity = (t) => Math.min(0.95, pSat(29) / pSat(t));

const CHEB = [0.1, 0.4, 0.6, 0.9];

/** Merkel number needed to cool water from tIn to tOut (four-point Chebyshev rule). */
export function merkelNeeded(tIn, tOut, lg, hAir) {
  const dt = tIn - tOut;
  let sum = 0;
  for (const x of CHEB) {
    const drive = hSat(tOut + x * dt) - (hAir + CP_W * lg * x * dt);
    if (drive <= 0.05) return Infinity;
    sum += 1 / drive;
  }
  return ((CP_W * dt) / 4) * sum;
}

/** Temperature of the water leaving one tower. */
export function outletTemperature(tIn, me, lg, hAir, wb) {
  if (tIn <= wb + 0.05) return tIn;
  let lo = wb;
  let hi = tIn;
  for (let k = 0; k < 24; k++) {
    const m = (lo + hi) / 2;
    if (merkelNeeded(tIn, m, lg, hAir) > me) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

/** Nine invented towers. `wear` is how well each one still cools: 1 is as new. */
export const PLANT = {
  target: 30, // °C, water sent back to the plant
  range: 8, // °C, heat the plant adds to the water
  fanPower: [30, 37, 26, 33, 28, 41, 25, 35, 30], // kW at full speed; older motors use more
  fixedPower: 0.4, // kW as soon as a fan runs
  minSpeed: 0.25,
  c: 1.72, // tower characteristic: Me = c * wear * (L/G)^-0.6
  lg: 0.95, // water to air ratio at full speed
  natural: 0.13, // draught that is left with the fan off
  wear: [1.0, 0.86, 1.08, 0.94, 1.03, 0.8, 1.1, 0.9, 0.98],
};

/** Off, then 25 % to 100 % in steps of 2.5 %. */
export const speedGrid = (plant = PLANT) => {
  const g = [0];
  for (let s = plant.minSpeed; s < 1.0001; s += 0.025) g.push(Math.round(s * 1000) / 1000);
  return g;
};

/** Power of fan i. Air flow follows speed, power follows speed cubed: slowing down pays. */
export const fanKw = (s, i = 0, plant = PLANT) => (s > 0 ? plant.fixedPower + (plant.fanPower[i] - plant.fixedPower) * s ** 3 : 0);

/**
 * Finds the fan speeds that use the least power and still reach the target.
 * This is a multiple-choice knapsack: each tower picks one speed, every speed brings
 * some cooling and costs some power. Dynamic programming over the cooling still
 * needed gives the exact best choice on the grid, with no guessing.
 *
 * @param {{temp:number, humidity:number, target?:number, range?:number, out?:boolean[]}} weather
 */
export function optimise(weather, plant = PLANT) {
  const { temp, humidity } = weather;
  const target = weather.target ?? plant.target;
  const range = weather.range ?? plant.range;
  const out = weather.out ?? [];
  const live = plant.wear.map((_, i) => i).filter((i) => !out[i]);
  const share = live.length ? 1 / live.length : 0;
  const load = plant.wear.length * share; // water per working tower, 1 = all towers work
  const wb = wetBulb(temp, humidity);
  const hAir = enthalpy(temp, humidityRatio(temp, humidity));
  const tHot = target + range;
  const grid = speedGrid(plant);

  // Water temperature of every tower at every speed.
  const leaving = plant.wear.map((wear, i) =>
    out[i]
      ? null
      : grid.map((s) => {
          const lg = (plant.lg * load) / Math.sqrt(s * s + plant.natural ** 2);
          return outletTemperature(tHot, plant.c * wear * lg ** -0.6, lg, hAir, wb);
        }),
  );

  const BIN = 0.01; // °C of cooling in the mixed water
  const need = Math.round(range / BIN);
  const full = grid.length - 1;
  const best = live.reduce((sum, i) => sum + Math.floor(((tHot - leaving[i][full]) * share) / BIN), 0);
  const reachable = live.length > 0 && best >= need;
  const pick = plant.wear.map((_, i) => (out[i] ? 0 : full));

  if (reachable) {
    let cost = new Float64Array(need + 1).fill(Infinity);
    cost[0] = 0;
    const choice = [];
    for (const i of live) {
      const next = new Float64Array(need + 1).fill(Infinity);
      const took = new Int16Array(need + 1).fill(-1);
      const from = new Int32Array(need + 1);
      for (let o = 0; o <= full; o++) {
        // Rounded down, so the plan is never too optimistic.
        const gain = Math.floor(((tHot - leaving[i][o]) * share) / BIN);
        const kw = fanKw(grid[o], i, plant);
        for (let j = 0; j <= need; j++) {
          if (cost[j] === Infinity) continue;
          const to = Math.min(need, j + gain);
          const c = cost[j] + kw;
          if (c < next[to] - 1e-9) {
            next[to] = c;
            took[to] = o;
            from[to] = j;
          }
        }
      }
      choice.push({ took, from });
      cost = next;
    }
    let j = need;
    for (let k = live.length - 1; k >= 0; k--) {
      pick[live[k]] = choice[k].took[j];
      j = choice[k].from[j];
    }
  }

  const speeds = pick.map((o, i) => (out[i] ? 0 : grid[o]));
  const cold = pick.map((o, i) => (out[i] ? null : leaving[i][o]));
  const mixed = live.length ? live.reduce((s, i) => s + cold[i] * share, 0) : tHot;
  return {
    speeds,
    cold,
    mixed,
    hot: tHot,
    wetBulb: wb,
    reachable,
    power: speeds.reduce((s, v, i) => s + fanKw(v, i, plant), 0),
    fullPower: live.reduce((s, i) => s + fanKw(1, i, plant), 0),
    fullMixed: live.length ? live.reduce((s, i) => s + leaving[i][full] * share, 0) : tHot,
  };
}

/** Water temperature and power for any set of fan speeds, without optimising. */
export function evaluate(speeds, weather, plant = PLANT) {
  const { temp, humidity } = weather;
  const wb = wetBulb(temp, humidity);
  const hAir = enthalpy(temp, humidityRatio(temp, humidity));
  const tHot = (weather.target ?? plant.target) + (weather.range ?? plant.range);
  const cold = speeds.map((s, i) => {
    const lg = plant.lg / Math.sqrt(s * s + plant.natural ** 2);
    return outletTemperature(tHot, plant.c * plant.wear[i] * lg ** -0.6, lg, hAir, wb);
  });
  return { cold, mixed: cold.reduce((a, b) => a + b, 0) / cold.length, power: speeds.reduce((a, s, i) => a + fanKw(s, i, plant), 0) };
}

/** Lowest single speed for all fans that still reaches the target, or full speed if none does. */
export function oneSpeed(weather, plant = PLANT) {
  for (const s of speedGrid(plant)) {
    if (evaluate(plant.wear.map(() => s), weather, plant).mixed <= (weather.target ?? plant.target)) return s;
  }
  return 1;
}

/** Weather over one day: warmest at 15:00, and humidity falls as the air warms up. */
export function dayWeather(hour, { low, high, dew }) {
  const wave = 0.5 + 0.5 * Math.cos(((hour - 15) / 24) * 2 * Math.PI);
  const temp = low + (high - low) * wave ** 1.15;
  const humidity = Math.min(0.97, pSat(dew) / pSat(temp));
  return { temp, humidity };
}
