'use strict';
// Economy rules (server side): starting state, grants, caps, daily login streak, quests, purchases, ownership check.
// Numbers are the economy-v2 rules (written out here on purpose: a changed constant must fail this file).
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const E = require('../economy'), S = require('../sim');
const DAY = 86400000, T0 = Date.UTC(2026, 10, 16, 3, 0, 0);          // 10:00 Vietnam time
// every priced / free id is a real character, nothing is both free and priced, all 16 are covered
for (const id of [...E.FREE_CHARS, ...Object.keys(E.PRICES)]) assert(S.CHARS.some((c) => c.id === id), id);
assert.equal(new Set([...E.FREE_CHARS, ...Object.keys(E.PRICES)]).size, S.CHARS.length);
for (const id of E.MUST_OWN) assert(E.PRICES[id] > 0);
// new player
let p = {}; E.ensure(p, T0, 'cat');
assert.equal(p.eco.gold, E.START_GOLD); assert.deepEqual(p.eco.owned, E.FREE_CHARS);
// a player from before the shop keeps the priced character they were using
let old = {}; E.ensure(old, T0, 'fox'); assert(old.eco.owned.includes('fox')); assert(E.canUse(old, 'fox', T0)); assert(!E.canUse(p, 'fox', T0));
assert(E.canUse(p, 'cat', T0)); assert(!E.canUse(p, 'dragon', T0));    // every character with a price must be owned
{ const q = {}; E.ensure(q, T0); E.importUnlocks(q, { got: ['master'], n: 9, dive: 9 }, true, T0); assert(!E.canUse(q, 'dragon', T0), 'a new account cannot claim'); E.matchUnlocks(q, { win: true, diff: 3 }, T0); assert(E.canUse(q, 'dragon', T0) && E.canUse(q, 'hamster', T0) && !E.canUse(q, 'dog', T0));
  const o = {}; E.ensure(o, T0); E.importUnlocks(o, { got: ['dive5', 'nope'], n: 4, dive: 7 }, false, T0); assert(E.canUse(o, 'otter', T0) && !E.canUse(o, 'dog', T0)); E.importUnlocks(o, { got: ['master'] }, false, T0); assert(!E.canUse(o, 'dragon', T0), 'taken over once only'); E.matchUnlocks(o, {}, T0); assert(E.canUse(o, 'dog', T0), 'fifth match'); }
// income (economy v2): local win by bot level, local loss, online win / loss, the daily allowance for unverified matches
assert.deepEqual(E.LOCAL_WIN, [30, 45, 60, 80, 120]); assert.equal(E.LOCAL_LOSS, 12); assert.deepEqual([E.ONLINE_WIN, E.ONLINE_LOSS], [80, 25]); assert.deepEqual([E.LOCAL_DAILY_CAP, E.LOCAL_DAILY_XP], [1000, 500]);
// local grants: too short, then ok, then rate-limited
assert.equal(E.grantLocal(p, { win: true, diff: 3, dur: 10 }, T0).gold, 0);
assert.equal(E.grantLocal(p, { win: true, diff: 3, dur: 120 }, T0).gold, E.LOCAL_WIN[3]);
assert.equal(E.grantLocal(p, { win: true, diff: 3, dur: 120 }, T0 + 5000).gold, 0);
assert.equal(E.grantLocal(p, { win: false, diff: 0, dur: 120 }, T0 + 60000).gold, E.LOCAL_LOSS);
assert.equal(E.grantLocal(p, { win: true, diff: 99, dur: 1e9 }, T0 + 120000).gold, E.LOCAL_WIN[4]);   // bad input is clamped to the top level (challenger)
{ let lv = 0; for (let L = 2; L <= E.levelOf(p.eco.xp); L++) lv += E.levelReward(L).gold; assert(lv > 0, 'a level was reached');   // level rewards pay gold on top
  assert.equal(p.eco.gold, E.START_GOLD + E.LOCAL_WIN[3] + E.LOCAL_WIN[4] + E.LOCAL_LOSS + lv); } assert.equal(E.LOCAL_WIN.length, S.DIFF.length);
