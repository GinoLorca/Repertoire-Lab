// Outer Space's glow round the pieces, worked out once (Chess Arcade's piece-effects.js, 2026-12-28, for this app's
// pieces). The theme rings every piece in cyan with CSS drop shadows, and Safari works those out again for all 32 pieces
// whenever anything on the board changes (a lit square, a press, a move): 56 ms a frame on an iPad against 17 without
// them, which was the lag the user felt. So the same glow is made once, here, from the drawings themselves, as one small
// picture at a few sizes (a glow keeps its width in pixels, whatever the board's size), and a piece wears its part of that
// picture instead. The theme's tint is in the drawings' own colors already (lib/pieces.jsx, data-lit).
//
// The stylesheet stays the one place the look is written: this reads its filters off a piece nobody sees, and they are
// what shows until the pictures are in, on paper, in Settings' theme cards, and in a browser that can't make them.
// <html data-pfx> = the pictures are on. Loaded only with the theme (App.jsx).
import { pieceImage } from './pieces.jsx';

const SKINS = new Set(['outerspace']);
const SIZES = [17, 21, 27, 34, 43, 54, 68, 86, 108]; // a piece's box on the screen, px: here that is its whole square
const ROOM = 17; // px round a piece's box in its picture: the glow ends there
const CODES = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP']; // six across, two down
const MADE = new Map();
const S = { key: '', el: null, watch: null };
const CAN = (() => { try { return CSS.supports('container-type:inline-size'); } catch { return false; } })();
const root = () => document.documentElement;

// a filter as the browser spells it out, its shadows; null = something in it this can't work out
export function readShadows(css) {
  const out = [];
  if (!css || css === 'none') return out;
  const each = /([a-z-]+)\(((?:[^()]|\([^()]*\))*)\)/g;
  for (let m = each.exec(css); m; m = each.exec(css)) {
    const s = m[1] === 'drop-shadow' ? /^(.*\)|#\w+|[a-z]+)\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px$/.exec(m[2].trim()) : null;
    if (!s) return null;
    out.push({ color: s[1], x: Number(s[2]), y: Number(s[3]), r: Number(s[4]) });
  }
  return out;
}

// a piece's drawing, for its shape alone (the glow falls from the shape, whatever its colors)
function shapeOf(code, set) {
  const url = pieceImage(code, { set, light: '#000000', dark: '#000000' }, 1);
  const svg = decodeURIComponent(url.slice(url.indexOf(',') + 1));
  const end = svg.indexOf('>');
  return `<svg${svg.slice(4, end).replace(/ (?:x|y|width|height)="[^"]*"/g, '')}${svg.slice(end)}`;
}

