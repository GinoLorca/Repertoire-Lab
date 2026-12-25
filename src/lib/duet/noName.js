// No name on a review. What the coach accepts from Larry-Duet becomes the
// coach's own review of the game, and a linked student reads it there: nothing
// in it says who, or what, wrote it (2026-12-25) — not its title ("Larry's
// Game Analysis — Classical Caro-Kann" is "Game Analysis — Classical
// Caro-Kann"), not a byline, not a sentence, not a comment or a mark's note.
//
//   · unsigned(P) — a delivery without the name: what the coach reads beside a
//     game, and so what accepting it writes;
//   · unnamed(records) — a game's review records as any screen shows them, the
//     coach's or a student's, whatever is still stored;
//   · tidy(players) — the reviews kept before this rule: what to write, on the
//     device whose copy it is, for the name to be gone from them too.
//
// A sentence is left out whole when it says the name, unless the name was only
// said around it ("Larry says that …", "…, according to Larry"). A game
// between players keeps its players: one called Larry is never taken for it.
// Pure — tests/duetNoName.test.mjs.

import { parseAn } from '../reviewOnBoard';
import { writesReviewLayer, withGameReview } from '../gameReviewBridge';
import { cleanGameReview, parseDoc, sameGameReview } from '../analysisDoc';

// ---------- The names ----------

const AP = "['’\\u0060\\u00b4]"; // an apostrophe, however it was typed
const OF = `(?:${AP}[sS]\\b|${AP})`; // …'s
const LARRY = '(?:[Ll]arrys?|LARRYS?)';
const DUET = '[\\s\\-\\u2010-\\u2015]{0,3}(?:[Dd]uet|DUET)';
const PAIR = LARRY + DUET; // no player is called that
const WHO = {
  larry: `${LARRY}(?!${DUET})`, // (never half of the pair)
  // (alone it is also a word, "a knight duet": a name only where it owns or does something)
  duet: `(?:Duet|DUET)(?=${AP}[sS]\\b|\\s+(?:game\\s+)?(?:[Rr]eview|[Aa]nalysis|[Rr]eport|says|thinks|suggests|found|finds|likes|sees|agrees)\\b)`,
  claude: '(?:Claude|CLAUDE)',
  gpt: '(?:[Cc]hat\\s?GPT|CHATGPT|GPT(?:-?\\d[\\w.]*)?)',
  ai: 'AI',
};
const MAYBE = /larry|duet|claude|gpt|\bAI\b/i; // anything to look at at all
// A move, where a sentence's first letter must stay small (dxc5, e4).
const MOVE = /^(?:O-O|0-0|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8])/;

// The players a review's own heading names ("**White:** Larry K. (503)").
function playersIn(text) {
  const out = [];
  for (const m of String(text ?? '').matchAll(/(?:^|\n|[·|;]\s*)[^\w\n]*(?:White|Black|Opponent)[^\w\n]{0,3}:[^\w\n]*([^·|\n]+)/g)) out.push(m[1]);
  return out;
}

