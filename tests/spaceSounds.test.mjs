// Outer Space's own sounds (2026-12-30): Chess Arcade's files for the seven events they were made for; a finished line keeps
// the plain sound. How they sound, and how loud, was settled there (measured against Grand Theft's).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { SKIN_SOUNDS, DEFAULT_SOUNDS } from '../src/lib/sound.js';

const dir = new URL('../public/sounds/themes/outerspace/', import.meta.url);

test('Outer Space: a sound of its own for a move, a capture, castling, a check, a mate, a promotion and the start', () => {
  const S = SKIN_SOUNDS.outerspace;
  assert.deepEqual(S, {
    move: '/sounds/themes/outerspace/move.mp3',
    capture: '/sounds/themes/outerspace/capture.mp3',
    castle: '/sounds/themes/outerspace/castle.mp3',
    check: '/sounds/themes/outerspace/check.mp3',
    checkmate: '/sounds/themes/outerspace/checkmate.mp3',
    promote: '/sounds/themes/outerspace/promote.mp3',
    sessionStart: '/sounds/themes/outerspace/matchStart.mp3',
  });
  assert.equal(S.complete, undefined);
  assert.ok(DEFAULT_SOUNDS, 'a finished line falls back to the plain sounds');
});

test('Outer Space: every file named is there, nothing else is, and each is a small mp3', () => {
  const files = readdirSync(dir).filter((f) => !f.startsWith('.')).sort();
  assert.deepEqual(files, Object.values(SKIN_SOUNDS.outerspace).map((f) => f.split('/').pop()).sort());
  for (const f of files) {
    const b = readFileSync(new URL(f, dir));
    assert.ok(b[0] === 0xff && (b[1] & 0xe0) === 0xe0, `${f} starts with an mp3 frame`);
    assert.ok(b.length > 4000 && b.length < 45000, `${f}: ${b.length} bytes`);
  }
});

test('Outer Space: its check plays alone, like the other themes with a recorded one', () => {
  const src = readFileSync(new URL('../src/lib/sound.js', import.meta.url), 'utf8');
  const [, list] = src.match(/const CHECK_ALONE_SKINS = new Set\(\[([^\]]*)\]\);/);
  assert.deepEqual(list.split(',').map((s) => s.trim().replaceAll("'", '')), ['cards', 'glass', 'neon', 'dino', 'outerspace']);
});
