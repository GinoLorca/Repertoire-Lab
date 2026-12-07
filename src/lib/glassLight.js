// Stained Glass: the light, the sun or moon, and the weather (Chess Arcade 7f5f5de's sgLight, sgPaint and sgWx, the
// same functions and numbers, with Repertoire Lab's selectors). Loaded by App.jsx only while the theme is on
// (import('./lib/glassLight.js')), so no other theme's bundle carries it; styles.css (the @glass block) paints the rest.
//
// By day the sun, by night the moon (Repertoire Lab's own Day / Night: <html data-theme>, so Dark, Light, Auto by the
// hour and System all work) crosses the sky behind the rose window by the local clock, and the light of a two-light
// leaded window (two pointed lancets and a small roundel, in ruby, honey, periwinkle and clear gold) falls on every
// board, placed away from the light: right and low in the morning, compact and high at midday, long and sheared to the
// left at the end of the day. By night a lantern's warm pool from above and the moon's cool panes, faint or long as the
// moon is. The light is its own layer, each board's ::before (between the panes and the squares): every square mark,
// piece and arrow paints over it.
//
// It never animates and never runs per move: one update when the theme or day and night change, then at most one a
// minute (a timer to the minute's turn), each written into <style id="sg-light"> (the boards), <style id="sg-sky"> (the
// sun or moon) or <style id="sg-cards"> (the light on the cards) only when its text changed. Held still while Learn or
// Practice is open (there the board's light is dimmed: hold) and while the page is hidden; the rain or snow stops where
// it is on every screen with a board (wxHold, Chess Arcade's sgWxHold: its weather moves only between games); with
// reduced motion one still picture (a theme or day/night change, or coming back after more than a minute away,
// repaints it).
//
// The sun keeps a 40 degrees north day from the date (no location is asked for): rise and set from the date, noon at
// 12:00 standard time. The moon keeps its own hours: highest at 12:00 + 24 h x its phase, up for 6.2 h either side. The
// weather: lib/glassWeather.js (fetched here, only while the theme is on and the page is shown).
//
// Kits: window.__sgClockFn (a frozen clock) and window.__sgWxFn (a faked weather), as in Chess Arcade; window.__sgLight
// is the update itself (sgLight(true): one forced update, as the kit times it).
import {
  SG_WX_URL, SG_WX_KEY, SG_WX_FIXED, sgWxKind, sgWxCached,
} from './glassWeather';
import { PIECE_ART } from './pieceArt.gen.js';

const SG = {
  board: null, sky: null, cards: null, sun: null, timer: 0, rz: 0, kBoard: '', kSky: '', kCards: '', mq: null, state: null,
  hiddenAt: 0, paints: 0, writes: 0, boardKey: '', boardText: '', seen: null, seenKey: '', on: false, hold: false,
  wxHold: false, pref: 'live', wired: false, obs: null,
};
// frost: the top bar as frosted glass, so the sun at midday blooms through it (on); off, the bar stays vellum and the
// disc's light is painted on it where it stands behind it (the bloom). sunNormal: the sun at normal blend (alpha .6), if
// a browser draws the screened sun wrong. flat: the light's panes in flat fills instead of soft gradients.
const SG_OPTS = { frost: true, sunNormal: false, flat: false };
try { SG.mq = matchMedia('(prefers-reduced-motion: reduce)'); } catch { /* no matchMedia */ }
const root = () => document.documentElement;
const glassOn = () => root().getAttribute('data-skin') === 'glass';
const dnNight = () => root().dataset.theme === 'dark';

function sgNow() { return typeof window.__sgClockFn === 'function' ? window.__sgClockFn() : new Date(); }
function sgDay(d) {
  const y0 = new Date(d.getFullYear(), 0, 1);
  const n = Math.floor((d - y0) / 864e5) + 1;
  const dec = -23.44 * Math.cos(2 * Math.PI * (n + 10) / 365) * Math.PI / 180;
  const lat = 40.76 * Math.PI / 180;
  const half = Math.acos(Math.max(-1, Math.min(1, -Math.tan(lat) * Math.tan(dec)))) * 12 / Math.PI;
  const jan = y0.getTimezoneOffset();
  const jul = new Date(d.getFullYear(), 6, 1).getTimezoneOffset();
  const noon = 12 + (d.getTimezoneOffset() < Math.max(jan, jul) ? 1 : 0);
  return { rise: noon - half, set: noon + half, noon };
}
// 0 new, .25 first quarter, .5 full, .75 last quarter (a mean synodic month from the new moon of 2000-01-06 18:14 UTC)
function sgPhase(d) {
  const syn = 29.530588853;
  let p = ((d.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 864e5) % syn;
  if (p < 0) p += syn;
  return p / syn;
}

// ---- the weather ----
const SGW = { at: 0, busy: false, data: null, el: null, kind: '' };
const sgWxEvent = () => { try { window.dispatchEvent(new Event('sg-weather')); } catch { /* old browser */ } };
function sgWxLoad() {
  if (SGW.data && Date.now() - SGW.data.t < 3 * 36e5) return SGW.data;
  SGW.data = sgWxCached();
  return SGW.data;
}
function sgWx() {
  if (typeof window.__sgWxFn === 'function') return window.__sgWxFn(); // the kit's
  if (SG.pref !== 'live') return SG_WX_FIXED[SG.pref] ?? SG_WX_FIXED.clear;
  const d = sgWxLoad();
  return d ? sgWxKind(d.code, d.cloud) : SG_WX_FIXED.clear;
}
// at most every 30 minutes while the page is shown, the theme on and Live picked; a try that failed waits 10 minutes
function sgWxFetch() {
  if (SG.pref !== 'live' || SGW.busy || document.hidden || typeof window.__sgWxFn === 'function') return;
  const d = sgWxLoad();
  if (d && Date.now() - d.t < 30 * 6e4) return;
  if (Date.now() - SGW.at < 10 * 6e4) return;
  if (typeof fetch !== 'function') return;
  SGW.busy = true; SGW.at = Date.now();
  fetch(SG_WX_URL, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      const c = j && j.current;
      if (!c || c.weather_code == null) return;
      const before = sgWx().kind;
      SGW.data = { code: +c.weather_code, cloud: +c.cloud_cover, t: Date.now() };
      try { localStorage.setItem(SG_WX_KEY, JSON.stringify(SGW.data)); } catch { /* full or private */ }
      sgWxEvent();
      if (sgWx().kind !== before && glassOn() && !SG.hold) sgLight(true);
    })
    .catch(() => {})
    .finally(() => { SGW.busy = false; });
}
// the layer (made once, right after the sun) and the weather's name on <html> (written only when it changes)
function sgWxApply(w) {
  const R = root();
  const k = w ? w.kind : '';
  if (!w) { if (R.hasAttribute('data-sg-wx')) R.removeAttribute('data-sg-wx'); SGW.kind = ''; return; }
  if (!SGW.el) {
    const el = document.createElement('div');
    el.id = 'sg-wx';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = "<i class='wx-sky'></i><i class='wx-beads'></i><i class='wx-rain wx-r1'></i><i class='wx-rain wx-r2'></i><i class='wx-snow wx-s1'></i><i class='wx-snow wx-s2'></i>";
    if (SG.sun && SG.sun.parentNode) SG.sun.after(el); else document.body.prepend(el);
    SGW.el = el;
  }
  if (SGW.kind !== k) { R.setAttribute('data-sg-wx', k); SGW.kind = k; }
  sgWxHold();
}
// the drops and flakes stop where they are on every screen with a board (moving, they cost every step of a board
// 8-13% more main-thread work at 4x in Chess Arcade, and 38% more style on RL's line preview; held, nothing)
function sgWxHold() {
  if (SGW.el && SGW.el.hasAttribute('data-hold') !== SG.wxHold) SGW.el.toggleAttribute('data-hold', SG.wxHold);
}

