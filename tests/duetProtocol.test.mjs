import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DESK_NAME, REVIEWS_NAME, reviewsPart, isGameId, fnvHex, chaptersOf, markersOf, cleanCheckIn, readPause,
  readRequest, requestLine, requestHash, levelLine, readDesk, macLine, ago,
} from '../src/lib/duet/protocol.js';

// A marker as the Mac writes it, in k parts.
function marker(word, d, { v = 1, id = '', x = 1765580000000, k = 1 } = {}) {
  const size = Math.ceil(d.length / k);
  const parts = [];
  for (let i = 0; i < k; i += 1) parts.push(d.slice(i * size, (i + 1) * size));
  return parts.map((p, i) => `${word} v=${v}${id ? ` id=${id}` : ''} x=${x} h=${fnvHex(d)} n=${d.length} p=${i + 1}/${k} d=${p} end=1`).join(' ');
}
const chapter = (study, ch, name, body) => `[Event "x"]\n[ChapterName "${name}"]\n[ChapterURL "https://lichess.org/study/${study}/${ch}"]\n\n${body}`;

test('names: the desk, the reviews study and its later parts; nothing of Chess Arcade’s', () => {
  assert.equal(DESK_NAME, 'Repertoire Lab Larry-Duet');
  assert.equal(reviewsPart(REVIEWS_NAME), 1);
  assert.equal(reviewsPart(`${REVIEWS_NAME} (2)`), 2);
  assert.equal(reviewsPart(`${REVIEWS_NAME} (1)`), 0);
  assert.equal(reviewsPart('Chess Arcade Larry-Duet reviews'), 0);
  assert.equal(reviewsPart(`${REVIEWS_NAME} (2) copy`), 0);
  assert.equal(reviewsPart(DESK_NAME), 0);
});

test('ids: Game Review’s r_ ids only', () => {
  assert.ok(isGameId('r_k3x9q0'));
  for (const bad of ['t_k3x9q0', 'abcdefgh', 'cc-123', 'r_K3X9Q0', 'r_k3x9q', '', null]) assert.ok(!isGameId(bad), bad);
});

test('fnv: Chess Arcade’s gnFnv', () => {
  assert.equal(fnvHex(''), '811c9dc5');
  assert.equal(fnvHex('a'), 'e40c292c');
  assert.equal(fnvHex('e2e4 e7e5'), fnvHex('e2e4 e7e5'));
  assert.notEqual(fnvHex('e2e4 e7e5'), fnvHex('e2e4 e7e6'));
});

test('chapters: from a study’s export', () => {
  const pgn = [chapter('AbCdEfGh', 'Ch000001', 'hb-mac', '{ hello } *'), chapter('AbCdEfGh', 'Ch000002', 'rq-r_aaaaaa', '1. e4 *')].join('\n\n');
  const chs = chaptersOf(pgn);
  assert.equal(chs.length, 2);
  assert.deepEqual(chs.map((c) => [c.studyId, c.chapterId, c.name]), [['AbCdEfGh', 'Ch000001', 'hb-mac'], ['AbCdEfGh', 'Ch000002', 'rq-r_aaaaaa']]);
  assert.ok(!chs[0].body.includes('[Event'));
  assert.deepEqual(chaptersOf('[Event "no url"]\n\n*'), []);
});

test('markers: whole records only, parts in any order, damaged ones never', () => {
  const d = 'x'.repeat(50) + 'y'.repeat(50);
  const two = marker('dzp', d, { id: 'r_aaaaaa', k: 2 });
  assert.deepEqual(markersOf(`{ ${two} }`, 'dzp').map((r) => [r.id, r.d]), [['r_aaaaaa', d]]);
  // parts swapped
  const [p1, p2] = two.split(' dzp ');
  assert.equal(markersOf(`{ dzp ${p2} } { ${p1} }`, 'dzp').length, 1);
  // a part missing, a hash wrong, a length wrong
  assert.equal(markersOf(`{ ${p1} }`, 'dzp').length, 0);
  assert.equal(markersOf(two.replace(fnvHex(d), '00000000'), 'dzp').length, 0);
  assert.equal(markersOf(two.replace(`n=${d.length}`, 'n=99'), 'dzp').length, 0);
  // another word, or a chapter far too long
  assert.equal(markersOf(two, 'dzh').length, 0);
  assert.equal(markersOf(two + 'z'.repeat(40001), 'dzp').length, 0);
});

