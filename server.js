/* Pawminton — game server: static files + WebSocket rooms/matchmaking, authoritative simulation. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const zlib = require('zlib');
const ZIP_EXT = new Set(['.js', '.css', '.html', '.json', '.svg', '.webmanifest']);
const Sim = require('./sim.js');
const Eco = require('./economy.js');

const PORT = +process.env.PORT || 3040;
const reviewWallet = process.env.LOCAL_REVIEW_WALLET === '1';
const testSiteWallet = !!process.env.RENDER;   // TEMP (2026-11-28): the Render site is the owner's test site - every account gets test money. REMOVE BEFORE THE REAL LAUNCH.
const ROOT = __dirname;
const DATA_FILE = path.join(process.env.DATA_DIR || ROOT, 'data.json');   // DATA_DIR: a persistent disk on a hosting service
const PUBLIC = new Set(['index.html', 'style.css', 'game.js', 'sim.js', 'venue_art.js', 'lib/three.min.js', 'manifest.webmanifest', 'icon.svg']);
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp' };

// ------------------------------------------------------------------ persistence
const DATABASE_URL = process.env.DATABASE_URL || '';
const DB_SAVE_DELAY_MS = 2000;
const SAVE_MAX_WAIT_MS = 5000;   // steady activity used to push the write back for ever
const DB_RETRY_DELAY_MS = 5000;
const validState = (value) => value && typeof value === 'object' && value.players && typeof value.players === 'object' && !Array.isArray(value.players);
let data = { players: {} };
let dataFileValid = false;
try {
  const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  if (!validState(parsed)) throw new Error('data.json has an invalid state shape');
  data = parsed;
  dataFileValid = true;
} catch (e) { /* first run or an absent data file */ }
let saveTimer = null;
let saveSince = 0;   // when the oldest change not yet handed to a write was made
const saveWait = (quiet) => { const now = Date.now(); if (!saveSince) saveSince = now; return Math.max(0, Math.min(quiet, saveSince + SAVE_MAX_WAIT_MS - now)); };
let dbPool = null;
let dbStatus = DATABASE_URL ? 'starting' : 'file';
let dbInitialLoadFailed = false;
let dbRetryTimer = null;
let dbWriteChain = Promise.resolve();
let dirtyRevision = 0;
let persistedRevision = 0;
const dbIsLocal = /@(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(DATABASE_URL);
const PgPool = DATABASE_URL ? require('pg').Pool : null;

function persistenceError(prefix, e) {
  const msg = String(e && e.message || e).replace(DATABASE_URL, '[DATABASE_URL]');
  console.error('[persistence] ' + prefix + ': ' + msg);
}
function writeDataFile() {
  return fs.promises.mkdir(path.dirname(DATA_FILE), { recursive: true })
    .then(() => fs.promises.writeFile(DATA_FILE, JSON.stringify(data)));
}
function scheduleDbRetry() {
  if (!DATABASE_URL || dbRetryTimer || dbStatus === 'closed') return;
  dbRetryTimer = setTimeout(() => {
    dbRetryTimer = null;
    loadDatabase().catch((e) => { persistenceError('retry failed', e); dbStatus = 'failed'; scheduleDbRetry(); });
  }, DB_RETRY_DELAY_MS);
  dbRetryTimer.unref?.();
}
function scheduleDbFlush() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; saveSince = 0; void flushDatabase(); }, saveWait(DB_SAVE_DELAY_MS));
  saveTimer.unref?.();
}
function save() {
  dirtyRevision++;
  if (!DATABASE_URL) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null; saveSince = 0;
      writeDataFile().catch((e) => persistenceError('file save failed', e));
    }, saveWait(500));
    saveTimer.unref?.();
  } else if (dbStatus === 'ready') {
    scheduleDbFlush();
  }
}
async function loadDatabase() {
  if (!DATABASE_URL || !dbPool) return;
  await dbPool.query(`CREATE TABLE IF NOT EXISTS pawminton_state (
    id integer PRIMARY KEY CHECK (id = 1),
    version bigint NOT NULL,
    state jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`);
  const result = await dbPool.query('SELECT version, state FROM pawminton_state WHERE id = 1');
  const hadLocalChanges = dirtyRevision !== persistedRevision;
  if (result.rowCount) {
    const row = result.rows[0];
    if (!validState(row.state)) throw new Error('database state has an invalid shape');
    if (dbInitialLoadFailed) {
      if (hadLocalChanges || dataFileValid) {
        try { await writeDataFile(); console.error('[persistence] startup DB failure fallback saved before loading existing database state'); }
        catch (e) { persistenceError('startup DB failure fallback save failed', e); }
      }
      data = row.state;
      persistedRevision = dirtyRevision;
      console.error('[persistence] startup DB failure recovered; existing database state wins and local fallback is retained');
    } else if (!hadLocalChanges) {
      data = row.state;
      persistedRevision = dirtyRevision;
    } else {
      console.error('[persistence] database recovered with local changes pending; preserving in-memory state for the next save');
    }
    dbInitialLoadFailed = false;
    dbStatus = 'ready';
    console.log('[persistence] PostgreSQL loaded; players:', Object.keys(data.players).length, 'version:', String(row.version));
  } else {
    if (!validState(data)) throw new Error('local state has an invalid shape');
    await dbPool.query(
      `INSERT INTO pawminton_state (id, version, state) VALUES (1, $1, $2::jsonb)`,
      [1, JSON.stringify(data)]
    );
    persistedRevision = dirtyRevision;
    dbStatus = 'ready';
    console.log('[persistence] PostgreSQL initialized from data.json; players:', Object.keys(data.players).length);
  }
  if (dirtyRevision > persistedRevision) scheduleDbFlush();
}
async function initDatabase() {
  if (!DATABASE_URL) return;
  dbPool = new PgPool({
    connectionString: DATABASE_URL,
    ssl: dbIsLocal ? false : { rejectUnauthorized: false },
    max: 2,
    connectionTimeoutMillis: 2500,
    statement_timeout: 10000,
  });
  try {
    await loadDatabase();
  } catch (e) {
    dbStatus = 'failed';
    dbInitialLoadFailed = true;
    persistenceError('database load failed; serving local state and retrying', e);
    scheduleDbRetry();
  }
}
function flushDatabase() {
  if (!DATABASE_URL || !dbPool || dbStatus !== 'ready' || dirtyRevision <= persistedRevision) return dbWriteChain;
  const revision = dirtyRevision;
  const snapshot = JSON.stringify(data);
  dbWriteChain = dbWriteChain.then(async () => {
    if (dbStatus !== 'ready') return;
    await dbPool.query(
      `INSERT INTO pawminton_state (id, version, state) VALUES (1, $1, $2::jsonb)
       ON CONFLICT (id) DO UPDATE SET version = EXCLUDED.version, state = EXCLUDED.state, updated_at = now()`,
      [revision, snapshot]
    );
    persistedRevision = Math.max(persistedRevision, revision);
    console.log('[persistence] PostgreSQL save ok; version:', revision);
  }).catch((e) => {
    if (dbStatus !== 'closed') {
      dbStatus = 'failed';
      persistenceError('database save failed; keeping in-memory state and retrying', e);
      scheduleDbRetry();
    }
  });
  return dbWriteChain;
}
async function flushPersistence() {
  clearTimeout(saveTimer);
  saveTimer = null; saveSince = 0;
  if (!DATABASE_URL) {
    await writeDataFile();
    return;
  }
  await dbWriteChain;
  if (dbStatus === 'ready' && dirtyRevision > persistedRevision) await flushDatabase();
  await dbWriteChain;
  if (dbStatus !== 'ready' && dirtyRevision > persistedRevision) {
    await writeDataFile();
    console.error('[persistence] database unavailable at shutdown; wrote a local fallback data.json');
  }
}

// ------------------------------------------------------------------ http
const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, ''); }
  catch (e) { res.writeHead(400); res.end('bad request'); return; }
  if (p === '') p = 'index.html';
  if (p === 'api/health') { res.end('ok'); return; }
  // The shared challenger memory is not pushed to every player at connect: a client that needs it fetches it here. The body is built and
  // gzipped once per change, answered with 304 when the client already has this version, and can sit behind a CDN.
  if (p === 'dare.json') { const d = dareHttp(); if (!d) { res.writeHead(204); res.end(); return; }
    const h = { 'Content-Type': 'application/json', 'ETag': d.etag, 'Cache-Control': 'public, max-age=20', 'X-Dare-Sig': d.sig, 'Vary': 'Accept-Encoding' };
    if (req.headers['if-none-match'] === d.etag) { res.writeHead(304, h); res.end(); return; }
    if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) { h['Content-Encoding'] = 'gzip'; res.writeHead(200, h); res.end(d.gz); } else { res.writeHead(200, h); res.end(d.text); }
    return; }
  // client files only (data.json / server.js stay private): the fixed list + animation packs (anim*.js) + the lab
  if (!PUBLIC.has(p) && !/^(anim(_[a-z]+)?|lab)\.js$/.test(p) && !/^art\/tour-[a-z0-9]+\.(jpg|webp)$/.test(p)) { res.writeHead(404); res.end('not found'); return; }
  const file = path.join(ROOT, p);
  fs.stat(file, (serr, st) => {
    if (serr || !st.isFile()) { res.writeHead(404); res.end('not found'); return; }
    // validator so browsers keep scripts cached and only ask "changed?" (304) instead of downloading again
    const etag = '"' + st.size.toString(36) + '-' + Math.floor(st.mtimeMs).toString(36) + '"';
    const ext = path.extname(p);
    const head = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: etag };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, head); res.end(); return; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      const zip = ZIP_EXT.has(ext) && buf.length > 2048 && String(req.headers['accept-encoding'] || '').indexOf('gzip') >= 0;
      if (!zip) { res.writeHead(200, head); res.end(buf); return; }
      zlib.gzip(buf, (zerr, out) => {
        if (zerr) { res.writeHead(200, head); res.end(buf); return; }
        res.writeHead(200, Object.assign({ 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }, head)); res.end(out);
      });
    });
  });
});

// ------------------------------------------------------------------ state
const wss = new WebSocketServer({ server });
const clients = new Set();
const rooms = new Map();     // code -> room
const matches = new Map();   // id -> match
let quickQueue = [];

const send = (c, msg) => { if (c && c.ws.readyState === 1) { c.ws.send(JSON.stringify(msg)); if (msg && msg.t === 'wallet') sendBackup(c); } };
// Player record backup for hosts without a persistent disk: the player's browser keeps a copy of its own record, signed with
// BACKUP_KEY (a secret that survives restarts). After the server has lost its data, a hello carrying that copy restores the record.
// A copy is only accepted when the server has no record for that id, so it can never overwrite newer progress.
const BACKUP_KEY = process.env.BACKUP_KEY || '';
const signBackup = (body) => crypto.createHmac('sha256', BACKUP_KEY).update(body).digest('base64url');
function sendBackup(c) { if (!BACKUP_KEY || !c.id || !data.players[c.id]) return; const body = Buffer.from(JSON.stringify({ id: c.id, rec: data.players[c.id] })).toString('base64url'); c.ws.send(JSON.stringify({ t: 'backup', v: body + '.' + signBackup(body) })); }
// The shared challenger memory travels the same way: every client keeps the last signed copy and hands it back at hello, so a server
// that lost its data picks the memory up again from the first player who connects (the copy with more matches behind it wins).
let dareVer = 0, dareCache = null, dareAsked = 0, dareWin = { t: 0, n: 0 }, dareHour = [];
function dareHttp() { if (!BACKUP_KEY || !data.dare) return null; if (dareCache && dareCache.ver === dareVer) return dareCache;
  const text = JSON.stringify(data.dare), sig = signBackup(Buffer.from(text).toString('base64url'));
  return (dareCache = { ver: dareVer, text, sig, gz: require('zlib').gzipSync(text), etag: '"d' + sig.slice(0, 16) + '"' }); }
// rally logs are for study: every match while it is quiet, one match in fifty when reports pour in
const dareLogWant = () => { const now = Date.now(); while (dareHour.length && now - dareHour[0] > 3600000) dareHour.shift(); return dareHour.length < 40 || Math.random() < 0.02; };
function dareTicket() { if (!BACKUP_KEY || !data.dare) return null; const body = Buffer.from(JSON.stringify(data.dare)).toString('base64url'); return body + '.' + signBackup(body); }
function restoreDare(v) {
  if (!BACKUP_KEY || typeof v !== "string" || v.length > 250000) return;
  const [body, sig] = v.split('.'); if (!body || !sig) return;
  const a = Buffer.from(sig), b = Buffer.from(signBackup(body)); if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return;
  try { const o = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); if (o && o.n > ((data.dare && data.dare.n) || 0)) { data.dare = o; dareVer++; save(); console.log('restored challenger memory, matches:', o.n); } } catch (e) { /* not ours */ }
}
function readBackup(v, id, secret) {
  if (!BACKUP_KEY || typeof v !== 'string' || v.length > 60000) return null;
  const [body, sig] = v.split('.'); if (!body || !sig) return null;
  const a = Buffer.from(sig), b = Buffer.from(signBackup(body)); if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const o = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); return o && o.id === id && o.rec && o.rec.secret === secret ? o.rec : null; } catch (e) { return null; }
}
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const code5 = () => { let c; do c = Math.random().toString(36).slice(2, 7).toUpperCase(); while (rooms.has(c)); return c; };
const validChar = (id) => (Sim.CHARS.some((c) => c.id === id) ? id : 'cat');
// a room's venue is a whole index (-1 = random). Anything else (text, a fraction, NaN) used to be stored as it came and sent to every
// member, whose client then looked up a venue that does not exist.
const venueOf = (v, keep) => { const n = Math.round(+v); return Number.isFinite(n) ? Sim.clamp(n, -1, Sim.VENUES.length - 1) : keep; };
// a character that has to be bought can only be used by its owner
const ownedChar = (c, id) => { const v = validChar(id), p = data.players[c.id]; return p && Eco.canUse(p, v, Date.now()) ? v : 'cat'; };
// which character a wardrobe request is about: the one it names (any known character: owning items is account-wide), else the one in use
const gearChar = (c, msg) => (typeof msg.char === 'string' && Sim.CHARS.some((x) => x.id === msg.char) ? msg.char : c.char);

function onlineCount() { return clients.size; }

function roomView(r) {
  return {
    code: r.code, mode: r.mode, points: r.points, games: r.games || 1, venue: r.venue, open: r.open, host: r.host,
    state: r.match ? 'playing' : 'lobby', boss: r.mode === 'boss' ? bossRoomInfo(r) : undefined, rank: r.mode === 'rank' ? rankRoomInfo(r) : undefined,
    slots: r.slots.map((c) => (c ? { id: c.id, name: c.name, char: c.char, power: Sim.powerOf(c.char, Eco.equipped(data.players[c.id], Date.now(), c.char)) } : null)),
    bench: r.bench.map((c) => ({ id: c.id, name: c.name, char: c.char })),
  };
}
function lobbyView() {
  return {
    t: 'lobby', online: onlineCount(),
    rooms: [...rooms.values()].filter((r) => r.open && !r.match).map(roomView),
    matches: [...matches.values()].filter((m) => !m.ended && !m.tour).map((m) => ({
      id: m.id, mode: m.sim.opts.mode, venue: m.sim.opts.venue, score: m.sim.score,
      names: m.sim.athletes.map((a) => a.name), t0: m.boss ? m.sim.athletes.filter((a) => a.team === 0).length : undefined, watchers: m.spectators.size,
    })),
  };
}
const BENCH_MAX = 8;
const members = (r) => r.slots.filter(Boolean).concat(r.bench);   // everyone in the room: seated players + the bench (watchers)
function broadcastRoom(r) { for (const c of members(r)) send(c, { t: 'room', room: roomView(r) }); }
function roomChat(r, from, text) {
  const msg = { t: 'chat', from, text, room: r.code };
  const got = new Set(members(r)); for (const c of got) send(c, msg);
  if (r.match) for (const c of r.match.spectators) if (!got.has(c)) send(c, msg);
}

// ------------------------------------------------------------------ rooms
function leaveRoom(c) {
  rankOut(c);   // leaving a room, or turning to anything that starts with leaving it, also ends the ranked search
  const r = c.room && rooms.get(c.room);
  c.room = null;
  if (!r) return;
  const i = r.slots.indexOf(c);
  if (i >= 0) r.slots[i] = null;
  r.bench = r.bench.filter((b) => b !== c);
  if (!members(r).length) { rooms.delete(r.code); return; }
  if (r.host === c.id) r.host = members(r)[0].id;
  broadcastRoom(r);
}
function resizeSlots(r) {
  const n = r.mode === '2v2' ? 4 : 2;
  const people = r.slots.filter(Boolean);
  r.slots = new Array(n).fill(null);
  people.slice(0, n).forEach((p, i) => { r.slots[n === 4 ? [0, 2, 1, 3][i] : i] = p; });
  for (const p of people.slice(n)) {   // no seat left: down to the bench (or out if that is full too)
    if (r.bench.length < BENCH_MAX) r.bench.push(p); else { p.room = null; send(p, { t: 'kicked', reason: 'Phòng đã đổi sang 1v1.' }); }
  }
}

// seat helpers: where someone is (seat index, or -1 = bench), put them somewhere, trade two members' places
function place(r, c, to) {
  const i = r.slots.indexOf(c); if (i >= 0) r.slots[i] = null;
  r.bench = r.bench.filter((b) => b !== c);
  if (to >= 0) r.slots[to] = c; else r.bench.push(c);
}
// one account never holds two seats of a room (two tabs used to play each other for rewards)
const seatedTwice = (seats) => { const ids = seats.filter(Boolean).map((c) => c.id); return new Set(ids).size < ids.length; };
const TWO_SEATS = 'Tài khoản này đã có một chỗ trong phòng.';
function trade(r, a, b) {
  const ia = r.slots.indexOf(a), ib = r.slots.indexOf(b);
  place(r, a, -1); place(r, b, -1); r.bench = r.bench.filter((x) => x !== a && x !== b);
  if (ib >= 0) r.slots[ib] = a; else r.bench.push(a);
  if (ia >= 0) r.slots[ia] = b; else r.bench.push(b);
}
function watchMatch(c, m) {
  if (c.spectating) { const o = matches.get(c.spectating); if (o) o.spectators.delete(c); }
  c.spectating = m.id; m.spectators.add(c);
  send(c, startMsg(m, -1));
}

// ------------------------------------------------------------------ matches
let matchSeq = 1;
function startMatch(players, opts, room) {
  // players: array of client|null by slot; nulls become bots
  // empty seats get bots that look like players (own name, any character, either hand). A bot on a team with a
  // human is a solid partner (Khó); a team made only of bots plays at Vừa so humans + bot partners can keep up
  const per = opts.mode === '2v2' ? 2 : 1;
  const teamHasHuman = (t) => players.some((c, i) => c && Math.floor(i / per) === t);
  const BOT_NAMES = ['Bánh Bao', 'Su Su', 'Kẹo Dẻo', 'Bi Bo', 'Mít', 'Xoài', 'Đậu Phộng', 'Cốm', 'Bơ', 'Tí Nị', 'Chè', 'Hạt Tiêu', 'Bông Gòn', 'Na Na'];
  const pool = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
  const slots = players.map((c, i) => (c ? { name: c.name, char: c.char, hand: c.hand || 'R', ctrl: 'human', assist: 1, gear: Eco.equipped(data.players[c.id], Date.now(), c.char) }
    : { name: pool.pop() + ' (bot)', char: Sim.CHARS[Math.floor(Math.random() * Sim.CHARS.length)].id, hand: Math.random() < 0.18 ? 'L' : 'R', ctrl: 'bot', diff: teamHasHuman(Math.floor(i / per)) ? 3 : 2 }));
  // PvP is level: everyone gets the same hit help (press early is fine) and nobody gets auto-movement
  if (opts.boss) bossAddSlot(slots, opts);
  if (opts.tour) tourAddSlots(slots, opts);
  if (opts.rank) rankSlots(slots, opts);
  if (opts.fit) slots.forEach((s) => { if (s.ctrl === 'bot') rankBotDress(s, opts.fit); });
  const sim = Sim.createMatch({ mode: opts.mode, points: opts.points, games: opts.games === 3 ? 3 : 1, venue: opts.venue, slots, series: opts.series, hitStop: true, moveAssist: false, autoSave: false });
  const m = { id: 'm' + matchSeq++, sim, players: players.slice(), spectators: new Set(), left: players.map(() => null), room: room ? room.code : null, tick: 0, ended: false, humanTeams: [teamHasHuman(0), teamHasHuman(1)], rematch: new Set(), lastIn: players.map(() => ({ h: 0, j: 0, d: 0, e: 0 })) };
  matches.set(m.id, m);
  if (opts.boss) bossInit(m, opts, players);
  if (opts.tour) tourInit(m, opts);
  if (opts.rank) rankInit(m, opts);
  if (room) room.match = m;
  players.forEach((c, i) => {
    if (!c) return;
    c.match = m.id; c.slot = i; c.spectating = null;
    send(c, startMsg(m, i));
  });
  if (room) for (const b of room.bench) watchMatch(b, m);   // the bench watches the room's match
  m.timer = setInterval(() => tickMatch(m), 1000 / 60);
  return m;
}
function startMsg(m, you) { return rankStartMsg(m, tourStartMsg(m, bossStartMsg(m, startMsg0(m, you)))); }
function startMsg0(m, you) {
  return { t: 'start', id: m.id, mode: m.sim.opts.mode, points: m.sim.opts.points, games: m.sim.opts.games, venue: m.sim.opts.venue, you,
    // diff (bots only) lets clients predict when a server bot will hit; optional field, older clients ignore it
    slots: m.sim.athletes.map((a) => (a.ctrl === 'bot' ? { name: a.name, char: a.char, hand: a.hand, ctrl: a.ctrl, diff: a.diff, gear: a.gear } : { name: a.name, char: a.char, hand: a.hand, ctrl: a.ctrl, gear: a.gear })), room: m.room };
}
function tickMatch(m) {
  if (m.ended) return;
  Sim.step(m.sim); Sim.step(m.sim);
  if (m.tour) tourTick(m);
  if (m.rank) rankTick(m);
  if (m.boss) {
    bossTrack(m);
    for (let i = 0; i < m.players.length; i++) {
      const hits = m.sim.athletes[i].stats.hits;
      if (m.players[i]) m.ownHits[i] += hits - m.seenHits[i];
      m.seenHits[i] = hits;
    }
  }
  m.tick++;
  if (m.tick % 2 === 0 || m.sim.events.length) {
    const msg = JSON.stringify({ t: 'snap', id: m.id, s: Sim.snapshot(m.sim), ev: m.sim.events.map(stripEv, m.sim.clock) });
    m.sim.events.length = 0;
    for (const c of m.players) if (c && c.ws.readyState === 1 && c.match === m.id) c.ws.send(msg);
    for (const c of m.spectators) if (c.ws.readyState === 1) c.ws.send(msg);
  }
  if (m.sim.state === 'over') endMatch(m);
}
// hit events carry the sim clock (optional field `c`) so clients can line the stroke up with the snapshot stream
function stripEv(e) { return e.type === 'hit' ? Object.assign({ c: Math.round(this * 1000) / 1000 }, e) : e; }
function endMatch(m) {
  m.ended = true; clearInterval(m.timer); clearTimeout(m.graceTimer);
  for (const l of m.left) if (l) for (const o of clients) if (o.id === l.id && !o.match) send(o, { t: 'rejoinOffer', id: null });   // too late to rejoin
  if (m.rank) { rankFix(m); rankEnd(m); }
  const w = m.sim.winner;
  const bossReport = m.boss ? bossLearnCopyDelta(m) : null;
  if (bossReport) bossLearnAccept(m, bossReport);
  const tourNote = m.tour ? tourMatchEnd(m) : undefined;
  m.sim.athletes.forEach((a, i) => {
    const c = m.players[i];
    if (!c || !data.players[c.id]) return;
    const p = data.players[c.id];
    if (!m.boss) p.played = (p.played || 0) + 1;
    if (!m.boss && a.team === w) p.wins = (p.wins || 0) + 1;
    p.name = c.name;
    const side = Math.floor(i / (m.sim.athletes.length / 2));
    const grant = m.boss ? bossGrant(m, i, a, c, p) : Eco.grantOnline(p, a.team === w, Date.now(), { hits: a.stats.hits, vsBots: !m.humanTeams[1 - side], series: rankPay(m, i) });   // gold + quest progress for a finished online match
    Eco.matchUnlocks(p, { win: a.team === w, diff: -1, perfect: a.stats.perfect, smash: a.stats.smash, dives: a.stats.diveSaves, longest: m.sim.longest }, Date.now());
    if (c.match === m.id) send(c, Object.assign(Eco.view(p, Date.now(), c.char), { grant }));
  });
  save();
  const summary = { t: 'over', tour: tourNote || undefined, boss: m.boss || undefined, bossLearn: m.boss ? { match: m.id, accepted: !!m.bossLearnAccepted } : undefined, id: m.id, winner: w, score: m.sim.score, games: m.sim.games, gameScores: m.sim.gameScores, stats: m.sim.athletes.map((a) => ({ name: a.name, ...a.stats })), longest: m.sim.longest };
  m.players.forEach((c, i) => { if (c && c.match === m.id) send(c, m.rank && m.rank.res[i] ? Object.assign({ rank: m.rank.res[i] }, summary) : summary); });
  for (const c of m.spectators) { send(c, summary); c.spectating = null; }
  m.spectators.clear();
  const room = m.room && rooms.get(m.room);
  if (room) { room.match = null; broadcastRoom(room); }
  setTimeout(() => { if (matches.get(m.id) === m && !m.restarted) matches.delete(m.id); }, 60000);
}
const REJOIN_GRACE_MS = 90000;
// tell a player about a running match they can get back into (or, with no such match, that there is none)
function rejoinOffer(c) {
  for (const m of matches.values()) {
    if (m.ended) continue;
    const i = m.left.findIndex((l, k) => l && l.id === c.id && !m.players[k]);
    if (i >= 0) { send(c, { t: 'rejoinOffer', id: m.id, score: m.sim.score, names: m.sim.athletes.map((a, k) => (k === i ? m.left[i].name : a.name)) }); return; }
  }
  send(c, { t: 'rejoinOffer', id: null });
}
function leaveMatch(c, reason, grace) {
  const m = c.match && matches.get(c.match);
  c.match = null;
  if (!m) return;
  const i = m.players.indexOf(c);
  if (i < 0) return;
  m.players[i] = null;
  if (!m.ended) {
    const a = m.sim.athletes[i];
    // the seat stays theirs: a bot plays it until they come back (rejoin) or the match ends
    m.left[i] = { id: c.id, name: a.name, diff: a.diff };
    a.ctrl = 'bot'; a.diff = 3; a.name = 'Bot'; a.input = { x: 0, y: 0, hit: false, jump: false, dive: false, emote: 0 };
    if (m.rank) rankLeft(m, i, grace);
    if (!m.players.some(Boolean)) {
      // nobody left. After a lost connection the match keeps running for a while so the player can get back in;
      // after a deliberate exit it stops at once (as before), so a room is not blocked by a match nobody is in.
      const stop = () => { if (m.ended || m.players.some(Boolean)) return; m.ended = true; clearInterval(m.timer); matches.delete(m.id); if (m.tour) tourAbort(m); if (m.rank) rankAbort(m); const r = m.room && rooms.get(m.room); if (r) { r.match = null; broadcastRoom(r); } };
      if (grace) { clearTimeout(m.graceTimer); m.graceTimer = setTimeout(stop, REJOIN_GRACE_MS); } else stop();
      return;
    }
    for (const o of m.players) if (o) send(o, { t: 'notice', text: reason || 'Một người chơi đã rời trận. Bot sẽ thay thế.' });
  }
}