// ---- the pillars (Chess Arcade 7f5f5de's sgPil, round 2: the same drawing and numbers) ----
// A tall lancet window each side of the board, as in a nave: a white knight in glass on the left (White's side), a black
// knight on the right, each facing the board, a herald angel above in its niche, a fleur-de-lis at the foot. In
// Repertoire Lab only in the page's own margins beside the board's band (Practice and Learn, the analysis board), on a
// window 1200 px wide or more with room for them (MAP decision 3): never over a card, never on a phone. Measured only
// when the board or its page changes size or the view changes (a ResizeObserver, the window's resize), never per move;
// drawn once per size and day or night, as the background of two still elements behind the page.
// The Stained Glass Chess Set's knight as markup (pieceArt.gen.js's tree; Chess Arcade reads its own SVG string)
const sgKebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
function sgArtSvg(n) {
  if (!n || typeof n !== 'object') return '';
  if (Array.isArray(n)) return n.map(sgArtSvg).join('');
  const a = Object.entries(n.p || {}).filter(([k]) => k !== 'style' && k !== 'xmlns').map(([k, v]) => ` ${k === 'viewBox' ? k : sgKebab(k)}='${String(v).replace(/'/g, '&apos;')}'`).join('');
  return `<${n.t}${a}>${sgArtSvg(n.c)}</${n.t}>`;
}
const SGP = { ro:null, out:null, owner:null, cache:new Map(), night:null };
const sgpF = (v)=> String(Math.round(v * 10) / 10);
// the fleur-de-lis and the quatrefoil in a box of 2 (-1 .. 1), drawn plain (one fill)
const SG_FLEUR = 'M0 -1C.2 -.72 .22 -.38 .07 -.06L.07 .06H-.07L-.07 -.06C-.22 -.38 -.2 -.72 0 -1Z'
  + 'M.1 .02C.24 -.3 .62 -.42 .8 -.14C.92 .06 .78 .3 .56 .24C.66 .14 .64 -.02 .52 -.06C.38 -.1 .24 .02 .14 .1Z'
  + 'M-.1 .02C-.24 -.3 -.62 -.42 -.8 -.14C-.92 .06 -.78 .3 -.56 .24C-.66 .14 -.64 -.02 -.52 -.06C-.38 -.1 -.24 .02 -.14 .1Z'
  + 'M-.42 .1H.42V.27H-.42Z M-.1 .3H.1L.2 .72L0 .6L-.2 .72Z';
