'use strict';
// Shuttle Paws economy (server side only; never served to clients). Everything a player owns lives in the server's
// player record under `eco` and only changes through the functions below, so a client cannot give itself gold or characters.
// Local (vs bot) matches run in the browser and cannot be verified here: their rewards are small, rate-limited and capped per day.
const Sim = require('./sim.js');
const DAY_MS = 86400000, TZ_MS = 7 * 3600000;                       // days roll over at midnight Vietnam time
const dayOf = (now) => Math.floor((now + TZ_MS) / DAY_MS);

const FREE_CHARS = ['cat', 'bunny', 'bear', 'panda'];
// ---- outfits: every character has its own loadout, e.outfits[char] = { slot: item id }. What a player OWNS stays account-wide,
// but an item exists once (owned yes / no), so it is worn by ONE character at a time: putting it on another character takes it off
// the first (equip asks for move === true). e.char = the character in use; e.equip is kept as the very same object as that
// character's loadout, so a save still carries the field older builds read. A save from before outfits has only e.equip: that
// loadout goes to the character in use. A save where several characters wear the same item is repaired in ensure (dedupeOutfits).
const CHAR_IDS = Sim.CHARS.map((c) => c.id), isChar = (c) => typeof c === 'string' && CHAR_IDS.includes(c);
const plain = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
function outfitOf(e, char) { const c = isChar(char) ? char : e.char; if (!Object.prototype.hasOwnProperty.call(e.outfits, c) || !plain(e.outfits[c])) e.outfits[c] = {}; return e.outfits[c]; }
const charName = (c) => (Sim.CHARS.find((x) => x.id === c) || { name: c }).name;
// the character wearing item `id` (not counting `skip`), or null
function wearerOf(e, id, skip) { for (const c of CHAR_IDS) { if (c === skip) continue; const f = e.outfits[c]; if (plain(f)) for (const s in f) if (f[s] === id) return c; } return null; }
// take item `id` off every character except `keep`
function stripItem(e, id, keep) { for (const c of CHAR_IDS) { if (c === keep) continue; const f = e.outfits[c]; if (plain(f)) for (const s of Object.keys(f)) if (f[s] === id) delete f[s]; } }
// put an item on one character; whoever wore it loses it
function putOn(e, char, g) { const who = isChar(char) ? char : e.char; stripItem(e, g.id, who); outfitOf(e, who)[g.slot] = g.id; }
// one item, one character: the character in use keeps what it wears, then the owned characters in roster order, then the rest
function dedupeOutfits(e) {
  const owned = Array.isArray(e.owned) ? e.owned : [], seen = new Set(); let n = 0;
  const order = [e.char].concat(CHAR_IDS.filter((c) => c !== e.char && owned.includes(c)), CHAR_IDS.filter((c) => c !== e.char && !owned.includes(c)));
  for (const c of order) { const f = e.outfits[c]; if (!plain(f)) continue;
    for (const s of Object.keys(f)) { const id = f[s]; if (typeof id !== 'string') continue; if (seen.has(id)) { delete f[s]; n++; } else seen.add(id); } }
  return n;
}
// gold prices; characters that also have an achievement route in the client can be bought as a shortcut
const PRICES = { fox: 600, frog: 600, penguin: 800, duck: 800, hamster: 1200, dog: 1200, sheep: 1500, koala: 1500, tiger: 2000, otter: 2000, unicorn: 3000, dragon: 4000 };
// only these must be owned to be used online; the others can also be earned through client-side achievements (not verifiable here)
const MUST_OWN = ['fox', 'frog', 'penguin', 'duck'];
const START_GOLD = 200;
const LOCAL_WIN = [30, 45, 60, 80, 120], LOCAL_LOSS = 12;                  // by bot difficulty 0..3
const ONLINE_WIN = 80, ONLINE_LOSS = 25;
const LOCAL_DAILY_CAP = 1000;                                        // gold per day from unverified local matches
const LOCAL_DAILY_XP = 500;                                         // experience per day from the same matches (about 20 wins against the hardest bot)
const BOT_ROOM_DIFF = 2;                                            // an online room with no human opponent pays like a local match against this bot level
const LOCAL_MIN_GAP_MS = 45000, LOCAL_MIN_DUR = 40;                 // one claim per 45 s, match at least 40 s long
const LOGIN_REWARDS = [50, 60, 70, 80, 100, 120, 200];              // day 1..7 of a streak, then it starts over
// diamonds: the second currency. Earned by winning online (verified), winning the tournament (once a day) and the 7th login day.
const GEM_ONLINE_WIN = 5, GEM_ONLINE_WINS_A_DAY = 6, GEM_CHAMP = 0, GEM_STREAK7 = 40, GEM_ALL_QUESTS = 6;   // GEM_CHAMP 0: a title reported by the client pays nothing (tournaments will run on the server)   // GEM_ALL_QUESTS: paid with the last of the day's quests
// chests: mostly shards of one random item of the stated rarity, now and then a whole item. gold or gems 0 = cannot be paid that way.
// drops: [chance in %, 'item' | 'shards', rarity, how many shards]. odds = the share of each rarity among all drops (shown in the shop).
const CHESTS = [
  { id: 'c0', name: 'Rương Thường', gold: 225, gems: 0, drops: [[8, 'item', 0], [2, 'item', 1], [70, 'shards', 0, 5], [20, 'shards', 1, 3]] },
  { id: 'c1', name: 'Rương Hiếm', gold: 1500, gems: 90, drops: [[8, 'item', 1], [2, 'item', 2], [25, 'shards', 0, 10], [50, 'shards', 1, 5], [15, 'shards', 2, 3]] },
  { id: 'c2', name: 'Rương Sử thi', gold: 0, gems: 300, drops: [[4, 'item', 2], [2, 'item', 3], [25, 'shards', 1, 10], [54, 'shards', 2, 3], [15, 'shards', 3, 3]] },
  { id: 'c3', name: 'Rương Huyền thoại', gold: 0, gems: 900, drops: [[5, 'item', 3], [3, 'item', 2], [32, 'shards', 2, 10], [60, 'shards', 3, 9]] },
];
const CHEST_PITY = 10;   // the 10th chest of a kind in a row without a whole item always holds one
for (const c of CHESTS) { c.pity = CHEST_PITY; c.odds = [0, 0, 0, 0]; c.itemOdds = [0, 0, 0, 0]; for (const d of c.drops) { c.odds[d[2]] += d[0]; if (d[1] === 'item') c.itemOdds[d[2]] += d[0]; } }
// levels: experience from every finished match; level n starts at 40 * (n - 1)^2 xp; each new level pays one diamond
const levelOf = (xp) => Math.floor(Math.sqrt((xp || 0) / 40)) + 1, levelXp = (lv) => 40 * (lv - 1) * (lv - 1);
const XP_ONLINE = [12, 30], XP_LOCAL_WIN = [6, 9, 12, 16, 24], XP_LOCAL_LOSS = 4;
// Each new level pays gold (more at higher levels), diamonds (one, plus one more every ten levels) and, at even levels, a free chest: normal, epic every 5th level, legendary every 10th (the next comment line is older),
// (rare at even levels, epic every 5th, legendary every 10th). Free chests wait in e.free until the player opens them in the shop.
function levelReward(L) { return { level: L, gold: Math.min(150 + 25 * L, 900), gems: 10 + 5 * Math.floor(L / 10), chest: L % 10 === 0 ? 'c3' : L % 5 === 0 ? 'c2' : L % 2 === 0 ? 'c0' : null }; }
function addXp(e, n) {
  const l0 = levelOf(e.xp); e.xp = (e.xp || 0) + n; const l1 = levelOf(e.xp); let gold = 0, gems = 0; const chests = [];
  for (let L = l0 + 1; L <= l1; L++) {
    const r = levelReward(L);
    e.gems += r.gems; gems += r.gems; e.gold += r.gold; gold += r.gold;
    if (r.chest) { e.free = e.free || {}; e.free[r.chest] = (e.free[r.chest] || 0) + 1; chests.push(r.chest); }
    e.levelReceipts = [r, ...(e.levelReceipts || [])].slice(0, 6);
  }
  return { xp: n, levelUp: l1 - l0, levelGems: gems, levelGold: gold, levelChests: chests };
}
function openChest(p, id, pay, now, rnd) {
  const e = ensure(p, now), c = CHESTS.find((x) => x.id === id), gems = pay === 'gems', free = pay === 'free', R = rnd || Math.random;
  const price = free ? 0 : c ? (gems ? c.gems : c.gold) : 0;
  if (!c || (!price && !free)) return { ok: false, why: 'Không mở được rương này' };
  if (free && !((e.free || {})[c.id] > 0)) return { ok: false, why: 'Bạn không có rương miễn phí loại này' };
  if ((gems ? e.gems : e.gold) < price) return { ok: false, why: gems ? 'Chưa đủ kim cương (thiếu ' + (price - e.gems) + ')' : 'Chưa đủ vàng (thiếu ' + (price - e.gold) + ')' };
  let r = R() * 100, d = c.drops[c.drops.length - 1]; for (const x of c.drops) { if (r < x[0]) { d = x; break; } r -= x[0]; }
  e.pity = e.pity || {}; const dry = e.pity[c.id] || 0;
  if (d[1] !== 'item' && dry >= CHEST_PITY - 1) d = c.drops[0];   // guaranteed: a whole item of the chest's own rarity
  e.pity[c.id] = d[1] === 'item' ? 0 : dry + 1; e.quests.prog.chest = (e.quests.prog.chest || 0) + 1;
  const rar = d[2], all = Sim.GEAR.filter((g) => g.rar === rar && !g.boss), pick = (pool) => pool[Math.min(pool.length - 1, Math.floor(R() * pool.length))];
  if (free) e.free[c.id]--; else if (gems) e.gems -= price; else e.gold -= price;
  const out = { ok: true, chest: c.id, rar, spent: price, pay: free ? 'free' : gems ? 'gems' : 'gold', toSure: CHEST_PITY - e.pity[c.id] };
  // this week's wish: each chest of the wished item's own rarity has WISH_CHANCE to hold that very item, once per week
  // (already owned: the shards that build it). Every other drop follows the normal rules.
  { const w = e.wish && e.wish.week === weekOf(now) && e.wish.picked && !e.wish.got ? Sim.gearById(e.wish.picked) : null;
    if (w && c.id === 'c' + w.rar && R() < WISH_CHANCE) {
      const owned = e.items.includes(w.id), top = owned && (e.lv[w.id] || 0) >= Sim.GEAR_MAX_LV;
      if (!top) {
        e.wish.got = true; e.wish.used = true; e.pity[c.id] = 0; out.rar = w.rar; out.toSure = CHEST_PITY;
        if (!owned) { e.items.push(w.id); return Object.assign(out, { kind: 'item', item: w.id, dup: false, shards: 0, owned: true, have: e.sh[w.id] || 0, craft: Sim.CRAFT_SHARDS[w.rar], wished: true }); }
        e.sh[w.id] = (e.sh[w.id] || 0) + DUP_SHARDS[w.rar];
        return Object.assign(out, { kind: 'item', item: w.id, dup: true, shards: DUP_SHARDS[w.rar], owned: true, have: e.sh[w.id], craft: Sim.CRAFT_SHARDS[w.rar], wished: true });
      }
    } }
  if (d[1] === 'item') {   // a whole item: one the player does not have yet while there is one, otherwise shards of an owned one
    const fresh = all.filter((g) => !e.items.includes(g.id)), low = all.filter((g) => (e.lv[g.id] || 0) < Sim.GEAR_MAX_LV), dup = !fresh.length;
    if (dup && !low.length) { const gold = DUP_SHARDS[rar] * SPARE_SHARD_GOLD[rar]; e.gold += gold; return Object.assign(out, { kind: 'gold', item: null, dup: false, shards: 0, gold }); }
    const g = pick(fresh.length ? fresh : low);
    if (dup) e.sh[g.id] = (e.sh[g.id] || 0) + DUP_SHARDS[rar]; else e.items.push(g.id);
    return Object.assign(out, { kind: 'item', item: g.id, dup, shards: dup ? DUP_SHARDS[rar] : 0, owned: true, have: e.sh[g.id] || 0, craft: Sim.CRAFT_SHARDS[rar] });
  }
  // shards of one item that can still use them (not owned yet, or owned and below the top level); none left = gold instead
  const open = all.filter((g) => !e.items.includes(g.id) || (e.lv[g.id] || 0) < Sim.GEAR_MAX_LV);
  if (!open.length) { const gold = d[3] * SPARE_SHARD_GOLD[rar]; e.gold += gold; return Object.assign(out, { kind: 'gold', item: null, dup: false, shards: 0, gold }); }
  const g = pick(open); e.sh[g.id] = (e.sh[g.id] || 0) + d[3];
  return Object.assign(out, { kind: 'shards', item: g.id, dup: true, shards: d[3], owned: e.items.includes(g.id), have: e.sh[g.id], craft: Sim.CRAFT_SHARDS[rar] });
}
// daily quests: reward = gold, gems = diamonds. key = the counter in e.quests.prog (see progress() and openChest)
const QUESTS = [
  { id: 'play3', name: 'Chơi 3 trận', key: 'play', goal: 3, reward: 60, gems: 5 },
  { id: 'win2', name: 'Thắng 2 trận', key: 'win', goal: 2, reward: 80, gems: 5 },
  { id: 'online1', name: 'Chơi 1 trận online', key: 'online', goal: 1, reward: 100, gems: 6 },
  { id: 'hard1', name: 'Thắng 1 trận bot Khó trở lên hoặc trận online', key: 'hard', goal: 1, reward: 120, gems: 5 },
  { id: 'play6', name: 'Chơi 6 trận', key: 'play', goal: 6, reward: 0, gems: 4 },
  { id: 'win5', name: 'Thắng 5 trận', key: 'win', goal: 5, reward: 0, gems: 5 },
  { id: 'chest1', name: 'Mở 1 rương', key: 'chest', goal: 1, reward: 0, gems: 4 },
];