// ------------------------------------------------------------------ messages
// Quick match by strength: the player who has waited longest is paired with the queued player closest in power, as long as the gap
// is inside that player's tolerance: 150 power at once, 120 more for every second waited, anyone after 15 s (so nobody waits for long).
const QUICK_BOT_MS = 15000;
function matchQuick() {
  const now = Date.now();
  quickQueue = quickQueue.filter((q) => q.ws.readyState === 1 && !q.match && !q.room && !q.spectating);
  quickQueue.sort((x, y) => x.qAt - y.qAt);
  for (let i = 0; i < quickQueue.length; i++) {
    const a = quickQueue[i], wait = (now - a.qAt) / 1000, tol = wait >= 15 ? Infinity : 150 + 120 * wait;
    let best = null, gap = Infinity;
    for (const b of quickQueue) { if (b === a || b.id === a.id) continue; const g = Math.abs((b.qPower || 1800) - (a.qPower || 1800)); if (g < gap) { gap = g; best = b; } }
    if (best && gap <= tol) {
      quickQueue = quickQueue.filter((q) => q !== a && q !== best);
      send(a, { t: 'found', power: best.qPower }); send(best, { t: 'found', power: a.qPower });
      startMatch(Math.random() < 0.5 ? [a, best] : [best, a], { mode: '1v1', points: 11, games: 1, venue: Math.floor(Math.random() * Sim.VENUES.length) }, null);
      i = -1;                                             // the queue changed: start over
    }
  }
  for (const a of quickQueue.slice()) if (now - a.qAt >= QUICK_BOT_MS) {   // no other player for this long (two waiting players were paired above)
    quickQueue = quickQueue.filter((q) => q !== a);
    send(a, { t: 'found', bot: true });
    startMatch([a, null], { mode: '1v1', points: 11, games: 1, venue: Math.floor(Math.random() * Sim.VENUES.length), fit: quickFit(a) }, null);
  }
}
setInterval(() => { if (quickQueue.length) matchQuick(); }, 1000).unref();
const handlers = {
  hello(c, msg) {
    if (c.id && (c.match || c.room || c.rk || quickQueue.includes(c))) return;   // no change of account while in a room, a match or the queue
    let id = clean(msg.id, 40), secret = clean(msg.secret, 80);
    if (id && !data.players[id]) { const old = readBackup(msg.backup, id, secret); if (old) { data.players[id] = old; console.log('restored player from backup', id.slice(0, 8)); } }
    restoreDare(msg.dareT);   // older clients hand their copy over at once; newer ones only say which version they hold and are asked when it is needed
    if ((+msg.dareN || 0) > ((data.dare && data.dare.n) || 0) && Date.now() - dareAsked > 3000) { dareAsked = Date.now(); send(c, { t: 'dareWant' }); }
    const rec = id && data.players[id];
    const fresh = !rec || rec.secret !== secret;
    if (fresh) { id = crypto.randomUUID(); secret = crypto.randomBytes(18).toString('hex'); data.players[id] = { secret, name: '', wins: 0, played: 0 }; save(); }
    c.id = id;
    c.name = clean(msg.name, 18) || 'Khách';
    // the character named in hello is kept only for records from before the shop; an account created just now starts with the free four
    // (it used to receive whichever paid character its first hello named)
    Eco.ensure(data.players[id], Date.now(), fresh ? undefined : validChar(msg.char));
    Eco.importUnlocks(data.players[id], fresh ? null : msg.ach, fresh, Date.now());   // once per account from before this rule
    c.char = ownedChar(c, msg.char); c.hand = msg.hand === 'L' ? 'L' : 'R';
    Eco.setChar(data.players[id], c.char, Date.now());   // outfits are per character: the wallet and the worn list follow the character in use
    c.assist = Sim.clamp(msg.assist | 0, 0, 2);
    data.players[id].name = c.name;
    send(c, { t: 'welcome', id, secret, dareN: (data.dare && data.dare.n) || 0, dareLog: dareLogWant(), bossLearnV: bossLearnVersion, online: onlineCount(), wins: data.players[id].wins || 0, played: data.players[id].played || 0 });
    if (!process.env.NO_TEST_GIFT) Eco.testGift(data.players[id], Date.now());   // temporary test money, see economy.js
    if (reviewWallet || testSiteWallet) {
      const wallet = Eco.ensure(data.players[id], Date.now());
      if (!wallet.reviewFunded1M) {
        wallet.gold = Math.max(wallet.gold, 1000000);
        wallet.gems = Math.max(wallet.gems, 1000000);
        wallet.reviewFunded = true; wallet.reviewFunded1M = true;
      }
    }
    send(c, Eco.view(data.players[id], Date.now(), c.char)); save();
    tourHeal(id); tourSend(id);
    rejoinOffer(c);
  },
  rejoin(c, msg) {
    const m = matches.get(clean(msg.id, 20));
    const i = m && !m.ended && !c.match ? m.left.findIndex((l, k) => l && l.id === c.id && !m.players[k]) : -1;
    if (i < 0) { send(c, { t: 'rejoinOffer', id: null }); send(c, { t: 'error', text: 'Trận đó đã kết thúc.' }); return; }
    quickQueue = quickQueue.filter((q) => q !== c);
    if (c.spectating) { const o = matches.get(c.spectating); if (o) o.spectators.delete(c); c.spectating = null; }
    const a = m.sim.athletes[i], l = m.left[i];
    a.ctrl = 'human'; a.diff = l.diff || 0; a.name = c.name; a.input = { x: 0, y: 0, hit: false, jump: false, dive: false, emote: 0 };
    m.left[i] = null; m.players[i] = c; m.lastIn[i] = { h: 0, j: 0, d: 0, e: 0 };
    clearTimeout(m.graceTimer); m.graceTimer = null;
    c.match = m.id; c.slot = i;
    // back into the match's room as well, on the old seat when it is still free
    const r = m.room && rooms.get(m.room);
    if (r && !members(r).includes(c)) { leaveRoom(c); if (!r.slots[i] && !r.slots.some((s) => s && s.id === c.id)) r.slots[i] = c; else if (r.bench.length < BENCH_MAX) r.bench.push(c); if (members(r).includes(c)) c.room = r.code; }
    send(c, startMsg(m, i));
    for (const o of m.players) if (o && o !== c) send(o, { t: 'notice', text: c.name + ' đã vào lại trận.' });
  },
  // ---- economy: every change is made here, from the server's own record
  wallet(c) { send(c, Eco.view(data.players[c.id], Date.now(), c.char)); },
  localResult(c, msg) { const p = data.players[c.id], grant = Eco.grantLocal(p, msg, Date.now()); save(); send(c, Object.assign(Eco.view(p, Date.now(), c.char), { grant })); },
  claimLogin(c) { const p = data.players[c.id], grant = Eco.claimLogin(p, Date.now()); save(); send(c, Object.assign(Eco.view(p, Date.now(), c.char), { grant })); },
  claimQuest(c, msg) { const p = data.players[c.id], grant = Eco.claimQuest(p, clean(msg.id, 20), Date.now()); save(); send(c, Object.assign(Eco.view(p, Date.now(), c.char), { grant })); },
  // What challenger bots learned in one match on a player's machine, folded into a shared memory every challenger match starts from.
  // Reports come from clients, so each one is clamped, a player can send one a minute, and a single report moves the average by 2% at most.
  dareLogGet(c) { send(c, { t: 'dareLog', log: (data.dareLog || []).slice(-120) }); },
  dareRestore(c, msg) { restoreDare(msg.dareT); },
  dareLearn(c, msg) {
    const P0 = (data.dare && data.dare.pos) || {};
    const now = Date.now(), p = data.players[c.id]; if (!p || now - (p.dareAt || 0) < 60000) return; p.dareAt = now;
    if (now - dareWin.t > 1000) dareWin = { t: now, n: 0 }; if (++dareWin.n > 8) { send(c, { t: 'dareAck' }); return; }   // at most 8 reports a second are worked in, whatever the crowd
    dareHour.push(now); if (dareHour.length > 5000) dareHour.shift(); dareVer++;   // per player, not per connection
    const G = data.dare || (data.dare = { n: 0, front: 0, bad: {} }), a = Math.max(0.02, 1 / (G.n + 1)), num = (v, lo, hi) => Sim.clamp(+v || 0, lo, hi);
    G.front = Math.round(((1 - a) * G.front + a * num(msg.front, -0.8, 1.25)) * 1000) / 1000;
    for (const k of ['smash', 'clear', 'drop', 'drive', 'net', 'lift']) G.bad[k] = Math.round(((1 - a) * (G.bad[k] || 0) + a * num(msg.bad && msg.bad[k], 0, 6)) * 1000) / 1000;
    G.pos = {}; for (const k of ['smash', 'clear', 'drop', 'drive', 'net', 'lift', 'serve']) G.pos[k] = Math.round(((1 - a) * (P0[k] || 0) + a * num(msg.pos && msg.pos[k], -0.8, 1.25)) * 1000) / 1000;   // where to stand after each shot
    // situation table: per (situation, shot) how often it was played / won, where the reply came back, why the rally was lost.
    // Each report adds what one match saw; older counts fade by 2% a report and a cell never grows past 300.
    const T = G.T || (G.T = {}), len = { c: 2, r: 3, y: 5, s: 4, x: 3 }; let seen = 0;
    if (msg.T && typeof msg.T === 'object') for (const k in msg.T) {
      if (++seen > 400 || !/^[crysx]\|[0-2][0-2][01][0-2]\|(smash|clear|drop|drive|net|lift)$/.test(k) || !Array.isArray(msg.T[k])) continue;
      const cell = T[k] || (T[k] = new Array(len[k[0]]).fill(0));
      for (let i = 0; i < cell.length; i++) cell[i] = Math.min(300, Math.round((cell[i] * 0.98 + num(msg.T[k][i], 0, 40)) * 100) / 100);
    }
    // the full rally record of that match (every hit, positions, result) is kept for study: the last 300 rallies of all players
    if (Array.isArray(msg.log) && JSON.stringify(msg.log).length < 320000) data.dareLog = (data.dareLog || []).concat(msg.log.slice(-60).map((r) => ({ p: c.id.slice(0, 6), at: now, w: r && r.w, last: r && r.last, land: r && r.land, sc: r && r.sc, t: r && r.t, why: r && typeof r.why === 'string' ? r.why.slice(0, 60) : '', ev: r && Array.isArray(r.ev) ? r.ev.slice(0, 80) : [] }))).slice(-400);
    // concrete memories: one record per shot the challenger played in that match (13 numbers); the newest 700 of all players are kept
    if (Array.isArray(msg.mem)) { const okm = msg.mem.slice(-250).filter((r) => Array.isArray(r) && (r.length === 13 || r.length === 15) && r.every((x) => typeof x === 'number' && isFinite(x) && Math.abs(x) < 20) && r[6] >= 0 && r[6] <= 5 && r[9] > 0 && r[9] <= 1 && (r[10] === 0 || r[10] === 1)); G.mem = Sim.dareCompact((G.mem || []).concat(okm), 700); }
    G.n = Math.min(G.n + 1, 1e6); save(); send(c, { t: 'dareAck' });
  },
  wishPick(c, msg) { const p = data.players[c.id], note = Eco.wishPick(p, typeof msg.id === 'string' ? (msg.id === '' ? '' : clean(msg.id, 20) || null) : null, Date.now()); save(); send(c, Object.assign(Eco.view(p, Date.now(), c.char), { note })); },
  buySet(c, msg) { const p = data.players[c.id], note = Eco.buySet(p, clean(msg.id, 12), Date.now(), msg.pay === 'gold' ? 'gold' : 'gems', gearChar(c, msg), msg.wear === true); save(); send(c, Object.assign(Eco.view(p, Date.now(), c.char), { note })); },
  craftGear(c, msg) { const p = data.players[c.id], note = Eco.craftGear(p, clean(msg.id, 20), Date.now(), gearChar(c, msg), msg.wear === true); save(); send(c, Object.assign(Eco.view(p, Date.now(), c.char), { note })); },
  upgradeGear(c, msg) { const p = data.players[c.id], note = Eco.upgradeGear(p, clean(msg.id, 20), Date.now()); save(); send(c, Object.assign(Eco.view(p, Date.now(), c.char), { note })); },
  buyItemShards(c, msg) { const p = data.players[c.id], note = Eco.buyItemShards(p, clean(msg.id, 20), Date.now(), msg.pay === 'gold' ? 'gold' : 'gems'); save(); send(c, Object.assign(Eco.view(p, Date.now(), c.char), { note })); },
  buyDaily(c, msg) { const p = data.players[c.id], note = Eco.buyDaily(p, Number.isInteger(msg.slot) ? msg.slot : -1, Date.now()); save(); send(c, Object.assign(Eco.view(p, Date.now(), c.char), { note })); },
  buyShards(c, msg) { const p = data.players[c.id], note = Eco.buyShards(p, clean(msg.id, 4), Date.now()); save(); send(c, Object.assign(Eco.view(p, Date.now(), c.char), { note })); },
  openChest(c, msg) { const p = data.players[c.id], chest = Eco.openChest(p, clean(msg.id, 4), msg.pay === 'gems' ? 'gems' : msg.pay === 'free' ? 'free' : 'gold', Date.now()); save(); send(c, Object.assign(Eco.view(p, Date.now(), c.char), { chest })); },
  buyGear(c, msg) { const p = data.players[c.id], boughtGear = Eco.buyGear(p, clean(msg.id, 20), Date.now(), gearChar(c, msg), msg.wear === true); save(); send(c, Object.assign(Eco.view(p, Date.now(), c.char), { boughtGear })); },
  equip(c, msg) { const p = data.players[c.id], res = Eco.equip(p, clean(msg.slot, 10), msg.id ? clean(msg.id, 20) : null, Date.now(), gearChar(c, msg), msg.move === true); save(); send(c, res && res.taken ? Object.assign(Eco.view(p, Date.now(), c.char), { equipNo: res }) : Eco.view(p, Date.now(), c.char)); const r = c.room && rooms.get(c.room); if (r && !r.match) broadcastRoom(r); },
  copyOutfit(c, msg) { const p = data.players[c.id], note = Eco.copyOutfit(p, gearChar(c, msg), Date.now()); save(); send(c, Object.assign(Eco.view(p, Date.now(), c.char), { note })); },
  buyChar(c, msg) { const p = data.players[c.id], bought = Eco.buyChar(p, clean(msg.id, 20), Date.now()); save(); send(c, Object.assign(Eco.view(p, Date.now(), c.char), { bought })); },
  profile(c, msg) {
    if (msg.name) c.name = clean(msg.name, 18) || c.name;
    if (msg.char) { c.char = ownedChar(c, msg.char); if (Eco.setChar(data.players[c.id], c.char, Date.now())) save(); }
    if (msg.hand) c.hand = msg.hand === 'L' ? 'L' : 'R';
    if (msg.assist !== undefined) c.assist = Sim.clamp(msg.assist | 0, 0, 2);
    const r = c.room && rooms.get(c.room); if (r) broadcastRoom(r);
  },
  ping(c, msg) { send(c, { t: 'pong', c: msg.c }); },
  lobby(c) { send(c, lobbyView()); },
  leaderboard(c) {
    const top = Object.entries(data.players).filter(([, p]) => p.wins > 0 || p.played > 0)
      .map(([id, p]) => ({ name: p.name || 'Khách', wins: p.wins || 0, played: p.played || 0, me: id === c.id }))
      .sort((a, b) => b.wins - a.wins || a.played - b.played).slice(0, 30);
    send(c, { t: 'leaderboard', top });
  },
  quick(c) {
    if (c.match || (c.rk && !c.rk.cs)) return;
    leaveRoom(c);
    quickQueue = quickQueue.filter((q) => q !== c && q.ws.readyState === 1 && !q.match && !q.room && !q.spectating);
    c.qPower = Sim.powerOf(c.char, Eco.equipped(data.players[c.id], Date.now(), c.char)); c.qAt = Date.now();
    quickQueue.push(c); send(c, { t: 'queued', power: c.qPower });
    matchQuick();
  },
  unquick(c) { quickQueue = quickQueue.filter((q) => q !== c); send(c, { t: 'unqueued' }); },
  createRoom(c, msg) {
    if (c.match || (c.rk && !c.rk.cs)) return;
    quickQueue = quickQueue.filter((q) => q !== c);
    leaveRoom(c);
    const mode = msg.mode === '2v2' ? '2v2' : '1v1';
    const r = { code: code5(), host: c.id, mode, points: msg.points === 21 ? 21 : 11, games: msg.games === 3 ? 3 : 1, venue: venueOf(msg.venue, 0), open: !!msg.open, slots: new Array(mode === '2v2' ? 4 : 2).fill(null), bench: [], asks: new Map(), match: null };
    r.slots[0] = c; c.room = r.code;
    rooms.set(r.code, r);
    broadcastRoom(r);
  },
  joinRoom(c, msg) {
    if (c.match || (c.rk && !c.rk.cs)) return;
    const r = rooms.get(clean(msg.code, 8).toUpperCase());
    if (!r) { send(c, { t: 'error', text: 'Không tìm thấy phòng này.' }); return; }
    if (members(r).includes(c)) { quickQueue = quickQueue.filter((q) => q !== c); broadcastRoom(r); return; }
    if (r.mode === 'rank' && !r.slots.some((x) => x && x.id === c.id)) { const why = rankRoomBlock(r, c.id); if (why) { send(c, { t: 'error', text: why }); return; } }
    // a free seat if the room is waiting; otherwise (full, or a match is on) the bench, from where one can watch and swap in later
    // the same account from another tab or after a dropped connection: before a match the new connection takes over the old one's place,
    // during a match it can only watch
    const old = r.match ? null : members(r).find((x) => x.id === c.id);
    if (old) {
      quickQueue = quickQueue.filter((q) => q !== c); leaveRoom(c);
      const at = r.slots.indexOf(old); if (at >= 0) r.slots[at] = c; else r.bench[r.bench.indexOf(old)] = c;
      old.room = null; c.room = r.code; send(old, { t: 'kicked', reason: 'Tài khoản này vừa vào phòng từ nơi khác.' });
      broadcastRoom(r); return;
    }
    const i = r.match ? -1 : r.slots.indexOf(null);
    if (i < 0 && r.bench.length >= BENCH_MAX) { send(c, { t: 'error', text: 'Phòng đã đủ người.' }); return; }
    quickQueue = quickQueue.filter((q) => q !== c);
    leaveRoom(c);
    if (i >= 0) r.slots[i] = c; else r.bench.push(c);
    c.room = r.code;
    broadcastRoom(r);
    roomChat(r, '', c.name + (i >= 0 ? ' đã vào phòng' : ' đã vào phòng (ngồi xem)'));
    if (r.match && !r.match.ended) watchMatch(c, r.match);
  },
  leaveRoom(c) {
    leaveMatch(c, c.name + ' đã rời phòng. Bot sẽ thay thế.');
    quickQueue = quickQueue.filter((q) => q !== c);
    leaveRoom(c);
    send(c, { t: 'room', room: null });
  },
  roomSet(c, msg) {
    const r = c.room && rooms.get(c.room);
    if (!r || r.host !== c.id || r.match) return;
    if (r.mode === 'boss') return handlers.bossSet(c, msg);
    if (r.mode === 'rank') return;
    if (msg.mode && msg.mode !== r.mode) { r.mode = msg.mode === '2v2' ? '2v2' : '1v1'; resizeSlots(r); }
    if (msg.points) r.points = msg.points === 21 ? 21 : 11;
    if (msg.games) r.games = msg.games === 3 ? 3 : 1;
    if (msg.venue !== undefined) r.venue = venueOf(msg.venue, r.venue);
    if (msg.open !== undefined) r.open = !!msg.open;
    broadcastRoom(r);
  },
  swap(c, msg) {
    const r = c.room && rooms.get(c.room);
    if (!r || r.match || r.mode === 'rank') return;
    const to = +msg.slot, from = r.slots.indexOf(c);
    if (!Number.isInteger(to)) return;   // seat 0.5 passed the range check below and stored the player under a key no seat list ever reads: gone from the room
    if (to === -1) {   // step down to the bench
      if (from < 0 || r.bench.length >= BENCH_MAX) return;
      r.slots[from] = null; r.bench.push(c); broadcastRoom(r); return;
    }
    if (!(to >= 0 && to < r.slots.length) || to === from) return;
    const other = r.slots[to];
    { const after = r.slots.slice(); after[to] = c; if (from >= 0) after[from] = other; if (seatedTwice(after)) { send(c, { t: 'error', text: TWO_SEATS }); return; } }
    if (!other) { place(r, c, to); broadcastRoom(r); return; }
    if (r.host === c.id) { trade(r, c, other); broadcastRoom(r); return; }   // the host arranges seats directly
    // anyone else asks; the seat's owner has to agree (swapReply)
    r.asks.set(c.id, { target: other.id, at: Date.now() });
    send(other, { t: 'swapAsk', from: c.id, name: c.name });
    send(c, { t: 'notice', text: 'Đã gửi lời mời đổi chỗ cho ' + other.name });
  },
  swapReply(c, msg) {
    const r = c.room && rooms.get(c.room);
    if (!r || r.match) return;
    const fromId = clean(msg.from, 40), ask = r.asks.get(fromId), asker = members(r).find((x) => x.id === fromId);
    r.asks.delete(fromId);
    if (!ask || ask.target !== c.id || !asker || Date.now() - ask.at > 30000 || r.slots.indexOf(c) < 0) return;
    if (!msg.ok) { send(asker, { t: 'notice', text: c.name + ' không đồng ý đổi chỗ' }); return; }
    { const after = r.slots.slice(), i = after.indexOf(asker), j = after.indexOf(c); if (i >= 0) after[i] = c; if (j >= 0) after[j] = asker; if (seatedTwice(after)) { send(asker, { t: 'error', text: TWO_SEATS }); return; } }
    trade(r, asker, c); broadcastRoom(r);
  },
  start(c) {
    const r = c.room && rooms.get(c.room);
    if (!r || r.host !== c.id || r.match || r.mode === 'rank') return;
    if (seatedTwice(r.slots)) { send(c, { t: 'error', text: TWO_SEATS }); return; }
    const venue = r.venue < 0 ? Math.floor(Math.random() * Sim.VENUES.length) : r.venue;
    if (r.mode === 'boss') return bossStart(c, r, venue);
    startMatch(r.slots.slice(), { mode: r.mode, points: r.points, games: r.games || 1, venue }, r);
  },
  chat(c, msg) {
    const text = clean(msg.text, 140);
    if (!text) return;
    const m = c.match && matches.get(c.match);
    const r = c.room && rooms.get(c.room);
    if (r) roomChat(r, c.name, text);
    else if (m) { const out = { t: 'chat', from: c.name, text }; for (const o of m.players) if (o) send(o, out); for (const o of m.spectators) send(o, out); }
    else if (c.spectating) { const sm = matches.get(c.spectating); if (sm) { const out = { t: 'chat', from: c.name + ' (xem)', text }; for (const o of sm.players) if (o) send(o, out); for (const o of sm.spectators) send(o, out); } }
  },
  input(c, msg) {
    const m = c.match && matches.get(c.match);
    if (!m || m.ended) return;
    const i = m.players.indexOf(c);
    if (i < 0) return;
    const a = m.sim.athletes[i], last = m.lastIn[i];
    a.input.x = Sim.clamp(+msg.x || 0, -1, 1); a.input.y = Sim.clamp(+msg.y || 0, -1, 1);
    if (msg.h > last.h) { a.input.hit = true; last.h = msg.h; }
    if (msg.j > last.j) { a.input.jump = true; last.j = msg.j; }
    if (msg.d > last.d) { a.input.dive = true; last.d = msg.d; }
    if (msg.e > last.e) { a.input.emote = Sim.clamp(msg.em | 0, 1, 8); last.e = msg.e; }
    a.lag = Sim.clamp(+msg.lag || 0, 0, 0.25);
    a.input.power = msg.p === undefined ? -1 : Sim.clamp(+msg.p || 0, 0, 1);
    a.input.hold = !!msg.hd; a.input.holdPower = Sim.clamp(+msg.hp || 0, 0, 1);
  },
  spectate(c, msg) {
    const m = matches.get(clean(msg.id, 20));
    if (!m || m.ended || c.match) { send(c, { t: 'error', text: 'Trận này đã kết thúc.' }); return; }
    if (c.spectating) { const o = matches.get(c.spectating); if (o) o.spectators.delete(c); }
    leaveRoom(c);
    c.spectating = m.id; m.spectators.add(c);
    send(c, startMsg(m, -1));
  },
  unspectate(c) { const o = c.spectating && matches.get(c.spectating); if (o) o.spectators.delete(c); c.spectating = null; },
  leaveMatch(c) {
    const m = c.match && matches.get(c.match);
    leaveMatch(c, c.name + ' đã rời trận. Bot sẽ thay thế.');
    rejoinOffer(c);
    if (m && m.room) { const r = rooms.get(m.room); if (r && members(r).includes(c)) { send(c, { t: 'room', room: roomView(r) }); } }
  },
  rematch(c) {
    const m = c.match && matches.get(c.match);
    if (!m || !m.ended || m.tour || m.rank) return;
    m.rematch.add(c);
    const humans = m.players.filter((p) => p && p.match === m.id && p.ws.readyState === 1);
    for (const h of humans) send(h, { t: 'rematchVote', n: m.rematch.size, of: humans.length });
    if (humans.every((h) => m.rematch.has(h))) {
      m.restarted = true; matches.delete(m.id);
      const room = m.room && rooms.get(m.room);
      startMatch(m.players.map((p) => (p && p.match === m.id ? p : null)), { mode: m.sim.opts.mode, points: m.sim.opts.points, games: m.sim.opts.games, venue: m.sim.opts.venue, boss: m.boss ? { id: m.boss.id, tier: m.boss.tier } : undefined, fit: quickRefit(m) }, room);
    }
  },
  exitMatch(c) { // after match over: back to room/lobby
    const m = c.match && matches.get(c.match);
    if (m) { const i = m.players.indexOf(c); if (i >= 0) m.players[i] = null; }
    c.match = null;
    const r = c.room && rooms.get(c.room);
    send(c, { t: 'room', room: r ? roomView(r) : null });
  },
};

