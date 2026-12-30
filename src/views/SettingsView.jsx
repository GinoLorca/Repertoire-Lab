import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import SoundsSection from './SoundsView';
import AccountSection from './AccountSection';
import DataSection from './DataSection';
import LarryDuetSection from './LarryDuetSection';
import { useDuet } from '../components/DuetProvider';
import {
  resolveTheme, themeForHour, backgroundFor, boardPieces, squareOutlinesOn, applySquareOutlines,
} from '../lib/theme';
import { SKINS, SKIN_CHOICES, CUSTOM_SKIN, skinId } from '../lib/skins';
import { processBackground } from '../lib/background';
import { piecesFor, DEFAULT_PIECE_LIGHT, DEFAULT_PIECE_DARK } from '../lib/pieces';
import {
  PIECE_STYLE_ORDER, PIECE_STYLE_LABELS, PIECE_STYLE_HINTS, PIECE_TOKEN_NAMES, pieceStyleOf, themePieceStyle,
  withPieceStyle,
} from '../lib/pieceStyles';
import { DEFAULT_SQUARE_LIGHT, DEFAULT_SQUARE_DARK } from '../components/Board';
import {
  PROFILES, PROFILE_ORDER, SEQUENCE, STRATEGIC, REVIEW_PENS, profileOf,
} from '../lib/arrowProfiles';
import {
  PENS, SHORTCUTS, shortcutKey, formatShortcutKey, isPenShortcut, modifierToken, MODIFIER_ORDER,
  eventKey, keyToken,
} from '../lib/shortcuts';
import { REPERTOIRE_SOURCES } from '../lib/repertoire';
import GlassWeatherRow from '../components/GlassWeatherRow';
import SpaceStationRow from '../components/SpaceStationRow';

// Themes that have both a picture and a pattern underneath it. Bauhaus and
// Game Boy's picture is the whole wallpaper, so there's nothing to switch to.
const SKINS_WITH_PATTERN = new Set(['drivethru', 'rose']);

function Toggle({ label, hint, on, onChange }) {
  return (
    <label className={`setting-toggle${on ? ' on' : ''}`}>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span className="setting-text">
        <strong>{label}</strong>
        {hint && <span className="muted-note">{hint}</span>}
      </span>
      <span className="switch" aria-hidden="true"><span className="knob" /></span>
    </label>
  );
}

// One group of settings, shown when its tab is the selected one. These used to
// stack as collapsible folds, but with eight groups the page became a long
// scroll where nothing was more than a few lines tall — a tab strip puts every
// group one click away instead of one hunt away.
function Section({ id, tab, title, hint, children }) {
  if (tab !== id) return null;
  return (
    <div className="settings-section open">
      <div className="settings-head static">
        <span className="settings-head-text">
          <h2>{title}</h2>
          {hint && <span className="muted-note">{hint}</span>}
        </span>
      </div>
      <div className="settings-body">{children}</div>
    </div>
  );
}

const TABS = [
  ['account', 'Account'],
  ['appearance', 'Appearance'],
  ['themes', 'Themes'],
  ['board', 'The board'],
  ['trainer', 'Move trainer'],
  ['analysis', 'Analysis board'],
  ['keyboard', 'Keyboard'],
  ['explorer', 'Explorer'],
  ['sounds', 'Sounds'],
  ['larry-duet', 'Larry-Duet'],
  ['data', 'Backup & files'],
];

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h) => `${String(h).padStart(2, '0')}:00`;

