// Synthesized move sounds in the spirit of the chess.com defaults:
// a short wooden "thock" for moves, deeper for captures, double for castling.
// Web Audio only — no audio files, works offline.

let ctx = null;
let master = null;
let volume = 1;

function getCtx() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
  }
  return ctx;
}

// Everything routes through one gain node so volume applies to synthesized
// knocks and uploaded files alike.
function out() {
  getCtx();
  return master ?? ctx?.destination;
}

export function setVolume(v) {
  volume = Math.max(0, Math.min(1, v ?? 1));
  if (master) master.gain.value = volume;
}

export function getVolume() {
  return volume;
}

// Browsers keep audio suspended until a user gesture. Creating/resuming the
// context *inside* a gesture handler unlocks it, so do that eagerly on any
// click or keypress from the moment the app loads.
if (typeof window !== 'undefined') {
  const unlock = () => {
    const c = getCtx();
    if (c && c.state === 'suspended') c.resume().catch(() => {});
  };
  window.addEventListener('pointerdown', unlock, { capture: true });
  window.addEventListener('keydown', unlock, { capture: true });
}

// One percussive knock: a pitch-dropping sine "thump" plus a tiny noise click.
function knock(c, delay, { freq, dur, vol, clickVol }) {
  const t = c.currentTime + delay;

  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.55, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g).connect(out());
  osc.start(t);
  osc.stop(t + dur + 0.02);

  const len = Math.floor(c.sampleRate * 0.012);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2200;
  bp.Q.value = 0.9;
  const ng = c.createGain();
  ng.gain.setValueAtTime(clickVol, t);
  src.connect(bp).connect(ng).connect(out());
  src.start(t);
}

// A bright short ping layered on top of the move/capture knock to mark check,
// the way chess.com layers its check voice over the capture voice when a move
// does both at once.
function checkChime(c, delay) {
  const t = c.currentTime + delay;
  const osc = c.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(880, t);
  osc.frequency.exponentialRampToValueAtTime(1174.66, t + 0.05);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.22, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  osc.connect(g).connect(out());
  osc.start(t);
  osc.stop(t + 0.18);
}

// Checkmate: the knock of the move that delivered it, then a short rising
// three-note figure so the end of a game sounds like the end of a game.
function mateFlourish(c) {
  knock(c, 0, { freq: 150, dur: 0.09, vol: 0.9, clickVol: 0.28 });
  [[523.25, 0.10], [659.25, 0.22], [783.99, 0.34]].forEach(([freq, delay], i) => {
    const t = c.currentTime + delay;
    const osc = c.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    const g = c.createGain();
    const dur = i === 2 ? 0.45 : 0.16;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.32, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(out());
    osc.start(t);
    osc.stop(t + dur + 0.02);
  });
}

// Plays just the base move/capture knock — used both for a full synth pass
// and to fill in the piece a custom sound didn't cover.
function synthBase(c, isCapture) {
  if (isCapture) {
    knock(c, 0, { freq: 145, dur: 0.09, vol: 0.9, clickVol: 0.3 });
  } else {
    knock(c, 0, { freq: 195, dur: 0.07, vol: 0.75, clickVol: 0.22 });
  }
}

function scheduleFor(c, san) {
  if (san.endsWith('#')) {
    mateFlourish(c);
  } else if (san.startsWith('O-O')) {
    knock(c, 0, { freq: 200, dur: 0.06, vol: 0.6, clickVol: 0.18 });
    knock(c, 0.09, { freq: 170, dur: 0.07, vol: 0.65, clickVol: 0.18 });
  } else {
    synthBase(c, san.includes('x'));
    if (san.endsWith('+')) checkChime(c, 0.02);
  }
}

// ---------------------------------------------------------------------------
// Custom sounds. Real recordings ship as the default for five events; users
// can replace any event (including those five) with their own file, and the
// synthesized knocks above are the last-resort fallback for whatever neither
// covers.
// ---------------------------------------------------------------------------

export const SOUND_EVENTS = [
  { key: 'move', label: 'Move', hint: 'A normal move' },
  { key: 'capture', label: 'Capture', hint: 'A piece is taken' },
  { key: 'castle', label: 'Castle', hint: 'O-O or O-O-O' },
  { key: 'check', label: 'Check', hint: 'A move giving check' },
  { key: 'checkmate', label: 'Checkmate', hint: 'A move that ends the game' },
  // New with the Chess Arcade sound sets, which had a voice for each and
  // nowhere here to put it.
  { key: 'promote', label: 'Promotion', hint: 'A pawn reaches the last rank' },
  { key: 'sessionStart', label: 'Session start', hint: 'A Learn or Practice session begins' },
  { key: 'correct', label: 'Correct', hint: 'You played the right move in practice' },
  { key: 'wrong', label: 'Wrong', hint: 'You played a wrong move' },
  { key: 'complete', label: 'Line complete', hint: 'You finished a variation' },
  // Game Review's cue, on the analysis board too (lib/tacticCue).
  { key: 'tactic', label: 'Tactic', hint: 'A move marked with a tactic in Game Review, stepped onto on the analysis board' },
  // Chess Arcade's, for a comment coming up (lib/commentCue).
  { key: 'comment', label: 'Comment', hint: 'A move’s comment coming up, on the analysis board and while learning a line' },
];

