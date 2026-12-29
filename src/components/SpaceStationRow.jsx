import React, { useEffect, useState } from 'react';
import { OS_CHOICES, OS_LIVE, osPref, osShown } from '../lib/spaceStation';
import { backgroundFor } from '../lib/theme';

// Settings > Themes > Space station, shown with Outer Space only (Chess Arcade's #os-field): Live (the station's real place
// at this minute over NASA's latest pictures of Earth), Still (the same sky held still) or Off (the theme's plain stars).
// Under it, where the station is right now, asked of the sky itself (lib/spaceSky.js osLine) while this row is open, and
// NASA's own camera on YouTube. Plain buttons, as the Weather row: a tap, a click, or Tab and Space / Enter.
export default function SpaceStationRow({ s, onSet }) {
  const pref = osPref(s);
  const shown = osShown(s);
  const [line, setLine] = useState('');
  useEffect(() => {
    if (!shown || pref !== 'live') { setLine(''); return undefined; }
    let on = true;
    const say = () => {
      import('../lib/spaceSky.js').then((m) => { if (on) setLine(m.osLine()); }).catch(() => { /* offline before it was ever loaded */ });
    };
    say();
    window.addEventListener('os-station', say);
    const t = setInterval(say, 20000);
    return () => { on = false; window.removeEventListener('os-station', say); clearInterval(t); };
  }, [shown, pref]);
  const hint = backgroundFor(s) ? 'Your own background picture lies over it. Remove that picture (Appearance) to see the station.'
    : s?.skinWallpaper === false ? 'Theme wallpaper is off, so the page stays plain.'
      : pref === 'off' ? 'The theme’s plain stars.'
        : pref === 'still' ? 'The same sky, held still.'
          : line;
  return (
    <>
      <div className="settings-row" style={{ marginTop: 18 }}>
        <span id="os-station-label"><strong>Space station</strong> — the sky behind the page</span>
      </div>
      <div
        className="speed-choices os-station-choices"
        role="group"
        aria-labelledby="os-station-label"
        aria-describedby="os-station-hint"
      >
        {OS_CHOICES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`theme-card${pref === key ? ' active' : ''}`}
            aria-pressed={pref === key}
            data-val={key}
            onClick={() => onSet({ osView: key })}
          >
            <strong>{label}</strong>
          </button>
        ))}
      </div>
      <p className="hint os-station-hint" id="os-station-hint">{hint}</p>
      <p className="hint"><a className="setup-link" href={OS_LIVE} target="_blank" rel="noreferrer">Watch NASA’s live camera (on YouTube)</a></p>
    </>
  );
}
