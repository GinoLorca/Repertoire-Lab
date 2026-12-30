import { askPlay } from './lib/drillPlay';
import React, {
  useEffect, useMemo, useRef, useState,
} from 'react';
import { StoreProvider, useStore } from './store';
import { CloudProvider, useCloud } from './lib/cloud/useCloud';
import { GameLinkProvider } from './components/GameLinkProvider';
import { DuetProvider } from './components/DuetProvider';
import { unseenStudentGames, gameSummary } from './lib/cloud/gameLink';
import { openPlayerCard } from './lib/openPlayer';
import { resolveTheme, applyTheme, applyBackground, applySkin, watchSystemTheme } from './lib/theme';
import { runTopGuard } from './lib/backGuard';
import { parsePath, pathFor, lineLinkFrom, SECTION_LABEL } from './lib/routes';
import { LinkIcon } from './components/Icons';
import Library from './views/Library';
import ChapterView from './views/ChapterView';
import ImportView from './views/ImportView';
import PracticeView from './views/PracticeView';
import GroupsView from './views/GroupsView';
import AnalysisView from './views/AnalysisView';
import GameReviewView from './views/GameReviewView';
import { OPEN_GAME_REVIEW, takeGameReviewRequest, openGameReview } from './lib/openGameReview';
import GamesView from './views/GamesView';
import VerifyView from './views/VerifyView';
import SearchPanel from './views/SearchPanel';
import SettingsView from './views/SettingsView';
import CoachesView from './views/CoachesView';
import MigratePlayersModal from './components/MigratePlayersModal';
import ErrorBoundary from './components/ErrorBoundary';
import ExportedToast from './components/ExportedToast';
import Inbox from './components/Inbox';
import { ReviewReaderHost, openReview } from './components/ReviewReader';
import { TelestratorProvider } from './components/Telestrator';
import TouchTestView from './views/TouchTestView';
import {
  loadSession, saveSessionPart, shouldRestore, markBootResume, boardsFromNav, subFromNav,
} from './lib/session';
import { warmLibrary } from './lib/positionsWarm';
import { osPref, osShown } from './lib/spaceStation';

// What the dot on the Settings icon means.
const SYNC_ALERT = {
  'signed-out': 'Signed out — this device has stopped syncing',
  error: 'Sync isn’t working — see Settings → Account',
};

// How long after the app opens — or a line or game last changed — before
// the library's positions are worked out in the background (lib/positions).
const WARM_AFTER_MS = 1500;

// Stained Glass: the screens with a board (Practice and Learn, a chapter's line preview, Analysis with its Board Editor,
// Game Review and Studio, the players' games, Coaches Corner, an import being checked), where its rain or snow holds
// still, as Chess Arcade holds it on every board screen.
const GLASS_BOARD_VIEWS = new Set(['practice', 'chapter', 'analysis', 'games', 'coaches', 'verify']);

