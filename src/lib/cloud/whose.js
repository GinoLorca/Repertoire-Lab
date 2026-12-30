// Whose library this is.
//
// Each sync stamps the library it hands back with a generation (syncGen: see
// baselineFor in sync.js), and the generation names the account it was for, so
// a library says whose it is wherever it turns up. The marker in the browser's
// storage (OWNER_KEY) is one for every window: with a second one still open,
// or the app closed before its new library was saved, it says the next
// person's while the library is still the last one's, and all of that went
// into the next person's account.
//
// Plain module: tests/sync-next-person.test.mjs.

// The account a library was last synced with, or null: never synced, or not
// since libraries started saying so.
export const accountOf = (state) => /^(.+):[^:]*$/.exec(state?.syncGen ?? '')?.[1] ?? null;

// A generation for that account's library. One made here — a reset, a restore
// from a file — is still that person's: their settings are still in it.
export const generation = (account, name) => (account ? `${account}:${name}` : name);
