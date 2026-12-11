'use strict';
// Chests, diamonds and shards under the economy-v2 rules: chest prices and drop tables, whole-item and shard drops (also for items
// not owned yet), the guarantee after ten chests, crafting and upgrading with the item's own shards only (universal shards are gone:
// old balances are paid out in gold, packs are closed, spare chest shards turn into gold), item shards for diamonds or gold, sets for
// diamonds, diamond sources and their limits. The tables are written out here on purpose, not read from economy.js.
const assert = require('node:assert/strict'), S = require('../sim'), E = require('../economy');
const T0 = Date.UTC(2026, 10, 18, 3), DAY = 86400000;
const P = () => { const p = { secret: 's', name: 'a', wins: 0, played: 0 }; E.ensure(p, T0); return p; };
const lcg = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const seq = (...a) => () => { assert(a.length, 'the chest asked for more random numbers than expected'); return a.shift(); };   // openChest draws twice: the drop row, then the item
const ofRar = (r) => S.GEAR.filter((g) => g.rar === r && !g.boss) /* boss mode (apply-boss-tests.py): what a chest can hold - boss items never */, sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const lvGems = (l0, l1) => { let n = 0; for (let L = l0 + 1; L <= l1; L++) n += 10 + 5 * Math.floor(L / 10); return n; };
const CHEST = {
  c0: { gold: 225, gems: 0, drops: [[8, 'item', 0], [2, 'item', 1], [70, 'shards', 0, 5], [20, 'shards', 1, 3]] },
  c1: { gold: 1500, gems: 90, drops: [[8, 'item', 1], [2, 'item', 2], [25, 'shards', 0, 10], [50, 'shards', 1, 5], [15, 'shards', 2, 3]] },
  c2: { gold: 0, gems: 300, drops: [[4, 'item', 2], [2, 'item', 3], [25, 'shards', 1, 10], [54, 'shards', 2, 3], [15, 'shards', 3, 3]] },
  c3: { gold: 0, gems: 900, drops: [[5, 'item', 3], [3, 'item', 2], [32, 'shards', 2, 10], [60, 'shards', 3, 9]] },
};
const DRY = 0.999, ITEM = 0;   // first random number: the last row of every table is shards, the first row is a whole item of the chest's own rarity
assert.deepEqual(ofRar(0).length + ',' + ofRar(1).length + ',' + ofRar(2).length + ',' + ofRar(3).length, '41,71,63,23');

// ---- the tables and prices
{ assert.equal(E.CHESTS.length, 4); assert.equal(E.CHEST_PITY, 10);
  for (const c of E.CHESTS) { const t = CHEST[c.id]; assert.deepEqual([c.gold, c.gems, c.drops], [t.gold, t.gems, t.drops], c.id); assert.equal(t.drops.reduce((a, d) => a + d[0], 0), 100, c.id + ' chances add up to 100'); assert.equal(t.drops[0][1], 'item');
    assert.deepEqual(c.odds, [0, 1, 2, 3].map((r) => t.drops.filter((d) => d[2] === r).reduce((a, d) => a + d[0], 0))); assert.deepEqual(c.itemOdds, [0, 1, 2, 3].map((r) => t.drops.filter((d) => d[2] === r && d[1] === 'item').reduce((a, d) => a + d[0], 0))); assert.equal(c.pity, 10); }
  const v = E.view(P(), T0); assert.equal(v.chests.length, 4); assert.equal(v.gems, 0); assert.deepEqual(v.pity, {}); }
// ---- payment
{ const p = P(); p.eco.gold = 224; assert(!E.openChest(p, 'c0', 'gold', T0).ok, 'not enough gold'); assert.equal(p.eco.gold, 224); p.eco.gold = 225;
  let r = E.openChest(p, 'c0', 'gold', T0, seq(ITEM, 0)); assert(r.ok && p.eco.gold === 0 && r.spent === 225 && r.pay === 'gold' && r.kind === 'item' && p.eco.items.includes(r.item));
  assert(!Object.values(p.eco.equip).includes(r.item), 'a chest item is not worn by itself');
  assert(!E.openChest(p, 'c0', 'gems', T0).ok, 'common chest is gold only'); assert(!E.openChest(p, 'c2', 'gold', T0).ok, 'epic chest is diamonds only'); assert(!E.openChest(p, 'c3', 'gold', T0).ok); assert(!E.openChest(p, 'zz', 'gold', T0).ok);
  p.eco.gold = 1499; assert(!E.openChest(p, 'c1', 'gold', T0).ok); p.eco.gold = 1500; assert(E.openChest(p, 'c1', 'gold', T0, lcg(3)).ok && p.eco.gold === 0);
  p.eco.gems = 89; assert(!E.openChest(p, 'c1', 'gems', T0).ok); p.eco.gems = 90; assert(E.openChest(p, 'c1', 'gems', T0, lcg(4)).ok && p.eco.gems === 0);
  p.eco.gems = 299; assert(!E.openChest(p, 'c2', 'gems', T0).ok); p.eco.gems = 300; r = E.openChest(p, 'c2', 'gems', T0, seq(ITEM, 0.3)); assert(r.ok && r.rar === 2 && r.spent === 300 && p.eco.gems === 0);
  p.eco.gems = 899; assert(!E.openChest(p, 'c3', 'gems', T0).ok); p.eco.gems = 900; r = E.openChest(p, 'c3', 'gems', T0, seq(ITEM, 0.3)); assert(r.ok && r.rar === 3 && r.kind === 'item' && p.eco.gems === 0);
  assert(!E.openChest(p, 'c0', 'free', T0).ok, 'no free chest waiting'); p.eco.free = { c3: 1 }; r = E.openChest(p, 'c3', 'free', T0, lcg(9)); assert(r.ok && r.spent === 0 && p.eco.free.c3 === 0 && p.eco.gems === 0 && p.eco.gold === 0); }
