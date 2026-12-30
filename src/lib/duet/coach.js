// Who is a coach: the account says Coach, or the library has students in it.
// A student's own app never has either.
//
// One rule, read by both sides of it: who sees Larry-Duet at all
// (components/DuetProvider.jsx), and whose account may hold a coach's private
// notes (lib/cloud/sync.js takes them out of anybody else's).
//
// `me`: the account's profile, or as much as is known of it.
export function isCoachSide(me, players) {
  return me?.role === 'coach' || (players ?? []).some((p) => p?.kind === 'student');
}
