import React, {
  useEffect, useRef, useState, useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store';
import { useBackGuard } from '../lib/backGuard';
import { useDuet } from './DuetProvider';
import WrittenReview from './WrittenReview';
import { LEVEL_EXAMPLE } from './LevelNote';
import { LEVEL_MAX, cleanLevel, levelOf } from '../lib/duet/level';
import { askFor } from '../lib/duet/rewrite';
import { withoutName } from '../lib/duet/noName';
import {
  reviewSource, reviewRoom, reviewPlace, rewriteIn,
} from '../lib/duet/suggest';
import {
  subscribe, rewriteOf, loadRewrite, startRewrite, cancelRewrite, setDraft, markUsed,
} from '../lib/duet/rewrites';

// A written review put in words for one student: Claude writes it with the
// coach's own key (lib/duet/rewrite), the coach reads it, edits it, and only
// then accepts it into the game's review. The coach's alone: nothing here is
// written to the game, or anywhere a student could see, before that.

const keyOf = (duet, s) => (duet?.auth?.user && s?.P ? `${duet.auth.user.toLowerCase()}|${s.P.id}` : '');
// Waiting for the coach: written, and not in the review.
const waits = (job, mark) => Boolean(job && job.state === 'ready' && !(job.used && rewriteIn(mark)));

// The button that opens it, by where the rewriting stands: { label, busy }
// (busy: under way, or waiting to be read). Null where there's none: the
// coach's own games, a game with no written review.
export function useRewriteButton(s, player) {
  const duet = useDuet();
  const key = player?.kind === 'student' ? keyOf(duet, s) : '';
  const x = s?.P?.x ?? 0;
  useEffect(() => { loadRewrite(key, x); }, [key, x]);
  const at = useSyncExternalStore(subscribe, () => {
    const job = rewriteOf(key, x);
    return !job ? '' : job.state === 'writing' ? 'writing' : waits(job, s?.mark) ? 'waits' : '';
  });
  if (!key || !s.P.rv) return null;
  if (at === 'writing') return { label: 'Rewriting…', busy: true };
  return at ? { label: 'Read the rewrite', busy: true } : { label: 'Rewrite for this student', busy: false };
}

// s: useSuggestions (components/DuetProvider) of the game; player: the student's card.
export default function RewriteReview({
  s, game, player, onClose,
}) {
  const { state, dispatch } = useStore();
  const duet = useDuet();
  const key = keyOf(duet, s);
  const x = s.P.x;
  const job = useSyncExternalStore(subscribe, () => rewriteOf(key, x));
  const [note, setNote] = useState(() => levelOf(state.settings, player.id));
  const [apiKey, setApiKey] = useState('');
  const [view, setView] = useState('new'); // the new version, laid out | 'edit' | 'old': the original
  const [problem, setProblem] = useState('');
  const box = useRef(null);
  const outside = useRef(false);

  useBackGuard(true, onClose);
  // The keys are the box's while it's open (Esc closes it), and go back where they were.
  useEffect(() => {
    const was = document.activeElement;
    box.current?.focus({ preventScroll: true });
    return () => { if (was?.isConnected) was.focus?.({ preventScroll: true }); };
  }, []);

  const haveKey = Boolean(state.settings.anthropicKey?.trim());
  const error = job?.error ?? null;
  const askKey = !haveKey || error?.code === 'key';
  const writing = job?.state === 'writing';
  const ready = waits(job, s.mark);
  const source = reviewSource(s.records, s.P, s.mark);
  const there = reviewPlace(s.records, s.P, s.mark).text;
  const room = reviewRoom(s.records, s.P, s.mark);
  const long = ready ? job.draft.trim().length : 0;
  const sees = player.profile?.linkedUid ? `${player.name} will see it.` : 'It goes into this game’s review.';

  const keepNote = () => dispatch({ type: 'setLevelNote', playerId: player.id, text: note });
  const write = () => {
    if (ready && job.draft !== job.text && !window.confirm('Write it again? Your own changes to this version will be replaced.')) return;
    keepNote();
    const typed = apiKey.trim();
    if (typed) { dispatch({ type: 'setSettings', settings: { anthropicKey: typed } }); setApiKey(''); }
    setProblem('');
    setView('new');
    startRewrite(key, x, {
      apiKey: typed || state.settings.anthropicKey.trim(),
      ask: askFor({
        review: source, P: s.P, mark: s.mark, game, side: s.P.me, level: note, player, room,
      }),
    });
  };
  const accept = () => {
    const text = withoutName(job.draft, s.names, { title: true });
    // A rewrite accepted before, and not in those words any more: the coach's own changes to it are about to go.
    if (there && rewriteIn(s.mark) && there.trim() !== (job.took ?? '').trim()
      && !window.confirm('This replaces the written review in this game, with any changes you made to it there. Undo brings it back.')) return;
    const r = s.accept('review', { text });
    if (r && !r.took) { setProblem('It couldn’t be saved in the review. Close this and try again.'); return; }
    markUsed(key, x, text);
    onClose();
  };

  const canWrite = Boolean(cleanLevel(note) && (askKey ? apiKey.trim() : true) && source);
  return createPortal(
    <div
      className="modal-overlay rw-overlay"
      onPointerDown={(e) => { outside.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (outside.current && e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => {
        e.stopPropagation(); // the board behind keeps still
        if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      }}
    >
      <div className={`modal rw-box${ready ? ' is-ready' : ''}`} role="dialog" aria-modal="true" aria-labelledby="rw-title" tabIndex={-1} ref={box}>
        <div className="rw-head">
          <h3 id="rw-title">Rewrite for {player.name}</h3>
          <button type="button" className="small ghost rw-close" aria-label="Close" onClick={onClose}>✕</button>
        </div>

        <div className="rw-field">
          <label htmlFor="rw-level">What {player.name} already knows <span className="muted-note">· only you see this</span></label>
          <input
            id="rw-level"
            type="text"
            value={note}
            maxLength={LEVEL_MAX}
            placeholder={LEVEL_EXAMPLE}
            disabled={writing}
            onChange={(e) => setNote(e.target.value)}
            onBlur={keepNote}
          />
        </div>

        {!ready && !writing && (
          <>
            <p className="rw-says">
              Claude puts the written review in words for this reader: the same chess, each idea explained as it comes up.
              You read it and change what you like before any of it goes in the review.
              {there && ' The review you accepted stays as it is until you replace it.'}
            </p>
            {askKey && (
              <div className="rw-field">
                <label htmlFor="rw-key">Claude API key <span className="muted-note">· the one Scan uses</span></label>
                <input id="rw-key" type="password" autoComplete="off" value={apiKey} placeholder={haveKey ? 'Paste a new key' : 'Paste your key'} onChange={(e) => setApiKey(e.target.value)} />
                <a className="setup-link" href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">Get a key ↗</a>
              </div>
            )}
            <p className="muted-note">Billed to your Anthropic API account, apart from your Claude plan. Both players’ names are taken out before it’s sent.</p>
          </>
        )}

        {writing && (
          <div className="rw-progress" role="status">
            <span>{job.part ? 'Claude is writing…' : 'Claude is reading the review…'}</span>
            <div className="rw-bar"><i style={{ width: `${Math.round((job.part || 0.03) * 100)}%` }} /></div>
            <span className="muted-note">This can take a few minutes. You can close this: it carries on, and waits for you beside the written review.</span>
          </div>
        )}

        {ready && (
          <>
            <div className="mode-tabs rw-tabs">
              {[['new', 'New version'], ['edit', 'Edit'], ['old', 'Original']].map(([id, label]) => (
                <button key={id} type="button" className={view === id ? 'active' : undefined} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>
              ))}
            </div>
            {view === 'edit'
              ? <textarea className="rw-text rw-edit" aria-label="The new version" value={job.draft} onChange={(e) => setDraft(key, x, e.target.value)} />
              : <div className="rw-text"><WrittenReview text={view === 'old' ? source : job.draft} /></div>}
            {job.left.length > 0 && (
              <details className="rw-left">
                <summary>{job.left.length === 1 ? 'One sentence was left out: it named' : `${job.left.length} sentences were left out: they named`} chess the original doesn’t have</summary>
                <ul>
                  {/* eslint-disable-next-line react/no-array-index-key */}
                  {job.left.map((l, i) => <li key={i}>{l.text} <span className="muted-note">({l.names.join(', ')})</span></li>)}
                </ul>
              </details>
            )}
            {long > room * 0.9 && (
              <p className={long > room ? 'rw-error' : 'muted-note'} role={long > room ? 'alert' : undefined}>
                {long > room ? `${(long - room).toLocaleString()} characters too long for the review: shorten it in Edit.` : `${long.toLocaleString()} of the ${room.toLocaleString()} characters a review has room for.`}
              </p>
            )}
          </>
        )}

        {(problem || error) && !writing && <p className="rw-error" role="alert">{problem || error.say}</p>}

        <div className="modal-actions rw-actions">
          {writing
            ? <button type="button" onClick={() => cancelRewrite(key)}>Stop</button>
            : <button type="button" className={ready ? undefined : 'primary'} disabled={!canWrite} onClick={write} title={cleanLevel(note) ? undefined : 'Say what this student already knows first'}>{ready ? 'Rewrite again' : 'Rewrite'}</button>}
          {ready && (
            <button type="button" className="primary" disabled={!long || long > room} onClick={accept} title={sees}>
              {there ? 'Replace the written review' : 'Accept this version'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
