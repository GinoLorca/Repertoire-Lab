// The coach's own notes about games and students — what became of each game's
// analysis (settings.duetGames), whose games come next (duetNext), what each
// student already knows (levelNotes) — where two devices' settings meet and
// nothing says what both last agreed on: a device that signs in with a look of
// its own, a library restored from a file.
//
// Any other setting then goes to whichever side changed it later, whole
// (lib/settingStamps). These are lists of many things: whole, a device that
// had only just signed in put the three games it knew in the place of every
// game's note — what was asked for, accepted, dismissed, hidden — and every
// other device took it. So each game, each student, is joined on its own, and
// nothing the other side knew is lost.
//
// They're one person's: never carried into another account, and taken out of
// a student's that has them (withoutNotes) — both in lib/cloud/sync.js.
// Pure: tests/duetJoining.test.mjs.
import { lastOf } from './receiving';
import { stampsOf, STAMPS } from '../settingStamps';
import { same } from '../cloud/merge3';

export const NOTES = ['duetGames', 'duetNext', 'levelNotes'];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const filled = (m) => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined));
const prints = (...all) => [...new Set(all.flatMap((v) => String(v ?? '').match(/[0-9a-f]{5}/g) ?? []))].join('') || undefined;

// One game's two marks (lib/duet/sending has their fields).
export function joinMark(p, q) {
  if (!p || !q) return p ?? q;
  const heard = (m) => Math.max(m.a ?? 0, lastOf(m));
  if (p.s !== q.s) return heard(p) >= heard(q) ? p : q; // its moves were corrected in between
  const [on, was] = (p.x ?? 0) >= (q.x ?? 0) ? [p, q] : [q, p];
  const twice = Boolean(on.x) && on.x === was.x;
  // The same analysis on both: as it was first taken in, with the ask it answered…
  const first = twice && (was.t ?? 0) < (on.t ?? 0) ? was : on;
  const open = [p, q].filter((m) => m.a > lastOf(m));
  const ask = twice && !open.length ? first : (open.length === 1 && open[0].a > first.a ? open[0] : (p.a >= q.a ? p : q));
  const hid = (p.ut ?? 0) >= (q.ut ?? 0) ? p : q;
  const no = (p.ft ?? 0) >= (q.ft ?? 0) ? p : q;
  return filled({
    a: ask.a, s: p.s, p: ask.p, r: ask.r,
    x: first.x, t: first.t, c: first.c ?? (twice ? on.c ?? was.c : undefined),
    // …and everything the coach decided about it on either.
    d: twice ? prints(on.d, was.d) : on.d,
    y: on.y ?? (twice ? was.y : undefined),
    n: twice ? prints(on.n, was.n) : on.n,
    w: on.w ?? (twice ? was.w : undefined),
    u: hid.u, ut: hid.ut,
    f: no.f, fc: no.fc, ft: no.ft,
  });
}

const each = (later, other, join) => {
  const out = { ...other };
  for (const [id, v] of Object.entries(later)) out[id] = id in other ? join(v, other[id]) : v;
  return out;
};
const JOIN = {
  duetGames: (later, other) => each(later, other, (v, w) => (isObj(v) && isObj(w) ? joinMark(v, w) : v)),
  duetNext: (later, other) => each(later, other, (v, w) => Math.max(v, w)),
  levelNotes: (later, other) => ({ ...other, ...later }),
};

// `settled`: the settings as the sync settled them between this device's and
// the account's; the same, with both sides' notes in them.
//
// `had`: this device's settings after its last sync, when it's known. What the
// account still has as it was then is no news from there, so what was done to
// it here since stands: a note cleared, a suggestion brought back.
export function joinNotes(settled, local, remote, had = null) {
  let out = settled;
  for (const key of NOTES) {
    const l = isObj(local?.[key]) ? local[key] : {};
    const r = isObj(remote?.[key]) ? remote[key] : {};
    if (!Object.keys(l).length && !Object.keys(r).length) continue;
    const h = isObj(had?.[key]) ? had[key] : {};
    const news = Object.fromEntries(Object.entries(r).filter(([id, v]) => !(id in h && same(v, h[id]))));
    const [at, then] = [stampsOf(local)[key] ?? 0, stampsOf(remote)[key] ?? 0];
    if (out === settled) out = { ...settled };
    out[key] = at >= then ? JOIN[key](l, news) : JOIN[key](news, l);
    if (at || then) out[STAMPS] = { ...stampsOf(out), [key]: Math.max(at, then) };
  }
  return out;
}

const some = (v) => isObj(v) && Object.keys(v).length > 0;

// Whether there's anything of the kind in these settings.
export const holdsNotes = (settings) => NOTES.some((key) => some(settings?.[key]));

// These settings with every one of them taken out: for a student's account
// they had gone into (lib/cloud/sync.js). The lists stay, empty, and stamped
// as they were. Empty is enough for that person's other devices to let go of
// theirs, whichever version of the app they're on; and nobody chose it just
// now, so it can never pass for something newer than the coach's own.
export function withoutNotes(settings) {
  const out = { ...(settings ?? {}) };
  for (const key of NOTES) if (some(out[key])) out[key] = {};
  return out;
}