function AppInner() {
  const { state, dispatch } = useStore();
  const { attention: syncAttention } = useCloud();
  // Naming a game's opening needs the positions of every line and game, and
  // working them out is seconds of chess on a big library. Done a few
  // milliseconds at a time from just after the app opens (lib/positionsWarm),
  // they're ready by the time Coaches Corner, a student's page or a board
  // asks — and a new line or game is added to them as it arrives.
  const { openings: libOpenings, players: libPlayers } = state;
  useEffect(() => {
    const t = setTimeout(() => warmLibrary({ openings: libOpenings, players: libPlayers }), WARM_AFTER_MS);
    return () => clearTimeout(t);
  }, [libOpenings, libPlayers]);
  // Where the URL says we are. Read once, at mount: after that the address bar
  // follows the app (see the sync effect below) rather than driving it, except
  // on back/forward, which restores state from our own stack anyway.
  // Where you were when the app last went away (lib/session.js): reopened at
  // launch — after iOS closed it in the background, an update reloaded it, or
  // a pull-to-refresh — unless the app was opened on a link to somewhere
  // else. The logo is the way back to a fresh start.
  const [boot] = useState(() => {
    if (typeof window === 'undefined') return null;
    const saved = loadSession().nav;
    if (!saved || !shouldRestore(saved.path, window.location.pathname)) return null;
    // A screen that can't stand on its own without what led to it: a scan
    // being checked has no draft to show any more, so it's Import again.
    if (saved.view === 'verify') return { ...saved, view: 'import' };
    if (saved.view === 'chapter' && !saved.chapterNav) return { ...saved, view: 'library' };
    if (saved.view === 'practice') markBootResume('practice');
    if (saved.view === 'analysis' && saved.sub === 'editor') markBootResume('editor');
    return saved;
  });
  // What's on each board — the analysis board and Studio's — kept whatever
  // screen the app opens on. A session from before Studio was a board of its
  // own has it in `nav` (lib/session.js).
  const [boards] = useState(() => {
    if (typeof window === 'undefined') return boardsFromNav(null);
    const all = loadSession();
    return all.boards ?? boardsFromNav(all.nav);
  });
  const [route] = useState(() => (boot
    ? {
      view: boot.view,
      sub: subFromNav(boot),
      chapterNav: boot.chapterNav ?? null,
      player: boot.player ?? null,
      position: boot.position ?? null,
      setup: boot.setup ?? null,
    }
    : parsePath(typeof window === 'undefined' ? '/' : window.location.pathname)));
  const [view, setView] = useState(route.view);
  // A link to one line (Chess Arcade's "Learn this line" / "Practice this line"): read once, then taken out of the
  // address bar, so a reload doesn't start the drill again. Acted on below, once that line is in the repertoire.
  const [lineLink] = useState(() => {
    if (typeof window === 'undefined') return null;
    // (a restored session never hides it: it only restores when the address is this same chapter)
    const link = lineLinkFrom(window.location.pathname, window.location.search);
    if (window.location.search) {
      try { window.history.replaceState(window.history.state, '', window.location.pathname); } catch { /* history unavailable */ }
    }
    return link;
  });
  const [chapterNav, setChapterNav] = useState(route.chapterNav ?? null);
  // The sub-mode inside a section — Analysis's engine/compare/editor, the
  // Settings tab. Lifted up here only so it can be part of the address; each
  // view still owns its own switching.
  // Studio is hidden (Game Review does what it did): any way of asking for
  // it — an old link, the screen the app was last on, a saved Lab entry —
  // lands on Game Review, and nothing offers it (no Studio tab, Coaches
  // Corner button, "Send to studio" or Reviews in progress). Its code stays.
  // The analysis board's Lab notes card went with it (AnalysisView's
  // labOffered; an empty Lab is left out of Collections, GroupsView).
  const noStudio = (s) => (s === 'studio' ? 'review' : s);
  const [sub, setSubState] = useState(noStudio(route.sub ?? null));
  const setSub = (s) => setSubState(typeof s === 'function' ? (p) => noStudio(s(p)) : noStudio(s));
  // A saved Board Editor position the address names (/analysis/editor/<id>),
  // so a coach's link opens the editor on that set-up. The editor reports
  // the one it's standing on, so a position picked there is copyable too.
  const [positionNav, setPositionNav] = useState(route.position ?? null);
  // The same for a quick setup (/analysis/editor/setup/pawn-race).
  const [setupNav, setSetupNav] = useState(route.setup ?? null);
  // One person's page open in Games or Coaches Corner ({ view, id, tab }), so
  // it has an address too — PlayerRoster reports it and follows it. It
  // carries its view: a card belongs to one roster, and must not follow you
  // from Games into Coaches Corner as a "link" to someone who isn't there.
  const withView = (player, v) => (player ? { ...player, view: v } : null);
  const [playerNav, setPlayerNav] = useState(withView(route.player, route.view));
  const onPlayerView = view === 'games' || view === 'coaches';
  const openPlayerNav = onPlayerView && playerNav?.view === view ? playerNav : null;
  // Leaving the person's roster leaves the person's page too: coming back by
  // the tab lands on the list, as it always has.
  useEffect(() => {
    if (playerNav && playerNav.view !== view) setPlayerNav(null);
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  const [practiceScope, setPracticeScope] = useState(
    () => (boot?.view === 'practice' && boot.practiceScope != null ? boot.practiceScope : undefined),
  );
  const [analysisLine, setAnalysisLine] = useState(() => boards.analysisLine ?? null);
  const [verifyDraft, setVerifyDraft] = useState(null);
  // A photo archived earlier from "Scan this photo" on a game with no moves
  // yet — carried to Import so it can be fed straight into the OCR pipeline.
  const [resumePhoto, setResumePhoto] = useState(null);
  const lastChapterId = useRef(null);
  const revealChapter = useRef(null);
  const [searchOpen, setSearchOpen] = useState(false);
  // Seeds the Library's own "My repertoire / Students" tab once, when you
  // arrive from a student's Coaches profile — see openLibraryFor below.
  const [libraryScope, setLibraryScope] = useState(() => boot?.libraryScope ?? null);
  // Same idea, for Collections — see openCollectionsFor below.
  const [collectionsScope, setCollectionsScope] = useState(() => boot?.collectionsScope ?? null);
  // The Collections page as it's being left — which collections are open,
  // whose they are — kept with the back stack, so Back from a session or a
  // chapter opened there returns to the collection you were working down,
  // still open. (The page itself starts with every collection closed.)
  // `collectionsUiNow` is the page reporting as it changes; `collectionsUi`
  // is what a Back hands it on its way back in, and a fresh visit clears.
  const collectionsUiNow = useRef(null);
  const [collectionsUi, setCollectionsUi] = useState(null);
  // Whose saved positions the Board Editor has open: a student's card id
  // (their lessons — see openLessonsFor below) or null for your own. Kept up
  // here because the editor itself is rebuilt each time Analysis switches
  // to it, and a coach teaching from Wavy's lessons who checks a line in
  // Engine should come back to Wavy's lessons. That switch is all it's
  // kept for: any other way into Analysis starts on your own positions, and
  // Back returns to whoever's were open at that step.
  const [editorScope, setEditorScope] = useState(() => boot?.editorScope ?? null);
  // A saved Lab session being reopened on the analysis board.
  const labById = (id) => (id ? (state.labEntries ?? []).find((e) => e.id === id) ?? null : null);
  const [analysisLab, setAnalysisLab] = useState(() => labById(boards.analysisLabId));
  // Studio: a board of its own — the analysis screen's Studio tab (sub
  // 'studio'), with the annotate rail, workspaces and Lichess/repertoire
  // import — and what's on it: a game, a Lab entry, or a blank board. Going
  // to the analysis board never takes it away, and coming back finds it.
  const [studioLine, setStudioLine] = useState(() => boards.studioLine ?? null);
  const [studioLab, setStudioLab] = useState(() => labById(boards.studioLabId));
  const inStudio = view === 'analysis' && sub === 'studio';
  // Game Review: the analysis screen's fifth tab (views/GameReviewView) and
  // the game open on it — { playerId, gameId } for a game in Games or Coaches
  // Corner, or { temp } for a pasted one not saved yet.
  const [reviewOn, setReviewOn] = useState(() => boards.reviewOn ?? null);
  const inReview = view === 'analysis' && sub === 'review';
  // "Copied" for a second after the link button is used.
  const [linkCopied, setLinkCopied] = useState(false);

  // Pull down from the top to reload. Installed to the home screen there's no
  // browser around the app, so iOS's own pull-to-refresh never exists; this
  // stands in for it. A tab already has the real one, so it only arms in
  // standalone mode. Driven by direct style writes rather than state: a
  // re-render of the whole app on every touchmove would stutter.
  const ptrRef = useRef(null);
  const ptrIconRef = useRef(null);
  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || window.navigator.standalone === true;
    const el = ptrRef.current;
    const icon = ptrIconRef.current;
    if (!standalone || !el || !icon) return undefined;

    const THRESHOLD = 70;
    const MAX_PULL = 120;
    // Past 1 on the way out: overshoots its target, then settles — the
    // slingshot snap on release.
    const SPRING = 'transform 0.45s cubic-bezier(0.34, 1.7, 0.64, 1)';
    let startY = null;
    let pull = 0;
    let refreshing = false;

    const atTop = () => (document.scrollingElement || document.documentElement).scrollTop <= 0;
    // A drag that starts on a board is a chess move, and one inside a popup
    // is that popup's business — neither should ever reload the app.
    const blocked = (target) => !!target?.closest?.(
      '[data-boardid], .board-stack, .board-frame, .book-board, .viewer-board, .drag-grip, .tele-host, .tele-bar, .tele-fab, .touch-pad, input, textarea, select',
    ) || !!document.querySelector('.modal-overlay, .viewer-overlay, .menu-scrim')
      // A chapter card being dragged down the page isn't a pull to refresh.
      || document.body.classList.contains('card-dragging');

    const place = (y, spin) => {
      el.style.transform = `translate(-50%, ${y}px)`;
      icon.style.transform = spin ? '' : `rotate(${Math.min(y / THRESHOLD, 1) * 180}deg)`;
    };
    const release = () => {
      el.style.transition = `${SPRING}, opacity 0.2s ease 0.25s`;
      el.classList.remove('visible');
      place(0);
      pull = 0;
    };

    // A finger in a panel that scrolls on its own (Study's text, a long list)
    // and isn't at its own top is scrolling that panel back up — not asking
    // for a reload.
    const inScrolledPanel = (target) => {
      for (let n = target; n && n !== document.body; n = n.parentElement) {
        if (n.scrollTop > 0) {
          const oy = getComputedStyle(n).overflowY;
          if (oy === 'auto' || oy === 'scroll') return true;
        }
      }
      return false;
    };
    const onStart = (e) => {
      if (refreshing || e.touches.length !== 1 || !atTop() || blocked(e.target) || inScrolledPanel(e.target)) {
        startY = null;
        return;
      }
      startY = e.touches[0].clientY;
      pull = 0;
    };
    const onMove = (e) => {
      if (startY === null || refreshing) return;
      if (document.body.classList.contains('card-dragging')) { if (pull) release(); startY = null; return; }
      const dy = e.touches[0].clientY - startY;
      if (dy <= 0 || !atTop()) { if (pull) release(); startY = null; return; }
      // Damped, so the finger travels further than the indicator — the
      // same heavy feel as the native gesture.
      pull = Math.min(dy * 0.5, MAX_PULL);
      el.style.transition = 'none';
      el.classList.add('visible');
      place(pull);
    };
    const onEnd = () => {
      if (startY === null) return;
      startY = null;
      if (pull >= THRESHOLD) {
        refreshing = true;
        el.style.transition = SPRING;
        place(THRESHOLD, true);
        icon.classList.add('spinning');
        // Let the snap land before the page goes, so the gesture reads as
        // finished rather than cut off.
        setTimeout(() => window.location.reload(), 420);
      } else if (pull) {
        release();
      }
    };

    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: true });
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', release);
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', release);
    };
  }, []);

  const themeSettings = state?.settings;
  useEffect(() => {
    // The skin rides along with the palette: each one has a light and a dark
    // face, so whatever flips light/dark has to repaint it too — including the
    // once-a-minute tick that drives Auto and the device's own turn that drives
    // System. The piece set and its colors ride along (data-pset, --pw-*: a pick
    // per theme, Custom's piece inks).
    const paint = () => {
      const mode = resolveTheme(themeSettings);
      applyTheme(mode);
      applySkin(themeSettings, mode);
    };
    paint();
    if (themeSettings?.theme === 'system') return watchSystemTheme(paint);
    if (themeSettings?.theme !== 'auto') return undefined;
    const t = setInterval(paint, 60000);
    return () => clearInterval(t);
  }, [themeSettings?.theme, themeSettings?.lightFrom, themeSettings?.darkFrom, themeSettings?.skin, themeSettings?.skinWallpaper, themeSettings?.skinArtOff, themeSettings?.pieceStyleBySkin, themeSettings?.pieceLight, themeSettings?.pieceDark]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stained Glass's light on the boards, its sun or moon and its weather (lib/glassLight.js, Chess Arcade's): loaded
  // only once the theme is picked, so no other theme carries it; after the paint above, so <html> already names the
  // theme. Learn and Practice hold the light still and dim; the rain or snow stops where it is on every screen with a
  // board, as in Chess Arcade (its weather moves only between games: the library, Collections, Import, Settings);
  // another view or tab only has the pillars beside the board look again.
  const glassOn = themeSettings?.skin === 'glass';
  const glassHold = view === 'practice';
  const glassWxHold = GLASS_BOARD_VIEWS.has(view);
  useEffect(() => {
    if (!glassOn && !document.getElementById('sg-light')) return undefined;
    let live = true;
    import('./lib/glassLight.js')
      .then((m) => { if (live) m.glassLight({ on: glassOn, weather: themeSettings?.sgWeather, hold: glassHold, wxHold: glassWxHold, where: `${view}/${sub ?? ''}` }); })
      .catch(() => { /* offline before it was ever loaded: the theme without its light */ });
    return () => { live = false; };
  }, [glassOn, glassHold, glassWxHold, themeSettings?.sgWeather, view, sub]); // eslint-disable-line react-hooks/exhaustive-deps

  // Grand Theft's backdrop (lib/neonSky.js, Chess Arcade's): the morning, twilight or night picture and the sky that
  // lives over it. Loaded only once the theme is picked, so no other theme carries it; it runs on every screen (as in
  // Chess Arcade), held still with reduced motion. Light is the morning, Twilight the twilight, Dark the night; Auto and
  // System follow the real clock.
  const neonOn = themeSettings?.skin === 'neon';
  const neonTwilight = themeSettings?.theme === 'light' && themeSettings?.nnTwilight === true;
  useEffect(() => {
    if (!neonOn && !document.getElementById('nn-sky')) return undefined;
    let live = true;
    import('./lib/neonSky.js')
      .then((m) => { if (live) m.neonSky({ on: neonOn, theme: themeSettings?.theme, twilight: neonTwilight }); })
      .catch(() => { /* offline before it was ever loaded: the theme in its colors, without its pictures */ });
    return () => { live = false; };
  }, [neonOn, neonTwilight, themeSettings?.theme]); // eslint-disable-line react-hooks/exhaustive-deps

  // Outer Space's sky (lib/spaceSky.js, Chess Arcade's): the space station over the live Earth, the moon and the stars,
  // and its glass board. Loaded only while it shows (its wallpaper on, no picture of your own over it, Settings > Themes >
  // Space station not Off); another view or tab and the station looks for a clear place again.
  const spaceOn = osShown(themeSettings);
  const spacePref = osPref(themeSettings);
  useEffect(() => {
    if (!spaceOn && !document.getElementById('os-sky')) return undefined;
    let live = true;
    import('./lib/spaceSky.js')
      .then((m) => { if (live) m.spaceSky({ on: spaceOn, pref: spacePref, where: `${view}/${sub ?? ''}` }); })
      .catch(() => { /* offline before it was ever loaded: the theme with its plain stars */ });
    return () => { live = false; };
  }, [spaceOn, spacePref, themeSettings?.theme, view, sub]); // eslint-disable-line react-hooks/exhaustive-deps

  // …and the glow round its pieces, as a picture instead of a filter worked out at every move (lib/pieceGlow.js), with the
  // sky or without it. It follows the theme, the piece set and day and night by itself.
  const glowOn = themeSettings?.skin === 'outerspace';
  useEffect(() => {
    if (glowOn) import('./lib/pieceGlow.js').then((m) => m.pieceGlow()).catch(() => { /* offline: the filter stays */ });
  }, [glowOn]);

  useEffect(() => {
    applyBackground(themeSettings);
    // `skin` is in here because the picture is per theme: changing theme
    // changes which one is behind the app, or whether there's one at all.
  }, [themeSettings?.background, themeSettings?.backgrounds, themeSettings?.skin,
    themeSettings?.backgroundVeil, themeSettings?.surfaceOpacity, themeSettings?.boardOpacity]); // eslint-disable-line react-hooks/exhaustive-deps

  // The phone's back gesture / Safari's back button — and now the forward
  // button too, which used to be wrong in a way nothing could see. Every
  // popstate was treated as a step back, so Forward unwound the app's own
  // stack a second time instead of redoing the step. With no URL to compare
  // against, the two just drifted silently; now that each screen has an
  // address, the address is the thing to trust.
  useEffect(() => {
    const onPop = () => {
      if (poppingRef.current) { poppingRef.current = false; return; }
      // Forward lands on an entry `go` stamped deeper than our own stack. That
      // is never a "back", so it mustn't be spent closing whatever is open —
      // a person's page restored by Back would otherwise eat the Forward.
      const forward = (window.history.state?.rlDepth ?? 0) > history.current.length;
      // A modal or editor is open: back closes that, not the page — otherwise a
      // stray edge-swipe throws away whatever you were typing.
      if (!forward && runTopGuard()) {
        try { window.history.pushState({ rlGuard: true }, ''); } catch { /* ignore */ }
        return;
      }
      const here = window.location.pathname;
      const prev = history.current[history.current.length - 1];
      // Landing exactly where our own stack says we came from: a real step
      // back, so unwind it properly and get the scroll position with it.
      if (prev && pathFor(prev) === here) { goBack(true); return; }
      // Anything else — Forward, or an address typed or pasted into the bar —
      // is resolved from the URL. No scroll to restore in that case, but the
      // screen matches what the address says, which is the part that matters.
      const target = parsePath(here);
      setSub(target.sub ?? null);
      setPositionNav(target.position ?? null);
      setSetupNav(target.setup ?? null);
      setChapterNav(target.chapterNav ?? null);
      setPlayerNav(withView(target.player, target.view));
      setView(target.view);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Put where we are into the address bar. replaceState rather than pushState
  // because `go` has already pushed the entry for this step — this fills in its
  // URL. Back and forward therefore restore the right address on their own.
  //
  // The one path left alone is "/": arriving at the bare domain and being
  // bounced to "/library" would be a rewrite of the address someone just
  // typed, for no gain.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const path = pathFor({
      view, sub, position: positionNav, setup: setupNav, chapterNav, player: openPlayerNav,
    });
    const here = window.location.pathname;
    if (here === path) return;
    if (here === '/' && path === '/library') return;
    try { window.history.replaceState(window.history.state, '', path); } catch { /* history unavailable */ }
  }, [view, sub, positionNav, setupNav, chapterNav?.openingId, chapterNav?.chapterId, playerNav?.view, playerNav?.id, playerNav?.tab]); // eslint-disable-line react-hooks/exhaustive-deps

  // Where you are, kept on this device as it changes and the moment the app
  // goes to the background (with how far down the page you'd scrolled) — the
  // other half of `boot` above.
  const navSnapshot = () => ({
    path: pathFor({
      view, sub, position: positionNav, setup: setupNav, chapterNav, player: openPlayerNav,
    }),
    view,
    sub,
    chapterNav,
    player: openPlayerNav,
    position: positionNav,
    setup: setupNav,
    practiceScope: practiceScope ?? null,
    libraryScope,
    collectionsScope,
    editorScope,
    scrollY: typeof window === 'undefined' ? 0 : window.scrollY,
  });
  const navSnapshotRef = useRef(navSnapshot);
  navSnapshotRef.current = navSnapshot;
  useEffect(() => {
    saveSessionPart('nav', navSnapshot());
  }, [view, sub, positionNav, setupNav, chapterNav, playerNav, practiceScope, // eslint-disable-line react-hooks/exhaustive-deps
    libraryScope, collectionsScope, editorScope]);
  useEffect(() => {
    saveSessionPart('boards', {
      analysisLine, analysisLabId: analysisLab?.id ?? null, studioLine, studioLabId: studioLab?.id ?? null, reviewOn,
    });
  }, [analysisLine, analysisLab, studioLine, studioLab, reviewOn]);
  useEffect(() => {
    const keep = () => saveSessionPart('nav', navSnapshotRef.current());
    const onVisibility = () => { if (document.hidden) keep(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', keep);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', keep);
    };
  }, []);

  // ⌘K / Ctrl-K, or "/" when not already typing, opens search from anywhere.
  useEffect(() => {
    const onKey = (e) => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName);
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === '/' && !typing) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A real back stack: every navigation records where you were, including how
  // far down the page you had scrolled, so Back returns you to that exact spot.
  const history = useRef([]);
  // Reopened where you were: down the page where you were, too.
  const pendingScroll = useRef(boot?.scrollY ?? null);

  const snapshot = () => ({
    view,
    sub,
    position: positionNav,
    setup: setupNav,
    chapterNav,
    // (Named `player` so pathFor reads it straight off a snapshot.)
    player: openPlayerNav,
    practiceScope,
    // Both boards as they were, so Back comes back to what was on them.
    analysisLine,
    analysisLab,
    studioLine,
    studioLab,
    reviewOn,
    editorScope,
    // (Collections, as it stands: see collectionsUi above.)
    collectionsUi: view === 'groups' ? collectionsUiNow.current : null,
    scrollY: window.scrollY,
    chapterId: view === 'chapter' ? chapterNav?.chapterId : null,
  });

  // Mirror each step into browser history so the iPhone's swipe-back gesture
  // and Safari's back button walk the app instead of leaving it.
  const poppingRef = useRef(false);

  const go = (next) => {
    history.current.push(snapshot());
    pendingScroll.current = 0; // a forward move starts at the top
    try {
      window.history.pushState({ rlDepth: history.current.length }, '');
    } catch { /* history unavailable (rare) */ }
    next();
  };

  const goBack = (fromPop = false, steps = 1) => {
    let prev;
    for (let i = 0; i < steps; i += 1) prev = history.current.pop();
    if (!fromPop) {
      // An in-app Back should also consume the matching browser entries, or
      // the phone's gesture would replay a step we've already taken.
      poppingRef.current = true;
      try { window.history.go(-steps); } catch { poppingRef.current = false; }
    }
    if (!prev) { setView('library'); return; }
    setSub(prev.sub ?? null);
    setPositionNav(prev.position ?? null);
    setSetupNav(prev.setup ?? null);
    setChapterNav(prev.chapterNav);
    setPlayerNav(prev.player ?? null);
    setPracticeScope(prev.practiceScope);
    setAnalysisLine(prev.analysisLine ?? null);
    setAnalysisLab(prev.analysisLab ?? null);
    setStudioLine(prev.studioLine ?? null);
    setStudioLab(prev.studioLab ?? null);
    setEditorScope(prev.editorScope ?? null);
    setReviewOn(prev.reviewOn ?? null);
    setCollectionsUi(prev.view === 'groups' ? prev.collectionsUi ?? null : null);
    setView(prev.view);
    pendingScroll.current = prev.scrollY;
    // Coming back to the library, make sure the chapter you were in is visible
    // even if it lives inside a collapsed section.
    revealChapter.current = prev.view === 'library' ? lastChapterId.current : null;
  };

  // A chapter page's "Chapters": out to wherever its chapters were opened
  // from, past any chapter reached from another one (a sub-variation link) —
  // not back into the chapter before.
  const backToChapters = () => {
    const stack = history.current;
    let k = 0;
    while (k < stack.length && stack[stack.length - 1 - k].view === 'chapter') k += 1;
    if (k < stack.length) { goBack(false, k + 1); return; }
    // Nothing but chapters to go back through — the page was reloaded on a
    // chapter, or opened from a link: straight to the Library, without
    // stepping the browser out of the app.
    if (k) {
      history.current = [];
      poppingRef.current = true;
      try { window.history.go(-k); } catch { poppingRef.current = false; }
    }
    revealChapter.current = lastChapterId.current;
    pendingScroll.current = 0; // …and the chapter you were in brought into view
    setSub(null);
    setView('library');
  };

  const openChapter = (openingId, chapterId) => {
    lastChapterId.current = chapterId;
    go(() => {
      setChapterNav({ openingId, chapterId });
      setView('chapter');
    });
  };

  // Put the page back where it was. Several frames, because boards, lists and
  // any section that had to re-expand only settle after a render or two — and
  // a document that is still short clamps the scroll.
  useEffect(() => {
    const y = pendingScroll.current;
    if (y === null) return;
    pendingScroll.current = null;
    const wantsCard = view === 'library' && revealChapter.current;
    let frames = 0;
    const settle = () => {
      window.scrollTo(0, y);
      // If the chapter you came from ended up off-screen (its section had to be
      // re-opened, so the page is a different height), put it back in view.
      if (wantsCard) {
        const card = document.querySelector(`[data-chapter-id="${revealChapter.current}"]`);
        if (card) {
          const r = card.getBoundingClientRect();
          if (r.top < 0 || r.bottom > window.innerHeight) card.scrollIntoView({ block: 'center' });
          card.classList.add('just-visited');
          setTimeout(() => card.classList.remove('just-visited'), 1600);
          revealChapter.current = null;
          return;
        }
      }
      frames += 1;
      if (frames < 6) requestAnimationFrame(settle);
    };
    settle();
    // iOS lays out later than a couple of frames, and a page that is still
    // short clamps the scroll — so try again once things have settled.
    const t1 = setTimeout(settle, 80);
    const t2 = setTimeout(settle, 250);
    // …and a page that fills in later still — a student's games, sorted a
    // moment after the app opens (lib/positions) — gets there when it has
    // grown enough, unless you've started scrolling yourself by then.
    let grown = null;
    const INPUTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
    const giveUp = () => {
      if (grown) grown.disconnect();
      grown = null;
      INPUTS.forEach((type) => window.removeEventListener(type, giveUp, true));
    };
    const late = () => {
      const room = (document.scrollingElement || document.documentElement).scrollHeight - window.innerHeight;
      if (room < y - 2) return;
      window.scrollTo(0, y);
      giveUp();
    };
    const t3 = setTimeout(() => {
      if (y <= 0 || window.scrollY >= y - 2 || typeof ResizeObserver !== 'function') return;
      grown = new ResizeObserver(late);
      grown.observe(document.body);
      INPUTS.forEach((type) => window.addEventListener(type, giveUp, { passive: true, capture: true }));
    }, 300);
    const t4 = setTimeout(giveUp, 10000);
    return () => {
      clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); clearTimeout(t4);
      giveUp();
    };
    // The chapter too: going from one chapter straight to another (a
    // sub-variation link) is a new page, and has to start at its top.
  }, [view, chapterNav?.openingId, chapterNav?.chapterId]);

  const startPractice = (scope) => {
    go(() => {
      setPracticeScope(scope);
      setView('practice');
    });
  };

  // The line link's Learn or Practice, on top of its chapter (Back lands on the chapter). It waits for the line to be
  // here (the repertoire can still be arriving from the cloud) and runs once; a line this repertoire doesn't have
  // leaves you on the chapter.
  const lineLinkDone = useRef(false);
  useEffect(() => {
    if (!lineLink?.mode || lineLinkDone.current) return;
    const opening = state.openings.find((o) => o.id === lineLink.openingId);
    const chapter = opening?.chapters.find((c) => c.id === lineLink.chapterId);
    if (!chapter?.variations.some((v) => v.id === lineLink.variationId)) return;
    lineLinkDone.current = true;
    startPractice({
      openingId: lineLink.openingId, chapterId: lineLink.chapterId, variationId: lineLink.variationId, mode: lineLink.mode,
    });
  }, [lineLink, state.openings]); // eslint-disable-line react-hooks/exhaustive-deps

  // `studio`: open straight into the Annotate tab (badges/notes) instead of
  // Engine — used by "Send to studio" on a saved game, so its gameId/playerId
  // below are what let the badges and notes picked there sync straight onto
  // that game's own record (see syncGameMove in AnalysisView), the same way
  // Coaches Corner's Studio already does for a student's line.
  const analyze = (line, { studio = false } = {}) => {
    go(() => {
      // Carry whatever context came with it — a game brings its players,
      // result and opening so the analysis board can say what it's showing.
      // ownerId (a student's player id, or null for your own) scopes which
      // repertoire the board checks book moves against.
      // gameId/playerId (only set for a real saved game, not a repertoire
      // line or a blank board) let the board edit that game's notes/themes
      // in place instead of just displaying a snapshot of them.
      const onBoard = {
        name: line.name,
        moves: line.moves,
        meta: line.meta ?? null,
        subtitle: line.subtitle ?? null,
        date: line.date ?? null,
        ownerId: line.ownerId ?? null,
        gameId: line.gameId ?? null,
        playerId: line.playerId ?? null,
        // Whatever a coach badged or wrote on this line in Coaches Corner —
        // "Analyze this line" is the most common way anyone reaches the
        // analysis board, so dropping these here is why they weren't showing
        // up: the board itself always knew how to display them.
        comments: line.comments ?? null,
        badges: line.badges ?? null,
        // A line set up from a position is analysed from there.
        startFen: line.startFen ?? null,
        // The side it's seen from, when the sender knows (a repertoire line:
        // its opening's side). A game's own side comes with its meta.
        orientation: line.orientation ?? null,
        // Arrows/highlights saved from a previous Studio "Save changes" —
        // see AnalysisView's annotations state.
        annotations: line.annotations ?? null,
        // The full move tree and any coloured variations on it, if a
        // previous Studio "Save changes" left them on this game — see
        // setGameTree in store.jsx. Absent for every other line (a
        // repertoire variation, a blank board), which rebuild a flat trunk
        // from `moves` instead.
        tree: line.tree ?? null,
        variationHighlights: line.variationHighlights ?? null,
        // A review continued from Coaches Corner opens on the move it was
        // left on (lib/reviewsInProgress.js).
        resumePath: line.resumePath ?? null,
        // When it was put on the board: a reload or coming back is the same
        // open, a click on the game's card a new one (lib/session sessionFor).
        opened: Date.now(),
      };
      // Onto Studio's board, or the analysis board — never both.
      if (studio) {
        setStudioLab(null);
        setStudioLine(onBoard);
        setSub('studio');
      } else {
        setAnalysisLab(null);
        setAnalysisLine(onBoard);
        setSub(null);
      }
      setEditorScope(null);
      setView('analysis');
    });
  };


  // "Send to Game Review" on a saved game: Chess Arcade's review of it, on
  // the analysis screen's Game Review tab — full screen, every time (`sent`).
  const sendToReview = (line) => {
    if (!line?.gameId || !line?.playerId) return;
    go(() => {
      setReviewOn({
        playerId: line.playerId, gameId: line.gameId, sent: Date.now(), ...(line.reviewOpts ? { opts: line.reviewOpts } : {}),
      });
      setSub('review');
      setView('analysis');
    });
  };
  // …and from the bell, the toast or a game's own button (lib/openGameReview).
  const sendToReviewRef = useRef(sendToReview);
  sendToReviewRef.current = sendToReview;
  useEffect(() => {
    const on = () => { const r = takeGameReviewRequest(); if (r) sendToReviewRef.current(r); };
    window.addEventListener(OPEN_GAME_REVIEW, on);
    return () => window.removeEventListener(OPEN_GAME_REVIEW, on);
  }, []);

  // Reopen a saved Lab session: its own moves, marks and notes, and no
  // repertoire line underneath it — on the analysis board (one saved from
  // Studio, now hidden, too).
  const openLab = (entry) => {
    go(() => {
      setAnalysisLine(null);
      setAnalysisLab(entry);
      setSub(null);
      setEditorScope(null);
      setView('analysis');
    });
  };

  // Reset board: a fresh board, at the start, in place of whatever's on this
  // one (the analysis board's or Studio's — the other keeps its own). The
  // game, Lab entry or line only comes off the board — nothing saved is
  // touched, and Studio's work on a game is saved onto it as the board goes,
  // as on any way out. What goes is the blank board's own unsaved work. A
  // step of its own, so Back puts the game back on. The count makes a blank
  // board starting over a new board too.
  const [freshBoards, setFreshBoards] = useState({ analysis: 0, studio: 0 });
  const resetBoard = (studio) => {
    go(() => {
      if (studio) {
        setStudioLine(null);
        setStudioLab(null);
      } else {
        setAnalysisLine(null);
        setAnalysisLab(null);
      }
      dispatch({ type: 'setAnalysisDraft', board: studio ? 'studio' : undefined, draft: null });
      setFreshBoards((n) => (studio ? { ...n, studio: n.studio + 1 } : { ...n, analysis: n.analysis + 1 }));
    });
  };

  const scanPhoto = ({ playerId, gameId, gameName, photo }) => {
    go(() => {
      setResumePhoto({ playerId, gameId, gameName, photo });
      setView('import');
    });
  };

  const openLibraryFor = (studentId) => {
    setLibraryScope(studentId);
    go(() => setView('library'));
  };

  const openCollectionsFor = (studentId) => {
    setCollectionsScope(studentId);
    go(() => { setCollectionsUi(null); setView('groups'); });
  };

  // "Lessons" on a student's page: the Board Editor, on their lessons.
  const openLessonsFor = (studentId) => {
    go(() => {
      setEditorScope(studentId);
      setSub('editor');
      setPositionNav(null);
      setSetupNav(null);
      setView('analysis');
    });
  };

  // A saved position, asked for by the bell — a drill a coach sent, to
  // practise: the Board Editor, on that position (your own: a lesson taken
  // is yours).
  const openPositionRef = useRef(null);
  // `play`: played at once, through that folder (the Practice page's Drills).
  openPositionRef.current = (id, play, shuffle = false) => {
    if (!id) return;
    if (play !== undefined) askPlay(id, play, shuffle);
    go(() => {
      setEditorScope(null);
      setSub('editor');
      setPositionNav(id);
      setSetupNav(null);
      setView('analysis');
    });
  };
  useEffect(() => {
    const on = (e) => openPositionRef.current?.(e.detail?.positionId, e.detail?.play, e.detail?.shuffle === true);
    window.addEventListener('repertoire-open-position', on);
    return () => window.removeEventListener('repertoire-open-position', on);
  }, []);

  // Asked for by the bell (lib/openPlayer.js): go to the screen, and the
  // roster there opens the card.
  const navToRef = useRef(null);
  // Set by AnalysisView: over to the analysis board from its Board Editor,
  // taking the editor's position along (Analysis pressed up top, below).
  const analysisToEngineRef = useRef(null);
  useEffect(() => {
    const on = (e) => navToRef.current?.(e.detail);
    window.addEventListener('repertoire-open-screen', on);
    return () => window.removeEventListener('repertoire-open-screen', on);
  }, []);
  // A student's repertoire in the Library, asked for from anywhere — "Open
  // Parker's repertoire" after giving them a line (components/GiveToStudent).
  const openLibraryRef = useRef(null);
  useEffect(() => {
    const on = (e) => openLibraryRef.current?.(e.detail);
    window.addEventListener('repertoire-open-library', on);
    return () => window.removeEventListener('repertoire-open-library', on);
  }, []);
  openLibraryRef.current = openLibraryFor;
  // Lines a coach sent, from the bell (components/Inbox): their chapter, or
  // practice on them.
  const openLineRef = useRef(null);
  // `learn`: that line in Learn mode (a game's identified line, from its
  // card or the analysis board).
  openLineRef.current = ({ openingId, chapterId, variationId, practice, learn }) => {
    if (!openingId || !chapterId) return;
    if (learn && variationId) startPractice({ openingId, chapterId, variationId, mode: 'learn' });
    else if (practice) startPractice(variationId ? { openingId, chapterId, variationId, mode: 'practice' } : { openingId, chapterId });
    else openChapter(openingId, chapterId);
  };
  useEffect(() => {
    const on = (e) => openLineRef.current?.(e.detail ?? {});
    window.addEventListener('repertoire-open-line', on);
    return () => window.removeEventListener('repertoire-open-line', on);
  }, []);
  const navTo = (v, subTab = null) => {
    // Analysis while on its Board Editor: the analysis board, with what's set
    // up on the editor (as its Engine tab does).
    if (v === 'analysis' && view === 'analysis' && sub === 'editor' && !subTab && analysisToEngineRef.current) {
      analysisToEngineRef.current();
      return;
    }
    // (Analysis from Studio is the analysis board, a board away.)
    if (v === view && (!subTab || subTab === sub) && !(v === 'analysis' && sub === 'studio')) return;
    go(() => {
      if (v === 'practice') setPracticeScope(undefined);
      if (v === 'groups') setCollectionsUi(null); // the tab opens Collections fresh: all closed
      setSub(subTab);
      setPositionNav(null); // the tab opens the section fresh, not the last saved position
      setSetupNav(null);
      setEditorScope(null); // …and on your own positions
      setView(v);
    });
  };
  navToRef.current = navTo;

  // The name and knight are the home button: the library, from the top.
  // Pressing it while already there scrolls back up rather than doing nothing.
  const goHome = () => {
    if (view === 'library') {
      const start = window.scrollY;
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { /* no options form */ }
      // Some engines ignore the options form entirely — make sure we arrive.
      setTimeout(() => {
        if (start !== 0 && window.scrollY === start) window.scrollTo(0, 0);
      }, 250);
      return;
    }
    navTo('library');
  };

  return (
    <>
      <div className="ptr-indicator" ref={ptrRef} aria-hidden="true">
        <span className="ptr-icon" ref={ptrIconRef}>
          <svg viewBox="0 0 24 24" width="20" height="20">
            <path d="M12 5v13M6 12l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </div>
      <div className="topbar">
        <button
          type="button"
          className="logo"
          title="Repertoire Lab — back to your library"
          aria-label="Home: your library"
          onClick={goHome}
        >
          <img className="knight" src="/icons/logo.svg" alt="" width="26" height="26" /> Repertoire Lab
        </button>
        <nav>
          <button
            className={view === 'library' || view === 'chapter' ? 'active' : ''}
            onClick={() => navTo('library')}
          >
            Library
          </button>
          <button className={view === 'import' ? 'active' : ''} onClick={() => navTo('import')}>
            Import
          </button>
          <button className={view === 'practice' ? 'active' : ''} onClick={() => navTo('practice')}>
            Practice
          </button>
          <button
            className={view === 'groups' ? 'active' : ''}
            title="Favorites and every theme, across all openings"
            onClick={() => navTo('groups')}
          >
            Collections
          </button>
          <button className={view === 'games' ? 'active' : ''} onClick={() => navTo('games')}>
            Games
          </button>
          <button className={view === 'analysis' ? 'active' : ''} onClick={() => navTo('analysis')}>
            Analysis
          </button>
          {/* Set apart from the lesson-planning tabs above — a student on the
              same device has no reason to poke at this one. Pushed to the far
              end on desktop (there's room); on a phone, where the whole bar
              already scrolls sideways, being last is itself the separation —
              it's a deliberate scroll away, not sitting next to Practice. */}
          <span className="nav-divider" aria-hidden="true" />
          <button className={view === 'coaches' ? 'active' : ''} onClick={() => navTo('coaches')}>
            Coaches Corner
          </button>
          <Inbox />
          {/* Installed as an app there's no address bar to copy from, which is
              exactly where a link to "the chapter we're doing today" is most
              useful. This copies wherever you're standing. */}
          <button
            className={`nav-icon${linkCopied ? ' active' : ''}`}
            title={`Copy a link to ${openPlayerNav ? 'this player’s page' : SECTION_LABEL[view] ?? 'this page'}`}
            aria-label="Copy a link to this page"
            onClick={async () => {
              const url = window.location.href;
              // Three goes, weakest excuse last. The async clipboard API is
              // refused on an insecure origin and in some in-app browsers;
              // execCommand still works in most of those; and if even that
              // fails, show the link so it can be copied by hand rather than
              // leaving a button that looks like it did nothing.
              let ok = false;
              try {
                await navigator.clipboard.writeText(url);
                ok = true;
              } catch { /* try the old way */ }
              if (!ok) {
                try {
                  const box = document.createElement('textarea');
                  box.value = url;
                  box.setAttribute('readonly', '');
                  box.style.position = 'fixed';
                  box.style.opacity = '0';
                  document.body.appendChild(box);
                  box.select();
                  ok = document.execCommand('copy');
                  document.body.removeChild(box);
                } catch { ok = false; }
              }
              if (!ok) { window.prompt('Copy this link', url); return; }
              setLinkCopied(true);
              setTimeout(() => setLinkCopied(false), 1400);
            }}
          >
            <LinkIcon size={17} />
          </button>
          <button
            className="nav-icon"
            title="Search (⌘K)"
            aria-label="Search"
            onClick={() => setSearchOpen(true)}
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <line x1="16.2" y1="16.2" x2="21" y2="21" />
            </svg>
          </button>
          <button
            className={`nav-icon${view === 'settings' ? ' active' : ''}${syncAttention ? ' has-alert' : ''}`}
            title={SYNC_ALERT[syncAttention] ?? 'Settings'}
            aria-label={SYNC_ALERT[syncAttention] ? `Settings — ${SYNC_ALERT[syncAttention]}` : 'Settings'}
            onClick={() => navTo('settings', syncAttention ? 'account' : undefined)}
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3.2" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.7 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.7 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.7a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.1A1.7 1.7 0 0 0 15 4.7a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.3 9v.03a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
            </svg>
          </button>
        </nav>
      </div>

      {/* Any one screen can fail without taking the app down with it. */}
      <ErrorBoundary resetKey={view}>
        {view === 'library' && (
          <Library
            onOpenChapter={openChapter}
            onPractice={startPractice}
            revealChapterId={revealChapter.current}
            initialScope={libraryScope}
          />
        )}
        {view === 'groups' && (
          <GroupsView
            onOpenChapter={openChapter}
            onPractice={startPractice}
            onOpenLab={openLab}
            initialScope={collectionsScope}
            initialUi={collectionsUi}
            onUiChange={(ui) => { collectionsUiNow.current = ui; }}
          />
        )}
        {view === 'chapter' && chapterNav && (
          <ChapterView
            // A fresh page per chapter: going straight from one chapter to
            // another (a sub-variation link) must not carry over the last
            // one's selection, open dialogs or notices.
            key={`${chapterNav.openingId}/${chapterNav.chapterId}`}
            openingId={chapterNav.openingId}
            chapterId={chapterNav.chapterId}
            onBack={backToChapters}
            onPractice={startPractice}
            onAnalyze={analyze}
            onOpenChapter={openChapter}
          />
        )}
        {view === 'import' && (
          <ImportView
            onDone={(dest) => setView(dest === 'games' ? 'games' : 'library')}
            onAnalyze={analyze}
            onVerify={(d) => { setVerifyDraft(d); setView('verify'); }}
            resumePhoto={resumePhoto}
            onResumePhotoUsed={() => setResumePhoto(null)}
          />
        )}
        {view === 'verify' && verifyDraft && (
          <VerifyView
            draft={verifyDraft}
            onCancel={() => { setVerifyDraft(null); goBack(); }}
            onAnalyze={(line) => { setVerifyDraft(null); analyze(line); }}
            onSaved={() => { setVerifyDraft(null); setView('games'); }}
          />
        )}
        {view === 'practice' && (
          <PracticeView
            scope={practiceScope}
            onScopeChange={(s) => setPracticeScope(s)}
            onExit={goBack}
            onAnalyze={analyze}
          />
        )}
        {view === 'games' && (
          <GamesView
            onAnalyze={analyze}
            onGameReview={sendToReview}
            onScan={scanPhoto}
            routePlayer={openPlayerNav}
            onPlayerChange={(p) => setPlayerNav(withView(p, view))}
          />
        )}
        {view === 'coaches' && (
          <CoachesView
            onAnalyze={analyze}
            onGameReview={sendToReview}
            onScan={scanPhoto}
            routePlayer={openPlayerNav}
            onPlayerChange={(p) => setPlayerNav(withView(p, view))}
            onOpenLibrary={openLibraryFor}
            onOpenCollections={openCollectionsFor}
            onOpenLessons={openLessonsFor}
          />
        )}
        {view === 'settings' && <SettingsView tab={sub} onTabChange={setSub} />}
        {view === 'touchtest' && <TouchTestView />}
        <MigratePlayersModal />

        {searchOpen && (
          <SearchPanel
            onClose={() => setSearchOpen(false)}
            onOpenChapter={openChapter}
            onAnalyze={analyze}
          />
        )}
        {inReview && (
          <GameReviewView
            open={reviewOn}
            onOpen={setReviewOn}
            onBoard={(m) => setSub(m === 'engine' ? null : m)}
          />
        )}
        {view === 'analysis' && !inReview && (
          <AnalysisView
            // One board per saved game: a different game — Back to an earlier
            // one, say — opens fresh from the store instead of inheriting this
            // one's moves, notes and drawings.
            // Studio's board and the analysis board are never the same one.
            key={inStudio
              ? `studio:${studioLab?.id ?? (studioLine?.gameId ? `g:${studioLine.playerId}:${studioLine.gameId}` : `board:${freshBoards.studio}`)}`
              : analysisLab?.id ?? (analysisLine?.gameId ? `g:${analysisLine.playerId}:${analysisLine.gameId}` : `board:${freshBoards.analysis}`)}
            initialLine={inStudio ? studioLine : analysisLine}
            initialLab={inStudio ? studioLab : analysisLab}
            coachMode={inStudio}
            mode={inStudio ? null : sub}
            // Studio is one tab, with no modes of its own to report.
            onModeChange={(m) => { if (!inStudio) setSub(m); }}
            // Between the analysis board's tabs and Studio's — the board
            // being left keeps what's on it.
            onBoard={(m) => setSub(m === 'engine' ? null : m)}
            onReset={() => resetBoard(inStudio)}
            positionId={positionNav}
            onPositionChange={setPositionNav}
            setupSlug={setupNav}
            onSetupChange={setSetupNav}
            editorScope={editorScope}
            onEditorScopeChange={setEditorScope}
            toEngineRef={inStudio ? null : analysisToEngineRef}
          />
        )}
      </ErrorBoundary>
    </>
  );
}

