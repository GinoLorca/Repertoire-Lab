import {
  useCallback, useEffect, useRef, useState,
} from 'react';
import {
  closesItself, watchClosed, settleClosed, chooseClosed,
} from './closed';
import { rulesLive } from './rules';
import { accountOf } from './whose';
import { holdsNotes } from '../duet/joining';

const NOTHING = { uid: null, closed: null, role: null };

// Who can open the account that's signed in here (closed.js), for the sync
// engine (useCloud.js), the bell and Settings → Account.
//
//   known    it has been read (or couldn't be, with no connection)
//   closed   true | false | null: nothing decided
//   live     whether the server goes by it yet (rules.js): true | false | null
export function useClosed(user) {
  const uid = user?.uid ?? null;
  const [profile, setProfile] = useState(NOTHING);
  const [live, setLive] = useState(null);
  // For settle, which runs after a sync rather than on a change here.
  const here = useRef(null);
  here.current = uid;
  const now = useRef(NOTHING); // the profile
  const last = useRef(null); // the library as the last sync handed it back
  const asked = useRef('');

  useEffect(() => {
    if (!uid) return undefined;
    let gone = false;
    let stop = () => {};
    // Can't be read: what was known stands.
    const unread = () => { if (!gone) setProfile((p) => (p.uid === uid ? p : { ...NOTHING, uid })); };
    const heard = (x) => { if (!gone) { now.current = { uid, ...x }; setProfile(now.current); } };
    watchClosed(uid, heard, unread)
      .then((fn) => { if (gone) fn(); else stop = fn; })
      .catch(unread);
    return () => { gone = true; stop(); now.current = NOTHING; setProfile(NOTHING); };
  }, [uid]);
  const known = uid != null && profile.uid === uid;
  const closed = known ? profile.closed : null;

  // (Asked with no connection, what was known stands.)
  const askLive = useCallback(() => rulesLive().then((x) => { if (x !== null) setLive(x); }), []);
  useEffect(() => { if (closed) askLive(); }, [closed, askLive]);

  // After a sync, with the library it handed back, which says itself whose it
  // is (whose.js); and with none, when who has the account open changed. The
  // server is asked only when the answer can be another one than last time.
  const settle = useCallback(async (library) => {
    if (library) last.current = library; else asked.current = '';
    const who = accountOf(last.current);
    if (!who || who !== here.current || !closesItself({ uid: who }, last.current)) return;
    if (now.current.uid === who && now.current.closed !== null) return; // decided
    const key = `${who} ${now.current.role} ${holdsNotes(last.current.settings)}`;
    if (asked.current === key) return;
    asked.current = key;
    try { await settleClosed(who, last.current); } catch { asked.current = ''; } // after the next sync
  }, []);

  const choose = useCallback((value) => chooseClosed(uid, value), [uid]);

  return {
    known, closed, live, settle, choose, askLive,
  };
}
