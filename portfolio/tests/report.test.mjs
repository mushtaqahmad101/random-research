import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, makePptx } from '../src/js/models/pptx.js';
import { buildReport, clean, CLIENTS, collect, summarise } from '../src/js/models/report.js';

test('duplicates are removed and nothing else', () => {
  for (const c of CLIENTS) {
    const raw = collect(c, new Date(2026, 5, 16));
    const { rows, removed } = clean(raw);
    assert.equal(rows.length, (30 + 31) * c.searches.length); // April and May
    assert.equal(raw.length - removed, rows.length);
    assert.ok(removed > 0);
    assert.equal(clean(rows).removed, 0);
  }
});

test('the numbers on the slides add up', () => {
  for (const c of CLIENTS) {
    const d = summarise(c, clean(collect(c, new Date(2026, 5, 16))).rows);
    const total = d.now.clicks;
    assert.equal(d.byDay.reduce((a, x) => a + x.clicks, 0), total);
    assert.equal(d.searches.reduce((a, x) => a + x.clicks, 0), total);
    assert.equal(d.pages.reduce((a, x) => a + x.clicks, 0), total);
    assert.ok(Math.abs(d.devices.reduce((a, x) => a + x.share, 0) - 1) < 1e-9);
    assert.ok(Math.abs(d.channels.reduce((a, x) => a + x.share, 0) - 1) < 1e-9);
  }
});

test('eight slides for every business in every month, all inside the page', () => {
  for (const c of CLIENTS) {
    for (let m = 0; m < 24; m++) {
      const { slides } = buildReport(c, new Date(2026, m, 1 + m));
      assert.equal(slides.length, 8);
      for (const slide of slides) {
        for (const x of slide.shapes) {
          assert.ok(x.x >= 0 && x.y >= 0 && x.x <= 960 && x.y <= 540, `${slide.title}: ${JSON.stringify(x)}`);
          if (x.box) assert.ok(x.w > 0 && x.h > 0 && x.x + x.w <= 961 && x.y + x.h <= 541, `${slide.title}: ${JSON.stringify(x)}`);
          else assert.doesNotMatch(x.text, /NaN|undefined|Infinity/);
        }
      }
    }
  }
});

test('a page is only said to lose clicks when it did', () => {
  for (const c of CLIENTS) for (let m = 0; m < 48; m++) {
    const { slides, data } = buildReport(c, new Date(2026, m, 15));
    const worst = Math.min(...data.pages.map((x) => x.change));
    assert.equal(slides[7].shapes.some((x) => /^Find out why the .* page lost clicks$/.test(x.text)), Math.round(worst * 100) < 0, `${c.name}, month ${m}`);
  }
});

test('the PowerPoint file is a valid zip', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const bytes = makePptx(buildReport(CLIENTS[0]).slides, 'Test & check');
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 3, 4]);
});