// ---- every row of every table comes out as often as stated (fresh accounts, so neither the guarantee nor ownership interferes)
for (const id of ['c0', 'c1', 'c2', 'c3']) {
  const t = CHEST[id], n = t.drops.map(() => 0), rnd = lcg(77 + id.charCodeAt(1)), N = 4000;
  for (let i = 0; i < N; i++) { const p = P(); p.eco.gold = 5000; p.eco.gems = 5000; const r = E.openChest(p, id, t.gold ? 'gold' : 'gems', T0, rnd); assert(r.ok);
    const k = t.drops.findIndex((d) => d[1] === r.kind && d[2] === r.rar); assert(k >= 0, id + ' gave ' + JSON.stringify(r)); n[k]++;
    if (r.kind === 'item') { assert.deepEqual([p.eco.items, sum(p.eco.sh), r.dup, r.shards], [[r.item], 0, false, 0]); assert.equal(S.gearById(r.item).rar, r.rar); }
    else { assert.deepEqual([p.eco.items, p.eco.sh, r.shards, r.owned, r.have, r.craft], [[], { [r.item]: t.drops[k][3] }, t.drops[k][3], false, t.drops[k][3], [30, 40, 50, 60][r.rar]]); assert.equal(S.gearById(r.item).rar, r.rar); } }
  t.drops.forEach((d, k) => assert(Math.abs(n[k] / N * 100 - d[0]) < 3, id + ' row ' + JSON.stringify(d) + ': ' + (n[k] / N * 100).toFixed(1) + '%'));
}
// ---- a whole item: one the player does not have while one of that rarity exists, otherwise the shards that build it (30 / 40 / 50 / 60) for an owned one
{ const all = ofRar(0), miss = all[17];
  for (const r2 of [0, 0.5, DRY]) { const p = P(); p.eco.gold = 225; p.eco.items = all.filter((g) => g !== miss).map((g) => g.id); const r = E.openChest(p, 'c0', 'gold', T0, seq(ITEM, r2));
    assert.deepEqual([r.kind, r.item, r.dup, r.shards, r.owned], ['item', miss.id, false, 0, true], 'the one missing common item'); assert.equal(p.eco.items.length, all.length); assert.equal(sum(p.eco.sh), 0); }
  for (const r2 of [0, 0.5, DRY]) { const p = P(); p.eco.gold = 225; p.eco.items = all.map((g) => g.id); const r = E.openChest(p, 'c0', 'gold', T0, seq(ITEM, r2)), want = all[Math.min(all.length - 1, Math.floor(r2 * all.length))].id;
    assert.deepEqual([r.kind, r.item, r.dup, r.shards, r.have], ['item', want, true, 30, 30], 'nothing new left: the thirty shards that build a common item'); assert.deepEqual(p.eco.sh, { [want]: 30 }); assert.equal(p.eco.items.length, all.length); assert.equal(p.eco.shards, 0); }
  // the second row of the common chest is a whole RARE item
  const p = P(); p.eco.gold = 225; const r = E.openChest(p, 'c0', 'gold', T0, seq(0.09, 0)); assert.deepEqual([r.kind, r.rar, r.item], ['item', 1, ofRar(1)[0].id]); }
// ---- a shard drop: shards of one random item of that rarity that is not owned or is below +10; none left = gold (20 / 60 / 150 / 400 a shard)
{ const all = ofRar(0);
  let p = P(); p.eco.gold = 450; let r = E.openChest(p, 'c0', 'gold', T0, seq(0.5, 0));
  assert.deepEqual([r.kind, r.rar, r.item, r.shards, r.owned, r.have, r.craft], ['shards', 0, all[0].id, 5, false, 5, 30], 'shards for an item that is not owned'); assert.deepEqual(p.eco.items, []); assert.deepEqual(p.eco.sh, { [all[0].id]: 5 }); assert.equal(p.eco.shards, 0); assert.equal(p.eco.gold, 225);
  r = E.openChest(p, 'c0', 'gold', T0, seq(0.95, DRY)); assert.deepEqual([r.kind, r.rar, r.item, r.shards, r.owned], ['shards', 1, ofRar(1)[70].id, 3, false], 'last row: three rare shards');
  // owned items take shards until +10; a maxed one is skipped
  const a = all[5], b = all[30];   // a: not owned, b: owned at +9, every other common item owned at +10
  const mk = () => { const q = P(); q.eco.gold = 225; q.eco.items = all.filter((g) => g !== a).map((g) => g.id); for (const g of all) if (g !== a) q.eco.lv[g.id] = g === b ? 9 : 10; return q; };
  p = mk(); r = E.openChest(p, 'c0', 'gold', T0, seq(0.5, 0.49)); assert.deepEqual([r.kind, r.item, r.owned, r.shards], ['shards', a.id, false, 5]);
  p = mk(); r = E.openChest(p, 'c0', 'gold', T0, seq(0.5, 0.5)); assert.deepEqual([r.kind, r.item, r.owned, r.shards], ['shards', b.id, true, 5]); assert.deepEqual(p.eco.sh, { [b.id]: 5 });
  p = mk(); p.eco.items.push(a.id); p.eco.lv[a.id] = 10; p.eco.lv[b.id] = 10; r = E.openChest(p, 'c0', 'gold', T0, seq(0.5, 0.5));
  assert.deepEqual([r.kind, r.item, r.shards, r.dup, r.gold], ['gold', null, 0, false, 100], 'every common item at +10: 5 shards x 20 gold'); assert.equal(p.eco.gold, 100); assert.equal(p.eco.shards, 0); assert.deepEqual(p.eco.sh, {});
  // the same for every shard row of every chest: count x [20, 60, 150, 400][rarity]
  for (const id of ['c0', 'c1', 'c2', 'c3']) { let acc = 0; for (const d of CHEST[id].drops) { const r1 = (acc + d[0] / 2) / 100; acc += d[0]; if (d[1] !== 'shards') continue;
    const q = P(); q.eco.gold = 2000; q.eco.gems = 2000; q.eco.items = S.GEAR.map((g) => g.id); for (const g of S.GEAR) q.eco.lv[g.id] = 10; const g0 = q.eco.gold - CHEST[id].gold, x = E.openChest(q, id, CHEST[id].gold ? 'gold' : 'gems', T0, seq(r1));
    assert.deepEqual([x.kind, x.rar, x.gold, q.eco.gold - g0], ['gold', d[2], d[3] * [20, 60, 150, 400][d[2]], d[3] * [20, 60, 150, 400][d[2]]], id + ' ' + JSON.stringify(d)); assert.deepEqual(q.eco.sh, {}); } } }