const HB = {
  v: 1, at: 1765580000000, st: 'working', g: 'r_aaaaaa', since: 1765579000000, cv: 1,
  q: [['r_aaaaaa', 'working', 1765579000000, '', 'deep'], ['r_bbbbbb', 'queued', 1765578000000, '', 'deep'], ['r_cccccc', 'failed', 1765577000000, 'game', 'deep'],
    ['abcdefgh', 'queued', 1, '', 'deep'], ['r_dddddd', 'done', 1765576000000, 'odd', 'deep']],
  d: [['r_dddddd', 1765576000000, 'AbCdEfGh', 'Ch000009'], ['r_eeeeee', 0, 'AbCdEfGh', 'Ch000010']],
};

test('check-in: field by field, Repertoire Lab’s games only', () => {
  const h = cleanCheckIn(HB);
  assert.equal(h.st, 'working');
  assert.equal(h.g, 'r_aaaaaa');
  assert.deepEqual(h.q.map((x) => x[0]), ['r_aaaaaa', 'r_bbbbbb', 'r_cccccc', 'r_dddddd']);
  assert.equal(h.q[2][3], 'game');
  assert.equal(h.q[3][3], '', 'an unknown code is dropped');
  assert.deepEqual(h.d, [['r_dddddd', 1765576000000, 'AbCdEfGh', 'Ch000009']]);
  assert.equal(cleanCheckIn({ ...HB, v: 2 }), null);
  assert.equal(cleanCheckIn({ ...HB, at: 'soon' }), null);
  assert.equal(cleanCheckIn({ ...HB, st: 'dancing' }).st, 'idle');
  assert.equal(cleanCheckIn({ ...HB, st: 'paused', pr: 'night', pu: 5 }).pr, 'night');
  assert.equal(cleanCheckIn({ ...HB, pr: 'night' }).pr, '', 'a reason only when paused');
  // how much each reviews study holds, from a Mac that says
  assert.deepEqual(h.parts, []);
  assert.deepEqual(cleanCheckIn({ ...HB, parts: [['AbCdEfGh', 31, 1765576000000, 'odd'], ['short', 3, 5], ['AbCdEfGi', -1, 5], 'x', ['AbCdEfGj', 2, 'now']] }).parts, [['AbCdEfGh', 31, 1765576000000]]);
});

test('the desk: the newest check-in, the newest request a game, the pause switch', () => {
  const enc = (o) => encodeURIComponent(JSON.stringify(o));
  const older = marker('dzh', enc({ ...HB, at: HB.at - 1000, st: 'idle' }));
  const newer = marker('dzh', enc(HB));
  const r1 = { id: 'r_bbbbbb', at: 1765570000000, pk: 'deep', me: 'w', n: 4, s: fnvHex('e2e4 e7e5 g1f3 b8c6'), dt: 0, pri: 0, by: 'ab12cd' };
  const r2 = { ...r1, at: r1.at + 5, pri: 1 };
  const pz = `duet-pause v=1 on=1 at=1765571000000 by=ab12cd h=${fnvHex('pause|1|1765571000000')} end=1`;
  const pgn = [
    chapter('DeskDesk', 'Ch000001', 'hb-mac', `{ ${older} } { ${newer} } *`),
    chapter('DeskDesk', 'Ch000002', 'rq-r_bbbbbb', `{ ${requestLine(r1)} } 1. e4 e5 2. Nf3 Nc6 *`),
    chapter('DeskDesk', 'Ch000003', 'rq-r_bbbbbb', `{ ${requestLine(r2)} } 1. e4 e5 2. Nf3 Nc6 *`),
    chapter('DeskDesk', 'Ch000004', 'pz-mac', `{ ${pz} } *`),
  ].join('\n\n');
  const desk = readDesk(chaptersOf(pgn));
  assert.equal(desk.hb.at, HB.at);
  assert.equal(desk.rq.size, 1);
  assert.equal(desk.rq.get('r_bbbbbb').pri, 1);
  assert.equal(desk.rq.get('r_bbbbbb').chapterId, 'Ch000003');
  assert.deepEqual(desk.pz, { at: 1765571000000, on: 1 });
  assert.equal(desk.n, 4, 'every chapter counts towards what the desk can hold');
});

