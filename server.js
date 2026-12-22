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
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };

// ------------------------------------------------------------------ persistence
const DATABASE_URL = process.env.DATABASE_URL || '';
const DB_SAVE_DELAY_MS = 2000;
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
  saveTimer = setTimeout(() => { saveTimer = null; void flushDatabase(); }, DB_SAVE_DELAY_MS);
  saveTimer.unref?.();
}
function save() {
  dirtyRevision++;
  if (!DATABASE_URL) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      writeDataFile().catch((e) => persistenceError('file save failed', e));
    }, 500);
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
  saveTimer = null;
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
  if (!PUBLIC.has(p) && !/^(anim(_[a-z]+)?|lab)\.js$/.test(p)) { res.writeHead(404); res.end('not found'); return; }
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
    state: r.match ? 'playing' : 'lobby', boss: r.mode === 'boss' ? bossRoomInfo(r) : undefined,
    slots: r.slots.map((c) => (c ? { id: c.id, name: c.name, char: c.char, power: Sim.powerOf(c.char, Eco.equipped(data.players[c.id], Date.now(), c.char)) } : null)),
    bench: r.bench.map((c) => ({ id: c.id, name: c.name, char: c.char })),
  };
}
function lobbyView() {
  return {
    t: 'lobby', online: onlineCount(),
    rooms: [...rooms.values()].filter((r) => r.open && !r.match).map(roomView),
    matches: [...matches.values()].filter((m) => !m.ended).map((m) => ({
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
  const sim = Sim.createMatch({ mode: opts.mode, points: opts.points, games: opts.games === 3 ? 3 : 1, venue: opts.venue, slots, hitStop: true, moveAssist: false, autoSave: false });
  const m = { id: 'm' + matchSeq++, sim, players: players.slice(), spectators: new Set(), left: players.map(() => null), room: room ? room.code : null, tick: 0, ended: false, humanTeams: [teamHasHuman(0), teamHasHuman(1)], rematch: new Set(), lastIn: players.map(() => ({ h: 0, j: 0, d: 0, e: 0 })) };
  matches.set(m.id, m);
  if (opts.boss) bossInit(m, opts, players);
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
function startMsg(m, you) { return bossStartMsg(m, startMsg0(m, you)); }
function startMsg0(m, you) {
  return { t: 'start', id: m.id, mode: m.sim.opts.mode, points: m.sim.opts.points, games: m.sim.opts.games, venue: m.sim.opts.venue, you,
    // diff (bots only) lets clients predict when a server bot will hit; optional field, older clients ignore it
    slots: m.sim.athletes.map((a) => (a.ctrl === 'bot' ? { name: a.name, char: a.char, hand: a.hand, ctrl: a.ctrl, diff: a.diff, gear: a.gear } : { name: a.name, char: a.char, hand: a.hand, ctrl: a.ctrl, gear: a.gear })), room: m.room };
}
function tickMatch(m) {
  if (m.ended) return;
  Sim.step(m.sim); Sim.step(m.sim);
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
  const w = m.sim.winner;
  const bossReport = m.boss ? bossLearnCopyDelta(m) : null;
  if (bossReport) bossLearnAccept(m, bossReport);
  m.sim.athletes.forEach((a, i) => {
    const c = m.players[i];
    if (!c || !data.players[c.id]) return;
    const p = data.players[c.id];
    if (!m.boss) p.played = (p.played || 0) + 1;
    if (!m.boss && a.team === w) p.wins = (p.wins || 0) + 1;
    p.name = c.name;
    const side = Math.floor(i / (m.sim.athletes.length / 2));
    const grant = m.boss ? bossGrant(m, i, a, c, p) : Eco.grantOnline(p, a.team === w, Date.now(), { hits: a.stats.hits, vsBots: !m.humanTeams[1 - side] });   // gold + quest progress for a finished online match
    if (c.match === m.id) send(c, Object.assign(Eco.view(p, Date.now(), c.char), { grant }));
  });
  save();
  const summary = { t: 'over', boss: m.boss || undefined, bossLearn: m.boss ? { match: m.id, accepted: !!m.bossLearnAccepted } : undefined, id: m.id, winner: w, score: m.sim.score, games: m.sim.games, gameScores: m.sim.gameScores, stats: m.sim.athletes.map((a) => ({ name: a.name, ...a.stats })), longest: m.sim.longest };
  for (const c of m.players) if (c && c.match === m.id) send(c, summary);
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
    if (!m.players.some(Boolean)) {
      // nobody left. After a lost connection the match keeps running for a while so the player can get back in;
      // after a deliberate exit it stops at once (as before), so a room is not blocked by a match nobody is in.
      const stop = () => { if (m.ended || m.players.some(Boolean)) return; m.ended = true; clearInterval(m.timer); matches.delete(m.id); const r = m.room && rooms.get(m.room); if (r) { r.match = null; broadcastRoom(r); } };
      if (grace) { clearTimeout(m.graceTimer); m.graceTimer = setTimeout(stop, REJOIN_GRACE_MS); } else stop();
      return;
    }
    for (const o of m.players) if (o) send(o, { t: 'notice', text: reason || 'Một người chơi đã rời trận. Bot sẽ thay thế.' });
  }
}

// ------------------------------------------------------------------ messages
// Quick match by strength: the player who has waited longest is paired with the queued player closest in power, as long as the gap
// is inside that player's tolerance: 150 power at once, 120 more for every second waited, anyone after 15 s (so nobody waits for long).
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
}
setInterval(() => { if (quickQueue.length > 1) matchQuick(); }, 1000).unref();
const handlers = {
  hello(c, msg) {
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
    if (r && !members(r).includes(c)) { leaveRoom(c); if (!r.slots[i]) r.slots[i] = c; else if (r.bench.length < BENCH_MAX) r.bench.push(c); if (members(r).includes(c)) c.room = r.code; }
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
    if (c.match) return;
    leaveRoom(c);
    quickQueue = quickQueue.filter((q) => q !== c && q.ws.readyState === 1 && !q.match && !q.room && !q.spectating);
    c.qPower = Sim.powerOf(c.char, Eco.equipped(data.players[c.id], Date.now(), c.char)); c.qAt = Date.now();
    quickQueue.push(c); send(c, { t: 'queued', power: c.qPower });
    matchQuick();
  },
  unquick(c) { quickQueue = quickQueue.filter((q) => q !== c); send(c, { t: 'unqueued' }); },
  createRoom(c, msg) {
    if (c.match) return;
    quickQueue = quickQueue.filter((q) => q !== c);
    leaveRoom(c);
    const mode = msg.mode === '2v2' ? '2v2' : '1v1';
    const r = { code: code5(), host: c.id, mode, points: msg.points === 21 ? 21 : 11, games: msg.games === 3 ? 3 : 1, venue: venueOf(msg.venue, 0), open: !!msg.open, slots: new Array(mode === '2v2' ? 4 : 2).fill(null), bench: [], asks: new Map(), match: null };
    r.slots[0] = c; c.room = r.code;
    rooms.set(r.code, r);
    broadcastRoom(r);
  },
  joinRoom(c, msg) {
    if (c.match) return;
    const r = rooms.get(clean(msg.code, 8).toUpperCase());
    if (!r) { send(c, { t: 'error', text: 'Không tìm thấy phòng này.' }); return; }
    if (members(r).includes(c)) { quickQueue = quickQueue.filter((q) => q !== c); broadcastRoom(r); return; }
    // a free seat if the room is waiting; otherwise (full, or a match is on) the bench, from where one can watch and swap in later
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
    if (msg.mode && msg.mode !== r.mode) { r.mode = msg.mode === '2v2' ? '2v2' : '1v1'; resizeSlots(r); }
    if (msg.points) r.points = msg.points === 21 ? 21 : 11;
    if (msg.games) r.games = msg.games === 3 ? 3 : 1;
    if (msg.venue !== undefined) r.venue = venueOf(msg.venue, r.venue);
    if (msg.open !== undefined) r.open = !!msg.open;
    broadcastRoom(r);
  },
  swap(c, msg) {
    const r = c.room && rooms.get(c.room);
    if (!r || r.match) return;
    const to = +msg.slot, from = r.slots.indexOf(c);
    if (!Number.isInteger(to)) return;   // seat 0.5 passed the range check below and stored the player under a key no seat list ever reads: gone from the room
    if (to === -1) {   // step down to the bench
      if (from < 0 || r.bench.length >= BENCH_MAX) return;
      r.slots[from] = null; r.bench.push(c); broadcastRoom(r); return;
    }
    if (!(to >= 0 && to < r.slots.length) || to === from) return;
    const other = r.slots[to];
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
    trade(r, asker, c); broadcastRoom(r);
  },
  start(c) {
    const r = c.room && rooms.get(c.room);
    if (!r || r.host !== c.id || r.match) return;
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
    if (!m || !m.ended) return;
    m.rematch.add(c);
    const humans = m.players.filter((p) => p && p.match === m.id && p.ws.readyState === 1);
    for (const h of humans) send(h, { t: 'rematchVote', n: m.rematch.size, of: humans.length });
    if (humans.every((h) => m.rematch.has(h))) {
      m.restarted = true; matches.delete(m.id);
      const room = m.room && rooms.get(m.room);
      startMatch(m.players.map((p) => (p && p.match === m.id ? p : null)), { mode: m.sim.opts.mode, points: m.sim.opts.points, games: m.sim.opts.games, venue: m.sim.opts.venue, boss: m.boss ? { id: m.boss.id, tier: m.boss.tier } : undefined }, room);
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

wss.on('error', (e) => { console.error('wss error', e && e.message); });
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