// The rebindable analysis-board shortcuts, click-to-capture. Binding a key
// already used elsewhere swaps the two rather than leaving one unreachable.
function ShortcutEditor({ settings, set }) {
  const [listening, setListening] = useState(null); // a shortcut id, while waiting for a keypress

  useEffect(() => {
    if (!listening) return undefined;
    // Pen shortcuts can also bind to a pure modifier chord — Option alone, or
    // Option+Control together, no letter — since those sit right under the
    // fingers already on the mouse/trackpad hand. Captured by holding
    // whichever modifiers you want and releasing them all: the widest combo
    // reached during the hold becomes the binding. A plain letter still
    // finalizes immediately on its own keydown, same as any other shortcut.
    const comboCapable = isPenShortcut(listening);
    const heldMods = new Set();
    const maxCombo = new Set();

    const finalize = (key) => {
      const current = { ...(settings.shortcuts ?? {}) };
      const holder = SHORTCUTS.find((s) => s.id !== listening && shortcutKey(settings, s.id) === key);
      if (holder) current[holder.id] = shortcutKey(settings, listening);
      current[listening] = key;
      set({ shortcuts: current });
      setListening(null);
    };

    const onKeyDown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') { setListening(null); return; }
      const mod = modifierToken(e.key);
      if (mod && comboCapable) { heldMods.add(mod); maxCombo.add(mod); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return; // wait for the plain key (or a release, for a combo)
      // Via eventKey so a numpad digit binds as its printed digit rather than
      // as whatever Num Lock makes it report — without it, pressing numpad 1
      // here arrives as 'End' and gets rejected below as unbindable.
      const token = keyToken(e);
      if (token.startsWith('shift+')) { finalize(token); return; } // Shift+digit
      if (eventKey(e).length !== 1) return; // named keys (Tab, F5, …) aren't bindable
      finalize(token);
    };

    const onKeyUp = (e) => {
      if (!comboCapable) return;
      const mod = modifierToken(e.key);
      if (!mod) return;
      heldMods.delete(mod);
      if (heldMods.size === 0 && maxCombo.size > 0) {
        finalize(MODIFIER_ORDER.filter((m) => maxCombo.has(m)).join('+'));
      }
    };

    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('keyup', onKeyUp, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('keyup', onKeyUp, { capture: true });
    };
  }, [listening, settings, set]);

  const customized = Object.keys(settings.shortcuts ?? {}).length > 0;
  const defaultPenId = settings.defaultPen ?? 'green';

  return (
    <>
      <div className="settings-row">
        <span>Default pen colour — what a drag draws in when no pen key is held</span>
      </div>
      <span className="pens">
        {PENS.map((p) => (
          <button
            key={p.id}
            className={`pen${defaultPenId === p.id ? ' active' : ''}`}
            style={{ background: p.value }}
            title={p.name}
            onClick={() => set({ defaultPen: p.id })}
          />
        ))}
      </span>
      <div className="shortcut-grid" style={{ marginTop: 14 }}>
        <React.Fragment><kbd>← →</kbd><span>Step back and forward through the moves</span></React.Fragment>
        <React.Fragment>
          <kbd>↑ ↓</kbd>
          <span>
            {settings.clickerMode ? 'Analysis: step back / forward' : 'Analysis: start / end'}
            {' · Practice: previous / next line'}
          </span>
        </React.Fragment>
        <React.Fragment><kbd>PgUp PgDn</kbd><span>Analysis: step back / forward</span></React.Fragment>
        {SHORTCUTS.map((s) => (
          <React.Fragment key={s.id}>
            <button
              className={`kbd-edit${listening === s.id ? ' listening' : ''}`}
              onClick={() => setListening(s.id)}
              title={isPenShortcut(s.id)
                ? 'Click, then press a key — or hold Option and/or Control alone, no letter, and release'
                : 'Click, then press a key'}
            >
              {listening === s.id ? '…' : (formatShortcutKey(shortcutKey(settings, s.id)) || '—')}
            </button>
            <span>{s.label}</span>
          </React.Fragment>
        ))}
        <React.Fragment><kbd>H</kbd><span>Practice: hint</span></React.Fragment>
        <React.Fragment><kbd>?</kbd><span>The shortcut list, on the analysis board</span></React.Fragment>
      </div>
      <p className="hint">
        Click a key above, then press its replacement — <kbd>Esc</kbd> cancels. Taking a key that's
        already in use swaps the two. The four pen rows can also take Option and/or Control alone
        (no letter) — hold whichever you want, then let go.
      </p>
      {customized && (
        <button className="small ghost" onClick={() => set({ shortcuts: {} })}>
          Reset all to defaults
        </button>
      )}
    </>
  );
}

// A colour with its hex shown, so a value can be read and typed as well as picked.
function Swatch({ label, value, onChange }) {
  return (
    <label className="colour-field">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      <span className="cf-text">
        <strong>{label}</strong>
        <span className="muted-note">{value}</span>
      </span>
    </label>
  );
}

// Four squares and two pieces — enough to judge a scheme without leaving the page.
// `look` is that theme's pieces (lib/theme boardPieces): its set, kept pick
// included, in its own colors. The theme's piece colors go on the preview
// itself, so a card shows its own theme's, not the page's (`initial` where a
// theme gives none: each set's own colors), and `data-pv` names the theme for
// its drawing filter (styles.css, the @pieces block). The pieces come from
// piecesFor, built once per look rather than on every render.
function BoardPreview({ squareLight, squareDark, look, skin }) {
  const pieces = piecesFor(look);
  const inks = {};
  for (const name of PIECE_TOKEN_NAMES) inks[name] = look.tokens?.[name] ?? 'initial';
  const cell = (sq, code, key) => (
    <div key={key} className="bpv-sq" style={{ background: sq }}>
      {code ? pieces[code]({ squareWidth: 44 }) : null}
    </div>
  );
  return (
    <div className="board-preview" data-pv={skin} style={inks}>
      {cell(squareLight, 'bN', 0)}
      {cell(squareDark, 'bQ', 1)}
      {cell(squareDark, 'wK', 2)}
      {cell(squareLight, 'wP', 3)}
    </div>
  );
}

// A theme card: the palette's own chrome behind a four-square corner of its
// board, so each one is judged on what it actually looks like rather than on
// its name. Painted from the skin's tokens directly instead of from the live
// page, which is the only way to show five themes at once. `look` is the
// theme's pieces, as its boards would draw them.
function SkinCard({ skin, mode, active, onPick, look }) {
  const p = skin[mode] ?? skin.dark;
  return (
    <button
      className={`skin-card${active ? ' active' : ''}`}
      style={{ background: p['--panel'], borderColor: active ? p['--accent'] : p['--border'] }}
      onClick={onPick}
    >
      <BoardPreview
        squareLight={p.boardLight}
        squareDark={p.boardDark}
        look={look}
        skin={skin.id}
      />
      <span className="skin-name" style={{ color: p['--text'] }}>{skin.name}</span>
      <span className="skin-blurb" style={{ color: p['--muted'] }}>{skin.blurb}</span>
      <span className="skin-chips" aria-hidden="true">
        {['--bg', '--card', '--accent', '--green', '--red'].map((t) => (
          <span key={t} className="skin-chip" style={{ background: p[t] }} />
        ))}
      </span>
    </button>
  );
}

