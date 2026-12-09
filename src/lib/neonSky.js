// Grand Theft's backdrop (Chess Arcade's, 2026-12-07): the user's three pictures of the bayfront (morning, twilight,
// night) and the sky that lives over them: clouds drifting, the water rippling, the palms swaying, the car's brake
// lights, the far skyline's beacons, a boat and a helicopter passing now and then. The pictures, layers and
// animations are Chess Arcade's own (lib/neonSky.css and the files in public/themes/neon/gt, brought over by
// ~/rltheme-work/tools/neon-port.py); this file is Chess Arcade's nnTime / nnSky / nnPass, wired to this app.
//
// Loaded only once the theme is picked (App.jsx), so no other theme carries it. Composited motion only (transform and
// opacity), no frame loop, nothing per move; it runs on every screen, as in Chess Arcade since 2026-12-07 (the user:
// "just allow it through all parts of the app"); with reduced motion it all holds still (the CSS).
//
// Which picture: Light (Day) is always the morning, Twilight always the twilight, Dark (Night) always the night (the
// CSS keys that on data-theme); Auto and System follow the real clock at the sun's hours in New York: twilight from 35
// min before sunrise to half an hour after it, morning through the day, twilight again from an hour and a quarter
// before sunset to 45 min after it, night after that. One attribute on <html> (data-nn-time), written only when the
// time of day changes: a timer to the next change (at most half an hour, so a sleep or a clock change is caught), and
// a look when the page is shown again.
import './neonSky.css';
import { NN_SKY_HTML } from './neonSkyHtml.gen.js';

const root = () => document.documentElement;
const S = { on: false, pin: '', timer: 0, el: null, vis: false };

function nnNow() { return typeof window.__nnClockFn === 'function' ? window.__nnClockFn() : new Date(); } // a kit's frozen clock, else now

// the hours each time of day begins (local hours): twilight, morning, twilight, night; the sun's hours as Stained
// Glass works them out (latitude 40.76, and summer time)
function nnBounds(d) {
  const y0 = new Date(d.getFullYear(), 0, 1), n = Math.floor((d - y0) / 864e5) + 1;
  const dec = -23.44 * Math.cos(2 * Math.PI * (n + 10) / 365) * Math.PI / 180, lat = 40.76 * Math.PI / 180;
  const half = Math.acos(Math.max(-1, Math.min(1, -Math.tan(lat) * Math.tan(dec)))) * 12 / Math.PI;
  const jan = y0.getTimezoneOffset(), jul = new Date(d.getFullYear(), 6, 1).getTimezoneOffset();
  const noon = 12 + (d.getTimezoneOffset() < Math.max(jan, jul) ? 1 : 0);
  return [noon - half - 0.6, noon - half + 0.5, noon + half - 1.25, noon + half + 0.75];
}

export function nnSlot(d, pin = '') {
  if (pin) return pin;
  const h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600, b = nnBounds(d);
  return h < b[0] ? 'night' : h < b[1] ? 'twilight' : h < b[2] ? 'morning' : h < b[3] ? 'twilight' : 'night';
}

function nnTime() {
  clearTimeout(S.timer); S.timer = 0;
  if (!S.on) return;
  const d = nnNow(), slot = nnSlot(d, S.pin);
  if (root().getAttribute('data-nn-time') !== slot) root().setAttribute('data-nn-time', slot);
  if (S.pin) return; // a pinned picture never changes on its own
  const h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600, b = nnBounds(d);
  const next = b.find((x) => x > h), wait = ((next === undefined ? b[0] + 24 : next) - h) * 36e5 + 5000;
  S.timer = setTimeout(nnTime, Math.min(wait, 30 * 60000));
}

// The helicopter and the boat come by on their own clocks (the user: the helicopter once every 10 minutes, the clouds
// always moving, "those animations should not be interlocked"): a pass shows its carrier (data-heli / data-boat on
// #nn-sky) and its animations run once; between passes nothing of it runs (display:none). A pass that falls due in a
// hidden tab, with reduced motion or with another theme waits 20 s and tries again. One timer each, no frame loop.
const NN_PASS = { heli: { first: 60, every: 600, anim: 'nn-hw', t: 0, at: 0 }, boat: { first: 25, every: 230, anim: 'nn-bs', t: 0, at: 0 } };
function nnPass(k, delay) {
  clearTimeout(NN_PASS[k].t);
  if (!S.on) return;
  NN_PASS[k].t = setTimeout(() => {
    const el = S.el; if (!el || !el.isConnected || !S.on) return;
    let calm = false; try { calm = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { /* no matchMedia */ }
    if (root().getAttribute('data-skin') !== 'neon' || document.hidden || calm) { nnPass(k, 20000); return; }
    NN_PASS[k].at = Date.now(); el.setAttribute(`data-${k}`, '');
  }, delay);
}

function nnSky() {
  if (S.el || !document.body) return;
  const el = document.createElement('div'); el.id = 'nn-sky'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = NN_SKY_HTML;
  document.body.prepend(el); S.el = el;
  // a pass is over when its carrier's own animation ends, or is cut short (the sky put away under a full-window
  // screen, or another theme worn): the next one is timed from this one's start either way
  const over = (e) => {
    for (const k of Object.keys(NN_PASS)) {
      if (e.animationName === NN_PASS[k].anim && el.hasAttribute(`data-${k}`)) {
        el.removeAttribute(`data-${k}`);
        nnPass(k, Math.max(10000, NN_PASS[k].every * 1000 - (Date.now() - NN_PASS[k].at)));
      }
    }
  };
  el.addEventListener('animationend', over);
  el.addEventListener('animationcancel', over);
}

function onVisible() { if (!document.hidden && S.on) nnTime(); }

// on: the theme is worn; theme: the Appearance setting ('light' | 'dark' | 'auto' | 'system'); twilight: Grand
// Theft's Twilight (Settings > Appearance, with Light's colors).
export function neonSky({ on, theme, twilight }) {
  const pin = twilight ? 'twilight' : theme === 'light' ? 'morning' : '';
  const was = S.on;
  S.on = !!on; S.pin = pin;
  if (!S.on) {
    clearTimeout(S.timer); S.timer = 0;
    for (const k of Object.keys(NN_PASS)) clearTimeout(NN_PASS[k].t);
    if (S.el) { S.el.removeAttribute('data-heli'); S.el.removeAttribute('data-boat'); }
    root().removeAttribute('data-nn-time');
    return;
  }
  nnSky();
  nnTime();
  if (!S.vis) { document.addEventListener('visibilitychange', onVisible); S.vis = true; }
  if (!was) for (const k of Object.keys(NN_PASS)) nnPass(k, NN_PASS[k].first * 1000);
}
