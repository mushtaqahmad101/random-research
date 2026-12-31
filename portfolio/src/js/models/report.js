// The report demo: invented search data for three kinds of business, cleaned, summed up and
// laid out as slides. A slide is a list of boxes and texts on a 960 x 540 page, so the same
// slides can be drawn on screen (demos/report.js) and saved as a PowerPoint file (pptx.js).

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const int = (v) => new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 }).format(v);
const sum = (list, f = (x) => x) => list.reduce((a, b) => a + f(b), 0);
const signed = (v) => `${v < 0 ? '−' : '+'}${Math.abs(Math.round(v * 100))}%`;

// Search text, page it leads to, views per day, share of views that become clicks, growth
export const CLIENTS = [
  {
    id: 'dental', name: 'Dental clinic', weekend: 0.6, phone: 0.71, goal: 'booking form',
    searches: [['dentist near me', 'Home', 620, 0.071, 0.14], ['teeth whitening cost', 'Teeth whitening', 540, 0.012, 0.03], ['emergency dentist', 'Emergency visits', 310, 0.064, 0.21], ["children's dentist", 'Children', 240, 0.052, 0.06], ['dental implants', 'Implants', 260, 0.024, -0.12], ['dentist open saturday', 'Opening hours', 90, 0.095, 0.08]],
    channels: [0.55, 0.18, 0.12, 0.09, 0.06],
  },
  {
    id: 'bikes', name: 'Bike shop', weekend: 1.35, phone: 0.58, goal: 'checkout',
    searches: [['bike repair near me', 'Repairs', 480, 0.083, -0.04], ['electric bikes', 'Electric bikes', 910, 0.011, 0.18], ['bike service cost', 'Service prices', 260, 0.066, 0.05], ['kids bikes', 'Kids bikes', 380, 0.038, 0.24], ['road bike sale', 'Sale', 330, 0.041, -0.16], ['bike helmet', 'Helmets', 210, 0.022, 0.02]],
    channels: [0.46, 0.21, 0.17, 0.11, 0.05],
  },
  {
    id: 'hotel', name: 'Small hotel', weekend: 1.2, phone: 0.64, goal: 'room search',
    searches: [['hotel near the station', 'Home', 520, 0.058, -0.09], ['family hotel', 'Family rooms', 430, 0.044, 0.12], ['hotel with parking', 'Parking', 280, 0.069, 0.07], ['rooms for tonight', 'Offers', 760, 0.009, -0.03], ['hotel with breakfast', 'Breakfast', 220, 0.051, 0.19], ['quiet hotel', 'Garden rooms', 120, 0.075, 0.1]],
    channels: [0.41, 0.24, 0.19, 0.1, 0.06],
  },
];
const CHANNELS = ['Search', 'Direct', 'Maps', 'Social', 'Other sites'];

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Raw rows as four exports a month would give them: the ranges overlap, so some rows come twice. */
export function collect(client, today = new Date()) {
  const rnd = random(client.id.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), today.getFullYear() * 12 + today.getMonth()));
  const rows = [];
  for (const back of [2, 1]) {
    const first = new Date(today.getFullYear(), today.getMonth() - back, 1);
    const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const days = Array.from({ length }, (_, i) => {
      const date = new Date(first.getFullYear(), first.getMonth(), i + 1);
      const busy = ([0, 6].includes(date.getDay()) ? client.weekend : 1) * (0.88 + 0.24 * rnd());
      return client.searches.map(([search, page, views, rate, growth]) => {
        const seen = Math.round(views * busy * (back === 1 ? 1 + growth : 1) * (0.92 + 0.16 * rnd()));
        return { key: `${first.getMonth()}-${i + 1}-${search}`, back, date, search, page, views: seen, clicks: Math.round(seen * rate * (0.86 + 0.28 * rnd())), place: 3 + 160 * (0.1 - rate) * (0.9 + 0.2 * rnd()) };
      });
    });
    for (const [from, to] of [[0, 9], [7, 17], [15, 25], [23, length]]) for (const day of days.slice(from, to)) rows.push(...day);
  }
  return rows;
}

/** Keeps one row per day and search text. A later export replaces an earlier one. */
export function clean(rows) {
  const kept = new Map(rows.map((r) => [r.key, r]));
  return { rows: [...kept.values()], removed: rows.length - kept.size };
}