// Shipped with the app — no upload required. castle/correct/wrong have no
// recording and fall through to the synthesized sound (castle) or silence
// (correct/wrong), same as before.
export const DEFAULT_SOUNDS = {
  move: '/sounds/move.mp3',
  capture: '/sounds/capture.mp3',
  check: '/sounds/check.mp3',
  checkmate: '/sounds/checkmate.mp3',
  complete: '/sounds/complete.mp3',
  // Chess Arcade's own Tactics cue: a soft two-note chime (A5 then E6), the
  // one sound for every theme there, and so here.
  tactic: '/sounds/tactic.mp3',
  // …and its comment sound, the same file.
  comment: '/sounds/comment.mp3',
};

// The sound sets that came over with the Chess Arcade themes. A theme that
// brought its own voice for an event uses it; anything it didn't cover falls
// through to the app's own default, and then to the synthesized knock. Game
// Boy arrived with a full set, Hustler with a move and a capture — that's
// what existed there, and inventing the rest would just be this app's sounds
// wearing a label.
//
// `matchStart` in Chess Arcade announced a live online game. The nearest real
// moment here is a Learn or Practice session opening, so that's what it's
// wired to, under a name that says so.
export const SKIN_SOUNDS = {
  gameboy: {
    move: '/sounds/themes/gameboy/move.mp3',
    capture: '/sounds/themes/gameboy/capture.mp3',
    check: '/sounds/themes/gameboy/check.mp3',
    checkmate: '/sounds/themes/gameboy/checkmate.mp3',
    castle: '/sounds/themes/gameboy/castle.mp3',
    promote: '/sounds/themes/gameboy/promote.mp3',
    sessionStart: '/sounds/themes/gameboy/matchStart.mp3',
  },
  hustler: {
    move: '/sounds/themes/hustler/move.mp3',
    capture: '/sounds/themes/hustler/capture.mp3',
  },
  // Drive-Thru, Rose, Chess Book, Uptown Express and Court Cards were made with full sets, synthesized
  // for these themes rather than recorded (some since replaced by the user's
  // own recordings, noted below). Their win fanfare marks a finished line
  // here, the nearest thing this app has to winning. Correct and wrong stay
  // silent, as they do for every other theme.
  drivethru: {
    move: '/sounds/themes/drivethru/move.mp3',
    capture: '/sounds/themes/drivethru/capture.mp3',
    castle: '/sounds/themes/drivethru/castle.mp3',
    check: '/sounds/themes/drivethru/check.mp3',
    checkmate: '/sounds/themes/drivethru/checkmate.mp3',
    promote: '/sounds/themes/drivethru/promote.mp3',
    sessionStart: '/sounds/themes/drivethru/matchStart.mp3',
    complete: '/sounds/themes/drivethru/win.mp3',
  },
  rose: {
    move: '/sounds/themes/rose/move.mp3',
    capture: '/sounds/themes/rose/capture.mp3',
    castle: '/sounds/themes/rose/castle.mp3',
    check: '/sounds/themes/rose/check.mp3',
    checkmate: '/sounds/themes/rose/checkmate.mp3',
    promote: '/sounds/themes/rose/promote.mp3',
    sessionStart: '/sounds/themes/rose/matchStart.mp3',
    complete: '/sounds/themes/rose/win.mp3',
  },
  // Chess Book's move, capture, castle, check and checkmate are the user's
  // own recordings of pencil on paper, the same files Chess Arcade plays.
  chessbook: {
    move: '/sounds/themes/chessbook/move.mp3',
    capture: '/sounds/themes/chessbook/capture.mp3',
    castle: '/sounds/themes/chessbook/castle.mp3',
    check: '/sounds/themes/chessbook/check.mp3',
    checkmate: '/sounds/themes/chessbook/checkmate.mp3',
    promote: '/sounds/themes/chessbook/promote.mp3',
    sessionStart: '/sounds/themes/chessbook/matchStart.mp3',
    complete: '/sounds/themes/chessbook/win.mp3',
  },
  // Uptown's MTA delay bell (capture), turnstile (checkmate), "stand clear
  // of the closing doors" (session start), closing doors (castle) and beep
  // (promotion) are the user's own station recordings. Its departure chime
  // plays for check and for a finished line, the way Chess Arcade plays it
  // for a solved puzzle (it was the capture sound until the bell).
  uptown: {
    move: '/sounds/themes/uptown/move.mp3',
    capture: '/sounds/themes/uptown/bell.mp3',
    castle: '/sounds/themes/uptown/castle.mp3',
    check: '/sounds/themes/uptown/departure.mp3',
    checkmate: '/sounds/themes/uptown/checkmate.mp3',
    promote: '/sounds/themes/uptown/promote.mp3',
    sessionStart: '/sounds/themes/uptown/standclear.mp3',
    complete: '/sounds/themes/uptown/departure.mp3',
  },
  // Stained Glass: the user's own sound effects for every event (Chess Arcade 9d03b4c; the checkmate the user's
  // FX 3, 237d742), the same files as Chess Arcade 7f5f5de's: its match start opens a session here and its win marks
  // a finished line. Check plays alone on a checking move, as there.
  glass: {
    move: '/sounds/themes/glass/move.mp3',
    capture: '/sounds/themes/glass/capture.mp3',
    castle: '/sounds/themes/glass/castle.mp3',
    check: '/sounds/themes/glass/check.mp3',
    checkmate: '/sounds/themes/glass/checkmate.mp3',
    promote: '/sounds/themes/glass/promote.mp3',
    sessionStart: '/sounds/themes/glass/matchStart.mp3',
    complete: '/sounds/themes/glass/win.mp3',
  },
  // Grand Theft: the user's own recordings (2026-12-07), the same files as Chess Arcade 6eb02dc's: move, capture (the
  // engine blower), castle, check, promotion, the match's start for a session, and one sound for checkmate that is a
  // won game's too (Chess Arcade's win), so it marks a finished line here. Check plays alone on a checking move.
  // Made louder to be heard over music: 2 dB on 2026-12-30, 3 dB more on 2026-12-31 (the start 5).
  neon: {
    move: '/sounds/themes/neon/move.mp3',
    capture: '/sounds/themes/neon/capture.mp3',
    castle: '/sounds/themes/neon/castle.mp3',
    check: '/sounds/themes/neon/check.mp3',
    checkmate: '/sounds/themes/neon/checkmate.mp3',
    promote: '/sounds/themes/neon/promote.mp3',
    sessionStart: '/sounds/themes/neon/matchStart.mp3',
    complete: '/sounds/themes/neon/checkmate.mp3',
  },  // Dino Land: synthesized for the theme (Chess Arcade's test-kits/chess-arcade/dino/snd/synth_dino.py): a padded
  // footstep, a chomp, two steps, a small rawr for check (alone), a big happy roar for checkmate, an egg hatching for
  // promotion, log drums and a long-neck's hoot to start, a bone xylophone for a finished session.
  dino: {
    move: '/sounds/themes/dino/move.mp3',
    capture: '/sounds/themes/dino/capture.mp3',
    castle: '/sounds/themes/dino/castle.mp3',
    check: '/sounds/themes/dino/check.mp3',
    checkmate: '/sounds/themes/dino/checkmate.mp3',
    promote: '/sounds/themes/dino/promote.mp3',
    sessionStart: '/sounds/themes/dino/matchStart.mp3',
    complete: '/sounds/themes/dino/win.mp3',
  },
  // Outer Space: the user's own sound effects (2026-12-30), the same files as Chess Arcade's: move, capture, castle,
  // check and checkmate (each alone on a checking or mating move), promotion, and the start of a game for a session.
  // None was sent for a won game, so a finished line keeps the plain sound.
  outerspace: {
    move: '/sounds/themes/outerspace/move.mp3',
    capture: '/sounds/themes/outerspace/capture.mp3',
    castle: '/sounds/themes/outerspace/castle.mp3',
    check: '/sounds/themes/outerspace/check.mp3',
    checkmate: '/sounds/themes/outerspace/checkmate.mp3',
    promote: '/sounds/themes/outerspace/promote.mp3',
    sessionStart: '/sounds/themes/outerspace/matchStart.mp3',
  },

  // Court Cards: move, capture, castle, check and checkmate are the user's own
  // playing-card recordings (2026-11-15), the same files as Chess Arcade's,
  // levelled to the sounds they replaced. Synthesized for the theme: a card
  // flicked over for promotion, a riffle and bridge to open a session, and the
  // winnings stacked for a finished line.
  cards: {
    move: '/sounds/themes/cards/move.mp3',
    capture: '/sounds/themes/cards/capture.mp3',
    castle: '/sounds/themes/cards/castle.mp3',
    check: '/sounds/themes/cards/check.mp3',
    checkmate: '/sounds/themes/cards/checkmate.mp3',
    promote: '/sounds/themes/cards/promote.mp3',
    sessionStart: '/sounds/themes/cards/matchStart.mp3',
    complete: '/sounds/themes/cards/win.mp3',
  },
};