// ------------------------------------------------------------------ boss mode (apply-boss-server.py)
// A boss room: r.mode 'boss', r.boss { id, tier }, r.fight = fighting slots (1 = singles court, 2 = two against the boss on the doubles
// court), r.slot2 = who fills the second slot ('invite' = a seat a friend can take, 'bot' = a server bot). r.slots holds only the seats
// people can sit on (1 or 2); the boss is never a seat. Hidden unless the host opens it; friends join with the code as in any room.
const bossById = (id) => Sim.BOSSES.find((b) => b.id === id) || null;
const BOSS_TIER_NAME = ['I', 'II', 'III'];
function bossRoomInfo(r) { const b = bossById(r.boss.id); return { id: r.boss.id, tier: r.boss.tier, name: b ? b.name : r.boss.id, fight: r.fight, slot2: r.fight === 2 ? r.slot2 : null, daily: Eco.bossOfDay(Date.now()) === r.boss.id }; }
function bossSeats(r) {
  const n = r.fight === 2 && r.slot2 === 'invite' ? 2 : 1, people = r.slots.filter(Boolean);
  r.slots = new Array(n).fill(null);
  people.slice(0, n).forEach((p, i) => { r.slots[i] = p; });
  for (const p of people.slice(n)) { if (r.bench.length < BENCH_MAX) r.bench.push(p); else { p.room = null; send(p, { t: 'kicked', reason: 'Phòng boss đã bớt một chỗ đấu.' }); } }
}
function bossLocked(c, b, tier) { send(c, { t: 'error', text: 'Phải thắng ' + b.name + ' cấp ' + BOSS_TIER_NAME[tier - 2] + ' trước đã.' }); }
// startMatch: the seats are team 0, the boss (built by the sim from its id and tier) is the last athlete and team 1
// A bot in the second slot plays at the level the tier is tuned for (Khó / Cao thủ / Thách đấu), without gear. Simulated 2026-11-25: one
// level lower made the two-slot fight with a bot far harder than fighting alone (its share of the pot is burned as well).
const BOSS_PARTNER_DIFF = [2, 3, 4];
const BOSS_LEARN_IDS = ['giant', 'spring', 'blur', 'cannon', 'wall', 'glass'];
const BOSS_LEARN_SHOTS = ['smash', 'clear', 'drop', 'drive', 'net', 'lift', 'serve'];
const BOSS_LEARN_MAX_MEM = 300, BOSS_LEARN_MAX_T = 400, BOSS_LEARN_MAX_BYTES = 1900000;
const bossLearnNum = (v, lo, hi) => Sim.clamp(Number.isFinite(v) ? v : 0, lo, hi);
const bossLearnBlank = () => ({ n: 0, front: 0, bad: {}, pos: {}, T: {}, mem: [], log: [] });
function bossLearnTScore(k, v) {
  const total = v.reduce((a, x) => a + (Number.isFinite(x) ? Math.max(0, x) : 0), 0);
  if (k[0] === 'c' && total > 0) return ((v[1] || 0) + 1) / (total + 2) * Math.log1p(total);
  return total;
}
function bossLearnRecordScore(r) {
  return (Number.isFinite(r[9]) ? r[9] : 0) + (r[11] > -8 ? 0.25 : 0);
}
const bossLearnTLen = { c: 2, r: 3, y: 5, s: 4, x: 3 };
function bossLearnCleanMap(src, lo, hi) {
  const out = {};
  for (const k of BOSS_LEARN_SHOTS) out[k] = bossLearnNum(src && src[k], lo, hi);
  return out;
}
function bossLearnCleanT(src) {
  const out = {}, valid = /^[crysx]\|[0-2][0-2][01][0-2]\|(smash|clear|drop|drive|net|lift)$/;
  if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
  for (const [k, value] of Object.entries(src)) {
    if (!valid.test(k) || !Array.isArray(value)) continue;
    const n = bossLearnTLen[k[0]];
    out[k] = Array.from({ length: n }, (_, i) => bossLearnNum(value[i], 0, 300));
  }
  return out;
}
function bossLearnState(id) {
  if (!BOSS_LEARN_IDS.includes(id)) return null;
  const all = data.bossLearn || (data.bossLearn = {}), old = all[id];
  if (!old || typeof old !== 'object' || Array.isArray(old)) all[id] = bossLearnBlank();
  const G = all[id];
  if (!G.bad || typeof G.bad !== 'object' || Array.isArray(G.bad)) G.bad = {};
  if (!G.pos || typeof G.pos !== 'object' || Array.isArray(G.pos)) G.pos = {};
  G.n = Math.trunc(bossLearnNum(G.n, 0, 1000000));
  if (!Array.isArray(G.mem)) G.mem = [];
  if (!Array.isArray(G.log)) G.log = [];
  if (!G.T || typeof G.T !== 'object' || Array.isArray(G.T)) G.T = {};
  return G;
}
function bossLearnValidRecord(r) {
  return Array.isArray(r) && (r.length === 13 || r.length === 15)
    && (r[4] === 0 || r[4] === 1) && Number.isInteger(r[5]) && r[5] >= 0 && r[5] <= 2
    && Number.isInteger(r[6]) && r[6] >= 0 && r[6] <= 5 && (r[10] === 0 || r[10] === 1)
    && r.every((x, i) => Number.isFinite(x) && (i === 9 ? x > 0 && x <= 40 : Math.abs(x) < 20));
}
function bossLearnEvidence(kind, cell) {
  if (kind === 'c') return cell[0]; // attempts, wins
  if (kind === 's') return cell[0] + cell[2]; // attempts and wins for each side
  return cell.reduce((total, count) => total + count, 0);
}
function bossLearnSeedTable(anchor, current) {
  const table = {};
  let count = 0;
  for (const [key, oldCell] of Object.entries(bossLearnCleanT(anchor))) {
    if (count === BOSS_LEARN_MAX_T) break;
    const cell = current[key];
    if (cell) {
      const oldSize = bossLearnEvidence(key[0], oldCell), size = bossLearnEvidence(key[0], cell);
      // Keep the decision thresholds calibrated to the original evidence mass while updating the distribution.
      const scale = oldSize && size ? oldSize / size : 1;
      table[key] = oldCell.map((value, i) => Math.min(300, value * 0.75 + cell[i] * scale * 0.25));
    } else table[key] = oldCell;
    count++;
  }
  if (count < BOSS_LEARN_MAX_T) {
    const entries = Object.entries(current).sort((a, b) => bossLearnTScore(b[0], b[1]) - bossLearnTScore(a[0], a[1]));
    for (const [key, cell] of entries) {
      if (table[key]) continue;
      table[key] = cell.slice();
      if (++count === BOSS_LEARN_MAX_T) break;
    }
  }
  return table;
}
function bossLearnRecordClass(r) {
  // An exemplar only moves toward evidence from the same shot, context, outcome and record format.
  return [r[4], r[5], r[6], r[10], r.length].join('|');
}
function bossLearnSeedRecords(anchor, current) {
  const groups = new Map();
  for (const record of current) {
    const key = bossLearnRecordClass(record);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  return anchor.map((record) => {
    let nearest = null, distance = 1;
    for (const sample of groups.get(bossLearnRecordClass(record)) || []) {
      let difference = 0;
      for (const i of [0, 1, 2, 3, 7, 8]) difference = Math.max(difference, Math.abs(sample[i] - record[i]));
      if (difference < distance) { nearest = sample; distance = difference; }
    }
    const result = record.slice();
    if (nearest) {
      for (const i of [0, 1, 2, 3, 7, 8, 9, 13, 14]) {
        if (i < record.length) result[i] += 0.25 * (nearest[i] - record[i]);
      }
      if (nearest[11] > -8 && record[11] > -8) {
        for (const i of [11, 12]) result[i] += 0.25 * (nearest[i] - record[i]);
      }
    }
    return result;
  });
}
function bossLearnSeed(id) {
  const G = bossLearnState(id); if (!G) return null;
  const current = G.mem.filter(bossLearnValidRecord).slice(-BOSS_LEARN_MAX_MEM);
  if (G.n <= 200) {
    const T = Object.fromEntries(Object.entries(bossLearnCleanT(G.T)).slice(-BOSS_LEARN_MAX_T));
    return { front: bossLearnNum(G.front, -0.8, 1.25), bad: Object.assign({}, G.bad), pos: Object.assign({}, G.pos), T, mem: current.map((r) => r.slice()) };
  }
  const A = G.anchor && !Array.isArray(G.anchor) && typeof G.anchor === 'object' ? G.anchor : null;
  const exemplars = A && Array.isArray(A.mem) ? A.mem.filter(bossLearnValidRecord).slice(0, BOSS_LEARN_MAX_MEM) : [];
  const T = bossLearnSeedTable(A && A.T, bossLearnCleanT(G.T));
  const anchorShare = G.n <= 1000 ? 0.40 : 0.30;
  const anchorSlots = Math.round(BOSS_LEARN_MAX_MEM * anchorShare);
  const pool = exemplars.length ? exemplars.slice(0, anchorSlots).concat(current.slice(0, BOSS_LEARN_MAX_MEM - anchorSlots)) : current;
  const mem = bossLearnSeedRecords(pool, current);
  const blend = (a, b) => A ? (a || 0) * 0.20 + (b || 0) * 0.80 : b;
  const map = (key, lo, hi) => Object.fromEntries(BOSS_LEARN_SHOTS.map((shot) =>
    [shot, bossLearnNum(blend(A && A[key] && A[key][shot], G[key] && G[key][shot]), lo, hi)]));
  return { front: bossLearnNum(blend(A && A.front, G.front), -0.8, 1.25), bad: map('bad', 0, 6), pos: map('pos', -0.8, 1.25), T, mem };
}
function bossLearnTrim() {
  if (!data.bossLearn) return;
  const perBossBytes = Math.floor((BOSS_LEARN_MAX_BYTES - 256) / BOSS_LEARN_IDS.length);
  for (const key of Object.keys(data.bossLearn)) if (!BOSS_LEARN_IDS.includes(key)) delete data.bossLearn[key];
  for (const id of BOSS_LEARN_IDS) {
    if (!data.bossLearn[id]) continue;
    const G = bossLearnState(id);
    for (const key of Object.keys(G)) if (!['n', 'front', 'bad', 'pos', 'T', 'mem', 'log', 'anchor'].includes(key)) delete G[key];
    G.n = Math.trunc(bossLearnNum(G.n, 0, 1000000));
    G.front = bossLearnNum(G.front, -0.8, 1.25);
    G.log = G.log.slice(-60);
    const ranked = G.n >= 200;
    // For older saves, remove unexpected keys without adding zeros to the early seed.
    for (const [name, lo, hi] of [['bad', 0, 6], ['pos', -0.8, 1.25]]) {
      const map = bossLearnCleanMap(G[name], lo, hi);
      if (!ranked) for (const shot of BOSS_LEARN_SHOTS) if (!Object.hasOwn(G[name] || {}, shot)) delete map[shot];
      G[name] = map;
    }
    const entries = Object.entries(bossLearnCleanT(G.T));
    const records = G.mem.filter(bossLearnValidRecord);
    if (ranked) {
      entries.sort((a, b) => bossLearnTScore(b[0], b[1]) - bossLearnTScore(a[0], a[1]) || a[0].localeCompare(b[0]));
      records.sort((a, b) => bossLearnRecordScore(b) - bossLearnRecordScore(a));
    }
    G.T = Object.fromEntries(ranked ? entries.slice(0, BOSS_LEARN_MAX_T) : entries.slice(-BOSS_LEARN_MAX_T));
    G.mem = ranked ? records.slice(0, BOSS_LEARN_MAX_MEM) : records.slice(-BOSS_LEARN_MAX_MEM);
    const bytes = () => Buffer.byteLength(JSON.stringify(G));
    if (bytes() <= perBossBytes) continue;
    // Old saves can contain extra fields or malformed records even inside the anchor.
    if (G.anchor) {
      const A = G.anchor;
      if (typeof A === 'object' && !Array.isArray(A)) {
        const mem = Array.isArray(A.mem) ? A.mem.filter(bossLearnValidRecord).slice(0, BOSS_LEARN_MAX_MEM) : [];
        G.anchor = { front: bossLearnNum(A.front, -0.8, 1.25), bad: bossLearnCleanMap(A.bad, 0, 6),
          pos: bossLearnCleanMap(A.pos, -0.8, 1.25), T: Object.fromEntries(Object.entries(bossLearnCleanT(A.T)).slice(0, BOSS_LEARN_MAX_T)), mem };
      } else delete G.anchor;
    }
    while (G.log.length && bytes() > perBossBytes) G.log.shift();
    while (G.mem.length > 1 && bytes() > perBossBytes) {
      if (ranked) G.mem.pop(); else G.mem.shift();
    }
    const keys = Object.keys(G.T);
    while (keys.length > 1 && bytes() > perBossBytes) delete G.T[ranked ? keys.pop() : keys.shift()];
    // All numeric maps, record dimensions, and anchor counts are capped. Preserve at least
    // one live exemplar and cell even with maximal decimal representations in a legacy save.
    if (G.anchor && bytes() > perBossBytes) {
      while (G.anchor.mem.length && bytes() > perBossBytes) G.anchor.mem.pop();
      const oldKeys = Object.keys(G.anchor.T);
      while (oldKeys.length && bytes() > perBossBytes) delete G.anchor.T[oldKeys.pop()];
    }
  }
}
function bossLearnCopyDelta(m) {
  const a = m.sim.athletes.find((x) => x.boss), L = a && a.learn; if (!m.boss || !a || !L) return null;
  const base = m.bossLearn0 || { front: 0, bad: {}, pos: {}, T: {} }, d = { id: m.boss.id, tier: m.boss.tier, match: m.id, front: bossLearnNum((+L.front || 0) - (+base.front || 0), -0.8, 1.25), bad: {}, pos: {}, T: {}, mem: (a.newMem || []).slice(-250).map((r) => r.slice()), log: (m.sim.dareLog || []).slice(-60) };
  for (const k of ['smash', 'clear', 'drop', 'drive', 'net', 'lift']) d.bad[k] = bossLearnNum((+(L.bad || {})[k] || 0) - (+(base.bad || {})[k] || 0), 0, 6);
  for (const k of ['smash', 'clear', 'drop', 'drive', 'net', 'lift', 'serve']) d.pos[k] = bossLearnNum((+(L.pos || {})[k] || 0) - (+(base.pos || {})[k] || 0), -0.8, 1.25);
  const oldT = base.T || {};
  for (const k in L.T || {}) { if (!/^[crysx]\|[0-2][0-2][01][0-2]\|(smash|clear|drop|drive|net|lift)$/.test(k) || !Array.isArray(L.T[k])) continue; const q = oldT[k] || [], v = L.T[k].map((x, i) => bossLearnNum((+x || 0) - (+q[i] || 0), 0, 40)); if (v.some(x => x > 0)) d.T[k] = v; }
  return d;
}
function bossLearnMerge(id, rep) {
  if (!rep || rep.id !== id || ![1, 2, 3].includes(rep.tier) || !Number.isFinite(rep.front)
      || !Array.isArray(rep.mem) || !rep.T || typeof rep.T !== 'object' || Array.isArray(rep.T)) return false;
  const G = bossLearnState(id); if (!G) return false;
  const n = Math.max((+G.n || 0) < 200 ? 0.02 : 0.05, 1 / ((+G.n || 0) + 1)), num = bossLearnNum;
  G.front = Math.round(((1 - n) * (+G.front || 0) + n * num(rep.front, -0.8, 1.25)) * 1000) / 1000;
  for (const k of ['smash', 'clear', 'drop', 'drive', 'net', 'lift']) G.bad[k] = Math.round(((1 - n) * (+(G.bad || {})[k] || 0) + n * num(rep.bad && rep.bad[k], 0, 6)) * 1000) / 1000;
  G.pos = G.pos || {}; for (const k of ['smash', 'clear', 'drop', 'drive', 'net', 'lift', 'serve']) G.pos[k] = Math.round(((1 - n) * (+G.pos[k] || 0) + n * num(rep.pos && rep.pos[k], -0.8, 1.25)) * 1000) / 1000;
  const T = G.T = bossLearnCleanT(G.T), len = bossLearnTLen; let seen = 0;
  if (rep.T && typeof rep.T === 'object') for (const k in rep.T) { if (++seen > BOSS_LEARN_MAX_T || !/^[crysx]\|[0-2][0-2][01][0-2]\|(smash|clear|drop|drive|net|lift)$/.test(k) || !Array.isArray(rep.T[k])) continue; const cell = T[k] || (T[k] = new Array(len[k[0]]).fill(0)); for (let i = 0; i < cell.length; i++) cell[i] = Math.min(300, Math.round((cell[i] * 0.98 + num(rep.T[k][i], 0, 40)) * 100) / 100); }
  const records = rep.mem.slice(-250).filter((r) =>
    Array.isArray(r) && (r.length === 13 || r.length === 15) && r.every((x) => Number.isFinite(x) && Math.abs(x) < 20)
    && r[6] >= 0 && r[6] <= 5 && r[9] > 0 && r[9] <= 1 && (r[10] === 0 || r[10] === 1));
  // Compaction updates weights in place. Each boss owns its copy of a new observation.
  G.mem = Sim.dareCompact(G.mem.filter(bossLearnValidRecord).concat(records.map((r) => r.slice())), BOSS_LEARN_MAX_MEM);
  if (Array.isArray(rep.log) && JSON.stringify(rep.log).length < 160000) G.log = (G.log || []).concat(rep.log.slice(-60).map((r) => ({ w: r && r.w, last: r && r.last, land: r && r.land, sc: r && r.sc, t: r && r.t, why: r && typeof r.why === 'string' ? r.why.slice(0, 60) : '', ev: r && Array.isArray(r.ev) ? r.ev.slice(0, 80) : [] }))).slice(-60);
  G.n = Math.min((+G.n || 0) + 1, 1000000); bossLearnTrim();
  if (!G.anchor && G.n >= 200) G.anchor = { front: G.front, bad: Object.assign({}, G.bad), pos: Object.assign({}, G.pos), T: JSON.parse(JSON.stringify(G.T)), mem: G.mem.map((r) => r.slice()) };
  bossLearnTrim(); bossLearnVersion++; return true;
}
let bossLearnVersion = 0, bossLearnWin = { t: 0, n: 0 };
function bossAddSlot(slots, opts) { for (const s of slots) { s.team = 0; if (s.ctrl === 'bot') s.diff = BOSS_PARTNER_DIFF[opts.boss.tier - 1]; } const seed = opts.boss.tier === 3 ? bossLearnSeed(opts.boss.id) : null; slots.push(Sim.bossSlot(opts.boss.id, opts.boss.tier, slots.length === 2, seed)); }
function bossInit(m, opts, players) { m.boss = { id: opts.boss.id, tier: opts.boss.tier, fight: players.length }; m.ctrlPts = players.map(() => 0); m.ownHits = players.map(() => 0); m.seenHits = players.map(() => 0); m.ptsSeen = 0; m.humanTeams = [players.some(Boolean), false]; const a = m.sim.athletes.find((x) => x.boss); m.bossLearn0 = a && a.learn ? { front: a.learn.front, bad: Object.assign({}, a.learn.bad || {}), pos: Object.assign({}, a.learn.pos || {}), T: Object.fromEntries(Object.entries(a.learn.T || {}).map(([k, v]) => [k, v.slice()])) } : null; }
function bossLearnAccept(m, rep) {
  if (!m || !m.ended || m.sim.state !== 'over' || !m.boss || !rep || m.bossLearnAccepted) return false;
  const now = Date.now(), total = Math.max(1, m.sim.pointsLog.length);
  const eligible = m.players.filter((c, i) => c && c.match === m.id && c.ws.readyState === 1
    && m.ownHits[i] >= 15 && m.ctrlPts[i] / total >= 0.7 && data.players[c.id]
    && now - (data.players[c.id].bossLearnAt || 0) >= 60000);
  if (!eligible.length) return false;
  if (now - bossLearnWin.t >= 1000) bossLearnWin = { t: now, n: 0 };
  if (bossLearnWin.n >= 8 || !bossLearnMerge(m.boss.id, rep)) return false;
  bossLearnWin.n++;
  for (const c of eligible) data.players[c.id].bossLearnAt = now;
  m.bossLearnAccepted = true;
  return true;
}
function bossLearnReport(c, msg) {
  // Retire a pending receipt from older clients. Only endMatch can submit lessons.
  if (typeof msg.id === 'string' && /^m[0-9]{1,16}$/.test(msg.id) && BOSS_LEARN_IDS.includes(msg.boss)
      && [1, 2, 3].includes(msg.tier)) send(c, { t: 'bossLearnAck', id: msg.id });
}
handlers.bossLearn = bossLearnReport;
// per seat: how many points a person (not the stand-in bot) was on it when the point ended
function bossTrack(m) { const n = m.sim.pointsLog.length; while (m.ptsSeen < n) { m.ptsSeen++; m.players.forEach((c, i) => { if (c) m.ctrlPts[i]++; }); } }
function bossGrant(m, i, a, c, p) {
  bossTrack(m);
  const total = m.sim.pointsLog.length;
  return Eco.grantBoss(p, { boss: m.boss.id, tier: m.boss.tier, win: a.team === m.sim.winner, slots: m.boss.fight, points: total, hits: a.stats.hits, present: c.match === m.id && c.ws.readyState === 1, ctrl: total ? m.ctrlPts[i] / total : 0 }, Date.now());
}
// the start message of a boss fight: the fight itself, every slot's team, and the boss's full descriptor on its slot
function bossStartMsg(m, msg) {
  if (!m.boss) return msg;
  msg.boss = { id: m.boss.id, tier: m.boss.tier, fight: m.boss.fight };
  msg.slots.forEach((s, i) => { const a = m.sim.athletes[i]; s.team = a.team; if (a.boss) s.boss = a.boss; });
  return msg;
}
function bossStart(c, r, venue) {
  const seated = r.slots.filter(Boolean), now = Date.now(), b = bossById(r.boss.id);
  if (!b) return;
  if (!seated.length) { send(c, { t: 'error', text: 'Cần ít nhất một người ngồi vào chỗ đấu.' }); return; }
  const locked = seated.find((s) => !Eco.bossUnlocked(data.players[s.id], b.id, r.boss.tier, now));
  if (locked) { send(c, { t: 'error', text: locked.name + ' chưa mở cấp ' + BOSS_TIER_NAME[r.boss.tier - 1] + ' của ' + b.name + ' (phải thắng cấp trước).' }); return; }
  const players = r.fight === 2 ? [r.slots[0] || null, r.slots[1] || null] : [r.slots[0] || null];
  startMatch(players, { mode: r.fight === 2 ? '2v2' : '1v1', points: 11, games: 1, venue, boss: { id: b.id, tier: r.boss.tier } }, r);
}
// { t: 'createBossRoom', boss, tier: 1..3, slots: 1|2, slot2: 'invite'|'bot', venue?, open? }
handlers.createBossRoom = (c, msg) => {
  if (c.match) return;
  const b = bossById(clean(msg.boss, 12)), tier = Sim.clamp(msg.tier | 0, 1, 3);
  if (!b) { send(c, { t: 'error', text: 'Không có boss này.' }); return; }
  if (!Eco.bossUnlocked(data.players[c.id], b.id, tier, Date.now())) { bossLocked(c, b, tier); return; }
  quickQueue = quickQueue.filter((q) => q !== c);
  leaveRoom(c);
  const fight = msg.slots === 2 ? 2 : 1, slot2 = fight === 2 ? (msg.slot2 === 'invite' ? 'invite' : 'bot') : null;
  const r = { code: code5(), host: c.id, mode: 'boss', boss: { id: b.id, tier }, fight, slot2, points: 11, games: 1, venue: venueOf(msg.venue, -1), open: !!msg.open, slots: new Array(slot2 === 'invite' ? 2 : 1).fill(null), bench: [], asks: new Map(), match: null };
  r.slots[0] = c; c.room = r.code;
  rooms.set(r.code, r);
  broadcastRoom(r);
};
// { t: 'bossSet', boss?, tier?, slots?: 1|2, slot2?: 'invite'|'bot', venue?, open? }  host only, in the lobby (roomSet on a boss room lands here too)
handlers.bossSet = (c, msg) => {
  const r = c.room && rooms.get(c.room);
  if (!r || r.mode !== 'boss' || r.host !== c.id || r.match) return;
  if (msg.boss !== undefined || msg.tier !== undefined) {
    const b = msg.boss !== undefined ? bossById(clean(msg.boss, 12)) : bossById(r.boss.id), tier = msg.tier !== undefined ? Sim.clamp(msg.tier | 0, 1, 3) : r.boss.tier;
    if (!b) { send(c, { t: 'error', text: 'Không có boss này.' }); return; }
    if (!Eco.bossUnlocked(data.players[c.id], b.id, tier, Date.now())) { bossLocked(c, b, tier); return; }
    r.boss = { id: b.id, tier };
  }
  if (msg.slots !== undefined) { r.fight = msg.slots === 2 ? 2 : 1; if (r.fight === 2 && !r.slot2) r.slot2 = 'bot'; if (r.fight === 1) r.slot2 = null; }
  if (msg.slot2 !== undefined && r.fight === 2) r.slot2 = msg.slot2 === 'invite' ? 'invite' : 'bot';
  if (msg.venue !== undefined) r.venue = venueOf(msg.venue, r.venue);
  if (msg.open !== undefined) r.open = !!msg.open;
  bossSeats(r);
  broadcastRoom(r);
};

// ------------------------------------------------------------------ chat word filter (apply-server.py, block soc-words.js)
// socMask(text) puts asterisks over bad words; the message itself still goes through. This constant is the only place to add or take out words.
//   exact   needs its marks: "lồn" is caught, "lớn", "lon", "các", "buổi", "đeo" are not. Written with a trick (l0n, l.o.n, l o n, c4c) it is caught without marks too
//   loose   the marks may be missing, in part or all of them ("vai lon", "địt me", and run together: "ditme"); wrong marks do not match ("đủ mà" is not "đụ má")
//           [phrase, words that must not follow, words that must not stand before] (without marks) where the bare spelling also means something harmless
//   short   abbreviations, whole word only
//   english whole words (so "class", "mishit", "cocktail" stay); starts = also with any ending
const SOC_BAD_WORDS = {
  exact: ['lồn', 'lôn', 'lìn', 'cặc', 'cẹc', 'kặc', 'cặk', 'buồi', 'địt', 'đjt', 'đụ', 'đéo', 'déo', 'đĩ', 'chịch', 'nứng', 'con điếm', 'làm điếm', 'bú cu', 'đụ má', 'đồ chó đẻ', 'thằng chó đẻ', 'óc chó|hat qua cay banh dau sua nhan vo'],
  loose: [['địt mẹ'], ['địt mẹ mày'], ['địt con mẹ'], ['địt con mẹ mày'], ['địt bố'], ['địt cụ'], ['địt nhau'], ['địt mày'], ['đụ mẹ'], ['đụ mẹ mày'], ['đụ má mày'], ['đéo mẹ'], ['con mẹ mày'],
    ['vãi lồn', '', 'bo hai doi'], ['mặt lồn', 'nuoc bia coca sua roi'], ['con cặc', 'ban anh chi em be loai chau co chu bac'], ['đầu buồi', 'sang trua chieu toi hoc tap hop dau nay hom choi le'],
    ['đồ óc chó'], ['thằng óc chó'], ['ngu óc chó'], ['bú cặc'], ['hiếp dâm'], ['đĩ mẹ mày']],
  short: ['đm', 'đmm', 'đcm', 'đcmm', 'đkm', 'đkmm', 'vl', 'vll', 'vcl', 'vkl', 'vlz', 'vloz', 'loz', 'vcc', 'clm', 'clmm', 'cmm', 'cmnr', 'cmn', 'clgt', 'djt', 'djtme', 'cak', 'stfu'],
  english: ['shit', 'shits', 'shitty', 'bullshit', 'bitch', 'bitches', 'asshole', 'assholes', 'dick', 'dicks', 'dickhead', 'cunt', 'cunts', 'pussy', 'pussies', 'cock', 'cocks', 'bastard', 'bastards', 'slut', 'sluts', 'whore', 'whores', 'nigger', 'niggers', 'nigga', 'niggas', 'faggot', 'faggots', 'fck', 'fcking', 'fuk', 'porn'],
  starts: ['fuck', 'motherfuck', 'phuck'],
};
const SOC_LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' }, SOC_LOOKS = { а: 'a', е: 'e', о: 'o', с: 'c', р: 'p', х: 'x', у: 'y', і: 'i', ı: 'i' };   // the second: Cyrillic letters that look the same
// a word as { b: base letters, m: its marks, sorted }; the stroke of "đ" counts as a mark ('-')
function socLetters(s) {
  let b = '', m = ''; for (const ch of s.normalize('NFKD').toLowerCase()) { if (ch === 'đ') { b += 'd'; m += '-'; } else if (/\p{M}/u.test(ch)) m += ch; else if (/[^\u200c\u200d\u00ad]/.test(ch)) b += SOC_LOOKS[ch] || ch; }
  return { b, m: [...m].sort().join('') };
}
const socSub = (a, b) => { let i = 0; for (const ch of b) if (a[i] === ch) i++; return i === a.length; };   // are the marks a part of b (both sorted)?
const socOnce = (s) => s.replace(/(.)\1+/g, '$1');
const SOC_BAD = (() => {
  const words = new Map(), phrases = new Map(), glued = new Set(), stems = new Map(), short = new Set(SOC_BAD_WORDS.short.map((w) => socLetters(w).b)), eng = new Set(SOC_BAD_WORDS.english), once = new Set(SOC_BAD_WORDS.english.map(socOnce).filter((w) => w.length > 3));
  const phrase = (p, exact, next, prev) => { const w = p.split(' ').map(socLetters), k = w[0].b; if (!phrases.has(k)) phrases.set(k, []); phrases.get(k).push({ w, exact, next: new Set((next || '').split(' ')), prev: new Set((prev || '').split(' ')) }); };
  for (const e of SOC_BAD_WORDS.exact) { const [p, prev] = e.split('|'); if (p.includes(' ')) { phrase(p, true, '', prev); continue; } const l = socLetters(p); words.set(l.b, (words.get(l.b) || []).concat(l.m)); if (l.b.length > 2) stems.set(l.b, (stems.get(l.b) || []).concat(l.m)); }
  for (const [p, next, prev] of SOC_BAD_WORDS.loose) { phrase(p, false, next, prev); if (p.length > 5) glued.add(socLetters(p.replace(/ /g, '')).b); }
  for (const l of phrases.values()) l.sort((a, b) => b.w.length - a.w.length);
  return { words, phrases, glued, stems, short, eng, once };
})();
// is one word bad? trick = it was written with digits for letters or with something between the letters
function socBadWord(l, trick) {
  for (const b of new Set([l.b, l.b.replace(/(.)\1{2,}/g, '$1'), l.b.replace(/(.)\1{2,}/g, '$1$1')])) {
    if ((SOC_BAD.words.get(b) || []).includes(l.m)) return true;
    if (trick && (SOC_BAD.stems.get(b) || []).some((m) => socSub(l.m, m))) return true;
    if (SOC_BAD.glued.has(b)) return true;
    if (l.m && !/^-+$/.test(l.m)) continue;   // the rest is written without tone marks
    if (SOC_BAD.short.has(b) || SOC_BAD.eng.has(b) || SOC_BAD_WORDS.starts.some((w) => b.startsWith(w) || socOnce(b).startsWith(w))) return true;
  }
  return !l.m && SOC_BAD.once.has(socOnce(l.b));
}
function socMask(text) {
  text = String(text).normalize('NFC'); const T = [], hide = [];
  for (const x of text.matchAll(/[\p{L}\p{M}\p{N}@$!\u200c\u200d\u00ad]+/gu)) {
    const raw = x[0].replace(/!+$/, ''), lead = raw.length - raw.replace(/^!+/, '').length, s = raw.slice(lead); if (!s) continue;
    const l = socLetters(s), t = { at: x.index + lead, end: x.index + raw.length, l, one: [...l.b].length === 1 && /\p{L}/u.test(l.b) }; T.push(t);
    let bad = socBadWord(l, false);
    // digits for letters: at least three signs, not starting with a digit, at most a third of them digits ("10n", "5h17", "D17", "1v1" are what they say)
    if (!bad && l.b.length > 2 && !/^\d/.test(l.b)) { const n = (l.b.match(/[013457@$!]/g) || []).length, d = (l.b.match(/\d/g) || []).length; if (n && d * 3 <= l.b.length && n < l.b.length) for (const one of ['i', 'l']) { const b = l.b.replace(/[013457@$!]/g, (c) => (c === '1' || c === '!' ? one : SOC_LEET[c])), y = { b, m: l.m }; if (!SOC_BAD.short.has(b) && socBadWord(y, true)) bad = true; } }
    if (bad) hide.push([t.at, t.end]);
  }
  const gap = (i) => text.slice(T[i].end, T[i + 1].at), sum = (a, z) => { const p = T.slice(a, z).map((t) => t.l); return { b: p.map((l) => l.b).join(''), m: [...p.map((l) => l.m).join('')].sort().join('') }; };
  // pieces of one word: "l.ồ.n", "fu-ck" (signs, no space), and single letters with spaces between them: "l ồ n", "d m"
  for (const [join, single] of [[/^[._\-*~|/']{1,2}$/, false], [/^[\s._\-*~|/']{1,3}$/, true]]) for (let i = 0; i < T.length; i++) {
    let z = i + 1; if (single && !T[i].one) continue; while (z < T.length && join.test(gap(z - 1)) && (!single || T[z].one)) z++;
    if (z - i > 1 && socBadWord(sum(i, z), true)) hide.push([T[i].at, T[z - 1].end]); i = z - 1;
  }
  for (let i = 0; i < T.length; i++) for (const p of SOC_BAD.phrases.get(T[i].l.b) || []) {
    const n = p.w.length; if (i + n > T.length || !p.w.every((w, k) => { const l = T[i + k].l; return l.b === w.b && (p.exact ? l.m === w.m : socSub(l.m, w.m)) && (!k || /^[\s._\-*~]{1,3}$/.test(gap(i + k - 1))); })) continue;
    if ((T[i + n] && p.next.has(T[i + n].l.b)) || (i && p.prev.has(T[i - 1].l.b))) continue;
    hide.push([T[i].at, T[i + n - 1].end]); break;
  }
  if (!hide.length) return text;
  const out = text.split(''); for (const [a, z] of hide) for (let i = a; i < z; i++) if (!/\s/.test(out[i])) out[i] = '*';
  return out.join('');
}
{ const chat = handlers.chat;   // the chat of rooms and matches goes through the same filter
  handlers.chat = (c, msg) => chat(c, Object.assign({}, msg, { text: socMask(clean(msg.text, 140)) })); }

// ------------------------------------------------------------------ friends, chat, invitations, notices (apply-server.py, block soc-server.js)
// One message type each way: client { t: 'soc', a: action, ... }, server { t: 'soc', k: kind, ... }. A connection takes part once it has sent
// a: 'on' (older clients never hear of any of this). Stored in data.social, so it goes through the same save as everything else:
//   p[id]   = { c: friend code, f: friends { id: since }, in / out: requests { id: at }, b: blocked { id: at }, no: { id: at } requests this
//               player declined (the same person may ask again after a day), met: [ids] last opponents, n: [notices], ns: last notice read, seen: last time online }
//   chat[a|b] (ids sorted) = { m: [[seq, who (0 = the first id), at, text]], n: last seq, r: [read by first, read by second] }
// Friendship is always stored on both sides. Room invitations live in memory only. Nobody but a friend learns whether a player is online.
const SOC = { friends: 100, reqs: 50, blocks: 100, notes: 30, met: 12, chat: 60, chatAll: 15000, text: 300, inviteMs: 60000, againMs: 86400000, inviteAgainMs: 15000 };
const socPlain = (o) => !!o && typeof o === 'object' && !Array.isArray(o), socHas = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function socRoot() {
  if (!socPlain(data.social)) data.social = { p: {}, chat: {} };
  const s = data.social; if (!socPlain(s.p)) s.p = {}; if (!socPlain(s.chat)) s.chat = {};
  return s;
}
const socId = (v) => (typeof v === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(v) && socHas(data.players, v) ? v : null);
let socCodes = null, socCodesOf = null;   // friend code -> id; rebuilt when the state object is replaced (database load)
function socCodeMap() {
  const s = socRoot(); if (socCodes && socCodesOf === s) return socCodes;
  socCodes = new Map(); socCodesOf = s; for (const id in s.p) if (s.p[id] && s.p[id].c) socCodes.set(s.p[id].c, id);
  return socCodes;
}
const SOC_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function socRec(id) {
  const s = socRoot(); let r = socHas(s.p, id) ? s.p[id] : null; if (!socPlain(r)) r = s.p[id] = {};
  for (const k of ['f', 'in', 'out', 'b', 'no']) if (!socPlain(r[k])) r[k] = {};
  for (const k of ['met', 'n']) if (!Array.isArray(r[k])) r[k] = [];
  if (!r.c) { const map = socCodeMap(); do r.c = Array.from({ length: 6 }, () => SOC_ABC[crypto.randomInt(SOC_ABC.length)]).join(''); while (map.has(r.c)); map.set(r.c, id); save(); }
  return r;
}
const socFriends = (a, b) => socHas(socRec(a).f, b) && socHas(socRec(b).f, a);
const socBlocked = (a, b) => socHas(socRec(a).b, b) || socHas(socRec(b).b, a);
// ---- who is where
const socLiveMatch = (c) => { const m = c.match && matches.get(c.match); return m && !m.ended ? m : null; };
const socRank = { online: 1, room: 2, watch: 3, match: 4 };
function socWhere(c) {
  if (socLiveMatch(c)) return { st: 'match' };
  if (c.spectating) return { st: 'watch' };
  const r = c.room && rooms.get(c.room);
  return r ? { st: 'room', mode: r.mode, code: r.open && !r.match ? r.code : undefined } : { st: 'online' };
}
function socPresence() {   // id -> { st, mode?, code? } of everybody connected; two tabs of one account count once, the busier one
  const map = new Map();
  for (const c of clients) if (c.id && c.ws.readyState === 1) { const w = socWhere(c), o = map.get(c.id); if (!o || socRank[w.st] > socRank[o.st]) map.set(c.id, w); }
  return map;
}
const socConns = (id) => [...clients].filter((c) => c.id === id && c.soc && c.ws.readyState === 1);
const socSend = (id, msg) => { for (const c of socConns(id)) send(c, Object.assign({ t: 'soc' }, msg)); };
// what anybody may see of a player; friends also get the presence
function socPerson(id) {
  const p = data.players[id], e = p.eco || {}, o = { id, name: p.name || 'Khách', char: validChar(e.char), lv: Eco.levelOf(e.xp), rk: Eco.rankPeek(p, Date.now()).map((x) => { const y = rankPub(x); return { n: x.n, elo: y.elo, pl: y.pl, b: y.b, lb: y.lb }; }) };
  if (typeof Eco.tourTitle === 'function' && socPlain(e.tour)) o.title = Eco.tourTitle(typeof Eco.tourSeasonPts === 'function' ? Eco.tourSeasonPts(e.tour, Date.now()) : +e.tour.pts || 0);   // when the tournaments are part of the build
  return o;
}
const socFriend = (id, pres) => Object.assign(socPerson(id), pres.get(id) || { st: 'offline', seen: socRec(id).seen || 0 });
const socKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
function socThread(a, b, make) {
  const all = socRoot().chat, k = socKey(a, b); let t = socHas(all, k) ? all[k] : null;
  if (!t && make) t = all[k] = { m: [], n: 0, r: [0, 0] };
  return t;
}
function socUnread(id, other) { const t = socThread(id, other); if (!t) return 0; const me = id < other ? 0 : 1; return t.m.reduce((n, m) => n + (m[1] !== me && m[0] > t.r[me] ? 1 : 0), 0); }
function socView(id) {
  const r = socRec(id), pres = socPresence(), known = (o) => Object.keys(o).filter((x) => socHas(data.players, x));
  return {
    k: 'state', code: r.c, max: { friends: SOC.friends, text: SOC.text },
    friends: known(r.f).map((x) => { const t = socThread(id, x), l = t && t.m[t.m.length - 1]; return Object.assign(socFriend(x, pres), { un: socUnread(id, x), last: l ? l[3].slice(0, 60) : '', lastAt: l ? l[2] : 0 }); }),
    in: known(r.in).map((x) => Object.assign(socPerson(x), { at: r.in[x] })), out: known(r.out).map((x) => Object.assign(socPerson(x), { at: r.out[x] })),
    blocked: known(r.b).map(socPerson), met: r.met.filter((x) => socHas(data.players, x) && !socHas(r.f, x) && !socHas(r.b, x)).map(socPerson),
    notes: r.n.slice().reverse().map((n) => (n.id && socHas(data.players, n.id) ? Object.assign({}, n, { who: socPerson(n.id) }) : n)), seen: r.ns || 0,
  };
}
const socPush = (...ids) => { for (const id of ids) if (socConns(id).length) socSend(id, socView(id)); };
// a notice that stays until it is pushed out by newer ones. Other parts of the server can use it too: socNote(id, { k: 'sys', title, text, icon })
function socNote(id, note) {
  const r = socRec(id), i = (r.n.length ? r.n[r.n.length - 1].i : r.ns || 0) + 1;
  r.n.push(Object.assign({}, note, { i, at: Date.now() })); r.n = r.n.slice(-SOC.notes); save(); socPush(id);
}
// ---- limits: a bucket of `size` that refills by `rate` a second, per account
const socBuckets = new Map();
function socAllow(id, name, size, rate) {
  const k = id + ' ' + name, now = Date.now(), b = socBuckets.get(k) || { v: size, at: now };
  b.v = Math.min(size, b.v + (now - b.at) / 1000 * rate); b.at = now; b.full = now + size / rate * 1000; socBuckets.set(k, b);
  if (b.v < 1) return false; b.v--; return true;
}
const socErr = (c, text, more) => send(c, Object.assign({ t: 'soc', k: 'err', text }, more));
const socFold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
// chat text: control characters and the invisible ones that turn text round are dropped; < and > stay, the client escapes what it shows
const socText = (s) => Array.from(String(s).slice(0, 2000).replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '').replace(/\n{3,}/g, '\n\n').trim()).slice(0, SOC.text).join('');
const socCap = (o, n) => { const k = Object.keys(o); if (k.length > n) k.sort((a, b) => o[a] - o[b]).slice(0, k.length - n).forEach((x) => delete o[x]); };
function socMakeFriends(a, b) {
  const x = socRec(a), y = socRec(b), now = Date.now();
  for (const [r, id] of [[x, b], [y, a]]) { delete r.in[id]; delete r.out[id]; delete r.no[id]; r.f[id] = now; }
}
function socUnlink(a, b) { for (const [p, q] of [[a, b], [b, a]]) { const r = socRec(p); delete r.f[q]; delete r.in[q]; delete r.out[q]; } }
const socFull = (id) => Object.keys(socRec(id).f).length >= SOC.friends;
// the store must not grow without end: past the total, the conversations nobody wrote in for the longest time lose their older half
let socSaid = 0;
function socTrim() {
  const all = socRoot().chat, list = Object.entries(all); let n = list.reduce((s, [, t]) => s + t.m.length, 0); if (n <= SOC.chatAll) return;
  list.sort((a, b) => (a[1].m.length ? a[1].m[a[1].m.length - 1][2] : 0) - (b[1].m.length ? b[1].m[b[1].m.length - 1][2] : 0));
  for (const [k, t] of list) { if (n <= SOC.chatAll * 0.9) break; const cut = Math.ceil(t.m.length / 2); t.m.splice(0, cut); n -= cut; if (!t.m.length) delete all[k]; }
}
// ---- room invitations
const socInvites = new Map(), socNoAt = new Map(); let socInvSeq = 1;
const socRoomFull = (r) => (r.match || r.slots.indexOf(null) < 0) && (r.bench.length >= BENCH_MAX || r.mode === 'rank');
const socInvView = (v, r) => ({ k: 'inv', id: v.id, from: Object.assign(socPerson(v.from), { st: 'room' }), left: v.exp - Date.now(), room: { mode: r.mode, points: r.points, games: r.games || 1, venue: r.venue, boss: r.mode === 'boss' ? bossRoomInfo(r).name : undefined, tier: r.boss ? r.boss.tier : undefined, watch: !!r.match || r.slots.indexOf(null) < 0 } });
function socDropInvite(v, why) {
  socInvites.delete(v.id); socSend(v.to, { k: 'invGone', id: v.id, why }); socSend(v.from, { k: 'invDone', to: v.to, why });
  if (why === 'late' || why === 'gone') socNote(v.to, { k: 'miss', id: v.from });
}
function socSeason(id) {
  rankNotes(id);
  const p = data.players[id], T = p && p.eco && p.eco.tour, s = socPlain(T) && Array.isArray(T.past) ? T.past[0] : null;
  if (!s || !s.reward || T.told === s.id) return;
  T.told = s.id;
  const w = s.reward, chest = Eco.CHESTS.find((c) => c.id === w.chest), l = [w.gold ? w.gold.toLocaleString('vi-VN') + ' vàng' : '', w.gems ? w.gems + ' kim cương' : '', chest ? '1 ' + chest.name : ''].filter(Boolean);
  socNote(id, { k: 'sys', icon: 'cup', title: 'Thưởng ' + s.name + ': ' + s.title, text: 'Đã vào túi: ' + l.join(', ') });
}
const socActs = {
  on(c) { socSeason(c.id); c.soc = true; const r = socRec(c.id); r.seen = Date.now(); save(); send(c, Object.assign({ t: 'soc' }, socView(c.id)));
    for (const v of socInvites.values()) { const room = v.to === c.id && rooms.get(v.code); if (room) send(c, Object.assign({ t: 'soc' }, socInvView(v, room))); } },
  find(c, msg) {
    if (!socAllow(c.id, 'find', 6, 1)) return socErr(c, 'Tìm hơi nhanh, chờ một chút nhé.');
    const raw = clean(msg.q, 24), q = socFold(raw), me = socRec(c.id), code = raw.replace(/^#/, '').toUpperCase(), out = [];
    const add = (id) => { if (id && id !== c.id && socHas(data.players, id) && !socBlocked(c.id, id) && !out.includes(id)) out.push(id); };
    if (/^[A-Z0-9]{6}$/.test(code)) add(socCodeMap().get(code));
    if (q.length >= 2) {
      const hits = []; for (const id in data.players) { const n = socFold(data.players[id].name || ''), at = n.indexOf(q); if (at >= 0) hits.push([n === q ? 0 : at === 0 ? 1 : 2, -(socHas(socRoot().p, id) && socRoot().p[id].seen || 0), id]); }
      hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]); for (const h of hits) { if (out.length >= 12) break; add(h[2]); }
    }
    send(c, { t: 'soc', k: 'found', q: socMask(raw), list: out.map((id) => Object.assign(socPerson(id), { rel: socRel(me, id) })) });
  },
  add(c, msg) {
    const id = socId(msg.id), me = socRec(c.id); if (!id || id === c.id) return socErr(c, 'Không tìm thấy người chơi này.');
    if (socHas(me.f, id)) return socErr(c, 'Hai bạn đã là bạn bè rồi.');
    if (socHas(me.b, id)) return socErr(c, 'Bạn đang chặn người này. Bỏ chặn trước nhé.');
    const you = socRec(id);
    if (socHas(me.in, id)) return socActs.yes(c, msg);   // they asked first
    if (socHas(me.out, id)) return socErr(c, 'Đã gửi rồi, đang chờ đồng ý.');
    if (socFull(c.id)) return socErr(c, 'Danh sách bạn đã đủ ' + SOC.friends + ' người.');
    if (socHas(you.b, c.id) || Object.keys(you.in).length >= SOC.reqs || Object.keys(me.out).length >= SOC.reqs) return socErr(c, 'Chưa gửi được lời mời cho người này.');
    if (Date.now() - (you.no[c.id] || 0) < SOC.againMs) return socErr(c, 'Người này chưa muốn kết bạn. Ngày mai thử lại nhé.');
    if (!socAllow(c.id, 'add', 20, 1 / 60)) return socErr(c, 'Bạn gửi nhiều lời mời quá, chờ một lúc nhé.');
    me.out[id] = you.in[c.id] = Date.now(); save(); socPush(c.id, id); socSend(id, { k: 'req', who: socPerson(c.id) }); send(c, { t: 'soc', k: 'ok', text: 'Đã gửi lời mời kết bạn', sub: socPerson(id).name });
  },
  cancel(c, msg) { const id = socId(msg.id); if (!id || !socHas(socRec(c.id).out, id)) return; delete socRec(c.id).out[id]; delete socRec(id).in[c.id]; save(); socPush(c.id, id); },
  yes(c, msg) {
    const id = socId(msg.id), me = socRec(c.id); if (!id || !socHas(me.in, id)) return socErr(c, 'Lời mời này không còn nữa.');
    if (socFull(c.id)) return socErr(c, 'Danh sách bạn đã đủ ' + SOC.friends + ' người.');
    if (socFull(id)) return socErr(c, 'Danh sách bạn của người này đã đầy.');
    socMakeFriends(c.id, id); save(); socNote(id, { k: 'acc', id: c.id }); socPush(c.id); socSend(id, { k: 'ok', text: socPerson(c.id).name + ' đã đồng ý kết bạn', sub: '' });
  },
  no(c, msg) { const id = socId(msg.id), me = socRec(c.id); if (!id || !socHas(me.in, id)) return; delete me.in[id]; delete socRec(id).out[c.id]; me.no[id] = Date.now(); socCap(me.no, 60); save(); socPush(c.id, id); },
  remove(c, msg) { const id = socId(msg.id); if (!id || !socHas(socRec(c.id).f, id)) return; socUnlink(c.id, id); socCancelBetween(c.id, id); save(); socPush(c.id, id); },
  block(c, msg) {
    const id = socId(msg.id), me = socRec(c.id); if (!id || id === c.id || socHas(me.b, id)) return;
    if (Object.keys(me.b).length >= SOC.blocks) return socErr(c, 'Danh sách chặn đã đầy.');
    socUnlink(c.id, id); me.b[id] = Date.now(); socCancelBetween(c.id, id); save(); socPush(c.id, id);
  },
  unblock(c, msg) { const id = socId(msg.id), me = socRec(c.id); if (!id || !socHas(me.b, id)) return; delete me.b[id]; save(); socPush(c.id); },
  card(c, msg) {
    const id = socId(msg.id); if (!id) return socErr(c, 'Không tìm thấy người chơi này.');
    const p = data.players[id], e = Eco.ensure(p, Date.now()), me = socRec(c.id), rel = id === c.id ? 'me' : socRel(me, id), o = socPerson(id), wins = Eco.bossState(e, Date.now()).wins;
    Object.assign(o, { rel, code: socRec(id).c, power: Sim.powerOf(o.char, Eco.equipped(p, Date.now(), o.char)), played: p.played || 0, wins: p.wins || 0, boss: Sim.BOSSES.reduce((n, b) => n + Math.min(3, wins[b.id] || 0), 0), bossOf: Sim.BOSSES.length * 3 });
    const T = socPlain(e.tour) ? e.tour : {}, won = socPlain(T.cups) ? T.cups : {};
    o.cupList = Eco.TOURS.map((t) => ({ k: t.id, name: t.name, n: won[t.id] | 0 })).filter((x) => x.n > 0); o.cups = o.cupList.reduce((n, x) => n + x.n, 0);
    o.pts = Eco.tourSeasonPts(T, Date.now()); if (!o.title) o.title = Eco.tourTitle(0);
    if (rel === 'friend') Object.assign(o, socPresence().get(id) || { st: 'offline', seen: socRec(id).seen || 0 });
    send(c, { t: 'soc', k: 'card', who: o });
  },
  // the people of the match just played (for "add friend" after it); they are remembered as the last opponents
  people(c) {
    const m = c.match && matches.get(c.match); if (!m || m.players.indexOf(c) < 0) return;
    const ids = [...new Set(m.players.map((o, i) => (o ? o.id : m.left[i] && m.left[i].id)))].filter((x) => x && x !== c.id && socId(x)), me = socRec(c.id);
    if (ids.length) { me.met = ids.concat(me.met.filter((x) => !ids.includes(x))).slice(0, SOC.met); save(); socPush(c.id); }
    send(c, { t: 'soc', k: 'people', list: ids.filter((x) => !socBlocked(c.id, x)).map((id) => Object.assign(socPerson(id), { rel: socRel(me, id) })) });
  },
  // ---- chat
  open(c, msg) {
    const id = socId(msg.id); if (!id || !socFriends(c.id, id)) return socErr(c, 'Chỉ nhắn được cho bạn bè.', { chat: msg.id });
    const t = socThread(c.id, id), me = c.id < id ? 0 : 1;
    send(c, { t: 'soc', k: 'chat', id, list: t ? t.m.map((m) => ({ n: m[0], me: m[1] === me, at: m[2], text: m[3] })) : [] }); socActs.read(c, msg);
  },
  read(c, msg) { const id = socId(msg.id), t = id && socThread(c.id, id); if (!t) return; const me = c.id < id ? 0 : 1; if (t.r[me] >= t.n) return; t.r[me] = t.n; save(); socSend(c.id, { k: 'read', id }); },
  say(c, msg) {
    const id = socId(msg.to), ref = typeof msg.ref === 'string' ? msg.ref.slice(0, 20) : undefined, no = (text) => socErr(c, text, { ref, chat: id });
    if (!id || !socFriends(c.id, id) || socBlocked(c.id, id)) return no('Chỉ nhắn được cho bạn bè.');
    const text = typeof msg.text === 'string' ? socMask(socText(msg.text)) : ''; if (!text) return;
    if (!socAllow(c.id, 'say', 8, 0.8)) return no('Bạn nhắn hơi nhanh, chờ một chút nhé.');
    const t = socThread(c.id, id, true), me = c.id < id ? 0 : 1, at = Date.now(), n = ++t.n;
    t.m.push([n, me, at, text]); if (t.m.length > SOC.chat) t.m.splice(0, t.m.length - SOC.chat);
    if (++socSaid % 200 === 0) socTrim(); save();
    socSend(c.id, { k: 'msg', id, m: { n, me: true, at, text, ref } }); socSend(id, { k: 'msg', id: c.id, m: { n, me: false, at, text } });
  },
  seen(c) { const r = socRec(c.id), i = r.n.length ? r.n[r.n.length - 1].i : 0; if ((r.ns || 0) >= i) return; r.ns = i; save(); socSend(c.id, { k: 'seen', i }); },
  // ---- "come and play": into the room the sender is in
  invite(c, msg) {
    const id = socId(msg.id), r = c.room && rooms.get(c.room), no = (text) => socErr(c, text, { inv: msg.id }); if (!id || !socFriends(c.id, id)) return no('Chỉ mời được bạn bè.');
    if (!r) return no('Bạn chưa ở trong phòng nào.');
    { const why = !members(r).some((x) => x.id === id) && rankRoomBlock(r, id, socPerson(id).name); if (why) return no(why); }
    const who = socPerson(id).name, w = socPresence().get(id), now = Date.now();
    if (!w || !socConns(id).length) return no(who + ' đang ngoại tuyến.');
    if (w.st === 'match' || w.st === 'watch') return no(who + (w.st === 'match' ? ' đang đấu, chờ xong trận nhé.' : ' đang xem một trận.'));
    if (members(r).some((x) => x.id === id)) return no(who + ' đang ở trong phòng này rồi.');
    if (socRoomFull(r)) return no('Phòng đã đủ người.');
    for (const v of socInvites.values()) if (v.from === c.id && v.to === id) { if (v.code === r.code) return no('Đã mời rồi, đang chờ trả lời.'); socDropInvite(v, 'new'); }
    if (now - (socNoAt.get(c.id + ' ' + id) || 0) < SOC.inviteAgainMs) return no(who + ' vừa để sau. Chờ một chút rồi mời lại nhé.');
    if (!socAllow(c.id, 'invite', 12, 0.2)) return no('Bạn mời hơi nhanh, chờ một chút nhé.');
    const v = { id: 'i' + socInvSeq++, from: c.id, to: id, code: r.code, exp: now + SOC.inviteMs }; socInvites.set(v.id, v);
    socSend(id, socInvView(v, r)); socSend(c.id, { k: 'invSent', to: id, left: SOC.inviteMs });
  },
  invYes(c, msg) {
    const v = typeof msg.id === 'string' ? socInvites.get(msg.id) : null, gone = (text) => { socErr(c, text); send(c, { t: 'soc', k: 'invGone', id: String(msg.id).slice(0, 20), why: 'late' }); };
    if (!v || v.to !== c.id || v.exp < Date.now()) return gone('Lời mời này đã hết hạn.');
    if (socLiveMatch(c)) return socErr(c, 'Bạn đang trong trận, đánh xong đã nhé.');
    const r = rooms.get(v.code);
    if (!r || !members(r).some((x) => x.id === v.from)) { socDropInvite(v, 'left'); return socErr(c, 'Phòng này không còn nữa.'); }
    if (socRoomFull(r)) { socDropInvite(v, 'full'); return socErr(c, 'Phòng đã đủ người.'); }
    if (c.match) handlers.exitMatch(c);   // still on the result screen of a finished match
    if (c.spectating) handlers.unspectate(c);
    handlers.joinRoom(c, { code: v.code });
    if (c.room === v.code) socDropInvite(v, 'yes');
  },
  invNo(c, msg) { const v = typeof msg.id === 'string' ? socInvites.get(msg.id) : null; if (!v || v.to !== c.id) return; socNoAt.set(v.from + ' ' + v.to, Date.now()); socDropInvite(v, 'no'); },
};
const socRel = (me, id) => (socHas(me.f, id) ? 'friend' : socHas(me.in, id) ? 'in' : socHas(me.out, id) ? 'out' : socHas(me.b, id) ? 'blocked' : 'none');
function socCancelBetween(a, b) { for (const v of [...socInvites.values()]) if ((v.from === a && v.to === b) || (v.from === b && v.to === a)) socDropInvite(v, 'left'); }
handlers.soc = (c, msg) => {
  if (typeof msg.a !== 'string' || !socHas(socActs, msg.a) || !socHas(data.players, c.id) || (!c.soc && msg.a !== 'on')) return;
  if (!socAllow(c.id, 'any', 40, 8)) return socErr(c, 'Chậm lại một chút nhé.', { ref: typeof msg.ref === 'string' ? msg.ref.slice(0, 20) : undefined });
  socActs[msg.a](c, msg);
};
// once a second: tell friends what changed (online, room, match, name, character), end invitations that ran out or whose room is gone
let socLast = new Map();
setInterval(() => {
  const now = Date.now(), pres = socPresence(), next = new Map(), changed = [];
  for (const [id, w] of pres) { if (!socHas(data.players, id)) continue; socSeason(id); const p = socPerson(id), sig = [w.st, w.mode, w.code, p.name, p.char, p.lv, p.rk.map((x) => [x.elo, x.pl, x.b]).join()].join('|'); next.set(id, sig); if (socLast.get(id) !== sig) changed.push(id); }
  for (const id of socLast.keys()) if (!next.has(id) && socHas(data.players, id)) { changed.push(id); if (socHas(socRoot().p, id)) { socRec(id).seen = now; save(); } }
  socLast = next;
  for (const id of changed) { if (!socHas(socRoot().p, id)) continue; let msg = null; for (const f in socRec(id).f) if (pres.has(f) && socFriends(id, f)) socSend(f, msg || (msg = { k: 'pres', who: socFriend(id, pres) })); }
  for (const v of [...socInvites.values()]) { const r = rooms.get(v.code); if (now >= v.exp) socDropInvite(v, 'late'); else if (!r || !members(r).some((x) => x.id === v.from)) socDropInvite(v, 'gone'); }
  if (socBuckets.size > 500) for (const [k, b] of socBuckets) if (now > b.full) socBuckets.delete(k);
  if (socNoAt.size > 500) for (const [k, at] of socNoAt) if (now - at > SOC.inviteAgainMs) socNoAt.delete(k);
}, 1000).unref();