// ---- the guarantee: the tenth chest of one kind in a row without a whole item holds one of the chest's own rarity (first row of its table)
for (const id of ['c0', 'c1', 'c2', 'c3']) {
  const t = CHEST[id], pay = t.gold ? 'gold' : 'gems', p = P(); p.eco.gold = 1e6; p.eco.gems = 1e6;
  for (let i = 1; i <= 9; i++) { const r = E.openChest(p, id, pay, T0, seq(DRY, 0.4)); assert.deepEqual([r.kind, r.toSure], ['shards', 10 - i], id + ' chest ' + i); assert.equal(E.view(p, T0).pity[id], i); }
  let r = E.openChest(p, id, pay, T0, seq(DRY, 0.4)); assert.deepEqual([r.kind, r.rar, r.dup, r.toSure], ['item', t.drops[0][2], false, 10], id + ': the tenth chest'); assert.equal(p.eco.items.length, 1); assert.equal(p.eco.pity[id], 0);
  r = E.openChest(p, id, pay, T0, seq(DRY, 0.4)); assert.deepEqual([r.kind, r.toSure], ['shards', 9], 'the count starts over');
}
{ // each kind counts by itself; a whole item that came up by chance starts the count over; free chests count; the count survives a save
  let p = P(); p.eco.gold = 1e6; p.eco.free = { c0: 3 };
  for (let i = 0; i < 5; i++) E.openChest(p, 'c0', 'gold', T0, seq(DRY, 0)); for (let i = 0; i < 3; i++) E.openChest(p, 'c1', 'gold', T0, seq(DRY, 0));
  p = JSON.parse(JSON.stringify(p)); for (let i = 0; i < 3; i++) assert.equal(E.openChest(p, 'c0', 'free', T0, seq(DRY, 0)).kind, 'shards');
  assert.deepEqual(p.eco.pity, { c0: 8, c1: 3 }); assert.equal(E.openChest(p, 'c0', 'gold', T0, seq(DRY, 0)).toSure, 1);
  const r = E.openChest(p, 'c0', 'gold', T0, seq(DRY, 0)); assert.deepEqual([r.kind, r.rar], ['item', 0]); assert.deepEqual(p.eco.pity, { c0: 0, c1: 3 });
  for (let i = 0; i < 4; i++) E.openChest(p, 'c0', 'gold', T0, seq(DRY, 0)); assert.equal(E.openChest(p, 'c0', 'gold', T0, seq(0.09, 0)).kind, 'item', 'a rare item by chance'); assert.equal(p.eco.pity.c0, 0);
  for (let i = 1; i <= 9; i++) assert.equal(E.openChest(p, 'c0', 'gold', T0, seq(DRY, 0)).kind, 'shards', 'nine more without'); assert.equal(E.openChest(p, 'c0', 'gold', T0, seq(DRY, 0)).kind, 'item');
  // the guaranteed item when every item of that rarity is owned: thirty shards of an owned one, and the count still starts over
  const q = P(); q.eco.gold = 1e6; q.eco.items = ofRar(0).map((g) => g.id); q.eco.pity = { c0: 9 }; const d = E.openChest(q, 'c0', 'gold', T0, seq(DRY, 0));
  assert.deepEqual([d.kind, d.dup, d.shards, d.toSure, q.eco.pity.c0], ['item', true, 30, 10, 0]);
  // a refused chest does not move the count
  const z = P(); z.eco.pity = { c1: 9 }; z.eco.gold = 499; assert(!E.openChest(z, 'c1', 'gold', T0, seq()).ok); assert.equal(z.eco.pity.c1, 9); }
// ---- many openings: nothing is lost, nothing owned twice, never ten chests of a kind in a row without a whole item
{ const p = P(); p.eco.gold = 1e9; p.eco.gems = 1e9; const rnd = lcg(5), dry = {}; let shards = 0, items = 0, forUnowned = 0, gold = 0, gems = 0;
  for (let i = 0; i < 2400; i++) { const id = 'c' + (i % 4), r = E.openChest(p, id, CHEST[id].gold ? 'gold' : 'gems', T0, rnd); assert(r.ok); gold += (r.gold || 0) - CHEST[id].gold; if (!CHEST[id].gold) gems -= CHEST[id].gems;
    if (r.kind === 'item') { dry[id] = 0; if (r.dup) assert.equal(r.shards, [30, 40, 50, 60][r.rar]); else { items++; assert.equal(r.shards, 0); } } else { dry[id] = (dry[id] || 0) + 1; assert(dry[id] <= 9, id + ': ten chests in a row without an item'); }
    shards += r.shards; if (r.kind === 'shards' && !r.owned) forUnowned++; assert.equal(r.toSure, 10 - (dry[id] || 0)); }
  assert.equal(new Set(p.eco.items).size, p.eco.items.length); assert.equal(p.eco.items.length, items); assert.equal(sum(p.eco.sh), shards, 'every shard reported is in the account'); assert.equal(p.eco.shards, 0); assert.deepEqual([p.eco.gold, p.eco.gems], [1e9 + gold, 1e9 + gems]);
  assert(forUnowned > 100, 'shards for items that are not owned: ' + forUnowned); assert(items > 150, 'whole items in 2400 chests: ' + items); }
// ---- crafting an item that is not owned: 30 / 40 / 50 / 60 of ITS OWN shards and nothing else
{ assert.deepEqual(S.CRAFT_SHARDS, [30, 40, 50, 60]); assert.deepEqual(E.CRAFT_SHARDS, [30, 40, 50, 60]); assert.deepEqual(E.CRAFT_COST, [30, 40, 50, 60]);
  for (const rar of [0, 1, 2, 3]) { const g = ofRar(rar).find((x) => x.set) || ofRar(rar)[0], other = ofRar(rar).find((x) => x !== g), need = [30, 40, 50, 60][rar];
    let p = P(); assert(!E.craftGear(p, g.id, T0).ok, 'no shards at all');
    p.eco.sh[g.id] = need - 1; p.eco.sh[other.id] = 999; p.eco.gold = 1e6; p.eco.gems = 1e6; const c0 = E.craftGear(p, g.id, T0); assert(!c0.ok, 'one shard short: nothing stands in for it');
    assert.deepEqual([p.eco.sh[g.id], p.eco.sh[other.id], p.eco.gold, p.eco.gems, p.eco.items], [need - 1, 999, 1e6, 1e6, []]);
    p.eco.sh[g.id] = need + 7; const c = E.craftGear(p, g.id, T0);                                                             // the surplus stays for upgrades
    assert(c.ok && c.own === need && c.uni === 0 && p.eco.sh[g.id] === 7 && p.eco.items.includes(g.id) && c.worn === false && p.eco.equip[g.slot] === undefined, 'crafted from its own shards, not worn by itself'); assert.deepEqual([p.eco.sh[other.id], p.eco.gold, p.eco.gems], [999, 1e6, 1e6]); assert(!E.craftGear(p, g.id, T0).ok, 'already owned');
    p = P(); p.eco.sh[g.id] = need; assert(E.craftGear(p, g.id, T0).ok && p.eco.sh[g.id] === 0, 'exactly enough'); }
  assert(!E.craftGear(P(), 'bogus', T0).ok);
  // chest shards for an item that is not owned build it: six common-shard drops of five
  const p = P(); p.eco.gold = 225 * 6; const first = ofRar(0)[0]; for (let i = 0; i < 6; i++) E.openChest(p, 'c0', 'gold', T0, seq(0.5, 0)); assert.equal(p.eco.sh[first.id], 30); assert(E.craftGear(p, first.id, T0).ok && p.eco.sh[first.id] === 0 && p.eco.items.includes(first.id)); }