let soundSkin = null;
const CHECK_ALONE_SKINS = new Set(['cards', 'glass', 'neon', 'dino', 'outerspace']);

// Called wherever the theme is applied, so the board starts sounding like the
// theme it's wearing.
export function setSoundSkin(skin) {
  soundSkin = SKIN_SOUNDS[skin] ? skin : null;
}

let customSounds = {};
const buffers = new Map(); // key -> decoded AudioBuffer
const bufferSrc = new Map(); // key -> the src that buffer was decoded from

// Called by the app whenever settings change.
export function setCustomSounds(map) {
  customSounds = map ?? {};
}

function sourceFor(key) {
  // Your own upload first, then the theme's, then the app's own.
  return customSounds?.[key]
    || (soundSkin && SKIN_SOUNDS[soundSkin][key])
    || DEFAULT_SOUNDS[key]
    || null;
}

// Fetches and decodes once per distinct src, not once per key — so
// uploading over a key that already had a shipped default (or a different
// upload) correctly replaces what plays, instead of the old buffer sticking
// around because a key-only cache never noticed the source changed.
async function bufferFor(c, key, src) {
  if (buffers.has(key) && bufferSrc.get(key) === src) return buffers.get(key);
  const bytes = await (await fetch(src)).arrayBuffer();
  const buf = await c.decodeAudioData(bytes);
  buffers.set(key, buf);
  bufferSrc.set(key, src);
  return buf;
}

