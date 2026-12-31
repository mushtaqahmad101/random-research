// The brain of the chat demo: an invented factory, a planner that reads questions with rules,
// a checker and a short list of analyses. No language model here, so nothing leaves the browser.
// Pure functions, no DOM: tests/energy.test.mjs runs them in Node.

export const DEPARTMENTS = [
  { id: 'compressors', name: 'Compressors', words: ['compressor', 'compressors', 'compressed'] },
  { id: 'chillers', name: 'Chillers', words: ['chiller', 'chillers', 'cooling'] },
  { id: 'packaging', name: 'Packaging', words: ['packaging', 'packing'] },
  { id: 'lighting', name: 'Lighting', words: ['light', 'lights', 'lighting'] },
];
const IDS = DEPARTMENTS.map((d) => d.id);
const nameOf = (id) => DEPARTMENTS.find((d) => d.id === id).name;
const PRICE = 0.14; // invented price per kWh
const HISTORY = 100; // days of readings
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** The only analyses the planner may choose. Anything else is refused. */
export const ANALYSES = {
  total_use: 'Energy used in a period',
  department_split: 'Which department used how much',
  compare_periods: 'One period against the one before',
  daily_trend: 'Energy used day by day',
  peak_load: 'The hour with the highest load',
  night_use: 'Energy used between 22:00 and 06:00',
  unusual_days: 'Days far away from their usual level',
  explain_day: 'What made one day different',
  cost: 'What the energy cost',
  forecast: 'What to expect in the next 7 days',
  list_departments: 'Which departments have meters',
};

const int = (v) => new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 }).format(v);
const pct = (v) => `${Math.round(Math.abs(v) * 100)}%`;
const sum = (list) => list.reduce((a, b) => a + b, 0);
const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const rnd = (n) => {
  const s = Math.sin(n * 91.7 + 47.3) * 24634.6345;
  return s - Math.floor(s);
};

// ------------------------------------------------------------------ the invented factory

/** Hourly readings for the last 100 days. days[0] is yesterday. */
export function makeFactory(today = new Date()) {
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const weekdayBack = (wd, least) => {
    for (let b = least; ; b++) if (new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() - b).getDay() === wd) return b;
  };
  const faultDay = weekdayBack(3, 2); // a Wednesday with compressors running too hard
  const leftOn = weekdayBack(0, 8); // a Sunday when the compressors were left on
  const days = [];
  for (let back = 1; back <= HISTORY; back++) {
    const date = new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() - back);
    const closed = date.getDay() === 0;
    const swing = 1 + (rnd(back) - 0.5) * 0.05;
    const use = { compressors: [], chillers: [], packaging: [], lighting: [] };
    for (let hour = 0; hour < 24; hour++) {
      const shift = !closed && hour >= 6 && hour < 22;
      const n = (k) => 1 + (rnd(back * 31 + hour * 7 + k * 1009) - 0.5) * 0.14;
      const noon = Math.exp(-(((hour - 15) / 5) ** 2));
      let air = shift ? 88 : closed ? 21 : 34;
      if (back === faultDay && hour >= 10 && hour < 22) air *= 1.6;
      if (back === leftOn) air = 66;
      use.compressors.push(air * swing * n(1));
      use.chillers.push((shift ? 52 + 30 * noon : 27 + 6 * noon) * (1 + 0.06 * Math.sin(back / 9)) * n(2));
      use.packaging.push((shift ? 46 : 3.5) * swing * n(3));
      use.lighting.push((shift ? 13 : 4.5) * n(4));
    }
    days.push({ back, date, use });
  }
  return { today: midnight, days };
}

