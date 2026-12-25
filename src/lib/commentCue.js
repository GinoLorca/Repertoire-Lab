// The sound of a comment coming up — Chess Arcade's own, with the flash of
// the logo in the comment's corner (components/MoveNote CommentLogo) — on the
// analysis board and while learning a line in Practice. Game Review plays it
// itself.
//
//   · Each time another move's comment comes up, whichever way the board got
//     there; never again for the same one drawn anew or reworded.
//   · A moment after the move's own sound, so neither hides the other.
//   · A held arrow key runs through commented moves silently; the sound comes
//     where it stops (each one cancels the one waiting before it).
//   · Two comments on one move (yours, and Game Review's): one sound.
//   · Sound off, or "Comment sound" off in Settings: nothing.

export const COMMENT_AFTER_MS = 90;
// While a key repeats: longer than the gap between two of its repeats.
export const COMMENT_HELD_MS = 260;

// was, now: which comment showed and shows (any name for it; null for none).
export const cameUp = (was, now) => now != null && now !== was;

export function commentSoundIn({ soundOn = true, setting, held = false, hidden = false } = {}) {
  if (!soundOn || setting === false || hidden) return null;
  return held ? COMMENT_HELD_MS : COMMENT_AFTER_MS;
}

let held = false;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => { held = e.repeat; }, { capture: true });
  window.addEventListener('keyup', () => { held = false; }, { capture: true });
}

let waiting = 0;
export const stopCommentSound = () => { clearTimeout(waiting); waiting = 0; };

// play: what makes the sound. One at a time: a newer comment's replaces it.
export function soundComment(play, { soundOn, setting }) {
  const wait = commentSoundIn({ soundOn, setting, held, hidden: typeof document !== 'undefined' && document.hidden });
  if (wait == null) return;
  stopCommentSound();
  waiting = setTimeout(() => { waiting = 0; play(); }, wait);
}
