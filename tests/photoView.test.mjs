// The scoresheet photo in its panel (lib/photoView), and which reader a photo goes to (lib/vision).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fitPage, fitWidth, clampView, panBy, zoomAt, pinchTo, zoomPercent, follow, MAX_ZOOM,
} from '../src/lib/photoView.js';
import { readerFor, rawTokensFrom, READER_NAMES, PROMPTS } from '../src/lib/vision.js';

const photo = { w: 1200, h: 1600 };
const panel = { w: 600, h: 500 };
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.01, `${m ?? ''} ${a} vs ${b}`);

test('whole page: all of it in the panel; full width: edge to edge', () => {
  const p = fitPage(photo, panel);
  near(photo.h * p.s, 500);
  near(p.x, (600 - 375) / 2);
  const w = fitWidth(photo, panel);
  assert.deepEqual([photo.w * w.s, w.x, w.y], [600, 0, 0]);
  const wide = { w: 1600, h: 800 };
  near(fitWidth(wide, panel).y, 100, 'a short one is in the middle');
  assert.equal(zoomPercent(w, photo, panel), 100);
});

test('dragged past any edge: its left edge to the middle and beyond, never out of sight', () => {
  const v = fitWidth(photo, panel);
  assert.equal(panBy(v, 350, 0, photo, panel).x, 350, 'right, well past the middle');
  assert.equal(panBy(v, -350, 0, photo, panel).x, -350);
  assert.equal(panBy(v, 0, 300, photo, panel).y, 300);
  for (const [dx, dy] of [[9e3, 0], [-9e3, 0], [0, 9e3], [0, -9e3]]) {
    const o = panBy(v, dx, dy, photo, panel);
    const seenX = Math.min(panel.w, o.x + photo.w * o.s) - Math.max(0, o.x);
    const seenY = Math.min(panel.h, o.y + photo.h * o.s) - Math.max(0, o.y);
    assert.ok(seenX >= 71.9 && seenY >= 71.9, `${dx},${dy}: ${seenX} × ${seenY} still in sight`);
  }
});

test('zoom holds the spot under the pointer, within bounds', () => {
  const v = fitWidth(photo, panel);
  const z = zoomAt(v, 2, 450, 100, photo, panel);
  near((450 - v.x) / v.s, (450 - z.x) / z.s);
  near((100 - v.y) / v.s, (100 - z.y) / z.s);
  assert.equal(zoomPercent(z, photo, panel), 200);
  assert.equal(zoomPercent(zoomAt(v, 999, 0, 0, photo, panel), photo, panel), MAX_ZOOM * 100);
  const out = zoomAt(v, 0.0001, 300, 250, photo, panel);
  near(out.s, fitPage(photo, panel).s * 0.5);
});

test('two fingers: apart is larger, and it goes along with them', () => {
  const v = fitWidth(photo, panel);
  const z = pinchTo(v, [{ x: 200, y: 200 }, { x: 300, y: 200 }], [{ x: 200, y: 240 }, { x: 400, y: 240 }], photo, panel);
  near(z.s, v.s * 2);
  // what was between them still is
  near((250 - v.x) / v.s, (300 - z.x) / z.s);
  near((200 - v.y) / v.s, (240 - z.y) / z.s);
});

test('following the row: only when it nears an edge, and sideways only for another column', () => {
  const v = fitWidth(photo, panel); // 600 × 800 in 600 × 500
  const row = (top) => ({ top, height: 0.03, left: 0, width: 0.5 });
  assert.deepEqual(follow(v, row(0.3), photo, panel), v, 'in the middle: nothing moves');
  const low = follow(v, row(0.7), photo, panel);
  assert.ok(low.y < 0 && low.y + 0.73 * 800 <= 375.01);
  near(follow(v, row(0.97), photo, panel).y, -300, 'no further than its end');
  near(follow(v, row(0.5), photo, panel, { centre: true }).y, 250 - 0.515 * 800);
  // dragged aside by hand: it stays there going down the column
  const aside = panBy(zoomAt(v, 2, 0, 0, photo, panel), -200, 0, photo, panel);
  assert.equal(follow(aside, row(0.7), photo, panel).x, aside.x);
  const other = follow(aside, { ...row(0.1), left: 0.5 }, photo, panel, { across: true });
  near(other.x, -600);
  // the whole page in sight: nothing to follow
  const p = fitPage(photo, panel);
  assert.deepEqual(follow(p, row(0.97), photo, panel), p);
});

test('nothing measured yet: harmless', () => {
  assert.deepEqual(fitWidth({ w: 0, h: 0 }, panel), { s: 1, x: 0, y: 0 });
  assert.deepEqual(clampView({ s: 1, x: 5, y: 5 }, photo, { w: 0, h: 0 }), { s: 1, x: 5, y: 5 });
});

test('a scoresheet goes to the scoresheet reader, whatever screenshots use', () => {
  const s = { ocrEngine: 'tesseract', scoresheetEngine: 'claude', anthropicKey: 'k1', geminiKey: 'k2' };
  assert.deepEqual(readerFor(s, 'scoresheet'), { engine: 'claude', apiKey: 'k1', needsKey: true });
  assert.deepEqual(readerFor(s, 'screen'), { engine: 'tesseract', apiKey: '', needsKey: false });
  assert.equal(readerFor({}, 'scoresheet').engine, 'claude', 'Claude unless another was picked');
  assert.equal(readerFor({}, 'screen').engine, 'tesseract');
  assert.deepEqual(readerFor({ ...s, scoresheetEngine: 'gemini' }, 'scoresheet'), { engine: 'gemini', apiKey: 'k2', needsKey: true });
  for (const e of ['claude', 'gemini', 'tesseract']) assert.ok(READER_NAMES[e]);
});

test('the moves as they were read, the unreadable ones in their places', () => {
  assert.deepEqual(rawTokensFrom('Ana – Ben :: 1.e4 e5 2.?? Nc6 3. Bb5 1-0'), ['e4', 'e5', '??', 'Nc6', 'Bb5']);
  assert.match(PROMPTS.scoresheet, /numbers printed/i);
  assert.doesNotMatch(PROMPTS.scoresheet, /moves 1–20 on the left, 21–40 on the right\./);
});
