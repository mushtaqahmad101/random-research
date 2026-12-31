// The chat demo: conversation, charts and the "how I got this" trail.
import { ANALYSES, answer, makeFactory, periodDates } from '../models/energy.js';
import { bars, columns, dec, h, int, numbers, still } from '../ui.js';

export default function start(root, { open = true, first = 'Which department used the most last week?' } = {}) {
  const factory = makeFactory();
  let last = null;
  const log = h('div', { class: 'chat__log', tabindex: '0', 'aria-label': 'Conversation' });
  const next = h('div', { class: 'chat__next', role: 'group', 'aria-label': 'Questions to try' });
  const input = h('input', { type: 'text', id: 'question', autocomplete: 'off', enterkeyhint: 'send', maxlength: '160', placeholder: 'Your own question' });
  const form = h('form', { class: 'chat__form', 'aria-label': 'Ask the demo factory' }, h('label', { class: 'sr', for: 'question' }, 'Your question about the factory'), input, h('button', { class: 'btn', type: 'submit' }, 'Ask'));
  root.replaceChildren(
    h('div', { class: 'panel chat' }, h('div', { class: 'chat__head' }, h('span', { class: 'chat__mark', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('div', {}, h('p', { class: 'panel-title num' }, 'Demo factory'), h('p', {}, 'Four departments, 100 days of invented readings'))), log, next, form),
  );

  function chartFor(c, text) {
    if (!c) return null;
    const note = c.note ? h('p', { class: 'chat__note' }, c.note) : null;
    if (c.type === 'bars') return [note, bars(c.items, { unit: c.unit && ` ${c.unit}`, signed: c.signed, format: c.money ? (v) => `$${int(v)}` : int })];
    const table = numbers('Show the numbers', ['When', c.unit], c.items.map((d) => [d.long ?? d.name, c.unit === 'kW' ? dec(d.value) : int(d.value)]));
    return [h('p', { class: 'chat__note' }, c.note ?? `${c.unit} per day`), columns(c.items, { unit: c.unit, label: text }), table];
  }

  function trail(a) {
    const { analysis, departments, period, assumed } = a.plan;
    const rows = [
      ['Understood', analysis === 'list_departments' ? 'a question about the meters themselves' : [departments.length ? departments.join(' and ') : 'the whole plant', period ? periodDates(period, factory) : a.plan.tomorrow ? 'tomorrow' : 'the next 7 days'].join(', ') + (assumed ? ' (you gave no period, so I used this one)' : '')],
      ['Chose', [h('code', {}, analysis), `, one of the ${Object.keys(ANALYSES).length} analyses it is allowed to use`]],
      ['Checked', a.read ? 'The analysis is on the list, and the readings cover the period' : 'The analysis is on the list'],
      ['Calculated', a.read ? `${int(a.read)} hourly readings, added up by ordinary code` : 'Nothing, the list of meters was enough'],
    ];
    return h('details', { class: 'trail', open }, h('summary', {}, 'How I got this'), h('dl', {}, rows.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))));
  }

  /** Sets the measured values in an answer apart: 11,285 kWh, 43%. */
  function strong(text) {
    return text.split(/((?:\$)?\d[\d,.]*\d*\s?(?:kWh|kW|%))/).map((part, i) => (i % 2 ? h('b', {}, part) : part));
  }

  function chips(list) {
    next.replaceChildren(...list.slice(0, 3).map((q) => h('button', { type: 'button', class: 'choice', onclick: () => ask(q) }, q)));
  }

  function ask(question, quiet = false) {
    const a = answer(question, factory, last);
    if (a.plan) last = a.plan;
    const mine = h('p', { class: 'chat__me' }, h('span', { class: 'sr' }, 'You asked: '), question);
    const text = [a.plan?.period?.note, a.text].filter(Boolean).join(' ');
    const reply = h('div', { class: 'chat__bot' }, h('p', {}, strong(text)), chartFor(a.chart, text), a.kind === 'answer' ? trail(a) : null);
    log.append(mine, reply);
    chips(a.next ?? (a.options?.length ? a.options : ['Which department used the most last week?', 'Were there any unusual days?', 'What will we use next week?']));
    if (!quiet) log.scrollTo({ top: mine.offsetTop - log.offsetTop - 14, behavior: still ? 'auto' : 'smooth' });
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) {
      input.focus();
      return;
    }
    input.value = '';
    ask(q);
  });

  ask(first, true);
  chips(['Were there any unusual days?', 'Why was Wednesday so high?', 'How much do we use at night?']);
  log.setAttribute('role', 'log');
  return { ask };
}
