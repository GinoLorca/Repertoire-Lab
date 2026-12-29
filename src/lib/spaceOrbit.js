// Outer Space's sky, the sums (Chess Arcade 657890f, outer-space-earth.js and outer-space-sky.js, as they are there): where the
// space station is at a moment, how far Earth has turned, where the sun stands, how much of the moon is lit. Plain
// arithmetic, no page: the sky (spaceSky.js) and its Earth (spaceEarth.worker.js, in a worker) both use it.
// The station's orbit moved on to a moment (ms): the point under it as a unit vector (x to 0 N 0 E, y to 90 E, z north), its
// height in km and that point's latitude and longitude. o = the published orbit (osTle). Two-body motion with the drift
// Earth's bulge gives it: within about 20 km for days, which is far finer than anyone can see here.
export function osOrbitAt(o, ms){
  const D = Math.PI / 180, day = (ms - o.t) / 864e5, n = o.n * 2 * Math.PI, a = Math.cbrt(398600.4418 / (n / 86400) ** 2);
  const si = Math.sin(o.i * D), ci = Math.cos(o.i * D), k = 1.5 * 1.08262668e-3 * (6378.137 / (a * (1 - o.e * o.e))) ** 2 * n;
  const node = o.node * D - k * ci * day, M = o.m * D + n * day + o.nd * 2 * Math.PI * day * day;
  const u = o.w * D + k * (2 - 2.5 * si * si) * day + M + 2 * o.e * Math.sin(M) + 1.25 * o.e * o.e * Math.sin(2 * M);
  const turn = node - osTurn(ms), cu = Math.cos(u), su = Math.sin(u);
  const p = [Math.cos(turn) * cu - Math.sin(turn) * su * ci, Math.sin(turn) * cu + Math.cos(turn) * su * ci, su * si];
  const lat = Math.atan2(p[2], Math.hypot(p[0], p[1]) * .99330562);      // (on the real, slightly flat Earth)
  return { p, lat:lat / D, lon:Math.atan2(p[1], p[0]) / D, km:a * (1 - o.e * Math.cos(M)) - 6378.137 * (1 - .00335281 * Math.sin(lat) ** 2) };
}
// how far Earth has turned, in radians (sidereal time at Greenwich)
export function osTurn(ms){ return (280.46061837 + 360.98564736629 * (ms / 864e5 + 2440587.5 - 2451545)) % 360 * Math.PI / 180; }
// where the sun stands straight overhead, as a unit vector in the same frame
export function osSunAt(ms){
  const D = Math.PI / 180, d = ms / 864e5 + 2440587.5 - 2451545, g = (357.528 + .9856003 * d) * D;
  const l = (280.46 + .9856474 * d + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * D, e = 23.439 * D, t = osTurn(ms);
  const x = Math.cos(l), y = Math.cos(e) * Math.sin(l);
  return [Math.cos(t) * x + Math.sin(t) * y, Math.cos(t) * y - Math.sin(t) * x, Math.sin(e) * Math.sin(l)];
}
// the two published lines of an orbit read into numbers; null when they aren't the station's
export function osTle(text){
  const l = String(text).split(/\r?\n/).map((s)=> s.trimEnd()), a = l.find((s)=> s.startsWith('1 25544')), b = l.find((s)=> s.startsWith('2 25544'));
  if(!a || !b || a.length < 62 || b.length < 62) return null;
  const y = +a.slice(18, 20), o = { t:Date.UTC(y < 57 ? 2000 + y : 1900 + y, 0, 1) + (+a.slice(20, 32) - 1) * 864e5, nd:+a.slice(33, 43),
    i:+b.slice(8, 16), node:+b.slice(17, 25), e:+('.' + b.slice(26, 33).trim()), w:+b.slice(34, 42), m:+b.slice(43, 51), n:+b.slice(52, 63) };
  return Object.values(o).every(Number.isFinite) && o.i > 45 && o.i < 58 && o.n > 14 && o.n < 17 && o.e < .05 ? o : null;
}


// the moon as it is tonight: NASA's map of its near side, lit from where the sun stands
export function osMoonAt(ms){      // how far it has gone from the sun, in degrees: 0 new, 90 half (growing), 180 full, 270 half (shrinking)
  const D = Math.PI / 180, d = ms / 864e5 + 2440587.5 - 2451545, m = (134.963 + 13.064993 * d) * D, s = (357.529 + .98560028 * d) * D, e = (297.85 + 12.19074912 * d), f = e * D;
  return ((e + 6.289 * Math.sin(m) - 2.1 * Math.sin(s) + 1.274 * Math.sin(2 * f - m) + .658 * Math.sin(2 * f) + .214 * Math.sin(2 * m) - .11 * Math.sin(f)) % 360 + 360) % 360;
}