// ---- upgrades: 5 10 15 20 30 40 60 80 110 150 shards of that very item per level (520 for +10), nothing else counts
{ const COST = [5, 10, 15, 20, 30, 40, 60, 80, 110, 150]; assert.equal(S.GEAR_MAX_LV, 10); assert.deepEqual(E.UP_SP, COST); assert.deepEqual(S.UPGRADE_COST, COST); assert.equal(COST.reduce((a, b) => a + b), 520);
  assert.deepEqual(S.upgradeCost(3, 2, 7), { need: 20, minimum: 20, own: 20, uni: 0, short: 13 }); assert.deepEqual(S.upgradeCost(9, 0, 999), { need: 150, minimum: 150, own: 150, uni: 0, short: 0 }); assert.equal(S.upgradeCost(0, 3).short, 5);
  assert(!E.upgradeGear(P(), 'r_pro', T0).ok, 'not owned'); { const p = P(); p.eco.sh.r_pro = 999; assert(!E.upgradeGear(p, 'r_pro', T0).ok, 'shards alone do not make it upgradable'); assert.equal(p.eco.sh.r_pro, 999); }
  for (const rar of [0, 1, 2, 3]) { const g = ofRar(rar)[3], other = ofRar(rar)[4], p = P(); p.eco.items.push(g.id, other.id); p.eco.sh[other.id] = 999; p.eco.gold = 1e6; p.eco.gems = 1e6; let used = 0;
    for (let lv = 0; lv < 10; lv++) { const need = COST[lv];
      p.eco.sh[g.id] = need - 1; assert(!E.upgradeGear(p, g.id, T0).ok, 'one shard short at +' + lv); assert.deepEqual([p.eco.sh[g.id], p.eco.lv[g.id] || 0], [need - 1, lv]);
      p.eco.sh[g.id] = need + (lv % 2 ? 3 : 0); const u = E.upgradeGear(p, g.id, T0); assert(u.ok && u.lv === lv + 1 && u.own === need && u.uni === 0 && p.eco.sh[g.id] === (lv % 2 ? 3 : 0), 'rarity ' + rar + ' to +' + (lv + 1)); used += need; }
    assert.equal(used, 520); assert.equal(p.eco.lv[g.id], 10); assert(!E.upgradeGear(p, g.id, T0).ok, '+10 is the last level'); assert.deepEqual([p.eco.sh[other.id], p.eco.gold, p.eco.gems, p.eco.lv[other.id]], [999, 1e6, 1e6, undefined], 'nothing else is spent'); }
  const p = P(); p.eco.items.push('nj_head'); p.eco.equip.head = 'nj_head'; p.eco.lv.nj_head = 10; assert.deepEqual(E.equipped(p, T0), ['nj_head+10']);
  assert.equal(S.gearMods(['nj_head+9']).spd, 1.9); assert.equal(S.gearMods(['nj_head+11']).spd, 2);
  assert.equal(S.gearById('nj_head+3').id, 'nj_head'); assert.equal(S.powerOf('cat', ['nj_head+3']), S.powerOf('cat', ['nj_head']) + 30); }
// ---- ten shards of one chosen item, owned or not: 55 / 150 / 675 / 1200 diamonds, or 1050 / 3000 gold for the two lower rarities
{ assert.deepEqual(S.ITEM_SHARD_PRICE, [55, 150, 675, 1200]); assert.deepEqual(S.ITEM_SHARD_GOLD, [1050, 3000, 0, 0]);
  for (const rar of [0, 1, 2, 3]) { const g = ofRar(rar)[2], gems = [55, 150, 675, 1200][rar], gold = [1050, 3000, 0, 0][rar];
    for (const owned of [false, true]) { const p = P(), e = p.eco; e.gold = 0; if (owned) e.items.push(g.id);
      e.gems = gems - 1; assert(!E.buyItemShards(p, g.id, T0).ok); assert(!E.buyItemShards(p, g.id, T0, 'gems').ok); assert.equal(e.gems, gems - 1);
      e.gems = gems; let b = E.buyItemShards(p, g.id, T0); assert(b.ok && b.spent === gems && b.pay === 'gems' && b.itemShards === 10 && e.sh[g.id] === 10 && e.gems === 0, 'diamonds, ' + (owned ? 'owned' : 'not owned')); assert.equal(e.items.includes(g.id), owned);
      e.gems = gems; b = E.buyItemShards(p, g.id, T0, 'gems'); assert(b.ok && e.sh[g.id] === 20 && e.gems === 0);
      if (gold) { e.gold = gold - 1; assert(!E.buyItemShards(p, g.id, T0, 'gold').ok); assert.equal(e.gold, gold - 1); e.gold = gold; e.gems = 7; b = E.buyItemShards(p, g.id, T0, 'gold'); assert(b.ok && b.spent === gold && b.pay === 'gold' && e.sh[g.id] === 30 && e.gold === 0 && e.gems === 7, "gold"); }
      else { e.gold = 1e9; e.gems = 1e6; const b2 = E.buyItemShards(p, g.id, T0, 'gold'); assert(!b2.ok, 'epic and legendary shards are not sold for gold'); assert.deepEqual([e.gold, e.gems, e.sh[g.id]], [1e9, 1e6, 20]); }
      e.gems = 1e6; e.gold = 1e9; e.lv[g.id] = 10; const top = E.buyItemShards(p, g.id, T0), topG = E.buyItemShards(p, g.id, T0, 'gold');   // +10: only an owned item is closed
      if (owned) { assert(!top.ok && !topG.ok && e.gems === 1e6 && e.gold === 1e9, 'an item at +10 needs no shards'); } else assert(top.ok); } }
  const p = P(); p.eco.gems = 99; p.eco.gold = 9999; for (const id of ['bogus', '', null, undefined, '__proto__']) { assert(!E.buyItemShards(p, id, T0).ok); assert(!E.buyItemShards(p, id, T0, 'gold').ok); } assert.deepEqual([p.eco.gems, p.eco.gold, p.eco.sh], [99, 9999, {}]);
  // bought shards craft the item: three gold purchases = one common item
  const q = P(), g = ofRar(0)[8]; q.eco.gold = 3150; for (let i = 0; i < 3; i++) assert(E.buyItemShards(q, g.id, T0, "gold").ok); assert(E.craftGear(q, g.id, T0).ok && q.eco.gold === 0 && q.eco.sh[g.id] === 0); }
