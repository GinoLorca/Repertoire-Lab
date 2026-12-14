// Every place in the app that's worth linking to, as a URL.
//
// The app is one page with a `view` in state, so the address bar used to say
// "/" wherever you were — nothing could be sent to anyone. These routes give
// each section, and each sub-mode inside a section, an address of its own:
// paste /analysis/editor into a message and it opens there.
//
// Paths rather than #hashes, because they read like addresses and because
// nothing has to change to serve them: the service worker already answers
// every navigation with the cached shell (see public/sw.js), and netlify.toml
// has the matching SPA rewrite for a first visit with no worker installed.
//
// The internal view name and the URL are deliberately allowed to differ — the
// Collections tab is `groups` in the code for historical reasons, and there's
// no reason to make a link say so.
const VIEW_PATHS = [
  ['library', 'library'],
  ['groups', 'collections'],
  ['import', 'import'],
  ['practice', 'practice'],
  ['games', 'games'],
  ['analysis', 'analysis'],
  ['coaches', 'coaches'],
  ['settings', 'settings'],
  // Not a tab — reached from Settings → The board, to check a smart board's
  // touch before a lesson relies on it.
  ['touchtest', 'touch-test'],
];

const PATH_TO_VIEW = Object.fromEntries(VIEW_PATHS.map(([view, path]) => [path, view]));
const VIEW_TO_PATH = Object.fromEntries(VIEW_PATHS);

// The sub-modes each section is willing to take from a URL. Anything else in
// that position is ignored rather than trusted — a link is an input like any
// other, and a bad one should land you on the section, not in a broken state.
export const SUB_VIEWS = {
  // Studio is the analysis screen's fourth tab: a board of its own.
  // Game Review is its fifth: Chess Arcade's review (views/GameReviewView).
  analysis: ['engine', 'compare', 'editor', 'studio', 'review'],
  settings: ['account', 'appearance', 'themes', 'board', 'trainer', 'analysis', 'keyboard', 'explorer', 'sounds', 'larry-duet', 'data'],
};

// One person's page — a student in Coaches Corner, or one of your own sections
// in Games — is addressed by its card's id: /coaches/<card>, with /games on
// the end for its games tab rather than its dashboard. Card ids are the same
// on all of your devices (they sync), so a coach can send themselves a link
// to a student's dashboard; on another account it simply finds no one.
const PLAYER_VIEWS = new Set(['games', 'coaches']);
// A person's page's tabs that have an address of their own (the dashboard is
// the page itself): /coaches/<card>/games, /clamp, /tactics, /openings,
// /positions.
export const PLAYER_TABS = ['games', 'clamp', 'tactics', 'openings', 'positions'];
export const validCardId = (id) => /^[A-Za-z0-9_-]{3,64}$/.test(String(id ?? ''));

// A chapter is addressed by the two ids it actually needs. They're stable for
// a given repertoire — they survive Backup/Restore — so a chapter link works
// across your own devices, though not on someone else's data.
// A position saved in the Board Editor has an address of its own:
// /analysis/editor/<position>. Its id is the same on all of your devices, so
// the link a coach copies at home opens the same set-up — pieces, arrows and
// highlighted squares — on the iPad in the lesson.
// A quick setup is /analysis/editor/setup/<slug> — the word "setup" keeps it
// apart from a saved position's id. Any word-shaped slug is accepted here;
// the editor itself ignores one it doesn't know.
export const validSetupSlug = (slug) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(slug ?? '')) && String(slug).length <= 60;

export function pathFor({
  view, sub, chapterNav, player, position, setup,
} = {}) {
  if (view === 'chapter' && chapterNav?.openingId && chapterNav?.chapterId) {
    return `/chapter/${chapterNav.openingId}/${chapterNav.chapterId}`;
  }
  const base = VIEW_TO_PATH[view];
  if (!base) return '/';
  if (PLAYER_VIEWS.has(view) && player?.id && validCardId(player.id)) {
    return `/${base}/${player.id}${PLAYER_TABS.includes(player.tab) ? `/${player.tab}` : ''}`;
  }
  if (view === 'analysis' && sub === 'editor' && position && validCardId(position)) {
    return `/${base}/editor/${position}`;
  }
  if (view === 'analysis' && sub === 'editor' && setup && validSetupSlug(setup)) {
    return `/${base}/editor/setup/${setup}`;
  }
  if (sub && SUB_VIEWS[view]?.includes(sub)) return `/${base}/${sub}`;
  return `/${base}`;
}

export function parsePath(pathname = '/') {
  const [head, a, b, c] = String(pathname).replace(/^\/+|\/+$/g, '').split('/');
  if (!head) return { view: 'library' };
  if (head === 'chapter') {
    return a && b ? { view: 'chapter', chapterNav: { openingId: a, chapterId: b } } : { view: 'library' };
  }
  const view = PATH_TO_VIEW[head];
  if (!view) return { view: 'library' };
  if (PLAYER_VIEWS.has(view) && validCardId(a)) {
    return { view, sub: null, player: { id: a, tab: PLAYER_TABS.includes(b) ? b : null } };
  }
  const sub = SUB_VIEWS[view]?.includes(a) ? a : null;
  if (view === 'analysis' && sub === 'editor' && b === 'setup') {
    return validSetupSlug(c) ? { view, sub, setup: c } : { view, sub };
  }
  if (view === 'analysis' && sub === 'editor' && validCardId(b)) return { view, sub, position: b };
  return { view, sub };
}

// One line of a chapter, from outside the app: Chess Arcade's review of a game links the line the game followed as
// /chapter/<opening>/<chapter>?line=<variation>&go=learn (or go=practice), so a line you left in a game is one tap
// from learning it. Read once, at launch. Anything that isn't a chapter address with a valid line id is no link; a
// go other than learn/practice just opens the chapter.
export function lineLinkFrom(pathname = '/', search = '') {
  const here = parsePath(pathname);
  if (here.view !== 'chapter' || !here.chapterNav) return null;
  const q = new URLSearchParams(String(search ?? ''));
  const line = q.get('line');
  if (!validCardId(line)) return null;
  const go = q.get('go');
  return {
    openingId: here.chapterNav.openingId,
    chapterId: here.chapterNav.chapterId,
    variationId: line,
    mode: go === 'learn' || go === 'practice' ? go : null,
  };
}

// The tab strip's own labels, for the "copy a link to here" button.
export const SECTION_LABEL = {
  library: 'Library',
  groups: 'Collections',
  import: 'Import',
  practice: 'Practice',
  games: 'Games',
  analysis: 'Analysis',
  coaches: 'Coaches Corner',
  settings: 'Settings',
  chapter: 'this chapter',
  touchtest: 'the touch test',
};
