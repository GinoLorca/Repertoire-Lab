// Larry-Duet for Repertoire Lab: what there is to take in from the Mac, and
// where to read it (docs/2026-12-14-larry-duet-contract.md, section 5). Pure:
// tests/duetReceiving.test.mjs.
//
// The Mac's check-in lists its newest deliveries only. Where the app was
// closed while the Mac finished more than that, the rest are named nowhere:
// then the reviews studies themselves are read whole, each once, and again
// only when the check-in counts more in one than it lists. Everything that's
// there is taken in at once, and one that can't be read never holds up the
// others: it's tried a few times, then it's given up on.

export const SINGLY = 5; // more than this many wanted from one study: it's read whole, in one go
export const WHOLE_PER_LOOK = 4; // studies read whole in one look at most
export const ROWS_PER_LOOK = 10; // …and deliveries one by one (a study that can't be read whole)
export const WHOLE_AGAIN = 6 * 3600e3; // …and one the check-in doesn't count, again after this
export const TRIES = 3; // a delivery that can't be read is tried this many times…
export const TRIED_FOR = 20 * 60e3; // …over this long at least
export const TRY_LATER = 6 * 3600e3; // and one only this device misses, again after this

// The newest delivery a game's mark knows of: added, hidden or refused.
export const newestOf = (m) => Math.max(m?.x ?? 0, m?.u ?? 0, m?.f ?? 0);
// When the last of them came to its end here (0: none did).
export const lastOf = (m) => Math.max(m?.t ?? 0, m?.ut ?? 0, m?.ft ?? 0);
// Whether that was after the last ask.
export const answered = (m) => !!m && lastOf(m) > m.a;
// Hidden, or a newer one refused: not on any screen.
const offNow = (m) => Math.max(m?.ut ?? 0, m?.ft ?? 0) > (m?.t ?? 0);

// ---------- What couldn't be read ----------

// { 'chapter|x': [tries, first, last] }, as kept on the device.
export const keyOf = (r) => `${r.c}|${r.x}`;
export function tried(was, r, now) {
  const k = keyOf(r);
  const w = was?.[k];
  return { ...(was ?? {}), [k]: w ? [w[0] + 1, w[1], now] : [1, now, now] };
}
export function givenUp(was, r) {
  const w = was?.[keyOf(r)];
  return !!w && w[0] >= TRIES && w[2] - w[1] >= TRIED_FOR;
}
const aside = (was, r, now) => givenUp(was, r) && now - was[keyOf(r)][2] < TRY_LATER;
// A whole study's own place there: it came cut off, or not at all. Given up on,
// it counts as read, and what the check-in lists of it is read one by one.
export const wholeOf = (s) => ({ c: s, x: 0 });

// ---------- What to read ----------

// Whether a study holds more than the check-in lists and was read here before.
// part: [study, its chapters, its newest delivery], as the Mac counts them;
// was: [chapters, newest, read at], when it was read whole here.
function holdsMore(part, was, d) {
  if (!part || !part[1]) return false;
  const [n, x] = was ?? [0, 0];
  const since = d.filter((r) => r[2] === part[0] && r[1] > x);
  return part[1] - n > since.length || part[2] > Math.max(x, ...since.map((r) => r[1]));
}

