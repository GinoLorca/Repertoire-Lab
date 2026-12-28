import React, { useMemo, useState } from 'react';
import { useStore, uid } from '../store';
import { useBackGuard } from '../lib/backGuard';
import { findByScreenName } from '../lib/cloud/profile';
import {
  sendLines, sendProblem, describePayload, subsetOf, lineIdsUnder, tickState, studentAccountName,
} from '../lib/cloud/share';
import {
  giveSources, giveInto, asGiven, nameMentions,
} from '../lib/give';
import NameQuestion from './NameQuestion';
import { SendIcon, CheckIcon } from './Icons';

// A checkbox that can also say "some of this".
function Tick({ state, onChange, label, sub }) {
  return (
    <label className={`pick-row pick-${state}`}>
      <input
        type="checkbox"
        checked={state === 'all'}
        ref={(el) => { if (el) el.indeterminate = state === 'some'; }}
        onChange={() => onChange(state !== 'all')}
      />
      <span className="pick-label">{label}</span>
      {sub && <span className="muted-note">{sub}</span>}
    </label>
  );
}

// The card an account is on, in your Coaches Corner: the one linked to it, or
// the one with its name (and not linked to somebody else's).
function cardOf(players, who) {
  const students = (players ?? []).filter((p) => p.kind === 'student');
  const named = String(who?.name ?? '').trim().toLowerCase();
  return (who?.uid && students.find((p) => p.profile?.linkedUid === who.uid))
    || (named && students.find((p) => studentAccountName(p).toLowerCase() === named
      && (!who.uid || !p.profile?.linkedUid)))
    || null;
}

const some = (names, most = 4) => (names.length <= most ? names.join(', ')
  : `${names.slice(0, most).join(', ')} and ${names.length - most} more`);