// ------------------------------------------------------------------ ranked + 3v3 (apply-server.py, block rank-server.js)
// Three Elo ladders: s (1v1), d (2v2, alone or with an invited friend), t (3v3 loại dần: two players, three characters each). Rules: rank.js,
// records and season change: economy.js (rankState). client -> server { t: 'rank', a: ... }, server -> client { t: 'rank', k: ... }.
//   a: info | find { q } | stop | bot | party | pick { chars } | board { q, friends } | seen
//   k: info | wait { q, wait, step, bot, size } | idle { text? } | vs { q, ms, you, sides, win, lose, note } | pick { ms, foe, own } | lock | board
// c.rk = what a connection is doing: a queue unit { cs, q, ... } or a stage F (both sides found; picking or on the versus card).
// Tests only, never set on a public server: PAW_RANK_TIME = how many times faster the waiting clock runs, PAW_SERIES_PICK_MS / PAW_SERIES_AWAY_MS,
// PAW_RANK_SPEED = how many times faster ranked matches run; it also opens { a: 'test', lv }: a bot of that level plays the tester's seat.
const Rank = require('./rank.js');
const RK_FAST = +process.env.PAW_RANK_TIME || 1, RK_VS_MS = 4500, SERIES_PICK_MS = +process.env.PAW_SERIES_PICK_MS || 30000, SERIES_AWAY_MS = +process.env.PAW_SERIES_AWAY_MS || 90000, RK_SPEED = +process.env.PAW_RANK_SPEED || 0;
const RK_NAME = { s: 'Đơn', d: 'Đôi', t: '3v3' }, RK_MODE = { s: '1v1', d: '2v2', t: '3v3' };
let rankQueue = [];
const rankDay = (now) => Math.floor((now + 7 * 3600000) / 86400000);
const rankK = (id) => { const now = Date.now(); return Eco.rankState(Eco.ensure(data.players[id], now), now); };
const rankR = (id, q) => rankK(id).q[q];
const rankBand = (r) => Rank.RANK.bands[Rank.bandNo(r)][1], rankBandName = (b) => Rank.RANK.bands[b][1];
// what players may see of a ladder: while the five placement matches run the Elo stays on the server, only how far they are, the band last season ended in (lb, null for a new account) and the band that counts for a team (b)
const rankPub = (p) => (Rank.placing(p) ? { pl: p.n, lb: p.lb === undefined ? null : p.lb, b: Rank.bandOf(p), last: p.last, str: p.str } : { elo: p.r, lb: p.lb === undefined ? null : p.lb, b: Rank.bandNo(p.r), last: p.last, str: p.str });
const rankFloor = (lb) => (lb === null || lb === undefined ? null : Rank.bandNo(Rank.RANK.place.floor[lb]));   // the lowest band the placement can end in
const rankOwn = (c) => Sim.CHARS.map((x) => x.id).filter((id) => Eco.canUse(data.players[c.id], id, Date.now()));
const rankGear = (c, char) => Eco.equipped(data.players[c.id], Date.now(), char);
function rankPower(c, q) {   // 3v3: the mean of the three strongest characters, the line-up is not known yet
  if (q !== 't') return Sim.powerOf(c.char, rankGear(c, c.char));
  const l = rankOwn(c).map((id) => Sim.powerOf(id, rankGear(c, id))).sort((a, b) => b - a).slice(0, 3); return l.reduce((a, b) => a + b, 0) / Math.max(1, l.length);
}
const rankSay = (c, k, o) => send(c, Object.assign({ t: 'rank', k }, o));
const rankSecs = (u) => (Date.now() - u.t0) / 1000 * RK_FAST;