function sgpQuatre(cx, cy, r){
  const q = r * .52, d = r * .48;
  let p = '';
  for(const [dx, dy] of [[0, -d], [d, 0], [0, d], [-d, 0]]) p += 'M' + sgpF(cx + dx - q) + ' ' + sgpF(cy + dy) + 'a' + sgpF(q) + ' ' + sgpF(q) + ' 0 1 0 ' + sgpF(2 * q) + ' 0a' + sgpF(q) + ' ' + sgpF(q) + ' 0 1 0 ' + sgpF(-2 * q) + ' 0Z';
  return p;
}
// the glass's colors by day (lit from behind) and by night (the same glass unlit: dark, a little blue)
function sgpCol(c, night){
  if(!night) return c;
  const v = sgRgb(c); return sgHex([Math.round(v[0] * .34 + 6), Math.round(v[1] * .34 + 8), Math.round(v[2] * .34 + 20)]);
}
// the herald angel (gen_angel.py writes it in at build time: day colors, recolored here for the night)
const SG_ANGEL = "<g stroke='#1b1a1f' stroke-linejoin='round'><path d='M40 72L41 50L30 30Z' fill='#f4e3b4' stroke-width='2.9'/><path d='M40 72L30 30L18 14Z' fill='#f0c463' stroke-width='2.9'/><path d='M40 72L18 14L5 3Z' fill='#e9b64e' stroke-width='2.9'/><path d='M40 72L5 3L7 22Z' fill='#f6dc98' stroke-width='2.9'/><path d='M40 72L7 22L6 40Z' fill='#f0c463' stroke-width='2.9'/><path d='M40 72L6 40L8 56Z' fill='#e2a83c' stroke-width='2.9'/><path d='M40 72L8 56L10 68Z' fill='#f4e3b4' stroke-width='2.9'/><path d='M40 72L10 68L22 79Z' fill='#e9b64e' stroke-width='2.9'/><path d='M40 72L22 79L35 83Z' fill='#f0c463' stroke-width='2.9'/><path d='M43 41C35 62 30 100 25 152L36 152C40 112 42 82 48 54Z' fill='#24499e' stroke-width='3.9'/><path d='M30.6 110L39.4 104C38.4 118 37 134 36 152L25 152C27 136 28.6 122 30.6 110Z' fill='#1d3f8f' stroke-width='2.9'/><path d='M43 41C41 58 40 72 38.4 82L50 82L50 41Z' fill='#f2ead6' stroke-width='2.9'/><path d='M50 41L57 41C59 56 60 70 61.6 82L50 82Z' fill='#e7ddc5' stroke-width='2.9'/><path d='M38.4 82L61.6 82L62.3 88.5L37.6 88.5Z' fill='#e0a12b' stroke-width='3.9'/><path d='M37.6 88.5L16 178L30 175.5L44 88.5Z' fill='#f2ead6' stroke-width='2.9'/><path d='M44 88.5L30 175.5L48 178.5L50 88.5Z' fill='#e5dac0' stroke-width='2.9'/><path d='M50 88.5L48 178.5L66 175.5L56 88.5Z' fill='#f7f0df' stroke-width='2.9'/><path d='M56 88.5L66 175.5L82 178L62.3 88.5Z' fill='#ddd0b3' stroke-width='2.9'/><path d='M47.5 33L53.5 33L55 42L46 42Z' fill='#f3dfc4' stroke-width='3.9'/><path d='M46 45L59.5 25.5L66.5 30.5L55.5 51Z' fill='#ebe0c8' stroke-width='3.9'/><path d='M50 26L50 13A13 13 0 0 1 59.2 16.8Z' fill='#e8ac3c' stroke-width='2.9'/><path d='M50 26L59.2 16.8A13 13 0 0 1 63 26Z' fill='#f2c25a' stroke-width='2.9'/><path d='M50 26L63 26A13 13 0 0 1 59.2 35.2Z' fill='#e8ac3c' stroke-width='2.9'/><path d='M50 26L59.2 35.2A13 13 0 0 1 50 39Z' fill='#f2c25a' stroke-width='2.9'/><path d='M50 26L50 39A13 13 0 0 1 40.8 35.2Z' fill='#e8ac3c' stroke-width='2.9'/><path d='M50 26L40.8 35.2A13 13 0 0 1 37 26Z' fill='#f2c25a' stroke-width='2.9'/><path d='M50 26L37 26A13 13 0 0 1 40.8 16.8Z' fill='#e8ac3c' stroke-width='2.9'/><path d='M50 26L40.8 16.8A13 13 0 0 1 50 13Z' fill='#f2c25a' stroke-width='2.9'/><path d='M43 27A8 8.4 0 1 1 59 27A8 8.4 0 1 1 43 27Z' fill='#f3dfc4' stroke-width='3.9'/><path d='M43.2 28.5C41.5 19.5 48.5 15.6 56 18.6C52.6 20.4 49.6 23.6 48.6 31.6C46.4 31.8 44.6 30.6 43.2 28.5Z' fill='#c98f2e' stroke-width='3.9'/><path d='M57.4 26.4L89.2 6.9L90.8 9.4L58.8 28.9Z' fill='#e8b445' stroke-width='3.9'/><path d='M88.2 6.3L96.8 0.6L99 8.2L91.2 10.6Z' fill='#f2c25a' stroke-width='3.9'/><path d='M59.8 28A3.5 3.5 0 1 1 66.8 28A3.5 3.5 0 1 1 59.8 28Z' fill='#f3dfc4' stroke-width='3.9'/><path d='M70.5 19.6L82.6 12.2L84.6 25.6L78.6 23.2L75.2 29.4Z' fill='#b0162f' stroke-width='3.9'/><path d='M43 41C41 58 40 72 38 84C32 120 24 150 16 178L82 178C74 150 66 120 62 84C60 70 59 56 57 41M41 50L30 30L18 14L5 3L7 22L6 40L8 56L10 68L22 79L35 83L40 72Z' fill='none' stroke-width='4.9'/><path d='M55.4 25.6h1.6' stroke-width='1.1' stroke-linecap='round'/><path d='M61 31L87 9' stroke='#fff' stroke-opacity='.5' stroke-width='.8' fill='none'/><path d='M47 58C46.4 66 45.6 74 44.8 80' stroke='#fff' stroke-opacity='.45' stroke-width='1.4' fill='none'/></g>", SG_ANGEL_HULL = [[5,3],[24,20],[38,16],[50,12.5],[62,17],[88,5],[97,0.5],[99,8.5],[82,22],[67,30],[57,50],[61,80],[66,112],[74,146],[82,178],[60,178],[40,178],[16,178],[24,148],[31,112],[35,84],[22,80],[10,68],[6,44],[6,22]];
const sgAngel = (C, lead)=> SG_ANGEL.replace(/fill='(#[0-9a-f]{6})'/g, (m, c)=> "fill='" + C(c) + "'").replace(/stroke='#1b1a1f'/g, "stroke='" + lead + "'");
function sgPilSvg(w, h, black, night){
  const C = (c)=> sgpCol(c, night), lead = night ? '#060609' : '#1b1a1f', L = 2.2;
  const cob = ['#1f428f', '#24499a', '#2a51a6', '#1d3e88', '#2b55aa', '#203f86'], rub = ['#9e1129', '#a8142d', '#8a0e24', '#b51a33'];
  const amb = ['#e0a12b', '#eab040', '#d08f1c', '#f2c25a'];
  const bw = Math.max(4, w * .13), sp = w * .92;           // the amber border's width; the arch springs at sp
  const x0 = 0, x1 = w, cx = w / 2, inX0 = bw, inX1 = w - bw, iw = inX1 - inX0;
  // the lancet: an equilateral pointed head over straight jambs, its sill at the foot
  const apex = sp - .866 * w;
  const outline = 'M' + x0 + ' ' + h + 'V' + sgpF(sp) + 'A' + w + ' ' + w + ' 0 0 1 ' + sgpF(cx) + ' ' + sgpF(apex) + 'A' + w + ' ' + w + ' 0 0 1 ' + x1 + ' ' + sgpF(sp) + 'V' + h + 'Z';
  const ri = w - bw, apexI = sp - Math.sqrt(ri * ri - (iw / 2 + 0) * (iw / 2 + 0)) - 0;
  const inner = 'M' + sgpF(inX0) + ' ' + sgpF(h - bw) + 'V' + sgpF(sp) + 'A' + sgpF(ri) + ' ' + sgpF(ri) + ' 0 0 1 ' + sgpF(cx) + ' ' + sgpF(apexI + bw * .2) + 'A' + sgpF(ri) + ' ' + sgpF(ri) + ' 0 0 1 ' + sgpF(inX1) + ' ' + sgpF(sp) + 'V' + sgpF(h - bw) + 'Z';
  let o = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 " + sgpF(w) + ' ' + sgpF(h) + "' preserveAspectRatio='none'><defs><clipPath id='i'><path d='" + inner + "'/></clipPath>"
    + "<radialGradient id='g' cx='.4' cy='.35' r='.7'><stop offset='0' stop-color='#fff' stop-opacity='" + (night ? .06 : .24) + "'/><stop offset='1' stop-color='#fff' stop-opacity='0'/></radialGradient></defs>";
  // the border: amber, cut into pieces by lead
  o += "<path d='" + outline + "' fill='" + C(amb[0]) + "'/>";
  let cuts = '';
  for(let y = sp + w * .5; y < h - bw; y += w * .62) cuts += 'M0 ' + sgpF(y) + 'H' + sgpF(bw) + 'M' + sgpF(inX1) + ' ' + sgpF(y + w * .31) + 'H' + sgpF(w);
  o += "<path d='" + cuts + "' stroke='" + lead + "' stroke-width='1.6'/>";
  // the field: cobalt lozenges, now and then a ruby one, each its own shade
  const top = sp + w * .95, foot = h - bw - w * 1.05;    // under the roundel, over the foot's roundel
  let g = "<g clip-path='url(#i)'><rect x='0' y='0' width='" + sgpF(w) + "' height='" + sgpF(h) + "' fill='" + C(cob[0]) + "'/>";
  const lh = iw * 1.5;
  let k = 0;
  for(let y = top - lh; y < h; y += lh / 2){
    const row = Math.round((y - top) / (lh / 2));
    const xs = row % 2 ? [cx - iw / 2, cx + iw / 2] : [cx];
    for(const x of xs){
      const ruby = (((k * 5 + row * 3) % 9) + 9) % 9 === 4;
      const fill = ruby ? rub[k % rub.length] : cob[(((k * 3 + row) % cob.length) + cob.length) % cob.length];
      g += "<path d='M" + sgpF(x) + ' ' + sgpF(y) + 'L' + sgpF(x + iw / 2) + ' ' + sgpF(y + lh / 2) + 'L' + sgpF(x) + ' ' + sgpF(y + lh) + 'L' + sgpF(x - iw / 2) + ' ' + sgpF(y + lh / 2) + "Z' fill='" + C(fill) + "'/>";
      k++;
    }
  }
  // the lozenges' lead: two families of diagonals
  let dd = '';
  for(let y = top - 2 * lh; y < h + lh; y += lh){
    dd += 'M' + sgpF(cx - iw) + ' ' + sgpF(y) + 'L' + sgpF(cx + iw) + ' ' + sgpF(y + 2 * lh);
    dd += 'M' + sgpF(cx + iw) + ' ' + sgpF(y) + 'L' + sgpF(cx - iw) + ' ' + sgpF(y + 2 * lh);
  }
  g += "<path d='" + dd + "' stroke='" + lead + "' stroke-width='" + L + "' fill='none'/>";
  // the roundel under the arch: a quatrefoil of amber on ruby
  const rr = iw * .5, ry = sp + rr * .55;
  g += "<circle cx='" + sgpF(cx) + "' cy='" + sgpF(ry) + "' r='" + sgpF(rr + 1.2) + "' fill='" + C(rub[1]) + "' stroke='" + lead + "' stroke-width='" + L + "'/>";
  g += "<path d='" + sgpQuatre(cx, ry, rr * .82) + "' fill='" + C(amb[3]) + "' stroke='" + lead + "' stroke-width='1.4'/>";
  g += "<circle cx='" + sgpF(cx) + "' cy='" + sgpF(ry) + "' r='" + sgpF(rr * .16) + "' fill='" + C(rub[3]) + "' stroke='" + lead + "' stroke-width='1.1'/>";
  // the arch's head above the roundel: a trefoil-like piece of amber and ruby
  g += "<path d='M" + sgpF(inX0) + ' ' + sgpF(sp) + 'H' + sgpF(inX1) + "' stroke='" + lead + "' stroke-width='" + L + "'/>";
  // the foot's roundel: a fleur-de-lis of amber on cobalt
  const fy = h - bw - rr - w * .12;
  g += "<circle cx='" + sgpF(cx) + "' cy='" + sgpF(fy) + "' r='" + sgpF(rr + 1.2) + "' fill='" + C(cob[1]) + "' stroke='" + lead + "' stroke-width='" + L + "'/>";
  g += "<path transform='translate(" + sgpF(cx) + ' ' + sgpF(fy) + ') scale(' + sgpF(rr * .78) + ")' d='" + SG_FLEUR + "' fill='" + C(amb[1]) + "' stroke='" + lead + "' stroke-width='" + sgpF(1.2 / (rr * .78)) + "'/>";
  // the knight's panel: an arched panel of ruby glass in the middle, the knight in glass on it, facing the board
  const pw = iw, ph = Math.min(w * .98 + pw * .62, h * .32), py = (top + foot) / 2 - ph / 2;   // the niche: just taller than its knight
  const parch = 'M' + sgpF(inX0) + ' ' + sgpF(py + ph) + 'V' + sgpF(py + pw * .5) + 'A' + sgpF(pw / 2) + ' ' + sgpF(pw / 2) + ' 0 0 1 ' + sgpF(inX1) + ' ' + sgpF(py + pw * .5) + 'V' + sgpF(py + ph) + 'Z';
  g += "<path d='" + parch + "' fill='" + C(rub[1]) + "' stroke='" + lead + "' stroke-width='" + sgpF(L + .6) + "'/>";
  g += "<path d='M" + sgpF(inX0 + 3) + ' ' + sgpF(py + ph - 3) + 'V' + sgpF(py + pw * .5) + 'A' + sgpF(pw / 2 - 3) + ' ' + sgpF(pw / 2 - 3) + ' 0 0 1 ' + sgpF(inX1 - 3) + ' ' + sgpF(py + pw * .5) + 'V' + sgpF(py + ph - 3) + "' fill='none' stroke='" + C(amb[3]) + "' stroke-opacity='.75' stroke-width='1.2'/>";
  // a herald angel above the knight, in its own arched niche of deep cobalt, its trumpet raised toward the board (the
  // drawing is the rose window's angels', SG_ANGEL: a box of 100 x 180)
  const as = iw * 1.02 / 100, ah = 180 * as, anH = ah + iw * .42, any = Math.max(top + iw * .3, (top + py) / 2 - anH / 2);
  if(py - any - anH > iw * .2){
    const narch = 'M' + sgpF(inX0) + ' ' + sgpF(any + anH) + 'V' + sgpF(any + iw * .5) + 'A' + sgpF(iw / 2) + ' ' + sgpF(iw / 2) + ' 0 0 1 ' + sgpF(inX1) + ' ' + sgpF(any + iw * .5) + 'V' + sgpF(any + anH) + 'Z';
    const ax = black ? cx + 50 * as : cx - 50 * as, ay = any + anH - ah - iw * .06, sx = black ? -as : as;
    // the niche's ground cut as a glazier cuts it round a figure: pieces of cobalt leaded out from the angel's outline to
    // the niche's edge (every other point of its outline, out from its middle), each its own shade
    const hull = SG_ANGEL_HULL.map(([x, y])=> [ax + sx * x, ay + as * y]);
    const mx = hull.reduce((t, p)=> t + p[0], 0) / hull.length, my = hull.reduce((t, p)=> t + p[1], 0) / hull.length;
    const an = hull.filter((p, k)=> k % 2 === 0), far = an.map(([x, y])=>{ const dx = x - mx, dy = y - my, n = Math.hypot(dx, dy) || 1; return [x + dx / n * w * 3, y + dy / n * w * 3]; });
    let ground = "<path d='M" + hull.map(p=> sgpF(p[0]) + ' ' + sgpF(p[1])).join('L') + "Z' fill='" + C(cob[3]) + "'/>";
    an.forEach((a, k)=>{ const b = an[(k + 1) % an.length], F = far[k], G = far[(k + 1) % an.length];
      ground += "<path d='M" + [a, F, G, b].map(p=> sgpF(p[0]) + ' ' + sgpF(p[1])).join('L') + "Z' fill='" + C(cob[(k * 2 + 1) % cob.length]) + "'/>"; });
    o += "<defs><clipPath id='n'><path d='" + narch + "'/></clipPath></defs>";
    g += "<g clip-path='url(#n)'><g stroke='" + lead + "' stroke-width='" + sgpF(L * .8) + "' stroke-linejoin='round'>" + ground + '</g></g>';
    g += "<path d='" + narch + "' fill='none' stroke='" + lead + "' stroke-width='" + sgpF(L + .6) + "'/>";
    g += "<g transform='translate(" + sgpF(ax) + ' ' + sgpF(ay) + ') scale(' + (Math.round(sx * 1000) / 1000) + ' ' + (Math.round(as * 1000) / 1000) + ")'>" + sgAngel(C, lead) + '</g>';
  }
  g += '</g>';
  o += g; g = '';
  const kn = sgArtSvg(PIECE_ART.stainedGlass && PIECE_ART.stainedGlass[black ? 'bN' : 'wN']);
  const inner2 = kn.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '').replace(/"/g, "'");
  // the knight's own 45 box: its drawing spans x 6 .. 38.5, y 7 .. 39.5; drawn as wide as the window, its base on the niche's sill
  const ks = (w * .98) / 33, kx = black ? cx - 22.25 * ks : cx + 22.25 * ks, ky = py + ph - 39.5 * ks - 2;
  o += "<g transform='translate(" + sgpF(kx) + ' ' + sgpF(ky) + ') scale(' + (black ? '' : '-') + (Math.round(ks * 1000) / 1000) + ' ' + (Math.round(ks * 1000) / 1000) + ")'" + (night ? " opacity='.82'" : '') + '>' + inner2 + '</g>';
  g = "<g clip-path='url(#i)'>";
  g += "<rect width='" + sgpF(w) + "' height='" + sgpF(h) + "' fill='url(#g)'/></g>";
  o += g;
  // the lead round the glass and the stone's edge
  o += "<path d='" + inner + "' fill='none' stroke='" + lead + "' stroke-width='" + L + "'/><path d='" + outline + "' fill='none' stroke='" + lead + "' stroke-width='2.6'/></svg>";
  return o;
}
function sgPilUri(w, h, black, night){
  const key = [Math.round(w), Math.round(h), black, night].join();
  let u = SGP.cache.get(key);
  if(!u){ u = sgUri(sgPilSvg(Math.round(w), Math.round(h), black, night)); if(SGP.cache.size > 24) SGP.cache.clear(); SGP.cache.set(key, u); }
  return u;
}
function sgPilOut() {
  if (SGP.out) return SGP.out;
  const mk = (id) => { const e = document.createElement('div'); e.id = id; e.setAttribute('aria-hidden', 'true'); return e; };
  SGP.out = [mk('sg-pil-l'), mk('sg-pil-r')];
  const after = SGW.el || SG.sun;
  if (after && after.parentNode) after.after(SGP.out[0], SGP.out[1]); else document.body.prepend(SGP.out[0], SGP.out[1]);
  return SGP.out;
}
function sgPilHide() { if (SGP.out) SGP.out.forEach((e) => { if (e.hasAttribute('data-on')) e.removeAttribute('data-on'); }); SGP.owner = null; }
// the board the pillars stand beside: Practice's (Learn too), else the analysis board (the biggest one shown)
function sgPilBoard() {
  let best = null; let bw = 0;
  for (const b of document.querySelectorAll('[data-boardid="practice"], .analysis-layout .board-frame [data-boardid]')) {
    const w = b.getBoundingClientRect().width; if (w > bw) { bw = w; best = b; }
  }
  return best;
}
function sgPilPlace() {
  const R0 = root();
  const fr = SG.on && glassOn() && !R0.classList.contains('has-custom-bg') && !R0.classList.contains('no-skin-wall') ? sgPilBoard() : null;
  const W = R0.clientWidth || innerWidth;
  const r = fr && fr.getBoundingClientRect();
  if (!fr || W < 1200 || r.width < 50 || r.height < 200) { sgPilHide(); sgPilWatch(fr); return; }
  sgPilWatch(fr);
  const night = dnNight(); const GAP = 9; const MIN = 38; const MAX = 60;
  // the page's margins: the board's layout (its list and side panel), out to the window's edge
  const box = (fr.closest('.practice-layout, .analysis-layout') || fr).getBoundingClientRect();
  const L = Math.min(r.left, box.left); const R = Math.max(r.right, box.right);
  const mL = L - 8; const mR = W - R - 8;
  const m = Math.min(mL, mR);
  if (m - 2 * GAP < MIN) { sgPilHide(); return; }
  const w = Math.min(MAX, m - 2 * GAP); const h = r.height; const top = r.top + scrollY;
  const [el, er] = sgPilOut();
  const css = (x, black) => `left:${Math.round(x)}px; top:${Math.round(top)}px; width:${Math.round(w)}px; height:${Math.round(h)}px; background-image:${sgPilUri(w, h, black, night)};`;
  const a = css(8 + (mL - w) / 2, false); const b = css(R + (mR - w) / 2, true);
  if (el.style.cssText !== a) el.style.cssText = a;
  if (er.style.cssText !== b) er.style.cssText = b;
  if (!el.hasAttribute('data-on')) { el.setAttribute('data-on', ''); er.setAttribute('data-on', ''); }
  SGP.owner = fr; SGP.night = night;
}
// watch the board and its layout for size changes (a list folded, the window resized); a new board is watched instead
function sgPilWatch(fr) {
  if (SGP.watched === fr) return;
  if (SGP.ro) { SGP.ro.disconnect(); SGP.ro = null; }
  SGP.watched = fr || null;
  if (!fr || typeof ResizeObserver !== 'function') return;
  SGP.ro = new ResizeObserver(() => { if (!SGP.rq) SGP.rq = requestAnimationFrame(() => { SGP.rq = 0; try { sgPilPlace(); } catch { /* gone */ } }); });
  SGP.ro.observe(fr);
  const box = fr.closest('.practice-layout, .analysis-layout'); if (box) SGP.ro.observe(box);
}
// a view opened or closed: look again once React has drawn it (and once more for a board that arrives late)
function sgPilSoon() {
  clearTimeout(SGP.t1); clearTimeout(SGP.t2);
  SGP.t1 = setTimeout(() => { try { sgPilPlace(); } catch { /* gone */ } }, 120);
  SGP.t2 = setTimeout(() => { try { sgPilPlace(); } catch { /* gone */ } }, 900);
}

