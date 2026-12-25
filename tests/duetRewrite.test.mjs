import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  askFor, finish, newIn, onlyKnown, peopleIn, splitHead,
} from '../src/lib/duet/rewrite.js';
import { itemsOf } from '../src/lib/duet/suggest.js';
import { askClaude, askProblem } from '../src/lib/duet/askClaude.js';
import {
  startRewrite, cancelRewrite, rewriteOf, loadRewrite, setDraft, markUsed, forgetRewrites, subscribe,
} from '../src/lib/duet/rewrites.js';

const GAME = {
  moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 c5 dxc5 Qxd1+ Kxd1 Nc6'.split(' '),
  meta: { white: 'Ana Ruiz', black: 'Cam' },
};
const HEAD = `Game Analysis — Classical Caro-Kann

**White:** Ana Ruiz (503)
**Black:** you (663)
**Result:** 1–0 — White won after 7...Nc6. The reason the game ended was not recorded.
**Date:** November 21, 2026
**Opening:** Caro-Kann Defense, Classical Variation (B18)`;
const BODY = `## Game Summary

You developed your bishop to f5 with an attack on the knight. When the knight retreated, you challenged the center with 5...c5. That gave Ana a chance to attack the bishop and the b7-pawn with one queen move. Your opponent chose 6.dxc5 instead, opening the d-file. The queens came off with 6...Qxd1+ 7.Kxd1, and White could no longer castle.

## The Moment to Remember

After 5...c5 White could play 6.Qf3, attacking your bishop on f5 and your b7-pawn together. A calmer way was 5...Bg6, keeping the bishop, and then ...Nd7 and ...e6.

## Homework

- 10 double-attack puzzles a day
- One more Caro-Kann this week`;
const REVIEW = `${HEAD}\n\n${BODY}`;
const P = {
  id: 'r_k3x9q0', x: 10, me: 'b', n: 14, rv: REVIEW,
  mk: {
    l: [[10, 'd1f3', 'f5g6']],
    c: [[10, 'This opens the path to b7.'], [8, 'Your bishop comes out before e6 shuts it in, Cam.']],
    m: [[9, 'Gd1f3', '']], b: [[10, 'm']], k: [], q: [], o: [], t: [], h: [],
  },
};
const PLAYER = { name: 'Cam', profile: { chesscom: 'wavy_jr' } };
const ask = (more = {}) => askFor({
  review: REVIEW, P, mark: {}, game: GAME, side: 'b', level: 'Cam is a first grader, knows forks', player: PLAYER, ...more,
});

test('what is asked: the review, its notes and the game, for that reader, and no one’s name', () => {
  const a = ask();
  assert.match(a.user, /^<reader>The student is a first grader, knows forks<\/reader>\nThe student played Black\./);
  assert.match(a.user, /<game>\n1\. e4 c6 2\. d4 d5 .* 7\. Kxd1 Nc6\n<\/game>/);
  assert.match(a.user, /4\.\.\. Bf5 — Your bishop comes out before e6 shuts it in, \[\[student\]\]\./);
  assert.match(a.user, /A line not played — 6\.Qf3 Bg6/);
  assert.match(a.user, /That gave \[\[opponent\]\] a chance/);
  assert.ok(!/\bAna\b|Ruiz|\bCam\b|wavy_jr/.test(a.user + a.system), 'names stay here');
  assert.ok(!/November|Date/.test(a.user), 'nor when it was played');
  assert.match(a.user, /<top>[\s\S]*Result[\s\S]*<\/top>/);
  const sent = a.user.slice(a.user.indexOf('<review>'));
  assert.ok(sent.startsWith('<review>\n## Game Summary') && !sent.includes('Result'), 'the title and facts are not to be rewritten');
  assert.deepEqual(a.tags, { student: 'Cam', opponent: 'Ana' }, 'each as the review itself writes them');
  assert.match(a.system, /the review has about \d+ characters\. Aim for about \d+, and never go past \d+\./);
  // a note the coach dismissed, and marks without words, are not sent
  const no = itemsOf(P).find((x) => x.kind === 'comment' && x.at === 10).id;
  const b = ask({ mark: { n: no } });
  assert.ok(!b.user.includes('opens the path') && b.user.includes('shuts it in'));
  assert.ok(!/Larry|Duet/i.test(a.user + a.system));
  // without a note of the coach’s it still says who reads
  assert.match(ask({ level: '' }).user, /^<reader>A young student/);
  // how much room there is
  assert.ok(Number(/past (\d+)/.exec(ask({ room: 3000 }).system)[1]) < 3000 - HEAD.length);
  // how long to aim for: half as long again, and always within that room
  const lengths = (x) => [/has about (\d+)/, /Aim for about (\d+)/, /past (\d+)/].map((re) => Number(re.exec(x.system)[1]));
  for (const x of [a, ask({ room: 3000 }), ask({ room: 900 }), ask({ review: `${HEAD}\n\n## Game Summary\n\n${'Your knight took a pawn. '.repeat(360)}` })]) {
    const [size, aim, max] = lengths(x);
    assert.ok(aim < max && aim <= Math.max(400, size * 1.5) + 50, `${size} → ${aim} of ${max}`);
    assert.equal(x.aim, aim);
  }
});