// A coach's Game Review reaches the student a few seconds after each change
// while they're writing it (GameReviewView): "Your game has been analyzed"
// once for that game, then not again for a while — the bell keeps one entry
// a game however many updates came.
const ANALYZED_QUIET_MS = 10 * 60 * 1000;
const analyzedToldAt = new Map(); // gameId -> when the note last said so

// The student's side: a quiet note when a linked coach has just put a game in
// their Games, or corrected one — so a game appearing out of nowhere has an
// explanation attached.
function CoachGamesToast() {
  const { coachApplied, clearCoachApplied } = useCloud();
  const { state } = useStore();
  // Which analyzed games this batch tells of: decided once for it, so the
  // note stays the same while it's up.
  const tellAnalyzed = useMemo(() => {
    const now = Date.now();
    return new Set(coachApplied
      .filter((o) => o.analyzed && now - (analyzedToldAt.get(o.gameId) ?? 0) >= ANALYZED_QUIET_MS)
      .map((o) => o.gameId));
  }, [coachApplied]);
  useEffect(() => {
    if (!coachApplied.length) return undefined;
    const now = Date.now();
    for (const id of tellAnalyzed) analyzedToldAt.set(id, now);
    const t = setTimeout(clearCoachApplied, 9000);
    return () => clearTimeout(t);
  }, [coachApplied, clearCoachApplied]);
  if (!coachApplied.length) return null;
  const who = coachApplied[0].fromName || 'Your coach';
  const added = coachApplied.filter((o) => o.outcome === 'inserted');
  const fixed = coachApplied.filter((o) => o.outcome === 'applied');
  // A review of their own game (lib/cloud/reviews) — one per game, however
  // many versions arrived in the same sync.
  const reviewed = [...new Map(coachApplied
    .filter((o) => (o.outcome === 'reviewed' || o.outcome === 'review-updated') && !o.analyzed)
    .map((o) => [`${o.gameId}:${o.fromUid}`, o])).values()];
  // From Game Review: "Your game has been analyzed", or "Analysis updated"
  // when the game had been analyzed before — on its own line, with Open.
  const analyzed = [...new Map(coachApplied
    .filter((o) => o.analyzed && ['reviewed', 'review-updated', 'applied', 'inserted'].includes(o.outcome))
    .filter((o) => tellAnalyzed.has(o.gameId))
    .map((o) => [o.gameId, o])).values()];
  const parts = [];
  if (added.length === 1) parts.push(`added ${added[0].name} to your Games`);
  else if (added.length > 1) parts.push(`added ${added.length} games to your Games`);
  const plainFixed = fixed.filter((o) => !o.analyzed);
  if (plainFixed.length === 1) parts.push(`updated ${plainFixed[0].name}`);
  else if (plainFixed.length > 1) parts.push(`updated ${plainFixed.length} games`);
  if (reviewed.length === 1) {
    parts.push(`${reviewed[0].outcome === 'review-updated' ? 'updated the review of' : 'reviewed'} your game ${reviewed[0].name}`);
  } else if (reviewed.length > 1) parts.push(`reviewed ${reviewed.length} of your games`);
  // A review there was no room for: their games list (one section) is full.
  const refused = coachApplied.filter((o) => o.outcome === 'too-big');
  if (refused.length) {
    parts.push(`sent a review of ${refused[0].name} that couldn’t be kept — that games list is full; move some games to another section and ask for it again`);
  }
  if (!parts.length && !analyzed.length) return null;
  const again = analyzed.length === 1 && analyzed[0].outcome !== 'inserted' && analyzed[0].outcome !== 'reviewed';
  const sectionOf = (gameId) => state?.players?.find((p) => (p.games ?? []).some((g) => g.id === gameId))?.id;
  return (
    <div className="coach-toast" role="status">
      {analyzed.length > 0 && (
        <span>
          <strong>{analyzed.length > 1 ? `${analyzed.length} of your games have been analyzed` : again ? 'Analysis updated' : 'Your game has been analyzed'}</strong>
          {analyzed.length === 1 ? ` — ${who}, ${analyzed[0].name}.` : ` — by ${who}.`}
        </span>
      )}
      {analyzed.length > 0 && (
        <button
          className="small primary"
          onClick={() => { openGameReview({ playerId: sectionOf(analyzed[0].gameId), gameId: analyzed[0].gameId }); clearCoachApplied(); }}
        >
          Open in Game Review
        </button>
      )}
      {parts.length > 0 && <span>{who} {parts.join(' and ')}.</span>}
      {reviewed.length > 0 && (
        <button
          className="small primary"
          onClick={() => { openReview({ gameId: reviewed[0].gameId, coachUid: reviewed[0].fromUid }); clearCoachApplied(); }}
        >
          Read
        </button>
      )}
      <button className="small ghost" onClick={clearCoachApplied}>OK</button>
    </div>
  );
}

