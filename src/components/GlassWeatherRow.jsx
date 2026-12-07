import React, { useEffect, useState } from 'react';
import { SG_WX_CHOICES, sgWxPref, sgWxHint } from '../lib/glassWeather';

// Settings > Themes > Weather, shown with Stained Glass only (Chess Arcade's #sg-wx-field): Live (the weather in Midtown
// Manhattan) or always Clear, Cloudy, Rain or Snow. One setting (settings.sgWeather) for Repertoire Lab and its Game
// Review, across your devices like the rest. Plain buttons, as the Piece style row: a tap, a click, or Tab and Space /
// Enter on a keyboard; the hint is read out after a pick (aria-live) and says when the sky was last checked (it's
// told when a check comes back: lib/glassLight.js's 'sg-weather' event).
export default function GlassWeatherRow({ s, onSet }) {
  const pref = sgWxPref(s);
  const [, setTick] = useState(0);
  useEffect(() => {
    const again = () => setTick((n) => n + 1);
    window.addEventListener('sg-weather', again);
    const t = setInterval(again, 60000);
    return () => { window.removeEventListener('sg-weather', again); clearInterval(t); };
  }, []);
  return (
    <>
      <div className="settings-row" style={{ marginTop: 18 }}>
        <span id="sg-weather-label"><strong>Weather</strong> — the sky behind the window</span>
      </div>
      <div
        className="speed-choices sg-weather-choices"
        role="group"
        aria-labelledby="sg-weather-label"
        aria-describedby="sg-weather-hint"
      >
        {SG_WX_CHOICES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`theme-card${pref === key ? ' active' : ''}`}
            aria-pressed={pref === key}
            data-val={key}
            onClick={() => onSet({ sgWeather: key })}
          >
            <strong>{label}</strong>
          </button>
        ))}
      </div>
      <p className="hint" id="sg-weather-hint" aria-live="polite">{sgWxHint(pref)}</p>
    </>
  );
}