/** All numbers the slides need. */
export function summarise(client, rows) {
  const now = rows.filter((r) => r.back === 1);
  const old = rows.filter((r) => r.back === 2);
  const total = (list) => {
    const clicks = sum(list, (r) => r.clicks);
    const views = sum(list, (r) => r.views);
    return { clicks, views, rate: clicks / views, place: sum(list, (r) => r.place * r.views) / views };
  };
  const group = (field) =>
    [...new Set(now.map((r) => r[field]))]
      .map((name) => {
        const a = total(now.filter((r) => r[field] === name));
        const b = total(old.filter((r) => r[field] === name));
        return { name, ...a, change: a.clicks / b.clicks - 1 };
      })
      .sort((a, b) => b.clicks - a.clicks);
  const byDay = [...new Set(now.map((r) => r.date.getDate()))].map((d) => ({ day: d, date: now.find((r) => r.date.getDate() === d).date, clicks: sum(now.filter((r) => r.date.getDate() === d), (r) => r.clicks) }));
  const month = now[0].date;
  const t = total(now);
  const visits = Math.round(t.clicks / client.channels[0]);
  return {
    client,
    month: `${MONTHS[month.getMonth()]} ${month.getFullYear()}`,
    monthName: MONTHS[month.getMonth()],
    before: MONTHS[old[0].date.getMonth()],
    now: t,
    old: total(old),
    byDay,
    searches: group('search'),
    pages: group('page'),
    devices: [['Phone', client.phone], ['Computer', 0.95 - client.phone], ['Tablet', 0.05]].map(([name, share]) => ({ name, share, clicks: Math.round(t.clicks * share) })),
    channels: CHANNELS.map((name, i) => ({ name, share: client.channels[i], visits: Math.round(visits * client.channels[i]) })),
  };
}

// ------------------------------------------------------------------ slides

const C = { ink: '102418', soft: '4E5D53', line: 'DDE4DF', wash: 'F3F6F4', best: '2E6D41', fall: 'C4202A', mark: 'A3B5A9', mist: 'D2DDD6', white: 'FFFFFF', night: '33533F', glow: '59AD70' };
const box = (x, y, w, h, fill) => ({ box: true, x, y, w, h, fill });
const text = (x, y, w, t, size, o = {}) => ({ text: t, x, y, w, size, color: C.ink, bold: false, align: 'left', ...o });

function page(d, n, title, shapes) {
  return {
    title,
    bg: C.white,
    shapes: [text(48, 38, 864, title, 36, { bold: true, head: true }), ...shapes, text(48, 498, 600, `${d.client.name}, ${d.month}. Invented data.`, 15, { color: C.soft }), text(812, 498, 100, String(n), 15, { color: C.soft, align: 'right' })],
  };
}

function rowBars(list, value, label, { hot = -1, y0 = 122, step = 58, left = 330 } = {}) {
  const max = Math.max(...list.map(value));
  const wide = 420;
  return list.flatMap((d, i) => {
    const y = y0 + i * step;
    return [text(48, y + 1, left - 60, d.name, 22), box(left, y, Math.max(3, (wide * value(d)) / max), 30, i === hot ? C.best : C.mark), text(left + Math.max(3, (wide * value(d)) / max) + 12, y + 1, 180, label(d), 22, { bold: true })];
  });
}

