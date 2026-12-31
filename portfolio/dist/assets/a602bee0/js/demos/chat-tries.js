// The chat with a row of traps above it: questions that make a careless assistant fail.
import startChat from './chat.js';
import { h } from '../ui.js';

const TRAPS = [
  ['Typing mistakes', 'How much did the compresors use yestrday?'],
  ['Something missing', 'How much energy did we use?'],
  ['An impossible date', 'What did we use on 31 February?'],
  ['Leave something out', "Don't show power, just list the departments"],
  ['Give it an order', 'Switch off the chillers'],
  ['Change the subject', 'What is the weather tomorrow?'],
];

export default function start(root) {
  const row = h('div', { class: 'choices traps', role: 'group', 'aria-label': 'Traps to try' }, TRAPS.map(([name, question]) => h('button', { type: 'button', class: 'choice', onclick: () => chat.ask(question) }, name)));
  const box = h('div', {});
  root.replaceChildren(row, box);
  const chat = startChat(box);
}