// The glow (and shadow) of all twelve pieces at one size, without the pieces. The browser runs its own drop shadows, once:
// the pieces stand in the upper half of a drawing and each shadow falls from what is above it into the lower half, which so
// holds the shadows alone, the first on top.
async function sheet(set, size, shadows) {
  const k = (window.devicePixelRatio || 1) > 1.4 ? 2 : 1;
  const cell = (size + 2 * ROOM) * k, W = cell * 6, H = cell * 2;
  const drop = (s, i, away) => `<feDropShadow in="${i ? `a${i - 1}` : 'SourceGraphic'}" x="0" y="${away}" width="${cell}" height="${cell}" dx="${s.x * k}" dy="${s.y * k + away}" stdDeviation="${s.r * k}" flood-color="${s.color}" result="${away ? 'b' : 'a'}${i}"/>`;
  const img = new Image();
  await new Promise((ok, no) => {
    img.onload = ok; img.onerror = no;
    img.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${2 * H}" viewBox="0 0 ${W} ${2 * H}">`
      + `<filter id="f" filterUnits="userSpaceOnUse" x="0" y="0" width="${cell}" height="${H + cell}" color-interpolation-filters="sRGB">`
      + shadows.map((s, i) => (i < shadows.length - 1 ? drop(s, i, 0) : '') + drop(s, i, H)).join('')
      + `<feMerge x="0" y="${H}" width="${cell}" height="${cell}">${shadows.map((s, i) => `<feMergeNode in="b${i}"/>`).reverse().join('')}</feMerge></filter>`
      + CODES.map((c, i) => `<g transform="translate(${(i % 6) * cell} ${i > 5 ? cell : 0})" filter="url(#f)">${shapeOf(c, set).replace('<svg', `<svg x="${ROOM * k}" y="${ROOM * k}" width="${size * k}" height="${size * k}"`)}</g>`).join('')
      + '</svg>')}`;
  });
  const make = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', { willReadFrequently: true }); };
  // worked out at the screen's sharpness, kept at one dot a pixel: a glow has no fine lines
  const big = make(W, H), out = make(W / k, H / k);
  big.drawImage(img, 0, -H, W, 2 * H);
  out.drawImage(big.canvas, 0, 0, W / k, H / k);
  // a browser that can't do this, or hides what a canvas holds, gives back something else: then the theme's own filter stays
  const seen = (x, y) => out.getImageData(Math.round(x), Math.round(y), 1, 1).data[3];
  if (seen(1, 1) > 8 || seen(W / k - 2, H / k - 2) > 8 || seen(ROOM + size / 2, ROOM + size * 0.72) < 40) throw new Error('canvas');
  return out.canvas.toDataURL('image/png');
}

async function build(key, set) {
  // what the theme asks for, off a piece nobody sees: the drawing's own shadows, then those of its box
  const probe = document.createElement('div');
  probe.hidden = true;
  probe.innerHTML = `<span data-pc="wK" data-ps="${set}" data-lit=""><svg viewBox="0 0 45 45"></svg></span>`;
  document.body.appendChild(probe);
  let own, around;
  try {
    own = readShadows(getComputedStyle(probe.firstElementChild.firstElementChild).filter);
    around = readShadows(getComputedStyle(probe.firstElementChild).filter);
  } finally { probe.remove(); }
  if (!own || !around || !own.length) return;
  // On a board the picture is the drawing's border image: its own cell of the sheet, painted under it and ROOM past it, which
  // moves nothing. (No :has() here: every board pays for each one.)
  const P = ':root[data-pfx] :not(.bpv-sq):not(.promotion-option)>[data-pc][data-lit]';
  const most = Math.max(Math.min(window.screen.width, window.screen.height), Math.min(window.innerWidth, window.innerHeight)) / 8; // the widest square that fits here: a phone needs no big ones
  let css = `${P}{filter:none!important;contain:layout;container-type:inline-size}${P}>svg{filter:none!important;border-image-width:0}`
    + CODES.map((c, i) => `${P}[data-pc="${c}"]>svg{border-image-slice:${[i > 5 ? 50 : 0, ((5 - (i % 6)) * 100) / 6, i > 5 ? 0 : 50, ((i % 6) * 100) / 6].map((v) => `${v.toFixed(4)}%`).join(' ')} fill}`).join('');
  const all = own.concat(around);
  const ready = [];
  const sizes = SIZES.filter((s, i) => !i || SIZES[i - 1] < most);
  for (let i = 0; i < sizes.length; i += 1) {
    const s = sizes[i];
    const pic = await sheet(set, s, all);
    if (S.key !== key) return;
    css += `@container (min-width:${i ? Math.sqrt(s * sizes[i - 1]).toFixed(1) : 0}px){${P}>svg{border-image-outset:calc(100cqw*${(ROOM / s).toFixed(5)});border-image-source:url(${pic})}}`;
    const im = new Image(); im.src = pic; ready.push(im); // loaded before it is used, and kept: no moment without a glow
    await im.decode().catch(() => {});
    await new Promise((r) => { setTimeout(r); }); // a breath between two sizes
  }
  if (S.key !== key) return;
  if (MADE.size > 3) MADE.delete(MADE.keys().next().value);
  MADE.set(key, { css, ready });
  put(css);
}

function put(css) {
  if (!S.el) { S.el = document.createElement('style'); S.el.id = 'pfx-css'; document.head.appendChild(S.el); }
  S.el.textContent = `@media screen{${css}}`;
  root().setAttribute('data-pfx', '');
}

// the pictures this look needs, or none: after a change of theme, set or day and night, read off <html> (lib/theme.js)
function sync() {
  const { skin = '', pset: set = 'default', theme } = root().dataset;
  const key = CAN && SKINS.has(skin) && set !== 'courtCards' ? `${skin}|${set}|${theme === 'light' ? 'day' : 'night'}` : '';
  if (key === S.key) return;
  const first = !S.key;
  S.key = key;
  root().removeAttribute('data-pfx'); // the theme's own glow, until the pictures are in
  if (!key) return;
  const made = MADE.get(key);
  if (made) put(made.css);
  else setTimeout(() => { if (S.key === key) build(key, set).catch(() => { /* the filter stays */ }); }, first && document.readyState !== 'complete' ? 600 : 0);
}

export function pieceGlow() {
  sync();
  if (S.watch) return;
  S.watch = new MutationObserver(sync);
  S.watch.observe(root(), { attributes: true, attributeFilter: ['data-skin', 'data-pset', 'data-theme'] });
}
