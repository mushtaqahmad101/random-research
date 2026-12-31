// Runs on every page: menu, day and night colours, glass, copy buttons, printing and the contact form.
import { startGlass } from './glass.js';

const root = document.documentElement;
const $ = (selector, el = document) => el.querySelector(selector);

// Menu on small screens
const menu = $('#menu');
const menuBtn = $('.menu-btn');
const setMenu = (open) => {
  menu.classList.toggle('is-open', open);
  menuBtn.setAttribute('aria-expanded', String(open));
};
menuBtn.addEventListener('click', () => setMenu(!menu.classList.contains('is-open')));
menu.addEventListener('click', (e) => e.target.closest('a') && setMenu(false));
for (const type of ['click', 'focusin']) document.addEventListener(type, (e) => e.target.closest('.top') || setMenu(false));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menu.classList.contains('is-open')) {
    setMenu(false);
    menuBtn.focus();
  }
});

// Day and night. The page remembers a choice, and follows the device until there is one.
const themeBtn = $('.theme');
const saved = {
  get() {
    try {
      return localStorage.getItem('theme');
    } catch {
      return null;
    }
  },
  set(theme) {
    try {
      localStorage.setItem('theme', theme);
    } catch {
      // Private browsing: the choice just isn't remembered.
    }
  },
};
const setTheme = (theme) => {
  root.dataset.theme = theme;
  themeBtn.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'day' : 'night'} colours`);
};
themeBtn.addEventListener('click', () => {
  setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
  saved.set(root.dataset.theme);
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => saved.get() || setTheme(e.matches ? 'dark' : 'light'));
setTheme(root.dataset.theme);

// Reflections in the metal slide with the mouse, or with the page where there is no mouse
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && 'IntersectionObserver' in window) {
  const onScreen = new Set(); // only the metal on the screen is told, so a mouse move never restyles the whole page
  const watch = new IntersectionObserver((seen) => {
    for (const { target, isIntersecting } of seen) onScreen[isIntersecting ? 'add' : 'delete'](target);
    ask();
  });
  for (const el of document.querySelectorAll('.cta .wrap, .tabs, .btn, .round')) if (!el.parentElement.closest('.cta .wrap, .tabs')) watch.observe(el);
  let waiting = false;
  let mouse = null;
  const shine = () => {
    waiting = false;
    const moved = scrollY / innerHeight;
    const mx = (mouse ? mouse.x : 0.5 - 0.5 * Math.cos(moved * 2 + 1)).toFixed(3);
    const my = (0.5 - 0.5 * Math.cos(moved * 1.5 + (mouse ? mouse.y : 0.4) * 1.5)).toFixed(3);
    for (const el of onScreen) {
      el.style.setProperty('--mx', mx);
      el.style.setProperty('--my', my);
    }
  };
  const ask = () => {
    if (!waiting) requestAnimationFrame(shine);
    waiting = true;
  };
  addEventListener('scroll', ask, { passive: true });
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    mouse = { x: e.clientX / innerWidth, y: e.clientY / innerHeight };
    ask();
  }, { passive: true });
}

// Over the silk and other dark things the glass of the menu bar is almost clear. Over a light page it needs its tint
const bar = $('.top');
for (const name of ['edge', 'edge edge--low']) document.body.append(Object.assign(document.createElement('div'), { className: name }));
const dark = [...document.querySelectorAll('main > .night, .card:not(.card--tint) .card__pic, .cta .wrap')];
let asked = 0;
const lookBehind = () => {
  asked = 0;
  const glass = bar.firstElementChild.getBoundingClientRect();
  const middle = glass.top + glass.height / 2;
  let covered = 0;
  for (const el of dark) {
    const r = el.getBoundingClientRect();
    if (r.top < middle && r.bottom > middle) covered += Math.max(0, Math.min(r.right, glass.right) - Math.max(r.left, glass.left));
  }
  bar.classList.toggle('is-clear', covered > glass.width * 0.8);
  root.classList.toggle('is-moved', scrollY > 24);
  root.classList.toggle('is-end', scrollY + innerHeight > root.scrollHeight - 24);
};
for (const type of ['scroll', 'resize']) addEventListener(type, () => (asked ||= requestAnimationFrame(lookBehind)), { passive: true });
lookBehind();

// The edge of a card is brightest next to the mouse
if (matchMedia('(hover: hover)').matches) {
  document.addEventListener('pointermove', (e) => {
    const pane = e.target.closest?.('.card, .skill, .point, .ways-in li, .tiles > div, .figures > div');
    if (!pane) return;
    const box = pane.getBoundingClientRect();
    pane.style.setProperty('--x', `${Math.round(e.clientX - box.left)}px`);
    pane.style.setProperty('--y', `${Math.round(e.clientY - box.top)}px`);
  }, { passive: true });
}

startGlass();

// Soft press: a quick tap is over before the button has gone down, so it stays pressed for at least 0.14 s
document.addEventListener('pointerdown', (e) => {
  const btn = e.button === 0 && e.target.closest?.('.btn, .round, .choice');
  if (!btn) return;
  const since = performance.now();
  btn.classList.add('is-pressed');
  const up = () => {
    for (const type of ['pointerup', 'pointercancel']) removeEventListener(type, up);
    setTimeout(() => btn.classList.remove('is-pressed'), Math.max(0, 140 - (performance.now() - since)));
  };
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, up);
}, { passive: true });

// Copying, with a short answer on the button itself
const say = document.body.appendChild(Object.assign(document.createElement('p'), { className: 'sr' }));
say.setAttribute('aria-live', 'polite');
async function copy(btn, text) {
  let done = true;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    done = false;
  }
  const label = $('span', btn);
  const answer = done ? 'Copied' : 'Copying is blocked in this browser';
  say.textContent = answer;
  btn.classList.toggle('is-done', done);
  if (label) {
    label.dataset.was ??= label.textContent;
    label.textContent = answer;
  }
  clearTimeout(btn.timer);
  btn.timer = setTimeout(() => {
    btn.classList.remove('is-done');
    if (label) label.textContent = label.dataset.was;
    say.textContent = '';
  }, 2400);
  return done;
}
for (const btn of document.querySelectorAll('.copy')) btn.addEventListener('click', () => copy(btn, btn.dataset.copy));

$('[data-print]')?.addEventListener('click', () => print());

// Everything below the first screen arrives once, when the visitor reaches it. Neighbours follow each other with a short delay.
// Without this script, and for visitors who asked for less motion, everything is simply there.
const ARRIVE = `.head, .intro__text > *, .story__text > *, .card, .skill, .index__row, .point, .figures > div, .tiles > div, .flow li, .split > :first-child, .split .prose, .timeline li,
  .faq details, .tabs, .frame, .demo--top, .about-it, .note, .cta .wrap > *, .reach__list > h2, .ways-in li, .form, .foot__grid > *`;
// Where the browser can tie the fade at the edges to scrolling ("edges" in site.css), that is the whole movement and this one is not needed.
if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches && !CSS.supports('animation-timeline: view()')) {
  // A clock takes "here" away again, not the end of the animation: even where animations are paused, nothing can stay invisible,
  // and afterwards the element is as if nothing had happened, so its own hover effects work.
  const show = (el) => {
    el.classList.remove('soon');
    el.classList.add('here');
    setTimeout(() => el.classList.remove('here'), 2400);
  };
  const eye = new IntersectionObserver(
    (seen) => {
      let place = 0; // only what is on the screen queues up, so after a jump the visible things come first
      for (const { isIntersecting, boundingClientRect: box, target } of seen) {
        if (!isIntersecting) continue;
        eye.unobserve(target);
        target.style.setProperty('--wait', `${box.bottom > 0 ? Math.min(place++, 7) * 65 : 0}ms`);
        show(target);
      }
    },
    { rootMargin: '99999px 0px -4% 0px' }, // what lies above the screen counts as reached, so a quick jump skips nothing
  );
  for (const el of document.querySelectorAll(ARRIVE)) {
    if (el.getBoundingClientRect().top < innerHeight) continue;
    el.classList.add('soon');
    eye.observe(el);
  }
  addEventListener('beforeprint', () => document.querySelectorAll('.soon').forEach(show));
}

// The contact form opens the visitor's own email app with the message filled in. Nothing is sent from this page.
const form = $('form[data-mail]');
if (form) {
  const status = $('[data-status]', form);
  const letter = () => {
    const { name, topic, message } = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()]));
    return { subject: topic, body: `${message}\n\n${name}` };
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { subject, body } = letter();
    location.href = `mailto:${form.dataset.mail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;
    status.textContent = `Your email app should open now. If it doesn't, copy the message and send it to ${form.dataset.mail}.`;
  });
  $('[data-copy-form]', form).addEventListener('click', async (e) => {
    if (!form.reportValidity()) return;
    const { subject, body } = letter();
    if (await copy(e.currentTarget ?? $('[data-copy-form]', form), `${subject}\n\n${body}`)) status.textContent = `Copied. Paste it into an email to ${form.dataset.mail}.`;
  });
}