/** Turns the numbers into eight slides. Every title states what the numbers say. */
export function makeSlides(d) {
  const up = d.now.clicks / d.old.clicks - 1;
  const best = d.byDay.reduce((a, b) => (b.clicks > a.clicks ? b : a));
  const high = best.clicks * 1.08;
  const colW = 864 / d.byDay.length;
  const grow = [...d.pages].sort((a, b) => b.change - a.change);
  const lost = grow[grow.length - 1];
  const waste = [...d.searches].sort((a, b) => b.views * (0.05 - b.rate) - a.views * (0.05 - a.rate))[0];
  const tiles = [
    ['Clicks', int(d.now.clicks), `${signed(up)} on ${d.before}`],
    ['Times shown', int(d.now.views), `${signed(d.now.views / d.old.views - 1)} on ${d.before}`],
    ['Click rate', `${(d.now.rate * 100).toFixed(1)}%`, `${(d.old.rate * 100).toFixed(1)}% in ${d.before}`],
    ['Average place', d.now.place.toFixed(1), `${d.old.place.toFixed(1)} in ${d.before}`],
  ];
  const cover = d.byDay.map((x, i) => {
    const h = (190 * x.clicks) / high;
    return box(48 + i * colW, 540 - h, colW - 5, h, x === best ? C.glow : C.night);
  });
  return [
    { title: 'Monthly search report', bg: C.ink, shapes: [text(48, 96, 864, 'Monthly search report', 64, { bold: true, head: true, color: C.white }), text(48, 184, 864, `${d.client.name}, ${d.month}`, 30, { color: C.mist }), ...cover] },
    page(d, 2, Math.abs(up) < 0.01 ? `Clicks stayed level in ${d.monthName}` : `Clicks ${up > 0 ? 'rose' : 'fell'} ${Math.abs(Math.round(up * 100))}% in ${d.monthName}`, tiles.flatMap(([name, value, note], i) => {
      const x = 48 + (i % 2) * 444;
      const y = 118 + Math.floor(i / 2) * 184;
      return [box(x, y, 420, 164, C.wash), text(x + 26, y + 20, 370, name, 21, { color: C.soft }), text(x + 26, y + 48, 370, value, 60, { bold: true, head: true }), text(x + 26, y + 122, 370, note, 20, { color: C.soft })];
    })),
    page(d, 3, `The best day was ${DAYS[best.date.getDay()]} the ${best.day}${['th', 'st', 'nd', 'rd'][best.day % 10 < 4 && Math.floor(best.day / 10) !== 1 ? best.day % 10 : 0]}`, [
      text(48, 96, 600, 'Clicks per day', 20, { color: C.soft }),
      ...d.byDay.map((x, i) => box(48 + i * colW, 448 - (300 * x.clicks) / high, colW - 6, (300 * x.clicks) / high, x === best ? C.best : C.mark)),
      text(Math.min(792, Math.max(48, 48 + (best.day - 0.5) * colW - 60)), 448 - (300 * best.clicks) / high - 32, 120, int(best.clicks), 22, { bold: true, align: 'center' }),
      box(48, 448, 864, 2, C.ink),
      ...[1, 8, 15, 22, 29].filter((k) => k <= d.byDay.length).map((k) => text(48 + (k - 1) * colW - 18, 454, colW + 30, String(k), 17, { color: C.soft, align: 'center' })),
    ]),
    page(d, 4, `"${d.searches[0].name}" brings the most clicks`, rowBars(d.searches, (x) => x.clicks, (x) => `${int(x.clicks)}  (${signed(x.change)})`, { hot: 0 })),
    page(d, 5, `The ${grow[0].name} page grew fastest`, [
      text(48, 100, 400, 'Page', 18, { color: C.soft }), text(440, 100, 140, 'Clicks', 18, { color: C.soft, align: 'right' }), text(600, 100, 140, 'Click rate', 18, { color: C.soft, align: 'right' }), text(760, 100, 152, `Against ${d.before}`, 18, { color: C.soft, align: 'right' }),
      ...d.pages.flatMap((x, i) => {
        const y = 134 + i * 56;
        const mark = x === grow[0];
        return [box(48, y, 864, 1.5, C.line), text(48, y + 11, 380, x.name, 23, { bold: mark }), text(440, y + 11, 140, int(x.clicks), 23, { align: 'right', bold: mark }), text(600, y + 11, 140, `${(x.rate * 100).toFixed(1)}%`, 23, { align: 'right', bold: mark }), text(760, y + 11, 152, signed(x.change), 23, { align: 'right', bold: true, color: x.change < -0.05 ? C.fall : C.ink })];
      }),
    ]),
    page(d, 6, `${Math.round(d.devices[0].share * 100)}% of clicks come from phones`, rowBars(d.devices, (x) => x.share, (x) => `${Math.round(x.share * 100)}%`, { hot: 0, y0: 160, step: 92 })),
    page(d, 7, `Search brings ${Math.round(d.channels[0].share * 100)}% of all visits`, rowBars(d.channels, (x) => x.visits, (x) => int(x.visits), { hot: 0, y0: 130, step: 68 })),
    page(d, 8, 'Three things to do next', [
      [`Rewrite the page title for "${waste.name}"`, `It was shown ${int(waste.views)} times, but only ${(waste.rate * 100).toFixed(1)}% clicked.`],
      Math.round(lost.change * 100) < 0 ? [`Find out why the ${lost.name} page lost clicks`, `It fell ${Math.abs(Math.round(lost.change * 100))}% against ${d.before}.`] : [`Give the ${lost.name} page some attention`, `It grew the least of all pages: ${Math.round(lost.change * 100) ? signed(lost.change) : 'almost no change'} against ${d.before}.`],
      [`Test the ${d.client.goal} on a phone first`, `Phones bring ${Math.round(d.devices[0].share * 100)}% of the clicks.`],
    ].flatMap(([a, b], i) => [text(48, 118 + i * 120, 50, String(i + 1), 62, { bold: true, head: true, color: C.best }), text(104, 124 + i * 120, 808, a, 28, { bold: true }), text(104, 166 + i * 120, 808, b, 22, { color: C.soft })])),
  ];
}

/** The whole chain: collect, clean, sum up, draw. */
export function buildReport(client, today = new Date()) {
  const raw = collect(client, today);
  const { rows, removed } = clean(raw);
  const data = summarise(client, rows);
  return { read: raw.length, removed, data, slides: makeSlides(data) };
}