// ---- universal shards are gone: no packs, an old balance is paid out once at 20 gold a shard, and it is never credited again
{ assert.deepEqual(E.SHARD_PACKS, []); const p = P(); p.eco.gold = 1e6; p.eco.gems = 1e6;
  for (const id of ['s0', 's1', 's2', 's9', '', undefined, '__proto__']) assert(!E.buyShards(p, id, T0).ok, 'pack ' + id); assert.deepEqual([p.eco.gold, p.eco.gems, p.eco.shards], [1e6, 1e6, 0]);
  const old = P(); old.eco.gold = 5; old.eco.shards = 37; old.eco.items.push('nj_head'); old.eco.sh.nj_head = 4;
  assert(!E.upgradeGear(old, 'nj_head', T0).ok, 'old universal shards no longer fill in for a missing item shard'); assert.deepEqual([old.eco.gold, old.eco.shards, old.eco.sh.nj_head], [5 + 37 * 20, 0, 4]);
  E.ensure(old, T0); const v = E.view(old, T0 + DAY); assert.deepEqual([v.gold, v.shards, v.rules.packs], [745, 0, []]); }
// ---- sets: whole set for diamonds, 825 / 3150 / 17550 / 37500 for six pieces (owned pieces and smaller sets come off the price); set pieces are not sold one by one for gold
{ assert.deepEqual(E.SET_GEMS, [825, 3150, 17550, 37500]); const p = P(); p.eco.gold = 99999; assert(!E.buyGear(p, 'nj_head', T0).ok, 'set piece not sold for gold'); assert(E.buyGear(p, 'r_light', T0).ok); assert.equal(p.eco.gold, 99999 - 2100);
  for (const [sid, price] of [['beach', 825], ['ninja', 3150], ['astro', 17550], ['angel', 37500], ['idol', 5850], ['football', 413], ['knight', 14625], ['ice', 31250]]) assert.equal(E.setPrice({ items: [] }, sid), price, sid);
  assert.equal(E.setPrice(p.eco, 'ninja'), 3150); assert(!E.buySet(p, 'ninja', T0).ok, 'no diamonds'); p.eco.sh.nj_head = 40; assert(E.craftGear(p, 'nj_head', T0).ok); assert.equal(E.setPrice(p.eco, 'ninja'), 2625);
  p.eco.gems = 2624; assert(!E.buySet(p, "ninja", T0).ok); p.eco.gems = 2625; const b = E.buySet(p, "ninja", T0); assert(b.ok && b.spent === 2625 && p.eco.gems === 0); assert.equal(S.GEAR.filter((g) => g.set === 'ninja').every((g) => p.eco.items.includes(g.id) && p.eco.equip[g.slot] === undefined), true, 'the set is owned, not worn by itself'); assert.equal(b.worn, false);
  assert(!E.buySet(p, 'ninja', T0).ok, 'already complete'); assert(!E.buySet(p, 'nope', T0).ok);
  assert.deepEqual(S.setBonus(['id_face', 'id_neck']).map((b) => [b.n, b.size, b.bonus]), [[2, 2, 0.25]]); assert.equal(S.setBonus(['th_face', 'th_shirt', 'th_back'])[0].bonus, 0.5);
  const v = E.view(p, T0); assert.deepEqual(v.rules.setGems, [825, 3150, 17550, 37500]); assert.deepEqual(v.rules.upSp, [5, 10, 15, 20, 30, 40, 60, 80, 110, 150]); assert.deepEqual(v.rules.craft, [30, 40, 50, 60]); assert.deepEqual(v.rules.craftShards, [30, 40, 50, 60]);
  assert.deepEqual(v.rules.itemShardGems, [55, 150, 675, 1200]); assert.deepEqual(v.rules.itemShardGold, [1050, 3000, 0, 0]); assert.deepEqual(v.rules.dup, [30, 40, 50, 60]); assert.deepEqual(E.DUP_SHARDS, [30, 40, 50, 60]); assert.deepEqual(v.rules.setGold, [16500, 63000, 0, 0]); assert(typeof v.shards === 'number' && v.lv && v.sh); }
// ---- diamonds: an online win against people 5 (the first six wins of a day only), 7th login day 40, nothing for a title the client reports
// (diamonds for a new level come on top: 10 + 5 * floor(level / 10))
{ const p = P(), G = (f) => { const l0 = E.levelOf(p.eco.xp), r = f(); return (r.gems || 0) - lvGems(l0, E.levelOf(p.eco.xp)); };
  assert.deepEqual([E.GEM_ONLINE_WIN, E.GEM_ONLINE_WINS_A_DAY, E.GEM_CHAMP, E.GEM_STREAK7], [5, 6, 0, 40]);
  assert.equal(G(() => E.grantOnline(p, true, T0)), 5); assert.equal(G(() => E.grantOnline(p, false, T0)), 0); assert.equal(G(() => E.grantOnline(p, true, T0, { hits: 3, vsBots: true })), 0, 'no diamond for beating a room of bots');
  for (const [t, win, dur] of [[T0, true, 120], [T0 + 60000, true, 120], [T0 + DAY, false, 120], [T0 + DAY + 60000, true, 10], [T0 + DAY + 120000, true, 120]]) assert.equal(G(() => E.grantLocal(p, { win, champ: true, diff: 3, dur }, t)), 0, 'a title reported by the client pays no diamonds');
  assert.equal(p.eco.gems, 5 + lvGems(1, E.levelOf(p.eco.xp)));
  const q = P(); let gems = 0; for (let d = 0; d < 14; d++) gems += E.claimLogin(q, T0 + d * DAY).gems; assert.equal(gems, 80); assert.equal(q.eco.gems, 80); }