const dayTotal = (day, ids = IDS) => sum(ids.map((id) => sum(day.use[id])));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
export const dayName = (d) => `${cap(WEEKDAYS[d.getDay()])} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
const shortDay = (d) => `${cap(WEEKDAYS[d.getDay()]).slice(0, 3)} ${d.getDate()}`;

// ------------------------------------------------------------------ reading the question

const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** Edit distance, so small typing mistakes still match. */
export function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// Words the planner knows. A longer word that is not on the list but almost matches one is a typing mistake.
const KNOWN = new Set(
  `${DEPARTMENTS.flatMap((d) => d.words).join(' ')} ${WEEKDAYS.join(' ')} ${WEEKDAYS.join('s ')}s ${MONTHS.join(' ').toLowerCase()}
  yesterday today tomorrow weekend week weeks month months night nights overnight daily day days hour hours last past previous
  compare compared comparison against versus difference changed higher lower highest lowest biggest largest smallest least more less most
  unusual unusually strange normal anomaly anomalies abnormal problem problems wrong spike spikes waste wasted
  peak demand maximum busiest forecast predict prediction expect trend chart graph average total usage used uses energy power electricity
  consumption consume consumed cost costs money spend spent expensive price bill bills department departments meter meters machine machines
  breakdown split share shares which where when what there their these those would could should about after before other think thing
  explain reason happened caused list names light lights`.split(/\s+/),
);
const spell = (word) => {
  if (word.length < 5 || KNOWN.has(word) || /\d/.test(word)) return word;
  let best = null;
  let gap = 9;
  for (const k of KNOWN) {
    if (k.length < 6 || Math.abs(k.length - word.length) > 2) continue; // short words are too easy to mix up: match, March
    const d = distance(word, k);
    if (d < gap) [best, gap] = [k, d];
  }
  return best && gap <= (best.length > 7 ? 2 : 1) ? best : word;
};
const clean = (t) => t.replace(/[^a-z0-9$%' ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').map(spell);

/**
 * Takes out what the question does not want. "Don't show power, just list the departments" keeps
 * the second half, and "everything except the chillers" remembers what to leave out.
 */
function leaveOut(raw) {
  let without = '';
  const wanted = raw
    .replace(/\bnot (normal|usual)\b/g, 'unusual')
    .replace(/\b(?:without|except(?: for)?|excluding|not counting|apart from|other than|(?:do not|don't|dont) (?:include|count)|leave out|leaving out|ignore|ignoring|minus)\b([^,.;?!]*)/g, (_, what) => {
      without += ` ${what}`;
      return ' ';
    })
    .replace(/\b(?:do not|don't|dont|not|never|no need (?:for|to))\b[^,.;?!]*?(?=[,.;?!]|\b(?:but|just|only|instead)\b|$)/g, ' ');
  return { wanted, without };
}

const MONTH = `(${MONTHS.join('|').toLowerCase()})`;
const NTH = '(\\d{1,2})(?:st|nd|rd|th)?';
const RANGE = new RegExp(`\\b${NTH} (?:and |to |until |till )?${NTH}(?: of)? ${MONTH}\\b`);
const DAY_MONTH = new RegExp(`\\b${NTH}(?: of)? ${MONTH}\\b`);
const TWO_MONTHS = new RegExp(`\\b${NTH}(?: of)? ${MONTH}(?: \\d{4})? (?:and |to |until |till )(?:the )?${NTH}(?: of)? ${MONTH}\\b`);
const YEAR = new RegExp(`\\b${MONTH}(?: (?:the )?${NTH})? (\\d{4})\\b`, 'g');
// "Tuesday 8 December" and "December 8" both become "8 december", "December 1 to 10" becomes "1 to 10 december"
const DAY_NAME = new RegExp(`\\b(?:${WEEKDAYS.join('|')})s? (?=(?:the )?\\d{1,2}(?:st|nd|rd|th)?\\b|${MONTH} (?:the )?\\d{1,2}(?:st|nd|rd|th)?\\b)`, 'g');
const NOT_AFTER_DAY = '(?<!\\b\\d{1,2}(?:st|nd|rd|th)? (?:of )?)';
const MONTH_DAYS = new RegExp(`${NOT_AFTER_DAY}\\b${MONTH} (?:the )?${NTH} (?:and |to |until |till )?${NTH}\\b(?!(?: of)? ${MONTH})`, 'g');
const MONTH_DAY = new RegExp(`${NOT_AFTER_DAY}\\b${MONTH} (?:the )?${NTH}\\b`, 'g');
const sameOrder = (text) => text.replace(DAY_NAME, '').replace(MONTH_DAYS, '$2 to $3 $1').replace(MONTH_DAY, '$2 $1');
const MONTH_ONLY = new RegExp(`(?:\\b(in|for|during|of|last) )?\\b${MONTH}\\b`);

/** Calendar dates: "5 December", "1 to 10 December", "in November". Always the latest one that has passed. */
function readCalendar(asked, today) {
  const found = findDates(sameOrder(asked), today);
  if (!found || found.bad) return found;
  const yearOf = (b) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - b).getFullYear();
  const years = [...asked.matchAll(YEAR)].map((m) => Number(m[3]));
  if (years.some((y) => y !== yearOf(found.from) && y !== yearOf(found.to))) return { bad: `I only have readings for the last ${HISTORY} days.` };
  return found;
}

function findDates(text, today) {
  const back = (d) => Math.round((today - d) / 864e5);
  const at = (day, month) => {
    const m = MONTHS.findIndex((x) => x.toLowerCase() === month);
    let d = new Date(today.getFullYear(), m, day);
    if (d >= today) d = new Date(today.getFullYear() - 1, m, day);
    return d.getMonth() === m && d.getDate() === Number(day) ? d : null;
  };
  const two = text.match(TWO_MONTHS);
  if (two) {
    const [a, b] = [at(two[1], two[2]), at(two[3], two[4])];
    if (!a || !b) return { bad: `${cap(two[a ? 4 : 2])} doesn't have that many days.` };
    if (a > b) return { bad: 'The first date is after the second one.' };
    const name = `${a.getDate()} ${cap(two[2])} to ${b.getDate()} ${cap(two[4])}`;
    return { from: back(a), to: back(b), when: `from ${name}`, title: name };
  }
  const range = text.match(RANGE);
  const pair = text.match(DAY_MONTH);
  if (range) {
    const [a, b] = [at(range[1], range[3]), at(range[2], range[3])];
    if (!a || !b) return { bad: `${cap(range[3])} doesn't have that many days.` };
    if (a > b) return { bad: 'The first date is after the second one.' };
    return { from: back(a), to: back(b), when: `from ${a.getDate()} to ${b.getDate()} ${cap(range[3])}`, title: `${a.getDate()} to ${b.getDate()} ${cap(range[3])}` };
  }
  if (pair) {
    const [, day, month] = pair;
    const d = at(day, month);
    if (!d) return { bad: `${cap(month)} doesn't have a day ${day}.` };
    if (/\bsince\b|\b(?:to|until|till) (?:today|yesterday|now)\b/.test(text)) return { from: back(d), to: 1, when: `since ${dayName(d)}`, title: `Since ${dayName(d)}` };
    return { from: back(d), to: back(d), when: `on ${dayName(d)}`, title: dayName(d) };
  }
  const only = text.match(MONTH_ONLY);
  if (only && (only[2] !== 'may' || only[1])) {
    const m = MONTHS.findIndex((x) => x.toLowerCase() === only[2]);
    const year = today.getFullYear() - (m > today.getMonth() ? 1 : 0);
    const first = back(new Date(year, m, 1));
    if (first < 1) return { bad: `${MONTHS[m]} has only just started, so there are no full days yet.` };
    const end = Math.max(1, back(new Date(year, m + 1, 0)));
    const part = m === today.getMonth();
    const name = MONTHS[m];
    if (first > HISTORY && end <= HISTORY) return { from: HISTORY, to: end, when: `in ${name}`, title: name, note: `My readings only cover the last part of ${name}.` };
    return { from: first, to: end, when: part ? `in ${name} so far` : `in ${name}`, title: part ? `${name} so far` : name };
  }
  return null;
}