// The coach's side: a note when a linked student adds a game while the app
// is open. Games already waiting when the app opened are the bell's job.
function StudentGamesToast() {
  const { state } = useStore();
  const known = useRef(null);
  const [fresh, setFresh] = useState([]);
  useEffect(() => {
    if (!state) return;
    const now = unseenStudentGames(state.players);
    const ids = new Set(now.map((x) => x.game.id));
    if (known.current === null) { known.current = ids; return; }
    const arrived = now.filter((x) => !known.current.has(x.game.id));
    known.current = ids;
    if (arrived.length) setFresh(arrived);
  }, [state]);
  useEffect(() => {
    if (!fresh.length) return undefined;
    const t = setTimeout(() => setFresh([]), 9000);
    return () => clearTimeout(t);
  }, [fresh]);
  if (!fresh.length) return null;
  const { card, game } = fresh[0];
  const text = fresh.length === 1
    ? `${card.name} added a game: ${gameSummary(game)}.`
    : `${card.name} and others added ${fresh.length} games.`;
  return (
    <div className="coach-toast" role="status">
      <span>{text}</span>
      <button className="small primary" onClick={() => { openPlayerCard(card); setFresh([]); }}>Open</button>
      <button className="small ghost" onClick={() => setFresh([])}>OK</button>
    </div>
  );
}

