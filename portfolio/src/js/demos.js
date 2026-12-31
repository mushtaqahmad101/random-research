// Starts the live demos. Every element with data-demo="name" is filled by demos/name.js,
// but only when it is about to be seen, so pages open fast.
import { whenNear } from './ui.js';

const start = async (el) => {
  if (el.dataset.state) return;
  el.dataset.state = 'loading';
  try {
    const demo = await import(`./demos/${el.dataset.demo}.js`);
    demo.default(el);
    el.dataset.state = 'ready';
  } catch (error) {
    el.dataset.state = 'failed';
    el.innerHTML = "<p>This demo couldn't load. Please reload the page to try again.</p>";
    console.error(error);
  }
};

const tabs = [...document.querySelectorAll('[role=tab]')];
const panel = (tab) => document.getElementById(tab.getAttribute('aria-controls'));

for (const el of document.querySelectorAll('[data-demo]')) {
  if (!el.closest('[role=tabpanel]')) whenNear(el, () => start(el));
}

if (tabs.length) {
  const box = tabs[0].closest('section');
  const show = (tab) => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      panel(t).classList.toggle('is-on', on);
    }
    start(panel(tab).querySelector('[data-demo]'));
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => show(tab));
    tab.addEventListener('keydown', (e) => {
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      const next = tabs[(to + tabs.length) % tabs.length];
      show(next);
      next.focus();
    });
  });
  whenNear(box, () => start(document.querySelector('[role=tabpanel].is-on [data-demo]')));

  // Links such as #try-chat open the right tab, on this page and from other pages
  const follow = () => {
    const tab = tabs.find((t) => `#${t.getAttribute('aria-controls')}` === location.hash);
    if (!tab) return;
    show(tab);
    box.scrollIntoView();
    tab.focus({ preventScroll: true });
  };
  addEventListener('hashchange', follow);
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#try-"]');
    if (link && link.hash === location.hash) {
      e.preventDefault();
      follow();
    }
  });
  follow();
}
