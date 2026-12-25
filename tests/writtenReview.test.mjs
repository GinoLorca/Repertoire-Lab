// A written review's layout (src/lib/writtenReview.js), read as Game Review reads it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewBlocks, inlineBits } from '../src/lib/writtenReview.js';

const say = (b) => (b.cells ? b.cells.map((c) => c.map((x) => x.t).join('')).join(' / ') : b.bits.map((x) => (x.b ? `<${x.t}>` : x.i ? `/${x.t}/` : x.t)).join(''));
const read = (s) => reviewBlocks(s).map((b) => `${b.gap ? '+' : ''}${b.rule ? '=' : ''}${b.kind}${b.n ? ` ${b.n}` : ''}: ${say(b)}`);

test('a review as it comes: title, facts, headings, paragraphs', () => {
  assert.deepEqual(read(`Game Analysis — Classical Caro-Kann

**White:** your opponent (503)
**Black:** you (663)

## Game Summary

You developed your bishop to f5. When the knight retreated, you played 5...c5.

## Overall Assessment
Good.`), [
    'title: Game Analysis — Classical Caro-Kann',
    '+text: <White:> your opponent (503)',
    'text: <Black:> you (663)',
    '+heading: Game Summary',
    '+text: You developed your bishop to f5. When the knight retreated, you played 5...c5.',
    '+heading: Overall Assessment',
    'text: Good.',
  ]);
});

test('numbered headings, lists, moves', () => {
  assert.deepEqual(read('# Review #\n1. The opening\n1. Nf3 d5 was fine.\n2) Castle early.\n- Look at checks\n* and captures\n1. e4 e5'), [
    'title: Review', 'heading: 1. The opening', 'text: 1. Nf3 d5 was fine.', 'item 2): Castle early.', 'item: Look at checks', 'item: and captures', 'text: 1. e4 e5',
  ]);
});

test('labels, tables; rules, fences and pictures aren’t shown', () => {
  assert.deepEqual(read('Review\nKEY MOMENT\n| Move | Why |\n|---|:-:|\n| 5...c5 | **center** |\na\tb\n```\n![x](y)\n> Quoted'), [
    'title: Review', 'label: KEY MOMENT', 'row: Move / Why', 'row: 5...c5 / center', 'row: a / b', '+text: Quoted',
  ]);
});

test('a second review below a rule has its own title; a rule inside one is a gap', () => {
  assert.deepEqual(read('Mine.\n\n---\n\nGame Analysis — Italian\n\nCalm.\n\n---\n\nThen you won a pawn.'), [
    'title: Mine.', '+=title: Game Analysis — Italian', '+text: Calm.', '+=text: Then you won a pawn.',
  ]);
  assert.deepEqual(read('---\nReview'), ['title: Review']);
});

test('words: bold, italic, and the rest as text', () => {
  assert.deepEqual(inlineBits('A **bold** and *soft* `Nf3` [link](http://x.y) \\*star\\* 2*3*4 <b>'), [
    { t: 'A ' }, { t: 'bold', b: true }, { t: ' and ' }, { t: 'soft', i: true }, { t: ' Nf3 link *star* 2*3*4 <b>' },
  ]);
  assert.deepEqual(inlineBits(''), []);
});

test('nothing to lay out', () => {
  for (const s of ['', null, undefined, '\n\n', '---']) assert.deepEqual(reviewBlocks(s), []);
});