// daily cap on local gold; it resets the next day
let q = {}; E.ensure(q, T0, 'cat'); let t = T0, got = 0;
for (let i = 0; i < 40; i++) { t += 60000; got += E.grantLocal(q, { win: true, diff: 3, dur: 100 }, t).gold; }
assert.equal(got, 1000); assert.equal(q.eco.local.gold, 1000); assert.equal(q.eco.local.xp, 500); assert.equal(E.view(q, t).localLeft, 0); assert.equal(E.view(q, t).localXpLeft, 0);
assert.equal(E.grantLocal(q, { win: true, diff: 3, dur: 100 }, t + DAY).gold, E.LOCAL_WIN[3]);
// online grants are not capped
assert.equal(E.grantOnline(q, true, t).gold, 80); assert.equal(E.grantOnline(q, false, t).gold, 25);
// quests: seven a day (four pay gold, all pay diamonds: 5 5 6 5 4 5 4); progress, claim once, not before done, +6 diamonds with the last one, reset next day
const lvGems = (l0, l1) => { let n = 0; for (let L = l0 + 1; L <= l1; L++) n += 10 + 5 * Math.floor(L / 10); return n; };   // diamonds for the levels (l0, l1]
assert.deepEqual(E.QUESTS.map((x) => [x.id, x.key, x.goal, x.reward, x.gems]), [['play3', 'play', 3, 60, 5], ['win2', 'win', 2, 80, 5], ['online1', 'online', 1, 100, 6], ['hard1', 'hard', 1, 120, 5], ['play6', 'play', 6, 0, 4], ['win5', 'win', 5, 0, 5], ['chest1', 'chest', 1, 0, 4]]);
assert.equal(E.GEM_ALL_QUESTS, 6);
let r = {}; E.ensure(r, T0, 'cat');
assert.equal(E.claimQuest(r, 'play3', T0).gold, 0);
E.grantOnline(r, true, T0); E.grantOnline(r, true, T0); E.grantOnline(r, false, T0);
let v = E.view(r, T0); assert.deepEqual(v.quests.map((x) => x.prog), [3, 2, 1, 1, 3, 2, 0]); assert.deepEqual(v.quests.map((x) => [x.reward, x.gems]), [[60, 5], [80, 5], [100, 6], [120, 5], [0, 4], [0, 5], [0, 4]]);
const before = r.eco.gold;
assert.equal(E.claimQuest(r, 'play3', T0).gold, 60); assert.equal(E.claimQuest(r, 'play3', T0).gold, 0); assert.equal(E.claimQuest(r, 'nope', T0).gold, 0);
assert.equal(E.claimQuest(r, 'win2', T0).gold, 80); assert.equal(E.claimQuest(r, 'online1', T0).gold, 100); assert.equal(E.claimQuest(r, 'hard1', T0).gold, 120); assert.equal(r.eco.gold, before + 360); assert.equal(r.eco.gems, 2 * 5 + 10 + 5 + 5 + 6 + 5, 'two online wins, level 2 and four quests');
for (const id of ['play6', 'win5', 'chest1']) { const g = r.eco.gems, c = E.claimQuest(r, id, T0); assert.deepEqual([c.gold, c.gems || 0, r.eco.gems], [0, 0, g], id + ' is not finished yet'); }
v = E.view(r, T0 + DAY); assert(v.quests.every((x) => x.prog === 0 && !x.claimed));
// the "hard" counter: a win against bot level 2 (Khó), 3 or 4, or an online win against people. Not a loss, not an easier bot, not an online room of bots
{ const hard = (f) => { const p = {}; E.ensure(p, T0, 'cat'); f(p); return p.eco.quests.prog.hard || 0; };
  assert.equal(hard((p) => E.grantLocal(p, { win: true, diff: 1, dur: 99 }, T0)), 0); assert.equal(hard((p) => E.grantLocal(p, { win: true, diff: 2, dur: 99 }, T0)), 1); assert.equal(hard((p) => E.grantLocal(p, { win: true, diff: 3, dur: 99 }, T0)), 1); assert.equal(hard((p) => E.grantLocal(p, { win: true, diff: 4, dur: 99 }, T0)), 1);
  assert.equal(hard((p) => E.grantLocal(p, { win: false, diff: 4, dur: 99 }, T0)), 0); assert.equal(hard((p) => E.grantOnline(p, true, T0, { hits: 9, vsBots: false })), 1);
  assert.equal(hard((p) => E.grantOnline(p, false, T0, { hits: 9, vsBots: false })), 0); assert.equal(hard((p) => E.grantOnline(p, true, T0, { hits: 9, vsBots: true })), 0); }