// The rules for one game: `known`, the names of the people in it.
const rulesMemo = new Map();
function rulesFor(known) {
  const text = known.filter(Boolean).join('\n');
  const free = Object.keys(WHO).filter((k) => !new RegExp(`\\b${WHO[k]}\\b`, 'i').test(text));
  const id = free.join();
  const kept = rulesMemo.get(id);
  if (kept) return kept;
  const one = `(?:${[
    PAIR, ...free.map((k) => WHO[k]),
    // (a player's name otherwise, but never on a review's own title)
    ...(free.includes('larry') ? [] : [`${LARRY}(?=${AP}[sS]\\s+(?:[Gg]ame\\s+|GAME\\s+)?(?:[Aa]nalysis|ANALYSIS|[Rr]eview|REVIEW|[Rr]eport|REPORT|[Bb]reakdown)\\b)`]),
  ].join('|')})`;
  const N = `\\b(?:[Cc]oach\\s+)?${one}\\b`;
  const NN = `${N}(?:\\s*(?:&|\\+|\\/|,|\\band\\b|\\bwith\\b)\\s*(?:${one}|Stockfish(?:\\s*\\d+(?:\\.\\d+)?)?)\\b)*`;
  const OWN = `(?:${NN}${OF}|\\b[Ll]arrys\\b)`;
  const LEAD = '^([\\s"\'“‘(*_]*)';
  const SAYS = '(?:says|said|thinks|believes|feels|notes|adds|reckons|argues|explains|points\\s+out|would\\s+say|likes\\s+to\\s+say|always\\s+says)';
  const PUTS = '(?:says|puts\\s+it|sees\\s+it|notes|would\\s+say|likes\\s+to\\s+say|always\\s+says)';
  const VIEW = '(?:view|opinion|words|book|eyes)';
  const re = (s, f = '') => new RegExp(s, f);
  const R = {
    named: re(`\\b${one}\\b`),
    // "(Larry-Duet)", "[checked by Claude]"
    aside: re(`\\s*[([][^()[\\]]*${N}[^()[\\]]*[)\\]]`, 'g'),
    // in a title: a byline, "Larry's", "Larry-Duet:", "Larry-Duet Review", "… — Larry"
    byline: re(`\\s*[,|·•–—-]?\\s*(?:\\b(?:written|prepared|annotated|analy[sz]ed|reviewed|made|checked|put\\s+together)\\s+)?\\b(?:by|from|with)\\s+${NN}`, 'gi'),
    own: re(`(?:\\b[Tt]he\\s+)?${OWN}\\s*(?:\\bown\\s+)?`, 'g'),
    front: re(`^\\s*${NN}\\s*[:|·•–—-]+\\s*`),
    word: re(`${NN}\\s+(?=(?:game\\s+)?(?:review|analysis|report|notes|breakdown|verdict|summary|recap)\\b)`, 'gi'),
    back: re(`\\s*[:|·•,–—-]+\\s*${NN}\\s*$`),
    // round a statement, which stays
    around: [
      [re(`${LEAD}${OWN}\\s+(?=[^.!?:]{1,40}:\\s+\\S)`), '$1'],
      [re(`${LEAD}${OWN}\\s+(?=(?:(?:main|big|best|final|first|own|key)\\s+)?(?:advice|suggestion|recommendation|pick|choice|point|verdict|idea|takeaway|lesson|rule|tip|plan|message)\\s+(?:is|was|here)\\b)`), '$1The '],
      [re(`${LEAD}${N}\\s+${SAYS}\\s*(?:that\\s+|[:,]\\s*)`), '$1'],
      [re(`${LEAD}${N}\\s+(?:thinks|believes|feels|reckons)\\s+(?=O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8]\\b|\\d+\\.|(?:you|your|the|this|that|these|those|White|Black|there|both|every|each|an)\\b|it\\b(?!\\s+(?:over|through)\\b)|a\\b(?!\\s+lot\\b))`), '$1'],
      [re(`${LEAD}(?:[Aa]ccording\\s+to\\s+${N}|[Ii]n\\s+${OWN}\\s+${VIEW}|[Aa]s\\s+${N}\\s+${PUTS}|[Ff]or\\s+${N})\\s*[,:]\\s*`), '$1'],
      [re(`\\s*,\\s*(?:according\\s+to\\s+${N}|in\\s+${OWN}\\s+${VIEW}|as\\s+${N}\\s+${PUTS})\\s*,`), ''],
      [re(`\\s*,?\\s*(?:according\\s+to\\s+${N}|in\\s+${OWN}\\s+${VIEW}|as\\s+${N}\\s+${PUTS})(?=\\s*(?:[.!?…]|$))`), ''],
      [re(`(,?)(["”’']?)\\s*\\bsays\\s+${N}(?=\\s*(?:[.!?…]|$))`), (m, comma, quote) => (quote ? comma + quote : '')],
    ],
  };
  rulesMemo.set(id, R);
  return R;
}