test('requests: written and read back; a tampered or misnamed one is no request', () => {
  const r = { id: 'r_k3x9q0', at: 1765580000000, me: 'b', n: 74, s: '1a2b3c4d', dt: 1765497600000, pri: 0, by: 'ab12cd' };
  const line = requestLine(r);
  assert.match(line, /^rl-request v=1 id=r_k3x9q0 at=1765580000000 pk=deep me=b n=74 s=1a2b3c4d dt=1765497600000 pri=0 by=ab12cd h=[0-9a-f]{8} end=1$/);
  const back = readRequest({ name: 'rq-r_k3x9q0', body: `{ ${line} } 1. e4 *` });
  assert.deepEqual(back, { ...r, pk: 'deep' });
  assert.equal(requestHash(back), line.match(/ h=([0-9a-f]{8})/)[1]);
  assert.equal(readRequest({ name: 'rq-r_other1', body: `{ ${line} }` }), null, 'the chapter names another game');
  assert.equal(readRequest({ name: 'rq-r_k3x9q0', body: `{ ${line.replace('me=b', 'me=w')} }` }), null, 'tampered');
});

test('what a student knows: a marker of its own, and only a Mac that reads it says so', () => {
  const line = levelLine('First grader, beat a 1000; “knows” forks & pins {really} \u265e');
  const m = /^rl-level v=1 h=([0-9a-f]{8}) t=(\S+) end=1$/.exec(line);
  assert.ok(m, line);
  assert.equal(m[1], fnvHex(m[2]));
  assert.equal(decodeURIComponent(m[2]), 'First grader, beat a 1000; “knows” forks & pins {really} \u265e');
  assert.ok(!/[{}"\n[\]]/.test(line), 'nothing that would end the comment it stands in');
  for (const none of ['', '  ', null, undefined]) assert.equal(levelLine(none), '');
  assert.equal(cleanCheckIn({ ...HB, lv: 1 }).lv, 1);
  for (const lv of [undefined, 0, '1', -1, 1.5]) assert.equal(cleanCheckIn({ ...HB, lv }).lv, 0);
});

test('the pause switch: only a whole, signed one', () => {
  const ok = `duet-pause v=1 on=0 at=12345 by=ab h=${fnvHex('pause|0|12345')} end=1`;
  assert.deepEqual(readPause({ name: 'pz-mac', body: ok }), { at: 12345, on: 0 });
  assert.equal(readPause({ name: 'pz-mac', body: ok.replace('on=0', 'on=1') }), null);
  assert.equal(readPause({ name: 'hb-mac', body: ok }), null);
});

test('the Mac’s line, in words', () => {
  const now = HB.at + 5 * 60e3;
  const h = cleanCheckIn(HB);
  const w = macLine(h, now, (id) => (id === 'r_aaaaaa' ? 'Ana vs Theo' : ''));
  assert.match(w.text, /^Your Mac is analysing “Ana vs Theo”, since /);
  assert.deepEqual(w.counts, { waiting: 1, working: 1, failed: 1, done: 1 });
  assert.equal(w.late, false);
  assert.match(macLine({ ...h, st: 'idle' }, now).text, /^Your Mac is on and waiting for games \(checked in 5 minutes ago\)\.$/);
  assert.match(macLine({ ...h, st: 'paused', pu: 0 }, now).text, /^Your Mac has paused reviews\.$/);
  const late = macLine(h, HB.at + 3 * 3600e3);
  assert.equal(late.late, true);
  assert.match(late.text, /last checked in 3 hours ago/);
  assert.equal(macLine(null, now).late, true);
  assert.equal(ago(0, 30e3), 'just now');
  assert.equal(ago(0, 3 * 86400e3), '3 days ago');
});

test('check-in: which check failed, only where there is one', () => {
  const row = (...x) => cleanCheckIn({ ...HB, q: [['r_k3x9q0', ...x]] }).q[0];
  assert.deepEqual(row('failed', 5, 'checks', 'deep'), ['r_k3x9q0', 'failed', 5, 'checks', 'deep']);
  assert.deepEqual(row('failed', 5, 'checks', 'deep', 'links', '23...Qxe4'), ['r_k3x9q0', 'failed', 5, 'checks', 'deep', 'links', '23...Qxe4']);
  assert.deepEqual(row('failed', 5, 'checks', 'deep', 'count'), ['r_k3x9q0', 'failed', 5, 'checks', 'deep', 'count', '']);
  assert.deepEqual(row('failed', 5, 'checks', 'deep', 'links', 'a "quote"'), ['r_k3x9q0', 'failed', 5, 'checks', 'deep', 'links', '']);
  assert.deepEqual(row('failed', 5, 'larry', 'deep', 'links'), ['r_k3x9q0', 'failed', 5, 'larry', 'deep']);
  assert.deepEqual(row('working', 5, 'checks', 'deep', 'links'), ['r_k3x9q0', 'working', 5, 'checks', 'deep']);
});
