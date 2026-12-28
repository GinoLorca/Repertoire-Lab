// Lines from one repertoire into a student's: from yours, or from another
// student's — a set-up that worked for one student is where the next one's
// starts.
//
// The Send window (components/SendToStudent) and the Library's Copy from…
// (views/Library) both work from here:
//
//   · giveSources  — whose repertoire there is to pick from;
//   · giveInto     — the copy: the picked lines into the student's opening,
//     course and chapter of the same name, with their notes, badges, arrows
//     and themes. Progress is the student's own from the start: never the
//     progress, or the stars, of whoever the lines came from. A line they
//     have already keeps its id, so what then goes to their app is their own
//     copy, the same one every time;
//   · nameMentions, sayInstead — another student's name in what would go, and
//     this one's in its place;
//   · lineUp       — the other end: a delivery arriving in an app that has the
//     opening already, under other ids.
//
// All pure — tests/give.test.mjs. (Copying lines without any of this — Give to
// Student, collections — is the store's copyOpeningsToPlayers.)
import {
  lineKey, sameName, freshLine, movesKey,
} from './curate';
import { lineBetween, hasVideo } from './chapterVideos';
import { kidArtwork } from './kidArtwork';
import { moveNumberLabel, startFenOf } from './startPos';

const ownerOf = (o) => o.ownerId ?? null;
const norm = (s) => String(s ?? '').trim().toLowerCase();
const linesOf = (o) => (o.chapters ?? []).flatMap((c) => c.variations ?? []);
const hasLines = (o) => (o.chapters ?? []).some((c) => c.variations?.length);

// ---------- Whose lines ----------

// Every repertoire with a line in it to pick from: the student's own first
// (`toId` — what's been built for them), then yours, then each other
// student's, in the order they sit in Coaches Corner.
//   [{ id: a card's id, or null for yours, name, own, openings }]
// An opening with nothing in it isn't offered: ticking it would send a title.
export function giveSources(openings, players, toId = null) {
  const by = new Map();
  for (const o of openings ?? []) {
    if (!hasLines(o)) continue;
    const id = ownerOf(o);
    if (!by.has(id)) by.set(id, []);
    by.get(id).push(o);
  }
  const students = (players ?? []).filter((p) => p.kind === 'student');
  const own = toId == null ? null : students.find((p) => p.id === toId);
  return [
    ...(own ? [{ id: own.id, name: own.name, own: true }] : []),
    { id: null, name: null, own: false },
    ...students.filter((p) => p.id !== toId).map((p) => ({ id: p.id, name: p.name, own: false })),
  ].filter((s) => by.has(s.id)).map((s) => ({ ...s, openings: by.get(s.id) }));
}

// ---------- What they have already ----------

// Their opening that lines from `opening` go into: the one of the same name —
// and, if they have two of that name, the one for the same side.
function theirOpening(openings, owner, opening) {
  const named = openings.filter((o) => ownerOf(o) === owner && sameName(o.name, opening.name));
  return named.find((o) => o.color === opening.color) ?? named[0] ?? null;
}

// Where a chapter sits: its course, folder and sub-variation, by name.
const placeOf = (opening, chapter) => [
  (opening.courses ?? []).find((c) => c.id === chapter.courseId)?.name, chapter.section, chapter.subsection,
].map(norm).join('|');

// Their chapter that `chapter`'s lines go into: the one of the same name.
// Where the name alone doesn't say which — two authors' "Exchange Variation" —
// it's the one in the same course and folder, or else none: a new one.
function theirChapter(theirs, source, chapter) {
  const named = (theirs.chapters ?? []).filter((c) => sameName(c.name, chapter.name));
  const twins = (source.chapters ?? []).filter((c) => sameName(c.name, chapter.name)).length > 1;
  if (named.length === 1 && !twins) return named[0];
  const place = placeOf(source, chapter);
  return named.find((c) => placeOf(theirs, c) === place) ?? null;
}

// Two lines that start out the same way: from the same position, at least
// half of the shorter one's moves in common before they part.
function startAlike(a, b) {
  if (movesKey({ startFen: a.startFen }) !== movesKey({ startFen: b.startFen })) return false;
  const x = a.moves ?? [];
  const y = b.moves ?? [];
  const short = Math.min(x.length, y.length);
  let n = 0;
  while (n < short && x[n] === y[n]) n += 1;
  return n * 2 >= short;
}

