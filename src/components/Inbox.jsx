import React, { useEffect, useState } from 'react';
import { useStore } from '../store';
import { cloudConfigured } from '../lib/cloud/config';
import { watchAuth } from '../lib/cloud/auth';
import {
  watchInbox, acceptDelivery, dismissDelivery, markRead, applyDelivery, arrivingOpenings, joinParts, deliveryIds,
  isLesson, isAnyLesson, lessonTaken, lessonPositions, lessonName, lessonPlan, takenByLessonApp,
} from '../lib/cloud/share';
import { watchStudentLinks, endLink } from '../lib/cloud/links';
import { BellIcon, CheckIcon } from './Icons';
import { useCloud } from '../lib/cloud/useCloud';
import { unseenStudentGames, gameSummary } from '../lib/cloud/gameLink';
import { openPlayerCard } from '../lib/openPlayer';
import { unseenReviews } from '../lib/cloud/reviews';
import { openGameReview } from '../lib/openGameReview';
import { openReview } from './ReviewReader';

const stamp = (t) => {
  const ms = t?.toMillis ? t.toMillis() : t;
  return ms ? new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
};

// A link is live the instant a coach opens it — there's nothing to approve,
// so the only thing worth flagging here is one this device hasn't shown
// yet. Purely local: it doesn't gate access, it just stops the bell nagging
// about a coach the student has already seen.
const SEEN_KEY = 'repertoire-lab-seen-links';
const readSeen = () => {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]')); } catch { return new Set(); }
};
const markSeen = (ids) => {
  try {
    const seen = readSeen();
    ids.forEach((id) => seen.add(id));
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
  } catch { /* private browsing, storage full — not worth failing over */ }
};

const plural = (n, noun, many = `${noun}s`) => `${n} ${n === 1 ? noun : many}`;

// What a lesson says in the bell. Its own summary is written for an app from
// before lessons ("…reload to update"), which this one isn't. Until it's
// taken, it says what taking it would do: new positions, changes to ones the
// coach sent before, and any it leaves out because a position of yours
// already has that id (lessonPlan in share.js).
const lessonLine = (d, savedPositions, taken) => {
  const name = `“${lessonName(d.lesson)}”`;
  const all = lessonPositions(d);
  if (taken) return `${name} · ${lessonWhat(all)} for your Board Editor`;
  const { add, update, skipped } = lessonPlan(savedPositions, d);
  const parts = [];
  if (add.length) {
    parts.push(update.length
      ? `${add.every((p) => p.drill) ? plural(add.length, 'new study', 'new studies') : plural(add.length, 'new position')} for your Board Editor`
      : `${lessonWhat(add)} for your Board Editor`);
  }
  if (update.length) {
    parts.push(`changes to ${add.length ? update.length : plural(update.length, 'position')} you already have`);
  }
  if (skipped.length) {
    const one = skipped.length === 1;
    parts.push(`${skipped.length} left out, as ${one ? 'it' : 'they'} would replace ${one ? 'a position' : 'positions'} of yours`);
  }
  return [name, ...parts].join(' · ');
};

// "2 studies", "2 studies and 1 position", "3 positions": what a lesson holds.
// A study is a position with a line recorded on it (the Move Trainer's), to
// play from memory.
const lessonWhat = (list) => {
  const drills = list.filter((p) => p.drill).length;
  const rest = list.length - drills;
  if (!drills) return plural(rest, 'position');
  return rest ? `${plural(drills, 'study', 'studies')} and ${plural(rest, 'position')}` : plural(drills, 'study', 'studies');
};

// The first drill of a lesson that's here to play, if it has one.
const firstDrillOf = (d, savedPositions) => {
  const have = new Set((savedPositions ?? []).map((p) => p.id));
  return lessonPositions(d).find((p) => p.drill && have.has(p.id)) ?? null;
};