// make sure the record has an economy block for today (creates it for old players; `char` = the character they were using)
function ensure(p, now, char) {
  const d = dayOf(now);
  if (!p.eco) {
    p.eco = { gold: START_GOLD, owned: FREE_CHARS.slice(), login: { day: 0, streak: 0 }, quests: { day: d, prog: {}, claimed: [] }, local: { day: d, gold: 0, last: 0 } };
    if (MUST_OWN.includes(char)) p.eco.owned.push(char);            // players from before the shop keep the character they had picked
  }
  const e = p.eco;
  if (!e.items) e.items = [];
  if (typeof e.gems !== 'number') e.gems = 0;
  if (typeof e.xp !== 'number') e.xp = 0;
  if (typeof e.shards !== 'number') e.shards = 0;
  if (e.shards > 0) { e.gold += e.shards * SPARE_SHARD_GOLD[0]; e.shards = 0; }   // universal shards no longer exist: paid out in gold
  if (!e.lv) e.lv = {};
  if (!e.sh) e.sh = {};
  if (!plain(e.equip)) e.equip = {};
  if (!isChar(e.char)) e.char = isChar(char) ? char : 'cat';
  if (!plain(e.outfits)) { e.outfits = {}; if (Object.keys(e.equip).length) e.outfits[e.char] = Object.assign({}, e.equip); }   // old save: the global loadout goes to the character in use
  dedupeOutfits(e);                                                 // one item on one character (repairs saves from before that rule)
  e.equip = outfitOf(e, e.char);
  if (e.quests.day !== d) e.quests = { day: d, prog: {}, claimed: [] };
  if (e.local.day !== d) e.local = { day: d, gold: 0, xp: 0, last: e.local.last || 0 };
  if (typeof e.local.xp !== 'number') e.local.xp = 0;
  return e;
}
function view(p, now, char) {
  const e = ensure(p, now), d = dayOf(now);
  const canLogin = e.login.day !== d;
  const next = e.login.day === d - 1 ? e.login.streak % LOGIN_REWARDS.length + 1 : 1;   // the streak day a claim today would be
  return {
    levelReceipts: e.levelReceipts || [],
    t: 'wallet', freeChests: Object.assign({}, e.free), levelRewards: [1, 2, 3, 4, 5, 6].map((k) => levelReward(levelOf(e.xp) + k)), xp: e.xp, level: levelOf(e.xp), levelAt: levelXp(levelOf(e.xp)), levelNext: levelXp(levelOf(e.xp) + 1), gold: e.gold, gems: e.gems, shards: e.shards, sh: Object.assign({}, e.sh), lv: Object.assign({}, e.lv), rules: { setGold: SET_GOLD, dup: DUP_SHARDS, craft: CRAFT_COST, craftShards: CRAFT_SHARDS, itemShardGems: Sim.ITEM_SHARD_PRICE, itemShardGold: Sim.ITEM_SHARD_GOLD, upSp: UP_SP, uniRate: UNI_RATE, setGems: SET_GEMS, packs: SHARD_PACKS }, chests: CHESTS, gemRules: { onlineWinsADay: GEM_ONLINE_WINS_A_DAY, online: GEM_ONLINE_WIN, champ: GEM_CHAMP, streak7: GEM_STREAK7, allQuests: GEM_ALL_QUESTS }, owned: e.owned.slice(), prices: PRICES, free: FREE_CHARS,
    items: e.items.slice(), equip: Object.assign({}, outfitOf(e, char)), char: isChar(char) ? char : e.char, oneWearer: true,
    outfits: Object.fromEntries(CHAR_IDS.map((c) => [c, Object.assign({}, plain(e.outfits[c]) ? e.outfits[c] : {})])),
    login: { can: canLogin, streak: canLogin ? next : e.login.streak, reward: canLogin ? LOGIN_REWARDS[next - 1] : 0, rewards: LOGIN_REWARDS },
    quests: QUESTS.map((q) => ({ id: q.id, name: q.name, goal: q.goal, reward: q.reward, gems: q.gems, prog: Math.min(q.goal, e.quests.prog[q.key] || 0), claimed: e.quests.claimed.includes(q.id) })),
    daily: dailyView(e, now),
    boss: bossView(e, now), pity: Object.assign({}, e.pity), wish: (() => { const w = wishState(e, now); return { offers: w.offers.slice(), used: !!w.used, picked: w.picked || null, got: !!w.got, chance: Math.round(WISH_CHANCE * 100), shards: WISH_SHARDS, daysLeft: 7 - ((dayOf(now) + 3) % 7) }; })(), localLeft: Math.max(0, LOCAL_DAILY_CAP - e.local.gold), localXpLeft: Math.max(0, LOCAL_DAILY_XP - e.local.xp),
  };
}
function progress(e, win, online, hard) {
  const pr = e.quests.prog;
  pr.play = (pr.play || 0) + 1; if (win) pr.win = (pr.win || 0) + 1; if (online) pr.online = (pr.online || 0) + 1; if (win && hard) pr.hard = (pr.hard || 0) + 1;
}
// gold and experience that count against the daily allowance for matches nobody else took part in
function capped(e, wantGold, wantXp) {
  const gold = Math.max(0, Math.min(wantGold, LOCAL_DAILY_CAP - e.local.gold)), xp = Math.max(0, Math.min(wantXp, LOCAL_DAILY_XP - e.local.xp));
  e.local.gold += gold; e.local.xp += xp; e.gold += gold;
  return { gold, x: addXp(e, xp) };
}
// online match finished on this server: always trusted. info.hits = shots this player made; info.vsBots = the other team had no human at the start
function grantOnline(p, win, now, info) {
  const e = ensure(p, now), I = info || {};
  if (I.hits !== undefined && I.hits <= 1) return { gold: 0, gems: 0, xp: 0, levelUp: 0, levelGold: 0, levelChests: [], why: 'Không đánh quả nào, không tính thưởng' };
  if (I.vsBots) {   // nobody to beat but the server's bots: same pay and the same daily allowance as a local bot match, no diamond for the win
    progress(e, win, true, false);
    const want = win ? LOCAL_WIN[BOT_ROOM_DIFF] : LOCAL_LOSS, c = capped(e, want, win ? XP_LOCAL_WIN[BOT_ROOM_DIFF] : XP_LOCAL_LOSS);
    return { gold: c.gold, gems: c.x.levelGems, xp: c.x.xp, levelUp: c.x.levelUp, levelGems: c.x.levelGems, levelGold: c.x.levelGold, levelChests: c.x.levelChests, why: c.gold < want ? 'Đã chạm trần vàng đấu bot hôm nay' : win ? 'Thắng trận với bot' : 'Hoàn thành trận với bot' };
  }
  const gold = win ? ONLINE_WIN : ONLINE_LOSS;
  e.gold += gold; progress(e, win, true, true); const x = addXp(e, XP_ONLINE[win ? 1 : 0]);
  if (!e.onl || e.onl.day !== dayOf(now)) e.onl = { day: dayOf(now), wins: 0 };
  const winGems = win && e.onl.wins < GEM_ONLINE_WINS_A_DAY ? GEM_ONLINE_WIN : 0; if (win) e.onl.wins++; e.gems += winGems; const gems = winGems + x.levelGems;
  return { gold, gems, xp: x.xp, levelUp: x.levelUp, levelGems: x.levelGems, levelGold: x.levelGold, levelChests: x.levelChests, why: win ? 'Thắng trận online' : 'Hoàn thành trận online' };
}
// local match reported by the client: bounded
function grantLocal(p, msg, now) {
  const e = ensure(p, now);
  const dur = +msg.dur || 0, diff = Math.max(0, Math.min(4, msg.diff | 0)), win = !!msg.win;
  if (dur < LOCAL_MIN_DUR) return { gold: 0, why: 'Trận quá ngắn, không tính thưởng' };
  if (now - e.local.last < LOCAL_MIN_GAP_MS) return { gold: 0, why: 'Vừa nhận thưởng trận trước, chờ một chút' };
  e.local.last = now; progress(e, win, false, diff >= 3);
  const want = win ? LOCAL_WIN[diff] : LOCAL_LOSS, c = capped(e, want, win ? XP_LOCAL_WIN[diff] : XP_LOCAL_LOSS), gold = c.gold, x = c.x;
  let gems = 0; if (msg.champ && win && e.champDay !== dayOf(now)) { e.champDay = dayOf(now); gems = GEM_CHAMP; e.gems += gems; }   // tournament title: once a day
  gems += x.levelGems;
  return { gold, gems, xp: x.xp, levelUp: x.levelUp, levelGems: x.levelGems, levelGold: x.levelGold, levelChests: x.levelChests, why: gold < want ? 'Đã chạm trần vàng đấu bot hôm nay' : win ? 'Thắng trận' : 'Hoàn thành trận' };
}
function claimLogin(p, now) {
  const e = ensure(p, now), d = dayOf(now);
  if (e.login.day === d) return { gold: 0, why: 'Hôm nay đã nhận rồi' };
  const streak = e.login.day === d - 1 ? e.login.streak % LOGIN_REWARDS.length + 1 : 1;
  e.login = { day: d, streak };
  const gold = LOGIN_REWARDS[streak - 1]; e.gold += gold; const gems = streak === 7 ? GEM_STREAK7 : 0; e.gems += gems;
  return { gold, gems, why: 'Quà đăng nhập ngày ' + streak };
}
function claimQuest(p, id, now) {
  const e = ensure(p, now), q = QUESTS.find((x) => x.id === id);
  if (!q || e.quests.claimed.includes(q.id) || (e.quests.prog[q.key] || 0) < q.goal) return { gold: 0, why: 'Nhiệm vụ chưa xong' };
  e.quests.claimed.push(q.id); e.gold += q.reward;
  const bonus = e.quests.claimed.length === QUESTS.length ? GEM_ALL_QUESTS : 0, gems = q.gems + bonus; e.gems += gems;   // bonus: the last quest of the day
  return { gold: q.reward, gems, why: bonus ? 'Xong cả ' + QUESTS.length + ' nhiệm vụ hôm nay' : 'Nhiệm vụ: ' + q.name };
}
// TEMPORARY, for testing before release: every account gets 3000 gold once. Remove (with the call in server.js) before real players.
function testGift(p, now) { const e = ensure(p, now); if (e.tg1) return false; e.tg1 = 1; e.gold += 3000; return true; }
function buyChar(p, id, now) {
  const e = ensure(p, now), price = Object.prototype.hasOwnProperty.call(PRICES, id) ? PRICES[id] : null;
  if (price === null || e.owned.includes(id)) return { ok: false, why: 'Không mua được nhân vật này' };
  if (e.gold < price) return { ok: false, why: 'Chưa đủ vàng (thiếu ' + (price - e.gold) + ')' };
  e.gold -= price; e.owned.push(id);
  return { ok: true, char: id, spent: price, why: 'Đã mở khoá nhân vật' };
}
// may this player use the character online?
const canUse = (p, id, now) => !MUST_OWN.includes(id) || ensure(p, now).owned.includes(id);

