// Stained Glass's weather, the pure part (src/lib/glassWeather.js): Open-Meteo's WMO codes as Chess Arcade reads them
// (7f5f5de), the setting read safely, the answer kept 3 hours, and the hint under Settings > Themes > Weather.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SG_WX_URL, SG_WX_KEY, SG_WX_FIXED, SG_WX_CHOICES, sgWxKind, sgWxPref, sgWxCached, sgWxHint } from '../src/lib/glassWeather.js';

test('the weather URL: fixed Midtown coordinates, current conditions only, nothing of yours', () => {
  const u = new URL(SG_WX_URL);
  assert.equal(u.origin, 'https://api.open-meteo.com');
  assert.equal(u.searchParams.get('latitude'), '40.76');
  assert.equal(u.searchParams.get('longitude'), '-73.99');
  assert.equal(u.searchParams.get('current'), 'weather_code,cloud_cover');
  assert.deepEqual([...u.searchParams.keys()].sort(), ['current', 'latitude', 'longitude']);
  assert.equal(SG_WX_KEY, 'sgWeatherNow', 'the key the review copy reads too');
});

test('WMO codes to the five skies, as Chess Arcade reads them', () => {
  const k = (c, cl) => sgWxKind(c, cl).kind;
  assert.equal(k(0, 5), 'clear');
  assert.equal(k(1, 30), 'clear');
  assert.equal(k(1, 50), 'partly', 'cloud cover decides when the code says little');
  assert.equal(k(2, 40), 'partly');
  assert.equal(k(3, 100), 'cloudy');
  assert.equal(k(45, 20), 'cloudy', 'fog');
  assert.equal(k(0, 90), 'cloudy');
  for (const c of [51, 61, 67, 80, 82, 95, 99]) assert.equal(k(c, 100), 'rain', String(c));
  for (const c of [71, 75, 77, 85, 86]) assert.equal(k(c, 100), 'snow', String(c));
  assert.equal(k(3, null), 'cloudy', 'no cloud figure: the code alone');
  assert.equal(k(0, undefined), 'clear');
  assert.equal(SG_WX_FIXED.partly.cover, 0.5);
  assert.equal(SG_WX_FIXED.rain.cover, 1);
});

test('the setting: Live or a fixed sky, anything else is Live; Settings offers Chess Arcade\'s five', () => {
  assert.deepEqual(SG_WX_CHOICES.map(([k]) => k), ['live', 'clear', 'cloudy', 'rain', 'snow']);
  assert.deepEqual(SG_WX_CHOICES.map(([, l]) => l), ['Live', 'Clear', 'Cloudy', 'Rain', 'Snow']);
  assert.equal(sgWxPref({}), 'live');
  assert.equal(sgWxPref(null), 'live');
  assert.equal(sgWxPref({ sgWeather: 'snow' }), 'snow');
  assert.equal(sgWxPref({ sgWeather: 'partly' }), 'live', 'partly is the live sky only, never a pick');
  assert.equal(sgWxPref({ sgWeather: 'hail' }), 'live');
  assert.equal(sgWxPref({ sgWeather: 'toString' }), 'live', 'only its own keys');
});

test('the answer is kept 3 hours, and the hint says what and since when', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  try {
    const now = Date.UTC(2026, 11, 7, 18);
    assert.equal(sgWxCached(now), null);
    store.set(SG_WX_KEY, JSON.stringify({ code: 61, cloud: 100, t: now - 25 * 6e4 }));
    assert.equal(sgWxCached(now).code, 61);
    assert.equal(sgWxHint('live', sgWxCached(now), now), 'The weather in Midtown Manhattan, New York: rain (checked 25 minutes ago).');
    assert.equal(sgWxHint('live', { code: 0, cloud: 0, t: now }, now), 'The weather in Midtown Manhattan, New York: clear (checked just now).');
    assert.equal(sgWxHint('live', null, now), 'The weather in Midtown Manhattan, New York (clear until it is checked).');
    assert.equal(sgWxHint('snow', null, now), 'Always snow in this theme.');
    store.set(SG_WX_KEY, JSON.stringify({ code: 61, cloud: 100, t: now - 3 * 36e5 - 1 }));
    assert.equal(sgWxCached(now), null, 'older than 3 hours: not kept');
    store.set(SG_WX_KEY, '{not json');
    assert.equal(sgWxCached(now), null);
  } finally { delete globalThis.localStorage; }
});
