// What a student already knows, in the coach's own words: "First grader, has
// beaten 1000s, knows forks and pins." The coach's alone: kept by card in the
// coach's own settings (settings.levelNotes), never on the card's profile,
// which a linked student's app can be sent. A written review is rewritten to
// suit it (lib/duet/rewrite), and the Mac is told it with a game
// (lib/duet/sending) — both times without the student's name.
// Pure — tests/duetLevel.test.mjs.

export const LEVEL_MAX = 200;

const chars = (s) => Array.from(s).filter((c) => !/^[\ud800-\udfff]$/.test(c)); // (never half of a pair)

// One line of words, of the length a note may have.
export function cleanLevel(v) {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const line = v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  return chars(line).slice(0, LEVEL_MAX).join('').trim();
}

const notesOf = (settings) => {
  const v = settings?.levelNotes;
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
};
const kept = (notes, id) => (Object.prototype.hasOwnProperty.call(notes, id) ? notes[id] : '');

// A student's note, by their card's id; '' when there's none.
export const levelOf = (settings, playerId) => (playerId ? cleanLevel(kept(notesOf(settings), playerId)) : '');

// The settings with a card's note written, or taken out when it's blank: the
// very same settings when nothing changes.
export function withLevel(settings, playerId, text) {
  if (!playerId) return settings;
  const notes = notesOf(settings);
  const next = cleanLevel(text);
  if (next === kept(notes, playerId)) return settings;
  const all = { ...notes };
  if (next) all[playerId] = next; else delete all[playerId];
  return { ...settings, levelNotes: all };
}

// ---------- Without a name ----------

// Words that are no one's name here, whatever a card or a game calls someone.
const WORDS = new Set(('white black king queen bishop knight rook pawn castle check mate chess game move square board '
  + 'opponent player student coach computer engine unknown anonymous guest none the and for you your his her not but jr sr ii iii iv').split(' '));
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The names in `names` as they may turn up in a text: whole, then their parts;
// one kept in capitals (a rating list's) as it's written, too.
export function nameForms(names) {
  const whole = new Set();
  const parts = new Set();
  for (const n of names ?? []) {
    const name = String(n ?? '').replace(/\s+/g, ' ').trim();
    if (name.length < 2 || !/[A-Za-zÀ-ɏ]/.test(name) || WORDS.has(name.toLowerCase())) continue;
    const shouted = /[A-ZÀ-Þ]{3}/.test(name) && name === name.toUpperCase();
    const written = shouted ? name.toLowerCase().replace(/(^|[\s'’-])(\S)/g, (m, a, c) => a + c.toUpperCase()) : name;
    for (const one of new Set([name, written])) {
      whole.add(one);
      const bits = one.split(/[\s,]+/).filter(Boolean);
      if (bits.length > 1) for (const p of bits) if (p.length > 2 && /^[A-ZÀ-Þ]/.test(p) && !WORDS.has(p.toLowerCase())) parts.add(p);
    }
  }
  return [...whole, ...[...parts].filter((p) => !whole.has(p))].sort((a, b) => b.length - a.length);
}

// `text` with every such name put through to(name). (No letter or digit beside
// it: "Ana" is not in "Analysis".)
export function swapNames(text, names, to) {
  const forms = nameForms(names);
  if (!forms.length) return String(text ?? '');
  const re = new RegExp(`(^|[^A-Za-z0-9À-ɏ])(${forms.map(escaped).join('|')})(?![A-Za-z0-9À-ɏ])`, 'g');
  return String(text ?? '').replace(re, (m, before, name, at, all) => before + to(name, !all.slice(0, at + before.length).trim() || /[.!?]\s*$/.test(all.slice(0, at + before.length))));
}

// The note as it leaves the app: a name in it is "the student".
export function levelToSend(level, names) {
  return cleanLevel(swapNames(cleanLevel(level), names, (n, first) => (first ? 'The student' : 'the student')));
}
