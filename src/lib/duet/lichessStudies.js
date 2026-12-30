// The coach's Larry-Duet studies on Lichess, with the coach's own token
// (lib/duet/lichessAuth): find them by name, read one, write a chapter into
// the desk, take one out. One request at a time with a gap between, and a
// minute's rest after Lichess asks to slow down (429) — as Chess Arcade does.

import { LICHESS } from './lichessAuth';
import { DESK_NAME, reviewsPart, chaptersOf } from './protocol';

const GAP = 1500;
const REST = 65e3;

export function makeLichess(token, { fetchFn = fetch, now = () => Date.now(), nap = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let last = 0;
  let restUntil = 0;
  let chain = Promise.resolve();

  const call = (path, opts = {}) => {
    const run = async () => {
      if (now() < restUntil) throw Object.assign(new Error('Lichess asked to slow down'), { status: 429 });
      const wait = last + GAP - now();
      if (wait > 0) await nap(wait);
      last = now();
      const res = await fetchFn(`${LICHESS}${path}`, { ...opts, headers: { ...(opts.headers ?? {}), Authorization: `Bearer ${token}` } });
      last = now();
      if (res.status === 429) restUntil = now() + REST;
      if (res.status === 401) throw Object.assign(new Error('The Lichess sign-in has expired'), { status: 401 });
      return res;
    };
    const p = chain.then(run, run);
    chain = p.catch(() => {});
    return p;
  };

  return {
    // The account's studies (with the token, its private ones too): [{ id, name }].
    async studies(user) {
      const res = await call(`/api/study/by/${encodeURIComponent(user)}`, { headers: { Accept: 'application/x-ndjson' } });
      if (!res.ok) throw Object.assign(new Error(`Lichess answered ${res.status}`), { status: res.status });
      const text = await res.text();
      return text.split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } })
        .filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string')
        .map((s) => ({ id: s.id, name: s.name }));
    },
    // One study's chapters.
    async chapters(studyId) {
      const res = await call(`/api/study/${studyId}.pgn?comments=true&variations=false&clocks=false&orientation=false`, { headers: { Accept: 'application/x-chess-pgn' } });
      if (!res.ok) throw Object.assign(new Error(`Lichess answered ${res.status}`), { status: res.status });
      return chaptersOf(await res.text());
    },
    // A reviews study read whole: { chapters, all } — all: false when the
    // reply was cut off half-way (its last game has no end) — or null when the
    // study isn't there.
    async whole(studyId) {
      const res = await call(`/api/study/${studyId}.pgn?comments=true&variations=false&clocks=false&orientation=false`, { headers: { Accept: 'application/x-chess-pgn' } });
      if (res.status === 404) return null;
      if (!res.ok) throw Object.assign(new Error(`Lichess answered ${res.status}`), { status: res.status });
      const text = await res.text();
      return { chapters: chaptersOf(text), all: !text.trim() || /(?:\*|1-0|0-1|1\/2-1\/2)\s*$/.test(text) };
    },
    // One chapter's body (a delivery), or '' when it isn't there.
    async chapter(studyId, chapterId) {
      const res = await call(`/api/study/${studyId}/${chapterId}.pgn?comments=true&variations=false&clocks=false&orientation=false`, { headers: { Accept: 'application/x-chess-pgn' } });
      if (res.status === 404) return '';
      if (!res.ok) throw Object.assign(new Error(`Lichess answered ${res.status}`), { status: res.status });
      const text = await res.text();
      return chaptersOf(text)[0]?.body ?? text;
    },
    // A chapter written into a study, from its PGN.
    async addChapter(studyId, pgn) {
      const res = await call(`/api/study/${studyId}/import-pgn`, { method: 'POST', body: new URLSearchParams({ pgn, orientation: 'white' }) });
      if (!res.ok) throw Object.assign(new Error(`Lichess answered ${res.status}`), { status: res.status });
      return true;
    },
    async removeChapter(studyId, chapterId) {
      const res = await call(`/api/study/${studyId}/${chapterId}`, { method: 'DELETE' });
      return res.ok;
    },
  };
}

// Repertoire Lab's Larry-Duet studies among the account's: the desk, and
// the reviews studies in their order. Chess Arcade's never.
export function ourStudies(list) {
  const desk = (list ?? []).filter((s) => s.name === DESK_NAME).map((s) => s.id);
  const reviews = (list ?? []).map((s) => ({ id: s.id, part: reviewsPart(s.name) })).filter((s) => s.part > 0)
    .sort((a, b) => a.part - b.part).map((s) => s.id);
  return { desk, reviews };
}