// The bell, and what's behind it. Anything a coach has sent, or a new coach
// link opened on this account, shows up here without the student doing
// anything — no file to find, no import to run, and nothing to approve.
export default function Inbox() {
  const { state, dispatch } = useStore();
  const cloud = useCloud();
  const [uid, setUid] = useState(null);
  const [items, setItems] = useState([]);
  const [links, setLinks] = useState([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    if (!cloudConfigured) return undefined;
    let stop = () => {};
    watchAuth((u) => setUid(u?.uid ?? null)).then((fn) => { stop = fn; });
    return () => stop();
  }, []);

  useEffect(() => {
    if (!uid) { setItems([]); setLinks([]); return undefined; }
    let stopInbox = () => {};
    let stopLinks = () => {};
    watchInbox(uid, setItems).then((fn) => { stopInbox = fn; });
    watchStudentLinks(uid, setLinks).then((fn) => { stopLinks = fn; });
    return () => { stopInbox(); stopLinks(); };
  }, [uid]);

  if (!cloudConfigured || !uid) return null;

  // A game from a coach this account is linked to is applied on its own, by
  // the sync — it doesn't wait here to be clicked, and it doesn't ring the
  // bell. A game from anyone else does wait: it's a stranger offering to put
  // something in this account, and that's the student's call.
  // (A closed account has none, whoever opened it before it was: lib/cloud/closed.)
  const activeCoaches = new Set(cloud.closed ? [] : links.filter((l) => l.status === 'active').map((l) => l.coachUid));
  const shut = Boolean(cloud.closed && cloud.closedLive);
  const hasStudents = (state?.players ?? []).some((p) => p.kind === 'student');
  // A coach's review (v2) is never offered for accepting: it's applied from a
  // linked coach, and one from anyone else is simply not shown.
  // A big send comes in parts, and is one thing here (joinParts).
  const shown = joinParts(items.filter((d) => !(d.kind === 'game' && (activeCoaches.has(d.fromUid) || d.v === 2))));
  // A game counts as taken only when the student took it here — see
  // eligibleGameDelivery: the sender can write acceptedAt themselves. A lesson
  // counts once an app that knows lessons took it, or once there's nothing in
  // it left to take (lessonTaken): an app from before lessons stamps
  // acceptedAt on one while keeping none of it, and after updating, that
  // student should find it still waiting. A lesson from a newer app than this
  // one waits until this one updates.
  const taken = (d) => {
    if (d.kind === 'game') return cloud.isGameConsented(d.id);
    if (isLesson(d)) return lessonTaken(d, state?.savedPositions);
    if (isAnyLesson(d)) return takenByLessonApp(d);
    return Boolean(d.acceptedAt);
  };
  const waiting = shown.filter((d) => !taken(d) && !d.dismissedAt);
  // The coach's side of the bell: games linked students added since the coach
  // last opened their card.
  const studentGames = unseenStudentGames(state?.players);
  // The student's side: a coach's review of one of their games, or new notes
  // on a game a coach typed in for them — until they read it.
  const reviews = unseenReviews(state?.players);
  const seen = readSeen();
  const newLinks = links.filter((l) => !seen.has(l.id));
  const count = waiting.length + newLinks.length + studentGames.length + reviews.length;

  const accept = async (delivery) => {
    setBusy(delivery.id);
    try {
      // A game is applied by the sync, the same careful way a linked coach's
      // is (see gameLink.js) — accepting just says yes to it.
      if (delivery.kind === 'game') {
        cloud.acceptGameDelivery(delivery.id);
        return;
      }
      // Merged with the same rules as everything else: the student's own
      // progress on lines they already had is never rolled back. A lesson's
      // positions go into the Board Editor, filed under its name.
      dispatch({ type: 'hydrate', state: applyDelivery(state, delivery) });
      await Promise.all(deliveryIds(delivery).map((id) => acceptDelivery(id, { lesson: isLesson(delivery) })));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <button
        className={`nav-icon${count ? ' has-unread' : ''}`}
        title={count ? `${count} waiting` : 'Nothing new'}
        aria-label={count ? `Inbox, ${count} waiting` : 'Inbox'}
        onClick={() => {
          setOpen((o) => !o);
          waiting.filter((d) => !d.readAt).flatMap(deliveryIds).forEach((id) => markRead(id).catch(() => {}));
          if (links.length) markSeen(links.map((l) => l.id));
          // (The server's rules may have been published since it was asked.)
          if (cloud.closed && !shut) cloud.askClosedLive();
        }}
      >
        <BellIcon size={17} />
        {count > 0 && <span className="unread-dot">{count > 9 ? '9+' : count}</span>}
      </button>

      {open && (
        <div className="viewer-overlay" onClick={() => setOpen(false)}>
          <div className="modal inbox-modal" onClick={(e) => e.stopPropagation()}>
            <div className="page-head"><h2>Sent to you</h2></div>

            {links.map((l) => (
              <div key={l.id} className={`inbox-item${seen.has(l.id) ? ' done' : ' unread'}`}>
                <div className="inbox-head">
                  <strong>{l.coachName || 'A coach'}</strong>
                  {!shut && <span className="practiced-pill"><CheckIcon size={12} /> Linked</span>}
                </div>
                <div className="muted-note">
                  {shut
                    ? 'Opened your account before it was closed. They can’t see anything in it now, or add anything to it.'
                    : `Can see your games, repertoire${hasStudents ? ', ratings and students' : ' and ratings'}, and can add games to your Games — marked
                  “Added by …”. Can't change anything you've edited, or delete anything. Until you end it.`}
                </div>
                <div className="settings-row">
                  <button
                    className="small ghost"
                    disabled={busy === l.id}
                    onClick={async () => {
                      if (!shut && !window.confirm(`Stop letting ${l.coachName || 'this coach'} see your account?`)) return;
                      setBusy(l.id);
                      try { await endLink(l.id); } finally { setBusy(null); }
                    }}
                  >
                    {shut ? 'Remove' : 'End link'}
                  </button>
                </div>
              </div>
            ))}

            {studentGames.map(({ card, game, at }) => (
              <div key={game.id} className="inbox-item unread">
                <div className="inbox-head">
                  <strong>{card.name}</strong>
                  <span className="muted-note">added a game · {new Date(at).toLocaleDateString()}</span>
                </div>
                <div className="muted-note">{gameSummary(game)} · {game.moves.length} moves</div>
                <div className="settings-row">
                  <button className="primary small" onClick={() => { setOpen(false); openPlayerCard(card); }}>
                    Open
                  </button>
                  <button
                    className="small ghost"
                    onClick={() => dispatch({ type: 'markLinkedGamesSeen', cardId: card.id })}
                  >
                    Mark seen
                  </button>
                </div>
              </div>
            ))}

            {reviews.map((r) => (
              <div key={`${r.gameId}:${r.coachUid}`} className="inbox-item unread">
                <div className="inbox-head">
                  {/* From Game Review: said plainly, and opened there. */}
                  <strong>{r.analyzed ? (r.again ? 'Analysis updated' : 'Your game has been analyzed') : (r.by || 'Your coach')}</strong>
                  <span className="muted-note">
                    {r.analyzed
                      ? `${r.by || 'Your coach'} · ${new Date(r.at).toLocaleDateString()}`
                      : `${r.kind === 'own' ? 'added notes to' : 'reviewed'} your game · ${new Date(r.at).toLocaleDateString()}`}
                  </span>
                </div>
                <div className="muted-note">{r.name}</div>
                <div className="settings-row">
                  <button
                    className="primary small"
                    onClick={() => {
                      setOpen(false);
                      if (r.analyzed) openGameReview({ playerId: r.sectionId, gameId: r.gameId });
                      else openReview({ gameId: r.gameId, coachUid: r.coachUid });
                    }}
                  >
                    {r.analyzed ? 'Open in Game Review' : 'Read'}
                  </button>
                  <button
                    className="small ghost"
                    onClick={() => dispatch({
                      type: 'markReviewSeen', gameId: r.gameId, coachUid: r.coachUid, rev: r.rev,
                    })}
                  >
                    Mark seen
                  </button>
                </div>
              </div>
            ))}

            {shown.length === 0 && links.length === 0 && studentGames.length === 0 && reviews.length === 0 && (
              <p className="hint">
                Nothing yet. When a coach sends you an opening, a new line or a lesson, it lands here.
              </p>
            )}
            {shown.map((d) => {
              const done = taken(d);
              // A lesson from a newer app: its own summary says to update,
              // and there's nothing here to press but Not now.
              const newer = isAnyLesson(d) && !isLesson(d);
              let line = d.summary;
              if (isLesson(d)) line = lessonLine(d, state?.savedPositions, done);
              // Only changes to positions they already have: say Update, not Add.
              const updateOnly = isLesson(d) && !done && lessonPlan(state?.savedPositions, d).add.length === 0;
              // Lines for their repertoire: said plainly — a new variation,
              // then, once added, where it is and a way to practise it.
              const lines = d.kind !== 'game' && !isAnyLesson(d) ? linesIn(d) : null;
              const landing = lines && done ? landingOf(state, d) : null;
              const headline = !lines ? null
                : done
                  ? `${lines.count === 1 ? 'A variation has' : `${lines.count} variations have`} been added to your repertoire`
                  : `${lines.count === 1 ? 'New variation' : `${lines.count} new variations`} for your repertoire`;
              return (
                <div key={d.id} className={`inbox-item${done ? ' done' : ''}`}>
                  <div className="inbox-head">
                    <strong>{headline ?? (d.fromName || 'A coach')}</strong>
                    <span className="muted-note">{headline ? `${d.fromName || 'Your coach'} · ${stamp(d.sentAt)}` : stamp(d.sentAt)}</span>
                  </div>
                  <div className="muted-note">{line}</div>
                  {d.message && <p className="inbox-message">“{d.message}”</p>}
                  <div className="settings-row">
                    {done && landing ? (
                      <>
                        <button className="primary small" onClick={() => { setOpen(false); openLine({ ...landing, practice: false }); }}>
                          Go check it out
                        </button>
                        <button className="small" onClick={() => { setOpen(false); openLine({ ...landing, practice: true }); }}>
                          Practice it
                        </button>
                      </>
                    ) : done && isLesson(d) && firstDrillOf(d, state?.savedPositions) ? (
                      <>
                        <button
                          className="primary small"
                          onClick={() => { setOpen(false); openPosition(firstDrillOf(d, state?.savedPositions).id); }}
                        >
                          Practise “{lessonName(d.lesson)}”
                        </button>
                        <span className="muted-note">In your Board Editor</span>
                      </>
                    ) : done ? (
                      <span className="practiced-pill">
                        {d.kind === 'game' && 'Adding to your Games…'}
                        {isAnyLesson(d) && `In your Board Editor — Saved positions, “${lessonName(d.lesson)}”`}
                        {d.kind !== 'game' && !isAnyLesson(d) && 'Added to your repertoire'}
                      </span>
                    ) : (
                      <>
                        {!newer && (
                          <button
                            className="primary"
                            disabled={busy === d.id}
                            onClick={() => accept(d)}
                          >
                            {busy === d.id ? 'Adding…' : (() => {
                              if (d.kind === 'game') return 'Add to my Games';
                              if (updateOnly) return 'Update my positions';
                              return isLesson(d) ? 'Add to my positions' : 'Add to my repertoire';
                            })()}
                          </button>
                        )}
                        <button className="small ghost" onClick={() => deliveryIds(d).forEach((id) => dismissDelivery(id))}>
                          Not now
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
            <div className="modal-actions">
              <button onClick={() => setOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// The lines in a delivery of repertoire: how many, for the headline.
function linesIn(d) {
  const openings = Array.isArray(d?.openings) ? d.openings : [];
  let count = 0;
  for (const o of openings) for (const c of o.chapters ?? []) count += c.variations?.length ?? 0;
  return count > 0 ? { count } : null;
}

// Where those lines are now in the student's repertoire (a delivery keeps its
// ids on the way in, or takes the ones here — lib/cloud/share applyDelivery):
// the first chapter they went into, and the line itself when there's one.
function landingOf(state, d) {
  for (const o of arrivingOpenings(state, d)) {
    const opening = state?.openings?.find((x) => x.id === o.id);
    for (const c of o.chapters ?? []) {
      const chapter = opening?.chapters?.find((x) => x.id === c.id);
      if (!chapter) continue;
      const ids = (c.variations ?? []).map((v) => v.id);
      const here = ids.filter((id) => chapter.variations?.some((v) => v.id === id));
      return {
        openingId: opening.id, chapterId: chapter.id, variationId: here.length === 1 ? here[0] : null,
      };
    }
  }
  return null;
}

// App opens it (the chapter, or practice on those lines): asked for the way
// the other screens are, so the bell needs nothing of App's.
function openLine(detail) {
  window.dispatchEvent(new CustomEvent('repertoire-open-line', { detail }));
}

// …and a saved position in the Board Editor: a drill opens there to be played.
function openPosition(positionId) {
  window.dispatchEvent(new CustomEvent('repertoire-open-position', { detail: { positionId } }));
}
