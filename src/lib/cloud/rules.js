// Whether the server's rules are the ones this app was written for.
//
// firebase/firestore.rules is published by hand (README), and until it is, the
// server goes by the ones from before, without a word to anybody. So the rules
// answer to their own name (match /rules/{name}), which older ones refuse.
import { cloud } from './app';

export const RULES = '2026-12-30';

// true, false, or null: couldn't ask.
export async function rulesLive() {
  try {
    const c = await cloud();
    await c.firestore.getDocFromServer(c.firestore.doc(c.db, 'rules', RULES));
    return true;
  } catch (err) {
    return err?.code === 'permission-denied' ? false : null;
  }
}