// a whole day: the quests pay 5 + 5 + 6 + 5 + 4 + 5 + 4 diamonds, and whichever quest is claimed last carries the +6 bonus (once)
for (const order of [['play3', 'win2', 'online1', 'hard1', 'play6', 'win5', 'chest1'], ['chest1', 'win5', 'play6', 'hard1', 'online1', 'win2', 'play3']]) {
  const p = {}; E.ensure(p, T0, 'cat'); let t = T0;
  for (let i = 0; i < 5; i++) { t += 60000; E.grantLocal(p, { win: true, diff: 3, dur: 99 }, t); }           // play 5, win 5, hard 5
  assert.equal(E.claimQuest(p, 'play6', t).gems || 0, 0, 'five matches are not six'); assert.equal(E.claimQuest(p, 'online1', t).gold, 0);
  E.grantOnline(p, false, t, { hits: 3, vsBots: false });                                                   // play 6, online 1
  assert.equal(E.claimQuest(p, 'chest1', t).gems || 0, 0, 'no chest opened yet'); p.eco.gold += 225; assert(E.openChest(p, 'c0', 'gold', t, () => 0.5).ok);
  assert.deepEqual(E.view(p, t).quests.map((x) => x.prog), [3, 2, 1, 1, 6, 5, 1]);
  const g0 = p.eco.gold, d0 = p.eco.gems, pay = { play3: [60, 5], win2: [80, 5], online1: [100, 6], hard1: [120, 5], play6: [0, 4], win5: [0, 5], chest1: [0, 4] };
  order.forEach((id, i) => { const c = E.claimQuest(p, id, t), last = i === 6; assert.deepEqual([c.gold, c.gems], [pay[id][0], pay[id][1] + (last ? 6 : 0)], id + ' claimed ' + (last ? 'last' : 'early')); });
  assert.equal(p.eco.gold, g0 + 360); assert.equal(p.eco.gems, d0 + 40, '34 from the seven quests and 6 for finishing all of them');
  for (const id of order) assert.deepEqual([E.claimQuest(p, id, t).gold, p.eco.gems], [0, d0 + 40], 'nothing is paid twice');
  assert(E.view(p, t).quests.every((x) => x.claimed)); assert(E.view(p, t + DAY).quests.every((x) => !x.claimed && x.prog === 0));
}
// daily login: once a day, streak grows on consecutive days, wraps after 7, restarts after a gap
let l = {}; E.ensure(l, T0, 'cat'); const g0 = l.eco.gold; let sum = 0;
assert(E.view(l, T0).login.can); assert.equal(E.view(l, T0).login.reward, E.LOGIN_REWARDS[0]);
assert.deepEqual(E.LOGIN_REWARDS, [50, 60, 70, 80, 100, 120, 200]);
for (let d = 0; d < 8; d++) { const c = E.claimLogin(l, T0 + d * DAY), g = c.gold; assert.equal(c.gems, d === 6 ? 40 : 0, 'forty diamonds on the 7th day only'); assert.equal(g, E.LOGIN_REWARDS[d % 7], 'day ' + d); sum += g; assert.equal(E.claimLogin(l, T0 + d * DAY + 1000).gold, 0); assert(!E.view(l, T0 + d * DAY).login.can); }
assert.equal(l.eco.gold, g0 + sum); assert.equal(l.eco.gems, 40);
assert.equal(E.claimLogin(l, T0 + 10 * DAY).gold, E.LOGIN_REWARDS[0]);   // missed two days: back to day 1
// day boundary is midnight Vietnam time (17:00 UTC)
assert.equal(E.dayOf(Date.UTC(2026, 10, 16, 16, 59)) + 1, E.dayOf(Date.UTC(2026, 10, 16, 17, 1)));
// purchases
let b = {}; E.ensure(b, T0, 'cat');
assert(!E.buyChar(b, 'fox', T0).ok); assert(!E.buyChar(b, 'cat', T0).ok); assert(!E.buyChar(b, 'constructor', T0).ok); assert(!E.buyChar(b, 'nobody', T0).ok);
b.eco.gold = 700; const bought = E.buyChar(b, 'fox', T0); assert(bought.ok); assert.equal(b.eco.gold, 100); assert(E.canUse(b, 'fox', T0)); assert(!E.buyChar(b, 'fox', T0).ok);
assert(b.eco.gold >= 0);
// Gear grants nonnegative bonuses, with a base stat budget for each rarity.
assert.equal(S.GEAR.filter((g) => !g.boss).length, 198); assert.equal(S.GEAR.length, 198 + 108); assert.equal(new Set(S.GEAR.map((g) => g.id)).size, S.GEAR.length);   // boss mode (apply-boss-tests.py): 108 boss-only items assert.equal(S.GEAR_SLOTS.length, 9);
for (const [slot] of S.GEAR_SLOTS) assert.deepEqual([...new Set(S.GEAR.filter((g) => g.slot === slot).map((g) => g.rar))].sort().slice(0, 3), [0, 1, 2], slot);
for (const g of S.GEAR) {
  const v = Object.values(g.mods); assert(v.some(x => x > 0) && v.every(x => x >= 0), g.id);
  assert.equal(v.reduce((x,y)=>x+y,0), [0.75, 1, 1.25, 1.5][g.rar], g.id); assert(g.name && g.desc); assert.equal(g.price, [2100, 7500, 24000, 18000][g.rar], g.id + ' price');
}
// no gear = exactly the old numbers; power 1800 for everyone; best set stays under the cap
for (const c of S.CHARS) { assert.deepEqual(S.charStats(c.id), S.charStats(c.id, [])); assert.equal(S.powerOf(c.id), 1800); }
const best = S.GEAR.filter((g) => g.rar === 2).map((g) => g.id);
assert.equal(S.powerOf('cat',best),1800+Object.values(S.gearMods(best)).reduce((sum,v)=>sum+v,0)*100);
// outfit sets: 6 sets of 5 pieces in 5 different slots; 3 pieces +0.25, 5 pieces +0.5 on the set's stat
assert.equal(S.GEAR_SETS.filter((st) => !st.boss).length, 32); assert.equal(S.GEAR_SETS.length, 32 + 18); for (const st of S.GEAR_SETS) { const ps = S.GEAR.filter((g) => g.set === st.id); assert(ps.length >= 2 && ps.length <= 6, st.id); assert.equal(new Set(ps.map((g) => g.slot)).size, ps.length); assert(S.setTiers(st.id).length >= 1 && S.setTiers(st.id).slice(-1)[0][0] === ps.length, 'the top tier needs the whole set'); assert.equal(new Set(ps.map((g) => g.rar)).size, 1); }
{ const nj = S.GEAR.filter((g) => g.set === 'ninja').map((g) => g.id), raw = (ids) => ids.reduce((a, id) => a + (S.gearById(id).mods.spd || 0), 0);
  assert.equal(S.gearMods(nj.slice(0, 2)).spd, raw(nj.slice(0, 2))); assert.equal(S.gearMods(nj.slice(0, 3)).spd, raw(nj.slice(0, 3)) + 0.25); assert.equal(S.gearMods(nj.slice(0, 5)).spd, raw(nj.slice(0, 5)) + 0.5); assert.equal(S.gearMods(nj).spd, raw(nj) + 0.75);
  assert.deepEqual(S.setBonus(nj).map((b) => [b.id, b.n, b.bonus]), [['ninja', 6, 0.75]]); assert.deepEqual(S.setBonus(['r_light']), []); }