// ---- the bots: strength by Elo and gear group, gear by the player's power
let rankKits = null;
function rankKit(power) {   // items (no boss gear) whose power on a bare character comes closest to `power`; gaps between two neighbours are at most 90
  if (!rankKits) {
    rankKits = []; const slots = Sim.GEAR_SLOTS.map((x) => x[0]), sets = Sim.GEAR_SETS.filter((x) => !x.boss && Sim.setSize(x.id) === 6);
    for (let rar = 0; rar < 4; rar++) for (const st of sets.filter((x) => Sim.GEAR.find((g) => g.set === x.id).rar === rar)) {
      const worn = Sim.GEAR.filter((g) => g.set === st.id), rest = slots.filter((s) => !worn.some((g) => g.slot === s)).map((s) => Sim.GEAR.find((g) => !g.boss && g.slot === s && g.rar === rar && !g.set) || Sim.GEAR.find((g) => !g.boss && g.slot === s && g.rar === rar)).filter(Boolean), all = worn.concat(rest);
      for (let lv = 0; lv <= Sim.GEAR_MAX_LV; lv++) for (let k = 0; k <= all.length; k++) { const ids = all.slice(0, k).map((g) => (lv ? g.id + '+' + lv : g.id)); rankKits.push({ p: Sim.powerOf('cat', ids), ids }); }
    }
  }
  let d = Infinity; for (const x of rankKits) d = Math.min(d, Math.abs(x.p - power));
  const l = rankKits.filter((x) => Math.abs(x.p - power) <= d + 1); return l[Math.floor(Math.random() * l.length)].ids;
}
const rankBotR = (q, g) => { const b = data.rankBots && data.rankBots[q]; return b && Array.isArray(b[g]) && b[g].length === Rank.BOT.lv.length ? b[g] : null; };
function rankBot(q, elo, power) { const g = Rank.botGroup(power), i = Rank.botStep(elo, rankBotR(q, g), g); return { q, g, i, power, lv: Rank.BOT.lv[i], elo: Rank.botElo(rankBotR(q, g), g, i) }; }
function rankBotDress(slot, B) { slot.ctrl = 'bot'; slot.diff = Math.floor(B.lv); slot.row = Number.isInteger(B.lv) ? undefined : Sim.botRow(B.lv); slot.gear = rankKit(B.power); return slot; }
// casual quick match without anybody else: a bot that fits the player. Elo of the 1v1 ladder once it means something, else a guess from the account level
function quickFit(c) {
  const p = data.players[c.id], r = Eco.rankPeek(p, Date.now())[0], elo = r.n >= Rank.RANK.place.n || Number.isInteger(r.lb) ? r.r : Sim.clamp(880 + 20 * Eco.levelOf(Eco.ensure(p, Date.now()).xp), 900, 1300);
  return rankBot('s', elo, Sim.powerOf(c.char, rankGear(c, c.char)));
}
const quickRefit = (m) => { const h = m.players.filter((c) => c && c.match === m.id); return !m.room && !m.boss && m.sim.opts.mode === '1v1' && h.length === 1 ? quickFit(h[0]) : undefined; };