test('a review’s head: its title and facts, whichever way they’re written', () => {
  assert.deepEqual(splitHead(REVIEW), { head: HEAD, body: BODY });
  assert.deepEqual(splitHead('Title\n\n- **White:** A\n- **Black**: B\n\nText'), { head: 'Title\n\n- **White:** A\n- **Black**: B', body: 'Text' });
  assert.deepEqual(splitHead('# Title\nWhite: A\nBlack: B\nText here'), { head: '# Title\nWhite: A\nBlack: B', body: 'Text here' });
  assert.deepEqual(splitHead('Just words.\n\nMore.'), { head: '', body: 'Just words.\n\nMore.' }, 'no facts: no head');
  assert.deepEqual(splitHead(''), { head: '', body: '' });
});

test('who is who in a game', () => {
  assert.deepEqual(peopleIn(GAME, PLAYER, 'b'), { student: ['Cam', 'Cam', 'wavy_jr'], opponent: ['Ana Ruiz'] });
  assert.deepEqual(peopleIn({ meta: { white: 'Cam' } }, PLAYER, 'w'), { student: ['Cam', 'Cam', 'wavy_jr'], opponent: [] });
  assert.deepEqual(peopleIn(null, null, 'w'), { student: [], opponent: [] });
});

const GOOD = `You brought your bishop out to f5, where it attacked White's knight on e4.
The knight had to run away to g3.
Then you pushed your c-pawn two squares (5...c5) to fight for the center.
That pawn had been standing on c6, right in front of your b7-pawn.
[[opponent]]'s queen could have gone to f3 (6.Qf3).
From f3 the queen looks at two things at once: your bishop on f5 and your pawn on b7.
That's a double attack: one move, two threats.
You took first (6...Qxd1+), and White's king had to take back (7.Kxd1).
Now White's king had moved, so it could never castle.
Castling tucks the king away on g1 and brings the rook to f1.
Your bishop steps back to g6, where the knight can't bother it as much.
After that your knight can go to d7 and your pawn to e6.
Your knight on b8 was still at home.
Look at the pawn on b7: who guards it?
White's queen on d1 could slide along the diagonal to f3.
Your bishop got out before a pawn on e6 could shut it in.
A bishop is worth 3 points and a pawn is worth 1.
First came 1.e4 c6 2.d4 d5, the Caro-Kann.
White's pawn on d4 captured your pawn on c5.
White started with 3.Nc3 and 4.Nxe4.
A queen check on d1 forced the king to take.
Next time, play 5...Bg6 first and only then push with ...c5.
If White tries 6.Qf3 Bg6, the bishop is safe.`.split('\n');
const NEW = {
  'You could have answered with 6...Qd7 to guard both.': ['Qd7'],
  'Your knight could jump to e7.': ['e7'],
  'White’s queen could go to h5 too.': ['h5'],
  'You are down 1.5 pawns.': ['1.5'],
  'Think about Bd3 next time.': ['Bd3'],
  'White has mate in 3.': ['mate'],
  'White threatens checkmate.': ['mate'],
  'Your bishop should go to e4.': ['e4'],
  'Your queen belongs on b6.': ['b6'],
  'Try 5...h6 to give the bishop a home.': ['h6'],
  'Your rook could swing to d8.': ['d8'],
  'White’s bishop goes to b5 with check.': ['b5'],
  'White can play 7.Bb5+.': ['Bb5'],
  'You had 85% accuracy.': ['85%'],
  '[[coach]] says well done.': ['[[coach]]'],
  'Your knight takes on d4.': ['d4'],
  'The knight fork on c7 was coming.': ['c7'],
  'Your knight could have come out sooner with 5...Nc6.': ['Nc6'],
  'You should have played 6...dxe4.': ['dxe4'],
  '8.Kxd1 was forced.': ['Kxd1'],
};