const byName = (lines) => {
  const out = new Map();
  for (const v of lines) {
    const k = norm(v.name);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(v);
  }
  return out;
};

// The lines of `source` they have already: Map(source line id → { chapter,
// variation }), theirs.
//
//   · the same line — name, start and moves — anywhere in that opening of
//     theirs (in the same chapter first): lines get moved about, and a second
//     copy in the old place helps nobody;
//   · another version of it — the same name in the same chapter, the moves
//     starting out alike — but only where there's no doubt which: one line of
//     that name there, and one here. Two different lines that happen to share
//     a name are two lines.
//
// `also`: the source as it would read with the student's name in it, so what
// was given that way before is found again.
function linesThere(source, theirs, also = null) {
  const out = new Map();
  const all = new Map();
  for (const c of theirs.chapters ?? []) {
    for (const v of c.variations ?? []) {
      const k = lineKey(v);
      if (!all.has(k)) all.set(k, []);
      all.get(k).push({ chapter: c, variation: v });
    }
  }
  const spoken = new Set(); // theirs that are one of the source's lines exactly
  const homes = new Map(); // source chapter id → theirs
  (source.chapters ?? []).forEach((c, i) => {
    const said = also?.chapters?.[i] ?? null;
    const home = theirChapter(theirs, source, c) ?? (said ? theirChapter(theirs, also, said) : null);
    homes.set(c.id, home);
    (c.variations ?? []).forEach((v, j) => {
      const hits = all.get(lineKey(v)) ?? (said ? all.get(lineKey(said.variations[j])) : null);
      if (!hits) return;
      out.set(v.id, hits.find((h) => h.chapter.id === home?.id) ?? hits[0]);
      for (const h of hits) spoken.add(h.variation.id);
    });
  });
  for (const c of source.chapters ?? []) {
    const home = homes.get(c.id);
    if (!home) continue;
    const spare = byName((home.variations ?? []).filter((v) => !spoken.has(v.id)));
    if (!spare.size) continue;
    for (const [name, mine] of byName((c.variations ?? []).filter((v) => !out.has(v.id)))) {
      const its = spare.get(name);
      if (mine.length === 1 && its?.length === 1 && startAlike(mine[0], its[0])) {
        out.set(mine[0].id, { chapter: home, variation: its[0] });
      }
    }
  }
  return { there: out, homes };
}

// The same to read: moves, notes, arrows and badges. (Themes, stars, progress
// and the moment in a video are each side's own.)
const written = (map) => JSON.stringify(Object.entries(map ?? {})
  .map(([k, t]) => [Number(k), typeof t === 'string' ? t.trim() : t])
  .filter(([, t]) => t)
  .sort((a, b) => a[0] - b[0]));
const readsAs = (a, b) => movesKey(a) === movesKey(b)
  && written(a.comments) === written(b.comments) && written(a.badges) === written(b.badges);

// ---------- The copy ----------

// Their line, taking the moves, notes, arrows and badges of the one given.
// Everything else stays theirs: its id, how far they are with it, their star,
// their themes, and the moment in a video if it has one.
function revised(mine, v, from, into) {
  const { startFen: _start, ...rest } = mine;
  const next = {
    ...rest,
    name: v.name,
    moves: [...(v.moves ?? [])],
    comments: { ...(v.comments ?? {}) },
    badges: { ...(v.badges ?? {}) },
    ...(v.startFen ? { startFen: v.startFen } : {}),
  };
  if (mine.videoTimestamp != null) return next;
  const linked = lineBetween(v, from, into);
  return {
    ...next,
    ...(linked.videoTimestamp != null ? { videoTimestamp: linked.videoTimestamp } : {}),
    ...(linked.videoId != null ? { videoId: linked.videoId } : {}),
  };
}