// ---- the daily limit on diamonds for online wins: the first six wins against people pay 5 each, later ones pay gold and experience only
{ const p = P(), win = (t, info) => { const l0 = E.levelOf(p.eco.xp), g0 = p.eco.gems, r = E.grantOnline(p, true, t, info), lv = lvGems(l0, E.levelOf(p.eco.xp)); assert.equal(r.levelGems, lv); assert.equal(p.eco.gems - g0, r.gems); return [r.gold, r.xp, r.gems - lv]; };
  for (let i = 1; i <= 6; i++) { assert.deepEqual(win(T0 + i, { hits: 9, vsBots: false }), [80, 30, 5], 'win ' + i); if (i === 3) { assert.equal(E.grantOnline(p, false, T0, { hits: 9, vsBots: false }).gems, 0); assert.deepEqual(win(T0, { hits: 9, vsBots: true }), [60, 12, 0], 'a room of bots neither pays a diamond nor uses up a paid win'); assert.equal(E.grantOnline(p, true, T0, { hits: 1, vsBots: false }).gold, 0, 'an idle win is not a win'); } }
  for (let i = 7; i <= 9; i++) assert.deepEqual(win(T0 + i, { hits: 9, vsBots: false }), [80, 30, 0], 'win ' + i + ' of the day: no diamonds'); assert.deepEqual(win(T0 + 10), [80, 30, 0], 'old call shape is limited too');
  assert.equal(E.view(p, T0).gemRules.onlineWinsADay, 6); const again = JSON.parse(JSON.stringify(p)); assert.equal(E.grantOnline(again, true, T0 + 99, { hits: 9, vsBots: false }).gems - 0, lvGems(E.levelOf(again.eco.xp - 30), E.levelOf(again.eco.xp)), 'the count survives a save');
  const midnight = (E.dayOf(T0) + 1) * DAY - 7 * 3600000; assert.deepEqual(win(midnight - 1000, { hits: 9, vsBots: false }), [80, 30, 0]); assert.deepEqual(win(midnight + 1000, { hits: 9, vsBots: false }), [80, 30, 5], 'a new day (Vietnam time) pays again'); }
// ---- the chest quest: any opened chest (paid or free) counts once it is really opened; one diamond
{ const p = P(); assert(!E.openChest(p, 'c1', 'gold', T0).ok); assert.equal(p.eco.quests.prog.chest || 0, 0, 'a refused chest is not progress'); assert.equal(E.claimQuest(p, 'chest1', T0).gems || 0, 0);
  p.eco.free = { c0: 1 }; assert(E.openChest(p, 'c0', 'free', T0, lcg(1)).ok); assert.equal(p.eco.quests.prog.chest, 1); const c = E.claimQuest(p, 'chest1', T0); assert.deepEqual([c.gold, c.gems, p.eco.gems], [0, 4, 4]); assert.equal(E.claimQuest(p, 'chest1', T0).gems || 0, 0);
  assert.equal(E.view(p, T0 + DAY).quests.find((x) => x.id === 'chest1').prog, 0); }
// ---- levels: xp per match, level n starts at 40 * (n - 1)^2
{ const p = P(); assert.deepEqual([E.levelOf(0), E.levelOf(39), E.levelOf(40), E.levelOf(160), E.levelXp(3)], [1, 1, 2, 3, 160]);
  let g = E.grantOnline(p, true, T0); assert.deepEqual([g.xp, g.levelUp], [30, 0]); g = E.grantOnline(p, true, T0); assert.deepEqual([p.eco.xp, g.levelUp, p.eco.gems], [60, 1, 5 + 5 + 10]);
  const v = E.view(p, T0); assert.deepEqual([v.level, v.xp, v.levelAt, v.levelNext], [2, 60, 40, 160]);
  assert.equal(E.grantLocal(p, { win: true, diff: 4, dur: 120 }, T0 + 1e6).xp, 24); assert.equal(E.grantLocal(p, { win: true, diff: 1, dur: 5 }, T0 + 3e6).xp, undefined, 'a match that was too short gives no xp'); }
console.log('PASS chests: prices, payment kinds, drop tables and their frequencies, whole items / shards for owned and not owned items / gold when no item can use them, guarantee after 10 chests, conservation; crafting and upgrading with the item own shards only, old universal shards paid out and packs closed, item shards for diamonds or gold, diamond-priced sets; diamonds from online wins, one tournament title a day, 7th login day, chest quest');
// ---- a whole-item drop when every item of the rarity is owned: its build shards (30 / 40 / 50 / 60) go to one that is still below +10 (never a maxed one); all at +10 = gold, that many x [20, 60, 150, 400]
{ const all = ofRar(0), low = [all[4], all[20]];
  for (const r2 of [0, 0.49, 0.5, DRY]) { const p = P(); p.eco.gold = 225; p.eco.items = all.map((g) => g.id); for (const g of all) if (!low.includes(g)) p.eco.lv[g.id] = 10; p.eco.lv[low[1].id] = 9;
    const r = E.openChest(p, "c0", "gold", T0, seq(ITEM, r2)); assert.deepEqual([r.kind, r.item, r.dup, r.shards], ["item", low[r2 < 0.5 ? 0 : 1].id, true, 30], "duplicate shards go to an item below +10"); assert.deepEqual(p.eco.sh, { [r.item]: 30 }); assert.equal(p.eco.gold, 0); }
  for (const [id, rar] of [["c0", 0], ["c1", 1], ["c2", 2], ["c3", 3]]) { const p = P(); p.eco.gold = 2000; p.eco.gems = 2000; p.eco.items = S.GEAR.map((g) => g.id); for (const g of S.GEAR) p.eco.lv[g.id] = 10; p.eco.pity = { [id]: 9 };
    const g0 = p.eco.gold - CHEST[id].gold, r = E.openChest(p, id, CHEST[id].gold ? "gold" : "gems", T0, seq(ITEM)), want = [30, 40, 50, 60][rar] * [20, 60, 150, 400][rar];   // 600 / 2400 / 7500 / 24000 gold
    assert.deepEqual([r.kind, r.rar, r.item, r.dup, r.shards, r.gold, p.eco.gold - g0, r.toSure], ["gold", rar, null, false, 0, want, want, 10], id + ": everything at +10"); assert.deepEqual(p.eco.sh, {}); } }