test('chess that is in the review, its notes or the game may be said in other words', () => {
  const { known, tags } = ask();
  for (const s of GOOD) assert.deepEqual(newIn(s, known, Object.keys(tags)), [], s);
});

test('chess that is in none of them is caught, sentence by sentence', () => {
  const { known, tags } = ask();
  for (const [s, names] of Object.entries(NEW)) assert.deepEqual(newIn(s, known, Object.keys(tags)), names, s);
  // castling where nobody castled and nothing says it
  const still = askFor({ review: 'White: A\n\n## Plan\n\nPlay Nf3.', game: { moves: ['e4', 'e5'] }, side: 'w', level: 'x' });
  assert.deepEqual(newIn('Then you can castle.', still.known), ['castling']);
  // a sentence goes on its own, and a heading left with nothing goes with it
  const r = onlyKnown('## Plan\n\nPlay Nf3. Then **Nc3 works. Really.**\n\n## Next\n\n- Try Bc4.\n\n## End\n\nPlay Nf3.', still.known);
  assert.equal(r.text, '## Plan\n\nPlay Nf3. Really.\n\n## End\n\nPlay Nf3.');
  assert.deepEqual(r.left.map((l) => l.names), [['Nc3'], ['Bc4']]);
});

const ANSWER = `## Game Summary

You brought your bishop out to f5. [[opponent]] had a chance here. You could have played 6...Qd7.

## The Moment to Remember

White's queen could go to f3 (6.Qf3) and attack your bishop on f5 and your b7-pawn together. That's a double attack: one move, two threats.

## Homework

- Do 10 double-attack puzzles a day.`;

test('what comes back: the facts as they were, the names back, nothing new, and what was left out', () => {
  const r = finish(ask(), ANSWER);
  assert.ok(r.text.startsWith(`${HEAD}\n\n## Game Summary\n\nYou brought`), 'the title and facts, letter for letter');
  assert.ok(r.text.includes('Ana had a chance here.') && !r.text.includes('[['));
  assert.ok(!r.text.includes('Qd7'));
  assert.deepEqual(r.left, [{ text: 'You could have played 6...Qd7.', names: ['Qd7'] }]);
  assert.ok(r.text.endsWith('- Do 10 double-attack puzzles a day.'));
});