// Picked lines (`variationIds`, from any repertoire but theirs) into a
// student's (`to`), and what became of each:
//
//   { openings, lines: [{ id, name, opening, chapter, was, to, in }], ids }
//     was   'new'      copied in
//           'same'     there already, and reads the same: left alone
//           'differs'  there already, with other notes or other moves — left
//                      as it is, or with `replace` given the ones picked
//     to    the id of their line
//     in    for one that was there: their chapter it's in
//
// `names`: { was, now }, another student's name and this one's. A line of
// theirs that differs only by that isn't different. `swap` puts the new name in
// their copy of every line picked, those that were there already included, so
// what goes to their app has it throughout.
// `ids`: the ids things were given (from id → new id), as a first run returned
// them; run again with them, the copy comes out the same. The window works the
// copy out, sends it, and has the store make the very same one.
// Nothing to do: the same `openings` back.
export function giveInto(openings, {
  to, variationIds, replace = false, names = null, swap = false, ids = {},
}, newId) {
  const wanted = new Set(variationIds ?? []);
  const lines = [];
  const made = {};
  const none = { openings, lines, ids: made };
  if (to == null || !wanted.size || !openings) return none;
  const idFor = (id) => { made[id] = ids[id] ?? newId(); return made[id]; };
  let all = openings;
  for (const source of openings) {
    if (ownerOf(source) === to || !linesOf(source).some((v) => wanted.has(v.id))) continue;
    const said = names ? sayInstead(source, names) : null;
    const theirs = theirOpening(all, to, source) ?? (said ? theirOpening(all, to, said) : null);
    const { there, homes } = theirs ? linesThere(source, theirs, said) : { there: new Map(), homes: new Map() };

    const arriving = new Map(); // source chapter → its lines, copied
    const edits = new Map(); // their line's id → that line, revised
    (source.chapters ?? []).forEach((c, i) => {
      (c.variations ?? []).forEach((v, j) => {
        if (!wanted.has(v.id)) return;
        const of = { id: v.id, name: v.name, opening: source.name, chapter: c.name };
        const hit = there.get(v.id);
        if (!hit) {
          const line = freshLine(v, () => idFor(v.id));
          if (!arriving.has(c)) arriving.set(c, []);
          arriving.get(c).push(line);
          lines.push({ ...of, was: 'new', to: line.id });
          return;
        }
        const mine = hit.variation;
        const same = readsAs(mine, v) || Boolean(said && readsAs(mine, said.chapters[i].variations[j]));
        lines.push({ ...of, was: same ? 'same' : 'differs', to: mine.id, in: hit.chapter.name });
        if (!same && replace) edits.set(mine.id, revised(mine, v, c, hit.chapter));
      });
    });
    if (!arriving.size && !edits.size) continue;

    // Their chapters of these names take the lines they haven't got; a
    // chapter they haven't got comes with its folder, its videos and its
    // course — and only a course something is arriving in.
    const more = new Map(); // their chapter's id → the lines it gains
    const opened = []; // the source's chapters they haven't got
    for (const [c, arrived] of arriving) {
      const home = homes.get(c.id);
      if (!home) { opened.push(c); continue; }
      more.set(home.id, [...(more.get(home.id) ?? []), ...arrived.map((v) => lineBetween(v, c, home))]);
    }
    const courses = [...(theirs?.courses ?? [])];
    const courseIds = new Map();
    for (const k of source.courses ?? []) {
      if (!opened.some((c) => c.courseId === k.id)) continue;
      const has = courses.find((x) => sameName(x.name, k.name));
      if (has) { courseIds.set(k.id, has.id); continue; }
      const course = { ...k, id: idFor(k.id), artwork: k.artwork ? kidArtwork(k.name) : null };
      courseIds.set(k.id, course.id);
      courses.push(course);
    }
    const fresh = opened.map((c) => ({
      ...c,
      id: idFor(c.id),
      tags: [...(c.tags ?? [])],
      courseId: courseIds.get(c.courseId) ?? null,
      variations: arriving.get(c),
      starred: false,
    }));

    if (!theirs) {
      all = [...all, {
        ...source,
        id: idFor(source.id),
        ownerId: to,
        tags: [...(source.tags ?? [])],
        // Never your own pictures: their openings wear kid cards.
        artwork: kidArtwork(source.name),
        starred: false,
        courses,
        chapters: fresh,
      }];
      continue;
    }
    const chapters = theirs.chapters.map((c) => {
      const extra = more.get(c.id) ?? [];
      if (!extra.length && !(c.variations ?? []).some((v) => edits.has(v.id))) return c;
      return { ...c, variations: [...(c.variations ?? []).map((v) => edits.get(v.id) ?? v), ...extra] };
    });
    all = all.map((o) => (o.id === theirs.id ? {
      ...o,
      ...(courses.length || o.courses ? { courses } : {}),
      chapters: [...chapters, ...fresh],
    } : o));
  }
  if (swap && names) {
    const theirs = new Set(lines.map((l) => l.to));
    all = all.map((o) => (ownerOf(o) === to ? sayInstead(o, names, (v) => theirs.has(v.id)) : o));
  }
  return { openings: all, lines, ids: made };
}