// Chess Arcade's piece sets, one button each, kept for the theme that's on
// (settings.pieceStyleBySkin, lib/pieceStyles). Picking the theme's own set
// removes its entry, so the theme decides again (and a later change to its
// set reaches you). The names and descriptions are Chess Arcade's own. Plain
// buttons: a tap, a click, or Tab and Space / Enter on a keyboard. The hint is
// read out after a pick (aria-live), and the theme's card above redraws with
// the set at once.
function PieceStyleRow({ s, onSet, skin, skinName }) {
  const pick = pieceStyleOf(s, skin);
  const own = themePieceStyle(skin);
  const ownLine = pick === own
    ? `${PIECE_STYLE_LABELS[own]} is ${skinName}’s own set.`
    : `${skinName}’s own set: ${PIECE_STYLE_LABELS[own]}.`;
  return (
    <>
      <div className="settings-row" style={{ marginTop: 18 }}>
        <span id="piece-style-label"><strong>Piece style</strong> — on every board, kept for each theme</span>
      </div>
      <div
        className="speed-choices piece-style-choices"
        role="group"
        aria-labelledby="piece-style-label"
        aria-describedby="piece-style-hint"
      >
        {PIECE_STYLE_ORDER.map((key) => (
          <button
            key={key}
            type="button"
            className={`theme-card${pick === key ? ' active' : ''}`}
            aria-pressed={pick === key}
            data-val={key}
            onClick={() => onSet({ pieceStyleBySkin: withPieceStyle(s, skin, key) })}
          >
            <strong>{PIECE_STYLE_LABELS[key]}</strong>
          </button>
        ))}
      </div>
      <p className="hint" id="piece-style-hint" aria-live="polite">{PIECE_STYLE_HINTS[pick]} {ownLine}</p>
    </>
  );
}

const BOARD_PRESETS = [
  { name: 'Default', light: DEFAULT_SQUARE_LIGHT, dark: DEFAULT_SQUARE_DARK, pw: '#ffffff', pb: '#000000' },
  { name: 'Green', light: '#eeeed2', dark: '#769656', pw: '#ffffff', pb: '#000000' },
  { name: 'Walnut', light: '#f0d9b5', dark: '#b58863', pw: '#fffdf6', pb: '#2b2118' },
  { name: 'Slate', light: '#dfe3ea', dark: '#8397ab', pw: '#ffffff', pb: '#1b2430' },
  { name: 'Ink', light: '#c9c9c9', dark: '#3f3f46', pw: '#f4f4f5', pb: '#09090b' },
];

const MOVE_SECONDS = [
  [5, '5 seconds', 'Blitz recall — for lines you already know cold'],
  [10, '10 seconds', 'Enough to see the position, not to work it out'],
  [15, '15 seconds', 'Room to think, still a clock'],
  [30, '30 seconds', 'Gentle — a nudge rather than a test of speed'],
];

const SPEEDS = [
  ['fast', 'Fast', 'The reply comes straight back — best when you know the line'],
  ['medium', 'Medium', 'A beat between moves, enough to say what just happened'],
  ['slow', 'Slow', 'Time to talk a move through with a student before the reply'],
];