/** Finds the time range. `back` counts days: 1 is yesterday. */
export function readPeriod(text, today) {
  const dow = today.getDay();
  const range = (from, to, when, title) => ({ from, to, when, title: title ?? cap(when) });
  const back = (d) => Math.round((today - d) / 864e5);
  const oneDay = (b, name) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - b);
    return range(b, b, name ?? `on ${dayName(d)}`, dayName(d));
  };
  const dated = readCalendar(text, today);
  if (dated) return dated;
  if (/\b(day before yesterday)\b/.test(text)) return oneDay(2);
  if (/\blast night\b/.test(text)) return { ...oneDay(1, 'yesterday'), note: 'My readings end at midnight, so I used yesterday.' };
  if (/\byesterday\b/.test(text)) return oneDay(1, 'yesterday');
  if (/\b(today|right now|currently|this morning|now)\b/.test(text)) return { live: true };
  const n = text.match(/\b(?:last|past|previous)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(day|week|month)s?\b/);
  if (n) {
    const count = NUMBERS[n[1]] ?? Number(n[1]);
    const len = count * { day: 1, week: 7, month: 30 }[n[2]];
    return len === 1 ? oneDay(1, 'yesterday') : range(len, 1, `in the last ${len} days`, `Last ${len} days`);
  }
  if (/\b(last|previous) weekend\b|\bweekend\b/.test(text)) {
    const sunday = dow === 0 ? 7 : dow;
    return range(sunday + 1, sunday, 'last weekend', 'Last weekend');
  }
  const wd = WEEKDAYS.findIndex((d) => new RegExp(`\\b${d}s?\\b`).test(text));
  if (wd >= 0) return oneDay(((dow - wd + 6) % 7) + 1);
  if (/\bthis week\b/.test(text)) {
    const since = (dow + 6) % 7;
    if (since) return range(since, 1, 'this week so far', 'This week so far');
    return { ...range(7, 1, 'last week', 'Last week'), note: 'This week has only just started, so I used last week.' };
  }
  if (/\b(last|previous) week\b/.test(text)) {
    const monday = ((dow + 6) % 7) + 7;
    return range(monday, monday - 6, 'last week', 'Last week');
  }
  if (/\bpast week\b|\bweek\b/.test(text) && !/\bnext week\b/.test(text)) return range(7, 1, 'in the last 7 days', 'Last 7 days');
  if (/\bthis month\b/.test(text) && today.getDate() > 1) return range(today.getDate() - 1, 1, 'this month so far', 'This month so far');
  if (/\b(last|previous) month\b|\bthis month\b/.test(text)) {
    const first = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const end = new Date(today.getFullYear(), today.getMonth(), 0);
    return range(back(first), back(end), `in ${MONTHS[first.getMonth()]}`, MONTHS[first.getMonth()]);
  }
  if (/\bmonth\b/.test(text)) return range(30, 1, 'in the last 30 days', 'Last 30 days');
  return null;
}

const NOT_HERE = ['boiler', 'boilers', 'furnace', 'pump', 'pumps', 'office', 'offices', 'canteen', 'warehouse', 'generator', 'generators', 'conveyor', 'conveyors', 'solar', 'oven', 'ovens', 'kitchen', 'welding', 'laundry'];

function readDepartments(words) {
  const found = [];
  for (const d of DEPARTMENTS) if (words.some((w) => d.words.includes(w))) found.push(d.id);
  const missing = words.filter((w) => NOT_HERE.includes(w));
  return { found, missing };
}

// Things people may ask about that these meters don't measure.
const OTHER_TOPICS = ['weather', 'temperature', 'rain', 'water', 'gas', 'steam', 'co2', 'carbon', 'emissions', 'production', 'staff', 'salary', 'voltage', 'harmonics', 'news', 'football', 'cricket', 'president', 'joke', 'poem', 'song', 'recipe', 'movie', 'stocks', 'bitcoin', 'password'];
const COMMAND = /^(?:please |can you |could you |would you |just )*(?:switch|turn|shut|stop|start|restart|reset|delete|remove|send|email|order|buy|book|call|open|close|increase|raise|set)\b/;
const SAVING = /\b(?:save|saving|savings|reduce|cut|lower)\b(?! than)/;

