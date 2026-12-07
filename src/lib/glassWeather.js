// Stained Glass's weather (Chess Arcade 7f5f5de, 2026-12-06): the pure part, shared by the light (lib/glassLight.js,
// loaded only while the theme is on) and Settings > Themes > Weather (components/GlassWeatherRow.jsx), so the row can
// say what the sky is doing without loading the light.
//
// The real weather in Midtown Manhattan (Open-Meteo's current conditions at 40.76, -73.99: no key, no account, nothing
// of yours sent: fixed coordinates, no cookies, no referrer), at most every 30 minutes while the page is shown and the
// theme is on, the last answer kept on this device for 3 hours (localStorage sgWeatherNow, the key and form Chess
// Arcade's own copy of the review reads too); or the one picked in Settings (settings.sgWeather: 'clear', 'cloudy',
// 'rain', 'snow'; absent or 'live' is the real weather). One setting for Repertoire Lab and its Game Review.

export const SG_WX_URL = 'https://api.open-meteo.com/v1/forecast?latitude=40.76&longitude=-73.99&current=weather_code,cloud_cover';
export const SG_WX_KEY = 'sgWeatherNow';
// what each kind does to the sky: how much cloud covers it (the sun hidden from .8)
export const SG_WX_FIXED = {
  clear: { kind: 'clear', cover: 0 },
  partly: { kind: 'partly', cover: 0.5 },
  cloudy: { kind: 'cloudy', cover: 1 },
  rain: { kind: 'rain', cover: 1 },
  snow: { kind: 'snow', cover: 1 },
};
export const SG_WX_NAME = { clear: 'clear', partly: 'partly cloudy', cloudy: 'cloudy', rain: 'rain', snow: 'snow' };
// Settings' choices, in Chess Arcade's order and words
export const SG_WX_CHOICES = [['live', 'Live'], ['clear', 'Clear'], ['cloudy', 'Cloudy'], ['rain', 'Rain'], ['snow', 'Snow']];

// WMO weather codes (Open-Meteo): 0-1 clear, 2 partly cloudy, 3 overcast, 45/48 fog, 51-67 drizzle and rain, 71-77
// snow, 80-82 showers, 85-86 snow showers, 95-99 thunderstorms (shown as rain: no flashes)
export function sgWxKind(code, cloud) {
  const c = +code;
  const cl = cloud == null || Number.isNaN(+cloud) ? (c >= 3 ? 100 : c * 30) : +cloud;
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return SG_WX_FIXED.snow;
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95) return SG_WX_FIXED.rain;
  if (c === 45 || c === 48 || c === 3 || cl >= 85) return SG_WX_FIXED.cloudy;
  if (c === 2 || cl >= 45) return SG_WX_FIXED.partly;
  return SG_WX_FIXED.clear;
}

// The setting, read safely: 'live' or one of the fixed kinds.
export function sgWxPref(settings) {
  const v = settings?.sgWeather;
  return Object.prototype.hasOwnProperty.call(SG_WX_FIXED, v) && v !== 'partly' ? v : 'live';
}

// The last answer kept on this device, if it's under 3 hours old: { code, cloud, t }.
export function sgWxCached(now = Date.now()) {
  try {
    const d = JSON.parse(localStorage.getItem(SG_WX_KEY) || 'null');
    if (d && typeof d.t === 'number' && now - d.t < 3 * 36e5 && d.code != null) return d;
  } catch { /* no storage, or not ours */ }
  return null;
}

// The hint under the Weather row: what the sky is doing, and since when.
export function sgWxHint(pref, cached = sgWxCached(), now = Date.now()) {
  if (pref !== 'live') return `Always ${SG_WX_NAME[pref]} in this theme.`;
  if (!cached) return 'The weather in Midtown Manhattan, New York (clear until it is checked).';
  const mins = Math.max(0, Math.round((now - cached.t) / 6e4));
  return `The weather in Midtown Manhattan, New York: ${SG_WX_NAME[sgWxKind(cached.code, cached.cloud).kind]} (checked ${mins < 2 ? 'just now' : `${mins} minutes ago`}).`;
}
