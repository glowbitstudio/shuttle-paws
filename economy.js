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
// characters a record from before the shop may keep (every character with a price must be owned to be used online, see canUse)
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
  const e = ensure(p, now), d = dayOf(now); tourState(e, now);
  const canLogin = e.login.day !== d;
  const next = e.login.day === d - 1 ? e.login.streak % LOGIN_REWARDS.length + 1 : 1;   // the streak day a claim today would be
  return {
    levelReceipts: e.levelReceipts || [],
    t: 'wallet', achIn: e.achIn ? 1 : 0, freeChests: Object.assign({}, e.free), levelRewards: [1, 2, 3, 4, 5, 6].map((k) => levelReward(levelOf(e.xp) + k)), xp: e.xp, level: levelOf(e.xp), levelAt: levelXp(levelOf(e.xp)), levelNext: levelXp(levelOf(e.xp) + 1), gold: e.gold, gems: e.gems, shards: e.shards, sh: Object.assign({}, e.sh), lv: Object.assign({}, e.lv), rules: { setGold: SET_GOLD, dup: DUP_SHARDS, craft: CRAFT_COST, craftShards: CRAFT_SHARDS, itemShardGems: Sim.ITEM_SHARD_PRICE, itemShardGold: Sim.ITEM_SHARD_GOLD, upSp: UP_SP, uniRate: UNI_RATE, setGems: SET_GEMS, packs: SHARD_PACKS }, chests: CHESTS, gemRules: { onlineWinsADay: GEM_ONLINE_WINS_A_DAY, online: GEM_ONLINE_WIN, champ: GEM_CHAMP, streak7: GEM_STREAK7, allQuests: GEM_ALL_QUESTS }, owned: e.owned.slice(), prices: PRICES, free: FREE_CHARS,
    items: e.items.slice(), equip: Object.assign({}, outfitOf(e, char)), char: isChar(char) ? char : e.char, oneWearer: true,
    outfits: Object.fromEntries(CHAR_IDS.map((c) => [c, Object.assign({}, plain(e.outfits[c]) ? e.outfits[c] : {})])),
    login: { can: canLogin, streak: canLogin ? next : e.login.streak, reward: canLogin ? LOGIN_REWARDS[next - 1] : 0, rewards: LOGIN_REWARDS },
    quests: QUESTS.map((q) => ({ id: q.id, name: q.name, goal: q.goal, reward: q.reward, gems: q.gems, prog: Math.min(q.goal, e.quests.prog[q.key] || 0), claimed: e.quests.claimed.includes(q.id) })),
    daily: dailyView(e, now),
    boss: bossView(e, now), tour: tourView(e, now), pity: Object.assign({}, e.pity), wish: (() => { const w = wishState(e, now); return { offers: w.offers.slice(), used: !!w.used, picked: w.picked || null, got: !!w.got, chance: Math.round(WISH_CHANCE * 100), shards: WISH_SHARDS, daysLeft: 7 - ((dayOf(now) + 3) % 7) }; })(), localLeft: Math.max(0, LOCAL_DAILY_CAP - e.local.gold), localXpLeft: Math.max(0, LOCAL_DAILY_XP - e.local.xp),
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
  const e = ensure(p, now), I = info || {}, SP = module.exports.SERIES_PAY, sm = I.series ? (win ? SP.win : SP.lose) : 1, sx = I.series ? SP.elim * (I.series.elim | 0) : 0;   // I.series: a 3v3 series, elim = characters beaten
  if (I.hits !== undefined && I.hits <= 1) return { gold: 0, gems: 0, xp: 0, levelUp: 0, levelGold: 0, levelChests: [], why: 'Không đánh quả nào, không tính thưởng' };
  if (I.vsBots) {   // nobody to beat but the server's bots: same pay and the same daily allowance as a local bot match, no diamond for the win
    progress(e, win, true, false);
    const want = Math.round((win ? LOCAL_WIN[BOT_ROOM_DIFF] : LOCAL_LOSS) * sm) + sx, c = capped(e, want, Math.round((win ? XP_LOCAL_WIN[BOT_ROOM_DIFF] : XP_LOCAL_LOSS) * sm));
    return { gold: c.gold, gems: c.x.levelGems, xp: c.x.xp, levelUp: c.x.levelUp, levelGems: c.x.levelGems, levelGold: c.x.levelGold, levelChests: c.x.levelChests, why: c.gold < want ? 'Đã chạm trần vàng đấu bot hôm nay' : win ? 'Thắng trận với bot' : 'Hoàn thành trận với bot' };
  }
  const gold = Math.round((win ? ONLINE_WIN : ONLINE_LOSS) * sm) + sx;
  e.gold += gold; progress(e, win, true, true); const x = addXp(e, Math.round(XP_ONLINE[win ? 1 : 0] * sm));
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
  e.local.last = now; progress(e, win, false, diff >= 2);   // 'bot Khó trở lên': 0 Dễ, 1 Vừa, 2 Khó
  matchUnlocks(p, { win, diff, perfect: msg.perfect, smash: msg.smash, dives: msg.dives, longest: msg.longest }, now);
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
const canUse = (p, id, now) => !Object.prototype.hasOwnProperty.call(PRICES, id) || ensure(p, now).owned.includes(id);
// Characters opened by an achievement: the server keeps its own count, from matches it ran and from the local results it accepts, and
// adds the character to the owned ones. Same conditions as ACH in game.js. e.ach = { n: matches, dive: saves }.
const UNLOCK_CHARS = Sim.CHARS.filter((c) => c.unlock), whole = (v, hi) => Math.max(0, Math.min(hi, Math.floor(+v) || 0));
const achOf = (e) => e.ach || (e.ach = { n: 0, dive: 0 });
function openBy(e, done) { for (const c of UNLOCK_CHARS) if (done[c.unlock] === true && !e.owned.includes(c.id)) e.owned.push(c.id); }
function matchUnlocks(p, r, now) {
  const e = ensure(p, now), a = achOf(e); a.n = Math.min(a.n + 1, 1e6); a.dive = Math.min(a.dive + whole(r.dives, 200), 1e6);
  openBy(e, { win1: !!r.win, matches5: a.n >= 5, perfect10: whole(r.perfect, 999) >= 10, rally25: whole(r.longest, 999) >= 25, smash10: whole(r.smash, 999) >= 10, dive5: a.dive >= 5, hardwin: !!r.win && r.diff >= 2, master: !!r.win && r.diff >= 3 });
}
// Accounts from before this rule earned their characters on the player's device only: taken over once, at the first hello that carries
// them. An account created from now on starts at zero and can only earn them through matchUnlocks.
function importUnlocks(p, ach, fresh, now) {
  const e = ensure(p, now); if (e.achIn) return;
  if (fresh) { e.achIn = 1; return; }
  if (!plain(ach)) return;   // an old page: ask again next time
  const a = achOf(e), got = Array.isArray(ach.got) ? ach.got.slice(0, 40) : [];
  a.n = Math.max(a.n, whole(ach.n, 1e6)); a.dive = Math.max(a.dive, whole(ach.dive, 1e6)); e.achIn = 1;
  openBy(e, Object.fromEntries(UNLOCK_CHARS.map((c) => [c.unlock, got.includes(c.unlock)])));
}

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

module.exports = { matchUnlocks, importUnlocks, wearer, dedupeOutfits, buyDaily, dailyState, dailyView, dailyPrice, dailyBase, buildingSet, DAILY_SLOTS, DAILY_OFF_GOLD, DAILY_OFF_GEMS, DAILY_FOCUS, DAILY_W_SET, DAILY_W_CLOSE, DAILY_W_OWNED, CHAR_IDS, setChar, outfit, copyOutfit, wishPick, wishState, WISH_OFFERS, WISH_SHARDS, WISH_CHANCE, setGold, SET_GOLD, GEM_ONLINE_WINS_A_DAY, CHEST_PITY, QUESTS, CRAFT_SHARDS, GEM_ALL_QUESTS, LOCAL_DAILY_XP, BOT_ROOM_DIFF, buyItemShards, testGift, levelReward, levelOf, levelXp, XP_ONLINE, XP_LOCAL_WIN, XP_LOCAL_LOSS, buySet, craftGear, upgradeGear, buyShards, setPrice, DUP_SHARDS, CRAFT_COST, UP_SP, UNI_RATE, SET_GEMS, SHARD_PACKS, openChest, CHESTS, GEM_ONLINE_WIN, GEM_CHAMP, GEM_STREAK7, buyGear, equip, equipped, ensure, view, grantOnline, grantLocal, claimLogin, claimQuest, buyChar, canUse, dayOf, PRICES, FREE_CHARS, MUST_OWN, QUESTS, LOGIN_REWARDS, LOCAL_DAILY_CAP, START_GOLD, LOCAL_WIN, LOCAL_LOSS, ONLINE_WIN, ONLINE_LOSS };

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

// ------------------------------------------------------------------ tournaments (apply-tour-economy.py)
// A circuit of five tournaments, each bigger and harder than the one before. Every match runs on the server (server.js, "tournaments").
// No tournament ends with the first defeat. Two real formats are used:
// fmt 'de' - "Nhánh thắng - nhánh thua" (double elimination, 8 players): a first defeat drops the player into the losers' bracket, a second
//   one ends the run. The winner of the winners' bracket meets the winner of the losers' bracket in the grand final; if the latter wins,
//   both have lost once and a second, deciding match is played (the bracket reset).
//   There is no third-place match: third is the loser of the losers' final, fourth the loser of the round before it.
// fmt 'gk' - "Vòng bảng + loại trực tiếp": round-robin groups of four (everyone plays the three others, one game each), the top two of
//   every group go on to a knockout of size/2 (16 -> quarter-finals, 32 -> 1/8, 64 -> 1/16): group winners against runners-up of other
//   groups, the two of one group in different halves. The third-place match is played before the final.
// size: players (the player + size-1 bots).
// field: the bots from strongest to weakest: [bot level 0..4 (Sim.DIFF), outfit (-1 none, or the rarity 0..3 of a full set it wears), how many].
//   'gk': the best size/4 bots are the seeds (4 / 8 / 16 as in the BWF rules for 16 / 32 / 64 players), one per group, drawn by lot under the seeding rules.
//   'de': two seeds, number 1 at the top and number 2 at the bottom of the winners' bracket; everyone else, the player too, is drawn by lot.
// points: points per game. bo3: how many of the last rounds are best of three games (0 none, 1 the final, 2 semi-finals and final).
// home: the centre court of the tournament (index in Sim.VENUES). The last matches (semi-finals on; in 'de' the bracket finals and the grand final) and the ceremony are there.
// rewards: by placing [1st, 2nd, 3rd]: gold, gems (diamonds), chest (a free chest that waits in the shop: c0 Thường, c1 Hiếm, c2 Sử thi, c3 Huyền thoại; null none).
// rank: ranking points by result [1st, 2nd, 3rd, 4th, out later (knockout before the semi-finals / losers' bracket), out in the group stage].
// TOUR REWARD TABLE - the owner's numbers to change are all here.
//   Weekly total when all five are won: 4350 gold, 200 gems, 1 Rương Hiếm + 3 Rương Sử thi + 1 Rương Huyền thoại.
//   For comparison: a regular player earns about 47 gems a day = about 330 a week, so the 200 gems are about 60 % of a normal week on top,
//   and the five chests would cost 90 + 3 x 300 + 900 = 1890 gems in the shop (about 5.7 weeks of gem income) - only for a player who wins everything.
//   Every match of a run also pays the ordinary "online match against bots" amount (60 gold for a win, 12 for a defeat, inside the daily
//   cap of 1000 gold): a whole winning run is 4-6 / 6 / 7 / 7 / 8 matches = at most 360 / 360 / 420 / 420 / 480 gold.
const TOURS = [
  { id: 'k1', name: 'Giải Phường Mở rộng', sub: 'Cấp phường', col: '#3fae6b', fmt: 'de', size: 8, home: 0, points: 11, bo3: 0,
    field: [[1, -1, 2], [0, -1, 5]],
    rewards: [{ gold: 150, gems: 5, chest: 'c1' }, { gold: 80, gems: 3, chest: 'c0' }, { gold: 40, gems: 2, chest: null }], rank: [100, 60, 40, 30, 15, 10] },
  { id: 'k2', name: 'Giải Vùng', sub: 'Cấp vùng', col: '#3f8fe8', fmt: 'gk', size: 16, home: 2, points: 11, bo3: 0,
    field: [[2, 0, 1], [2, -1, 3], [1, 0, 4], [1, -1, 7]],
    rewards: [{ gold: 400, gems: 15, chest: 'c2' }, { gold: 200, gems: 8, chest: 'c1' }, { gold: 100, gems: 4, chest: 'c0' }], rank: [200, 120, 80, 60, 30, 20] },
  { id: 'k3', name: 'Giải Quốc gia', sub: 'Cấp quốc gia', col: '#e0533f', fmt: 'gk', size: 32, home: 1, points: 11, bo3: 1,
    field: [[3, 1, 1], [3, 0, 3], [2, 1, 4], [2, 0, 8], [1, 0, 15]],
    rewards: [{ gold: 700, gems: 30, chest: 'c2' }, { gold: 350, gems: 15, chest: 'c1' }, { gold: 175, gems: 8, chest: 'c1' }], rank: [400, 240, 160, 120, 60, 40] },
  { id: 'k4', name: 'Giải Quốc tế', sub: 'Cấp quốc tế', col: '#8a5be0', fmt: 'gk', size: 32, home: 13, points: 11, bo3: 1,
    field: [[4, 2, 1], [4, 1, 3], [3, 2, 4], [3, 1, 8], [2, 1, 15]],
    rewards: [{ gold: 1100, gems: 50, chest: 'c2' }, { gold: 550, gems: 25, chest: 'c2' }, { gold: 275, gems: 12, chest: 'c1' }], rank: [700, 420, 280, 210, 105, 70] },
  { id: 'k5', name: 'Chung kết Thế giới', sub: 'Đỉnh cao mùa giải', col: '#e0a100', fmt: 'gk', size: 64, home: 12, points: 11, bo3: 2,
    field: [[4, 3, 1], [4, 2, 7], [4, 1, 8], [3, 2, 16], [3, 1, 31]],
    rewards: [{ gold: 2000, gems: 100, chest: 'c3' }, { gold: 1000, gems: 50, chest: 'c2' }, { gold: 500, gems: 25, chest: 'c2' }], rank: [1200, 720, 480, 360, 180, 120] },
];
for (const t of TOURS) { const n = t.field.reduce((a, f) => a + f[2], 0); if (n !== t.size - 1 || !(t.fmt === 'de' ? t.size === 8 : [16, 32, 64].includes(t.size))) throw new Error('TOURS: ' + t.id + ' needs ' + (t.size - 1) + ' bots, has ' + n); }
const TOUR_FMT_NAME = { de: 'Nhánh thắng – nhánh thua', gk: 'Vòng bảng + loại trực tiếp' };
// ---- group stage. Fixtures of a group of four by seat (0 = first seat ... 3 = last), two matches per match day:
const TOUR_FIX = [[0, 3], [1, 2], [0, 2], [3, 1], [0, 1], [2, 3]];
// The table of one group. res: its six results in fixture order (null = not played, else { w: 0|1 which of the pair won, s: [points, points] }).
// Order (BWF General Competition Regulations 16.2): 1. matches won. 2. Two players level: the winner of the match between them. 3. Three or more
// level: difference between games won and lost, then between points won and lost (over all group matches, compared among the level players);
// whenever that leaves exactly two level, the match between them decides. 4. Three still level: drawing lots. The lot is worked out from the
// results of the group, so it is the same every time the table is drawn; rows placed by lot carry lot: true. While matches are missing, seat order.
function tourStandings(res) {
  const row = [0, 1, 2, 3].map((i) => ({ i, p: 0, w: 0, l: 0, gf: 0, ga: 0, pf: 0, pa: 0 }));
  TOUR_FIX.forEach((f, k) => { const r = res[k]; if (!r) return; const A = row[f[0]], B = row[f[1]], g = Array.isArray(r.g) ? r.g : (r.w === 0 ? [1, 0] : [0, 1]), s = Array.isArray(r.s) ? r.s : [0, 0];
    A.p++; B.p++; (r.w === 0 ? A : B).w++; (r.w === 0 ? B : A).l++; A.gf += g[0]; A.ga += g[1]; B.gf += g[1]; B.ga += g[0]; A.pf += +s[0] || 0; A.pa += +s[1] || 0; B.pf += +s[1] || 0; B.pa += +s[0] || 0; });
  const beat = (x, y) => { const k = TOUR_FIX.findIndex((f) => (f[0] === x && f[1] === y) || (f[0] === y && f[1] === x)), r = res[k]; return !r ? 0 : TOUR_FIX[k][r.w] === x ? 1 : -1; };
  const keys = [(r) => r.gf - r.ga, (r) => r.pf - r.pa], done = res.length >= 6 && res.slice(0, 6).every(Boolean);
  const lot = (r) => { let h = 2166136261 ^ (r.i + 1); for (const x of res) for (const v of [x.w, ...(Array.isArray(x.s) ? x.s : [])]) h = Math.imul(h ^ (v + 7), 16777619); h = Math.imul(h ^ (h >>> 13), 0x5bd1e995); return (h ^ (h >>> 15)) >>> 0; };
  const solve = (list) => {
    if (list.length < 2) return list;
    if (list.length === 2) { const h = beat(list[0].i, list[1].i); if (h) return h > 0 ? list : [list[1], list[0]]; }
    for (const f of keys) { const vals = [...new Set(list.map(f))].sort((a, b) => b - a); if (vals.length > 1) return vals.flatMap((v) => solve(list.filter((r) => f(r) === v))); }
    if (!done) return list.slice().sort((a, b) => a.i - b.i);
    return list.map((r) => { r.lot = true; return r; }).sort((a, b) => lot(a) - lot(b) || a.i - b.i);
  };
  const wins = [...new Set(row.map((r) => r.w))].sort((a, b) => b - a);
  return wins.flatMap((w) => solve(row.filter((r) => r.w === w)));
}
// Can the player on `seat` still finish in the top two of the group? 'in' = certain, 'out' = impossible, 'open' = depends on results still to come
// (or on points difference, which cannot be known beforehand). Every win / loss combination of the matches left is tried.
// `next` (optional): suppose this fixture is won by the seat (w = true) or lost (w = false).
function tourChance(res, seat, next, w) {
  const R = res.slice(0, 6); let real = true;
  if (next !== undefined) { R[next] = { w: (TOUR_FIX[next][0] === seat) === !!w ? 0 : 1 }; real = false; }
  const left = []; for (let k = 0; k < 6; k++) if (!R[k]) left.push(k);
  if (!left.length && real) return tourStandings(R).findIndex((r) => r.i === seat) < 2 ? 'in' : 'out';
  let ins = 0, outs = 0; const n = 1 << left.length;
  for (let c = 0; c < n; c++) {
    const X = R.map((r) => (r ? r.w : 0)); left.forEach((k, j) => { X[k] = (c >> j) & 1; });
    const wins = [0, 0, 0, 0]; TOUR_FIX.forEach((f, k) => { wins[f[X[k]]]++; });
    const above = [0, 1, 2, 3].filter((i) => i !== seat && wins[i] > wins[seat]).length, level = [0, 1, 2, 3].filter((i) => i !== seat && wins[i] === wins[seat]);
    let lo = above, hi = above + level.length;   // how many can stand above the seat: at least / at most
    if (level.length === 1) { const k = TOUR_FIX.findIndex((f) => f.includes(seat) && f.includes(level[0])); lo = hi = above + (TOUR_FIX[k][X[k]] === seat ? 0 : 1); }   // two level: the match between them decides
    if (hi < 2) ins++; else if (lo >= 2) outs++;
  }
  return ins === n ? 'in' : outs === n ? 'out' : 'open';
}
// Titles by ranking points of the season. [points needed, title]
const TOUR_RANKS = [[0, 'Tân binh'], [100, 'Tay vợt Phường'], [500, 'Tay vợt Vùng'], [1500, 'Tay vợt Quốc gia'], [4000, 'Tay vợt Quốc tế'], [9000, 'Huyền thoại sân cầu']];
// SEASON REWARD TABLE - PROPOSAL, the owner's numbers to change are all here (one line per title of TOUR_RANKS, same order).
// Paid once per account when a season has ended, for the title reached in it. Whoever made no ranking points in the season gets nothing.
// chest: a free chest that waits in the shop (c0 Thường, c1 Hiếm, c2 Sử thi, c3 Huyền thoại; null none). The gold does not count against
// the daily cap. Value at shop prices (c0 225 gold; c1 1500 gold or 90 gems, so 1 gem is about 17 gold; c2 300 gems = about 5000 gold):
const SEASON_REWARDS = [
  { gold: 0, gems: 0, chest: 'c0' },       // Tân binh             about  225 gold
  { gold: 250, gems: 0, chest: 'c0' },     // Tay vợt Phường       about  475
  { gold: 400, gems: 10, chest: 'c0' },    // Tay vợt Vùng         about  790
  { gold: 0, gems: 0, chest: 'c1' },       // Tay vợt Quốc gia     about 1500
  { gold: 500, gems: 30, chest: 'c1' },    // Tay vợt Quốc tế      about 2500
  { gold: 0, gems: 0, chest: 'c2' },       // Huyền thoại sân cầu  about 5000
];
if (SEASON_REWARDS.length !== TOUR_RANKS.length) throw new Error('SEASON_REWARDS needs one line per title');
// The title that goes with a number of points, and what it pays at the end of the season (null: no points, no reward).
const tourTitleNo = (pts) => TOUR_RANKS.reduce((a, r, i) => (pts >= r[0] ? i : a), 0);
const tourTitle = (pts) => TOUR_RANKS[tourTitleNo(pts)][1];
const seasonReward = (pts) => (pts > 0 ? Object.assign({}, SEASON_REWARDS[tourTitleNo(pts)]) : null);
// ---- seasons. Ranking points (and with them the title) start again every season; cups, best placings, the roll of honour and everything a
// player owns stay. SEASON_MONTHS: length in calendar months, 1 = a month, 3 = a quarter (must divide 12). Seasons start at midnight
// Vietnam time on the first day of the month, like the days and weeks above. There is no timer: tourState below notices the new season
// the next time the player's record is touched. A season is known by its first month ('2026-10'), so ids sort by time.
const SEASON_MONTHS = 1, SEASON_KEEP = 12;   // SEASON_KEEP: how many past seasons a player's record remembers
if (12 % SEASON_MONTHS) throw new Error('SEASON_MONTHS must divide 12');
function tourSeason(now) {
  const d = new Date(now + TZ_MS), y = d.getUTCFullYear(), n = Math.floor(d.getUTCMonth() / SEASON_MONTHS), m = n * SEASON_MONTHS, end = Date.UTC(y, m + SEASON_MONTHS, 1) - TZ_MS;
  return { id: y + '-' + String(m + 1).padStart(2, '0'), name: SEASON_MONTHS === 1 ? 'Mùa tháng ' + (m + 1) + '/' + y : 'Mùa ' + (n + 1) + '/' + y, end, daysLeft: dayOf(end) - dayOf(now) };
}
const TOUR_NEED_PLACE = 3;   // a tournament opens once the player has finished in the top 3 of the one before it
// One paid result per tournament per week (weeks start on Monday, Vietnam time, like the weekly wish). A player who finished 2nd or 3rd
// may decline the reward and try again for a better placing; a claimed reward closes that tournament's reward until next week.
// A run can be left after any match and continued later. A run that is still unfinished at the weekly reset simply goes on: its result
// counts (reward, ranking points) for the week in which it is finished and claimed.
// Ranking points: per tournament only the best result of the week counts (a better result adds the difference), so repeating an easy
// tournament does not add points. pts = the total of this season; season = its id; scups = cups won in it; past = finished seasons, newest
// first ({ id, name, pts, title, cups, reward: what was paid }); top = the best of them. A record without a season (older save) joins the current one with its points.
function tourState(e, now) {
  const w = weekOf(now);
  if (!plain(e.tour)) e.tour = { week: w, paid: {}, best: {}, cups: {} };
  const T = e.tour;
  for (const k of ['paid', 'best', 'cups', 'wk', 'honour']) if (!plain(T[k])) T[k] = {};
  if (typeof T.pts !== 'number') T.pts = 0;
  if (T.week !== w) { T.week = w; T.paid = {}; T.wk = {}; }
  const S = tourSeason(now);
  if (!plain(T.scups)) T.scups = {};
  if (!Array.isArray(T.past)) T.past = [];
  if (typeof T.season !== 'string') { T.season = S.id; T.seasonName = S.name; }
  else if (S.id > T.season) {   // a new season (never backwards, should the server clock jump)
    if (T.pts > 0 || Object.keys(T.scups).length) {
      const rec = { id: T.season, name: T.seasonName || T.season, pts: T.pts, title: tourTitle(T.pts), cups: T.scups, reward: seasonReward(T.pts) };
      // the season reward: added in the same step that moves the record to the new season, so both are saved together or not at all - never twice
      if (rec.reward) { const r = rec.reward; e.gold += r.gold; e.gems += r.gems; if (r.chest) { e.free = e.free || {}; e.free[r.chest] = (e.free[r.chest] || 0) + 1; } }
      T.past = [rec].concat(T.past).slice(0, SEASON_KEEP);
      if (!plain(T.top) || rec.pts > T.top.pts) T.top = { name: rec.name, pts: rec.pts, title: rec.title };
    }
    T.season = S.id; T.seasonName = S.name; T.pts = 0; T.scups = {}; T.wk = {};   // wk: a result of the same week counts in full for the new season; the weekly reward (paid) is not touched
  }
  return T;
}
const tourById = (id) => TOURS.find((t) => t.id === id) || null;
// the points of a record that may not have been touched since the last season (the ranking reads every player)
const tourSeasonPts = (T, now) => (!plain(T) || (typeof T.season === 'string' && T.season < tourSeason(now).id) ? 0 : +T.pts || 0);
function tourOpen(T, id) {
  const i = TOURS.findIndex((t) => t.id === id); if (i < 0) return false;
  if (i === 0 || module.exports.TOUR_OPEN_ALL) return true;
  const b = T.best[TOURS[i - 1].id] | 0;
  return b >= 1 && b <= TOUR_NEED_PLACE;
}
function tourUnlocked(p, id, now) { return !!p && tourOpen(tourState(ensure(p, now), now), id); }
function tourView(e, now) {
  const T = tourState(e, now), S = tourSeason(now);
  return { season: { id: S.id, name: S.name, daysLeft: S.daysLeft, months: SEASON_MONTHS, past: T.past.slice(0, 4), top: T.top || null, rewards: SEASON_REWARDS }, needPlace: TOUR_NEED_PLACE, ranks: TOUR_RANKS, daysLeft: 7 - ((dayOf(now) + 3) % 7), pts: T.pts,
    list: TOURS.map((t) => ({ id: t.id, name: t.name, sub: t.sub, col: t.col, fmt: t.fmt, fmtName: TOUR_FMT_NAME[t.fmt], size: t.size, points: t.points, bo3: t.bo3, home: t.home,
      lo: Math.min(...t.field.map((b) => b[0])), hi: Math.max(...t.field.map((b) => b[0])), rewards: t.rewards.map((r) => Object.assign({}, r)), rank: t.rank.slice(),
      open: tourOpen(T, t.id), best: T.best[t.id] | 0, cups: T.cups[t.id] | 0, paid: T.paid[t.id] | 0,
      honour: (Array.isArray(T.honour[t.id]) ? T.honour[t.id] : []).slice(0, 6) })) };
}
// a finished run: remember the best placing (it opens the next tournament), count the cup, add ranking points, write the roll of honour.
// place: 1..3 podium, 4 fourth, 5 out later (knockout before the semi-finals / losers' bracket), 6 out in the group stage. champ: { n: name, me: the player won it }
function tourPlace(p, id, place, now, champ) {
  const e = ensure(p, now), T = tourState(e, now), t = tourById(id), n = place | 0;
  if (!t || !(n >= 1 && n <= 6)) return 0;
  if (!T.best[id] || n < T.best[id]) T.best[id] = n;
  if (n === 1) { T.cups[id] = (T.cups[id] | 0) + 1; T.scups[id] = (T.scups[id] | 0) + 1; }
  const got = t.rank[n - 1] | 0, add = Math.max(0, got - (T.wk[id] | 0));
  if (add) { T.wk[id] = got; T.pts += add; }
  if (champ && typeof champ.n === 'string') T.honour[id] = [{ n: champ.n.slice(0, 18), me: !!champ.me, at: now }].concat(Array.isArray(T.honour[id]) ? T.honour[id] : []).slice(0, 6);
  return add;
}
// the reward of a finished run. The server calls this once per run, with the placing it worked out itself.
function grantTour(p, id, place, now) {
  const e = ensure(p, now), T = tourState(e, now), t = tourById(id), n = place | 0;
  if (!t || !(n >= 1 && n <= 3)) return { ok: false, why: 'Hạng này không có thưởng' };
  if (T.paid[id]) return { ok: false, paid: T.paid[id], why: 'Tuần này bạn đã nhận thưởng ' + t.name + ' rồi' };
  const r = t.rewards[n - 1];
  e.gold += r.gold; e.gems += r.gems;
  if (r.chest) { e.free = e.free || {}; e.free[r.chest] = (e.free[r.chest] || 0) + 1; }
  T.paid[id] = n;
  return { ok: true, tour: id, place: n, gold: r.gold, gems: r.gems, chest: r.chest || null, why: 'Thưởng hạng ' + n + ' · ' + t.name };
}
Object.assign(module.exports, { TOURS, TOUR_FIX, TOUR_FMT_NAME, tourStandings, tourChance, TOUR_RANKS, tourTitle, SEASON_REWARDS, seasonReward, SEASON_MONTHS, tourSeason, tourSeasonPts, TOUR_NEED_PLACE, TOUR_OPEN_ALL: false, tourById, tourState, tourView, tourUnlocked, tourPlace, grantTour });
// ------------------------------------------------------------------ ranked (apply-economy.py). Rules and tables: rank.js
// e.rank = { s: season id, name, q: { s, d, t: one record per ladder (rank.js fresh) }, first: { ladder: best band already paid }, past: finished
// seasons, newest first ({ id, name, q: { ladder: { r, hi, n, w, pay: { gold, gems, chest } | null } } }), told, leave: { d, n, until } }
// Same calendar as the tournaments (tourSeason). No timer: the first touch in a new month pays the season reward of every ladder and starts its
// new season (rank.js softReset: placement again, never back to the start) in ONE step, so both are saved together or not at all - never twice.
const Rank = require('./rank.js');
const SERIES_PAY = { win: 2, lose: 1.5, elim: 5 };   // 3v3 against a person: times the gold and experience of an ordinary online match, + gold per beaten character (approved proposal 2026-11-25)
function rankState(e, now) {
  const S = tourSeason(now);
  if (!plain(e.rank)) e.rank = { s: S.id, name: S.name, q: {}, first: {}, past: [] };
  const K = e.rank;
  for (const k of ['q', 'first']) if (!plain(K[k])) K[k] = {};
  if (!Array.isArray(K.past)) K.past = [];
  if (typeof K.s !== 'string') { K.s = S.id; K.name = S.name; }
  for (const l of Rank.RANK.ladders) { const p = K.q[l], f = Rank.fresh(); if (!plain(p) || !Number.isFinite(p.r)) K.q[l] = f; else for (const k in f) if (p[k] === undefined) p[k] = f[k]; }
  if (S.id > K.s) {
    const rec = { id: K.s, name: K.name || K.s, q: {} };
    for (const l of Rank.RANK.ladders) {
      const p = K.q[l];
      if (p.n > 0) {
        const w = p.n >= Rank.RANK.season.rewardMin ? Rank.REWARD[l][Rank.bandNo(Rank.RANK.season.payBy === 'r' ? p.r : p.hi)] : null, pay = w ? { gold: w[0], gems: w[1], chest: w[2] || null } : null;
        if (pay) { e.gold += pay.gold; e.gems += pay.gems; if (pay.chest) { e.free = e.free || {}; e.free[pay.chest] = (e.free[pay.chest] || 0) + 1; } }
        rec.q[l] = { r: p.r, hi: p.hi, n: p.n, w: p.w, pay, b: Rank.placing(p) ? null : Rank.bandNo(p.r) };   // b: the band it ended in, null while the placement was not finished
      }
      K.q[l] = Rank.softReset(p);
    }
    if (Object.keys(rec.q).length) K.past = [rec].concat(K.past).slice(0, SEASON_KEEP);
    K.s = S.id; K.name = S.name;
  }
  return K;
}
// the three ratings of a record that may not have been touched since last month (friends, leaderboard): nothing is written
function rankPeek(p, now) {
  const K = p && p.eco && p.eco.rank, old = plain(K) && typeof K.s === 'string' && K.s < tourSeason(now).id;
  return Rank.RANK.ladders.map((l) => { const x = plain(K) && plain(K.q) && plain(K.q[l]) && Number.isFinite(K.q[l].r) ? K.q[l] : null; return !x ? { r: Rank.RANK.start, n: 0, last: [], str: 0 } : old ? Rank.softReset(x) : x; });
}
Object.assign(module.exports, { Rank, SERIES_PAY, rankState, rankPeek });
