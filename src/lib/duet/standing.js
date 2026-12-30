// What the coach is told of a player's games and Larry-Duet: how many are
// analysed, what holds the rest up, and why the CLAMP letters under a game are
// empty. The coach's alone, like all of it. Pure: tests/duetStanding.test.mjs.

import { arcadeId } from '../gameReviewBridge';
import { gameMoves, statusOf, STOPPED } from './sending';
import { macLine } from './protocol';

// A game as statusOf takes it: any card's, on a device signed in or not.
export const asked = (game, moves = gameMoves(game)) => ({ id: arcadeId(game.id), moves });

const GROUP = {
  added: 'done', undone: 'done', working: 'working', failed: 'stopped', refused: 'stopped', lost: 'stopped',
};
// { games (those that can be analysed), done, working, waiting, front (those
// of them at the front of the line), stopped, cant }
export function standingOf(games, marks, desk) {
  const out = {
    games: 0, done: 0, working: 0, waiting: 0, front: 0, stopped: 0, cant: 0,
  };
  for (const game of games ?? []) {
    const moves = gameMoves(game);
    if (!moves.ok) { out.cant += 1; continue; }
    out.games += 1;
    const g = asked(game, moves);
    const group = GROUP[statusOf(g, marks, desk).key] ?? 'waiting';
    out[group] += 1;
    const m = marks?.[g.id];
    if (group === 'waiting' && m?.p && m.s === moves.s) out.front += 1;
  }
  return out;
}

// "9 of 14 analysed · 1 being analysed now · 3 waiting · 1 failed" — why one
// did, or can't be at all, is on its card.
export function standingText(s) {
  return [
    `${s.done} of ${s.games} analysed`,
    s.working && `${s.working} being analysed now`,
    s.waiting && `${s.waiting} waiting${s.front === s.waiting ? ', next in line' : ''}`,
    s.stopped && `${s.stopped} failed`,
    s.cant && `${s.cant} can’t be analysed`,
  ].filter(Boolean).join(' · ');
}

// What holds them up, or keeps what was found off this device; '' when nothing does.
export function standingNote(s, { auth, look, now }) {
  if (!auth) return 'This device isn’t signed in to Lichess, so what Larry-Duet found doesn’t show here: Settings → Larry-Duet.';
  if (look?.desk === false) return `Larry-Duet’s studies aren’t on the Lichess account signed in here (${auth.user}).`;
  if (look?.err) return look.err;
  if (!look?.desk || !(s.waiting || s.working)) return '';
  if (look.pz?.on === 1) return 'Reviews are paused on your Mac’s switch.';
  const mac = macLine(look.hb, now);
  return mac.late || look.hb.st === 'paused' ? mac.text : '';
}

// Why a game has no CLAMP letter on its card, in a few words beside them.
//   key: where it stands (statusOf); moves: gameMoves of it; whose: "Ana’s" |
//   "your"; found: its analysis had letters for the player; where: what keeps
//   it off this device — null when it's here, else 'signin', 'account', 'fetch'.
const CANT = {
  short: 'Too short to analyse',
  long: 'Too long to analyse',
  start: 'Not analysed: it starts from a set-up position',
  illegal: 'Not analysed: a move in it isn’t legal',
};
const ELSEWHERE = {
  signin: 'Analysed: sign in to Lichess here to see them',
  account: 'Analysed: it’s on another Lichess account than the one signed in here',
  fetch: 'Analysed: still to be fetched for this device',
};
export function lettersWhy({
  key, moves, whose, found = false, where = null,
}) {
  if (!moves.ok) return CANT[moves.why] ?? '';
  if (key === 'added') return ELSEWHERE[where] ?? (found ? 'Analysed: its letters were taken off' : `Analysed: no letters on ${whose} moves`);
  if (key === 'undone') return 'You hid its analysis';
  if (key === 'done') return 'Analysed: on its way here';
  if (key === 'working') return 'Being analysed now';
  return STOPPED.includes(key) ? 'Couldn’t be analysed' : 'Not analysed yet';
}