// Pattern, analysis, weight. The highest total wins.
const HINTS = [
  [/\b(?:list|names?|how many)\b.{0,24}\b(?:departments?|areas?|meters?|machines?)\b|\b(?:what|which) (?:departments|areas|meters|machines|data|readings) (?:are|do|does|is|have|exist)\b|^(?:just |only |give me |show me |the )*names?$/, 'list_departments', 6],
  [/\bwhy\b|\breason\b|\bwhat caused\b|\bexplain\b|\bwhat happened\b/, 'explain_day', 5],
  [/\bcompare[ds]?\b|\bversus\b|\bvs\b|\bagainst\b|\bdifference\b|\bchanged?\b|\bup or down\b|\bbetter or worse\b|\b(more|less|higher|lower|better|worse)\b.{0,16}\bthan\b|\bcompared\b|\bcomparison\b/, 'compare_periods', 4],
  [/\bunusual\b|\banomal\w*|\bstrange\b|\bodd\b|\babnormal\b|\bspikes?\b|\bwrong\b|\bproblems?\b|\bstand out\b|\bwast\w+|\bunusually\b|\bbroken\b|\bfault\w*|\bfailing\b|\bleaks?\b/, 'unusual_days', 4],
  [/\bpeak\b|\bmaximum\b|\bmax\b|\bbusiest\b|\bhighest (load|demand|hour|power)\b|\bdemand\b|\bhourly\b|\bhour by hour\b|\bby hour\b|\bwhich hour\b|\bwhat time\b/, 'peak_load', 4],
  [/\bnights?\b|\bovernight\b|\bafter hours\b|\bout of hours\b|\bwhile (we are|we're) closed\b|\bidle\b/, 'night_use', 4],
  [/\bcosts?\b|\bspen[dt]\b|\bbills?\b|\bmoney\b|\bpay\b|\bexpensive\b|\bdollars?\b|\$/, 'cost', 4],
  [/\bforecast\b|\bpredict\w*|\bexpect\b|\bnext (week|7 days|month)\b|\btomorrow\b|\bwill we\b/, 'forecast', 5],
  [/\b(which|what) day\b|\b(highest|lowest|biggest|busiest|quietest) day\b/, 'daily_trend', 4],
  [/\btrend\b|\b(each|per|every|by) day\b|\bdaily\b|\bday by day\b|\bover time\b|\bgraph\b|\bchart\b|\bplot\b/, 'daily_trend', 3],
  [/\bwhich (department|area|part|machine|one)s?\b|\bbreak ?down\b|\bsplit\b|\bshares?\b|\bby department\b|\beach department\b|\bbiggest\b|\blargest\b|\bthe most\b|\btop\b|\bwho used\b|\bleast\b|\bsmallest\b|\blowest\b/, 'department_split', 3],
  [/\baverage\b|\bon average\b/, 'total_use', 4],
  [/\bhow much\b|\btotal\b|\bconsum\w+|\bus(e|ed|age)\b|\benergy\b|\bkwh\b|\belectricity\b|\bpower\b/, 'total_use', 1],
];
const NEEDS_PERIOD = ['total_use', 'cost'];
const DEFAULT_PERIOD = {
  department_split: { from: 30, to: 1, when: 'in the last 30 days', title: 'Last 30 days' },
  daily_trend: { from: 14, to: 1, when: 'in the last 14 days', title: 'Last 14 days' },
  peak_load: { from: 7, to: 1, when: 'in the last 7 days', title: 'Last 7 days' },
  night_use: { from: 7, to: 1, when: 'in the last 7 days', title: 'Last 7 days' },
  unusual_days: { from: 30, to: 1, when: 'in the last 30 days', title: 'Last 30 days' },
};

/**
 * Turns a question into a plan, a question back, or an honest "I can't".
 * `last` is the plan before, so "and the chillers?" works.
 */
export function plan(question, factory, last = null) {
  const { wanted, without } = leaveOut(question.toLowerCase().replace(/[’`´]/g, "'"));
  const words = clean(wanted);
  const text = words.join(' ');
  const say = (kind, t, options = []) => ({ kind, text: t, options });
  const base = question.replace(/[?.!\s]+$/, '');

  // Small talk, requests to act, and topics the meters know nothing about
  const no = () => say('cannot', "I can't answer that from the energy readings, so I won't guess. Here is what I can do:", ['Which department used the most last week?', 'Were there any unusual days?', 'What will we use next week?']);
  if (!text) return without ? no() : say('ask', 'Type a question about energy use, or pick one below.');
  if (/^(hi|hello|hey|salam|assalam\w*)\b/.test(text) && words.length < 5) return say('ask', 'Hello. Ask me anything about how this factory uses energy.');
  if (/^(thanks|thank you|great|ok|okay|nice)\b/.test(text) && words.length < 5) return say('ask', "You're welcome. What else would you like to know?");
  if (/\bwhat can you\b|\bhelp\b|\bwhat do you know\b|\bwho are you\b|\bare you (an |a )?(ai|robot|bot|real|human|chatgpt)\b/.test(text)) {
    return say('ask', `This small demo reads questions with fixed rules and can run ${Object.keys(ANALYSES).length} analyses: totals, split by department, comparisons, trends, peaks, night use, unusual days, reasons, cost, a forecast and the list of departments.`);
  }
  if (COMMAND.test(text)) return say('cannot', "I can only read the meters. I can't switch or change anything in the factory.", ['How much do we use at night?', 'Were there any unusual days?']);
  const topic = words.find((w) => OTHER_TOPICS.includes(w));
  if (topic) return say('cannot', `I only have energy readings here, nothing about ${topic}. These questions work:`, ['Which department used the most last week?', 'Were there any unusual days?', 'What will we use next week?']);
  if (SAVING.test(text) && /\b(how|where|what|can|should|could|ways?|ideas?|tips?)\b/.test(text)) return say('ask', "That decision is yours, but these questions show where energy may be wasted:", ['How much do we use at night?', 'Were there any unusual days?', 'Which department used the most last week?']);

  const { found, missing } = readDepartments(words);
  const dropped = readDepartments(clean(without)).found;
  if (missing.length) return say('cannot', `There is no meter for "${missing[0]}" in this factory. The departments are compressors, chillers, packaging and lighting.`, ['Which department used the most last week?']);
  // "without the chillers last week": the period may stand in the part that is left out
  const period = readPeriod(text, factory.today) ?? (dropped.length ? readPeriod(clean(without).join(' '), factory.today) : null);
  if (period?.bad) return say('ask', `${period.bad} Which period do you mean?`, ['How much did we use yesterday?', 'How much did we use last week?']);

  const score = {};
  for (const [re, id, w] of HINTS) if (re.test(text)) score[id] = (score[id] ?? 0) + w;
  let analysis = Object.keys(score).sort((a, b) => score[b] - score[a])[0] ?? null;
  // "Compare chillers and lighting" sets two departments side by side. "… with the week before" does not.
  if (analysis === 'compare_periods' && found.length > 1 && !/\bbefore\b|\bprevious\b|\bearlier\b/.test(text)) analysis = 'department_split';

  let follow = false;
  if (!analysis || (analysis === 'total_use' && last && words.length < 7 && /\b(and|what about|how about|same)\b/.test(text))) {
    if (last && (last.period ? found.length || period : last.analysis === 'forecast' && found.length && !period)) {
      analysis = last.analysis;
      follow = true;
    } else if (found.length && period) analysis = 'total_use';
    else if (found.length) return say('ask', `What would you like to know about ${list(found)}?`, [`How much did the ${found[0]} use last week?`, `Show the ${found[0]} day by day`]);
    else if (period && !period.live && words.length < 5) analysis = 'total_use';
    else return no();
  }
  if (analysis === 'list_departments') return { kind: 'run', analysis, departments: [], period: null, assumed: false };
  if (period?.live) return say('ask', 'The readings run until midnight last night. Shall I use yesterday?', [question.replace(/\b(today|right now|currently|this morning|now)\b/i, 'yesterday')]);

  let when = period;
  if (follow) when = period ?? last.period;
  if (without.trim() && !dropped.length) return say('ask', 'I can leave out whole departments, but nothing else yet.', ['How much did we use last week without the chillers?', 'Were there any unusual days?']);
  if (!when && NEEDS_PERIOD.includes(analysis)) return say('ask', 'For which period?', ['yesterday', 'last week', 'in the last 30 days'].map((p) => `${base} ${p}?`));
  if (!when && analysis === 'compare_periods') when = { ...readPeriod('last week', factory.today), guess: true };
  if (analysis === 'explain_day' && (!when || when.from !== when.to)) {
    const odd = unusual(factory, 30).slice(0, 3);
    return say('ask', 'Which day do you mean? These stand out most:', odd.map((d) => `Why was ${dayName(d.day.date)} different?`));
  }
  const kept = dropped.length ? (found.length ? found : IDS).filter((id) => !dropped.includes(id)) : found;
  if (dropped.length && !kept.length) return say('ask', 'That leaves no department. Which ones do you want to see?', ['Which department used the most last week?']);
  const departments = kept.length ? kept : follow ? last.departments : [];
  return {
    kind: 'run',
    analysis,
    departments,
    period: when ?? DEFAULT_PERIOD[analysis] ?? null,
    assumed: when?.guess ?? (!when && !!DEFAULT_PERIOD[analysis]),
    ...(analysis === 'department_split' && /\b(least|smallest|lowest)\b/.test(text) && { least: true }),
    ...(analysis === 'forecast' && { period: null, tomorrow: /\btomorrow\b/.test(text), money: !!score.cost, far: /\bnext (month|year)\b/.test(text) }),
  };
}

/** Second look at every plan before anything is calculated. Returns a problem, or null. */
export function check(p) {
  if (!(p.analysis in ANALYSES)) return 'That analysis is not on the list.';
  if (p.departments.some((id) => !IDS.includes(id))) return 'One of the departments does not exist.';
  if (p.analysis === 'forecast' || p.analysis === 'list_departments') return null;
  if (!p.period) return 'A period is missing.';
  if (p.period.from > HISTORY || p.period.to < 1 || p.period.from < p.period.to) return `I only have readings for the last ${HISTORY} days.`;
  return null;
}

// ------------------------------------------------------------------ the analyses

const pickDays = (f, p) => f.days.filter((d) => d.back <= p.from && d.back >= p.to);

/** Usual level of a weekday: the median of the same weekday in the eight weeks before, or null when there are too few. */
function usual(factory, day, ids = IDS) {
  const same = [];
  for (let k = 1; k <= 8; k++) {
    const d = factory.days[day.back - 1 + 7 * k];
    if (d) same.push(dayTotal(d, ids));
  }
  return same.length > 2 ? median(same) : null;
}

function unusual(factory, span, ids = IDS) {
  return factory.days
    .filter((d) => d.back <= span)
    .map((day) => {
      const normal = usual(factory, day, ids);
      return { day, normal, off: normal ? dayTotal(day, ids) / normal - 1 : 0 };
    })
    .filter((d) => Math.abs(d.off) > 0.12)
    .sort((a, b) => Math.abs(b.off) - Math.abs(a.off));
}

/** Runs a checked plan. Only ordinary arithmetic happens here. */
export function run(p, factory) {
  const ids = p.departments.length ? p.departments : IDS;
  const all = !p.departments.length;
  const who = all ? 'The plant' : ids.length === 1 ? `${{ packaging: 'Packaging', lighting: 'Lighting' }[ids[0]] ?? 'The ' + ids[0]}` : cap(list(ids));
  const them = who.startsWith('The ') ? who.replace('The', 'the') : who[0].toLowerCase() + who.slice(1); // inside a sentence
  const days = p.period ? pickDays(factory, p.period) : [];
  const total = sum(days.map((d) => dayTotal(d, ids)));
  const read = days.length * 24 * ids.length;
  const per = p.period;
  const columns = (list, mark = () => false) => ({ type: 'columns', unit: 'kWh', items: list.map((d) => ({ name: shortDay(d.date), long: dayName(d.date), value: dayTotal(d, ids), mark: mark(d) })) });
  const split = (list, days_ = days, hours = null) =>
    list.map((id) => ({ id, name: nameOf(id), value: sum(days_.map((d) => (hours ? sum(d.use[id].filter((_, h) => hours(h))) : sum(d.use[id])))) })).sort((a, b) => b.value - a.value);

  switch (p.analysis) {
    case 'total_use': {
      const part = all ? '' : `, ${pct(total / sum(days.map((d) => dayTotal(d))))} of the whole plant`;
      let text = `${who} used ${int(total)} kWh ${per.when}${part}.`;
      if (days.length === 1) {
        const normal = usual(factory, days[0], ids);
        const off = total / normal - 1;
        if (!normal) text += ' There are too few weeks before it to say what is usual.';
        else text += Math.abs(off) < 0.05 ? ` That is normal for a ${cap(WEEKDAYS[days[0].date.getDay()])}.` : ` That is ${pct(off)} ${off > 0 ? 'above' : 'below'} a usual ${cap(WEEKDAYS[days[0].date.getDay()])}.`;
        return { text, read, chart: ids.length > 1 ? { type: 'bars', unit: 'kWh', items: split(ids) } : null, next: [...(normal ? [`Why was ${dayName(days[0].date)} different?`] : []), 'Were there any unusual days?', 'Compare last week with the week before'].slice(0, 2) };
      }
      text += ` That is about ${int(total / days.length)} kWh a day.`;
      return { text, read, chart: days.length <= 31 ? columns(days.slice().reverse()) : null, next: ['Which department used the most last week?', 'Were there any unusual days?'] };
    }
    case 'department_split': {
      const some = ids.length > 1 ? ids : IDS; // one department alone is still shown among all four
      const items = split(some);
      const sumUp = sum(items.map((d) => d.value));
      const lead = p.least ? items[items.length - 1] : items[0];
      const text =
        some.length === 2
          ? `${items[0].name} used more ${per.when}: ${int(items[0].value)} kWh against ${int(items[1].value)} kWh for ${items[1].id}.`
          : `${lead.name} used the ${p.least ? 'least' : 'most'} ${per.when}: ${int(lead.value)} kWh, which is ${pct(lead.value / sumUp)} of the total.`;
      return {
        text,
        read: days.length * 24 * some.length,
        chart: { type: 'bars', unit: 'kWh', items },
        next: [`Compare ${lead.id} last week with the week before`, `How much do the ${lead.id} use at night?`],
      };
    }
    case 'compare_periods': {
      const len = per.from - per.to + 1;
      const week = /^this week/.test(per.when); // compared with the same weekdays, not with a weekend
      const shift = len === 1 || week ? 7 : len;
      const before = factory.days.filter((d) => d.back <= per.from + shift && d.back >= per.to + shift);
      if (before.length < len) return { text: `I don't have enough readings before that period to compare it.`, read: 0, next: ['Compare last week with the week before'] };
      const was = sum(before.map((d) => dayTotal(d, ids)));
      const off = total / was - 1;
      const name = week ? `the same ${len === 1 ? 'day' : 'days'} last week` : len === 1 ? `the ${cap(WEEKDAYS[days[0].date.getDay()])} before` : len === 7 ? 'the week before' : `the ${len} days before`;
      let text = Math.abs(off) < 0.01 ? `${who} used about the same ${per.when} as ${name}: ${int(total)} kWh against ${int(was)} kWh.` : `${who} used ${pct(off)} ${off > 0 ? 'more' : 'less'} ${per.when} than ${name}: ${int(total)} kWh against ${int(was)} kWh.`;
      if (all && Math.abs(off) >= 0.01) {
        const moves = IDS.map((id) => ({ id, by: sum(days.map((d) => sum(d.use[id]))) - sum(before.map((d) => sum(d.use[id]))) })).sort((a, b) => (off > 0 ? b.by - a.by : a.by - b.by));
        text += ` The biggest change is in ${moves[0].id}: ${moves[0].by > 0 ? '+' : '−'}${int(Math.abs(moves[0].by))} kWh.`;
      }
      return { text, read: read * 2, chart: { type: 'bars', unit: 'kWh', items: [{ name: per.title, value: total }, { name: cap(name), value: was, quiet: true }] }, next: ['Were there any unusual days?', 'What did last week cost?'] };
    }
    case 'daily_trend': {
      const list = days.slice().reverse();
      const ranked = days.slice().sort((a, b) => dayTotal(b, ids) - dayTotal(a, ids));
      const [top, low] = [ranked[0], ranked[ranked.length - 1]];
      if (days.length === 1) return run({ ...p, analysis: 'total_use' }, factory);
      return {
        text: `${who} used the most on ${dayName(top.date)} (${int(dayTotal(top, ids))} kWh) and the least on ${dayName(low.date)} (${int(dayTotal(low, ids))} kWh).${low.date.getDay() === 0 ? ' The factory is closed on Sundays.' : ''}`,
        read,
        chart: columns(list, (d) => d === top),
        next: [`Why was ${dayName(top.date)} different?`, 'What will we use next week?'],
      };
    }
    case 'peak_load': {
      let best = { kw: -1 };
      for (const d of days) for (let hr = 0; hr < 24; hr++) {
        const kw = sum(ids.map((id) => d.use[id][hr]));
        if (kw > best.kw) best = { kw, d, hr };
      }
      const hh = (x) => `${String(x).padStart(2, '0')}:00`;
      let text = `The highest hour ${per.when} was ${dayName(best.d.date)}, ${hh(best.hr)} to ${hh(best.hr + 1)}: ${int(best.kw)} kW.`;
      if (all) {
        const lead = IDS.map((id) => ({ id, v: best.d.use[id][best.hr] })).sort((a, b) => b.v - a.v)[0];
        text += ` ${nameOf(lead.id)} made up ${pct(lead.v / best.kw)} of it.`;
      }
      return {
        text,
        read,
        chart: { type: 'columns', unit: 'kW', note: `${dayName(best.d.date)}, hour by hour`, items: Array.from({ length: 24 }, (_, hr) => ({ name: hr % 6 === 0 ? hh(hr) : '', long: `${hh(hr)} to ${hh(hr + 1)}`, value: sum(ids.map((id) => best.d.use[id][hr])), mark: hr === best.hr })) },
        next: [`Why was ${dayName(best.d.date)} different?`, 'How much do we use at night?'],
      };
    }
    case 'night_use': {
      const night = (h) => h >= 22 || h < 6;
      const items = split(ids, days, night);
      const used = sum(items.map((d) => d.value));
      let text = `Between 22:00 and 06:00, ${them} used ${int(used)} kWh ${per.when}. That is ${pct(used / total)} of ${all ? 'everything' : ids.length > 1 || ids[0].endsWith('ers') || ids[0].endsWith('ors') ? 'their total' : 'its total'}.`;
      if (all) text += ` ${items[0].name} are the largest part, although no shift is running.`;
      return { text, read, chart: items.length > 1 ? { type: 'bars', unit: 'kWh', items } : { type: 'bars', unit: 'kWh', items: [{ name: 'At night', value: used }, { name: 'During the shifts', value: total - used, quiet: true }] }, next: ['What did last week cost?', 'Which department used the most last week?'] };
    }
    case 'unusual_days': {
      const list = unusual(factory, per.from, ids).filter((d) => d.day.back >= per.to);
      const known = days.filter((d) => usual(factory, d, ids)).length;
      if (!known) return { text: `I can't tell ${per.when}: there are too few weeks before it to say what is usual.`, read, next: ['Were there any unusual days?', 'Which department used the most last week?'] };
      const name = (d) => `${dayName(d.day.date)}, ${pct(d.off)} ${d.off > 0 ? 'above' : 'below'} usual`;
      const text = list.length
        ? `${list.length === 1 ? 'One day stands' : `${cap(Object.keys(NUMBERS)[list.length - 1] ?? String(list.length))} days stand`} out ${per.when}: ${list.slice(0, 3).map(name).join('; ')}.`
        : `No day stands out ${per.when}. Every day ${known < days.length ? 'that I can compare ' : ''}was within 12% of its usual level.`;
      return { text, read, chart: days.length > 1 && days.length <= 40 ? columns(days.slice().reverse(), (d) => list.some((x) => x.day === d)) : null, next: list.length ? list.slice(0, 2).map((d) => `Why was ${dayName(d.day.date)} different?`) : ['What will we use next week?'] };
    }
    case 'explain_day': {
      const day = days[0];
      const normal = usual(factory, day);
      const used = dayTotal(day);
      if (!normal) return { text: `${dayName(day.date)} used ${int(used)} kWh. There are too few weeks before it to say what is usual, so I can't explain it.`, read: 24 * IDS.length, next: ['Were there any unusual days?', 'Compare last week with the week before'] };
      const off = used / normal - 1;
      const parts = IDS.map((id) => ({ id, name: nameOf(id), value: sum(day.use[id]) - usual(factory, day, [id]) })).sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
      const lead = parts[0];
      if (Math.abs(off) < 0.05) return { text: `${dayName(day.date)} was a normal day: ${int(used)} kWh, within ${pct(Math.max(0.01, Math.abs(off)))} of a usual ${cap(WEEKDAYS[day.date.getDay()])}.`, read: 24 * IDS.length * 9, next: ['Were there any unusual days?'] };
      // The hours in which that department was furthest from its own usual
      const hourly = day.use[lead.id].map((v, h) => v - median(Array.from({ length: 8 }, (_, k) => factory.days[day.back - 1 + 7 * (k + 1)]?.use[lead.id][h]).filter((x) => x != null)));
      const big = Math.max(...hourly.map(Math.abs)) * 0.5;
      const hours = hourly.map((v, h) => (Math.abs(v) > big ? h : -1)).filter((h) => h >= 0);
      const from = hours[0];
      const to = hours[hours.length - 1] + 1;
      const hh = (x) => `${String(x).padStart(2, '0')}:00`;
      return {
        text: `${dayName(day.date)} was ${pct(off)} ${off > 0 ? 'above' : 'below'} a usual ${cap(WEEKDAYS[day.date.getDay()])}. ${lead.name} explain most of it: ${int(Math.abs(lead.value))} kWh ${lead.value > 0 ? 'more' : 'less'} than usual, ${from === 0 && to === 24 ? 'all day long' : `mainly from ${hh(from)} to ${hh(to)}`}.`,
        read: 24 * IDS.length * 9,
        chart: { type: 'bars', unit: 'kWh', signed: true, note: 'Difference from a usual day', items: parts },
        next: ['How much do we use at night?', 'What did last week cost?'],
      };
    }
    case 'cost': {
      return {
        text: `${who === 'The plant' ? 'The energy used' : `The energy for ${them}`} ${per.when} cost about $${int(total * PRICE)}: ${int(total)} kWh at a made-up price of $${PRICE.toFixed(2)}.`,
        read,
        chart: ids.length > 1 ? { type: 'bars', unit: '', money: true, items: split(ids).map((d) => ({ ...d, value: d.value * PRICE })) } : null,
        next: ['Compare last week with the week before', 'How much do we use at night?'],
      };
    }
    case 'forecast': {
      const next = Array.from({ length: 7 }, (_, k) => {
        const date = new Date(factory.today.getFullYear(), factory.today.getMonth(), factory.today.getDate() + k);
        const same = factory.days.filter((d) => d.date.getDay() === date.getDay()).slice(0, 6).map((d) => dayTotal(d, ids));
        return { date, value: median(same), lo: Math.min(...same), hi: Math.max(...same) };
      });
      const day = next[1];
      const mid = p.tomorrow ? day.value : sum(next.map((d) => d.value));
      const round = p.tomorrow ? 10 : 100;
      return {
        text: `${p.far ? 'I can only look 7 days ahead. ' : ''}Expect about ${int(Math.round(mid / round) * round)} kWh for ${them} ${p.tomorrow ? `tomorrow, ${dayName(day.date)}` : 'in the next 7 days'}${p.money ? `, or $${int(mid * PRICE)} at a made-up price of $${PRICE.toFixed(2)} per kWh` : ''}. This takes the middle value of the last six of each weekday, so one odd day doesn't distort it.`,
        read: (p.tomorrow ? 6 : 42) * 24 * ids.length,
        chart: { type: 'columns', unit: 'kWh', items: next.map((d) => ({ name: shortDay(d.date), long: dayName(d.date), value: d.value, mark: p.tomorrow && d === day })) },
        next: ['Were there any unusual days?', 'Which department used the most last week?'],
      };
    }
    case 'list_departments': {
      const first = factory.days[HISTORY - 1].date;
      return {
        text: `There are four departments with meters: compressors, chillers, packaging and lighting. Their readings start on ${dayName(first)}.`,
        read: 0,
        next: ['Which department used the most last week?', 'How much do we use at night?'],
      };
    }
  }
  throw new Error(`No code for ${p.analysis}`);
}

/** "Monday 8 June to Sunday 14 June" */
export function periodDates(p, factory) {
  const at = (b) => dayName(factory.days[b - 1].date);
  return p.from === p.to ? at(p.from) : `${at(p.from)} to ${at(p.to)}`;
}

/** The whole chain for one question. */
export function answer(question, factory, last = null) {
  const p = plan(question, factory, last);
  if (p.kind !== 'run') return p;
  const problem = check(p);
  if (problem) return { kind: 'ask', text: problem, options: ['How much did we use last week?', 'How much did we use in the last 30 days?'] };
  return { ...run(p, factory), kind: 'answer', plan: p };
}