// ---------- The words ----------

const has = (s) => /[A-Za-z0-9À-ɏ]/.test(s);
// Its first letter large again, once what stood before it is gone; a move's stays as it is.
function capital(s) {
  const m = /^([\s"'“‘(*_]*)([a-z])/.exec(s);
  if (!m || MOVE.test(s.slice(m[1].length))) return s;
  return m[1] + m[2].toUpperCase() + s.slice(m[1].length + 1);
}
// All that's left of a sign-off once the name is off it ("Your coach, Larry").
const SIGNED = /^\W*(?:your\s+)?(?:(?:chess\s+)?(?:coach|friend|teacher|trainer|analyst|assistant)|best(?:\s+(?:wishes|regards))?|cheers|yours(?:\s+(?:truly|sincerely))?|sincerely|regards|thanks|love)\W*$/i;
const endsSentence = (s) => /[.!?…]["'”’)\]*_]*\s*$/.test(s);

// A title or a heading: the name off it, the rest kept; null when that's nothing, or the name is part of what it says.
function cleanTitle(R, text) {
  const s = text.replace(R.byline, '').replace(R.own, '').replace(R.front, '').replace(R.word, '').replace(R.back, '')
    .replace(/^[\s:|·•,;–—-]+/, '').replace(/[\s|·•,;–—-]+$/, '').replace(/ {2,}/g, ' ');
  if (!has(s) || R.named.test(s) || (s !== text && SIGNED.test(s))) return null;
  return capital(s.replace(/^take$/i, 'Takeaway'));
}

// A paragraph's sentences, each with the space after it. "7. Nf3", "12... Nc6" and "vs. Ana" don't end one.
export function sentences(s) {
  const out = [];
  let at = 0;
  for (const m of s.matchAll(/([.!?…]{1,8}["'”’)\]*_]{0,6})(\s+)(?=["'“‘(*_]*(?:[A-Z0-9À-Þ]|[a-h](?:x[a-h])?[1-8]))/g)) {
    const end = m.index + m[1].length;
    const before = s.slice(at, end);
    const next = end + m[2].length;
    if (/(?:^|[\s(])\d{1,3}(?:\.{1,3}|…)$/.test(before) && MOVE.test(s.slice(next))) continue;
    if (/\b(?:vs|e\.g|i\.e|cf|no|mr|mrs|ms|dr|st|approx)\.$/i.test(before)) continue;
    out.push(s.slice(at, next));
    at = next;
  }
  if (at < s.length) out.push(s.slice(at));
  return out;
}

function cleanSentence(R, s) {
  if (!R.named.test(s)) return s;
  let t = s;
  for (const [re, to] of R.around) {
    const next = t.replace(re, to);
    if (next !== t) t = capital(next);
  }
  return R.named.test(t) ? '' : t;
}

// Words of any length: the sentences that name it left out; '' when that's all of them.
function cleanProse(R, text) {
  if (!R.named.test(text)) return text;
  // its label ("**Larry's take:** …", "Larry: …")
  const l = /^((?:\*\*|__)?)([^:*_\n]{1,48})((?:\*\*|__)?:(?:\*\*|__)?)(\s+)(\S[\s\S]*)$/.exec(text);
  if (l && !/[.!?]\s/.test(l[2])) {
    const rest = cleanProse(R, l[5]);
    if (!has(rest)) return '';
    if (!R.named.test(l[2])) return l[1] + l[2] + l[3] + l[4] + rest;
    const says = new RegExp(`^\\s*${'(?:says|said|adds|notes)'}\\b`).test(l[2].replace(R.named, ''));
    const label = says ? null : cleanTitle(R, l[2].trim());
    return label ? l[1] + label + l[3] + l[4] + rest : capital(rest);
  }
  let out = sentences(text).map((s) => cleanSentence(R, s)).join('').trim();
  if ((out.match(/\*\*/g) ?? []).length % 2) out = out.replace(/\*\*/g, ''); // a bold that began, or ended, in what's gone
  return has(out) ? out.replace(/,(["”])([.!?])/g, '$2$1') : '';
}

// One line of a review: as it is, without the name, or null (nothing of it left). `title`: its first.
function cleanLine(R, line, title) {
  if (!R.named.test(line)) return line;
  // (long runs of spaces or of one sign, cut short: nothing below is slow on them)
  const was = line.replace(/[^\S\t]{2,}/g, (run, at) => (at ? ' ' : run.slice(0, 8))).replace(/([^\w\s])\1{3,}/g, '$1$1$1');
  // a table's row, cell by cell
  if (/^\s*\|.*\|\s*$/.test(was) || was.includes('\t')) {
    const by = was.includes('\t') ? '\t' : '|';
    const cells = was.split(by).map((c) => {
      const t = c.trim().replace(R.aside, '');
      return R.named.test(c) ? cleanProse(R, t) || cleanTitle(R, t) || ' ' : c;
    });
    return cells.some(has) ? cells.join(by) : null;
  }
  const s = was.replace(R.aside, '');
  if (!has(s)) return null;
  if (!R.named.test(s)) return s;
  const head = /^(\s*#{1,6}\s+)(.*?)\s*#*\s*$/.exec(s);
  if (head) {
    const bold = /^(\*\*|__)(.*)\1$/.exec(head[2]);
    const t = cleanTitle(R, bold ? bold[2] : head[2]);
    return t && head[1] + (bold ? bold[1] + t + bold[1] : t);
  }
  // all of it bold, or italic: a heading too, unless it's a sentence
  const wrap = /^(\s*)(\*\*|__|\*|_)([^*_]+)\2\s*$/.exec(s);
  if (wrap) {
    const t = endsSentence(wrap[3]) ? cleanProse(R, wrap[3]) : cleanTitle(R, wrap[3]);
    return t ? wrap[1] + wrap[2] + t + wrap[2] : null;
  }
  // the heading's facts on one line ("**White:** … · **Black:** … · Analysis by Larry")
  const facts = s.split(/(\s+[·|]\s+)/);
  if (facts.length > 1) {
    const kept = [];
    for (let i = 0; i < facts.length; i += 2) {
      const t = R.named.test(facts[i]) ? cleanTitle(R, facts[i]) : facts[i];
      if (t && (t === facts[i] || !/^\W*(?:game\s+)?(?:analysis|review|report|notes)\W*$/i.test(t))) kept.push(kept.length ? facts[i - 1] + t : t);
    }
    return kept.length ? kept.join('') : null;
  }
  const mark = /^(\s*(?:>\s*)?(?:[-*+•]\s+|\d{1,2}[.)]\s+)?)(.*)$/.exec(s);
  const short = !endsSentence(mark[2]) && mark[2].length <= 120;
  const t = (title && short && cleanTitle(R, mark[2])) || cleanProse(R, mark[2]) || (short && cleanTitle(R, mark[2]));
  return t ? mark[1] + t : null;
}

const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/; // --- between two reviews on one tab
const levelOf = (s) => /^\s*(#{1,6})\s/.exec(s ?? '')?.[1].length ?? 0;

// Lines with some of them gone ([{ s, gone?, rule? }]) closed up again: a
// heading whose words are all gone goes with them, and so does the empty line
// that stood beside what's gone.
export function closeUp(was) {
  const lines = was.map((l) => ({ ...l }));
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const level = lines[i].gone ? 0 : levelOf(lines[i].s);
    if (!level) continue;
    let left = false;
    let lost = false;
    for (let j = i + 1; j < lines.length && !lines[j].rule; j += 1) {
      const l = lines[j].gone ? 0 : levelOf(lines[j].s);
      if (l && l <= level) break;
      if (lines[j].gone) lost = true;
      else if (lines[j].s.trim()) left = true;
    }
    if (lost && !left) { lines[i].s = null; lines[i].gone = true; }
  }
  const out = [];
  let dropped = false;
  for (const l of lines) {
    if (l.gone) { dropped = true; continue; }
    const blank = !l.s.trim();
    if (dropped && blank && (!out.length || !out[out.length - 1].trim())) continue;
    out.push(l.s);
    if (!blank) dropped = false;
  }
  while (out.length && (!out[0].trim() || RULE.test(out[0]))) out.shift();
  while (out.length && (!out[out.length - 1].trim() || RULE.test(out[out.length - 1]))) out.pop();
  return out;
}

// Whether a text still says it. `names`: the people in the game (gameNames).
export function named(text, names = []) {
  const s = String(text ?? '');
  return MAYBE.test(s) && rulesFor([...names, ...playersIn(s)]).named.test(s);
}

// The text without it — the very same text when it doesn't say it. `title`:
// a whole review, whose first line is its title.
export function withoutName(text, names = [], { title = false } = {}) {
  const src = String(text ?? '');
  if (!MAYBE.test(src)) return src;
  const R = rulesFor([...names, ...playersIn(src)]);
  if (!R.named.test(src)) return src;
  let first = title;
  const lines = src.split('\n').map((was) => {
    if (!was.trim()) return { s: was };
    if (RULE.test(was)) { first = title; return { s: was, rule: true }; }
    const s = cleanLine(R, was, first);
    first = false;
    return { s, gone: s === null };
  });
  const out = closeUp(lines);
  // nothing gets past this: a line that still says it isn't kept
  return out.filter((l) => !R.named.test(l)).join('\n');
}

// The people in a game, as Repertoire Lab has them.
export const gameNames = (game, player) => [game?.meta?.white, game?.meta?.black, player?.name].filter((n) => typeof n === 'string' && n.trim());

// ---------- A delivery ----------

const TEXTS = [['c', 1], ['k', 2], ['o', 2], ['t', 6]]; // where the marks hold words
const given = new WeakMap(); // a mark's row without the name -> the row as delivered
// A row as it was delivered: what a suggestion is known by (lib/duet/suggest) never changes with this rule.
export const asDelivered = (row) => given.get(row) ?? row;

const unsignedMemo = new WeakMap();
// A delivery (lib/duet/door's packet) without the name; the packet itself when
// it never says it. A comment that said nothing else isn't in it.
export function unsigned(P, names = []) {
  if (!P?.mk) return P;
  const id = names.join('\n');
  const kept = unsignedMemo.get(P);
  if (kept?.id === id) return kept.C;
  const people = [...names, ...playersIn(P.rv)];
  const rv = withoutName(P.rv, names, { title: true });
  let changed = rv !== P.rv;
  const mk = { ...P.mk };
  for (const [f, i] of TEXTS) {
    mk[f] = (P.mk[f] ?? []).map((row) => {
      if (typeof row[i] !== 'string') return row;
      const t = withoutName(row[i], people);
      if (t === row[i]) return row;
      const next = row.slice();
      if (t || i < row.length - 1) next[i] = t; else next.length = i; // (no note: a row without one)
      given.set(next, row);
      changed = true;
      return next;
    });
  }
  mk.c = mk.c.filter((row) => row.length > 1);
  const C = changed ? { ...P, rv, mk } : P;
  unsignedMemo.set(P, { id, C });
  return C;
}

// ---------- A game's records ----------

// A game's review records ({ note, an, lr, … }) with nobody's name on the
// written review — the same object when there's none on it.
export function unnamed(records, names = []) {
  if (typeof records?.lr !== 'string' || !records.lr) return records;
  const lr = withoutName(records.lr, names, { title: true });
  if (lr === records.lr) return records;
  const out = { ...records };
  if (lr.trim()) out.lr = lr; else delete out.lr;
  return out;
}

// …and the words accepted from delivery P before this rule, in its analysis.
function unnamedMarks(an, P, names) {
  const C = unsigned(P, names);
  const A = C !== P && an ? parseAn(an) : null;
  if (!A) return an;
  let n = 0;
  for (const [f, i] of TEXTS) {
    if (!Array.isArray(A[f])) continue;
    const said = P.mk[f].map((row) => [row, C.mk[f].find((x) => asDelivered(x) === row)?.[i] ?? '']).filter(([row, t]) => typeof row[i] === 'string' && row[i] && row[i] !== t);
    for (const [row, t] of said) {
      A[f] = A[f].flatMap((x) => {
        if (!Array.isArray(x) || typeof x[i] !== 'string' || !x[i].includes(row[i]) || JSON.stringify(x[0]) !== JSON.stringify(row[0])) return [x];
        n += 1;
        const next = x.slice();
        next[i] = x[i].split(row[i]).join(t).replace(/\n{2,}/g, '\n').trim();
        return f === 'c' && !next[i] ? [] : [next];
      });
    }
  }
  return n ? JSON.stringify(A) : an;
}

// The reviews kept before this rule, accepted or pasted in: what the store is
// to write for the name to be gone from this account's own copies ([] when
// there's nothing to do; store's tidyReviews). A copy is written only by the
// account it's in: the coach's of a student's own game is the coach's layer
// (and goes to them again, if it was sent), a game the coach typed in reaches
// them as any change to it does, and what a coach put in this account is
// theirs to correct (it's shown without the name meanwhile). When a review was
// written stays as it was, so no copy passes for a newer one. `seen`: games
// already looked at; packetOf(game): the delivery kept here for it, or null.
//   { playerId, gameId, from, records } — the game's own copy: what it holds, and is to
//   { playerId, gameId, from, body, publish } — the coach's layer; publish: they have it
export function tidy(players, { seen = new WeakSet(), packetOf = () => null } = {}) {
  const out = [];
  for (const player of players ?? []) {
    for (const game of player.games ?? []) {
      if (seen.has(game)) continue;
      seen.add(game);
      const names = gameNames(game, player);
      const P = packetOf(game);
      const at = { playerId: player.id, gameId: game.id };
      const clean = (rec) => {
        const next = unnamed(rec, names);
        const an = P && rec ? unnamedMarks(rec.an, P, names) : rec?.an;
        return an === rec?.an ? next : { ...next, an };
      };
      if (!writesReviewLayer(game, player)) {
        const from = game.addedBy ? null : cleanGameReview(game.gameReview);
        const records = clean(from);
        if (records !== from) out.push({ ...at, from, records });
        continue;
      }
      const from = game.review?.body;
      if (typeof from !== 'string' || !(P || MAYBE.test(from))) continue;
      const was = cleanGameReview(parseDoc(from)?.gameReview);
      const records = clean(was);
      if (records === was) continue;
      const { savedAt = 0, editedAt = 0 } = game.review;
      out.push({ ...at, from, body: withGameReview(from, game, records), publish: savedAt > 0 && savedAt >= editedAt });
    }
  }
  return out;
}

// The game with one of those written (`now`: when the coach's layer goes out
// again). The game itself when it's no longer what that was made from: someone
// has changed it since, and it's looked at anew.
export function tidied(game, x, now = Date.now()) {
  if (x.body !== undefined) {
    if (game.review?.body !== x.from) return game;
    return { ...game, review: { ...game.review, body: x.body, ...(x.publish ? { editedAt: now, savedAt: now } : {}) } };
  }
  if (!sameGameReview(cleanGameReview(game.gameReview), x.from)) return game;
  const next = { ...game };
  const rec = cleanGameReview(x.records);
  if (rec) next.gameReview = rec; else delete next.gameReview;
  return next;
}