async function playCustom(key) {
  const src = sourceFor(key);
  if (!src) return false;
  const c = getCtx();
  if (!c) return false;
  if (c.state !== 'running') { try { await c.resume(); } catch { return false; } }
  try {
    const node = c.createBufferSource();
    node.buffer = await bufferFor(c, key, src);
    node.connect(out());
    node.start();
    return true;
  } catch {
    return false;
  }
}

export function playMoveSound(san) {
  if (!san) return;
  if (san.endsWith('#')) {
    playCustom('checkmate').then((done) => { if (!done) synth(san); });
    return;
  }
  if (san.startsWith('O-O')) {
    playCustom('castle').then((done) => { if (!done) synth(san); });
    return;
  }
  // A move that both captures and checks plays both voices at once, the way
  // chess.com layers its capture and check sounds together instead of
  // picking just one.
  const isCapture = san.includes('x');
  const isCheck = san.endsWith('+');
  // A theme whose check is a full recording (Court Cards: the user's own,
  // 2026-11-15) plays it ALONE: layered under the recorded move or capture it
  // couldn't be heard. As Chess Arcade does (CHECK_ALONE_SKINS).
  if (isCheck && CHECK_ALONE_SKINS.has(soundSkin)) {
    playCustom('check').then((done) => { if (!done) synth(san); });
    return;
  }
  // A promotion is a move that also becomes a queen; it gets the same
  // layered treatment as check rather than replacing the move's own voice.
  if (san.includes('=')) playCustom('promote');
  Promise.all([
    playCustom(isCapture ? 'capture' : 'move'),
    isCheck ? playCustom('check') : Promise.resolve(true),
  ]).then(([baseDone, checkDone]) => {
    if (baseDone && checkDone) return;
    synthPartial(!baseDone && isCapture, !baseDone, isCheck && !checkDone);
  });
}

// Synthesizes only the pieces a custom sound didn't already cover, so a
// custom capture file paired with no custom check file still gets a chime
// layered on top rather than silence or a duplicate knock.
function synthPartial(isCapture, needBase, needCheck) {
  withAudio((c) => {
    if (needBase) synthBase(c, isCapture);
    if (needCheck) checkChime(c, 0.02);
  });
}

// Non-move events (correct / wrong / line complete). Silent unless a shipped
// default or a custom file covers the key — correct/wrong have neither, so
// nothing changes for people who don't set one.
export function playEventSound(key) {
  playCustom(key);
}

// Decode every event's effective sound (shipped default or an upload) up
// front. The first play otherwise has to fetch and decode it, which lands
// the sound noticeably after the moment it belongs to — the end of a line,
// most of all.
export async function primeSounds() {
  const c = getCtx();
  if (!c) return;
  const keys = SOUND_EVENTS.map((e) => e.key).filter((k) => sourceFor(k));
  await Promise.all(keys.map(async (key) => {
    try { await bufferFor(c, key, sourceFor(key)); } catch { /* a bad file simply stays unprimed */ }
  }));
}

// Resume may be pending from a just-happened gesture — play once it lands.
function withAudio(fn) {
  try {
    const c = getCtx();
    if (!c) return;
    if (c.state === 'running') {
      fn(c);
    } else {
      c.resume().then(() => { if (c.state === 'running') fn(c); }).catch(() => {});
    }
  } catch { /* audio is best-effort */ }
}

function synth(san) {
  withAudio((c) => scheduleFor(c, san));
}
