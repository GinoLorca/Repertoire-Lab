// The sound of a comment coming up (lib/commentCue).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import {
  cameUp, commentSoundIn, soundComment, stopCommentSound, COMMENT_AFTER_MS, COMMENT_HELD_MS,
} from '../src/lib/commentCue.js';
import { DEFAULT_SOUNDS, SOUND_EVENTS } from '../src/lib/sound.js';

const later = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('another comment coming up, never the same one again', () => {
  assert.equal(cameUp(null, 'n5'), true);
  assert.equal(cameUp('n5', 'n7'), true);
  assert.equal(cameUp('n5', 'n5'), false);
  assert.equal(cameUp('n5', null), false);
  assert.equal(cameUp(null, null), false);
});

test('the switches, a held key, and a page out of sight', () => {
  assert.equal(commentSoundIn({}), COMMENT_AFTER_MS, 'on unless it was turned off');
  assert.equal(commentSoundIn({ soundOn: false }), null);
  assert.equal(commentSoundIn({ setting: false }), null);
  assert.equal(commentSoundIn({ hidden: true }), null);
  assert.equal(commentSoundIn({ held: true }), COMMENT_HELD_MS);
});

test('two on one move: one sound; stopped: none', async () => {
  let n = 0;
  const play = () => { n += 1; };
  soundComment(play, {}); soundComment(play, {});
  await later(COMMENT_AFTER_MS + 60);
  assert.equal(n, 1);
  soundComment(play, {}); stopCommentSound();
  await later(COMMENT_AFTER_MS + 60);
  assert.equal(n, 1);
  soundComment(play, { setting: false });
  await later(COMMENT_AFTER_MS + 60);
  assert.equal(n, 1);
});

test('it ships with the app, and can be replaced like any other', () => {
  assert.ok(existsSync(new URL(`../public${DEFAULT_SOUNDS.comment}`, import.meta.url)));
  assert.ok(SOUND_EVENTS.some((e) => e.key === 'comment'));
});