// ---- waiting
function rankWhy(c, q) {   // may this connection look for a ranked match now?
  const K = rankK(c.id), left = (K.leave && K.leave.until || 0) - Date.now();
  if (left > 0) return 'Bạn vừa rời trận xếp hạng. Chờ ' + Math.ceil(left / 60000) + ' phút nữa nhé.';
  for (const m of matches.values()) if (!m.ended && ((m.players.some((x) => x && x !== c && x.id === c.id)) || (m.rank && m.left.some((l, i) => l && l.id === c.id && !m.players[i])))) return 'Tài khoản này còn một trận chưa xong.';
  if (rankQueue.some((u) => u.cs.some((x) => x !== c && x.id === c.id)) || [...clients].some((x) => x !== c && x.id === c.id && x.rk)) return 'Tài khoản này đang tìm trận ở nơi khác.';
  if (q === 't' && rankOwn(c).length < Sim.SERIES.size) return 'Cần ít nhất 3 nhân vật để đấu 3v3.';
  return null;
}
const rankPair = (a, b) => { const x = Rank.bandOf(rankR(a, 'd')), y = Rank.bandOf(rankR(b, 'd')), why = Rank.partyBlock(x, y); return !why ? null : why === 'high' ? 'Cao thủ và Thách đấu chỉ đi với nhau.' : 'Hai người lệch quá một bậc (' + rankBandName(x) + ', ' + rankBandName(y) + ').'; };   // while placing the band of last season counts
function rankEnter(cs, q, room, t0) {
  const u = { cs, q, room: room || null, size: cs.length, t0: t0 || Date.now(), at: 0, step: -1, offer: false };
  u.elo = cs.reduce((s, c) => s + rankR(c.id, q).r, 0) / cs.length; u.band = Rank.bandOf(rankR(cs[0].id, q)); u.pow = cs.reduce((s, c) => s + rankPower(c, q), 0) / cs.length;
  for (const c of cs) { c.rk = u; quickQueue = quickQueue.filter((x) => x !== c); if (c.spectating) handlers.unspectate(c); }
  rankQueue.push(u); if (room) { room.finding = true; broadcastRoom(room); }
  rankPump();
}
function rankLeaveQueue(u, text, but) {   // the whole unit stops looking
  rankQueue = rankQueue.filter((x) => x !== u); for (const c of u.cs) if (c.rk === u) { c.rk = null; if (c !== but) rankSay(c, 'idle', { text }); }
  if (u.room && rooms.get(u.room.code) === u.room) { u.room.finding = false; broadcastRoom(u.room); }
}
function rankOffer(u) {   // what a match with a bot would change, and how many still count today
  const day = rankDay(Date.now()), l = u.cs.map((c) => { const p = rankR(c.id, u.q), B = rankBot(u.q, u.elo, u.pow), theirs = B.elo, mine = u.q === 'd' && u.size === 1 ? (p.r + B.elo) / 2 : u.elo, o = { bots: true, day, k: rankSideK(u.cs, u.q) };
    const left = Math.max(0, Rank.RANK.bot.aDay - (p.bot.d === day ? p.bot.n : 0)); if (Rank.placing(p)) return { place: p.n + 1, left };
    return { band: rankBand(p.r), win: Rank.change(p, mine, theirs, Object.assign({ win: true }, o)), lose: Rank.change(p, mine, theirs, o), left }; }); return l;
}
const rankSideK = (cs, q) => (cs.some((c) => Rank.placing(rankR(c.id, q))) ? 0 : cs.reduce((s, c) => s + Rank.kOf(rankR(c.id, q)), 0) / cs.length);   // 0 = everybody his own K: the big one of a placement must not swing the partner
function rankWaitMsg(u) { const of = u.offer ? rankOffer(u) : null; u.cs.forEach((c, i) => rankSay(c, 'wait', { q: u.q, wait: Math.floor(rankSecs(u)), fast: RK_FAST === 1 ? undefined : RK_FAST, step: u.step, size: u.size, bot: of ? of[i] : null })); }
function rankPump() {
  for (const u of rankQueue.slice()) if (u.cs.some((c) => c.ws.readyState !== 1 || c.rk !== u || c.match)) rankLeaveQueue(u, 'Đã dừng tìm trận.');
  for (const q of Rank.RANK.ladders) {
    let S; const mine = () => rankQueue.filter((u) => u.q === q); for (const u of mine()) u.at = -rankSecs(u);
    while ((S = Rank.find(q, mine(), 0))) { const all = S[0].concat(S[1]); rankQueue = rankQueue.filter((u) => !all.includes(u)); rankFound(q, S); }
    for (const u of mine()) {
      const w = rankSecs(u), M = Rank.MM[q], step = w >= M.any ? 3 : M.mix !== undefined && w >= M.mix ? 2 : w >= M.step ? 1 : 0, offer = w >= M.bot;
      if (step !== u.step || (offer && !u.offer)) { u.step = step; u.offer = u.offer || offer; rankWaitMsg(u); }
    }
  }
}
setInterval(rankPump, Math.max(100, 1000 / RK_FAST)).unref();
// a connection turns to something else, or is gone
function rankOut(c) {
  const u = c.rk; if (!u) return;
  if (u.cs) { rankLeaveQueue(u, c.name + ' đã rời đi. Đã dừng tìm trận.', c); return; }
  if (u.stage === 'pick') rankDodge(u, c);   // on the versus card the match starts anyway; a bot stands in until the player is back
}
// ---- two sides found
function rankFound(q, S) {   // S: [units, units]; seats nobody fills go to bots
  const flip = Math.random() < 0.5 ? 1 : 0, per = q === 'd' ? 2 : 1, sides = [S[flip], S[1 - flip]];
  const teams = sides.map((us) => { const l = us.reduce((a, u) => a.concat(u.cs), []); while (l.length < per) l.push(null); return Math.random() < 0.5 ? l.reverse() : l; });
  const seats = teams[0].concat(teams[1]), humans = seats.filter(Boolean), elo = humans.reduce((s, c) => s + rankR(c.id, q).r, 0) / humans.length, pow = S[0].concat(S[1]).reduce((s, u) => s + u.pow * u.size, 0) / humans.length;
  const F = { q, per, seats, ids: seats.map((c) => (c ? c.id : null)), stage: '', timer: null, units: S[0].concat(S[1]), bot: humans.length < seats.length ? rankBot(q, elo, pow) : null, picks: [null, null] };
  const pre = sides.map((us) => us.length === 1 && us[0].size === 2);
  const r = seats.map((c) => (c ? rankR(c.id, q).r : F.bot.elo)), avg = (t) => r.slice(t * per, t * per + per).reduce((a, b) => a + b, 0) / per;
  F.elo = [0, 1].map((t) => avg(t) + (q === 'd' && !F.bot && pre[t] && !pre[1 - t] ? Rank.RANK.party.premade : 0));
  F.pl = seats.map((c) => !!c && Rank.placing(rankR(c.id, q)));   // whose Elo is still a secret
  F.k = [0, 1].map((t) => { const cs = seats.slice(t * per, t * per + per).filter(Boolean); return cs.length ? rankSideK(cs, q) : Rank.RANK.k; });
  for (const u of F.units) for (const c of u.cs) { c.rk = F; if (u.room) u.room.finding = false; if (c.room && rooms.get(c.room) !== u.room) { const keep = c.rk; c.rk = null; leaveRoom(c); c.rk = keep; } }
  const pool = ['Bánh Bao', 'Su Su', 'Kẹo Dẻo', 'Bi Bo', 'Mít', 'Xoài', 'Đậu Phộng', 'Cốm', 'Bơ', 'Tí Nị', 'Chè', 'Hạt Tiêu', 'Bông Gòn', 'Na Na'].sort(() => Math.random() - 0.5);
  F.slots = seats.map((c, i) => (c ? null : rankBotDress({ name: pool[i] + ' (bot)', char: Sim.CHARS[Math.floor(Math.random() * Sim.CHARS.length)].id, hand: Math.random() < 0.18 ? 'L' : 'R' }, F.bot)));
  if (q === 't') rankPickStage(F); else rankVersus(F);
}
const rankCard = (F, i) => { const c = F.seats[i]; if (!c) return Object.assign({ name: F.slots[i].name, char: F.slots[i].char, bot: true }, F.seats.some((x) => x && Rank.placing(rankR(x.id, F.q))) ? {} : { elo: Math.round(F.bot.elo), b: Rank.bandNo(F.bot.elo) }); return Object.assign({ name: c.name, char: c.char }, rankPub(rankR(c.id, F.q))); };   // a bot's Elo would give away the hidden one
const rankTerms = (F, i, more) => { const t = Math.floor(i / F.per); return Object.assign({ k: F.k[t], bots: !!F.bot, day: rankDay(Date.now()), foes: F.ids.filter((id, j) => id && Math.floor(j / F.per) !== t) }, more); };
function rankForecast(F, i) {
  const p = rankR(F.ids[i], F.q), t = Math.floor(i / F.per), f = (win) => Rank.change(p, F.elo[t], F.elo[1 - t], rankTerms(F, i, { win })), o = rankTerms(F, i);
  const pl = Rank.placing(p) && !Rank.foeDone(p, o) && !Rank.botDone(p, o);
  return { place: pl ? p.n + 1 : undefined, win: pl ? undefined : f(true), lose: pl ? undefined : f(false), note: Rank.foeDone(p, o) ? 'Hôm nay đã gặp nhau ' + Rank.RANK.sameFoe + ' trận, trận này không tính' : Rank.botDone(p, o) ? 'Hết ' + Rank.RANK.bot.aDay + ' trận bot tính điểm hôm nay, trận này không tính' : F.bot ? 'Trận có bot, đổi nửa điểm' : F.elo[t] - (F.seats.slice(t * F.per, t * F.per + F.per).reduce((s, c) => s + (c ? rankR(c.id, F.q).r : F.bot.elo), 0) / F.per) > 1 ? 'Cặp bạn bè gặp cặp ngẫu nhiên: tính cao hơn ' + Rank.RANK.party.premade + ' Elo' : undefined };
}
function rankVersus(F) {
  F.stage = 'vs'; const cards = F.seats.map((c, i) => Object.assign(rankCard(F, i), F.q === 't' ? { trio: F.squads[i].map((s) => ({ char: s.char, hand: s.hand, gear: s.gear || [] })), char: F.squads[i][0].char } : {}));
  F.seats.forEach((c, i) => { if (c) rankSay(c, 'vs', Object.assign({ q: F.q, ms: RK_VS_MS, you: i, per: F.per, cards }, rankForecast(F, i))); });
  F.timer = setTimeout(() => rankStart(F), RK_VS_MS);
}
function rankStart(F) {
  if (F.stage !== 'vs') return; F.stage = 'on';
  for (const c of F.seats) if (c) { if (c.rk === F) c.rk = null; if (c.match) { const o = matches.get(c.match); if (o && !o.ended) leaveMatch(c); else handlers.exitMatch(c); } quickQueue = quickQueue.filter((x) => x !== c); }
  const m = startMatch(F.seats, { mode: RK_MODE[F.q], points: 11, games: 1, venue: Math.floor(Math.random() * Sim.VENUES.length), rank: F, series: F.squads ? { squads: F.squads } : undefined }, null);
  for (const c of F.seats) if (c && c.ws.readyState !== 1) leaveMatch(c, c.name + ' mất kết nối. Bot đánh thay.', true);   // dropped out while the card was up
}
// ---- 3v3: both choose three characters at the same time, blind; locked is locked
function rankPickStage(F) {
  F.stage = 'pick';
  F.seats.forEach((c, i) => { if (c) { rankSay(c, 'pick', { ms: SERIES_PICK_MS, foe: rankCard(F, 1 - i), foeReady: !F.seats[1 - i], own: rankOwn(c) }); } });
  F.timer = setTimeout(() => rankPicked(F), SERIES_PICK_MS + 400);
}
function rankPicked(F) {
  if (F.stage !== 'pick') return; clearTimeout(F.timer);
  F.squads = F.seats.map((c, i) => {
    if (c) { const own = rankOwn(c), out = (F.picks[i] || []).slice(); for (const id of [c.char].concat(own)) if (out.length < Sim.SERIES.size && own.includes(id) && !out.includes(id)) out.push(id); return out.map((id) => ({ name: c.name, char: id, hand: c.hand || 'R', ctrl: 'human', assist: 1, gear: rankGear(c, id) })); }
    return Sim.CHARS.map((x) => x.id).sort(() => Math.random() - 0.5).slice(0, Sim.SERIES.size).map((id) => rankBotDress({ name: F.slots[i].name, char: id, hand: Math.random() < 0.18 ? 'L' : 'R' }, F.bot));
  });
  rankVersus(F);
}
function rankDodge(F, c) {   // somebody left while characters were being chosen: no match, no Elo, but the lock of a leaver; the other one goes back to the front of the queue
  clearTimeout(F.timer); F.stage = 'off'; rankLock(c.id); c.rk = null;
  for (const u of F.units) { if (u.cs.includes(c)) continue; for (const o of u.cs) { if (o.rk === F) o.rk = null; rankSay(o, 'idle', { text: c.name + ' đã rời đi. Đang tìm đối thủ khác.' }); } if (u.cs.every((o) => o.ws.readyState === 1 && !o.match)) rankEnter(u.cs, F.q, u.room, u.t0); }
}
function rankLock(id) { const K = rankK(id), now = Date.now(), d = rankDay(now), L = K.leave && K.leave.d === d ? K.leave : { d, n: 0, until: 0 }; L.n++; L.until = now + Rank.RANK.leaver.lock[Math.min(L.n, Rank.RANK.leaver.lock.length) - 1] * 60000; K.leave = L; save(); return Rank.RANK.leaver.lock[Math.min(L.n, Rank.RANK.leaver.lock.length) - 1]; }

// ---- hooks of the match itself (startMatch, startMsg, tickMatch, endMatch, leaveMatch)
function rankSlots(slots, opts) { opts.rank.slots.forEach((s, i) => { if (s) slots[i] = s; }); if (opts.series) opts.series.squads.forEach((q, i) => { slots[i] = q[0]; }); }
function rankInit(m, opts) { m.rank = opts.rank; m.rank.away = m.players.map(() => null); }
const seriesPublic = (S) => (S ? { at: S.at.slice(), squads: S.squads.map((q) => q.map((s) => ({ char: s.char, hand: s.hand || 'R', gear: s.gear || [] }))) } : undefined);
function rankStartMsg(m, msg) { msg.series = seriesPublic(m.sim.series); if (m.rank) msg.rank = { q: m.rank.q, bots: !!m.rank.bot }; msg.slots.forEach((s, i) => { const a = m.sim.athletes[i]; if (a.ctrl === 'bot' && a.d && !a.boss) s.lv = a.d.level; }); return msg; }
const rankTeam = (F, t) => F.ids.map((id, i) => i).filter((i) => Math.floor(i / F.per) === t && F.ids[i]);
function rankLeft(m, i, grace) {   // seat i has just been vacated (leaveMatch)
  const F = m.rank, t = Math.floor(i / F.per); F.away[i] = { at: Date.now(), game: m.sim.gameNo, quit: !grace }; m.sim.athletes[i].diff = 1;   // the stand-in is a weak bot: dropping out must never help
  if (!grace && rankTeam(F, t).every((j) => !m.players[j] && F.away[j] && F.away[j].quit) && m.players.some(Boolean)) Sim.concede(m.sim, t);   // left on purpose, nobody of the side is left: over at once
}
function rankTick(m) {   // dropped out: a bot plays on for SERIES_AWAY_MS; after that a side without anybody loses (3v3: once the game in which it happened is over)
  const F = m.rank, now = Date.now(); if (m.sim.state === 'over') return;
  F.away.forEach((a, i) => { if (a && m.players[i]) F.away[i] = null; });
  if (RK_SPEED) { m.players.forEach((c, i) => { const s = m.sim.athletes[i]; if (c && c.rkTest >= 0) { s.ctrl = 'bot'; s.diff = c.rkTest; } }); for (let k = 2; k < RK_SPEED * 2 && m.sim.state !== 'over'; k++) Sim.step(m.sim); }
  if (!m.players.some(Boolean)) return;   // everybody is gone: the timer in leaveMatch ends the match (rankAbort)
  for (const t of [0, 1]) { const l = rankTeam(F, t); if (!l.length || l.some((i) => !F.away[i] || now - F.away[i].at < SERIES_AWAY_MS)) continue; if (F.q === 't' && m.sim.gameNo === F.away[l[0]].game && m.sim.state !== 'gameBreak') continue; Sim.concede(m.sim, t); }
}
function rankWrite(m, i, o) {   // one player's result into his record; returns what his screen shows
  const F = m.rank, id = F.ids[i], K = rankK(id), p = K.q[F.q], t = Math.floor(i / F.per), T = rankTerms(F, i, o), e = data.players[id].eco, from = p.r, str0 = p.str, was = Rank.placing(p);
  const base = o.left ? 0 : Math.round((T.k || Rank.kOf(p)) * ((o.win ? 1 : 0) - Rank.expected(F.elo[t], F.elo[1 - t])) * (T.bots ? Rank.RANK.bot.k : 1)), note = !o.left && (Rank.foeDone(p, T) || Rank.botDone(p, T)) ? rankForecast(F, i).note : undefined;
  const d = Rank.change(p, F.elo[t], F.elo[1 - t], T), b = Rank.apply(p, d, T); let first = 0;
  if (!Rank.placing(p)) { first = Rank.firstPay(K.first[F.q], p.hi); if (first) { e.gems += first; K.first[F.q] = Rank.bandNo(p.hi); } }
  const more = { q: F.q, str: p.str, last: p.last.slice(), bots: T.bots, first, note, n: p.n, lb: p.lb };
  if (was && !b.reveal) return Object.assign(more, { place: p.n, win: !!(o.win && !o.left), idle: b.idle });   // placement goes on: no numbers
  if (b.reveal) return Object.assign(more, { reveal: true, to: p.r, b1: b.to, w: p.w, l: p.l, floor: b.lift > 0, hi: p.hi });
  return { q: F.q, d: p.r - from, base, from, to: p.r, b0: b.from, b1: b.to, str: p.str, str0, last: p.last.slice(), foe: rankTeam(F, 1 - t).some((j) => F.pl[j]) ? undefined : Math.round(F.elo[1 - t]), bots: T.bots, mateLeft: !!o.mateLeft, first, note, n: p.n, hi: p.hi };
}
function rankFix(m) { const F = m.rank; if (F.q !== 'd') for (const t of [0, 1]) if (rankTeam(F, t).length && rankTeam(F, t).every((i) => !m.players[i]) && rankTeam(F, 1 - t).some((i) => m.players[i])) m.sim.winner = 1 - t; }   // in 1v1 and 3v3 a side that is not there at the end has lost, whatever its stand-in did
function rankGone(m, i, res) { const lock = rankLock(m.rank.ids[i]); socNote(m.rank.ids[i], { k: 'sys', icon: 'clock', title: 'Rời trận xếp hạng ' + RK_NAME[m.rank.q] + (res.d === undefined ? '' : ': ' + res.d + ' Elo'), text: (res.d === undefined ? 'Tính là thua một trận đặt hạng.' : 'Tính là thua.') + ' Xếp hạng mở lại sau ' + lock + ' phút' }); }
function rankEnd(m) {   // the match has a winner: every seat of a person gets his result, also those who are gone
  const F = m.rank, w = m.sim.winner; F.res = F.ids.map(() => null);
  F.ids.forEach((id, i) => { if (!id || !data.players[id]) return; const t = Math.floor(i / F.per), left = !m.players[i], mateLeft = !left && rankTeam(F, t).some((j) => j !== i && !m.players[j]); F.res[i] = rankWrite(m, i, { win: t === w, left, mateLeft }); if (left) rankGone(m, i, F.res[i]); });
  if (F.bot && !F.res.some((r, i) => r && !m.players[i])) {   // people on one side, bots on the other: the step of the bots moves too
    const t = [0, 1].find((x) => rankTeam(F, x).length === F.per && !rankTeam(F, 1 - x).length);
    if (t !== undefined) { const B = data.rankBots || (data.rankBots = {}), L = B[F.q] || (B[F.q] = []); L[F.bot.g] = Rank.botMoves(rankBotR(F.q, F.bot.g), F.bot.g, F.bot.i, F.elo[t], w === t); }
  }
}
function rankAbort(m) {   // nobody came back. Whoever left on purpose or first has lost; people who dropped out within 5 s of the last one (a break of the line or of the server) lose nothing
  const F = m.rank, seats = F.ids.map((id, i) => i).filter((i) => F.ids[i] && F.away[i]), lastAt = Math.max(...seats.map((i) => F.away[i].at)); F.res = F.ids.map(() => null);
  for (const i of seats) if (F.away[i].quit || seats.length === 1 || F.away[i].at < lastAt - 5000) { F.res[i] = rankWrite(m, i, { left: true }); rankGone(m, i, F.res[i]); }
  save();
}
const rankPay = (m, i) => (m.sim.series ? { elim: m.sim.games[Math.floor(i / (m.sim.athletes.length / 2))] } : undefined);

// ---- season notices, one per ladder that paid (beside the one of the tournaments)
function rankNotes(id) {
  const p = data.players[id], e = p && p.eco; if (!e || !socPlain(e.rank)) return;
  const K = Eco.rankState(e, Date.now()), s = K.past[0]; if (!s || K.told === s.id) return;
  K.told = s.id;
  const l = Rank.RANK.ladders.filter((q) => s.q[q] && Number.isInteger(K.q[q].lb) && Rank.placing(K.q[q]));   // where the new season starts, below the rewards of the old one
  if (l.length) socNote(id, { k: 'sys', icon: 'medal', title: K.name + ' bắt đầu: ' + Rank.RANK.place.n + ' trận đặt hạng', text: l.map((q) => RK_NAME[q] + ': mùa trước ' + rankBandName(K.q[q].lb) + (rankFloor(K.q[q].lb) ? ', đánh xong thấp nhất vẫn là ' + rankBandName(rankFloor(K.q[q].lb)) : '')).join(' · ') });
  for (const q of Rank.RANK.ladders.slice().reverse()) { const x = s.q[q]; if (!x || !x.pay) continue; const ch = Eco.CHESTS.find((c) => c.id === x.pay.chest); socNote(id, { k: 'sys', icon: 'medal', title: s.name + ' · Xếp hạng ' + RK_NAME[q] + ': ' + rankBand(Rank.RANK.season.payBy === 'r' ? x.r : x.hi), text: 'Đã vào túi: ' + [x.pay.gold.toLocaleString('vi-VN') + ' vàng', x.pay.gems + ' kim cương', ch ? '1 ' + ch.name : ''].filter(Boolean).join(', ') }); }
  save();
}
// ---- the pair room: a room of two seats, mode 'rank', only reached by invitation
const rankRoomInfo = (r) => ({ finding: !!r.finding, seats: r.slots.map((c) => { if (!c) return null; const p = rankR(c.id, 'd'); return Object.assign(rankPub(p), { busy: !!(c.match && matches.get(c.match) && !matches.get(c.match).ended), away: !!c.match }); }) });
function rankRoomBlock(r, id, who) {   // may this account come in? null or the reason
  if (r.mode !== 'rank') return null;
  if (r.finding || r.slots.some((c) => c && c.rk)) return 'Đang tìm trận. Dừng tìm rồi mời nhé.';
  if (r.slots.indexOf(null) < 0) return 'Phòng đôi đã đủ hai người.';
  const host = r.slots.find(Boolean), why = host && rankPair(host.id, id); return why ? (who ? who + ': ' : '') + why : null;
}
const rankActs = {
  info(c) {
    const now = Date.now(), K = rankK(c.id), S = Eco.tourSeason(now), day = rankDay(now); rankNotes(c.id);
    const q = {}; for (const l of Rank.RANK.ladders) { const p = K.q[l]; q[l] = Object.assign(rankPub(p), { n: p.n, w: p.w, l: p.l, hi: p.hi, floor: rankFloor(p.lb), bots: Math.max(0, Rank.RANK.bot.aDay - (p.bot.d === day ? p.bot.n : 0)) }); }
    const sum = K.past[0] && K.shown !== K.past[0].id ? K.past[0] : null;
    rankSay(c, 'info', { season: { id: S.id, name: S.name, daysLeft: S.daysLeft }, q, lock: Math.max(0, Math.ceil(((K.leave && K.leave.until) || 0) - now)), own: rankOwn(c).length, bands: Rank.RANK.bands.map((b) => [b[1], b[2]]), reward: Rank.REWARD, first: Rank.FIRST, paid: K.first, need: Rank.RANK.season.rewardMin, place: Rank.RANK.place.n, keep: Rank.RANK.season.keep, payBy: Rank.RANK.season.payBy, boardMin: Rank.RANK.season.boardMin, chests: Object.fromEntries(Eco.CHESTS.map((x) => [x.id, x.name])), past: K.past.slice(0, 4), sum });
  },
  seen(c) { const K = rankK(c.id); if (K.past[0]) { K.shown = K.past[0].id; save(); } },
  find(c, msg) {
    const q = Rank.RANK.ladders.includes(msg.q) ? msg.q : null; if (!q || c.rk) return; const no = (text) => rankSay(c, 'idle', { text });
    if (c.match) { const m = matches.get(c.match); if (m && !m.ended) return; handlers.exitMatch(c); }
    const why = rankWhy(c, q); if (why) return no(why);
    const r = c.room && rooms.get(c.room);
    if (q === 'd' && r && r.mode === 'rank') {
      const two = r.slots.filter(Boolean), o = two.find((x) => x !== c);
      if (o) { const om = o.match && matches.get(o.match); if (om && !om.ended) return no(o.name + ' còn đang trong trận.'); if (om) return no(o.name + ' chưa về phòng.'); const w2 = rankWhy(o, q); if (w2) return no(o.name + ': ' + w2); const w3 = rankPair(c.id, o.id); if (w3) return no(w3 + ' Vẫn chơi chung ở Chơi Online được.'); }
      return rankEnter(two, q, r);
    }
    leaveRoom(c); rankEnter([c], q, null);
  },
  stop(c) { const u = c.rk; if (u && u.cs) { rankLeaveQueue(u, u.size > 1 ? c.name + ' đã dừng tìm trận.' : undefined); } else if (u && u.stage === 'pick') { rankDodge(u, c); rankSay(c, 'idle', { text: 'Bạn đã rời lượt chọn. Xếp hạng tạm khoá ít phút.' }); } },
  bot(c) {
    const u = c.rk; if (!u || !u.cs || !u.offer) return;
    rankQueue = rankQueue.filter((x) => x !== u); rankFound(u.q, [[u], []]);
  },
  party(c) {
    if (c.match || c.rk) return; const old = c.room && rooms.get(c.room); if (old && old.mode === 'rank') { broadcastRoom(old); return; }
    quickQueue = quickQueue.filter((x) => x !== c); if (c.spectating) handlers.unspectate(c); leaveRoom(c);
    const r = { code: code5(), host: c.id, mode: 'rank', points: 11, games: 1, venue: -1, open: false, slots: [c, null], bench: [], asks: new Map(), match: null, finding: false };
    c.room = r.code; rooms.set(r.code, r); broadcastRoom(r);
  },
  pick(c, msg) {
    const F = c.rk, i = F && F.stage === 'pick' ? F.seats.indexOf(c) : -1; if (i < 0 || F.picks[i]) return;
    const own = rankOwn(c), L = Array.isArray(msg.chars) ? msg.chars.slice(0, 4) : [];
    if (L.length !== Sim.SERIES.size || new Set(L).size !== L.length || !L.every((x) => typeof x === 'string' && own.includes(x))) { send(c, { t: 'error', text: 'Chọn 3 nhân vật khác nhau mà bạn đang có.' }); return; }
    F.picks[i] = L; F.seats.forEach((o, k) => { if (o) rankSay(o, 'lock', { you: !!F.picks[k], foe: !F.seats[1 - k] || !!F.picks[1 - k] }); });   // never says WHAT was chosen
    if (F.seats.every((o, k) => !o || F.picks[k])) rankPicked(F);
  },
  board(c, msg) {
    const li = Math.max(0, Rank.RANK.ladders.indexOf(msg.q)), now = Date.now(), fr = msg.friends ? new Set(Object.keys(socRec(c.id).f).concat(c.id)) : null, all = [];
    for (const id in data.players) { if (fr ? !fr.has(id) : false) continue; const p = data.players[id], x = Eco.rankPeek(p, now)[li]; if (x.n >= (fr ? Rank.RANK.place.n : Rank.RANK.season.boardMin)) all.push([x.r, x, id, p]); }
    all.sort((a, b) => b[0] - a[0] || b[1].w - a[1].w); const row = ([r, x, id, p], i) => ({ no: i + 1, name: p.name || 'Khách', char: validChar(p.eco && p.eco.char), elo: r, last: x.last, me: id === c.id || undefined }), at = all.findIndex((x) => x[2] === c.id);
    rankSay(c, 'board', { q: Rank.RANK.ladders[li], friends: !!fr, top: all.slice(0, 50).map(row), me: at >= 50 ? row(all[at], at) : null, mine: at >= 0, n: Eco.rankPeek(data.players[c.id], now)[li].n, need: Rank.RANK.season.boardMin });
  },
};
if (RK_SPEED) rankActs.test = (c, msg) => { c.rkTest = Number.isInteger(msg.lv) ? msg.lv : -1; };
handlers.rank = (c, msg) => {
  if (typeof msg.a !== 'string' || !Object.prototype.hasOwnProperty.call(rankActs, msg.a) || !data.players[c.id]) return;
  if (!socAllow(c.id, 'rank', 20, 4)) return;
  rankActs[msg.a](c, msg);
};