test('the reply’s own wrapping comes off, and so does any name of whoever wrote it', () => {
  const plain = finish(ask(), ANSWER).text;
  assert.equal(finish(ask(), `\`\`\`markdown\n${ANSWER}\n\`\`\``).text, plain);
  assert.equal(finish(ask(), `<review>\n${ANSWER}\n</review>`).text, plain);
  assert.equal(finish(ask(), `Here's the review:\n\n${ANSWER}`).text, plain);
  assert.equal(finish(ask(), `${HEAD}\n\n${ANSWER}`).text, plain, 'the facts repeated: not twice');
  assert.equal(finish(ask(), `# Game Analysis — Classical Caro-Kann\n\n${ANSWER}`).text, plain);
  assert.equal(finish(ask(), ANSWER.replace(/\n/g, '\r\n')).text, plain);
  assert.ok(!/larry/i.test(finish(ask(), `${ANSWER}\n\nLarry is proud of you.`).text));
  for (const none of ['', 'I can’t help with that.', null]) assert.equal(finish(ask(), none), null);
});

// ---------- The call ----------

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; forgetRewrites(); });
const events = (text, { stop = 'end_turn', cut = 40 } = {}) => {
  const parts = text.match(new RegExp(`[\\s\\S]{1,${cut}}`, 'g')) ?? [];
  return [
    ['message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'm', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }],
    ['content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }],
    ['content_block_stop', { index: 0 }],
    ...(parts.length ? [['content_block_start', { index: 1, content_block: { type: 'text', text: '' } }]] : []),
    ...parts.map((t) => ['content_block_delta', { index: 1, delta: { type: 'text_delta', text: t } }]),
    ...(parts.length ? [['content_block_stop', { index: 1 }]] : []),
    ['message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 9 } }],
    ['message_stop', {}],
  ].map(([type, d]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`).join('');
};
const stream = (body) => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
const refuse = (status, type, message) => new Response(JSON.stringify({ type: 'error', error: { type, message } }), { status, headers: { 'content-type': 'application/json', 'x-should-retry': 'false' } });
const answering = (...answers) => {
  const asked = [];
  globalThis.fetch = async (url, init) => {
    asked.push({ url: String(url), body: JSON.parse(init.body), headers: new Headers(init.headers), signal: init.signal });
    const a = answers[Math.min(asked.length, answers.length) - 1];
    return typeof a === 'function' ? a(init) : a;
  };
  return asked;
};
const Q = { apiKey: 'test-key', system: 'S', user: 'U' };

test('the call: the coach’s key, streamed, the answer whole', async () => {
  const asked = answering(stream(events('Some words that come in parts, one after another.')));
  const told = [];
  assert.equal(await askClaude(Q, { onText: (n) => told.push(n) }), 'Some words that come in parts, one after another.');
  assert.deepEqual(told, [40, 49]);
  const [{ url, body, headers }] = asked;
  assert.match(url, /^https:\/\/api\.anthropic\.com\/v1\/messages/);
  assert.equal(headers.get('x-api-key'), 'test-key');
  assert.match(headers.get('anthropic-beta'), /server-side-fallback-2026-07-01/);
  assert.deepEqual([body.stream, body.fallbacks, body.output_config, body.system, body.messages], [true, 'default', { effort: 'medium' }, 'S', [{ role: 'user', content: 'U' }]]);
  assert.ok(!('thinking' in body) && !('temperature' in body));
});

test('the call: turned down for the way it’s asked, it’s asked plainly once', async () => {
  const asked = answering(refuse(400, 'invalid_request_error', 'fallbacks: not here'), () => stream(events('Fine.')));
  assert.equal(await askClaude(Q), 'Fine.');
  assert.equal(asked.length, 2);
  assert.ok(!('fallbacks' in asked[1].body) && asked[1].body.output_config.effort === 'medium');
});

test('the call: one refused, cut off or failed is never passed for an answer, and says why', async () => {
  const says = async (a, re, code = '') => {
    const asked = answering(a);
    await assert.rejects(askClaude(Q), (e) => { assert.match(e.message, re); assert.equal(e.code, code); return true; });
    return asked.length;
  };
  await says(stream(events('Half a rev', { stop: 'max_tokens' })), /cut off/);
  await says(stream(events('', { stop: 'refusal' })), /declined/);
  await says(refuse(401, 'authentication_error', 'invalid x-api-key'), /key isn’t valid/, 'key');
  await says(refuse(429, 'rate_limit_error', 'slow down'), /limit for the moment/);
  assert.equal(await says(refuse(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.'), /needs credit/), 1, 'not asked twice for that');
  await says(refuse(403, 'permission_error', 'no'), /can’t use the Claude model/, 'key');
  await says(() => refuse(400, 'invalid_request_error', 'prompt is too\nlong'), /turned the request down: prompt is too long$/); // (asked plainly too)
  assert.match(askProblem(new TypeError('x')).message, /went wrong/);
});

// ---------- Under way, waiting, accepted ----------

const start = (more = {}) => startRewrite('coach|r_k3x9q0', 10, { apiKey: 'k', ask: ask(), ...more });
const now = () => rewriteOf('coach|r_k3x9q0', 10);

test('a rewrite: under way, then waiting for the coach with their changes, by the delivery it’s from', async () => {
  answering(stream(events(ANSWER)));
  const states = [];
  const off = subscribe(() => states.push(now()?.state));
  const p = start();
  assert.equal(now().state, 'writing');
  await start(); // pressed twice: one
  await p;
  off();
  assert.equal(now().state, 'ready');
  assert.deepEqual([...new Set(states)], ['writing', 'ready']);
  assert.equal(now().draft, now().text);
  assert.equal(now().left.length, 1);
  assert.equal(rewriteOf('coach|r_k3x9q0', 11), null, 'a newer delivery has none');
  assert.equal(now(), now(), 'the same object until it changes');
  setDraft('coach|r_k3x9q0', 10, 'Mine now');
  assert.equal(now().draft, 'Mine now');
  assert.notEqual(now().text, 'Mine now');
  markUsed('coach|r_k3x9q0', 10, 'Mine now');
  assert.deepEqual([now().used, now().took], [true, 'Mine now']);
  // another, written after that one: what was accepted is still known
  answering(stream(events(ANSWER)));
  await start();
  assert.deepEqual([now().state, now().used, now().took], ['ready', undefined, 'Mine now']);
  forgetRewrites();
  assert.equal(now(), null, 'signed out: gone');
});

test('stopped or failed: the version there before stays', async () => {
  const hang = (init) => new Promise((res, rej) => { init.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))); });
  answering(hang);
  const p = start();
  await new Promise((r) => { setTimeout(r, 20); });
  cancelRewrite('coach|r_k3x9q0');
  await p;
  assert.equal(now(), null, 'stopped before there was any');
  answering(refuse(401, 'authentication_error', 'invalid x-api-key'));
  await start();
  assert.deepEqual([now().state, now().error.code], ['failed', 'key']);
  answering(stream(events(ANSWER)));
  await start();
  setDraft('coach|r_k3x9q0', 10, 'Mine');
  answering(stream(events('No.')));
  await start();
  assert.deepEqual([now().state, now().draft], ['ready', 'Mine']);
  assert.match(now().error.say, /wasn’t a review/);
  answering(hang);
  const q = start();
  await new Promise((r) => { setTimeout(r, 20); });
  assert.equal(now().state, 'writing');
  cancelRewrite('coach|r_k3x9q0');
  await q;
  assert.deepEqual([now().state, now().draft, now().error], ['ready', 'Mine', null]);
  // signed out while it's writing: nothing comes in afterwards
  answering(hang);
  const z = start();
  forgetRewrites();
  await z;
  assert.equal(now(), null);
});

test('nothing asked for: nothing looked up twice, nothing shown', async () => {
  await loadRewrite('coach|r_none', 10);
  assert.equal(rewriteOf('coach|r_none', 10), null);
  assert.equal(rewriteOf('', 10), null);
  setDraft('coach|r_none', 10, 'x');
  markUsed('coach|r_none', 10);
  assert.equal(rewriteOf('coach|r_none', 10), null);
});