// ---- shards: a duplicate from a chest turns into shards; shards craft a missing item or upgrade an owned one. Whole sets are sold for diamonds.
// Item shards (e.sh[id]): a duplicate from a chest gives DUP_SHARDS shards of that very item; they upgrade that item (UP_SP per level).
// Universal shards (e.shards, from packs) stand in for missing item shards at UNI_RATE universal per item shard (by rarity) and craft set pieces.
const DUP_SHARDS = Sim.CRAFT_SHARDS.slice(),   /* a whole item you already own = the shards that build it */ _dup = 0, UP_SP = Sim.UPGRADE_COST, UNI_RATE = Sim.UPGRADE_RATE, CRAFT_SHARDS = Sim.CRAFT_SHARDS;
const CRAFT_COST = CRAFT_SHARDS;   // only shards of that very item count, for building it and for every upgrade level
const SPARE_SHARD_GOLD = [20, 60, 150, 400];   // gold per shard when a chest has no item left that could use its shards; also paid for old universal shards (first rate)
const SET_GEMS = [825, 3150, 17550, 37500], SET_GOLD = [16500, 63000, 0, 0];   // SET_GOLD 0 = that rarity is not sold for gold                                    // a complete six-piece set by rarity; owned pieces are taken off the price
const SHARD_PACKS = [];   // universal shards are gone: nothing replaces an item's own shards
const setPrice = (e, sid) => { const ps = Sim.GEAR.filter((g) => g.set === sid), miss = ps.filter((g) => !e.items.includes(g.id)).length; return ps.length && !ps[0].boss ? Math.ceil(SET_GEMS[ps[0].rar] * miss / 6) : 0; };   // SET_GEMS is the price of six pieces; smaller sets cost less
const setGold = (e, sid) => { const ps = Sim.GEAR.filter((g) => g.set === sid), miss = ps.filter((g) => !e.items.includes(g.id)).length; return ps.length && !ps[0].boss ? Math.ceil(SET_GOLD[ps[0].rar] * miss / 6) : 0; };
// Weekly wish list: each week the player is shown WISH_OFFERS random items (one legendary, the rest epic, only ones that can still use shards)
// and may change or clear the pin until the wish succeeds. While it is pinned, every chest of that item's own rarity (epic chest
// for an epic item, legendary chest for a legendary one) has WISH_CHANCE to hold that very item - once; after it has dropped the wish
// is spent for the week. Next week: new random offers.
const WISH_OFFERS = 3, WISH_SHARDS = 0, WISH_CHANCE = 0.15, weekOf = (now) => Math.floor((dayOf(now) + 3) / 7);   // weeks start on Monday (day 0 = Thursday 1970-01-01)
function wishState(e, now, rnd) {
  const w = weekOf(now), R = rnd || Math.random;
  if (!e.wish || e.wish.week !== w) {
    const can = (g) => !e.items.includes(g.id) || (e.lv[g.id] || 0) < Sim.GEAR_MAX_LV, take = (pool, n) => { const a = pool.slice(), out = []; while (out.length < n && a.length) out.push(a.splice(Math.min(a.length - 1, Math.floor(R() * a.length)), 1)[0].id); return out; };
    const leg = take(Sim.GEAR.filter((g) => g.rar === 3 && !g.boss && can(g)), 1), epic = take(Sim.GEAR.filter((g) => g.rar === 2 && !g.boss && can(g)), WISH_OFFERS - leg.length);
    e.wish = { week: w, offers: leg.concat(epic), used: false };
  }
  // Old saves marked the week used as soon as a player pinned an item.
  e.wish.used = !!e.wish.got;
  return e.wish;
}
function wishPick(p, id, now) {
  const e = ensure(p, now), w = wishState(e, now), g = Sim.gearById(id);
  if (w.got) return { ok: false, why: 'Bạn đã nhận món ước tuần này' };
  if (id === '') { w.picked = null; return { ok: true, wish: null, why: 'Đã bỏ ghim món ước' }; }
  if (!g || !w.offers.includes(g.id)) return { ok: false, why: 'Chọn một trong các món đang được đưa ra' };
  w.picked = g.id;
  return { ok: true, wish: g.id, why: 'Đã ghim ' + g.name + ': tuần này mỗi rương ' + Sim.GEAR_RARITY[g.rar] + ' có ' + Math.round(WISH_CHANCE * 100) + '% ra món này (một lần)' };
}
// wear === true also puts the pieces on `char`; the game client never asks for that: it shows a dialog and sends equip requests
function buySet(p, sid, now, pay, char, wear) {
  const e = ensure(p, now), ps = Sim.GEAR.filter((g) => g.set === sid), gold = pay === 'gold', price = gold ? setGold(e, sid) : setPrice(e, sid);
  if (!ps.length || !price) return { ok: false, why: gold && ps.length ? 'Bộ này chỉ mua bằng kim cương' : 'Không mua được bộ này' };
  if (gold) { if (e.gold < price) return { ok: false, why: 'Chưa đủ vàng (thiếu ' + (price - e.gold) + ')' }; e.gold -= price; for (const g of ps) { if (!e.items.includes(g.id)) e.items.push(g.id); if (wear === true) putOn(e, char, g); } return { ok: true, set: sid, spent: price, pay: 'gold', worn: wear === true, why: wear === true ? 'Đã mua cả bộ, đã mặc' : 'Đã mua cả bộ' }; }
  if (e.gems < price) return { ok: false, why: 'Chưa đủ kim cương (thiếu ' + (price - e.gems) + ')' };
  e.gems -= price; for (const g of ps) { if (!e.items.includes(g.id)) e.items.push(g.id); if (wear === true) putOn(e, char, g); }
  return { ok: true, set: sid, spent: price, worn: wear === true, why: wear === true ? 'Đã mua cả bộ, đã mặc' : 'Đã mua cả bộ' };
}
function craftGear(p, id, now, char, wear) {
  const e = ensure(p, now), g = Sim.gearById(id);
  if (!g || e.items.includes(g.id)) return { ok: false, why: 'Không ghép được món này' };
  const need = CRAFT_SHARDS[g.rar], have = e.sh[g.id] || 0;
  if (have < need) return { ok: false, why: 'Cần thêm ' + (need - have) + ' mảnh ' + g.name + ' để ghép' };
  e.sh[g.id] -= need; e.items.push(g.id); if (wear === true) putOn(e, char, g);
  return { ok: true, item: g.id, own: need, uni: 0, spent: need, worn: wear === true, why: (wear === true ? 'Đã ghép và mặc ' : 'Đã ghép ') + g.name };
}
function upgradeGear(p, id, now) {
  const e = ensure(p, now), g = Sim.gearById(id), lv = g ? e.lv[g.id] || 0 : 0;
  if (!g || !e.items.includes(g.id)) return { ok: false, why: 'Bạn chưa có món này' };
  if (lv >= Sim.GEAR_MAX_LV) return { ok: false, why: 'Món này đã ở cấp cao nhất' };
  const have = e.sh[g.id] || 0;
  const need = Sim.upgradeCost(lv, g.rar, have).need;
  if (have < need) return { ok: false, why: 'Cần thêm ' + (need - have) + ' mảnh ' + g.name + ' để lên +' + (lv + 1) };
  e.sh[g.id] -= need; e.lv[g.id] = lv + 1;
  return { ok: true, item: g.id, lv: lv + 1, own: need, uni: 0, why: g.name + ' lên cấp ' + (lv + 1) };
}
function buyShards(p, id, now) {
  const e = ensure(p, now), k = SHARD_PACKS.find((x) => x.id === id);
  if (!k) return { ok: false, why: 'Không có gói này' };
  if (k.gems) { if (e.gems < k.gems) return { ok: false, why: 'Chưa đủ kim cương (thiếu ' + (k.gems - e.gems) + ')' }; e.gems -= k.gems; }
  else { if (e.gold < k.gold) return { ok: false, why: 'Chưa đủ vàng (thiếu ' + (k.gold - e.gold) + ')' }; e.gold -= k.gold; }
  e.shards += k.shards;
  return { ok: true, shards: k.shards, why: '+' + k.shards + ' mảnh vạn năng' };
}
// 10 shards of one chosen item (owned or not): diamonds, or gold for the two lower rarities
function buyItemShards(p, id, now, pay) {
  const e = ensure(p, now), item = Sim.gearById(id);
  if (!item || (e.items.includes(item.id) && (e.lv[item.id] || 0) >= Sim.GEAR_MAX_LV)) return { ok: false, why: 'Món này đã ở cấp cao nhất' };
  const gold = pay === 'gold', price = gold ? Sim.ITEM_SHARD_GOLD[item.rar] : Sim.ITEM_SHARD_PRICE[item.rar];
  if (item.boss) return { ok: false, why: 'Mảnh của bộ boss chỉ rơi khi thắng boss đó' };
  if (!price) return { ok: false, why: 'Mảnh loại này chỉ mua bằng kim cương' };
  if ((gold ? e.gold : e.gems) < price) return { ok: false, why: gold ? 'Chưa đủ vàng (thiếu ' + (price - e.gold) + ')' : 'Chưa đủ kim cương (thiếu ' + (price - e.gems) + ')' };
  if (gold) e.gold -= price; else e.gems -= price; e.sh[item.id] = (e.sh[item.id] || 0) + 10;
  return { ok: true, item: item.id, itemShards: 10, spent: price, pay: gold ? 'gold' : 'gems' };
}
// ---- daily shop ("Cửa hàng hôm nay"): six offers of item shards, rolled once a day per account (same day boundary as the quests),
// each can be bought once that day. Weak tiers for gold every day; strong tiers for diamonds, seldom and few. Base prices are the
// ordinary ones (Sim.ITEM_SHARD_GOLD / ITEM_SHARD_PRICE per 10 shards): price = base / 10 * shards * (1 - off), rounded (a half rounds
// down: 112.5 -> 112). The shards are the item's OWN shards. State: e.daily = { day, slots: [{ id, bought } | null] } (null = that
// slot has nothing today), e.dseed = the account's seed, so the same account sees the same offers all day whatever it reloads.
// Which item (kept equal to the pace simulation, review/pace-retune/monetise.js): "the set being built" = the unfinished set with
// the most owned pieces, then the most shards. If that set has the slot's rarity, with DAILY_FOCUS the slot shows its missing piece
// with the most shards; otherwise one item of the rarity that can still use shards (not owned, or below +10), drawn with weight
// 1 + DAILY_W_SET [piece of that set] + DAILY_W_CLOSE [not owned, at least half its craft shards] + DAILY_W_OWNED [owned, below +10].
// No item twice on one day.
const DAILY_OFF_GOLD = 0.2, DAILY_OFF_GEMS = 0.5, DAILY_FOCUS = 0.8, DAILY_W_SET = 6, DAILY_W_CLOSE = 3, DAILY_W_OWNED = 2;
const DAILY_SLOTS = [
  { cur: 'gold', rar: 0, shards: 10, off: DAILY_OFF_GOLD, chance: 1 }, { cur: 'gold', rar: 0, shards: 10, off: DAILY_OFF_GOLD, chance: 1 },
  { cur: 'gold', rar: 1, shards: 10, off: DAILY_OFF_GOLD, chance: 1 }, { cur: 'gold', rar: 1, shards: 10, off: DAILY_OFF_GOLD, chance: 1 },
  { cur: 'gems', rar: 2, shards: 5, off: DAILY_OFF_GEMS, chance: 0.5 }, { cur: 'gems', rar: 3, shards: 5, off: DAILY_OFF_GEMS, chance: 0.4 },
];
const dailyBase = (s) => (s.cur === 'gold' ? Sim.ITEM_SHARD_GOLD : Sim.ITEM_SHARD_PRICE)[s.rar] / 10 * s.shards;   // the ordinary price of that many shards
const dailyPrice = (s) => Math.ceil(dailyBase(s) * (1 - s.off) - 0.5 - 1e-9);                                      // rounded, a half goes down
const SET_PIECES = {}; for (const g of Sim.GEAR) if (g.set) (SET_PIECES[g.set] = SET_PIECES[g.set] || []).push(g);
const canUseShards = (e, g) => !e.items.includes(g.id) || (e.lv[g.id] || 0) < Sim.GEAR_MAX_LV;
function buildingSet(e) {
  let best = null, bk = 0;
  for (const sid of Object.keys(SET_PIECES)) { const ps = SET_PIECES[sid]; if (ps[0].boss || ps.every((g) => e.items.includes(g.id))) continue;
    const k = ps.filter((g) => e.items.includes(g.id)).length * 1000 + ps.reduce((a, g) => a + (e.sh[g.id] || 0), 0); if (k > bk) { bk = k; best = sid; } }
  return best;
}
function focusPiece(e, sid) { const un = (SET_PIECES[sid] || []).filter((g) => !e.items.includes(g.id)); return un.length ? un.reduce((a, b) => ((e.sh[b.id] || 0) > (e.sh[a.id] || 0) ? b : a)) : null; }
function dailyDraw(e, rar, sid, taken, R) {
  const pool = Sim.GEAR.filter((g) => g.rar === rar && !g.boss && canUseShards(e, g) && !taken.has(g.id)); if (!pool.length) return null;
  const w = pool.map((g) => 1 + (sid && g.set === sid ? DAILY_W_SET : 0) + (!e.items.includes(g.id) && (e.sh[g.id] || 0) * 2 >= Sim.CRAFT_SHARDS[g.rar] ? DAILY_W_CLOSE : 0) + (e.items.includes(g.id) ? DAILY_W_OWNED : 0));
  let x = R() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < pool.length; i++) { x -= w[i]; if (x < 0) return pool[i]; } return pool[pool.length - 1];
}
// the account's own random numbers for one day (mulberry32 seeded with account seed + day)
function dailyRandom(seed, day) { let a = (Math.imul(seed | 0, 0x9E3779B1) ^ Math.imul(day | 0, 0x85EBCA6B)) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// today's offers (rolled on first use each day; rnd only for tests)
function dailyState(e, now, rnd) {
  const d = dayOf(now);
  if (!Number.isInteger(e.dseed)) e.dseed = Math.floor(Math.random() * 0x7fffffff);
  if (plain(e.daily) && e.daily.day === d && Array.isArray(e.daily.slots) && e.daily.slots.length === DAILY_SLOTS.length) return e.daily;
  const R = rnd || dailyRandom(e.dseed, d), sid = buildingSet(e), srar = sid ? SET_PIECES[sid][0].rar : -1, taken = new Set(), slots = [];
  for (const s of DAILY_SLOTS) {
    if (s.chance < 1 && R() >= s.chance) { slots.push(null); continue; }                 // not on sale today
    let g = s.rar === srar && R() < DAILY_FOCUS ? focusPiece(e, sid) : null; if (g && taken.has(g.id)) g = null;
    if (!g) g = dailyDraw(e, s.rar, sid, taken, R);
    if (!g) { slots.push(null); continue; }                                              // nothing of this rarity can use shards any more
    taken.add(g.id); slots.push({ id: g.id, bought: false });
  }
  e.daily = { day: d, slots }; return e.daily;
}
function dailyView(e, now) {
  const D = dailyState(e, now);
  return { day: D.day, resetIn: DAY_MS - (((now + TZ_MS) % DAY_MS) + DAY_MS) % DAY_MS, slots: DAILY_SLOTS.map((s, i) => { const o = D.slots[i], g = o ? Sim.gearById(o.id) : null;
    return { cur: s.cur, rar: s.rar, shards: s.shards, off: Math.round(s.off * 100), chance: Math.round(s.chance * 100), price: dailyPrice(s), base: dailyBase(s), id: g ? g.id : null, bought: !!(g && o.bought) }; }) };
}
// buy slot i (0..5) of today's shop: once a day, the item's own shards
function buyDaily(p, i, now) {
  const e = ensure(p, now), s = Number.isInteger(i) && i >= 0 && i < DAILY_SLOTS.length ? DAILY_SLOTS[i] : null;
  if (!s) return { ok: false, why: 'Không có ô hàng này' };
  const o = dailyState(e, now).slots[i], g = plain(o) ? Sim.gearById(o.id) : null;
  if (!g) return { ok: false, why: 'Hôm nay ô này không có hàng' };
  if (o.bought) return { ok: false, why: 'Hôm nay bạn đã mua ô này rồi' };
  if (!canUseShards(e, g)) return { ok: false, why: 'Món này đã ở cấp cao nhất' };
  const price = dailyPrice(s), gold = s.cur === 'gold';
  if ((gold ? e.gold : e.gems) < price) return { ok: false, why: gold ? 'Chưa đủ vàng (thiếu ' + (price - e.gold) + ')' : 'Chưa đủ kim cương (thiếu ' + (price - e.gems) + ')' };
  if (gold) e.gold -= price; else e.gems -= price; e.sh[g.id] = (e.sh[g.id] || 0) + s.shards; o.bought = true;
  return { ok: true, item: g.id, itemShards: s.shards, spent: price, pay: gold ? 'gold' : 'gems', daily: i };
}
// ---- gear: owned items and what is worn (one per slot). The catalogue (prices, stats) is in sim.js.
function buyGear(p, id, now, char, wear) {
  const e = ensure(p, now), g = Sim.gearById(id);
  if (!g || e.items.includes(g.id)) return { ok: false, why: 'Không mua được món này' };
  if (g.boss) return { ok: false, why: 'Món của bộ boss: chỉ rơi khi thắng boss đó, hoặc ghép từ mảnh của nó' };
  if (g.set) return { ok: false, why: 'Món của bộ đồ: mua cả bộ bằng kim cương, mở rương hoặc ghép mảnh' };
  if (e.gold < g.price) return { ok: false, why: 'Chưa đủ vàng (thiếu ' + (g.price - e.gold) + ')' };
  e.gold -= g.price; e.items.push(g.id); if (wear === true) putOn(e, char, g);      // not worn unless asked: the client asks the player first
  return { ok: true, item: g.id, spent: g.price, worn: wear === true, why: 'Đã mua ' + g.name };
}
// wear an owned item, or take a slot off (id = null), on one character (char; left out = the character in use).
// An item worn by another character is refused ({ taken: that character }) unless move === true: then it comes off that character.
function equip(p, slot, id, now, char, move) {
  const e = ensure(p, now);
  if (!Sim.GEAR_SLOTS.some((s) => s[0] === slot)) return { ok: false };
  if (char !== undefined && char !== null && !isChar(char)) return { ok: false };
  const fit = outfitOf(e, char), who = isChar(char) ? char : e.char;
  if (id === null || id === undefined || id === '') { delete fit[slot]; return { ok: true }; }
  const g = Sim.gearById(id);
  if (!g || g.slot !== slot || !e.items.includes(g.id)) return { ok: false };
  const other = wearerOf(e, g.id, who);
  if (other && move !== true) return { ok: false, taken: other, item: g.id, char: who, why: g.name + ' đang được ' + charName(other) + ' mặc' };
  if (other) stripItem(e, g.id, who);
  fit[slot] = g.id; return other ? { ok: true, moved: other } : { ok: true };
}
// who wears an owned item right now (a character id), or null
function wearer(p, id, now) { const e = ensure(p, now); return e.items.includes(id) ? wearerOf(e, id) : null; }
// the valid part of a loadout: known slots holding an owned item of that slot
function cleanOutfit(e, fit) { const out = {}; for (const [slot] of Sim.GEAR_SLOTS) { const id = Object.prototype.hasOwnProperty.call(fit, slot) ? fit[slot] : null, g = typeof id === 'string' ? Sim.gearById(id) : null; if (g && g.id === id && g.slot === slot && e.items.includes(g.id)) out[slot] = g.id; } return out; }
// ids worn right now by one character (only owned, known items; char left out = the character in use)
function equipped(p, now, char) { const e = ensure(p, now); return Object.values(outfitOf(e, char)).filter((id) => e.items.includes(id) && Sim.gearById(id)).map((id) => (e.lv[id] ? id + '+' + e.lv[id] : id)); }
// the character in use changed (hello / profile): e.equip follows it
function setChar(p, char, now) { const e = ensure(p, now); if (!isChar(char)) return false; e.char = char; e.equip = outfitOf(e, char); return true; }
// one character's outfit, slot by slot ({} when it wears nothing)
function outfit(p, char, now) { const e = ensure(p, now); return isChar(char) ? cleanOutfit(e, outfitOf(e, char)) : null; }
// "wear this outfit on every character" is gone: an item is worn by one character at a time. Kept so an old client gets an answer.
function copyOutfit(p, char, now) {
  ensure(p, now);
  return { ok: false, why: isChar(char) ? 'Mỗi món chỉ một nhân vật mặc được, nên không mặc chung một bộ cho mọi nhân vật được nữa' : 'Không có nhân vật này' };
}

module.exports = { wearer, dedupeOutfits, buyDaily, dailyState, dailyView, dailyPrice, dailyBase, buildingSet, DAILY_SLOTS, DAILY_OFF_GOLD, DAILY_OFF_GEMS, DAILY_FOCUS, DAILY_W_SET, DAILY_W_CLOSE, DAILY_W_OWNED, CHAR_IDS, setChar, outfit, copyOutfit, wishPick, wishState, WISH_OFFERS, WISH_SHARDS, WISH_CHANCE, setGold, SET_GOLD, GEM_ONLINE_WINS_A_DAY, CHEST_PITY, QUESTS, CRAFT_SHARDS, GEM_ALL_QUESTS, LOCAL_DAILY_XP, BOT_ROOM_DIFF, buyItemShards, testGift, levelReward, levelOf, levelXp, XP_ONLINE, XP_LOCAL_WIN, XP_LOCAL_LOSS, buySet, craftGear, upgradeGear, buyShards, setPrice, DUP_SHARDS, CRAFT_COST, UP_SP, UNI_RATE, SET_GEMS, SHARD_PACKS, openChest, CHESTS, GEM_ONLINE_WIN, GEM_CHAMP, GEM_STREAK7, buyGear, equip, equipped, ensure, view, grantOnline, grantLocal, claimLogin, claimQuest, buyChar, canUse, dayOf, PRICES, FREE_CHARS, MUST_OWN, QUESTS, LOGIN_REWARDS, LOCAL_DAILY_CAP, START_GOLD, LOCAL_WIN, LOCAL_LOSS, ONLINE_WIN, ONLINE_LOSS };

// ------------------------------------------------------------------ boss mode (apply-boss-economy.py)
// A boss fight runs on the server (server.js, room mode 'boss'), so its result is trusted. The pot of a tier is split evenly over the
// FIGHTING SLOTS the room was started with (1 or 2); a slot played by a bot burns its share.
//   first win over a boss tier on a day : the full share (x BOSS_DAY_BONUS for the boss of the day) + one roll of the tier's BOSS CHEST;
//                                         diamonds ONLY for the boss of the day (BOSS_GEMS by tier, to each player, not split: at most
//                                         6 a day); gold / xp of first wins have a daily allowance of their own (BOSS_DAILY_GOLD / _XP)
//   every further win over it that day  : BOSS_REPEAT of the share, counted under the allowance of bot matches (LOCAL_DAILY_CAP /
//                                         LOCAL_DAILY_XP), no diamonds, a roll of the small repeat table for the first
//                                         BOSS_REPEAT_DROPS repeats of the day
//   a loss                              : BOSS_LOSS of the share, under the same bot-match allowance, only when the fight lasted
//                                         BOSS_LOSS_MIN_POINTS points
// Nothing at all for a seat that was not there at the end, was played by the stand-in bot for more than 30% of the points, or made
// fewer than BOSS_MIN_HITS shots. A win that pays nothing is not recorded either (no tier unlocked by being carried).
//
// THE BOSS CHEST (owner, 2026-11-25: "like opening a chest, a roll with odds, not a targeted payout"). Tier I rolls for the boss's Hiếm
// set, tier II for its Sử thi set, tier III for its Huyền thoại set. Rows as in CHESTS: [chance in %, 'item' | 'shards' | 'gold', amount].
//   'item'   a whole piece of that set: one the player does not own while there is one, otherwise the shards that build it (DUP_SHARDS)
//            of a piece below +10, otherwise spare gold - the chest rule. Guaranteed on the roll that fills the counter (`pity` full
//            rolls of that boss tier in a row without a whole piece).
//   'shards' that many shards of ONE RANDOM piece of the set that can still use them (not owned, or below +10) - not steered to the
//            piece being built; no such piece = spare gold (SPARE_SHARD_GOLD), as in chests
//   'gold'   that much gold
// A two-slot fight is split: the whole-piece chance is halved (the rest goes to the gold row), shard rows give half (rounded up) and
// the roll fills the counter by half. The boss of the day gives x BOSS_DAY_BONUS shards (rounded up). Only BOSS_ROLLS_A_DAY[tier]
// full rolls a day per tier (whatever the boss): a first win past that rolls the repeat table instead, so playing all six bosses does
// not build six sets at once. Repeat rolls never hold a whole piece and do not touch the counter.
// rnd is called exactly twice for every roll (row, then piece) and never otherwise.
const BOSS_POT = [120, 240, 400], BOSS_XP = [18, 36, 60], BOSS_GEMS = [1, 2, 3];   // BOSS_GEMS: the boss of the day only
const BOSS_REPEAT = 0.25, BOSS_LOSS = 0.1, BOSS_LOSS_MIN_POINTS = 11, BOSS_MIN_HITS = 15, BOSS_MIN_CTRL = 0.7;
const BOSS_DAILY_GOLD = 600, BOSS_DAILY_XP = 150, BOSS_DAY_BONUS = 1.5, BOSS_REPEAT_DROPS = 3, BOSS_ROLLS_A_DAY = [3, 2, 1];
const BOSS_CHEST = [
  { tier: 1, rar: 1, pity: 5, drops: [[8, 'item', 0], [22, 'shards', 8], [50, 'shards', 3], [20, 'gold', 60]], repeat: [[30, 'shards', 1], [70, 'gold', 20]] },
  { tier: 2, rar: 2, pity: 18, drops: [[2, 'item', 0], [18, 'shards', 6], [50, 'shards', 2], [30, 'gold', 120]], repeat: [[15, 'shards', 1], [85, 'gold', 30]] },
  { tier: 3, rar: 3, pity: 50, drops: [[0.5, 'item', 0], [14.5, 'shards', 4], [45, 'shards', 1], [40, 'gold', 250]], repeat: [[5, 'shards', 1], [95, 'gold', 40]] },
];
// the table one roll really uses: kind = 'full' | 'repeat', slots = fighting slots, daily = the boss of the day
function bossTable(tier, kind, slots, daily) {
  const C = BOSS_CHEST[tier - 1], two = slots === 2, rows = (kind === 'repeat' ? C.repeat : C.drops).map((d) => d.slice()); let moved = 0;
  for (const d of rows) {
    if (d[1] === 'item' && two) { moved += d[0] / 2; d[0] /= 2; }
    if (d[1] === 'shards') d[2] = Math.ceil(d[2] * (daily ? BOSS_DAY_BONUS : 1) / (two ? 2 : 1));
  }
  if (moved) rows.find((d) => d[1] === 'gold')[0] += moved;
  return rows;
}
const bossOfDay = (now) => { const n = Sim.BOSSES.length; return Sim.BOSSES[((dayOf(now) % n) + n) % n].id; };
// e.boss: wins[boss id] = highest tier beaten (kept for ever), pity[boss id + tier] = HALF rolls of that boss tier without a whole piece
// (a one-slot roll counts 2, a two-slot roll 1; the guarantee comes at 2 x pity), and today's counters (clears, gold, xp, repeat drops,
// rolls[tier] = full rolls made today)
function bossState(e, now) {
  const d = dayOf(now);
  if (!e.boss || typeof e.boss !== 'object') e.boss = { wins: {}, pity: {}, day: d, clears: {}, gold: 0, xp: 0, drops: 0, rolls: [0, 0, 0] };
  const B = e.boss; if (!B.wins) B.wins = {}; if (!B.pity) B.pity = {}; if (!B.clears) B.clears = {}; if (!Array.isArray(B.rolls)) B.rolls = [0, 0, 0];
  if (B.day !== d) { B.day = d; B.clears = {}; B.gold = 0; B.xp = 0; B.drops = 0; B.rolls = [0, 0, 0]; }
  return B;
}
const bossKnown = (id) => Sim.BOSSES.find((b) => b.id === id) || null;
// tier 1 is open to everyone; tier n needs a recorded win over tier n - 1 of the same boss
function bossUnlocked(p, id, tier, now) {
  const b = bossKnown(id), t = tier | 0; if (!p || !b || !(t >= 1 && t <= Sim.BOSS_TIERS.length)) return false;
  return t === 1 || (bossState(ensure(p, now), now).wins[b.id] || 0) >= t - 1;
}
// full rolls left before the guaranteed whole piece of one boss tier (one-slot rolls)
const bossToSure = (B, id, tier) => Math.max(1, Math.ceil((2 * BOSS_CHEST[tier - 1].pity - (B.pity[id + tier] || 0)) / 2));
function bossView(e, now) {
  const B = bossState(e, now), wins = {}, toSure = {};
  for (const b of Sim.BOSSES) { wins[b.id] = B.wins[b.id] || 0; for (const t of [1, 2, 3]) toSure[b.id + t] = bossToSure(B, b.id, t); }
  return { today: bossOfDay(now), wins, clears: Object.assign({}, B.clears), toSure, goldLeft: Math.max(0, BOSS_DAILY_GOLD - B.gold), xpLeft: Math.max(0, BOSS_DAILY_XP - B.xp), repeatDropsLeft: Math.max(0, BOSS_REPEAT_DROPS - B.drops),
    rollsLeft: BOSS_ROLLS_A_DAY.map((n, i) => Math.max(0, n - (B.rolls[i] || 0))),
    rules: { pot: BOSS_POT, xp: BOSS_XP, gems: BOSS_GEMS, gemsDailyOnly: true, repeat: BOSS_REPEAT, loss: BOSS_LOSS, lossMinPoints: BOSS_LOSS_MIN_POINTS, minHits: BOSS_MIN_HITS, minCtrl: BOSS_MIN_CTRL, dailyGold: BOSS_DAILY_GOLD, dailyXp: BOSS_DAILY_XP, dayBonus: BOSS_DAY_BONUS,
      repeatDrops: BOSS_REPEAT_DROPS, rollsADay: BOSS_ROLLS_A_DAY, chest: BOSS_CHEST.map((c) => ({ tier: c.tier, rar: c.rar, pity: c.pity, drops: c.drops, repeat: c.repeat, duo: bossTable(c.tier, 'full', 2, false) })) } };
}
// one roll of a boss chest. Returns the drop: { kind, roll: 'full' | 'repeat', item, shards, dup, owned, have, craft, gold, rar, toSure }
function bossRoll(e, B, b, tier, kind, slots, daily, R) {
  const C = BOSS_CHEST[tier - 1], rows = bossTable(tier, kind, slots, daily), key = b.id + tier, full = kind === 'full';
  const r1 = R() * 100, r2 = R(), pieces = Sim.GEAR.filter((g) => g.boss === b.id && g.tier === tier), rar = C.rar, at = (pool) => pool[Math.min(pool.length - 1, Math.floor(r2 * pool.length))];
  let x = r1, d = rows[rows.length - 1]; for (const row of rows) { if (x < row[0]) { d = row; break; } x -= row[0]; }
  if (full) {
    const dry = B.pity[key] || 0, step = slots === 2 ? 1 : 2;
    if (d[1] !== 'item' && dry + step >= 2 * C.pity) d = rows.find((row) => row[1] === 'item');   // the guarantee
    B.pity[key] = d[1] === 'item' ? 0 : dry + step;
  }
  const out = { roll: kind, rar, toSure: bossToSure(B, b.id, tier) };
  if (d[1] === 'gold') { e.gold += d[2]; return Object.assign(out, { kind: 'gold', item: null, dup: false, shards: 0, gold: d[2] }); }
  if (d[1] === 'item') {
    const fresh = pieces.filter((g) => !e.items.includes(g.id)), low = pieces.filter((g) => (e.lv[g.id] || 0) < Sim.GEAR_MAX_LV), dup = !fresh.length;
    if (dup && !low.length) { const gold = DUP_SHARDS[rar] * SPARE_SHARD_GOLD[rar]; e.gold += gold; return Object.assign(out, { kind: 'gold', item: null, dup: false, shards: 0, gold, spare: true }); }
    const g = at(fresh.length ? fresh : low);
    if (dup) e.sh[g.id] = (e.sh[g.id] || 0) + DUP_SHARDS[rar]; else e.items.push(g.id);
    return Object.assign(out, { kind: 'item', item: g.id, dup, shards: dup ? DUP_SHARDS[rar] : 0, owned: true, have: e.sh[g.id] || 0, craft: CRAFT_SHARDS[rar] });
  }
  const open = pieces.filter((g) => !e.items.includes(g.id) || (e.lv[g.id] || 0) < Sim.GEAR_MAX_LV);
  if (!open.length) { const gold = d[2] * SPARE_SHARD_GOLD[rar]; e.gold += gold; return Object.assign(out, { kind: 'gold', item: null, dup: false, shards: 0, gold, spare: true }); }
  const g = at(open); e.sh[g.id] = (e.sh[g.id] || 0) + d[2];
  return Object.assign(out, { kind: 'shards', item: g.id, dup: true, shards: d[2], owned: e.items.includes(g.id), have: e.sh[g.id], craft: CRAFT_SHARDS[rar] });
}
// info: { boss, tier 1..3, win, slots: fighting slots (1|2), points: points played, hits: this seat's shots, present: still in the match
//         at the end, ctrl: share of the points (0..1) this player (not the stand-in bot) held the seat }
function grantBoss(p, info, now, rnd) {
  const e = ensure(p, now), I = info || {}, R = rnd || Math.random, tier = I.tier | 0, b = bossKnown(I.boss);
  const none = (why, guard) => ({ gold: 0, gems: 0, xp: 0, levelUp: 0, levelGems: 0, levelGold: 0, levelChests: [], why, guard });
  if (!b || !(tier >= 1 && tier <= 3)) return none('Không có boss này', 'boss');
  if (!I.present) return none('Rời trận trước khi kết thúc: không tính thưởng', 'left');
  if (!(I.ctrl >= BOSS_MIN_CTRL)) return none('Bot đánh thay quá nhiều (phải tự đánh ít nhất 70% số điểm): không tính thưởng', 'seat');
  if (!(I.hits >= BOSS_MIN_HITS)) return none('Đánh chưa đủ ' + BOSS_MIN_HITS + ' quả: không tính thưởng', 'hits');
  const slots = I.slots === 2 ? 2 : 1, win = !!I.win, t = tier - 1, key = b.id + tier;
  const share = Math.floor(BOSS_POT[t] / slots), xpShare = Math.floor(BOSS_XP[t] / slots);
  if (!win) {
    if (!(I.points >= BOSS_LOSS_MIN_POINTS)) return none('Thua dưới ' + BOSS_LOSS_MIN_POINTS + ' điểm: không tính thưởng', 'short');
    progress(e, false, true, false);
    const want = Math.floor(share * BOSS_LOSS), c = capped(e, want, Math.floor(xpShare * BOSS_LOSS));
    return { gold: c.gold, gems: c.x.levelGems, xp: c.x.xp, levelUp: c.x.levelUp, levelGems: c.x.levelGems, levelGold: c.x.levelGold, levelChests: c.x.levelChests, why: c.gold < want ? 'Đã chạm trần vàng đấu bot hôm nay' : 'Thua boss: thưởng an ủi',
      boss: { id: b.id, tier, win: false, first: false, daily: bossOfDay(now) === b.id, slots, share, drop: null, unlocked: 0 } };
  }
  const B = bossState(e, now), daily = bossOfDay(now) === b.id, first = !B.clears[key];
  B.clears[key] = (B.clears[key] || 0) + 1;
  const unlocked = (B.wins[b.id] || 0) < tier ? tier : 0; if (unlocked) B.wins[b.id] = tier;
  progress(e, true, true, tier >= 2);
  let gold, gems = 0, x, capHit = false;
  if (first) {
    const k = daily ? BOSS_DAY_BONUS : 1, wantGold = Math.floor(share * k), wantXp = Math.floor(xpShare * k);
    gold = Math.max(0, Math.min(wantGold, BOSS_DAILY_GOLD - B.gold)); const xp = Math.max(0, Math.min(wantXp, BOSS_DAILY_XP - B.xp));
    B.gold += gold; B.xp += xp; e.gold += gold; x = addXp(e, xp); capHit = gold < wantGold;
    gems = daily ? BOSS_GEMS[t] : 0; e.gems += gems;
  } else { const want = Math.floor(share * BOSS_REPEAT), c = capped(e, want, Math.floor(xpShare * BOSS_REPEAT)); gold = c.gold; x = c.x; capHit = gold < want; }
  // ---- the boss chest
  let drop = null, rollCap = false;
  if (first && (B.rolls[t] || 0) < BOSS_ROLLS_A_DAY[t]) { B.rolls[t] = (B.rolls[t] || 0) + 1; drop = bossRoll(e, B, b, tier, 'full', slots, daily, R); }
  else if (B.drops < BOSS_REPEAT_DROPS) { B.drops++; rollCap = first; drop = bossRoll(e, B, b, tier, 'repeat', slots, daily, R); }
  else rollCap = first;
  return { gold, gems: gems + x.levelGems, xp: x.xp, levelUp: x.levelUp, levelGems: x.levelGems, levelGold: x.levelGold, levelChests: x.levelChests,
    why: capHit ? (first ? 'Đã chạm trần vàng boss hôm nay' : 'Đã chạm trần vàng đấu bot hôm nay') : first ? (daily ? 'Hạ boss của ngày' : 'Hạ boss lần đầu hôm nay') : 'Hạ lại boss hôm nay (' + Math.round(BOSS_REPEAT * 100) + '% thưởng)',
    boss: { id: b.id, tier, win: true, first, daily, slots, share, winGems: gems, drop, unlocked, rollCap } };
}
Object.assign(module.exports, { grantBoss, bossView, bossOfDay, bossUnlocked, bossState, bossTable, bossToSure, BOSS_CHEST, BOSS_ROLLS_A_DAY, BOSS_POT, BOSS_XP, BOSS_GEMS, BOSS_REPEAT, BOSS_LOSS, BOSS_LOSS_MIN_POINTS, BOSS_MIN_HITS, BOSS_MIN_CTRL, BOSS_DAILY_GOLD, BOSS_DAILY_XP, BOSS_DAY_BONUS, BOSS_REPEAT_DROPS });