// games: the library's that can go (sending.js libraryGames); marks: theirs;
// held: id -> { x }, the analyses on this device; desk: { hb, rq }; studies:
// the reviews studies' ids in their order; read: { w: whole, t: tried } as
// kept on this device.
// → rows: deliveries to read one by one, [{ id, x, s, c, known }] (known: one
//   another of the coach's devices took in); whole: studies to read whole,
//   [{ s, rows }] with those that should be in them; more: there's more of
//   either than one look reads; strangers: studies named that aren't in the
//   list (a new one: the list is old).
export function toFetch({
  games, marks, held, desk, studies, read, now,
}) {
  const byId = new Map((games ?? []).map((g) => [g.id, g]));
  const ours = new Set(studies ?? []);
  const d = desk?.hb?.d ?? [];
  const strangers = new Set();
  const want = new Map();
  // The check-in's: each game's newest that isn't known yet.
  for (const [id, x, s, c] of d) {
    if (!byId.has(id) || x <= newestOf(marks?.[id]) || want.get(id)?.x >= x) continue;
    if (!ours.has(s)) strangers.add(s);
    else if (!aside(read?.t, { c, x }, now)) want.set(id, { id, x, s, c, known: false });
  }
  // Taken in on another device, not on this one.
  for (const g of games ?? []) {
    const m = marks?.[g.id];
    if (!m?.x || !m.c || m.s !== g.moves.s || offNow(m) || want.has(g.id) || held?.get(g.id)?.x === m.x) continue;
    const [s, c] = m.c.split('/');
    if (!ours.has(s)) strangers.add(s);
    else if (!aside(read?.t, { c, x: m.x }, now)) want.set(g.id, { id: g.id, x: m.x, s, c, known: true });
  }
  const per = new Map();
  for (const r of want.values()) per.set(r.s, (per.get(r.s) ?? 0) + 1);
  const full = new Set([...per].filter(([s, n]) => n > SINGLY && !aside(read?.t, wholeOf(s), now)).map(([s]) => s));

  // Games nobody has a word on: not here, not on their way, not in the desk
  // or the Mac's line. Finished while the app was closed, perhaps, and since
  // gone from the check-in's list — or never asked for as far as this library
  // remembers, which is looked into before the Mac is asked again.
  const line = new Map((desk?.hb?.q ?? []).map((x) => [x[0], x]));
  let nowhere = false;
  let asked = false;
  for (const g of games ?? []) {
    const m = marks?.[g.id];
    if (m && (m.s !== g.moves.s || answered(m))) continue;
    if (want.has(g.id) || desk?.rq?.has?.(g.id)) continue;
    const q = line.get(g.id);
    if (q && (['asked', 'queued', 'working'].includes(q[1]) || (q[1] === 'failed' && (!m || q[2] >= m.a)))) continue;
    nowhere = true;
    if (m) asked = true;
  }
  const parts = new Map((desk?.hb?.parts ?? []).map((p) => [p[0], p]));
  for (const s of parts.keys()) if (!ours.has(s)) strangers.add(s);
  if (nowhere) {
    for (const s of ours) {
      const was = read?.w?.[s];
      if (parts.size ? holdsMore(parts.get(s), was, d) : !was || (asked && now - was[2] >= WHOLE_AGAIN)) full.add(s);
    }
  }
  const rows = [...want.values()].sort((p, q) => q.x - p.x);
  const whole = [...ours].reverse().filter((s) => full.has(s)); // the newest study first
  const single = rows.filter((r) => !full.has(r.s));
  return {
    rows: single.slice(0, ROWS_PER_LOOK),
    whole: whole.slice(0, WHOLE_PER_LOOK).map((s) => ({ s, rows: rows.filter((r) => r.s === s) })),
    more: whole.length > WHOLE_PER_LOOK || single.length > ROWS_PER_LOOK,
    strangers: [...strangers],
  };
}

// Whether a delivery wanted is among those read: that one, or for news a newer.
export const findIn = (all, r) => all.find((y) => y.id === r.id && y.x === r.x)
  ?? (r.known ? null : all.filter((y) => y.id === r.id && y.x > r.x).sort((p, q) => q.x - p.x)[0] ?? null);

// Of all a study's deliveries ([{ id, x, c }]), those to take in: each game's
// newest where it's news, or the one another device took in.
export function ofStudy(all, { games, marks, held }) {
  const byId = new Map((games ?? []).map((g) => [g.id, g]));
  const best = new Map();
  for (const r of all ?? []) if (byId.has(r.id) && !(best.get(r.id)?.x >= r.x)) best.set(r.id, r);
  const out = [];
  for (const r of best.values()) {
    const m = marks?.[r.id];
    if (r.x > newestOf(m)) out.push({ ...r, known: false });
    else if (m?.x && !offNow(m) && held?.get(r.id)?.x !== m.x) {
      const it = findIn(all, { id: r.id, x: m.x, known: true });
      if (it) out.push({ ...it, known: true });
    }
  }
  return out;
}

// ---------- What becomes of one that was read ----------

// 'take' it in, 'refuse' it (the game's card says why), or 'leave' it: one
// another device has and this one can't use, or one made before the last ask
// (that ask stands), or for the moves as they were before they were corrected.
export function fateOf({ ok, code, known, x, rq = 0 }, mark) {
  if (ok) return 'take';
  if (known) return 'leave';
  if (mark ? Math.max(x, rq) < mark.a : code === 'moves') return 'leave';
  return 'refuse';
}

// The mark's new fields for one taken in at `now`; for a game with no mark
// (asked from elsewhere, or its mark was lost) what was asked, too.
const started = (mark, s, x, rq, now) => (mark ? {} : { a: Math.min(rq || x, now - 1), s });
export function takenMark(mark, { s, x, rq = 0, c = null }, now) {
  return {
    ...started(mark, s, x, rq, now), x, t: Math.max(now, (mark?.a ?? 0) + 1), c, d: null, y: null, n: null, w: null, r: null,
  };
}
export function refusedMark(mark, { s, x, rq = 0, code }, now) {
  return { ...started(mark, s, x, rq, now), f: x, fc: code, ft: Math.max(now, (mark?.a ?? 0) + 1) };
}

// Analyses on this device whose marks don't know them: the marks were lost
// (another device's older settings written over them), and are made again.
export function lostMarks({ games, marks, held, desk, now }) {
  const out = {};
  for (const g of games ?? []) {
    const v = held?.get(g.id);
    if (!v?.P || v.P.s !== g.moves.s || newestOf(marks?.[g.id]) >= v.x) continue;
    const row = (desk?.hb?.d ?? []).find((r) => r[0] === g.id && r[1] === v.x);
    const c = v.c ?? (row ? `${row[2]}/${row[3]}` : null);
    out[g.id] = takenMark(marks?.[g.id] ?? null, { s: g.moves.s, x: v.x, rq: v.P.rq, c }, now);
  }
  return out;
}