// Picked lines on their way to a student's app without a copy on their card:
// as they are, but with nothing personal of the student they came from —
// neither stars nor a course with nothing from it going. (Progress never
// travels: lib/cloud/share.js.) `openings`: what was picked, already trimmed.
export function asGiven(openings, { names = null, swap = false } = {}) {
  const unstarred = ({ starred: _star, ...x }) => x;
  return (openings ?? []).map((o) => {
    const used = new Set((o.chapters ?? []).map((c) => c.courseId));
    const out = {
      ...unstarred(o),
      ...(o.courses ? { courses: o.courses.filter((k) => used.has(k.id)) } : {}),
      chapters: (o.chapters ?? []).map((c) => ({ ...unstarred(c), variations: (c.variations ?? []).map(unstarred) })),
    };
    return swap && names ? sayInstead(out, names) : out;
  });
}

// ---------- Another student's name ----------

const SUFFIX = /^(?:jr|sr|ii|iii|iv)\.?$/i;
const EDGE = '\\p{L}\\p{N}_';
const COMMANDS = /(\[%\w+\s*[^\]]*\]|\[#\])/; // arrows, squares: never words

// Names that are words of these notes as well. A piece or a side on its own
// is never a student ("Black wants the c-file"). An opening's name or a plain
// word is one only where it can't be the other thing (`spoken`): "Mark, take
// back", not "Mark this square"; "Evans's idea", not "the Evans Gambit".
const PIECES = new Set('white black king queen rook bishop knight pawn castle'.split(' '));
const WORDS = new Set(('barry berlin bird byrne english evans french jerome lewis london lopez marshall mason moscow '
  + 'owen paris ryder scotch smith vienna wade best chance chase close drew early grant hope hunt long major mark max '
  + 'may miles rich rush short star storm strong victor will win wing young').split(' '));
const OPENING_WORD = /^(?:-\p{L}|\s+(?:variation|attack|defen[cs]e|gambit|counter-?gambit|system|opening|game|trap|lange)(?!\p{L}))/iu;

// Whether a word that could be a name is one here, going by what's around it.
function spoken(before, after) {
  if (OPENING_WORD.test(after) || /(?:^|\s)(?:the|an?|ruy)\s+$|\p{L}-$/iu.test(before)) return false;
  // Anything starts with a capital at the start of a sentence.
  return !/(?:^|[.!?:;…(“"\n])\s*$/.test(before) || /^\s*[,!?:]|^['’]s(?!\p{L})/u.test(after);
}

// The ways a name is said: all of it, first and last, either one alone.
function sayings(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter((p) => p && !SUFFIX.test(p));
  if (!parts.length) return [];
  const first = parts[0];
  const last = parts.length > 1 ? parts[parts.length - 1] : null;
  const out = [];
  const add = (kind, text) => {
    if (text && (text.match(/\p{L}/gu) ?? []).length > 1 && !out.some((x) => norm(x.text) === norm(text))) out.push({ kind, text });
  };
  if (parts.length > 2) add('full', parts.join(' '));
  if (last) add('full', `${first} ${last}`);
  add('first', first);
  add('last', last);
  return out;
}

// A text cut up around a name: [{ text, kind, loud }], `kind` on the pieces
// that say it ('full', 'first', 'last'), `loud` on one in capitals. Whole
// words only, and only as names are written — "Mark" and "MARK", never the
// word "mark". (A card whose own name is in small letters, an account name
// say, is found in any.)
// `except`: what isn't worth saying — a first name the two students share.
function cutter(name, except = '') {
  const shared = new Set(sayings(except).map((x) => norm(x.text)));
  const all = sayings(name).filter((x) => !shared.has(norm(x.text))
    && (x.kind === 'full' || !(PIECES.has(norm(x.text)) || (x.kind === 'last' && WORDS.has(norm(x.text))))));
  if (!all.length) return null;
  const small = /^\p{Ll}/u.test(String(name).trim());
  const plain = (x) => norm(x).replace(/\s+/g, ' ').replace(/’/g, '\'');
  const alt = all.map((x) => x.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+').replace(/['’]/g, '[\'’]'));
  const re = new RegExp(`(^|[^${EDGE}])(${alt.join('|')})(?![${EDGE}])`, 'giu');
  return (text) => {
    const out = [];
    let at = 0;
    const s = String(text ?? '');
    re.lastIndex = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const start = m.index + m[1].length;
      const end = start + m[2].length;
      const { kind, text: said } = all.find((x) => plain(x.text) === plain(m[2])) ?? all[0];
      const written = small || !/^\p{Ll}/u.test(m[2]);
      if (written && (kind === 'full' || !WORDS.has(plain(m[2])) || spoken(s.slice(0, start), s.slice(end)))) {
        if (start > at) out.push({ text: s.slice(at, start) });
        out.push({ text: m[2], kind, loud: m[2] === m[2].toUpperCase() && said !== said.toUpperCase() });
        at = end;
      }
    }
    if (at < s.length || !out.length) out.push({ text: s.slice(at) });
    return out;
  };
}

// Every text of an opening that a person reads, through `say` — of these lines
// only, if it's given which (`only`), with the names of the chapters they're in.
function reworded(opening, say, only = null) {
  const some = (o, ...keys) => {
    const out = { ...o };
    for (const k of keys) if (typeof o[k] === 'string') out[k] = say(o[k]);
    if (Array.isArray(o.tags)) out.tags = o.tags.map((t) => say(t));
    return out;
  };
  const film = (v) => (v && typeof v === 'object' ? some(v, 'title', ...(v.kind === 'file' ? ['name'] : [])) : v);
  return {
    ...some(opening, 'name'),
    ...(opening.courses ? { courses: opening.courses.map((k) => some(k, 'name')) } : {}),
    chapters: (opening.chapters ?? []).map((c) => (only && !(c.variations ?? []).some(only) ? c : {
      ...some(c, 'name', 'section', 'subsection'),
      ...(c.video ? { video: film(c.video) } : {}),
      ...(Array.isArray(c.moreVideos) ? { moreVideos: c.moreVideos.map(film) } : {}),
      variations: (c.variations ?? []).map((v) => (only && !only(v) ? v : {
        ...some(v, 'name'),
        ...(v.comments ? {
          comments: Object.fromEntries(Object.entries(v.comments).map(([k, t]) => [k, typeof t === 'string'
            ? t.split(COMMANDS).map((s, i) => (i % 2 ? s : say(s))).join('') : t])),
        } : {}),
      })),
    })),
  };
}

// An opening with one student's name (`was`) said as another's (`now`):
// first for first, last for last, a first name where the new one has no last.
export function sayInstead(opening, { was, now }, only = null) {
  const cut = cutter(was, now);
  const to = Object.fromEntries(sayings(now).map((x) => [x.kind, x.text]));
  const first = to.first ?? String(now ?? '').trim();
  if (!cut || !first || (only && !linesOf(opening).some(only))) return opening;
  return reworded(opening, (text) => cut(text).map((x) => {
    if (!x.kind) return x.text;
    const name = to[x.kind] ?? first;
    return x.loud ? name.toUpperCase() : name;
  }).join(''), only);
}

// Where a student's name is said in these openings, in the order they read:
//   [{ kind, where: [names, down to it], move, text }]
//     kind   'opening' 'course' 'folder' 'chapter' 'video' 'theme' 'line' 'note'
//     move   for a note: the move it's on ("3...cxd5"), or null for the start
//     text   cut up as cutter does: [{ text, kind }], so a screen can mark the
//            name — and marks what sayInstead would change, no more, no less
// Each name once, however many chapters sit under it.
export function nameMentions(openings, name, except = '') {
  const cut = cutter(name, except);
  const out = [];
  if (!cut) return out;
  const seen = new Set();
  const look = (kind, raw, where = [], move = undefined) => {
    if (typeof raw !== 'string' || !raw) return;
    const words = kind === 'note' ? raw.split(COMMANDS).filter((_, i) => i % 2 === 0) : [raw];
    const text = words.flatMap((w, i) => [...(i ? [{ text: ' ' }] : []), ...cut(w)]);
    if (!text.some((x) => x.kind)) return;
    const key = kind === 'note' ? null : `${kind}|${where.join('|')}|${raw}`;
    if (key && seen.has(key)) return;
    if (key) seen.add(key);
    out.push({ kind, where, text, ...(move !== undefined ? { move } : {}) });
  };
  for (const o of openings ?? []) {
    look('opening', o.name);
    for (const t of o.tags ?? []) look('theme', t, [o.name]);
    for (const k of o.courses ?? []) look('course', k.name, [o.name]);
    for (const c of o.chapters ?? []) {
      look('folder', c.section, [o.name]);
      look('folder', c.subsection, [o.name]);
      look('chapter', c.name, [o.name]);
      for (const t of c.tags ?? []) look('theme', t, [o.name, c.name]);
      for (const f of [c.video, ...(c.moreVideos ?? [])]) {
        look('video', f?.title || (f?.kind === 'file' ? f.name : null), [o.name, c.name]);
      }
      for (const v of c.variations ?? []) {
        const at = [o.name, c.name, v.name];
        look('line', v.name, [o.name, c.name]);
        for (const t of v.tags ?? []) look('theme', t, at);
        const notes = Object.entries(v.comments ?? {}).map(([k, t]) => [Number(k), t]).sort((a, b) => a[0] - b[0]);
        for (const [i, t] of notes) {
          look('note', t, at, i < 0 ? null : `${moveNumberLabel(i, startFenOf(v))}${v.moves?.[i] ?? ''}`);
        }
      }
    }
  }
  return out;
}

// ---------- The other end ----------

// An opening on its way into this app under an id it doesn't know, when there's
// one of the same name and side here already: sent from the coach's own
// repertoire last month, say, and from the student's card today. It takes that
// one's ids, so its lines join it instead of arriving as a second "Caro-Kann".
//
// Only what's the same is lined up: a course or a chapter by its name, a line
// by its name, start and moves. The rest keep the ids they came with and are
// added. What's here keeps its cover, its chapters' folders and videos, its
// own order, and a note on any move the coach's copy says nothing about.
// Everything else is the usual merge (lib/backup.js), progress first.
//
// Two arriving under one name stay two: only one of them can be the one here.
export function lineUp(openings, incoming) {
  const here = openings ?? [];
  const known = new Set(here.map((o) => o.id));
  const claimed = new Set((incoming ?? []).map((o) => o.id).filter((id) => known.has(id)));
  return (incoming ?? []).map((o) => {
    if (known.has(o.id)) return o;
    const mine = here.find((x) => ownerOf(x) === null && !claimed.has(x.id) && sameName(x.name, o.name)
      && (x.color ?? null) === (o.color ?? null));
    if (!mine) return o;
    claimed.add(mine.id);
    return under(mine, o);
  });
}

function under(mine, o) {
  const courses = [...(mine.courses ?? [])];
  const courseIds = new Map();
  for (const k of o.courses ?? []) {
    const has = courses.find((x) => x.id === k.id) ?? courses.find((x) => sameName(x.name, k.name));
    if (!has) courses.push(k);
    courseIds.set(k.id, (has ?? k).id);
  }
  const { there, homes } = linesThere(o, mine);
  // Each chapter and line of theirs stands for one arriving, no more: what
  // has the id already, else the first that matches.
  const mineIds = new Set([...(mine.chapters ?? []).map((c) => c.id), ...linesOf(mine).map((v) => v.id)]);
  const taken = new Set([...(o.chapters ?? []).map((c) => c.id), ...linesOf(o).map((v) => v.id)].filter((id) => mineIds.has(id)));
  const take = (x) => { if (!x || taken.has(x.id)) return null; taken.add(x.id); return x; };
  const chapters = (o.chapters ?? []).map((c) => {
    const home = (mine.chapters ?? []).find((x) => x.id === c.id) ?? take(homes.get(c.id));
    const variations = (c.variations ?? []).map((v) => {
      const same = mineIds.has(v.id) ? null : there.get(v.id)?.variation;
      const hit = same && lineKey(same) === lineKey(v) ? take(same) : null;
      if (!hit) return v;
      return {
        ...v,
        id: hit.id,
        comments: { ...(hit.comments ?? {}), ...(v.comments ?? {}) },
        badges: { ...(hit.badges ?? {}), ...(v.badges ?? {}) },
      };
    });
    if (!home) return { ...c, courseId: courseIds.get(c.courseId) ?? null, variations };
    const { video, moreVideos, ...rest } = c;
    return {
      ...rest,
      id: home.id,
      courseId: home.courseId ?? null,
      section: home.section ?? null,
      subsection: home.subsection ?? null,
      ...(hasVideo(c) ? { video, ...(moreVideos ? { moreVideos } : {}) } : {}),
      variations,
    };
  });
  const {
    artwork, freeChapterOrder: _order, collapsed: _shut, collapsedGroups: _groups, ...rest
  } = o;
  return {
    ...rest,
    id: mine.id,
    name: mine.name,
    ...(mine.artwork ? {} : { artwork }),
    ...(courses.length || o.courses ? { courses } : {}),
    chapters,
  };
}