// where the light comes from: t 0 at the eastern horizon (left) .. 1 at the western (right); el its height, az -1 east .. 1 west
function sgState(d0) {
  const d = d0 || sgNow();
  const night = dnNight();
  const h = d.getHours() + d.getMinutes() / 60;
  const day = sgDay(d);
  const phase = sgPhase(d);
  let t; let held = false; let lit = 1;
  if (!night) {
    t = (h - day.rise) / (day.set - day.rise);
    if (t < 0 || t > 1) { held = true; t = h >= day.noon ? 0.975 : 0.025; }
  } else {
    lit = (1 - Math.cos(2 * Math.PI * phase)) / 2;
    let dt = h - (12 + 24 * phase);
    dt -= 24 * Math.round(dt / 24); // hours from its crossing, -12 .. 12
    if (Math.abs(dt) <= 6.2) t = (dt + 6.2) / 12.4;
    else { held = true; t = dt > 0 ? 0.985 : 0.015; } // just set: west; rising soon: east
  }
  const el = Math.sin(Math.PI * t);
  const az = -Math.cos(Math.PI * t);
  return { night, t, el, az, low: 1 - el, held, phase, lit, h, wx: sgWx() };
}
const sgMix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
const sgRgba = (c, a) => `rgba(${c.join(',')},${Math.round(a * 1000) / 1000})`;
const sgHex = (c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const sgRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const SG_ESC = { '%': '%25', '<': '%3C', '>': '%3E', '#': '%23' };
const sgEsc = (svg) => svg.replace(/[%<>#]/g, (c) => SG_ESC[c]);
const sgUri = (svg) => `url("data:image/svg+xml,${sgEsc(svg)}")`;

// ---- the window thrown on the board, in window units (u, v from -.5 to .5, v down) ----
// Two lancets (u -.47 .. -.05 and .05 .. .47; sill v .5, springing -.12, equilateral pointed heads, apex about -.48),
// each with a clear-gold border .035 wide along its jambs and arch (cut in six, one path), a head pane and two field
// panes; a small roundel (r .06) at (0, -.30) between the heads. Every pane is its shape inset by .008 (the came).
// [day color, night role, path, bbox]: R ruby, H honey, P periwinkle, G clear gold; night: the fields silver, the rest lilac.
const SG_WIN = (() => {
  const n = (x) => String(Math.round(x * 10000) / 10000);
  const I = 0.008; const BW = 0.035; const SP = -0.12; const MID = 0.19; const SILL = 0.5;
  const rect = (x0, y0, x1, y1) => `M${n(x0)} ${n(y0)}H${n(x1)}V${n(y1)}H${n(x0)}Z`;
  const out = [];
  const bb = (p, b) => { p.push(b); return p; };
  for (const [u0, u1, K] of [[-0.47, -0.05, ['R', 'P', 'H']], [0.05, 0.47, ['H', 'R', 'P']]]) {
    const w = u1 - u0; const um = (u0 + u1) / 2; const hw = w / 2;
    // the head: arcs of radius w - BW - I about the opposite jambs' springing points
    const rH = w - BW - I; const yb = SP - I; const dx = Math.sqrt(rH * rH - I * I); const ay = SP - Math.sqrt(rH * rH - hw * hw);
    out.push(bb([K[0], 'L', `M${n(u1 - dx)} ${n(yb)}A${n(rH)} ${n(rH)} 0 0 1 ${n(um)} ${n(ay)}A${n(rH)} ${n(rH)} 0 0 1 ${n(u0 + dx)} ${n(yb)}Z`], [u1 - dx, ay, u0 + dx, yb, um]));
    out.push(bb([K[1], 'S', rect(u0 + BW + I, SP + I, u1 - BW - I, MID - I)], [u0 + BW + I, SP + I, u1 - BW - I, MID - I]));
    out.push(bb([K[2], 'S', rect(u0 + BW + I, MID + I, u1 - BW - I, SILL - I)], [u0 + BW + I, MID + I, u1 - BW - I, SILL - I]));
    // the border: the jambs in two pieces each, the arch in two (they meet at the apex): one path (its six pieces)
    let bd = '';
    for (const [x0, x1] of [[u0 + I, u0 + BW - I], [u1 - BW + I, u1 - I]]) bd += rect(x0, SP + I, x1, MID - I) + rect(x0, MID + I, x1, SILL - I);
    const ro = w - I; const ri = w - BW + I; const top = (r) => SP - Math.sqrt(r * r - (hw + I) * (hw + I));
    const ao = Math.sqrt(ro * ro - I * I); const ai = Math.sqrt(ri * ri - I * I);
    bd += `M${n(u1 - ao)} ${n(yb)}A${n(ro)} ${n(ro)} 0 0 1 ${n(um - I)} ${n(top(ro))}L${n(um - I)} ${n(top(ri))}A${n(ri)} ${n(ri)} 0 0 0 ${n(u1 - ai)} ${n(yb)}Z`;
    bd += `M${n(um + I)} ${n(top(ro))}A${n(ro)} ${n(ro)} 0 0 1 ${n(u0 + ao)} ${n(yb)}L${n(u0 + ai)} ${n(yb)}A${n(ri)} ${n(ri)} 0 0 0 ${n(um + I)} ${n(top(ri))}Z`;
    out.push(['G', 'L', bd]);
  }
  const rr = 0.06 - I;
  out.push(['G', 'L', `M${n(-rr)} -.3A${n(rr)} ${n(rr)} 0 1 1 ${n(rr)} -.3A${n(rr)} ${n(rr)} 0 1 1 ${n(-rr)} -.3Z`]);
  return out;
})();
// the 32 pale and 32 cobalt pane interiors (inside the lead: 3.25 of a pane's 100) in screen space, so a flipped board
// takes the same light
const SG_CLIP = (() => {
  const d = ['', ''];
  for (let r = 0; r < 8; r += 1) for (let c = 0; c < 8; c += 1) d[(r + c) % 2] += `M${c * 100 + 3.25} ${r * 100 + 3.25}h93.5v93.5h-93.5z`;
  return `<clipPath id='l'><path d='${d[0]}'/></clipPath><clipPath id='d'><path d='${d[1]}'/></clipPath>`;
})();
// the light's SVG starts the same every time (the panes' shapes and the two clips): escaped once
const SG_HEAD = sgEsc(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 800' preserveAspectRatio='none'><defs>${SG_CLIP}`);
// the tints: [noon, low sun, alpha cap at noon, at low sun]; the clear gold of the borders and the roundel kept faint
const SG_TINT = { R: ['#ffe4db', '#ffe2cf', 0.92, 0.94], H: ['#ffefb8', '#ffeaac', 0.86, 0.80], P: ['#eaecff', '#f9e8f6', 0.80, 0.86], G: ['#fff3d2', '#ffeec0', 0.52, 0.54] };
const sgQ = (v) => Math.round(v * 2) / 2;
const sgA = (v) => Math.round(v * 100) / 100;
// the map from window to board (0 .. 1): A and B the window's axes, C its middle (thrown away from the light; the lower
// the light, the farther down the board), kept where both lancets stay on the board
function sgMap(s) {
  const k = 1 + 0.35 * s.low;
  const A = [0.65 * k, 0.10 * s.az * s.low];
  const B = [-0.42 * s.az * (1 - 0.6 * s.el), 0.74 * (0.8 + 0.35 * s.low)];
  const hw = 0.49 * Math.abs(A[0]); const hh = 0.5 * Math.abs(B[1]);
  const C = [Math.min(1 - hw, Math.max(hw, 0.5 - 0.30 * s.az)), Math.min(1.1 - hh, 0.36 + 0.30 * s.low)];
  return { A, B, C, m: [A[0], A[1], B[0], B[1], C[0], C[1]].map((v) => sgQ(v * 800)) };
}
function sgGrad(id, rgb, a) {
  if (SG_OPTS.flat) return '';
  const c = sgHex(rgb);
  return `<radialGradient id='${id}' r='.72'><stop offset='0' stop-color='${c}' stop-opacity='${sgA(a)}'/><stop offset='.7' stop-color='${c}' stop-opacity='${sgA(a)}'/><stop offset='.94' stop-color='${c}' stop-opacity='${sgA(0.65 * a)}'/><stop offset='1' stop-color='${c}' stop-opacity='0'/></radialGradient>`;
}
// how much of a colored pane lands on the board (a 6 x 6 sample of its box through the map): a pane cut by the board's
// edge to a strip fades out, so no lone line of tinted squares is left there
function sgSeen(p, mp) {
  const b = p[3];
  if (!b || p[0] === 'G') return 1;
  let inside = 0; const cols = new Set(); const rows = new Set();
  for (let i = 0; i < 6; i += 1) {
    for (let j = 0; j < 6; j += 1) {
      const u = b[0] + (b[2] - b[0]) * (i + 0.5) / 6; const v = b[1] + (b[3] - b[1]) * (j + 0.5) / 6;
      const x = mp.C[0] + u * mp.A[0] + v * mp.B[0]; const y = mp.C[1] + u * mp.A[1] + v * mp.B[1];
      if (x > 0 && x < 1 && y > 0 && y < 1) { inside += 1; cols.add(i); rows.add(j); }
    }
  }
  if (inside === 36) return 1;
  const sq = Math.abs(mp.A[0] * mp.B[1] - mp.A[1] * mp.B[0]) * (b[2] - b[0]) * (b[3] - b[1]) * 64 * inside / 36;
  const wide = Math.min(Math.hypot(mp.A[0], mp.A[1]) * (b[2] - b[0]) * 8 * cols.size / 6, Math.hypot(mp.B[0], mp.B[1]) * (b[3] - b[1]) * 8 * rows.size / 6);
  return Math.max(0, Math.min(1, (sq - 0.6) / 0.6, (wide - 0.8) / 0.6));
}
// the sun's glints on the cobalt: soft warm streaks laid along one slant (by night none: the stars show instead)
const sgStreak = (x, y, rx, ry, a) => `<ellipse cx='${x}' cy='${y}' rx='${rx}' ry='${ry}' transform='rotate(${a} ${x} ${y})'/>`;
const sgGlint = (x, y, r) => `<path d='M${x - r} ${y}Q${x} ${y} ${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Z'/>`;
const SG_SPARK = "<radialGradient id='kg'><stop offset='0' stop-color='#fff8e4'/><stop offset='.35' stop-color='#ffeab8' stop-opacity='.75'/><stop offset='1' stop-color='#ffd98a' stop-opacity='0'/></radialGradient>"
  + "<radialGradient id='kh'><stop offset='0' stop-color='#ffe6a8' stop-opacity='.45'/><stop offset='1' stop-color='#ffe0a0' stop-opacity='0'/></radialGradient>"
  + "<pattern id='k' patternUnits='userSpaceOnUse' width='.2' height='.2' patternTransform='rotate(9)'>"
  + `<g fill='url(#kh)'>${sgStreak(0.05, 0.06, 0.05, 0.014, -34)}${sgStreak(0.15, 0.155, 0.034, 0.01, -28)}</g>`
  + `<g fill='url(#kg)'>${sgStreak(0.05, 0.06, 0.036, 0.0042, -34)}${sgStreak(0.063, 0.072, 0.014, 0.0024, -40)}${sgStreak(0.15, 0.155, 0.024, 0.0034, -28)}${sgStreak(0.165, 0.045, 0.012, 0.0022, -36)}${sgStreak(0.03, 0.165, 0.016, 0.0026, -31)}</g></pattern>`;
// the stars behind the cobalt by night: a field fixed to the board (seen only through the cobalt panes)
const SG_STARS = "<pattern id='st' patternUnits='userSpaceOnUse' width='200' height='200'><g fill='#eef2ff'>"
  + "<circle cx='18' cy='22' r='1.3'/><circle cx='77' cy='9' r='.9'/><circle cx='131' cy='31' r='1.1'/><circle cx='186' cy='17' r='.8'/><circle cx='42' cy='68' r='.9'/>"
  + "<circle cx='163' cy='84' r='1.2'/><circle cx='12' cy='121' r='1'/><circle cx='88' cy='116' r='.8'/><circle cx='146' cy='138' r='1.3'/><circle cx='58' cy='171' r='1.1'/>"
  + `<circle cx='121' cy='189' r='.9'/><circle cx='191' cy='158' r='1'/>${sgGlint(110, 72, 3.2)}${sgGlint(27, 147, 2.6)}</g>`
  + "<g fill='url(#sth)'><circle cx='110' cy='72' r='7'/><circle cx='27' cy='147' r='6'/><circle cx='163' cy='84' r='4.5'/></g></pattern>"
  + "<radialGradient id='sth'><stop offset='0' stop-color='#dfe6ff' stop-opacity='.55'/><stop offset='1' stop-color='#dfe6ff' stop-opacity='0'/></radialGradient>";
const sgFill = (id, rgb, a) => (SG_OPTS.flat ? `fill='${sgHex(rgb)}' fill-opacity='${sgA(0.8 * a)}'` : `fill='url(#${id})'`);
// No lone patch of color: a pane whose lit squares all fall in groups under 4 squares is left out, so the light never
// sits on one, two or three squares by itself (a fleck that would read as a highlight). About 64 x 16 x 9 point tests.
function sgLone(mp, lantern, seen) {
  const det = mp.A[0] * mp.B[1] - mp.A[1] * mp.B[0]; const drop = new Set();
  if (Math.abs(det) < 1e-6) return drop;
  const inPane = (p, u, v) => {
    const b = p[3];
    if (!b || p[0] === 'G') return false;
    if (u <= b[0] || u >= b[2] || v <= b[1] || v >= b[3]) return false;
    if (b.length > 4) { const hw = (b[2] - b[0]) / 2; return v >= b[1] + (b[3] - b[1]) * Math.abs(u - b[4]) / hw * 0.75; } // a head: under its arch
    return true;
  };
  const lit = []; const by = [];
  for (let q = 0; q < 64; q += 1) {
    const r = q >> 3; const c = q & 7; const cnt = {};
    let n = 0; let warm = 0;
    for (let i = 0; i < 4; i += 1) {
      for (let j = 0; j < 4; j += 1) {
        const f = [0.18, 0.39, 0.61, 0.82][i]; const side = [[f, 0.18], [f, 0.82], [0.18, f], [0.82, f]][j];
        const x = (c + side[0]) / 8; const y = (r + side[1]) / 8; const dx = x - mp.C[0]; const dy = y - mp.C[1];
        const u = (dx * mp.B[1] - dy * mp.B[0]) / det; const v = (mp.A[0] * dy - mp.A[1] * dx) / det;
        for (let k = 0; k < SG_WIN.length; k += 1) if (seen[k] >= 0.5 && inPane(SG_WIN[k], u, v)) { cnt[k] = (cnt[k] || 0) + 1; n += 1; break; }
        if (lantern && Math.hypot(x - 0.40, y - 0.36) < 0.25) warm += 1;
      }
    }
    lit.push(n >= 9 || warm >= 9); by.push(cnt);
  }
  const group = new Array(64).fill(-1); const size = [];
  for (let q = 0; q < 64; q += 1) {
    if (!lit[q] || group[q] >= 0) continue;
    const g = size.length; const st = [q]; group[q] = g; let m = 0;
    while (st.length) {
      const z = st.pop(); m += 1; const r = z >> 3; const c = z & 7;
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          const r2 = r + dr; const c2 = c + dc; const z2 = r2 * 8 + c2;
          if (r2 >= 0 && r2 < 8 && c2 >= 0 && c2 < 8 && lit[z2] && group[z2] < 0) { group[z2] = g; st.push(z2); }
        }
      }
    }
    size.push(m);
  }
  const keep = new Set();
  for (let q = 0; q < 64; q += 1) if (lit[q]) for (const k in by[q]) { if (size[group[q]] >= 4) keep.add(+k); else drop.add(+k); }
  keep.forEach((k) => drop.delete(k));
  return drop;
}
// which panes are drawn, and how strongly: once per placement, shared by the full and the dim picture
function sgSeenAll(mp, night) {
  const key = night + mp.m.join();
  if (SG.seenKey !== key) {
    const seen = SG_WIN.map((p) => sgSeen(p, mp));
    sgLone(mp, night, seen).forEach((i) => { seen[i] = 0; });
    SG.seen = seen; SG.seenKey = key;
  }
  return SG.seen;
}
// the board's light: one SVG (the pale panes' tints and the cobalt's lift, each clipped to its panes) and, by day, the
// room's shade as a CSS gradient round the light. dim: Learn and Practice's (the pale tints only, at .4)
function sgBoard(s, dim) {
  const mp = sgMap(s); const M = `transform='matrix(${mp.m.join(' ')})'`; const f = dim ? 0.4 : 1;
  let defs = ''; let pale = ''; let cob = ''; let shade = '';
  const use = (i, fill, id) => `<path${id ? ` id='c${i}'` : ''} d='${SG_WIN[i][2]}'${fill ? ` ${fill}` : ''}/>`;
  const spark = (seen) => SG_WIN.map((p, i) => (seen[i] >= 0.5 && p[0] !== 'G' ? `<use href='#c${i}'/>` : '')).join('');
  if (!s.night) {
    // under cloud the light through the glass is weaker and diffuse, no glints
    const w = Math.pow(s.low, 1.6); const k = (0.78 + 0.22 * s.el) * (1 - 0.62 * s.wx.cover); const fills = {};
    for (const key of Object.keys(SG_TINT)) {
      const T = SG_TINT[key]; const rgb = sgMix(sgRgb(T[0]), sgRgb(T[1]), w); const a = (T[2] + (T[3] - T[2]) * w) * k * f;
      defs += sgGrad(`g${key}`, rgb, a); fills[key] = sgFill(`g${key}`, rgb, a);
    }
    const seen = sgSeenAll(mp, false);
    const op = (i) => (seen[i] < 1 ? ` opacity='${sgA(seen[i])}'` : '');
    pale = SG_WIN.map((p, i) => (seen[i] > 0 ? use(i, fills[p[0]] + op(i)) : '')).join('');
    if (!dim) {
      const C = [80, 112, 192]; const a = 0.58 * k;
      defs += sgGrad('gC', C, a);
      cob = `<g ${sgFill('gC', C, a)}>${SG_WIN.map((p, i) => (seen[i] > 0 && p[0] !== 'G' ? use(i, op(i).trim(), true) : '')).join('')}</g>`
        + (s.wx.cover < 0.6 ? `<g fill='url(#k)' opacity='${sgA(0.95 * k)}'>${spark(seen)}</g>` : '');
      if (s.wx.cover < 0.6) defs += SG_SPARK;
      // the room's shade round the light: clear over the window's footprint, then a long gentle rise
      const fx = 50 * Math.abs(mp.A[0]) + 50 * Math.abs(mp.B[0]) + 8; const fy = 50 * Math.abs(mp.B[1]) + 50 * Math.abs(mp.A[1]) + 8;
      const rx = Math.round(fx + 55); const ry = Math.round(fy + 55); const clear = Math.round(100 * Math.min(fx / rx, fy / ry));
      shade = `radial-gradient(ellipse ${rx}% ${ry}% at ${Math.round(mp.C[0] * 100)}% ${Math.round(mp.C[1] * 100)}%, transparent ${clear}%, rgba(66,46,30,.05))`;
    }
  } else {
    // a lantern's warm pool from above, and the moon's panes: silver fields, lilac heads, roundel and borders
    const km = s.lit * (0.35 + 0.65 * s.el) * (1 - 0.9 * s.wx.cover); const am = 0.34 * km * f;
    defs += `<radialGradient id='nL' gradientUnits='userSpaceOnUse' cx='320' cy='288' r='328'><stop offset='0' stop-color='#e6c999' stop-opacity='${sgA(0.38 * f)}'/><stop offset='.45' stop-color='#e6c999' stop-opacity='${sgA(0.36 * f)}'/><stop offset='.7' stop-color='#e6c999' stop-opacity='${sgA(0.22 * f)}'/><stop offset='1' stop-color='#e6c999' stop-opacity='0'/></radialGradient>`;
    defs += sgGrad('gS', [205, 204, 210], am) + sgGrad('gL', [211, 202, 215], am);
    const fS = sgFill('gS', [205, 204, 210], am); const fL = sgFill('gL', [211, 202, 215], am);
    const seen = sgSeenAll(mp, true);
    const op = (i) => (seen[i] < 1 ? ` opacity='${sgA(seen[i])}'` : '');
    pale = `<rect width='800' height='800' fill='url(#nL)'/><g ${M}>${SG_WIN.map((p, i) => (seen[i] > 0 ? use(i, (p[1] === 'S' ? fS : fL) + op(i)) : '')).join('')}</g>`;
    if (!dim) {
      defs += "<radialGradient id='nD' gradientUnits='userSpaceOnUse' cx='320' cy='288' r='328'><stop offset='0' stop-color='#4f64a0' stop-opacity='.41'/><stop offset='.45' stop-color='#4f64a0' stop-opacity='.39'/><stop offset='.7' stop-color='#4f64a0' stop-opacity='.23'/><stop offset='1' stop-color='#4f64a0' stop-opacity='0'/></radialGradient>";
      const C = [54, 96, 158]; const a = 0.45 * km;
      defs += sgGrad('gC', C, a);
      cob = `<rect width='800' height='800' fill='url(#nD)'/><g ${M} ${sgFill('gC', C, a)}>${SG_WIN.map((p, i) => (seen[i] > 0 && p[0] !== 'G' ? use(i, op(i).trim(), true) : '')).join('')}</g>`
        + (s.wx.cover < 0.6 ? "<rect width='800' height='800' fill='url(#st)' opacity='.85'/>" : '');
      if (s.wx.cover < 0.6) defs += SG_STARS;
      shade = 'radial-gradient(ellipse 90% 86% at 40% 36%, transparent 30%, rgba(40,26,16,.04))';
    }
  }
  if (!s.night) { pale = `<g ${M}>${pale}</g>`; if (cob) cob = `<g ${M}>${cob}</g>`; } else if (dim && s.wx.cover < 0.6) { defs += SG_STARS; cob = "<rect width='800' height='800' fill='url(#st)' opacity='.75'/>"; }
  const svg = `${defs}</defs><g clip-path='url(#l)'>${pale}</g>${cob ? `<g clip-path='url(#d)'>${cob}</g>` : ''}</svg>`;
  return `url("data:image/svg+xml,${SG_HEAD}${sgEsc(svg)}")${shade ? `, ${shade}` : ''}`;
}
// the moon's face for its phase: the lit part a half disc and a half ellipse (lit on the right while it waxes), soft
// maria inside it; earthshine only for a crescent; the face a little blurred, as seen through the glass
function sgMoonUri(p, lit) {
  const k = Math.cos(2 * Math.PI * p); const rx = Math.abs(k) * 46; const wax = p < 0.5;
  const litD = `M50 4A46 46 0 0 ${wax ? 1 : 0} 50 96A${rx.toFixed(1)} 46 0 0 ${(k > 0) === wax ? 0 : 1} 50 4Z`;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='-16 -16 132 132'><defs><filter id='f' x='-16' y='-16' width='132' height='132' filterUnits='userSpaceOnUse'><feGaussianBlur stdDeviation='1.4'/></filter><radialGradient id='l' cx='.42' cy='.4' r='.62'><stop offset='0' stop-color='#fbfaf3'/><stop offset='1' stop-color='#d9dbe0'/></radialGradient><clipPath id='c'><path d='${litD}'/></clipPath>`
    + "<radialGradient id='m'><stop offset='0' stop-color='#8e94a4' stop-opacity='.5'/><stop offset='.6' stop-color='#8e94a4' stop-opacity='.28'/><stop offset='1' stop-color='#8e94a4' stop-opacity='0'/></radialGradient></defs>"
    + `<g filter='url(#f)' opacity='.88'>${lit < 0.4 ? "<circle cx='50' cy='50' r='46' fill='#9aa3b8' opacity='.14'/>" : ''}`
    + "<g clip-path='url(#c)'><circle cx='50' cy='50' r='46' fill='url(#l)'/><g fill='url(#m)'><ellipse cx='37' cy='35' rx='15' ry='11' transform='rotate(-20 37 35)'/><ellipse cx='61' cy='31' rx='9' ry='7'/><ellipse cx='56' cy='58' rx='17' ry='12' transform='rotate(25 56 58)'/><ellipse cx='33' cy='63' rx='8' ry='9'/><ellipse cx='70' cy='47' rx='6' ry='9'/></g></g></g></svg>";
  return sgUri(svg);
}
// the sun: a white-gold disc of about 76 px and its glow, warm near the horizon; the moon: its face for the phase and a
// cool glow, 11% of the screen's width (84 to 176 px); overcast: the disc hidden, only a dim brightening of the cloud
function sgSunImg(s) {
  if (s.wx.cover >= 0.8) {
    return {
      sc: 1,
      img: s.night ? 'radial-gradient(circle closest-side, rgba(150,160,190,.16), rgba(130,140,170,.06) 45%, transparent 80%)'
        : 'radial-gradient(circle closest-side, rgba(244,242,236,.42), rgba(232,232,228,.2) 40%, rgba(220,222,224,.07) 70%, transparent 95%)',
    };
  }
  if (s.night && s.wx.cover > 0) return { sc: 1, img: `${sgMoonUri(s.phase, s.lit)} 50% 50% / clamp(111px, 14.52vw, 232px) clamp(111px, 14.52vw, 232px) no-repeat, radial-gradient(circle closest-side, rgba(200,214,255,.42), rgba(176,196,246,.3) 20%, rgba(160,182,240,.16) 34%, rgba(140,160,230,.06) 58%, transparent 88%)` };
  if (s.night) return { sc: 1, img: `${sgMoonUri(s.phase, s.lit)} 50% 50% / clamp(111px, 14.52vw, 232px) clamp(111px, 14.52vw, 232px) no-repeat, radial-gradient(circle closest-side, rgba(200,214,255,.55), rgba(176,196,246,.4) 20%, rgba(160,182,240,.22) 34%, rgba(140,160,230,.08) 58%, transparent 88%)` };
  const warm = Math.pow(1 - s.el, 1.5); const sc = 1 + 0.9 * s.el * s.el; const q = (v) => `${(v / sc).toFixed(1)}%`;
  const core = sgMix([255, 251, 236], [255, 176, 92], warm); const mid = sgMix([255, 238, 196], [255, 140, 70], warm); const m = 1 - 0.5 * s.wx.cover;
  return {
    sc,
    img: `radial-gradient(circle closest-side, ${sgRgba(core, m)} 0 ${q(10.6)}, ${sgRgba(mid, 0.96 * m)} ${q(13.1)}, ${sgRgba(mid, 0.72 * m)} ${q(20)}, `
      + `${sgRgba(mid, 0.46 * m)} 31%, ${sgRgba(mid, 0.24 * m)} 52%, ${sgRgba(mid, 0.09 * m)} 76%, transparent 100%)`,
  };
}
// where the disc stands (vw, vh): wide screens cross the whole sky, the side margins in the morning and evening and the
// page's top at midday; narrow ones keep it in the top band, behind or over the top bar
function sgSunXY(s, wide) { return [50 - 37 * Math.cos(Math.PI * s.t), wide ? 84 - 82.5 * Math.pow(s.el, 0.35) + 5 * Math.pow(s.el, 3) : 3 + 9 * (1 - Math.pow(s.el, 0.5))]; }
// #sg-sun's place: its center on the disc, scaled about it by sc; its mask (the rose's openings, the wall's size,
// centered on the window) drawn back by the same amounts, so the mask stays on the window
function sgSunPlace(X0, Y0, sc) {
  const X = X0.toFixed(2); const Y = Y0.toFixed(2); const k = sc.toFixed(3);
  const mx = `calc(360px + (50vw - max(61vw, 61vh) - ${X}vw) / ${k})`; const my = `calc(360px + (50vh - max(61vw, 61vh) - ${Y}vh) / ${k})`;
  const ms = `calc(max(122vw, 122vh) / ${k})`;
  return `transform:translate(calc(${X}vw - 360px), calc(${Y}vh - 360px)) scale(${k});`
    + ` -webkit-mask-position:${mx} ${my}; mask-position:${mx} ${my};`
    + ` -webkit-mask-size:${ms} ${ms}; mask-size:${ms} ${ms};`;
}
const ON = ':root[data-skin="glass"]:not(.has-custom-bg):not(.no-skin-wall) ';
function sgSky(s) {
  const R = `${ON}#sg-sun`; const sun = sgSunImg(s); const nw = sgSunXY(s, false); const ww = sgSunXY(s, true);
  let t = `${R}{ ${sgSunPlace(nw[0], nw[1], sun.sc)} background:${sun.img};${SG_OPTS.sunNormal ? ' mix-blend-mode:normal; opacity:.6;' : ''} }\n`
    + `@media (min-width:1100px){ ${R}{ ${sgSunPlace(ww[0], ww[1], sun.sc)} } }\n`;
  if (SG_OPTS.frost) return t;
  // with the frost off the top bar goes back to vellum and takes the bloom, from its own place
  const P = `${ON}.topbar`;
  t += `${P}{ background-color:var(--panel); -webkit-backdrop-filter:none; backdrop-filter:none; }\n`;
  const pl = document.querySelector('.topbar'); const r = pl && pl.offsetParent !== null ? pl.getBoundingClientRect() : null;
  if (r) {
    const xy = sgSunXY(s, innerWidth >= 1100); const X = innerWidth * xy[0] / 100; const Y = innerHeight * xy[1] / 100; const top = r.top + scrollY;
    if (Y < r.bottom + scrollY && X > r.left && X < r.right) {
      t += `${P}{ background-image:radial-gradient(circle 150px at ${Math.round(X - r.left)}px ${Math.max(-60, Math.round(Y - top))}px, ${s.night ? 'rgb(220 228 255 / .30)' : 'rgb(255 240 205 / .55)'}, transparent); }\n`;
    }
  }
  return t;
}
// the cards styles.css frames in glass (the @glass block's list)
const SG_CARDS = ['.chapter-card:not(.folder-card):not(.just-visited)', '.panel:not(.dock-placeholder)', '.practice-status', '.settings-section',
  '.variation-row', '.course-options', '.opening-row', '.modal', '.sheet'];
// the sun's or moon's light on the cards: the window's cast (one of four still pictures) at the top of every card, as far
// along it as the disc stands across the sky: gold while the sun is high, orange and leaning when it is low, silver by
// night while the moon is up and lit enough; none when it is down or the sky is overcast. Its place in steps of 4% of
// the card (about every 25 minutes), so a minute's update leaves the cards alone
function sgCardLight(s) {
  if (s.wx.cover >= 0.8 || (s.night && s.lit * (0.35 + 0.65 * s.el) < 0.15)) return '';
  const kind = s.night ? 'moon' : s.el > 0.3 ? 'gold' : s.t < 0.5 ? 'dawn' : 'dusk'; const W = kind === 'dawn' || kind === 'dusk' ? 430 : 330;
  const p = Math.round(Math.max(0.12, Math.min(0.88, (sgSunXY(s, innerWidth >= 1100)[0] - 13) / 74)) * 25) / 25; const off = Math.round(W * (p - 0.5));
  return `${SG_CARDS.map((c) => `${ON}${c}`).join(', ')}{ --sg-cl-img:var(--sg-cl-${kind}); --sg-cl-pos:calc(${(p * 100).toFixed(1)}% + ${off}px) -34px; }\n`;
}

function sgWrite(which, text) {
  const el = SG[which]; const key = which === 'board' ? 'kBoard' : which === 'sky' ? 'kSky' : 'kCards';
  if (!el || SG[key] === text) return;
  el.textContent = text; SG[key] = text;
  if (which === 'board') SG.writes += 1;
}
function sgPaint() {
  const s = sgState();
  const B = ':root[data-skin="glass"] [data-boardid]::before';
  // the light is its own layer (each board's ::before): an update rewrites only the light, never the panes
  const key = [s.night, sgMap(s).m.join(), Math.round(s.el * 100), Math.round(s.lit * 100), Math.round(s.low * 100), s.wx.kind].join('|');
  sgWxApply(s.wx);
  let board = SG.boardText;
  if (key !== SG.boardKey || !board) {
    board = `${B}{ background-image:${sgBoard(s, false)}; }\n`
      + `:root[data-skin="glass"] [data-boardid="practice"]::before{ background-image:${sgBoard(s, true)}; }\n`;
    SG.boardKey = key; SG.boardText = board;
  }
  sgWrite('board', board); sgWrite('sky', sgSky(s)); sgWrite('cards', sgCardLight(s));
  SG.state = s; SG.paints += 1;
}
export function sgLight(force) {
  clearTimeout(SG.timer); SG.timer = 0;
  if (!SG.on || !glassOn()) {
    sgWrite('board', ''); sgWrite('sky', ''); sgWrite('cards', ''); SG.state = null;
    sgWxApply(null); sgPilHide(); sgPilWatch(null);
    return;
  }
  if (!SG.board) {
    SG.board = document.createElement('style'); SG.board.id = 'sg-light';
    SG.sky = document.createElement('style'); SG.sky.id = 'sg-sky';
    SG.cards = document.createElement('style'); SG.cards.id = 'sg-cards';
    document.head.append(SG.board, SG.sky, SG.cards);
  }
  if (!SG.sun) { SG.sun = document.createElement('div'); SG.sun.id = 'sg-sun'; SG.sun.setAttribute('aria-hidden', 'true'); document.body.prepend(SG.sun); }
  const still = !!(SG.mq && SG.mq.matches);
  sgWxFetch(); sgWxHold();
  if (force || !SG.kBoard || (!document.hidden && !SG.hold && !still)) sgPaint();
  if (force || SGP.night !== dnNight()) sgPilPlace();
  if (still) return;
  SG.timer = setTimeout(() => sgLight(false), 60250 - (Date.now() % 60000));
}
function wire() {
  if (SG.wired) return;
  SG.wired = true;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { SG.hiddenAt = Date.now(); return; }
    if (!SG.on || !glassOn()) return;
    const still = !!(SG.mq && SG.mq.matches);
    if (still) { if (Date.now() - SG.hiddenAt > 60000) sgLight(true); return; }
    sgLight(false);
  });
  // the bloom and the cards' light follow the window's size (a quarter second after the last change)
  window.addEventListener('resize', () => {
    if (SG.rz || !SG.sky || !SG.on || !glassOn()) return;
    SG.rz = setTimeout(() => {
      SG.rz = 0;
      if (SG.on && glassOn() && SG.state && !SG.hold) { sgWrite('sky', sgSky(SG.state)); sgWrite('cards', sgCardLight(SG.state)); }
      if (SG.on && glassOn()) sgPilPlace();
    }, 250);
  });
  // reduced motion switched on or off while the page is open: one fresh picture, then the minute's update or none
  try { SG.mq.addEventListener('change', () => { if (SG.on && glassOn()) sgLight(true); }); } catch { /* Safari 13 */ }
  // Day and night as Repertoire Lab turns them (Auto at the hour, System with the device): repainted at once
  SG.obs = new MutationObserver(() => {
    const night = dnNight();
    if (SG.on && glassOn() && SG.state && SG.state.night !== night) sgLight(true);
  });
  SG.obs.observe(root(), { attributes: true, attributeFilter: ['data-theme'] });
  window.__sgLight = sgLight;
}

// App.jsx: on (Stained Glass is the theme), weather (settings.sgWeather: 'live' or a kind), hold (Learn or Practice is
// open), wxHold (a screen with a board is open: the weather stops where it is), where (the view and its tab: the pillars
// look again). Each change repaints once; nothing else runs while the theme is off.
export function glassLight({ on = false, weather = 'live', hold = false, wxHold = false, where = '' } = {}) {
  const pref = Object.prototype.hasOwnProperty.call(SG_WX_FIXED, weather) && weather !== 'partly' ? weather : 'live';
  const changed = on !== SG.on || pref !== SG.pref || hold !== SG.hold;
  const moved = where !== SG.where;
  SG.on = !!on; SG.pref = pref; SG.hold = !!hold; SG.wxHold = !!(wxHold || hold); SG.where = where;
  sgWxHold();
  if (SG.on) wire();
  if (changed || (SG.on && !moved)) sgLight(true);
  // another view (or tab of one): only the pillars look again, once it's drawn
  if (SG.on && moved) sgPilSoon();
}