export default function SettingsView({ tab: routeTab, onTabChange }) {
  const { state, dispatch } = useStore();
  const s = state.settings;
  const set = (settings) => dispatch({ type: 'setSettings', settings });
  const active = resolveTheme(s);
  const twilightOn = s.skin === 'neon' && s.theme === 'light' && s.nnTwilight === true; // Grand Theft's Twilight
  const currentSkin = skinId(s);
  const skinName = currentSkin === 'custom' ? CUSTOM_SKIN.name : SKINS[currentSkin].name;
  // The picture belongs to the theme that's on, so a theme change is a
  // wallpaper change — see backgroundFor in lib/theme.
  const bgImage = backgroundFor(s);
  const setBackground = (url) => set({
    backgrounds: { ...(s.backgrounds ?? {}), [currentSkin]: url },
    // The single pre-per-theme picture was Custom's; once Custom has a real
    // entry the old key is dead weight, and it's the largest thing in here.
    ...(currentSkin === 'custom' ? { background: null } : {}),
  });
  // The outlines switch, painted as it's pressed (lib/theme.js paints it with
  // the rest of the look too, whenever that's painted).
  const outlines = squareOutlinesOn(s);
  useEffect(() => { applySquareOutlines({ squareOutlines: outlines }); }, [outlines]);
  const speed = s.trainerSpeed ?? 'fast';
  const arrowProfile = profileOf(s);
  const bgFileRef = useRef(null);
  const [bgError, setBgError] = useState(null);
  // Same deal as Analysis's mode: the URL seeds it, changes are reported back,
  // and back/forward is followed. /settings/themes opens on Themes.
  const [tab, setTab] = useState(routeTab ?? 'appearance');
  // Larry-Duet is a coach's alone: a student's app has no tab for it.
  const duetCoach = Boolean(useDuet()?.coach);
  useEffect(() => { onTabChange?.(tab === 'appearance' ? null : tab); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const wanted = routeTab ?? 'appearance';
    if (wanted !== tab) setTab(wanted);
  }, [routeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="page">
      <div className="page-head"><h1>Settings</h1></div>

      <div className="settings-tabs" role="tablist">
        {TABS.filter(([id]) => id !== 'larry-duet' || duetCoach).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`settings-tab${tab === id ? ' active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <Section
        id="account"
        tab={tab}
        title="Account"
        hint="Sync across your devices, and your account name"
      >
        <AccountSection />
      </Section>

      <Section
        id={duetCoach ? 'larry-duet' : '(coach only)'}
        tab={tab}
        title="Larry-Duet"
        hint="Your Mac’s full analysis of every game you add"
      >
        <LarryDuetSection />
      </Section>

      <Section
        id="data"
        tab={tab}
        title="Backup & files"
        hint="Export, restore, and start over"
      >
        <DataSection />
      </Section>

      <Section id="appearance" tab={tab} title="Appearance" hint="Theme and background">
        <div className="theme-choices palette-choices">
          {[
            ['dark', 'Dark', 'Always the dark palette'],
            ['light', 'Light', 'Always the light palette'],
            // Grand Theft's Twilight (Chess Arcade's, 2026-12-07): Light's colors with the bayfront at sunset all day.
            // Kept as theme 'light' plus nnTwilight, so an older copy of the app reads it as Light.
            ...(s.skin === 'neon' ? [['twilight', 'Twilight', 'The bayfront at sunset, all day']] : []),
            ['auto', 'Auto', 'Follows the time of day'],
            ['system', 'System', 'Follows this device'],
          ].map(([value, label, hint]) => (
            <button
              key={value}
              className={`theme-card${(value === 'twilight' ? twilightOn : value === 'light' ? s.theme === 'light' && !twilightOn : s.theme === value) ? ' active' : ''}`}
              onClick={() => set(value === 'twilight' ? { theme: 'light', nnTwilight: true } : { theme: value, nnTwilight: false })}
            >
              <span className={`theme-swatch ${value}`} aria-hidden="true" />
              <strong>{label}</strong>
              <span className="muted-note">{hint}</span>
            </button>
          ))}
        </div>
        {s.theme === 'auto' ? (
          <div className="settings-row auto-hours">
            <span>Light from</span>
            <select value={s.lightFrom} onChange={(e) => set({ lightFrom: Number(e.target.value) })}>
              {HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </select>
            <span>dark from</span>
            <select value={s.darkFrom} onChange={(e) => set({ darkFrom: Number(e.target.value) })}>
              {HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </select>
            <span className="muted-note">
              Right now that's <strong>{themeForHour(new Date().getHours(), s.lightFrom, s.darkFrom)}</strong>.
              Switch to Dark or Light above to stop it changing on its own.
            </span>
          </div>
        ) : (
          <p className="hint">
            {s.theme === 'system' ? (
              <>This device is set to <strong>{active}</strong> now. When that changes, the app changes with it.</>
            ) : (
              twilightOn
                ? <>Showing the bayfront at sunset all day, with the <strong>light</strong> palette. Choose Auto to let it follow the clock, or System to let it follow this device.</>
                : <>Showing the <strong>{active}</strong> palette. Choose Auto to let it follow the clock, or System to let it follow this device.</>
            )}
          </p>
        )}

        <Toggle
          label="Black outlines on the squares"
          hint={currentSkin === 'bauhaus'
            ? 'Bauhaus always has them, as part of its design. Turn this on to have them on every other theme too.'
            : 'A thin black line around every square, on every theme’s full-size boards and in Game Review. Bauhaus always has them.'}
          on={outlines}
          onChange={(v) => set({ squareOutlines: v })}
        />

        <div className="settings-row" style={{ marginTop: 18 }}>
          <span><strong>Background picture for {skinName}</strong></span>
        </div>
        {bgImage && (
          <div className="bg-preview" style={{ backgroundImage: `url("${bgImage}")` }} />
        )}
        {bgError && <p className="hint" style={{ color: 'var(--red)' }}>{bgError}</p>}
        <p className="hint">
          Your own image behind the app, kept <strong>per theme</strong> — this one belongs to{' '}
          <strong>{skinName}</strong>, and each theme shows its own (or the wallpaper it came with,
          if you haven't given it one). It's stored on this device and travels in a Backup, so keep
          an eye on the file size — it's shrunk to 2560px and re-encoded, but a picture is still far
          bigger than the rest of your settings put together.
        </p>
        {bgImage && (
          <>
            <div className="bg-veil-row">
              <span className="muted-note" title="How much of the theme colour is laid over the picture">
                Veil
              </span>
              <input
                type="range"
                min="0"
                max="95"
                value={s.backgroundVeil ?? 70}
                onChange={(e) => set({ backgroundVeil: Number(e.target.value) })}
              />
              <span className="val">{s.backgroundVeil ?? 70}%</span>
            </div>
            <div className="bg-veil-row">
              <span className="muted-note" title="How solid the cards and panels are over the picture">
                Panels
              </span>
              <input
                type="range"
                min="40"
                max="100"
                value={s.surfaceOpacity ?? 100}
                onChange={(e) => set({ surfaceOpacity: Number(e.target.value) })}
              />
              <span className="val">{s.surfaceOpacity ?? 100}%</span>
            </div>
            <div className="bg-veil-row">
              <span className="muted-note" title="How solid the chess board is over the picture">
                Board
              </span>
              <input
                type="range"
                min="30"
                max="100"
                value={s.boardOpacity ?? 100}
                onChange={(e) => set({ boardOpacity: Number(e.target.value) })}
              />
              <span className="val">{s.boardOpacity ?? 100}%</span>
            </div>
            <p className="hint">
              <strong>Veil</strong> dims the picture itself. <strong>Panels</strong> and{' '}
              <strong>Board</strong> let it show through what sits on top — panels are frosted so
              their text stays readable, and the board has its own control because how far you can
              push it depends entirely on the picture behind it.
            </p>
          </>
        )}
        <div className="settings-row">
          <button className="small" onClick={() => bgFileRef.current?.click()}>
            {bgImage ? 'Replace picture' : 'Choose a picture'}
          </button>
          {bgImage && (
            <button
              className="small ghost danger"
              onClick={() => { setBgError(null); setBackground(null); }}
            >
              Remove
            </button>
          )}
          <input
            ref={bgFileRef}
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setBgError(null);
              try {
                setBackground(await processBackground(file));
              } catch (err) {
                setBgError(err.message);
              }
            }}
          />
        </div>
      </Section>

      <Section
        id="themes"
        tab={tab}
        title="Themes"
        hint="The whole app’s palette — chrome, board and pieces together"
      >
        <p className="hint">
          The themes from <strong>Chess Arcade</strong>, brought across whole. Each one has a light
          and a dark face, so Dark / Light / Auto in Appearance still does its job — it just does it
          in the theme you pick here. Showing the <strong>{active}</strong> face below.
        </p>
        <div className="skin-grid">
          {SKIN_CHOICES.map((id) => (
            <SkinCard
              key={id}
              skin={SKINS[id]}
              mode={active}
              active={currentSkin === id}
              onPick={() => set({ skin: id })}
              look={boardPieces({ ...s, skin: id }, active)}
            />
          ))}
          {/* Custom is the app's own palette — the one that was here before
              any of these existed. It paints nothing, which is exactly why
              an existing setup lands on it and looks untouched. */}
          <button
            className={`skin-card${currentSkin === 'custom' ? ' active' : ''}`}
            onClick={() => set({ skin: 'custom' })}
          >
            <BoardPreview
              squareLight={s.squareLight ?? DEFAULT_SQUARE_LIGHT}
              squareDark={s.squareDark ?? DEFAULT_SQUARE_DARK}
              look={boardPieces({ ...s, skin: 'custom' }, active)}
              skin="custom"
            />
            <span className="skin-name">{CUSTOM_SKIN.name}</span>
            <span className="skin-blurb">{CUSTOM_SKIN.blurb}</span>
            <span className="skin-chips" aria-hidden="true">
              {['--bg', '--card', '--accent', '--green', '--red'].map((t) => (
                <span
                  key={t}
                  className="skin-chip"
                  style={{ background: (CUSTOM_SKIN[active] ?? CUSTOM_SKIN.dark)[t] }}
                />
              ))}
            </span>
          </button>
        </div>
        {currentSkin !== 'custom' && (
          <Toggle
            label="Theme wallpaper"
            hint={'The page background that came with the theme: its own artwork, or its pattern '
              + 'underneath. Your own background picture, if you set one, wins over it either way.'}
            on={s.skinWallpaper !== false}
            onChange={(v) => set({ skinWallpaper: v })}
          />
        )}
        {currentSkin !== 'custom' && s.skinWallpaper !== false && SKINS_WITH_PATTERN.has(currentSkin) && (
          <Toggle
            label="Theme artwork"
            hint={`The picture made for ${SKINS[currentSkin].name}. Off shows the theme\u2019s pattern instead.`}
            on={!s.skinArtOff?.[currentSkin]}
            onChange={(v) => set({ skinArtOff: { ...(s.skinArtOff ?? {}), [currentSkin]: !v } })}
          />
        )}
        {currentSkin === 'glass' && <GlassWeatherRow s={s} onSet={set} />}
        {currentSkin === 'outerspace' && <SpaceStationRow s={s} onSet={set} />}
        <PieceStyleRow s={s} onSet={set} skin={currentSkin} skinName={skinName} />
        <p className="hint">
          {currentSkin === 'custom'
            ? 'Custom is on — the colours in The board are the ones in use, and your background picture sits behind them.'
            : `${SKINS[currentSkin].name} brings its own board and pieces, so the colours in The board are set aside while it's on. Switch back to Custom to use them again.`}
        </p>
      </Section>

      <Section id="board" tab={tab} title="The board" hint="Everywhere a board appears">
        <div className="settings-row"><span><strong>Colours</strong></span></div>
        {currentSkin !== 'custom' && (
          <p className="hint">
            <strong>{SKINS[currentSkin].name}</strong> is painting the board at the moment, so these
            are on hold — they're kept, not lost, and come back the moment you choose Custom in
            Themes.
          </p>
        )}
        <div className="board-colours">
          {/* These colors are Custom's, so the preview is Custom's look:
              its set, in these colors, whichever theme is on. */}
          <BoardPreview
            squareLight={s.squareLight ?? DEFAULT_SQUARE_LIGHT}
            squareDark={s.squareDark ?? DEFAULT_SQUARE_DARK}
            look={boardPieces({ ...s, skin: 'custom' })}
            skin="custom"
          />
          <div className="colour-fields">
            <Swatch
              label="Light squares"
              value={s.squareLight ?? DEFAULT_SQUARE_LIGHT}
              onChange={(v) => set({ squareLight: v })}
            />
            <Swatch
              label="Dark squares"
              value={s.squareDark ?? DEFAULT_SQUARE_DARK}
              onChange={(v) => set({ squareDark: v })}
            />
            <Swatch
              label="White pieces"
              value={s.pieceLight ?? DEFAULT_PIECE_LIGHT}
              onChange={(v) => set({ pieceLight: v })}
            />
            <Swatch
              label="Black pieces"
              value={s.pieceDark ?? DEFAULT_PIECE_DARK}
              onChange={(v) => set({ pieceDark: v })}
            />
          </div>
        </div>
        <div className="settings-row">
          {BOARD_PRESETS.map((p) => (
            <button
              key={p.name}
              className="board-preset"
              title={p.name}
              onClick={() => set({
                squareLight: p.light, squareDark: p.dark, pieceLight: p.pw, pieceDark: p.pb,
              })}
            >
              <span className="bp-swatch" style={{ background: `linear-gradient(135deg, ${p.light} 50%, ${p.dark} 50%)` }} />
              {p.name}
            </button>
          ))}
          <button
            className="small ghost"
            onClick={() => set({
              squareLight: null, squareDark: null, pieceLight: null, pieceDark: null,
            })}
          >
            Reset
          </button>
        </div>
        <p className="hint">
          Applies to every board in the app — analysis, practice, the cheat sheet and compare.
          The piece colours are the two inks of the set: a white piece is filled with the first and
          outlined in the second, and a black piece is the other way round.
        </p>

        <Toggle
          label="Show legal moves"
          hint="Tap or click a piece and every square it can go to is marked with a dot."
          on={s.showLegalMoves !== false}
          onChange={(v) => set({ showLegalMoves: v })}
        />
        <Toggle
          label="Chapter videos"
          hint="The video at the top of a chapter's page, and the camera icon that jumps a line to its
            moment in it. Off hides the whole block — a chapter with no video attached never shows
            anything there either way."
          on={s.showChapterVideos !== false}
          onChange={(v) => set({ showChapterVideos: v })}
        />
        <Toggle
          label="Move badges — on the board"
          hint="A badged move's coloured square and glyph, wherever a board is showing that move —
            analysis, practice, the line viewer, compare. Editing badges from Coaches Corner or a
            chapter's line viewer still works with this off; it only changes what's shown."
          on={s.showBoardBadges !== false}
          onChange={(v) => set({ showBoardBadges: v })}
        />
        <Toggle
          label="Move badges — in move lists and notes"
          hint="The small glyph next to a badged move in a move list, and on the note card under the
            analysis board. Independent of the board toggle above — turn off either one, or both."
          on={s.showMoveListBadges !== false}
          onChange={(v) => set({ showMoveListBadges: v })}
        />
        <Toggle
          label="Highlight the last move"
          hint="A pale mark on the square a piece came from and the one it moved to, the way
            chess.com does it — on every board in the app."
          on={s.lastMoveHighlight !== false}
          onChange={(v) => set({ lastMoveHighlight: v })}
        />
        {/* Coordinate size (components/Board.jsx BoardCoords): for a room
            reading a board on a screen at the front. */}
        <div className="settings-row" style={{ marginTop: 18 }}>
          <span><strong>Coordinate size</strong> — the letters and numbers on the board's edge, on every board</span>
        </div>
        <div className="speed-choices coord-size-choices">
          {[['normal', 'Normal', 'As they’ve always been'], ['large', 'Large', 'One and a half times'], ['xl', 'Extra large', 'Twice the size — for a class']].map(([value, label, hint]) => (
            <button
              key={value}
              type="button"
              className={`theme-card${(s.coordSize ?? 'normal') === value ? ' active' : ''}`}
              onClick={() => set({ coordSize: value })}
            >
              <strong>{label}</strong>
              <span className="muted-note">{hint}</span>
            </button>
          ))}
        </div>
        <Toggle
          label="Highlight the king in check"
          hint="A red glow under a king that's in check, on every board in the app."
          on={s.checkHighlight !== false}
          onChange={(v) => set({ checkHighlight: v })}
        />

        {/* Arrow colour profiles (lib/arrowProfiles.js), from Chess Arcade. */}
        <div className="settings-row" style={{ marginTop: 18 }}><span><strong>Arrow colours</strong> — the colour of the arrows and highlights you draw</span></div>
        <div className="speed-choices arrow-profile-choices">
          {PROFILE_ORDER.map((id) => (
            <button
              key={id}
              className={`theme-card${arrowProfile === id ? ' active' : ''}`}
              aria-pressed={arrowProfile === id}
              onClick={() => set({ arrowProfile: id })}
            >
              <strong>{PROFILES[id].label}</strong>
              <span className="muted-note profile-dots">
                {id === 'default' && 'Your pen colour'}
                {id === 'sequential' && <>{SEQUENCE.slice(0, 5).map((c) => <span key={c} className="pen-dot" style={{ background: c }} />)}… in order</>}
                {id === 'strategic' && <>{[STRATEGIC.w, STRATEGIC.b, STRATEGIC.wx, STRATEGIC.bx].map((c) => <span key={c} className="pen-dot" style={{ background: c }} />)} by side</>}
                {id === 'gamereview' && <>{REVIEW_PENS.map((p) => <span key={p.key} className="pen-dot" style={{ background: p.color }} />)} by letter</>}
              </span>
            </button>
          ))}
        </div>
        <p className="hint">
          {arrowProfile === 'default' && 'Your pen colour: the default pen in Keyboard, or hold a pen key while you draw for green, red, blue or yellow.'}
          {arrowProfile === 'sequential' && (
            <>
              Each arrow you draw on a position takes the next colour —{' '}
              <span className="profile-dots">{SEQUENCE.map((c) => <span key={c} className="pen-dot" style={{ background: c }} />)}</span>
              {' '}— then green again. A highlight takes the colour of the arrow before it.
            </>
          )}
          {arrowProfile === 'strategic' && (
            <>
              Colours follow the side that moves: White <span className="pen-dot" style={{ background: STRATEGIC.w }} />,
              {' '}Black <span className="pen-dot" style={{ background: STRATEGIC.b }} />, a White capture{' '}
              <span className="pen-dot" style={{ background: STRATEGIC.wx }} />, a Black capture{' '}
              <span className="pen-dot" style={{ background: STRATEGIC.bx }} />. A piece keeps its side all along the line you
              draw, and two arrows from one square are two ideas for the same piece. A highlight takes the colour of the
              arrow before it.
            </>
          )}
          {arrowProfile === 'gamereview' && (
            <>
              Chess Arcade’s Game Review pens: hold a colour’s first letter while you draw —{' '}
              {REVIEW_PENS.map((p, i) => (
                <React.Fragment key={p.key}>
                  {i > 0 && ', '}
                  <strong>{p.key.toUpperCase()}</strong> <span className="pen-dot" style={{ background: p.color }} /> {p.name}
                </React.Fragment>
              ))}
              . No letter: your pen colour; Z, R, F and C (or the keys you gave them) still work. A letter that’s also a
              shortcut (B, O on the analysis board) does its shortcut when you tap it without drawing.
            </>
          )}
          {(arrowProfile === 'sequential' || arrowProfile === 'strategic') && ' Hold a pen key to pick a colour yourself.'}
          {' '}The colours you see are the ones saved, so a student opening your review sees them too. Tap
          {' '}“Arrows” under the analysis board to switch there.
        </p>

        {/* The telestrator — the pen in the corner of the screen whenever a
            board is up (components/Telestrator.jsx). */}
        <div className="settings-row" style={{ marginTop: 18 }}><span><strong>Telestrator</strong></span></div>
        <p className="hint">
          Tap the pen in the bottom-right corner (or press T) and draw on any board with a finger — made
          for teaching from an iPad on a smart board. A straight line from one square to another
          becomes an arrow, a tap or a small loop marks a square, and anything else stays as ink.
          Two fingers tapped together clear it. The ink isn't saved.
        </p>
        <div className="settings-row">
          <span>Ink fades by itself after</span>
          <select
            value={Number(s.telestratorFade) || 0}
            onChange={(e) => set({ telestratorFade: Number(e.target.value) })}
          >
            <option value={0}>Never — stays until cleared</option>
            <option value={3}>3 seconds</option>
            <option value={5}>5 seconds</option>
            <option value={10}>10 seconds</option>
          </select>
        </div>
        <div className="settings-row">
          <button
            className="small"
            onClick={() => window.dispatchEvent(new CustomEvent('repertoire-open-screen', { detail: 'touchtest' }))}
          >
            Test a smart board's touch…
          </button>
          <span className="muted-note">Check the board passes your finger through before a lesson relies on it.</span>
        </div>

      </Section>

      <Section id="trainer" tab={tab} title="Move trainer" hint="Learn and Practice">
        <div className="speed-choices">
          {SPEEDS.map(([value, label, hint]) => (
            <button
              key={value}
              className={`theme-card${speed === value ? ' active' : ''}`}
              onClick={() => set({ trainerSpeed: value })}
            >
              <strong>{label}</strong>
              <span className="muted-note">{hint}</span>
            </button>
          ))}
        </div>
        <Toggle
          label="Time each move"
          hint="Puts a clock on every move you owe. Run out and the correct move is played for you,
            with the author's note on it if the course has one. In Learn — where the move is already
            shown — running out costs nothing; while you're being tested it counts as a miss and
            earns the same drill as playing it wrong."
          on={!!s.moveTimer}
          onChange={(v) => set({ moveTimer: v })}
        />
        {s.moveTimer && (
          <div className="speed-choices">
            {MOVE_SECONDS.map(([value, label, hint]) => (
              <button
                key={value}
                className={`theme-card${(s.moveTimerSeconds ?? 15) === value ? ' active' : ''}`}
                onClick={() => set({ moveTimerSeconds: value })}
              >
                <strong>{label}</strong>
                <span className="muted-note">{hint}</span>
              </button>
            ))}
          </div>
        )}
        <Toggle
          label="Pause between drill repeats"
          hint="A finished line always waits for you to press Next. Turn this on to stop between the
            individual repeats of a missed move as well."
          on={!!s.pauseAtEnd}
          onChange={(v) => set({ pauseAtEnd: v })}
        />
        <Toggle
          label="List the session's lines beside the board"
          hint="A panel down the left in Learn and Practice showing every line in the session, where
            you are, and what's already done. Wide screens only."
          on={s.practiceList !== false}
          onChange={(v) => set({ practiceList: v })}
        />
        <Toggle
          label="Give hints after repeated mistakes"
          hint="Off by default: get a move wrong and you simply try again. Turn this on to have the
            answer's squares lit up — and eventually spelled out — after a few wrong tries."
          on={!!s.hints}
          onChange={(v) => set({ hints: v })}
        />
      </Section>

      <Section id="analysis" tab={tab} title="Analysis board" hint="Engine, evaluation and book moves">
        <Toggle
          label="Engine on when the board opens"
          hint="Stockfish starts thinking as soon as you open an analysis board — the arrows and the
            evaluation bar come from it, so nothing is drawn until it's running."
          on={s.engineAuto !== false}
          onChange={(v) => set({ engineAuto: v })}
        />
        <Toggle
          label="Evaluation bar"
          hint="A vertical bar beside the analysis board showing who stands better, from Stockfish."
          on={s.evalBar !== false}
          onChange={(v) => set({ evalBar: v })}
        />
        <Toggle
          label="Engine lines"
          hint="Stockfish's candidate moves beside the board. Turn off for a quieter board."
          on={s.engineLines !== false}
          onChange={(v) => set({ engineLines: v })}
        />
        <Toggle
          label="Engine arrows"
          hint="Draw Stockfish's top suggestions on the analysis board, strongest first."
          on={s.engineArrows !== false}
          onChange={(v) => set({ engineArrows: v })}
        />
        {s.engineArrows !== false && (
          <div className="setting-children">
            <Toggle
              label="Best move arrow"
              hint="Green — the engine's first choice."
              on={s.arrowBest !== false}
              onChange={(v) => set({ arrowBest: v })}
            />
            <Toggle
              label="2nd best arrow"
              hint="Blue."
              on={s.arrowSecond !== false}
              onChange={(v) => set({ arrowSecond: v })}
            />
            <Toggle
              label="3rd best arrow"
              hint="Amber."
              on={s.arrowThird !== false}
              onChange={(v) => set({ arrowThird: v })}
            />
          </div>
        )}
        <Toggle
          label="Repertoire book moves"
          hint="Show your own lines above the engine's on the analysis board. Turn off to judge a
            game purely on Stockfish."
          on={s.bookMoves !== false}
          onChange={(v) => set({ bookMoves: v })}
        />
        {/* Touch screens: a rested finger draws (components/useHoldToDraw) —
            from a piece too, unless this is off (lib/grab; the analysis board
            and, through components/Board, Browse as a tree). No default in
            lib/settingsDefaults: absent reads as on, as it has always been. */}
        <Toggle
          label="Hold a piece to draw an arrow from it"
          hint="Touch screens, on the analysis board and in Browse as a tree. On: rest a finger on a
            piece for a moment, then drag, and an arrow is drawn instead of the piece moving. Off: a
            finger on a piece of the side to move always picks it up — holding still draws from
            empty squares and the other side’s pieces. (In Learn and Practice your own piece always
            picks up.)"
          on={s.holdDrawFromPieces !== false}
          onChange={(v) => set({ holdDrawFromPieces: v })}
        />
        <div className="settings-row">
          <span>On a student’s game, check moves against</span>
          <select
            value={s.analysisRepertoire ?? 'both'}
            onChange={(e) => set({ analysisRepertoire: e.target.value })}
          >
            {REPERTOIRE_SOURCES.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </div>
      </Section>

      <Section id="keyboard" tab={tab} title="Keyboard" hint="On the analysis board — click a key to rebind it">
        {/* A Bluetooth presenter clicker is a tiny keyboard: its back/forward
            buttons send ↑/↓ (or PageUp/PageDown), which would otherwise jump
            to the first and last move instead of stepping through a lesson. */}
        <Toggle
          label="Presenter clicker: ↑/↓ step one move (instead of jumping to the first/last move)"
          hint="PageUp / PageDown always step one move. Home / End still jump to the start / the end."
          on={!!s.clickerMode}
          onChange={(v) => set({ clickerMode: v })}
        />
        <ShortcutEditor settings={s} set={set} />
      </Section>

      <Section id="explorer" tab={tab} title="Opening explorer">
        <p className="hint">
          Lichess has started refusing anonymous explorer requests (a 401). Paste a personal API
          token from lichess.org → Preferences → API access tokens to use it again. No scopes are
          needed. The token stays with you: on this device, and on your others once you’re signed in.
        </p>
        <input
          type="text"
          value={s.lichessToken ?? ''}
          placeholder="lip_… (optional)"
          onChange={(e) => set({ lichessToken: e.target.value.trim() })}
        />
      </Section>

      <Section id="sounds" tab={tab} title="Sounds">
        <SoundsSection bare />
      </Section>
    </div>
  );
}
