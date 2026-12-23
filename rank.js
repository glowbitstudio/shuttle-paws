'use strict';
// Ranked rules as pure functions (no server, no storage). Server only: not in the list of public files. Every number lives in RANK / MM /
// REWARD / FIRST / SERIES_PAY / BOT. Decided 2026-12-23 unless marked (own choice).
const RANK = {
  ladders: ['s', 'd', 't'],                                                     // Đơn 1v1, Đôi 2v2, 3v3 loại dần: a rating each
  start: 1000, floor: 0, kNew: 40, kNewMatches: 20, k: 24, scale: 400,
  bands: [['dong', 'Đồng', 0], ['bac', 'Bạc', 1000], ['vang', 'Vàng', 1200], ['bachkim', 'Bạch kim', 1400], ['kimcuong', 'Kim cương', 1600], ['caothu', 'Cao thủ', 1800], ['thachdau', 'Thách đấu', 2000]],
  // streaks: the 3rd / 4th / 5th and later wins in a row pay 50 / 100 / 200 % more, never more; from the 4th loss in a row a loss costs 10 % less.
  // Only matches without a bot build or break a streak, and it counts for nothing while placing or while K is still 40. The size goes with
  // season.keep: with 10 / 20 / 30 % and only 35 % kept nobody of 300 simulated players got to Cao thủ within a month (tools/reach-sim.js)
  winBonus: [0, 0, 0, 0.5, 1, 2], lossEase: [0, 0, 0, 0, 0.1],
  bot: { k: 0.5, ceil: 1599, aDay: 5 },                                         // half the change; a win with a bot on court never lifts above max(1599, best Elo of the season reached against people); 5 counted matches a day and ladder
  leaver: { mate: 0.5, lock: [2, 10, 30] },                                     // the partner of a leaver loses half; minutes without ranked after the 1st / 2nd / 3rd+ exit of a day
  party: { maxBands: 1, high: 5, premade: 50 },                                 // any ranked 2v2 team, invited or put together by the system: at most maxBands apart, and from band `high` (Cao thủ) up only among themselves. premade: Elo an invited pair counts extra against a random pair
  season: { keep: 0.35, rewardMin: 5, boardMin: 10, payBy: 'hi' },               // hidden starting Elo of a new season = 1000 + keep x the distance; matches needed for the season reward (= placement finished) / the leaderboard (10: own choice); payBy: 'hi' = the best band of the season (approved 2026-11-25), 'r' = the band it ended in
  // placement (owner 2026-12-23): the first n matches of every season and ladder. The band is hidden until they are played. A bigger K, no
  // streak bonus. floor: the lowest Elo after the last of them, by the band LAST season ended in (Đồng..Thách đấu); nobody starts over
  place: { n: 5, kNew: 100, k: 100, floor: [0, 0, 1000, 1200, 1400, 1400, 1400], newBand: 1 },   // k: a clean 5-0 brings last season's Thách đấu straight to Kim cương. kNew: accounts with fewer than kNewMatches matches ever. newBand: what a new account counts as in the 2v2 team rule
  sameFoe: 5,                                                                   // from the 6th match of a day against the same people nothing is won or lost (own choice, against trading wins)
};
// matchmaking windows in seconds (own choice inside "ask for a bot after 45-60 s", "mix after 30 s"): same kind, close -> same kind, wide -> other kind -> anyone -> bot
const MM = {
  s: { elo0: 100, pow0: 100, step: 5, eloStep: 50, powStep: 100, any: 45, bot: 45 },
  t: { elo0: 100, pow0: 100, step: 5, eloStep: 50, powStep: 100, any: 60, bot: 60 },
  d: { elo0: 100, pow0: 100, step: 5, eloStep: 50, powStep: 100, mix: 30, any: 60, bot: 60 },
};
const windowAt = (lad, wait) => { const M = MM[lad], n = Math.floor(wait / M.step); return wait >= M.any ? { elo: Infinity, pow: Infinity, mix: true } : { elo: M.elo0 + n * M.eloStep, pow: M.pow0 + n * M.powStep, mix: M.mix === undefined || wait >= M.mix }; };
const bandNo = (r) => { let n = 0; RANK.bands.forEach((b, i) => { if (r >= b[2]) n = i; }); return n; };
const placing = (p) => p.n < RANK.place.n;
// the band a player counts as: his own, while placing the one last season ended in (new accounts: place.newBand)
const bandOf = (p) => (!placing(p) ? bandNo(p.r) : p.lb === null || p.lb === undefined ? RANK.place.newBand : p.lb);
// may players of these two bands (bandOf) be a ranked 2v2 team? null = yes, else the reason. The server asks this at the invitation, at joining and
// again at every "find match" (somebody may have been promoted in between), and the matchmaker asks it for random partners. Casual rooms never ask it.
function partyBlock(a, b) { const P = RANK.party; return (a >= P.high) !== (b >= P.high) ? 'high' : Math.abs(a - b) > P.maxBands ? 'gap' : null; }
const expected = (a, b) => 1 / (1 + Math.pow(10, (b - a) / RANK.scale));
const kOf = (p) => (placing(p) ? (p.tot < RANK.kNewMatches ? RANK.place.kNew : RANK.place.k) : p.tot < RANK.kNewMatches ? RANK.kNew : RANK.k);
// r Elo (kept from the clients while placing) · n w l counted matches of this season · tot counted matches ever · lb band last season ended in (null: none yet) ·
// str streak (+wins, -losses) · hi best Elo since the placement (0 before: the reward band) · hiP best Elo reached in a match without bots ·
// last five results, newest last ('T' won, 'B' lost, 'b' behind it = with a bot)
const fresh = () => ({ r: RANK.start, n: 0, w: 0, l: 0, tot: 0, lb: null, str: 0, hi: 0, hiP: RANK.start, last: [], bot: { d: 0, n: 0 }, foe: { d: 0, m: {} } });
const foeDone = (p, o) => !!(o.foes && o.foes.length && p.foe.d === o.day && o.foes.every((id) => (p.foe.m[id] || 0) >= RANK.sameFoe));
const botDone = (p, o) => !!(o.bots && p.bot.d === o.day && p.bot.n >= RANK.bot.aDay);
// what one player's record gains or loses. mine / theirs: rating of the two sides (2v2: averages). o: { win, k, bots: any bot on court, day, foes: [ids], left, mateLeft }
// 2v2 "same change for both": pass k = the mean of both players' K; only streak, bot limits and the floor are personal
function change(p, mine, theirs, o) {
  const E = expected(mine, theirs), K = o.k || kOf(p);
  if (o.left) return Math.max(-Math.max(1, Math.round(K * E * (o.bots ? RANK.bot.k : 1))), RANK.floor - p.r);   // whoever leaves loses, whatever the match does
  if (foeDone(p, o) || botDone(p, o)) return 0;
  let d = K * ((o.win ? 1 : 0) - E);
  if (o.bots) {
    d *= RANK.bot.k; if (d > 0) d = Math.min(d, Math.max(0, Math.max(RANK.bot.ceil, p.hiP) - p.r));
  } else if (!placing(p) && kOf(p) <= RANK.k) {
    if (d > 0) d *= 1 + RANK.winBonus[Math.min(RANK.winBonus.length - 1, Math.max(0, p.str) + 1)];
    else d *= 1 - RANK.lossEase[Math.min(RANK.lossEase.length - 1, Math.max(0, -p.str) + 1)];
  }
  if (d < 0 && o.mateLeft) d *= RANK.leaver.mate;
  d = Math.round(d); if (d === 0 && !o.bots) d = o.win ? 1 : -1;
  return Math.max(d, RANK.floor - p.r);
}
// write a finished match into the record. Returns { from, to: bands before and after, reveal: the placement has just ended, lift: Elo added by the floor }.
// A match that changes nothing (sixth bot match of the day, sixth against the same people) counts for nothing: not as a placement match, not for the reward
function apply(p, d, o) {
  const b0 = bandNo(p.r), win = !!(o.win && !o.left), idle = !o.left && (foeDone(p, o) || botDone(p, o)), was = placing(p); let lift = 0;
  if (!idle) {
    p.r = Math.max(RANK.floor, p.r + d); p.n++; p.tot++; if (win) p.w++; else p.l++;
    if (was && !placing(p) && p.lb !== null) { const f = RANK.place.floor[p.lb]; if (p.r < f) { lift = f - p.r; p.r = f; } }
    if (!o.bots) { p.str = win ? Math.max(0, p.str) + 1 : Math.min(0, p.str) - 1; p.hiP = Math.max(p.hiP, p.r); }
    if (!placing(p)) p.hi = Math.max(p.hi, p.r);
    p.last.push((win ? 'T' : 'B') + (o.bots ? 'b' : '')); if (p.last.length > 5) p.last.shift();
  }
  if (o.bots) { if (p.bot.d !== o.day) p.bot = { d: o.day, n: 0 }; p.bot.n++; }
  if (o.foes && o.foes.length) { if (p.foe.d !== o.day) p.foe = { d: o.day, m: {} }; for (const id of o.foes) p.foe.m[id] = (p.foe.m[id] || 0) + 1; }
  return { from: b0, to: bandNo(p.r), reveal: was && !placing(p), lift, idle };
}
// a new month. A ladder whose placement was finished: the hidden Elo keeps season.keep of its distance to 1000, the band it ended in is remembered (floor,
// team rule), five placement matches again. A ladder not played, or left in the middle of the placement, keeps its Elo and the band of before.
function softReset(p) {
  const done = !placing(p), r = done ? Math.round(RANK.start + (p.r - RANK.start) * RANK.season.keep) : p.r;
  return Object.assign(fresh(), { r, hiP: r, tot: p.tot, lb: done ? bandNo(p.r) : p.lb });
}