wss.on('error', (e) => { console.error('wss error', e && e.message); });
// ------------------------------------------------------------------ tournaments (apply-tour-server.py)
// A run = one tournament of one player, kept in that player's record: data.players[id].tour.run
//   { id, k: tournament id, f: format, at, ents: N entrants (0 = the player, the rest bots { n: name, c: char, h: hand, d: bot level, g: gear ids, s: seed }),
//     res: results by match index (null | { w: 0|1 = which of the pair won, s: [points or games], ff: 1 = forfeit }), map (format 'gk':
//     the knockout draw, made when the groups are finished), done, place, podium: [1st, 2nd, 3rd], claimed, pts }
// Format 'gk' (N = 16/32/64, G = N/4 groups, K = N/2): matches 0 .. 6G-1 = the group stage (group g = entrants 4g..4g+3, its six matches
//   6g .. 6g+5 in the order of Eco.TOUR_FIX, two per match day); then the knockout of K: its rounds before the final, K-2 = third place,
//   K-1 = final (all offset by 6G). The third-place match is always settled before the final.
// Format 'de' (N = 8, double elimination, 14 or 15 matches; lines = the entrant on each line of the draw): 0-3 winners' round 1, 4-5 winners' semi-finals, 6 winners' final, 7-8 losers'
//   round 1, 9-10 losers' round 2, 11 losers' round 3, 12 losers' final, 13 the grand final,
//   14 the deciding match (bracket reset), played only when the winner of the losers' bracket won the grand final: then both have lost once.
// Every match has an "order" (its match day): the player's matches are played in that order, and the bot matches of a day are settled
// when the player has played that day's match. A bot match the player watches is a real server match (startMatch) in real time; every
// other bot match is the same simulation run in the background in slices of TOUR_SLICE_MS (see tourSimFast).
// Rewards are paid by tourClaim from the placing stored here - a client never reports a result.
const TOUR_TEST = process.env.PAW_TOUR_TEST === '1';   // automated tests only: a test client may let a bot play its seat and speed its match up (never set on a public server)
if (TOUR_TEST) Eco.TOUR_OPEN_ALL = true;
const TOUR_FAST_STEPS = 3000, TOUR_SLICE_MS = 5, TOUR_MIN_CTRL = 0.7;
const TOUR_NAMES = ['Bánh Bao', 'Su Su', 'Kẹo Dẻo', 'Bi Bo', 'Mít', 'Xoài', 'Đậu Phộng', 'Cốm', 'Bơ', 'Tí Nị', 'Chè', 'Hạt Tiêu', 'Bông Gòn', 'Na Na', 'Khoai Lang', 'Sữa Dừa', 'Bắp Rang', 'Trà Đá', 'Mè Đen', 'Chuối Hột', 'Ổi Xá Lị', 'Nếp Cẩm',
  'Bánh Flan', 'Kem Dừa', 'Sương Sáo', 'Mận Hậu', 'Vải Thiều', 'Hồng Giòn', 'Táo Mèo', 'Me Chua', 'Dưa Lưới', 'Bưởi Da Xanh', 'Sấu Dầm', 'Cà Rốt', 'Bí Đỏ', 'Hạt Sen', 'Khế Ngọt', 'Mơ Lông',
  'Bánh Cam', 'Chả Giò', 'Nem Chua', 'Bún Riêu', 'Phở Cuốn', 'Xôi Gấc', 'Bánh Ú', 'Kẹo Lạc', 'Ô Mai', 'Trà Sữa', 'Sinh Tố', 'Nước Mía', 'Bánh Tét', 'Chôm Chôm', 'Măng Cụt', 'Sầu Riêng', 'Thanh Long', 'Mãng Cầu',
  'Dừa Xiêm', 'Củ Cải', 'Su Hào', 'Rau Má', 'Tía Tô', 'Húng Quế', 'Lá Dứa', 'Gạo Lứt', 'Đậu Xanh', 'Mè Xửng', 'Bánh In', 'Kẹo Kéo'];
const tourLive = new Map();   // player id -> { m: the bot match the player watches, sim: the background simulation in progress, mine: the player's own match while it runs, want: { lt, play } what to settle next }
const tourL = (pid) => { let L = tourLive.get(pid); if (!L) tourLive.set(pid, L = { m: null, sim: null, mine: null, want: null, sendT: null }); return L; };
const tourRec = (pid) => { const p = data.players[pid]; if (!p) return null; if (!p.tour || typeof p.tour !== 'object' || Array.isArray(p.tour)) p.tour = { seq: 0, run: null }; return p.tour; };
const tourLen = (f, N) => (f === 'de' ? 15 : 6 * (N >> 2) + (N >> 1));
const tourRun = (pid) => { const t = tourRec(pid), r = t && t.run, d = r && Eco.tourById(r.k); return d && (r.f === 'de' || r.f === 'gk') && Array.isArray(r.ents) && r.ents.length === d.size && r.f === d.fmt && Array.isArray(r.res) && r.res.length === tourLen(r.f, d.size) ? r : null; };
// ---- knockout shape of K: R rounds; off[r] = index of the first match of round r (r = 0 .. R-2); third = K-2; final = K-1
const TOUR_SHAPE = {};
for (const K of [4, 8, 16, 32]) { const R = Math.log2(K), off = []; let o = 0; for (let r = 0; r < R - 1; r++) { off.push(o); o += K >> (r + 1); } TOUR_SHAPE[K] = { K, R, off, third: K - 2, final: K - 1 }; }
const tourRoundOf = (K, j) => { const S = TOUR_SHAPE[K]; if (j >= S.third) return j === S.third ? -1 : S.R - 1; let r = 0; while (r + 1 < S.off.length && j >= S.off[r + 1]) r++; return r; };
const TOUR_ROUND_NAME = { 32: 'Vòng 1/16', 16: 'Vòng 1/8', 8: 'Tứ kết', 4: 'Bán kết', 2: 'Chung kết' };
// ---- double elimination of 8: where the two players of a match come from ([W|L, match]), its match day and its name
const TOUR_DE = [null, null, null, null, [['W', 0], ['W', 1]], [['W', 2], ['W', 3]], [['W', 4], ['W', 5]], [['L', 0], ['L', 1]], [['L', 2], ['L', 3]], [['W', 7], ['L', 5]], [['W', 8], ['L', 4]], [['W', 9], ['W', 10]], [['W', 11], ['L', 6]], [['W', 6], ['W', 12]]];
const TOUR_DE_ORDER = [0, 0, 0, 0, 1, 1, 2, 1, 1, 2, 2, 3, 4, 5, 5.5];   // the deciding match follows on the same day
const tourReset = (run) => (run.f !== 'de' ? '' : !run.res[13] ? 'maybe' : run.res[13].w === 1 ? 'on' : 'off');   // of the pair of match 13 the second one comes from the losers' bracket
const TOUR_DE_STAGE = ['Nhánh thắng · vòng 1', 'Nhánh thắng · vòng 1', 'Nhánh thắng · vòng 1', 'Nhánh thắng · vòng 1', 'Nhánh thắng · bán kết', 'Nhánh thắng · bán kết', 'Chung kết nhánh thắng',
  'Nhánh thua · vòng 1', 'Nhánh thua · vòng 1', 'Nhánh thua · vòng 2', 'Nhánh thua · vòng 2', 'Nhánh thua · vòng 3', 'Chung kết nhánh thua', 'Chung kết tổng', 'Trận quyết định'];