// A new version of the app has been installed while this one was running.
// Offered, not forced: reloading in the middle of a practice session would
// throw away where you were, even though nothing you've saved is at risk.
function UpdateBar() {
  const [ready, setReady] = useState(() => Boolean(window.__repertoireUpdateReady));
  useEffect(() => {
    const on = () => setReady(true);
    window.addEventListener('repertoire-update-ready', on);
    return () => window.removeEventListener('repertoire-update-ready', on);
  }, []);
  if (!ready) return null;
  return (
    <div className="coach-toast" role="status">
      <span>Repertoire Lab has been updated.</span>
      <button className="small primary" onClick={() => window.location.reload()}>Reload</button>
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      {/* Sync runs for the whole app, not just while Settings → Account is
          open — see CloudProvider. */}
      <CloudProvider>
        {/* Games shared with linked students, sent and mirrored from any
            screen — see GameLinkProvider. */}
        <GameLinkProvider>
          {/* Larry-Duet: the library's games to the Mac, on the coach's
              signed-in devices — see DuetProvider. */}
          <DuetProvider>
            {/* Draw on any board from anywhere — see TelestratorProvider. */}
            <TelestratorProvider>
              <AppInner />
              {/* A coach's review, read over whatever screen is up. */}
              <ReviewReaderHost />
              <CoachGamesToast />
              <StudentGamesToast />
              <ExportedToast />
              <UpdateBar />
            </TelestratorProvider>
          </DuetProvider>
        </GameLinkProvider>
      </CloudProvider>
    </StoreProvider>
  );
}