console.log("PASS chests: a duplicate never lands on an item at +10 (shards to one below +10, else gold)");
// ---- a whole set for gold: common 16500, rare 63000 for six pieces (missing / 6, rounded up); epic and legendary sets are diamonds only
{ assert.deepEqual(E.SET_GOLD, [16500, 63000, 0, 0]);
  for (const [sid, price] of [["beach", 16500], ["ninja", 63000], ["football", 8250], ["student", 11000], ["thief", 31500], ["astro", 0], ["angel", 0], ["idol", 0], ["nope", 0]]) assert.equal(E.setGold({ items: [] }, sid), price, sid);
  const p = P(), beach = S.GEAR.filter((g) => g.set === "beach"); p.eco.gems = 77; p.eco.gold = 16499; assert(!E.buySet(p, "beach", T0, "gold").ok); assert.deepEqual([p.eco.gold, p.eco.items], [16499, []]);
  p.eco.sh[beach[0].id] = 30; assert(E.craftGear(p, beach[0].id, T0).ok); assert.equal(E.setGold(p.eco, "beach"), 13750); p.eco.gold = 13749; assert(!E.buySet(p, "beach", T0, "gold").ok);
  p.eco.gold = 13750; const b = E.buySet(p, "beach", T0, "gold"); assert(b.ok && b.spent === 13750 && b.pay === "gold"); assert.deepEqual([p.eco.gold, p.eco.gems], [0, 77], "gold only"); assert(beach.every((g) => p.eco.items.includes(g.id) && p.eco.equip[g.slot] === undefined)); assert.equal(b.worn, false); assert.equal(new Set(p.eco.items).size, 6);
  p.eco.gold = 1e9; assert(!E.buySet(p, "beach", T0, "gold").ok, "already complete");
  for (const sid of ["astro", "angel", "idol", "ice", "nope", "", "__proto__"]) { assert(!E.buySet(p, sid, T0, "gold").ok, sid + " is not sold for gold"); } assert.deepEqual([p.eco.gold, p.eco.gems, p.eco.items.length], [1e9, 77, 6]);
  p.eco.gems = 3150; for (const pay of [undefined, "x"]) { const q = JSON.parse(JSON.stringify(p)), r = E.buySet(q, "ninja", T0, pay); assert(r.ok && r.spent === 3150 && q.eco.gems === 0 && q.eco.gold === 1e9, "any other payment word means diamonds"); }
  p.eco.gold = 63000; p.eco.gems = 0; const n = E.buySet(p, "ninja", T0, "gold"); assert(n.ok && n.spent === 63000 && p.eco.gold === 0); }