// one item per slot, unknown ids ignored, the stat really moves in the match
assert.equal(S.powerOf('cat', ['r_light', 'r_heavy', 'bogus']), 1900);
assert(S.charStats('cat', ['r_heavy']).power > S.charStats('cat').power); assert.equal(S.charStats('cat', ['r_heavy']).endurance, S.charStats('cat').endurance);
const gm = S.createMatch({ mode: '1v1', points: 11, venue: 0, slots: [{ name: 'a', char: 'cat', ctrl: 'human', gear: ['s_run', 'nope'] }, { name: 'b', char: 'cat', ctrl: 'bot', diff: 1 }] });
assert.deepEqual(gm.athletes[0].gear, ['s_run']); assert(gm.athletes[0].st.speed > gm.athletes[1].st.speed); assert.deepEqual(gm.athletes[1].gear, []);
// ---- buying and wearing
let w = {}; E.ensure(w, T0, 'cat'); w.eco.gold = 5000;
assert(!E.buyGear(w, 'r_pro', T0).ok); assert(!E.buyGear(w, 'bogus', T0).ok); assert(!E.equip(w, 'racket', 'r_light', T0).ok);   // too dear, unknown, not owned
assert(E.buyGear(w, 'r_light', T0).ok); assert.equal(w.eco.gold, 2900); assert(!E.buyGear(w, 'r_light', T0).ok);
assert.deepEqual(E.equipped(w, T0), []); assert.equal(E.view(w, T0).equip.racket, undefined);                 // bought, NOT worn: the player is asked first
assert(E.equip(w, 'racket', 'r_light', T0).ok); assert.deepEqual(E.equipped(w, T0), ['r_light']);            // worn by an ordinary equip (the dialog's "Mặc ngay")
{ const b = E.buyGear(w, 's_run', T0, undefined, true); assert(b.ok && b.worn === true); } assert.deepEqual(E.equipped(w, T0).sort(), ['r_light', 's_run']);   // wear flag (not used by the client)
assert(!E.equip(w, 'shoes', 'r_light', T0).ok); assert(!E.equip(w, 'hat', 's_run', T0).ok);               // wrong slot, unknown slot
assert(E.equip(w, 'racket', null, T0).ok); assert.deepEqual(E.equipped(w, T0), ['s_run']);
assert(E.equip(w, 'racket', 'r_light', T0).ok); w.eco.equip.head = 'h_pro'; assert(!E.equipped(w, T0).includes('h_pro'));   // a forged record entry is not honoured
v = E.view(w, T0); assert.deepEqual(v.items.sort(), ['r_light', 's_run']); assert.equal(v.equip.racket, 'r_light'); assert.equal(w.eco.gold, 800);
{ const x = {}; E.ensure(x, T0, 'cat'); x.eco.gold = 7499; assert(!E.buyGear(x, 'r_heavy', T0).ok); x.eco.gold = 7500; assert(E.buyGear(x, 'r_heavy', T0).ok && x.eco.gold === 0); x.eco.gold = 23999; assert(!E.buyGear(x, 'r_pro', T0).ok); x.eco.gold = 24000; assert(E.buyGear(x, 'r_pro', T0).ok && x.eco.gold === 0); }
// the module must stay private and the server must route every economy change through it
const server = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
assert(!/PUBLIC = new Set\(\[[^\]]*economy/.test(server), 'economy.js must not be served');
for (const h of ['localResult', 'claimLogin', 'claimQuest', 'buyChar', 'buyGear', 'equip', 'wallet']) assert(server.includes(h + '(c'), h);
assert(server.includes('ownedChar(c, msg.char)'));
console.log('PASS economy: start state, grandfathered character, local grants (min length, rate limit, clamped input, daily cap), online grants, seven quests (gold + diamond ones, hard counter, all-quests bonus), login streak, day boundary, purchases, ownership, gear catalogue / stat rules / buying / wearing');

// level rewards: gold and diamonds (10, plus 5 more per ten levels) every level; a free chest: legendary every 10th level, epic at the other 5th levels, common at the remaining even levels (never a rare one); a free chest opens without paying, once
{ const r = (L) => E.levelReward(L); assert.deepEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 35, 50, 100].map((L) => r(L).chest), ['c0', null, 'c0', 'c2', 'c0', null, 'c0', null, 'c3', 'c0', 'c2', 'c3', 'c2', 'c2', 'c3', 'c3']); for (let L = 2; L <= 300; L++) assert.notEqual(r(L).chest, 'c1'); assert(r(2).gold < r(20).gold && r(999).gold === 900);
  assert.deepEqual([2, 9, 10, 11, 19, 20, 29, 30, 57, 100].map((L) => r(L).gems), [10, 10, 15, 15, 15, 20, 20, 25, 35, 60]);
  const z = {}; E.ensure(z, T0, 'cat'); const g0 = z.eco.gold, d0 = z.eco.gems; z.eco.xp = 0; let ups = 0, lg = 0; while (E.levelOf(z.eco.xp) < 5) { const g = E.grantOnline(z, false, T0); ups += g.levelUp; lg += g.levelGold; }
  assert.equal(ups, 4); assert.equal(lg, r(2).gold + r(3).gold + r(4).gold + r(5).gold); assert.deepEqual(z.eco.free, { c0: 2, c2: 1 }); assert.equal(z.eco.gems - d0, 40);
  const v = E.view(z, T0); assert.deepEqual(v.freeChests, { c0: 2, c2: 1 }); assert.equal(v.levelRewards[0].level, 6); assert.equal(v.levelRewards.length, 6);
  assert.deepEqual(v.levelReceipts, [5,4,3,2].map(r));
  assert.deepEqual(E.view(JSON.parse(JSON.stringify(z)),T0).levelReceipts, v.levelReceipts);
  const gold1 = z.eco.gold, gems1 = z.eco.gems, o = E.openChest(z, 'c2', 'free', T0); assert(o.ok && o.spent === 0 && o.pay === 'free' && o.rar >= 1 && o.rar <= 3); assert.equal(z.eco.gems, gems1); assert.equal(z.eco.gold, gold1); assert.equal(z.eco.free.c2, 0);
  assert(!E.openChest(z, 'c2', 'free', T0).ok, 'no second free epic chest'); assert(!E.openChest(z, 'c1', 'free', T0).ok); assert(!E.openChest(z, 'c3', 'free', T0).ok); }