// season reward by the best band of the season in that ladder, one line per band Đồng..Thách đấu: [gold, diamonds, chest (c0 Thường, c1 Hiếm)].
// All three ladders are paid; a ladder pays only with >= season.rewardMin matches in it. Sized for +100..230 diamonds a week together with
// the tournaments and the boss of the day (DESIGN.md section 8: about 41 a week for a regular player, 247 for somebody who wins everything).
const REWARD = {
  s: [[100, 4], [200, 10], [300, 16], [400, 22], [500, 27, 'c0'], [700, 32, 'c0'], [900, 38, 'c1']],
  d: [[80, 3], [160, 8], [240, 13], [320, 18], [400, 22, 'c0'], [560, 26, 'c0'], [720, 30, 'c1']],
  t: [[120, 5], [240, 12], [360, 19], [480, 26], [600, 32, 'c0'], [840, 38, 'c0'], [1080, 45, 'c1']],
};
const FIRST = [0, 3, 5, 8, 12, 18, 25];                                         // diamonds, once per account and ladder, first time a band is reached (counted from the 5th match on, like the season reward)
const firstPay = (paid, hi) => { let g = 0; for (let b = (paid | 0) + 1; b <= bandNo(hi); b++) g += FIRST[b]; return g; };

// ---- which bot for which Elo. Steps of bot strength (sim.js botRow) with the Elo each STARTS with, per gear group: the same bot is harder to
// beat when both sides wear strong gear. On the server every step has a rating of its own per ladder and group that moves with its results
// against people (k), at most `drift` away from here and never below a weaker step.
// Numbers: scripted players under online rules (tools/calib-player.js, 100 matches a cell; relaxed = 1000, steady = 1240, skilled = 1760).
// Above the strongest step they can beat the numbers are a guess until real matches move them.
const BOT = {
  k: 8, drift: 300, groups: [2300, 3000, 3300],                                 // power below 2300 / 2300-2999 / 3000-3299 / from 3300
  lv: [0, 0.25, 0.4, 0.5, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.25, 1.5, 2, 3, 4],
  elo: [                                                                        // tools/fit-bots.py, then corrected with tools/verify-bots.js (the bot dressed as the server does it)
    [300, 450, 600, 710, 850, 930, 1010, 1100, 1190, 1295, 1400, 1550, 1700, 1755, 1810, 1980, 2160, 2450, 2800, 3100],     // no gear on either side
    [330, 480, 630, 740, 920, 990, 1090, 1200, 1310, 1420, 1550, 1720, 1850, 1900, 1950, 2090, 2270, 2560, 2910, 3210],    // a full Hiem set +0 and +5
    [420, 570, 720, 840, 990, 1190, 1340, 1500, 1660, 1840, 1980, 2110, 2230, 2270, 2310, 2420, 2600, 2890, 3240, 3540],    // full Huyen thoai +5, Su thi +10
    [420, 570, 720, 840, 1000, 1210, 1370, 1550, 1750, 1930, 2080, 2200, 2320, 2350, 2380, 2490, 2670, 2960, 3310, 3610],   // full Huyen thoai +10
  ],
};
const botGroup = (power) => { let g = 0; for (const p of BOT.groups) if (power >= p) g++; return Math.min(g, BOT.elo.length - 1); };
const botElo = (R, g, i) => (R && R[i] !== undefined ? R[i] : BOT.elo[g][i]);
const botStep = (elo, R, g) => { let b = 0; for (let i = 1; i < BOT.lv.length; i++) if (Math.abs(botElo(R, g, i) - elo) < Math.abs(botElo(R, g, b) - elo)) b = i; return b; };
function botMoves(R0, g, i, elo, personWon) {   // after a match between people of `elo` and bots of step i
  const R = BOT.lv.map((x, j) => botElo(R0, g, j)), s = BOT.elo[g][i];
  R[i] = Math.min(s + BOT.drift, Math.max(s - BOT.drift, R[i] - BOT.k * ((personWon ? 1 : 0) - expected(elo, R[i]))));
  for (let j = 0; j < R.length; j++) R[j] = j < i ? Math.min(R[j], R[i]) : Math.max(R[j], R[i]);   // the step that moved pushes the ones it passes: weaker never rates above stronger
  return R.map((x) => Math.round(x * 100) / 100);
}