// ---- the weekly wish list: three offers a week (one legendary, two epic, only items that can still use shards), ONE may be pinned for the week;
// while it is pinned and has not dropped, every chest of its own rarity (epic chest / legendary chest) rolls one extra 15% for that very item
{ const count = (...a) => { const f = () => { assert(a.length, "more random numbers used than expected"); f.n++; return a.shift(); }; f.n = 0; return f; }, WEEK = 7 * DAY;
  const monday = (Math.floor((E.dayOf(T0) + 3) / 7) + 1) * 7 - 3, MON = monday * DAY - 7 * 3600000;   // the next Monday 00:00 Vietnam time
  assert.equal(new Date(MON + 7 * 3600000).getUTCDay(), 1, "weeks start on Monday"); assert.deepEqual([E.WISH_OFFERS, E.WISH_CHANCE, E.WISH_SHARDS], [3, 0.15, 0]);
  // offers: drawn once per week, stable within it, new ones next week
  for (let seed = 1; seed <= 40; seed++) { const p = P(), w = E.wishState(p.eco, MON, lcg(seed)), o = w.offers.slice(), rar = o.map((id) => S.gearById(id).rar);
    assert.deepEqual(rar, [3, 2, 2], "one legendary, two epic"); assert.equal(new Set(o).size, 3); assert.equal(w.used, false);
    assert.deepEqual(E.wishState(p.eco, MON + 3 * DAY, lcg(seed + 500)).offers, o); assert.deepEqual(E.view(p, MON + WEEK - 1000).wish.offers, o, "the same offers until Sunday midnight");
    assert.deepEqual(E.view(JSON.parse(JSON.stringify(p)), MON + 5 * DAY).wish.offers, o, "also after a save");
    const next = E.wishState(p.eco, MON + WEEK + 1000, lcg(seed + 900)); assert.equal(next.week, w.week + 1); assert.deepEqual(next.offers, E.wishState(P().eco, MON + WEEK + 1000, lcg(seed + 900)).offers, "a fresh draw the next week"); }
  { const seen = new Set(); for (let seed = 1; seed <= 300; seed++) for (const id of E.wishState(P().eco, MON, lcg(seed * 7919)).offers) seen.add(id); assert(seen.size > 60, "offers vary: " + seen.size); }
  { const v = E.view(P(), MON).wish; assert.deepEqual([v.offers.length, v.used, v.picked, v.got, v.chance, v.shards, v.daysLeft], [3, false, null, false, 15, 0, 7]); assert.equal(E.view(P(), MON + 6 * DAY + 1000).wish.daysLeft, 1); assert.equal(E.view(P(), MON - 1000).wish.daysLeft, 1); }
  // never an owned item at +10; an owned one below +10 may be offered; no legendary left = three epic; nothing left = no offers
  { const leg = ofRar(3), epic = ofRar(2), keep = leg[9], low = leg[14];
    for (let seed = 1; seed <= 60; seed++) { const p = P(); for (const g of leg) if (g !== keep) { p.eco.items.push(g.id); p.eco.lv[g.id] = g === low ? 9 : 10; } for (const g of epic.slice(0, 60)) { p.eco.items.push(g.id); p.eco.lv[g.id] = 10; }
      const o = E.wishState(p.eco, MON, lcg(seed)).offers; assert([keep.id, low.id].includes(o[0]), "legendary offer " + o[0]); assert.equal(o.length, 3); for (const id of o.slice(1)) assert(epic.slice(60).some((g) => g.id === id), "epic offer " + id); for (const id of o) assert(!(p.eco.items.includes(id) && p.eco.lv[id] === 10)); }
    const p = P(); for (const g of leg) { p.eco.items.push(g.id); p.eco.lv[g.id] = 10; } assert.deepEqual(E.wishState(p.eco, MON, lcg(3)).offers.map((id) => S.gearById(id).rar), [2, 2, 2]);
    const z = P(); for (const g of leg.concat(epic)) { z.eco.items.push(g.id); z.eco.lv[g.id] = 10; } assert.deepEqual(E.wishState(z.eco, MON, lcg(3)).offers, []); assert(!E.wishPick(z, leg[0].id, MON).ok); }
  // pinning: only an offered item, once a week, nothing is handed out; next week a new choice
  { const p = P(); p.eco.gems = 5; const o = E.wishState(p.eco, MON, lcg(11)).offers.slice(), other = ofRar(3).find((g) => !o.includes(g.id));
    for (const id of [other.id, "bogus", null, undefined, "__proto__", ofRar(0)[0].id]) assert(!E.wishPick(p, id, MON).ok, "not offered: " + id); assert.equal(p.eco.wish.used, false);
    const r = E.wishPick(p, o[1] + "+3", MON + DAY); assert(r.ok && r.wish === o[1]); assert.deepEqual([p.eco.wish.used, p.eco.wish.picked, p.eco.sh, p.eco.gems, p.eco.items], [false, o[1], {}, 5, []], "the pin itself gives nothing");
    p.eco.wish.used = true; // simulate a save made by a client that locked on pick
    for (const id of o) assert(E.wishPick(p, id, MON + 2 * DAY).ok);
    assert.equal(E.view(p, MON + 2 * DAY).wish.used, false);
    assert(E.wishPick(p, "", MON + 2 * DAY).ok);
    assert.equal(E.view(p, MON + 2 * DAY).wish.picked, null);
    const o2 = E.wishState(p.eco, MON + WEEK, lcg(12)).offers; assert.deepEqual([p.eco.wish.used, p.eco.wish.picked || null], [false, null]); assert(E.wishPick(p, o2[0], MON + WEEK).ok); }
  // the chest roll. Random numbers in order: the row, the wish roll (only while a wish waits for this kind of chest), the item
  for (const [rar, chest, otherChest] of [[3, "c3", "c2"], [2, "c2", "c3"]]) { const price = CHEST[chest].gems, build = [0, 0, 50, 60][rar];
    const mk = () => { const p = P(); p.eco.gems = 1e6; p.eco.gold = 1e6; const o = E.wishState(p.eco, MON, lcg(21)).offers, id = rar === 3 ? o[0] : o[1]; assert(E.wishPick(p, id, MON).ok); return [p, id]; };
    let [p, id] = mk(), R = count(DRY, 0.1499); p.eco.pity = { [chest]: 7 }; let r = E.openChest(p, chest, "gems", MON + DAY, R);
    assert.deepEqual([r.ok, r.kind, r.item, r.dup, r.shards, r.wished, r.rar, r.toSure, r.spent, R.n], [true, "item", id, false, 0, true, rar, 10, price, 2], chest + ": the wished item, no item pick used"); assert.deepEqual([p.eco.items, p.eco.sh, p.eco.pity[chest], p.eco.wish.got, p.eco.gems], [[id], {}, 0, true, 1e6 - price]);
    assert.equal(p.eco.quests.prog.chest, 1); assert.equal(E.view(p, MON + DAY).wish.got, true);
    assert(!E.wishPick(p, "", MON + DAY).ok); assert(!E.wishPick(p, p.eco.wish.offers[1], MON + DAY).ok);
    R = count(DRY, 0.4); r = E.openChest(p, chest, "gems", MON + 2 * DAY, R); assert.deepEqual([r.wished, r.kind, R.n], [undefined, "shards", 2], "once a week: no further roll after it dropped");
    [p, id] = mk(); R = count(DRY, 0.15, 0.4); r = E.openChest(p, chest, "gems", MON + DAY, R); assert.deepEqual([r.wished, r.kind, R.n, p.eco.wish.got || false, p.eco.items.length], [undefined, "shards", 3, false, 0], "a failed roll (15% is not below 15%) leaves the normal drop");
    assert(E.wishPick(p, "", MON + DAY).ok); assert(E.wishPick(p, id, MON + DAY).ok);
    R = count(DRY, 0.99, 0.4); E.openChest(p, chest, "gems", MON + DAY, R); assert.equal(R.n, 3, "and the next chest rolls again");
    for (const [c, pay] of [[otherChest, "gems"], ["c0", "gold"], ["c1", "gold"], ["c1", "gems"]]) { R = count(DRY, 0.4); r = E.openChest(p, c, pay, MON + DAY, R); assert.deepEqual([r.ok, r.wished, R.n], [true, undefined, 2], c + " does not roll for a " + chest + " wish"); }
    R = count(ITEM, 0.01); r = E.openChest(p, chest, "gems", MON + DAY, R); assert.deepEqual([r.wished, r.item, R.n, p.eco.items.filter((x) => S.gearById(x).rar === rar)], [true, id, 2, [id]], "the wished item replaces the drop that was rolled");
    [p, id] = mk(); p.eco.items.push(id); p.eco.lv[id] = 9; R = count(DRY, 0); r = E.openChest(p, chest, "gems", MON + DAY, R); assert.deepEqual([r.wished, r.kind, r.item, r.dup, r.shards, r.have, p.eco.sh[id], p.eco.wish.got], [true, "item", id, true, build, build, build, true], "already owned: the shards that build it");
    [p, id] = mk(); p.eco.items.push(id); p.eco.lv[id] = 10; R = count(DRY, 0, 0.4); r = E.openChest(p, chest, "gems", MON + DAY, R); assert.deepEqual([r.wished, r.kind, R.n, p.eco.wish.got || false, p.eco.sh[id] || 0], [undefined, "shards", 3, false, 0], "owned at +10: no effect, normal drop");
    [p, id] = mk(); p.eco.free = { [chest]: 1 }; R = count(DRY, 0); r = E.openChest(p, chest, "free", MON + DAY, R); assert.deepEqual([r.wished, r.item, r.spent], [true, id, 0], "a free chest rolls too");
    [p, id] = mk(); R = count(DRY, 0.4); r = E.openChest(p, chest, "gems", MON + WEEK + 1000, R); assert.deepEqual([r.wished, R.n, p.eco.items.length], [undefined, 2, 0], "next week the pin is gone, also before the new offers are looked at");
    [p, id] = mk(); p.eco.gems = price - 1; R = count(); assert(!E.openChest(p, chest, "gems", MON + DAY, R).ok); assert.deepEqual([R.n, p.eco.wish.got || false], [0, false], "a refused chest rolls nothing"); }
  // how often: with a pin, 15% of the chests of that kind until it drops
  { let hits = 0, N = 3000; const rnd = lcg(4242); for (let i = 0; i < N; i++) { const p = P(); p.eco.gems = 900; const o = E.wishState(p.eco, MON, rnd).offers; E.wishPick(p, o[0], MON); if (E.openChest(p, "c3", "gems", MON, rnd).wished) hits++; } assert(Math.abs(hits / N - 0.15) < 0.025, "wish rate " + hits / N); } }
console.log("PASS chests: set for gold, daily limit on online-win diamonds, weekly wish (offers, one pin a week, 15% roll in the own chest, once, owned / +10 / free / next week)");