// Hand-picking what a student gets, and sending it to their app.
//
// From whose repertoire is asked first: what's been built for them, your own,
// or another student's — the guides that worked for one are where the next one
// starts. What goes from yours or another student's is copied into this
// student's repertoire here as well (unless that's unticked), and it's that
// copy their app gets, so the two stay the same lines from then on. What the
// copy takes and leaves is lib/give.js: never anyone's progress or stars, and
// never another student's name without asking.
//
// The unit a coach thinks in changes week to week — a whole opening, one
// chapter, or the three lines they got wrong on Saturday — so every level
// ticks, and a parent shows a dash when only part of it is chosen. Chapters
// start collapsed: a coach with 833 lines shouldn't have to scroll past them
// to find the one they mean.
// `openings`: just these, whosever they are — the Library's Send buttons.
// `preselectAll` is for the caller that already means "this one": the Send
// button on an opening in the Library arrives with everything ticked and the
// tree open, so it's one press to send — but narrowing to two chapters is
// still just unticking the rest.
export default function SendToStudent({
  openings: given = null, from, student = null, savedScreenName, onSaveScreenName, onClose,
  preselectAll = false,
}) {
  const { state, dispatch } = useStore();
  const [name, setName] = useState(savedScreenName ?? '');
  const [found, setFound] = useState(null);
  // Whose card this goes to, if it's anybody's.
  const card = student ?? cardOf(state.players, found ?? { name });

  // An empty opening — no chapters, or chapters with no lines — has nothing to
  // send. Ticking it would send a title and a student would get a notification
  // for nothing, so it never reaches the list. Half-built courses and the
  // odd stray one nobody remembers making both fall out here.
  const sources = useMemo(() => {
    if (!given) return giveSources(state.openings, state.players, student?.id ?? null);
    const id = given[0]?.ownerId ?? null;
    const owner = id === null ? null : state.players.find((p) => p.id === id);
    return [{ id, name: owner?.name ?? null, openings: given.filter((o) => lineIdsUnder(o).length > 0) }];
  }, [given, state.openings, state.players, student?.id]);
  const [fromId, setFromId] = useState(() => sources[0]?.id ?? null);
  const source = sources.find((x) => x.id === fromId) ?? sources[0] ?? { id: null, name: null, openings: [] };
  const { openings } = source;
  const own = Boolean(card) && source.id === card.id; // built for them already
  const [chosen, setChosen] = useState(
    () => new Set(preselectAll ? openings.flatMap(lineIdsUnder) : []),
  );
  const [open, setOpen] = useState(
    () => new Set(preselectAll && openings.length === 1 ? [openings[0].id] : []),
  );
  const [message, setMessage] = useState('');
  const [step, setStep] = useState('idle'); // idle | looking | sending
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(null); // what went, once it has
  // Another student's name in what would go: where, while that's being asked,
  // and the answer (null: not asked) — good for these lines, asked again for others.
  const [asking, setAsking] = useState(null);
  const [answer, setAnswer] = useState(null);
  useBackGuard(true, asking ? () => setAsking(null) : onClose);

  const picked = useMemo(() => subsetOf(openings, chosen), [openings, chosen]);
  const nothingPicked = picked.length === 0;

  // The copy on their card: what of it is new there, and what they have in
  // another version — theirs kept, unless you say these replace it.
  const [copy, setCopy] = useState(true);
  const [replace, setReplace] = useState(false);
  const copying = Boolean(card) && !own && copy;
  const names = useMemo(
    () => (source.name && card && !own ? { was: source.name, now: card.name } : null),
    [source.name, card?.name, own],
  );
  const copyOf = (extra) => giveInto(state.openings, {
    to: card.id, variationIds: picked.flatMap(lineIdsUnder), replace, names, ...extra,
  }, uid);
  const there = useMemo(() => {
    if (!copying || !picked.length) return null;
    const by = { new: [], same: [], differs: [] };
    for (const l of copyOf().lines) by[l.was].push(l.name);
    return by;
  }, [copying, picked, state.openings, card?.id, names]);

  const setMany = (ids, on) => {
    setAnswer(null);
    setChosen((prev) => {
      const next = new Set(prev);
      for (const id of ids) { if (on) next.add(id); else next.delete(id); }
      return next;
    });
  };

  const look = async (silent = false) => {
    setError(null);
    if (!name.trim()) { if (!silent) setError('Type their account name.'); return null; }
    setStep('looking');
    try {
      const who = await findByScreenName(name);
      setStep('idle');
      if (!who) {
        setError(`Nobody is using “${name.trim()}”. It's the account name in their Settings → Account.`);
        return null;
      }
      if (who.uid === from.uid) { setError('That’s your own account name.'); return null; }
      setFound(who);
      onSaveScreenName?.(who.name);
      return who;
    } catch (err) {
      setStep('idle');
      setError(`Couldn’t look that name up: ${sendProblem(err)}`);
      return null;
    }
  };

  // `swap`: this student's name in place of the other one's — true or false
  // once it's been asked, null until then.
  const send = async (swap = answer) => {
    const who = found ?? await look();
    if (!who) return;
    const made = copying ? copyOf({ swap: swap === true }) : null;
    // Their copy, from their repertoire here. Without one, the lines as they
    // are — less anything personal, when they're another student's.
    let going = picked;
    if (made) going = subsetOf(made.openings.filter((o) => o.ownerId === card.id), new Set(made.lines.map((l) => l.to)));
    else if (source.id !== null && !own) going = asGiven(picked, { names, swap: swap === true });
    if (swap === null && source.name && !own) {
      const mentions = nameMentions(going, source.name, card?.name);
      if (mentions.length) { setAsking(mentions); return; }
    }
    setStep('sending');
    setError(null);
    // On the card first: whatever happens on the way to their app, it's here.
    if (made) {
      dispatch({
        type: 'giveLines', to: card.id, variationIds: picked.flatMap(lineIdsUnder), replace, names, swap: swap === true, ids: made.ids,
      });
    }
    try {
      const went = await sendLines({ to: who, from, openings: going, message });
      setSent({ summary: describePayload(going), name: who.name, parts: went.length, card: made ? card : null });
    } catch (err) {
      setError(made
        ? `It’s in ${card.name}’s repertoire here, but it didn’t reach their app: ${sendProblem(err)}`
        : `It didn’t reach ${card?.name ?? who.name}’s app: ${sendProblem(err)}`);
    } finally {
      setStep('idle');
    }
  };

  if (sent) {
    return (
      <div className="viewer-overlay" onClick={onClose}>
        <div className="modal" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
          <div className="page-head"><h2><CheckIcon size={18} /> Sent</h2></div>
          <p className="hint">
            <strong>{sent.summary}</strong> sent to <strong>{sent.name}</strong>. It’s waiting under the
            bell in their app — they tap it and it’s in their repertoire. Nothing they’ve already
            learned is reset.
          </p>
          {sent.parts > 1 && (
            <p className="hint">It was too big for one send, so it went in {sent.parts} parts. The bell shows them as one.</p>
          )}
          {sent.card && <p className="hint">There’s a copy in {sent.card.name}’s repertoire here too.</p>}
          <div className="modal-actions">
            {sent.card && (
              <button
                onClick={() => {
                  onClose();
                  window.dispatchEvent(new CustomEvent('repertoire-open-library', { detail: sent.card.id }));
                }}
              >
                Open their repertoire
              </button>
            )}
            <button className="primary" onClick={onClose}>Done</button>
          </div>
        </div>
      </div>
    );
  }

  if (asking) {
    const settle = (swap) => { setAsking(null); setAnswer(swap); send(swap); };
    return (
      <div className="viewer-overlay" onClick={() => setAsking(null)}>
        <NameQuestion
          mentions={asking}
          was={source.name}
          now={names ? [names.now] : []}
          sending
          onBack={() => setAsking(null)}
          onKeep={() => settle(false)}
          onSwap={() => settle(true)}
        />
      </div>
    );
  }

  // Said where there was a choice of whose.
  let whose = '';
  if (sources.length > 1) whose = source.id === null ? ' from your repertoire' : ` from ${source.name}’s${own ? ' own' : ''}`;

  return (
    <div className="viewer-overlay" onClick={onClose}>
      <div className="modal send-modal" onClick={(e) => e.stopPropagation()}>
        <div className="send-body">
          <div className="page-head">
            <h2>Send to {card?.name ?? 'a student'}</h2>
          </div>

          <div className="settings-row">
            <span className="muted-note">Their account name</span>
            <input
              value={name}
              onChange={(e) => { setName(e.target.value); setFound(null); }}
              placeholder="e.g. wavy-jr"
              style={{ maxWidth: 220 }}
            />
            <button onClick={() => look()} disabled={step !== 'idle'}>
              {step === 'looking' ? 'Checking…' : 'Check'}
            </button>
            {found && <span className="practiced-pill"><CheckIcon size={12} /> {found.name}</span>}
          </div>
          {savedScreenName && !found && (
            <p className="hint">Saved from last time — press Send and it’ll check before it goes.</p>
          )}

          {!given && sources.length > 1 && (
            <label className="curate-from send-from">
              From
              <select
                value={source.id ?? ''}
                onChange={(e) => { setFromId(e.target.value || null); setAnswer(null); setReplace(false); }}
              >
                {sources.map((x) => (
                  <option key={x.id ?? ''} value={x.id ?? ''}>
                    {x.id === null ? 'My repertoire' : `${x.name}’s${x.own ? ' own' : ''}`}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="pick-tree">
            {openings.length === 0 && (
              <p className="hint">No openings to send yet. Build one in the Library first.</p>
            )}
            {openings.map((opening) => {
              const openingLines = lineIdsUnder(opening);
              const openingState = tickState(openingLines, chosen);
              const isOpen = open.has(opening.id);
              return (
                <div key={opening.id} className="pick-opening">
                  <div className="pick-head">
                    <button
                      className="collapse-btn"
                      aria-label={isOpen ? 'Collapse' : 'Expand'}
                      onClick={() => setOpen((p) => {
                        const next = new Set(p);
                        if (next.has(opening.id)) next.delete(opening.id); else next.add(opening.id);
                        return next;
                      })}
                    >
                      {isOpen ? '▾' : '▸'}
                    </button>
                    <Tick
                      state={openingState}
                      onChange={(on) => setMany(openingLines, on)}
                      label={opening.name}
                      sub={`${opening.chapters.length} chapter${opening.chapters.length === 1 ? '' : 's'} · ${openingLines.length} line${openingLines.length === 1 ? '' : 's'}`}
                    />
                  </div>

                  {isOpen && opening.chapters.map((chapter) => {
                    const chapterLines = lineIdsUnder(chapter);
                    const chapterOpen = open.has(chapter.id);
                    return (
                      <div key={chapter.id} className="pick-chapter">
                        <div className="pick-head">
                          <button
                            className="collapse-btn"
                            aria-label={chapterOpen ? 'Collapse' : 'Expand'}
                            onClick={() => setOpen((p) => {
                              const next = new Set(p);
                              if (next.has(chapter.id)) next.delete(chapter.id); else next.add(chapter.id);
                              return next;
                            })}
                          >
                            {chapterOpen ? '▾' : '▸'}
                          </button>
                          <Tick
                            state={tickState(chapterLines, chosen)}
                            onChange={(on) => setMany(chapterLines, on)}
                            label={chapter.name}
                            sub={`${chapterLines.length} line${chapterLines.length === 1 ? '' : 's'}`}
                          />
                        </div>
                        {chapterOpen && (chapter.variations ?? []).map((v) => (
                          <div key={v.id} className="pick-line">
                            <Tick
                              state={chosen.has(v.id) ? 'all' : 'none'}
                              onChange={(on) => setMany([v.id], on)}
                              label={v.name}
                              sub={`${v.startFen ? 'From position · ' : ''}${(v.moves ?? []).slice(0, 6).join(' ')}`}
                            />
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>

          {card && !own && openings.length > 0 && (
            <div className="send-copy">
              <label className="give-app">
                <input
                  type="checkbox"
                  checked={copy}
                  onChange={(e) => { setCopy(e.target.checked); setAnswer(null); }}
                />
                <span>
                  Also put a copy in {card.name}’s repertoire here
                  {there && (
                    <span className="send-copy-count">
                      {[there.new.length && `${there.new.length} new`,
                        (there.same.length + there.differs.length) && `${there.same.length + there.differs.length} already there`,
                      ].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </span>
              </label>
              {there?.differs.length > 0 && (
                <div className="send-differs" role="radiogroup" aria-label="Lines they have in another version">
                  <p>
                    {there.differs.length === 1 ? 'One is' : `${there.differs.length} are`} already there with other notes or
                    moves: {some(there.differs)}. Their app gets the version you choose.
                  </p>
                  <label>
                    <input type="radio" name="send-differs" checked={!replace} onChange={() => { setReplace(false); setAnswer(null); }} />
                    Keep {card.name}’s
                  </label>
                  <label>
                    <input type="radio" name="send-differs" checked={replace} onChange={() => { setReplace(true); setAnswer(null); }} />
                    Replace with these
                  </label>
                </div>
              )}
            </div>
          )}

          <label className="field-row" style={{ marginTop: 6 }}>
            <span>Message <span className="muted-note">— what this is about</span></span>
            <textarea
              rows={2}
              value={message}
              maxLength={500}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="e.g. Here's the Jobava line from today — drill the 4.Nb5 sideline before Saturday."
            />
          </label>
        </div>

        {/* What stopped it is said right by the button that was pressed: both
            stay on screen while the rest of this scrolls. */}
        <div className="send-foot">
          {error && <p className="hint" role="alert">{error}</p>}
          <div className="modal-actions">
            <span className="muted-note send-sum">
              {nothingPicked ? 'Nothing picked yet' : `Sending ${describePayload(picked)}${whose}`}
            </span>
            <button onClick={onClose}>Cancel</button>
            <button
              className="primary"
              disabled={nothingPicked || step !== 'idle'}
              onClick={() => send()}
            >
              {step === 'sending' ? 'Sending…' : <><SendIcon size={15} /> Send</>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
