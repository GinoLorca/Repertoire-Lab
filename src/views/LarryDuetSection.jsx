import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { arcadeId } from '../lib/gameReviewBridge';
import {
  startSignIn, takeReturn, finishSignIn, acceptToken, signOut, tokenPageUrl,
} from '../lib/duet/lichessAuth';
import { macLine, ago, WHY } from '../lib/duet/protocol';
import { useDuet } from '../components/DuetProvider';

// Settings → Larry-Duet: the coach's Lichess sign-in on this device, what the
// Mac says, and how far the library has gone to it
// (docs/2026-12-14-larry-duet-contract.md). The looking and sending is
// DuetProvider's, for the whole app; this shows it. The sign-in stays on this
// device; students never need one.
export default function LarryDuetSection() {
  const { state } = useStore();
  const duet = useDuet();
  const auth = duet?.auth ?? null;
  const look = duet?.look ?? null;
  const looking = Boolean(duet?.looking);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);
  const [pasting, setPasting] = useState(false);
  const [token, setToken] = useState('');
  const [, tick] = useState(0);

  // A game's name here, by its Larry-Duet id.
  const names = useMemo(() => {
    const m = new Map();
    for (const p of state.players ?? []) {
      for (const g of p.games ?? []) m.set(arcadeId(g.id), g.name || 'a game');
    }
    return m;
  }, [state.players]);

  // Back from Lichess's sign-in page.
  useEffect(() => {
    const ret = takeReturn();
    if (!ret) return;
    setBusy(true);
    finishSignIn(ret)
      .then((r) => { if (r.ok) setNote(`Signed in to Lichess as ${r.auth.user}.`); else setError(r.why); })
      .catch(() => setError('Lichess couldn’t be reached to finish signing in. Try again.'))
      .finally(() => setBusy(false));
  }, []);
  // The "checked … ago" stays true while the tab is open.
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30e3);
    return () => clearInterval(t);
  }, []);

  const signIn = async () => {
    setError(null);
    setBusy(true);
    try { await startSignIn(); } catch { setBusy(false); setError('The sign-in couldn’t start on this browser. Paste a token instead.'); }
  };
  const savePasted = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await acceptToken(token, 'pasted');
      if (r.ok) { setToken(''); setPasting(false); setNote(`Signed in to Lichess as ${r.auth.user}.`); } else setError(r.why);
    } catch { setError('Lichess couldn’t be reached to check the token. Try again.'); }
    setBusy(false);
  };
  const out = async () => {
    if (!window.confirm('Sign out of Lichess on this device? Larry-Duet stops sending games from here until you sign in again.')) return;
    await signOut();
    setNote('Signed out of Lichess on this device.');
  };

  const line = look?.desk ? macLine(look.hb, Date.now(), (id) => names.get(id) ?? '') : null;
  const failed = look?.hb ? look.hb.q.filter((x) => x[1] === 'failed' && names.has(x[0])) : [];
  const counts = duet?.counts;
  const shownError = error || look?.err || null;

  return (
    <>
      <p className="hint">
        Larry-Duet analyses the over-the-board games you add — yours and your students’ — on your Mac: badges, CLAMP letters,
        tactics, arrows, comments, side lines and a written review for each game. Every game you add goes to your Mac on its own,
        and the games already in your library go once, newest first. One your Mac couldn’t do is sent once more on its own, and
        Analyse next on a player’s page moves their games to the front. What it finds comes to you as suggestions, on your devices
        only: in Game Review, on the analysis board and in your players’ CLAMP and Tactics. Accept one, or all of a game’s
        at once, and it becomes part of your review, which a linked student sees; what you don’t accept never reaches a
        student. Repertoire Lab talks to your Mac through two private studies on your
        Lichess account, so it needs your Lichess sign-in on this device.
      </p>

      {!auth && (
        <>
          <div className="settings-row">
            <button type="button" className="primary" onClick={signIn} disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in with Lichess'}
            </button>
            <button type="button" className="small ghost" onClick={() => setPasting((v) => !v)} aria-expanded={pasting}>
              Paste a token instead
            </button>
          </div>
          <p className="muted-note">
            It asks Lichess only for your studies: to read them and to write in them. Nothing else.
          </p>
          {pasting && (
            <form className="account-form" onSubmit={savePasted}>
              <p className="hint">
                For an app added to the home screen, where the sign-in page may open outside the app:{' '}
                <a href={tokenPageUrl()} target="_blank" rel="noreferrer">make a token on lichess.org</a> (its two study
                permissions are already ticked), copy it, and paste it here.
              </p>
              <label className="field-row">
                <span>Token</span>
                <input
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Your Lichess token"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <div className="settings-row">
                <button type="submit" className="primary" disabled={busy || !token.trim()}>Save token</button>
              </div>
            </form>
          )}
        </>
      )}

      {auth && (
        <>
          <div className="settings-row">
            <span>Signed in to Lichess as <strong>{auth.user}</strong> on this device.</span>
            <button type="button" className="small ghost danger" onClick={out}>Sign out</button>
          </div>
          <div className="duet-status" aria-live="polite">
            {!look?.at && <p className="muted-note">{looking ? 'Asking Lichess…' : 'Not checked yet.'}</p>}
            {look?.at && !look.desk && (
              <p className="hint">
                Repertoire Lab’s Larry-Duet studies aren’t on your Lichess account yet. Your Mac makes them when it’s set up for
                Repertoire Lab (the instructions are in docs/2026-12-14-larry-duet-contract.md). Nothing is sent until then.
              </p>
            )}
            {line && (
              <>
                <p className={`duet-mac${line.late ? ' late' : ''}`}>{line.text}</p>
                {line.counts && (
                  <p className="muted-note">
                    {[
                      line.counts.waiting && `${line.counts.waiting} waiting`,
                      line.counts.working && `${line.counts.working} being analysed`,
                      line.counts.failed && `${line.counts.failed} couldn’t be done`,
                      line.counts.done && `${line.counts.done} done`,
                    ].filter(Boolean).join(' · ') || 'No games in its line.'}
                    {look.rq?.size > 0 && ` · ${look.rq.size} not picked up yet`}
                  </p>
                )}
                {failed.length > 0 && (
                  <ul className="duet-failed">
                    {failed.slice(0, 5).map((x) => (
                      <li key={x[0]}>“{names.get(x[0])}”: {WHY[x[3]] ?? 'it stopped'}.</li>
                    ))}
                  </ul>
                )}
                {look.pz?.on === 1 && <p className="hint">Reviews are paused on your Mac’s switch: no games are sent until it’s back on.</p>}
              </>
            )}
            {look?.desk && counts && (
              <p className="duet-library">
                {counts.games === 0
                  ? 'Your library has no games for Larry-Duet yet: add one and it goes to your Mac on its own.'
                  : counts.left === 0
                    ? `All ${counts.games} games in your library have gone to your Mac.`
                    : `Your library: ${counts.sent} of ${counts.games} games sent to your Mac, ${counts.left} to go — newest first, up to 30 waiting at a time.`}
                {counts.on > 0 && ` Larry-Duet’s analysis is on ${counts.on} ${counts.on === 1 ? 'game' : 'games'}.`}
              </p>
            )}
          </div>
          <div className="settings-row">
            <button type="button" className="small" onClick={() => duet?.lookNow()} disabled={looking}>
              {looking ? 'Checking…' : 'Check now'}
            </button>
            {look?.at && <span className="muted-note">Checked {ago(look.at, Date.now())}</span>}
          </div>
        </>
      )}

      {shownError && <p className="hint" role="alert" style={{ color: 'var(--red)' }}>{shownError}</p>}
      {note && !shownError && <p className="hint" style={{ color: 'var(--green)' }}>{note}</p>}
    </>
  );
}