// ---- who meets whom. Q: units { size 1|2, elo, pow, band (of a single player), at (s) }, now (s). Returns [sideA, sideB] (lists of units) or null. The oldest unit is
// served first, the longer wait of the two sides decides the window.
const mean = (us, k) => us.reduce((s, u) => s + u[k] * u.size, 0) / us.reduce((s, u) => s + u.size, 0);
function find(lad, Q0, now) {
  const Q = Q0.slice().sort((a, b) => a.at - b.at);
  const ok = (A, B) => { const w = windowAt(lad, now - Math.min(...A.concat(B).map((u) => u.at))), e = Math.abs(mean(A, 'elo') - mean(B, 'elo')), p = Math.abs(mean(A, 'pow') - mean(B, 'pow')); return e <= w.elo && p <= w.pow ? e + p * 0.3 : Infinity; };
  const best = (A, list) => { let b = null, s = Infinity; for (const c of list) { const v = ok(A, [c]); if (v < s) { s = v; b = c; } } return b; };
  if (lad !== 'd') { for (const a of Q) { const b = best([a], Q.filter((c) => c !== a)); if (b) return [[a], [b]]; } return null; }
  const P = Q.filter((u) => u.size === 2), S = Q.filter((u) => u.size === 1), mates = (x, y) => !partyBlock(x.band, y.band);
  for (const a of Q) {
    const w = windowAt(lad, now - a.at), near = S.filter((x) => x !== a && Math.abs(x.elo - a.elo) <= w.elo && Math.abs(x.pow - a.pow) <= w.pow).sort((x, y) => Math.abs(x.elo - a.elo) - Math.abs(y.elo - a.elo)).slice(0, 7);
    if (a.size === 2) {
      const b = best([a], P.filter((c) => c !== a)); if (b) return [[a], [b]];
      if (w.mix) for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) if (mates(near[i], near[j]) && ok([a], [near[i], near[j]]) < Infinity) return [[a], [near[i], near[j]]];
    } else {
      let b = null, s = Infinity;   // four solos: the fairest split in which every pair of partners is allowed
      for (let i = 0; i < near.length; i++) if (mates(a, near[i])) for (let j = 0; j < near.length; j++) for (let k = j + 1; k < near.length; k++) if (j !== i && k !== i && mates(near[j], near[k])) { const v = Math.abs(a.elo + near[i].elo - near[j].elo - near[k].elo) / 2; if (v < s) { s = v; b = [[a, near[i]], [near[j], near[k]]]; } }
      if (b) return b;
      if (w.mix) for (const x of near) if (mates(a, x)) { const c = best([a, x], P); if (c) return [[a, x], [c]]; }
    }
  }
  return null;
}
module.exports = { RANK, MM, REWARD, FIRST, BOT, firstPay, botGroup, botElo, botStep, botMoves, windowAt, bandNo, bandOf, placing, partyBlock, expected, kOf, fresh, foeDone, botDone, change, apply, softReset, find };
