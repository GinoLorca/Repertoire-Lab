import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVEL_MAX, cleanLevel, levelOf, withLevel, levelToSend, nameForms, swapNames,
} from '../src/lib/duet/level.js';

test('a level note is one line of words, of a length that travels', () => {
  assert.equal(cleanLevel('  First grader,\n has beaten 1000s  '), 'First grader, has beaten 1000s');
  assert.equal(cleanLevel(null), '');
  assert.equal(cleanLevel({}), '');
  assert.equal(cleanLevel('x'.repeat(500)).length, LEVEL_MAX);
  const horses = cleanLevel('🐴'.repeat(300));
  assert.equal(Array.from(horses).length, LEVEL_MAX);
  assert.doesNotThrow(() => encodeURIComponent(horses), 'never cut through a character');
  assert.doesNotThrow(() => encodeURIComponent(cleanLevel('a\ud800b')));
});

test('kept by card in the settings, the same settings when nothing changes', () => {
  const s = { theme: 'dark' };
  const a = withLevel(s, 'st1', ' Knows forks ');
  assert.deepEqual(a, { theme: 'dark', levelNotes: { st1: 'Knows forks' } });
  assert.equal(levelOf(a, 'st1'), 'Knows forks');
  assert.equal(levelOf(a, 'st2'), '');
  assert.equal(levelOf(a, 'constructor'), '', 'only what was written');
  assert.equal(withLevel(a, 'st1', 'Knows forks'), a);
  assert.equal(withLevel(s, 'st1', '  '), s, 'nothing written, nothing kept');
  assert.equal(withLevel(s, '', 'x'), s);
  assert.deepEqual(withLevel(a, 'st1', '').levelNotes, {});
  assert.deepEqual(withLevel({ levelNotes: ['?'] }, 'st1', 'x').levelNotes, { st1: 'x' });
  assert.deepEqual(s, { theme: 'dark' }, 'the settings given are left as they were');
});

test('what leaves the app has no name in it', () => {
  assert.equal(levelToSend('Cam is a first grader. Cam’s dad plays; knows forks', ['Cam']), 'The student is a first grader. The student’s dad plays; knows forks');
  assert.equal(levelToSend('First grader, Camden Hill beat a 1000', ['Camden Hill']), 'First grader, the student beat a 1000');
  assert.equal(levelToSend('First grader, Camden beat a 1000', ['Camden Hill']), 'First grader, the student beat a 1000');
  assert.equal(levelToSend('Loves Analysis', ['Ana']), 'Loves Analysis', 'not inside another word');
  assert.equal(levelToSend('Can mark squares, Mark Lee can castle', ['Mark Lee']), 'Can mark squares, the student can castle');
  assert.equal(levelToSend('First grader; Max knows pins', ['Max']), 'First grader; the student knows pins', 'a name that is a word too');
  assert.equal(levelToSend('wavy_jr knows pins', ['wavy_jr']), 'The student knows pins');
  assert.equal(levelToSend('Knows forks', [null, '', undefined, 'White', '?']), 'Knows forks');
  assert.equal(levelToSend('A (tricky) one', ['A (tricky']), 'The student) one', 'a name is never read as a pattern');
});

test('names by their parts, the longest first', () => {
  assert.deepEqual(nameForms(['Ana Maria Ruiz', 'Ana', 'Mark King', 'Black']), ['Ana Maria Ruiz', 'Mark King', 'Maria', 'Ruiz', 'Mark', 'Ana']);
  assert.deepEqual(nameForms(['RUIZ, ANA']), ['RUIZ, ANA', 'Ruiz, Ana', 'RUIZ', 'Ruiz', 'ANA', 'Ana']);
  assert.equal(swapNames('Ana Maria Ruiz and Ruiz', ['Ana Maria Ruiz'], (n) => `<${n}>`), '<Ana Maria Ruiz> and <Ruiz>');
  assert.equal(swapNames('Ana Ana', ['Ana'], () => 'x'), 'x x');
});
