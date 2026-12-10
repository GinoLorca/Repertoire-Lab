import test from 'node:test';
import assert from 'node:assert/strict';
import {
  picksOf, pickState, pickedStudies, withPicks, samePicks,
} from '../src/lib/shufflePicks.js';

const s = (id) => ({ id, name: id });
const E4 = [s('main'), s('greek'), s('fried'), s('two')];

test('picks: read from settings, anything odd reads as none', () => {
  assert.deepEqual(picksOf(undefined), {});
  assert.deepEqual(picksOf({}), {});
  assert.deepEqual(picksOf({ shuffleIn: [] }), {});
  assert.deepEqual(picksOf({ shuffleIn: 'x' }), {});
  assert.deepEqual(picksOf({ shuffleIn: { a: true } }), { a: true });
});

test('a folder never picked from: every study ticked, none new', () => {
  const st = pickState(E4, {});
  assert.deepEqual([...st.ticked], ['main', 'greek', 'fried', 'two']);
  assert.equal(st.fresh.size, 0);
  // choices for other folders' studies don't count as this one's
  assert.equal(pickState(E4, { other: false }).ticked.size, 4);
});

test('a folder picked from: its choices; a study recorded since is new and left out', () => {
  const picks = { main: true, greek: false, fried: true };
  const st = pickState(E4, picks);
  assert.deepEqual([...st.ticked], ['main', 'fried']);
  assert.deepEqual([...st.fresh], ['two']);
  assert.deepEqual(pickedStudies(E4, picks).map((p) => p.id), ['main', 'fried']);
  // all left out: nothing to shuffle
  assert.deepEqual(pickedStudies(E4, { main: false, greek: false, fried: false, two: false }), []);
  // a sub-folder of it: its own studies' choices
  assert.deepEqual(pickedStudies([s('greek'), s('fried')], picks).map((p) => p.id), ['fried']);
});

test('the choice kept: the shown studies in or out, others kept, deleted ones dropped', () => {
  const before = { main: true, greek: false, gone: true, x: 'odd' };
  const after = withPicks(before, ['main', 'greek', 'two'], new Set(['greek', 'two']), ['main', 'greek', 'two', 'fried']);
  assert.deepEqual(after, { main: false, greek: true, two: true });
  // existing omitted: nothing dropped but odd values
  assert.deepEqual(withPicks({ a: true, b: 1 }, ['c'], ['c']), { a: true, c: true });
  // the input isn't changed
  assert.deepEqual(before, { main: true, greek: false, gone: true, x: 'odd' });
});

test('the same choices: no change to sync', () => {
  assert.equal(samePicks({ a: true, b: false }, { b: false, a: true }), true);
  assert.equal(samePicks({ a: true }, { a: false }), false);
  assert.equal(samePicks({ a: true }, { a: true, b: true }), false);
  assert.equal(samePicks(undefined, {}), true);
});
