// Who can open this account.
//
// A coach opens a student's account by its name and sees their games and
// openings (links.js); nobody is asked first. An account with students of its
// own has theirs in it as well, so that one is closed: the server's rules
// (firebase/firestore.rules) let nobody open an account whose profile says so.
//
//   closed: true    nobody can open it
//   closed: false   its owner opened it, in Settings → Account; it stays open
//   (not there)     nothing decided: a student's account, open to a coach
//
// A coach's account closes by itself, after a sync, once it's clear that it is
// one (closesItself). None ever opens by itself: a library that's empty for a
// moment, on a new device or after a reset, isn't news about whose it is.
//
// Tests: tests/closed.test.mjs.
import { cloud } from './app';
import { holdsNotes } from '../duet/joining';

// Whether an account closes by itself: `me` its profile (and uid), `library`
// what a sync handed back, `coaches` the accounts it's open to now.
//
// One with students of its own does. But a student who tried "Add student", or
// put a friend in, has a student's card too, and closing theirs would shut
// their coach out. So where somebody already has it open, a card alone isn't
// enough: it takes having picked Coach, or a coach's private notes in it. When
// it's neither, its owner says (Settings → Account).
export function closesItself(me, library, coaches = new Set()) {
  const students = (library?.players ?? []).filter((p) => p?.kind === 'student');
  if (!students.length) return false;
  // A card for the very account it's in is its coach's, left by a shared device.
  if (students.some((p) => p.profile?.linkedUid && p.profile.linkedUid === me?.uid)) return false;
  return !coaches.size || me?.role === 'coach' || holdsNotes(library.settings);
}

const said = (snap) => {
  const closed = snap.exists() ? snap.data().closed : undefined;
  return typeof closed === 'boolean' ? closed : null;
};
const profileAt = (c, uid) => c.firestore.doc(c.db, 'users', uid, 'singletons', 'profile');

// How it stands, now and whenever it changes, on whichever device:
// { closed: true | false | null (nothing decided), role }.
export async function watchClosed(uid, onChange, onError) {
  const c = await cloud();
  if (!c) return () => {};
  return c.firestore.onSnapshot(
    profileAt(c, uid),
    (snap) => onChange({ closed: said(snap), role: (snap.exists() && snap.data().role) || null }),
    onError,
  );
}

// Its owner's choice, which nothing here changes afterwards. (A transaction:
// it goes through or it fails, rather than wait for a connection unsaid.)
export async function chooseClosed(uid, closed) {
  const c = await cloud();
  const at = profileAt(c, uid);
  await c.firestore.runTransaction(c.db, async (tx) => {
    tx.set(at, { closed: Boolean(closed) }, { merge: true });
  });
}

// After a sync, `library` being what that account has: closed now, if it
// should be and nobody has decided. Says how it stands: true, false or null.
export async function settleClosed(uid, library) {
  const c = await cloud();
  const {
    collection, query, where, getDocFromServer, getDocsFromServer, runTransaction,
  } = c.firestore;
  if (!closesItself({ uid }, library)) return null;
  const at = profileAt(c, uid);
  const profile = await getDocFromServer(at);
  if (said(profile) !== null) return said(profile);
  // Asked of the server, not taken from what's on the screen: "nobody has it
  // open" has to be true, not just not known yet.
  const links = await getDocsFromServer(query(collection(c.db, 'links'), where('studentUid', '==', uid)));
  const coaches = new Set(links.docs.map((d) => d.data())
    .filter((l) => l.studentUid === uid && l.status === 'active').map((l) => l.coachUid));
  const me = { ...(profile.exists() ? profile.data() : null), uid };
  if (!closesItself(me, library, coaches)) return null;
  return runTransaction(c.db, async (tx) => {
    const now = said(await tx.get(at));
    if (now !== null) return now; // decided on another device in the meantime
    tx.set(at, { closed: true }, { merge: true });
    return true;
  });
}
