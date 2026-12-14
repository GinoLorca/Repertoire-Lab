import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { arcadeId } from '../lib/gameReviewBridge';
import {
  readAuth, startSignIn, takeReturn, finishSignIn, acceptToken, signOut, clearAuth, tokenPageUrl,
} from '../lib/duet/lichessAuth';
import { makeLichess, ourStudies } from '../lib/duet/lichessStudies';
import { readDesk, macLine, ago, WHY } from '../lib/duet/protocol';

// Settings → Larry-Duet: the coach's Lichess sign-in on this device, and what
// the Mac says (docs/2026-12-14-larry-duet-contract.md). The sign-in stays on
// this device; students never need one.
export default function LarryDuetSection() {
  const { state } = useStore();
  const [auth, setAuth] = useState(() => readAuth());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);
  const [pasting, setPasting] = useState(false);
  const [token, setToken] = useState('');
  // What the desk said at the last look: { desk: bool, hb, waitingHere, at }.
  const [look, setLook] = useState(null);
  const [looking, setLooking] = useState(false);
  const [, tick] = useState(0);
  const lookAt = useRef(0);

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
      .then((r) => {
        if (r.ok) { setAuth(r.auth); setNote(`Signed in to Lichess as ${r.auth.user}.`); } else setError(r.why);
      })
      .catch(() => setError('Lichess couldn’t be reached to finish signing in. Try again.'))
      .finally(() => setBusy(false));
  }, []);

  const check = async (force = false) => {
    const a = readAuth();
    if (!a || looking) return;
    if (!force && Date.now() - lookAt.current < 60e3) return;
    lookAt.current = Date.now();
    setLooking(true);
    setError(null);
    try {
      const li = makeLichess(a.token);
      const ours = ourStudies(await li.studies(a.user));
      if (!ours.desk.length) {
        setLook({ desk: false, hb: null, waitingHere: 0, at: Date.now() });
        return;
      }
      const desk = readDesk(await li.chapters(ours.desk[0]));
      setLook({ desk: true, hb: desk.hb, waitingHere: desk.rq.size, at: Date.now() });
    } catch (e) {
      if (e?.status === 401) {
        clearAuth();
        setAuth(null);
        setLook(null);
        setError('Your Lichess sign-in has expired or was revoked. Sign in again.');
      } else if (e?.status === 429) setError('Lichess asked to slow down. Try again in a minute.');
      else setError('Lichess couldn’t be reached. Check the connection and try again.');
    } finally {
      setLooking(false);
    }
  };

  useEffect(() => { if (auth) check(true); }, [auth?.token]); // eslint-disable-line react-hooks/exhaustive-deps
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
      if (r.ok) { setAuth(r.auth); setToken(''); setPasting(false); setNote(`Signed in to Lichess as ${r.auth.user}.`); } else setError(r.why);
    } catch { setError('Lichess couldn’t be reached to check the token. Try again.'); }
    setBusy(false);
  };
  const out = async () => {
    if (!window.confirm('Sign out of Lichess on this device? Larry-Duet stops sending games from here until you sign in again.')) return;
    await signOut();
    setAuth(null);
    setLook(null);
    setNote('Signed out of Lichess on this device.');
  };

  const line = look?.desk ? macLine(look.hb, Date.now(), (id) => names.get(id) ?? '') : null;
  const failed = look?.hb ? look.hb.q.filter((x) => x[1] === 'failed' && names.has(x[0])) : [];

  return (
    <>
      <p className="hint">
        Larry-Duet analyses the over-the-board games you add — yours and your students’ — on your Mac, and adds its badges,
        CLAMP letters, tactics, arrows, comments and written review to each game. Repertoire Lab talks to your Mac through two
        private studies on your Lichess account, so it needs your Lichess sign-in on this device. Your students never need one.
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
                  placeholder="lip_…"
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
            {!look && <p className="muted-note">{looking ? 'Asking Lichess…' : 'Not checked yet.'}</p>}
            {look && !look.desk && (
              <p className="hint">
                Repertoire Lab’s Larry-Duet studies aren’t on your Lichess account yet. Your Mac makes them when it’s set up for
                Repertoire Lab (the instructions are in docs/2026-12-14-larry-duet-contract.md).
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
                    {look.waitingHere > 0 && ` · ${look.waitingHere} not picked up yet`}
                  </p>
                )}
                {failed.length > 0 && (
                  <ul className="duet-failed">
                    {failed.slice(0, 5).map((x) => (
                      <li key={x[0]}>“{names.get(x[0])}”: {WHY[x[3]] ?? 'it stopped'}.</li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
          <div className="settings-row">
            <button type="button" className="small" onClick={() => check(true)} disabled={looking}>
              {looking ? 'Checking…' : 'Check now'}
            </button>
            {look && <span className="muted-note">Checked {ago(look.at, Date.now())}</span>}
          </div>
        </>
      )}

      {error && <p className="hint" role="alert" style={{ color: 'var(--red)' }}>{error}</p>}
      {note && !error && <p className="hint" style={{ color: 'var(--green)' }}>{note}</p>}
    </>
  );
}