// level diamonds above level 10: the grant's gems = diamonds for the win / title + diamonds of every level reached in that grant
{ const at = (L, off) => { const p = {}; E.ensure(p, T0, 'cat'); p.eco.xp = E.levelXp(L) + off; return p; };
  let p = at(10, -1), d = p.eco.gems, g = E.grantOnline(p, false, T0, { hits: 4, vsBots: false }); assert.deepEqual([g.levelUp, g.gems, p.eco.gems - d], [1, 15, 15], 'level 10 pays fifteen diamonds');
  p = at(20, -1); d = p.eco.gems; g = E.grantOnline(p, true, T0, { hits: 4, vsBots: false }); assert.deepEqual([g.levelUp, g.gems, p.eco.gems - d], [1, 5 + 20, 25], 'level 20: twenty, plus five for the online win');
  p = at(30, -1); d = p.eco.gems; g = E.grantLocal(p, { win: true, champ: true, diff: 4, dur: 99 }, T0); assert.deepEqual([g.levelUp, g.gems, p.eco.gems - d], [1, 25, 25], 'level 30: twenty-five; the title reported by the client pays nothing');
  p = at(9, -1); d = p.eco.gems; g = E.grantOnline(p, true, T0, { hits: 4, vsBots: true }); assert.deepEqual([g.levelUp, g.gems, p.eco.gems - d], [1, 10, 10], 'a room of bots: level diamonds only');
  p = {}; E.ensure(p, T0, 'cat'); p.eco.xp = 39; d = p.eco.gems; g = E.grantOnline(p, true, T0); assert.deepEqual([g.levelUp, g.gems - 5, p.eco.gems - d - 5], [1, lvGems(1, 2), 10]);
  let total = 0; for (let L = 2; L <= 60; L++) total += E.levelReward(L).gems; assert.equal(total, lvGems(1, 60)); assert.equal(total, 59 * 10 + 5 * (10 * (1 + 2 + 3 + 4 + 5) + 6), 'levels 2..60 pay 1370 diamonds'); }
console.log('PASS level rewards (gold, 10 + 5 * floor(L/10) diamonds, free chests) and free chest opening');
// grants carry levelGems: the diamonds of the levels reached in that grant, separate from the win / title diamonds inside gems
{ const at = (L) => { const p = {}; E.ensure(p, T0, "cat"); p.eco.xp = E.levelXp(L) - 1; return p; };
  let g = E.grantOnline(at(20), true, T0, { hits: 4, vsBots: false }); assert.deepEqual([g.levelGems, g.gems], [20, 25]);
  g = E.grantOnline(at(20), true, T0, { hits: 4, vsBots: true }); assert.deepEqual([g.levelGems, g.gems], [20, 20]);
  g = E.grantLocal(at(30), { win: true, champ: true, diff: 4, dur: 99 }, T0); assert.deepEqual([g.levelGems, g.gems], [25, 25]);
  const p = {}; E.ensure(p, T0, "cat"); g = E.grantLocal(p, { win: true, diff: 0, dur: 99 }, T0); assert.deepEqual([g.levelGems, g.gems, g.levelUp], [0, 0, 0]); g = E.grantOnline(p, false, T0); assert.deepEqual([g.levelGems, g.gems], [0, 0]); }
console.log("PASS grants report levelGems");