const TOUR_DE_DAYS = ['Ngày 1 · nhánh thắng vòng 1', 'Ngày 2 · bán kết nhánh thắng, nhánh thua vòng 1', 'Ngày 3 · chung kết nhánh thắng, nhánh thua vòng 2', 'Ngày 4 · nhánh thua vòng 3', 'Ngày 5 · chung kết nhánh thua', 'Ngày 6 · chung kết tổng'];
const tourB = (run) => (run.f === 'gk' ? 6 * (run.ents.length >> 2) : 0);   // number of group matches
const tourK = (run) => run.ents.length >> 1;                                  // knockout size of a 'gk' run
// the two entrants of match i, or null while they are not known yet
function tourPair(run, i) { const q = tourSides(run, i); return !q || q[0] === null || q[1] === null ? null : q; }
// the same, but a side that is already known is given while the other one is still open: [entrant | null, entrant | null], or null
function tourSides(run, i) {
  const side = (j, lose) => { const x = run.res[j], q = x && tourPair(run, j); return q ? q[lose ? 1 - x.w : x.w] : null; };
  let q;
  if (run.f === 'de') {
    if (i < 4) return Array.isArray(run.lines) ? [run.lines[2 * i], run.lines[2 * i + 1]] : [2 * i, 2 * i + 1];
    if (i === 14) return tourReset(run) === 'on' ? tourSides(run, 13) : null;
    q = TOUR_DE[i].map((s) => side(s[1], s[0] === 'L'));
  } else {
    const B = tourB(run);
    if (i < B) { const g = Math.floor(i / 6), f = Eco.TOUR_FIX[i % 6]; return [4 * g + f[0], 4 * g + f[1]]; }
    if (!Array.isArray(run.map)) return null;
    const K = tourK(run), S = TOUR_SHAPE[K], j = i - B, r = tourRoundOf(K, j), s0 = B + S.off[S.R - 2];   // s0: the first semi-final
    if (r === 0) return [run.map[2 * j], run.map[2 * j + 1]];
    q = r < 0 ? [side(s0, true), side(s0 + 1, true)] : j === S.final ? [side(s0), side(s0 + 1)] : [side(B + S.off[r - 1] + 2 * (j - S.off[r])), side(B + S.off[r - 1] + 2 * (j - S.off[r]) + 1)];
  }
  return q;
}
// the match day of match i (matches are played and settled in this order; the final comes half a step after the third-place match)
function tourOrder(run, i) {
  if (run.f === 'de') return TOUR_DE_ORDER[i];
  const B = tourB(run); if (i < B) return (i % 6) >> 1;
  const K = tourK(run), S = TOUR_SHAPE[K], j = i - B, r = tourRoundOf(K, j);
  return r < 0 ? 3 + S.R - 1 : j === S.final ? 3 + S.R - 0.5 : 3 + r;
}
function tourStage(run, i) {
  if (run.f === 'de') return TOUR_DE_STAGE[i];
  const B = tourB(run); if (i < B) return 'Vòng bảng · lượt ' + (((i % 6) >> 1) + 1);
  const K = tourK(run), r = tourRoundOf(K, i - B);
  return r < 0 ? 'Tranh hạng ba' : TOUR_ROUND_NAME[K >> r];
}
function tourDays(run) {
  if (run.f === 'de') return TOUR_DE_DAYS.slice();
  const K = tourK(run), S = TOUR_SHAPE[K], out = ['Ngày 1 · vòng bảng lượt 1', 'Ngày 2 · vòng bảng lượt 2', 'Ngày 3 · vòng bảng lượt 3'];
  for (let r = 0; r < S.R - 1; r++) out.push('Ngày ' + (4 + r) + ' · ' + TOUR_ROUND_NAME[K >> r].toLowerCase());
  out.push('Ngày ' + (3 + S.R) + ' · tranh hạng ba và chung kết');
  return out;
}
// games of match i: the last t.bo3 rounds are best of three (group matches, the losers' bracket and the third-place match are one game)
function tourGames(t, run, i) {
  if (run.f === 'de') return (t.bo3 | 0) >= 1 && i >= 13 ? 3 : 1;
  const B = tourB(run); if (i < B) return 1;
  const K = tourK(run), r = tourRoundOf(K, i - B);
  return r >= 0 && r >= TOUR_SHAPE[K].R - (t.bo3 | 0) ? 3 : 1;
}
// the first match day that still has an unsettled match
function tourDay(run) { let d = Infinity; for (let i = 0; i < run.res.length; i++) if (!run.res[i]) d = Math.min(d, tourOrder(run, i)); return d; }
function tourMine(run) { if (run.done) return -1; let best = -1, bo = Infinity; for (let i = 0; i < run.res.length; i++) { const q = !run.res[i] && tourPair(run, i); if (q && q.includes(0)) { const o = tourOrder(run, i); if (o < bo) { bo = o; best = i; } } } return best; }
// is the player still in the tournament (a match to play now or later)? The next opponent may not be known yet: in a double
// elimination the grand final waits for the losers' bracket.
function tourAlive(run) {
  if (run.done) return false;
  const lost = []; for (let i = 0; i < run.res.length; i++) { const x = run.res[i], q = x && tourPair(run, i); if (q && q.includes(0) && q[x.w] !== 0) lost.push(i); }
  if (run.f === 'de') return lost.length < 2 && (!run.res[13] || (tourReset(run) === 'on' && !run.res[14]));
  const B = tourB(run), K = tourK(run), S = TOUR_SHAPE[K];
  if (!Array.isArray(run.map)) return true;                      // group stage still running
  if (!run.map.includes(0)) return false;                        // out in the groups
  const ko = lost.filter((i) => i >= B).map((i) => i - B);
  if (!ko.length) return true;
  return ko.length === 1 && tourRoundOf(K, ko[0]) === S.R - 2 && ko[0] !== S.third && !run.res[B + S.third];   // lost a semi-final: the third-place match is left
}
// a bot match can be watched while it belongs to the current match day (so the final only after the third-place match)
function tourWatchable(run, i, day) { const q = !run.done && !run.res[i] && tourPair(run, i); return !!q && !q.includes(0) && tourOrder(run, i) === (day === undefined ? tourDay(run) : day); }
// the group tables: per group the four rows in table order, each { i: entrant, p, w, l, pf, pa }
function tourGroups(run) {
  if (run.f !== 'gk') return null;
  const G = run.ents.length >> 2, out = [];
  for (let g = 0; g < G; g++) out.push(Eco.tourStandings(run.res.slice(6 * g, 6 * g + 6)).map((r) => ({ i: 4 * g + r.i, p: r.p, w: r.w, l: r.l, pf: r.pf, pa: r.pa, lot: r.lot })));
  return out;
}
// the knockout draw from the finished groups: winner of group A against the runner-up of group B, winner of B against the runner-up
// of A in the other half (so two players of one group can only meet again in the final), and so on for every pair of groups.
function tourBuildKo(run) {
  const T = tourGroups(run), G = T.length, top = [], bot = [];
  for (let j = 0; j < G; j += 2) { top.push(T[j][0].i, T[j + 1][1].i); bot.push(T[j + 1][0].i, T[j][1].i); }
  run.map = top.concat(bot);
}
// where the player stands in the group: now, and after winning / losing the next group match ('in' | 'out' | 'open', see Eco.tourChance)
function tourChances(run) {
  if (run.f !== 'gk' || Array.isArray(run.map)) return null;
  const R = run.res.slice(0, 6), i = tourMine(run), g = i >= 0 && i < 6 ? i : -1;   // the player is entrant 0: group A, seat 0
  return { now: Eco.tourChance(R, 0), win: g < 0 ? null : Eco.tourChance(R, 0, g, true), lose: g < 0 ? null : Eco.tourChance(R, 0, g, false) };
}
// the court of match i: the late rounds are on the tournament's centre court, everything else on any court
function tourCentre(run, i) { if (run.f === 'de') return i === 6 || i >= 12; const B = tourB(run), K = tourK(run); return i - B >= K - 4; }
// what the client draws the bracket from: sections of columns of match indices
function tourTree(run) {
  if (run.f === 'de') return [{ title: 'Nhánh thắng', cols: [{ name: 'Vòng 1', m: [0, 1, 2, 3] }, { name: 'Bán kết', m: [4, 5] }, { name: 'Chung kết nhánh', m: [6] }], fin: 13, finName: 'Chung kết tổng', third: -1, reset: 14 },
    { title: 'Nhánh thua', flat: true, cols: [{ name: 'Vòng 1', m: [7, 8] }, { name: 'Vòng 2', m: [9, 10] }, { name: 'Vòng 3', m: [11] }, { name: 'Chung kết nhánh', m: [12] }], fin: -1, third: -1 }];
  const B = tourB(run), K = tourK(run), S = TOUR_SHAPE[K];
  return [{ title: '', cols: S.off.map((o, r) => ({ name: TOUR_ROUND_NAME[K >> r], m: Array.from({ length: K >> (r + 1) }, (_, j) => B + o + j) })), fin: B + S.final, finName: 'Chung kết', third: B + S.third }];
}
function tourView(pid) {
  const run = tourRun(pid), L = tourL(pid);
  if (!run) return { t: 'tour', run: null };
  const t = Eco.tourById(run.k), day = tourDay(run), days = tourDays(run);
  return { t: 'tour', run: { id: run.id, k: run.k, f: run.f, n: run.ents.length, at: run.at, B: tourB(run), ko: run.f === 'de' || Array.isArray(run.map),
    tree: tourTree(run), reset: tourReset(run), groups: tourGroups(run), fix: Eco.TOUR_FIX, days, day: Number.isFinite(day) ? Math.floor(day) : days.length - 1,
    stage: run.res.map((x, i) => tourStage(run, i)), games: run.res.map((x, i) => tourGames(t, run, i)), ord: run.res.map((x, i) => Math.floor(tourOrder(run, i))),
    ents: run.ents.map((e, i) => ({ n: e.n, c: e.c, h: e.h, d: i ? e.d : undefined, g: i ? e.g : undefined, s: e.s || undefined, me: i ? undefined : true })),
    res: run.res.map((r) => (r ? { w: r.w, s: r.s, ff: r.ff || undefined } : null)), pairs: run.res.map((r, i) => tourPair(run, i)), half: run.res.map((r, i) => { const q = tourPair(run, i) ? null : tourSides(run, i); return q && (q[0] !== null || q[1] !== null) ? q : null; }), done: !!run.done, place: run.place || 0, podium: run.podium || null, claimed: run.claimed || 0, pts: run.pts || 0,
    mine: tourMine(run), alive: tourAlive(run), sc: tourChances(run), centre: run.res.map((r, i) => tourCentre(run, i)), watch: run.res.map((r, i) => tourWatchable(run, i, day)), busy: !!L.sim || !!(L.m && L.m.tour.fast) || !!L.want, live: L.m ? L.m.tour.i : -1, simMs: run.simMs || 0, simN: run.simN || 0 } };
}
function tourSend(pid) { const L = tourL(pid); clearTimeout(L.sendT); L.sendT = null; const v = tourView(pid); for (const c of clients) if (c.id === pid) send(c, v); }
// while many bot matches finish one after another the view goes out at most five times a second
function tourSendSoon(pid) { const L = tourL(pid); if (!L.sendT) L.sendT = setTimeout(() => { L.sendT = null; tourSend(pid); }, 200); }
function tourBotSlot(e) { return { name: e.n, char: validChar(e.c), hand: e.h === 'L' ? 'L' : 'R', ctrl: 'bot', diff: Sim.clamp(e.d | 0, 0, 4), gear: Array.isArray(e.g) ? e.g.filter((id) => Sim.gearById(id)) : [] }; }
// startMatch: a match of the player has the player on seat 0 (team 0) and the bot on seat 1; a bot match has the pair in draw order
function tourAddSlots(slots, opts) { const T = opts.tour; if (slots.length) slots.push(tourBotSlot(T.opp)); else slots.push(tourBotSlot(T.a), tourBotSlot(T.b)); }
function tourInit(m, opts) { const T = opts.tour; m.tour = { pid: T.pid, run: T.run, i: T.i, k: T.k, stage: T.stage, mine: !!T.mine, flip: !!T.flip, fast: !!T.fast, ctrlPts: 0, ptsSeen: 0, test: T.test || null }; m.humanTeams = [!!T.mine, false]; }
function tourStartMsg(m, msg) { if (m.tour) msg.tour = { k: m.tour.k, i: m.tour.i, stage: m.tour.stage, mine: m.tour.mine }; return msg; }
function tourTick(m) {
  const T = m.tour;
  if (T.mine) {
    const n = m.sim.pointsLog.length; while (T.ptsSeen < n) { T.ptsSeen++; if (m.players[0]) T.ctrlPts++; }
    if (!m.players[0]) m.sim.athletes[0].diff = 0;   // the stand-in for an absent player is the weakest bot here (elsewhere it is a strong one): dropping out must never help
    if (TOUR_TEST && T.test) {   // test hook: a bot of the asked level plays the player's seat, and the match runs faster
      const a = m.sim.athletes[0]; if (T.test.auto >= 0 && m.players[0]) { a.ctrl = 'bot'; a.diff = T.test.auto; }
      if (T.test.easy) m.sim.athletes[1].diff = 0; else if (T.test.hard) m.sim.athletes[1].diff = 4;
      for (let k = 2; k < T.test.speed * 2 && m.sim.state !== 'over'; k++) Sim.step(m.sim);
    }
    return;
  }
  let watched = false; for (const s of m.spectators) if (s.id === T.pid && s.ws.readyState === 1) { watched = true; break; }
  T.fast = !watched;
  if (T.fast) { for (let k = 0; k < TOUR_FAST_STEPS && m.sim.state !== 'over'; k++) Sim.step(m.sim); if (!m.spectators.size) m.sim.events.length = 0; }
}
const tourSimOpts = (t, run, i, slots) => ({ mode: '1v1', points: t.points, games: tourGames(t, run, i), venue: tourCentre(run, i) && Sim.VENUES[t.home] ? t.home : Math.floor(Math.random() * Sim.VENUES.length), slots, hitStop: true, moveAssist: false, autoSave: false });
const tourResOf = (sim, flip) => { const sc = ((sim.opts.games || 1) > 1 ? sim.games : sim.score).slice(0, 2); return flip ? [sc[1], sc[0]] : sc; };
// a match given to the opponent (the player left, or a stand-in won it): the opponent gets the full score, the player keeps the points made.
// Without this a player ahead on points could leave and gain points difference in the group.
function tourFfRes(m, T) {
  const P = m.sim.opts.points || 11, bo = (m.sim.opts.games || 1) > 1, mine = bo ? Math.min(1, m.sim.games[0] | 0) : Math.min(P - 1, m.sim.score[0] | 0), sc = [mine, bo ? 2 : Math.max(P, mine + 2)];
  return { w: T.flip ? 0 : 1, s: T.flip ? [sc[1], sc[0]] : sc, ff: 1 };
}
// a bot match the player watches: a real server match
function tourStartBot(pid, run, i) {
  const q = tourPair(run, i), L = tourL(pid), t = Eco.tourById(run.k);
  if (!q || !t || L.m || L.sim) return null;
  const o = tourSimOpts(t, run, i, []); delete o.slots;
  const m = startMatch([], Object.assign(o, { tour: { pid, run: run.id, i, k: run.k, stage: tourStage(run, i), a: run.ents[q[0]], b: run.ents[q[1]], fast: false } }), null);
  L.m = m; return m;
}
// a bot match nobody watches: the same simulation, without a match object, a few milliseconds at a time so that live matches keep their rhythm
function tourSimFast(pid, run, i) {
  const q = tourPair(run, i), t = Eco.tourById(run.k), L = tourL(pid);
  const sim = Sim.createMatch(tourSimOpts(t, run, i, [tourBotSlot(run.ents[q[0]]), tourBotSlot(run.ents[q[1]])]));
  const job = L.sim = { i, id: run.id }; let ms = 0;
  const slice = () => {
    if (L.sim !== job) return;
    const r2 = tourRun(pid); if (!r2 || r2.id !== job.id || r2.res[i] || r2.done) { L.sim = null; return; }
    const t0 = Date.now();
    while (sim.state !== 'over' && Date.now() - t0 < TOUR_SLICE_MS) { for (let k = 0; k < 250 && sim.state !== 'over'; k++) Sim.step(sim); sim.events.length = 0; }
    ms += Date.now() - t0;
    if (sim.state !== 'over') { setImmediate(slice); return; }
    L.sim = null; r2.simMs = (r2.simMs || 0) + ms; r2.simN = (r2.simN || 0) + 1;
    tourRecord(pid, r2, i, { w: sim.winner === 1 ? 1 : 0, s: tourResOf(sim, false) }, true);
    tourSendSoon(pid); setImmediate(() => tourPump(pid));
  };
  setImmediate(slice);
}
// settle what is owed: the bot matches of every match day before want.lt, in order, one at a time; then (want.play) the player's own match
function tourPump(pid) {
  const run = tourRun(pid), L = tourL(pid);
  if (!run || run.done || L.m || L.sim || !L.want) { if (!run || run.done) L.want = null; return; }
  // want.play: everything before the player's next match; while that match is not known yet (its opponent comes out of bot matches), the next bot match in order
  const mi = L.want.play ? tourMine(run) : -1, lt = L.want.play ? (mi >= 0 ? tourOrder(run, mi) : tourAlive(run) ? Infinity : -1) : L.want.lt;
  let best = -1, bo = Infinity;
  for (let i = 0; i < run.res.length; i++) { if (run.res[i]) continue; const o = tourOrder(run, i); if (o >= lt || o >= bo) continue; const q = tourPair(run, i); if (q && !q.includes(0)) { bo = o; best = i; } }
  if (best >= 0) { tourSimFast(pid, run, best); return; }
  const play = L.want.play; L.want = null; save();   // the match day is settled
  if (play && mi >= 0) tourStartMine(play, run);
  tourSend(pid);
}
function tourStartMine(c, run) {
  const i = tourMine(run), q = i >= 0 ? tourPair(run, i) : null, t = Eco.tourById(run.k);
  if (!q || !t || c.match || c.room || c.rk || quickQueue.includes(c) || c.ws.readyState !== 1 || !data.players[c.id]) return;
  if (c.spectating) { const o = matches.get(c.spectating); if (o) o.spectators.delete(c); c.spectating = null; }
  run.ents[0] = { n: c.name, c: c.char, h: c.hand || 'R', me: 1 };
  const o = tourSimOpts(t, run, i, []); delete o.slots;
  tourL(c.id).mine = startMatch([c], Object.assign(o, { tour: { pid: c.id, run: run.id, i, k: run.k, stage: tourStage(run, i), mine: true, flip: q[0] !== 0, opp: run.ents[q[0] === 0 ? q[1] : q[0]], test: TOUR_TEST ? c.tourTest : null } }), null);
}
function tourSettle(pid, run) {
  if (run.done) return;
  const W = (i) => tourPair(run, i)[run.res[i].w], Lo = (i) => tourPair(run, i)[1 - run.res[i].w];
  let first, second, third, fourth, late;
  if (run.f === 'de') {
    const g = tourReset(run) === 'on' ? 14 : 13; if (!run.res[g]) return;
    first = W(g); second = Lo(g); third = Lo(12); fourth = Lo(11); late = true;
  } else {
    const B = tourB(run), K = tourK(run);
    if (!run.res[B + K - 2] || !run.res[B + K - 1]) return;
    first = W(B + K - 1); second = Lo(B + K - 1); third = W(B + K - 2); fourth = Lo(B + K - 2); late = run.map.includes(0);
  }
  run.done = true; run.podium = [first, second, third];
  run.place = first === 0 ? 1 : second === 0 ? 2 : third === 0 ? 3 : fourth === 0 ? 4 : late ? 5 : 6;
  if (run.place > 3) run.claimed = 'none';
  run.pts = Eco.tourPlace(data.players[pid], run.k, run.place, Date.now(), { n: run.ents[first].n, me: first === 0 });
  tourL(pid).want = null;
}
// save() waits for a quiet moment (every call restarts its delay). While a whole match day of bot matches is worked out, results come faster
// than that and nothing would be written for 15 seconds or more, so those results ask for a save only every 5 seconds.
let tourSaveT = null;
function tourSaveSoon() { if (!tourSaveT) { tourSaveT = setTimeout(() => { tourSaveT = null; save(); }, 5000); if (tourSaveT && tourSaveT.unref) tourSaveT.unref(); } }
function tourRecord(pid, run, i, res, quiet) {
  if (run.res[i] || run.done) return;
  run.res[i] = res;
  if (run.f === 'gk' && !run.map && i < tourB(run) && run.res.slice(0, tourB(run)).every(Boolean)) tourBuildKo(run);   // the groups are finished: the knockout draw
  tourSettle(pid, run); if (quiet && !run.done) tourSaveSoon(); else save();
  if (run.done) for (const c of clients) if (c.id === pid) send(c, Eco.view(data.players[pid], Date.now(), c.char));   // best placing, cups, points and the roll of honour changed
}
// what a result means for the player (the note on the result screen)
function tourNote(run, i, won, ff) {
  const st = tourStage(run, i), last = run.f === 'de' ? i >= 13 && !!run.done : i === run.res.length - 1;   // last: this match settled the title
  let text;
  if (ff) text = 'Bạn rời trận quá lâu nên trận này bị xử thua.';
  else if (run.f === 'de') text = won ? (last ? 'Vô địch!' : i === 13 ? 'Thắng trận đầu! Hai bên cùng thua một trận: đấu trận quyết định.' : i === 12 ? 'Thắng chung kết nhánh thua: vào chung kết tổng!' : i === 6 ? 'Thắng nhánh thắng: vào thẳng chung kết tổng!' : 'Thắng, đi tiếp!')
    : (last ? 'Á quân.' : i === 13 ? 'Thua trận đầu, nhưng đây mới là trận thua đầu tiên của bạn: còn trận quyết định.' : i < 6 ? 'Thua: rơi xuống nhánh thua, vẫn còn cơ hội.' : i === 6 ? 'Thua: xuống chung kết nhánh thua, vẫn còn cơ hội.' : i === 12 ? 'Hạng ba.' : i === 11 ? 'Hạng tư.' : 'Thua lần thứ hai: dừng bước.');
  else if (i < tourB(run)) {
    const c = Eco.tourChance(run.res.slice(0, 6), 0);
    text = (won ? 'Thắng trận vòng bảng' : 'Thua trận vòng bảng') + (c === 'in' ? ': chắc suất đi tiếp!' : c === 'out' ? ': hết cơ hội đi tiếp.' : i >= 4 ? ': chờ kết quả trận còn lại của bảng.' : won ? '.' : ': vẫn còn cơ hội đi tiếp.');
  }
  else { const K = tourK(run), j = i - tourB(run); text = won ? (last ? 'Vô địch!' : j === K - 2 ? 'Giành hạng ba!' : 'Thắng ' + st.toLowerCase() + ', đi tiếp!') : (last ? 'Á quân.' : j === K - 2 ? 'Xếp hạng tư.' : st === 'Bán kết' ? 'Thua bán kết: còn trận tranh hạng ba.' : 'Dừng bước ở ' + st.toLowerCase() + '.'); }
  return { i, stage: st, won, ff: !!ff, final: last, done: !!run.done, place: run.place || 0, text };
}
// endMatch of a tournament match (the player's own, or a bot match that was being watched). Returns the note for the player's result screen.
function tourMatchEnd(m) {
  const T = m.tour, L = tourL(T.pid), run = tourRun(T.pid);
  if (L.m === m) L.m = null;
  if (L.mine === m) L.mine = null;
  if (!run || run.id !== T.run || run.res[T.i] || run.done) return null;
  let note = null;
  if (T.mine) {
    const c = m.players[0], total = Math.max(1, m.sim.pointsLog.length), present = !!c && c.match === m.id && c.ws.readyState === 1, o = tourOrder(run, T.i);
    let won = m.sim.winner === 0, ff = 0;
    if (won && !(present && T.ctrlPts / total >= TOUR_MIN_CTRL)) { won = false; ff = 1; }   // a win the stand-in bot played does not count
    tourRecord(T.pid, run, T.i, ff ? tourFfRes(m, T) : { w: (won ? 0 : 1) ^ (T.flip ? 1 : 0), s: tourResOf(m.sim, T.flip) });
    note = tourNote(run, T.i, won, ff);
    if (!run.done) L.want = { lt: o + 0.25 };   // the rest of this match day
  } else tourRecord(T.pid, run, T.i, { w: m.sim.winner === 1 ? 1 : 0, s: tourResOf(m.sim, false) });
  setImmediate(() => { tourPump(T.pid); tourSend(T.pid); });
  return note;
}
// the player left a tournament match and nobody came back: a forfeit
function tourAbort(m) {
  const T = m.tour, L = tourL(T.pid), run = tourRun(T.pid);
  if (L.m === m) L.m = null;
  if (L.mine === m) L.mine = null;
  if (!T.mine || !run || run.id !== T.run || run.res[T.i] || run.done) return;
  const o = tourOrder(run, T.i);
  tourRecord(T.pid, run, T.i, tourFfRes(m, T));
  if (!run.done) L.want = { lt: o + 0.25 };
  setImmediate(() => { tourPump(T.pid); tourSend(T.pid); });
}
function tourStopLive(pid) { const L = tourL(pid), m = L.m; L.m = null; L.sim = null; L.want = null; if (m && !m.ended) { m.ended = true; clearInterval(m.timer); for (const s of m.spectators) { s.spectating = null; } m.spectators.clear(); matches.delete(m.id); } }
// after a server restart (the live state is gone): settle the bot matches of the match days the player has already played
function tourHeal(pid) {
  const run = tourRun(pid), L = tourL(pid);
  if (!run || run.done || L.m || L.sim || L.want) return;
  if (run.f === 'gk' && !run.map && run.res.slice(0, tourB(run)).every(Boolean)) { tourBuildKo(run); save(); }
  let last = -1; for (let i = 0; i < run.res.length; i++) { const q = run.res[i] && tourPair(run, i); if (q && q.includes(0)) last = Math.max(last, tourOrder(run, i)); }
  if (last >= 0) { L.want = { lt: last + 0.25 }; tourPump(pid); }
}
function tourNewRun(pid, t, c) {
  const rec = tourRec(pid), N = t.size, names = TOUR_NAMES.slice().sort(() => Math.random() - 0.5), chars = Sim.CHARS.map((x) => x.id);
  const setsOf = (rar) => Sim.GEAR_SETS.filter((s) => !s.boss && (Sim.GEAR.find((g) => g.set === s.id) || {}).rar === rar);
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)), x = a[i]; a[i] = a[j]; a[j] = x; } return a; };
  // the field from strongest to weakest
  const bots = [], seeds = t.fmt === 'de' ? 2 : N >> 2;
  for (const f of t.field) for (let k = 0; k < f[2]; k++) {
    const sets = f[1] >= 0 ? setsOf(f[1]) : [], st = sets.length ? sets[Math.floor(Math.random() * sets.length)] : null, b = bots.length;
    bots.push({ n: names[b % names.length], c: chars[Math.floor(Math.random() * chars.length)], h: Math.random() < 0.18 ? 'L' : 'R', d: f[0], g: st ? Sim.GEAR.filter((g) => g.set === st.id).map((g) => g.id) : [], s: b < seeds ? b + 1 : 0 });
  }
  const me = { n: c.name, c: c.char, h: c.hand || 'R', me: 1 };
  let ents, lines;
  if (t.fmt === 'de') {
    // the draw of 8 (BWF 11.8): seed 1 on the top line, seed 2 on the bottom line, the six others - the player too - by lot
    ents = [me].concat(bots); lines = [1].concat(shuffle([0].concat(bots.slice(2).map((b, k) => k + 3))), [2]);
  } else {
    // pots: the G seeds (one per group), the next G bots, the next G-1 (the player takes the missing seat, in the group shown as A), the weakest G.
    // Everything is drawn by lot. The seeds follow the rules of a seeded draw (BWF 11.8 and 11.10) as group winners in the knockout: 1 and 2 in
    // different halves, 3 and 4 in the two other quarters, 5-8 in the remaining eighths, 9-16 in the remaining sixteenths.
    const G = N >> 2, p1 = bots.slice(0, G), p2 = shuffle(bots.slice(G, 2 * G)), p3 = shuffle(bots.slice(2 * G, 3 * G - 1)), p4 = shuffle(bots.slice(3 * G - 1));
    let pos = [1]; while (pos.length < G) { const n = pos.length, nx = shuffle(Array.from({ length: n }, (_, k) => n + 1 + k)); pos = pos.flatMap((s, k) => (Math.random() < 0.5 ? [s, nx[k]] : [nx[k], s])); }
    const flip = Math.floor(Math.random() * G), seedOf = (g) => pos[(g % 2 ? G / 2 + (g >> 1) : g >> 1) ^ flip] - 1;   // knockout line of the winner of group g (see tourBuildKo); any line of the draw can be the player's
    ents = [];
    for (let g = 0; g < G; g++) { const s = p1[seedOf(g)]; ents.push(g === 0 ? me : s, g === 0 ? s : p2[g], g === 0 ? p2[0] : p3[g - 1], p4[g]); }
  }
  rec.seq = (rec.seq | 0) + 1;
  rec.run = { id: rec.seq, k: t.id, f: t.fmt, at: Date.now(), ents, lines, res: new Array(tourLen(t.fmt, N)).fill(null), done: false, place: 0, podium: null, claimed: 0 };
  return rec.run;
}
handlers.tourInfo = (c) => { tourHeal(c.id); send(c, tourView(c.id)); };
// the ranking: every player's points (best result per tournament per week, added up), top 20 and the asker's own place
handlers.tourRank = (c) => {
  const now = Date.now(), all = Object.entries(data.players).map(([id, p]) => ({ id, name: p.name || 'Khách', pts: Eco.tourSeasonPts(p.eco && p.eco.tour, now), cups: p.eco && p.eco.tour && p.eco.tour.cups ? Object.values(p.eco.tour.cups).reduce((a, n) => a + (n | 0), 0) : 0 })).filter((x) => x.pts > 0).sort((a, b) => b.pts - a.pts || b.cups - a.cups);
  const me = all.findIndex((x) => x.id === c.id);
  send(c, { t: 'tourRank', top: all.slice(0, 20).map((x, i) => ({ rank: i + 1, name: x.name, pts: x.pts, cups: x.cups, me: x.id === c.id })), me: me >= 0 ? { rank: me + 1, pts: all[me].pts } : null, of: all.length });
};
// { t: 'tourEnter', id, drop?: true }  start a new run (drop: give up the run in progress / the unclaimed reward of the last one)
handlers.tourEnter = (c, msg) => {
  const t = Eco.tourById(clean(msg.id, 8)), p = data.players[c.id];
  if (!t || !p) { send(c, { t: 'error', text: 'Không có giải này.' }); return; }
  if (c.match) return;
  if (!Eco.tourUnlocked(p, t.id, Date.now())) { send(c, { t: 'error', text: 'Giải này chưa mở: hãy vào top ' + Eco.TOUR_NEED_PLACE + ' giải trước đó.' }); return; }
  const old = tourRun(c.id);
  if (old && msg.drop !== true && (!old.done || !old.claimed)) { send(c, { t: 'error', text: old.done ? 'Bạn chưa nhận thưởng giải vừa rồi.' : 'Bạn đang có một giải chưa đấu xong.' }); return; }
  tourStopLive(c.id);
  tourNewRun(c.id, t, c); save(); tourSend(c.id);
};
handlers.tourQuit = (c) => { if (c.match) return; const rec = tourRec(c.id); if (!rec || !rec.run) return; tourStopLive(c.id); rec.run = null; save(); tourSend(c.id); };
// the player's next match. Bot matches of earlier match days (and the third-place match before the final) are settled first.
handlers.tourPlay = (c) => {
  const run = tourRun(c.id), L = tourL(c.id);
  if (!run || run.done || c.match) return;
  if (!tourAlive(run)) { send(c, { t: 'error', text: 'Bạn không còn trận nào trong giải này.' }); return; }
  if (L.mine && !L.mine.ended) { send(c, { t: 'error', text: 'Trận của bạn trong giải này đang chạy.' }); return; }   // one attempt per match, whatever the number of devices
  if (L.m && L.m.spectators.has(c)) { send(c, { t: 'error', text: 'Trận bạn đang xem chưa xong.' }); return; }
  quickQueue = quickQueue.filter((x) => x !== c); leaveRoom(c);
  L.want = { lt: 0, play: c }; tourPump(c.id); tourSend(c.id);
};
// { t: 'tourWatch', i }  watch a bot match of the current match day live
handlers.tourWatch = (c, msg) => {
  const run = tourRun(c.id), L = tourL(c.id), i = msg.i | 0;
  if (!run || c.match || L.want || L.sim) return;
  if (L.m) { if (L.m.tour.i === i && !L.m.ended) watchMatch(c, L.m); return; }
  if (!(i >= 0 && i < run.res.length) || !tourWatchable(run, i)) { send(c, { t: 'error', text: 'Trận này chưa xem được.' }); return; }
  quickQueue = quickQueue.filter((x) => x !== c); leaveRoom(c);
  const m = tourStartBot(c.id, run, i);
  if (m) { watchMatch(c, m); tourSend(c.id); }
};
// settle every match that is left (only when the player has no match left to play)
handlers.tourSkip = (c) => {
  const run = tourRun(c.id), L = tourL(c.id);
  if (!run || run.done || c.match) return;
  if (tourAlive(run)) { send(c, { t: 'error', text: 'Bạn vẫn còn trận phải đấu.' }); return; }
  if (c.spectating) { const o = matches.get(c.spectating); if (o) o.spectators.delete(c); c.spectating = null; }
  L.want = { lt: Infinity }; tourPump(c.id); tourSend(c.id);
};
// { t: 'tourClaim', keep?: true }  one claim per run. keep: decline this reward (a 2nd/3rd place) and keep this week's reward for a better run.
handlers.tourClaim = (c, msg) => {
  const run = tourRun(c.id), p = data.players[c.id];
  if (!run || !p || !run.done || run.claimed) { send(c, tourView(c.id)); return; }
  let tourGrant;
  if (msg.keep === true) { run.claimed = 'kept'; tourGrant = { ok: false, kept: true, why: 'Đã để dành lượt thưởng tuần này' }; }
  else { tourGrant = Eco.grantTour(p, run.k, run.place, Date.now()); run.claimed = tourGrant.ok ? 'paid' : 'none'; }
  save();
  send(c, Object.assign(Eco.view(p, Date.now(), c.char), { tourGrant })); send(c, tourView(c.id));
};
if (TOUR_TEST) handlers.tourTest = (c, msg) => {
  if (msg.oldSeason && data.players[c.id]) {   // the record as a player who was last here in the season before would have it
    const p = data.players[c.id], T = Eco.tourState(Eco.ensure(p, Date.now()), Date.now()); T.season = '2000-01'; T.seasonName = 'Mùa tháng 11/2026'; T.pts = 640; T.scups = { k1: 2 }; T.cups.k1 = 2; save(); send(c, Eco.view(p, Date.now(), c.char)); return;
  }
  c.tourTest = { auto: Sim.clamp(msg.auto === undefined ? -1 : msg.auto | 0, -1, 4), speed: Sim.clamp(msg.speed | 0, 1, 40), easy: msg.easy === true, hard: msg.hard === true }; };

wss.on('connection', (ws) => {
  const c = { ws, id: null, name: 'Khách', char: 'cat', room: null, match: null, slot: -1, spectating: null };
  clients.add(c);
  ws.on('error', () => { try { ws.terminate(); } catch (e) { /* already closed */ } });   // a malformed frame must only drop that one connection
  ws.on('message', (raw) => {
    if (raw.length > 400000) return;   // hello carries signed copies and the end-of-match report carries the rally record: both are far larger than a normal message
    let msg; try { msg = JSON.parse(raw); } catch (e) { return; }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.t !== 'string') return;
    const h = Object.prototype.hasOwnProperty.call(handlers, msg.t) ? handlers[msg.t] : null;
    if (!h || (!c.id && msg.t !== 'hello')) return;
    try { h(c, msg); } catch (e) { console.error('handler', msg.t, e); }
  });
  ws.on('close', () => {
    clients.delete(c);
    quickQueue = quickQueue.filter((q) => q !== c);
    leaveMatch(c, c.name + ' mất kết nối. Bot sẽ thay thế.', true);
    leaveRoom(c);
    if (c.spectating) { const o = matches.get(c.spectating); if (o) o.spectators.delete(c); }
  });
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('[persistence] ' + signal + ' received; flushing state');
  try { await flushPersistence(); } catch (e) { persistenceError('shutdown flush failed', e); }
  if (dbRetryTimer) clearTimeout(dbRetryTimer);
  if (dbPool) { dbStatus = 'closed'; try { await dbPool.end(); } catch (e) { persistenceError('database close failed', e); } }
  for (const ws of wss.clients) try { ws.terminate(); } catch (e) { /* already closed */ }
  if (!server.listening) { process.exit(0); return; }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref?.();
}
process.once('SIGTERM', () => { void shutdown('SIGTERM'); });
process.once('SIGINT', () => { void shutdown('SIGINT'); });
async function startServer() {
  await initDatabase();
  server.listen(PORT, reviewWallet ? '127.0.0.1' : undefined, () => console.log(`Pawminton server: http://localhost:${PORT}`));
}
startServer().catch((e) => { persistenceError('startup failed', e); process.exitCode = 1; });
