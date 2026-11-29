/* Pawminton — client: rendering, UI, local + online sessions. */
(() => {
'use strict';
const S = window.SPSim;
const TIME_SCALE = 1.0;   // same speed as online (the server runs in real time)
const $ = (id) => document.getElementById(id);
const clamp = S.clamp, lerp = S.lerp, damp = S.damp, rand = S.rand;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const EMOTES = ['👋', '😆', '😮', '😢', '👏', '🔥', '❤️', '😎'];
const BOT_NAMES = ['Bánh Bao', 'Su Su', 'Kẹo Dẻo', 'Bi Bo', 'Mít', 'Xoài', 'Đậu Phộng', 'Cốm', 'Bơ', 'Tí Nị', 'Chè', 'Hạt Tiêu'];
const NAME_A = ['Mèo', 'Thỏ', 'Gấu', 'Cún', 'Vịt', 'Cáo', 'Ếch', 'Chim', 'Sóc', 'Heo'];
const NAME_B = ['Lười', 'Nhanh Nhẹn', 'Bông', 'Mập', 'Siêu Đập', 'Tí Hon', 'Ngơ Ngác', 'Vui Vẻ', 'Lém Lỉnh', 'Thần Tốc', 'Mũm Mĩm', 'Cầu Vồng'];
const randomName = () => NAME_A[Math.floor(Math.random() * NAME_A.length)] + ' ' + NAME_B[Math.floor(Math.random() * NAME_B.length)];

// ================================================================ storage
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
};
const profile = Object.assign({ name: randomName(), char: 'cat', id: null, secret: null }, store.get('sp.profile', {}));
const settings = Object.assign({ hand: 'R', helpN: 0, ctrl: 'simple', cam: 'high', assist: 1, vol: 0.8, gfx: 1, fps: false, marker: true, markerOnline: true, shotName: true, hitWords: true, showAim: false, showReach: false, showTrail: false, showServeBox: false, dropLine: true, ring: true, hitStop: true, autoSplit: true, chat: true, touch: 1, server: '' }, store.get('sp.settings', {}));
// one-time: phones and tablets start at the low graphics level (it can be raised in Settings)
if (settings.gfxV !== 1) { if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) settings.gfx = 0; settings.gfxV = 1; }
// one-time: the landing marker is now on by default online too (older saves had it off)
if (settings.markerOnlineV !== 2) { settings.markerOnline = true; settings.markerOnlineV = 2; }
const AID_TOGGLES = [['setShotName', 'shotName'], ['setHitWords', 'hitWords'], ['setShowAim', 'showAim'], ['setShowReach', 'showReach'], ['setShowTrail', 'showTrail'], ['setShowServeBox', 'showServeBox']];
const DEFAULT_KEYS = { up: 'w', down: 's', left: 'a', right: 'd', hit: 'j', smash: 'k', drop: 'l', jump: ' ', dive: 'shift', emote: 'e', chat: 'enter' };
const KEY_NAMES = { up: 'Lên', down: 'Xuống', left: 'Trái', right: 'Phải', hit: 'Phông cầu (đánh cao)', smash: 'Đập / tạt', drop: 'Bỏ nhỏ', jump: 'Nhảy', dive: 'Lao người', emote: 'Bảng biểu cảm', chat: 'Chat' };
// v2 layout (3 shot keys); old saved layouts used K/L for jump/dive, so they are not carried over
let keymap = Object.assign({}, DEFAULT_KEYS, store.get('sp.keys2', {}));
const P = Object.assign({ matches: 0, wins: 0, perfect: 0, smash: 0, dives: 0, diveSaves: 0, longest: 0, streak: 0, bestStreak: 0, venues: [], onlineWins: 0, onlinePlayed: 0, hits: 0 }, store.get('sp.progress', {}));
const achieved = store.get('sp.ach', {});
const history = store.get('sp.history', []);
// tournament: 5 knockout rounds, losing sends you back to round 1
const TOUR = [
  { name: 'Vòng loại',  opp: 'duck',    oppName: 'Quạc Quạc',   diff: 0, venue: 4, points: 11, games: 1 },
  { name: 'Vòng 1/8',   opp: 'bunny',   oppName: 'Bông Tuyết',  diff: 1, venue: 3, points: 11, games: 1 },
  { name: 'Tứ kết',     opp: 'fox',     oppName: 'Cáo Lửa',     diff: 1, venue: 2, points: 11, games: 3 },
  { name: 'Bán kết',    opp: 'panda',   oppName: 'Tròn Tròn',   diff: 2, venue: 5, points: 11, games: 3 },
  { name: 'Chung kết',  opp: 'tiger',   oppName: 'Vằn Sấm Sét', diff: 2, venue: 1, points: 21, games: 3 },
];
const tour = Object.assign({ round: 0, cups: 0, best: 0, runs: 0 }, store.get('sp.tour', {}));
const saveAll = () => { store.set('sp.profile', profile); store.set('sp.settings', settings); store.set('sp.keys2', keymap); store.set('sp.progress', P); store.set('sp.ach', achieved); store.set('sp.history', history); store.set('sp.tour', tour); };

const ACH = [
  { id: 'win1',      ic: '🏆', name: 'Chiến thắng đầu tiên', desc: 'Thắng một trận bất kỳ.', test: (c) => c.won },
  { id: 'matches5',  ic: '🎽', name: 'Chăm chỉ', desc: 'Chơi 5 trận.', test: () => P.matches >= 5 },
  { id: 'perfect10', ic: '✨', name: 'Mười điểm Perfect', desc: '10 cú Perfect trong một trận.', test: (c) => c.st.perfect >= 10 },
  { id: 'rally25',   ic: '🔁', name: 'Rally marathon', desc: 'Một pha cầu dài 25 cú trở lên.', test: (c) => c.longest >= 25 },
  { id: 'smash10',   ic: '💥', name: 'Sấm sét', desc: '10 cú đập trong một trận.', test: (c) => c.st.smash >= 10 },
  { id: 'dive5',     ic: '🤸', name: 'Người nhện', desc: 'Lao người cứu cầu thành công 5 lần (cộng dồn).', test: () => P.diveSaves >= 5 },
  { id: 'hardwin',   ic: '🥇', name: 'Hạ bot Khó', desc: 'Thắng bot độ khó Khó trở lên.', test: (c) => c.won && c.kind === 'local' && c.diff >= 2 },
  { id: 'master',    ic: '👑', name: 'Cao thủ', desc: 'Thắng bot Cao thủ.', test: (c) => c.won && c.kind === 'local' && c.diff >= 3 },
  { id: 'clean',     ic: '🧼', name: 'Trắng lưới', desc: 'Thắng mà không mất điểm nào.', test: (c) => c.won && c.oppScore === 0 },
  { id: 'comeback',  ic: '🦸', name: 'Lội ngược dòng', desc: 'Thắng sau khi bị dẫn 5 điểm.', test: (c) => c.won && c.maxDeficit >= 5 },
  { id: 'doubles',   ic: '🤝', name: 'Đồng đội ăn ý', desc: 'Thắng một trận 2v2.', test: (c) => c.won && c.mode === '2v2' },
  { id: 'streak3',   ic: '🔥', name: 'Đang nóng tay', desc: 'Thắng 3 trận liên tiếp.', test: () => P.streak >= 3 },
  { id: 'venues',    ic: '🗺️', name: 'Đi khắp nơi', desc: 'Chơi ở cả 15 sân.', test: () => P.venues.length >= S.VENUES.length },
  { id: 'matches25', ic: '🏃', name: 'Vận động viên', desc: 'Chơi 25 trận.', test: () => P.matches >= 25 },
  { id: 'online1',   ic: '🌐', name: 'Ra mắt online', desc: 'Thắng một trận online.', test: (c) => c.won && c.kind === 'online' },
  { id: 'champ',     ic: '🏆', name: 'Nhà vô địch', desc: 'Vô địch Giải đấu Pawminton.', test: (c) => c.champ },
  { id: 'bo3',       ic: '🎖️', name: 'Bản lĩnh 3 ván', desc: 'Thắng một trận 3 ván.', test: (c) => c.won && c.games > 1 },
];
// wallet: last state the server sent (gold, owned characters, prices, login streak, quests); cached only for display
let wallet = store.get('sp.wallet', null);
const FREE_OWNED = ['cat', 'bunny', 'bear', 'panda'];
const ownedChars = () => (wallet && wallet.owned) || FREE_OWNED;
const charPrice = (id) => (wallet && wallet.prices && wallet.prices[id]) || 0;
// usable = owned (free or bought with gold) or earned through its achievement
const isUnlocked = (c) => ownedChars().includes(c.id) || !!(c.unlock && achieved[c.unlock]);
const charById = (id) => S.CHARS.find((c) => c.id === id) || S.CHARS[0];
if (!isUnlocked(charById(profile.char))) profile.char = 'cat';

// ---- UI icons: one SVG set (sprite in index.html) instead of emoji
const icon = (name, cls) => `<svg class="ico${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const ACH_ICON = { win1: 'cup', matches5: 'shirt', perfect10: 'sparkle', rally25: 'loop', smash10: 'bolt', dive5: 'run', hardwin: 'target', master: 'crown', clean: 'star', comeback: 'trend', doubles: 'users', streak3: 'fire', venues: 'map', matches25: 'flag', online1: 'globe', champ: 'cup', bo3: 'medal' };
const achIcon = (a) => icon(ACH_ICON[a.id] || 'medal');

// ---- character portraits, rendered once per character from the real 3D model (cached as data URLs)
const BLANK_IMG = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const portraitCache = new Map(), portraitQueue = [];
let portraitR = null, portraitScene = null, portraitCam = null;
function renderPortrait(id) {
  if (!portraitR) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 176;
    portraitR = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: true, preserveDrawingBuffer: true });
    portraitR.setPixelRatio(1); portraitR.setSize(176, 176, false); portraitR.setClearColor(0x000000, 0);
    portraitScene = new THREE.Scene();
    portraitScene.add(new THREE.HemisphereLight(0xfff7ee, 0x8a7a90, 1.05));
    const key = new THREE.DirectionalLight(0xffffff, 0.85); key.position.set(-2, 3, 4); portraitScene.add(key);
    portraitScene.add(new THREE.AmbientLight(0xffffff, 0.12));
    portraitCam = new THREE.PerspectiveCamera(24, 1, 0.05, 40);
  }
  const mdl = buildCharacter(charById(id), 0xff7a59, 1, 'R');
  scene.remove(mdl.root); portraitScene.add(mdl.root);
  mdl.wrist.visible = false;                 // no racket across the face
  mdl.root.rotation.y = 0.32;                // a touch of three-quarter view
  mdl.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mdl.head), sz = box.getSize(new THREE.Vector3());
  const hp = mdl.head.getWorldPosition(new THREE.Vector3());
  // frame on the whole head including ears / horns / head gear, so tall ears are not cut off
  const bc = box.getCenter(new THREE.Vector3());
  const r = clamp(Math.max(sz.x, sz.y) * 0.5, 0.22, 0.7);
  const look = new THREE.Vector3(hp.x, bc.y - r * 0.08, hp.z);
  const dist = r * 1.25 / Math.tan(THREE.MathUtils.degToRad(12));
  portraitCam.position.set(look.x + dist * 0.1, look.y + dist * 0.12, look.z + dist); portraitCam.lookAt(look);
  portraitR.render(portraitScene, portraitCam);
  const url = portraitR.domElement.toDataURL('image/png');
  portraitScene.remove(mdl.root); disposeTree(mdl.root);
  return url;
}
function drainPortraits() {
  const id = portraitQueue[0]; if (!id) return;
  let url = '';
  try { url = renderPortrait(id); } catch (e) { console.warn('portrait', id, e); }
  portraitCache.set(id, url); portraitQueue.shift();
  document.querySelectorAll(`img[data-pt="${id}"]`).forEach((im) => { im.src = url || BLANK_IMG; });
  if (portraitQueue.length) setTimeout(drainPortraits, 0);
}
function queuePortrait(id) {
  if (portraitCache.has(id) || portraitQueue.includes(id)) return;
  portraitQueue.push(id); if (portraitQueue.length === 1) setTimeout(drainPortraits, 0);
}
// <img> of a character's face; fills in as soon as its portrait is rendered
const faceImg = (id, cls) => { const u = portraitCache.get(id); if (u === undefined) queuePortrait(id); return `<img class="pt${cls ? ' ' + cls : ''}" data-pt="${id}" alt="" src="${u || BLANK_IMG}">`; };

// ---- gear icons: the item worn by the player's own character, framed on the part of the body it belongs to (cached as data URLs)
const gearIconCache = new Map(), gearIconQueue = [];
function renderGearIcon(key) {
  const [id, ch] = key.split('@'), it = S.gearById(id), slot = it.slot;
  if (!portraitR) renderPortrait('cat');     // sets up the shared little renderer
  const mdl = buildCharacter(charById(ch), 0xff7a59, 1, 'R', [id]);
  scene.remove(mdl.root); portraitScene.add(mdl.root);
  if (slot !== 'racket') mdl.wrist.visible = false;
  else { mdl.root.visible = false; portraitScene.add(mdl.wrist); mdl.wrist.position.set(0, 0, 0); mdl.wrist.rotation.set(Math.PI, 0.25, 0.4); mdl.wrist.updateMatrixWorld(true); }   // the racket alone, head up
  mdl.root.rotation.y = slot === 'back' ? Math.PI - 0.5 : slot === 'wrist' ? -0.5 : 0.42;
  mdl.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const parts = slot === 'racket' ? [mdl.wrist] : slot === 'shoes' ? mdl.feet : slot === 'shirt' ? [mdl.gear.torso] : slot === 'shorts' ? [mdl.gear.shorts] : slot === 'wrist' ? [mdl.gear.wristGear[0]]
    : slot === 'head' ? [mdl.head] : slot === 'face' ? [mdl.gear.face] : slot === 'neck' ? [mdl.gear.neck] : [mdl.gear.back, mdl.gear.torso];
  for (const p of parts) box.expandByObject(p);
  if (slot === 'shorts') box.min.y -= 0.2;
  if (slot === 'neck') { box.min.y -= 0.16; box.max.y += 0.04; }
  if (slot === 'shirt') box.expandByScalar(0.09);
  if (slot === 'face') box.expandByScalar(0.05);
  if (slot === 'wrist') box.expandByScalar(0.07);
  const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3()), r = Math.max(0.12, Math.max(sz.x, sz.y) * 0.56);
  const dist = r / Math.tan(THREE.MathUtils.degToRad(12));
  portraitCam.position.set(c.x + dist * 0.1, c.y + dist * (slot === 'shoes' ? 0.3 : 0.12), c.z + dist); portraitCam.lookAt(c);
  portraitR.render(portraitScene, portraitCam);
  const url = portraitR.domElement.toDataURL('image/png');
  if (slot === 'racket') { portraitScene.remove(mdl.wrist); disposeTree(mdl.wrist); }
  portraitScene.remove(mdl.root); disposeTree(mdl.root);
  return url;
}
function drainGearIcons() {
  const key = gearIconQueue[0]; if (!key) return;
  let url = '';
  try { url = renderGearIcon(key); } catch (e) { console.warn('gear icon', key, e); }
  gearIconCache.set(key, url); gearIconQueue.shift();
  document.querySelectorAll(`img[data-gi="${key}"]`).forEach((im) => { im.src = url || BLANK_IMG; });
  if (gearIconQueue.length) setTimeout(drainGearIcons, 0);
}
const gearIconImg = (id) => {
  const key = id + '@' + profile.char, u = gearIconCache.get(key);
  if (u === undefined && !gearIconQueue.includes(key)) { gearIconQueue.push(key); if (gearIconQueue.length === 1) setTimeout(drainGearIcons, 0); }
  return `<img class="gi-ic" data-gi="${key}" alt="" src="${u || BLANK_IMG}">`;
};

// ================================================================ audio
const Sound = (() => {
  let ctx = null, master = null, noiseBuf = null;
  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = settings.vol; master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { ctx = null; }
  }
  function noise(dur, freq, q, gain, type = 'bandpass') {
    if (!ctx) return;
    const src = ctx.createBufferSource(); src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); const t = ctx.currentTime;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }
  function tone(freq, dur, gain, type = 'sine', slide = 0, delay = 0) {
    if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + delay;
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  return {
    init,
    setVol(v) { if (master) master.gain.value = v; },
    hit(p) { noise(0.07, 2200 + p * 1800, 1.5, 0.35 + p * 0.4); tone(900 + p * 500, 0.06, 0.12, 'triangle', 0.5); },
    perfect() { tone(1320, 0.12, 0.08, 'sine', 1.3); },
    smash() { noise(0.12, 3200, 1, 0.8); tone(240, 0.15, 0.25, 'square', 0.4); },
    land() { noise(0.05, 800, 2, 0.15); },
    net() { noise(0.12, 500, 1, 0.25); },
    whoosh() { noise(0.16, 1200, 0.8, 0.07, 'lowpass'); },
    jump() { tone(300, 0.1, 0.06, 'sine', 1.8); },
    cheer(big) { noise(big ? 1.8 : 1.1, 1100, 0.4, big ? 0.35 : 0.18); },
    boop() { tone(660, 0.08, 0.1, 'sine', 1.5); },
    pop() { tone(880, 0.07, 0.08, 'sine', 1.6); },
    whistle() { tone(2400, 0.25, 0.07, 'sine', 1.02); tone(2400, 0.2, 0.07, 'sine', 1.02, 0.3); },
    win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, 0.1, 'triangle', 1, i * 0.12)); },
    lose() { [392, 330, 262].forEach((f, i) => tone(f, 0.3, 0.08, 'triangle', 1, i * 0.15)); },
    ach() { [784, 988, 1319].forEach((f, i) => tone(f, 0.18, 0.08, 'sine', 1, i * 0.08)); },
  };
})();

// ================================================================ renderer
THREE.ColorManagement.legacyMode = false;
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.shadowMap.enabled = settings.gfx >= 1;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(44, 1, 0.1, 260);
const hemi = new THREE.HemisphereLight(0xfff7ee, 0xb89c88, 0.9); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 0.8); sun.position.set(5, 18, 8); scene.add(sun); scene.add(sun.target);
sun.castShadow = true;
sun.shadow.mapSize.set(settings.gfx >= 2 ? 2048 : 1024, settings.gfx >= 2 ? 2048 : 1024);
Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 13, bottom: -13, near: 1, far: 60 });
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02;
const amb = new THREE.AmbientLight(0xffffff, 0.12); scene.add(amb);
const OUTLINE = new THREE.MeshBasicMaterial({ color: 0x2a1d18, side: THREE.BackSide });
// cartoon outline: back-face shell around every solid mesh of a model
function addOutlines(root, thick) {
  const list = [];
  root.traverse((m) => { if (m.isMesh && !m.userData.noOutline && !(m.material && m.material.transparent)) list.push(m); });
  for (const m of list) {
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const r = m.geometry.boundingSphere.radius;
    if (r < 0.03) continue;
    const o = new THREE.Mesh(m.geometry, OUTLINE);
    o.userData.noOutline = true; o.userData.isOutline = true;
    o.scale.setScalar(1 + clamp((thick || 0.022) / r, 0.03, 0.4));
    m.add(o);
  }
}

const toonGrad = (() => {
  const data = new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]);
  const t = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
})();
const matCache = new Map();
const cachedMats = new Set();
const toon = (c, extra) => {
  if (!extra) {
    if (!matCache.has(c)) { const m = new THREE.MeshToonMaterial({ color: c, gradientMap: toonGrad }); matCache.set(c, m); cachedMats.add(m); }
    return matCache.get(c);
  }
  return new THREE.MeshToonMaterial(Object.assign({ color: c, gradientMap: toonGrad }, extra));
};
const basic = (c, extra) => new THREE.MeshBasicMaterial(Object.assign({ color: c }, extra || {}));
const lambert = (c, extra) => new THREE.MeshLambertMaterial(Object.assign({ color: c }, extra || {}));

function canvasTex(w, h, draw, repeat) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
const shadowTex = canvasTex(64, 64, (g) => {
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(40,20,10,.45)'); gr.addColorStop(1, 'rgba(40,20,10,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
});
const keepTex = new Set([shadowTex]);
function blob(size, parent) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.032; m.renderOrder = 1; (parent || scene).add(m); return m;
}
function disposeTree(o) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  o.traverse((n) => {
    // Instance attributes belong to the mesh, not its geometry.
    if (n.isInstancedMesh) n.dispose();
    if (n.geometry && (!n.userData.isOutline || n.userData.ownGeo) && !geometries.has(n.geometry)) {
      geometries.add(n.geometry); n.geometry.dispose();
    }
    if (n.material) for (const m of [].concat(n.material)) {
      if (cachedMats.has(m) || m === OUTLINE || materials.has(m)) continue;
      materials.add(m);
      if (m.map && !keepTex.has(m.map) && !textures.has(m.map)) { textures.add(m.map); m.map.dispose(); }
      m.dispose();
    }
  });
}

// ================================================================ venues
const useShadows = () => settings.gfx >= 1;
function shade(m, cast, receive) { m.castShadow = !!cast; m.receiveShadow = !!receive; return m; }
function box(group, w, h, d, mat, x, y, z, opt) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); group.add(m);
  if (opt) shade(m, opt.cast, opt.recv);
  return m;
}
function skyDome(group, stops, sun) {
  const tex = canvasTex(8, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    stops.forEach(([p, c]) => gr.addColorStop(p, c));
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  group.add(new THREE.Mesh(new THREE.SphereGeometry(140, 32, 16), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false })));
  if (sun) {
    const st = canvasTex(128, 128, (g) => {
      const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
      gr.addColorStop(0, sun.core); gr.addColorStop(0.25, sun.core); gr.addColorStop(0.32, sun.glow); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: st, fog: false, depthWrite: false, transparent: true }));
    s.position.set(sun.x, sun.y, sun.z); s.scale.setScalar(sun.size); group.add(s);
  }
}
function ground(group, tex, color, size) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size || 160, size || 160), lambert(color || 0xffffff, tex ? { map: tex } : {}));
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true; group.add(m); return m;
}
function noiseTex(base, specks, n, repeat, size = 256, sz = [1, 3]) {
  return canvasTex(size, size, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < n; i++) { g.fillStyle = specks[i % specks.length]; g.fillRect(Math.random() * w, Math.random() * h, rand(sz[0], sz[1]), rand(sz[0], sz[1])); }
  }, repeat);
}

// court: playing area + run-off + crisp lines, net with posts

// cute instanced animal fans: body + head + 2 ears, bouncing with the crowd excitement
// tiered stand built in a local frame (length along X, rows going away along +Z, front facing -Z)
// then rotated into place. Front wall with LED ribbon, aisles with stairs, stepped end walls,
// back wall, optional roof canopy and hanging banners. Pushes seat positions [x,y,z,facing].
const venueFx = [];
function ledTex(text, bg, fg, glow) {
  const t = canvasTex(1024, 64, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.font = '900 38px Nunito, Segoe UI, sans-serif'; g.textBaseline = 'middle';
    if (glow) { g.shadowColor = fg; g.shadowBlur = 14; }
    g.fillStyle = fg;
    const seg = text + '   ★   ', n = Math.max(1, Math.floor(w / g.measureText(seg).width));
    g.textAlign = 'center';
    for (let i = 0; i < n; i++) g.fillText(seg, (i + 0.5) * w / n, h / 2 + 2);
    g.shadowBlur = 0; g.fillStyle = 'rgba(0,0,0,.18)'; for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);
  });
  t.wrapS = THREE.RepeatWrapping; return t;
}
function boardTex(text, bg, fg, w = 512, h = 64) {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.font = `900 ${Math.round(h * 0.56)}px Nunito, Segoe UI, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 2);
  });
}
function pine(group, x, z, s, snow) {
  box(group, 0.25 * s, 0.9 * s, 0.25 * s, toon(0x8d5a3b), x, 0.45 * s, z, { cast: true });
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(new THREE.ConeGeometry((1.35 - i * 0.32) * s, 1.5 * s, 8), toon(i % 2 ? 0x2e8b57 : 0x34a065));
    c.position.set(x, (1.2 + i * 0.8) * s, z); shade(c, true, false); group.add(c);
    if (snow) { const cap = new THREE.Mesh(new THREE.ConeGeometry((0.72 - i * 0.16) * s, 0.62 * s, 8), toon(0xffffff)); cap.position.set(x, (1.66 + i * 0.8) * s, z); group.add(cap); }
  }
}
function roundTree(group, x, z, s, cols) {
  const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * s, 0.22 * s, 1.6 * s, 7), toon(0x8d5a3b)); tr.position.set(x, 0.8 * s, z); shade(tr, true, false); group.add(tr);
  cols = cols || [0x5bbf6a, 0x4caf50, 0x7cc96b];
  for (let i = 0; i < 5; i++) {
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry((0.75 + Math.random() * 0.35) * s, 1), toon(cols[i % cols.length]));
    b.position.set(x + rand(-0.6, 0.6) * s, (2.1 + rand(0, 0.8)) * s, z + rand(-0.6, 0.6) * s); shade(b, true, false); group.add(b);
  }
}
function palm(group, x, z, s) {
  let px = x, py = 0;
  const lean = rand(-0.3, 0.3);
  for (let i = 0; i < 7; i++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.13 * s, 0.17 * s, 0.62 * s, 8), toon(i % 2 ? 0xb07a4b : 0x9c6b40));
    px += lean * 0.22 * s; py += 0.58 * s; seg.position.set(px, py, z); seg.rotation.z = -lean * 0.35; shade(seg, true, false); group.add(seg);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.28 * s, 2.3 * s, 4), toon(i % 2 ? 0x43a047 : 0x66bb6a));
    leaf.scale.z = 0.22;
    leaf.position.set(px + Math.cos(a) * 0.95 * s, py - 0.05 * s, z + Math.sin(a) * 0.95 * s);
    leaf.rotation.set(Math.sin(a) * 1.95, 0, -Math.cos(a) * 1.95); shade(leaf, true, false); group.add(leaf);
  }
  for (let i = 0; i < 3; i++) { const c = new THREE.Mesh(new THREE.SphereGeometry(0.12 * s, 8, 6), toon(0x6d4c2f)); c.position.set(px + rand(-0.15, 0.15) * s, py - 0.2 * s, z + rand(-0.15, 0.15) * s); group.add(c); }
}

// ================================================================ maps: fifteen courts, each put together from its own palette and a prop library
// A map = sky / fog / light, ground and court colours, three rows of benches for the crowd, and a list of props scattered
// outside the playing area (never between the court and the camera end).
const MAP_CFG = {
  bamboo:   { sky: 0xcfeed6, fog: [30, 90], ground: 0x8fc27a, court: ['#b98a55', '#d9a86c', '#fff8e8', 0x7a5632, 0x4f8f3a], bench: 0xb98a55, hemi: [0xf4ffe8, 0x7aa860, 1.0], sun: [0xfff6d8, 0.85, [-6, 18, 8]], props: ['bamboo', 'rock', 'cloud'] },
  lantern:  { sky: 0x1c1a3a, fog: [26, 80], ground: 0x6c5c72, court: ['#8a3a34', '#c44c42', '#ffe9c4', 0x4a1a1a, 0xf2c230], bench: 0x7a3a2a, hemi: [0xffd9b0, 0x2a2440, 1.05], sun: [0xffc59a, 0.9, [4, 16, 6]], props: ['house', 'lantern', 'star'] },
  lotus:    { sky: 0xbfe6f7, fog: [34, 100], ground: 0x4fa8c9, court: ['#3f8f7a', '#58b89a', '#ffffff', 0x2a6a5a, 0xff8fb8], bench: 0x8fd6c2, hemi: [0xffffff, 0x7fc4d9, 0.95], sun: [0xfff8e6, 0.85, [6, 18, 6]], props: ['lotus', 'reed', 'cloud'] },
  terrace:  { sky: 0xffe2b0, fog: [34, 110], ground: 0xb8a43a, court: ['#7a9a3a', '#9cbd4f', '#fffbe0', 0x5a7a2a, 0xd9483b], bench: 0xa87a4a, hemi: [0xfff2d0, 0xa8a050, 0.95], sun: [0xffe0a0, 0.9, [-8, 14, 4]], props: ['terrace', 'hut', 'cloud'] },
  island:   { sky: 0x8fdcf7, fog: [40, 120], ground: 0xc4a763, court: ['#3fa9bf', '#58c4d6', '#ffffff', 0x2f8a9c, 0xff7a59], bench: 0xf6f0d8, hemi: [0xffffff, 0xf0d8a0, 0.95], sun: [0xfff4e0, 0.9, [8, 20, 6]], props: ['palm', 'sea', 'cloud', 'shell'] },
  desert:   { sky: 0xffd9a0, fog: [40, 120], ground: 0xd6a650, court: ['#c98a4a', '#e0a860', '#fff3d0', 0x9a6a3a, 0x2f8f8a], bench: 0xd9a86c, hemi: [0xfff0d0, 0xd9a050, 0.98], sun: [0xffe8b0, 0.92, [10, 20, 2]], props: ['pyramid', 'cactus', 'rock'] },
  ice:      { sky: 0x1f3a6a, fog: [26, 80], ground: 0x86b8de, court: ['#5f9fd9', '#8fc4f0', '#ffffff', 0x3f6fa8, 0x7fe3ff], bench: 0xdff2ff, hemi: [0xcfeeff, 0x3f6fa8, 0.9], sun: [0xe6f6ff, 0.75, [2, 18, 6]], props: ['iceberg', 'crystal', 'star'] },
  volcano:  { sky: 0x2a1418, fog: [26, 85], ground: 0x5c4238, court: ['#4a3f48', '#6e5d6a', '#ffc266', 0x1c181c, 0xff5e2a], bench: 0x5a4a4a, hemi: [0xffb080, 0x2a1414, 1.1], sun: [0xff9a5a, 1.0, [-4, 16, -6]], props: ['volcano', 'lava', 'rock'] },
  space:    { sky: 0x070a1c, fog: [60, 200], ground: 0x2c3464, court: ['#2f3870', '#4c5ab0', '#9ff0ff', 0x141833, 0xc59bff], bench: 0x3a4488, hemi: [0xbfd0ff, 0x1a2040, 1.1], sun: [0xffffff, 0.95, [4, 20, 8]], props: ['planet', 'star', 'crystal'] },
  neon:     { sky: 0x120a2a, fog: [30, 100], ground: 0x302a5c, court: ['#2a246a', '#443ca8', '#ff7ae0', 0x120f2a, 0x5ad1ff], bench: 0x2f2a6a, hemi: [0xc9a0ff, 0x1a1030, 1.1], sun: [0xff9af0, 0.9, [-4, 18, 6]], props: ['tower', 'star'] },
  candy:    { sky: 0xffd6ec, fog: [36, 110], ground: 0xdc94b6, court: ['#d9608f', '#f08ab0', '#ffffff', 0xe0709a, 0x7fe3ff], bench: 0xffffff, hemi: [0xffffff, 0xffc4dd, 0.98], sun: [0xfff4e8, 0.85, [6, 18, 8]], props: ['candy', 'gumdrop', 'cloud'] },
  mushroom: { sky: 0x2a2148, fog: [26, 85], ground: 0x4f8a5a, court: ['#5a4a85', '#806cc2', '#e6fff0', 0x2f2448, 0x7dff9a], bench: 0x6a55a0, hemi: [0xc9b8ff, 0x2a3a2a, 1.1], sun: [0xbfffe0, 0.85, [-6, 16, 4]], props: ['mushroom', 'crystal', 'star'] },
  castle:   { sky: 0xa9d2f7, fog: [34, 110], ground: 0x8a8f9c, court: ['#6a7386', '#8f9bb0', '#ffffff', 0x4a5568, 0xc22a3a], bench: 0x9aa5b8, hemi: [0xffffff, 0x8a8f9c, 1.0], sun: [0xfff8e6, 0.9, [8, 18, 6]], props: ['castle', 'pennant', 'cloud'] },
  sakura:   { sky: 0xffe6f0, fog: [34, 105], ground: 0x8fc474, court: ['#b0708f', '#d090ad', '#ffffff', 0xa86a85, 0x8a5a3a], bench: 0xe6c9a8, hemi: [0xffffff, 0xc9e0a8, 0.98], sun: [0xfff0f4, 0.85, [-6, 18, 8]], props: ['sakura', 'toriiGate', 'petal', 'cloud'] },
  ocean:    { sky: 0x0f4a7a, fog: [22, 75], ground: 0xd9c48a, court: ['#1f7a9a', '#2fa0c4', '#e6fbff', 0x145a75, 0xffa94d], bench: 0x2fa0c4, hemi: [0x9fe0ff, 0x1f5a7a, 0.95], sun: [0xbfeaff, 0.75, [2, 20, 4]], props: ['coral', 'seaweed', 'bubble', 'shell'] },
};
function mapKit(g) {
  const fx = [];
  const add = (geo, mat, x, y, z, par) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); (par || g).add(m); return m; };
  // a spot beside or behind the court, clear of the benches and never between the court and the camera
  const spot = (near, far) => { near = Math.min(near || 14, 12.2); for (;;) { const x = rand(-(far || 34), far || 34), z = rand(-(far || 34) - 4, 9); if ((Math.abs(x) > near || z < -near - 3) && !(Math.abs(x) < 13 && z > 6)) return [x, z]; } };
  const back = () => [rand(-60, 60), rand(-78, -46)];
  return { g, fx, add, spot, back };
}
const MAP_PROPS = {
  bamboo(K) { for (let i = 0; i < 54; i++) { const [x, z] = K.spot(13, 30), h = rand(7, 12), st = K.add(new THREE.CylinderGeometry(0.1, 0.14, h, 6), toon(i % 3 ? 0x5fae4a : 0x86c95f), x, h / 2, z); st.rotation.z = rand(-0.07, 0.07);
      for (let k = 0; k < 3; k++) K.add(new THREE.SphereGeometry(rand(0.6, 1.1), 6, 5), toon(k % 2 ? 0x3f9a45 : 0x58b04f), x + rand(-0.7, 0.7), h * rand(0.62, 1), z + rand(-0.7, 0.7)).scale.y = 0.4; } },
  rock(K) { for (let i = 0; i < 16; i++) { const [x, z] = K.spot(13, 30), r = rand(0.5, 1.6), m = K.add(new THREE.DodecahedronGeometry(r, 0), toon(0x8a8f9c), x, r * 0.45, z); m.scale.y = 0.65; m.rotation.y = rand(0, 3); } },
  cloud(K) { for (let i = 0; i < 9; i++) { const x = rand(-50, 50), y = rand(16, 26), z = rand(-70, -20), cg = new THREE.Group(); cg.position.set(x, y, z); K.g.add(cg);
      for (let k = 0; k < 4; k++) K.add(new THREE.SphereGeometry(rand(1.6, 2.8), 8, 6), basic(0xffffff), (k - 1.5) * 2.4, rand(-0.4, 0.6), rand(-0.6, 0.6), cg).scale.y = 0.6; const sp = rand(0.15, 0.4); K.fx.push((t) => { cg.position.x = x + Math.sin(t * 0.05 * sp + i) * 6; }); } },
  star(K) { const n = 260, pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const a = rand(0, Math.PI * 2), e = rand(0.12, 1.4), r = 110; pos[i * 3] = Math.cos(a) * Math.cos(e) * r; pos[i * 3 + 1] = Math.sin(e) * r; pos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r; }
    const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.BufferAttribute(pos, 3)); K.g.add(new THREE.Points(ge, new THREE.PointsMaterial({ color: 0xffffff, size: 0.9, sizeAttenuation: true, fog: false }))); },
  house(K) { for (let i = 0; i < 16; i++) { const side = i % 2 ? 1 : -1, far = i >= 10, x = far ? rand(-26, 26) : side * rand(15, 24), z = far ? rand(-30, -19) : rand(-16, 6), w = rand(4, 6.5), h = rand(4, 7), col = [0xc9a66b, 0xa8574a, 0xd9c9a8, 0x8a6a55][i % 4];
      K.add(new THREE.BoxGeometry(w, h, w), toon(col), x, h / 2, z); const rf = K.add(new THREE.ConeGeometry(w * 0.85, 2.2, 4), toon(0x5a3a3a), x, h + 1.1, z); rf.rotation.y = Math.PI / 4;
      for (let k = -1; k <= 1; k += 2) K.add(new THREE.PlaneGeometry(0.9, 1.2), basic(0xffd98a), x + k * w * 0.25, h * 0.55, z + (far ? w / 2 + 0.02 : 0)).rotation.y = far ? 0 : -side * Math.PI / 2; if (!far) K.g.children[K.g.children.length - 1].position.x = x - side * (w / 2 + 0.02); } },
  lantern(K) { const red = toon(0xe0303a), gold = toon(0xf2c230); for (const [x0, z0, x1, z1, n] of [[-12.5, -17, 12.5, -17, 9], [-12.5, -17, -12.5, 7, 8], [12.5, -17, 12.5, 7, 8]]) { for (const [x, z] of [[x0, z0], [x1, z1]]) K.add(new THREE.CylinderGeometry(0.09, 0.09, 6.4, 6), toon(0x4a3a3a), x, 3.2, z);
      for (let i = 0; i <= n; i++) { const u = i / n, x = x0 + (x1 - x0) * u, z = z0 + (z1 - z0) * u, y = 6.2 - Math.sin(u * Math.PI) * 1.1, ln = K.add(new THREE.SphereGeometry(0.34, 10, 8), red, x, y - 0.4, z); ln.scale.y = 1.15; K.add(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 8), gold, x, y - 0.0, z); K.add(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 8), gold, x, y - 0.8, z);
        const ph = i * 1.7; K.fx.push((t) => { ln.position.y = y - 0.4 + Math.sin(t * 1.4 + ph) * 0.05; }); } } },
  lotus(K) { for (let i = 0; i < 60; i++) { const [x, z] = K.spot(12, 34), r = rand(0.7, 1.5); K.add(new THREE.CylinderGeometry(r, r, 0.05, 12), toon(i % 2 ? 0x4fae5a : 0x6fc46a), x, 0.04, z);
      if (i % 3 === 0) { for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2, p = K.add(new THREE.SphereGeometry(0.3, 6, 5), toon(0xff9fc4), x + Math.cos(a) * 0.25, 0.35, z + Math.sin(a) * 0.25); p.scale.set(0.5, 1.2, 0.5); p.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); } K.add(new THREE.SphereGeometry(0.16, 8, 6), toon(0xffe18a), x, 0.4, z); } } },
  reed(K) { for (let i = 0; i < 40; i++) { const [x, z] = K.spot(13, 30), h = rand(1.6, 3); K.add(new THREE.CylinderGeometry(0.03, 0.04, h, 4), toon(0x6a9a4a), x, h / 2, z); K.add(new THREE.CapsuleGeometry(0.09, 0.4, 3, 6), toon(0x7a5230), x, h, z); } },
  terrace(K) { for (let k = 0; k < 6; k++) { const r = 34 + k * 9, h = 1 + k * 2.2, m = K.add(new THREE.CylinderGeometry(r, r + 3, h, 40, 1, true, Math.PI * 0.72, Math.PI * 1.56), toon(k % 2 ? 0xb8c44a : 0xd9cf5a, { side: THREE.DoubleSide }), 0, h / 2, 6);
      const top = K.add(new THREE.RingGeometry(r, r + 9, 40, 1, Math.PI * 0.22, Math.PI * 1.56), toon(k % 2 ? 0x8fb84a : 0xa8c85a), 0, h, 6); top.rotation.x = -Math.PI / 2; top.rotation.z = Math.PI; } },
  hut(K) { for (let i = 0; i < 7; i++) { const [x, z] = K.spot(16, 30); for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.add(new THREE.CylinderGeometry(0.1, 0.1, 2, 5), toon(0x7a5230), x + sx * 1.2, 1, z + sz * 1.2); K.add(new THREE.BoxGeometry(3, 1.6, 3), toon(0xc9a66b), x, 2.8, z); const rf = K.add(new THREE.ConeGeometry(2.8, 1.8, 4), toon(0xa8823a), x, 4.5, z); rf.rotation.y = Math.PI / 4; } },
  palm(K) { for (let i = 0; i < 22; i++) { const [x, z] = K.spot(13, 30), h = rand(5, 8), lean = rand(-0.18, 0.18), tr = K.add(new THREE.CylinderGeometry(0.16, 0.26, h, 7), toon(0x9a7a4a), x, h / 2, z); tr.rotation.z = lean; const tx = x - Math.sin(lean) * h / 2 * 2 * 0.5, top = new THREE.Group(); top.position.set(x - Math.sin(lean) * h * 0.5, h * Math.cos(lean) * 0.5 + h / 2, z); K.g.add(top);
      for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2, lf = K.add(new THREE.SphereGeometry(1, 6, 4), toon(k % 2 ? 0x3fa85a : 0x58c06a), Math.cos(a) * 1.3, -0.25, Math.sin(a) * 1.3, top); lf.scale.set(1.5, 0.12, 0.42); lf.rotation.set(0, -a, -0.35); } K.add(new THREE.SphereGeometry(0.22, 6, 5), toon(0x7a5230), 0.2, -0.2, 0.1, top);
      const ph = i; K.fx.push((t) => { top.rotation.z = Math.sin(t * 0.8 + ph) * 0.05; }); } },
  sea(K) { const w = K.add(new THREE.PlaneGeometry(240, 120), basic(0x3fb8d9), 0, -0.02, -78); w.rotation.x = -Math.PI / 2; for (let i = 0; i < 5; i++) { const fm = K.add(new THREE.PlaneGeometry(200, 0.8), basic(0xffffff, { transparent: true, opacity: 0.7 }), 0, 0.01, -19 - i * 6); fm.rotation.x = -Math.PI / 2; K.fx.push((t) => { fm.position.z = -19 - i * 6 + Math.sin(t * 0.5 + i) * 1.5; }); } },
  shell(K) { for (let i = 0; i < 18; i++) { const [x, z] = K.spot(11, 26), m = K.add(new THREE.SphereGeometry(rand(0.25, 0.5), 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), toon([0xffc9d9, 0xfff0d0, 0xffb38a][i % 3]), x, 0, z); m.scale.z = 0.7; m.rotation.y = rand(0, 3); } },
  pyramid(K) { for (const [x, z, r] of [[-22, -52, 22], [14, -64, 30], [44, -46, 16], [-52, -40, 14]]) { const m = K.add(new THREE.ConeGeometry(r, r * 1.25, 4), toon(0xe0b060), x, r * 0.62, z); m.rotation.y = Math.PI / 4; const cap = K.add(new THREE.ConeGeometry(r * 0.16, r * 0.2, 4), toon(0xffe9a8), x, r * 1.15, z); cap.rotation.y = Math.PI / 4; } },
  cactus(K) { for (let i = 0; i < 20; i++) { const [x, z] = K.spot(13, 30), h = rand(1.6, 3.4), gm = toon(0x4f9a4a); K.add(new THREE.CapsuleGeometry(0.32, h, 4, 8), gm, x, h / 2 + 0.3, z); for (const sd of [-1, 1]) { if (Math.random() < 0.3) continue; const ay = rand(0.35, 0.6) * h; K.add(new THREE.CapsuleGeometry(0.2, 0.5, 3, 6), gm, x + sd * 0.55, ay, z).rotation.z = Math.PI / 2; K.add(new THREE.CapsuleGeometry(0.2, 0.7, 3, 6), gm, x + sd * 0.85, ay + 0.5, z); } if (i % 4 === 0) K.add(new THREE.SphereGeometry(0.16, 6, 5), toon(0xff7a9a), x, h + 0.75, z); } },
  iceberg(K) { for (let i = 0; i < 24; i++) { const far = i < 6, [x, z] = far ? K.back() : K.spot(13, 30), r = far ? rand(8, 16) : rand(1, 3.2), m = K.add(new THREE.ConeGeometry(r, r * rand(1.4, 2.4), 5), toon(i % 2 ? 0xdff2ff : 0xa8d8ff), x, r * 0.9, z); m.rotation.y = rand(0, 3); } for (let i = 0; i < 26; i++) { const x = rand(-22, 22), z = rand(-20, 2), h = rand(1, 3.5); if (Math.abs(x) < 9 && z > -9) continue; K.add(new THREE.ConeGeometry(0.3, h, 5), toon(0xcfeeff), x, 15 - h / 2, z).rotation.x = Math.PI; } },
  crystal(K) { const cols = [0x7fe3ff, 0xc59bff, 0xff9fd6, 0x7dff9a]; for (let i = 0; i < 26; i++) { const [x, z] = K.spot(12, 30), h = rand(1.2, 4), m = K.add(new THREE.OctahedronGeometry(0.6, 0), basic(cols[i % 4], { transparent: true, opacity: 0.85 }), x, h * 0.5, z); m.scale.set(1, h, 1); m.rotation.set(rand(-0.3, 0.3), rand(0, 3), rand(-0.3, 0.3)); const ph = i; K.fx.push((t) => { m.material.opacity = 0.7 + Math.sin(t * 1.5 + ph) * 0.18; }); } },
  volcano(K) { for (const [x, z, r] of [[-6, -62, 30], [42, -52, 18], [-48, -48, 16]]) { K.add(new THREE.CylinderGeometry(r * 0.28, r, r * 0.9, 12, 1, true), toon(0x4a3a3a, { side: THREE.DoubleSide }), x, r * 0.45, z); const gl = K.add(new THREE.CircleGeometry(r * 0.27, 12), basic(0xff7a1f), x, r * 0.88, z); gl.rotation.x = -Math.PI / 2; const sm = K.add(new THREE.SphereGeometry(r * 0.25, 8, 6), basic(0xffb84d, { transparent: true, opacity: 0.5 }), x, r, z); K.fx.push((t) => { sm.position.y = r + (t * 1.2 % 6) * 1.5; sm.material.opacity = 0.5 * (1 - (t * 1.2 % 6) / 6); }); } },
  lava(K) { for (let i = 0; i < 14; i++) { const [x, z] = K.spot(13, 30), r = rand(1.2, 3.4), m = K.add(new THREE.CircleGeometry(r, 14), basic(0xff6a1f), x, 0.03, z); m.rotation.x = -Math.PI / 2; m.scale.y = rand(0.5, 1); const c2 = K.add(new THREE.CircleGeometry(r * 0.55, 12), basic(0xffd23f), x, 0.04, z); c2.rotation.x = -Math.PI / 2; c2.scale.y = m.scale.y; const ph = i; K.fx.push((t) => { c2.scale.x = 1 + Math.sin(t * 1.3 + ph) * 0.15; }); } },
  planet(K) { for (const [x, y, z, r, col, ring] of [[-38, 30, -80, 13, 0xffa85a, 0xffe0a8], [44, 18, -70, 7, 0x7fd6ff, 0], [10, 46, -96, 5, 0xc59bff, 0xffffff], [-60, 12, -50, 4, 0x7dff9a, 0]]) { const p = K.add(new THREE.SphereGeometry(r, 20, 14), toon(col), x, y, z); if (ring) { const rg = K.add(new THREE.TorusGeometry(r * 1.6, r * 0.12, 4, 40), basic(ring), x, y, z); rg.rotation.x = 1.25; rg.scale.z = 0.2; } K.fx.push((t) => { p.rotation.y = t * 0.05; }); }
    for (let i = 0; i < 14; i++) { const [x, z] = K.spot(13, 30), m = K.add(new THREE.BoxGeometry(2.4, 0.3, 2.4), toon(0x3a4488), x, rand(0.4, 3), z); K.add(new THREE.BoxGeometry(2.0, 0.06, 2.0), basic(0x7fe3ff), x, m.position.y + 0.17, z); } },
  tower(K) { const cols = [0xff5ad1, 0x5ad1ff, 0xffe18a, 0x7dff9a]; for (let i = 0; i < 34; i++) { const [x, z] = i < 12 ? K.back() : K.spot(17, 34), w = rand(4, 8), h = i < 12 ? rand(24, 50) : rand(8, 22); K.add(new THREE.BoxGeometry(w, h, w), toon(0x1a1838), x, h / 2 - 6, z);
      for (let k = 0; k < 3; k++) { const st = K.add(new THREE.BoxGeometry(w + 0.1, 0.35, w + 0.1), basic(cols[(i + k) % 4]), x, h * (0.25 + k * 0.28) - 6, z); const ph = i + k; K.fx.push((t) => { st.visible = Math.sin(t * 0.9 + ph * 1.7) > -0.75; }); } } },
  candy(K) { const cols = [0xff5e7a, 0x5ad1ff, 0xffd23f, 0x7dff9a, 0xc59bff]; for (let i = 0; i < 30; i++) { const [x, z] = K.spot(13, 30), h = rand(2.5, 6), r = rand(0.9, 1.7); K.add(new THREE.CylinderGeometry(0.09, 0.09, h, 6), toon(0xffffff), x, h / 2, z); const d = K.add(new THREE.CylinderGeometry(r, r, 0.3, 20), toon(cols[i % 5]), x, h + r * 0.6, z); d.rotation.x = Math.PI / 2; const sw = K.add(new THREE.TorusGeometry(r * 0.55, 0.09, 4, 16), toon(0xffffff), x, h + r * 0.6, z + 0.17); sw.scale.z = 0.3; } },
  gumdrop(K) { const cols = [0xff9fc4, 0x9fe0ff, 0xffe18a, 0xb8f0a8]; for (let i = 0; i < 24; i++) { const [x, z] = K.spot(12, 28), r = rand(0.6, 1.5), m = K.add(new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(cols[i % 4]), x, 0, z); m.scale.y = 1.3; } },
  mushroom(K) { const caps = [0xe0303a, 0xc59bff, 0x5ad1ff, 0xffa94d]; for (let i = 0; i < 26; i++) { const big = i < 8, [x, z] = K.spot(big ? 17 : 12, 32), h = big ? rand(7, 13) : rand(1, 3), r = big ? rand(3.5, 6) : rand(0.7, 1.6); K.add(new THREE.CylinderGeometry(r * 0.16, r * 0.24, h, 8), toon(0xf4ead8), x, h / 2, z); const cp = K.add(new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(caps[i % 4]), x, h - 0.1, z); cp.scale.y = 0.6;
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + i, e = 0.55 + (k % 2) * 0.35; K.add(new THREE.SphereGeometry(r * 0.13, 6, 4), basic(0xffffff), x + Math.cos(a) * Math.sin(e) * r, h - 0.1 + Math.cos(e) * r * 0.6 + 0.02, z + Math.sin(a) * Math.sin(e) * r).scale.y = 0.4; } } },
  castle(K) { const st = toon(0xb8bcc8), dk = toon(0x8a8f9c), rf = toon(0xc22a3a); for (const [x, z, w, ry] of [[0, -22, 44, 0], [-21, -6, 32, Math.PI / 2], [21, -6, 32, Math.PI / 2]]) { const wl = K.add(new THREE.BoxGeometry(w, 7, 1.6), st, x, 3.5, z); wl.rotation.y = ry; for (let i = -Math.floor(w / 4); i <= Math.floor(w / 4); i++) { const b = K.add(new THREE.BoxGeometry(1.2, 1.1, 1.7), dk, 0, 0, 0); b.position.set(x + (ry ? 0 : i * 2), 7.5, z + (ry ? i * 2 : 0)); } }
    for (const [x, z] of [[-21, -22], [21, -22], [-21, 9], [21, 9], [0, -24]]) { const h = x === 0 ? 16 : 11; K.add(new THREE.CylinderGeometry(2.4, 2.7, h, 12), st, x, h / 2, z); K.add(new THREE.ConeGeometry(3, 4.5, 12), rf, x, h + 2.25, z); K.add(new THREE.CylinderGeometry(0.05, 0.05, 2, 4), dk, x, h + 5.4, z); } },
  pennant(K) { const cols = [0xc22a3a, 0x3f6fd9, 0xf2c230]; for (let i = 0; i < 26; i++) { const u = i / 25, x = -20 + u * 40, y = 9.2 - Math.sin(u * Math.PI) * 1.4, p = K.add(new THREE.ConeGeometry(0.45, 1.1, 3), toon(cols[i % 3], { side: THREE.DoubleSide }), x, y, -20.6); p.rotation.x = Math.PI; p.scale.z = 0.1; const ph = i; K.fx.push((t) => { p.rotation.z = Math.sin(t * 2 + ph) * 0.15; }); } },
  sakura(K) { for (let i = 0; i < 24; i++) { const [x, z] = K.spot(13, 30), h = rand(3, 5.5); K.add(new THREE.CylinderGeometry(0.2, 0.34, h, 7), toon(0x6a4a3a), x, h / 2, z).rotation.z = rand(-0.12, 0.12); for (let k = 0; k < 5; k++) K.add(new THREE.SphereGeometry(rand(1.3, 2.1), 8, 6), toon(k % 2 ? 0xffb8d0 : 0xffd0e0), x + rand(-1.5, 1.5), h + rand(0, 1.6), z + rand(-1.5, 1.5)); } },
  toriiGate(K) { const rd = toon(0xd9483b), bk = toon(0x2a2430); for (const [x, z, s] of [[0, -20, 1.5], [-18, -8, 1], [18, -8, 1]]) { for (const sd of [-1, 1]) K.add(new THREE.CylinderGeometry(0.28 * s, 0.32 * s, 6 * s, 8), rd, x + sd * 2.6 * s, 3 * s, z); K.add(new THREE.BoxGeometry(7.2 * s, 0.45 * s, 0.6 * s), rd, x, 5.2 * s, z); K.add(new THREE.BoxGeometry(8.4 * s, 0.4 * s, 0.8 * s), bk, x, 6.2 * s, z); } },
  petal(K) { const n = 140, pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { pos[i * 3] = rand(-26, 26); pos[i * 3 + 1] = rand(0, 16); pos[i * 3 + 2] = rand(-28, 8); } const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.BufferAttribute(pos, 3)); K.g.add(new THREE.Points(ge, new THREE.PointsMaterial({ color: 0xffc4dd, size: 0.22 })));
    K.fx.push((t, dt) => { for (let i = 0; i < n; i++) { pos[i * 3 + 1] -= 0.7 * dt; pos[i * 3] += Math.sin(t + i) * 0.4 * dt; if (pos[i * 3 + 1] < 0) pos[i * 3 + 1] = 16; } ge.attributes.position.needsUpdate = true; }); },
  coral(K) { const cols = [0xff7a9a, 0xffa94d, 0xc59bff, 0xff5e7a]; for (let i = 0; i < 30; i++) { const [x, z] = K.spot(12, 30), mt = toon(cols[i % 4]), h = rand(1.2, 3.4); K.add(new THREE.CylinderGeometry(0.18, 0.3, h, 6), mt, x, h / 2, z); for (let k = 0; k < 4; k++) { const a = k * 1.6 + i, br = K.add(new THREE.CapsuleGeometry(0.13, h * 0.5, 3, 6), mt, x + Math.cos(a) * 0.5, h * rand(0.55, 0.95), z + Math.sin(a) * 0.5); br.rotation.set(Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7); } } },
  seaweed(K) { for (let i = 0; i < 36; i++) { const [x, z] = K.spot(12, 30), h = rand(2, 5.5), m = K.add(new THREE.CapsuleGeometry(0.14, h, 3, 6), toon(i % 2 ? 0x2f9a6a : 0x4fc48a), x, h / 2, z); m.scale.z = 0.35; const ph = i; K.fx.push((t) => { m.rotation.z = Math.sin(t * 0.9 + ph) * 0.14; }); } },
  bubble(K) { const n = 90, pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { pos[i * 3] = rand(-24, 24); pos[i * 3 + 1] = rand(0, 18); pos[i * 3 + 2] = rand(-28, 6); } const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.BufferAttribute(pos, 3)); K.g.add(new THREE.Points(ge, new THREE.PointsMaterial({ color: 0xdff6ff, size: 0.3, transparent: true, opacity: 0.7 })));
    K.fx.push((t, dt) => { for (let i = 0; i < n; i++) { pos[i * 3 + 1] += (0.8 + (i % 5) * 0.2) * dt; if (pos[i * 3 + 1] > 18) pos[i * 3 + 1] = 0; } ge.attributes.position.needsUpdate = true; }); },
};
// small props of the map's own kind standing between the court and the benches, where the match camera sees them
const MAP_EDGE = {
  bamboo(K, x, z) { K.add(new THREE.CylinderGeometry(0.34, 0.26, 0.4, 10), toon(0x8a5a3a), x, 0.2, z); for (let k = 0; k < 3; k++) { const h = 1.3 + k * 0.35; K.add(new THREE.CylinderGeometry(0.045, 0.055, h, 5), toon(0x5fae4a), x + (k - 1) * 0.13, 0.4 + h / 2, z + (k % 2) * 0.1); K.add(new THREE.SphereGeometry(0.28, 6, 5), toon(0x3f9a45), x + (k - 1) * 0.16, 0.4 + h, z).scale.y = 0.4; } },
  lantern(K, x, z, i) { K.add(new THREE.CylinderGeometry(0.05, 0.07, 2, 6), toon(0x3a2a2a), x, 1, z); const ln = K.add(new THREE.SphereGeometry(0.3, 10, 8), basic(0xff5a4a), x, 2.15, z); ln.scale.y = 1.15; K.add(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 8), toon(0xf2c230), x, 2.52, z); K.fx.push((t) => { ln.material.color.setHex(Math.sin(t * 2 + i) > 0.9 ? 0xffb84d : 0xff5a4a); }); },
  lotus(K, x, z) { K.add(new THREE.CylinderGeometry(0.7, 0.7, 0.05, 12), toon(0x4fae5a), x, 0.04, z); for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2, p = K.add(new THREE.SphereGeometry(0.26, 6, 5), toon(0xff9fc4), x + Math.cos(a) * 0.2, 0.32, z + Math.sin(a) * 0.2); p.scale.set(0.5, 1.2, 0.5); p.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); } K.add(new THREE.SphereGeometry(0.14, 8, 6), toon(0xffe18a), x, 0.36, z); },
  terrace(K, x, z) { K.add(new THREE.ConeGeometry(0.6, 1.3, 10), toon(0xe0c24a), x, 0.65, z); K.add(new THREE.TorusGeometry(0.33, 0.035, 4, 12), toon(0x9a7a3a), x, 0.75, z).rotation.x = Math.PI / 2; },
  island(K, x, z, i) { K.add(new THREE.CylinderGeometry(0.04, 0.04, 2.1, 5), toon(0xffffff), x, 1.05, z); K.add(new THREE.ConeGeometry(1.0, 0.5, 8), toon(i % 2 ? 0xff7a59 : 0x3fb0c9), x, 2.2, z); K.add(new THREE.BoxGeometry(0.5, 0.08, 1.1), toon(i % 2 ? 0x3fb0c9 : 0xff7a59), x, 0.25, z + 0.3); },
  desert(K, x, z) { K.add(new THREE.CylinderGeometry(0.3, 0.2, 0.45, 10), toon(0xb8623a), x, 0.22, z); K.add(new THREE.CapsuleGeometry(0.17, 0.6, 3, 8), toon(0x4f9a4a), x, 0.95, z); K.add(new THREE.SphereGeometry(0.09, 6, 5), toon(0xff7a9a), x, 1.5, z); },
  ice(K, x, z, i) { for (let k = 0; k < 3; k++) K.add(new THREE.ConeGeometry(0.22 - k * 0.04, 1.4 - k * 0.4, 5), basic(k ? 0xbfe6ff : 0xeafaff, { transparent: true, opacity: 0.9 }), x + (k - 1) * 0.28, (1.4 - k * 0.4) / 2, z + (k % 2) * 0.2); },
  volcano(K, x, z, i) { const r = K.add(new THREE.DodecahedronGeometry(0.5, 0), toon(0x2a2224), x, 0.3, z); r.scale.y = 0.7; const em = K.add(new THREE.SphereGeometry(0.16, 8, 6), basic(0xff7a1f), x, 0.62, z); K.fx.push((t) => { em.scale.setScalar(1 + Math.sin(t * 3 + i) * 0.25); }); },
  space(K, x, z, i) { K.add(new THREE.CylinderGeometry(0.3, 0.38, 0.2, 10), toon(0x3a4488), x, 0.1, z); const o = K.add(new THREE.SphereGeometry(0.22, 10, 8), basic(i % 2 ? 0x7fe3ff : 0xc59bff), x, 0.9, z); K.fx.push((t) => { o.position.y = 0.9 + Math.sin(t * 1.5 + i) * 0.18; }); },
  neon(K, x, z, i) { K.add(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6), toon(0x1a1838), x, 0.9, z); for (let k = 0; k < 3; k++) K.add(new THREE.TorusGeometry(0.2, 0.035, 5, 14), basic([0xff5ad1, 0x5ad1ff, 0xffe18a][(i + k) % 3]), x, 0.6 + k * 0.5, z).rotation.x = Math.PI / 2; },
  candy(K, x, z, i) { const c = [0xff5e7a, 0x5ad1ff, 0xffd23f, 0x7dff9a][i % 4]; K.add(new THREE.CylinderGeometry(0.04, 0.04, 1.3, 5), toon(0xffffff), x, 0.65, z); const d = K.add(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 16), toon(c), x, 1.6, z); d.rotation.z = Math.PI / 2; K.add(new THREE.TorusGeometry(0.24, 0.04, 4, 12), toon(0xffffff), x + 0.08, 1.6, z).rotation.y = Math.PI / 2; },
  mushroom(K, x, z, i) { const c = [0x7dff9a, 0x5ad1ff, 0xff9fd6][i % 3]; K.add(new THREE.CylinderGeometry(0.1, 0.14, 0.7, 7), toon(0xf4ead8), x, 0.35, z); K.add(new THREE.SphereGeometry(0.45, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), basic(c), x, 0.65, z).scale.y = 0.65; },
  castle(K, x, z, i) { K.add(new THREE.CylinderGeometry(0.06, 0.08, 1.7, 6), toon(0x5a3d22), x, 0.85, z); K.add(new THREE.CylinderGeometry(0.16, 0.1, 0.2, 8), toon(0x3a3a46), x, 1.75, z); const f = K.add(new THREE.ConeGeometry(0.15, 0.45, 6), basic(0xff8a1f), x, 2.05, z); K.fx.push((t) => { f.scale.y = 1 + Math.sin(t * 9 + i * 2) * 0.2; }); },
  sakura(K, x, z) { const st = toon(0xb8bcc8); K.add(new THREE.BoxGeometry(0.5, 0.2, 0.5), st, x, 0.1, z); K.add(new THREE.CylinderGeometry(0.1, 0.12, 0.8, 6), st, x, 0.6, z); K.add(new THREE.BoxGeometry(0.46, 0.36, 0.46), basic(0xfff0c9), x, 1.18, z); const rf = K.add(new THREE.ConeGeometry(0.46, 0.3, 4), st, x, 1.5, z); rf.rotation.y = Math.PI / 4; },
  ocean(K, x, z, i) { const c = toon([0xff7a9a, 0xffa94d, 0xc59bff][i % 3]); for (let k = 0; k < 4; k++) { const a = k * 1.6 + i, b = K.add(new THREE.CapsuleGeometry(0.07, 0.6 + (k % 2) * 0.3, 3, 6), c, x + Math.cos(a) * 0.14, 0.45, z + Math.sin(a) * 0.14); b.rotation.set(Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4); } const sf = K.add(new THREE.CircleGeometry(0.22, 5), toon(0xffd23f), x + 0.5, 0.03, z + 0.3); sf.rotation.x = -Math.PI / 2; },
};
// ---- court of the maps: all geometry, no painted texture
const courtLineY = .042;
function mapCourt(K, o) {
  const g = K.g, hex = (c) => parseInt(String(c).slice(1), 16), W = S.DBL_W, L = S.HALF_L, flat = (w, d, mat, x, y, z) => { const m = K.add(new THREE.PlaneGeometry(w, d), mat, x, y, z); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; return m; };
  const slab = K.add(new THREE.BoxGeometry(W * 2 + 3.4, 0.06, L * 2 + 3.4), toon(o.edge), 0, 0, 0); slab.receiveShadow = true;
  flat(W * 2 + 3.1, L * 2 + 3.1, lambert(hex(o.runoff)), 0, 0.032, 0);
  const c0 = hex(o.court), bands = 8, bl = L * 2 / bands;                     // playing surface in mown bands
  for (let i = 0; i < bands; i++) flat(W * 2, bl, lambert(shadeHex(c0, i % 2 ? -0.07 : 0.05)), 0, 0.036, -L + bl * (i + 0.5));
  for (const sd of [-1, 1]) flat(W * 2, S.SHORT_LINE, lambert(shadeHex(c0, -0.16)), 0, 0.038, sd * S.SHORT_LINE / 2);   // the fore-court between the short service lines
  const lm = basic(hex(o.line)), T = 0.055, ln = (x1, z1, x2, z2) => flat(Math.abs(x2 - x1) + T, Math.abs(z2 - z1) + T, lm, (x1 + x2) / 2, courtLineY, (z1 + z2) / 2);
  ln(-W, -L, W, -L); ln(-W, L, W, L); ln(-W, -L, -W, L); ln(W, -L, W, L); ln(-S.HALF_W, -L, -S.HALF_W, L); ln(S.HALF_W, -L, S.HALF_W, L);
  for (const sd of [-1, 1]) { ln(-W, sd * S.SHORT_LINE, W, sd * S.SHORT_LINE); ln(-W, sd * (L - S.LONG_SERVE), W, sd * (L - S.LONG_SERVE)); ln(0, sd * S.SHORT_LINE, 0, sd * L); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.add(new THREE.CylinderGeometry(0.16, 0.16, 0.012, 14), basic(hex(o.line)), sx * (W + 1.3), 0.04, sz * (L + 1.3));   // corner dots of the run-off
  // net: a wire grid (one line mesh), tape on top, a band down each side
  const nw = W * 2 + 0.16, top = S.NET_H, bot = S.NET_H - 0.76, pts = [];
  for (let x = -nw / 2; x <= nw / 2 + 1e-6; x += 0.085) pts.push(x, bot, 0, x, top, 0);
  for (let y = bot; y <= top + 1e-6; y += 0.076) pts.push(-nw / 2, y, 0, nw / 2, y, 0);
  const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.add(new THREE.LineSegments(ng, new THREE.LineBasicMaterial({ color: 0x1c2030, transparent: true, opacity: 0.75 })));
  K.add(new THREE.BoxGeometry(nw, 0.085, 0.03), basic(0xffffff), 0, top - 0.04, 0); K.add(new THREE.BoxGeometry(nw, 0.025, 0.02), basic(0xffffff), 0, bot, 0);
  const pm = toon(o.post), pd = toon(shadeHex(o.post, -0.35));
  for (const sd of [-1, 1]) { const x = sd * (nw / 2 + 0.07); K.add(new THREE.BoxGeometry(0.04, 0.78, 0.035), basic(0xffffff), sd * nw / 2, top - 0.39, 0);
    const post = K.add(new THREE.BoxGeometry(0.1, top + 0.05, 0.1), pm, x, (top + 0.05) / 2, 0); post.castShadow = true; K.add(new THREE.BoxGeometry(0.13, 0.12, 0.13), pd, x, top - 0.25, 0);
    K.add(new THREE.OctahedronGeometry(0.085, 0), basic(0xffffff), x, top + 0.14, 0); K.add(new THREE.BoxGeometry(0.5, 0.07, 0.5), pd, x, 0.065, 0); K.add(new THREE.BoxGeometry(0.34, 0.07, 0.34), pm, x, 0.135, 0); }
  // umpire's high chair: slanted legs, round seat, curved back, rungs on the far side (the seat position is what the umpire model sits on)
  const ux = W + 1.3, um = toon(0xf4ead8), ud = toon(o.post), u = new THREE.Group(); u.position.set(ux - 0.16, 0, 0); g.add(u);   // the umpire model sits a little toward the court from the seat point, so the chair is built round where its body really is
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const lg = K.add(new THREE.CylinderGeometry(0.03, 0.04, 1.46, 6), um, dx * 0.3, 0.7, dz * 0.3, u); lg.rotation.set(-dz * 0.09, 0, dx * 0.09); lg.castShadow = true; }   // feet apart, tops meeting under the seat
  K.add(new THREE.CylinderGeometry(0.36, 0.36, 0.07, 16), ud, 0, 1.4, 0, u).castShadow = true;
  const bk = K.add(new THREE.CylinderGeometry(0.37, 0.37, 0.62, 16, 1, true, -1.15, 2.3), toon(o.post, { side: THREE.DoubleSide }), 0, 1.74, 0, u); bk.rotation.y = Math.PI / 2;
  const rim = K.add(new THREE.TorusGeometry(0.37, 0.028, 6, 18, 2.3), um, 0, 2.05, 0, u); rim.rotation.set(Math.PI / 2, 0, -1.15);   // rail along the top of the back
  for (const sd of [-1, 1]) K.add(new THREE.BoxGeometry(0.34, 0.04, 0.05), um, 0.0, 1.62, sd * 0.36, u);                                   // arm rests
  for (let i = 0; i < 4; i++) { const y = 0.28 + i * 0.3, off = 0.366 - (y / 1.46) * 0.132; K.add(new THREE.CylinderGeometry(0.02, 0.02, off * 2, 5), um, -off, y, 0, u).rotation.x = Math.PI / 2; }   // rungs run between the two court-side legs, following their slant
  g.userData.seat = { x: ux, y: 1.43 };
  return [];
}
// ---- crowd of the maps: round little spectators, two instanced meshes (body, head), hopping more when the rally is exciting
function mapCrowd(g, seats, fill) {
  const used = seats.filter(() => Math.random() < fill), n = used.length, cols = [0xff8f6b, 0x5ad1ff, 0xffd23f, 0x7dff9a, 0xc59bff, 0xff9fd6, 0xffffff, 0xffb84d];
  const body = new THREE.InstancedMesh(new THREE.SphereGeometry(0.25, 10, 8), new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: toonGrad }), n);
  const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.19, 10, 8), new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: toonGrad }), n);
  const d = new THREE.Object3D(), col = new THREE.Color(), ph = used.map(() => Math.random() * 6.28), tall = used.map(() => 0.85 + Math.random() * 0.35), skin = [0xffe0c4, 0xf4c8a0, 0xd9a878, 0xfff0e0];
  for (let i = 0; i < n; i++) { body.setColorAt(i, col.setHex(cols[Math.floor(Math.random() * cols.length)])); head.setColorAt(i, col.setHex(skin[i % skin.length])); }
  g.add(body, head);
  const place = (t, ex) => { for (let i = 0; i < n; i++) { const st = used[i], hop = Math.max(0, Math.sin(t * (3 + ex * 5) + ph[i])) * (0.04 + ex * 0.22), y = st[1] + hop;
      d.position.set(st[0], y + 0.26 * tall[i], st[2]); d.rotation.set(0, st[3], Math.sin(t * 2 + ph[i]) * 0.06); d.scale.set(1, 1.15 * tall[i], 0.9); d.updateMatrix(); body.setMatrixAt(i, d.matrix);
      d.position.y = y + 0.62 * tall[i]; d.scale.set(1, 1, 1); d.updateMatrix(); head.setMatrixAt(i, d.matrix); }
    body.instanceMatrix.needsUpdate = true; head.instanceMatrix.needsUpdate = true; };
  place(0, 0);
  return (t, excite) => place(t, excite || 0);
}
// three rows of benches along both sides and behind the far end; returns the seats for the crowd
function mapBenches(K, col) {
  const seats = [], wood = toon(col), leg = toon(shadeHex(col, -0.35));
  for (let r = 0; r < 3; r++) { const y = 0.45 + r * 0.55;
    for (const sd of [-1, 1]) { const x = sd * (8.7 + r * 1.0); K.add(new THREE.BoxGeometry(0.8, 0.14, 21), wood, x, y, 0); K.add(new THREE.BoxGeometry(0.5, y, 20.4), leg, x + sd * 0.1, y / 2, 0); for (let z = -10; z <= 10; z += 0.8) seats.push([x, y + 0.07, z, sd < 0 ? Math.PI / 2 : -Math.PI / 2]); }
    const z = -(11.2 + r * 1.0); K.add(new THREE.BoxGeometry(14, 0.14, 0.8), wood, 0, y, z); K.add(new THREE.BoxGeometry(13.6, y, 0.5), leg, 0, y / 2, z - 0.1); for (let x = -6.6; x <= 6.6; x += 0.8) seats.push([x, y + 0.07, z, 0]); }
  return seats;
}
function buildMap(g, id) {
  const C = MAP_CFG[id] || MAP_CFG.bamboo, K = mapKit(g);
  ground(g, null, C.ground, 320);
  const flags = mapCourt(K, { runoff: C.court[0], court: C.court[1], line: C.court[2], edge: C.court[3], post: C.court[4] });
  const seats = mapBenches(K, C.bench);
  for (const p of C.props) MAP_PROPS[p](K);
  { const ed = MAP_EDGE[id]; let n = 0; if (ed) { for (const sd of [-1, 1]) for (const z of [-9.3, -6.6, -3.9, 3.9, 6.6, 9.3]) ed(K, sd * 7.75, z, n++); for (const x of [-5.4, -2.7, 0, 2.7, 5.4]) ed(K, x, -10.25, n++); } }
  { const ed = MAP_EDGE[id]; let n = 0; if (ed) for (const sd of [-1, 1]) for (const z of [-11, -6.5, -2, 2.5, 7]) {   // the same props, three times the size, behind the benches
      const bg = new THREE.Group(); bg.position.set(sd * 13.4, 0, z); bg.scale.setScalar(3); g.add(bg); ed({ g: bg, fx: K.fx, add: (geo, mat, x, y, zz) => K.add(geo, mat, x, y, zz, bg) }, 0, 0, n++); } }
  for (const f of K.fx) venueFx.push(f);
  return { bg: C.sky, fog: [C.sky, C.fog[0], C.fog[1]], flags, crowd: mapCrowd(g, seats, 0.85), light: { hemi: C.hemi, sun: [C.sun[0], C.sun[1]], pos: C.sun[2] } };
}
const VENUE_BUILD = {}; for (const id in MAP_CFG) VENUE_BUILD[id] = (g) => buildMap(g, id);

let venue = null;
function setVenue(idx, force) {
  if (venue && venue.idx === idx && !force) return;
  if (venue) { scene.remove(venue.group); disposeTree(venue.group); }
  venueFx.length = 0;
  const v = S.VENUES[idx] || S.VENUES[0];
  const group = new THREE.Group();
  const info = VENUE_BUILD[v.id](group);
  scene.add(group);
  scene.background = new THREE.Color(info.bg);
  scene.fog = new THREE.Fog(info.fog[0], info.fog[1], info.fog[2]);
  const L = info.light;
  hemi.color.setHex(L.hemi[0]); hemi.groundColor.setHex(L.hemi[1]); hemi.intensity = L.hemi[2];
  sun.color.setHex(L.sun[0]); sun.intensity = L.sun[1]; sun.position.set(L.pos[0], L.pos[1], L.pos[2]);
  venue = Object.assign({ idx, group }, info);
  venue.seat = group.userData.seat || null;
  // ceiling parts above the court (lamps, trusses) get hidden when a high camera looks down through them
  group.updateMatrixWorld(true);
  const wp = new THREE.Vector3();
  venue.overhead = []; venue.beams = []; venue.endStands = [];
  group.traverse((o) => { if (o.userData.endStand) venue.endStands.push(o); });
  group.traverse((o) => { if (o.userData.beam) venue.beams.push(o); });
  group.traverse((o) => { if (o.isMesh) { o.getWorldPosition(wp); if (wp.y > 9 && Math.abs(wp.x) < 20 && Math.abs(wp.z) < 30) venue.overhead.push({ o, y: wp.y }); } });
  mergeStaticVenue(venue);
}
// Venue props that never move are drawn together: meshes with the same parent and material become one mesh (hundreds fewer draw calls).
// Left alone: instanced crowds, anything the venue's own animation moves (found by running it at two times), ceiling parts and
// other objects the camera code shows / hides one by one.
function mergeStaticVenue(v) {
  const skip = new Set(), all = [];
  const ohY = new Map(); for (const it of v.overhead) ohY.set(it.o, it.y);   // ceiling parts merge only with parts at the same height (they are hidden by height)
  for (const k of ['beams', 'endStands', 'flags']) for (const o of v[k] || []) if (o && o.isObject3D) o.traverse((c) => skip.add(c));
  v.group.traverse((o) => { if (o.isMesh) all.push(o); });
  const sig = (o) => o.position.x + ',' + o.position.y + ',' + o.position.z + ',' + o.quaternion.x + ',' + o.quaternion.y + ',' + o.quaternion.z + ',' + o.scale.x + ',' + o.scale.y + ',' + o.visible + ',' + (o.geometry.attributes.position ? o.geometry.attributes.position.version : 0) + ',' + o.material.uuid;
  const run = (t) => { try { for (const f of venueFx) f(t, 0.016); if (v.crowd) v.crowd(t, 0.5); if (v.extra) v.extra(t, 0.016, { x: 0.6, z: 0.3 }); } catch (e) { /* probe only */ } };
  run(3.1); const s0 = all.map(sig); run(3.47); all.forEach((o, i) => { o.quaternion.setFromEuler(o.rotation); if (sig(o) !== s0[i]) skip.add(o); });
  const buckets = new Map();
  for (const o of all) {
    const g = o.geometry;
    if (o.isInstancedMesh || o.isSkinnedMesh || skip.has(o) || o.children.length || !o.visible || Array.isArray(o.material) || !g.attributes.position || !g.attributes.normal || g.morphAttributes.position) continue;
    o.updateMatrix(); if (o.matrix.determinant() <= 0) continue;
    const key = o.parent.uuid + '|' + o.material.uuid + '|' + (g.attributes.uv ? 1 : 0) + (g.attributes.color ? 1 : 0) + (o.castShadow ? 1 : 0) + (o.receiveShadow ? 1 : 0) + (o.userData.isOutline ? 1 : 0) + (o.frustumCulled ? 1 : 0) + '|' + o.renderOrder + '|' + o.layers.mask + '|' + (ohY.has(o) ? 'oh' + Math.round(ohY.get(o) * 2) : '');
    if (!buckets.has(key)) buckets.set(key, []); buckets.get(key).push(o);
  }
  const p = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const first = list[0], hasUv = !!first.geometry.attributes.uv, hasCol = !!first.geometry.attributes.color, colSize = hasCol ? first.geometry.attributes.color.itemSize : 3;
    if (hasCol && list.some((o) => o.geometry.attributes.color.itemSize !== colSize)) continue;
    const pos = [], nor = [], uv = [], col = [];
    for (const o of list) {
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, P = g.attributes.position, N = g.attributes.normal;
      nm.getNormalMatrix(o.matrix);
      for (let i = 0; i < P.count; i++) {
        p.fromBufferAttribute(P, i).applyMatrix4(o.matrix); pos.push(p.x, p.y, p.z);
        p.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.push(p.x, p.y, p.z);
        if (hasUv) uv.push(g.attributes.uv.getX(i), g.attributes.uv.getY(i));
        if (hasCol) for (let c = 0; c < colSize; c++) col.push(g.attributes.color.array[i * colSize + c]);
      }
      if (g !== o.geometry) g.dispose();
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); mg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    if (hasUv) mg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (hasCol) mg.setAttribute('color', new THREE.Float32BufferAttribute(col, colSize));
    const mm = new THREE.Mesh(mg, first.material);
    mm.castShadow = first.castShadow; mm.receiveShadow = first.receiveShadow; mm.renderOrder = first.renderOrder; mm.frustumCulled = first.frustumCulled; mm.layers.mask = first.layers.mask;
    mm.userData.noOutline = true; if (first.userData.isOutline) mm.userData.isOutline = true;
    first.parent.add(mm);
    if (ohY.has(first)) v.overhead.push({ o: mm, y: Math.min(...list.map((o) => ohY.get(o))) });
    for (const o of list) { o.parent.remove(o); o.geometry.dispose(); }
  }
  v.overhead = v.overhead.filter((it) => it.o.parent);
}

// ================================================================ characters
// chibi athletes: big head, sparkly eyes, team jersey + shorts, sneakers, sweatband
const numTexCache = new Map();
function jerseyNumberTex(n, col) {
  const key = n + ':' + col;
  if (numTexCache.has(key)) return numTexCache.get(key);
  const t = canvasTex(128, 128, (g) => {
    g.font = '900 92px Nunito, Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.lineWidth = 12; g.strokeStyle = col; g.strokeText(String(n), 64, 70);
    g.fillStyle = '#ffffff'; g.fillText(String(n), 64, 70);
  });
  keepTex.add(t); numTexCache.set(key, t); return t;
}
const stringTex = canvasTex(64, 64, (g) => {
  g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 2;
  for (let i = 4; i < 64; i += 8) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 64); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(64, i); g.stroke(); }
});
keepTex.add(stringTex);
// white towel grip with a spiral wrap
const gripTex = canvasTex(32, 64, (g, w, h) => {
  g.fillStyle = '#f7f4ef'; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(120,110,105,.55)'; g.lineWidth = 3;
  for (let y = -32; y < h + 32; y += 10) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + 14); g.stroke(); }
});
keepTex.add(gripTex);
const gripMat = new THREE.MeshToonMaterial({ color: 0xffffff, map: gripTex, gradientMap: toonGrad });
cachedMats.add(gripMat);
function shadeHex(hex, k) {
  const c = new THREE.Color(hex);
  if (k < 0) c.lerp(new THREE.Color(0x1a1530), -k); else c.lerp(new THREE.Color(0xffffff), k);
  return c.getHex();
}
// ---- arm poses. x = swing forward(-)/back(+) from hanging down; z = out(+)/across(-) (mirrored per side)
const POSE = {
  ready:  { s: [-0.77, 0.32], e: [-1.36, 0.34], w: -0.61 },  // racket up in front-side of the head, face to the net
  runReady: { s: [-.77, .58], e: [-1.36, .34], w: -.61 },
  cockHi: { s: [-2.84, -0.09], e: [-1.06, 0.5], w: -1.64 },  // elbow high, racket dropped behind the back
  hitHi:  { s: [-2.8, 0.18], e: [0.02, -0.16], w: -0.05 },   // full stretch above the head
  follHi: { s: [-1.21, -0.7], e: [-0.11, 0.05], w: 0.06 },   // whips down across the body
  cockLo: { s: [1.52, 0.43], e: [-0.9, 0.29], w: 1.74 },     // racket drawn back, head up
  hitLo:  { s: [-0.87, 0.12], e: [-0.18, 0.16], w: -0.68 },  // underarm contact out in front
  follLo: { s: [-2.18, -0.64], e: [-0.14, 0.23], w: -0.51 }, // finishes up over the other shoulder
  dive:   { s: [-2.9, 0.3], e: [-0.05, 0], w: 0.1 },         // reaching over the head = straight ahead once lying flat
  cheer:  { s: [-3.13, 0.19], e: [0.09, 0.04], w: -0.12 },
  serve:  { s: [-0.64, 0.42], e: [-0.95, 0.12], w: 0.12 },  // underhand address beside the free paw
};
const FREE = {
  rest: { s: [-0.3, 0.3], e: [-0.9, 0], w: 0 },
  holdPenguin: { s: [-1.52, .24], e: [-.40, .04], w: 0 },
  holdPanda: { s: [-1.55, .18], e: [-.50, 0], w: 0 },
  holdHelmet: { s: [-1.52, .32], e: [-.40, 0], w: 0 },
  hold: { s: [-1.52, .38], e: [-.40, .08], w: 0 },
  up:   { s: [-2.6, 0.3], e: [-0.2, 0], w: 0 },              // non-racket arm points at the shuttle
  dive: { s: [-2.7, 0.35], e: [-0.1, 0], w: 0 },
};
SPAnim.init({ POSE, FREE, setArm: (...a) => setArm(...a) });
// pose round: [racket arm, free arm] extra shoulder abduction (rad) of the idle arms, so the forearms stand clear of the torso and of
// what is worn on it (ready stance of the receiver, rally idle). '_' = every other character.
const TT_SASH = { fox: [0.4, 0.09], sheep: [0.56, 0], unicorn: [0.63, 0, 0.005] };   // pz02: [slope, back lift, extra stand-off] of the sash where the usual one (0.63, 0) ran through the tail root / shorts (fox) or the wool collar (sheep)
const TT_BRANCH = { panda: [0.6, 1, 0, 0], fox: [0.15, 1, -1, 0.5], duck: [0.6, 1, 0, 0], sheep: [0.45, 1, 0, 0], unicorn: [0.45, 1, 1, 0.25, 0.012], dragon: [0.6, 1, -1, 0] };   // pz02: the peach branch where it is laid back on the sash: [lean out (rad), size, steps along the sash, lean back (rad), stand-off from the body (m)]
const READY_OUT = { _: [0, 0.08], bear: [0, 0.16], panda: [0.02, 0.2], otter: [0, 0.16], fox: [0, 0.2] };
const mixPose = (a, b, t) => ({ s: [lerp(a.s[0], b.s[0], t), lerp(a.s[1], b.s[1], t)], e: [lerp(a.e[0], b.e[0], t), lerp(a.e[1], b.e[1], t)], w: lerp(a.w, b.w, t) });
// mid-height (side-arm drive) swing, fitted like the others
POSE.cockMid = { s: [-3.38, 0.84], e: [-0.4, -0.37], w: -0.51 };   // racket back at shoulder height
POSE.hitMid = { s: [-2.06, 0.57], e: [-0.25, 0.05], w: 0.19 };     // racket out to the side, level with the shoulder
POSE.follMid = { s: [-2.24, -0.53], e: [0.05, -0.27], w: 0.05 };   // carries across in front of the body
// which swing fits a contact height (m): overhead, side-arm or underarm
const swingType = (h) => (h > 1.35 ? 'hi' : h > 0.85 ? 'mid' : 'lo');
// racket swing over k = 0..1: 0..0.12 take-back, 0.12..0.38 swing in, contact at k = 0.38, then follow-through
function swingPose(type, k) {
  if (type === true) type = 'hi'; else if (type === false) type = 'lo';
  const C = type === 'hi' ? POSE.cockHi : type === 'mid' ? POSE.cockMid : POSE.cockLo;
  const H = type === 'hi' ? POSE.hitHi : type === 'mid' ? POSE.hitMid : POSE.hitLo;
  const Fo = type === 'hi' ? POSE.follHi : type === 'mid' ? POSE.follMid : POSE.follLo;
  if (k < 0.12) return type !== 'lo' ? mixPose(POSE.ready, C, k / 0.12) : C;   // low shots/serves start from the drawn-back racket
  if (k < 0.38) return mixPose(C, H, (k - 0.12) / 0.26);
  if (k < 0.8) return mixPose(H, Fo, (k - 0.38) / 0.42);
  return mixPose(Fo, POSE.ready, (k - 0.8) / 0.2);
}
// keep the racket above the floor: if any part of it would dip below, bend the wrist up until it clears
const guardV = new THREE.Vector3();
function floorGuard(mdl) {
  mdl.root.updateMatrixWorld(true);
  const lowY = () => { let mn = 9; for (const y of [-0.4, -0.6, -0.71, -0.86]) mn = Math.min(mn, mdl.wrist.localToWorld(guardV.set(0, y, 0)).y); return mn; };
  let y = lowY();
  for (let i = 0; i < 10 && y < 0.06; i++) {
    const w0 = mdl.wrist.rotation.x; let bd = 0, by = -9;
    for (const d of [0.22, -0.22]) { mdl.wrist.rotation.x = w0 + d; mdl.wrist.updateMatrixWorld(true); const yy = lowY(); if (yy > by) { by = yy; bd = d; } }
    mdl.wrist.rotation.x = w0 + bd; mdl.wrist.updateMatrixWorld(true); y = by;
  }
}
// rate 0 = snap
function setArm(mdl, which, p, rate, dt) {
  const sh = which === 'arm' ? mdl.arm : mdl.free, el = which === 'arm' ? mdl.armEl : mdl.freeEl, wr = which === 'arm' ? mdl.wrist : mdl.freeWr;
  const side = which === 'arm' ? mdl.h : -mdl.h;
  const go = (o, key, v) => { o.rotation[key] = rate ? damp(o.rotation[key], v, rate, dt) : v; };
  go(sh, 'x', p.s[0]); go(sh, 'z', p.s[1] * side); go(el, 'x', p.e[0]); go(el, 'z', p.e[1] * side); go(wr, 'x', p.w);
}

// Sample the shaft and the whole string bed in wrist space, including the outer rim.
const racketProbe = [];
for (let y = -.17; y >= -.53; y -= .04) racketProbe.push(new THREE.Vector3(0, y, 0));
for (const radius of [0, .5, 1]) {
  const count = radius ? 16 : 1;
  for (let i = 0; i < count; i++) {
    const angle = 2 * Math.PI * i / count;
    racketProbe.push(new THREE.Vector3(.15 * radius * Math.cos(angle), -.71 + .205 * radius * Math.sin(angle), 0));
  }
}
const inverseSkull = new THREE.Matrix4(), inverseTorso = new THREE.Matrix4();
const racketPoint = new THREE.Vector3(), bodyPoint = new THREE.Vector3();
function racketClearsBody(mdl, margin = .031) {
  mdl.wrist.updateWorldMatrix(true, false);
  for (const local of racketProbe) {
    racketPoint.copy(local).applyMatrix4(mdl.wrist.matrixWorld);
    if (racketPoint.y < .042 ||
        bodyPoint.copy(racketPoint).applyMatrix4(inverseSkull).lengthSq() < (.342 + margin) ** 2 ||
        bodyPoint.copy(racketPoint).applyMatrix4(inverseTorso).lengthSq() < (.27 + margin) ** 2) return false;
  }
  return true;
}
function swivelRacketArm(mdl) {
  // Rotate around the line from the shoulder to the string centre to keep the contact point fixed.
  const shoulder = mdl.arm, start = shoulder.quaternion.clone();
  const axis = mdl.wrist.localToWorld(new THREE.Vector3(0, -.71, 0));
  shoulder.parent.worldToLocal(axis).sub(shoulder.position).normalize();
  const turn = new THREE.Quaternion();
  for (let step = 1; step <= 6; step++) {
    for (const direction of [mdl.h, -mdl.h]) {
      turn.setFromAxisAngle(axis, direction * step * Math.PI / 10);
      shoulder.quaternion.copy(start).premultiply(turn);
      if (racketClearsBody(mdl)) return true;
    }
  }
  shoulder.quaternion.copy(start);
  return false;
}
// Pivot the stance around the racket shoulder. The hitting arm keeps its world pose,
// including both the height and position of the strings at contact.
function turnAwayFromRacket(mdl, team) {
  const root = mdl.root, origin = root.position.clone(), yaw = root.rotation.y;
  const hinges = [mdl.arm, mdl.armEl, mdl.wrist].map(joint => ({
    joint, pivot: joint.getWorldPosition(new THREE.Vector3()),
    world: joint.getWorldQuaternion(new THREE.Quaternion()), local: joint.quaternion.clone()
  }));
  const worldY = new THREE.Vector3(0, 1, 0), inverseParent = new THREE.Quaternion();
  function sync() {
    mdl.skull.updateWorldMatrix(true, false); mdl.gear.torso.updateWorldMatrix(true, false);
    inverseSkull.copy(mdl.skull.matrixWorld).invert(); inverseTorso.copy(mdl.gear.torso.matrixWorld).invert();
  }
  // Lean at the waist on the axis joining waist and shoulder. Both joint centres
  // stay fixed, allowing an overhead stroke to pass the side of the head.
  const chest = mdl.rig.chest, chestStart = chest.quaternion.clone();
  const leanAxis = chest.parent.worldToLocal(hinges[0].pivot.clone()).sub(chest.position).normalize();
  for (let k = 1; k <= 5; k++) for (const sign of [mdl.h, -mdl.h]) {
    chest.quaternion.setFromAxisAngle(leanAxis, sign * k * .13).multiply(chestStart);
    mdl.arm.parent.getWorldQuaternion(inverseParent).invert();
    mdl.arm.quaternion.copy(inverseParent).multiply(hinges[0].world);
    sync();
    if (racketClearsBody(mdl)) return true;
  }
  chest.quaternion.copy(chestStart); mdl.arm.quaternion.copy(hinges[0].local);
  for (let k = 1; k <= 9; k++) {
    for (const sign of [mdl.h,-mdl.h]) {
      const angle = sign * k * Math.PI / 12;
      for (const {joint, pivot, world, local} of hinges) {
        root.rotation.y = yaw + angle;
        root.position.copy(origin).sub(pivot).applyAxisAngle(worldY,angle).add(pivot);
        if (root.position.z * S.sgn(team) < .50 || root.position.distanceToSquared(origin) > .36 ** 2) continue;
        joint.parent.getWorldQuaternion(inverseParent).invert();
        joint.quaternion.copy(inverseParent).multiply(world);
        sync();
        if (racketClearsBody(mdl)) return true;
        joint.quaternion.copy(local);
      }
    }
  }
  root.rotation.y = yaw; root.position.copy(origin);
  const target = mdl.wrist.localToWorld(new THREE.Vector3(0,-.71,0));
  const tip = new THREE.Vector3(), turn = new THREE.Quaternion();
  // Keep an overhead contact beside the head with a short lateral step. Turning
  // a joint around world up changes only the horizontal coordinates of the tip.
  for (let k = 1; k <= 8; k++) for (const sign of [mdl.h, -mdl.h]) {
    turn.setFromAxisAngle(worldY,k * sign * Math.PI / 12);
    for (const {joint,world,local} of hinges) {
      root.position.copy(origin);
      joint.parent.getWorldQuaternion(inverseParent).invert();
      joint.quaternion.copy(inverseParent).multiply(turn).multiply(world);
      mdl.wrist.localToWorld(tip.set(0,-.71,0));
      root.position.x += target.x - tip.x; root.position.z += target.z - tip.z;
      if (root.position.z * S.sgn(team) > .50 && root.position.distanceToSquared(origin) < .40 ** 2) {
        sync();
        if (racketClearsBody(mdl)) return true;
      }
      joint.quaternion.copy(local);
    }
  }
  root.position.copy(origin);
  // For a shuttle coming straight at the face, open the stance and meet it
  // beside the body. Keep the sole height and solve the original tip position.
  const shoulder = mdl.arm, ref = shoulder.getWorldPosition(new THREE.Vector3());
  const from = new THREE.Vector3(), to = new THREE.Vector3(), desired = new THREE.Vector3();
  const armRotation = new THREE.Quaternion(), fit = new THREE.Quaternion();
  for (const wristBend of [0, -.65, -1.2, -1.8]) {
    for (const elbowBend of [-.35, -1.35, -2.35]) {
      for (const sideAngle of [.7, 1.1, 1.55]) {
        root.position.copy(origin); root.rotation.y = yaw;
        shoulder.quaternion.identity(); mdl.armEl.rotation.set(elbowBend,0,0); mdl.wrist.rotation.set(wristBend,0,0);
        mdl.wrist.localToWorld(from.set(0,-.71,0)).sub(ref);
        const length = from.length();
        // At the apex of a jump the body can extend slightly to keep a high
        // smash beside the head. A grounded stroke keeps both feet planted.
        const lift = origin.y > .45 ? clamp(target.y-ref.y - .76*length,0,.22) : 0;
        const rise = target.y-ref.y-lift;
        if (Math.abs(rise) >= length) continue;
        const reach = Math.sqrt(length*length-rise*rise), az = yaw + mdl.h*sideAngle;
        to.set(Math.sin(az)*reach,rise,Math.cos(az)*reach);
        fit.setFromUnitVectors(from.normalize(),to.clone().normalize());
        shoulder.getWorldQuaternion(armRotation); shoulder.parent.getWorldQuaternion(inverseParent).invert();
        shoulder.quaternion.copy(inverseParent).multiply(fit).multiply(armRotation);
        desired.copy(ref).add(to).sub(origin);
        const targetYaw = Math.atan2(target.x-origin.x,target.z-origin.z);
        const delta = targetYaw - Math.atan2(desired.x,desired.z);
        root.rotation.y = yaw + delta; desired.applyAxisAngle(worldY,delta);
        root.position.x = target.x-desired.x; root.position.z = target.z-desired.z;
        root.position.y = origin.y + lift;
        if (root.position.z*S.sgn(team) < .55 || root.position.distanceToSquared(origin) > .55**2) continue;
        sync();
        if (racketClearsBody(mdl)) return true;
      }
    }
  }
  for (const {joint,local} of hinges) joint.quaternion.copy(local);
  root.rotation.y=yaw; root.position.copy(origin); sync();
  return false;
}
// With the feet planted, the elbow and wrist determine reach. Aim that chain
// at the contact, then roll it around the line of aim to pass beside the face.
function fitPlantedContact(mdl,target,margin=.014) {
  const nodes=[mdl.arm,mdl.armEl,mdl.wrist], saved=nodes.map(n=>n.quaternion.clone());
  const shoulder=mdl.arm, pivot=shoulder.getWorldPosition(new THREE.Vector3());
  const axis=target.clone().sub(pivot), reach=axis.length();if(reach<.001)return false;
  axis.divideScalar(reach);
  const parent=shoulder.parent.getWorldQuaternion(new THREE.Quaternion()), inv=parent.clone().invert();
  const tip=new THREE.Vector3(), aim=new THREE.Quaternion(), turn=new THREE.Quaternion();
  let best=.24, keep=null;
  for(const elbow of [-.3,-.8,-1.3,-1.8,-2.3]) for(const wrist of [0,-.65,.65,-1.2,1.2]){
    shoulder.quaternion.copy(saved[0]);mdl.armEl.rotation.set(elbow,0,0);mdl.wrist.rotation.set(wrist,0,0);
    mdl.wrist.localToWorld(tip.set(0,-.71,0)).sub(pivot);
    const gap=Math.abs(tip.length()-reach);if(gap>=best)continue;
    aim.setFromUnitVectors(tip.normalize(),axis).multiply(parent).multiply(saved[0]);
    for(const roll of [0,.6,-.6,1.2,-1.2,1.8,-1.8,2.5,-2.5,Math.PI]){
      turn.setFromAxisAngle(axis,roll);
      shoulder.quaternion.copy(inv).multiply(turn).multiply(aim);
      if(racketClearsBody(mdl,margin)){keep=nodes.map(n=>n.quaternion.clone());best=gap;break;}
    }
    if(best<.018)break;
  }
  nodes.forEach((n,i)=>n.quaternion.copy((keep||saved)[i]));return !!keep;
}
// Court markings are the highest playing surface. Check the finished pose, including secondary motion and gear.
function supportMatchPose(mdl) {
  mdl.root.updateMatrixWorld(true);
  let lowest = courtLineY;
  mdl.body.traverseVisible(mesh => {
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry, p = geometry.attributes.position;
    if (!p) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const {min, max} = geometry.boundingBox, e = mesh.matrixWorld.elements;
    const boxBottom = e[13] + e[1]*(e[1]<0 ? max.x : min.x) + e[5]*(e[5]<0 ? max.y : min.y) + e[9]*(e[9]<0 ? max.z : min.z);
    if (boxBottom >= lowest) return;
    for (let i = 0; i < p.count; i++) lowest = Math.min(lowest, e[1]*p.getX(i) + e[5]*p.getY(i) + e[9]*p.getZ(i) + e[13]);
  });
  if (lowest < courtLineY) {
    mdl.root.position.y += courtLineY - lowest;
    mdl.root.updateMatrixWorld(true);
  }
}
// servefix: ground the final serve-hold pose (soles on the floor, nothing visible under it) - see the hold in animateAthlete
function serveGround(mdl) {
  mdl.root.updateMatrixWorld(true);
  let sole = Infinity;
  for (const foot of mdl.feet) { const e = foot.matrixWorld.elements, p = foot.userData.solePoints; for (let j = 0; j < p.length; j += 3) sole = Math.min(sole, e[1]*p[j] + e[5]*p[j+1] + e[9]*p[j+2] + e[13]); }
  if (sole < .022) mdl.root.position.y += .022 - sole;
  supportMatchPose(mdl);
}
// servefix: keep the racket (shaft, head rim) off the court while the serve release owns the arm: bend wrist / elbow / shoulder by the step that lifts it most
const serveRim = [[0,-.4,0],[0,-.56,0],[.11,-.64,0],[-.11,-.64,0],[.125,-.71,0],[-.125,-.71,0],[.11,-.78,0],[-.11,-.78,0],[0,-.87,0]];
function serveFloor(mdl) {
  const lowY = () => { mdl.arm.updateMatrixWorld(true); let mn = 9; for (const p of serveRim) mn = Math.min(mn, mdl.wrist.localToWorld(guardV.set(p[0], p[1], p[2])).y); return mn; };
  let y = lowY();
  for (let i = 0; i < 16 && y < courtLineY + .035; i++) {
    let best = null, by = y;
    for (const j of [mdl.wrist, mdl.armEl, mdl.arm]) for (const d of [.2, -.2]) { const r0 = j.rotation.x; j.rotation.x = r0 + d; const yy = lowY(); if (yy > by) { by = yy; best = [j, d]; } j.rotation.x = r0; }
    if (!best) break;
    best[0].rotation.x += best[1]; y = by;
  }
  mdl.arm.updateMatrixWorld(true);
}
function guardMatchPose(mdl, team, contact, previousArm, dt) {
  mdl.root.updateMatrixWorld(true);
  // The ankle is rigid. Check the final pose, after the movement and stroke layers.
  let sole = Infinity;
  for (const foot of mdl.feet) {
    const e = foot.matrixWorld.elements, p = foot.userData.solePoints;
    for (let j = 0; j < p.length; j += 3)
      sole = Math.min(sole, e[1]*p[j] + e[5]*p[j+1] + e[9]*p[j+2] + e[13]);
  }
  if (sole < .022) { mdl.root.position.y += .022 - sole; mdl.root.updateMatrixWorld(true); }
  inverseSkull.copy(mdl.skull.matrixWorld).invert();
  inverseTorso.copy(mdl.gear.torso.matrixWorld).invert();
  const needsClearance = !racketClearsBody(mdl) && !swivelRacketArm(mdl);
  let clearAtContact=false;
  if (needsClearance && contact) {
    const root=mdl.root, origin=root.position.clone(), yaw=root.rotation.y;
    const target=mdl.wrist.localToWorld(new THREE.Vector3(0,-.71,0));
    clearAtContact=fitPlantedContact(mdl,target) || turnAwayFromRacket(mdl,team);
    // Match travel and facing already have their own interpolation. Keep a
    // one-frame reach adjustment local to the upper body.
    if (root.rotation.y!==yaw || root.position.distanceToSquared(origin)>1e-8) {
      root.rotation.y=yaw;root.position.copy(origin);
      mdl.skull.updateWorldMatrix(true,false);mdl.gear.torso.updateWorldMatrix(true,false);
      inverseSkull.copy(mdl.skull.matrixWorld).invert();inverseTorso.copy(mdl.gear.torso.matrixWorld).invert();
      clearAtContact=racketClearsBody(mdl);
    }
  }
  if (needsClearance && !clearAtContact) {
    const joints = [mdl.arm, mdl.armEl, mdl.wrist], start = joints.map(j => j.quaternion.clone());
    // Extend toward the racket side with a soft elbow. Preserve as much of the stroke as clears the body.
    const targets = [new THREE.Quaternion().setFromEuler(new THREE.Euler(-.55, 0, mdl.h * 1.45)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-.24, 0, 0)), new THREE.Quaternion()];
    const blend = t => joints.forEach((j,i) => j.quaternion.copy(start[i]).slerp(targets[i], t));
    blend(1);
    if (racketClearsBody(mdl)) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 7; i++) {
        const mid = (lo + hi) / 2; blend(mid);
        if (racketClearsBody(mdl)) hi = mid; else lo = mid;
      }
      blend(hi);
    }
  }
  // A different clearance solution can be valid on two adjacent frames. Follow
  // the previous arm pose into it while retaining clearance and the hit frame.
  // Limiter state: the pose it is heading for (armWant), the nearest it has been to it (armGap), for how long it has made no
  // progress toward an unchanged pose (armStall) and the way out it is on (armEscape: 0 none, 1 out to the racket
  // side, 2 straight to the wanted pose). Cleared on every frame the limiter is not engaged.
  const armWant = mdl.armWant, armGap = mdl.armGap, armStall = mdl.armStall || 0, armEscape = mdl.armEscape || 0;
  mdl.armWant = null; mdl.armGap = 0; mdl.armStall = 0; mdl.armEscape = 0;
  if (!contact && previousArm && dt > 0) {
    const joints = [mdl.arm,mdl.armEl,mdl.wrist];
    const angle = Math.max(...joints.map((j,i)=>previousArm[i].angleTo(j.quaternion)));
    if (angle > 11 * dt) {
      const target = joints.map(j=>j.quaternion.clone());
      const set = u=>joints.forEach((j,i)=>j.quaternion.copy(previousArm[i]).slerp(target[i],u));
      const step=11*dt/angle; set(step);
      // A wanted pose that does not move (serve address, ready) can be refused on every frame: the racket then stayed
      // behind the back through the point pause and the serve. Same pose as a frame ago and no nearer than before: count it.
      const still = !!armWant && Math.max(...target.map((q,i)=>q.angleTo(armWant[i]))) < .01;
      const gap = joints.reduce((sum,j,i)=>sum+previousArm[i].angleTo(target[i]), 0);   // all three joints: a detour moves one of them away
      mdl.armWant = target; mdl.armGap = gap;
      // (.6 rad: a serve address that only clears the body through a shoulder detour rests up to .3 rad short of it - leave that)
      if (still && gap > .6 && gap > armGap - .5) { mdl.armStall = armStall + dt; mdl.armGap = armGap; }   // armGap: nearest so far
      mdl.armEscape = armEscape || (mdl.armStall > .2 ? 1 : 0);
      if (mdl.armEscape) {
        // Swing out to the racket side first, then go to the wanted pose (11 rad/s both ways: no pop).
        if (mdl.armEscape === 1) {
          const side = [new THREE.Quaternion().setFromEuler(new THREE.Euler(-.55, 0, mdl.h * 1.45)),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(-.24, 0, 0)), new THREE.Quaternion()];
          const away = Math.max(...joints.map((j,i)=>previousArm[i].angleTo(side[i])));
          if (away > 11 * dt) joints.forEach((j,i)=>j.quaternion.copy(previousArm[i]).slerp(side[i], 11 * dt / away));
          else mdl.armEscape = 2;
        }
      }
      else if (!racketClearsBody(mdl)) {
        // Walk around the obstruction. Jumping straight to the next clear
        // endpoint used to flip a backhand follow-through across the player.
        const shoulder=joints[0], proposed=shoulder.quaternion.clone();
        let clear=false;
        for (const amount of [.10,.20,.30]) {
          for (const axis of ['z','x','y']) {
            for (const side of [mdl.h,-mdl.h]) {
              shoulder.quaternion.copy(proposed);
              shoulder.rotation[axis]+=side*amount;
              if (racketClearsBody(mdl)) {clear=true;break;}
            }
            if (clear) break;
          }
          if (clear) break;
        }
        if (!clear) {
          set(0);
          if (!racketClearsBody(mdl,.014) && !swivelRacketArm(mdl)) {
            // The torso can turn between frames during preparation. Start the
            // detour from the displayed chest as well as the displayed arm.
            const chest=mdl.rig.chest, nextChest=chest.quaternion.clone();
            chest.quaternion.copy(previousArm[3]);
            mdl.skull.updateWorldMatrix(true,false); mdl.gear.torso.updateWorldMatrix(true,false);
            inverseSkull.copy(mdl.skull.matrixWorld).invert(); inverseTorso.copy(mdl.gear.torso.matrixWorld).invert();
            if (!racketClearsBody(mdl,.014) && !swivelRacketArm(mdl)) {
              // Try a small elbow bend as well as the shoulder before changing
              // branches. On a forehand lift the shoulder alone can be blocked.
              let escaped=false;
              for (const bend of [-.22,.22,-.42,.42]) {
                for (const raise of [-.28,0,.28]) {
                  for (const side of [0,.28,-.28]) {
                    set(step); mdl.armEl.rotation.x+=bend; mdl.arm.rotation.x+=raise; mdl.arm.rotation.z+=side;
                    if(racketClearsBody(mdl,.014)){escaped=true;break;}
                  }
                  if(escaped)break;
                }
                if(escaped)break;
              }
              if (!escaped) { chest.quaternion.copy(nextChest); set(1); }
            }
          }
        }
      }
    }
  }
}

// supportMatchPose supplies up-to-date world matrices at the final rendered height.
function netDepth(meshes, sg, clearance) {
    const halfWidth = S.DBL_W + .10, bottom = S.NET_H - .78, top = S.NET_H + .0025;
    for (let i = 0; i < meshes.length; i++) {
      const mesh = meshes[i], geometry = mesh.geometry;
      const box = netBox.copy(geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
      if (box.max.x < -halfWidth || box.min.x > halfWidth || box.max.y < bottom || box.min.y > top ||
          (sg > 0 ? box.min.z : -box.max.z) >= clearance) continue;
      const positions = geometry.attributes.position;
      let crossesEdge = false;
      for (let j = 0; j < positions.count; j++) {
        const p = netVertices[j].fromBufferAttribute(positions, j).applyMatrix4(mesh.matrixWorld);
        p.z *= sg;
        if (Math.abs(p.x) <= halfWidth && p.y >= bottom && p.y <= top) clearance = Math.min(clearance, p.z);
        else crossesEdge = true;
      }
      if (!crossesEdge) continue;
      const index = geometry.index, count = index ? index.count : positions.count;
      for (let j = 0; j < count; j += 3) {
        const a = netVertices[index ? index.getX(j) : j];
        const b = netVertices[index ? index.getX(j + 1) : j + 1];
        const c = netVertices[index ? index.getX(j + 2) : j + 2];
        if (Math.min(a.z, b.z, c.z) < clearance)
          clearance = Math.min(clearance, netTriangleDepth(a, b, c, halfWidth, bottom, top));
      }
    }
  return clearance;
}

// Each trial turns the hitting shoulder about the court vertical. This retains the
// height of the stroke while steering its follow-through along the tape.
const netUp = new THREE.Vector3(0, 1, 0), netAxis = new THREE.Vector3();
const netParent = new THREE.Quaternion(), netStartPose = new THREE.Quaternion();
const netRotation = new THREE.Quaternion();
function steerFromNet(mdl, sg, threshold) {
  const shoulder = mdl.arm;
  netStartPose.copy(shoulder.quaternion);
  shoulder.parent.getWorldQuaternion(netParent);
  netAxis.copy(netUp).applyQuaternion(netParent.invert());
  inverseSkull.copy(mdl.skull.matrixWorld).invert();
  inverseTorso.copy(mdl.gear.torso.matrixWorld).invert();
  function pose(turn) {
    shoulder.quaternion.copy(netStartPose).premultiply(netRotation.setFromAxisAngle(netAxis, turn));
    shoulder.updateWorldMatrix(true, true);
  }
  function clear(turn) {
    pose(turn);
    return netDepth(mdl.netRacket, sg, threshold) >= threshold && racketClearsBody(mdl);
  }
  // Prefer continuity on successive frames, and the smaller deflection when possible.
  const side = mdl.netTurnSide || mdl.h;
  for (const angle of [.15, .32, .52, .78, 1.04, 1.37, 1.75, 2.20, 2.70]) {
    for (const sign of [side, -side]) {
      if (!clear(sign * angle)) continue;
      let lo = 0, hi = angle;
      for (let pass = 0; pass < 4; pass++) {
        const mid = (lo + hi) / 2;
        if (clear(sign * mid)) hi = mid; else lo = mid;
      }
      pose(sign * hi);
      mdl.netTurnSide = sign;
      return true;
    }
  }
  pose(0);
  return false;
}

function guardNet(mdl, team, dt, contact) {
  const sg = S.sgn(team), margin = .050;
  const step = Math.min(.01, .6 * Math.max(0, dt));
  let clearance = .12;
  if (Math.abs(mdl.root.position.z) < 2.5) {
    clearance = netDepth(mdl.netRacket, sg, clearance);
    const threshold = margin - mdl.netOffset - step;
    if (clearance < threshold) {
      if (steerFromNet(mdl, sg, threshold)) clearance = netDepth(mdl.netRacket, sg, .12);
    }
    clearance = netDepth(mdl.netOther, sg, clearance);
  }
  const lead = clamp(2 * ((mdl.netClearance ?? clearance) - clearance), 0, .04);
  mdl.netClearance = clearance;
  const target = Math.max(0, margin + lead - clearance);
  mdl.netOffset += clamp(target - mdl.netOffset, -step, step);
  mdl.root.position.z += sg * mdl.netOffset;
}

// Clip a rendered triangle to the four edges of the net before measuring signed Z.
// A triangle clipped by four planes has at most seven vertices (plus boundary ties).
const netBox = new THREE.Box3(), netVertices = [];
const netClipBuffers = Array.from({length: 2}, () => Array.from({length: 8}, () => new THREE.Vector3()));
function netTriangleDepth(a, b, c, halfWidth, bottom, top) {
  let src = netClipBuffers[0], dst = netClipBuffers[1], count = 3;
  src[0].copy(a); src[1].copy(b); src[2].copy(c);
  for (let side = 0; side < 4; side++) {
    const axis = side < 2 ? 'x' : 'y';
    const limit = side === 0 ? -halfWidth : side === 1 ? halfWidth : side === 2 ? bottom : top;
    const sign = side % 2 === 0 ? 1 : -1;
    let n = 0, prev = src[count - 1], d0 = sign * (prev[axis] - limit);
    for (let i = 0; i < count; i++) {
      const curr = src[i], d1 = sign * (curr[axis] - limit);
      if ((d0 < 0 && d1 > 0) || (d0 > 0 && d1 < 0))
        dst[n++].lerpVectors(prev, curr, d0 / (d0 - d1));
      if (d1 >= 0) dst[n++].copy(curr);
      prev = curr; d0 = d1;
    }
    if (!n) return Infinity;
    const swap = src; src = dst; dst = swap; count = n;
  }
  let depth = Infinity;
  for (let i = 0; i < count; i++) depth = Math.min(depth, src[i].z);
  return depth;
}

// per-species build: overall size, body / head proportions, leg length (lift), snout and eye style
// torso/sq are sphere scales; lift raises the hips (longer legs, negative = stubby legs); headY nudges the head
const SHAPES = {
  cat:     { size: 1.0,  torso: [0.95, 1.08, 0.86], head: 1.2,  sq: [1.1, 0.92, 0.98],  lift: 0,     snout: 'cat',     eye: 'big',    whiskers: true },
  bunny:   { size: 1.0,  torso: [0.84, 1.14, 0.8],  head: 1.04, sq: [1.04, 1.06, 0.95], lift: 0.08,  snout: 'bunny',   eye: 'big',    foot: 1.25 },
  bear:    { size: 1.12, torso: [1.26, 1.1, 1.1],   head: 1.12, sq: [1.14, 0.95, 1.0],  lift: 0,     snout: 'muzzle',  eye: 'dot',    belly: true },
  panda:   { size: 1.1,  torso: [1.32, 1.04, 1.15], head: 1.2,  sq: [1.14, 0.98, 1.0],  lift: -0.02, snout: 'muzzle',  eye: 'big',    belly: true },
  fox:     { size: 0.98, torso: [0.88, 1.08, 0.82], head: 1.1,  sq: [1.04, 0.92, 1.0],  lift: 0.03,  snout: 'pointed', eye: 'fierce', bigEars: 1.35, darkPaws: 0x4a3428 },
  frog:    { size: 0.95, torso: [1.15, 0.95, 1.0],  head: 1.12, sq: [1.2, 0.82, 1.0],  lift: -0.05, headY: -0.1, snout: 'frog', eye: 'frog' },
  penguin: { size: 0.93, torso: [1.22, 1.24, 1.05], head: 1.0,  sq: [1.0, 0.98, 1.0],   lift: -0.07, headY: -0.05, snout: 'beak', eye: 'big', webbed: true, belly: true },
  duck:    { size: 0.88, torso: [1.1, 1.05, 1.0],   head: 1.08, sq: [1.0, 1.0, 1.0],    lift: -0.06, snout: 'bill',    eye: 'big',    webbed: true },
  hamster: { size: 0.85, torso: [1.22, 0.95, 1.1],  head: 1.24, sq: [1.15, 0.95, 1.05], lift: -0.08, headY: 0.005, snout: 'hamster', eye: 'big', pouches: true },
  dog:     { size: 1.0,  torso: [1.0, 1.08, 0.9],   head: 1.14, sq: [1.06, 0.97, 1.0],  lift: 0.01,  snout: 'muzzle',  eye: 'big',    spot: true },
  sheep:   { size: 1.0,  torso: [1.16, 1.05, 1.0],  head: 1.08, sq: [1.0, 1.0, 1.0],    lift: 0,     snout: 'sheep',   eye: 'big',    wool: true },
  koala:   { size: 0.97, torso: [1.1, 1.0, 1.0],    head: 1.24, sq: [1.18, 0.98, 1.0],  lift: -0.03, snout: 'koala',   eye: 'sleepy' },
  tiger:   { size: 1.06, torso: [1.12, 1.08, 0.95], head: 1.15, sq: [1.12, 0.95, 0.98], lift: 0.01,  snout: 'muzzle',  eye: 'fierce', armStripes: true, whiskers: true },
  otter:   { size: 0.97, torso: [0.86, 1.32, 0.84], head: 1.0,  sq: [1.12, 0.86, 1.0],  lift: 0,     snout: 'otter',   eye: 'dot',    whiskers: true },
  unicorn: { size: 1.03, torso: [0.92, 1.12, 0.86], head: 1.06, sq: [0.95, 1.02, 1.02], lift: 0.05,  snout: 'horse',   eye: 'big' },
  dragon:  { size: 1.08, torso: [1.15, 1.12, 1.0],  head: 1.1,  sq: [1.04, 0.95, 1.06], lift: 0.02,  snout: 'dragon',  eye: 'fierce', belly: true },
};
// ---- roster v2: the house style. Per character: iris colour, lid tilt, mouth shape, kit accent / pattern, head and wrist
// gear, and `marks(k)`: its own markings / species features, built from a few toon primitives.
//   k = { H (head-space mesh), U (upper-body mesh), dab (flat patch on the skull), toon, basic, noOL, mBody, mBelly, mDark, tc, ty, tz, h, col }
const LOOKS = {
  cat:     { iris: 0x86c45c, lid: 0,  mouth: 'philtrum', accent: 0xffd76a, kit: 'sash',    gear: 'bandana', wrist: 'tape', tailRings: true, earW: 1.5, cheek: [0.215, -0.052, 0.272],
    marks: (k) => { const m = k.toon(shadeHex(k.col.body, -0.45));   // tabby: three forehead stripes above the band, two per cheek
      for (const i of [-1, 0, 1]) k.stripe([i * 0.11, 0.31, 0.06], [i * 0.07, 0.215, 0.25], 0.042, m);
      for (const sd of [-1, 1]) for (let q = 0; q < 2; q++) k.stripe([sd * 0.37, 0.07 - q * 0.08, -0.02], [sd * 0.285, 0.05 - q * 0.06, 0.19], 0.04, m); } },
  bunny:   { iris: 0xb02f7c, irisLo: 0xe884bd, lid: 0, mouth: 'bun',      accent: 0xfff0d8, kit: 'sleeves', gear: 'band',     wrist: 'band', splay: true,
    marks: (k) => { k.patch(0, -0.105, 0.28, 0.17, 0.115, k.toon(0xffffff), { bulge: 0.08 }); } },   // white muzzle on sand fur
  bear:    { iris: 0xd9902f, lid: 0,  mouth: 'smile',     accent: 0xf0dcb4, kit: 'plain',   gear: 'band',   wrist: 'double', smallEars: 0.085,
    marks: (k) => {   // moon-bear chest crescent
      const cr = k.U(new THREE.TorusGeometry(0.16, 0.034, 6, 16, Math.PI), k.mBelly, 0, k.tc + 0.27 * k.ty - 0.03, 0.05); cr.rotation.set(Math.PI / 2 + 0.5, 0, Math.PI); cr.scale.z = 0.6; k.noOL(cr); } },
  panda:   { iris: 0x8fc866, lid: 0,  mouth: 'smile',        accent: 0x6fbf5b, kit: 'side',    gear: 'leaf', wrist: 'band', cheek: [0.165, -0.12, 0.274] },
  fox:     { iris: 0xe39a2a, lid: -0.1, mouth: 'smirk',    accent: 0x3b2a24, kit: 'sash',    gear: 'none',   wrist: 'double', earW: 1.3, earDip: 0x3b2a24, mouthR: 0.034, mouthT: 0.006,
    marks: (k) => { k.patch(0, -0.19, 0.24, 0.44, 0.14, k.mBelly, { bulge: 0.03, rings: 5, seg: 32 });   // one white lower-face mask
      const tf = k.U(new THREE.SphereGeometry(0.1, 16, 12), k.mBelly, 0, k.tc + 0.27 * k.ty - 0.14, 0.235 * k.tz); tf.scale.set(1.3, 0.85, 0.4); k.noOL(tf); } },   // white chest ruff
  frog:    { iris: 0xf0b429, lid: 0,  mouth: 'frog',     accent: 0xff9d3c, kit: 'plain',   gear: 'none',    wrist: 'band', pads: 0xff9d3c, eyeX: 0.215, badgeY: -0.085,
    marks: (k) => {
      const bk = k.H(new THREE.SphereGeometry(0.2, 12, 8), k.toon(shadeHex(k.col.body, -0.22)), 0, 0.12, -0.14); bk.scale.set(1.2, 0.7, 0.9); k.noOL(bk);
      for (const sd of [-1, 1]) { const ns = k.H(new THREE.SphereGeometry(0.012, 6, 4), k.mDark, sd * 0.035, 0.065, 0.325); ns.scale.set(1, 0.8, 0.5); k.noOL(ns); } } },
  penguin: { iris: 0x9cc4e4, lid: 0, mouth: 'none',     accent: 0xffd23f, kit: 'side',    gear: 'none',    wrist: 'band',
    marks: (k) => { const m = k.toon(0xffd23f);   // crest: three rounded feather tufts fanning outward from the outer brow
      for (const sd of [-1, 1]) for (let i = 0; i < 3; i++) { const a = 0.3 + i * 0.42, len = 0.1 - i * 0.012, dir = new THREE.Vector3(sd * Math.cos(a), Math.sin(a), -0.3).normalize();
        const f = k.H(new THREE.SphereGeometry(len, 10, 8), m, sd * 0.215 + dir.x * len * 0.75, 0.15 + dir.y * len * 0.75, 0.17 + dir.z * len * 0.75); f.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); f.scale.set(0.34, 1, 0.3); }
      const sm = k.H(new THREE.TorusGeometry(0.034, 0.0065, 4, 10, Math.PI * 0.7), k.mDark, 0, -0.112, 0.318); sm.rotation.z = Math.PI * 1.15; sm.rotation.x = -0.2; k.noOL(sm); } },   // small smile under the beak
  duck:    { iris: 0xf0c24a, lid: 0, mouth: 'none',     accent: 0xffffff, kit: 'sleeves', gear: 'none',    wrist: 'tape', headCol: 0x2a9d7f, bill: 0xd9b23a,
    marks: (k) => { const teal = k.toon(0x2a9d7f);
      k.band(-0.7, 0.13, k.toon(0xffffff));   // white neck ring low on the head, where it shows
      const curl = k.H(new THREE.TorusGeometry(0.05, 0.02, 5, 12, Math.PI * 1.4), teal, 0.02, 0.36, -0.02); curl.rotation.set(0, Math.PI / 2, 0.4);
      const tc2 = k.U(new THREE.TorusGeometry(0.045, 0.018, 5, 12, Math.PI * 1.5), teal, 0, 0.44, -0.27 * k.tz - 0.1); tc2.rotation.y = Math.PI / 2;
      const sm = k.H(new THREE.TorusGeometry(0.04, 0.007, 4, 12, Math.PI * 0.7), k.toon(0x163f33), 0, -0.14, 0.297); sm.rotation.z = Math.PI * 1.15; sm.rotation.x = 0.35; k.noOL(sm); } },   // small smile line under the bill
  hamster: { iris: 0x6a4a3a, lid: 0, mouth: 'smile',      accent: 0xffe6c4, kit: 'plain',   gear: 'band', wrist: 'band', smallEars: 0.078, noHem: true, badgeY: -0.085,
    marks: (k) => { const m = k.toon(shadeHex(k.col.body, -0.2)), parts = [];   // fur tuft
      for (const i of [-1, 0, 1]) { const t = k.H(new THREE.ConeGeometry(0.036, 0.13 - Math.abs(i) * 0.025, 6), m, i * 0.04, 0.345, 0.04); t.rotation.set(0.3, 0, -i * 0.5); parts.push(t); } k.fuse(parts, m); } },
  dog:     { iris: 0xb9772e, lid: 0,  mouth: 'open',    accent: 0x9a6638, kit: 'side',    gear: 'bandana',    wrist: 'tape',
    marks: (k) => { k.patch(0.17 * k.h, 0.275, 0.02, 0.12, 0.085, k.toon(k.col.earCol), { rot: 0.5 * k.h }); } },   // caramel crown patch (the eye patch is on the other side)
  sheep:   { iris: 0xe0a63a, lid: 0,  mouth: 'smile',     accent: 0xcfa77a, kit: 'sleeves', gear: 'none',     wrist: 'band', eyeX2: 0.11, cheek: [0.14, -0.1, 0.3],
    marks: (k) => { const horn = k.toon(0xcdbb9c);
      for (const sd of [-1, 1]) {   // smooth curled ram horns: tapered spiral tube, closed at both ends, root buried in the wool
        const args = [0.115, 0.055, 0.05, 0.006, Math.PI / 2 - 0.35, -Math.PI - 0.5, 0.075];
        const hn = k.H(hornGeo(...args, 0), horn, sd * 0.4, 0.09, 0.0); hn.rotation.y = Math.PI / 2; hn.scale.z = sd; k.noOL(hn);
        const ol = new THREE.Mesh(hornGeo(...args, 0.011), OUTLINE); ol.userData.noOutline = true; ol.userData.isOutline = true; ol.userData.ownGeo = true; hn.add(ol); } } },
  koala:   { iris: 0x45c4c9, lid: 0,  mouth: 'smile',     accent: 0x7fbf6a, kit: 'side',    gear: 'none',    wrist: 'band', badgeY: -0.085,
    marks: (k) => { const lf = k.toon(0x9fc4ad); k.patch(0, -0.2, 0.26, 0.2, 0.1, k.toon(0xffffff), { bulge: 0.05, seg: 28 });   // soft white chin patch
      // eucalyptus sprig tucked by the ear: a thin twig with round grey-green coin leaves
      const tw = k.H(new THREE.CapsuleGeometry(0.008, 0.2, 2, 6), k.toon(0x8a6a52), -0.2, 0.325, 0.13); tw.rotation.z = 1.05; k.noOL(tw);
      for (const [x, y, r] of [[-0.3, 0.4, 0.034], [-0.245, 0.315, 0.04], [-0.19, 0.365, 0.04]]) { const l = k.H(new THREE.SphereGeometry(r, 12, 8), lf, x, y, 0.14); l.scale.z = 0.28; } } },
  tiger:   { iris: 0x6fd0d8, lid: -0.12, mouth: 'open',    accent: 0x2b2220, kit: 'sash',    gear: 'band', wrist: 'double',
    marks: (k) => { const parts = [], wm = k.toon(0xffffff);   // two small symmetric fangs at the top of the open mouth
      for (const sd of [-1, 1]) { const f = k.H(new THREE.ConeGeometry(0.011, 0.03, 5), wm, sd * 0.032, -0.113, 0.4); f.rotation.x = Math.PI; parts.push(f); } k.fuse(parts, wm);
} },
  otter:   { iris: 0xe6b450, lid: 0, mouth: 'smile',    accent: 0xffd9c2, kit: 'plain',   gear: 'goggles', wrist: 'band', noHem: true,
    marks: (k) => { const face = k.H(new THREE.SphereGeometry(0.25, 22, 14), k.mBelly, 0, -0.08, 0.12); face.scale.set(1.22, 0.78, 0.86); } },
  unicorn: { iris: 0xa06bd6, lid: 0, mouth: 'smile',    accent: 0xc5a3ff, kit: 'sleeves', gear: 'none',     wrist: 'band', muzzle: 0xf3cfe6,
    marks: (k) => {   // forelock: three separate pastel locks falling to one side, behind the horn
      for (const [x, y, z, r, rz, col] of [[-0.1, 0.325, 0.1, 0.075, 0.35, 0xff9fd6], [-0.19, 0.275, 0.14, 0.07, 0.8, 0x9fd8ff], [-0.26, 0.19, 0.14, 0.06, 1.2, 0xc5a3ff]]) { const l = k.H(new THREE.SphereGeometry(r, 12, 8), k.toon(col), x, y, z); l.scale.set(1.4, 0.66, 0.8); l.rotation.z = rz; }
      for (const sd of [-1, 1]) for (const [x, y, z, col] of [[0.3, 0.06, -0.17, 0x9fd8ff], [0.305, -0.06, -0.19, 0xffe18a], [0.27, -0.17, -0.2, 0xff9fd6]]) { const l = k.H(new THREE.SphereGeometry(0.07, 10, 8), k.toon(col), sd * x, y, z); l.scale.set(0.7, 1.2, 0.8); l.rotation.z = sd * 0.25; } } },   // mane tufts down the back of the head
  dragon:  { iris: 0xffc93c, lid: 0, mouth: 'none',     accent: 0xff8a6b, kit: 'hoop',    gear: 'none',    wrist: 'double', fin: 0xffc93c, horn: 0xe0c592,
    marks: (k) => { { const sm = k.H(new THREE.TorusGeometry(0.04, 0.008, 4, 12, Math.PI * 0.8), k.mDark, 0, -0.15, 0.44); sm.rotation.z = Math.PI * 1.1; sm.rotation.x = -0.25; k.noOL(sm); } const n = k.H(new THREE.ConeGeometry(0.03, 0.08, 10), k.toon(0xe0c592), 0, 0.02, 0.4); n.rotation.x = 0.9; k.noOL(n);
      for (let i = 0; i < 3; i++) { const f = k.cut(k.H(new THREE.ConeGeometry(0.04, 0.1, 3), k.toon(0xffc93c), 0, 0.36 - i * 0.05, 0.04 - i * 0.12)); f.rotation.x = -0.3 - i * 0.5; f.scale.x = 0.3; } } },
};
// tapered tube along a flat spiral (xy plane, drifting along z): smooth normals, closed tip; `grow` fattens it for the outline shell
function hornGeo(R0, R1, r0, r1, a0, a1, rise, grow) {
  const n = 22, m = 8, pos = [], nor = [], idx = [];
  const C = (t) => { const a = a0 + (a1 - a0) * t, R = R0 + (R1 - R0) * t; return new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, rise * t); };
  let T = null; const T0 = C(0.01).sub(C(0)).normalize();
  for (let i = 0; i <= n; i++) {
    const t = i / n, c = C(t), a = a0 + (a1 - a0) * t; T = C(Math.min(1, t + 0.01)).sub(C(Math.max(0, t - 0.01))).normalize();
    const B = T.clone().cross(new THREE.Vector3(Math.cos(a), Math.sin(a), 0)).normalize(), N = B.clone().cross(T), r = r0 + (r1 - r0) * t + grow;
    for (let j = 0; j < m; j++) { const p = j / m * Math.PI * 2, d = N.clone().multiplyScalar(Math.cos(p)).addScaledVector(B, Math.sin(p)); pos.push(c.x + d.x * r, c.y + d.y * r, c.z + d.z * r); nor.push(d.x, d.y, d.z); }
  }
  const tip = C(1).addScaledVector(T, r1 + grow); pos.push(tip.x, tip.y, tip.z); nor.push(T.x, T.y, T.z);
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * m + j, b = (i + 1) * m + j, c = i * m + (j + 1) % m, d = (i + 1) * m + (j + 1) % m; idx.push(a, c, b, c, d, b); }
  for (let j = 0; j < m; j++) idx.push(n * m + j, n * m + (j + 1) % m, (n + 1) * m);
  const root = C(0).addScaledVector(T0, -(r0 + grow) * 0.5); pos.push(root.x, root.y, root.z); nor.push(-T0.x, -T0.y, -T0.z);
  for (let j = 0; j < m; j++) idx.push((j + 1) % m, j, (n + 1) * m + 1);
  const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ge.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); ge.setIndex(idx); return ge;
}
// head gear (detachable group in head space). Bands are fitted to the skull: a cone frustum cut from the unit sphere,
// tilted back, inside a group squashed like the skull - so they follow the head, sit on the forehead and are never wider than it.
function buildHeadGear(kind, teamColor, accent, P, fy, at, worn = {}) {
  const gr = new THREE.Group(); gr.name = 'headGear'; if (kind === 'none') return gr;
  const mk = (geo, mat, x, y, z, par, ol) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); if (!ol) m.userData.noOutline = true; (par || gr).add(m); return m; };
  const team = toon(teamColor, { side: THREE.DoubleSide }), acc = toon(accent, { side: THREE.DoubleSide });
  const wf = P.wool ? 1.2 : 1, AX = [0.34 * P.sq[0] * wf, 0.34 * P.sq[1] * wf, 0.34 * P.sq[2] * wf];   // a woolly head: gear is fitted over the wool, not over the skull under it
  const fit = new THREE.Group(); fit.scale.set(AX[0], AX[1], AX[2]);
  const ring = (d, w, mat, off = 1.035, tilt = 0.14) => {
    if (!fit.parent) gr.add(fit);
    const rr = (y) => Math.sqrt(Math.max(0.01, 1 - y * y)) * off;
    const b = mk(new THREE.CylinderGeometry(rr(d + w / 2), rr(d - w / 2), w, 36, 1, true), mat, 0, d * Math.cos(tilt), -d * Math.sin(tilt), fit); b.rotation.x = -tilt; return b;
  };
  if (kind === 'bow') {   // two rounded lobes, a knot and two short tails, pinned beside the ear
    const bg = new THREE.Group(); gr.add(bg); bg.rotation.set(-0.3, 0.35, -0.45);
    if (at) bg.position.set(at[0] * P.sq[0] / 1.08, at[1] * fy, at[2] * P.sq[2] / 0.98); else bg.position.set(AX[0] * 0.45 * 1.08, AX[1] * 0.8 * 1.08, AX[2] * 0.4 * 1.08);
    const teamS = toon(teamColor), dk = toon(shadeHex(teamColor, -0.3));
    for (const sd of [-1, 1]) {
      const lobe = mk(new THREE.SphereGeometry(0.064, 12, 8), teamS, sd * 0.06, 0.005, 0, bg, true); lobe.scale.set(1.0, 0.78, 0.5); lobe.rotation.z = sd * 0.3;
      const tl = mk(new THREE.ConeGeometry(0.03, 0.085, 5), teamS, sd * 0.03, -0.05, -0.005, bg, true); tl.rotation.z = Math.PI + sd * 0.45; tl.scale.z = 0.5;
    }
    const kn = mk(new THREE.SphereGeometry(0.03, 10, 8), dk, 0, 0, 0.018, bg); kn.scale.set(0.85, 1.1, 0.8); return gr;
  }
  if (kind === 'leaf') { for (const [x, r] of [[0.3, -0.6], [0.34, -1.2]]) { const l = mk(new THREE.SphereGeometry(0.07, 8, 6), toon(0x6fbf5b), x * P.sq[0], 0.2 * fy, 0.12); l.scale.set(0.4, 1.4, 0.18); l.rotation.z = r; } return gr; }
  if (kind === 'goggles') {   // swim goggles pushed right up to the crown: flat dark oval lenses (no glint - they must not read as a
    // second pair of eyes), a bridge between them and a strap running down to the nape
    const strap = toon(0x2f3340, { side: THREE.DoubleSide }), rimM = toon(teamColor), lens = basic(0x1f2733);
    ring(0.34, 0.07, strap, 1.03, 0.62);
    const place = (x, y, z, lift) => { const d = new THREE.Vector3(x, y, z).normalize(), n = new THREE.Vector3(d.x / AX[0], d.y / AX[1], d.z / AX[2]).normalize();
      const gg = new THREE.Group(); gg.position.set(d.x * AX[0] * lift, d.y * AX[1] * lift, d.z * AX[2] * lift); gg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n); gr.add(gg); return gg; };
    for (const sd of [-1, 1]) {
      const gg = place(sd * 0.27, 0.82, 0.57, 1.07); gg.rotateZ(-sd * 0.2); gg.scale.set(1.3, 0.82, 1);
      mk(new THREE.TorusGeometry(0.056, 0.016, 6, 20), rimM, 0, 0, 0, gg);
      mk(new THREE.CircleGeometry(0.054, 20), lens, 0, 0, 0.004, gg);
    }
    const br = place(0, 0.83, 0.57, 1.09); mk(new THREE.CapsuleGeometry(0.013, 0.05, 2, 6), rimM, 0, 0, 0, br).rotation.z = Math.PI / 2;
    return gr;
  }
  if (kind === 'visor') {   // baseball cap: dome over the top of the head, button, band and a brim tipped down over the brow
    if (!fit.parent) gr.add(fit);
    const cap = new THREE.Group(); cap.rotation.x = -0.2; fit.add(cap);
    const dk = toon(shadeHex(teamColor, -0.28), { side: THREE.DoubleSide });
    mk(new THREE.SphereGeometry(1.06, 28, 10, 0, Math.PI * 2, 0, Math.acos(0.26)), team, 0, 0, 0, cap, true);
    mk(new THREE.CylinderGeometry(1.035, 1.05, 0.09, 32, 1, true), dk, 0, 0.3, 0, cap);
    mk(new THREE.SphereGeometry(0.1, 10, 8), acc, 0, 1.07, 0, cap);
    const front = mk(new THREE.SphereGeometry(1.075, 14, 8, -0.5, 1.0, 0.5, 0.72), acc, 0, 0, 0, cap); front.rotation.y = 0;
    const brim = mk(new THREE.CylinderGeometry(0.9, 0.9, 0.11, 28, 1, false, -1.05, 2.1), dk, 0, 0.375, 0.44, cap, true); brim.rotation.x = 0.2; brim.scale.z = 1.1;   // leaves the dome at its front edge (no strip of forehead between cap and brim)
    return gr;
  }
  if (kind === 'ninja') {   // hood over the top and back of the head, headband with a metal plate, two tails
    if (!fit.parent) gr.add(fit);
    const hood = new THREE.Group(); hood.rotation.x = -0.25; fit.add(hood);
    mk(new THREE.SphereGeometry(1.06, 28, 12, 0, Math.PI * 2, 0, Math.acos(0.12)), team, 0, 0, 0, hood, true);
    ring(0.47, 0.11, acc, 1.075, 0.2); mk(new THREE.BoxGeometry(0.42, 0.16, 0.06), toon(0xc9d2e0), 0, 0.5, 0.98, fit).rotation.x = -0.45;
    mk(new THREE.SphereGeometry(0.13, 8, 6), acc, 0.25, 0.3, -1.0, fit);
    for (const a of [0.4, 1.0]) { const t = mk(new THREE.ConeGeometry(0.1, 0.62, 4), acc, 0.42, 0.1, -1.04, fit); t.rotation.set(-0.5, 0, -a - 1.2); t.scale.z = 0.4; }
    return gr;
  }
  if (kind === 'straw' || kind === 'tricorn') {   // hats with a brim: straw hat (round brim, ribbon) / captain's hat (three-cornered brim, feather)
    if (!fit.parent) gr.add(fit);
    const hat = new THREE.Group(); hat.position.set(0, 0.6, -0.02); hat.rotation.x = -0.14; fit.add(hat);
    const dk = toon(shadeHex(teamColor, -0.2), { side: THREE.DoubleSide });
    if (kind === 'straw') {
      mk(new THREE.SphereGeometry(0.82, 22, 8, 0, Math.PI * 2, 0, Math.PI / 2), team, 0, 0, 0, hat, true).scale.y = 0.72;
      mk(new THREE.CylinderGeometry(1.5, 1.56, 0.06, 32), team, 0, 0.02, 0, hat, true);
      mk(new THREE.CylinderGeometry(0.84, 0.85, 0.17, 28, 1, true), acc, 0, 0.12, 0, hat);
      mk(new THREE.TorusGeometry(1.53, 0.035, 5, 32), dk, 0, 0.02, 0, hat).rotation.x = Math.PI / 2;
    } else {
      mk(new THREE.SphereGeometry(0.92, 22, 8, 0, Math.PI * 2, 0, Math.PI / 2), team, 0, 0, 0, hat, true).scale.set(1, 1.05, 1.05);   // tall crown, round brim folded up high at both sides
      mk(new THREE.CylinderGeometry(1.42, 1.48, 0.09, 32), team, 0, 0.03, 0, hat, true).scale.x = 0.9;
      for (const sd of [-1, 1]) { const rl = mk(new THREE.SphereGeometry(0.3, 12, 8), team, sd * 1.12, 0.36, 0, hat, true); rl.scale.set(0.45, 1.35, 3.9); rl.rotation.z = sd * 0.62;
        const tr = mk(new THREE.SphereGeometry(0.3, 12, 3, 0, Math.PI * 2, 0, Math.PI / 4), acc, 0, 0, 0, rl); tr.scale.setScalar(1.02); }
      mk(new THREE.CylinderGeometry(0.93, 0.95, 0.17, 24, 1, true), acc, 0, 0.14, 0, hat).scale.z = 1.05;
      mk(new THREE.SphereGeometry(0.17, 10, 8), acc, 0, 0.5, 0.92, hat, true);
      const fe = mk(new THREE.SphereGeometry(0.2, 10, 8), toon(0xe0303a), 0.5, 1.0, -0.2, hat, true); fe.scale.set(0.4, 2.2, 0.7); fe.rotation.set(-0.5, 0, -0.4);
    }
    return gr;
  }
  if (kind === 'wizard' || kind === 'cowboy' || kind === 'chef') {   // tall hats standing on the crown of the head
    if (!fit.parent) gr.add(fit);
    const hat = new THREE.Group(); hat.position.set(0, 0.6, -0.02); hat.rotation.x = -0.14; fit.add(hat);
    const dk = toon(shadeHex(teamColor, -0.25), { side: THREE.DoubleSide });
    if (kind === 'wizard') {      // wide brim, tall cone with a bent tip, gold band and a star
      mk(new THREE.CylinderGeometry(1.42, 1.48, 0.07, 32), team, 0, 0.02, 0, hat, true);
      mk(new THREE.CylinderGeometry(0.42, 0.86, 0.9, 20), team, 0, 0.47, 0, hat, true);
      const tip = mk(new THREE.ConeGeometry(0.42, 0.95, 16), team, 0.0, 1.28, -0.14, hat, true); tip.rotation.x = -0.42;
      mk(new THREE.CylinderGeometry(0.8, 0.87, 0.16, 24, 1, true), acc, 0, 0.14, 0, hat);
      mk(new THREE.CircleGeometry(0.17, 5), basic(0xfff3c4), 0, 0.5, 0.648, hat).rotation.set(-0.45, 0, Math.PI / 10);
    } else if (kind === 'cowboy') {   // creased crown, brim rolled up at both sides
      const cr = mk(new THREE.SphereGeometry(0.9, 22, 8, 0, Math.PI * 2, 0, Math.PI / 2), team, 0, 0, 0, hat, true); cr.scale.set(0.95, 1.25, 1.1);
      mk(new THREE.SphereGeometry(0.3, 10, 6), dk, 0, 1.1, 0, hat).scale.set(0.5, 0.35, 2.4);
      mk(new THREE.CylinderGeometry(1.5, 1.55, 0.07, 32), team, 0, 0.03, 0, hat, true).scale.x = 0.92;
      for (const sd of [-1, 1]) { const rl = mk(new THREE.SphereGeometry(0.3, 10, 8), team, sd * 1.3, 0.2, 0, hat, true); rl.scale.set(0.55, 0.75, 3.6); rl.rotation.z = sd * 0.5; }
      mk(new THREE.CylinderGeometry(0.8, 0.84, 0.15, 24, 1, true), acc, 0, 0.13, 0, hat).scale.z = 1.1;
      mk(new THREE.BoxGeometry(0.2, 0.15, 0.05), toon(0xf2c230), 0, 0.13, 0.93, hat);
    } else {                      // chef: white band and a puffy top
      mk(new THREE.CylinderGeometry(0.78, 0.8, 0.62, 24), team, 0, 0.26, 0, hat, true);
      mk(new THREE.SphereGeometry(0.98, 18, 12), team, 0, 0.92, 0, hat, true).scale.set(1, 0.62, 1);
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; mk(new THREE.SphereGeometry(0.42, 10, 8), team, Math.sin(a) * 0.68, 0.98, Math.cos(a) * 0.68, hat, true); }
      mk(new THREE.CylinderGeometry(0.81, 0.81, 0.05, 24, 1, true), acc, 0, 0.02, 0, hat);
    }
    return gr;
  }
  if (kind === 'beanie') {   // knitted cap pulled down over the head, thick rim and a pompom
    if (!fit.parent) gr.add(fit);
    const bn = new THREE.Group(); bn.rotation.x = -0.2; fit.add(bn);
    mk(new THREE.SphereGeometry(1.07, 28, 10, 0, Math.PI * 2, 0, Math.acos(0.34)), team, 0, 0, 0, bn, true);
    mk(new THREE.TorusGeometry(1.03, 0.13, 8, 30), acc, 0, 0.34, 0, bn, true).rotation.x = Math.PI / 2;
    mk(new THREE.SphereGeometry(0.24, 12, 10), acc, 0, 1.2, 0, bn, true);
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; mk(new THREE.SphereGeometry(0.07, 6, 5), acc, Math.sin(a) * 0.86, 0.66, Math.cos(a) * 0.86, bn); }
    return gr;
  }
  if (kind === 'diver') {   // dive mask over the eyes (two big lenses in one dark frame, strap round the head), snorkel from the mouth up past the ear
    if (!fit.parent) gr.add(fit);
    const fg = P.eye === 'frog', dk = toon(0x23232b, { side: THREE.DoubleSide }), ey = fg ? 0.86 : 0.06, lx = fg ? 0.5 : 0.34, lz = fg ? 0.78 : 0.99, sr = fg ? 1.0 : 1.03, hull = (m) => { m.userData.isOutline = true; return m; };
    const mask = new THREE.Group(); fit.add(mask);
    for (const sd of [-1, 1]) { const lg = new THREE.Group(); lg.position.set(sd * lx, ey, lz); lg.rotation.y = sd * 0.38; mask.add(lg);
      hull(mk(new THREE.CylinderGeometry(0.4, 0.42, 0.2, 24, 1, true), OUTLINE, 0, 0, -0.1, lg)).rotation.x = Math.PI / 2; mk(new THREE.CylinderGeometry(0.36, 0.38, 0.2, 24, 1, true), dk, 0, 0, -0.1, lg).rotation.x = Math.PI / 2;
      hull(mk(new THREE.TorusGeometry(0.33, 0.085, 6, 24), OUTLINE, 0, 0, 0, lg)); mk(new THREE.TorusGeometry(0.33, 0.06, 6, 24), team, 0, 0, 0.004, lg);
      const ln = mk(new THREE.CircleGeometry(0.33, 24), basic(0x8fe9ff, { transparent: true, opacity: 0.34, depthWrite: false }), 0, 0, 0.006, lg); ln.renderOrder = 2;
      const sh = mk(new THREE.PlaneGeometry(0.22, 0.045), basic(0xffffff, { transparent: true, opacity: 0.75, depthWrite: false }), -0.08, 0.13, 0.02, lg); sh.rotation.z = 0.6; sh.renderOrder = 3; }
    if (!fg) { const pg = new THREE.SphereGeometry(0.1, 14, 10); pg.scale(1.05, 1.05, 0.62); pg.type = 'BoxGeometry'; pg.parameters = { width: 0.2, height: 0.2, depth: 0.12 }; mk(pg, team, 0, ey - 0.14, lz + 0.07, mask, true); }   /* p183 */   /* p144: no nose pocket on the frog */   // nose pocket joining the two lenses
    const sy = fg ? 0.26 : ey; const st = mk(new THREE.TorusGeometry(sr, 0.075, 6, 40, Math.PI * 2 - (fg ? 0 : 1.3)), dk, 0, sy, 0, mask); st.rotation.set(Math.PI / 2, 0, Math.PI / 2 + 0.65);
    if (fg) for (const sd of [-1, 1]) { const a = new THREE.Vector3(sd * (lx + 0.3), ey - 0.22, lz - 0.2), b = new THREE.Vector3(sd * 0.8, sy, 0.62), d = new THREE.Vector3().subVectors(b, a), len = d.length(); const cn = mk(new THREE.CylinderGeometry(0.07, 0.07, len, 8), dk, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, mask, true); cn.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); }
    hull(mk(new THREE.TorusGeometry(sr, 0.1, 6, 40, Math.PI * 2 - (fg ? 0 : 1.3)), OUTLINE, 0, sy, 0, mask)).rotation.set(Math.PI / 2, 0, Math.PI / 2 + 0.65);
    if (worn.face) mask.rotation.x = fg ? -.78 : -.92;  // rest the dive mask above the separately equipped glasses
    const cv = new THREE.CatmullRomCurve3([[0.1, -0.4, 1.03], [0.5, -0.4, 0.95], [0.95, -0.22, 0.45], [1.1, 0.3, 0.12], [1.1, 0.9, 0.05], [1.08, 1.3, 0.05]].map((q) => new THREE.Vector3(q[0], q[1], q[2])));
    hull(mk(new THREE.TubeGeometry(cv, 30, 0.1, 8), OUTLINE, 0, 0, 0, fit)); mk(new THREE.TubeGeometry(cv, 30, 0.075, 8), acc, 0, 0, 0, fit);
    mk(new THREE.SphereGeometry(0.11, 10, 8), dk, 0.08, -0.4, 1.03, fit, true).scale.set(1.4, 0.8, 0.8); mk(new THREE.CylinderGeometry(0.1, 0.1, 0.14, 10), toon(0xffffff), 1.09, 1.12, 0.05, fit);
    return gr;
  }
  if (kind === 'mohawk') {   // row of spikes from the brow to the nape
    if (!fit.parent) gr.add(fit);
    for (let i = 0; i < 7; i++) { const a = -0.75 + i * 0.36, sp = mk(new THREE.ConeGeometry(0.27, 0.86 - Math.abs(i - 2.5) * 0.06, 5), i % 2 ? acc : team, 0, Math.cos(a) * 1.18, -Math.sin(a) * 1.18 + 0.0, fit, true); sp.rotation.x = -a; sp.scale.x = 0.55; }
    return gr;
  }
  if (kind === 'deer') {   // deerstalker: light crown in panels, dark peak in front and behind, ear flaps folded up at the sides, bow on top
    if (!fit.parent) gr.add(fit);
    const dc = new THREE.Group(); dc.rotation.x = -0.18; fit.add(dc); const dk = toon(shadeHex(teamColor, -0.38), { side: THREE.DoubleSide });
    mk(new THREE.SphereGeometry(1.07, 28, 10, 0, Math.PI * 2, 0, Math.acos(0.3)), team, 0, 0, 0, dc, true);
    for (let i = 0; i < 4; i++) { const sm = mk(new THREE.TorusGeometry(1.075, 0.018, 4, 20, Math.PI * 0.4), dk, 0, 0, 0, dc); sm.rotation.set(0, i / 4 * Math.PI + Math.PI / 8, Math.PI * 0.1); }
    for (const sd of [1, -1]) { const br = mk(new THREE.CylinderGeometry(1.0, 1.0, 0.13, 24, 1, false, -0.8, 1.6), dk, 0, 0.48, sd * 0.5, dc, true); br.rotation.set(sd * 0.12, sd > 0 ? 0 : Math.PI, 0); }
    for (const sd of [-1, 1]) { const fl = mk(new THREE.SphereGeometry(0.42, 12, 8), dk, sd * 0.93, 0.62, 0, dc, true); fl.scale.set(0.28, 0.95, 0.85); fl.rotation.z = sd * 0.28; }
    for (const sd of [-1, 1]) { const bw = mk(new THREE.ConeGeometry(0.17, 0.32, 4), acc, sd * 0.18, 1.14, 0, dc, true); bw.rotation.z = sd * Math.PI / 2; bw.scale.z = 0.45; } mk(new THREE.SphereGeometry(0.1, 8, 6), toon(0xf2c230), 0, 1.14, 0.03, dc);
    return gr;
  }
  if (kind === 'robot') {   // metal skull cap, visor band with lights, ear bolts, antenna
    if (!fit.parent) gr.add(fit);
    const rc = new THREE.Group(); rc.rotation.x = -0.2; fit.add(rc);
    mk(new THREE.SphereGeometry(1.06, 28, 10, 0, Math.PI * 2, 0, Math.acos(0.3)), team, 0, 0, 0, rc, true);
    mk(new THREE.CylinderGeometry(1.06, 1.08, 0.2, 32, 1, true), toon(0x3a4254, { side: THREE.DoubleSide }), 0, 0.36, 0, rc);
    [0xff5e5e, 0x7dff9a, 0x5ad1ff].forEach((cc, i) => mk(new THREE.SphereGeometry(0.06, 8, 6), basic(cc), (i - 1) * 0.26, 0.36, 1.04 - Math.abs(i - 1) * 0.035, rc));
    for (const sd of [-1, 1]) { const bl = mk(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 12), acc, sd * 1.06, 0.1, 0, fit, true); bl.rotation.z = Math.PI / 2; }
    mk(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 6), toon(0x3a4254), 0, 1.3, 0, rc); mk(new THREE.SphereGeometry(0.11, 10, 8), basic(0xff5e5e), 0, 1.6, 0, rc);
    return gr;
  }
  if (kind === 'halo') {   // gold ring floating above the head
    if (!fit.parent) gr.add(fit);
    const hl = mk(new THREE.TorusGeometry(0.62, 0.085, 8, 30), basic(0xffe18a), 0, 1.5, -0.05, fit); hl.rotation.x = Math.PI / 2 - 0.16;
    const g2 = mk(new THREE.TorusGeometry(0.62, 0.16, 8, 30), basic(0xfff3c4, { transparent: true, opacity: 0.35, depthWrite: false }), 0, 1.5, -0.05, fit); g2.rotation.x = Math.PI / 2 - 0.16;
    return gr;
  }
  if (kind === 'kabuto') {   // samurai helmet: bowl, gold crescent on the brow, flared neck guard
    if (!fit.parent) gr.add(fit);
    const kb = new THREE.Group(); kb.rotation.x = -0.2; fit.add(kb); const dk = toon(shadeHex(teamColor, -0.3), { side: THREE.DoubleSide });
    mk(new THREE.SphereGeometry(1.07, 28, 10, 0, Math.PI * 2, 0, Math.acos(0.26)), team, 0, 0, 0, kb, true);
    mk(new THREE.CylinderGeometry(1.08, 1.5, 0.5, 28, 1, true, Math.PI * 0.55, Math.PI * 1.9 - Math.PI), dk, 0, 0.08, 0, kb, true);
    mk(new THREE.CylinderGeometry(1.5, 1.52, 0.05, 28, 1, true, Math.PI * 0.55, Math.PI * 0.9), acc, 0, -0.16, 0, kb);
    const cr = mk(new THREE.TorusGeometry(0.62, 0.075, 6, 24, Math.PI * 0.9), acc, 0, 1.02, 0.86, kb, true); cr.rotation.set(-0.25, 0, Math.PI * 1.05); cr.scale.set(1, 1.25, 1);
    mk(new THREE.SphereGeometry(0.13, 10, 8), acc, 0, 0.62, 0.98, kb); mk(new THREE.CylinderGeometry(1.075, 1.085, 0.1, 32, 1, true), acc, 0, 0.3, 0, kb);
    return gr;
  }
  if (kind === 'horns') {   // two curved horns and a dark circlet
    ring(0.5, 0.07, toon(0x23232b, { side: THREE.DoubleSide }), 1.04, 0.16);
    for (const sd of [-1, 1]) {   // one curved horn per side: three tapering pieces, each bent a little further upward, set out past the ears
      const g0 = new THREE.Group(); if (P.snout === 'koala') { g0.position.set(sd * 0.48, 0.78, 0.36); g0.rotation.z = -sd * 0.6; } else { g0.position.set(sd * 0.8, 0.52, 0.05); g0.rotation.z = -sd * 1.05; } fit.add(g0);   // big ears: horns forward and up, in front of the ears
      mk(new THREE.CylinderGeometry(0.17, 0.23, 0.34, 12), team, 0, 0.15, 0, g0, true);
      const g1 = new THREE.Group(); g1.position.y = 0.3; g1.rotation.z = sd * 0.55; g0.add(g1);
      mk(new THREE.SphereGeometry(0.172, 12, 8), team, 0, 0, 0, g1); mk(new THREE.CylinderGeometry(0.115, 0.17, 0.3, 12), team, 0, 0.14, 0, g1, true);
      const g2 = new THREE.Group(); g2.position.y = 0.28; g2.rotation.z = sd * 0.55; g1.add(g2);
      mk(new THREE.SphereGeometry(0.117, 12, 8), team, 0, 0, 0, g2); mk(new THREE.ConeGeometry(0.115, 0.36, 12), acc, 0, 0.17, 0, g2, true);
    }
    return gr;
  }
  if (kind === 'antenna') {   // black band, two feelers with yellow tips
    ring(0.5, 0.09, team, 1.04, 0.16);
    for (const sd of [-1, 1]) { const st = mk(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 6), team, sd * 0.36, 1.2, 0.2, fit); st.rotation.set(0.25, 0, -sd * 0.3); mk(new THREE.SphereGeometry(0.13, 10, 8), acc, sd * 0.46, 1.5, 0.28, fit, true); }
    return gr;
  }
  if (kind === 'dino') {   // dinosaur hood: teeth along the front edge, eyes on top, spikes down the middle
    if (!fit.parent) gr.add(fit);
    const dh = new THREE.Group(); dh.rotation.x = -0.26; fit.add(dh);
    mk(new THREE.SphereGeometry(1.08, 28, 12, 0, Math.PI * 2, 0, Math.acos(0.14)), team, 0, 0, 0, dh, true);
    for (let i = -3; i <= 3; i++) { const a = i * 0.2, t = mk(new THREE.ConeGeometry(0.075, 0.2, 4), toon(0xffffff), Math.sin(a) * 1.07, 0.06, Math.cos(a) * 1.07, dh); t.rotation.x = Math.PI; }
    for (const sd of [-1, 1]) { mk(new THREE.SphereGeometry(0.2, 12, 10), toon(0xffffff), sd * 0.42, 0.78, 0.66, dh, true); mk(new THREE.SphereGeometry(0.1, 8, 6), toon(0x1c1416), sd * 0.44, 0.8, 0.82, dh); }
    for (let i = 0; i < 4; i++) { const a = 0.15 + i * 0.42, sp = mk(new THREE.ConeGeometry(0.17, 0.36, 4), acc, 0, Math.cos(a) * 1.16, -Math.sin(a) * 1.16, dh, true); sp.rotation.x = -a; sp.scale.x = 0.5; }
    return gr;
  }
  if (kind === 'police') {   // peaked cap: wide flat top, band, short shiny peak, gold badge
    if (!fit.parent) gr.add(fit);
    const pc = new THREE.Group(); pc.rotation.x = -0.18; fit.add(pc); const blk = toon(0x16181f, { side: THREE.DoubleSide });
    mk(new THREE.SphereGeometry(1.06, 28, 8, 0, Math.PI * 2, 0, Math.acos(0.42)), team, 0, 0, 0, pc, true);
    mk(new THREE.CylinderGeometry(1.2, 0.98, 0.3, 28), team, 0, 0.74, 0, pc, true); mk(new THREE.CylinderGeometry(1.0, 1.04, 0.15, 28, 1, true), blk, 0, 0.5, 0, pc);
    const pk = mk(new THREE.CylinderGeometry(0.86, 0.86, 0.08, 24, 1, false, -0.85, 1.7), blk, 0, 0.5, 0.36, pc, true); pk.rotation.x = 0.2;
    // Lay the badge against the outward slope of the flared crown.
    mk(new THREE.CircleGeometry(0.17, 6), basic(0xf2c230), 0, 0.74, 1.10, pc).rotation.x = Math.atan2(0.22, 0.3);
    return gr;
  }
  if (kind === 'flowers') {   // crown of flowers and leaves
    if (!fit.parent) gr.add(fit);
    const cols = [0xff9fd6, 0xffffff, 0xffe18a, 0xc59bff, 0xff7a9a];
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, y = 0.56 + Math.cos(a) * 0.1, r = Math.sqrt(1 - y * y) * 1.06;
      if (i % 2) { const lf = mk(new THREE.SphereGeometry(0.13, 8, 6), toon(0x6fbf5b), Math.sin(a) * r, y, Math.cos(a) * r, fit); lf.scale.set(1.4, 0.5, 0.7); lf.rotation.y = a; }
      else { mk(new THREE.SphereGeometry(0.17, 10, 8), toon(cols[(i / 2) % cols.length]), Math.sin(a) * r, y, Math.cos(a) * r, fit, true); mk(new THREE.SphereGeometry(0.07, 8, 6), toon(0xffd23f), Math.sin(a) * (r + 0.13), y, Math.cos(a) * (r + 0.13), fit); } }
    return gr;
  }
  if (kind === 'pumpkin') {   // pumpkin worn as a hat: ribs, stalk and a carved face
    if (!fit.parent) gr.add(fit);
    const pp = new THREE.Group(); pp.rotation.x = -0.22; fit.add(pp);
    mk(new THREE.SphereGeometry(1.1, 28, 12, 0, Math.PI * 2, 0, Math.acos(0.2)), team, 0, 0, 0, pp, true);
    for (let i = 0; i < 6; i++) { const rb = mk(new THREE.TorusGeometry(1.105, 0.02, 4, 20, Math.PI * 0.44), toon(shadeHex(teamColor, -0.25)), 0, 0, 0, pp); rb.rotation.set(0, i / 6 * Math.PI, Math.PI * 0.06); }
    mk(new THREE.CylinderGeometry(0.07, 0.12, 0.3, 8), acc, 0, 1.2, 0, pp, true).rotation.z = 0.25;
    for (const sd of [-1, 1]) mk(new THREE.CircleGeometry(0.15, 3), basic(0x2a1408), sd * 0.34, 0.62, 0.86, pp).rotation.set(-0.6, sd * 0.38, Math.PI / 2);
    for (let i = -2; i <= 2; i++) mk(new THREE.CircleGeometry(0.085, 3), basic(0x2a1408), i * 0.15, 0.36 + (i % 2 ? 0.035 : 0), 1.04 - Math.abs(i) * 0.02, pp).rotation.set(-0.3, i * 0.15, i % 2 ? Math.PI / 2 : -Math.PI / 2);
    return gr;
  }
  if (kind === 'mirror') {   // doctor's head mirror on a band
    if (P.eye === 'frog') {
      // Anchor the hinge between the raised eyes, at the front of the tilted strap.
      const strap = toon(0x285264, { side: THREE.DoubleSide });
      ring(0.47, 0.10, strap, 1.045, 0.30);
      const bracket = mk(new THREE.BoxGeometry(0.034, 0.077, 0.025), strap, 0.026, 0.23, 0.25, gr);
      bracket.rotation.x = -0.24;
      const mirror = new THREE.Group(); gr.add(mirror);
      mirror.position.set(0.026, 0.295, 0.234); mirror.rotation.set(-0.26, 0.12, 0);
      const rim = mk(new THREE.CylinderGeometry(0.071, 0.071, 0.023, 28), strap, 0, 0, 0, mirror);
      rim.rotation.x = Math.PI / 2;
      mk(new THREE.RingGeometry(0.015, 0.061, 28), basic(0xbad7e4), 0, 0, 0.012, mirror);
      mk(new THREE.RingGeometry(0.041, 0.053, 16, 1, 0.4, 1.6), basic(0xf5fcff), 0, 0, 0.013, mirror);
      return gr;
    }
    ring(0.5, 0.09, team, 1.04, 0.16);
    { const a = new THREE.Vector3(0.47, 0.47, 0.66), b = new THREE.Vector3(0.455, 0.69, 0.72), d = new THREE.Vector3().subVectors(b, a), br = mk(new THREE.CylinderGeometry(0.04, 0.05, d.length(), 8), acc, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, fit, true); br.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); }   /* p142: bracket band -> mirror */
    const md = mk(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 20), acc, 0.46, 0.7, 0.74, fit, true); md.rotation.order = 'YXZ'; md.rotation.set(Math.PI / 2 - 0.7, 0.55, 0); const mf = mk(new THREE.CircleGeometry(0.15, 20), basic(0xeaf6ff), 0.475, 0.722, 0.762, fit); mf.rotation.order = 'YXZ'; mf.rotation.set(-0.7, 0.55, 0);
    return gr;
  }
  if (kind === 'pad') {   // boxing head guard: padded cap open on top, cheek pads
    if (!fit.parent) gr.add(fit);
    const pg = new THREE.Group(); pg.rotation.x = -0.2; fit.add(pg);
    mk(new THREE.SphereGeometry(1.08, 28, 8, 0, Math.PI * 2, 0.5, Math.acos(0.16) - 0.5), team, 0, 0, 0, pg, true);
    mk(new THREE.TorusGeometry(0.53, 0.09, 8, 24), acc, 0, 0.94, 0, pg).rotation.x = Math.PI / 2; mk(new THREE.TorusGeometry(1.07, 0.07, 8, 30), acc, 0, 0.18, 0, pg).rotation.x = Math.PI / 2;
    for (const sd of [-1, 1]) mk(new THREE.SphereGeometry(0.34, 12, 10), team, sd * 0.95, -0.12, 0.42, fit, true).scale.set(0.5, 1.1, 0.9);
    for (const sd of [-1, 1]) { const a = new THREE.Vector3(sd * 1.0, 0.3, 0.02), b = new THREE.Vector3(sd * 0.97, -0.02, 0.36), d = new THREE.Vector3().subVectors(b, a), sp = mk(new THREE.CapsuleGeometry(0.1, d.length(), 3, 8), team, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, fit, true); sp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); sp.scale.z = 0.6; }   /* p143: side strap cap -> cheek pad */
    return gr;
  }
  if (kind === 'turban') {   // khăn đóng: stacked rolls of cloth, higher at the back
    if (!fit.parent) gr.add(fit);
    const tb = new THREE.Group(); tb.rotation.x = -0.22; fit.add(tb);
    for (let i = 0; i < 4; i++) { const y = 0.36 + i * 0.13, r = Math.sqrt(1 - y * y) * 1.05; mk(new THREE.TorusGeometry(r, 0.09, 8, 30), i === 1 ? acc : team, 0, y, 0, tb, i === 0 || i === 3).rotation.x = Math.PI / 2; }
    // Keep the cloth above the skull between the top roll and the crown.
    mk(new THREE.SphereGeometry(1.035, 20, 6, 0, Math.PI * 2, 0, Math.acos(0.72)), toon(shadeHex(teamColor, -0.2)), 0, 0, 0, tb);
    return gr;
  }
  if (kind === 'astro') {   // glass bubble with a collar ring and an antenna
    if (!fit.parent) gr.add(fit);
    const tubeC = worn.neck ? .085 : worn.back ? .10 : .13, wfC = P.wool ? 1.2 : 1;
    const capTop = -(.27 * (P.torso ? P.torso[1] : 1.08) - .026 + (P.headY || 0)) / ((P.head || 1.18) * .34 * P.sq[1] * wfC);   // top of the sleeve caps, in units of this head
    const collarY = Math.max(worn.neck ? -.70 : -.98, capTop + tubeC + .03);   // round 2: resting above the shoulder caps
    const height = Math.max(1, 1.12 / P.sq[1]);
    const bottom = (collarY - .12) / height;
    const DR = 1.36, CR = Math.max(0.80, Math.sqrt(Math.max(0, 1 - collarY * collarY)) + tubeC + 0.04);   // fit 2026-11-22: bubble radius (was 1.5) and collar radius (was 0.92), in skull radii
    const dome = new THREE.SphereGeometry(DR, 28, 24, 0, Math.PI*2, 0, Math.acos(bottom/DR));
    const vertices = dome.attributes.position, rimRadius = Math.sqrt(DR**2-bottom**2);
    for (let i=0; i<vertices.count; i++) {
      const y=vertices.getY(i), blend=clamp(y/bottom,0,1)**2;
      const taper=1+(CR/rimRadius-1)*blend;
      vertices.setXYZ(i,vertices.getX(i)*taper,y,vertices.getZ(i)*taper-.04*blend);
    }
    dome.computeVertexNormals();
    const gl = mk(dome, basic(0xbfe6ff, { transparent: true, opacity: 0.32, depthWrite: false }), 0, 0.12, 0.04, fit); gl.renderOrder = 4;
    const sh = mk(new THREE.SphereGeometry(DR + 0.01, 12, 6, 0.9, 0.5, 0.75, 0.55), basic(0xffffff, { transparent: true, opacity: 0.7, depthWrite: false }), 0, 0.12, 0.04, fit); sh.renderOrder = 5;
    const s2 = mk(new THREE.SphereGeometry(DR + 0.01, 8, 4, 2.0, 0.22, 1.0, 0.3), basic(0xffffff, { transparent: true, opacity: 0.7, depthWrite: false }), 0, 0.12, 0.04, fit); s2.renderOrder = 5;
    for (const b of [gl, sh, s2]) b.scale.y = height;
    mk(new THREE.TorusGeometry(CR, worn.neck ? .085 : worn.back ? .10 : .13, 8, 28), team, 0, collarY, 0, fit, true).rotation.x = Math.PI / 2;
    mk(new THREE.TorusGeometry(CR, 0.05, 6, 28), acc, 0, collarY + (worn.neck ? .07 : worn.back ? .085 : .11), 0, fit).rotation.x = Math.PI / 2;
    mk(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 6), toon(0x8a93a6), 0.68, 1.42, 0, fit); mk(new THREE.SphereGeometry(0.09, 10, 8), toon(0xff5e5e), 0.68, 1.71, 0, fit);
    return gr;
  }
  if (kind === 'hero') {   // helmet with a crest from the brow to the nape and a band over the brow
    if (!fit.parent) gr.add(fit);
    const hm = new THREE.Group(); hm.rotation.x = -0.22; fit.add(hm);
    mk(new THREE.SphereGeometry(1.06, 28, 12, 0, Math.PI * 2, 0, Math.acos(0.2)), team, 0, 0, 0, hm, true);
    mk(new THREE.CylinderGeometry(1.04, 1.07, 0.12, 32, 1, true), acc, 0, 0.24, 0, hm);
    const cr = mk(new THREE.TorusGeometry(1.1, 0.1, 6, 20, Math.PI * 0.82), acc, 0, 0, 0, hm, true); cr.rotation.set(0, -Math.PI / 2, 0.3); cr.scale.z = 0.5;
    mk(new THREE.CircleGeometry(0.2, 5), basic(0xffffff), 0, 0.62, 0.9, hm).rotation.set(-0.6, 0, Math.PI / 10);
    return gr;
  }
  if (kind === 'crown' || kind === 'royal') {   // crown worn on top: band, points, gems ('royal': larger, with a velvet cap inside)
    const top = new THREE.Group(); top.position.set(0, 0.84, 0.05); top.rotation.x = -0.1; top.scale.setScalar(kind === 'royal' ? 1.55 : 1.3); fit.add(top); if (kind === 'royal') { mk(new THREE.SphereGeometry(0.37, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(0xc22a3a), 0, 0.14, 0, top).scale.y = 0.9; mk(new THREE.SphereGeometry(0.07, 8, 6), toon(0xffffff), 0, 0.5, 0, top); } if (!fit.parent) gr.add(fit);
    mk(new THREE.CylinderGeometry(0.4, 0.36, 0.2, 24, 1, true), team, 0, 0.1, 0, top, true);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; mk(new THREE.ConeGeometry(0.105, 0.24, 4), team, Math.sin(a) * 0.37, 0.31, Math.cos(a) * 0.37, top, true).rotation.y = a + Math.PI / 4;
      mk(new THREE.SphereGeometry(0.05, 8, 6), toon(i % 2 ? 0xff5e7a : 0x5ad1ff), Math.sin(a + 0.52) * 0.385, 0.1, Math.cos(a + 0.52) * 0.385, top); }
    mk(new THREE.TorusGeometry(0.37, 0.035, 6, 24), acc, 0, 0.0, 0, top).rotation.x = Math.PI / 2;
    return gr;
  }
  // 'band' / 'bandana': fitted sweatband with a thin accent stripe
  ring(0.44, 0.11, team); ring(0.44, 0.028, acc, 1.045);
  if (kind === 'bandana') {   // knot and two tails at the back
    mk(new THREE.SphereGeometry(0.14, 8, 6), team, 0.28, 0.3, -0.95, fit);
    for (const a of [0.5, 1.1]) { const t = mk(new THREE.ConeGeometry(0.1, 0.46, 4), team, 0.42, 0.14, -0.98, fit); t.rotation.set(-0.5, 0, -a - 1.2); t.scale.z = 0.4; }
  }
  return gr;
}
/* p125 */ // fit pass kernels: top-level functions on flat arrays (a closure made inside buildCharacter is a new object in every build and keeps losing its optimised code)
function fitBalls(P, np, sz, out) {   // bounding ball (centre, radius) of every run of `sz` points
  for (let c = 0, i0 = 0; i0 < np; c++, i0 += sz) { const i1 = Math.min(np, i0 + sz); let cx = 0, cy = 0, cz = 0, r2 = 0; for (let i = i0; i < i1; i++) { cx += P[i * 3]; cy += P[i * 3 + 1]; cz += P[i * 3 + 2]; } cx /= i1 - i0; cy /= i1 - i0; cz /= i1 - i0;
    for (let i = i0; i < i1; i++) { const dx = P[i * 3] - cx, dy = P[i * 3 + 1] - cy, dz = P[i * 3 + 2] - cz, d2 = dx * dx + dy * dy + dz * dz; if (d2 > r2) r2 = d2; } out[c * 4] = cx; out[c * 4 + 1] = cy; out[c * 4 + 2] = cz; out[c * 4 + 3] = Math.sqrt(r2); } }
// can a point of ball k of B (local to a mesh with world matrix m) be in the tail root, in one of the obstacles aI of pO, or in a resting arm?
function fitBallOn(B, k, m, fs, fu, pO, aI, na, hasRoot, rcx, rcy, rcz, rootR, uE, arms, shX, shY) {
  const lx = B[k], ly = B[k + 1], lz = B[k + 2], cr = B[k + 3] * fs + 1e-6, wx = m[0] * lx + m[4] * ly + m[8] * lz + m[12], wy = m[1] * lx + m[5] * ly + m[9] * lz + m[13], wz = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
  if (hasRoot) { const dx = wx - rcx, dy = wy - rcy, dz = wz - rcz; if (!(dx * dx + dy * dy + dz * dz > (rootR + cr) * (rootR + cr))) return true; }
  for (let a = 0; a < na; a++) { const o = aI[a] * 28, dx = wx - pO[o + 21], dy = wy - pO[o + 22], dz = wz - pO[o + 23], rr = pO[o + 24] + cr; if (!(dx * dx + dy * dy + dz * dz > rr * rr)) return true; }
  if (arms) { const mx = uE[0] * wx + uE[4] * wy + uE[8] * wz + uE[12], my = uE[1] * wx + uE[5] * wy + uE[9] * wz + uE[13], mz = uE[2] * wx + uE[6] * wy + uE[10] * wz + uE[14], ay = Math.min(shY, Math.max(shY - 0.32, my)); { const hx = Math.abs(mx) - shX, hy = my - ay; if (!(Math.sqrt(hx * hx + hy * hy + mz * mz) > 0.062 + cr * fu + 1e-6)) return true; } }
  return false; }
// pen() of the fit pass for the sample points of one mesh: K = { P local points, L / L2 balls of runs / blocks, W world points, Wv which runs of W are valid }, m = world
// matrix, pO = 28 numbers per obstacle (inverse world matrix, kind, 4 parameters, ball centre + radius, 3 reciprocals), aI = the obstacles near this mesh.
// Returns the count (a point in the tail root or in an obstacle: 1, in a resting arm: 3 more), or -1 at the first point that counts when `any`.
function fitPenPts(K, np, m, aff, fs, fu, pO, aI, na, hasRoot, rcx, rcy, rcz, rootR, uE, arms, shX, shY, any) {
  const P = K.P, L = K.L, L2 = K.L2, W = K.W, Wv = K.Wv, CH = 16, nc = Wv.length, nc2 = L2.length / 4, rLo = rootR > 0 ? rootR * rootR * (1 - 1e-12) : -1, rHi = rootR > 0 ? rootR * rootR * (1 + 1e-12) : Infinity; let n = 0;
  const r0 = m[0], r1 = m[1], r2 = m[2], r3 = m[3], r4 = m[4], r5 = m[5], r6 = m[6], r7 = m[7], r8 = m[8], r9 = m[9], r10 = m[10], r11 = m[11], r12 = m[12], r13 = m[13], r14 = m[14], r15 = m[15];
  for (let c2 = 0; c2 < nc2; c2++) { if (aff && !fitBallOn(L2, c2 * 4, m, fs, fu, pO, aI, na, hasRoot, rcx, rcy, rcz, rootR, uE, arms, shX, shY)) continue;   // no point of this block of runs can count
    for (let c = c2 * CH, cEnd = Math.min(nc, c2 * CH + CH); c < cEnd; c++) { const i0 = c * CH, i1 = Math.min(np, i0 + CH);
      if (aff && !fitBallOn(L, c * 4, m, fs, fu, pO, aI, na, hasRoot, rcx, rcy, rcz, rootR, uE, arms, shX, shY)) continue;   // no point of this run can be in the tail, a wing or a resting arm
      if (!Wv[c]) { Wv[c] = 1; for (let i = i0; i < i1; i++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], den = r3 * x + r7 * y + r11 * z + r15, s = den === 1 ? 1 : 1 / den; W[i * 3] = (r0 * x + r4 * y + r8 * z + r12) * s; W[i * 3 + 1] = (r1 * x + r5 * y + r9 * z + r13) * s; W[i * 3 + 2] = (r2 * x + r6 * y + r10 * z + r14) * s; } }
      for (let i = i0; i < i1; i++) { const fx = W[i * 3], fy = W[i * 3 + 1], fz = W[i * 3 + 2];
        if (hasRoot) { const dx = fx - rcx, dy = fy - rcy, dz = fz - rcz, d2 = dx * dx + dy * dy + dz * dz; if (d2 < rHi && (d2 < rLo || Math.sqrt(d2) < rootR)) { if (any) return -1; n++; continue; } }   // (the square root only within 1e-12 of the limit)
        for (let a = 0; a < na; a++) { const o = aI[a] * 28, bx = fx - pO[o + 21], by = fy - pO[o + 22], bz = fz - pO[o + 23], R = pO[o + 24]; if (bx * bx + by * by + bz * bz > R * R) continue;   // outside the ball of the obstacle: no hit possible
          const den = pO[o + 3] * fx + pO[o + 7] * fy + pO[o + 11] * fz + pO[o + 15], s = den === 1 ? 1 : 1 / den, qx = (pO[o] * fx + pO[o + 4] * fy + pO[o + 8] * fz + pO[o + 12]) * s, qy = (pO[o + 1] * fx + pO[o + 5] * fy + pO[o + 9] * fz + pO[o + 13]) * s, qz = (pO[o + 2] * fx + pO[o + 6] * fy + pO[o + 10] * fz + pO[o + 14]) * s, kind = pO[o + 16]; let hit = false;
          if (kind === 0) { const v1 = qx * pO[o + 25], v2 = (qy - pO[o + 20]) * pO[o + 26], v3 = qz * pO[o + 27], v = v1 * v1 + v2 * v2 + v3 * v3;   // estimate with the reciprocals; the exact divisions only within 1e-8 of the limit
            if (v < 0.93999999) hit = true; else if (!(v > 0.94000001)) { const u1 = qx / pO[o + 17], u2 = (qy - pO[o + 20]) / pO[o + 18], u3 = qz / pO[o + 19]; hit = u1 * u1 + u2 * u2 + u3 * u3 < 0.94; } }   // tail segment: (x / ea)^2 + ((y - ec) / eh)^2 + (z / eb)^2
          else if (kind === 1) { const dx = qx - pO[o + 17], dy = qy - pO[o + 18], dz = qz - pO[o + 19]; hit = Math.sqrt(dx * dx + dy * dy + dz * dz) < pO[o + 20]; }   // ball tail
          else { const h = pO[o + 17], rad = pO[o + 18]; if (Math.abs(qy) < h / 2) { const rr = rad * (0.5 - qy / h) * 0.5 + 0.004; hit = -qz < rr && 0.866 * qx + 0.5 * qz < rr && -0.866 * qx + 0.5 * qz < rr; } }   // 3-sided cone (wing): inside its triangle
          if (hit) { if (any) return -1; n++; break; } }
        if (arms) { const den = uE[3] * fx + uE[7] * fy + uE[11] * fz + uE[15], s = den === 1 ? 1 : 1 / den, qx = (uE[0] * fx + uE[4] * fy + uE[8] * fz + uE[12]) * s, qy = (uE[1] * fx + uE[5] * fy + uE[9] * fz + uE[13]) * s, qz = (uE[2] * fx + uE[6] * fy + uE[10] * fz + uE[14]) * s;
          const ay = Math.min(shY, Math.max(shY - 0.32, qy)), hx = Math.abs(qx) - shX, hy = qy - ay; if (hx < 0.062 && hx > -0.062 && hy < 0.062 && hy > -0.062 && qz < 0.062 && qz > -0.062 && Math.hypot(hx, hy, qz) < 0.062) n += 3; } } } }   // resting arms (hypot only inside its bounding cube)
  return n; }
/* p126 */ // Ray against a list of meshes with the results of THREE.Raycaster.intersectObjects(list, false): returns true / false
// (nearest = false: is there any hit) or the world point of the first hit of the sorted list / null (nearest = true).
// `cache` = a Map that lives as long as the geometries of the list stay as they are (per-triangle bounding balls).
const fitRaySph = new THREE.Sphere(), fitRayInv = new THREE.Matrix4(), fitRayL = new THREE.Ray(), fitRayA = new THREE.Vector3(), fitRayB = new THREE.Vector3(), fitRayC = new THREE.Vector3(), fitRayP = new THREE.Vector3(), fitRayTmp = [];
function fitRayHit(rc, list, cache, nearest) { const ray = rc.ray; let best = null, bestD = Infinity;
  for (const o of list) { if (!o.layers.test(rc.layers)) continue; const ge = o.geometry, mat = o.material, pa = ge && ge.attributes.position, ix = ge && ge.index;
    if (o.raycast !== THREE.Mesh.prototype.raycast || !ge || mat === undefined || Array.isArray(mat) || o.isSkinnedMesh || (ge.morphAttributes.position && o.morphTargetInfluences) || !pa || pa.isInterleavedBufferAttribute || pa.normalized || pa.itemSize !== 3 || (ix && (ix.isInterleavedBufferAttribute || ix.normalized || ix.itemSize !== 1)) || ge.drawRange.start !== 0 || ge.drawRange.count !== Infinity) {
      fitRayTmp.length = 0; o.raycast(rc, fitRayTmp); if (fitRayTmp.length && !nearest) { fitRayTmp.length = 0; return true; } for (const h of fitRayTmp) if (h.distance < bestD) { bestD = h.distance; best = (best || new THREE.Vector3()).copy(h.point); } fitRayTmp.length = 0; continue; }
    if (ge.boundingSphere === null) ge.computeBoundingSphere();
    fitRaySph.copy(ge.boundingSphere); fitRaySph.applyMatrix4(o.matrixWorld); if (ray.intersectsSphere(fitRaySph) === false) continue;
    fitRayInv.copy(o.matrixWorld).invert(); fitRayL.copy(ray).applyMatrix4(fitRayInv);
    if (ge.boundingBox !== null && fitRayL.intersectsBox(ge.boundingBox) === false) continue;
    const A = pa.array, I = ix ? ix.array : null, ntA = (ix ? ix.count : pa.count) / 3, nt = Math.floor(ntA), dx = fitRayL.direction.x, dy = fitRayL.direction.y, dz = fitRayL.direction.z, d2 = dx * dx + dy * dy + dz * dz;
    if (nt !== ntA || !(d2 > 0.999 && d2 < 1.001)) { fitRayTmp.length = 0; o.raycast(rc, fitRayTmp); if (fitRayTmp.length && !nearest) { fitRayTmp.length = 0; return true; } for (const h of fitRayTmp) if (h.distance < bestD) { bestD = h.distance; best = (best || new THREE.Vector3()).copy(h.point); } fitRayTmp.length = 0; continue; }   // (a degenerate world matrix or a ragged index: the original call)
    let tc = cache.get(ge);
    if (!tc || tc.A !== A || tc.I !== I || tc.nt !== nt) { const B = new Float64Array(nt * 4);   // per triangle: centre of its corners, radius of a ball round it (with margin)
      for (let t = 0; t < nt; t++) { const a = (I ? I[t * 3] : t * 3) * 3, b = (I ? I[t * 3 + 1] : t * 3 + 1) * 3, c2 = (I ? I[t * 3 + 2] : t * 3 + 2) * 3, cx = (A[a] + A[b] + A[c2]) / 3, cy = (A[a + 1] + A[b + 1] + A[c2 + 1]) / 3, cz = (A[a + 2] + A[b + 2] + A[c2 + 2]) / 3;
        const ux = A[a] - cx, uy = A[a + 1] - cy, uz = A[a + 2] - cz, vx = A[b] - cx, vy = A[b + 1] - cy, vz = A[b + 2] - cz, wx = A[c2] - cx, wy = A[c2 + 1] - cy, wz = A[c2 + 2] - cz;
        B[t * 4] = cx; B[t * 4 + 1] = cy; B[t * 4 + 2] = cz; B[t * 4 + 3] = Math.sqrt(Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, wx * wx + wy * wy + wz * wz)) * 1.001 + 1e-7; }
      tc = { A, I, nt, B }; cache.set(ge, tc); }
    const B = tc.B, ox = fitRayL.origin.x, oy = fitRayL.origin.y, oz = fitRayL.origin.z, back = mat.side === THREE.BackSide, cull = mat.side === THREE.FrontSide;
    for (let t = 0; t < nt; t++) { const px = B[t * 4] - ox, py = B[t * 4 + 1] - oy, pz = B[t * 4 + 2] - oz, r = B[t * 4 + 3]; if (!(px * dx + py * dy + pz * dz >= -r)) { if (r === r && px === px && py === py && pz === pz) continue; }   // the whole ball lies behind the ray's origin (NaN: exact test)
      const ux = py * dz - pz * dy, uy = pz * dx - px * dz, uz = px * dy - py * dx; if (ux * ux + uy * uy + uz * uz > r * r * 1.002) continue;   // the ray's line passes outside the ball (|d| is 1 within 1e-3)
      const a = I ? I[t * 3] : t * 3, b = I ? I[t * 3 + 1] : t * 3 + 1, c2 = I ? I[t * 3 + 2] : t * 3 + 2; fitRayA.fromBufferAttribute(pa, a); fitRayB.fromBufferAttribute(pa, b); fitRayC.fromBufferAttribute(pa, c2);
      const hit = back ? fitRayL.intersectTriangle(fitRayC, fitRayB, fitRayA, true, fitRayP) : fitRayL.intersectTriangle(fitRayA, fitRayB, fitRayC, cull, fitRayP); if (hit === null) continue;
      fitRayP.applyMatrix4(o.matrixWorld); const dist = ray.origin.distanceTo(fitRayP); if (dist < rc.near || dist > rc.far) continue;
      if (!nearest) return true; if (dist < bestD) { bestD = dist; best = (best || new THREE.Vector3()).copy(fitRayP); } } }
  return nearest ? best : false; }
/* p127 */ // lowest world y of n vertices (flat xyz array A) under the world matrix elements e, starting from lo (same arithmetic as Vector3.applyMatrix4)
function fitLowY(A, n, e, lo) { const e1 = e[1], e3 = e[3], e5 = e[5], e7 = e[7], e9 = e[9], e11 = e[11], e13 = e[13], e15 = e[15];
  for (let i = 0; i < n; i++) { const x = A[i * 3], y = A[i * 3 + 1], z = A[i * 3 + 2], den = e3 * x + e7 * y + e11 * z + e15, s = den === 1 ? 1 : 1 / den, wy = (e1 * x + e5 * y + e9 * z + e13) * s;   /* no division when the denominator is exactly 1: x * 1 is x */ if (wy < lo) lo = wy; } return lo; }
/* p128 */ // meas() of the pack seat search for the sample points i0..i1 (flat xyz array S, local to a mesh with world matrix elements m):
// acc = [smallest gap to the torso, deepest in the skull, lowest point, points in the tail root] is carried on. sE / uE = inverse skull / upper-body matrix elements.
function fitMeasRun(S, i0, i1, m, sE, uE, hasT, tcx, tcy, tcz, tailR, skMin, ea, eb, ec, tc, acc) { let gap = acc[0], hd = acc[1], lo = acc[2], tl = acc[3];
  const tLo = tailR > 0 ? tailR * tailR * (1 - 1e-12) : -1, tHi = tailR > 0 ? tailR * tailR * (1 + 1e-12) : Infinity, iea = 1 / ea, ieb = 1 / eb, iec = 1 / ec, skOK = skMin > 1e-3;
  let hT = skOK ? 0.34 - hd / skMin + 1e-9 : 0, hT2 = skOK ? (hT > 0 ? hT * hT : -1) : Infinity;   // a point further than hT from the skull centre cannot raise hd
  for (let i = i0; i < i1; i++) { const px = S[i * 3], py = S[i * 3 + 1], pz = S[i * 3 + 2], den = m[3] * px + m[7] * py + m[11] * pz + m[15], s = den === 1 ? 1 : 1 / den, wx = (m[0] * px + m[4] * py + m[8] * pz + m[12]) * s, wy = (m[1] * px + m[5] * py + m[9] * pz + m[13]) * s, wz = (m[2] * px + m[6] * py + m[10] * pz + m[14]) * s;
    if (hasT) { const dx = wx - tcx, dy = wy - tcy, dz = wz - tcz, d2 = dx * dx + dy * dy + dz * dz; if (d2 < tHi && (d2 < tLo || Math.sqrt(d2) < tailR)) tl++; }
    { const den2 = sE[3] * wx + sE[7] * wy + sE[11] * wz + sE[15], s2 = den2 === 1 ? 1 : 1 / den2, qx = (sE[0] * wx + sE[4] * wy + sE[8] * wz + sE[12]) * s2, qy = (sE[1] * wx + sE[5] * wy + sE[9] * wz + sE[13]) * s2, qz = (sE[2] * wx + sE[6] * wy + sE[10] * wz + sE[14]) * s2, q2 = qx * qx + qy * qy + qz * qz;
      if (!(q2 > hT2)) { hd = Math.max(hd, (0.34 - Math.sqrt(q2)) * skMin); if (skOK) { hT = 0.34 - hd / skMin + 1e-9; hT2 = hT > 0 ? hT * hT : -1; } } }
    const den3 = uE[3] * wx + uE[7] * wy + uE[11] * wz + uE[15], s3 = den3 === 1 ? 1 : 1 / den3, ux = (uE[0] * wx + uE[4] * wy + uE[8] * wz + uE[12]) * s3, uy = (uE[1] * wx + uE[5] * wy + uE[9] * wz + uE[13]) * s3, uz = (uE[2] * wx + uE[6] * wy + uE[10] * wz + uE[14]) * s3;
    lo = Math.min(lo, uy); const b2 = uy - tc, a1 = ux * iea, a2 = b2 * ieb, a3 = uz * iec, lq = Math.sqrt(a1 * a1 + a2 * a2 + a3 * a3), dq = Math.sqrt(ux * ux + b2 * b2 + uz * uz);
    if (lq < 1e300 && (lq - 1) * dq > (gap + 1e-9) * lq) continue;   // cannot lower the gap: the estimate (lq - 1) / lq * dq is more than 1e-9 above it
    const l = Math.hypot(ux / ea, (uy - tc) / eb, uz / ec), d = Math.hypot(ux, uy - tc, uz); gap = Math.min(gap, (l - 1) / l * d); }
  acc[0] = gap; acc[1] = hd; acc[2] = lo; acc[3] = tl; }
/* p131 */ // nv vertices (positions pa, normals na: flat float arrays) moved by the matrix elements e / normal-matrix elements q into the Float32Arrays tp, tn
// (Vector3.applyMatrix4; applyMatrix3 + normalize)
function fitBakePN(pa, na, nv, e, q, tp, tn) { const e0 = e[0], e1 = e[1], e2 = e[2], e3 = e[3], e4 = e[4], e5 = e[5], e6 = e[6], e7 = e[7], e8 = e[8], e9 = e[9], e10 = e[10], e11 = e[11], e12 = e[12], e13 = e[13], e14 = e[14], e15 = e[15], q0 = q[0], q1 = q[1], q2 = q[2], q3 = q[3], q4 = q[4], q5 = q[5], q6 = q[6], q7 = q[7], q8 = q[8];
  for (let i = 0, k = 0; i < nv; i++, k += 3) { const x = pa[k], y = pa[k + 1], z = pa[k + 2], den = e3 * x + e7 * y + e11 * z + e15, s = den === 1 ? 1 : 1 / den; tp[k] = (e0 * x + e4 * y + e8 * z + e12) * s; tp[k + 1] = (e1 * x + e5 * y + e9 * z + e13) * s; tp[k + 2] = (e2 * x + e6 * y + e10 * z + e14) * s;
    const a = na[k], b = na[k + 1], c = na[k + 2], nx = q0 * a + q3 * b + q6 * c, ny = q1 * a + q4 * b + q7 * c, nz = q2 * a + q5 * b + q8 * c, t = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1); tn[k] = nx * t; tn[k + 1] = ny * t; tn[k + 2] = nz * t; } }
/* p133 */ // an upper bound of how much the linear part of the matrix elements e, applied after a scaling by (a, b, c), can stretch a vector:
// the square root of the largest absolute row sum of M^T M (never below the true largest stretch; equal to it for a rotation with uniform scale)
function fitNorm3(e, a, b, c) { const m0 = e[0] * a, m1 = e[1] * a, m2 = e[2] * a, m3 = e[4] * b, m4 = e[5] * b, m5 = e[6] * b, m6 = e[8] * c, m7 = e[9] * c, m8 = e[10] * c;
  const g00 = m0 * m0 + m1 * m1 + m2 * m2, g11 = m3 * m3 + m4 * m4 + m5 * m5, g22 = m6 * m6 + m7 * m7 + m8 * m8, g01 = Math.abs(m0 * m3 + m1 * m4 + m2 * m5), g02 = Math.abs(m0 * m6 + m1 * m7 + m2 * m8), g12 = Math.abs(m3 * m6 + m4 * m7 + m5 * m8);
  return Math.sqrt(Math.max(g00 + g01 + g02, g01 + g11 + g12, g02 + g12 + g22)); }
// Gear groups (hat, glasses, neck, back) are built from many small meshes that never move against each other: bake them into one
// mesh per material (outline shells into one more), so a fully dressed athlete costs a handful of draw calls instead of a hundred.
function mergeStaticGroup(g) {
  if (window.__noMerge) return;   // tests/gear-buried-parts.py measures every piece of an item on its own
  g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), buckets = new Map(), m4 = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3(), list = [], keep = [];
  g.traverse((o) => { if (o.isMesh) list.push(o); });
  if (list.length < 3) return;
  for (const o of list) {
    const ge = o.geometry; m4.multiplyMatrices(inv, o.matrixWorld);
    if (!ge.attributes.position || !ge.attributes.normal || Array.isArray(o.material) || o.material.map || m4.determinant() <= 0) { keep.push(o); continue; }
    const key = o.material.uuid + '|' + (o.userData.isOutline ? 1 : 0) + '|' + o.renderOrder;
    let b = buckets.get(key); if (!b) buckets.set(key, b = { mat: o.material, ol: !!o.userData.isOutline, ro: o.renderOrder, pos: [], nor: [], len: 0 });
    /* p129 */ const P0 = ge.attributes.position, N0 = ge.attributes.normal, IX = ge.index, plain = (a) => !a.isInterleavedBufferAttribute && !a.normalized && a.itemSize === 3 && a.array instanceof Float32Array;
    if (plain(P0) && plain(N0) && N0.count >= P0.count && (!IX || (!IX.isInterleavedBufferAttribute && !IX.normalized && IX.itemSize === 1))) { nm.getNormalMatrix(m4);
      const pa = P0.array, na = N0.array, nv = P0.count, e = m4.elements, q = nm.elements, e0 = e[0], e1 = e[1], e2 = e[2], e3 = e[3], e4 = e[4], e5 = e[5], e6 = e[6], e7 = e[7], e8 = e[8], e9 = e[9], e10 = e[10], e11 = e[11], e12 = e[12], e13 = e[13], e14 = e[14], e15 = e[15], q0 = q[0], q1 = q[1], q2 = q[2], q3 = q[3], q4 = q[4], q5 = q[5], q6 = q[6], q7 = q[7], q8 = q[8];
      const tp = new Float32Array(nv * 3), tn = new Float32Array(nv * 3);
      for (let i = 0, k = 0; i < nv; i++, k += 3) { const x = pa[k], y = pa[k + 1], z = pa[k + 2], den = e3 * x + e7 * y + e11 * z + e15, s = den === 1 ? 1 : 1 / den; tp[k] = (e0 * x + e4 * y + e8 * z + e12) * s; tp[k + 1] = (e1 * x + e5 * y + e9 * z + e13) * s; tp[k + 2] = (e2 * x + e6 * y + e10 * z + e14) * s;
        const a = na[k], b2 = na[k + 1], c2 = na[k + 2], nx = q0 * a + q3 * b2 + q6 * c2, ny = q1 * a + q4 * b2 + q7 * c2, nz = q2 * a + q5 * b2 + q8 * c2, t = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1); tn[k] = nx * t; tn[k + 1] = ny * t; tn[k + 2] = nz * t; }
      if (IX) { THREE.MathUtils.generateUUID();   // (the UUID of the old throw-away un-indexed copy: same draws from Math.random as before)
        const ia = IX.array, ni = ia.length, op = new Float32Array(ni * 3), on = new Float32Array(ni * 3); for (let i = 0, k = 0; i < ni; i++, k += 3) { const s = ia[i] * 3; op[k] = tp[s]; op[k + 1] = tp[s + 1]; op[k + 2] = tp[s + 2]; on[k] = tn[s]; on[k + 1] = tn[s + 1]; on[k + 2] = tn[s + 2]; }
        b.pos.push(op); b.nor.push(on); b.len += ni * 3; }
      else { b.pos.push(tp); b.nor.push(tn); b.len += nv * 3; }
    } else {
      const gg = ge.index ? ge.toNonIndexed() : ge, P = gg.attributes.position, N = gg.attributes.normal, jp = [], jn = []; nm.getNormalMatrix(m4);
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m4); jp.push(v.x, v.y, v.z); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); jn.push(v.x, v.y, v.z); }
      if (gg !== ge) gg.dispose(); b.pos.push(new Float32Array(jp)); b.nor.push(new Float32Array(jn)); b.len += jp.length; }
  }
  for (const o of keep) g.attach(o);                       // the few that cannot be baked stay as they are, moved up to the group
  for (const c of g.children.slice()) if (!keep.includes(c)) { c.traverse((o) => { if (o.isMesh && !keep.includes(o)) o.geometry.dispose(); }); g.remove(c); }
  for (const b of buckets.values()) {
    const fp = new Float32Array(b.len), fn = new Float32Array(b.len); let at = 0; for (let i = 0; i < b.pos.length; i++) { fp.set(b.pos[i], at); fn.set(b.nor[i], at); at += b.pos[i].length; }
    const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); ge.setAttribute('normal', new THREE.Float32BufferAttribute(fn, 3));
    const mm = new THREE.Mesh(ge, b.mat); mm.renderOrder = b.ro; mm.userData.noOutline = true; if (b.ol) mm.userData.isOutline = true; g.add(mm);
  }
}
// in-match player size: the racket at full stretch reaches ~2.1 m, matching the sim's hit zone (REACH_H)
const PLAYER_SCALE = 0.92;
// Serve holds fitted offline against game/model MD5 c5abe06fee2e39d73268d4c959432085.
// Drop and hit share the address until the server chooses the shot.
const gripPivot = new THREE.Vector3(), gripAxis = new THREE.Vector3(), gripTurn = new THREE.Quaternion();
const serveHoldPoses = [
  [[-0.132305596, -0.464906021, 0.485794559, 0.728259067], [-0.389418342, 0, 0, 0.921060994], [-0.561821613, -0.056370187, -0.082396074, 0.821212375]],
  [[-0.09974192, -0.478592789, 0.489620726, 0.721991715], [-0.389418342, 0, 0, 0.921060994], [-0.563259664, -0.039492702, -0.057726323, 0.823314368]],
  [[-0.133445905, 0.464968522, -0.485949416, 0.727907706], [-0.389418342, 0, 0, 0.921060994], [-0.561821613, 0.056370187, 0.082396074, 0.821212375]],
  [[-0.101150771, 0.478735831, -0.48985654, 0.721540779], [-0.389418342, 0, 0, 0.921060994], [-0.563259664, 0.039492702, 0.057726323, 0.823314368]],
  [[-0.095562802, -0.181965826, 0.789380285, 0.578476408], [-0.78332691, 0, 0, 0.621609968], [-0.335959518, -0.005644047, -0.016750511, 0.941710554]],
  [[-0.097734071, 0.181254603, -0.789720313, 0.577872518], [-0.78332691, 0, 0, 0.621609968], [-0.335959518, 0.005644047, 0.016750511, 0.941710554]],
  [[-0.433095964, -0.549001939, 0.53169577, 0.477832988], [-0.149438132, 0, 0, 0.988771078], [-0.520070158, -0.321400827, 0.219882136, 0.760184442]],
  [[-0.400418814, -0.564732512, 0.533921103, 0.485458772], [-0.149438132, 0, 0, 0.988771078], [-0.564070869, -0.044213906, -0.008292406, 0.824500104]],
  [[-0.433778552, 0.548808895, -0.531610969, 0.477529834], [-0.149438132, 0, 0, 0.988771078], [-0.520070158, 0.321400827, -0.219882136, 0.760184442]],
  [[-0.401292862, 0.564560137, -0.533822184, 0.485046149], [-0.149438132, 0, 0, 0.988771078], [-0.564070869, 0.025400337, 0.037127569, 0.824500104]],
  [[-0.415109363, -0.536621166, 0.641307634, 0.358394279], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.422406489, 0.535242793, -0.53619163, 0.497580593], [-0.149438132, 0, 0, 0.988771078], [-0.559504979, 0.132283828, 0.024810094, 0.81782616]],
  [[-0.371448487, 0.563616715, -0.538184935, 0.504697133], [-0.149438132, 0, 0, 0.988771078], [-0.550410156, 0.184137627, -0.125975328, 0.804532294]],
  [[-0.131365591, -0.154821472, 0.784854025, 0.585472077], [-0.78332691, 0, 0, 0.621609968], [-0.294102868, -0.369032575, 0.124344698, 0.87284412]],
  [[-0.104485655, -0.180743559, 0.791797744, 0.57399551], [-0.78332691, 0, 0, 0.621609968], [-0.335959518, -0.005644047, -0.016750511, 0.941710554]],
  [[-0.132991915, 0.154209195, -0.785014297, 0.585051475], [-0.78332691, 0, 0, 0.621609968], [-0.294102868, 0.369032575, -0.124344698, 0.87284412]],
  [[-0.106613877, 0.180025403, -0.792103172, 0.573408145], [-0.78332691, 0, 0, 0.621609968], [-0.335959518, 0.005644047, 0.016750511, 0.941710554]],
  [[-0.336038182, -0.6194082, 0.445621168, 0.552117376], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.270847236, -0.58868741, 0.333427895, 0.684773501], [-0.149438132, 0, 0, 0.988771078], [-0.561821613, -0.098122565, -0.018403081, 0.821212375]],
  [[-0.336847304, 0.619328807, -0.445589753, 0.551738611], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.27185548, 0.588860985, -0.333339681, 0.684267489], [-0.149438132, 0, 0, 0.988771078], [-0.52244099, 0.027925558, 0.040818674, 0.851239926]],
  [[-0.407581203, -0.548830811, 0.536014315, 0.495329141], [-0.149072159, -0.056292483, -0.041510941, 0.986349578], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.381966765, -0.569117962, 0.535694136, 0.493191573], [-0.149438132, 0, 0, 0.988771078], [-0.579054522, -0.009980523, -0.014588491, 0.815097188]],
  [[-0.407581203, -0.548830811, 0.536014315, 0.495329141], [-0.149438132, 0, 0, 0.988771078], [-0.559504979, 0.024810094, -0.132283828, 0.81782616]],
  [[-0.408396695, 0.548649178, -0.535922942, 0.494957391], [-0.149438132, 0, 0, 0.988771078], [-0.563259664, 0.039492702, 0.057726323, 0.823314368]],
  [[-0.382969067, 0.568948536, -0.535591184, 0.492721362], [-0.149438132, 0, 0, 0.988771078], [-0.579054522, 0.009980523, 0.014588491, 0.815097188]],
  [[-0.325480638, -0.618867162, 0.446129881, 0.558599964], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.290104208, -0.627713667, 0.421123211, 0.586915958], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.331178513, -0.626332318, 0.476816282, 0.520264214], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.326355163, 0.618799527, -0.446100423, 0.55818802], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.291171657, 0.627732011, -0.421082849, 0.586396473], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.383165614, 0.573418101, -0.534619625, 0.488423639], [-0.149438132, 0, 0, 0.988771078], [-0.539423558, 0.243903351, -0.16686326, 0.788473229]],
  [[-0.141850135, -0.46811574, 0.488534437, 0.722551242], [-0.389418342, 0, 0, 0.921060994], [-0.561821613, -0.056370187, -0.082396074, 0.821212375]],
  [[-0.252396211, -0.40119044, 0.685950263, 0.55210019], [-0.619068735, -0.010697171, -0.01407144, 0.785137864], [-0.319308786, 0, 0, 0.947650726]],
  [[-0.142945397, 0.468155602, -0.488669418, 0.722218212], [-0.389418342, 0, 0, 0.921060994], [-0.561821613, 0.056370187, 0.082396074, 0.821212375]],
  [[-0.251289649, 0.422647483, -0.683184788, 0.539889954], [-0.605186406, 0, 0, 0.796083799], [-0.319308786, 0, 0, 0.947650726]],
  [[-0.419529784, -0.551039346, 0.533654703, 0.485348387], [-0.149438132, 0, 0, 0.988771078], [-0.604078339, -0.027925558, -0.040818674, 0.795388811]],
  [[-0.389606393, -0.56419842, 0.54144826, 0.4865396], [-0.389024123, -0.041685125, -0.016911057, 0.920128577], [-0.319308786, 0, 0, 0.947650726]],
  [[-0.416113267, -0.60008675, 0.525843706, 0.436158272], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.42029628, 0.550843501, -0.533564962, 0.485006089], [-0.149438132, 0, 0, 0.988771078], [-0.604078339, 0.027925558, 0.040818674, 0.795388811]],
  [[-0.390557288, 0.564005538, -0.541351796, 0.486108004], [-0.389024123, 0.041685125, 0.016911057, 0.920128577], [-0.319308786, 0, 0, 0.947650726]],
  [[-0.331243827, -0.617098375, 0.446041122, 0.557238225], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.274828991, -0.592675195, 0.333153635, 0.67986307], [-0.149438132, 0, 0, 0.988771078], [-0.52244099, -0.027925558, -0.040818674, 0.851239926]],
  [[-0.336875126, -0.624313943, 0.476883184, 0.518969824], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.332074425, 0.617029467, -0.446010765, 0.556844333], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.2758274, 0.592830495, -0.333063447, 0.679367346], [-0.149438132, 0, 0, 0.988771078], [-0.52244099, 0.027925558, 0.040818674, 0.851239926]],
  [[-0.31282647, -0.580356556, 0.329043228, 0.676059481], [-0.149438132, 0, 0, 0.988771078], [-0.559504979, -0.132283828, -0.024810094, 0.81782616]],
  [[-0.283889151, -0.592907785, 0.332294595, 0.676348734], [-0.149438132, 0, 0, 0.988771078], [-0.563259664, -0.039492702, -0.057726323, 0.823314368]],
  [[-0.313598254, 0.580425285, -0.328961954, 0.675682363], [-0.149438132, 0, 0, 0.988771078], [-0.559504979, 0.132283828, 0.024810094, 0.81782616]],
  [[-0.284824332, 0.593042265, -0.332206353, 0.675880841], [-0.149438132, 0, 0, 0.988771078], [-0.563259664, 0.039492702, 0.057726323, 0.823314368]],
  [[-0.123550086, -0.156755112, 0.783408648, 0.588586529], [-0.78332691, 0, 0, 0.621609968], [-0.305047334, 0.094362198, 0.280049939, 0.905325318]],
  [[-0.095853469, -0.182970421, 0.790102085, 0.577124452], [-0.78332691, 0, 0, 0.621609968], [-0.335959518, -0.005644047, -0.016750511, 0.941710554]],
  [[-0.123550086, -0.156755112, 0.783408648, 0.588586529], [-0.78332691, 0, 0, 0.621609968], [-0.294102868, -0.369032575, 0.124344698, 0.87284412]],
  [[-0.125224385, 0.156139209, -0.783593052, 0.588150771], [-0.78332691, 0, 0, 0.621609968], [-0.305047334, -0.094362198, -0.280049939, 0.905325318]],
  [[-0.098045175, 0.182250019, -0.790443136, 0.576516889], [-0.78332691, 0, 0, 0.621609968], [-0.335959518, 0.005644047, 0.016750511, 0.941710554]],
  [[-0.250746904, 0.052430376, -0.599525065, 0.758252427], [-0.78332691, 0, 0, 0.621609968], [-0.319308786, 0, 0, 0.947650726]],
  [[-0.148722146, -0.149551089, 0.787265484, 0.579421481], [-0.78332691, 0, 0, 0.621609968], [-0.294102868, -0.369032575, 0.124344698, 0.87284412]],
  [[-0.095803279, -0.476090566, 0.48782613, 0.725386222], [-0.389418342, 0, 0, 0.921060994], [-0.563259664, -0.039492702, -0.057726323, 0.823314368]],
  [[-0.150228982, 0.148955379, -0.787375414, 0.579036706], [-0.78332691, 0, 0, 0.621609968], [-0.294102868, 0.369032575, -0.124344698, 0.87284412]],
  [[-0.097223607, 0.476248772, -0.488073156, 0.72492708], [-0.389418342, 0, 0, 0.921060994], [-0.563259664, 0.039492702, 0.057726323, 0.823314368]],
  [[-0.422624285, -0.548719214, 0.533594872, 0.485358064], [-0.149438132, 0, 0, 0.988771078], [-0.604078339, -0.027925558, -0.040818674, 0.795388811]],
  [[-0.398591635, -0.568296089, 0.533446327, 0.483321093], [-0.149438132, 0, 0, 0.988771078], [-0.564070869, -0.025400337, -0.037127569, 0.824500104]],
  [[-0.344109249, -0.610074998, 0.526500562, 0.481865624], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.423363237, 0.548529437, -0.533506608, 0.48502549], [-0.149438132, 0, 0, 0.988771078], [-0.604078339, 0.027925558, 0.040818674, 0.795388811]],
  [[-0.39949865, 0.568112235, -0.533345686, 0.482899261], [-0.149438132, 0, 0, 0.988771078], [-0.564070869, 0.025400337, 0.037127569, 0.824500104]],
  [[-0.423363237, 0.548529437, -0.533506608, 0.48502549], [-0.197973871, 0.048901712, -0.007390771, 0.978958807], [-0.564642473, 0, 0, 0.825335615]],
  [[0.103282242, -0.337442409, 0.668024419, 0.655140271], [-0.605186406, 0, 0, 0.796083799], [-0.564642473, 0, 0, 0.825335615]],
  [[0.102830053, 0.336637945, -0.66928249, 0.654340754], [-0.605186406, 0, 0, 0.796083799], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.370901112, -0.563299152, 0.538315365, 0.505314752], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615], -0.21],
  [[-0.417884566, -0.556335176, 0.532852711, 0.481592825], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615], -0.75],
  [[-0.372557807, -0.589765189, 0.532554806, 0.479336083], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615]],
  [[-0.418683763, 0.55612335, -0.532761413, 0.481244223], [-0.149438132, 0, 0, 0.988771078], [-0.564642473, 0, 0, 0.825335615], -0.75],
];
// Paw-local cork anchors and player-local axes fitted offline on model 9689621cd7b62bf22983a591822ef661.
const serviceGrips = {
  "cat|L|bare": {"anchor":[0.030764939,-0.073771872,-0.095451479],"axis":[0.103680071,0.456666667,-0.883575689]},
  "cat|L|helmet": {"anchor":[0.030764939,-0.073771872,-0.095451479],"axis":[0.103680071,0.456666667,-0.883575689]},
  "cat|L|demon": {"anchor":[0.016626874,-0.093734639,-0.082761341],"axis":[0.303867623,0.37,-0.877931927]},
  "cat|R|bare": {"anchor":[-0.030892876,-0.073697946,-0.095460654],"axis":[-0.103680071,0.456666667,-0.883575689]},
  "cat|R|helmet": {"anchor":[-0.030892876,-0.073697946,-0.095460654],"axis":[-0.103680071,0.456666667,-0.883575689]},
  "cat|R|demon": {"anchor":[-0.016729924,-0.093649788,-0.082829216],"axis":[-0.303867623,0.37,-0.877931927]},
  "bunny|L|bare": {"anchor":[0.030764939,-0.073771872,-0.095451479],"axis":[0.103680071,0.456666667,-0.883575689]},
  "bunny|L|helmet": {"anchor":[0.025547009,-0.098331253,-0.075102375],"axis":[0.184123467,0.3244384948,-0.9278136731],"free":[-0.6401035237,-0.1367880754,-0.1302179121,0.744714574],"arm":[-0.0091849194,-0.2399682523,0.7406484109,0.6275115987]},
  "bunny|L|demon": {"anchor":[0.025547009,-0.098331253,-0.075102375],"axis":[0.192834247,0.23,-0.953894624]},
  "bunny|R|bare": {"anchor":[-0.030892876,-0.073697946,-0.095460654],"axis":[-0.103680071,0.456666667,-0.883575689]},
  "bunny|R|helmet": {"anchor":[-0.025611056,-0.09827806,-0.075145652],"axis":[-0.1845359829,0.3244340398,-0.9277332725],"free":[-0.6401035237,0.1367880754,0.1302179121,0.744714574],"arm":[-0.0113719713,0.239400756,-0.7412304393,0.627005097]},
  "bunny|R|demon": {"anchor":[-0.025611056,-0.09827806,-0.075145652],"axis":[-0.192834247,0.23,-0.953894624]},
  "bear|L|bare": {"anchor":[0.042245163,-0.106599218,-0.047258336],"axis":[0.065407297,0.09,-0.993791671]},
  "bear|L|helmet": {"anchor":[0.03441513,-0.109416035,-0.047641973],"axis":[0.0624282572,0.1857995937,-0.98060248],"free":[-0.643508083,-0.1153921337,-0.1098496538,0.7486755346],"arm":[-0.400418814,-0.564732512,0.533921103,0.485458772]},
  "bear|L|demon": {"anchor":[0.058222561,-0.106279048,-0.028058263],"axis":[-0.067886787,-0.05,-0.996439353]},
  "bear|R|bare": {"anchor":[-0.042268833,-0.106580657,-0.047271706],"axis":[-0.065407297,0.09,-0.993791671]},
  "bear|R|helmet": {"anchor":[-0.046388619,-0.090525906,-0.06838132],"axis":[0.0257054987,0.4044815746,-0.9141848189],"free":[-0.643508083,0.1153921337,0.1098496538,0.7486755346],"arm":[-0.401292862,0.564560137,-0.533822184,0.485046149]},
  "bear|R|demon": {"anchor":[-0.058209493,-0.106292738,-0.028042653],"axis":[0.067886787,-0.05,-0.996439353]},
  "panda|L|bare": {"anchor":[0.02117727,-0.087452173,-0.083338573],"axis":[-0.016065602,0.316666667,-0.948400822]},
  "panda|L|helmet": {"anchor":[0.005417099,-0.123684631,-0.02232999],"axis":[0.146449281,-0.136666667,-0.97973202],"free":[-0.61456173,-0.069558356,-0.056919142,0.783731923]},
  "panda|L|demon": {"anchor":[0.01384699,-0.107390014,-0.060945999],"axis":[0.065407297,0.09,-0.993791671]},
  "panda|R|bare": {"anchor":[-0.021269987,-0.08743894,-0.083327011],"axis":[0.016065602,0.316666667,-0.948400822]},
  "panda|R|helmet": {"anchor":[-0.005377239,-0.123680233,-0.022371375],"axis":[-0.146449281,-0.136666667,-0.97973202],"free":[-0.61456173,0.069558356,0.056919142,0.783731923]},
  "panda|R|demon": {"anchor":[-0.021269987,-0.08743894,-0.083327011],"axis":[0.016065602,0.316666667,-0.948400822]},
  "fox|L|bare": {"anchor":[0.043909641,-0.110462489,-0.048941404],"axis":[0.065407297,0.09,-0.993791671]},
  "fox|L|helmet": {"anchor":[0.025709698,-0.098895949,-0.07544318],"axis":[0.184123467,0.3244384948,-0.9278136731],"free":[-0.6401035237,-0.1367880754,-0.1302179121,0.744714574],"arm":[-0.0699848727,-0.2044956145,0.7742154386,0.5948731924]},
  "fox|L|demon": {"anchor":[0.043909641,-0.110462489,-0.048941404],"axis":[0.065407297,0.09,-0.993791671]},
  "fox|R|bare": {"anchor":[-0.043934984,-0.110442616,-0.048955719],"axis":[-0.065407297,0.09,-0.993791671]},
  "fox|R|helmet": {"anchor":[-0.025774392,-0.098842218,-0.075486894],"axis":[-0.1845359829,0.3244340398,-0.9277332725],"free":[-0.6401035237,0.1367880754,0.1302179121,0.744714574],"arm":[-0.1135339276,0.1958547161,-0.7785380907,0.5853455553]},
  "fox|R|demon": {"anchor":[-0.043934984,-0.110442616,-0.048955719],"axis":[-0.065407297,0.09,-0.993791671]},
  "frog|L|bare": {"anchor":[0.02595999,-0.099764711,-0.075967495],"axis":[0.192834247,0.23,-0.953894624]},
  "frog|L|helmet": {"anchor":[0.022041382,-0.089665936,-0.087619653],"axis":[0.0891713041,0.5413852607,-0.8360325819],"free":[-0.643508083,-0.1153921337,-0.1098496538,0.7486755346],"arm":[-0.2560469484,-0.5952739304,0.3162061499,0.6928943495]},
  "frog|L|demon": {"anchor":[0.02595999,-0.099764711,-0.075967495],"axis":[0.192834247,0.23,-0.953894624]},
  "frog|R|bare": {"anchor":[-0.026025679,-0.099710153,-0.076011882],"axis":[-0.192834247,0.23,-0.953894624]},
  "frog|R|helmet": {"anchor":[-0.048126645,-0.094719196,-0.071450998],"axis":[0.0257054987,0.4044815746,-0.9141848189],"free":[-0.643508083,0.1153921337,0.1098496538,0.7486755346],"arm":[-0.27185548,0.588860985,-0.333339681,0.684267489]},
  "frog|R|demon": {"anchor":[-0.026025679,-0.099710153,-0.076011882],"axis":[-0.192834247,0.23,-0.953894624]},
  "penguin|L|bare": {"anchor":[0.028239069,-0.096035791,-0.080619585],"axis":[-0.016065602,0.316666667,-0.948400822]},
  "penguin|L|helmet": {"anchor":[0.011806402,-0.111963612,-0.064596979],"axis":[0.192834247,0.23,-0.953894624]},
  "penguin|L|demon": {"anchor":[0.028239069,-0.096035791,-0.080619585],"axis":[-0.016065602,0.316666667,-0.948400822]},
  "penguin|R|bare": {"anchor":[-0.021036464,-0.115634142,-0.056258045],"axis":[-0.065407297,0.09,-0.993791671]},
  "penguin|R|helmet": {"anchor":[-0.011877943,-0.111920925,-0.064645498],"axis":[-0.192834247,0.23,-0.953894624]},
  "penguin|R|demon": {"anchor":[-0.021036464,-0.115634142,-0.056258045],"axis":[-0.065407297,0.09,-0.993791671]},
  "duck|L|bare": {"anchor":[0.026575067,-0.101899648,-0.077255972],"axis":[0.192834247,0.23,-0.953894624]},
  "duck|L|helmet": {"anchor":[0.017085562,-0.097009633,-0.085403808],"axis":[0.2898965555,0.4607916965,-0.8388271571],"free":[-0.6401035237,-0.1367880754,-0.1302179121,0.744714574],"arm":[-0.3046849257,-0.6380445003,0.4053004098,0.5794807066]},
  "duck|L|demon": {"anchor":[0.017085562,-0.097009633,-0.085403808],"axis":[0.303867623,0.37,-0.877931927]},
  "duck|R|bare": {"anchor":[-0.026643202,-0.101843059,-0.077302012],"axis":[-0.192834247,0.23,-0.953894624]},
  "duck|R|helmet": {"anchor":[-0.01719519,-0.096919365,-0.085476016],"axis":[-0.2902729004,0.460785159,-0.8387005905],"free":[-0.6401035237,0.1367880754,0.1302179121,0.744714574],"arm":[-0.3057390554,0.6380618297,-0.4052596019,0.5789347005]},
  "duck|R|demon": {"anchor":[-0.026643202,-0.101843059,-0.077302012],"axis":[-0.192834247,0.23,-0.953894624]},
  "hamster|L|bare": {"anchor":[0.059531938,-0.120395392,-0.002983354],"axis":[0.014063157,-0.276666667,-0.960863041]},
  "hamster|L|helmet": {"anchor":[0.049196748,-0.09757642,-0.073537289],"axis":[-0.0207434405,0.3610198021,-0.9323274168],"free":[-0.6620219359,-0.1126101202,-0.1126998304,0.7323555594],"arm":[-0.372557807,-0.589765189,0.532554806,0.479336083]},
  "hamster|L|demon": {"anchor":[0.059531938,-0.120395392,-0.002983354],"axis":[0.014063157,-0.276666667,-0.960863041]},
  "hamster|R|bare": {"anchor":[-0.059447914,-0.120434376,-0.003000192],"axis":[-0.014063157,-0.276666667,-0.960863041]},
  "hamster|R|helmet": {"anchor":[-0.049298224,-0.097545833,-0.073520225],"axis":[0.0257054987,0.4044815746,-0.9141848189],"free":[-0.643508083,0.1153921337,0.1098496538,0.7486755346],"arm":[-0.383165614,0.573418101,-0.534619625,0.488423639]},
  "hamster|R|demon": {"anchor":[-0.059447914,-0.120434376,-0.003000192],"axis":[-0.014063157,-0.276666667,-0.960863041]},
  "dog|L|bare": {"anchor":[0.030764939,-0.073771872,-0.095451479],"axis":[0.103680071,0.456666667,-0.883575689]},
  "dog|L|helmet": {"anchor":[0.025547009,-0.098331253,-0.075102375],"axis":[0.192834247,0.23,-0.953894624]},
  "dog|L|demon": {"anchor":[0.016626874,-0.093734639,-0.082761341],"axis":[0.303867623,0.37,-0.877931927]},
  "dog|R|bare": {"anchor":[-0.030892876,-0.073697946,-0.095460654],"axis":[-0.103680071,0.456666667,-0.883575689]},
  "dog|R|helmet": {"anchor":[-0.025611056,-0.09827806,-0.075145652],"axis":[-0.1891293618,0.2775591901,-0.9419081593],"free":[-0.6585194269,0.1334902226,0.1335965668,0.7284809416],"arm":[-0.251289649,0.422647483,-0.683184788,0.539889954]},
  "dog|R|demon": {"anchor":[-0.030892876,-0.073697946,-0.095460654],"axis":[-0.103680071,0.456666667,-0.883575689]},
  "sheep|L|bare": {"anchor":[0.016626874,-0.093734639,-0.082761341],"axis":[0.303867623,0.37,-0.877931927]},
  "sheep|L|helmet": {"anchor":[0.025547009,-0.098331253,-0.075102375],"axis":[0.184123467,0.3244384948,-0.9278136731],"free":[-0.6401035237,-0.1367880754,-0.1302179121,0.744714574],"arm":[-0.389606393,-0.56419842,0.54144826,0.4865396]},
  "sheep|L|demon": {"anchor":[0.025547009,-0.098331253,-0.075102375],"axis":[0.192834247,0.23,-0.953894624]},
  "sheep|R|bare": {"anchor":[-0.016729924,-0.093649788,-0.082829216],"axis":[-0.303867623,0.37,-0.877931927]},
  "sheep|R|helmet": {"anchor":[-0.016729924,-0.093649788,-0.082829216],"axis":[-0.2902729004,0.460785159,-0.8387005905],"free":[-0.6401035237,0.1367880754,0.1302179121,0.744714574],"arm":[-0.4089968717,0.5664947133,-0.5398057289,0.4694838383]},
  "sheep|R|demon": {"anchor":[-0.016729924,-0.093649788,-0.082829216],"axis":[-0.303867623,0.37,-0.877931927]},
  "koala|L|bare": {"anchor":[-0.015767002,-0.098836261,-0.078837563],"axis":[0.500954629,0.283333333,-0.817781561]},
  "koala|L|helmet": {"anchor":[0.05520074,-0.090613752,-0.070570616],"axis":[-0.016065602,0.316666667,-0.948400822]},
  "koala|L|demon": {"anchor":[0.016736308,-0.094515983,-0.083391777],"axis":[0.303867623,0.37,-0.877931927]},
  "koala|R|bare": {"anchor":[0.015687641,-0.098739381,-0.078965202],"axis":[-0.500954629,0.283333333,-0.817781561]},
  "koala|R|helmet": {"anchor":[-0.071294739,-0.066850102,-0.080172005],"axis":[0.211588487,0.403333333,-0.890254197]},
  "koala|R|demon": {"anchor":[-0.025857304,-0.099128593,-0.075660113],"axis":[-0.192834247,0.23,-0.953894624]},
  "tiger|L|bare": {"anchor":[0.030205645,-0.072496963,-0.094146836],"axis":[0.103680071,0.456666667,-0.883575689]},
  "tiger|L|helmet": {"anchor":[0.030205645,-0.072496963,-0.094146836],"axis":[0.09555359,0.4990325184,-0.8612990521],"free":[-0.6585194269,-0.1334902226,-0.1335965668,0.7284809416],"arm":[-0.2689792896,-0.5998190005,0.3152838013,0.6844438856]},
  "tiger|L|demon": {"anchor":[0.01641757,-0.092240225,-0.081555555],"axis":[0.3038676229,0.3699999999,-0.8779319267],"free":[-0.6765237768,-0.1301089428,-0.136891728,0.7117920323],"arm":[-0.2958289903,-0.5719499802,0.3434478099,0.6836680705]},
  "tiger|R|bare": {"anchor":[-0.030329856,-0.07242519,-0.094155744],"axis":[-0.103680071,0.456666667,-0.883575689]},
  "tiger|R|helmet": {"anchor":[-0.030329856,-0.07242519,-0.094155744],"axis":[-0.095744744,0.4990299543,-0.8612793094],"free":[-0.6585194269,0.1334902226,0.1335965668,0.7284809416],"arm":[-0.2699108167,0.5999768155,-0.3152072829,0.683973933]},
  "tiger|R|demon": {"anchor":[-0.016517619,-0.092157844,-0.081621454],"axis":[-0.3038676229,0.3699999999,-0.8779319267],"free":[-0.6765237768,0.1301089428,0.136891728,0.7117920323],"arm":[-0.2966099601,0.5720207193,-0.3433682794,0.683310363]},
  "otter|L|bare": {"anchor":[0.022061379,-0.067515778,-0.10316963],"axis":[0.19896871,0.596666667,-0.777431888]},
  "otter|L|helmet": {"anchor":[0.025792282,-0.099182596,-0.075616177],"axis":[0.1889216749,0.2775624237,-0.9419488849],"free":[-0.6585194269,-0.1334902226,-0.1335965668,0.7284809416],"arm":[-0.0786236539,-0.1948086878,0.7813483278,0.587675665]},
  "otter|L|demon": {"anchor":[0.044037584,-0.110759449,-0.049070777],"axis":[0.065407297,0.09,-0.993791671]},
  "otter|R|bare": {"anchor":[-0.022230905,-0.0674104,-0.103199524],"axis":[-0.19896871,0.596666667,-0.777431888]},
  "otter|R|helmet": {"anchor":[-0.025857304,-0.099128593,-0.075660113],"axis":[-0.1891293618,0.2775591901,-0.9419081593],"free":[-0.6585194269,0.1334902226,0.1335965668,0.7284809416],"arm":[-0.0934587616,0.1846439429,-0.7757847145,0.5960957569]},
  "otter|R|demon": {"anchor":[-0.022230905,-0.0674104,-0.103199524],"axis":[-0.19896871,0.596666667,-0.777431888]},
  "unicorn|L|bare": {"anchor":[0.043288829,-0.109021579,-0.048313659],"axis":[0.065407297,0.09,-0.993791671]},
  "unicorn|L|helmet": {"anchor":[0.030481159,-0.073124997,-0.094789518],"axis":[0.072858425,0.5954668916,-0.8000692664],"free":[-0.6136518115,-0.1412609977,-0.1253515566,0.7666575324],"arm":[-0.0713024051,-0.5117497775,0.4920046427,0.7006850671]},
  "unicorn|L|demon": {"anchor":[0.043288829,-0.109021579,-0.048313659],"axis":[0.065407297,0.09,-0.993791671]},
  "unicorn|R|bare": {"anchor":[-0.043313548,-0.109002195,-0.048327621],"axis":[-0.065407297,0.09,-0.993791671]},
  "unicorn|R|helmet": {"anchor":[-0.030607206,-0.073052164,-0.094798557],"axis":[-0.0734867,0.5954692893,-0.800010019],"free":[-0.6136518115,0.1412609977,0.1253515566,0.7666575324],"arm":[-0.0727086119,0.5118848383,-0.4923223468,0.7002185919]},
  "unicorn|R|demon": {"anchor":[-0.043313548,-0.109002195,-0.048327621],"axis":[-0.065407297,0.09,-0.993791671]},
  "dragon|L|bare": {"anchor":[0.016350486,-0.091761246,-0.081169085],"axis":[0.303867623,0.37,-0.877931927]},
  "dragon|L|helmet": {"anchor":[0.053680397,-0.088065383,-0.068592714],"axis":[-0.0278444057,0.4024532703,-0.9150169694],"free":[-0.6401035237,-0.1367880754,-0.1302179121,0.744714574],"arm":[-0.398591635,-0.568296089,0.533446327,0.483321093]},
  "dragon|L|demon": {"anchor":[0.053680397,-0.088065383,-0.068592714],"axis":[-0.016065602,0.316666667,-0.948400822]},
  "dragon|R|bare": {"anchor":[-0.016449572,-0.091679657,-0.08123435],"axis":[-0.303867623,0.37,-0.877931927]},
  "dragon|R|helmet": {"anchor":[-0.053765934,-0.088025693,-0.068575581],"axis":[0.0274358821,0.402453135,-0.9150293692],"free":[-0.6401035237,0.1367880754,0.1302179121,0.744714574],"arm":[-0.39949865,0.568112235,-0.533345686,0.482899261]},
  "dragon|R|demon": {"anchor":[-0.016449572,-0.091679657,-0.08123435],"axis":[-0.303867623,0.37,-0.877931927]}
};
const serveHoldIndex = {
  "cat|L|bare": 0,
  "cat|L|helmet": 1,
  "cat|L|demon": 0,
  "cat|R|bare": 2,
  "cat|R|helmet": 3,
  "cat|R|demon": 2,
  "bunny|L|helmet": 4,
  "bunny|R|helmet": 5,
  "bear|L|bare": 6,
  "bear|L|helmet": 7,
  "bear|L|demon": 6,
  "bear|R|bare": 8,
  "bear|R|helmet": 9,
  "bear|R|demon": 8,
  "panda|L|bare": 10,
  "panda|L|demon": 10,
  "panda|R|bare": 11,
  "panda|R|helmet": 12,
  "panda|R|demon": 11,
  "fox|L|bare": 13,
  "fox|L|helmet": 14,
  "fox|L|demon": 13,
  "fox|R|bare": 15,
  "fox|R|helmet": 16,
  "fox|R|demon": 15,
  "frog|L|bare": 17,
  "frog|L|helmet": 18,
  "frog|L|demon": 17,
  "frog|R|bare": 19,
  "frog|R|helmet": 20,
  "frog|R|demon": 19,
  "penguin|L|bare": 21,
  "penguin|L|helmet": 22,
  "penguin|L|demon": 23,
  "penguin|R|bare": 24,
  "penguin|R|helmet": 25,
  "penguin|R|demon": 24,
  "duck|L|bare": 26,
  "duck|L|helmet": 27,
  "duck|L|demon": 28,
  "duck|R|bare": 29,
  "duck|R|helmet": 30,
  "duck|R|demon": 29,
  "hamster|R|helmet": 31,
  "dog|L|bare": 32,
  "dog|L|helmet": 33,
  "dog|L|demon": 32,
  "dog|R|bare": 34,
  "dog|R|helmet": 35,
  "dog|R|demon": 34,
  "sheep|L|bare": 36,
  "sheep|L|helmet": 37,
  "sheep|L|demon": 38,
  "sheep|R|bare": 39,
  "sheep|R|helmet": 40,
  "sheep|R|demon": 39,
  "koala|L|bare": 41,
  "koala|L|helmet": 42,
  "koala|L|demon": 43,
  "koala|R|bare": 44,
  "koala|R|helmet": 45,
  "koala|R|demon": 44,
  "tiger|L|bare": 46,
  "tiger|L|helmet": 47,
  "tiger|L|demon": 46,
  "tiger|R|bare": 48,
  "tiger|R|helmet": 49,
  "tiger|R|demon": 48,
  "otter|L|bare": 50,
  "otter|L|helmet": 51,
  "otter|L|demon": 52,
  "otter|R|bare": 53,
  "otter|R|helmet": 54,
  "otter|R|demon": 55,
  "unicorn|L|bare": 56,
  "unicorn|L|helmet": 57,
  "unicorn|L|demon": 56,
  "unicorn|R|bare": 58,
  "unicorn|R|helmet": 59,
  "unicorn|R|demon": 58,
  "dragon|L|bare": 60,
  "dragon|L|helmet": 61,
  "dragon|L|demon": 62,
  "dragon|R|bare": 63,
  "dragon|R|helmet": 64,
  "dragon|R|demon": 65,
  "bunny|L|bare": 66,
  "bunny|L|demon": 66,
  "bunny|R|bare": 67,
  "bunny|R|demon": 67,
  "panda|L|helmet": 68,
  "hamster|L|bare": 69,
  "hamster|L|helmet": 70,
  "hamster|L|demon": 69,
  "hamster|R|bare": 71,
  "hamster|R|demon": 71,
};
const serveDemonKit = S.GEAR.filter(g => g.set === 'demon').map(g => g.id);
// ===== A8 (2026-11-25): one serve setup per character x hand x outfit =====
// A setup = racket-arm pose + shuttle grip + free-arm pose + how far the release push may go. Order: the baked setup of an exact
// baked outfit (bare / helmet only / full demon kit); then the low side-held setups (serveSafe entries with side: racket hand
// lowered beside the hip, shaft below the chest - measured with every shirt, shorts, shoes and wristband); then bare / helmet /
// demon; then the conservative chest-level ones. The first one whose racket, both forearms and the shuttle keep their room
// from the REAL meshes of the worn items (ready pose and the release push) is used; the most conservative one otherwise. A
// setup is only offered with the rackets / wristbands it was measured with offline (body, legs, shuttle, other hand). Solved once
// per character x hand x outfit and remembered: no mesh test runs per frame. The racket never goes past the shuttle: every
// setup has its string bed behind the cork, and nothing here moves the racket forward.
// Cost: the point clouds of the movers and the triangle grids of the worn items (upper-body frame, head frame) are built once
// per model when the match character is built (serveWarm); a candidate is first refused on a thinned cloud, only a candidate
// that survives is tested with every point.
// serveSafe: "char|hand" -> [setup, ...]; side: 1 = low side-held (tried first), no: worn items it is not used with.
// serveOwn: "char|hand|bare/helmet/demon" -> [racket bits, wristband bits] the baked setup keeps its room with (measured offline).
// serveMove: "char|hand|setup" -> [shoulder push scale, elbow push scale, way out of the free hand] measured safe for that setup;
// a 4th value 1 = no clean release was found for that baked setup, it is not used any more.
// Both are generated by review/serve-a8/patches/05_tables.py from measurements; do not edit by hand.
// A8-TABLES-BEGIN
const serveSafe = {
  "cat|L": [{"name":"side","side":1,"anyShirt":true,"rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","nj_racket","pr_racket","cb_racket","ch_racket","rk_racket","dt_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","sm_racket","dm_racket","kn_racket","ic_racket"],"q":[[0.453736771,-0.427404398,-0.003802772,-0.781942429],[-0.015109261,0,0,0.999885849],[-0.582513112,0.047333706,0.490246751,-0.646603524]],"fp":"hold","grip":{"anchor":[0.030764939,-0.073771872,-0.095451479],"axis":[0.056762566,0.510392387,-0.858066211],"free":[-0.663630558,-0.129326914,-0.117309679,0.727397739],"freeEl":[-0.186059693,-0.008441668,-0.039088171,0.981724322]}},{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.247539051,-0.524961302,0.535554169,0.613450717],[-0.331456299,0,0,0.943470573],[-0.536559632,-0.041324115,-0.056429774,0.840958833]],"fp":"hold","grip":{"anchor":[0.030764939,-0.073771872,-0.095451479],"axis":[0.056762566,0.510392387,-0.858066211],"free":[-0.663630558,-0.129326914,-0.117309679,0.727397739],"freeEl":[-0.186059693,-0.008441668,-0.039088171,0.981724322]}},{"name":"safe2","rackets":["nj_racket","dt_racket","sm_racket","kn_racket"],"q":[[-0.085546066,-0.453269543,0.584489012,0.66753366],[-0.390890138,0,0,0.920437342],[-0.598013991,-0.036983402,-0.059365224,0.798427996]],"fp":"hold","grip":{"anchor":[0.030764939,-0.073771872,-0.095451479],"axis":[0.056762566,0.510392387,-0.858066211],"free":[-0.663630558,-0.129326914,-0.117309679,0.727397739],"freeEl":[-0.186059693,-0.008441668,-0.039088171,0.981724322]}}],
  "cat|R": [{"name":"side","side":1,"anyShirt":true,"rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","nj_racket","pr_racket","cb_racket","ch_racket","rk_racket","dt_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","sm_racket","dm_racket","kn_racket","ic_racket"],"q":[[0.453736771,0.427404398,0.003802772,-0.781942429],[-0.015109261,0,0,0.999885849],[-0.582513112,-0.047333706,-0.490246751,-0.646603524]],"fp":"hold","grip":{"anchor":[-0.030764939,-0.073771872,-0.095451479],"axis":[-0.056762566,0.510392387,-0.858066211],"free":[-0.663630558,0.129326914,0.117309679,0.727397739],"freeEl":[-0.186059693,0.008441668,0.039088171,0.981724322]}},{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.247539051,0.524961302,-0.535554169,0.613450717],[-0.331456299,0,0,0.943470573],[-0.536559632,0.041324115,0.056429774,0.840958833]],"fp":"hold","grip":{"anchor":[-0.030764939,-0.073771872,-0.095451479],"axis":[-0.056762566,0.510392387,-0.858066211],"free":[-0.663630558,0.129326914,0.117309679,0.727397739],"freeEl":[-0.186059693,0.008441668,0.039088171,0.981724322]}},{"name":"safe2","rackets":["nj_racket","dt_racket","sm_racket","kn_racket"],"q":[[-0.085546066,0.453269543,-0.584489012,0.66753366],[-0.390890138,0,0,0.920437342],[-0.598013991,0.036983402,0.059365224,0.798427996]],"fp":"hold","grip":{"anchor":[-0.030764939,-0.073771872,-0.095451479],"axis":[-0.056762566,0.510392387,-0.858066211],"free":[-0.663630558,0.129326914,0.117309679,0.727397739],"freeEl":[-0.186059693,0.008441668,0.039088171,0.981724322]}}],
  "bear|L": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.363983452,-0.580916272,0.523426301,0.506040749],[-0.159085959,0,0,0.987264735],[-0.569702702,-0.044156095,-0.008594928,0.82061879]],"fp":"holdHelmet","grip":{"anchor":[0.03441513,-0.109416035,-0.047641973],"axis":[0.073816217,0.318791278,-0.944946182],"free":[-0.625227851,-0.093607839,-0.134439841,0.763055461],"freeEl":[-0.155268206,0,0,0.987872352]}}],
  "bear|R": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.363983452,0.580916272,-0.523426301,0.506040749],[-0.159085959,0,0,0.987264735],[-0.569702702,0.044156095,0.008594928,0.82061879]],"fp":"holdHelmet","grip":{"anchor":[-0.03441513,-0.109416035,-0.047641973],"axis":[-0.073816217,0.318791278,-0.944946182],"free":[-0.625227851,0.093607839,0.134439841,0.763055461],"freeEl":[-0.155268206,0,0,0.987872352]}}],
  "fox|L": [{"name":"side","side":1,"anyShirt":true,"rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","nj_racket","pr_racket","cb_racket","ch_racket","rk_racket","dt_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","sm_racket","dm_racket","kn_racket","ic_racket"],"q":[[0.035631391,-0.781708479,0.416467042,0.462836322],[-0.024135146,0,0,0.999708705],[-0.557659346,-0.038502697,0.442711474,0.701099242]],"fp":"hold","grip":{"anchor":[0.025709698,-0.098895949,-0.07544318],"axis":[-0.037064903,0.401752174,-0.914998024],"free":[-0.595174682,-0.207681727,0.029103754,0.775750199],"freeEl":[-0.193117738,-0.008160236,-0.039147891,0.980360338]}},{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","nj_racket","pr_racket","cb_racket","ch_racket","rk_racket","dt_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","sm_racket","dm_racket","kn_racket","ic_racket"],"q":[[-0.11762987,-0.478009806,0.63894451,0.591117376],[-0.568025647,0,0,0.823010853],[-0.351628678,-0.005363716,-0.01684237,0.93597267]],"fp":"hold","grip":{"anchor":[0.025709698,-0.098895949,-0.07544318],"axis":[0.139360369,0.406872344,-0.902792104],"free":[-0.611851615,-0.133602643,-0.110131456,0.771789478],"freeEl":[-0.193117738,-0.008160236,-0.039147891,0.980360338]}}],
  "fox|R": [{"name":"side","side":1,"anyShirt":true,"rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","nj_racket","pr_racket","cb_racket","ch_racket","rk_racket","dt_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","sm_racket","dm_racket","kn_racket","ic_racket"],"q":[[0.035631391,0.781708479,-0.416467042,0.462836322],[-0.024135146,0,0,0.999708705],[-0.557659346,0.038502697,-0.442711474,0.701099242]],"fp":"hold","grip":{"anchor":[-0.025709698,-0.098895949,-0.07544318],"axis":[0.037064903,0.401752174,-0.914998024],"free":[-0.595174682,0.207681727,-0.029103754,0.775750199],"freeEl":[-0.193117738,0.008160236,0.039147891,0.980360338]}},{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","nj_racket","pr_racket","cb_racket","ch_racket","rk_racket","dt_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","sm_racket","dm_racket","kn_racket","ic_racket"],"q":[[-0.11762987,0.478009806,-0.63894451,0.591117376],[-0.568025647,0,0,0.823010853],[-0.351628678,0.005363716,0.01684237,0.93597267]],"fp":"hold","grip":{"anchor":[-0.025709698,-0.098895949,-0.07544318],"axis":[-0.139360369,0.406872344,-0.902792104],"free":[-0.611851615,0.133602643,0.110131456,0.771789478],"freeEl":[-0.193117738,0.008160236,0.039147891,0.980360338]}}],
  "penguin|L": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.358682618,-0.565021424,0.538047449,0.51244757],[-0.177082547,0,0,0.984196003],[-0.579888607,-0.009965584,-0.0145987,0.814504002]],"fp":"holdPenguin","grip":{"anchor":[0.011806402,-0.111963612,-0.064596979],"axis":[0.203801883,0.291291351,-0.934673281],"free":[-0.671495488,-0.099044723,-0.085265492,0.729392725],"freeEl":[-0.183871222,-0.00426743,-0.019538058,0.982746878]}}],
  "penguin|R": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.358682618,0.565021424,-0.538047449,0.51244757],[-0.177082547,0,0,0.984196003],[-0.579888607,0.009965584,0.0145987,0.814504002]],"fp":"holdPenguin","grip":{"anchor":[-0.011806402,-0.111963612,-0.064596979],"axis":[-0.203801883,0.291291351,-0.934673281],"free":[-0.671495488,0.099044723,0.085265492,0.729392725],"freeEl":[-0.183871222,0.00426743,0.019538058,0.982746878]}}],
  "sheep|L": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.359255188,-0.538317644,0.58195287,0.492423274],[-0.336659929,-0.042570234,-0.0145399,0.940551146],[-0.473476591,0,0,0.880806402]],"fp":"hold","grip":{"anchor":[0.025547009,-0.098331253,-0.075102375],"axis":[0.178446958,0.391820506,-0.902570426],"free":[-0.615120733,-0.146968594,-0.124341523,0.764569095],"freeEl":[-0.194279868,-0.008113818,-0.039157538,0.980130698]}}],
  "sheep|R": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.359255188,0.538317644,-0.58195287,0.492423274],[-0.336659929,0.042570234,0.0145399,0.940551146],[-0.473476591,0,0,0.880806402]],"fp":"hold","grip":{"anchor":[-0.025547009,-0.098331253,-0.075102375],"axis":[-0.178446958,0.391820506,-0.902570426],"free":[-0.615120733,0.146968594,0.124341523,0.764569095],"freeEl":[-0.194279868,0.008113818,0.039157538,0.980130698]}}],
  "tiger|L": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.298747099,-0.592656371,0.482986026,0.571168184],[-0.148335803,0,0,0.98893705],[-0.628825816,-0.034629971,-0.060768141,0.774394015]],"fp":"hold","grip":{"anchor":[0.030205645,-0.072496963,-0.094146836],"axis":[0.09213068,0.579523986,-0.80973075],"free":[-0.624444062,-0.176412247,-0.126527902,0.750292625],"freeEl":[-0.18710063,-0.008400213,-0.0390971,0.981526468]}},{"name":"safe2","rackets":["nj_racket","rk_racket","dt_racket","sm_racket","kn_racket"],"q":[[-0.345678012,-0.586096617,0.505995958,0.530061843],[-0.058462128,0,0,0.998289627],[-0.683415965,-0.030124342,-0.063123101,0.726670913]],"fp":"hold","grip":{"anchor":[0.030205645,-0.072496963,-0.094146836],"axis":[0.060364084,0.591448911,-0.804079824],"free":[-0.622383021,-0.125743999,-0.123829251,0.76255763],"freeEl":[-0.192405715,-0.008188664,-0.039141955,0.980500328]}}],
  "tiger|R": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.298747099,0.592656371,-0.482986026,0.571168184],[-0.148335803,0,0,0.98893705],[-0.628825816,0.034629971,0.060768141,0.774394015]],"fp":"hold","grip":{"anchor":[-0.030205645,-0.072496963,-0.094146836],"axis":[-0.09213068,0.579523986,-0.80973075],"free":[-0.624444062,0.176412247,0.126527902,0.750292625],"freeEl":[-0.18710063,0.008400213,0.0390971,0.981526468]}},{"name":"safe2","rackets":["nj_racket","rk_racket","dt_racket","sm_racket","kn_racket"],"q":[[-0.345678012,0.586096617,-0.505995958,0.530061843],[-0.058462128,0,0,0.998289627],[-0.683415965,0.030124342,0.063123101,0.726670913]],"fp":"hold","grip":{"anchor":[-0.030205645,-0.072496963,-0.094146836],"axis":[-0.060364084,0.591448911,-0.804079824],"free":[-0.622383021,0.125743999,0.123829251,0.76255763],"freeEl":[-0.192405715,0.008188664,0.039141955,0.980500328]}}],
  "unicorn|L": [{"name":"side","side":1,"anyShirt":true,"rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","nj_racket","pr_racket","cb_racket","ch_racket","rk_racket","dt_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","sm_racket","dm_racket","kn_racket","ic_racket"],"q":[[-0.157453564,0.042634565,0.324525036,0.93170498],[-0.404085821,0,0,0.914721077],[0.35316013,0.24803547,0.630419041,-0.645234966]],"fp":"hold","grip":{"anchor":[0.030481159,-0.073124997,-0.094789518],"axis":[-0.146119064,0.512154762,-0.846372683],"free":[-0.668317154,-0.027243118,-0.041948313,0.742192921],"freeEl":[-0.19434072,-0.008111387,-0.039158042,0.980118634]}},{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.09864444,-0.541254727,0.521622553,0.652090873],[-0.409659393,0,0,0.912238555],[-0.493442392,-0.044118851,-0.054272727,0.866961708]],"fp":"hold","grip":{"anchor":[0.030481159,-0.073124997,-0.094789518],"axis":[0.022064074,0.652659219,-0.757330258],"free":[-0.5871842,-0.143130145,-0.103990012,0.78988262],"freeEl":[-0.19434072,-0.008111387,-0.039158042,0.980118634]}},{"name":"safe2","rackets":["nj_racket","dt_racket","sm_racket","kn_racket"],"q":[[-0.158316475,-0.51357881,0.612326682,0.579852337],[-0.419270262,0,0,0.907861469],[-0.508838304,-0.0431431,-0.055051565,0.858016071]],"fp":"hold","grip":{"anchor":[0.030481159,-0.073124997,-0.094789518],"axis":[0.022064074,0.652659219,-0.757330258],"free":[-0.5871842,-0.143130145,-0.103990012,0.78988262],"freeEl":[-0.19434072,-0.008111387,-0.039158042,0.980118634]}}],
  "unicorn|R": [{"name":"side","side":1,"anyShirt":true,"rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","nj_racket","pr_racket","cb_racket","ch_racket","rk_racket","dt_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","sm_racket","dm_racket","kn_racket","ic_racket"],"q":[[-0.157453564,-0.042634565,-0.324525036,0.93170498],[-0.404085821,0,0,0.914721077],[0.35316013,-0.24803547,-0.630419041,-0.645234966]],"fp":"hold","grip":{"anchor":[-0.030481159,-0.073124997,-0.094789518],"axis":[0.146119064,0.512154762,-0.846372683],"free":[-0.668317154,0.027243118,0.041948313,0.742192921],"freeEl":[-0.19434072,0.008111387,0.039158042,0.980118634]}},{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.09864444,0.541254727,-0.521622553,0.652090873],[-0.409659393,0,0,0.912238555],[-0.493442392,0.044118851,0.054272727,0.866961708]],"fp":"hold","grip":{"anchor":[-0.030481159,-0.073124997,-0.094789518],"axis":[-0.022064074,0.652659219,-0.757330258],"free":[-0.5871842,0.143130145,0.103990012,0.78988262],"freeEl":[-0.19434072,0.008111387,0.039158042,0.980118634]}},{"name":"safe2","rackets":["nj_racket","dt_racket","sm_racket","kn_racket"],"q":[[-0.158316475,0.51357881,-0.612326682,0.579852337],[-0.419270262,0,0,0.907861469],[-0.508838304,0.0431431,0.055051565,0.858016071]],"fp":"hold","grip":{"anchor":[-0.030481159,-0.073124997,-0.094789518],"axis":[-0.022064074,0.652659219,-0.757330258],"free":[-0.5871842,0.143130145,0.103990012,0.78988262],"freeEl":[-0.19434072,0.008111387,0.039158042,0.980118634]}}],
  "bunny|L": [{"name":"side","side":1,"anyShirt":true,"rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[0.34813256,-0.568548719,-0.067952882,-0.742252303],[0.024246766,0,0,0.999706004],[-0.65858292,0.037360949,0.350696459,-0.664744079]],"fp":"hold","grip":{"anchor":[0.025547009,-0.098331253,-0.075102375],"axis":[0.164849869,0.410491672,-0.896839511],"free":[-0.610726086,-0.142605682,-0.120280985,0.769551656],"freeEl":[-0.190583223,-0.008261391,-0.039126669,0.980856202]}},{"name":"side3","side":1,"anyShirt":true,"rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","nj_racket","pr_racket","cb_racket","ch_racket","rk_racket","dt_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","sm_racket","dm_racket","kn_racket","ic_racket"],"q":[[-0.151654627,-0.001023051,0.313273219,0.937475183],[-0.290039316,0,0,0.957014731],[-0.130656802,-0.260096146,0.73903392,-0.607542311]],"fp":"hold","grip":{"anchor":[0.025547009,-0.098331253,-0.075102375],"axis":[0.164849869,0.410491672,-0.896839511],"free":[-0.610726086,-0.142605682,-0.120280985,0.769551656],"freeEl":[-0.190583223,-0.008261391,-0.039126669,0.980856202]}},{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","nj_racket","pr_racket","cb_racket","ch_racket","rk_racket","dt_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","sm_racket","dm_racket","kn_racket","ic_racket"],"q":[[-0.15972657,-0.494747254,0.631268503,0.575510777],[-0.637625417,0,0,0.770346564],[-0.217805127,-0.007657796,-0.015930883,0.975832205]],"fp":"hold","grip":{"anchor":[0.025547009,-0.098331253,-0.075102375],"axis":[0.164849869,0.410491672,-0.896839511],"free":[-0.610726086,-0.142605682,-0.120280985,0.769551656],"freeEl":[-0.190583223,-0.008261391,-0.039126669,0.980856202]}}],
  "bunny|R": [{"name":"side","side":1,"anyShirt":true,"rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[0.34813256,0.568548719,0.067952882,-0.742252303],[0.024246766,0,0,0.999706004],[-0.65858292,-0.037360949,-0.350696459,-0.664744079]],"fp":"hold","grip":{"anchor":[-0.025547009,-0.098331253,-0.075102375],"axis":[-0.164849869,0.410491672,-0.896839511],"free":[-0.610726086,0.142605682,0.120280985,0.769551656],"freeEl":[-0.190583223,0.008261391,0.039126669,0.980856202]}},{"name":"side3","side":1,"anyShirt":true,"rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","nj_racket","pr_racket","cb_racket","ch_racket","rk_racket","dt_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","sm_racket","dm_racket","kn_racket","ic_racket"],"q":[[-0.151654627,0.001023051,-0.313273219,0.937475183],[-0.290039316,0,0,0.957014731],[-0.130656802,0.260096146,-0.73903392,-0.607542311]],"fp":"hold","grip":{"anchor":[-0.025547009,-0.098331253,-0.075102375],"axis":[-0.164849869,0.410491672,-0.896839511],"free":[-0.610726086,0.142605682,0.120280985,0.769551656],"freeEl":[-0.190583223,0.008261391,0.039126669,0.980856202]}},{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","nj_racket","pr_racket","cb_racket","ch_racket","rk_racket","dt_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","sm_racket","dm_racket","kn_racket","ic_racket"],"q":[[-0.15972657,0.494747254,-0.631268503,0.575510777],[-0.637625417,0,0,0.770346564],[-0.217805127,0.007657796,0.015930883,0.975832205]],"fp":"hold","grip":{"anchor":[-0.025547009,-0.098331253,-0.075102375],"axis":[-0.164849869,0.410491672,-0.896839511],"free":[-0.610726086,0.142605682,0.120280985,0.769551656],"freeEl":[-0.190583223,0.008261391,0.039126669,0.980856202]}}],
  "panda|L": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.33614744,-0.564475885,0.526190312,0.539903352],[-0.165135473,0,0,0.986270894],[-0.568563773,0,0,0.822639189]],"fp":"holdPanda","grip":{"anchor":[0.005417099,-0.123684631,-0.02232999],"axis":[0.099411716,-0.091234697,-0.990854954],"free":[-0.617180466,-0.0358186,-0.064418592,0.783361695],"freeEl":[-0.222037269,0,0,0.975038179]}}],
  "panda|R": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.33614744,0.564475885,-0.526190312,0.539903352],[-0.165135473,0,0,0.986270894],[-0.568563773,0,0,0.822639189]],"fp":"holdPanda","grip":{"anchor":[-0.005417099,-0.123684631,-0.02232999],"axis":[-0.099411716,-0.091234697,-0.990854954],"free":[-0.617180466,0.0358186,0.064418592,0.783361695],"freeEl":[-0.222037269,0,0,0.975038179]}}],
  "duck|L": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.381659167,-0.612595882,0.557591733,0.410065879],[-0.171924827,0,0,0.985110072],[-0.547468331,0,0,0.836826402]],"fp":"hold","grip":{"anchor":[0.017085562,-0.097009633,-0.085403808],"axis":[0.323556572,0.522763384,-0.788688525],"free":[-0.6254623,-0.182736452,-0.139538051,0.745609438],"freeEl":[-0.17821805,-0.008753385,-0.039019548,0.983178102]}},{"name":"safe2","rackets":["bc_racket","wn_racket","be_racket","ch_racket","rk_racket","dn_racket","dm_racket"],"q":[[-0.258328383,-0.628474837,0.485250212,0.550289067],[-0.122357549,0,0,0.992486086],[-0.645843717,0,0,0.763469641]],"fp":"hold","grip":{"anchor":[0.017085562,-0.097009633,-0.085403808],"axis":[0.281289662,0.547287841,-0.788258933],"free":[-0.617111112,-0.135178462,-0.133943659,0.763518012],"freeEl":[-0.177429119,-0.00878469,-0.039012512,0.983320782]}}],
  "duck|R": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.381659167,0.612595882,-0.557591733,0.410065879],[-0.171924827,0,0,0.985110072],[-0.547468331,0,0,0.836826402]],"fp":"hold","grip":{"anchor":[-0.017085562,-0.097009633,-0.085403808],"axis":[-0.323556572,0.522763384,-0.788688525],"free":[-0.6254623,0.182736452,0.139538051,0.745609438],"freeEl":[-0.17821805,0.008753385,0.039019548,0.983178102]}},{"name":"safe2","rackets":["bc_racket","wn_racket","be_racket","ch_racket","rk_racket","dn_racket","dm_racket"],"q":[[-0.258328383,0.628474837,-0.485250212,0.550289067],[-0.122357549,0,0,0.992486086],[-0.645843717,0,0,0.763469641]],"fp":"hold","grip":{"anchor":[-0.017085562,-0.097009633,-0.085403808],"axis":[-0.281289662,0.547287841,-0.788258933],"free":[-0.617111112,0.135178462,0.133943659,0.763518012],"freeEl":[-0.177429119,0.00878469,0.039012512,0.983320782]}}],
  "dog|L": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.15924413,-0.548059762,0.525813243,0.630707727],[-0.388448669,-0.014048622,-0.01072712,0.921300817],[-0.493355078,0,0,0.869828009]],"fp":"hold","grip":{"anchor":[0.025547009,-0.098331253,-0.075102375],"axis":[0.176461933,0.354280974,-0.918338814],"free":[-0.639478134,-0.146453417,-0.123318099,0.744588315],"freeEl":[-0.182793561,-0.008571624,-0.039059879,0.982337705]}},{"name":"safe2","rackets":["nj_racket","dt_racket","sm_racket","kn_racket"],"q":[[-0.222207107,-0.440448105,0.687819875,0.532478439],[-0.475936904,-0.012942476,-0.012038572,0.879301784],[-0.491957158,0,0,0.870619408]],"fp":"hold","grip":{"anchor":[0.025547009,-0.098331253,-0.075102375],"axis":[0.176461933,0.354280974,-0.918338814],"free":[-0.639478134,-0.146453417,-0.123318099,0.744588315],"freeEl":[-0.182793561,-0.008571624,-0.039059879,0.982337705]}}],
  "dog|R": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.15924413,0.548059762,-0.525813243,0.630707727],[-0.388448669,0.014048622,0.01072712,0.921300817],[-0.493355078,0,0,0.869828009]],"fp":"hold","grip":{"anchor":[-0.025547009,-0.098331253,-0.075102375],"axis":[-0.176461933,0.354280974,-0.918338814],"free":[-0.639478134,0.146453417,0.123318099,0.744588315],"freeEl":[-0.182793561,0.008571624,0.039059879,0.982337705]}},{"name":"safe2","rackets":["nj_racket","dt_racket","sm_racket","kn_racket"],"q":[[-0.222207107,0.440448105,-0.687819875,0.532478439],[-0.475936904,0.012942476,0.012038572,0.879301784],[-0.491957158,0,0,0.870619408]],"fp":"hold","grip":{"anchor":[-0.025547009,-0.098331253,-0.075102375],"axis":[-0.176461933,0.354280974,-0.918338814],"free":[-0.639478134,0.146453417,0.123318099,0.744588315],"freeEl":[-0.182793561,0.008571624,0.039059879,0.982337705]}}],
  "koala|L": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.279308175,-0.591830441,0.437690092,0.616563911],[-0.179938217,0,0,0.983677914],[-0.53918901,-0.027112076,-0.041363465,0.840731355]],"fp":"hold","grip":{"anchor":[0.05520074,-0.090613752,-0.070570616],"axis":[-0.043588963,0.40311805,-0.914109315],"free":[-0.645966035,-0.127012417,-0.12708068,0.741920635],"freeEl":[-0.192420801,-0.008188062,-0.039142081,0.980497368]}}],
  "koala|R": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.279308175,0.591830441,-0.437690092,0.616563911],[-0.179938217,0,0,0.983677914],[-0.53918901,0.027112076,0.041363465,0.840731355]],"fp":"hold","grip":{"anchor":[-0.05520074,-0.090613752,-0.070570616],"axis":[0.043588963,0.40311805,-0.914109315],"free":[-0.645966035,0.127012417,0.12708068,0.741920635],"freeEl":[-0.192420801,0.008188062,0.039142081,0.980497368]}}],
  "otter|L": [{"name":"side","side":1,"anyShirt":true,"rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[0.427785737,0.342203061,-0.345653796,-0.761852927],[-0.001013931,0,0,0.999999486],[0.284496876,-0.085211859,0.647760997,-0.701574057]],"fp":"hold","grip":{"anchor":[0.025792282,-0.099182596,-0.075616177],"axis":[0.038781734,0.509033213,-0.859872761],"free":[-0.574265901,-0.110932902,-0.071001281,0.80800457],"freeEl":[-0.186089715,-0.008440473,-0.039088429,0.981718631]}},{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.066813824,-0.4681624,0.603626935,0.641867902],[-0.587238324,0,0,0.809414079],[-0.361307382,-0.005188925,-0.016897039,0.932279218]],"fp":"hold","grip":{"anchor":[0.025792282,-0.099182596,-0.075616177],"axis":[0.188876029,0.358838985,-0.914089946],"free":[-0.633304455,-0.169984167,-0.117084248,0.745870049],"freeEl":[-0.186089715,-0.008440473,-0.039088429,0.981718631]}},{"name":"safe2","rackets":["nj_racket","rk_racket","dt_racket","sm_racket","kn_racket"],"q":[[-0.174667468,-0.494447513,0.627763651,0.575261446],[-0.585299972,0,0,0.810816837],[-0.279054551,-0.006635447,-0.016383093,0.960112557]],"fp":"hold","grip":{"anchor":[0.025792282,-0.099182596,-0.075616177],"axis":[0.188876029,0.358838985,-0.914089946],"free":[-0.633304455,-0.169984167,-0.117084248,0.745870049],"freeEl":[-0.186089715,-0.008440473,-0.039088429,0.981718631]}}],
  "otter|R": [{"name":"side","side":1,"anyShirt":true,"rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[0.427785737,-0.342203061,0.345653796,-0.761852927],[-0.001013931,0,0,0.999999486],[0.284496876,0.085211859,-0.647760997,-0.701574057]],"fp":"hold","grip":{"anchor":[-0.025792282,-0.099182596,-0.075616177],"axis":[-0.038781734,0.509033213,-0.859872761],"free":[-0.574265901,0.110932902,0.071001281,0.80800457],"freeEl":[-0.186089715,0.008440473,0.039088429,0.981718631]}},{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.066813824,0.4681624,-0.603626935,0.641867902],[-0.587238324,0,0,0.809414079],[-0.361307382,0.005188925,0.016897039,0.932279218]],"fp":"hold","grip":{"anchor":[-0.025792282,-0.099182596,-0.075616177],"axis":[-0.188876029,0.358838985,-0.914089946],"free":[-0.633304455,0.169984167,0.117084248,0.745870049],"freeEl":[-0.186089715,0.008440473,0.039088429,0.981718631]}},{"name":"safe2","rackets":["nj_racket","rk_racket","dt_racket","sm_racket","kn_racket"],"q":[[-0.174667468,0.494447513,-0.627763651,0.575261446],[-0.585299972,0,0,0.810816837],[-0.279054551,0.006635447,0.016383093,0.960112557]],"fp":"hold","grip":{"anchor":[-0.025792282,-0.099182596,-0.075616177],"axis":[-0.188876029,0.358838985,-0.914089946],"free":[-0.633304455,0.169984167,0.117084248,0.745870049],"freeEl":[-0.186089715,0.008440473,0.039088429,0.981718631]}}],
  "dragon|L": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.311332096,-0.5815887,0.540428169,0.52226842],[-0.177658326,0,0,0.984092231],[-0.601930831,-0.023640148,-0.038272404,0.797280152]],"fp":"hold","grip":{"anchor":[0.053680397,-0.088065383,-0.068592714],"axis":[-0.059090094,0.504431211,-0.861427602],"free":[-0.607474165,-0.143863401,-0.118611614,0.772146194],"freeEl":[-0.177237777,-0.008792281,-0.039010802,0.983355289]}}],
  "dragon|R": [{"name":"safe","rackets":["-","r_light","r_heavy","r_pro","bc_racket","wn_racket","dv_racket","be_racket","pr_racket","cb_racket","ch_racket","rk_racket","po_racket","pk_racket","as_racket","ry_racket","hr_racket","wz_racket","rb_racket","dn_racket","fa_racket","an_racket","dm_racket","ic_racket"],"q":[[-0.311332096,0.5815887,-0.540428169,0.52226842],[-0.177658326,0,0,0.984092231],[-0.601930831,0.023640148,0.038272404,0.797280152]],"fp":"hold","grip":{"anchor":[-0.053680397,-0.088065383,-0.068592714],"axis":[0.059090094,0.504431211,-0.861427602],"free":[-0.607474165,0.143863401,0.118611614,0.772146194],"freeEl":[-0.177237777,0.008792281,0.039010802,0.983355289]}}]
};
const serveMove = {
  "cat|L|bare": [1,1,0],
  "cat|L|demon": [1,1,0],
  "cat|R|bare": [1,1,0],
  "cat|R|demon": [1,1,0],
  "bunny|L|bare": [1,1,0],
  "bunny|L|demon": [1,1,0],
  "bunny|R|bare": [1,1,0],
  "bunny|R|demon": [1,1,0],
  "bear|L|bare": [1,1,1],
  "bear|L|demon": [1,1,1],
  "bear|R|bare": [1,1,1],
  "bear|R|demon": [1,1,1],
  "fox|L|bare": [1,0,0],
  "fox|L|demon": [1,0,0],
  "fox|R|bare": [1,0,0],
  "fox|R|demon": [1,0,0],
  "penguin|L|bare": [1,1,0],
  "penguin|L|demon": [1,1,0],
  "penguin|R|bare": [1,1,0],
  "penguin|R|demon": [1,1,0],
  "duck|L|bare": [1,1,0],
  "duck|L|demon": [1,1,0],
  "duck|R|bare": [1,1,0],
  "duck|R|demon": [1,1,0],
  "cat|L|helmet": [1,1,3],
  "cat|R|helmet": [1,1,0],
  "cat|L|safe": [1,1,0],
  "cat|R|safe": [1,1,0],
  "panda|L|helmet": [1,1,0],
  "panda|R|helmet": [1,1,0],
  "panda|R|safe": [1,1,0],
  "cat|L|safe2": [1,0,1],
  "fox|R|safe": [1,1,0],
  "frog|R|helmet": [1,1,0],
  "cat|R|safe2": [1,0,1],
  "frog|L|helmet": [1,0,0],
  "bunny|R|helmet": [0,0,0,1],
  "bunny|L|helmet": [0,0,0],
  "bunny|L|safe": [0.3,0,0],
  "bunny|R|safe": [0,0,0],
  "bear|R|helmet": [0.6,0,0],
  "bear|R|safe": [0,0,0],
  "panda|L|bare": [0,0,0],
  "panda|L|demon": [0,0,0],
  "fox|R|helmet": [0,0,0,1],
  "frog|L|bare": [0,0,0],
  "frog|L|demon": [0,0,0],
  "penguin|R|helmet": [0.6,0,0],
  "penguin|R|safe": [0.6,0,0],
  "duck|L|safe2": [0.6,0,0],
  "duck|R|helmet": [1,1,0],
  "duck|R|safe": [0.6,0,0],
  "hamster|L|bare": [0,0,0],
  "hamster|L|demon": [0,0,0],
  "hamster|R|helmet": [0,0,0],
  "dog|L|bare": [1,1,0],
  "dog|L|demon": [1,1,0],
  "dog|L|safe2": [0,0,0],
  "dog|R|helmet": [0.6,0,0],
  "dog|R|safe": [1,1,0],
  "sheep|L|bare": [0.6,0,0],
  "sheep|L|demon": [0,0,0],
  "sheep|R|helmet": [0,0,0],
  "sheep|R|safe": [0.6,0,0],
  "koala|L|bare": [0.6,0,0],
  "koala|L|demon": [0,0,0],
  "koala|R|helmet": [1,1,0],
  "koala|R|safe": [1,1,0],
  "tiger|L|bare": [1,1,0],
  "tiger|L|demon": [1,1,0],
  "tiger|L|safe2": [1,1,0],
  "tiger|R|helmet": [1,1,0],
  "tiger|R|safe": [1,1,0],
  "otter|L|bare": [0.6,0,0],
  "otter|L|demon": [0.6,0,0],
  "otter|L|safe2": [0,0,0],
  "otter|R|helmet": [0,0,0,1],
  "otter|R|safe": [0.6,0,0],
  "unicorn|L|bare": [0.6,0,0],
  "unicorn|L|demon": [0.6,0,0],
  "unicorn|L|safe2": [0,0,0],
  "unicorn|R|helmet": [1,1,0],
  "unicorn|R|safe": [1,1,0],
  "dragon|L|bare": [1,1,0],
  "dragon|L|demon": [1,1,0],
  "dragon|R|helmet": [0.6,0,0],
  "dragon|R|safe": [1,1,0],
  "bear|L|helmet": [0.6,0,0],
  "bear|L|safe": [0,0,0],
  "panda|L|safe": [1,1,0],
  "panda|R|bare": [0.6,0,0],
  "panda|R|demon": [0.6,0,0],
  "fox|L|helmet": [0,0,0],
  "fox|L|safe": [1,1,0],
  "frog|R|bare": [0,0,0],
  "frog|R|demon": [0,0,0],
  "penguin|L|helmet": [0.6,0,0],
  "penguin|L|safe": [0.6,0,0],
  "duck|L|helmet": [1,1,0],
  "duck|L|safe": [0.6,0,0],
  "duck|R|safe2": [0.6,0,0],
  "hamster|L|helmet": [0,0,3],
  "hamster|R|bare": [0,0,0],
  "hamster|R|demon": [0,0,0],
  "dog|L|helmet": [0,0,3],
  "dog|L|safe": [1,1,0],
  "dog|R|bare": [1,1,0],
  "dog|R|demon": [1,1,0],
  "dog|R|safe2": [0,0,0],
  "sheep|L|helmet": [0.6,0,0],
  "sheep|L|safe": [0.6,0,0],
  "sheep|R|bare": [0.6,0,0],
  "sheep|R|demon": [0.6,0,0],
  "koala|L|helmet": [1,1,0],
  "koala|L|safe": [1,1,0],
  "koala|R|bare": [0.6,0,0],
  "koala|R|demon": [0.6,0,0],
  "tiger|L|helmet": [0,0,3],
  "tiger|L|safe": [1,1,0],
  "tiger|R|bare": [1,1,0],
  "tiger|R|demon": [1,1,0],
  "tiger|R|safe2": [1,1,0],
  "otter|L|helmet": [0,0,0],
  "otter|L|safe": [0.6,0,0],
  "otter|R|bare": [0.6,0,0],
  "otter|R|demon": [0,0,0],
  "otter|R|safe2": [0,0,0],
  "unicorn|L|helmet": [1,1,0],
  "unicorn|L|safe": [1,1,0],
  "unicorn|R|bare": [0.6,0,0],
  "unicorn|R|demon": [0.6,0,0],
  "unicorn|R|safe2": [0,0,0],
  "dragon|L|helmet": [0.6,0,0],
  "dragon|L|safe": [0,0,0],
  "dragon|R|bare": [1,1,0],
  "dragon|R|demon": [1,1,0],
  "cat|L|side": [0,0,1],
  "cat|R|side": [0,0,1],
  "fox|L|side": [1,1,0],
  "fox|R|side": [1,1,0],
  "unicorn|L|side": [1,1,0],
  "unicorn|R|side": [1,1,0],
  "bunny|L|side": [1,1,0],
  "bunny|R|side": [1,1,0],
  "bunny|L|side3": [0,0,0],
  "bunny|R|side3": [1,1,0],
  "otter|L|side": [1,1,0],
  "otter|R|side": [1,1,0]
};
const serveOwn = {
  "cat|L|bare": [207880313,63],
  "cat|L|helmet": [207880313,63],
  "cat|L|demon": [226486143,63],
  "cat|R|bare": [224723069,63],
  "cat|R|helmet": [207880313,63],
  "cat|R|demon": [226486143,63],
  "bunny|L|bare": [207880313,63],
  "bunny|L|helmet": [207880313,63],
  "bunny|L|demon": [226488191,63],
  "bunny|R|bare": [207880313,63],
  "bunny|R|helmet": [0,0],
  "bunny|R|demon": [226488191,63],
  "bear|L|bare": [207880313,63],
  "bear|L|helmet": [207880313,63],
  "bear|L|demon": [224657529,45],
  "bear|R|bare": [207880313,63],
  "bear|R|helmet": [207880313,63],
  "bear|R|demon": [224657529,45],
  "panda|L|bare": [226488191,0],
  "panda|L|helmet": [209643387,63],
  "panda|L|demon": [226488191,0],
  "panda|R|bare": [226488191,45],
  "panda|R|helmet": [226488191,63],
  "panda|R|demon": [226488191,45],
  "fox|L|bare": [226488191,63],
  "fox|L|helmet": [134217728,63],
  "fox|L|demon": [226488191,63],
  "fox|R|bare": [226488191,63],
  "fox|R|helmet": [0,0],
  "fox|R|demon": [226488191,63],
  "frog|L|bare": [226488191,45],
  "frog|L|helmet": [134217728,9],
  "frog|L|demon": [226488191,45],
  "frog|R|bare": [226488191,45],
  "frog|R|helmet": [207880313,9],
  "frog|R|demon": [226488191,45],
  "penguin|L|bare": [226488191,63],
  "penguin|L|helmet": [226488191,63],
  "penguin|L|demon": [226488191,63],
  "penguin|R|bare": [226488191,63],
  "penguin|R|helmet": [226488191,63],
  "penguin|R|demon": [226488191,63],
  "duck|L|bare": [226488191,45],
  "duck|L|helmet": [134217728,9],
  "duck|L|demon": [226488191,63],
  "duck|R|bare": [226488191,45],
  "duck|R|helmet": [134217728,9],
  "duck|R|demon": [226488191,45],
  "hamster|L|bare": [226486143,9],
  "hamster|L|helmet": [134217728,63],
  "hamster|L|demon": [226486143,9],
  "hamster|R|bare": [226486143,9],
  "hamster|R|helmet": [207880313,63],
  "hamster|R|demon": [226486143,9],
  "dog|L|bare": [224722981,63],
  "dog|L|helmet": [226488191,63],
  "dog|L|demon": [226487079,63],
  "dog|R|bare": [224722981,63],
  "dog|R|helmet": [224723069,63],
  "dog|R|demon": [224722981,63],
  "sheep|L|bare": [226488191,63],
  "sheep|L|helmet": [207880313,45],
  "sheep|L|demon": [226488191,63],
  "sheep|R|bare": [226488191,63],
  "sheep|R|helmet": [134217728,45],
  "sheep|R|demon": [226488191,63],
  "koala|L|bare": [207880313,45],
  "koala|L|helmet": [226488191,9],
  "koala|L|demon": [226488191,63],
  "koala|R|bare": [207880313,45],
  "koala|R|helmet": [226488191,9],
  "koala|R|demon": [226488191,45],
  "tiger|L|bare": [134217728,9],
  "tiger|L|helmet": [134217728,9],
  "tiger|L|demon": [226486143,45],
  "tiger|R|bare": [134217728,9],
  "tiger|R|helmet": [134217728,9],
  "tiger|R|demon": [226486143,45],
  "otter|L|bare": [219918175,63],
  "otter|L|helmet": [134217728,63],
  "otter|L|demon": [16777216,63],
  "otter|R|bare": [219776351,63],
  "otter|R|helmet": [0,0],
  "otter|R|demon": [219775239,63],
  "unicorn|L|bare": [134217728,63],
  "unicorn|L|helmet": [207880225,63],
  "unicorn|L|demon": [16777216,63],
  "unicorn|R|bare": [226488191,63],
  "unicorn|R|helmet": [207880225,63],
  "unicorn|R|demon": [226488191,63],
  "dragon|L|bare": [207880225,63],
  "dragon|L|helmet": [207880313,63],
  "dragon|L|demon": [226488191,63],
  "dragon|R|bare": [224722981,63],
  "dragon|R|helmet": [207880313,63],
  "dragon|R|demon": [16777216,63]
};
// A8-TABLES-END
const SERVE_MEMO = new Map(), SERVE_WARM = new WeakMap();
const servePushes = [[1, 1], [1, 0], [.6, 0], [.3, 0], [0, 0]];
const serveCell = .06, servePad = .03, serveGridMax = 46;
const serveAways = [[.75, 0], [.75, .3], [.45, .45], [.95, -.25]], serveAwayTime = .05;   // [turn outward, lift] (rad) of the hand that let go
const serveX = new THREE.Vector3(1, 0, 0);
// servefix: body turn of the serve hold (rad toward the racket side). The diagonal receiver is to the server's left from the right
// (even) court and to its right from the left (odd) court; the court whose receiver is on the free-hand side ("cross": right court
// for a right-hander) gets the smaller turn, so the chest stands at about the same angle to the receiver on both courts.
const serveYawSide = 1.10, serveYawCross = .47;
function serveCross(m, a, mdl) { return (m.score[a.team] % 2 === 0) === (mdl.h < 0); }
function serveTurn(m, a, md) { return S.serveTurn ? S.serveTurn(m, a) : serveCross(m, a, md.model) ? serveYawCross : serveYawSide; }   // serve4. the sim's decision, always (drawn turn = launched turn)
const serveRackets = S.GEAR.filter(g => g.slot === 'racket').map(g => g.id), serveBands = S.GEAR.filter(g => g.slot === 'wrist').map(g => g.id);   // bit order of serveOwn
// room (m) between the sampled points of a moving part and the triangles of: [worn item, worn item on the head, body, torso + shirt trim]
const serveRoom = { ready: [.016, .026, -1, -1], move: [.010, .018, -1, -1], shirt: .008, shirtMove: .005 };
const sv1 = new THREE.Vector3(), sv2 = new THREE.Vector3(), sm1 = new THREE.Matrix4(), sm2 = new THREE.Matrix4(), sq1 = new THREE.Quaternion(), sq2 = new THREE.Quaternion();
function serveShown(o) { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }
function serveThin(c, k) { const n = Math.floor(c.length / 3 / k), o = new Float32Array(n * 3); for (let i = 0; i < n; i++) { o[i * 3] = c[i * k * 3]; o[i * 3 + 1] = c[i * k * 3 + 1]; o[i * 3 + 2] = c[i * k * 3 + 2]; } return o; }
// surface points of rigid parts in the frame of `frame`, about `cell` apart (every triangle is sampled, long ones along their length)
function serveCloud(frame, tops, skip, cell) {
  frame.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(frame.matrixWorld).invert(), seen = new Set(), out = [], step = cell * 1.4, e = sm1.elements, R = Math.round, C = Math.ceil, k1 = 1 / cell;
  for (const top of tops) top.traverse((o) => {
    if (!o.isMesh || o.userData.isOutline || o.material === OUTLINE || o.material.depthFunc === THREE.GreaterDepth || !serveShown(o)) return;
    if (skip) for (let p = o; p; p = p.parent) if (p === skip) return;
    const pa = o.geometry.attributes.position, ix = o.geometry.index; if (!pa) return;
    sm1.multiplyMatrices(inv, o.matrixWorld);
    const A = pa.array, I = ix ? ix.array : null, n = I ? I.length : pa.count, st = pa.isInterleavedBufferAttribute ? 0 : 3; if (!st) return;
    for (let i = 0; i + 2 < n; i += 3) {
      const a = (I ? I[i] : i) * 3, b = (I ? I[i + 1] : i + 1) * 3, c = (I ? I[i + 2] : i + 2) * 3;
      const ax = e[0] * A[a] + e[4] * A[a + 1] + e[8] * A[a + 2] + e[12], ay = e[1] * A[a] + e[5] * A[a + 1] + e[9] * A[a + 2] + e[13], az = e[2] * A[a] + e[6] * A[a + 1] + e[10] * A[a + 2] + e[14];
      const ux = e[0] * A[b] + e[4] * A[b + 1] + e[8] * A[b + 2] + e[12] - ax, uy = e[1] * A[b] + e[5] * A[b + 1] + e[9] * A[b + 2] + e[13] - ay, uz = e[2] * A[b] + e[6] * A[b + 1] + e[10] * A[b + 2] + e[14] - az;
      const vx = e[0] * A[c] + e[4] * A[c + 1] + e[8] * A[c + 2] + e[12] - ax, vy = e[1] * A[c] + e[5] * A[c + 1] + e[9] * A[c + 2] + e[13] - ay, vz = e[2] * A[c] + e[6] * A[c + 1] + e[10] * A[c + 2] + e[14] - az;
      const du = Math.min(40, Math.max(1, C(Math.sqrt(ux * ux + uy * uy + uz * uz) / step))), dv = Math.min(40, Math.max(1, C(Math.sqrt(vx * vx + vy * vy + vz * vz) / step)));
      for (let p = 0; p <= du; p++) { const s = p / du, qn = Math.floor((1 - s) * dv + 1e-9);
        for (let q = 0; q <= qn; q++) { const t = q / dv, x = ax + ux * s + vx * t, y = ay + uy * s + vy * t, z = az + uz * s + vz * t;
          const key = (R(x * k1) * 73856093) ^ (R(y * k1) * 19349663) ^ (R(z * k1) * 83492791);
          if (!seen.has(key)) { seen.add(key); out.push(x, y, z); } }
        if (qn < (1 - s) * dv - 1e-6) { const t = 1 - s, x = ax + ux * s + vx * t, y = ay + uy * s + vy * t, z = az + uz * s + vz * t;   // the far edge itself
          const key = (R(x * k1) * 73856093) ^ (R(y * k1) * 19349663) ^ (R(z * k1) * 83492791); if (!seen.has(key)) { seen.add(key); out.push(x, y, z); } }
      }
    }
  });
  return new Float32Array(out);
}
// squared distance from a point to triangle o of T
function servePointTri(px, py, pz, T, o) {
  const ax = T[o], ay = T[o + 1], az = T[o + 2], abx = T[o + 3] - ax, aby = T[o + 4] - ay, abz = T[o + 5] - az, acx = T[o + 6] - ax, acy = T[o + 7] - ay, acz = T[o + 8] - az;
  const apx = px - ax, apy = py - ay, apz = pz - az, d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let v = 0, w = 0;
  if (!(d1 <= 0 && d2 <= 0)) {
    const ab2 = abx * abx + aby * aby + abz * abz, ac2 = acx * acx + acy * acy + acz * acz, abac = abx * acx + aby * acy + abz * acz, d3 = d1 - ab2, d4 = d2 - abac;
    if (d3 >= 0 && d4 <= d3) v = 1;
    else { const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) v = d1 / (d1 - d3);
      else { const d5 = d1 - abac, d6 = d2 - ac2;
        if (d6 >= 0 && d5 <= d6) w = 1;
        else { const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) w = d2 / (d2 - d6);
          else { const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); v = 1 - w; }
            else { const den = 1 / (va + vb + vc); v = vb * den; w = vc * den; } } } } }
  }
  const dx = apx - abx * v - acx * w, dy = apy - aby * v - acy * w, dz = apz - abz * v - acz * w; return dx * dx + dy * dy + dz * dz;
}
// triangles of the subtrees `tops` in the frame of `frame`, in a cell grid over their bounding box. kindOf: node -> kind of
// everything below it (-1: left out). kind 0 = worn item, 1 = worn item on the head, 3 = torso with the trim a shirt adds to it.
// A grid in the frame of a rigid part stays valid while that part moves: grid.inv is refreshed before use.
function serveGrid(frame, tops, kind0, kindOf) {
  const inv = new THREE.Matrix4().copy(frame.matrixWorld).invert(), s = Math.cbrt(Math.abs(frame.matrixWorld.determinant())) || 1, tris = [], kinds = [];
  let b0 = 1e9, b1 = 1e9, b2 = 1e9, b3 = -1e9, b4 = -1e9, b5 = -1e9;
  const visit = (o, kind) => {
    if (kindOf.has(o)) kind = kindOf.get(o);
    if (kind < 0 || !o.visible) return;
    if (o.isMesh && !o.userData.isOutline && o.material !== OUTLINE && o.geometry.attributes.position && !o.geometry.attributes.position.isInterleavedBufferAttribute) {
      const A = o.geometry.attributes.position.array, I = o.geometry.index ? o.geometry.index.array : null, n = I ? I.length : A.length / 3, e = sm1.multiplyMatrices(inv, o.matrixWorld).elements;
      for (let i = 0; i + 2 < n; i += 3) {
        for (let v = 0; v < 3; v++) { const p = (I ? I[i + v] : i + v) * 3, x = e[0] * A[p] + e[4] * A[p + 1] + e[8] * A[p + 2] + e[12], y = e[1] * A[p] + e[5] * A[p + 1] + e[9] * A[p + 2] + e[13], z = e[2] * A[p] + e[6] * A[p + 1] + e[10] * A[p + 2] + e[14];
          tris.push(x, y, z); if (x < b0) b0 = x; if (x > b3) b3 = x; if (y < b1) b1 = y; if (y > b4) b4 = y; if (z < b2) b2 = z; if (z > b5) b5 = z; }
        kinds.push(kind);
      }
    }
    for (const k of o.children) visit(k, kind);
  };
  for (const top of tops) visit(top, kind0);
  const cell = serveCell / s, pad = servePad / s, k1 = 1 / cell, nt = kinds.length, F = Math.floor, ox = b0 - pad, oy = b1 - pad, oz = b2 - pad;
  const dim = (lo, hi) => nt ? Math.max(1, Math.min(serveGridMax, Math.ceil((hi + pad - lo) * k1))) : 1, nx = dim(ox, b3), ny = dim(oy, b4), nz = dim(oz, b5), N = [nx, ny, nz], org = [ox, oy, oz];
  const T = new Float32Array(tris), start = new Int32Array(nx * ny * nz + 1), box = new Int16Array(nt * 6);
  for (let t = 0; t < nt; t++) { const o = t * 9;
    for (let k = 0; k < 3; k++) { const p = T[o + k], q = T[o + 3 + k], r = T[o + 6 + k], lo = (p < q ? (p < r ? p : r) : (q < r ? q : r)) - pad, hi = (p > q ? (p > r ? p : r) : (q > r ? q : r)) + pad;
      const i0 = F((lo - org[k]) * k1), i1 = F((hi - org[k]) * k1); box[t * 6 + k] = i0 < 0 ? 0 : i0; box[t * 6 + 3 + k] = i1 >= N[k] ? N[k] - 1 : i1; }
    for (let x = box[t * 6]; x <= box[t * 6 + 3]; x++) for (let y = box[t * 6 + 1]; y <= box[t * 6 + 4]; y++) for (let z = box[t * 6 + 2]; z <= box[t * 6 + 5]; z++) start[(x * ny + y) * nz + z + 1]++; }
  for (let i = 0; i < nx * ny * nz; i++) start[i + 1] += start[i];
  const list = new Int32Array(start[nx * ny * nz]), fill = start.slice(0, nx * ny * nz);
  for (let t = 0; t < nt; t++) for (let x = box[t * 6]; x <= box[t * 6 + 3]; x++) for (let y = box[t * 6 + 1]; y <= box[t * 6 + 4]; y++) for (let z = box[t * 6 + 2]; z <= box[t * 6 + 5]; z++) list[fill[(x * ny + y) * nz + z]++] = t;
  return { T, kinds, start, list, ox, oy, oz, nx, ny, nz, nt, k1, s, frame, inv };
}
// true when every point of the cloud (in the frame of `matrix`) keeps room[kind] metres from every triangle of the grid (room < 0: that kind is not tested)
function serveCloudClear(grid, cloud, matrix, room, count) {   // count: return how many points are inside their room instead
  if (!grid.nt) return count ? 0 : true; let hits = 0;
  const e = sm2.multiplyMatrices(grid.inv, matrix).elements, { T, kinds, start, list, ox, oy, oz, nx, ny, nz, k1, s } = grid, F = Math.floor;
  const r0 = room[0] < 0 ? -1 : (room[0] / s) ** 2, r1 = room[1] < 0 ? -1 : (room[1] / s) ** 2, r2 = room[2] < 0 ? -1 : (room[2] / s) ** 2, r3 = room[3] < 0 ? -1 : (room[3] / s) ** 2;
  for (let i = 0; i < cloud.length; i += 3) {
    const x = cloud[i], y = cloud[i + 1], z = cloud[i + 2], px = e[0] * x + e[4] * y + e[8] * z + e[12], py = e[1] * x + e[5] * y + e[9] * z + e[13], pz = e[2] * x + e[6] * y + e[10] * z + e[14];
    const cx = F((px - ox) * k1), cy = F((py - oy) * k1), cz = F((pz - oz) * k1);
    if (cx < 0 || cy < 0 || cz < 0 || cx >= nx || cy >= ny || cz >= nz) continue;
    const c = (cx * ny + cy) * nz + cz;
    for (let k = start[c]; k < start[c + 1]; k++) { const t = list[k], kd = kinds[t]; if (servePointTri(px, py, pz, T, t * 9) < (kd === 0 ? r0 : kd === 1 ? r1 : kd === 2 ? r2 : r3)) { if (!count) return false; hits++; break; } }
  }
  return count ? hits : true;
}
// every setup of a character x hand in the order they are tried
function serveCandidates(ch, hand) {
  const out = [], safe = serveSafe[ch + '|' + hand] || [], add = (s) => out.push(Object.assign({ angle: 0, anyBand: true }, s));   // solved with every wristband on, for the rackets they list
  for (const s of safe) if (s.side) add(s);
  for (const name of ['bare', 'helmet', 'demon']) {
    const key = ch + '|' + hand + '|' + name, pose = serveHoldPoses[serveHoldIndex[key]], grip = serviceGrips[key]; if (!pose || !grip) continue;
    const fp = ch === 'panda' ? 'holdPanda' : ch === 'penguin' ? 'holdPenguin' : (name === 'helmet' && (ch === 'bear' || ch === 'hamster' || ch === 'frog')) ? 'holdHelmet' : 'hold';
    out.push({ name, q: pose.slice(0, 3), angle: pose[3] || 0, grip, fp, own: serveOwn[key] || [0, 0] });
  }
  for (const s of safe) if (!s.side) add(s);
  for (const s of out) s.mv = serveMove[ch + '|' + hand + '|' + s.name] || [0, 0, 0];
  return out;
}
// put a setup on the model: ready pose, or (push > 0) the release push of that serve kind scaled by mv, free hand `away` on its way out
function serveApply(mdl, s, push, high, mv, away) {
  const side = -mdl.h, fp = FREE[s.fp] || FREE.hold;
  mdl.arm.quaternion.fromArray(s.grip.arm || s.q[0]); mdl.armEl.quaternion.fromArray(s.q[1]); mdl.wrist.quaternion.fromArray(s.q[2]);
  if (push) { mdl.arm.rotation.x -= (high ? .58 : .14) * mv[0] * push; mdl.armEl.rotation.x -= (high ? .28 : .10) * mv[1] * push; }
  if (s.grip.free) mdl.free.quaternion.fromArray(s.grip.free); else mdl.free.rotation.set(fp.s[0], 0, fp.s[1] * side);
  if (s.grip.freeEl) mdl.freeEl.quaternion.fromArray(s.grip.freeEl); else mdl.freeEl.rotation.set(fp.e[0], 0, fp.e[1] * side);
  if (away) { const w = serveAways[mv[2] || 0]; mdl.free.quaternion.premultiply(sq1.setFromAxisAngle(serveX, -w[1] * away)).premultiply(sq1.setFromAxisAngle(upV, -mdl.h * w[0] * away)); }
  mdl.arm.updateMatrixWorld(true); mdl.free.updateMatrixWorld(true);
}
// the clouds of the movers and the grids of what they must not touch, once per model: built with the match character (startLocal),
// so the serve itself only runs the candidate tests (one: a single missing piece per call - for timing each piece)
function serveWarm(mdl, one) {
  let w = SERVE_WARM.get(mdl); if (!w) SERVE_WARM.set(mdl, w = { n: 0, ms: 0 });
  const t0 = performance.now(), G = mdl.gear, tops = (g) => (Array.isArray(g) ? g : [g]).filter(Boolean);
  while (w.n < 4) {
    if (w.n === 0) { w.cr = serveCloud(mdl.wrist, [mdl.wrist], null, .013 / mdl.wrist.scale.x); w.crq = serveThin(w.cr, 6); }
    else if (w.n === 1) { w.ca = serveCloud(mdl.armEl, [mdl.armEl], mdl.wrist, .012); w.cf = serveCloud(mdl.freeEl, [mdl.freeEl], null, .012); w.caq = serveThin(w.ca, 4); w.cfq = serveThin(w.cf, 4); }
    else if (w.n === 2) { mdl.root.updateMatrixWorld(true); const kindOf = new Map([[mdl.arm, -1], [mdl.free, -1], [mdl.head, -1]]); for (const o of [...tops(G.neck), ...tops(G.back)]) kindOf.set(o, 0);
      w.gu = serveGrid(mdl.arm.parent, [mdl.arm.parent], 3, kindOf); }
    else { mdl.root.updateMatrixWorld(true); w.gh = serveGrid(mdl.head, [mdl.head], 1, new Map()); }
    w.n++; if (one) break;
  }
  w.ms += performance.now() - t0;
  return w;
}
// serve3: drop + swing. The serve key starts a drop (sim.js SERVE_DROP): the hand lets go, the shuttle falls, the racket swings up to the
// CONTACT pose and through it. serveSwingSolve finds three poses of the racket arm, all as joint turns away from the serve address
// (shoulder about the three court axes, elbow bend, wrist): contact = the string bed 4.5 cm behind the cork on the simulated launch
// point S.serveAt(m); pre = the same bed serveBack m further back along its own normal (so the racket arrives flat, not edge first);
// follow = the bed serveFollow m onward. serveSwingPlan picks, among a few ways of sharing the turn between shoulder and wrist, the first
// whose racket and forearm stay clear of body, head, legs and the other forearm in all of these poses (memoised per setup, end and court).
const serveSwQ = new THREE.Quaternion(), serveSwQ2 = new THREE.Quaternion(), serveSwY = new THREE.Vector3(0, 1, 0), serveSwZ = new THREE.Vector3(0, 0, 1);
const serveDip = .12, serveBack = .10, serveFollow = [.20, .30], serveSwN = 7;   // dip back before the swing (share of it); run-up behind the contact (m); follow-through (m) short / high
const serveSwWeights = [[1, 1, 1, .5, .3, .3, .3], [.25, .25, .25, .2, 1, 1, 1], [1, 1, 1, .05, .05, .05, .05], [.06, .06, .06, .05, 1, 1, 1]];   // how freely each joint is used: arm swing first, wrist flick last
const serveSwPart = [.0065, .008, .0065, .0065];   // room asked of the swing poses (m; the A8 judge tolerates 2 mm) - serve4. half the point spacing of the clouds
function serveSwingApply(mdl, sw, t) {   // t: 7 joint turns from the address
  const q = mdl.arm.quaternion.copy(sw.q0[0]);
  for (let i = 0; i < 3; i++) if (t[i]) q.premultiply(serveSwQ.setFromAxisAngle(sw.ax[i], t[i]));
  mdl.armEl.quaternion.copy(sw.q0[1]); if (t[3]) mdl.armEl.quaternion.multiply(serveSwQ.setFromAxisAngle(serveX, t[3]));
  const w = mdl.wrist.quaternion.copy(sw.q0[2]);
  if (t[4]) w.multiply(serveSwQ.setFromAxisAngle(serveX, t[4])); if (t[5]) w.multiply(serveSwQ.setFromAxisAngle(serveSwY, t[5])); if (t[6]) w.multiply(serveSwQ.setFromAxisAngle(serveSwZ, t[6]));
}
function serveSwingMix(sw, a, b, k) { const o = sw.tmp; for (let i = 0; i < serveSwN; i++) o[i] = a[i] + (b[i] - a[i]) * k; return o; }
// joint turns at swing phase s (-dip .. 1): address -> pre (s = .25) -> contact (s = 1)
function serveSwingAt(sw, s) { return s <= 0 ? serveSwingMix(sw, sw.zero, sw.t, s) : s < .25 ? serveSwingMix(sw, sw.zero, sw.tp, s / .25) : serveSwingMix(sw, sw.tp, sw.t, (s - .25) / .75); }
function serveSwingLow(mdl) {   // lowest point of the racket as built (every racket has its own head)
  mdl.arm.updateMatrixWorld(true); const w = SERVE_WARM.get(mdl), c = w && w.cr, e = mdl.wrist.matrixWorld.elements; let mn = 9;
  if (c) for (let i = 0; i < c.length; i += 3) { const y = e[1] * c[i] + e[5] * c[i + 1] + e[9] * c[i + 2] + e[13]; if (y < mn) mn = y; }
  else for (const p of serveRim) mn = Math.min(mn, mdl.wrist.localToWorld(guardV.set(p[0], p[1], p[2])).y);
  return mn;
}
let serveSwFloor = 0;   // lowest allowed racket point of the plan being made: 2 cm over the court lines, or the address itself where that already hangs lower
function serveSwingClear(mdl, w, obstacles) {   // racket and its forearm clear of body / head / legs and of the court, racket clear of the other forearm
  if (serveSwingLow(mdl) < serveSwFloor) return false;
  if (w.crq && w.caq) for (const g of obstacles) if (!serveCloudClear(g, w.crq, mdl.wrist.matrixWorld, serveSwPart) || !serveCloudClear(g, w.caq, mdl.armEl.matrixWorld, serveSwPart)) return false;   // thinned clouds first: a quick no
  for (const g of obstacles) if (!serveCloudClear(g, w.cr, mdl.wrist.matrixWorld, serveSwPart) || !serveCloudClear(g, w.ca, mdl.armEl.matrixWorld, serveSwPart)) return false;
  if (w.racketGrid) { w.racketGrid.inv.copy(mdl.wrist.matrixWorld).invert(); if (!serveCloudClear(w.racketGrid, w.cfq, mdl.freeEl.matrixWorld, [.012])) return false; }
  return true;
}
function serveFreeAway(mdl, md, base, k) {   // the hand that held the shuttle, k of its way out of the racket's path
  const way = serveAways[(md.serveSetup && md.serveSetup.mv && md.serveSetup.mv[2]) || 0];
  mdl.free.quaternion.copy(base).premultiply(sq1.setFromAxisAngle(serveX, -way[1] * k)).premultiply(sq1.setFromAxisAngle(upV, -mdl.h * way[0] * k));
}
function serveSwingRead(mdl, sw) {   // where the cork meets the bed in the contact pose (world), and the bed's direction there
  const bed = mdl.wrist.children.find(o => o.isMesh && o.geometry?.type === 'CircleGeometry');
  serveSwingApply(mdl, sw, sw.t); mdl.root.updateMatrixWorld(true);
  sw.n.set(0, 0, sw.face).applyQuaternion(bed.getWorldQuaternion(serveSwQ2)); bed.getWorldPosition(sw.at).addScaledVector(sw.n, .045);
  sw.toQ.setFromUnitVectors(upV, sw.n.clone().negate());
  sw.atL = mdl.root.worldToLocal(sw.at.clone());   // in the body's frame: the drawn drop ends on the racket even if the body is nudged meanwhile
  return sw;
}
// phase of the swing before the hit (u = 0..1 of the drop): a small dip back, then accelerating into the contact (1).
// late: the racket waits at the address for the first 45 % of the drop (cramped setups: the falling shuttle must get clear of the frame first)
function serveSwingPhase(u, late, dip) { if (late) { const v = Math.max(0, (u - .45) / .55); return v * v; } if (u < .4) { const v = u / .4; return -dip * v * v * (3 - 2 * v); } const v = (u - .4) / .6; return -dip + (1 + dip) * v * v; }
// the drawn shuttle at u of the drop: a ballistic fall (real gravity) from where the paw held it to where the racket meets it, turning cork-first
// toward the bed (fast: the turn is done in the first 40 %); it never goes behind the racket's plane before the hit (the racket is a frame early at some frame rates)
const serveDrA = new THREE.Vector3(), serveDrB = new THREE.Vector3(), serveDrC = new THREE.Vector3(), serveDrN = new THREE.Vector3(), serveDrQ = new THREE.Quaternion();
function serveDropPose(mdl, sw, from, fromQ, u, d, P, Q) {
  const tt = u * d, end = sw.atL ? mdl.root.localToWorld(serveDrA.copy(sw.atL)) : serveDrA.copy(sw.at), v0 = (end.y - from.y + 4.9 * d * d) / d;
  P.set(lerp(from.x, end.x, u), from.y + v0 * tt - 4.9 * tt * tt, lerp(from.z, end.z, u));
  const k = sw.fast ? Math.min(1, u * 2.6) : u; Q.copy(fromQ).slerp(sw.toQ, sw.fast ? k * k * (3 - 2 * k) : k * k);
  const bedM = mdl.wrist.children.find(o => o.isMesh && o.geometry?.type === 'CircleGeometry');
  if (bedM) {
    const at = bedM.getWorldPosition(serveDrB), nn = serveDrN.set(0, 0, sw.face).applyQuaternion(bedM.getWorldQuaternion(serveDrQ));
    const c = nn.dot(serveDrC.set(0, 1, 0).applyQuaternion(Q)), r = Math.sqrt(Math.max(0, 1 - c * c)), low = Math.min(-.035, -.02 * c - .035 * r, -.14 * c - .085 * r) * shuttleMesh.scale.y;
    const h = nn.dot(serveDrC.copy(P).sub(at)), lat = Math.sqrt(Math.max(0, serveDrC.lengthSq() - h * h));
    if (lat < .34 && h + low < .034 && h + low > -.12) { const e = clamp((.34 - lat) / .12, 0, 1); P.addScaledVector(nn, Math.min(.09, .034 - h - low) * e * e * (3 - 2 * e)); }   // eased in as the shuttle comes over the racket
  }
}
// follow-through after the hit (age s): from the contact pose toward the follow pose, decaying
function serveFollowPose(mdl, sw, age, high) {
  const k = (high ? serveFollow[1] : serveFollow[0]) / sw.reach * (1 - Math.exp(-13 * Math.max(0, age)));
  serveSwingApply(mdl, sw, serveSwingMix(sw, sw.t, sw.tf, k));
}
// serve4. (1) THE SERVE STANCE: the address search (serveSetup) and the swing planning run with the body put in one fixed stance - standing, upright,
// feet in the hold stance, at the origin, turned for the serve - not in whatever pose the frame's animation left (a hop, a lean, a breath). That was
// why a setup verified with the body 9 cm up kept the racket 9 cm under the court for the rest of the session (the guard then lifted the whole body
// in every hold), why the cross-court setup sometimes failed for one hand only, and why left- and right-handers were not mirror images.
// (2) SLICED PLANNING: search and planning are generators run a few ms per frame (servePrepSlice) from the start of the match, for both turns of
// every athlete; only a serve key that comes before they are done finishes them at once. (3) The plan is stored per setup (character, hand, outfit,
// turn) in the body's own frame, so it serves both ends and all later matches of the session.
const serveNow = () => (window.__realNow ? window.__realNow() : performance.now());   // test probes run the page on a virtual clock; the budget must see the real one
const servePrepMs = 2, SERVE_JOBS = new WeakMap(), serveStats = { slices: 0, worst: 0, sync: 0, syncWorst: 0 };   // planning budget per frame (ms)
let serveDeadline = Infinity, servePrepAt = -1e9;
const serveTick = () => serveDeadline !== Infinity && serveNow() > serveDeadline;
function serveKey(a, yaw) { return [a.char, a.hand, ...(a.gear || []).slice().sort()].join('|') + (yaw === serveYawSide ? '' : '|yaw' + yaw); }
function serveWork(mdl) { return [mdl.arm, mdl.armEl, mdl.wrist, mdl.free, mdl.freeEl, mdl.rig.chest, mdl.head]; }
function serveStanceEnter(mdl, turn, work, stand) {   // stand: at the height the body really stands at in the hold (planning); else root on y = 0 as the address search always had it
  const r = mdl.rig, N = mdl.serveStanceN || (mdl.serveStanceN = [mdl.root, mdl.body, r.hips, r.chest, mdl.head, mdl.arm, mdl.armEl, mdl.wrist, mdl.free, mdl.freeEl, mdl.freeWr, ...r.legs.flatMap(l => [l.thigh, l.knee, l.ankle])]);
  const keep = mdl.serveStanceK || (mdl.serveStanceK = N.map(() => [new THREE.Vector3(), new THREE.Euler(), new THREE.Vector3()]));   // Euler, not quaternion: the game reads and writes single angles (root.rotation.y, body.rotation.x) and a yaw beyond 90 degrees comes back from a quaternion as (pi, pi - yaw, pi)
  N.forEach((n, i) => { keep[i][0].copy(n.position); keep[i][1].copy(n.rotation); keep[i][2].copy(n.scale); });
  const s0 = mdl.body.userData.s0 === undefined ? mdl.body.scale.x : mdl.body.userData.s0;
  mdl.root.position.set(0, 0, 0); mdl.root.rotation.set(0, Math.PI + mdl.h * turn, 0);
  mdl.body.position.y = 0; mdl.body.rotation.set(0, 0, 0); mdl.body.scale.set(s0, s0, s0);
  r.hips.position.y = r.hipY; r.hips.rotation.set(0, 0, 0); r.chest.quaternion.identity(); mdl.head.rotation.set(.02, -mdl.h * .34, 0);
  mdl.freeWr.rotation.set(FREE.hold.w, 0, 0);
  for (const leg of r.legs) SPAnim.legIK(mdl, leg, legTgt.set(leg.hx * 1.35, r.ankleY, .03), 0, 0);
  if (stand) { if (mdl.serveStandY === undefined) { serveHoldGround(mdl, { jumpY: 0 }); mdl.serveStandY = mdl.root.position.y; } mdl.root.position.y = mdl.serveStandY; }   // soles on the floor, nothing drawn under the court surface: once per model
  if (work) serveWork(mdl).forEach((n, i) => n.quaternion.copy(work[i]));
  mdl.root.updateMatrixWorld(true);
  const w = SERVE_WARM.get(mdl); if (w) for (const g of [w.gu, w.gh, w.lower]) if (g) g.inv.copy(g.frame.matrixWorld).invert();
}
function serveStanceLeave(mdl, work) {
  if (work) serveWork(mdl).forEach((n, i) => work[i].copy(n.quaternion));
  const N = mdl.serveStanceN, keep = mdl.serveStanceK;
  N.forEach((n, i) => { n.position.copy(keep[i][0]); n.rotation.copy(keep[i][1]); n.scale.copy(keep[i][2]); });
  mdl.root.updateMatrixWorld(true);
}
// the grids the search needs besides serveWarm's (legs and feet in the stance, the racket), built with the match character, not in the first hold
function serveWarmStance(mdl) {
  const w = serveWarm(mdl); if (w.lower && w.racketGrid) return w;
  serveStanceEnter(mdl, serveYawSide, null);
  try { if (!w.lower) w.lower = serveGrid(mdl.root, [mdl.root], 2, new Map([[mdl.arm.parent, -1]])); if (!w.racketGrid) w.racketGrid = serveGrid(mdl.wrist, [mdl.wrist], 0, new Map()); }
  finally { serveStanceLeave(mdl, null); }
  return w;
}
function serveJob(mdl, a, yaw) {
  let J = SERVE_JOBS.get(mdl); if (!J) SERVE_JOBS.set(mdl, J = {});
  if (!J[yaw]) { const job = J[yaw] = { yaw, gen: null, work: null, stand: false, ms: 0, worst: 0, n: 0, done: false }; job.gen = serveJobG(mdl, a, yaw, job); }
  return J[yaw];
}
function* serveJobG(mdl, a, yaw, job) {
  const key = serveKey(a, yaw); let s = SERVE_MEMO.get(key);
  if (!s) {
    serveWarmStance(mdl); if (serveTick()) yield;
    s = yield* serveSetupG(mdl, a, yaw);
    [mdl.arm, mdl.armEl, mdl.wrist].forEach((n, i) => n.quaternion.fromArray(s.q[i])); s.low = serveSwingLow(mdl);   // lowest racket point of the address, standing
    SERVE_MEMO.set(key, s); yield;
  }
  if (!s.plan && S.SERVE_DROP > 0 && S.serveAtOf) {
    job.stand = true; job.work = null; yield;   // the swing is planned at the standing height: the next slice enters the stance that way
    const p = yield* serveSwingPlanG(mdl, s); if (!s.plan) s.plan = p;
  }
}
function serveJobRun(mdl, job, ms) {   // one slice of a job, in the serve stance; true when the job is finished
  if (job.done) return true;
  const t0 = serveNow(); let r = null;
  serveStanceEnter(mdl, job.yaw, job.work, job.stand); serveDeadline = ms === Infinity ? Infinity : t0 + ms;
  try { r = job.gen.next(); }
  finally { serveDeadline = Infinity; if (!job.work) job.work = serveWork(mdl).map(() => new THREE.Quaternion()); serveStanceLeave(mdl, job.work); if (!r) job.done = true; }
  const dt = serveNow() - t0; job.ms += dt; job.n++; if (dt > job.worst) job.worst = dt;
  if (ms === Infinity) { serveStats.sync++; if (dt > serveStats.syncWorst) serveStats.syncWorst = dt; } else { serveStats.slices++; if (dt > serveStats.worst) serveStats.worst = dt; }
  if (r.done) job.done = true;
  return job.done;
}
// a slice of the pending serve planning, once per frame for all athletes together (the athlete that serves now goes first)
function servePrepSlice(md, a, m) {
  const mdl = md.model; if (!matchClipsEnabled || debugPose || !mdl.rig || a.team === undefined || !a.char || md.serveToss) return;
  let J = SERVE_JOBS.get(mdl); if (J && J.all) return;
  if (serveNow() - servePrepAt < 5) return;
  if (session && m.state === 'serve' && m.serverIdx !== a.i) { const sv = session.models[m.serverIdx], K = sv && SERVE_JOBS.get(sv.model); if (sv && sv.model.rig && !(K && K.all)) return; }
  const c = serveCross(m, a, mdl);
  for (const yaw of c ? [serveYawCross, serveYawSide] : [serveYawSide, serveYawCross]) { const job = serveJob(mdl, a, yaw); if (job.done) continue; serveJobRun(mdl, job, servePrepMs); servePrepAt = serveNow(); return; }
  SERVE_JOBS.get(mdl).all = true;
}
function serveSetup(mdl, a, cross) {
  if (typeof cross !== 'number') {   // the turn is the court's (the sim's decision). A setup that does not verify for it borrows the arm pose of the other turn - verified against the body - and KEEPS the turn
    const yaw = cross ? serveYawCross : serveYawSide, s = serveSetup(mdl, a, yaw); if (s.verified) return s;
    const o = serveSetup(mdl, a, cross ? serveYawSide : serveYawCross); if (!o.verified) return s;
    return s.alt || (s.alt = Object.assign({}, o, { yaw, borrowed: true, plan: null }));
  }
  const key = serveKey(a, cross); if (SERVE_MEMO.has(key)) return SERVE_MEMO.get(key);
  const job = serveJob(mdl, a, cross); for (let i = 0; i < 1e6 && !SERVE_MEMO.has(key) && !job.done; i++) serveJobRun(mdl, job, Infinity);
  return SERVE_MEMO.get(key);
}
// the swing plan of a setup, now: finishes pending planning at once (only when the serve key comes before the slices are through)
function servePlanOf(mdl, a, setup) {
  if (setup.plan || !(S.SERVE_DROP > 0) || !S.serveAtOf) return setup.plan || null;
  if (!setup.borrowed) { const job = serveJob(mdl, a, setup.yaw); for (let i = 0; i < 1e6 && !setup.plan && !job.done; i++) serveJobRun(mdl, job, Infinity); }
  if (!setup.plan) { const t0 = serveNow(); serveStanceEnter(mdl, setup.yaw, null, true); try { const g = serveSwingPlanG(mdl, setup); let r; do r = g.next(); while (!r.done); setup.plan = r.value; } finally { serveStanceLeave(mdl, null); }
    serveStats.sync++; serveStats.syncWorst = Math.max(serveStats.syncWorst, serveNow() - t0); }
  return setup.plan;
}
// ---- the swing: address -> BACKSWING (the bed pulled back from the contact, away from the net) -> pre (the bed just behind the contact, flat) ->
// contact -> follow-through. All poses are 7 joint turns from the address about axes fixed to the BODY (shoulder x 3, elbow, wrist x 3).
const serveFwd = .55 * .18, serveBackL = [.30, .22, .15], serveBackDir = [[.98, .2], [.8, .6], [.5, .87], [.17, .98]], serveBackW = [1, 1, 1, .6, .25, .25, .25];   // forward swing time (s); backswing lengths tried (m); joint sharing of the backswing
function* serveSwingSolveG(mdl, hs, k, address, weights, back) {
  const bed = mdl.wrist.children.find(o => o.isMesh && o.geometry?.type === 'CircleGeometry'), o = S.serveAtOf(hs, 1, k);
  if (!bed) return null;
  mdl.root.updateMatrixWorld(true);
  const inv = mdl.arm.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(mdl.root.getWorldQuaternion(new THREE.Quaternion())), N = serveSwN;
  const lim = [1.4, 1.4, 1.4, .9, .7, 1.3, .7], W = (weights || serveSwWeights[0]).slice();   // joint limits (rad)
  const sw = { q0: address.slice(0, 3).map(q => q.clone()), ax: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].map(v => v.applyQuaternion(inv)), zero: [0, 0, 0, 0, 0, 0, 0], tmp: [0, 0, 0, 0, 0, 0, 0], sg: 1 };
  const dir = new THREE.Vector3(0, .57, -.82), target = new THREE.Vector3(o[0], o[1] + .05, o[2]), at = new THREE.Vector3(), nrm = new THREE.Vector3();
  let face = 1;
  const chain = []; for (let p = bed; p && p !== mdl.arm.parent; p = p.parent) chain.unshift(p);   // only the joints between shoulder and bed are recomputed per try
  const err = (t, res) => { serveSwingApply(mdl, sw, t); for (const n of chain) { n.updateMatrix(); n.matrixWorld.multiplyMatrices(n.parent.matrixWorld, n.matrix); }
    const e = bed.matrixWorld.elements; at.set(e[12], e[13], e[14]); nrm.set(e[8], e[9], e[10]).normalize().multiplyScalar(face);
    at.addScaledVector(nrm, .045); res[0] = at.x - target.x; res[1] = at.y - target.y; res[2] = at.z - target.z;
    return Math.hypot(res[0], res[1], res[2]); };
  const solve = function* (t) {
    let r = [0, 0, 0], e = err(t, r);
    for (let it = 0; it < 30 && e > .0008; it++) {
      if (serveTick()) yield;
      const J = [[], [], []], r1 = [0, 0, 0], h = .02;
      for (let j = 0; j < N; j++) { const tt = t.slice(); tt[j] += h; err(tt, r1); for (let i = 0; i < 3; i++) J[i][j] = (r1[i] - r[i]) / h; }
      // damped least squares: (J W Jt + l I) y = -r, d = W Jt y  (the smallest weighted joint turn that closes the gap)
      const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [-r[0], -r[1], -r[2]];
      for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) for (let q = 0; q < N; q++) A[i][j] += J[i][q] * W[q] * J[j][q]; A[i][i] += 1e-4; }
      const det = A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
      if (Math.abs(det) < 1e-16) break;
      const y = [(b[0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (b[1] * A[2][2] - A[1][2] * b[2]) + A[0][2] * (b[1] * A[2][1] - A[1][1] * b[2])) / det,
        (A[0][0] * (b[1] * A[2][2] - A[1][2] * b[2]) - b[0] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * b[2] - b[1] * A[2][0])) / det,
        (A[0][0] * (A[1][1] * b[2] - b[1] * A[2][1]) - A[0][1] * (A[1][0] * b[2] - b[1] * A[2][0]) + b[0] * (A[1][0] * A[2][1] - A[1][1] * A[2][0])) / det];
      const d = []; for (let q = 0; q < N; q++) d[q] = W[q] * (J[0][q] * y[0] + J[1][q] * y[1] + J[2][q] * y[2]);
      let step = Math.min(1, .3 / Math.max(1e-6, Math.max(...d.map(Math.abs)))), moved = false;
      for (let n = 0; n < 5; n++, step *= .5) { const tt = t.map((v, q) => clamp(v + d[q] * step, -lim[q], lim[q])), e1 = err(tt, r1);
        if (e1 < e - 1e-6) { t = tt; e = e1; r = r1.slice(); moved = true; break; } }
      if (!moved) break;
    }
    return { t, miss: err(t, r) };
  };
  { const r = [0, 0, 0]; err(sw.zero, r); if (nrm.dot(dir) < 0) face = -1; }   // the side of the bed that looks toward the net at the address is the one that hits
  let c = yield* solve(sw.zero.slice());
  for (let pass = 0; pass < 2; pass++) {   // turn the racket about its own shaft (the bed centre stays) until the bed looks along the flight as far as it can, then close the gap again
    err(c.t, [0, 0, 0]);
    const shaft = new THREE.Vector3(0, 1, 0).applyQuaternion(mdl.wrist.getWorldQuaternion(serveSwQ2)), want = dir.clone().addScaledVector(shaft, -dir.dot(shaft));
    if (want.lengthSq() < .04) break; want.normalize();
    const turn = Math.atan2(shaft.dot(new THREE.Vector3().crossVectors(nrm, want)), nrm.dot(want)), t = c.t.slice();
    t[5] = clamp(t[5] + turn, -lim[5], lim[5]); W[5] = 0; c = yield* solve(t);
  }
  sw.t = c.t; sw.err = c.miss; sw.at = at.clone(); sw.n = nrm.clone(); sw.face = face;
  sw.toQ = new THREE.Quaternion().setFromUnitVectors(upV, nrm.clone().negate());
  target.copy(sw.at).addScaledVector(sw.n, -(back || serveBack)); sw.tp = (yield* solve(c.t.slice())).t;
  const reach = Math.max(serveFollow[0], serveFollow[1]); target.copy(sw.at).addScaledVector(dir.clone().add(sw.n).normalize(), reach);   // onward: between where the bed looks and the net
  const f = yield* solve(c.t.slice()); sw.tf = f.t; sw.ferr = f.miss; sw.reach = reach;
  sw.go = function* (P, t0, Wb) { const keep = W.slice(); for (let i = 0; i < N; i++) W[i] = Wb[i]; target.copy(P); const r = yield* solve(t0); for (let i = 0; i < N; i++) W[i] = keep[i]; return r; };   // the bed to another point (backswing)
  serveSwingApply(mdl, sw, sw.zero); mdl.arm.updateMatrixWorld(true);
  return sw;
}
// The plan of one setup's swing, made in the serve stance. Preference: the whole swing with its follow-through in the first joint-sharing way that
// is clear of body, head, legs, the other forearm and the court; else a shorter swing (the racket stops short of the launch point - the shuttle is
// then drawn to where the racket is and joins the simulated flight over the first 0.15 s); else no swing (still: the hit at the address).
// Then the longest backswing that is clear, and the drop timing that keeps the falling shuttle off the moving racket.
function* serveSwingPlanG(mdl, setup) {
  const t00 = serveNow(), w = SERVE_WARM.get(mdl), hs = mdl.h < 0 ? 1 : -1, k = setup.yaw === serveYawCross ? 1 : 0, fake = { serveSetup: setup };
  const address = setup.q.map(q => new THREE.Quaternion().fromArray(q));
  [mdl.arm, mdl.armEl, mdl.wrist].forEach((j, i) => j.quaternion.copy(address[i]));
  if (setup.grip && setup.grip.free) mdl.free.quaternion.fromArray(setup.grip.free); if (setup.grip && setup.grip.freeEl) mdl.freeEl.quaternion.fromArray(setup.grip.freeEl);
  mdl.rig.chest.quaternion.identity(); mdl.head.rotation.set(.02, -mdl.h * .34, 0); mdl.root.updateMatrixWorld(true);
  const obstacles = w && w.cr && w.ca && w.cfq ? [w.gu, w.gh, w.lower].filter(Boolean) : [], f0 = mdl.free.quaternion.clone();
  for (const g of obstacles) g.inv.copy(g.frame.matrixWorld).invert();
  const floor = Math.min(courtLineY + .03, serveSwingLow(mdl));   // never lower than the address already is
  const clearAt = function* (sw, list) { for (const [p, q, u, away] of list) { if (serveTick()) yield; serveFreeAway(mdl, fake, f0, away); mdl.free.updateMatrixWorld(true); serveSwingApply(mdl, sw, serveSwingMix(sw, p, q, u)); serveSwFloor = floor; if (!serveSwingClear(mdl, w, obstacles)) return false; } return true; };
  const solved = [], scale = (sw, l) => l === 1 ? sw : Object.assign({}, sw, { t: sw.t.map(v => v * l), tp: sw.tp.map(v => v * l), tf: sw.tf.map((v, i) => sw.t[i] * l + v - sw.t[i]), tmp: sw.tmp.slice(), at: sw.at.clone(), n: sw.n.clone(), toQ: sw.toQ.clone(), part: l });
  let best = null;
  search: for (const l of [1, .9, .8, .7, .55, .4]) for (const back of [serveBack, serveBack * .4]) for (let i = 0; i < serveSwWeights.length; i++) {   // a shorter run-up where the long one dips too low or too near the body
    const id = i + (back === serveBack ? 0 : 10); if (!solved[id]) solved[id] = (yield* serveSwingSolveG(mdl, hs, k, address, serveSwWeights[i], back)) || 1;
    const full = solved[id]; if (full === 1) return null;
    if (full.err > .02) continue;
    const sw = scale(full, l); sw.way = i;
    if (!obstacles.length) { best = sw; break search; }
    if (!(yield* clearAt(sw, [[sw.zero, sw.tp, .3, .2], [sw.zero, sw.tp, .65, .3], [sw.tp, sw.tp, 1, .4], [sw.tp, sw.t, .5, .45], [sw.t, sw.t, 1, .5]]))) continue;
    if (yield* clearAt(sw, [[sw.t, sw.tf, .15, .65], [sw.t, sw.tf, .35, .8], [sw.t, sw.tf, .55, .9], [sw.t, sw.tf, .7, 1], [sw.t, sw.tf, 1, 1]])) { best = sw; break search; }
    if (!best) { best = sw; best.tf = sw.t.slice(); best.stop = true; }   // clear up to the contact, not beyond it: no follow-through
  }
  const still = () => { const b = Object.assign({}, solved.find(x => x && x !== 1)); b.t = b.zero.slice(); b.tp = b.zero.slice(); b.tf = b.zero.slice(); b.tb = null; b.at = b.at.clone(); b.n = b.n.clone(); b.toQ = b.toQ.clone(); b.tmp = b.tmp.slice(); b.still = true; b.part = 0; return b; };
  if (!best) best = still();
  mdl.free.quaternion.copy(f0); mdl.free.updateMatrixWorld(true);
  // the backswing: the bed pulled back from the contact, away from the net and a little to the racket side; the longest one that is clear
  best.tb = null; best.back = 0;
  if (!best.still && obstacles.length) {
    serveSwingRead(mdl, best); const from = best.at.clone();
    back: for (const L of serveBackL) for (const [bz, bx] of serveBackDir) {   // straight back first, then more and more out to the racket side (the cross-court stance has the body behind the contact)
      const r = yield* best.go(new THREE.Vector3(from.x + hs * bx * L, from.y + .02, from.z + bz * L), best.tp.slice(), serveBackW);
      if (r.miss > .05) continue;
      if (yield* clearAt(best, [[best.zero, r.t, .5, .2], [r.t, r.t, 1, .3], [r.t, best.tp, .35, .4], [r.t, best.tp, .7, .42]])) { best.tb = r.t; best.back = L; best.backDir = bx; break back; }
    }
    mdl.free.quaternion.copy(f0); mdl.free.updateMatrixWorld(true);
  }
  serveSwingApply(mdl, best, serveSwingMix(best, best.zero, best.t, -serveDip)); best.dip = best.still || best.tb || serveSwingLow(mdl) < floor ? 0 : serveDip;   // without a backswing: the small dip back, where the racket does not already hang near the court
  serveSwingRead(mdl, best);
  // the drop itself: the falling, turning shuttle against the moving racket, frame by frame; first timing that keeps them apart
  const grip = setup.grip, sm = shuttleMesh;
  if (obstacles.length && w.racketGrid && grip && grip.anchor && mdl.freePaw) {
    mdl.free.quaternion.copy(f0); mdl.free.updateMatrixWorld(true);
    const cloud = w.sc || (w.sc = serveCloud(sm, [sm], null, .010 / sm.scale.y)), from = mdl.freePaw.localToWorld(new THREE.Vector3().fromArray(grip.anchor));
    const fromQ = new THREE.Quaternion().setFromUnitVectors(upV, new THREE.Vector3(0, 1, 0).applyQuaternion(mdl.freePaw.getWorldQuaternion(new THREE.Quaternion())).normalize()), P = new THREE.Vector3(), Q = new THREE.Quaternion(), M = new THREE.Matrix4();
    const d = S.SERVE_DROP || .18;
    const tryDrop = function* (sw) { let least = 99, pick = [false, false];
      for (const [late, fast] of [[false, false], [false, true], [true, true], [true, false]]) {
        sw.late = late; sw.fast = fast; let hits = 0;
        for (let q = 1; q <= 23 && hits < least; q++) { if (serveTick()) yield; const u = q / 24;
          serveSwingApply(mdl, sw, serveSwingPose(sw, u * d, d)); mdl.arm.updateMatrixWorld(true);
          serveDropPose(mdl, sw, from, fromQ, u, d, P, Q); M.compose(P, Q, sm.scale);
          w.racketGrid.inv.copy(mdl.wrist.matrixWorld).invert(); if (!serveCloudClear(w.racketGrid, cloud, M, [.005])) hits++; }
        if (hits < least) { least = hits; pick = [late, fast]; } if (!hits) break;
      }
      sw.late = pick[0]; sw.fast = pick[1]; return sw.touch = least; };
    if ((yield* tryDrop(best)) && !best.still) { const b = still(); b.dip = 0; serveSwingRead(mdl, b); if ((yield* tryDrop(b)) < best.touch) best = b; }   // the racket would brush the falling shuttle: rather no swing
    if (best.touch) { if (!best.still) { best = still(); best.dip = 0; serveSwingRead(mdl, best); } best.noDrop = true; }   // even so: no drawn drop either (the shuttle leaves the paw at the hit)
  }
  delete best.go; best.ms = serveNow() - t00;
  return best;
}
// joint turns of the swing `el` seconds into a drop of `d` seconds. The forward swing always takes the last serveFwd seconds (accelerating through
// pre into the contact); the backswing eases out and in over the time before it (longer when the drop is longer: online, predicted from the key).
// late (cramped setups: the falling shuttle must get clear of the frame first): the racket waits at the address, no backswing.
function serveSwingPose(sw, el, d) {
  const left = d - el;
  if (sw.late || !sw.tb) { const u = clamp(1 - left / .18, 0, 1); return serveSwingAt(sw, serveSwingPhase(u, sw.late, sw.dip || 0)); }
  if (left > serveFwd) { const v = clamp(el / Math.max(.02, d - serveFwd), 0, 1); return serveSwingMix(sw, sw.zero, sw.tb, v * v * (3 - 2 * v)); }
  const v = clamp(1 - left / serveFwd, 0, 1), s = v * v;
  return s < .6 ? serveSwingMix(sw, sw.tb, sw.tp, s / .6) : serveSwingMix(sw, sw.tp, sw.t, (s - .6) / .4);
}
function serveTossPose(mdl, md, m, a) {
  const T = md.serveToss, addr = () => [mdl.arm, mdl.armEl, mdl.wrist].forEach((j, i) => j.quaternion.copy(md.serveAddress[i]));
  addr();
  if (T.t0 === undefined) { T.t0 = T.time; T.end = T.time + T.d; }
  if (T.pred && m.clock > T.end - (S.SERVE_DROP || .18) + .3) {   // predicted from my own key, but the server never dropped it: the paw takes the shuttle back
    md.serveCatch = { from: shuttleMesh.position.clone(), time: m.clock }; md.serveToss = null; return;
  }
  if (T.swing === undefined) {
    const p = md.serveSetup ? servePlanOf(mdl, a, md.serveSetup) : null; addr();
    T.swing = p ? serveSwingRead(mdl, Object.assign({}, p, { at: p.at.clone(), n: p.n.clone(), toQ: p.toQ.clone(), tmp: p.tmp.slice() })) : null; addr();   // where the contact is in the world, for THIS serve
  }
  if (!T.swing) return;
  const d = Math.max(.02, T.end - T.t0), el = clamp(m.clock - T.t0, 0, d), u = el / d;
  serveSwingApply(mdl, T.swing, serveSwingPose(T.swing, el, d));
  // the hand that held the shuttle lets go and starts out of the racket's way (the release after the hit finishes the turn)
  serveFreeAway(mdl, md, mdl.free.quaternion.clone(), .5 * u * u * (3 - 2 * u));
}
// the server's toss event (or my own key, predicted) -> md.serveToss. A drop predicted from my own key is kept: only its end moves to the server's
// hit time, and the falling shuttle goes on from where it is drawn now (no second toss).
function serveTossBegin(md, m, time, d, high, pred) {
  const T = md.serveToss;
  if (T && T.pred && !pred) {
    T.end = time + d; T.pred = false;
    if (T.from && T.swing && T.swing.atL) { const now = clamp(m.clock, T.time, T.end - .01), raw = serveDropRaw(md.model, T, now, new THREE.Vector3()); T.from = raw; T.fromQ = shuttleMesh.quaternion.clone(); T.time = now; T.d = T.end - now; }
    else { T.time = T.t0 === undefined ? T.time : T.t0; T.d = T.end - T.time; }
    return;
  }
  if (T && pred) return;
  md.serveToss = { time, d, t0: time, end: time + d, high, pred: !!pred };
}
function serveDropRaw(mdl, T, clock, out) {   // the ballistic point of the drawn drop at `clock` (without the keep-off-the-racket nudge)
  const d = T.d, u = clamp((clock - T.time) / d, 0, 1), tt = u * d, end = mdl.root.localToWorld(serveDrA.copy(T.swing.atL)), v0 = (end.y - T.from.y + 4.9 * d * d) / d;
  return out.set(lerp(T.from.x, end.x, u), T.from.y + v0 * tt - 4.9 * tt * tt, lerp(T.from.z, end.z, u));
}
// ---- the hold stands on its FEET. The body is never raised for the racket (walking leans the body, the address racket dipped under the court and
// the guard lifted the whole body 2-4 cm); the racket arm is raised at the shoulder by the smallest turn that clears the court instead.
function serveHoldGround(mdl, a) {
  mdl.root.updateMatrixWorld(true);
  let sole = Infinity;
  for (const foot of mdl.feet) { const e = foot.matrixWorld.elements, p = foot.userData.solePoints; for (let j = 0; j < p.length; j += 3) sole = Math.min(sole, e[1]*p[j] + e[5]*p[j+1] + e[9]*p[j+2] + e[13]); }
  if (sole < .022 || (a.jumpY === 0 && sole < .3)) { mdl.root.position.y += .022 - sole; mdl.root.updateMatrixWorld(true); }   // the lower sole ON the floor (down too: a walk bob the legs cannot follow)
  let lowest = courtLineY;
  const visit = (o) => {
    if (!o.visible || o === mdl.wrist) return;
    if (o.isMesh && o.geometry.attributes.position) {
      const g = o.geometry, p = g.attributes.position; if (!g.boundingBox) g.computeBoundingBox();
      const {min, max} = g.boundingBox, e = o.matrixWorld.elements;
      if (e[13] + e[1]*(e[1]<0 ? max.x : min.x) + e[5]*(e[5]<0 ? max.y : min.y) + e[9]*(e[9]<0 ? max.z : min.z) < lowest) for (let i = 0; i < p.count; i++) lowest = Math.min(lowest, e[1]*p.getX(i) + e[5]*p.getY(i) + e[9]*p.getZ(i) + e[13]);
    }
    for (const c of o.children) visit(c);
  };
  visit(mdl.body);
  if (lowest < courtLineY) { mdl.root.position.y += courtLineY - lowest; mdl.root.updateMatrixWorld(true); }
}
const serveUpA = new THREE.Vector3(), serveUpB = new THREE.Vector3(), serveUpQ = new THREE.Quaternion(), serveUpQ0 = new THREE.Quaternion(), serveUpQ1 = new THREE.Quaternion();
function serveRacketUp(mdl, md) {
  const floor = courtLineY + .010;   // surface points of the racket 1 cm over the court line (its outline hull is ~8 mm thick)
  let y = serveSwingLow(mdl); if (y >= floor) return 0;
  mdl.arm.getWorldPosition(serveUpA); mdl.wrist.localToWorld(serveUpB.set(0, -.71, 0)).sub(serveUpA); serveUpB.y = 0;
  if (serveUpB.lengthSq() < 1e-6) return 0;
  serveUpA.set(serveUpB.z, 0, -serveUpB.x).normalize().applyQuaternion(mdl.arm.parent.getWorldQuaternion(serveUpQ).invert());   // horizontal axis across the arm, in the shoulder's frame
  serveUpQ0.copy(mdl.arm.quaternion);
  const set = (th) => { mdl.arm.quaternion.copy(serveUpQ0).premultiply(serveUpQ1.setFromAxisAngle(serveUpA, th)); return serveSwingLow(mdl); };
  const sgn = set(.05) > y ? 1 : -1; let lo = 0, hi = .9;
  if (set(sgn * hi) >= floor) for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (set(sgn * mid) >= floor) hi = mid; else lo = mid; }
  set(sgn * hi); return sgn * hi;
}
function* serveSetupG(mdl, a, cross) {   // serve4. run by serveJobRun in the serve stance, a few ms per frame
  const yaw = typeof cross === 'number' ? cross : serveYawSide;
  const started = performance.now(), key = [a.char, a.hand, ...(a.gear || []).slice().sort()].join('|') + (yaw === serveYawSide ? '' : '|yaw' + yaw);
  if (SERVE_MEMO.has(key)) return SERVE_MEMO.get(key);
  const h = mdl.h, down = new THREE.Vector3(0,-1,0), up = mdl.arm.parent;
  const aim = (x,y,z) => new THREE.Quaternion().setFromUnitVectors(down, new THREE.Vector3(x,y,z).normalize());
  const relative = (parent,child) => parent.clone().invert().multiply(child);
  const w = serveWarm(mdl), part = [.008,.011,.008,.008];
  const turns = [0, .14], gripTurn = new THREE.Vector3(0,h,-.32*h).normalize();
  const nodes = [mdl.arm,mdl.armEl,mdl.wrist,mdl.free,mdl.freeEl,mdl.rig.chest,mdl.head];
  const saved = nodes.map(n => n.quaternion.clone());
  mdl.rig.chest.quaternion.identity(); mdl.head.rotation.set(.02,-h*.34,0);
  mdl.root.updateMatrixWorld(true);
  if (!w.lower) w.lower=serveGrid(mdl.root,[mdl.root],2,new Map([[up,-1]]));
  const obstacles=[w.gu,w.gh,w.lower];
  for (const grid of obstacles) grid.inv.copy(grid.frame.matrixWorld).invert();
  const clear = (cloud,node) => obstacles.every(grid => serveCloudClear(grid,cloud,node.matrixWorld,part));
  const fore = aim(.15*h,-.18,.98), fingers = aim(.05*h,-.08,1);
  const pawScale = mdl.freePaw.getWorldScale(new THREE.Vector3()).y;
  const gripDistance = .06 + (.035*shuttleMesh.scale.y + .0015)/pawScale;
  const anchor = new THREE.Vector3(0,-gripDistance,0), cork = new THREE.Vector3();
  const poseOptions = [[.75,-.16,.68],[.24,-.25,.95],[.44,-.4,.85],[.82,-.18,.65],[.64,-.20,.80],[.95,-.28,.31],[.39,-.18,.94],[.62,-.55,.56],[.92,.02,.39],[.22,-.4,.90],[.70,-.60,.35],[.98,-.15,-.15],[.15,-.65,.78],[.85,.25,.55],[.35,-.86,.40],[.7,-.70,.15],[.8,-.51,-.28],[.31,-.94,.08],[.93,-.24,-.29],[.5,-.5,-.70]];
  function* armPoses(free) {
    const sh = free ? mdl.free : mdl.arm, el = free ? mdl.freeEl : mdl.armEl;
    const cloud = free ? w.cf : w.ca;
    for (const [x,y,z] of poseOptions) {
      const shoulder = aim(x*(free ? -h : h),y,z);
      for (const forward of (free ? [fingers,aim(-.22*h,-.2,1),aim(.22*h,-.12,1),aim(-.48*h,-.52,.72),aim(.15*h,-.58,.8)] : [fore,aim(.48*h,-.13,.91),aim(.04*h,-.40,.93),aim(.72*h,-.36,.61),aim(.1*h,-.70,.72)])) {
        if (serveTick()) yield null;
        const elbow = relative(shoulder,forward);
        el.quaternion.copy(elbow);
        let ok = true;
        for (const t of turns) {
          sh.quaternion.copy(shoulder);
          if (free) sh.quaternion.premultiply(sq1.setFromAxisAngle(upV,-h*t*2));
          else sh.quaternion.premultiply(sq1.setFromAxisAngle(gripTurn,t));
          sh.updateMatrixWorld(true);
          if (!clear(cloud,el)) {ok=false; break;}
        }
        if (ok) yield {shoulder,elbow,forward};
      }
    }

  }
  if (!w.racketGrid) w.racketGrid=serveGrid(mdl.wrist,[mdl.wrist],0,new Map());
  const fallback = (side,forward) => { const shoulder=aim(.82*side,-.18,.65); return {shoulder,elbow:relative(shoulder,forward),forward}; };


  let selected;
  const shuttleCloud = w.sc || (w.sc = serveCloud(shuttleMesh,[shuttleMesh],null,.010/shuttleMesh.scale.y));   // serve4. once per character
  if (serveTick()) yield;
  for (const hand of armPoses(true)) {
    if (!hand) { yield; continue; }
    mdl.free.quaternion.copy(hand.shoulder); mdl.freeEl.quaternion.copy(hand.elbow); mdl.free.updateMatrixWorld(true);
    mdl.freePaw.localToWorld(cork.copy(anchor));
    const pawQ=mdl.freePaw.getWorldQuaternion(new THREE.Quaternion());
    const axis=upV.clone().applyQuaternion(pawQ);
    const shuttleMatrix=new THREE.Matrix4().compose(cork,new THREE.Quaternion().setFromUnitVectors(upV,axis),shuttleMesh.scale);
    if (!serveCloudClear(w.gu,shuttleCloud,shuttleMatrix,part) || !serveCloudClear(w.gh,shuttleCloud,shuttleMatrix,part)) continue;
    const localCork=up.worldToLocal(cork.clone());
    for (const arm of armPoses(false)) {
      if (!arm) { yield; continue; }
      mdl.armEl.quaternion.copy(arm.elbow);
      for (const slope of [.50,.58,.64,.38,.28,.72,.18,.83,.05]) {
        if (serveTick()) yield;
        mdl.arm.quaternion.copy(arm.shoulder); mdl.arm.updateMatrixWorld(true);
        const wp=up.worldToLocal(mdl.wrist.getWorldPosition(new THREE.Vector3()));
        const dz=.43;
        const shaft=new THREE.Vector3(-h,-slope,0).normalize().multiplyScalar(Math.sqrt(Math.max(0,1-dz*dz))); shaft.z=dz;
        const y=shaft.clone().negate(), x=new THREE.Vector3().crossVectors(y,new THREE.Vector3(0,.22,1)).normalize();
        const face=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,new THREE.Vector3().crossVectors(x,y)));
        const reach=.71*mdl.wrist.scale.y;
        const dx=localCork.x-wp.x-shaft.x*reach, dzC=localCork.z-wp.z-shaft.z*reach;
        if (-h*dx*Math.sin(yaw)+dzC*Math.cos(yaw)<.055) continue;
        const wrist=relative(arm.forward,face);
        mdl.wrist.quaternion.copy(wrist);
        let ok=true;
        for (const t of turns) {
          mdl.arm.quaternion.copy(arm.shoulder).premultiply(sq1.setFromAxisAngle(gripTurn,t)); mdl.arm.updateMatrixWorld(true);
          if (!clear(w.cr,mdl.wrist) || mdl.wrist.localToWorld(sv1.set(0,-.91,0)).y < .068) {ok=false; break;}
          w.racketGrid.inv.copy(mdl.wrist.matrixWorld).invert();
          if ((!t && !serveCloudClear(w.racketGrid,shuttleCloud,shuttleMatrix,[.022])) ||
              !serveCloudClear(w.racketGrid,w.cf,mdl.freeEl.matrixWorld,[.022])) {ok=false;break;}
          const handSpace=mdl.wrist.worldToLocal(mdl.freePaw.getWorldPosition(sv1));
          if (handSpace.y < -.48 && (handSpace.x/.22)**2 + ((handSpace.y+.71)/.29)**2 + (handSpace.z/.10)**2 < 1) {ok=false;break;}
        }
        const pose={ name:'forehand', fp:'hold', mv:[1,0,0], q:[arm.shoulder.toArray(),arm.elbow.toArray(),wrist.toArray()],
          grip:{free:hand.shoulder.toArray(),freeEl:hand.elbow.toArray(),anchor:anchor.toArray(),palmAxis:true} };
        if (!selected || ok) selected=pose;
        if (ok) {selected.verified=true; break;}
      }
      if(selected?.verified) break;
    }
    if(selected?.verified) break;
  }
  if(!selected) {
    const arm=fallback(h,fore), hand=fallback(-h,fingers), face=aim(-h,-.60,.10);
    selected={name:'forehand',fp:'hold',mv:[1,0,0],q:[arm.shoulder.toArray(),arm.elbow.toArray(),relative(arm.forward,face).toArray()],
      grip:{free:hand.shoulder.toArray(),freeEl:hand.elbow.toArray(),anchor:anchor.toArray(),palmAxis:true}};
  }
  nodes.forEach((n,i)=>n.quaternion.copy(saved[i])); mdl.root.updateMatrixWorld(true);
  selected.yaw=yaw; selected.ms=performance.now()-started; SERVE_MEMO.set(key,selected); return selected;
}


const SHELL_MEMO = new Map();   /* p116: soft outline hulls by exact key */
// p180: clip a mesh on a surface. g(x, y, z) of a vertex (mesh coordinates carried into the test frame by the 4 x 4 elements M) < 0 = cut away;
// crossing triangles are bisected lv times, then clipped on the line g = 0 (linear along the edges). -> [positions, normals] or null if nothing is cut
const fitClipTris = (ge, M, gF, lv) => { const ix = ge.index ? ge.index.array : null, pa = ge.attributes.position.array, na = ge.attributes.normal ? ge.attributes.normal.array : null, nT = (ix ? ix.length : pa.length / 3) / 3;
  const mkV = (x, y, z, nx, ny, nz) => [x, y, z, nx, ny, nz, gF(M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14])];
  const nV = pa.length / 3, vc = new Array(nV); let nIn = 0; for (let i = 0; i < nV; i++) { const v = vc[i] = mkV(pa[i * 3], pa[i * 3 + 1], pa[i * 3 + 2], na ? na[i * 3] : 0, na ? na[i * 3 + 1] : 0, na ? na[i * 3 + 2] : 1); if (v[6] < 0) nIn++; }
  if (!nIn) return null;
  const mid = (a, b) => mkV((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, (a[3] + b[3]) / 2, (a[4] + b[4]) / 2, (a[5] + b[5]) / 2), P9 = [], N9 = [], put = (v) => { P9.push(v[0], v[1], v[2]); N9.push(v[3], v[4], v[5]); };
  const lerp = (a, b) => { const t = a[6] / (a[6] - b[6]); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t, a[4] + (b[4] - a[4]) * t, a[5] + (b[5] - a[5]) * t, 0]; };
  const tri = (a, b, c, l) => { const ia = a[6] < 0, ib = b[6] < 0, ic = c[6] < 0; if (!ia && !ib && !ic) { put(a); put(b); put(c); return; } if (ia && ib && ic) return;
    if (l > 0) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); tri(a, ab, ca, l - 1); tri(ab, b, bc, l - 1); tri(ca, bc, c, l - 1); tri(ab, bc, ca, l - 1); return; }
    const vs = [a, b, c], poly = []; for (let i = 0; i < 3; i++) { const p = vs[i], q = vs[(i + 1) % 3]; if (p[6] >= 0) poly.push(p); if ((p[6] < 0) !== (q[6] < 0)) poly.push(lerp(p, q)); }
    for (let i = 1; i + 1 < poly.length; i++) { put(poly[0]); put(poly[i]); put(poly[i + 1]); } };
  for (let t = 0; t < nT; t++) tri(vc[ix ? ix[t * 3] : t * 3], vc[ix ? ix[t * 3 + 1] : t * 3 + 1], vc[ix ? ix[t * 3 + 2] : t * 3 + 2], lv);
  return [new Float32Array(P9), new Float32Array(N9)]; };
const FIT_MEMO = new Map();   // fit pass: remembered search results (character x outfit)
function buildCharacter(c, teamColor, scale, hand, gearIds, displayPose = false) {
  const GL = {}, GI = {}; { const set = S.gearSet(gearIds); for (const k in set) { GL[k] = set[k].col; GI[k] = set[k].id; } }   // worn gear: colour and item id per slot
  const h = hand === 'L' ? 1 : -1;   // racket side: +x = left hand, -x = right hand (model faces +z)
  const P = Object.assign({ size: 1, torso: [1, 1.08, 0.88], head: 1.18, sq: [1.08, 0.95, 0.98], lift: 0, headY: 0, snout: 'cat', eye: 'big', foot: 1 }, SHAPES[c.id] || {});
  teamColor = teamColor || 0xff7a59;
  const V = LOOKS[c.id] || { iris: 0x6a8fd0, lid: 0.1, mouth: 'smile', accent: 0xffffff, kit: 'side', gear: 'band', wrist: 'band' };
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body); body.scale.setScalar((scale || 1.0) * (1 + (P.size - 1) * 0.5));   // species size differences kept subtle
  const mBody = toon(c.body), mBelly = toon(c.belly), mDark = toon(0x2b2220), mEarIn = toon(c.earIn);
  const mEar = c.earCol ? toon(c.earCol) : mBody;
  const mJersey = toon(teamColor), mTrim = toon(0xffffff), mShorts = toon(GL.shorts !== undefined ? GL.shorts : shadeHex(teamColor, -0.62)), mKit = GL.shirt !== undefined ? mJersey : toon(V.accent), mShirt = GL.shirt !== undefined ? toon(GL.shirt) : mJersey;   // a worn shirt colours the whole shirt; its trims then carry the team colour
  const mShoe = GL.shoes !== undefined ? toon(GL.shoes) : mTrim, mWristG = GL.wrist !== undefined ? toon(GL.wrist) : null;
  const limbMat = c.patches ? mDark : mBody;
  const pawMat = P.darkPaws ? toon(P.darkPaws) : limbMat;
  const mOrange = toon(0xffa94d);
  const noOL = (m) => { m.userData.noOutline = true; return m; }, BUNNY_FOLD = [0.6, 0.5, 0.42, 0.34, 0.26, 0.2, 0.16, 0.12], DRAGON_WING_LEAN = 0.42, TAIL_AUTO_LOWER = false;   // body-side changes waiting for the owner: 0 / true restore the original   // hinge angles of the bunny's ears under a hat (fit pass)
  const add = (geo, mat, x, y, z, parent) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); (parent || body).add(m); return m; };
  const [tx, ty, tz] = P.torso;

  // ---- skeleton (v2): body > hips > waist/chest > (torso, head, arms);  hips > thigh > knee > ankle.
  // Every mesh keeps the position it had in v1, so the look is unchanged.
  const hipY = P.lift + 0.30, ankleY = 0.08;
  const hipsPv = SPAnim.pivot(body, 0, hipY, 0);
  const chestPv = SPAnim.pivot(hipsPv.inner, 0, P.lift + 0.40, 0);
  const upH = new THREE.Group(); upH.position.y = P.lift; hipsPv.inner.add(upH);   // hip-level parts (shorts)
  const up = new THREE.Group(); up.position.y = P.lift; chestPv.inner.add(up);      // everything above the waist
  const legs = [], feet = [];
  const legL = Math.max(0.1, P.lift + 0.27 - ankleY), L1 = legL / 2, L2 = legL / 2;
  for (const s of [-1, 1]) {
    const hx = s * 0.12 * Math.max(0.9, tx);
    const thigh = new THREE.Group(); thigh.position.set(hx, P.lift + 0.27, 0); hipsPv.inner.add(thigh);
    thigh.rotation.order = 'ZYX';
    const legMat = P.darkPaws ? pawMat : limbMat;
    add(new THREE.SphereGeometry(0.098, 14, 8), mShorts, 0, 0.0, 0, thigh);                 // hip ball: no gap under the shorts when the thigh swings
    // shorts leg. Default: to just above the knee, flared. Gear: p_light = short running cut, p_flex = tights over the knee, p_pro = long and baggy with a side stripe
    const pk = ({ nj_pants: 'p_flex', hr_pants: 'p_flex', bc_pants: 'p_light', ry_pants: 'p_pro', as_pants: 'p_pro', pr_pants: 'p_pro', wz_pants: 'p_pro', cb_pants: 'p_pro', ch_pants: 'p_pro', wn_pants: 'p_flex', dv_pants: 'p_flex', rk_pants: 'p_flex', dt_pants: 'p_pro', rb_pants: 'p_pro', an_pants: 'p_pro', sm_pants: 'p_pro', dm_pants: 'p_flex', pk_pants: 'p_flex', be_pants: 'p_light', fa_pants: 'p_light', dn_pants: 'p_pro', po_pants: 'p_pro', bx_pants: 'p_pro', fb_pants: 'p_light' })[GI.shorts] || GI.shorts, tight = pk === 'p_flex';
    const lgLen = 0.08 + (pk === 'p_light' ? Math.min(L1 * 0.4, 0.05) : Math.min(L1 * 0.9, 0.12)), lgR = tight ? 0.092 : pk === 'p_pro' ? 0.138 : pk === 'p_light' ? 0.116 : 0.122;
    const lg = add(new THREE.CylinderGeometry(tight ? 0.096 : 0.1, lgR, lgLen, 16), mShorts, 0, 0.08 - lgLen / 2, 0, thigh); lg.rotation.z = s * 0.08;
    if (!tight) { const lgHem = add(new THREE.TorusGeometry(lgR - 0.001, pk === 'p_pro' ? 0.013 : 0.009, 6, 20), pk === 'p_pro' ? toon(0x2a1f5a) : mTrim, 0, 0.08 - lgLen + 0.012, 0, thigh); lgHem.rotation.set(Math.PI / 2, s * 0.08, 0); noOL(lgHem); }
    if (pk === 'p_pro') { const st = add(new THREE.BoxGeometry(0.012, lgLen * 0.92, 0.05), toon(0x2a1f5a), s * 0.118, 0.08 - lgLen / 2, 0, thigh); st.rotation.z = s * 0.2; noOL(st); }
    if (pk === 'p_light') { const sl = add(new THREE.SphereGeometry(0.03, 8, 6), mTrim, s * 0.108, 0.08 - lgLen + 0.03, 0.01, thigh); sl.scale.set(0.35, 1.2, 1.3); noOL(sl); }
    add(new THREE.CapsuleGeometry(tight ? 0.081 : 0.078, Math.max(0.01, L1 - 0.04), 4, 12), tight ? mShorts : legMat, 0, -L1 / 2, -0.005, thigh);   // thigh
    const knee = new THREE.Group(); knee.position.set(0, -L1, 0); thigh.add(knee);
    add(new THREE.SphereGeometry(tight ? 0.077 : 0.074, 12, 8), tight ? mShorts : legMat, 0, 0, -0.008, knee);                   // knee cap: smooth bend, no kink
    if (tight) { const kr = add(new THREE.TorusGeometry(0.07, 0.011, 6, 18), toon(0x9fd0ff), 0, -0.05, -0.01, knee); kr.rotation.x = Math.PI / 2; noOL(kr); }
    add(new THREE.CapsuleGeometry(0.066, Math.max(0.01, L2 - 0.03), 4, 12), legMat, 0, -L2 / 2, -0.012, knee);    // shin, a little slimmer
    const ankle = new THREE.Group(); ankle.position.set(0, -L2, 0); knee.add(ankle); ankle.userData.side = s;
    const sk = ({ bc_shoes: 's_run', nj_shoes: 's_run', as_shoes: 's_spring', pr_shoes: 's_pro', ry_shoes: 's_pro', hr_shoes: 's_pro', cb_shoes: 's_pro', wz_shoes: 's_run', ch_shoes: 's_run', wn_shoes: 's_spring', dv_shoes: 's_run', rk_shoes: 's_pro', dt_shoes: 's_run', rb_shoes: 's_spring', an_shoes: 's_run', sm_shoes: 's_run', dm_shoes: 's_pro', po_shoes: 's_pro', dn_shoes: 's_spring', be_shoes: 's_run', fa_shoes: 's_run', pk_shoes: 's_run', kn_shoes: 's_pro', fb_shoes: 's_run' })[GI.shoes] || GI.shoes, wing = () => { for (const [y, r, l] of [[0.07, -0.5, 0.11], [0.045, -0.85, 0.085]]) { const w = add(new THREE.ConeGeometry(0.028, l, 5), toon(0xffffff), s * 0.088, y, -0.05, ankle); w.rotation.set(-1.25, 0, r * s * 0.4); w.scale.x = 0.45; noOL(w); } };
    if (P.webbed) {
      const shoe = add(new THREE.SphereGeometry(0.1, 14, 10), mOrange, 0, -0.04, 0.05, ankle); shoe.scale.set(1.25, 0.42, 1.7);
      for (const t of [-1, 0, 1]) add(new THREE.SphereGeometry(0.035, 8, 6), mOrange, t * 0.07, -0.05, 0.2, ankle).scale.set(1, 0.6, 1.2);
      if (sk) {   // webbed feet wear the gear as ankle wraps
        noOL(add(new THREE.CylinderGeometry(0.074, 0.08, sk === 's_pro' ? 0.085 : 0.055, 16), mShoe, 0, sk === 's_pro' ? 0.045 : 0.03, -0.01, ankle));
        if (sk === 's_spring') { const r = add(new THREE.TorusGeometry(0.08, 0.014, 6, 18), toon(0xffd23f), 0, 0.005, -0.01, ankle); r.rotation.x = Math.PI / 2; noOL(r); }
        if (sk === 's_run') { const r = add(new THREE.TorusGeometry(0.076, 0.008, 6, 18), mTrim, 0, 0.04, -0.01, ankle); r.rotation.x = Math.PI / 2; noOL(r); }
        if (GI.shoes === 's_pro') wing();
      }
    } else if (sk) {
      const fz = 0.02 + (P.foot - 1) * 0.06, lowY = sk === 's_run' ? 0.52 : 0.62;
      const sock = add(new THREE.CylinderGeometry(0.074, 0.08, 0.06, 18), mTrim, 0, 0.04, -0.02, ankle); noOL(sock);
      const shoe = add(new THREE.SphereGeometry(0.1, 18, 12), mShoe, 0, -0.02, fz, ankle); shoe.scale.set(0.95, lowY, 1.45 * P.foot);
      const toe = add(new THREE.SphereGeometry(0.06, 10, 8), sk === 's_pro' ? toon(0xffffff) : mShoe, 0, -0.035, fz + 0.1 * P.foot, ankle); toe.scale.set(1.25, 0.75, 1.0); noOL(toe);
      if (sk === 's_run') {         // low and sleek: thin white sole, racing stripe on the outside
        const sole = add(new THREE.CylinderGeometry(0.098, 0.098, 0.018, 18), mTrim, 0, -0.064, fz, ankle); sole.scale.set(0.95, 1, 1.45 * P.foot); noOL(sole);
        for (const dz of [-0.02, 0.035]) { const st = add(new THREE.SphereGeometry(0.03, 8, 6), mTrim, s * 0.088, -0.015, fz + dz, ankle); st.scale.set(0.3, 1.25, 0.5); st.rotation.x = -0.5; noOL(st); }
      } else if (sk === 's_spring') {   // thick bouncy sole with an air bubble at the heel
        const sole = add(new THREE.CylinderGeometry(0.102, 0.106, 0.05, 18), toon(0xffd23f), 0, -0.07, fz, ankle); sole.scale.set(0.97, 1, 1.47 * P.foot); noOL(sole);
        const bub = add(new THREE.SphereGeometry(0.038, 10, 8), toon(0x5ad1ff), 0, -0.068, fz - 0.115 * P.foot, ankle); noOL(bub);
        const lace = add(new THREE.SphereGeometry(0.03, 10, 8), mTrim, 0, 0.012, fz + 0.045, ankle); lace.scale.set(1.3, 0.45, 1.4); noOL(lace);
      } else {                      // s_pro: high-top with a white toe cap and a little wing
        const sole = add(new THREE.CylinderGeometry(0.098, 0.098, 0.028, 18), toon(0x2a1f5a), 0, -0.062, fz, ankle); sole.scale.set(0.95, 1, 1.45 * P.foot); noOL(sole);
        noOL(add(new THREE.CylinderGeometry(0.08, 0.09, 0.1, 18), mShoe, 0, 0.045, -0.015, ankle));
        const cuffR = add(new THREE.TorusGeometry(0.08, 0.012, 6, 18), toon(0x2a1f5a), 0, 0.094, -0.015, ankle); cuffR.rotation.x = Math.PI / 2; noOL(cuffR);
        if (GI.shoes === 's_pro') wing();
      }
    } else {
      const sock = add(new THREE.CylinderGeometry(0.074, 0.08, 0.06, 18), mTrim, 0, 0.04, -0.02, ankle); noOL(sock);
      const fz = 0.02 + (P.foot - 1) * 0.06;
      const shoe = add(new THREE.SphereGeometry(0.1, 18, 12), mShoe, 0, -0.02, fz, ankle); shoe.scale.set(0.95, 0.62, 1.45 * P.foot);
      const toe = add(new THREE.SphereGeometry(0.06, 10, 8), mShoe, 0, -0.035, fz + 0.1 * P.foot, ankle); toe.scale.set(1.25, 0.75, 1.0); noOL(toe);   // rounded toe box
      const lace = add(new THREE.SphereGeometry(0.03, 10, 8), mJersey, 0, 0.012, fz + 0.045, ankle); lace.scale.set(1.3, 0.45, 1.4); noOL(lace);  // team-colour tongue / laces
      const sole = add(new THREE.CylinderGeometry(0.098, 0.098, 0.028, 18), mJersey, 0, -0.062, fz, ankle); sole.scale.set(0.95, 1, 1.45 * P.foot); noOL(sole);
    }
    legs.push({ side: s, parent: hipsPv.inner, thigh, knee, ankle, L1, L2, hx });
    feet.push(ankle);
  }
  const U = (geo, mat, x, y, z) => add(geo, mat, x, y, z, up);
  const tc = 0.52 + (ty - 1.08) * 0.27;            // torso centre: grows upward so the bottom stays on the shorts
  const headY = tc + .27 * ty + .18 + P.headY;
  const restX = clamp(.27 * tx, .23, .33), restY = tc + .13;
  // Allow room for the sleeve cap and the small head tilt in the podium idle.
  const jawBottom = x => headY - (.34 * P.head * P.sq[1] + .085) *
    Math.sqrt(Math.max(0, 1 - (x / (.34 * P.head * P.sq[0] + .085)) ** 2));
  const headUnderY = (x) => headY - .34 * P.head * P.sq[1] * Math.sqrt(Math.max(0, 1 - (x / (.34 * P.head * P.sq[0])) ** 2));   // underside of the skull at x (fit pass)
  const overlap = displayPose ? Math.max(0, restY - jawBottom(restX)) : 0;
  const shoulderX = restX + Math.min(.035, overlap * .25);
  const lowerShoulders = overlap > 0;
  const shoulderY = lowerShoulders ? clamp(jawBottom(shoulderX), restY - .14, restY) : restY;
  const shorts = add(new THREE.CylinderGeometry(0.225, 0.215, 0.1, 18), mShorts, 0, 0.37, 0, upH); shorts.scale.set(tx, 1, 0.88 * tz);
  const thC = Math.acos(Math.max(-0.98, Math.min(0, (0.345 - tc) / (0.27 * ty))));   // the shirt stops at the waistband; the rounded underside belongs to the shorts (no bodysuit tip between the legs)
  const torso = U(new THREE.SphereGeometry(0.27, 20, 16, 0, Math.PI * 2, 0, thC), mShirt, 0, tc, 0); torso.scale.set(tx, ty, tz);
  const seat = add(new THREE.SphereGeometry(0.27, 20, 6, 0, Math.PI * 2, thC, Math.PI - thC), mShorts, 0, tc, 0, upH); seat.scale.set(tx, ty, tz);
  const hemD = tc - 0.362, hem = U(new THREE.TorusGeometry(0.27 * Math.sqrt(1 - Math.pow(hemD / (0.27 * ty), 2)) + 0.003, 0.011, 6, 30), GL.shirt !== undefined ? toon(shadeHex(GL.shirt, -0.2)) : mKit, 0, tc - hemD, 0); hem.rotation.x = Math.PI / 2; hem.scale.set(tx, tz, 1); noOL(hem); if (V.noHem) up.remove(hem);   // a full ring on the torso surface
  const collar = U(new THREE.TorusGeometry(0.13, 0.026, 8, 22), mKit, 0, tc + 0.27 * ty - 0.07, 0.0); collar.rotation.x = Math.PI / 2; noOL(collar);
  if (GI.shirt) { /* gear shirt: its own pattern, added below */ }
  else if (V.kit === 'hoop') { const hp = U(new THREE.TorusGeometry(0.268, 0.02, 6, 26), mKit, 0, tc + 0.03, 0); hp.rotation.x = Math.PI / 2; hp.scale.set(tx, tz, 1); noOL(hp); }
  else if (V.kit === 'sash') { const sa = U(new THREE.TorusGeometry(0.262, 0.022, 6, 26), mKit, 0, tc + 0.02, 0); sa.rotation.set(Math.PI / 2, 0.62 * -h, 0); sa.scale.set(tx * 1.02, tz * 1.02, ty); noOL(sa); }
  const idx = Math.max(0, S.CHARS.findIndex((x) => x.id === c.id));
  const num = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), new THREE.MeshBasicMaterial({ map: jerseyNumberTex([7, 3, 10, 5, 9, 1, 4, 8, 2, 11, 6, 12, 23, 13, 99, 88][idx] || idx + 1, '#' + shadeHex(teamColor, -0.45).toString(16).padStart(6, '0')), transparent: true, depthWrite: false }));
  num.position.set(0, tc + 0.03, -0.243 * tz - 0.005); num.rotation.y = Math.PI; up.add(num);
  { const bx = 0.11 * tx, by = 0.1 + (V.badgeY || 0), ea = 0.27 * tx, eb = 0.27 * ty, ec = 0.27 * tz, bz = ec * Math.sqrt(Math.max(0.05, 1 - Math.pow(bx / ea, 2) - Math.pow(by / eb, 2)));
    const bn = new THREE.Vector3(bx / (ea * ea), by / (eb * eb), bz / (ec * ec)).normalize(), bq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), bn);
    for (const [r, l, m] of [[0.05, 0.008, toon(0xffffff)], [0.032, 0.011, toon(shadeHex(teamColor, -0.3))]]) { const d = U(new THREE.CircleGeometry(r, 20), m, bx + bn.x * l, tc + by + bn.y * l, bz + bn.z * l); d.quaternion.copy(bq); noOL(d); } }
  if (P.wool) {   // fluffy wool collar and hip ruff poking out of the kit
    const woolUnder = ['ry_back', 'hr_back', 'wz_back'].includes(GI.back) || ['n_towel', 'st_neck'].includes(GI.neck);   // fit 2026-11-22: tucked under a cape / towel / tie
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; U(new THREE.SphereGeometry(0.07, 8, 6), toon(0xfdfbf7), Math.cos(a) * 0.17 * tx, tc + 0.27 * ty - 0.05, Math.sin(a) * 0.14 * tz).visible = !woolUnder; }
  }

  const earJoints = [], earAll = [], hornParts = [], maneTop = [], maneAll = [], markTop = [];   // markTop: species features on the crown (tuft, crest, curl, sprig, forelock)   // earAll / hornParts: so a hat that covers the crown can tuck them away
  // ---- head: features are placed on a skull of radius 0.34 squashed by P.sq
  const head = new THREE.Group(); head.position.y = headY; up.add(head);
  const hs = new THREE.Group(); hs.scale.setScalar(P.head); head.add(hs);
  const fx = P.sq[0] / 1.08, fy = P.sq[1] / 0.95, fz = P.sq[2] / 0.98;
  const H = (geo, mat, x, y, z) => add(geo, mat, x * fx, y * fy, z * fz, hs);
  const skull = add(new THREE.SphereGeometry(0.34, 32, 24), V.headCol ? toon(V.headCol) : c.id === 'sheep' ? mBelly : mBody, 0, 0, 0, hs); skull.scale.set(...P.sq);
  const id = c.id;
  // ---- soft outline shells (v7). The stock outline is a uniformly inflated back-face hull; where another part pierces that
  // hull behind the silhouette (ear roots, horns, wool) the hull showed as a stray arc across the part. A soft shell is the
  // same hull with a per-vertex thickness that fades to nothing next to the given meshes. `cutters`: parts growing out of
  // the skull (its hull fades around them); `softSkin`: parts whose own hull fades where they sink into the skull.
  const cutters = [], softSkin = [];
  const toHs = (m) => { const M = new THREE.Matrix4(); for (let o = m; o && o !== hs; o = o.parent) { o.updateMatrix(); M.premultiply(o.matrix); } return M; };
  const sdfOf = (m) => {   // approximate signed distance (head units) to a sphere / cone / capsule mesh
    const p = m.geometry.parameters, gt = m.geometry.type; let f;
    if (!p) return null;
    if (gt === 'SphereGeometry' && !(p.thetaLength < Math.PI)) f = (q) => q.length() - p.radius;
    else if (gt === 'ConeGeometry') { const kk = p.height / Math.hypot(p.height, p.radius); f = (q) => Math.max((Math.hypot(q.x, q.z) - p.radius * (0.5 - q.y / p.height)) * kk, -p.height / 2 - q.y); }
    else if (gt === 'CapsuleGeometry') { const L = (p.length !== undefined ? p.length : p.height) / 2; f = (q) => { q.y -= clamp(q.y, -L, L); return q.length() - p.radius; }; }
    else return null;
    const inv = toHs(m).invert(), q = new THREE.Vector3(), F = (x, y, z) => f(q.set(x, y, z).applyMatrix4(inv)), e = 0.004;
    const sdf = (v) => { const d = F(v.x, v.y, v.z); if (d <= 0) return d; return d * e / Math.max(1e-6, Math.hypot(F(v.x + e, v.y, v.z) - d, F(v.x, v.y + e, v.z) - d, F(v.x, v.y, v.z + e) - d)); };
    sdf.key = gt + JSON.stringify(p) + inv.elements.join(',');   /* p116 */
    return sdf;
  };
  const softShell = (m, geo, cut, r0, r1) => {   // geo: hull geometry in m's own space (displaced in place)
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const M = toHs(m), pos = geo.attributes.position, v = new THREE.Vector3(), l = new THREE.Vector3(), kk = clamp(0.018 / m.geometry.boundingSphere.radius, 0.03, 0.4);
    /* p116: identical hulls are remembered */ const ck = geo.parameters ? [geo.type, JSON.stringify(geo.parameters), pos.count, M.elements.join(','), kk, r0, r1].concat(cut.map((sd) => sd.key)).join('|') : null, hit = ck && SHELL_MEMO.get(ck);
    if (hit) pos.array.set(hit);
    else for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i); l.copy(v).multiplyScalar(1 + kk).applyMatrix4(M); let w = 1;
      for (const sd of cut) { w = Math.min(w, clamp((sd(l) - r0) / (r1 - r0), 0, 1)); if (!w) break; }
      w = w * w * (3 - 2 * w); v.multiplyScalar(1 + kk * w - 0.012 * (1 - w)); pos.setXYZ(i, v.x, v.y, v.z);
    }
    if (ck && !hit) { if (SHELL_MEMO.size > 400) SHELL_MEMO.clear(); SHELL_MEMO.set(ck, pos.array.slice()); } pos.needsUpdate = true;
    const o = new THREE.Mesh(geo, OUTLINE); o.userData.noOutline = true; o.userData.isOutline = true; o.userData.ownGeo = true; m.userData.noOutline = true; m.add(o); return o;
  };
  const AX = [0.34 * P.sq[0], 0.34 * P.sq[1], 0.34 * P.sq[2]];
  const udir = (x, y, z) => new THREE.Vector3(x / 0.3672, y / 0.323, z / 0.3332).normalize();   // H coordinates -> direction on the unit skull
  const surfMesh = (pts, idx, mat) => {   // pts: [unit direction, lift]
    const pos = [], nor = [];
    for (const [d, l] of pts) { pos.push(d.x * AX[0] * l, d.y * AX[1] * l, d.z * AX[2] * l); const n = new THREE.Vector3(d.x / AX[0], d.y / AX[1], d.z / AX[2]).normalize(); nor.push(n.x, n.y, n.z); }
    const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ge.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); ge.setIndex(idx);
    const m = new THREE.Mesh(ge, mat); m.userData.noOutline = true; hs.add(m); return m;
  };
  // elliptical patch hugging the skull: centre (x, y, z) and radii ru / rv in H units; `bulge` domes the middle (muzzle patches)
  const patch = (x, y, z, ru, rv, mat, o = {}) => {
    const c0 = udir(x, y, z), t1 = new THREE.Vector3(0, 1, 0).cross(c0).normalize(), t2 = c0.clone().cross(t1);
    const rot = o.rot || 0, lift = o.lift || 1.012, bulge = o.bulge || 0, RN = o.rings || 4, N = o.seg || 24, pts = [[c0.clone(), lift + bulge]], idx = [];
    for (let i = 1; i <= RN; i++) for (let j = 0; j < N; j++) {
      const a = j / N * Math.PI * 2, rho = i / RN, u = Math.cos(a) * ru / 0.34 * rho, v = Math.sin(a) * rv / 0.34 * rho;
      pts.push([c0.clone().addScaledVector(t1, u * Math.cos(rot) - v * Math.sin(rot)).addScaledVector(t2, u * Math.sin(rot) + v * Math.cos(rot)).normalize(), lift + bulge * (1 - rho * rho)]);
    }
    for (let j = 0; j < N; j++) idx.push(0, 1 + j, 1 + (j + 1) % N);
    for (let i = 1; i < RN; i++) for (let j = 0; j < N; j++) { const a = 1 + (i - 1) * N + j, b = 1 + (i - 1) * N + (j + 1) % N; idx.push(a, a + N, b + N, a, b + N, b); }
    return surfMesh(pts, idx, mat);
  };
  // horizontal band round the skull at unit height d (-1 chin .. 1 crown), width w
  const band = (d, w, mat, off = 1.02) => {
    const rr = (y) => Math.sqrt(Math.max(0.01, 1 - y * y)) * off, gq = new THREE.Group(); gq.scale.set(AX[0], AX[1], AX[2]); hs.add(gq);
    const b = new THREE.Mesh(new THREE.CylinderGeometry(rr(d + w / 2), rr(d - w / 2), w, 32, 1, true), mat); b.position.y = d; b.userData.noOutline = true; gq.add(b); return b;
  };
  // tapered stripe on the skull from a (blunt, wide) to b (point), both in H coordinates
  const stripe = (a, b, w, mat, o = {}) => {
    const A = udir(...a), B = udir(...b), side = A.clone().cross(B).normalize(), n = o.seg || 7, lift = o.lift || 1.02, pts = [], idx = [];
    for (let i = 0; i <= n; i++) { const t = i / n, d = A.clone().lerp(B, t).normalize(), hw = w / 0.34 / 2 * Math.pow(1 - t, 0.75) * Math.min(1, 0.45 + t * 4);
      pts.push([d.clone().addScaledVector(side, hw).normalize(), lift], [d.clone().addScaledVector(side, -hw).normalize(), lift]); }
    for (let i = 0; i < n; i++) idx.push(2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2);
    return surfMesh(pts, idx, mat);
  };
  // face colour patches
  if (id === 'penguin') {   // own mask: two cheek lobes meeting under the beak (a dark widow's peak between the eyes)
    for (const s of [-1, 1]) patch(s * 0.15, -0.02, 0.3, 0.105, 0.185, toon(0xffffff), { rot: -s * 0.12, seg: 28 });
    patch(0, -0.175, 0.27, 0.28, 0.125, toon(0xffffff), { seg: 28 });
  }
  if (id === 'cat') patch(0, -0.17, 0.27, 0.45, 0.143, mBelly, { bulge: 0.1, rings: 6, seg: 32 });   // pale lower face (the panda is white already)
  if (id === 'sheep') {
    // wool: a flat-top fringe across the brow and big side puffs (no single top puff)
    const wool = toon(0xfdfbf7), sz = (x, y) => 0.3332 * Math.sqrt(Math.max(0.04, 1 - Math.pow(x / 0.3672, 2) - Math.pow(y / 0.323, 2)));
    for (let i = 0; i < 11; i++) { const a = -0.75 + i * (Math.PI + 1.5) / 10, x = Math.cos(a) * 0.29, y = Math.sin(a) * 0.255 + 0.015; cutters.push(H(new THREE.SphereGeometry(i % 2 ? 0.085 : 0.095, 10, 8), wool, x, y, sz(x, y))); }   // woolly rim framing the face
    const backWoolCovered = ['h_focus', 'wn_head','rb_head','pk_head','dn_head','tt_head','dt_head','cb_head','hu_head','hr_head','kn_head','sm_head','nj_head','bx_head','wz_head','bc_head'].includes(GI.head);
    if (!backWoolCovered) {
      for (let i = 0; i < 7; i++) { const a = Math.PI + (i / 6 - 0.5) * 2.4; cutters.push(H(new THREE.SphereGeometry(0.13, 10, 8), wool, Math.sin(a) * 0.27, 0.2, Math.cos(a) * 0.24 - 0.03)); }
      cutters.push(H(new THREE.SphereGeometry(0.15, 10, 8), wool, 0, 0.23, -0.03));
    }
  }
  if (P.spots) for (const [x, y, z, r] of [[0.0, 0.2, 0.22, 0.05], [-0.22, 0.12, 0.12, 0.04], [0.24, 0.06, 0.14, 0.035], [0.1, 0.28, 0.05, 0.03]]) { const sp = H(new THREE.SphereGeometry(r, 8, 6), toon(shadeHex(c.body, -0.3)), x, y, z); sp.scale.z = 0.4; sp.lookAt(0, 0, 0); noOL(sp); }
  if (P.spot) { const sp = H(new THREE.SphereGeometry(0.1, 16, 12), toon(c.earCol || 0x8d6e63), 0.13 * -h, 0.04, 0.26); sp.scale.set(1.1, 1.0, 0.45); noOL(sp); }
  // snouts / beaks / mouths
  const mouthW = (y, z) => {
    const arc = (x, r, len, rz) => { const mo = H(new THREE.TorusGeometry(r, V.mouthT || 0.008, 4, 12, len), mDark, x, y, z); mo.rotation.z = rz; mo.rotation.x = -0.25; noOL(mo); return mo; };
    const bar = (len, x, yy, rz) => { const b = H(new THREE.CapsuleGeometry(0.007, len, 2, 6), mDark, x, yy, z + 0.004); b.rotation.z = rz; noOL(b); };
    switch (V.mouth) {
      case 'philtrum': bar(0.035, 0, y + 0.03, 0); arc(0, 0.05, Math.PI * 0.7, Math.PI * 1.15); break;      // short line down from the nose, one shallow curve
      case 'smile': arc(0, 0.045, Math.PI * 0.8, Math.PI * 1.1); break;
      case 'bun': bar(0.018, 0, y + 0.02, 0); for (const sd of [-1, 1]) arc(sd * 0.027, 0.027, Math.PI * 0.8, Math.PI * 1.1); break;   // nose line + two small curves
      case 'smirk': arc(0.012 * -h, V.mouthR || 0.05, Math.PI * 0.62, Math.PI * 1.05 + 0.25 * -h); break;                   // lopsided
      case 'open': { const o = H(new THREE.SphereGeometry(0.046, 10, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mDark, 0, y + 0.035, z + 0.004); o.scale.set(1.25, 1.25, 0.5); noOL(o); const tg = H(new THREE.SphereGeometry(0.024, 8, 6), toon(0xff8a8a), 0, y - 0.006, z + 0.016); tg.scale.set(1.2, 0.7, 0.4); noOL(tg); break; }
      case 'o': { const o = H(new THREE.SphereGeometry(0.02, 8, 6), mDark, 0, y + 0.01, z); o.scale.set(1.1, 0.8, 0.5); noOL(o); break; }
      case 'tri': { const t = H(new THREE.ConeGeometry(0.02, 0.03, 3), mDark, 0, y + 0.012, z); t.rotation.x = Math.PI; t.scale.z = 0.4; noOL(t); break; }
      default: break;   // 'none', 'frog': the snout code draws it
    }
  };
  const nose = (r, y, z, sx = 1.3, sy = 0.85, mat = mDark) => { const n = H(new THREE.SphereGeometry(r, 10, 8), mat, 0, y, z); n.scale.set(sx, sy, 0.8); return noOL(n); };
  switch (P.snout) {
    case 'cat': nose(0.034, -0.07, 0.35, 1.3, 0.85, toon(0xff8a8a)); mouthW(-0.115, 0.33); break;
    case 'bunny': {
      nose(0.03, -0.06, 0.355, 1.2, 0.9, toon(0xff8fa8)); mouthW(-0.105, 0.35);
      break;
    }
    case 'muzzle': {
      const mz = H(new THREE.SphereGeometry(0.15, 14, 10), id === 'panda' ? toon(0xffffff) : mBelly, 0, -0.1, 0.27); mz.scale.set(1.15, 0.78, id === 'bear' ? 0.72 : id === 'panda' ? 0.62 : 0.85); if (id === 'panda') noOL(mz); else if (id === 'dog') softSkin.push([mz, 0.02, 0.1]);
      const mzd = id === 'bear' ? -0.02 : id === 'panda' ? -0.035 : 0; nose(id === 'dog' ? 0.05 : 0.045, -0.04, 0.4 + mzd, 1.35, 0.85); mouthW(-0.135, 0.38 + mzd);
      if (P.tongue) { const tg = H(new THREE.SphereGeometry(0.035, 8, 6), toon(0xff7a8a), 0.01, -0.175, 0.36); tg.scale.set(1, 1.3, 0.5); noOL(tg); }
      break;
    }
    case 'pointed': {   // fox: long white muzzle ending in a black nose
      const mz = H(new THREE.SphereGeometry(0.12, 16, 12), mBelly, 0, -0.1, 0.3); mz.scale.set(0.95, 0.7, 1.25); softSkin.push([mz, 0.07, 0.25]);   // short rounded muzzle, small nose on its tip, smirk below (soft hull: no second arc under the mouth)
      nose(0.021, -0.058, 0.44, 1.3, 0.9); mouthW(-0.108, 0.437); break;
    }
    case 'frog': { const mouth = H(new THREE.TorusGeometry(0.2, 0.013, 4, 22, Math.PI), mDark, 0, -0.04, 0.27); mouth.rotation.z = Math.PI; mouth.scale.y = 0.6; noOL(mouth); break; }
    case 'beak': { const b = H(new THREE.ConeGeometry(0.06, 0.16, 10), mOrange, 0, -0.08, 0.38); b.rotation.x = Math.PI / 2; b.scale.set(1.3, 1, 0.7); break; }
    case 'bill': {
      const billM = toon(V.bill || 0xffa94d);   // narrow bill with a darker nail at the tip
      const b = H(new THREE.SphereGeometry(0.1, 18, 10), billM, 0, -0.07, 0.35); b.scale.set(1.2, 0.43, 1.6); noOL(b);   // ~15% larger; no outline shell (it showed as a dark smear under the bill)
      const b2 = H(new THREE.SphereGeometry(0.085, 12, 8), toon(shadeHex(V.bill || 0xffa94d, -0.06)), 0, -0.1, 0.335); b2.scale.set(1.0, 0.26, 1.25); noOL(b2);   // lower bill, no dark smear
      const split = H(new THREE.TorusGeometry(0.1, 0.006, 4, 18, Math.PI), mDark, 0, -0.088, 0.35); split.rotation.x = Math.PI / 2 + 0.13; split.scale.set(1.1, 1.46, 1); noOL(split);   // bill split line
      for (const s of [-1, 1]) { const ns = H(new THREE.SphereGeometry(0.009, 6, 4), mDark, s * 0.03, -0.037, 0.45); ns.scale.set(1, 0.5, 1.7); noOL(ns);
        const cn = H(new THREE.CapsuleGeometry(0.0065, 0.03, 2, 5), mDark, s * 0.124, -0.073, 0.345); cn.rotation.z = -s * 0.7; noOL(cn); }   // upturned mouth corners
      break;
    }
    case 'hamster': {
      nose(0.025, -0.05, 0.342, 1.2, 0.9, toon(0xff8fa8)); mouthW(-0.09, 0.31);   // on the fur between the two pouches
      break;
    }
    case 'sheep': {
      patch(0, -0.15, 0.29, 0.125, 0.09, toon(0xf3e3d0), { bulge: 0.07, seg: 28 });   // one clean face tone (the skull itself) + a short pale muzzle
      nose(0.026, -0.105, 0.35, 1.4, 0.8, toon(0x2b2220)); mouthW(-0.13, 0.315); break;
    }
    case 'koala': { const n = nose(0.05, -0.05, 0.335, 1.0, 1.5, toon(0x4a3f3c)); n.scale.z = 0.6; mouthW(-0.15, 0.285); break; }
    case 'otter': {
      for (const s of [-1, 1]) { const ch = H(new THREE.SphereGeometry(0.1, 20, 14), mBelly, s * 0.07, -0.1, 0.28); ch.scale.set(1, 0.75, 0.8); }
      nose(0.04, -0.05, 0.37, 1.4, 0.8); mouthW(-0.112, 0.345); break;
    }
    case 'horse': {   // unicorn: long soft muzzle with nostrils
      const mz = H(new THREE.CapsuleGeometry(0.12, 0.12, 10, 22), toon(V.muzzle || c.belly), 0, -0.12, 0.3); mz.rotation.x = Math.PI / 2 - 0.25; mz.scale.set(1.1, 1, 0.9); noOL(mz);
      for (const s of [-1, 1]) { const ns = H(new THREE.SphereGeometry(0.015, 6, 4), toon(0xb86a9a), s * 0.04, -0.055, 0.465); ns.scale.set(0.8, 1.2, 0.5); noOL(ns); }
      mouthW(-0.1, 0.467);
      break;
    }
    case 'dragon': {
      const mz = H(new THREE.SphereGeometry(0.16, 20, 14), mBody, 0, -0.11, 0.27); mz.scale.set(1.1, 0.72, 1.15); softSkin.push([mz, 0.04, 0.14]);
      for (const s of [-1, 1]) { { const ns = H(new THREE.SphereGeometry(0.02, 14, 10), mDark, s * 0.06, -0.06, 0.45); ns.scale.z = 0.6; noOL(ns); } const tt = H(new THREE.ConeGeometry(0.018, 0.045, 4), toon(0xffffff), s * 0.08, -0.19, 0.38); tt.rotation.x = Math.PI; noOL(tt); }
      break;
    }
  }
  if (c.stripes) {   // tiger: forehead, cheek stripes
    for (const i of [-1, 0, 1]) stripe([i * 0.115, 0.31, 0.06], [i * 0.075, 0.212, 0.26], 0.05, mDark);
    for (const s of [-1, 1]) for (let q = 0; q < 3; q++) stripe([s * 0.37, 0.08 - q * 0.09, -0.02], [s * (q === 1 ? 0.255 : 0.275), 0.05 - q * 0.066, 0.2], 0.05, mDark);
  }
  if (P.whiskers) for (const s of [-1, 1]) for (let k = 0; k < 2; k++) {
    const dir = new THREE.Vector3(s * 0.94, k ? -0.26 : 0.06, 0.08).normalize(), WL = 0.112;
    const w = H(new THREE.CylinderGeometry(0.0045, 0.0025, WL, 4), mDark, s * 0.165 + dir.x * WL / 2, -0.12 - k * 0.03 + dir.y * WL / 2, 0.288 + dir.z * WL / 2); w.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir); noOL(w);
  }
  if (P.pouches) for (const s of [-1, 1]) {
    const pouch = H(new THREE.SphereGeometry(0.16, 20, 14), mBody, s * 0.211, -0.105, 0.105);
    pouch.scale.set(.96, .72, .9);
    softSkin.push([pouch, 0, 0.03]);
  }
  if (P.tuft) for (let i = -1; i <= 1; i++) { const t = H(new THREE.ConeGeometry(0.03, 0.14, 6), mBody, i * 0.04, 0.36, 0.05); markTop.push(t); t.rotation.z = -i * 0.4; t.rotation.x = -0.3; }

  const dab = (x, y, z, r, mat, sx = 1, sy = 1) => { const d = H(new THREE.SphereGeometry(r, 10, 8), mat, x, y, z); d.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(x * fx, y * fy, z * fz).normalize()); d.scale.set(sx, sy, 0.35); noOL(d); return d; };
  // fuse static sibling meshes (same parent hs, same material) into one draw call
  const fuse = (parts, mat) => {
    const cp = [], cn = [], nm3 = new THREE.Matrix3(), plain = (a) => a && !a.isInterleavedBufferAttribute && !a.normalized && a.itemSize === 3 && a.array instanceof Float32Array; let len = 0;
    for (const m of parts) { m.updateMatrix(); const g0 = m.geometry, P0 = g0.attributes.position, N0 = g0.attributes.normal, IX = g0.index;
      if (plain(P0) && plain(N0) && N0.count === P0.count && !g0.attributes.tangent && (!IX || (!IX.isInterleavedBufferAttribute && !IX.normalized && IX.itemSize === 1))) { THREE.MathUtils.generateUUID();   // (the UUID of the old throw-away copy: same draws from Math.random as before)
        nm3.getNormalMatrix(m.matrix); const nv = P0.count, tp = new Float32Array(nv * 3), tn = new Float32Array(nv * 3); fitBakePN(P0.array, N0.array, nv, m.matrix.elements, nm3.elements, tp, tn);
        if (IX) { const ia = IX.array, ni = ia.length, op = new Float32Array(ni * 3), on = new Float32Array(ni * 3); for (let i = 0, k = 0; i < ni; i++, k += 3) { const s = ia[i] * 3; op[k] = tp[s]; op[k + 1] = tp[s + 1]; op[k + 2] = tp[s + 2]; on[k] = tn[s]; on[k + 1] = tn[s + 1]; on[k + 2] = tn[s + 2]; } cp.push(op); cn.push(on); len += ni * 3; }
        else { cp.push(tp); cn.push(tn); len += nv * 3; } }
      else { const ge = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix); cp.push(new Float32Array(ge.attributes.position.array)); cn.push(new Float32Array(ge.attributes.normal.array)); len += ge.attributes.position.array.length; ge.dispose(); }
      m.geometry.dispose(); hs.remove(m); }
    const pos = new Float32Array(len), nor = new Float32Array(len); for (let i = 0, at = 0; i < cp.length; i++) { pos.set(cp[i], at); nor.set(cn[i], at); at += cp[i].length; }
    const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ge.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const out = new THREE.Mesh(ge, mat); hs.add(out); return noOL(out);
  };
  const Hm = (...a) => { const m = H(...a); if (m.position.y > 0.17) markTop.push(m); return m; };   // what the markings put on the crown is remembered, so a hat can cover it
  const fuseM = (parts, mat) => { const top = parts.some((p) => markTop.includes(p)), o = fuse(parts, mat); if (top) markTop.push(o); return o; };
  if (V.marks) V.marks({ H: Hm, U, dab, fuse: fuseM, patch, stripe, band, toon, basic, noOL, cut: (m) => { cutters.push(m); return m; }, mBody, mBelly, mDark, tc, ty, tz, h, col: c });
  const frogBand = P.eye === 'frog' && ['rk_head'].includes(GI.head);   /* p189 */   // round 2: bands sit behind the frog's raised eyes
  const fittedFrogHat = P.eye === 'frog' && ['po_head', 'bc_head', 'pr_head', 'wz_head', 'cb_head', 'hu_head', 'sm_head', 'wn_head', 'rb_head', 'pk_head', 'dn_head', 'tt_head', 'dt_head', 'ch_head', 'nj_head', 'hr_head', 'kn_head', 'bx_head', 'h_focus', 'h_band', 'be_head', 'dm_head', 'dc_head', 'fa_head'].includes(GI.head), frogBandTop = fittedFrogHat && ['h_band', 'be_head', 'dm_head', 'dc_head', 'fa_head'].includes(GI.head), frogSeat = [0, 0.06, -0.01, 0.97];
  const eyeAt = [];
  const eyeRim = [], eyeIris = [], eyePupil = [], eyeGlint = [], cheek = [], eyeLo = [];
  const mIris = toon(V.iris), mPupil = toon(0x1c1416), mLid = toon(0x2a1c1a);
  for (const s of [-1, 1]) {
    if (c.patches) patch(s * 0.14, 0.012, 0.275, 0.08, 0.122, mDark, { rot: s * 0.95, lift: 1.016, seg: 28 });   // small tilted ovals laid on the skull (a sphere here poked out of the silhouette)
    // eyes
    const frog = P.eye === 'frog';
    const fxe = V.eyeX || 0.17;
    const ex = frog ? s * fxe : s * (V.eyeX2 || 0.125), ey = frog ? .25 : .02, ez = (frog ? .24 : .29) + (V.eyeZ || 0);
    if (frog) H(new THREE.SphereGeometry(.115, 14, 10), mBody, s * fxe, .23, .10);
    // house-style eye (v3): big round eye - dark rim, large coloured iris, big pupil, the shared wedge highlight plus a
    // tiny second sparkle, and a soft curved upper lid. Both eyes are fused per material after the loop.
    const er = V.eyeR || (P.eye === 'dot' ? 0.062 : 0.074), wide = 0.94, tall = P.eye === 'fierce' ? 0.98 : 1.06; eyeAt.push([ex, ey, ez, er]);
    const rim = H(new THREE.SphereGeometry(er * 1.1, 14, 10), mLid, ex, ey, ez - 0.006); rim.scale.set(wide, tall, 0.45); eyeRim.push(rim);
    const iris = H(new THREE.SphereGeometry(er, 14, 10), mIris, ex, ey - er * 0.02, ez + 0.006); iris.scale.set(wide * 0.95, tall * 0.95, 0.45); eyeIris.push(iris);
    if (V.irisLo) { const lo = H(new THREE.SphereGeometry(er, 14, 6, 0, Math.PI * 2, Math.PI * 0.56, Math.PI * 0.44), toon(V.irisLo), ex, ey - er * 0.02, ez + 0.012); lo.scale.set(wide * 0.95, tall * 0.95, 0.45); eyeLo.push(lo); }   // lighter lower half of the iris
    const pupil = H(new THREE.SphereGeometry(er * 0.62, 10, 8), mPupil, ex, ey - er * 0.06, ez + 0.024); pupil.scale.set(0.9, 1.05, 0.4); eyePupil.push(pupil);
    const glint = H(new THREE.ConeGeometry(er * 0.3, er * 0.8, 3), basic(0xffffff), ex + 0.018, ey + er * 0.38, ez + 0.04); glint.rotation.z = -0.55; glint.scale.z = 0.25; eyeGlint.push(glint);
    const spark = H(new THREE.SphereGeometry(er * 0.13, 6, 4), basic(0xffffff), ex - 0.02, ey - er * 0.36, ez + 0.04); eyeGlint.push(spark);
    const sleepy = P.eye === 'sleepy';
    if (sleepy) { const lid = H(new THREE.SphereGeometry(er * 1.14, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.3), mBody, ex, ey + er * 0.12, ez + 0.012); lid.scale.set(0.95, 1.0, 0.62); lid.rotation.x = 0.15; noOL(lid); }
    const lidArc = H(new THREE.TorusGeometry(er * 1.08, 0.0085, 4, 10, Math.PI * 0.62), mLid, ex, ey + er * (sleepy ? -0.25 : 0.02), ez + 0.012); lidArc.scale.set(wide, tall, 1);
    lidArc.rotation.z = Math.PI * 0.19 - s * V.lid; eyeRim.push(lidArc);
    // house cheek mark: two short warm dashes (not a blush oval)
    const CK = V.cheek || [0.2, -0.085, 0.275];
    for (let d = 0; d < 2; d++) { const ck = H(new THREE.CapsuleGeometry(0.0075, 0.03, 2, 5), mPupil, s * (CK[0] + d * 0.026), CK[1] - d * 0.004, CK[2] - d * 0.012); ck.rotation.z = s * 0.5; cheek.push(ck); }
    // ears / horns
    let ear = new THREE.Group();
    const E = P.bigEars || 1;
    switch (c.ear) {
      case 'cat': {
        const W = V.earW || 1, pyr = (r, hh) => new THREE.ConeGeometry(r, hh, 4).rotateY(Math.PI / 4);   // square base facing front
        add(pyr(0.12 * E * W, 0.22 * E), mEar, 0, 0, 0, ear).scale.z = 0.5;
        noOL(add(pyr(0.078 * E * W, 0.15 * E), mEarIn, 0, -0.03 * E, 0.024 * E * W, ear)).scale.z = 0.4;
        if (V.earDip) { const tp = add(pyr(0.12 * E * W * 0.42, 0.22 * E * 0.42), toon(V.earDip), 0, 0.22 * E * 0.29, 0, ear); tp.scale.set(1.12, 1, 0.66); noOL(tp); }
        ear.position.set(s * 0.19 * fx, 0.29 * fy + (E - 1) * 0.06 + (W - 1) * 0.1, -0.02); ear.rotation.z = -s * 0.32; break;
      }
      case 'bunny':
        if (V.lop) {   // lop ears: hang from the sides of the head, one flicked forward
          add(new THREE.CapsuleGeometry(0.075, 0.36, 4, 10), mEar, 0, -0.22, 0, ear).scale.z = 0.6; add(new THREE.CapsuleGeometry(0.042, 0.26, 4, 8), mEarIn, 0, -0.24, 0.036, ear).scale.z = 0.45;
          ear.position.set(s * 0.26, 0.27 * fy, -0.03); ear.rotation.set(s > 0 ? 0.55 : -0.1, 0, s * 0.42); break;
        }
        add(new THREE.CapsuleGeometry(0.085, 0.33, 4, 10), mEar, 0, 0, 0, ear).scale.z = 0.65; add(new THREE.CapsuleGeometry(0.05, 0.2, 4, 8), mEarIn, 0, -0.02, 0.04, ear).scale.z = 0.5;   // shorter, fatter ears
        if (V.earTip) { const tp = add(new THREE.SphereGeometry(0.089, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), toon(V.earTip), 0, 0.15, 0, ear); tp.scale.set(1.03, 1.3, 0.7); }   // dipped ear tips
        ear.position.set(s * (V.earTip || V.splay ? 0.15 : 0.13), 0.47 * fy, -0.04); ear.rotation.set(-0.12, 0, -s * (V.earTip || V.splay ? 0.31 : 0.13)); break;   // upright; the pair splays, both ears the same (round 8, p97: was 0.42 on the racket side and 0.2 on the other)
      case 'floppy': {
        const e = add(new THREE.SphereGeometry(0.14, 12, 10), mEar, 0, -0.08, 0, ear); e.scale.set(0.6, 1.6, 0.42);
        ear.position.set(s * 0.33 * fx, 0.08, -0.02); ear.rotation.z = s * 0.25; break;
      }
      case 'sheep': {
        const e = add(new THREE.SphereGeometry(0.08, 10, 8), mEarIn, 0, 0, 0, ear); e.scale.set(1.25, 0.55, 0.5);
        ear.position.set(s * 0.345, -0.03, 0.1); ear.rotation.z = -s * 1.0; break;
      }
      case 'koala':
        add(new THREE.SphereGeometry(0.2, 14, 10), mEar, 0, 0, 0, ear).scale.z = 0.5;
        { const fl = add(new THREE.SphereGeometry(0.105, 16, 10), toon(0xf4f6fa), 0, -0.01, 0.075, ear); fl.scale.z = 0.45; noOL(fl); for (let q = 0; q < 5; q++) { const a = -0.6 + q * 0.8; add(new THREE.SphereGeometry(0.06, 8, 6), mEar, s * Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0, ear).scale.z = 0.6; } }   // one soft fluff patch, scalloped fluffy rim
        ear.position.set(s * 0.36 * fx, 0.2, -0.02); break;
      case 'unicorn':
        if (s > 0) {
          const hn = H(new THREE.ConeGeometry(0.085, 0.42, 12), toon(0xffd23f), 0, 0.42, 0.27); hn.rotation.x = 0.45;   // thick horn rising from the forehead, in front of the mane
          for (const [rt, rb, hh, y] of [[0.014, 0.105, 0.365, 0.0525], [0.105, 0.087, 0.085, -0.1725]]) { const ho = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, hh, 12, 1, true), OUTLINE); ho.position.y = y; ho.userData.noOutline = true; ho.userData.isOutline = true; ho.userData.ownGeo = true; hn.add(ho); } noOL(hn); cutters.push(hn); hornParts.push(hn);   // constant-width outline (the stock hull vanished on the cone)
          for (const f of [0.42, 0.6, 0.78]) { const r = H(new THREE.TorusGeometry(0.085 * (1 - f) + 0.003, 0.009, 4, 12), toon(0xffb84d), 0, 0.231 + 0.378 * f, 0.179 + 0.183 * f); r.rotation.x = Math.PI / 2 + 0.45; noOL(r); hornParts.push(r); }
          const tied = ['b_pack','b_bag','nj_back','pr_back','as_back','wn_back','dv_back','dt_back','rb_back','th_back','hu_back'].includes(GI.back);
          [0xff9fd6, 0x9fd8ff, 0xc5a3ff, 0xffe18a, 0x9ef0b8, 0xff9fd6].forEach((col, i) => {
            const tuck = tied ? Math.max(0, i - 1) : 0;
            const lk = H(new THREE.SphereGeometry(0.085, 10, 8), toon(col),
              (i % 2 ? 0.035 : -0.035) + tuck * .024, 0.2 - i * .085 + tuck * .052, -.3 - i * .012 + tuck * .007);
            lk.scale.set(1.15, 1.35, .8); maneAll.push(lk); if (i < 3) maneTop.push(lk);
          });
        }
        add(new THREE.SphereGeometry(0.075, 12, 10), mEar, 0, 0, 0, ear).scale.set(0.72, 1.6, 0.45); noOL(add(new THREE.SphereGeometry(0.05, 10, 8), mEarIn, 0, -0.005, 0.02, ear)).scale.set(0.6, 1.55, 0.4); ear.position.set(s * 0.23 * fx, 0.33 * fy, -0.03); ear.rotation.z = -s * 0.45;
        break;
      case 'dragon': {
        const hn = add(new THREE.ConeGeometry(0.055, 0.26, 12), toon(V.horn || 0xffd23f), 0, 0.1, 0, ear); hn.rotation.x = -0.5; noOL(add(new THREE.CylinderGeometry(0.0335, 0.057, 0.11, 12), toon(shadeHex(V.horn || 0xffd23f, -0.22)), 0, -0.075, 0, hn));
        ear.position.set(s * 0.15 * fx, 0.3 * fy, -0.08); ear.rotation.z = -s * 0.35;
        const fin = add(new THREE.ConeGeometry(0.06, 0.21, 3), toon(V.fin || 0x5cb874), 0, 0, 0, hs); cutters.push(fin); fin.position.set(s * 0.365 * fx, 0.04, 0.03); fin.rotation.z = -s * 1.4; fin.scale.z = 0.3;
        break;
      }
      case 'round': {
        const r = V.smallEars || (c.id === 'bear' || c.id === 'panda' ? 0.11 : c.id === 'hamster' ? 0.075 : c.id === 'otter' ? 0.065 : 0.1);
        add(new THREE.SphereGeometry(r, 18, 12), mEar, 0, 0, 0, ear).scale.z = 0.6; noOL(add(new THREE.SphereGeometry(r * 0.58, 14, 10), mEarIn, 0, 0, 0.04, ear)).scale.z = 0.5;
        if (c.id === 'otter') ear.position.set(s * 0.3 * fx, 0.13, -0.02); else ear.position.set(s * 0.24 * fx, 0.26 * fy, 0.03);
        break;
      }
      default: ear = null;
    }
    if (ear) {
      hs.add(ear); earAll.push(ear); if (c.ear !== 'floppy') ear.traverse((o) => { if (o.isMesh && !o.userData.noOutline) cutters.push(o); });
      // soft ears wobble more (long bunny ears, floppy dog ears, big koala ears); horns stay rigid
      const soft = { bunny: 1, floppy: 1.2, koala: 0.5, cat: 0.35, round: 0.3, sheep: 0.6, unicorn: 0.3 }[c.ear] || 0;
      if (soft) earJoints.push({ g: ear, rx: ear.rotation.x, rz: ear.rotation.z, s, soft });
    }
  }
  // sweatband in team colour
  if (cutters.length) softShell(skull, new THREE.SphereGeometry(0.34, 64, 40), cutters.map(sdfOf).filter(Boolean), 0.02, 0.08);
  if (softSkin.length) { const sk = [sdfOf(skull)]; for (const [m, r0, r1] of softSkin) softShell(m, m.geometry.clone(), sk, r0, r1); }
  const eyeMeshes = [fuse(eyeRim, mLid), fuse(eyeIris, mIris), fuse(eyePupil, mPupil), fuse(eyeGlint, basic(0xffffff))]; for (const e of eyeMeshes) e.userData.fit = 'eye';   // round 2: known to the fit pass fuse(cheek, toon(0xff9a7a)); if (eyeLo.length) fuse(eyeLo, toon(V.irisLo));
  // ---- gear: shirt patterns, neck and back items (all hang on the chest, so they follow the upper body)
  const surfZ = (y) => 0.27 * tz * Math.sqrt(Math.max(0.02, 1 - Math.pow((y - tc) / (0.27 * ty), 2)));   // torso front at height y
  const hoop = (y, tube, mat) => { const r = U(new THREE.TorusGeometry(0.27 * Math.sqrt(Math.max(0.02, 1 - Math.pow((y - tc) / (0.27 * ty), 2))) + 0.003, tube, 6, 28), mat, 0, y, 0); r.rotation.x = Math.PI / 2; r.scale.set(tx, tz, 1); return noOL(r); };
  if (GI.shirt === 't_cool') { hoop(tc + 0.075, 0.011, mTrim); hoop(tc + 0.0, 0.011, mTrim); hoop(tc - 0.07, 0.011, mTrim); }
  else if (GI.shirt === 't_comp') {   // dark compression top: neon seams down both sides and a neon collar
    const neon = toon(0x7dff9a);
    for (const sd of [-1, 1]) { const sm = U(new THREE.TorusGeometry(0.272, 0.011, 6, 26, Math.PI * 0.86), neon, 0, tc, 0); sm.rotation.set(0, sd * 0.62, -Math.PI * 0.43); sm.scale.set(tz * 1.02, ty * 1.01, 1); noOL(sm); }
    hoop(tc + 0.2, 0.012, neon);
  } else if (GI.shirt === 't_pro') {   // champion jersey: dark chest band, white piping, star on the chest
    const navy = toon(0x2a1f5a); hoop(tc + 0.045, 0.034, navy); hoop(tc + 0.085, 0.008, mTrim); hoop(tc + 0.005, 0.008, mTrim);
    const sy = tc + 0.15, star = U(new THREE.CircleGeometry(0.036, 5), basic(0xffffff), -0.085 * h, sy, surfZ(sy) * 0.93 + 0.012); star.rotation.set(-0.35, -0.3 * h, Math.PI / 10); noOL(star);
  }
  // glasses: in head space, in front of the eyes (they follow the head)
  const faceG = new THREE.Group(); faceG.name = 'faceGear'; hs.add(faceG);
  if (GI.face && eyeAt.length === 2) {
    const kind = ({ st_face: 'e_pro', id_face: 'e_shade', th_face: 'e_sport' })[GI.face] || GI.face, ownCol = kind !== GI.face, exA = Math.abs(eyeAt[0][0]) * fx, gy = eyeAt[0][1] * fy, gz = eyeAt[0][2] * fz + (kind === 'e_sport' ? 0.068 : kind === 'e_shade' ? 0.062 : 0.058) ;   // fit 2026-11-22: lens in front of pupil and glint (was .05 / .042 / .036)   // close to the face: seen from the side the lenses must not hang in the air
    const sx = kind === 'e_sport' ? 1.12 : kind === 'e_shade' ? 1.18 : 1.04, sy = kind === 'e_sport' ? 1.05 : kind === 'e_shade' ? 0.86 : 1.08, tube = Math.min(P.eye === 'frog' ? 0.008 : 1, kind === 'e_shade' ? 0.016 : kind === 'e_sport' ? 0.02 : 0.009);   /* p190 */
    const R = Math.min(eyeAt[0][3] * 1.2, (exA - 0.012) / (sx * 0.955));
    const FG = (geo, mat, x, y, z, par) => noOL(add(geo, mat, x, y, z, par || faceG));
    const rod = (a, b, r, mat) => { const d = new THREE.Vector3().subVectors(b, a), len = d.length(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); const hl = FG(new THREE.CylinderGeometry(r + 0.007, r + 0.007, len + 0.01, 6), OUTLINE, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); hl.quaternion.copy(q); hl.userData.isOutline = true;
      const m = FG(new THREE.CylinderGeometry(r, r, len, 6), mat, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); m.quaternion.copy(q); return m; };
    const frameM = toon(ownCol || kind === 'e_sport' ? GL.face : kind === 'e_shade' ? 0x1d1f27 : 0xf2c230);
    const lensM = GI.face === 'st_face' ? basic(0xeaf6ff, { transparent: true, opacity: 0.28, depthWrite: false }) : kind === 'e_sport' ? basic(0xbfeaff, { transparent: true, opacity: 0.36, depthWrite: false }) : kind === 'e_shade' ? basic(0x2a3142, { transparent: true, opacity: 0.45, depthWrite: false }) : basic(0xff9d3c, { transparent: true, opacity: 0.45, depthWrite: false });   /* p140: see-through lenses */
    const shine = basic(0xffffff, { transparent: true, opacity: 0.7, depthWrite: false });
    const AXx = 0.34 * P.sq[0], AXz = 0.34 * P.sq[2], sideX = AXx * 1.04 * Math.sqrt(Math.max(0.2, 1 - Math.pow(gy / (0.34 * P.sq[1]), 2)));   // head half-width at eye height
    for (const s of [-1, 1]) {
      const lg = new THREE.Group(); lg.position.set(s * exA, gy - (kind === 'e_pro' ? R * 0.12 : 0), gz); lg.rotation.y = s * 0.36; faceG.add(lg);
      if (kind === 'e_sport' && GI.face !== 'th_face') { const dp = 0.068;   /* p180 */   /* p188 */   // the goggle cup runs back to the face (sunglasses: a frame and a lens, no cup)
        const hl = FG(new THREE.CylinderGeometry(R + tube + 0.007, R + tube + 0.012, dp, 24, 1, true), OUTLINE, 0, 0, -dp / 2, lg); hl.rotation.x = Math.PI / 2; hl.scale.set(sx, 1, sy); hl.userData.isOutline = true;
        const cup = FG(new THREE.CylinderGeometry(R + tube * 0.6, R + tube + 0.004, dp, 24, 1, true), kind === 'e_sport' ? toon(shadeHex(GL.face, -0.18), { side: THREE.DoubleSide }) : toon(0x1d1f27, { side: THREE.DoubleSide }), 0, 0, -dp / 2, lg); cup.rotation.x = Math.PI / 2; cup.scale.set(sx, 1, sy); }
      { const hl = FG(new THREE.TorusGeometry(R, tube + 0.008, 6, 24), OUTLINE, 0, 0, 0, lg); hl.scale.set(sx, sy, 1); hl.userData.isOutline = true; }
      FG(new THREE.TorusGeometry(R, tube, 6, 24), frameM, 0, 0, 0.001, lg).scale.set(sx, sy, 1);
      if (GI.face === 'th_face') { /* a mask: eye holes, no lenses */ } else {
      const ln = FG(new THREE.CircleGeometry(R, 24), lensM, 0, 0, 0.002, lg); ln.scale.set(sx, sy, 1); ln.renderOrder = 2;
      const sh = FG(new THREE.PlaneGeometry(R * 0.62, R * 0.13), shine, -R * 0.22, R * 0.34, 0.007, lg); sh.rotation.z = 0.62; sh.renderOrder = 3; }
      if (kind !== 'e_sport' && P.eye !== 'frog') { const tr = kind === 'e_shade' ? 0.012 : 0.007, zm = gz * 0.6, a = new THREE.Vector3(s * (exA + R * sx * 0.93), gy + R * 0.25, gz - 0.035), m = new THREE.Vector3(s * (sideX * Math.sqrt(Math.max(0.1, 1 - Math.pow(zm / AXz, 2))) + 0.012), gy + 0.035, zm), b = new THREE.Vector3(s * (sideX + 0.006), gy + 0.03, -0.02); rod(a, m, tr, frameM); rod(m, b, tr, frameM); }
      if (kind !== 'e_sport' && P.eye === 'frog') {
        // Start on the rim itself, then follow the slope below the raised eye.
        const hinge = lg.localToWorld(new THREE.Vector3(s * R * sx, 0, 0.001));
        faceG.worldToLocal(hinge);
        const bend = new THREE.Vector3(s * AXx * 0.94, 0.09, AXz * 0.34);
        const tip = new THREE.Vector3(s * AXx * 0.99, 0.055, -AXz * 0.15);
        const radius = kind === 'e_shade' ? 0.012 : 0.007;
        rod(hinge, bend, radius, frameM); rod(bend, tip, radius, frameM);
      }
    }
    const bx = Math.max(0.004, exA - R * sx * 0.9);
    rod(new THREE.Vector3(-bx, gy + R * sy * 0.2, gz + 0.022), new THREE.Vector3(bx, gy + R * sy * 0.2, gz + 0.022), kind === 'e_pro' ? 0.007 : tube * 0.8, frameM);
    if (kind === 'e_pro') rod(new THREE.Vector3(-bx - 0.02, gy + R * sy * 0.62, gz + 0.012), new THREE.Vector3(bx + 0.02, gy + R * sy * 0.62, gz + 0.012), 0.006, frameM);
    if (kind === 'e_sport') {   // elastic strap round the back of the head
      const fgS = P.eye === 'frog', syS = fgS ? 0.075 : gy, sideS = fgS ? AXx * 1.04 * Math.sqrt(Math.max(0.2, 1 - Math.pow(syS / (0.34 * P.sq[1]), 2))) : sideX;   // frog: the elastic goes round the head below the eye bumps, where it can be seen
      const st = new THREE.Group(); st.position.y = syS; st.scale.set(sideS / 1.04, 0.34, AXz * sideS / (AXx * 1.04)); faceG.add(st);
      if (fgS) for (const s of [-1, 1]) rod(new THREE.Vector3(s * (exA + R * sx * 0.9), gy - R * 0.5, gz - 0.04), new THREE.Vector3(s * sideS * 0.86, syS + 0.01, AXz * 0.5), 0.016, toon(shadeHex(GL.face, -0.25)));
      const ph0 = fgS ? 0 : Math.asin(THREE.MathUtils.clamp((exA + R * sx * 1.25) * 1.04 / (1.03 * sideS), 0.45, 0.985));   // round 5: the strap ends at the outer edge of the cups, not on the eyes
      const hl = FG(new THREE.TorusGeometry(1.03, 0.1, 6, 40, Math.PI * 2 - 2 * ph0), OUTLINE, 0, 0, 0, st); hl.rotation.set(Math.PI / 2, 0, Math.PI / 2 + ph0); hl.userData.isOutline = true;
      const r = FG(new THREE.TorusGeometry(1.03, 0.075, 6, 40, Math.PI * 2 - 2 * ph0), toon(shadeHex(GL.face, -0.25)), 0, 0, 0, st); r.rotation.set(Math.PI / 2, 0, Math.PI / 2 + ph0);   // a wide band standing proud of the head, running into both goggle cups
    }
  }
  if (GI.face && ['bx_head', 'h_focus', 'dv_head', 'rb_head'].includes(GI.head) && P.eye !== 'frog') { faceG.position.set(0, 0.2, -0.045); faceG.rotation.x = -0.5; }   // round 2: goggles pushed up on the forehead of eye-covering head gear
  const neckG = new THREE.Group(); neckG.name = 'neckGear'; up.add(neckG); const neckLate = [], chestB = [];   /* p110: late neck builders; heights of shirt trims on the chest */
  const backG = new THREE.Group(); backG.name = 'backGear'; up.add(backG);
  const NK = (geo, mat, x, y, z, ol) => { const m = add(geo, mat, x, y, z, neckG); if (!ol) noOL(m); return m; }, BK = (geo, mat, x, y, z, ol) => { const m = add(geo, mat, x, y, z, backG); if (!ol) noOL(m); return m; };
  const cy = tc + 0.27 * ty - 0.07;                 // collar height
  const chestZ = (x, y) => 0.27 * tz * Math.sqrt(Math.max(0.03, 1 - Math.pow((y - tc) / (0.27 * ty), 2) - Math.pow(x / (0.27 * tx), 2)));
  // a necklace lies on the chest in a U from the shoulders down to mid-chest, so it shows below the chin
  const lace = (u, lift, D = 0.14, W = 0.17) => { const x = u * W * tx, y = cy - 0.045 - D * (1 - u * u); return new THREE.Vector3(x, y, chestZ(x, y) + lift); };
  const laceTube = (r, mat, D, W, ol) => { const pts = []; for (let k = -8; k <= 8; k++) pts.push(lace(k / 8, r * 0.8, D, W)); const cv = new THREE.CatmullRomCurve3(pts), hl = NK(new THREE.TubeGeometry(cv, 36, r + 0.008, 7), OUTLINE, 0, 0, 0); hl.userData.isOutline = true; return NK(new THREE.TubeGeometry(cv, 36, r, 7), mat, 0, 0, 0); };
  // a flat strip lying on the chest from (x0,y0) to (x1,y1): w wide, standing t proud of the shirt
  const strip = (x0, y0, x1, y1, w, t, mat, back) => { if (!back) strip(x0 - (x1 - x0) * 0.03, y0 - (y1 - y0) * 0.03, x1 + (x1 - x0) * 0.03, y1 + (y1 - y0) * 0.03, w + 0.022, t - 0.005, basic(0x2a1d18, { side: THREE.DoubleSide }), true); const N = 6, pos = [], idx = [];
    for (let k = 0; k <= N; k++) { const x = x0 + (x1 - x0) * k / N, y = y0 + (y1 - y0) * k / N, dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy), px = -dy / L * w / 2, py = dx / L * w / 2;
      for (const sd of [-1, 1]) { const xx = x + px * sd, yy = y + py * sd; pos.push(xx, yy, chestZ(xx, yy) + t); } }
    for (let k = 0; k < N; k++) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ge.setIndex(idx); ge.computeVertexNormals();
    if (!back) chestB.push({ pts: [new THREE.Vector3(x0, y0, chestZ(x0, y0)), new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, chestZ((x0 + x1) / 2, (y0 + y1) / 2)), new THREE.Vector3(x1, y1, chestZ(x1, y1))], r: w / 2 + 0.004, top: t + 0.0005 });   /* p110 */
    return NK(ge, mat, 0, 0, 0); };
  const DS = { side: THREE.DoubleSide };
  // round 9a (p110): neck items are built LATE (first thing in the fit pass, when every shirt trim exists) from two kinds of
  // pieces that follow this character's torso: rib() = a flat ribbon whose centre line and both edges are projected on the torso
  // and that climbs over shirt trims; pend() = a small group seated on the surface normal (local z = normal, flattened in z).
  // What would lie inside the head is not built. Pendants sit just under the chin line (serve racket passes in front of the chest).
  if (GI.neck) neckLate.push((invSk) => {
    const V3 = THREE.Vector3, ea = 0.27 * tx, eb = 0.27 * ty, ec = 0.27 * tz, Zax = new V3(0, 0, 1), q = new V3();
    const proj = (p) => { q.set(p.x / ea, (p.y - tc) / eb, p.z / ec).normalize(); return new V3(q.x * ea, tc + q.y * eb, q.z * ec); };
    const nrm = (p) => new V3(p.x / (ea * ea), (p.y - tc) / (eb * eb), p.z / (ec * ec)).normalize();
    const F = (x, y) => new V3(x, y, chestZ(x, y));
    const upSk = new THREE.Matrix4().multiplyMatrices(invSk, up.matrixWorld), skS = new V3().setFromMatrixScale(skull.matrixWorld), skMin = Math.min(skS.x, skS.y, skS.z), skD = (p) => (0.34 - q.copy(p).applyMatrix4(upSk).length()) * skMin;
    const tori = up.children.filter((o) => o.isMesh && !o.userData.isOutline && o !== torso && o.geometry.type === 'TorusGeometry').map((o) => { o.updateMatrix(); const gp = o.geometry.parameters; return [new THREE.Matrix4().copy(o.matrix).invert(), gp.radius, gp.tube]; });
    const bump = (p, n) => { let lf = 0;
      for (const [iv, R, t] of tori) { q.copy(p).applyMatrix4(iv); if (Math.hypot(Math.hypot(q.x, q.y) - R, q.z) > t + 0.03) continue; const t2 = (t + 0.0005) ** 2;
        for (let s = 0.05; s > lf; s -= 0.0015) { q.copy(p).addScaledVector(n, s).applyMatrix4(iv); if ((Math.hypot(q.x, q.y) - R) ** 2 + q.z * q.z < t2) { lf = s + 0.0015; break; } } }
      for (const b of chestB) { if (b.top <= lf) continue; if (b.c) { if (p.distanceTo(b.c) < b.R) lf = b.top; } else for (let i = 0; i + 1 < b.pts.length; i++) { const a = b.pts[i], d = q.subVectors(b.pts[i + 1], a), L2 = d.lengthSq() || 1e-9, u = THREE.MathUtils.clamp(((p.x - a.x) * d.x + (p.y - a.y) * d.y + (p.z - a.z) * d.z) / L2, 0, 1); if (Math.hypot(a.x + d.x * u - p.x, a.y + d.y * u - p.y, a.z + d.z * u - p.z) < b.r) { lf = b.top; break; } } }
      return lf; };
    const EDGE = basic(0x2a1d18, { side: THREE.DoubleSide });
    // a flat ribbon through the control points (projected on the torso): w wide, t thick, lying `base` above the shirt
    const rib = (ctl, w, t, mat, base = 0, edge = true) => {
      if (edge) { const outline = rib(ctl, w + 0.01, Math.max(0.001, t - 0.002), EDGE, base, false); if (outline) outline.userData.isOutline = true; }
      const cv = new THREE.CatmullRomCurve3(ctl, false, 'centripetal'), M = Math.max(6, Math.ceil(cv.getLength() / 0.008)), st = [], pp = [], nv = [], tmp = new V3();
      for (let i = 0; i <= M; i++) st.push({ p: proj(cv.getPoint(i / M)) });
      for (let i = 0; i <= M; i++) { const s = st[i], tg = new V3().subVectors(st[Math.min(M, i + 1)].p, st[Math.max(0, i - 1)].p).normalize(), n = nrm(s.p), sv = new V3().crossVectors(n, tg).normalize();
        s.n = n; s.sv = sv; s.c = [-1, 0, 1].map((k) => proj(tmp.copy(s.p).addScaledVector(sv, k * w / 2))); s.l = s.c.map((c0) => bump(c0, n)); s.vis = skD(s.p) < 0.004; }
      for (let j = 0; j < 3; j++) { const l0 = st.map((s) => s.l[j]); st.forEach((s, i) => { s.l[j] = Math.max(l0[i], (l0[i - 1] || 0) * 0.85, (l0[i + 1] || 0) * 0.85, (l0[i - 2] || 0) * 0.45, (l0[i + 2] || 0) * 0.45); }); }
      for (const s of st) { s.l[1] = Math.max(s.l[1], (s.l[0] + s.l[2]) / 2); if (w >= 0.06) s.l[0] = s.l[1] = s.l[2] = Math.max(s.l[0], s.l[1], s.l[2]);   /* p119: a wide ribbon stays flat across its width */
        s.i = s.c.map((c0, j) => new V3().copy(c0).addScaledVector(s.n, base + s.l[j] + 0.0005)); s.o = s.i.map((c0) => new V3().copy(c0).addScaledVector(s.n, t)); }
      const tri = (a, b, c2, n, sg) => { pp.push(a.x, a.y, a.z, b.x, b.y, b.z, c2.x, c2.y, c2.z); for (let k = 0; k < 3; k++) nv.push(n.x * sg, n.y * sg, n.z * sg); };
      for (let i = 0; i < M; i++) { const a = st[i], b = st[i + 1]; if (!a.vis || !b.vis) continue;
        for (let j = 0; j < 2; j++) { tri(a.o[j], a.o[j + 1], b.o[j + 1], a.n, 1); tri(a.o[j], b.o[j + 1], b.o[j], a.n, 1); }
        tri(a.o[2], a.i[2], b.i[2], a.sv, 1); tri(a.o[2], b.i[2], b.o[2], a.sv, 1); tri(a.o[0], b.i[0], a.i[0], a.sv, -1); tri(a.o[0], b.o[0], b.i[0], a.sv, -1);
        if (i === 0 || !st[i - 1].vis) { const tg = tmp.crossVectors(a.sv, a.n).clone(); for (let j = 0; j < 2; j++) { tri(a.o[j], a.i[j], a.i[j + 1], tg, 1); tri(a.o[j], a.i[j + 1], a.o[j + 1], tg, 1); } }
        if (i === M - 1 || !st[i + 2].vis) { const tg = tmp.crossVectors(b.n, b.sv).clone(); for (let j = 0; j < 2; j++) { tri(b.o[j], b.i[j + 1], b.i[j], tg, 1); tri(b.o[j], b.o[j + 1], b.i[j + 1], tg, 1); } } }
      if (!pp.length) return null;
      const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); ge.setAttribute('normal', new THREE.Float32BufferAttribute(nv, 3));
      const m = new THREE.Mesh(ge, mat); m.userData.noOutline = true; m.userData.fitNeckRib = [w, t]; neckG.add(m); return m; };
    // a group seated on the chest at (x, y): local z = surface normal, origin h above the shirt (above any trim within R), flattened
    const pend = (x, y, h, R = 0.03, flat = 1) => { const p = proj(F(x, y)), n = nrm(p); let l = bump(p, n); for (const [dx, dy] of [[-R, 0], [R, 0], [0, R], [0, -R]]) l = Math.max(l, bump(proj(F(x + dx, y + dy)), n));
      const g = new THREE.Group(); g.position.copy(p).addScaledVector(n, l + h); g.quaternion.setFromUnitVectors(Zax, n); g.scale.z = flat; neckG.add(g); return g; };
    const PN = (g, geo, mat, x, y, z, ol) => { const m = add(geo, mat, x, y, z, g); if (!ol) noOL(m); return m; };
    // The wearable sits at the front of the shirt. Check the skull there
    // instead of lowering every clasp below the lowest point of the skull.
    let yU = cy;
    while (yU > tc && skD(F(0, yU)) > -0.007) yU -= 0.002;
    const yS = cy - 0.012, xS = 0.15 * tx, yP = Math.min(cy - 0.07, yU - 0.009);
    const yH = tc - 0.149 * ty, yF = (f, m) => Math.min(cy - f * (cy - yH), yU - m);   /* p112 */
    const lace = (yBot, W = xS) => { const pts = []; for (let k = -6; k <= 6; k++) { const u = k / 6; pts.push(F(u * W, yS - (yS - yBot) * (1 - u * u))); } return pts; };
    const DS2 = { side: THREE.DoubleSide }, gold = toon(0xf2c230), goldR = toon(0xf2c230, DS2);   /* p119: goldR for ribbons */
    { const bx = 0.11 * tx, by = 0.1 + (V.badgeY || 0), bc = new V3(bx, tc + by, chestZ(bx, tc + by)); let top = 0.011;   /* p114: kit badge; p119: rim height for the towel */
      if (GI.neck === 'n_towel') { const bn = nrm(bc), bu = new V3(0, 1, 0).cross(bn).normalize(), bw = new V3().crossVectors(bn, bu), p = new V3();
        for (const [r, l] of [[0.05, 0.008], [0.032, 0.011]]) for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; p.copy(bc).addScaledVector(bn, l).addScaledVector(bu, r * Math.cos(a)).addScaledVector(bw, r * Math.sin(a));
          const X = p.x / ea, Y = (p.y - tc) / eb, Z = p.z / ec, L = Math.hypot(X, Y, Z); top = Math.max(top, (L - 1) / (Math.hypot(X / ea, Y / eb, Z / ec) / L)); } }
      chestB.push({ c: bc, R: 0.05 + 0.006, top: top + 0.0012 }); }
    if (GI.neck === 'n_towel') {      // towel round the neck, both ends lying flat on the upper chest with a blue stripe
      const yE = yF(0.70, 0.07), xT = Math.min(0.1 * tx, 0.115), tw = toon(0xffffff, DS2), ctl = [];
      for (const sd of [-1, 1]) { const part = [F(sd * xT, yE), F(sd * xT * 1.03, (yE + cy - 0.03) / 2), F(sd * xT * 1.2, cy - 0.03), new V3(sd * xT * 1.3, cy + 0.05, 0.02), new V3(sd * xT * 1.1, cy + 0.03, -0.1)]; if (sd > 0) part.reverse(); ctl.push(...part); if (sd < 0) ctl.push(new V3(0, cy - 0.01, -0.2)); }
      rib(ctl, 0.075, 0.007, tw);
      for (const sd of [-1, 1]) rib([F(sd * xT, yE + 0.031), F(sd * xT, yE + 0.022), F(sd * xT, yE + 0.013)], 0.075, 0.0012, toon(0x4fb8e8, DS2), 0.0072, false);
    } else if (GI.neck === 'n_chain') {   // gold chain with a flat-cut gem
      const yC = yF(0.42, 0.06); rib(lace(yC + 0.036), 0.016, 0.005, goldR);   /* p115 */
      const g = pend(0, yC, 0.007, 0.036); PN(g, new THREE.OctahedronGeometry(0.044), toon(GL.neck), 0, 0, 0, true).scale.set(0.8, 1.15, 0.16); PN(g, new THREE.SphereGeometry(0.011, 8, 6), gold, 0, 0.045, 0).scale.z = 0.5;
    } else if (GI.neck === 'n_medal') {   // red and blue ribbon in a V, flat gold medal with a star
      const yM = yF(0.45, 0.072); rib([F(-0.12 * tx, yS), F(-0.066 * tx, (yS + yM + 0.035) / 2), F(-0.008, yM + 0.03)], 0.036, 0.004, toon(0x3f6fd9, DS2)); rib([F(0.12 * tx, yS), F(0.066 * tx, (yS + yM + 0.035) / 2), F(0.008, yM + 0.03)], 0.036, 0.004, toon(0xd9483b, DS2), 0.0005);
      const g = pend(0, yM, 0.008, 0.054); PN(g, new THREE.CylinderGeometry(0.054, 0.054, 0.007, 24), gold, 0, 0, 0, true).rotation.x = Math.PI / 2;
      PN(g, new THREE.RingGeometry(0.037, 0.044, 24), basic(0xffe9a8), 0, 0, 0.0038); PN(g, new THREE.CircleGeometry(0.031, 5), basic(0xfff3c4), 0, 0, 0.004).rotation.z = Math.PI / 10;
    } else if (GI.neck === 'n_bell') {    // red collar with a flat round gold bell
      const yB = yF(0, 0.058); rib(lace(yB + 0.044), 0.046, 0.002, toon(0xffffff, DS2)); rib(lace(yB + 0.044), 0.03, 0.006, toon(GL.neck, DS2), 0.002, false);   /* p124 */
      const g = pend(0, yB, 0.0178, 0.05, 0.36), dk = toon(0x5a3d12); PN(g, new THREE.SphereGeometry(0.05, 16, 12), gold, 0, 0, 0, true);
      PN(g, new THREE.BoxGeometry(0.011, 0.042, 0.012), dk, 0, -0.025, 0.04); PN(g, new THREE.SphereGeometry(0.01, 8, 6), dk, 0, -0.006, 0.041); PN(g, new THREE.TorusGeometry(0.0495, 0.0042, 5, 22), toon(0xffe9a8), 0, 0, 0).rotation.x = Math.PI / 2;
    } else if (GI.neck === 'dc_neck') {   // stethoscope: tube round the neck, chest piece on one end, the two ear tubes on the other (p117)
      const yD = yF(0.45, 0.05), tube = toon(GL.neck, DS2), steel = toon(0xc9d2e0), xe = 0.055;   /* p117 */
      rib([F(-xS, yS), F(-xS * 0.8, (yS + yD) / 2 + 0.02), F(-xe, yD + 0.03)], 0.016, 0.006, tube);
      const g = pend(-xe, yD, 0.0055, 0.04); PN(g, new THREE.CylinderGeometry(0.04, 0.04, 0.008, 18), steel, 0, 0, 0, true).rotation.x = Math.PI / 2; PN(g, new THREE.CircleGeometry(0.024, 14), basic(0x8a93a6), 0, 0, 0.0043);
      const yY = yD + 0.05; rib([F(xS, yS), F(xS * 0.8, (yS + yY) / 2 + 0.01), F(xe, yY)], 0.016, 0.006, tube, 0.0004);
      for (const sd of [-1, 1]) { const tx2 = xe + sd * 0.03, ty2 = yY - 0.058; rib([F(xe, yY), F(xe + sd * 0.017, yY - 0.028), F(tx2, ty2)], 0.013, 0.004, toon(0xc9d2e0, DS2), 0.0008); PN(pend(tx2, ty2 - 0.005, 0.007, 0.016, 0.5), new THREE.SphereGeometry(0.015, 10, 8), toon(0x2a2a33), 0, 0, 0); }
    } else if (GI.neck === 'tt_neck') {   // red envelope on a gold cord
      const yT = yF(0.45, 0.08); rib(lace(yT + 0.05), 0.013, 0.004, goldR);   /* p118 */
      const g = pend(0, yT - 0.004, 0.004, 0.06); PN(g, new THREE.BoxGeometry(0.08, 0.11, 0.006), toon(GL.neck), 0, 0, 0, true); PN(g, new THREE.BoxGeometry(0.08, 0.026, 0.007), gold, 0, 0.042, 0.0005);
      for (const sd of [-1, 1]) { PN(g, new THREE.BoxGeometry(0.005, 0.084, 0.0065), gold, sd * 0.0375, -0.013, 0.0003); } PN(g, new THREE.BoxGeometry(0.08, 0.005, 0.0065), gold, 0, -0.0525, 0.0003);
      PN(g, new THREE.CircleGeometry(0.023, 16), basic(0xf2c230), 0, -0.008, 0.0035); PN(g, new THREE.CircleGeometry(0.012, 16), basic(0xd9483b), 0, -0.008, 0.0037);
    } else if (GI.neck === 'st_neck') {   // red scarf tied in front, two short ends
      const rd = toon(GL.neck, DS2), yK = yF(0, 0.03);
      const wh = toon(0xffffff, DS2);   /* p124: white piping under the red */
      for (const sd of [-1, 1]) { const ct = [F(sd * 0.17 * tx, yS), F(sd * 0.09 * tx, (yS + yK) / 2 + 0.004), F(0, yK)]; rib(ct, 0.09, 0.002, wh, sd > 0 ? 0.0003 : 0); rib(ct, 0.07, 0.006, rd, 0.0026 + (sd > 0 ? 0.0006 : 0), false); }
      for (const sd of [-1, 1]) { const ct = [F(0, yK), F(sd * 0.024, yK - 0.04), F(sd * 0.046, yK - 0.085)]; rib(ct, 0.066, 0.002, wh, 0.0006 + sd * 0.0002); rib(ct, 0.048, 0.006, rd, 0.0034 + sd * 0.0003, false); }
      PN(pend(0, yK, 0.0075, 0.028, 0.3), new THREE.SphereGeometry(0.028, 10, 8), toon(shadeHex(GL.neck, -0.2)), 0, 0, 0, true);
    } else if (GI.neck === 'ic_neck') {   // snowflake on a silver chain
      const yI = yF(0.42, 0.066); rib(lace(yI + 0.035), 0.011, 0.004, toon(0xdfe5ee, DS2));
      const g = pend(0, yI, 0.0045, 0.05); for (let k = 0; k < 3; k++) PN(g, new THREE.BoxGeometry(0.014, 0.1, 0.005), toon(0xffffff), 0, 0, 0).rotation.z = k * Math.PI / 3;
      PN(g, new THREE.OctahedronGeometry(0.024), toon(GL.neck), 0, 0, 0.002, true).scale.z = 0.25;
    } else if (GI.neck === 'n_bow' || GI.neck === 'id_neck') {     // bow tie under the chin on a white collar
      const yW = yF(0, 0.042); rib(lace(yW + 0.012), 0.018, 0.005, toon(0xffffff, DS2));
      const dk = toon(shadeHex(GL.neck, -0.28));
      for (const sd of [-1, 1]) { const g = pend(sd * 0.052, yW, 0.0075, 0.04); const lb = PN(g, new THREE.ConeGeometry(0.042, 0.085, 4), toon(GL.neck), 0, 0, 0, true); lb.rotation.z = sd * Math.PI / 2; lb.scale.z = 0.17; PN(g, new THREE.BoxGeometry(0.007, 0.045, 0.004), dk, -sd * 0.006, 0, 0.0052); }
      PN(pend(0, yW, 0.008, 0.026), new THREE.SphereGeometry(0.026, 10, 8), dk, 0, 0, 0, true).scale.set(0.9, 1.2, 0.32);
    } else if (GI.neck === 'n_pearl') {   // string of flat round pearls (one mesh) with a pink pearl in the middle
      const yQ = yF(0.36, 0.05), cv = new THREE.CatmullRomCurve3(lace(yQ + 0.024)), N = Math.max(9, Math.round(cv.getLength() / 0.037)), pos = [], nor = [], hp = [], hn = [], m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc = new V3(1, 1, 0.34);
      for (let i = 0; i <= N; i++) { const p = proj(cv.getPointAt(i / N)); if (skD(p) > 0.002) continue; const n = nrm(p); m4.compose(p.addScaledVector(n, bump(p, n) + 0.0072), qt.setFromUnitVectors(Zax, n), sc);
        const ge = new THREE.SphereGeometry(0.02, 10, 8).toNonIndexed().applyMatrix4(m4); for (const v of ge.attributes.position.array) pos.push(v); for (const v of ge.attributes.normal.array) nor.push(v); ge.dispose();
        const g2 = new THREE.SphereGeometry(0.025, 10, 8).toNonIndexed().applyMatrix4(m4); for (const v of g2.attributes.position.array) hp.push(v); for (const v of g2.attributes.normal.array) hn.push(v); g2.dispose(); }
      if (pos.length) { const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); NK(bg, toon(GL.neck), 0, 0, 0); }
      if (hp.length) { const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)); hg.setAttribute('normal', new THREE.Float32BufferAttribute(hn, 3)); NK(hg, OUTLINE, 0, 0, 0).userData.isOutline = true; }
      PN(pend(0, yQ - 0.006, 0.0093, 0.031, 0.3), new THREE.SphereGeometry(0.031, 14, 10), toon(0xff9fc4), 0, 0, 0, true);
    }
    // Dress the fox over its chest fur. Warp in depth at each vertex so the
    // two wings of a bow and the ribbons follow the same underlying surface.
    const ruff = c.id === 'fox' && up.children.find(o => o.isMesh && o.material === mBelly &&
      o.geometry.type === 'SphereGeometry' && o.position.z > 0 && o.visible);
    if (ruff) {
      const r = ruff.geometry.parameters.radius, radii = ruff.scale.clone().multiplyScalar(r);
      const p = new V3(), toChest = new THREE.Matrix4(), toMesh = new THREE.Matrix4();
      neckG.updateWorldMatrix(true, true);
      const invChest = up.matrixWorld.clone().invert();
      /* p120 */ if (GI.neck === 'tt_neck') for (const grp of neckG.children) { if (!grp.isGroup) continue; let rise = 0;
        grp.traverse((mesh) => { if (!mesh.isMesh) return; toChest.multiplyMatrices(invChest, mesh.matrixWorld); const pos = mesh.geometry.attributes.position;
          for (let i = 0; i < pos.count; ++i) { p.fromBufferAttribute(pos, i).applyMatrix4(toChest); const section = 1 - ((p.x - ruff.position.x) / radii.x) ** 2 - ((p.y - ruff.position.y) / radii.y) ** 2; if (section <= 0 || p.z <= 0) continue;
            rise = Math.max(rise, ruff.position.z + radii.z * Math.sqrt(section) - chestZ(p.x, p.y)); } mesh.userData.ruffRigid = true; });
        if (rise > 0) { grp.position.z += rise + 0.001; grp.updateMatrixWorld(true); } }
      neckG.traverse(mesh => {
        if (!mesh.isMesh || mesh.userData.ruffRigid) return;
        toChest.multiplyMatrices(invChest, mesh.matrixWorld);
        toMesh.copy(toChest).invert();
        const pos = mesh.geometry.attributes.position;
        for (let i = 0; i < pos.count; ++i) {
          p.fromBufferAttribute(pos, i).applyMatrix4(toChest);
          const section = 1 - ((p.x - ruff.position.x) / radii.x) ** 2 -
            ((p.y - ruff.position.y) / radii.y) ** 2;
          if (section <= 0 || p.z <= 0) continue;
          const furZ = ruff.position.z + radii.z * Math.sqrt(section);
          const rise = furZ - chestZ(p.x, p.y);
          if (rise <= 0) continue;
          p.z += rise + 0.001;
          p.applyMatrix4(toMesh);
          pos.setXYZ(i, p.x, p.y, p.z);
        }
        mesh.geometry.computeVertexNormals();
        mesh.geometry.computeBoundingSphere();
      });
    }
  });
  const bz = -surfZ(tc + 0.03);                     // torso back
  let finishSwordSling, attachCordEnds;
  if (GI.back === 'b_pack') {       // small backpack with a water bottle in the side pocket
    const bp = BK(new THREE.SphereGeometry(0.15, 14, 10), toon(GL.back), 0, tc + 0.03, bz - 0.05, true); bp.scale.set(1.0, 1.15, 0.62);
    const fl = BK(new THREE.SphereGeometry(0.12, 12, 8), toon(shadeHex(GL.back, 0.25)), 0, tc + 0.1, bz - 0.085); fl.scale.set(1.0, 0.55, 0.5);
    BK(new THREE.SphereGeometry(0.018, 8, 6), toon(0xffd23f), 0, tc + 0.06, bz - 0.145);
    BK(new THREE.CapsuleGeometry(0.03, 0.09, 3, 8), toon(0x8fe07a), 0.165, tc - 0.01, bz - 0.04, true); BK(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 8), toon(0xffffff), 0.165, tc + 0.085, bz - 0.04);
    for (const sd of [-1, 1]) { const stp = BK(new THREE.TorusGeometry(0.272, 0.014, 6, 24), toon(shadeHex(GL.back, -0.3)), sd * 0.105, tc + 0.02, 0); stp.rotation.y = Math.PI / 2; stp.scale.set(tz * 1.02, ty * 0.96, 1); }
  } else if (GI.back === 'b_bag' || GI.back === 'nj_back' || GI.back === 'wn_back' || GI.back === 'cb_back' || GI.back === 'ch_back') {
    const sword = GI.back === 'nj_back';
    const snowboard = GI.back === 'wn_back';
    const rope = GI.back === 'cb_back';
    const pan = GI.back === 'ch_back';
    const pack = new THREE.Group();
    const roomForTail = !!c.tail || ['dragon','otter','unicorn','duck','penguin'].includes(c.id);
    const shortRig = P.size < 1 && P.lift < 0;
    const slingSide = shortRig && !P.pouches && (!P.webbed || c.id === 'penguin') ? -h : h;
    const size = clamp(ty / 1.04, .78, 1);
    pack.scale.setScalar(size);
    const ropeTailShift = rope && roomForTail ? (c.tail === 'puff' ? -.25 : c.tail === 'fox' ? -.22 : -.20) : 0;
    const panTailShift = pan && roomForTail ? -(c.id === 'otter' ? .26 : .20) * slingSide : 0;
    const tailOffset = rope ? ropeTailShift * slingSide : (roomForTail ? (panTailShift || -.10 * slingSide) : 0);
    pack.position.set(tailOffset, tc + .015, bz - .052);
    if (pan && c.id === 'otter') pack.position.y += .035;
    pack.rotation.set(-.38, 0, -(roomForTail ? (rope ? .82 : 1.00) : .78) * slingSide, 'ZXY');
    if (sword && c.id === 'dragon') {
      pack.position.x = -.135 * slingSide;
      pack.rotation.z = -.90 * slingSide;
    }
    backG.add(pack);
    if (rope) {
      for (const [r, k] of [[0.13, 0], [0.105, 1], [0.08, 2]]) add(new THREE.TorusGeometry(r, 0.02, 6, 22), toon(k % 2 ? shadeHex(GL.back, -0.15) : GL.back), 0, 0.02 - k * 0.012, 0, pack);
      const knot = add(new THREE.CapsuleGeometry(0.02, 0.12, 3, 6), toon(GL.back), 0.1, -0.12, 0, pack); knot.rotation.z = 0.5;
    } else if (sword) {
      add(new THREE.CapsuleGeometry(.03, .5, 3, 8), toon(GL.back), 0, 0, 0, pack).scale.z = .6;
      add(new THREE.BoxGeometry(.11, .022, .05), toon(0xf2c230), 0, .27, 0, pack);
      noOL(add(new THREE.CylinderGeometry(.02, .02, .15, 8), toon(0x2b2f45), 0, .355, 0, pack));
    } else if (snowboard) {
      const board = add(new THREE.CapsuleGeometry(.085, .5, 4, 12), toon(GL.back), 0, 0, 0, pack);
      board.scale.z = .22;
      board.rotation.z = -.55 * h;
      for (const k of [-.13, .13]) {
        const binding = noOL(add(new THREE.BoxGeometry(.15, .05, .03), toon(0x2b2f45), -Math.sin(-.55 * h) * k, Math.cos(.55) * k, -.025, pack));
        binding.rotation.z = -.55 * h;
      }
      const stripe = noOL(add(new THREE.BoxGeometry(.03, .5, .012), toon(0xffffff), 0, 0, -.027, pack));
      stripe.rotation.z = -.55 * h;
    } else if (pan) {
      const face = add(new THREE.CylinderGeometry(0.15, 0.125, 0.045, 22), toon(GL.back), 0, 0.065, -0.003, pack);
      face.rotation.x = Math.PI / 2;
      const inner = add(new THREE.CylinderGeometry(0.12, 0.12, 0.01, 22), toon(0x5a6478), 0, 0.065, -0.028, pack);
      inner.rotation.x = Math.PI / 2;
      const shortPan = ['frog', 'hamster', 'koala'].includes(c.id);
      const handleLength = shortPan ? 0.14 : 0.2;
      const handleY = shortPan ? -0.05 : -0.115;
      const handleX = 0.13;
      const handleZ = -0.003;
      const hd = add(new THREE.CapsuleGeometry(0.02, handleLength, 3, 8), toon(0x7a5230), handleX * h, handleY, handleZ, pack);
      hd.rotation.z = 0.62 * h;
    } else {
      add(new THREE.CapsuleGeometry(.085, .42, 4, 12), toon(GL.back), 0, 0, 0, pack).scale.z = .7;
      noOL(add(new THREE.CylinderGeometry(.014, .014, .16, 8), toon(0x3a3a46), 0, .34, 0, pack));
    }
    if (!rope && !pan) for (const k of [-.13, .13]) {
      const band = noOL(add(new THREE.TorusGeometry(sword ? .032 : .087, sword ? .008 : .012, 6, 16), toon(sword ? 0x2b2f45 : 0xffffff), 0, k, 0, pack));
      band.rotation.x = Math.PI / 2;
      band.scale.y = .7;
    }
    // Clear the nape at the final angle before sewing either end of the sling to its band.
    pack.updateMatrix();
    const skullR = P.sq.map(s => .34 * P.head * s + .012);
    const vertex = new THREE.Vector3(), transform = new THREE.Matrix4();
    let outset = 0;
    for (const part of pack.children) {
      part.updateMatrix();
      transform.multiplyMatrices(pack.matrix, part.matrix);
      const pos = part.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        vertex.fromBufferAttribute(pos, i).applyMatrix4(transform);
        const section = 1 - (vertex.x / skullR[0]) ** 2 - ((vertex.y - head.position.y) / skullR[1]) ** 2;
        if (section > 0) outset = Math.max(outset, vertex.z + skullR[2] * Math.sqrt(section));
        const shirt = 1 - (vertex.x / (.27 * tx)) ** 2 - ((vertex.y - tc) / (.27 * ty)) ** 2;
        if (shirt > 0) outset = Math.max(outset, vertex.z + .27 * tz * Math.sqrt(shirt) + .005);
      }
    }
    pack.position.z -= outset;
    if (snowboard) pack.position.z -= .008;
    pack.updateMatrix();
    const anchor = side => new THREE.Vector3(
      side * slingSide * (sword ? .028 : .078),
      pan ? .065 + side * .08 : (c.id === 'sheep' ? (side > 0 ? .24 : .08) : side * .13),
      pan ? (side > 0 ? .028 : -.028) : (sword ? -.011 : -.028)
    ).applyMatrix4(pack.matrix);
    const radii = new THREE.Vector3(.27 * tx, .27 * ty, .27 * tz);
    const center = new THREE.Vector3(0, tc, 0);
    const path = [anchor(1)];
    for (const [x,y,z] of [[.72,.48,-.55],[.82,.58,-.24],[.82,.60,.12],[.60,.52,.62],
      [.18,.28,.95],[-.40,-.05,.92],[-.82,-.28,.49],[-.94,-.31,.02],[-.83,-.33,-.40]]) {
      const tailClearance = c.id === 'otter' && z < .5 ? .12 : 0;
      path.push(new THREE.Vector3(slingSide*x,y,z).normalize().multiplyScalar(1.09).multiply(radii).add(center).add(new THREE.Vector3(0, tailClearance, 0)));
    }
    path.push(anchor(-1));
    const sling = new THREE.CatmullRomCurve3(path);
    const collarPath = () => {
      const points = sling.getPoints(80);
      const padding = .009;
      
      const jaw = P.sq.map(s => .34 * P.head * s + padding + .008);
      const radialLimit = (dx, dz, rx, ry, rz, dy) =>
        Math.sqrt(Math.max(0, 1 - (dy / ry) ** 2) / ((dx / rx) ** 2 + (dz / rz) ** 2));
      for (const p of points.slice(1, -1)) {
        const r = Math.hypot(p.x, p.z), dx = p.x / r, dz = p.z / r;
        const overShoulder = THREE.MathUtils.smoothstep(dx * slingSide, .24, .95);
        const shirtAt = y => radialLimit(dx, dz, radii.x + padding, radii.y + padding, radii.z + padding, y - tc);
        const jawAt = y => radialLimit(dx, dz, jaw[0], jaw[1], jaw[2], y - headY);
        // The collar lies in the groove where the shirt narrows beneath the widening jaw.
        let low = tc, high = tc + radii.y;
        for (let i = 0; i < 9; i++) {
          const mid = (low + high) / 2;
          if (shirtAt(mid) > jawAt(mid)) low = mid; else high = mid;
        }
        // Slope the front of the sling under protruding cheek pouches and wool.
        const cheekDrop = (P.pouches ? .025 : 0) * THREE.MathUtils.smoothstep(dz, -.40, .55);
  
        const crest = high;
        p.y = lerp(p.y, crest - cheekDrop, overShoulder);
        const shirt = shirtAt(p.y);
        let radius = Math.max(lerp(r, shirt, overShoulder), shirt, jawAt(p.y));
        p.x = dx * radius; p.z = dz * radius;
      }
      return new THREE.CatmullRomCurve3(points);
    };
    const strapPath = collarPath();
    const mountAtSewing = pack.matrix.clone().invert();
    const sewSling = curve => {
      const cord = BK(new THREE.TubeGeometry(curve, 80, .009, 8, false),
        toon(sword || snowboard ? 0x2b2f45 : shadeHex(GL.back, -.55)), 0, 0, 0);
      cord.userData.fitStrap = true;
      attachCordEnds = () => {
        pack.updateMatrix();
        const delta = new THREE.Matrix4().multiplyMatrices(pack.matrix, mountAtSewing);
        const points = curve.getSpacedPoints(80);
        for (let i = 0; i < points.length; i++) {
          const weight = 1 - THREE.MathUtils.smoothstep(Math.min(i, 80-i), 0, 12);
          if (weight) points[i].lerp(points[i].clone().applyMatrix4(delta), weight);
        }
        cord.geometry.dispose();
        cord.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 80, .009, 8, false);
      };
    };
    if ((sword || snowboard) && (GI.shirt || GI.shorts)) {
      finishSwordSling = () => {
        // Raised chest panels and shoulder plates are built after back items.
        up.updateWorldMatrix(true, true); upH.updateWorldMatrix(true, true);
        const fabric = [...up.children, ...upH.children].filter(part => part.isMesh && part.visible);
        const points = strapPath.getPoints(160), ray = new THREE.Raycaster(), rayC = new Map();   /* p130 */
        const origin = new THREE.Vector3(), direction = new THREE.Vector3();
        const lift = points.map((p, i) => {
          if (i === 0 || i === points.length - 1) return 0;
          const r = Math.hypot(p.x, p.z);
          up.localToWorld(origin.set(p.x / r, p.y, p.z / r));
          up.localToWorld(direction.copy(p)).sub(origin).normalize();
          ray.set(origin, direction);
          const hit = fitRayHit(ray, fabric, rayC, true);
          if (!hit) return 0;
          const skin = up.worldToLocal(hit);
          return Math.max(0, Math.hypot(skin.x, skin.z) + .006 - r);
        });
        // Spread local rises over adjacent stitches and leave the two keepers fixed.
        for (let i = 1; i < points.length - 1; i++) {
          const p = points[i], r = Math.hypot(p.x, p.z);
          const rise = Math.max(lift[i], lift[i - 1] * .8, lift[i + 1] * .8);
          p.x += p.x / r * rise; p.z += p.z / r * rise;
        }
        sewSling(new THREE.CatmullRomCurve3(points));
      };
    } else sewSling(strapPath);
  } else if (GI.back === 'b_wings') {   // a pair of little feathered wings
    for (const sd of [-1, 1]) {
      const lowHead = ['frog','hamster','koala'].includes(c.id);
      const y=tc+(lowHead ? .055 : .10), x=sd*.10, skin=-chestZ(x,y), wingZ=bz-(lowHead ? .048 : .03);
      BK(new THREE.SphereGeometry(1,12,8),toon(GL.back),x,y,(skin+wingZ)/2)
        .scale.set(.052,.046,(skin-wingZ)/2+.012);
      const wg2 = new THREE.Group(); wg2.position.set(sd * 0.08, y, wingZ); wg2.rotation.set(0.15, sd * 0.5, -sd * 0.25); backG.add(wg2);
      for (const [x, y, len, rot] of [[0.1, 0.1, 0.2, 0.9], [0.15, 0.03, 0.19, 1.35], [0.15, -0.05, 0.16, 1.8], [0.1, -0.1, 0.12, 2.25]]) {
        const f = add(new THREE.SphereGeometry(0.05, 10, 8), toon(GL.back), sd * x, y, -0.02, wg2); f.scale.set(0.62, len / 0.1, 0.3); f.rotation.z = -sd * rot; }
      const rt = add(new THREE.SphereGeometry(0.06, 10, 8), toon(0xffffff), sd * 0.03, 0, 0, wg2); rt.scale.set(1, 1.1, 0.5); noOL(rt);
    }
  }
  const setHead = { nj_head: ['ninja', 0xc22a3a], bc_head: ['straw', 0xe0303a], pr_head: ['tricorn', 0xf2c230], as_head: ['astro', 0x4f8fe8], ry_head: ['royal', 0xfff3c4], hr_head: ['hero', 0xffd23f], wz_head: ['wizard', 0xf2c230], cb_head: ['cowboy', 0x3a2a1a], wn_head: ['beanie', 0xffffff], ch_head: ['chef', 0xdfe5ee], dv_head: ['diver', 0xff8a3d], rk_head: ['mohawk', 0x7dff9a], dt_head: ['deer', 0x5a3d22], rb_head: ['robot', 0xffd23f], an_head: ['halo', 0xffe18a], sm_head: ['kabuto', 0xf2c230], dm_head: ['horns', 0xffe9c4], be_head: ['antenna', 0xffd23f], dn_head: ['dino', 0xffd23f], po_head: ['police', 0xf2c230], fa_head: ['flowers', 0xffffff], pk_head: ['pumpkin', 0x4f8f3a], dc_head: ['mirror', 0xc9d2e0], bx_head: ['pad', 0xffffff], tt_head: ['turban', 0xf2c230], kn_head: ['hero', 0xc22a3a], ic_head: ['crown', 0xffffff], hu_head: ['cowboy', 0x5a3d22] }[GI.head];
  // ---- outfit sets: shirt details and back pieces
  const decal = (geo, mat, x, y, lift, par) => { const z = chestZ(x, y), n = new THREE.Vector3(x / Math.pow(0.27 * tx, 2), (y - tc) / Math.pow(0.27 * ty, 2), z / Math.pow(0.27 * tz, 2)).normalize();
    const m = add(geo, mat, x + n.x * lift, y + n.y * lift, z + n.z * lift, par || up); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n); if (!par) { if (!geo.boundingBox) geo.computeBoundingBox(); const bb = geo.boundingBox; chestB.push({ c: new THREE.Vector3(x, y, z), R: Math.hypot(Math.max(-bb.min.x, bb.max.x), Math.max(-bb.min.y, bb.max.y)) + 0.004, top: lift + Math.max(0, bb.max.z) + 0.0005 }); }   /* p110 */ return noOL(m); };
  const seam = (x0, y0, x1, y1, r, mat) => { const pts = []; for (let k = 0; k <= 8; k++) { const x = x0 + (x1 - x0) * k / 8, y = y0 + (y1 - y0) * k / 8; pts.push(new THREE.Vector3(x, y, chestZ(x, y) + 0.004)); } chestB.push({ pts, r: r + 0.003, top: 0.004 + r + 0.0005 });   /* p110 */ return noOL(U(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, r, 5), mat, 0, 0, 0)); };
  const gold = toon(0xf2c230);
  if (GI.shirt === 'nj_shirt') { const gr2 = toon(0x8a93a6); seam(0.14 * tx, cy - 0.01, -0.05 * tx, tc - 0.09, 0.013, gr2); seam(-0.14 * tx, cy - 0.01, 0.02 * tx, tc - 0.02, 0.013, gr2); hoop(tc - 0.105, 0.024, toon(0xc22a3a)); decal(new THREE.BoxGeometry(0.05, 0.055, 0.02), toon(0xc22a3a), 0.1 * h, tc - 0.105, 0.012); }
  else if (GI.shirt === 'ry_shirt') { for (const dy of [0.13, 0.05, -0.03]) decal(new THREE.SphereGeometry(0.02, 8, 6), gold, 0, tc + dy, 0.006); hoop(tc - 0.115, 0.014, gold); seam(-0.035 * tx, cy - 0.02, -0.035 * tx, tc - 0.1, 0.006, gold); seam(0.035 * tx, cy - 0.02, 0.035 * tx, tc - 0.1, 0.006, gold);
    for (const sd of [-1, 1]) { const ep = U(new THREE.SphereGeometry(0.07, 12, 8), gold, sd * 0.205 * tx, tc + 0.19, 0); ep.scale.set(1.15, 0.5, 1.1); for (let q = -1; q <= 1; q++) noOL(U(new THREE.SphereGeometry(0.018, 6, 5), gold, sd * 0.255 * tx, tc + 0.165, q * 0.045)); } }
  else if (GI.shirt === 'as_shirt') { const bl = toon(0x4f8fe8); hoop(tc + 0.165, 0.013, bl); hoop(tc - 0.105, 0.018, bl); decal(new THREE.BoxGeometry(0.15, 0.095, 0.03), toon(0x5a6478), 0, tc + 0.055, 0.008); [0xff5e5e, 0x7dff9a, 0xffd23f].forEach((cc, i) => decal(new THREE.SphereGeometry(0.016, 8, 6), basic(cc), (i - 1) * 0.045, tc + 0.07, 0.027)); decal(new THREE.BoxGeometry(0.1, 0.014, 0.01), basic(0xbfeaff), 0, tc + 0.03, 0.026); }
  else if (GI.shirt === 'pr_shirt') { const rd = toon(0xc22a3a); for (const dy of [0.15, 0.085, 0.02, -0.045]) hoop(tc + dy, 0.016, rd); hoop(tc - 0.11, 0.026, toon(0x5a3d22)); decal(new THREE.BoxGeometry(0.06, 0.06, 0.02), gold, 0, tc - 0.11, 0.016); }
  else if (GI.shirt === 'bc_shirt') { const wh = basic(0xffffff), ye = basic(0xffd23f), pk2 = basic(0xff8fb8);
    for (const [x, dy, k] of [[-0.1, 0.13, 0], [0.09, 0.1, 1], [-0.02, 0.03, 1], [-0.17, 0.0, 1], [0.16, -0.01, 0], [0.06, -0.07, 0], [-0.09, -0.08, 1], [0.21, 0.09, 1], [-0.22, 0.1, 0]]) { const f = decal(new THREE.CircleGeometry(0.036, 5), k ? wh : pk2, x * tx, tc + dy, 0.006); f.rotateZ(x * 9); decal(new THREE.CircleGeometry(0.012, 8), ye, x * tx, tc + dy, 0.009); } }
  else if (GI.shirt === 'hr_shirt') { const ye = toon(0xffd23f); decal(new THREE.CircleGeometry(0.085, 24), basic(0xffd23f), 0, tc + 0.07, 0.007); decal(new THREE.CircleGeometry(0.058, 5), basic(0xe0303a), 0, tc + 0.07, 0.01).rotateZ(Math.PI / 10); hoop(tc - 0.105, 0.026, ye); decal(new THREE.BoxGeometry(0.07, 0.06, 0.02), toon(0xffffff), 0, tc - 0.105, 0.016); }
  const cape = (col, clasp) => {   // hangs from the shoulders to the knees, open at the front
    const longTail = c.tail === 'fox' || c.tail === 'long' || ['dragon', 'otter', 'unicorn'].includes(c.id);   // fit 2026-11-22: the cape ends above the root of a long tail
    const cp = BK(new THREE.SphereGeometry(0.3, 20, 10, Math.PI * 1.02, Math.PI * 0.96, 0.4, longTail ? 1.1 : 1.5), toon(col, { side: THREE.DoubleSide }), 0, tc - 0.12, -0.015);
    cp.scale.set(tx * 1.14, ty * 1.3, tz * 1.3);
    const rl = BK(new THREE.TorusGeometry(0.155, 0.032, 8, 22), toon(clasp), 0, cy + 0.005, 0, true); rl.rotation.x = Math.PI / 2;
    BK(new THREE.SphereGeometry(0.03, 10, 8), gold, 0, cy - 0.02, 0.165);
  };
  if (GI.back === 'ry_back') cape(GL.back, 0xffffff);
  else if (GI.back === 'hr_back') cape(GL.back, 0xffd23f);
  else if (GI.back === 'as_back') {   // jetpack: two tanks, nozzles and flames
    BK(new THREE.BoxGeometry(0.2, 0.2, 0.13), toon(GL.back), 0, tc + 0.04, bz - 0.03, true);
    for (const sd of [-1, 1]) { BK(new THREE.CapsuleGeometry(0.062, 0.2, 4, 10), toon(0xf4f6fa), sd * 0.105, tc + 0.04, bz - 0.085, true);
      BK(new THREE.CylinderGeometry(0.04, 0.058, 0.06, 10), toon(0x5a6478), sd * 0.105, tc - 0.15, bz - 0.085).userData.fitNozzle = 0.03;
      const fl = BK(new THREE.ConeGeometry(0.045, 0.16, 8), basic(0xff8a3d), sd * 0.105, tc - 0.26, bz - 0.085); fl.rotation.x = Math.PI; const f2 = BK(new THREE.ConeGeometry(0.024, 0.1, 8), basic(0xffe18a), sd * 0.105, tc - 0.235, bz - 0.085); f2.rotation.x = Math.PI; fl.userData.fitFlame = 0.08; f2.userData.fitFlame = 0.05;   /* p99 */ }
    for (const sd of [-1, 1]) { const stp = BK(new THREE.TorusGeometry(0.272, 0.014, 6, 24), toon(0x5a6478), sd * 0.105, tc + 0.02, 0); stp.rotation.y = Math.PI / 2; stp.scale.set(tz * 1.02, ty * 0.96, 1); }
  } else if (GI.back === 'pr_back') {   // treasure chest carried like a backpack
    BK(new THREE.BoxGeometry(0.3, 0.17, 0.15), toon(GL.back), 0, tc - 0.005, bz - 0.075, true);
    const lid = BK(new THREE.CylinderGeometry(0.076, 0.076, 0.3, 14, 1, false, 0, Math.PI), toon(shadeHex(GL.back, -0.18)), 0, tc + 0.08, bz - 0.075, true); lid.rotation.z = Math.PI / 2;
    for (const k of [-0.1, 0.1]) BK(new THREE.BoxGeometry(0.03, 0.26, 0.162), gold, k, tc + 0.03, bz - 0.075);
    BK(new THREE.SphereGeometry(0.026, 8, 6), gold, 0, tc + 0.07, bz - 0.158);
    for (const sd of [-1, 1]) { const stp = BK(new THREE.TorusGeometry(0.272, 0.014, 6, 24), toon(0x5a3d22), sd * 0.105, tc + 0.02, 0); stp.rotation.y = Math.PI / 2; stp.scale.set(tz * 1.02, ty * 0.96, 1); }
  } else if (GI.back === 'bc_back') {   // swim ring. Round 2: carried flat on the back on a cord (round the waist the hanging arms always passed through it)
    const puff = ['bear','panda','sheep'].includes(c.id);
    const rr2 = puff ? .136 : .15, ry = tc - .015 + (puff ? .082 : 0), rz = bz - .062;
    BK(new THREE.TorusGeometry(rr2, 0.055, 10, 30), toon(GL.back), 0, ry, rz, true);
    for (let q = 0; q < 5; q++) { const wq = BK(new THREE.TorusGeometry(rr2, 0.057, 10, 6, 0.5), toon(0xffffff), 0, ry, rz); wq.rotation.z = q * Math.PI * 0.4 + 0.3; }
  }
  // ---- more sets: wizard, cowboy, winter, chef
  if (GI.shirt === 'wz_shirt') { for (const [x, dy, r] of [[-0.11, 0.13, 0.03], [0.1, 0.09, 0.04], [-0.03, 0.02, 0.026], [0.16, -0.03, 0.03], [-0.16, -0.02, 0.036], [0.03, -0.08, 0.03], [0.22, 0.11, 0.026], [-0.22, 0.09, 0.026]]) decal(new THREE.CircleGeometry(r, 5), basic(0xffe18a), x * tx, tc + dy, 0.006).rotateZ(x * 7); hoop(tc - 0.115, 0.016, gold); }
  else if (GI.shirt === 'cb_shirt') { const br = toon(0x7a5230, DS); for (const sd of [-1, 1]) strip(sd * 0.17 * tx, cy - 0.03, sd * 0.135 * tx, tc - 0.115, 0.115, 0.008, br); decal(new THREE.CircleGeometry(0.04, 5), basic(0xf2c230), 0.14 * tx * -h, tc + 0.1, 0.014).rotateZ(Math.PI / 10); hoop(tc - 0.115, 0.022, toon(0x3a2a1a)); decal(new THREE.BoxGeometry(0.07, 0.055, 0.02), gold, 0, tc - 0.115, 0.014); }
  else if (GI.shirt === 'wn_shirt') { const wh = toon(0xffffff); hoop(tc + 0.115, 0.014, wh); hoop(tc - 0.045, 0.014, wh); hoop(tc - 0.115, 0.02, toon(0xd9483b));
    for (let k = -5; k <= 5; k++) { const d = decal(new THREE.CircleGeometry(0.026, 4), basic(k % 2 ? 0xffffff : 0xd9483b), k * 0.047 * tx, tc + 0.035, 0.006); d.rotateZ(Math.PI / 4); } }
  else if (GI.shirt === 'ch_shirt') { const dkb = toon(0x3a3a46); for (const sx2 of [-0.05, 0.05]) for (const dy of [0.1, 0.03, -0.04]) decal(new THREE.SphereGeometry(0.018, 8, 6), dkb, sx2 * tx, tc + dy, 0.004);
    strip(-0.12 * tx, cy - 0.035, 0.12 * tx, cy - 0.035, 0.05, 0.012, toon(0xd9483b, DS)); decal(new THREE.CircleGeometry(0.06, 3), basic(0xd9483b), 0, cy - 0.095, 0.014).rotateZ(-Math.PI / 2); hoop(tc - 0.115, 0.012, dkb); }
  if (GI.back === 'wz_back') cape(GL.back, 0xf2c230);
  // ---- sets: diver, rock, detective, robot, angel, samurai
  if (GI.shirt === 'dv_shirt') { const ye = toon(0xffd23f); for (const sd of [-1, 1]) seam(sd * 0.2 * tx, cy - 0.02, sd * 0.17 * tx, tc - 0.11, 0.012, ye); seam(0, cy - 0.03, 0, tc - 0.11, 0.007, toon(0xc9d2e0)); hoop(tc + 0.2, 0.014, ye); decal(new THREE.BoxGeometry(0.03, 0.04, 0.012), toon(0xc9d2e0), 0, cy - 0.05, 0.008); }
  else if (GI.shirt === 'rk_shirt') { const sv = toon(0xc9d2e0); seam(0.13 * tx, cy - 0.01, -0.06 * tx, tc - 0.11, 0.008, sv); for (const sd of [-1, 1]) for (let q = -1; q <= 1; q++) noOL(U(new THREE.ConeGeometry(0.018, 0.04, 5), sv, sd * (0.2 + q * 0.035) * tx, tc + 0.215 - Math.abs(q) * 0.012, q * 0.03));
    decal(new THREE.CircleGeometry(0.05, 5), basic(0xff3d9a), -0.11 * tx * h, tc + 0.07, 0.006).rotateZ(Math.PI / 10); hoop(tc - 0.115, 0.02, sv); for (let k = -4; k <= 4; k++) decal(new THREE.SphereGeometry(0.012, 6, 5), toon(0x3a3a46), k * 0.05 * tx, tc - 0.115, 0.016); }
  else if (GI.shirt === 'dt_shirt') { const br = toon(0x5a3d22), dkc = toon(shadeHex(GL.shirt, -0.22), DS); for (const sx2 of [-0.06, 0.06]) for (const dy of [0.09, 0.02, -0.05]) decal(new THREE.SphereGeometry(0.02, 8, 6), br, sx2 * tx, tc + dy, 0.004);
    for (const sd of [-1, 1]) strip(sd * 0.15 * tx, cy - 0.03, sd * 0.03 * tx, tc + 0.13, 0.085, 0.008, dkc); hoop(tc - 0.11, 0.024, br); decal(new THREE.BoxGeometry(0.07, 0.06, 0.02), gold, 0, tc - 0.11, 0.014); }
  else if (GI.shirt === 'rb_shirt') { const dk2 = toon(0x3a4254); hoop(tc + 0.17, 0.016, dk2); hoop(tc - 0.11, 0.02, dk2); decal(new THREE.BoxGeometry(0.2, 0.12, 0.03), dk2, 0, tc + 0.045, 0.008);
    [0xff5e5e, 0x7dff9a, 0xffd23f, 0x5ad1ff].forEach((cc, i) => decal(new THREE.BoxGeometry(0.03, 0.05 + (i % 2) * 0.025, 0.012), basic(cc), (i - 1.5) * 0.045, tc + 0.045, 0.028)); for (const sd of [-1, 1]) decal(new THREE.SphereGeometry(0.02, 8, 6), toon(0xc9d2e0), sd * 0.17 * tx, tc + 0.13, 0.004); }
  else if (GI.shirt === 'an_shirt') { hoop(tc - 0.1, 0.02, gold); hoop(tc + 0.2, 0.014, gold); seam(0, cy - 0.04, 0, tc - 0.1, 0.008, gold); decal(new THREE.CircleGeometry(0.045, 5), basic(0xffe18a), 0.1 * tx * -h, tc + 0.08, 0.006).rotateZ(Math.PI / 10); }
  else if (GI.shirt === 'sm_shirt') { const dk3 = toon(0x2a2440); for (const dy of [0.14, 0.06, -0.02, -0.1]) { hoop(tc + dy, 0.012, dk3); hoop(tc + dy + 0.010, 0.004, gold); }
    const plateY = Math.min(tc + 0.185, headUnderY(0.3 * tx) - 0.035), plateX = Math.max(0.235 * tx, shoulderX - 0.02);   // fit 2026-11-22: under the head, on the shoulder
    for (const sd of [-1, 1]) { const sp = U(new THREE.BoxGeometry(0.16, 0.035, 0.2), toon(GL.shirt), sd * plateX, plateY, 0); sp.rotation.z = -sd * 0.35; noOL(U(new THREE.BoxGeometry(0.165, 0.012, 0.205), gold, sd * (plateX + 0.01 * tx), plateY - 0.02, 0)).rotation.z = -sd * 0.35; }
    decal(new THREE.CylinderGeometry(0.030, 0.030, 0.004, 20).rotateX(Math.PI / 2), gold, 0, tc + 0.071, 0.014); }
  const strapX = (col) => {
    const slingY = GI.back === 'dv_back'
      ? tc + (c.tail === 'fox' ? 0.10 : c.tail && c.tail !== 'none' ? 0.05 : 0.02)
      : tc + 0.02;
    const stp = BK(new THREE.TorusGeometry(0.266, 0.014, 6, 26), toon(col), 0, slingY, 0);
    stp.rotation.set(Math.PI / 2, 0.62 * h, 0); stp.scale.set(tx * 1.03, tz * 1.03, ty); stp.renderOrder = 6;
  };
  if (GI.back === 'bc_back') strapX(0xf4f6fa);   // the cord the ring hangs on
  if (GI.back === 'dv_back') {   // air tank with a valve
    const dv = new THREE.Group(); dv.name = 'airTankPayload';
    // Keep the bottle on the shoulder blades and clear the native tail root.
    dv.position.set(0, tc + 0.11, bz - 0.08); dv.scale.set(1, 0.88, 1); backG.add(dv);
    add(new THREE.CapsuleGeometry(0.085, 0.24, 4, 12), toon(GL.back), 0, 0, 0, dv);
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 8), toon(0xc9d2e0), 0, 0.22, 0, dv);
    add(new THREE.BoxGeometry(0.1, 0.02, 0.03), toon(0x3a4254), 0, 0.255, 0, dv);
    for (const dy of [0.08, -0.08]) { const bd = add(new THREE.TorusGeometry(0.087, 0.012, 6, 16), toon(0x23232b), 0, dy, 0.003, dv); bd.rotation.x = Math.PI / 2; }
    strapX(0x23232b);
  } else if (GI.back === 'rk_back') {   // electric guitar across the back
    const gg = new THREE.Group(); gg.position.set(0, tc + 0.025, bz - 0.048); gg.rotation.set(-.16,0,.72*h); backG.add(gg);
    add(new THREE.SphereGeometry(0.12, 14, 10), toon(GL.back), 0, -0.12, 0, gg).scale.set(1.15, 0.95, 0.3); add(new THREE.SphereGeometry(0.09, 14, 10), toon(GL.back), 0, 0.02, 0, gg).scale.set(1.1, 0.9, 0.3);
    noOL(add(new THREE.BoxGeometry(0.045, 0.36, 0.025), toon(0x3a2a1a), 0, 0.24, -0.01, gg)); add(new THREE.BoxGeometry(0.075, 0.09, 0.03), toon(0x23232b), 0, 0.46, -0.01, gg);
    noOL(add(new THREE.BoxGeometry(0.07, 0.05, 0.012), toon(0xc9d2e0), 0, -0.1, -0.04, gg)); noOL(add(new THREE.BoxGeometry(0.012, 0.5, 0.008), toon(0xc9d2e0), 0, 0.14, -0.03, gg)); strapX(0x23232b);
  } else if (GI.back === 'dt_back') {   // big magnifying glass
    const mg2 = new THREE.Group(); mg2.position.set(0, tc + 0.07, bz - 0.05); mg2.rotation.z = -0.5 * h; backG.add(mg2);
    add(new THREE.TorusGeometry(0.13, 0.022, 8, 24), toon(GL.back), 0, 0.05, 0, mg2); noOL(add(new THREE.CircleGeometry(0.125, 24), basic(0xbfeaff, { transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }), 0, 0.05, 0, mg2));
    noOL(add(new THREE.PlaneGeometry(0.09, 0.02), basic(0xffffff, { side: THREE.DoubleSide }), -0.04, 0.1, -0.004, mg2)).rotation.z = 0.6; add(new THREE.CapsuleGeometry(0.022, 0.16, 3, 8), toon(0x5a3d22), 0, -0.19, 0, mg2); strapX(0x5a3d22);
  } else if (GI.back === 'rb_back') {   // battery block with charge bars and two aerials
    BK(new THREE.BoxGeometry(0.26, 0.24, 0.1), toon(GL.back), 0, tc + 0.03, bz - 0.06, true); [0x7dff9a, 0x7dff9a, 0xffd23f].forEach((cc, i) => BK(new THREE.BoxGeometry(0.05, 0.14, 0.012), basic(cc), (i - 1) * 0.07, tc + 0.03, bz - 0.114));
    for (const sd of [-1, 1]) { BK(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 5), toon(0xc9d2e0), sd * 0.1, tc + 0.25, bz - 0.06).rotation.z = -sd * 0.25; BK(new THREE.SphereGeometry(0.022, 8, 6), basic(0xff5e5e), sd * 0.125, tc + 0.345, bz - 0.06); }
    for (const sd of [-1, 1]) { const stp = BK(new THREE.TorusGeometry(0.272, 0.014, 6, 24), toon(0x3a4254), sd * 0.105, tc + 0.02, 0); stp.rotation.y = Math.PI / 2; stp.scale.set(tz * 1.02, ty * 0.96, 1); }
  } else if (GI.back === 'an_back') {   // large feathered wings
    for (const sd of [-1, 1]) { const wg3 = new THREE.Group(); wg3.position.set(sd * 0.07, tc + 0.12, bz - 0.03); wg3.rotation.set(0.1, sd * 0.45, -sd * 0.15); backG.add(wg3);
      for (const [x, y, len, rot] of [[0.14, 0.2, 0.34, 0.75], [0.24, 0.1, 0.34, 1.15], [0.27, -0.02, 0.3, 1.5], [0.235, -0.112, 0.26, 1.85], [0.188, -0.182, 0.2, 2.2], [0.115, -0.232, 0.14, 2.6]]) { const f = add(new THREE.SphereGeometry(0.06, 10, 8), toon(GL.back), sd * x, y, -0.02, wg3); f.scale.set(0.7, len / 0.12, 0.28); f.rotation.z = -sd * rot; }
      noOL(add(new THREE.SphereGeometry(0.09, 10, 8), toon(0xfff3c4), sd * 0.05, 0.02, 0, wg3)).scale.set(1.2, 1.5, 0.5); }
  } else if (GI.back === 'sm_back') {   // war banner on a pole
    const bn = new THREE.Group(); bn.position.set(0.1 * h, tc - 0.02, -chestZ(0.1 * h, tc - 0.02)-.025); bn.rotation.set(-.34, 0, -.66 * h); backG.add(bn);
    add(new THREE.CylinderGeometry(0.014, 0.014, 0.95, 6), toon(0x3a2a1a), 0, 0.42, 0, bn);
    add(new THREE.BoxGeometry(0.24, 0.46, 0.014), toon(GL.back, DS), 0.135 * h, 0.62, 0, bn); noOL(add(new THREE.CircleGeometry(0.07, 16), basic(0xf2c230, DS), 0.135 * h, 0.68, -0.009, bn)); noOL(add(new THREE.CircleGeometry(0.07, 16), basic(0xf2c230, DS), 0.135 * h, 0.68, 0.009, bn));
    noOL(add(new THREE.BoxGeometry(0.24, 0.035, 0.016), toon(0xffffff), 0.135 * h, 0.46, 0, bn)); noOL(add(new THREE.SphereGeometry(0.03, 8, 6), gold, 0, 0.91, 0, bn)); strapX(0x2a2440);
  }
  // ---- sets: bee, police, pumpkin, dino, fairy, demon
  if (GI.shirt === 'be_shirt') { const bk = toon(0x23232b); for (const dy of [0.13, 0.03, -0.07]) hoop(tc + dy, 0.03, bk); }
  else if (GI.shirt === 'po_shirt') { const nv = toon(0x16224a, DS); strip(0, cy - 0.04, 0, tc - 0.06, 0.05, 0.01, nv); decal(new THREE.CircleGeometry(0.036, 3), basic(0x16224a), 0, tc - 0.085, 0.012).rotateZ(-Math.PI / 2);
    decal(new THREE.CircleGeometry(0.042, 6), basic(0xf2c230), 0.13 * tx * -h, tc + 0.1, 0.008); for (const sd of [-1, 1]) { const ep = U(new THREE.BoxGeometry(0.11, 0.02, 0.07), toon(0x16224a), sd * 0.21 * tx, tc + 0.215, 0); ep.rotation.z = -sd * 0.3; noOL(ep); } hoop(tc - 0.115, 0.022, toon(0x16181f)); decal(new THREE.BoxGeometry(0.06, 0.05, 0.02), gold, 0, tc - 0.115, 0.014); }
  else if (GI.shirt === 'pk_shirt') { const wh = toon(0xffffff); seam(0, cy - 0.04, 0, tc - 0.1, 0.012, wh); for (const dy of [0.13, 0.07, 0.01, -0.05]) for (const sd of [-1, 1]) seam(sd * 0.02, tc + dy, sd * (0.15 - Math.abs(dy - 0.04) * 0.25) * tx, tc + dy + 0.02, 0.011, wh); }
  else if (GI.shirt === 'dn_shirt') { const bl = decal(new THREE.CircleGeometry(0.15, 24), basic(0xf4f0b8), 0, tc + 0.0, 0.004); bl.scale.set(1, 1.25, 1); for (const dy of [0.09, 0.03, -0.03, -0.09]) decal(new THREE.PlaneGeometry(0.2 - Math.abs(dy) * 0.6, 0.007), basic(0xd9d08a), 0, tc + dy, 0.007);
    for (const [x, dy] of [[-0.2, 0.12], [0.21, 0.08], [-0.22, -0.02], [0.22, -0.05]]) decal(new THREE.CircleGeometry(0.03, 10), basic(0x2e7d32), x * tx, tc + dy, 0.006); }
  else if (GI.shirt === 'fa_shirt') { const wh = toon(0xffffff); hoop(tc - 0.115, 0.028, wh); hoop(tc + 0.2, 0.016, wh);
    const pb = lace(0, 0.03, 0.1); for (const sd of [-1, 1]) { const lb = U(new THREE.ConeGeometry(0.055, 0.1, 4), wh, sd * 0.06, pb.y, pb.z); lb.rotation.z = sd * Math.PI / 2; lb.scale.z = 0.42; } noOL(U(new THREE.SphereGeometry(0.026, 8, 6), toon(0xffd23f), 0, pb.y, pb.z + 0.012));
    for (const [x, dy, cc] of [[-0.14, 0.02, 0xffffff], [0.15, 0.0, 0xffe18a], [-0.05, -0.05, 0xc59bff], [0.07, -0.06, 0xffffff], [0.2, 0.1, 0xc59bff], [-0.21, 0.1, 0xffe18a]]) decal(new THREE.CircleGeometry(0.028, 5), basic(cc), x * tx, tc + dy, 0.006); }
  else if (GI.shirt === 'dm_shirt') { const fl1 = basic(0xff7a1f), fl2 = basic(0xffd23f); for (let k = -5; k <= 5; k++) { decal(new THREE.CircleGeometry(0.055 + (k % 2 ? 0.02 : 0), 3), fl1, k * 0.045 * tx, tc - 0.075 + (k % 2 ? 0.015 : 0), 0.006).rotateZ(Math.PI / 2); decal(new THREE.CircleGeometry(0.028, 3), fl2, k * 0.045 * tx, tc - 0.09, 0.009).rotateZ(Math.PI / 2); }
    hoop(tc - 0.118, 0.022, toon(0x16181f)); decal(new THREE.CircleGeometry(0.05, 5), basic(0xff3d2a), 0, tc + 0.1, 0.006).rotateZ(-Math.PI / 10 + Math.PI); hoop(tc + 0.2, 0.014, toon(0xff7a1f)); }
  const fan = (col, col2, sd, n, len, wide, y0) => { const wg4 = new THREE.Group(); wg4.position.set(sd * 0.07, tc + y0, bz - 0.03); wg4.rotation.set(0.1, sd * 0.5, 0); backG.add(wg4);
    for (let i = 0; i < n; i++) { const a = 0.55 + i * (1.5 / n), m = add(new THREE.ConeGeometry(wide, len * (1 - i * 0.1), 3), toon(i % 2 ? col2 : col, DS), sd * Math.sin(a) * len * 0.5, Math.cos(a) * len * 0.5, -0.02 - i * 0.004, wg4); m.rotation.z = -sd * a; m.scale.z = 0.12; } return wg4; };
  if (GI.back === 'dm_back') { const wingY = clamp(head.position.y - .34 * P.head * P.sq[1] - tc + .03, .035, .11); for (const sd of [-1, 1]) { const w = fan(0xc22a3a, GL.back, sd, 3, 0.5, 0.2, wingY); const bone = add(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 5), toon(0x23232b), sd * 0.15, 0.13, -0.035, w); bone.rotation.z = -sd * 0.85; noOL(bone); noOL(add(new THREE.ConeGeometry(0.02, 0.06, 5), toon(0xfff3c4), sd * 0.31, 0.275, -0.035, w)); } }
  else if (GI.back === 'be_back') {
    const y = Math.min(tc+.025,head.position.y-.34*P.head*P.sq[1]-.020), z = -chestZ(0,y) - .049;
    const amber = toon(0xe9a63d), dark = toon(0x594538);
    BK(new THREE.SphereGeometry(1,18,12),amber,0,y,z).scale.set(.089,.124,.065);
    const band = BK(new THREE.TorusGeometry(1,.075,6,24),dark,0,y-.022,z);
    band.rotation.x = Math.PI/2; band.scale.set(.088,.064,.11);
    const sting = BK(new THREE.ConeGeometry(.025,.072,8),dark,0,y-.13,z);
    sting.rotation.z = Math.PI;
    const film = basic(GL.back,{transparent:true,opacity:.72,depthWrite:false,side:THREE.DoubleSide});
    const reach = .34 * P.head * P.sq[0] + .13;
    for (const side of [-1,1]) for (const upper of [true,false]) {
      const base = new THREE.Vector3(side*.042,y+(upper?.035:-.018),z-.012);
      const tip = new THREE.Vector3(side*reach*(upper?1:.78),y+(upper?.17:-.16),z-(upper?.18:.12));
      const axis = tip.clone().sub(base), length = axis.length(), center = base.clone().lerp(tip,.5);
      const leaf = BK(new THREE.SphereGeometry(1,20,12),film,center.x,center.y,center.z);
      const along = axis.normalize(), normal = new THREE.Vector3(0,0,1);
      const across = along.clone().cross(normal).normalize(); normal.crossVectors(across,along);
      leaf.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(across,along,normal));
      leaf.scale.set(upper?.069:.057,length/2,.012); leaf.renderOrder=3;
      const rim = BK(new THREE.TorusGeometry(1,.032,5,32),toon(0x7cabc5),center.x,center.y,center.z);
      rim.quaternion.copy(leaf.quaternion); rim.scale.set(leaf.scale.x,length/2,.038);
    }
  } else if (GI.back === 'dn_back') {
    const segs = [[0.1, -0.02, 0.105], [0.05, -0.12, 0.085], [0.0, -0.21, 0.062], [-0.03, -0.29, 0.04]];
    segs.forEach(([y, z, r], i) => { BK(new THREE.SphereGeometry(r, 12, 10), toon(GL.back), 0, tc - 0.18 + y, bz + z, true).scale.set(1, 0.9, 1.5); if (i < 3) { const sp = BK(new THREE.ConeGeometry(0.03, 0.08, 4), toon(0xffd23f), 0, tc - 0.18 + y + r * 0.95, bz + z - 0.01, true); sp.scale.x = 0.5; } });
  } else if (GI.back === 'po_back') {   // baton across the back
    const bt = BK(new THREE.CapsuleGeometry(0.024, 0.44, 3, 8), toon(GL.back), 0, tc + 0.05, bz - 0.055, true); bt.rotation.z = -0.6 * h;
    const hd2 = BK(new THREE.CapsuleGeometry(0.02, 0.08, 3, 6), toon(GL.back), Math.sin(0.6 * h) * 0.13 + 0.05 * h, tc + 0.05 + Math.cos(0.6) * 0.13 - 0.04, bz - 0.055, true); hd2.rotation.z = 0.95 * h; strapX(0x16181f);
  } else if (GI.back === 'fa_back') {   // butterfly wings: two large upper, two small lower, white dots
    const outline = new THREE.Shape();
    outline.moveTo(0, .08);
    outline.bezierCurveTo(.18, .34, .64, .70, .95, .65);
    outline.bezierCurveTo(1.03, .60, .96, .24, .79, .11);
    outline.quadraticCurveTo(.71, .045, .62, .02);
    outline.bezierCurveTo(.80, -.10, .72, -.28, .62, -.29);
    outline.bezierCurveTo(.48, -.50, .23, -.40, 0, -.08);
    outline.closePath();

    // Both membranes meet along the straight inner edge. Their markings follow
    // the membrane UVs so the veins stay joined while the wings fold back.
    const pattern = canvasTex(256, 256, (g, w, ht) => {
      g.setTransform(w, 0, 0, -ht / 1.2, 0, ht * .70 / 1.2);
      const dye = g.createLinearGradient(0, -.28, .16, .46);
      dye.addColorStop(0, '#ff9fd6');
      dye.addColorStop(.44, '#ad9bea');
      dye.addColorStop(1, '#' + GL.back.toString(16).padStart(6, '0'));
      g.fillStyle = dye;
      g.fillRect(0, -.50, 1, 1.2);
      g.strokeStyle = '#524374';
      g.lineWidth = .018;
      for (const [cx, cy, x, y] of [[.34,.28,.93,.60],[.27,.04,.83,.21],[.33,-.03,.62,.02],[.23,-.16,.57,-.31]]) {
        g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(cx, cy, x, y); g.stroke();
      }
      g.beginPath();
      for (const [i, v] of outline.getPoints(12).entries()) {
        if (i === 0) g.moveTo(v.x, v.y); else g.lineTo(v.x, v.y);
      }
      g.closePath(); g.lineWidth = .041; g.stroke();
      g.fillStyle = '#fff2dc';
      for (const [x, y, r] of [[.85,.51,.041],[.87,.38,.029],[.52,-.25,.031]]) {
        g.beginPath(); g.ellipse(x, y, r, r * .73, .48, 0, Math.PI * 2); g.fill();
      }
    });
    const membrane = toon(0xffffff, {map: pattern, side: THREE.DoubleSide});
    const y = Math.min(tc + .055, head.position.y - .34 * P.head * P.sq[1] - .015);
    const rootZ = -chestZ(0, y);
    const span = .53 * P.head * P.sq[0];
    for (const side of [-1, 1]) {
      const geo = new THREE.ExtrudeGeometry(outline, {depth: .012, bevelEnabled: false, curveSegments: 14});
      const pos = geo.attributes.position, uv = geo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const u = pos.getX(i), v = pos.getY(i);
        uv.setXY(i, u, (v + .50) / 1.2);
        pos.setXYZ(i, side * u * span, v * .40, -u * .24 - pos.getZ(i));
      }
      geo.computeVertexNormals();
      BK(geo, membrane, 0, y, rootZ);
    }
  } else if (GI.back === 'pk_back') {   // witch's broom
    const bg2 = new THREE.Group(); bg2.position.set(0, tc + 0.04, bz - 0.06); bg2.rotation.z = -0.6 * h; backG.add(bg2);
    add(new THREE.CylinderGeometry(0.014, 0.014, 0.62, 6), toon(GL.back), 0, 0.06, 0, bg2); add(new THREE.ConeGeometry(0.085, 0.24, 10), toon(0xe0b84a), 0, -0.33, 0, bg2).rotation.x = 0; noOL(add(new THREE.CylinderGeometry(0.045, 0.05, 0.035, 10), toon(0xc22a3a), 0, -0.24, 0, bg2)); strapX(0x5a3d22);
  }
  // ---- smaller sets: thief, doctor, boxer, knight, Tet, football, student, ice, hunter, idol
  const boxAt = (w, hh, col, x, y, lift) => decal(new THREE.BoxGeometry(w, hh, 0.012), toon(col), x, y, lift);
  if (GI.shirt === 'th_shirt') { const bk = toon(0x23232b); for (const dy of [0.17, 0.09, 0.01, -0.07]) hoop(tc + dy, 0.026, bk); }
  else if (GI.shirt === 'dc_shirt') { boxAt(0.035, 0.1, 0xe0303a, 0.12 * tx * -h, tc + 0.09, 0.006); boxAt(0.1, 0.035, 0xe0303a, 0.12 * tx * -h, tc + 0.09, 0.007); boxAt(0.09, 0.07, 0xdfe5ee, 0.12 * tx * h, tc - 0.04, 0.006); seam(0, cy - 0.04, 0, tc - 0.11, 0.006, toon(0xc9d2e0)); for (const dy of [0.1, 0.03, -0.04]) decal(new THREE.SphereGeometry(0.014, 8, 6), toon(0x9aa5b8), 0.03 * tx, tc + dy, 0.004); }
  else if (GI.shirt === 'kn_shirt') { const dk4 = toon(0x6a7386); hoop(tc + 0.19, 0.016, dk4); hoop(tc - 0.11, 0.022, dk4); boxAt(0.045, 0.19, 0x3f6fd9, 0, tc + 0.04, 0.006); boxAt(0.15, 0.045, 0x3f6fd9, 0, tc + 0.075, 0.007); for (const sd of [-1, 1]) { const sp = U(new THREE.SphereGeometry(0.085, 12, 8), toon(GL.shirt), sd * 0.215 * tx, tc + 0.19, 0); sp.scale.set(1.15, 0.6, 1.15); } }
  else if (GI.shirt === 'tt_shirt') { for (const [x, dy] of [[-0.12, 0.1], [0.13, 0.05], [-0.04, 0.0], [0.08, -0.06], [-0.16, -0.05], [0.2, 0.13], [-0.21, 0.07]]) { decal(new THREE.CircleGeometry(0.034, 16), basic(0xf2c230), x * tx, tc + dy, 0.006); decal(new THREE.PlaneGeometry(0.016, 0.016), basic(0xc22a3a), x * tx, tc + dy, 0.009); }
    seam(-0.02 * tx, cy - 0.03, 0.13 * tx * -h, tc + 0.12, 0.008, gold); for (const k of [0, 1, 2]) decal(new THREE.SphereGeometry(0.016, 8, 6), gold, (0.02 + k * 0.045) * tx * -h, cy - 0.05 - k * 0.045, 0.006); hoop(tc - 0.115, 0.014, gold); }
  else if (GI.shirt === 'fb_shirt') { const wh = toon(0xffffff); for (const x of [-0.19, -0.095, 0, 0.095, 0.19]) seam(x * tx, cy - 0.01 - Math.abs(x) * 0.25, x * tx * 0.95, tc - 0.11, 0.016, wh); hoop(tc + 0.2, 0.014, wh); }
  else if (GI.shirt === 'st_shirt') { boxAt(0.08, 0.075, 0xe6ecf5, 0.12 * tx * h, tc + 0.07, 0.005); boxAt(0.05, 0.05, 0x3f6fd9, 0.12 * tx * h, tc + 0.075, 0.009); seam(0, cy - 0.04, 0, tc - 0.11, 0.006, toon(0xc9d2e0)); for (const dy of [0.09, 0.02, -0.05]) decal(new THREE.SphereGeometry(0.013, 8, 6), toon(0x9aa5b8), 0, tc + dy, 0.006); hoop(tc - 0.115, 0.012, toon(0x3f6fd9)); }
  else if (GI.shirt === 'ic_shirt') { for (const [x, dy, r] of [[-0.11, 0.11, 0.04], [0.11, 0.06, 0.05], [-0.02, -0.02, 0.036], [0.19, -0.04, 0.03], [-0.19, -0.03, 0.036]]) { decal(new THREE.CircleGeometry(r, 6), basic(0xffffff), x * tx, tc + dy, 0.006); decal(new THREE.CircleGeometry(r * 0.45, 6), basic(0x7fe3ff), x * tx, tc + dy, 0.009).rotateZ(Math.PI / 6); } hoop(tc - 0.115, 0.016, toon(0x7fe3ff)); hoop(tc + 0.2, 0.014, toon(0xffffff)); }
  if (GI.back === 'th_back') {   // sack over the shoulder
    BK(new THREE.SphereGeometry(0.17, 14, 12), toon(GL.back), 0.03 * h, tc - 0.01, bz - 0.1, true).scale.set(1, 1.15, 0.85); BK(new THREE.CylinderGeometry(0.03, 0.06, 0.08, 8), toon(GL.back), 0.03 * h, tc + 0.2, bz - 0.09, true); BK(new THREE.TorusGeometry(0.05, 0.012, 5, 14), toon(0x7a5230), 0.03 * h, tc + 0.165, bz - 0.09).rotation.x = Math.PI / 2;
    BK(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 14), gold, 0.03 * h, tc + 0.0, bz - 0.245).rotation.x = Math.PI / 2; strapX(0x7a5230);
  } else if (GI.back === 'kn_back') {   // round shield with a rim and a cross
    const sh2 = BK(new THREE.CylinderGeometry(0.2, 0.2, 0.035, 26), toon(GL.back), 0, tc + 0.04, bz - 0.06, true); sh2.rotation.x = Math.PI / 2;
    BK(new THREE.TorusGeometry(0.2, 0.018, 6, 28), toon(0xc9d2e0), 0, tc + 0.04, bz - 0.07); BK(new THREE.BoxGeometry(0.04, 0.3, 0.012), toon(0xffffff), 0, tc + 0.04, bz - 0.082); BK(new THREE.BoxGeometry(0.3, 0.04, 0.012), toon(0xffffff), 0, tc + 0.06, bz - 0.083); BK(new THREE.SphereGeometry(0.03, 10, 8), gold, 0, tc + 0.06, bz - 0.09); strapX(0x5a3d22);
  } else if (GI.back === 'tt_back') {   // peach-blossom branch
    const y=tc+.018, z=-chestZ(0,y);
    const stem = new THREE.Group(); stem.position.set(0,y,z-.007); backG.add(stem); stem.userData.fitStem = true;
    const at=(x,dy,dz)=>{
      const section=1-(x/(.34*P.head*P.sq[0]+.035))**2-((y+dy-head.position.y)/(.34*P.head*P.sq[1]+.035))**2;
      if(section>0) dz=Math.min(dz,-(.34*P.head*P.sq[2]+.035)*Math.sqrt(section)-stem.position.z-.016);
      return new THREE.Vector3(x*h,dy,dz);
    };
    const nodes=[at(-.055,-.09,.01),at(0,0,0),at(.13,.16,-.028),at(.28,.34,-.09),at(.38,.54,-.16),at(.47,.71,-.19)];
    const shoot=(a,b,base,tip)=>{
      const d=b.clone().sub(a),mid=a.clone().lerp(b,.5);
      const piece=add(new THREE.CylinderGeometry(tip,base,d.length()+.009,8),toon(0x73482e),mid.x,mid.y,mid.z,stem);
      piece.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize()); noOL(piece);
    };
    for(let j=1;j<nodes.length;j++)shoot(nodes[j-1],nodes[j],.019-j*.0018,.017-j*.0018);
    for(const [from,x,y,z] of [[2,.09,.26,-.069],[2,.23,.22,-.061],[3,.22,.44,-.11],[3,.40,.40,-.13],[4,.50,.56,-.17],[4,.34,.64,-.18],[5,.47,.73,-.20]]){
      const tip=at(x,y,z);shoot(nodes[from],tip,.011,.006);
      for(let k=0;k<5;k++){
        const a=k*Math.PI*2/5;
        noOL(add(new THREE.SphereGeometry(.024,9,7),toon(GL.back),tip.x+Math.sin(a)*.022,tip.y+Math.cos(a)*.022,tip.z,stem)).scale.z=.55;
      }
      noOL(add(new THREE.SphereGeometry(.014,8,6),toon(0xffcf55),tip.x,tip.y,tip.z-.009,stem));
    }
    // The sash passes over the stem at its first joint and follows the jersey round the chest.
    const mkSash=(slopeAbs,lift,proud)=>{ const sash=[],triangles=[],slope=slopeAbs*h;   // pz02: the sash as a function (slope, lift of its back half, extra stand-off)
    for(let j=0;j<=40;j++){
      const a=j*Math.PI/20;
      for(const edge of [-.072,.072]){
        const x=Math.sin(a)*Math.cos(slope)*Math.cos(edge)-Math.sin(slope)*Math.sin(edge);
        const dy=Math.sin(a)*Math.sin(slope)*Math.cos(edge)+Math.cos(slope)*Math.sin(edge);
        const dyShirt=.018*Math.cos(a)**2+lift*Math.max(0,Math.cos(a))**2;
        const section=Math.sqrt(Math.max(.001,1-x*x-(dy+dyShirt/(.27*ty))**2));
        const front=Math.cos(a)>=0?-1:1;
        const z=front*(.27*tz*section+.004+proud+.026*Math.max(0,Math.cos(a))**12);
        sash.push(.27*tx*x,tc+.27*ty*dy+dyShirt,z);
      }
      if(j){const n=j*2;triangles.push(n-2,n-1,n,n,n-1,n+1);}
    }
    const ribbon=new THREE.BufferGeometry();ribbon.setAttribute('position',new THREE.Float32BufferAttribute(sash,3));
    ribbon.setIndex(triangles);ribbon.computeVertexNormals(); return ribbon; };
    { const sm = BK(mkSash(.63,0,0),toon(0xaf3848,{side:THREE.DoubleSide}),0,0,0); sm.userData.fitSash = true; sm.userData.fitSashMake = mkSash; }   // pose round: the fit sees the usual sash; final place / shape at the end of the gear fit
  } else if (GI.back === 'st_back') {   // school bag
    BK(new THREE.BoxGeometry(0.3, 0.26, 0.12), toon(GL.back), 0, tc + 0.02, bz - 0.07, true); BK(new THREE.BoxGeometry(0.31, 0.11, 0.125), toon(shadeHex(GL.back, -0.25)), 0, tc + 0.1, bz - 0.072); BK(new THREE.BoxGeometry(0.05, 0.05, 0.02), toon(0xffd23f), 0, tc + 0.05, bz - 0.137);
    for (const sd of [-1, 1]) { const stp = BK(new THREE.TorusGeometry(0.272, 0.014, 6, 24), toon(shadeHex(GL.back, -0.3)), sd * 0.105, tc + 0.02, 0); stp.rotation.y = Math.PI / 2; stp.scale.set(tz * 1.02, ty * 0.96, 1); }
  } else if (GI.back === 'ic_back') { const wingY = clamp(head.position.y - .34 * P.head * P.sq[1] - tc + .03, .035, .11); for (const sd of [-1, 1]) { const w = fan(GL.back, 0xffffff, sd, 5, 0.6, 0.085, wingY); w.traverse((o) => { if (o.isMesh) { o.material = basic(o.material.color.getHex(), { transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide }); o.renderOrder = 3; } }); } }
  else if (GI.back === 'hu_back') {   // quiver with three arrows
    const qv = new THREE.Group(); qv.position.set(0, tc + .022, bz - .07); qv.rotation.z = -(c.id === 'hamster' ? .70 : .50) * h; backG.add(qv);
    add(new THREE.CylinderGeometry(0.065, 0.05, 0.38, 12), toon(GL.back), 0, 0, 0, qv); noOL(add(new THREE.TorusGeometry(0.066, 0.01, 5, 14), gold, 0, 0.17, 0, qv)).rotation.x = Math.PI / 2;
    for (const [x, z] of [[-0.03, 0], [0.03, 0.01], [0, -0.03]]) { noOL(add(new THREE.CylinderGeometry(0.006, 0.006, 0.26, 5), toon(0xe6d2a8), x, 0.3, z, qv)); noOL(add(new THREE.ConeGeometry(0.03, 0.09, 4), toon(0xd9483b), x, 0.4, z, qv)).scale.z = 0.3; }
    strapX(0x5a3d22);
  }
  // Pull the rear arc of each existing strap over the item it carries.
  function fitStraps(pieces) {
    const straps = backG.children.filter(o=>o.geometry?.type==='TorusGeometry' && o.geometry.parameters.radius>.25);
    if (!straps.length || !pieces.length) return;
    backG.updateWorldMatrix(true,true);
    const inv=backG.matrixWorld.clone().invert(), mat=new THREE.Matrix4(), p=new THREE.Vector3();
    for (const strap of straps) {
      const x=strap.position.x, y=tc+.02, skin=-chestZ(x,y);
      let best=Infinity, target=null;
      for(const piece of pieces)piece.traverse(o=>{
        if(!o.isMesh || o.userData.isOutline)return;
        mat.multiplyMatrices(inv,o.matrixWorld);
        const pos=o.geometry.attributes.position;
        for(let j=0;j<pos.count;j++){
          p.fromBufferAttribute(pos,j).applyMatrix4(mat);
          if(p.z>skin+.018)continue;
          const score=(p.x-x)**2+(p.y-y)**2+.025*(p.z-skin);
          if(score<best){best=score;target=p.clone();}
        }
      });
      if (!target) continue;
      mat.multiplyMatrices(inv,strap.matrixWorld);const undo=mat.clone().invert(),pos=strap.geometry.attributes.position;
      const rear=strap.geometry.parameters.radius*(Math.abs(strap.rotation.y-Math.PI/2)<.01?strap.scale.x:strap.scale.y);
      for(let j=0;j<pos.count;j++){
        p.fromBufferAttribute(pos,j).applyMatrix4(mat);
        const weight=THREE.MathUtils.smoothstep(-p.z/rear,.42,1);
        p.x+=(target.x-x)*weight;p.y+=(target.y-y)*weight;p.z+=(target.z-.003+rear)*weight;
        p.applyMatrix4(undo);pos.setXYZ(j,p.x,p.y,p.z);
      }
      strap.geometry.computeVertexNormals();strap.geometry.computeBoundingSphere();
      // Keep the visible front half of the sling outside the torso surface.
      // The rear half is fitted to the carried item above, so only the chest
      // side needs this clearance pass.
      const strapToBack = new THREE.Matrix4().multiplyMatrices(inv, strap.matrixWorld);
      const backToStrap = strapToBack.clone().invert();
      const strapPos = strap.geometry.attributes.position;
      for (let j = 0; j < strapPos.count; j++) {
        p.fromBufferAttribute(strapPos, j).applyMatrix4(strapToBack);
        if (p.z > 0) p.z = Math.max(p.z, chestZ(p.x, p.y) + 0.012);
        p.applyMatrix4(backToStrap);
        strapPos.setXYZ(j, p.x, p.y, p.z);
      }
      strap.geometry.computeVertexNormals();
      strap.geometry.computeBoundingSphere();
    }
  }
  const wing = ['b_wings','an_back','dm_back','ic_back'].includes(GI.back);
  const pack = GI.back === 'pr_back' || GI.back === 'st_back';
  if (wing || pack || GI.back === 'rk_back' || GI.back === 'sm_back') {
    const payload = new THREE.Group();
    payload.name = 'mountedPayload';
    payload.position.set(0, tc, bz);
    for (const part of backG.children.slice()) {
      if (part.geometry?.type === 'TorusGeometry' && part.geometry.parameters.radius > .25) continue;
      part.position.sub(payload.position);
      payload.add(part);
    }
    backG.add(payload);
    if (wing) {
      const span = new THREE.Box3().setFromObject(payload).getSize(new THREE.Vector3()).x;
      const headWidth = .68 * P.head * P.sq[0];
      payload.scale.x = clamp(headWidth * 1.52 / span, 1.10, 2.05);
      payload.rotation.x = -.32;
    } else if (pack) {
      payload.scale.y = .83;
      payload.position.y += .025;
    }

    // Hold the mounting height at the shoulder blades and fit the depth to the nape.
    backG.updateWorldMatrix(true, true);
    const inv = backG.matrixWorld.clone().invert(), matrix = new THREE.Matrix4(), v = new THREE.Vector3();
    const radius = P.sq.map(s => .34 * P.head * s + .034);
    let outset = 0;
    payload.traverse(o => {
      if (!o.isMesh) return;
      matrix.multiplyMatrices(inv, o.matrixWorld);
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos,i).applyMatrix4(matrix);
        const section = 1 - (v.x/radius[0])**2 - ((v.y-head.position.y)/radius[1])**2;
        if (section > 0) outset = Math.max(outset, v.z + radius[2]*Math.sqrt(section));
      }
    });
    payload.position.z -= outset;
    payload.updateWorldMatrix(true, true);
    if (wing) {
      // Curve the roots into the shirt, keeping the outer feathers in their fitted pose.
      const p=new THREE.Vector3(), toBack=backG.matrixWorld.clone().invert();
      payload.traverse(o=>{
        if(!o.isMesh)return;
        const mat=new THREE.Matrix4().multiplyMatrices(toBack,o.matrixWorld), undo=mat.clone().invert();
        const pos=o.geometry.attributes.position;
        for(let j=0;j<pos.count;j++){
          p.fromBufferAttribute(pos,j).applyMatrix4(mat);
          const rootWeight=(1-THREE.MathUtils.smoothstep(Math.abs(p.x),.09,.29))*
            (1-THREE.MathUtils.smoothstep(Math.abs(p.y-tc-.055),.035,.14));
          const section=1-(p.x/radius[0])**2-((p.y-head.position.y)/radius[1])**2;
          const shirt=-chestZ(p.x,p.y)+.008;
          const limit=section>0 ? Math.min(shirt,-radius[2]*Math.sqrt(section)) : shirt;
          p.z+=Math.max(0,limit-p.z)*rootWeight;
          p.applyMatrix4(undo);pos.setXYZ(j,p.x,p.y,p.z);
        }
        o.geometry.computeVertexNormals();o.geometry.computeBoundingSphere();
      });
    } else fitStraps([payload]);
    if (GI.back === 'dm_back') {
      const mountY = Math.min(tc + .055, head.position.y - .34 * P.head * P.sq[1] - .02);
      BK(new THREE.SphereGeometry(.075, 14, 10), toon(GL.back), 0, mountY, -chestZ(0,mountY)-.035, true).scale.set(.9,1,.45);
    } else if (GI.back === 'ic_back') {
      const mountY = Math.min(tc + .055, head.position.y - .34 * P.head * P.sq[1] - .02);
      const clasp = BK(new THREE.OctahedronGeometry(.07), toon(GL.back), 0, mountY, -chestZ(0,mountY)-.035, true);
      clasp.scale.set(.8,1.15,.45);
    }
  }
  // Lower rigid back pieces only as far as needed to clear this character's nape.
  // The straps stay against the shirt. The skull and the carrier share chest space at rest.
  if (['b_pack','as_back','cb_back','ch_back','th_back','kn_back'].includes(GI.back)) {
    const pieces = backG.children.filter(o => !o.userData.fitStrap && !(o.geometry?.type === 'TorusGeometry' && o.geometry.parameters.radius > .25));
    const radius = P.sq.map(s => .34 * P.head * s + .028);
    const point = new THREE.Vector3(), matrix = new THREE.Matrix4();
    backG.updateWorldMatrix(true, true);
    const toBack = backG.matrixWorld.clone().invert();
    let drop = 0;
    for (const piece of pieces) piece.traverse(o => {
      if (!o.isMesh || o.userData.isOutline) return;
      matrix.multiplyMatrices(toBack, o.matrixWorld);
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        point.fromBufferAttribute(pos, i).applyMatrix4(matrix);
        const section = 1 - (point.x / radius[0]) ** 2 - (point.z / radius[2]) ** 2;
        if (section > 0 && point.y < head.position.y + radius[1] * Math.sqrt(section)) {
          drop = Math.max(drop, point.y - head.position.y + radius[1] * Math.sqrt(section));
        }
      }
    });
    for (const piece of pieces) piece.position.y -= drop;
    if (GI.back === 'as_back') {
      // Head clearance can push short characters' gear below their shoe line.
      root.updateWorldMatrix(true, true);
      const feetBox = new THREE.Box3();
      for (const foot of feet) feetBox.expandByObject(foot);
      let gearMinY = Infinity;
      for (const piece of pieces) gearMinY = Math.min(gearMinY, new THREE.Box3().setFromObject(piece).min.y);
      const lift = Math.max(0, feetBox.min.y + 0.002 - gearMinY);
      if (lift > 0) for (const part of backG.children) part.position.y += lift;
    }
    if (['as_back','b_pack','cb_back','ch_back','kn_back','th_back'].includes(GI.back)) fitStraps(pieces);
  }
  if (finishSwordSling) finishSwordSling();
  // Long equipment hangs from its keeper. Its upper end angles away from the
  // occiput, while the strap remains fitted to the chest and follows the rig.
  if (['po_back','hu_back','pk_back','dt_back','dv_back','rb_back'].includes(GI.back)) {
    const payload = backG.children.filter(o => !(o.geometry?.type === 'TorusGeometry' && o.geometry.parameters.radius > .25));
    const carrier = new THREE.Group();
    carrier.position.set(0, tc, bz - .06); backG.add(carrier);
    for (const part of payload) { part.position.sub(carrier.position); carrier.add(part); }
    carrier.rotation.x = -.48;
    if (c.id === 'fox' && ['dt_back','po_back'].includes(GI.back)) {
      carrier.position.x += .045 * h;
      carrier.rotation.z = -.17 * h;
    }
    // Find the shirt surface behind the lowest corner of the tilted equipment.
    // Work in the torso parent's coordinates, before merging the rigid meshes.
    carrier.updateWorldMatrix(true,true);
    const inv=new THREE.Matrix4().copy(backG.matrixWorld).invert(), transform=new THREE.Matrix4(), v=new THREE.Vector3();
    let outset=0;
    carrier.traverse(o=>{
      if (!o.isMesh||o.userData.isOutline) return;
      const p=o.geometry.attributes.position;transform.multiplyMatrices(inv,o.matrixWorld);
      for (let i=0;i<p.count;i++) {
        v.fromBufferAttribute(p,i).applyMatrix4(transform);
        const section=1-(v.x/(.27*tx))**2-((v.y-tc)/(.27*ty))**2;
        if(section>0) outset=Math.max(outset,v.z+.27*tz*Math.sqrt(section));
      }
    });
    carrier.position.z-=outset;
    // The air tank already owns its sling geometry. Fitting the complete ring to
    // the tank pulls the rear arc through the torso and native tail.
    if (GI.back !== 'dv_back') fitStraps([carrier]);
  }
  const headGear = setHead ? buildHeadGear(setHead[0], GL.head, setHead[1], P, fy, V.gearAt, GI) : GI.head === 'h_band' ? buildHeadGear('bandana', GL.head, 0xffffff, P, fy, V.gearAt) : GI.head === 'h_focus' ? buildHeadGear('visor', GL.head, 0xffffff, P, fy, V.gearAt)
    : GI.head === 'h_pro' ? buildHeadGear('crown', GL.head, 0xfff3c4, P, fy, V.gearAt) : buildHeadGear(V.gear, teamColor, V.accent, P, fy, V.gearAt); hs.add(headGear);
  // a hat that covers the crown has short ears under it (they used to poke through its side); long ears and floppy ears stay out.
  // The unicorn's horn goes under the closed hats too, and keeps poking through the brimmed ones.
  if (GI.head) { const hk = setHead ? setHead[0] : GI.head === 'h_focus' ? 'visor' : GI.head === 'h_pro' ? 'crown' : 'bandana';
    const cover = ['visor', 'ninja', 'straw', 'tricorn', 'wizard', 'cowboy', 'chef', 'beanie', 'kabuto', 'police', 'pumpkin', 'hero', 'turban', 'dino', 'pad', 'robot', 'deer'].includes(hk);
    if (fittedFrogHat) {
      headGear.scale.set(0.90, 1, 0.90);
      const deep = ['beanie', 'robot', 'pumpkin', 'dino', 'turban', 'deer', 'hero', 'pad', 'ninja'].includes(hk);
      headGear.position.set(0, deep ? 0.17 : 0.11, -0.075); if (frogBandTop) { headGear.scale.set(frogSeat[3], 1, frogSeat[3]); headGear.position.set(0, frogSeat[1] - (hk === 'flowers' ? 0.005 : 0), frogSeat[2]); }
    } else if (frogBand) { headGear.scale.set(0.72, 1, 0.72); headGear.position.set(0, 0.075, -0.085); headGear.rotation.x -= 0.32;
    } else if (hk === 'police' && P.wool) headGear.position.y += 0.045;
    else if (P.wool && ['visor', 'ninja', 'hero', 'robot'].includes(hk)) headGear.scale.multiplyScalar(1.045);   /* p148: wool puffs stay under the shell */
    else if (P.wool && ['bandana', 'antenna', 'mirror', 'horns', 'flowers'].includes(hk)) { headGear.scale.x *= ['antenna', 'mirror', 'horns', 'bandana'].includes(hk) ? 1.12 : 1.07; if (hk === 'flowers') headGear.scale.z *= 1.07; else { headGear.scale.z *= 1.0 + (hk === 'bandana' ? 0.02 : 0); headGear.position.z += (0.006 + (hk === 'bandana' ? 0.004 : 0)) * P.sq[2]; } }   /* p158: bands lie on the wool */   /* p187 */   /* p192 */
    if (cover && c.ear !== 'bunny' && c.ear !== 'floppy' && c.id !== 'koala') for (const e of earAll) e.visible = false;   /* p170 */   /* round 7b: the chef hat hid the bunny's ears */
    if (['chef', 'pumpkin', 'beanie', 'turban', 'dino', 'visor', 'ninja', 'hero', 'robot', 'pad'].includes(hk) && c.id !== 'unicorn' /* p191 */) for (const h of hornParts) h.visible = false;   // round 4: not in the glass bubble any more (the bubble is made tall enough)   // the unicorn's horn: under closed hats and inside the glass bubble
    if (cover) for (const m of maneTop.concat(markTop)) m.visible = false;
    if (hk === 'royal' && c.id === 'duck') for (const m of markTop) m.visible = false;   /* p160: the duck's curl goes under the velvet cap (for all characters it also hid the penguin's side tufts and the koala's twig) */
    if (hk === 'crown' || hk === 'royal') { if (c.id === 'unicorn') { /* p171: normal size, seated behind the horn by the fit pass */ if (GI.head === 'ic_head') headGear.traverse((o) => { if (o.isGroup && o.position.y === 0.84 && o.rotation.x === -0.1) { o.scale.y *= 1.3; o.scale.x *= 1.1; o.scale.z *= 1.1; } }); } else if (P.eye === 'frog') { headGear.scale.set(0.8, 1.45, 0.8); headGear.position.y -= hk === 'royal' ? 0.035 : 0.045; } }   // fit 2026-11-22: seated on the head (it hovered 3-4 cm)   // crown: wide enough to ring the horn; tall and narrow between the frog's eyes
    if (hk === 'mohawk') for (const m of maneAll) m.visible = false; }   // a mohawk takes the place of the mane down the back of the head   // top locks of the mane, hair tuft, crest, curl, leaf sprig: under the hat
  const wristGear = [];
  // back / tails
  const back = -0.26 * tz;
  // segmented tail: joints at the hips, each segment tapers r0 -> r1 along its local +y; rx = bend from the previous one.
  // Each segment is an ellipsoid overlapping the next (reads as one smooth tapered tail) with its own
  // constant-thickness outline (the shared outline helper scales uniformly and bulges on long thin parts).
  const tailJoints = [];
  let stubTail = null;   // cone / puff tail mesh (fit pass)
  const nativeWings = [];
  const TAIL_GEO = new THREE.SphereGeometry(1, 16, 10);
  function ellip(parent, y, a, b, c, mat) {
    const e = new THREE.Mesh(TAIL_GEO, mat); e.position.y = y; e.scale.set(a, b, c); e.userData.noOutline = true; parent.add(e);
    const T = 0.016, o = new THREE.Mesh(TAIL_GEO, OUTLINE);
    o.scale.set(1 + T / a, 1 + T / b, 1 + T / c); o.userData.noOutline = true; o.userData.isOutline = true; e.add(o);
    return e;
  }
  function tailChain(y, z, segs, mat, deco) {
    let parent = new THREE.Group(); parent.position.set(0, y, z); upH.add(parent);
    let off = 0;
    segs.forEach((sg, i) => {
      const g = new THREE.Group(); g.position.y = off; g.rotation.x = sg.rx; parent.add(g);
      const m = sg.mat || mat, r = (sg.r0 + sg.r1) / 2, fl = sg.flat || 1;
      const half = sg.len * 0.62 + r * 0.9;   // generous overlap: neighbours blend into one tapered shape, not beads
      const tailMesh = ellip(g, sg.len * 0.5, r * fl, sg.cone ? sg.len * 0.75 : half, r / fl, m);
      if (c.id === 'otter') tailMesh.userData.collisionRole = 'native-tail';
      const rec = { g, len: sg.len, r0: sg.r0, r1: sg.r1, rx: sg.rx, k: (i + 1) / segs.length, ec: sg.len * 0.5, eh: sg.cone ? sg.len * 0.75 : half, ea: r * fl, eb: r / fl };   // ec / eh / ea / eb: the segment's ellipsoid (fit pass)
      if (deco) deco(rec, i);
      tailJoints.push(rec);
      parent = g; off = sg.len * (sg.fluff ? 0.62 : 0.72);
    });
  }
  if (c.id === 'dragon') {
    for (let i = 0; i < 4; i++) { const sp = U(new THREE.ConeGeometry(0.05, 0.13, 4), toon(V.fin || 0xffd23f), 0, tc + 0.25 - i * 0.14, back - 0.02 + i * 0.01); sp.rotation.x = -0.6; }
    const coverWings = ['b_wings','ry_back','hr_back','wz_back','fa_back','an_back','dm_back','be_back','ic_back'].includes(GI.back);
    if (!coverWings) for (const s of [-1, 1]) { const wing = U(new THREE.ConeGeometry(0.2, 0.42, 3), toon(V.fin || 0x5cb874), s * 0.32, tc + 0.22, back); wing.rotation.set(0.5, 0, -s * 1.05); wing.scale.z = 0.22; wing.userData.fitWingSide = s; nativeWings.push(wing);
      if (DRAGON_WING_LEAN) { const b0 = new THREE.Vector3(0, -0.21, 0).applyEuler(wing.rotation); wing.rotation.x -= DRAGON_WING_LEAN; wing.position.add(b0).sub(new THREE.Vector3(0, -0.21, 0).applyEuler(wing.rotation)); } }   // lean back about the base centre: the wing corner was 4 cm inside the back of the head
  }
  // The wearable dinosaur tail covers the natural tail from the hips to the tip.
  if (GI.back !== 'dn_back') {
    if (c.id === 'dragon') {
      // dragon tail: thick tapering chain with golden spikes along the top
      tailChain(0.3, back - 0.04, [
        { len: 0.17, r0: 0.095, r1: 0.08, rx: -1.3 }, { len: 0.17, r0: 0.08, r1: 0.06, rx: 0.15 },
        { len: 0.15, r0: 0.06, r1: 0.04, rx: 0.2 }, { len: 0.13, r0: 0.04, r1: 0.016, rx: 0.25, cone: true },
      ], mBody, (seg, i) => { const sp = add(new THREE.ConeGeometry(0.03 - i * 0.004, 0.075, 6), toon(V.fin || 0xffd23f), 0, seg.len * 0.5, -seg.r0 * 0.85, seg.g); sp.rotation.x = -0.5; });
    } else if (c.tail === 'fox') {   // big fluffy brush tail that swells, then a white tip
      const lowF = TAIL_AUTO_LOWER && GI.back ? 1 : 0;   // original: lowered under any back item; now only if TAIL_AUTO_LOWER
      tailChain(0.4, back - 0.02, [
        { len: 0.1, r0: 0.07, r1: 0.1, rx: -1.0 - lowF * 0.85, fluff: true }, { len: 0.12, r0: 0.11, r1: 0.13, rx: 0.3, fluff: true },
        { len: 0.12, r0: 0.13, r1: 0.11, rx: 0.3, fluff: true }, { len: 0.1, r0: 0.1, r1: 0.06, rx: 0.25, fluff: true, mat: mBelly },
      ], mBody);
    } else if (c.id === 'otter') {   // thick, flat rudder tail held low
      tailChain(0.34, back - 0.02, [
        { len: 0.17, r0: 0.085, r1: 0.075, rx: -1.7, flat: 1.25 }, { len: 0.17, r0: 0.075, r1: 0.058, rx: 0.1, flat: 1.35 },
        { len: 0.15, r0: 0.058, r1: 0.032, rx: 0.1, flat: 1.45 }, { len: 0.1, r0: 0.032, r1: 0.014, rx: 0.08, flat: 1.5, cone: true },
      ], mBody);
    } else if (c.tail === 'long') {   // cat / dog / tiger: one smooth S-curve that sways
      const tipMat = c.id === 'dog' ? mBelly : mBody;
      const lowT = TAIL_AUTO_LOWER && GI.back ? 1 : 0;   // original: lowered under any back item; now only if TAIL_AUTO_LOWER
      tailChain(0.38, back - 0.02, [
        { len: 0.11, r0: 0.046, r1: 0.044, rx: -1.15 - lowT * 0.8 }, { len: 0.11, r0: 0.044, r1: 0.042, rx: 0.35 - lowT * 0.1 },
        { len: 0.11, r0: 0.042, r1: 0.04, rx: 0.4 }, { len: 0.1, r0: 0.04, r1: 0.038, rx: 0.35 },
        { len: 0.085, r0: 0.038, r1: 0.032, rx: -0.15, mat: tipMat },
      ], mBody, c.stripes || V.tailRings ? (seg, i) => { if (i < 4) { const r = add(new THREE.TorusGeometry(seg.r0 + 0.003, 0.011, 6, 18), c.stripes ? mDark : toon(shadeHex(c.body, -0.45)), 0, seg.len * 0.55, 0, seg.g); r.rotation.x = Math.PI / 2; noOL(r); } } : null);
    } else if (c.id === 'unicorn') {   // rainbow tail: soft flowing locks
      const cols = [0xff9fd6, 0x9fd8ff, 0xc5a3ff, 0xffe18a, 0x9ef0b8];
      tailChain(0.42, back - 0.02, cols.map((col, i) => ({ len: 0.1, r0: 0.07 - i * 0.008, r1: 0.064 - i * 0.008, rx: i === 0 ? -2.2 : 0.16, fluff: true, mat: toon(col) })), mBody);
    } else if (c.id === 'duck' || c.id === 'penguin') {
      // Keep the duck's native tail at the same hip height as its curled base.
      const tailY = c.id === 'duck' ? 0.44 : 0.36;
      const tailZ = c.id === 'duck' ? back - 0.03 : back - 0.06;
      const t = U(new THREE.ConeGeometry(0.08, 0.14, 6), c.id === 'duck' ? mBody : mDark, 0, tailY, tailZ); t.rotation.x = c.id === 'duck' ? -2.2 : -1.9; t.scale.z = 0.5; stubTail = t;
    } else if (c.tail === 'puff') stubTail = U(new THREE.SphereGeometry(c.id === 'sheep' ? 0.12 : c.id === 'bunny' ? 0.1 : 0.08, 10, 8), c.id === 'panda' ? mDark : c.id === 'sheep' ? toon(0xfdfbf7) : mBelly, 0, 0.36, back - 0.02);
  }

  // ---- arms: shoulder -> upper arm -> elbow -> forearm -> wrist (rest pose hangs down, -y)
  const mkArm = (side) => {
    const sh = new THREE.Group(); sh.position.set(shoulderX * side, shoulderY, 0); up.add(sh);
    const tk = GI.shirt, longSl = tk === 't_comp';   // t_cool: sleeveless; t_comp: long sleeves to the elbow; t_pro: dark cuffs
    add(new THREE.SphereGeometry(0.076, 14, 10), tk === 't_cool' ? limbMat : tk ? mShirt : V.kit === 'sleeves' ? mKit : mShirt, 0, 0, 0, sh);   // sleeve
    if (tk !== 't_cool') { const cuff = add(new THREE.TorusGeometry(0.058, tk === 't_pro' ? 0.016 : 0.012, 6, 18), tk === 't_pro' ? toon(0x2a1f5a) : tk === 't_comp' ? toon(0x7dff9a) : V.kit === 'sleeves' ? mShirt : mKit, 0, longSl ? -0.15 : -0.045, 0, sh); cuff.rotation.x = Math.PI / 2; cuff.scale.setScalar(longSl ? 0.86 : 1); noOL(cuff); }   // sleeve hem
    add(new THREE.CapsuleGeometry(longSl ? 0.049 : 0.046, 0.095, 4, 12), longSl ? mShirt : limbMat, 0, -0.088, 0, sh);              // upper arm
    const el = new THREE.Group(); el.position.set(0, -0.165, 0); sh.add(el);
    add(new THREE.SphereGeometry(0.047, 12, 8), limbMat, 0, 0, 0, el);                          // elbow
    add(new THREE.CapsuleGeometry(0.042, 0.085, 4, 12), P.darkPaws ? pawMat : limbMat, 0, -0.07, 0, el); // forearm
    if (P.armStripes) for (const y of [-0.03, -0.075]) { const r = add(new THREE.TorusGeometry(0.043, 0.01, 4, 12), mDark, 0, y, 0, el); r.rotation.x = Math.PI / 2; noOL(r); }
    const wg = new THREE.Group(); wg.name = 'wristGear'; el.add(wg); wristGear.push(wg);
    const WK = ({ dc_wrist: 'w_band', bx_wrist: 'w_weight', hu_wrist: 'w_pro' })[GI.wrist] || GI.wrist;
    if (WK === 'w_band') {          // thick terry band with a red stripe
      noOL(add(new THREE.CylinderGeometry(0.054, 0.054, 0.05, 16), mWristG, 0, -0.068, 0, wg)); noOL(add(new THREE.CylinderGeometry(0.0555, 0.0555, 0.012, 16), toon(0xe8503a), 0, -0.068, 0, wg));   // round 2: on the forearm, above the wrist joint
    } else if (WK === 'w_weight') {   // heavy training cuff with bolts
      add(new THREE.CylinderGeometry(0.062, 0.062, 0.066, 16), mWristG, 0, -0.066, 0, wg);
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; noOL(add(new THREE.SphereGeometry(0.012, 6, 5), toon(0xffd23f), Math.sin(a) * 0.062, -0.066, Math.cos(a) * 0.062, wg)); }
      for (const y of [-0.035, -0.097]) { const r = add(new THREE.TorusGeometry(0.062, 0.008, 6, 18), toon(0x8a8fa8), 0, y, 0, wg); r.rotation.x = Math.PI / 2; noOL(r); }
    } else if (WK === 'w_pro') {     // forearm sleeve with dark bands
      noOL(add(new THREE.CapsuleGeometry(0.047, 0.03, 4, 12), mWristG, 0, -0.04, 0, wg));
      for (const y of [-0.018, -0.07]) { const r = add(new THREE.TorusGeometry(0.048, 0.009, 6, 18), toon(0x2a1f5a), 0, y, 0, wg); r.rotation.x = Math.PI / 2; noOL(r); }
    } else if (V.wrist === 'double') for (const y of [-0.06, -0.088]) noOL(add(new THREE.CylinderGeometry(0.05, 0.05, 0.016, 14), mWristG || mKit, 0, y, 0, wg));
    else noOL(add(new THREE.CylinderGeometry(0.05, 0.05, V.wrist === 'tape' ? 0.06 : 0.04, 14), mWristG || (V.wrist === 'tape' ? mTrim : mKit), 0, V.wrist === 'tape' ? -0.07 : -0.074, 0, wg));
    const paw = add(new THREE.SphereGeometry(0.06, 14, 12), V.pads ? toon(V.pads) : pawMat, 0, -0.155, 0, el); paw.scale.set(1.05, 1.0, 1.12);
    const wr = new THREE.Group(); wr.position.set(0, -0.155, 0); el.add(wr);
    return { sh, el, wr, paw };
  };
  const F = mkArm(-h), A = mkArm(h);
  const free = F.sh, arm = A.sh, wrist = A.wr;
  wrist.scale.setScalar(1.15);   // a slightly long racket so the smaller players still reach the hit zone
  // racket in the paw, pointing on from the forearm (-y); the butt sticks out a little behind the paw
  add(new THREE.CylinderGeometry(0.021, 0.021, 0.15, 12), gripMat, 0, -0.075, 0, wrist);          // towel grip (fit 2026-11-22: ends at the back of the paw, no longer through the wristband)
  add(new THREE.CylinderGeometry(0.026, 0.024, 0.022, 12), toon(0x2f2f3a), 0, 0, 0, wrist);   // butt cap: ends below the wristbands
  const collar2 = add(new THREE.CylinderGeometry(0.021, 0.024, 0.025, 12), mJersey, 0, -0.16, 0, wrist); noOL(collar2);
  add(new THREE.CylinderGeometry(0.011, 0.008, 0.34, 8), toon(0x3a3a46), 0, -0.34, 0, wrist);   // shaft
  const throat = add(new THREE.ConeGeometry(0.032, 0.09, 8), mJersey, 0, -0.53, 0, wrist); noOL(throat); // T-joint
  // racket head. Gear: r_light = slim teardrop, r_heavy = thick frame with weights at the top, r_pro = black and gold with tinted strings
  const rkS = ({ bc_racket: ['r_light', 'rings', 0xffffff], wn_racket: ['r_light', 'rings', 0xffffff], dv_racket: ['r_light', 'leaf', 0xff7a9a], be_racket: ['r_light', 'rings', 0x23232b], nj_racket: ['r_light', 'guard', 0xc22a3a], pr_racket: ['r_heavy', 'gem', 0xf2c230], cb_racket: ['r_heavy', 'star', 0xf2c230], ch_racket: ['r_heavy', 'rings', 0xc9d2e0], rk_racket: ['r_heavy', 'spikes', 0xc9d2e0], dt_racket: ['r_light', 'guard', 0x5a3d22], po_racket: ['r_heavy', 'star', 0xf2c230], pk_racket: ['r_heavy', 'leaf', 0x4f8f3a], as_racket: ['r_heavy', 'flame', 0xff8a3d], ry_racket: ['r_pro', 'gem', 0xc22a3a], hr_racket: ['r_heavy', 'star', 0xffd23f], wz_racket: ['r_light', 'star', 0xffe18a], rb_racket: ['r_heavy', 'cog', 0x5ad1ff], dn_racket: ['r_heavy', 'teeth', 0xffffff], fa_racket: ['r_light', 'bow', 0xffffff], an_racket: ['r_light', 'wings', 0xffe18a], sm_racket: ['r_pro', 'guard', 0xf2c230], dm_racket: ['r_pro', 'horns', 0xffb84d], kn_racket: ['r_pro', 'guard', 0x3f6fd9], ic_racket: ['r_light', 'gem', 0xffffff] })[GI.racket];   // set rackets: [frame shape, ornament, accent colour]
  const rk = rkS ? rkS[0] : GI.racket, fTube = rk === 'r_light' ? 0.011 : rk === 'r_heavy' ? 0.025 : rk === 'r_pro' ? 0.018 : 0.016, fSx = rk === 'r_light' ? 0.72 : rk === 'r_heavy' ? 0.86 : 0.8, fSy = rk === 'r_light' ? 1.2 : rk === 'r_heavy' ? 1.08 : 1.12;
  const frame = add(new THREE.TorusGeometry(0.15, fTube, 8, 32), toon(rk === 'r_pro' ? 0x23202e : GL.racket !== undefined ? GL.racket : 0x2f2f3a), 0, -0.71, 0, wrist); frame.scale.set(fSx, fSy, 1);   // string face looks forward (toward the net) like a forehand grip
  const paint = add(new THREE.TorusGeometry(0.15, rk === 'r_pro' ? 0.011 : 0.007, 6, 32, Math.PI * (rk === 'r_pro' ? 1.25 : 0.9)), rk === 'r_pro' ? toon(GL.racket) : rk ? mTrim : mJersey, 0, -0.71, 0, wrist); paint.scale.set(fSx * 1.05, fSy * 1.035, 1.12); paint.rotation.set(0, 0, Math.PI * (rk === 'r_pro' ? 0.875 : 1.05)); noOL(paint);
  if (rk === 'r_heavy') for (const sd of [-1, 1]) noOL(add(new THREE.SphereGeometry(0.03, 10, 8), toon(0x3a3a46), sd * 0.085, -0.71 - 0.135, 0, wrist));
  if (rk === 'r_pro') { const gl = add(new THREE.TorusGeometry(0.15, 0.03, 6, 32), new THREE.MeshBasicMaterial({ color: 0xffd76a, transparent: true, opacity: 0.22, depthWrite: false }), 0, -0.71, 0, wrist); gl.scale.set(fSx, fSy, 0.4); noOL(gl); noOL(add(new THREE.CylinderGeometry(0.0125, 0.0095, 0.34, 8), toon(GL.racket), 0, -0.34, 0, wrist)); }
  const strings = add(new THREE.CircleGeometry(0.145, 22), new THREE.MeshBasicMaterial({ map: stringTex, color: rk === 'r_pro' ? 0xffe9a8 : rk === 'r_light' ? 0xd8f3ff : rk === 'r_heavy' ? 0xffd0c8 : 0xffffff, transparent: true, opacity: rk ? 0.92 : 0.8, side: THREE.DoubleSide, depthWrite: false }), 0, -0.71, 0, wrist);
  strings.scale.set(fSx, fSy, 1);
  if (rkS) {   // a set racket: the ornament that makes it that set's racket
    const W = (geo, mat, x, y, z, ol) => { const m = add(geo, mat, x, y, z, wrist); if (!ol) noOL(m); return m; }, ac = toon(rkS[2]), top = -0.71 - 0.15 * fSy, thr = -0.71 + 0.15 * fSy, D2 = { side: THREE.DoubleSide };
    switch (rkS[1]) {
      case 'rings': for (const y of [-0.26, -0.33, -0.4, -0.47]) W(new THREE.TorusGeometry(0.017, 0.008, 5, 12), ac, 0, y, 0).rotation.x = Math.PI / 2; break;
      case 'guard': W(new THREE.CylinderGeometry(0.035, 0.035, 0.014, 14), ac, 0, -0.145, 0, true);   /* p104: was 0.055 - 13 mm inside the belly in the serve-ready pose */ W(new THREE.SphereGeometry(0.022, 8, 6), ac, 0, 0.02, 0); break;
      case 'gem': W(new THREE.OctahedronGeometry(0.04), ac, 0, thr + 0.03, 0, true).scale.set(0.8, 1.2, 0.6); W(new THREE.TorusGeometry(0.03, 0.007, 5, 12), toon(0xf2c230), 0, thr + 0.03, 0).scale.set(0.9, 1.3, 1); break;
      case 'star': for (const z of [0.012, -0.012]) W(new THREE.CircleGeometry(0.055, 5), basic(rkS[2], D2), 0, thr + 0.035, z).rotation.z = Math.PI / 10 + Math.PI; break;
      case 'spikes': for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, sp = W(new THREE.ConeGeometry(0.014, 0.045, 5), ac, Math.sin(a) * 0.15 * fSx * 1.12, -0.71 + Math.cos(a) * 0.15 * fSy * 1.1, 0); sp.rotation.z = -a; } break;
      case 'teeth': for (let i = -3; i <= 3; i++) { const a = Math.PI + i * 0.3, sp = W(new THREE.ConeGeometry(0.016, 0.05, 4), ac, Math.sin(a) * 0.15 * fSx * 1.1, -0.71 + Math.cos(a) * 0.15 * fSy * 1.1, 0); sp.rotation.z = -a; } break;
      case 'horns': for (const sd of [-1, 1]) { const hn = W(new THREE.ConeGeometry(0.024, 0.1, 8), ac, sd * 0.07, top - 0.03, 0, true); hn.rotation.z = Math.PI - sd * 0.45; } for (const [x, l] of [[-0.03, 0.06], [0, 0.085], [0.03, 0.06]]) W(new THREE.ConeGeometry(0.016, l, 5), basic(0xff7a1f), x, top - 0.02 - l / 2, 0).rotation.z = Math.PI; break;
      case 'flame': for (const [x, l, cc] of [[-0.035, 0.08, 0xff7a1f], [0, 0.12, 0xff7a1f], [0.035, 0.08, 0xff7a1f], [0, 0.07, 0xffe18a]]) W(new THREE.ConeGeometry(0.022, l, 6), basic(cc), x, 0.06 + l / 2, cc === 0xffe18a ? 0.012 : 0); W(new THREE.CylinderGeometry(0.028, 0.02, 0.05, 8), toon(0x5a6478), 0, 0.04, 0, true); break;
      case 'cog': { const cg = W(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 8), toon(0x5a6478), 0, thr + 0.03, 0, true); cg.rotation.x = Math.PI / 2; W(new THREE.SphereGeometry(0.018, 8, 6), basic(rkS[2]), 0, thr + 0.03, 0.014); W(new THREE.SphereGeometry(0.018, 8, 6), basic(rkS[2]), 0, thr + 0.03, -0.014); break; }
      case 'wings': for (const sd of [-1, 1]) for (const [y, len, rot] of [[0.05, 0.13, 1.0], [0.01, 0.1, 1.5]]) { const w = W(new THREE.SphereGeometry(0.03, 8, 6), toon(0xffffff), sd * (0.02 + Math.sin(rot) * len * 0.5), thr + 0.03 + y - Math.cos(rot) * len * 0.2, 0, true); w.scale.set(0.7, len / 0.06, 0.3); w.rotation.z = -sd * rot; } W(new THREE.TorusGeometry(0.035, 0.007, 5, 14), basic(rkS[2]), 0, top - 0.05, 0).rotation.x = Math.PI / 2; break;
      case 'leaf': for (const sd of [-1, 1]) { const lf = W(new THREE.SphereGeometry(0.035, 8, 6), ac, sd * 0.035, thr + 0.035, 0, true); lf.scale.set(0.55, 1.4, 0.3); lf.rotation.z = -sd * 0.8; } break;
      case 'bow': for (const sd of [-1, 1]) { const lb = W(new THREE.ConeGeometry(0.035, 0.065, 4), ac, sd * 0.04, thr + 0.03, 0, true); lb.rotation.z = sd * Math.PI / 2; lb.scale.z = 0.45; } W(new THREE.SphereGeometry(0.016, 8, 6), toon(0xffd23f), 0, thr + 0.03, 0.01); break;
    }
  }
  addOutlines(body, 0.018);
  backG.traverse((o) => {
    if (o.isMesh && o.geometry?.type === 'TorusGeometry' && o.geometry.parameters.radius >= .25) o.renderOrder = 6;
  });
  let fitBubbleK = null;   // astronaut helmet stretch for this head (set by the fit pass, read by the serve-hold pose)
  // ---- fit pass (2026-11-22, review/fit-audit): measured on the finished model, per character.
  {
    root.updateMatrixWorld(true);
    const fv = new THREE.Vector3(), fq = new THREE.Vector3();
    // (1) backpack strap loops: the top of the torso is inside the head and the bottom is inside the hips, so a full loop went
    // through both. The loop now stops just under the head and just above the shorts, with rounded ends.
    const invSk = new THREE.Matrix4().copy(skull.matrixWorld).invert(), invUp = new THREE.Matrix4().copy(up.matrixWorld).invert(), loops = [];
    if (neckLate.length) { for (const f of neckLate) f(invSk); addOutlines(neckG, 0.018); root.updateMatrixWorld(true); }   /* p110 */
    // decisions of the searches below are remembered per character x outfit: a second build of the same outfit only applies them
    const memoKey = [c.id, hand, displayPose ? 1 : 0].concat(gearIds || []).join('|'), memo = FIT_MEMO.get(memoKey) || {};
    // fit hinge (round 3): cut a part where it leaves its home (head / body); the stump stays, the rest rides on hinge groups.
    const homeHead = (p, e = 0) => fq.copy(p).applyMatrix4(invSk).length() < 0.34 + e,
      homeBody = (p, e = 0) => { fq.copy(p).applyMatrix4(invUp); if ((fq.x / (0.27 * tx + e)) ** 2 + ((fq.y - tc) / (0.27 * ty + e)) ** 2 + (fq.z / (0.27 * tz + e)) ** 2 < 1) return true; return fq.y > 0.30 && fq.y < 0.43 && (fq.x / (0.225 * tx + e)) ** 2 + (fq.z / (0.198 * tz + e)) ** 2 < 1; };
    homeHead.c = skull.getWorldPosition(new THREE.Vector3()); homeBody.c = new THREE.Vector3(0, tc, 0).applyMatrix4(up.matrixWorld);
    /* p141: eye keep-out (round 9b). Per side an ellipsoid round the eye meshes in skull space; eyeHit(meshes, mg) is true when a
       surface sample (vertices + points on large triangles, <= 5 mm apart) of one of the meshes comes within mg metres of it. */
    const eyeBox = [[9, 9, 9, -9, -9, -9], [9, 9, 9, -9, -9, -9]], eyeSmp = new Map(), skScE = new THREE.Vector3().setFromMatrixScale(skull.matrixWorld), skME = Math.min(skScE.x, skScE.y, skScE.z);
    let eyeBoxDone = false; const eyeBoxInit = () => { eyeBoxDone = true; for (const em of eyeMeshes) { const pa = em.geometry.attributes.position; for (let i = 0; i < pa.count; i++) { fq.fromBufferAttribute(pa, i).applyMatrix4(em.matrixWorld).applyMatrix4(invSk); const e = eyeBox[fq.x < 0 ? 0 : 1]; e[0] = Math.min(e[0], fq.x); e[1] = Math.min(e[1], fq.y); e[2] = Math.min(e[2], fq.z); e[3] = Math.max(e[3], fq.x); e[4] = Math.max(e[4], fq.y); e[5] = Math.max(e[5], fq.z); } } };   // built on first use only (not on every build)
    const triSmpE = (m) => { const pa = m.geometry.attributes.position, ix = m.geometry.index, pts = [], A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(); for (let i = 0; i < pa.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(pa, i));
      const sc = fq.setFromMatrixScale(m.matrixWorld), k = Math.max(sc.x, sc.y, sc.z), nt = (ix ? ix.count : pa.count) / 3;
      for (let t = 0; t < nt; t++) { A.fromBufferAttribute(pa, ix ? ix.getX(t * 3) : t * 3); B.fromBufferAttribute(pa, ix ? ix.getX(t * 3 + 1) : t * 3 + 1); C.fromBufferAttribute(pa, ix ? ix.getX(t * 3 + 2) : t * 3 + 2);
        const e = Math.max(A.distanceTo(B), B.distanceTo(C), C.distanceTo(A)) * k; if (e < 0.005) continue; const n = Math.min(12, Math.ceil(e / 0.005));
        for (let u = 0; u <= n; u++) for (let w2 = 0; w2 <= n - u; w2++) if ((u && w2) || (u && u < n) || (w2 && w2 < n)) pts.push(new THREE.Vector3().copy(A).multiplyScalar(1 - (u + w2) / n).addScaledVector(B, u / n).addScaledVector(C, w2 / n)); }
      return pts; };
    const eyeHit = (meshes, mg = 0.003) => { if (!eyeBoxDone) eyeBoxInit(); const kk = mg / skME;
      for (const m of meshes) { let ps = eyeSmp.get(m); if (!ps) { ps = triSmpE(m); eyeSmp.set(m, ps); }
        for (const p of ps) { fq.copy(p).applyMatrix4(m.matrixWorld).applyMatrix4(invSk); const e = eyeBox[fq.x < 0 ? 0 : 1]; if (e[3] < e[0]) continue;
          if (((fq.x - (e[0] + e[3]) / 2) / ((e[3] - e[0]) / 2 + kk)) ** 2 + ((fq.y - (e[1] + e[4]) / 2) / ((e[4] - e[1]) / 2 + kk)) ** 2 + ((fq.z - (e[2] + e[5]) / 2) / ((e[5] - e[2]) / 2 + kk)) ** 2 < 1) return true; } }
      return false; };
    const fitHinge = (node, home, nSeg, keep, knuckle) => {
      if (node.userData.fitHinges) return node.userData.fitHinges;
      const out = (node.userData.fitHinges = []); root.updateMatrixWorld(true);
      const F = node.isMesh ? node.parent : node, src = [], w = new THREE.Vector3();
      node.traverse((m) => { if (!m.isMesh) return; for (let p = m; p && p !== node; p = p.parent) if (keep && keep.includes(p)) return; src.push(m); });
      const each = (fn) => { for (const m of src) { if (m.userData.isOutline) continue; const pa = m.geometry.attributes.position; for (let i = 0; i < pa.count; i++) fn(w.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld)); } };
      const cIn = new THREE.Vector3(), cOut = new THREE.Vector3(); let nIn = 0, nOut = 0;
      let near = null; each((p) => { if (home(p, 0.0125)) { cIn.add(p); nIn++; } else { cOut.add(p); nOut++; } });
      if (!nOut) return out;
      if (!nIn) { const ds = []; each((p) => ds.push(p.distanceTo(home.c))); ds.sort((x, y) => x - y); const lim = ds[Math.min(ds.length - 1, Math.max(6, Math.ceil(ds.length * 0.15)) - 1)] + 1e-6; near = (p) => p.distanceTo(home.c) <= lim; cOut.set(0, 0, 0); nOut = 0; each((p) => { if (near(p)) { cIn.add(p); nIn++; } else { cOut.add(p); nOut++; } }); if (!nOut || !nIn) return out; }
      const isIn = near || ((p) => home(p, 0.0125));
      const a = cOut.multiplyScalar(1 / nOut).sub(cIn.multiplyScalar(1 / nIn)).normalize(); let tIn = -Infinity, tMax = -Infinity;
      each((p) => { const t = p.dot(a); if (t > tMax) tMax = t; if (t > tIn && isIn(p)) tIn = t; });
      const t0 = tIn + 0.008; if (tMax - t0 < 0.04) return out;
      const cuts = []; for (let k = 0; k < nSeg; k++) cuts.push(t0 + (tMax - t0) * k / nSeg);
      const clampGeo = (m, lo, hi) => {   // the part of mesh m between the planes t = lo and t = hi (t = world position . a), capped
        const g0 = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, P = g0.attributes.position, N = g0.attributes.normal, e = m.matrixWorld.elements;
        const ax = a.x * e[0] + a.y * e[1] + a.z * e[2], ay = a.x * e[4] + a.y * e[5] + a.z * e[6], az = a.x * e[8] + a.y * e[9] + a.z * e[10], d0 = a.x * e[12] + a.y * e[13] + a.z * e[14];
        const oP = [], oN = [], caps = [[], []]; let any = false;
        const clip = (pl, lim, sgn, ci) => { const res = []; let c1 = null;
          for (let i = 0; i < pl.length; i++) { const A = pl[i], B = pl[(i + 1) % pl.length], da = sgn * (A[6] - lim), db = sgn * (B[6] - lim);
            if (da >= 0) res.push(A);
            if ((da >= 0) !== (db >= 0)) { const u = da / (da - db), C = [0, 0, 0, 0, 0, 0, lim]; for (let q = 0; q < 6; q++) C[q] = A[q] + (B[q] - A[q]) * u; res.push(C); if (c1) caps[ci].push([c1, C]); else c1 = C; } }
          return res; };
        for (let i = 0; i < P.count; i += 3) { let pl = [];
          for (let k = 0; k < 3; k++) { const x = P.getX(i + k), y = P.getY(i + k), z = P.getZ(i + k); pl.push([x, y, z, N ? N.getX(i + k) : 0, N ? N.getY(i + k) : 1, N ? N.getZ(i + k) : 0, x * ax + y * ay + z * az + d0]); }
          if (pl[0][6] >= lo && pl[1][6] >= lo && pl[2][6] >= lo && pl[0][6] <= hi && pl[1][6] <= hi && pl[2][6] <= hi) any = true;
          else { if (lo > -Infinity) pl = clip(pl, lo, 1, 0); if (pl.length && hi < Infinity) pl = clip(pl, hi, -1, 1); if (pl.length > 2) any = true; }
          for (let k = 1; k + 1 < pl.length; k++) for (const V of [pl[0], pl[k], pl[k + 1]]) { oP.push(V[0], V[1], V[2]); oN.push(V[3], V[4], V[5]); } }
        if (g0 !== m.geometry) g0.dispose();
        if (!any) return null;
        caps.forEach((segs, ci) => { if (!segs.length) return; let cx = 0, cy = 0, cz = 0; for (const [A, B] of segs) { cx += A[0] + B[0]; cy += A[1] + B[1]; cz += A[2] + B[2]; } cx /= segs.length * 2; cy /= segs.length * 2; cz /= segs.length * 2;
          const sg = ci ? 1 : -1, nl = Math.hypot(ax, ay, az) || 1, nx = sg * ax / nl, ny = sg * ay / nl, nz = sg * az / nl;
          for (const [A, B] of segs) { const ux = A[0] - cx, uy = A[1] - cy, uz = A[2] - cz, vx = B[0] - cx, vy = B[1] - cy, vz = B[2] - cz, fl = ((uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz) < 0;
            for (const V of (fl ? [[cx, cy, cz], B, A] : [[cx, cy, cz], A, B])) { oP.push(V[0], V[1], V[2]); oN.push(nx, ny, nz); } } });
        const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(oP, 3)); g2.setAttribute('normal', new THREE.Float32BufferAttribute(oN, 3)); g2.userData.fitPiece = true; return g2; };
      const invF = new THREE.Matrix4().copy(F.matrixWorld).invert(), rel = new THREE.Matrix4(), main = src.find((m) => !m.userData.isOutline); let holder = F;
      for (let k = 0; k < nSeg; k++) { const lo = cuts[k], hi = k < nSeg - 1 ? cuts[k + 1] : Infinity, cc = new THREE.Vector3(); let nc = 0;
        each((p) => { if (Math.abs(p.dot(a) - lo) < 0.02) { cc.add(p); nc++; } });
        if (nc) cc.multiplyScalar(1 / nc); else cc.copy(cIn);   // no vertex near the plane: on the part's axis (through the centre of its embedded end)
        cc.addScaledVector(a, lo - cc.dot(a)); cc.applyMatrix4(invF);
        const hg = new THREE.Group(); hg.position.copy(cc); hg.userData.fitHinge = true; holder.add(hg); const hd = new THREE.Group(); hd.position.copy(cc).negate(); hg.add(hd); holder = hd; out.push(hg); hg.userData.fitFrame = hd;
        if (knuckle && main) { let ex = 0, ez = 0; each((p) => { fv.copy(p).applyMatrix4(invF); ex = Math.max(ex, Math.abs(fv.x - cc.x)); ez = Math.max(ez, Math.abs(fv.z - cc.z)); }); const kn = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), main.material); kn.scale.set(ex * 0.97, Math.min(ex, ez) * 0.55, ez * 0.97); kn.userData.noOutline = true; kn.userData.fitKnuckle = true; hg.add(kn); }   // rounded joint
        for (const m of src) { const g2 = clampGeo(m, lo, hi); if (!g2) continue; const c2 = new THREE.Mesh(g2, m.material); rel.multiplyMatrices(invF, m.matrixWorld); rel.decompose(c2.position, c2.quaternion, c2.scale); c2.userData.noOutline = true; if (m.userData.isOutline) c2.userData.isOutline = true; c2.renderOrder = m.renderOrder; c2.visible = m.visible; hd.add(c2); }
      }
      for (const m of src) { const g2 = clampGeo(m, -Infinity, cuts[0]); if (g2) m.geometry = g2; else m.visible = false; }
      if (out.length && keep) for (const kg of keep) holder.add(kg);   // further joints ride on the last piece
      return out; };
    backG.traverse((o) => { if (!o.isMesh || o.userData.isOutline) return; const gp = o.geometry.parameters || {}; if ((o.geometry.type === 'TorusGeometry' && (gp.radius === .266 || gp.radius === .272))) o.userData.fitStrap = true; });   // straps: tagged for tests
    backG.traverse((o) => { if (o.isMesh && !o.userData.isOutline && o.geometry.type === 'TorusGeometry' && Math.abs(o.geometry.parameters.radius - 0.272) < 1e-6) loops.push(o); });
    const loopSpecs = loops.map((o) => ({ sd: o.position.x < 0 ? -1 : 1, mat: o.material, ro: o.renderOrder }));
    for (const o of loops) { o.parent.remove(o); o.geometry.dispose(); }   // round 6: the real loops are built once the pack is placed (1c below)
    let loopPack = null;   // the pack as designed: its biggest piece carries the sewing points of the straps
    if (loopSpecs.length) { const bx = new THREE.Box3(), mb = new THREE.Box3(), tb = new THREE.Box3(), toUp = new THREE.Matrix4(); let mv = -1, main = null;
      backG.traverse((o) => { if (!o.isMesh || o.userData.isOutline || o.userData.fitStrap) return; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); tb.copy(o.geometry.boundingBox).applyMatrix4(toUp.multiplyMatrices(invUp, o.matrixWorld)); bx.union(tb); const s = tb.getSize(fv), v = s.x * s.y * s.z; if (v > mv) { mv = v; mb.copy(tb); main = o; } });
      if (main) { const half = (bx.max.x - bx.min.x) / 2, cx = (bx.max.x + bx.min.x) / 2, yT = mb.max.y - 0.035; loopPack = { main, inv0: new THREE.Matrix4().multiplyMatrices(invUp, main.matrixWorld).invert(), cx, xo: Math.min(0.105, half - 0.025), yT, yB: Math.max(mb.min.y + 0.03, yT - 0.22), zA: mb.max.z - 0.028 }; } }
    // (1a) round 7b (patch 92): a two-strap pack sits AGAINST the back, below the head and above the root of the tail - raised,
    // lowered, leaned back or made smaller as far as this character needs (it used to be pushed out behind the head until it floated).
    let packReseat = null;
    if (loopPack) {
      const V3 = THREE.Vector3, kids = backG.children.filter((o) => !o.userData.fitStrap), smp = [], ea = 0.27 * tx, eb = 0.27 * ty, ec = 0.27 * tz, X = new V3(1, 0, 0), skS = new V3().setFromMatrixScale(skull.matrixWorld), skMin = Math.min(skS.x, skS.y, skS.z);
      for (const k of kids) k.traverse((o) => { if (!o.isMesh || o.userData.isOutline) return; const pa = o.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / 120)); for (let i = 0; i < pa.count; i += st) smp.push([o, new V3().fromBufferAttribute(pa, i)]); });
      root.updateMatrixWorld(true);
      const tailC = tailJoints.length ? tailJoints[0].g.getWorldPosition(new V3()) : stubTail ? stubTail.localToWorld((stubTail.geometry.boundingSphere || (stubTail.geometry.computeBoundingSphere(), stubTail.geometry.boundingSphere)).center.clone()) : null;
      const tailR = tailJoints.length ? Math.max(tailJoints[0].ea, tailJoints[0].eb) * root.getWorldScale(new V3()).x + 0.008 : stubTail ? stubTail.geometry.boundingSphere.radius * stubTail.getWorldScale(new V3()).y + 0.008 : 0;
      const bxM = []; for (const k of kids) k.traverse((o) => { if (o.isMesh && !o.userData.isOutline) bxM.push(o); });
      const boxTail = () => { let n = 0; if (tailC) for (const o of bxM) { const bb = o.geometry.boundingBox || (o.geometry.computeBoundingBox(), o.geometry.boundingBox); fq.copy(tailC); o.worldToLocal(fq); fq.clamp(bb.min, bb.max); o.localToWorld(fq); if (fq.distanceTo(tailC) < tailR) n += 2; } return n; };   /* p100 */
      let smpS = null, smpR = null; const smpA = new Float64Array(4), meas = () => { backG.updateMatrixWorld(true); let gap = 9, hd = -9, lo = 9, tl = 0;   // [gap to the torso, depth in the skull, lowest point, points in the root of the tail]
        if (!smpS) { smpS = new Float64Array(smp.length * 3); smpR = []; for (let i = 0; i < smp.length; i++) { const p = smp[i][1]; smpS[i * 3] = p.x; smpS[i * 3 + 1] = p.y; smpS[i * 3 + 2] = p.z; if (!i || smp[i][0] !== smp[i - 1][0]) smpR.push([smp[i][0], i, i + 1]); else smpR[smpR.length - 1][2] = i + 1; } }   // the sample points flat, in runs per mesh
        smpA[0] = gap; smpA[1] = hd; smpA[2] = lo; smpA[3] = tl;
        for (const r of smpR) fitMeasRun(smpS, r[1], r[2], r[0].matrixWorld.elements, invSk.elements, invUp.elements, !!tailC, tailC ? tailC.x : 0, tailC ? tailC.y : 0, tailC ? tailC.z : 0, tailR, skMin, ea, eb, ec, tc, smpA);
        return [smpA[0], smpA[1], smpA[2], smpA[3]]; };
      const st0 = kids.map((k) => [k.position.clone(), k.quaternion.clone(), k.scale.clone()]), box = new THREE.Box3(); for (const k of kids) box.expandByObject(k);
      const pv = backG.worldToLocal(new V3((box.min.x + box.max.x) / 2, box.min.y, box.max.z));
      const place = ([sc, ln, dy, dz]) => kids.forEach((k, i) => { k.position.copy(st0[i][0]).sub(pv).multiplyScalar(sc).applyAxisAngle(X, -ln).add(pv); k.position.y += dy; k.position.z += dz; k.quaternion.copy(st0[i][1]); if (ln) k.rotateOnWorldAxis(X, -ln); k.scale.copy(st0[i][2]).multiplyScalar(sc); });
      if (memo.pseat === undefined) { const m0 = meas(); m0[3] += boxTail(); memo.pseat = 0;
        if (m0[0] > 0 || m0[1] > 0.002 || m0[3]) { let best = null;
          for (const ln of [0, 0.16, 0.32]) for (const sc of [1, 0.9, 0.8, 0.7]) for (const dy of [0, 0.02, 0.04, 0.06, 0.08, -0.02, -0.04, -0.06, -0.08, -0.1, -0.12]) { const cost = ln * 0.6 + (1 - sc) * 3 + Math.abs(dy) * 3; if (best && !best[2] && cost >= best[0]) continue;
            let dz = 0, m = null; for (let q = 0; q < 5; q++) { place([sc, ln, dy, dz]); m = meas(); if (Math.abs(m[0] + 0.003) < 0.0015) break; dz += m[0] + 0.003; }
            if (m[1] > 0.002 || m[0] > 0 || m[2] < Math.min(0.3, m0[2]) - 0.001) continue; m[3] += boxTail(); if (!best || m[3] < best[2] || (m[3] === best[2] && cost < best[0])) best = [cost, [sc, ln, dy, dz], m[3]]; }
          if (best) memo.pseat = best[1]; else place([1, 0, 0, 0]); } }
      if (memo.pseat) place(memo.pseat);
      packReseat = () => {   // after the tail / wing search has moved the pack: back against the torso
        if (memo.item && memo.item[5] > 0) { memo.seatZ = 0; root.updateMatrixWorld(true); return; }   /* p103: the pack rests on the wing roots */
        if (memo.seatZ === undefined) { let dz = 0; for (let q = 0; q < 4; q++) { const m = meas(); if (m[0] <= 0) break; for (const k of kids) k.position.z += m[0] + 0.003; dz += m[0] + 0.003; } memo.seatZ = dz; }
        else if (memo.seatZ) for (const k of kids) k.position.z += memo.seatZ;
        root.updateMatrixWorld(true); };
      root.updateMatrixWorld(true);
    }
    let fitDome = null;
    // (3) head gear against the parts of the head that stay visible.
    if (GI.head) {
      const hkind = (setHead && setHead[0]) || (GI.head === 'h_pro' ? 'crown' : ''), sticking = [];
      // round 4 (owner): bunny ears. Smooth curl inside an enclosing helmet, laid back like hair under a hat with a big solid
      // top, otherwise straight up through the hat. One continuous bend of a re-meshed ear, no pieces.
      const bunnyLaid = [].includes(GI.head);   // hats under which the ears are laid back: none (see patch 58)
      if (c.ear === 'bunny' && !V.lop && (hkind === 'astro' || bunnyLaid)) {
        root.updateMatrixWorld(true);
        // curvature (rad / m) along the ear beyond the skull: [up to s (m), curvature] pieces
        const prof = hkind === 'astro' ? [[9, 6.4]] : [[0.075, 23], [9, 2.7]];
        const kap = (sv) => { for (const [lim, kv] of prof) if (sv < lim) return kv; return 0; };
        for (const e of earAll) { if (!e.visible) continue;
          let t0 = -0.25; for (let tt = -0.25; tt < 0.2; tt += 0.004) for (const [ox, oz] of [[0, 0], [0.085, 0], [-0.085, 0], [0, 0.055], [0, -0.055]]) { fv.set(ox, tt, oz); e.localToWorld(fv); if (homeHead(fv, 0.0125)) t0 = tt; } t0 += 0.01;
          // frames along the bent centre line (ear frame: a = +y, bend towards b = -z)
          const N = 220, ds = 0.0025, tab = [[0, 0, 0]]; { let ph = 0, cy = 0, cb = 0; for (let i = 1; i <= N; i++) { const pm = ph + kap((i - 0.5) * ds) * ds / 2; cy += Math.cos(pm) * ds; cb += Math.sin(pm) * ds; ph += kap((i - 0.5) * ds) * ds; tab.push([ph, cy, cb]); } }
          const bend = (x, y, z, out) => { const sv = y - t0; if (sv <= 0) return out.set(x, y, z); const fi = Math.min(N - 1e-6, sv / ds), i0 = Math.floor(fi), f = fi - i0, A = tab[i0], B = tab[i0 + 1], ph = A[0] + (B[0] - A[0]) * f, cy = A[1] + (B[1] - A[1]) * f, cb = A[2] + (B[2] - A[2]) * f, rb = -z;
            return out.set(x, t0 + cy - rb * Math.sin(ph), -(cb + rb * Math.cos(ph))); };
          const deform = (m, geo) => { const pa = geo.attributes.position; for (let i = 0; i < pa.count; i++) { bend(m.position.x + pa.getX(i) * m.scale.x, m.position.y + pa.getY(i) * m.scale.y, m.position.z + pa.getZ(i) * m.scale.z, fv); pa.setXYZ(i, (fv.x - m.position.x) / m.scale.x, (fv.y - m.position.y) / m.scale.y, (fv.z - m.position.z) / m.scale.z); } geo.computeVertexNormals(); return geo; };
          const dense = (rad, len, capS, radS) => { const path = new THREE.Path(); path.absarc(0, -len / 2, rad, Math.PI * 1.5, 0); path.absarc(0, len / 2, rad, 0, Math.PI * 0.5); const p0 = path.getPoints(capS), pts = [];
            for (let i = 0; i < p0.length; i++) { pts.push(p0[i]); if (i + 1 < p0.length && p0[i + 1].y - p0[i].y > len * 0.6) for (let q = 1; q < 18; q++) pts.push(new THREE.Vector2(p0[i].x, p0[i].y + (p0[i + 1].y - p0[i].y) * q / 18)); }
            return new THREE.LatheGeometry(pts, radS); };
          for (const m of e.children.slice()) { if (!m.isMesh || m.userData.isOutline) continue; const gp = m.geometry.parameters || {};
            for (const ch of m.children.slice()) if (ch.userData.isOutline) m.remove(ch);
            if (m.geometry.type === 'CapsuleGeometry') { const cl = gp.length !== undefined ? gp.length : gp.height, rest = dense(gp.radius, cl, gp.capSegments, gp.radialSegments); m.userData.fitRestGeo = rest; m.geometry = deform(m, rest.clone());
              if (!m.userData.noOutline) { const ol = new THREE.Mesh(deform(m, dense(gp.radius + 0.014, cl, gp.capSegments, gp.radialSegments)), OUTLINE); ol.userData.noOutline = true; ol.userData.isOutline = true; ol.userData.ownGeo = true; m.add(ol); m.userData.noOutline = true; } }
            else { m.userData.fitRestGeo = m.geometry; m.geometry = deform(m, m.geometry.clone()); m.userData.noOutline = true; } }
        }
      }
      for (const e of (c.id === 'unicorn' && hkind !== 'crown' && hkind !== 'royal' && hkind !== 'halo' ? earAll : earAll.concat(hornParts))) { let vis = true; for (let q = e; q && q !== root; q = q.parent) if (!q.visible) vis = false; if (vis) e.traverse((m) => { if (m.isMesh && !m.userData.isOutline && m.visible) sticking.push(m); }); }
      const gearPts = () => { const out = []; headGear.updateWorldMatrix(true, true); headGear.traverse((m) => { if (!m.isMesh || m.userData.isOutline) return; const pa = m.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / 60)); for (let i = 0; i < pa.count; i += st) out.push(new THREE.Vector3().fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld)); }); return out; };
      const rc3 = new THREE.Raycaster(), cen = new THREE.Vector3(), dir = new THREE.Vector3();
      const insideAny = (pts) => {   // a point is inside a (convex) ear / horn when nothing of it lies between the point and its centre
        for (const m of sticking) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); m.geometry.boundingBox.getCenter(cen).applyMatrix4(m.matrixWorld); const rad = m.geometry.boundingBox.getSize(dir).multiply(fq.setFromMatrixScale(m.matrixWorld)).length() / 2;
          for (const p of pts) { const dd = dir.subVectors(cen, p).length(); if (dd > rad || dd < 1e-5) continue; dir.multiplyScalar(1 / dd); rc3.set(p, dir); rc3.far = dd; if (!rc3.intersectObject(m, false).length) return true; } }
        return false;
      };
      if (sticking.length && hkind === 'halo') {   /* p191 */   // the halo floats on purpose: only lift it clear of ear tips and horn
        const eb = new THREE.Box3(), hb = new THREE.Box3().setFromObject(headGear); for (const m of sticking) eb.expandByObject(m);
        const need = eb.max.y + (c.id === 'unicorn' ? -0.012 : 0.025) - hb.min.y; if (need > 0) headGear.position.y += need / headGear.parent.getWorldScale(fq).y;
      } else if (hkind !== 'astro' && hkind !== 'halo') {   /* p171: unicorn crowns are seated too */
        // round 2: the ITEM is seated where it crosses the visible ears / horn / mane / crest least. Six seatings are measured.
        const parts = sticking.slice(); for (const m of maneAll.concat(markTop)) { let vis = true; for (let q = m; q && q !== root; q = q.parent) if (!q.visible) vis = false; if (vis) m.traverse((o) => { if (o.isMesh && !o.userData.isOutline && o.visible && !parts.includes(o)) parts.push(o); }); }
        const coversEars = ['visor', 'ninja', 'straw', 'tricorn', 'wizard', 'cowboy', 'chef', 'beanie', 'kabuto', 'police', 'pumpkin', 'hero', 'turban', 'dino', 'pad', 'robot', 'deer'].includes(hkind);
        if (parts.length && (c.ear !== 'bunny' || hkind === 'crown' || hkind === 'royal') && (!coversEars || c.id === 'unicorn' || c.ear === 'floppy') && !(hkind === 'diver' && P.eye !== 'frog' && !GI.face)) {
          const gm = []; headGear.traverse((m) => { if (m.isMesh && !m.userData.isOutline) gm.push(m); });
          const gtri = gm.reduce((sm, m) => sm + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3, 0), rdiv = gtri > 6000 ? 8 : 24;   // heavy head items: fewer rays
          const segG = gm.map((m) => { const ge = m.geometry; if (!ge.boundingSphere) ge.computeBoundingSphere(); return { m, pa: ge.attributes.position.array, ix: ge.index ? ge.index.array : null, n: ge.index ? ge.index.count : ge.attributes.position.count, bs: ge.boundingSphere, inv: new THREE.Matrix4(), cull: m.material.side === THREE.FrontSide, back: m.material.side === THREE.BackSide }; }), sA = new THREE.Vector3(), sB = new THREE.Vector3();   /* p165: yes / no segment test, first hit ends it */
          const segAny = (p, q) => { for (const s of segG) { sA.copy(p).applyMatrix4(s.inv); sB.copy(q).applyMatrix4(s.inv); const ox = sA.x, oy = sA.y, oz = sA.z, dx = sB.x - ox, dy = sB.y - oy, dz = sB.z - oz;
              { const bc = s.bs.center, cx = bc.x - ox, cy = bc.y - oy, cz = bc.z - oz, dl = dx * dx + dy * dy + dz * dz; let t = dl > 0 ? (cx * dx + cy * dy + cz * dz) / dl : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; const ex = cx - dx * t, ey = cy - dy * t, ez = cz - dz * t; if (ex * ex + ey * ey + ez * ez > s.bs.radius * s.bs.radius) continue; }
              const pa = s.pa, ix = s.ix, cull = s.cull, back = s.back;
              for (let i = 0; i < s.n; i += 3) { const a = (ix ? ix[i] : i) * 3, b = (ix ? ix[i + 1] : i + 1) * 3, c3 = (ix ? ix[i + 2] : i + 2) * 3, ax = pa[a], ay = pa[a + 1], az = pa[a + 2], e1x = pa[b] - ax, e1y = pa[b + 1] - ay, e1z = pa[b + 2] - az, e2x = pa[c3] - ax, e2y = pa[c3 + 1] - ay, e2z = pa[c3 + 2] - az;
                const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x; let DdN = dx * nx + dy * ny + dz * nz, sg;
                if (DdN > 0) { if (cull) continue; sg = 1; } else if (DdN < 0) { if (back) continue; sg = -1; DdN = -DdN; } else continue;
                const fx = ox - ax, fy = oy - ay, fz = oz - az, u = sg * (dx * (fy * e2z - fz * e2y) + dy * (fz * e2x - fx * e2z) + dz * (fx * e2y - fy * e2x)); if (u < 0) continue;
                const w = sg * (dx * (e1y * fz - e1z * fy) + dy * (e1z * fx - e1x * fz) + dz * (e1x * fy - e1y * fx)); if (w < 0 || u + w > DdN) continue;
                const qn = -sg * (fx * nx + fy * ny + fz * nz); if (qn < 0 || qn > DdN) continue; return true; } } return false; };
          const count = () => { root.updateMatrixWorld(true); for (const s of segG) s.inv.copy(s.m.matrixWorld).invert(); let nHit = 0;
            for (const m of parts.concat(eyeMeshes)) { const wgt = eyeMeshes.includes(m) ? 50 : 1; if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); const pa = m.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / rdiv)); m.geometry.boundingBox.getCenter(cen).applyMatrix4(m.matrixWorld);
              for (let i = 0; i < pa.count; i += st) { fv.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld); const dd = dir.subVectors(fv, cen).length(); if (dd < 1e-5) continue; dir.multiplyScalar(1 / dd); if (segAny(cen, fv) || segAny(fv, cen)) nHit += wgt; } }   /* p165 */
            return nHit; };
          const p0 = headGear.position.clone(), r0 = headGear.rotation.clone(), s0 = headGear.scale.clone();
          const seat = (rot, sc, lift, dz = 0) => { headGear.position.copy(p0); headGear.rotation.copy(r0); headGear.scale.copy(s0); headGear.scale.x *= sc; headGear.scale.z *= sc; headGear.rotation.x += rot; headGear.position.y += lift * Math.cos(rot); headGear.position.z += lift * Math.sin(rot) + dz; };
          const invS = new THREE.Matrix4(), sunk = () => { root.updateMatrixWorld(true); invS.copy(skull.matrixWorld).invert(); let ni = 0, nt = 0; for (const m of gm) { const pa = m.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / 30)); for (let i = 0; i < pa.count; i += st) { nt++; if (fv.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld).applyMatrix4(invS).length() < 0.34 * 0.97) ni++; } } return ni / Math.max(1, nt); };
          const bandK = GI.head === 'h_band' || ['antenna', 'mirror', 'horns', 'flowers'].includes(hkind);   /* p147 */
          const bandC = (sc, pen) => { let b = null; headGear.traverse((o) => { if (!b && o.isMesh && !o.userData.isOutline && o.geometry.type === 'CylinderGeometry' && o.geometry.parameters.openEnded && o.geometry.parameters.radiusTop > 0.6) b = o; });   // a band made smaller rides up the skull along its own axis: lift from the ring's radius / height / tilt
            if (!b) return [0, sc, (sc < 0.8 ? 0.102 : 0.062) * P.sq[1], pen, (sc < 0.8 ? -0.0165 : -0.010) * P.sq[2]]; const gp = b.geometry.parameters, r0 = (gp.radiusTop + gp.radiusBottom) / 2, d0 = Math.hypot(b.position.y, b.position.z), dl = Math.sqrt(Math.max(0, r0 * r0 + d0 * d0 - sc * sc * r0 * r0)) - d0, tl = -b.rotation.x;
            return [Math.atan(Math.tan(tl) / sc) - tl, sc, dl * Math.cos(tl) * b.parent.scale.y, pen, -dl * Math.sin(tl) * b.parent.scale.z]; };   // (x, z shrink steepens the ring's tilt: turned back by the difference)
          const crownTop = (hkind === 'crown' || hkind === 'royal') ? (() => { let b = null; headGear.traverse((o) => { if (!b && o.isMesh && !o.userData.isOutline && o.geometry.type === 'CylinderGeometry' && o.geometry.parameters.openEnded && o.geometry.parameters.radiusTop === 0.4) b = o; }); return b && b.parent; })() : null;   /* p160 */
          const countC = () => { root.updateMatrixWorld(true); const mmC = new THREE.Matrix4(), inv = new THREE.Matrix4().copy(crownTop.matrixWorld).invert(), solid = hkind === 'royal' && c.ear !== 'bunny'; let n = 0;
            for (const m of parts) { let ps = eyeSmp.get(m); if (!ps) { ps = triSmpE(m); eyeSmp.set(m, ps); } mmC.multiplyMatrices(inv, m.matrixWorld); for (let pi = 0; pi < ps.length; pi += 3) { fq.copy(ps[pi]).applyMatrix4(mmC); const rr = Math.hypot(fq.x, fq.z); if (fq.y > -0.05 && fq.y < (solid ? 0.6 : 0.45) && rr < 0.47 && (solid || rr > 0.31)) n++; } } return n; };
          if (!memo.seat) { let best = null, sunk0 = 0;
            for (const cand of (c.ear === 'floppy' ? (coversEars ? [[0, 1, 0, 0]] : [[0, 1, 0, 0], [0, 0.94, 0.03, 0.3], [0, 0.9, 0.06, 0.6], [0, 0.8, 0.045, 1.0]]) : (hkind === 'crown' || hkind === 'royal') ? (c.ear === 'bunny' ? [[0, 1.45, -0.05 * P.sq[1], 0], [0, 1.6, -0.068 * P.sq[1], 0.5], [0, 1, 0, 1]] : c.id === 'unicorn' ? [[0, 1, 0, 0, -0.03], [0, 1, 0.004, 0.2, -0.06], [0, 0.85, 0.02, 0.4, -0.05], [0, 0.85, 0.024, 0.6, -0.08]] /* p186 */ : [[0, 1, 0, 0], [0, 0.85, 0.02, 0.3], [0, 0.72, 0.045, 0.6], [0, 0.85, 0.02, 0.8, 0.03], [0, 0.72, 0.045, 1.0, 0.03], [0, 0.72, 0.05, 1.4, 0.06], [0, 0.68, 0.05, 0.9], [0, 0.68, 0.05, 1.2, 0.03], [0, 0.7, 0.05, 1.6, 0.09], [0.2, 0.8, 0.03, 30], [-0.2, 0.8, 0.03, 30]]) /* p152: level first; p160: bunny - round both ears */ : bandK ? (c.id === 'koala' ? (GI.head === 'h_band' ? [[-0.42, 1.113, -0.13 * P.sq[1], 0, 0], bandC(0.7, 6)] : [bandC(0.7, 6)]) /* p154: sloping band under the ears */ : c.id === 'unicorn' && (hkind === 'mirror' || hkind === 'flowers') ? [[0, 1.077, -0.048 * P.sq[1], 0, 0]] /* p186 */ : [[0, 1, 0, 0], bandC(0.85, 3), bandC(0.7, 6)]) : [[0, 1, 0, 0], [0.34, 0.8, 0.03, 0.6], [0.52, 0.7, 0.04, 1.2], [-0.4, 0.85, 0.02, 1.0], [-0.6, 0.75, 0.03, 1.6], [0, 0.8, 0.045, 1.0]]))   /* p147: crowns stay upright */ { seat(cand[0], cand[1], cand[2], cand[4]); const sk = sunk(); if (!cand[3]) sunk0 = sk; const n = (crownTop ? countC() : count()) + cand[3] + (c.ear === 'floppy' || bandK ? Math.max(0, sk - sunk0 - 0.004) * 6000 : Math.max(0, sk - sunk0 - 0.03) * 400); if (!best || n < best[0]) best = [n, cand]; if (!n) break; }
            memo.seat = best[1]; }
          seat(memo.seat[0], memo.seat[1], memo.seat[2], memo.seat[4]);
        }
      }
      if (['wizard', 'cowboy', 'straw', 'tricorn'].includes(hkind) && ['cat', 'hamster', 'koala', 'panda', 'sheep'].includes(c.id)) {   /* p149: brim trimmed clear of the racket head (ready stance) */
        const fitG0 = headGear.children.find((o) => o.isGroup), tg = fitG0 && fitG0.children.find((o) => o.isGroup);
        if (tg) { root.updateMatrixWorld(true); const ws = tg.getWorldScale(fv).x; let rw = 0; const brim = [];
          for (const o of tg.children) { if (!o.isMesh) continue; const gp = o.geometry.parameters, r = o.geometry.type === 'CylinderGeometry' ? gp.radiusBottom : o.geometry.type === 'TorusGeometry' ? gp.radius : 0; if (r >= 1.4) { brim.push(o); rw = Math.max(rw, r * o.scale.x * ws); } }
          const k = THREE.MathUtils.clamp((c.id === 'hamster' ? 0.51 : hkind === 'tricorn' ? 0.52 : 0.55) / Math.max(1e-4, rw), 0.72, 1);
          if (k < 0.999) { for (const o of brim) { if (o.geometry.type === 'TorusGeometry') { o.scale.x *= k; o.scale.y *= k; } else { o.scale.x *= k; o.scale.z *= k; } }
            for (const o of tg.children) if (o.isMesh && o.geometry.type === 'SphereGeometry' && Math.abs(o.position.x) >= 1.1) { o.position.x *= k; o.scale.z *= k; }
            root.updateMatrixWorld(true); } }
      }
      if (hkind === 'crown' || hkind === 'royal') {   /* p147: a crown sits ON the head */
        let cu = memo.crownUp;
        if (cu === undefined) { const gm = []; headGear.traverse((m) => { if (m.isMesh && !m.userData.isOutline) gm.push(m); }); const y0 = headGear.position.y; cu = 0;
          const deep = () => { root.updateMatrixWorld(true); for (const m of gm) { const pa = m.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / 80)); for (let i = 0; i < pa.count; i += st) if (fv.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld).applyMatrix4(invSk).length() < 0.34 * 0.957) return true; } return false; };
          while (cu < 0.08 && deep()) { cu += 0.004; headGear.position.y = y0 + cu; } headGear.position.y = y0; memo.crownUp = cu; }
        if (cu) { headGear.position.y += cu; root.updateMatrixWorld(true); }
      }
      if (hkind === 'antenna') {   /* p146: every feeler stands on the head */
        const isSt = (m) => m.isMesh && m.geometry.type === 'CylinderGeometry' && m.geometry.parameters.radiusTop === 0.03; let ex = memo.stalk;
        if (ex === undefined) { root.updateMatrixWorld(true); ex = 0; headGear.traverse((m) => { if (!isSt(m)) return; const h = m.geometry.parameters.height; let e = 0; while (e < 0.8 && !homeHead(m.localToWorld(fv.set(0, -h / 2 - e * h, 0)), -0.004)) e += 0.05; ex = Math.max(ex, e); }); memo.stalk = ex; }
        if (ex) { headGear.traverse((m) => { if (!isSt(m)) return; const h = m.geometry.parameters.height; m.position.addScaledVector(fv.set(0, 1, 0).applyQuaternion(m.quaternion), -ex * h / 2); m.scale.y *= 1 + ex; }); root.updateMatrixWorld(true); }
      }
      if (hkind === 'mirror' && P.eye !== 'frog') { const kc = skull.material.color; if (P.wool || 0.299 * kc.r + 0.587 * kc.g + 0.114 * kc.b > 0.72) { const tm = toon(0x5f8fa8, { side: THREE.DoubleSide }); headGear.traverse((m) => { if (m.isMesh && !m.userData.isOutline && m.geometry.type === 'CylinderGeometry' && m.geometry.parameters.openEnded && m.geometry.parameters.radiusTop > 0.6) m.material = tm; }); } }   /* p191: band readable on a white head */
      if (hkind === 'dino') { const kc = skull.material.color; if (0.299 * kc.r + 0.587 * kc.g + 0.114 * kc.b > 0.8) { const tm = toon(setHead[1]); headGear.traverse((m) => { if (m.isMesh && !m.userData.isOutline && m.geometry.type === 'ConeGeometry' && m.geometry.parameters.radius === 0.075) m.material = tm; }); } }   /* p172: teeth readable on a white face */
      if (hkind === 'dino' || hkind === 'pad') {   /* p141: the front edge (teeth / padded rim) tilts back over the skull until it clears both eyes */
        const fitG0 = headGear.children.find((o) => o.isGroup), tg = fitG0 && fitG0.children.find((o) => o.isGroup);
        if (tg) { let tl = memo.eyeTilt;
          if (fittedFrogHat) tl = 0;   /* p189 */
          if (tl === undefined) { const gm = []; tg.traverse((m) => { if (m.isMesh && !m.userData.isOutline) gm.push(m); }); const r0 = tg.rotation.x; tl = 0;
            let eT = -9, eZ = -9, eX0 = 9, eX1 = 0; root.updateMatrixWorld(true); if (hkind === 'dino') for (const em of eyeMeshes) { const pa = em.geometry.attributes.position; for (let i = 0; i < pa.count; i += 2) { fv.fromBufferAttribute(pa, i).applyMatrix4(em.matrixWorld); eT = Math.max(eT, fv.y); eZ = Math.max(eZ, fv.z); eX0 = Math.min(eX0, Math.abs(fv.x)); eX1 = Math.max(eX1, Math.abs(fv.x)); } }
            const teeth = hkind === 'dino' ? gm.filter((m) => m.geometry.type === 'ConeGeometry' && m.geometry.parameters.radius === 0.075) : [], toothLow = () => { for (const m of teeth) { fv.set(0, 0.1, 0); m.localToWorld(fv); const ax = Math.abs(fv.x); if (ax > eX0 - 0.02 && ax < eX1 + 0.02 && fv.y < eT + 0.012 + 0.2 * Math.max(0, fv.z - eZ)) return true; } return false; };   /* p164 */
            if (!eyeBoxDone) eyeBoxInit(); const eLim = Math.max(eyeBox[0][4], eyeBox[1][4]) + 0.05 / skME, fpts = [], tA = new THREE.Vector3(), tB = new THREE.Vector3(), tC = new THREE.Vector3(), mF = new THREE.Matrix4();   /* p165: only what can reach the eyes */
            for (const m of gm) { const pa = m.geometry.attributes.position, ix = m.geometry.index, nt = (ix ? ix.count : pa.count) / 3, pts = [], k = Math.max(...fq.setFromMatrixScale(m.matrixWorld).toArray()); mF.multiplyMatrices(invSk, m.matrixWorld); const can = (v) => { fq.copy(v).applyMatrix4(mF); return fq.y < eLim && fq.z > 0; };
              for (let t = 0; t < nt; t++) { tA.fromBufferAttribute(pa, ix ? ix.getX(t * 3) : t * 3); tB.fromBufferAttribute(pa, ix ? ix.getX(t * 3 + 1) : t * 3 + 1); tC.fromBufferAttribute(pa, ix ? ix.getX(t * 3 + 2) : t * 3 + 2); if (!can(tA) && !can(tB) && !can(tC)) continue; pts.push(tA.clone(), tB.clone(), tC.clone());
                const e = Math.max(tA.distanceTo(tB), tB.distanceTo(tC), tC.distanceTo(tA)) * k; if (e < 0.005) continue; const n = Math.min(12, Math.ceil(e / 0.005));
                for (let u = 0; u <= n; u++) for (let w2 = 0; w2 <= n - u; w2++) if ((u && w2) || (u && u < n) || (w2 && w2 < n)) pts.push(new THREE.Vector3().copy(tA).multiplyScalar(1 - (u + w2) / n).addScaledVector(tB, u / n).addScaledVector(tC, w2 / n)); }
              if (pts.length) fpts.push([m, pts]); }
            const eyeHitF = (mg) => { const kk = mg / skME; for (const [m, ps] of fpts) { mF.multiplyMatrices(invSk, m.matrixWorld); for (const p of ps) { fq.copy(p).applyMatrix4(mF); const e = eyeBox[fq.x < 0 ? 0 : 1]; if (e[3] < e[0]) continue;
                  if (((fq.x - (e[0] + e[3]) / 2) / ((e[3] - e[0]) / 2 + kk)) ** 2 + ((fq.y - (e[1] + e[4]) / 2) / ((e[4] - e[1]) / 2 + kk)) ** 2 + ((fq.z - (e[2] + e[5]) / 2) / ((e[5] - e[2]) / 2 + kk)) ** 2 < 1) return true; } } return false; };
            root.updateMatrixWorld(true); while (tl < 0.6 && (toothLow() || eyeHitF(hkind === 'dino' ? 0.032 : 0.004))) {   /* p157 */ tl += 0.03; tg.rotation.x = r0 - tl; root.updateMatrixWorld(true); } tg.rotation.x = r0; memo.eyeTilt = tl; }
          if (tl) { tg.rotation.x -= tl; root.updateMatrixWorld(true); } }
      }
      if (fittedFrogHat) { let ft = memo.frogTilt;   /* p173: frog hats sit behind the eye bumps */
        const r0 = headGear.rotation.x, p0 = headGear.position.clone(), s0 = headGear.scale.clone(), put = (tl, sc, dy) => { headGear.rotation.x = r0 - tl; headGear.scale.set(s0.x * sc, s0.y, s0.z * sc); headGear.position.copy(p0); headGear.position.z -= tl * 0.033 + (1 - sc) * 0.06 + (tl && !frogBandTop ? 0.04 : 0); if (dy) headGear.translateY(dy); };   /* p182 */
        if (ft === undefined) { const gm = []; headGear.traverse((m) => { if (m.isMesh && !m.userData.isOutline) gm.push(m); }); const mF = new THREE.Matrix4(), invH = new THREE.Matrix4().copy(hs.matrixWorld).invert(), bx = V.eyeX || 0.17, lim = (0.115 + 0.003) ** 2;   // the bumps: spheres of 0.115 at (+-eyeX, 0.23, 0.10) in head space
          const near = () => { root.updateMatrixWorld(true); for (const m of gm) { const pa = m.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / 250)); mF.multiplyMatrices(invH, m.matrixWorld); for (let i = 0; i < pa.count; i += st) { fq.fromBufferAttribute(pa, i).applyMatrix4(mF); const dx = Math.abs(fq.x) - bx, dy = fq.y - 0.23, dz = fq.z - 0.10; if (dx * dx + dy * dy + dz * dz < lim) return true; } } return false; };
          const gap = () => { root.updateMatrixWorld(true); let g9 = 9; for (const m of gm) { const pa = m.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / 250)); mF.multiplyMatrices(invSk, m.matrixWorld); for (let i = 0; i < pa.count; i += st) { const d = (fq.fromBufferAttribute(pa, i).applyMatrix4(mF).length() - 0.34) * skME; if (d < g9) g9 = d; } } return g9; };   // nearest hat point above (+) / under (-) the skull (m)
          const g0 = gap(); ft = null;
          const ftk = frogBandTop ? (hkind === 'mirror' ? -0.14 : frogSeat[0]) : ({ dino: -0.12, pad: -0.1, deer: -0.08, pumpkin: -0.08 })[hkind]; if (near() || frogBandTop) { search: for (const sc of [1]) for (let tl = ftk === undefined ? 0.08 : ftk, n9 = 0; n9 < 1; n9++) { let dy = 0; put(tl, sc, 0); for (let n = 0; n < 12 && gap() < Math.min(g0, 0) - 0.002; n++) { dy += 0.006; put(tl, sc, dy); } for (let n = 0; n < 12 && gap() > 0.012; n++) { dy -= 0.006; put(tl, sc, dy); } ft = [tl, sc, dy]; break search; }
            put(0, 1, 0); }
          memo.frogTilt = ft; }
        if (ft) { put(ft[0], ft[1], ft[2]); root.updateMatrixWorld(true); } }
      if (c.ear === 'bunny' && !V.lop && hkind === 'chef') {   // round 8 (p98): a smaller toque for the bunny - the ears come through its top
        let tk = memo.tallK;
        if (tk === undefined) { root.updateMatrixWorld(true); const invH = new THREE.Matrix4().copy(hs.matrixWorld).invert(), mm = new THREE.Matrix4();
          const bb = (objs) => { const b = new THREE.Box3(); for (const o of objs) o.traverse((m) => { if (!m.isMesh || m.userData.isOutline) return; const pa = m.geometry.attributes.position; mm.multiplyMatrices(invH, m.matrixWorld); for (let i = 0; i < pa.count; i += 2) b.expandByPoint(fv.fromBufferAttribute(pa, i).applyMatrix4(mm)); }); return b; };
          const hb = bb([headGear]), eb = bb(earAll); tk = memo.tallK = [THREE.MathUtils.clamp((eb.max.y - 0.35 * (eb.max.y - eb.min.y) - hb.min.y) / Math.max(1e-4, hb.max.y - hb.min.y), 0.62, 1), hb.min.y]; }   /* p170: full width, lower only */
        { const k9 = Math.max(tk[0], 0.8); headGear.position.y += (1 - k9) * (tk[1] - headGear.position.y); headGear.scale.y *= k9; headGear.rotation.x -= 0.3; headGear.position.z -= 0.0; } root.updateMatrixWorld(true);   /* p185 */
      }
      if (hkind === 'robot' && c.ear === 'floppy') { headGear.traverse((m) => { if (m.isMesh && !m.userData.isOutline && m.geometry.type === 'CylinderGeometry' && m.geometry.parameters.radiusTop === 0.2 && Math.abs(m.position.x) > 0.9) { m.position.x = Math.sign(m.position.x) * 0.93; m.position.z = 0.52; m.rotation.y = -Math.sign(m.position.x) * 0.5; } }); root.updateMatrixWorld(true); }   /* p157: ear bolts in front of the floppy ears */
      if (c.ear === 'bunny' && !V.lop && (hkind === 'cowboy' || hkind === 'tricorn')) {   /* p153: lower crown for the bunny */
        let sq = memo.squatK;
        if (sq === undefined) { root.updateMatrixWorld(true); const invH = new THREE.Matrix4().copy(hs.matrixWorld).invert(), mm = new THREE.Matrix4();
          const bb = (objs) => { const b = new THREE.Box3(); for (const o of objs) o.traverse((m) => { if (!m.isMesh || m.userData.isOutline) return; const pa = m.geometry.attributes.position; mm.multiplyMatrices(invH, m.matrixWorld); for (let i = 0; i < pa.count; i += 2) b.expandByPoint(fv.fromBufferAttribute(pa, i).applyMatrix4(mm)); }); return b; };
          const hb = bb([headGear]), eb = bb(earAll); sq = memo.squatK = [THREE.MathUtils.clamp(0.5 * (eb.max.y - hb.min.y) / Math.max(1e-4, hb.max.y - hb.min.y), 0.7, 1), hb.min.y]; }
        headGear.position.y += (1 - sq[0]) * (sq[1] - headGear.position.y); headGear.scale.y *= sq[0]; root.updateMatrixWorld(true);
      }
      { const hk2 = hkind || (GI.head === 'h_focus' ? 'visor' : '');   /* p145: openings for bunny ears that come through a closed hat */
        if (c.ear === 'bunny' && !V.lop && ['visor', 'ninja', 'straw', 'tricorn', 'wizard', 'cowboy', 'chef', 'beanie', 'kabuto', 'police', 'pumpkin', 'hero', 'turban', 'dino', 'pad', 'robot', 'deer'].includes(hk2)) {   /* p164: hem = edge of the opening of p151 */
          let hems = memo.earHem;
          if (!hems) { hems = []; root.updateMatrixWorld(true); const gm = []; headGear.traverse((m) => { if (m.isMesh && !m.userData.isOutline && m.visible && !m.material.transparent) gm.push(m); });
            const sides = gm.map((m) => m.material.side); for (const m of gm) m.material.side = THREE.DoubleSide; const rcE = new THREE.Raycaster(), invG = new THREE.Matrix4().copy(headGear.matrixWorld).invert(), d = new THREE.Vector3(), o = new THREE.Vector3();
            for (const e of earAll) { if (!e.visible) continue; const pts = []; let ok = true;
              for (let k = 0; k < 20 && ok; k++) { const a = k / 20 * Math.PI * 2; o.set(Math.cos(a) * 0.111, 0.62, 0.005 + Math.sin(a) * 0.090); d.set(o.x, -0.3, o.z); e.localToWorld(o); e.localToWorld(d); d.sub(o); const L = d.length(); d.multiplyScalar(1 / L); rcE.set(o, d); rcE.far = L;
                const hit = rcE.intersectObjects(gm, false)[0]; if (!hit) ok = false; else pts.push(hit.point.clone()); }
              for (let k = 0; ok && k < pts.length; k++) if (pts[k].distanceTo(pts[(k + 1) % pts.length]) > 0.075) ok = false;
              if (ok) hems.push(pts.map((p) => p.applyMatrix4(invG).toArray()).flat()); }
            gm.forEach((m, i) => { m.material.side = sides[i]; }); memo.earHem = hems; }
          const hemM = toon(shadeHex(GL.head, -0.35)), hsc = headGear.getWorldScale(new THREE.Vector3()).x || 1;
          for (const fl of hems) { const pts = []; for (let i = 0; i < fl.length; i += 3) pts.push(new THREE.Vector3(fl[i], fl[i + 1], fl[i + 2]));
            const hem = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 40, 0.0075 / hsc, 5, true), hemM); hem.userData.noOutline = true; headGear.add(hem); }
          root.updateMatrixWorld(true); } }
      { const hk3 = hkind || (GI.head === 'h_focus' ? 'visor' : '');   /* p151: real ear openings in closed hats (bunny, dog) */
        const COVER = ['visor', 'ninja', 'straw', 'tricorn', 'wizard', 'cowboy', 'chef', 'beanie', 'kabuto', 'police', 'pumpkin', 'hero', 'turban', 'dino', 'pad', 'robot', 'deer'], cutEars = (((c.ear === 'bunny' && !V.lop) || c.ear === 'floppy' || c.id === 'koala') && COVER.includes(hk3)) || (c.ear === 'bunny' && !V.lop && hkind === 'royal'), cutHair = c.id === 'unicorn' && hkind !== 'astro' && hkind !== 'halo', band9 = GI.head === 'h_band' || ['antenna', 'mirror', 'horns', 'flowers'].includes(hkind), cutNew = (band9 || hkind === 'crown' || hkind === 'royal') && c.ear !== 'bunny';   /* p161 */   // unicorn: the mane locks / forelock lie OVER a band and come out of a slot at the back of a hood
        const cutSheep = c.id === 'sheep' && COVER.includes(hk3) && hk3 !== 'chef' && hk3 !== 'tricorn';   /* p163: openings for the curled horns */
        if (fittedFrogHat && memo.frogTilt) { let fc = memo.frogCut; const ms = []; headGear.traverse((m) => { if (m.isMesh && !m.userData.isOutline) ms.push(m); });   /* p182: openings for the eye domes */
          if (!fc) { root.updateMatrixWorld(true); const invH = new THREE.Matrix4().copy(hs.matrixWorld).invert(), mF = new THREE.Matrix4(), bx = V.eyeX || 0.17, rr = 0.115 + 0.02 / (hs.getWorldScale(new THREE.Vector3()).x || 1), eA = eyeAt[0], eX = Math.abs(eA[0]), eR = eA[3] * 1.17 + 0.012 / (hs.getWorldScale(new THREE.Vector3()).x || 1), gB = (x, y, z) => { const dx = Math.abs(x) - bx, dy = y - 0.23, dz = z - 0.10, ex9 = Math.abs(x) - eX, ey9 = y - eA[1], ez9 = z - eA[2] + 0.02; return Math.min(Math.sqrt(dx * dx + dy * dy + dz * dz) - rr, Math.sqrt(ex9 * ex9 + ey9 * ey9 + ez9 * ez9) - eR); };   /* p189: the eyes themselves stay free too (they stand in front of the domes) */
            fc = memo.frogCut = ms.map((m) => { mF.multiplyMatrices(invH, m.matrixWorld); return fitClipTris(m.geometry, mF.elements, gB, 2); }); }
          fc.forEach((c9, i) => { const m = ms[i]; if (!c9 || !m) return; const g0 = m.geometry, ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.BufferAttribute(c9[0], 3)); ng.setAttribute('normal', new THREE.BufferAttribute(c9[1], 3)); ng.type = g0.type; ng.parameters = g0.parameters; for (const ch of m.children) if (ch.isMesh && ch.geometry === g0) ch.geometry = ng; m.geometry = ng; if (!c9[0].length) m.visible = false; }); }
        if (cutEars || cutHair || cutNew || cutSheep) {
          const cutEnt = (cutEars || cutNew ? earAll : []).concat(cutHair || cutNew ? maneAll.concat(markTop) : []).concat(cutHair && COVER.includes(hk3) ? hornParts.filter((h) => h.geometry && h.geometry.type === 'ConeGeometry') : cutNew ? hornParts : []);   /* p161 */
          const gms = []; headGear.traverse((m) => { if (m.isMesh && !m.userData.isOutline) gms.push(m); }); let cuts = memo.earCut;
          if (cutHair && COVER.includes(hk3)) { let mh = memo.maneHide; const locks = []; for (const e of maneAll) e.traverse((m) => { if (m.isMesh && !m.userData.isOutline) locks.push(m); });   /* p172: locks under the hat are tucked away */
            if (!mh) { mh = []; root.updateMatrixWorld(true); const rcM = new THREE.Raycaster(), o0 = skull.getWorldPosition(new THREE.Vector3()), sides = gms.map((m) => m.material.side); for (const m of gms) m.material.side = THREE.DoubleSide;
              locks.forEach((m, i) => { let vis = true; for (let q = m; q && q !== root; q = q.parent) if (!q.visible) vis = false; if (!vis) return; if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); const cw = m.geometry.boundingSphere.center.clone().applyMatrix4(m.matrixWorld), d = cw.clone().sub(o0).normalize(); rcM.set(cw, d); rcM.far = 0.5; if (rcM.intersectObjects(gms, false).length) mh.push(i); });
              gms.forEach((m, i) => { m.material.side = sides[i]; }); memo.maneHide = mh; }
            for (const i of mh) if (locks[i]) locks[i].visible = false; }
          if (!cuts) { cuts = []; root.updateMatrixWorld(true); const vols = [], MG = cutEars && c.ear === 'bunny' ? 0.022 : cutEars && c.id === 'koala' && hk3 !== 'deer' ? 0.035 : 0.010, HH = 0.03 * 0.03;   /* p163 */
            for (const e of cutEnt) { let vis = true; for (let q = e; q && q !== root; q = q.parent) if (!q.visible) vis = false; if (!vis) continue; e.traverse((m) => { if (!m.isMesh || m.userData.isOutline || !m.visible) return; const ty = m.geometry.type, gp = m.geometry.parameters || {}; if (ty === 'ConeGeometry' || (cutNew && ty === 'CylinderGeometry')) { const sc = new THREE.Vector3().setFromMatrixScale(m.matrixWorld), s1 = Math.min(sc.x, sc.y, sc.z), rb = ty === 'ConeGeometry' ? gp.radius : gp.radiusBottom, rt = ty === 'ConeGeometry' ? 0 : gp.radiusTop; vols.push(cutNew ? { t: new THREE.Matrix4().copy(m.matrixWorld).invert().elements, cn: 1, rb, rt, h: gp.height, sx: sc.x, sy: sc.y, sz: sc.z, f: Math.min(0.97, gp.height / Math.hypot(gp.height, rb - rt)), ex: c.id === 'unicorn' ? 0.008 : 0 } : { t: new THREE.Matrix4().copy(m.matrixWorld).invert().elements, cn: 1, rb, rt, h: gp.height, sx: s1, sy: s1, sz: s1, f: 0.97, ex: 0.008 }); return; }   /* p161: unequal scale, cylinders */   // the unicorn's horn
              if (ty !== 'SphereGeometry' && ty !== 'CapsuleGeometry') return; if (cutEars && c.id === 'koala' && hk3 !== 'deer' && gp.radius < 0.15) return;
              const sc = new THREE.Vector3().setFromMatrixScale(m.matrixWorld), hl = ty === 'CapsuleGeometry' ? (gp.length !== undefined ? gp.length : gp.height) / 2 : 0;
              vols.push({ t: new THREE.Matrix4().copy(m.matrixWorld).invert().elements, hl, ax: 1 / (gp.radius + MG / sc.x), ay: 1 / (gp.radius + MG / sc.y), az: 1 / (gp.radius + MG / sc.z), mn: gp.radius * Math.min(sc.x, sc.y, sc.z) }); }); }
            const vsph = []; for (const e of cutEnt) e.traverse((m) => { if (!m.isMesh || m.userData.isOutline || !m.visible) return; if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); const bs = m.geometry.boundingSphere, sc = fq.setFromMatrixScale(m.matrixWorld); vsph.push([new THREE.Vector3().copy(bs.center).applyMatrix4(m.matrixWorld), bs.radius * Math.max(sc.x, sc.y, sc.z) + 0.02]); });   // a gear mesh that comes near none of them is left alone
            if (cutSheep) head.traverse((m) => { if (!m.isMesh || m.userData.isOutline || !m.visible || !m.material.color || m.material.color.getHex() !== 0xcdbb9c) return; const pa = m.geometry.attributes.position; for (let k = 0; k + 16 <= pa.count; k += 16) { const cz = new THREE.Vector3(); let R = 0; for (let i = k; i < k + 16; i++) cz.add(fv.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld)); cz.multiplyScalar(1 / 16); for (let i = k; i < k + 16; i++) R = Math.max(R, cz.distanceTo(fv.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld))); vols.push({ t: new THREE.Matrix4().makeTranslation(-cz.x, -cz.y, -cz.z).elements, hl: 0, ax: 1 / (R + MG), ay: 1 / (R + MG), az: 1 / (R + MG), mn: R }); vsph.push([cz, R + 0.02]); } });
            for (const v of vols) { const M = new THREE.Matrix4().fromArray(v.t).invert(), sc = new THREE.Vector3().setFromMatrixScale(M); v.c = new THREE.Vector3().setFromMatrixPosition(M); v.R = (v.cn ? Math.hypot(v.h / 2, Math.max(v.rb, v.rt)) : Math.max(1 / v.ax, 1 / v.ay, 1 / v.az) + v.hl) * Math.max(sc.x, sc.y, sc.z) + MG + 0.04; }   /* p165: a ball round every cut volume */
            const nearV = (x, y, z, tr) => { for (const v of vols) { const dx = x - v.c.x, dy = y - v.c.y, dz = z - v.c.z, rr = v.R + tr; if (dx * dx + dy * dy + dz * dz < rr * rr) return true; } return false; };
            const ss = new THREE.Vector3().setFromMatrixScale(skull.matrixWorld), sT = invSk.elements, sax = 1 / (0.34 - 0.018 / ss.x), say = 1 / (0.34 - 0.018 / ss.y), saz = 1 / (0.34 - 0.018 / ss.z), smn = 0.3 * Math.min(ss.x, ss.y, ss.z), HH2 = 0.06 * 0.06;
            const evS = (x, y, z) => (Math.sqrt(((sT[0] * x + sT[4] * y + sT[8] * z + sT[12]) * sax) ** 2 + ((sT[1] * x + sT[5] * y + sT[9] * z + sT[13]) * say) ** 2 + ((sT[2] * x + sT[6] * y + sT[10] * z + sT[14]) * saz) ** 2) - 1) * smn;   // (coarse: 6 cm, nobody sees that edge)   // the part of a cut piece that lies deep inside the skull is dropped as well (brim discs run through the head; with the ear notches they read as two separate tongues)
            // ev: lower bound of the signed distance (m) to the inflated ears (negative inside)
            const ev = (x, y, z, trS) => { let b = 9; for (const v of vols) { if (trS !== undefined) { const ex = x - v.c.x, ey = y - v.c.y, ez = z - v.c.z, er = v.R + trS; if (ex * ex + ey * ey + ez * ez > er * er) continue; }   /* p179 */ const t = v.t, lx = t[0] * x + t[4] * y + t[8] * z + t[12], ly = t[1] * x + t[5] * y + t[9] * z + t[13], lz = t[2] * x + t[6] * y + t[10] * z + t[14]; if (v.cn) { const rho = Math.hypot(lx, lz), sr = v.sx === v.sz || rho < 1e-6 ? Math.min(v.sx, v.sz) : Math.hypot(lx * v.sx, lz * v.sz) / rho, dd = Math.max((rho - (v.rb + (v.rt - v.rb) * Math.max(0, Math.min(1, 0.5 + ly / v.h)))) * sr * v.f, (Math.abs(ly) - v.h / 2) * v.sy) - MG - v.ex; if (dd < b) b = dd; continue; } const dy = ly - Math.max(-v.hl, Math.min(v.hl, ly)), d = (Math.sqrt((lx * v.ax) ** 2 + (dy * v.ay) ** 2 + (lz * v.az) ** 2) - 1) * v.mn; if (d < b) b = d; } return b; };
            const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2, mid = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t, a[4] + (b[4] - a[4]) * t, a[5] + (b[5] - a[5]) * t];
            if (vols.length) gms.forEach((m, mi) => { const g0 = m.geometry, pa = g0.attributes.position, na = g0.attributes.normal; if (!m.visible || !pa || !na || m.material.transparent || m.material.map) return;
              { if (!g0.boundingSphere) g0.computeBoundingSphere(); const bc = fv.copy(g0.boundingSphere.center).applyMatrix4(m.matrixWorld), sc = fq.setFromMatrixScale(m.matrixWorld), br = g0.boundingSphere.radius * Math.max(sc.x, sc.y, sc.z); let nr = false; for (const [vc, vr] of vsph) if (vc.distanceTo(bc) < vr + br) { nr = true; break; } if (!nr) return; }
              const ix = g0.index, nt = (ix ? ix.count : pa.count) / 3, out = [], st = [], cen = [0, 0, 0]; let changed = false;
              const vc6 = new Array(pa.count), V6 = (i) => { let v = vc6[i]; if (!v) { fv.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld); v = vc6[i] = [fv.x, fv.y, fv.z, na.getX(i), na.getY(i), na.getZ(i)]; } return v; };
              for (let t = 0; t < nt; t++) { const T0 = [V6(ix ? ix.getX(t * 3) : t * 3), V6(ix ? ix.getX(t * 3 + 1) : t * 3 + 1), V6(ix ? ix.getX(t * 3 + 2) : t * 3 + 2)], o0 = out.length; let chT = false; { const cx9 = (T0[0][0] + T0[1][0] + T0[2][0]) / 3, cy9 = (T0[0][1] + T0[1][1] + T0[2][1]) / 3, cz9 = (T0[0][2] + T0[1][2] + T0[2][2]) / 3, tr9 = Math.sqrt(Math.max((T0[0][0] - cx9) ** 2 + (T0[0][1] - cy9) ** 2 + (T0[0][2] - cz9) ** 2, (T0[1][0] - cx9) ** 2 + (T0[1][1] - cy9) ** 2 + (T0[1][2] - cz9) ** 2, (T0[2][0] - cx9) ** 2 + (T0[2][1] - cy9) ** 2 + (T0[2][2] - cz9) ** 2)); if (!nearV(cx9, cy9, cz9, tr9) && evS(cx9, cy9, cz9) > tr9) { out.push(T0[0], T0[1], T0[2]); continue; } } st.push(T0);   /* p175, p179 */
                while (st.length) { const [a, b, cc] = st.pop(); cen[0] = (a[0] + b[0] + cc[0]) / 3; cen[1] = (a[1] + b[1] + cc[1]) / 3; cen[2] = (a[2] + b[2] + cc[2]) / 3;
                  const tr = Math.sqrt(Math.max(d2(a, cen), d2(b, cen), d2(cc, cen))), dc = nearV(cen[0], cen[1], cen[2], tr) ? ev(cen[0], cen[1], cen[2], tr) : 9;
                  const dS = evS(cen[0], cen[1], cen[2]);
                  if (dc < -tr || dS < -tr) { changed = chT = true; continue; }
                  const nearE = dc <= tr; if (!nearE && dS > tr) { out.push(a, b, cc); continue; }
                  const lab = d2(a, b), lbc = d2(b, cc), lca = d2(cc, a), lm = Math.max(lab, lbc, lca);
                  if (!nearE && lm <= HH2) { if (dS < 0) changed = chT = true; else out.push(a, b, cc); continue; }
                  if (lm > HH) { if (lm === lab) { const m2 = mid(a, b, 0.5); st.push([a, m2, cc], [m2, b, cc]); } else if (lm === lbc) { const m2 = mid(b, cc, 0.5); st.push([a, b, m2], [a, m2, cc]); } else { const m2 = mid(cc, a, 0.5); st.push([a, b, m2], [m2, b, cc]); } continue; }
                  const P3 = [a, b, cc], D = P3.map((p) => Math.min(ev(p[0], p[1], p[2]), evS(p[0], p[1], p[2]))), poly = [];
                  for (let k = 0; k < 3; k++) { const p = P3[k], q = P3[(k + 1) % 3], dp = D[k], dq = D[(k + 1) % 3]; if (dp >= 0) poly.push(p); if ((dp >= 0) !== (dq >= 0)) poly.push(mid(p, q, dp / (dp - dq))); }
                  if (poly.length !== 3 || D[0] < 0 || D[1] < 0 || D[2] < 0) changed = chT = true;
                  for (let k = 1; k + 1 < poly.length; k++) out.push(poly[0], poly[k], poly[k + 1]); }
                if (!chT && out.length - o0 > 3) { out.length = o0; out.push(T0[0], T0[1], T0[2]); } }
              if (!changed) return; const inv = new THREE.Matrix4().copy(m.matrixWorld).invert(), pos = new Float32Array(out.length * 3), nrm = new Float32Array(out.length * 3);
              out.forEach((p, i) => { fv.set(p[0], p[1], p[2]).applyMatrix4(inv); pos[i * 3] = fv.x; pos[i * 3 + 1] = fv.y; pos[i * 3 + 2] = fv.z; fv.set(p[3], p[4], p[5]).normalize(); nrm[i * 3] = fv.x; nrm[i * 3 + 1] = fv.y; nrm[i * 3 + 2] = fv.z; });
              cuts.push([mi, pos, nrm]); });
            memo.earCut = cuts; }
          for (const [mi, pos, nrm] of cuts) { const m = gms[mi]; if (!m) continue; const g0 = m.geometry, ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.BufferAttribute(pos, 3)); ng.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
            ng.type = g0.type; ng.parameters = g0.parameters; for (const ch of m.children) if (ch.isMesh && ch.geometry === g0) ch.geometry = ng; m.geometry = ng; if (!pos.length) m.visible = false; }
        } }
      if (hkind === 'astro') {   // glass bubble: ears are tucked to fit inside it, native wings fold down outside it
        if (c.id === 'koala') { root.updateMatrixWorld(true); const mE = new THREE.Matrix4(), iE = new THREE.Matrix4(), KA = 14, U0 = 0.045, PM = 1.45;   /* p193: ear discs curled back inside the helmet */
          for (const e of earAll) { const sd = Math.sign(e.position.x) || 1, invE = new THREE.Matrix4().copy(e.matrixWorld).invert();
            e.traverse((m) => { if (!m.isMesh) return; const g0 = m.geometry, ng = g0.clone(), pa = ng.attributes.position; mE.multiplyMatrices(invE, m.matrixWorld); iE.copy(mE).invert();
              for (let i = 0; i < pa.count; i++) { fv.fromBufferAttribute(pa, i).applyMatrix4(mE); const u = sd * fv.x - U0; if (u > 0) { const ph = Math.min(KA * u, PM), ex = u - ph / KA, z = fv.z; fv.x = sd * (U0 + Math.sin(ph) / KA + ex * Math.cos(ph) + z * Math.sin(ph)); fv.z = -(1 - Math.cos(ph)) / KA - ex * Math.sin(ph) + z * Math.cos(ph); } fv.applyMatrix4(iE); pa.setXYZ(i, fv.x, fv.y, fv.z); }
              ng.computeVertexNormals(); ng.type = g0.type; ng.parameters = g0.parameters; if (!m.userData.isOutline) m.userData.fitRestGeo = g0; m.geometry = ng; }); }
          root.updateMatrixWorld(true); }
        let dome = null; headGear.traverse((m) => { if (m.isMesh && m.geometry.type === 'SphereGeometry' && m.material.transparent && (!dome || m.geometry.parameters.radius < dome.geometry.parameters.radius) && m.geometry.parameters.thetaStart === 0 && m.geometry.parameters.phiLength > 6) dome = m; });
        if (dome) {
          headGear.updateWorldMatrix(true, true); const inv = new THREE.Matrix4().copy(dome.matrixWorld).invert(), DRr = dome.geometry.parameters.radius;
          const reach = (obj) => { let mx = 0; obj.updateWorldMatrix(true, true); obj.traverse((m) => { if (!m.isMesh || m.userData.isOutline) return; const pa = m.geometry.attributes.position; for (let i = 0; i < pa.count; i += 2) mx = Math.max(mx, fv.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv).length()); }); return mx / DRr; };
          if (!dome.geometry.boundingBox) dome.geometry.computeBoundingBox(); const rimY = dome.geometry.boundingBox.min.y;
          // [inside, outside] vertex counts of an object against the glass: inside = within the sphere and above its rim
          const io = (obj) => { let ni = 0, no = 0; obj.updateWorldMatrix(true, true); obj.traverse((m) => { if (!m.isMesh || m.userData.isOutline) return; const pa = m.geometry.attributes.position; for (let i = 0; i < pa.count; i += 2) { fv.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv); if (fv.length() < DRr * 0.96 && fv.y > rimY) ni++; else no++; } }); return [ni, no]; };
          // round 4: the helmet is shaped for this head (fishbowl); nothing of the head is folded or hidden
          { const pts = [], skip = new Set([headGear, faceG, neckG]);
            const take = (o) => { if (skip.has(o) || !o.visible) return; if (o.isMesh && !o.userData.isOutline && o.geometry.attributes.position && !(o.material && o.material.transparent)) { const pa = o.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / 160)); for (let i = 0; i < pa.count; i += st) pts.push(new THREE.Vector3().fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv).multiplyScalar(1 / DRr)); } for (const k of o.children) take(k); };
            head.updateWorldMatrix(true, true); take(head);
            const yr = rimY / DRr, rc = Math.sqrt(Math.max(0.05, 1 - yr * yr)), M = 0.92; let K = memo.bowl;
            if (!K) { K = [1, 1, 1, 0];   // kx, ky (above the collar plane), kz, forward shift (in bubble radii)
              const dp = dome.geometry.attributes.position, NB = 24, pr = new Array(NB + 1).fill(0); for (let i = 0; i < dp.count; i++) { const bn = THREE.MathUtils.clamp(Math.round((dp.getY(i) / DRr - yr) / (1 - yr) * NB), 0, NB); pr[bn] = Math.max(pr[bn], Math.hypot(dp.getX(i), dp.getZ(i)) / DRr); }
              for (let i = 1; i <= NB; i++) if (!pr[i]) pr[i] = pr[i - 1];
              const profAt = (y) => { const f = THREE.MathUtils.clamp((y - yr) / (1 - yr) * NB, 0, NB - 1e-6), i0 = Math.floor(f); return Math.max(0.05, pr[i0] + (pr[i0 + 1] - pr[i0]) * (f - i0)); };
              const viol = (q) => { if (q.y < yr - 0.55) return [0, 0, 0, 0]; const x = q.x / K[0], z = (q.z - K[3]) / K[2], y = yr + (q.y - yr) / K[1], v1 = y <= 0.3 ? Math.sqrt(x * x + z * z) / (profAt(Math.max(y, yr)) * (y < yr + 0.25 ? 0.78 : M)) : 0, v2 = y > 0.3 ? Math.sqrt(x * x + y * y + z * z) / M : 0;
                return v2 >= v1 ? [v2, x * x, y * y, z * z] : [v1, x * x, 0, z * z]; };
              const ptsV = pts.filter((q) => q.y >= yr - 0.55), violS = (q) => { const x = q.x / K[0], z = (q.z - K[3]) / K[2], y = yr + (q.y - yr) / K[1], v1 = y <= 0.3 ? Math.sqrt(x * x + z * z) / (profAt(Math.max(y, yr)) * (y < yr + 0.25 ? 0.78 : M)) : 0, v2 = y > 0.3 ? Math.sqrt(x * x + y * y + z * z) / M : 0; return v2 >= v1 ? v2 : v1; };   /* p177: the scan compares numbers; the details of the winner are worked out once */
              for (let it = 0; it < 120; it++) { let w = null, wq = null, wv = -1; for (const q of ptsV) { const v = violS(q); if (v > wv) { wv = v; wq = q; } } if (wq) w = viol(wq);
                if (!w || w[0] <= 1) break; const f = Math.min(1.04, w[0]);
                if (w[2] >= w[1] && w[2] >= w[3]) K[1] = Math.min(2.2, K[1] * f); else if (w[1] >= w[3]) K[0] = Math.min(2.0, K[0] * f);
                else { K[2] = Math.min(1.8, K[2] * Math.sqrt(f)); K[3] = THREE.MathUtils.clamp(K[3] + Math.sign(wq.z - K[3]) * 0.012, -0.5, 0.5); } }
              memo.bowl = K; }
            if (c.id === 'koala' && K[1] < 0.85 * K[0]) K = [K[0], 0.85 * K[0], K[2], K[3]];   /* p184 */
            headGear.updateWorldMatrix(true, true); const rel = new THREE.Matrix4().copy(headGear.matrixWorld).invert().multiply(dome.matrixWorld), ce = new THREE.Vector3().setFromMatrixPosition(rel), sd = new THREE.Vector3().setFromMatrixColumn(rel, 0).length();
            const t = new THREE.Vector3(ce.x * (1 - K[0]), (ce.y + sd * rimY) * (1 - K[1]), ce.z * (1 - K[2]) + sd * DRr * K[3]).multiply(headGear.scale).applyQuaternion(headGear.quaternion);
            headGear.position.add(t); headGear.scale.x *= K[0]; headGear.scale.y *= K[1]; headGear.scale.z *= K[2]; fitBubbleK = K;
            headGear.updateWorldMatrix(true, true); inv.copy(dome.matrixWorld).invert();
            { const sm = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };   /* p156: flattened lower front quarters */
              const wz = (x, y, z) => { const az = Math.atan2(Math.abs(x), z), u = Math.abs(az - 0.87) / 0.87; return (u >= 1 ? 0 : Math.cos(u * Math.PI / 2) ** 2) * sm((0.35 - y) / 0.35); };   /* p167: one wide lobe */   // x, y, z in bubble radii
              let F = memo.cheekG;
              if (F === undefined) { F = 0.86; const dp2 = dome.geometry.attributes.position, NB2 = 24, pr2 = new Array(NB2 + 1).fill(0);   // helmet profile (radius by height, bubble radii); below the rim: inside of the collar tube
                for (let i = 0; i < dp2.count; i++) { const bn = THREE.MathUtils.clamp(Math.round((dp2.getY(i) / DRr - yr) / (1 - yr) * NB2), 0, NB2); pr2[bn] = Math.max(pr2[bn], Math.hypot(dp2.getX(i), dp2.getZ(i)) / DRr); } for (let i = 1; i <= NB2; i++) if (!pr2[i]) pr2[i] = pr2[i - 1];
                for (const q of pts) { const x = q.x / K[0], z = (q.z - K[3]) / K[2], y = yr + (q.y - yr) / K[1]; if (y < yr - 0.3) continue; const w = wz(x, y, z); if (w < 0.05) continue; const pf = y >= yr ? pr2[THREE.MathUtils.clamp(Math.round((y - yr) / (1 - yr) * NB2), 0, NB2)] : pr2[0] - 0.14; F = Math.max(F, 1 - (1 - Math.hypot(x, z) / (0.94 * Math.max(0.2, pf))) / w); } F = Math.min(1, F); memo.cheekG = F; }
              if (K[0] < 1.2 || K[2] > 1.5) F = 1;   // wide bubbles reach the racket; not the long one of the unicorn (stretch in depth 1.66)   // only the wide bubbles (cat, dog, koala ...) reach the racket; the others keep the round collar
              if (F < 0.995) { const mm = new THREE.Matrix4(), mi = new THREE.Matrix4();
                headGear.traverse((m) => { if (!m.isMesh || m.userData.isOutline) return; const pa = m.geometry.attributes.position; mm.multiplyMatrices(inv, m.matrixWorld); mi.copy(mm).invert(); let ch = false;
                  for (let i = 0; i < pa.count; i++) { fv.fromBufferAttribute(pa, i).applyMatrix4(mm); const w = wz(fv.x / DRr, fv.y / DRr, fv.z / DRr); if (w < 1e-3) continue; const f = 1 - w * (1 - F); fv.x *= f; fv.z *= f; fv.applyMatrix4(mi); pa.setXYZ(i, fv.x, fv.y, fv.z); ch = true; }
                  if (ch) { pa.needsUpdate = true; m.geometry.computeVertexNormals(); m.geometry.computeBoundingBox(); m.geometry.computeBoundingSphere(); } }); } } }
          for (const w of nativeWings) { if (!io(w)[0]) continue; const hgs = fitHinge(w, homeBody, 1); if (hgs.length) for (let n = 0; n < 14 && io(hgs[0])[0] > 0; n++) hgs[0].rotation.z -= w.userData.fitWingSide * 0.1; }
          fitDome = dome;
        }
      }
    }
    // (2) the item on the back (and the astronaut bubble) against tail and wings. The tail root never moves; a jointed tail hangs
    // from a hinge just outside the body, and the ITEM takes the place a real one would: beside, above or leaning over the tail.
    const tailVsBack = !!GI.back && GI.back !== 'dn_back';
    if ((tailVsBack || fitDome) && (tailJoints.length || stubTail || nativeWings.length)) {
      const isRing = (o) => o.isMesh && o.geometry.type === 'TorusGeometry' && (o.geometry.parameters.radius === .266 || o.geometry.parameters.radius === .272), isStrap = (o) => o.userData.fitStrap || isRing(o);
      // surface samples of a set of meshes (local coordinates per mesh): vertices, and extra points on large triangles
      const sampler = (meshes) => meshes.map((o) => { const pa = o.geometry.attributes.position, ix = o.geometry.index, pts = [], A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), st = Math.max(1, Math.ceil(pa.count / 500));
        for (let i = 0; i < pa.count; i += st) pts.push(new THREE.Vector3().fromBufferAttribute(pa, i));
        o.updateWorldMatrix(true, false); const sc = fq.setFromMatrixScale(o.matrixWorld), k = Math.max(sc.x, sc.y, sc.z), nt = (ix ? ix.count : pa.count) / 3, tst = Math.max(1, Math.ceil(nt / 700));
        for (let t = 0; t < nt; t += tst) { const i0 = ix ? ix.getX(t * 3) : t * 3, i1 = ix ? ix.getX(t * 3 + 1) : t * 3 + 1, i2 = ix ? ix.getX(t * 3 + 2) : t * 3 + 2; A.fromBufferAttribute(pa, i0); B.fromBufferAttribute(pa, i1); C.fromBufferAttribute(pa, i2);
          const e = Math.max(A.distanceTo(B), B.distanceTo(C), C.distanceTo(A)) * k; if (e < 0.03) continue; const n = Math.min(6, Math.ceil(e / 0.03));
          for (let u = 1; u < n; u++) for (let w2 = 1; w2 < n - u; w2++) pts.push(new THREE.Vector3().copy(A).multiplyScalar(1 - (u + w2) / n).addScaledVector(B, u / n).addScaledVector(C, w2 / n)); }
        return [o, pts]; });
      const invJ = new THREE.Matrix4(), sb = stubTail ? (stubTail.geometry.boundingSphere || (stubTail.geometry.computeBoundingSphere(), stubTail.geometry.boundingSphere)) : null;
      // p101: triangles of the meshes of `smp` that come inside a tail segment / ball tail (each obstacle is mapped to the unit sphere)   /* p101 */
      const tU = new THREE.Matrix4(), tT = new THREE.Matrix4(), tM = new THREE.Matrix4(), tTri = new THREE.Triangle(), tO = new THREE.Vector3(), tC = new THREE.Vector3(); let tV = new Float64Array(3000);
      const triHit = (smp, obs, any) => { let n = 0;
        for (const [iv, kind, j] of obs) { if (kind === 2) continue;
          if (kind === 0) tU.makeScale(1 / j.ea, 1 / j.eh, 1 / j.eb).multiply(tT.makeTranslation(0, -j.ec, 0)).multiply(iv); else tU.makeScale(1 / sb.radius, 1 / sb.radius, 1 / sb.radius).multiply(tT.makeTranslation(-sb.center.x, -sb.center.y, -sb.center.z)).multiply(iv);
          const thr = kind === 0 ? 0.94 : 0.96;
          for (const [o] of smp) { const ge = o.geometry, bs = ge.boundingSphere || (ge.computeBoundingSphere(), ge.boundingSphere); tM.multiplyMatrices(tU, o.matrixWorld); const e = tM.elements, kk = Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]));
            if (tC.copy(bs.center).applyMatrix4(tM).length() > 1 + bs.radius * kk) continue;
            const pa = ge.attributes.position, ix = ge.index, nt = (ix ? ix.count : pa.count) / 3;
            /* p121 */ const nv = pa.count; if (tV.length < nv * 3) tV = new Float64Array(nv * 3);
            for (let i = 0; i < nv; i++) { tTri.a.fromBufferAttribute(pa, i).applyMatrix4(tM); tV[i * 3] = tTri.a.x; tV[i * 3 + 1] = tTri.a.y; tV[i * 3 + 2] = tTri.a.z; }
            for (let t = 0; t < nt; t++) { const ia = (ix ? ix.getX(t * 3) : t * 3) * 3, ib = (ix ? ix.getX(t * 3 + 1) : t * 3 + 1) * 3, ic = (ix ? ix.getX(t * 3 + 2) : t * 3 + 2) * 3;
              const ax = tV[ia], ay = tV[ia + 1], az = tV[ia + 2], bx = tV[ib], by = tV[ib + 1], bz = tV[ib + 2], cx = tV[ic], cy = tV[ic + 1], cz = tV[ic + 2];
              if ((ax > 1 && bx > 1 && cx > 1) || (ax < -1 && bx < -1 && cx < -1) || (ay > 1 && by > 1 && cy > 1) || (ay < -1 && by < -1 && cy < -1) || (az > 1 && bz > 1 && cz > 1) || (az < -1 && bz < -1 && cz < -1)) continue;
              tTri.a.set(ax, ay, az); tTri.b.set(bx, by, bz); tTri.c.set(cx, cy, cz);
              if (tTri.closestPointToPoint(tO.set(0, 0, 0), tC).lengthSq() < thr) { n++; if (any) return 1; } } } }
        return n; };
      // number of sample points inside the tail (and, with `wings`, inside a wing)
      /* p133 */ let tailFresh = false; const obC = new Map();
      const refreshObstacles = () => {
        backG.updateMatrixWorld(true);
        if (tailJoints.length && !tailFresh) { tailJoints[0].g.updateWorldMatrix(true, true); tailFresh = true; }
      };
      const obsOf = (obj, kind, j) => { const e = obj.matrixWorld.elements; let c = obC.get(obj);   // [inverse world matrix, kind, parameters] + bounding ball of an obstacle, kept while its world matrix stays the same
        if (c && c.kind === kind && c.j === j) { let same = true; for (let i = 0; i < 16; i++) if (c.m[i] !== e[i]) { same = false; break; } if (same) return c; }
        const iv = new THREE.Matrix4().copy(obj.matrixWorld).invert(), mw = new THREE.Matrix4().copy(iv).invert(), cc = kind === 0 ? new THREE.Vector3(0, j.ec, 0) : kind === 1 ? sb.center.clone() : new THREE.Vector3(), R = kind === 0 ? fitNorm3(mw.elements, j.ea, j.eh, j.eb) : (kind === 1 ? sb.radius : Math.hypot(j.height / 2, j.radius + 0.008)) * fitNorm3(mw.elements, 1, 1, 1); cc.applyMatrix4(mw);   // radius of a ball round the obstacle: its half-axes carried into the world
        c = { m: Float64Array.from(e), kind, j, ob: [iv, kind, j], bb: [cc, R * 1.001 + 1e-6], ea: kind === 0 ? j.ea : 0, eh: kind === 0 ? j.eh : 0, eb: kind === 0 ? j.eb : 0, ec: kind === 0 ? j.ec : 0 }; obC.set(obj, c); return c; };
      const pen = (smp, wings, any) => { refreshObstacles(); let n = 0; const obs = [], obB = [], obAdd = (obj, kind, j) => { let c = obsOf(obj, kind, j); if (kind === 0 && (c.ea !== j.ea || c.eh !== j.eh || c.eb !== j.eb || c.ec !== j.ec)) { obC.delete(obj); c = obsOf(obj, kind, j); } obs.push(c.ob); obB.push(c.bb); };
        for (const j of tailJoints) obAdd(j.fr || j.g, 0, j);
        if (stubTail) obAdd(stubTail, 1, null);
        if (wings) for (const w of nativeWings) { if (w.userData.fitHinges && w.userData.fitHinges.length) continue; obAdd(w, 2, w.geometry.parameters); }
        const rootC = tailJoints.length ? tailJoints[0].g.getWorldPosition(new THREE.Vector3()) : null, rootR = tailJoints.length ? Math.max(tailJoints[0].ea, tailJoints[0].eb) * root.getWorldScale(new THREE.Vector3()).x : 0;
        /* p122 */ const frob = (m) => fitNorm3(m.elements, 1, 1, 1);   // (p133: the largest stretch instead of the Frobenius norm - the balls of p122 / p125 were up to 1.73 times too big)
        let pO = null; const pA = [];
        for (const [o, pts] of smp) { if (!pts.length) continue;
          if (!pts.fitB) { const cc = new THREE.Vector3(); for (const p of pts) cc.add(p); cc.multiplyScalar(1 / pts.length); let r = 0; for (const p of pts) r = Math.max(r, p.distanceTo(cc)); pts.fitB = [cc, r]; }
          const mc = fq.copy(pts.fitB[0]).applyMatrix4(o.matrixWorld).clone(), mr = pts.fitB[1] * frob(o.matrixWorld) * 1.001 + 1e-6, act = obs.filter((q, i) => mc.distanceTo(obB[i][0]) < obB[i][1] + mr);
          let arms = wings && !any; if (arms) { const mu = mc.clone().applyMatrix4(invUp), ay = Math.min(shoulderY, Math.max(shoulderY - 0.32, mu.y)); if (Math.hypot(Math.abs(mu.x) - shoulderX, mu.y - ay, mu.z) > 0.062 + mr * frob(invUp) * 1.001 + 1e-6) arms = false; }   // no point of this mesh can be in a resting arm
          if (!act.length && !arms && !(rootC && mc.distanceTo(rootC) < rootR + mr)) continue;
          /* p125 */ const np = pts.length, mwE = o.matrixWorld.elements, uE = invUp.elements; let K = pts.fitK;
          if (!K) { const nc = Math.ceil(np / 16); K = pts.fitK = { P: new Float64Array(np * 3), L: new Float64Array(nc * 4), L2: new Float64Array(Math.ceil(nc / 16) * 4), W: new Float64Array(np * 3), Wm: new Float64Array(16).fill(NaN), Wv: new Uint8Array(nc) };
            for (let i = 0; i < np; i++) { K.P[i * 3] = pts[i].x; K.P[i * 3 + 1] = pts[i].y; K.P[i * 3 + 2] = pts[i].z; } fitBalls(K.P, np, 16, K.L); fitBalls(K.P, np, 256, K.L2); }
          { let same = true; for (let i = 0; i < 16; i++) if (K.Wm[i] !== mwE[i]) { same = false; break; } if (!same) { K.Wv.fill(0); for (let i = 0; i < 16; i++) K.Wm[i] = mwE[i]; } }   // world points are kept while the mesh stays where it is
          if (!pO) { pO = new Float64Array(obs.length * 28); for (let b = 0; b < obs.length; b++) { const ob = obs[b], e = ob[0].elements, k = b * 28, j = ob[2]; for (let i = 0; i < 16; i++) pO[k + i] = e[i]; pO[k + 16] = ob[1];
              if (ob[1] === 0) { pO[k + 17] = j.ea; pO[k + 18] = j.eh; pO[k + 19] = j.eb; pO[k + 20] = j.ec; pO[k + 25] = 1 / j.ea; pO[k + 26] = 1 / j.eh; pO[k + 27] = 1 / j.eb; } else if (ob[1] === 1) { pO[k + 17] = sb.center.x; pO[k + 18] = sb.center.y; pO[k + 19] = sb.center.z; pO[k + 20] = sb.radius * 0.95; } else { pO[k + 17] = j.height; pO[k + 18] = j.radius; }
              pO[k + 21] = obB[b][0].x; pO[k + 22] = obB[b][0].y; pO[k + 23] = obB[b][0].z; pO[k + 24] = obB[b][1]; } }
          pA.length = 0; for (const q of act) pA.push(obs.indexOf(q));
          const aff = mwE[3] === 0 && mwE[7] === 0 && mwE[11] === 0 && mwE[15] === 1 && uE[3] === 0 && uE[7] === 0 && uE[11] === 0 && uE[15] === 1;
          const got = fitPenPts(K, np, mwE, aff, frob(o.matrixWorld) * 1.001, frob(invUp) * 1.001, pO, pA, pA.length, !!rootC, rootC ? rootC.x : 0, rootC ? rootC.y : 0, rootC ? rootC.z : 0, rootR, uE, arms, shoulderX, shoulderY, !!any);
          if (got < 0) return 1; n += got; }
        return n || Math.min(0.9, 0.02 * triHit(smp, obs, any)); };   // the triangles only when the sample points found nothing; crossing triangles count less than one sample point inside
      const payload = []; if (tailVsBack) backG.traverse((o) => { if (o.isMesh && !o.userData.isOutline && !isStrap(o)) payload.push(o); });
      const capeM = ['ry_back', 'hr_back', 'wz_back'].includes(GI.back) ? payload.find((o) => o.geometry.type === 'SphereGeometry' && Math.abs((o.geometry.parameters.thetaStart || 0) - 0.4) < 1e-6) : null;
      if (capeM) { const gp = capeM.geometry.parameters, recut = (tl) => { capeM.geometry.dispose(); capeM.geometry = new THREE.SphereGeometry(gp.radius, gp.widthSegments, gp.heightSegments, gp.phiStart, gp.phiLength, gp.thetaStart, tl); };
        const capeHit = () => { const smp = sampler([capeM]); if (pen(smp, false, true)) return true; if (stubTail) { const cW = stubTail.localToWorld(sb.center.clone()), rW = sb.radius * stubTail.getWorldScale(new THREE.Vector3()).x * 1.2 + 0.012; for (const [o, ps] of smp) for (const p of ps) if (fv.copy(p).applyMatrix4(o.matrixWorld).distanceTo(cW) < rW) return true; } return false; };
        if (memo.cape === undefined) { let tl = gp.thetaLength, ok = !capeHit(); while (!ok && tl > 0.52) { tl -= 0.1; recut(tl); ok = !capeHit(); } if (tailJoints.length && tl < 0.72) { tl = 0.72; recut(tl); ok = true; }   /* p95: never less than a short shoulder cape - the tail hangs under it */ if (!ok) { tl = gp.thetaLength; recut(tl); } memo.cape = tl; }
        else if (Math.abs(memo.cape - gp.thetaLength) > 1e-6) recut(memo.cape); }   // round 6: a cape over a tail becomes shorter
      const smpItem = sampler(payload), smpDome = fitDome ? sampler([fitDome]) : [], smpAll = smpItem.concat(smpDome);
      const rcT = new THREE.Raycaster(), rA = new THREE.Vector3(), rB = new THREE.Vector3(), rD = new THREE.Vector3(), rayPl = payload.concat(fitDome ? [fitDome] : []);
      const rTriC = new Map(), rayAny = (list) => fitRayHit(rcT, list, rTriC, false), T5 = [[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]], T5b = [[0, 0], [0.95, 0], [-0.95, 0], [0, 0.95], [0, -0.95]], T5e = [-0.8, -0.4, 0, 0.4, 0.8];
      const tailRays = (wings) => { refreshObstacles(); let n = 0; if (!rayPl.length) return 0;
        if (wings) for (const w of nativeWings) { if (w.userData.fitHinges && w.userData.fitHinges.length) continue; const gp = w.geometry.parameters, cs = [[0, gp.height / 2, 0]]; for (const th of [0, 2.0944, 4.1888]) cs.push([gp.radius * Math.sin(th), -gp.height / 2, gp.radius * Math.cos(th)]);
          w.updateWorldMatrix(true, false); for (const [i, j] of [[0, 1], [0, 2], [0, 3], [1, 2], [2, 3], [3, 1]]) { rA.set(cs[i][0], cs[i][1], cs[i][2]); rB.set(cs[j][0], cs[j][1], cs[j][2]); rA.applyMatrix4(w.matrixWorld); rB.applyMatrix4(w.matrixWorld); const len = rD.subVectors(rB, rA).length(); if (len < 1e-5) continue; rD.multiplyScalar(1 / len); rcT.set(rA, rD); rcT.far = len; if (rayAny(payload)) n++; rcT.set(rB, rD.negate()); if (rayAny(payload)) n++; } }
        for (const j of tailJoints) for (const [ox, oz] of T5) { if (!ox && !oz) (j.fr || j.g).updateWorldMatrix(true, false);   /* the first of the five rays of a segment */ const jw = (j.fr || j.g).matrixWorld; rA.set(ox * j.ea, j.ec - 0.9 * j.eh * (ox || oz ? 0.6 : 1), oz * j.eb); rB.set(ox * j.ea, j.ec + 0.9 * j.eh * (ox || oz ? 0.6 : 1), oz * j.eb); rA.applyMatrix4(jw); rB.applyMatrix4(jw);
          const len = rD.subVectors(rB, rA).length(); if (len < 1e-5) continue; rD.multiplyScalar(1 / len); rcT.set(rA, rD); rcT.far = len; if (rayAny(rayPl)) n++; rcT.set(rB, rD.negate()); if (rayAny(rayPl)) n++; }
        if ((!wings || loops.length) && tailJoints.length) { const bxs = []; for (const o of payload) { const bb = o.geometry.boundingBox || (o.geometry.computeBoundingBox(), o.geometry.boundingBox); if (Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) < 0.05) continue; bxs.push([bb, new THREE.Matrix4().copy(o.matrixWorld).invert()]); }
          if (bxs.length) for (const j of tailJoints) { (j.fr || j.g).updateWorldMatrix(true, false); const jw = (j.fr || j.g).matrixWorld; for (const e of T5e) for (const [ox, oz] of T5b) { rA.set(ox * j.ea, j.ec + e * j.eh, oz * j.eb); rA.applyMatrix4(jw); for (const [bb, iv] of bxs) { rB.copy(rA).applyMatrix4(iv); if (rB.x > bb.min.x - 0.02 && rB.x < bb.max.x + 0.02 && rB.y > bb.min.y - 0.02 && rB.y < bb.max.y + 0.02 && rB.z > bb.min.z - 0.02 && rB.z < bb.max.z + 0.02) { n++; break; } } } } }   /* p94: a tail inside a piece */
        return n; };
      if (tailJoints.length && (memo.tail !== undefined ? true : (pen(smpAll, false, true) || tailRays() > 0))) {
        const rx0 = tailJoints.map((j) => j.rx), hang = tailJoints.map((j, i) => (i === 0 ? Math.min(j.rx, -2.4) : 0.22));
        const j0 = tailJoints[0], pv0 = j0.g.getWorldPosition(new THREE.Vector3()), homeTail = (p, e) => p.distanceTo(pv0) < 0.07 && homeBody(p, e); homeTail.c = homeBody.c;
        const th = fitHinge(j0.g, homeTail, 1, tailJoints.length > 1 ? [tailJoints[1].g] : null)[0]; if (th) j0.fr = th.userData.fitFrame; tailFresh = false;
        const setTail = (fn) => tailJoints.forEach((j, i) => { tailFresh = false; const v = fn(i); if (i === 0) { if (th) th.rotation.x = v - rx0[0]; } else { if (j.g.userData.fitRest === undefined) j.g.userData.fitRest = rx0[i]; j.rx = v; j.g.rotation.x = v; } });
        const poses = []; for (let q = 1; q <= 8; q++) poses.push((i) => rx0[i] + (hang[i] - rx0[i]) * q / 8); for (let q = 1; q <= 4; q++) poses.push((i) => (i === 0 ? Math.min(hang[0], -2.4 - 0.0875 * q) : 0.22 - 0.03 * q));   // a fat tail may hang steeper, straighter
        const lowY = () => { /* p132 */ tailJoints[0].g.updateWorldMatrix(true, true); tailFresh = true; let lo = 9; for (const j of tailJoints) for (const e of [-1, 0, 1]) { fv.set(0, j.ec + e * j.eh, 0); (j.fr || j.g).localToWorld(fv); root.worldToLocal(fv); lo = Math.min(lo, fv.y - Math.max(j.ea, j.eb)); } return lo; };
        const curl = (fn, cq) => (i) => fn(i) + (i ? 0.2 * cq : 0);   // off the floor: the further joints curl back up
        const inBody = () => { root.updateMatrixWorld(true); let n = 0; for (const j of tailJoints) for (const e of [-0.5, 0, 0.5, 0.95]) for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { fv.set(ox * j.ea * 0.9, j.ec + e * j.eh, oz * j.eb * 0.9); (j.fr || j.g).localToWorld(fv); if (homeBody(fv)) n++; } return n; };
        let k = memo.tail; if (k === undefined) { setTail((i) => rx0[i]); const nb0 = inBody(); let bestC = Infinity; k = [0, 0];
          for (let q = 0; q < poses.length; q++) { let cq = 0; for (; cq <= 6; cq++) { setTail(curl(poses[q], cq)); if (lowY() > 0.04) break; } if (cq > 6) { cq = 0; setTail(curl(poses[q], 0)); } const cost = (pen(smpAll, false, false) + tailRays() * 3) * 10 + Math.max(0, inBody() - nb0) * 1.5 + ((ly) => Math.max(0, 0.04 - ly) * 400 + (ly < -0.01 ? 300 : 0))(lowY()) + q * 0.5 + cq * 0.3; if (cost < bestC) { bestC = cost; k = [q, cq]; } if (!cq && cost - q * 0.5 < 1e-9) break;   /* p105 */ }
          memo.tail = k; }
        setTail(curl(poses[k[0]], k[1]));
      }
      const sewnItem = ['cb_back', 'ch_back', 'b_bag', 'nj_back', 'wn_back'].includes(GI.back);
      if (tailVsBack && !['ry_back', 'hr_back', 'wz_back'].includes(GI.back) && (memo.item !== undefined ? memo.item : (pen(smpItem, true, true) || tailRays(true) > 0))) {
        const kids = backG.children.filter((o) => !isRing(o) && !loops.includes(o) && !(sewnItem && o.userData.fitStrap));   // cross-body rings, shoulder loops and sewn slings stay where they are
        const box = new THREE.Box3(); for (const o of payload) box.expandByObject(o);
        if (!box.isEmpty()) {
          const pv = backG.worldToLocal(new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2)), Z = new THREE.Vector3(0, 0, 1), X = new THREE.Vector3(1, 0, 0);
          const inSkull = () => { backG.updateMatrixWorld(true); const iv = invSk; for (const [o, pts] of smpItem) for (let i = 0; i < pts.length; i += 6) if (fv.copy(pts[i]).applyMatrix4(o.matrixWorld).applyMatrix4(iv).length() < 0.34 * 0.98) return true; return false; };
          const st0 = kids.map((k) => [k.position.clone(), k.quaternion.clone(), k.scale.clone()]), load = () => kids.forEach((k, i) => { k.position.copy(st0[i][0]); k.quaternion.copy(st0[i][1]); k.scale.copy(st0[i][2]); });
          const place = ([sx, up2, sw, ln, sc, ot, nx]) => { load(); for (const k of kids) { k.position.sub(pv).multiplyScalar(sc); if (nx && nx !== 1) { k.position.x *= nx; k.scale.x *= nx; } if (sw) k.position.applyAxisAngle(Z, sw); if (ln) k.position.applyAxisAngle(X, ln); k.position.add(pv); k.scale.multiplyScalar(sc); if (sw) k.rotateOnWorldAxis(Z, sw); if (ln) k.rotateOnWorldAxis(X, ln); k.position.x += sx; k.position.y += up2; k.position.z -= ot; } };
          if (memo.item === undefined) { const wasIn = inSkull();
            const loopsOn = backG.children.some((o) => o.isMesh && o.userData.fitStrap && !isRing(o) === false && Math.abs((o.geometry.parameters || {}).radius - 0.272) < 1e-6), twoStrap = loops.length > 0, winged = nativeWings.length > 0 || (tailJoints.length > 0 && tailJoints[0].r1 >= 0.1);   // wing roots or a fat tail root to rest on
            const cst = (sx, up2, sw, sc, ot, nx) => Math.abs(sx) * 6 + Math.abs(up2) * 5 + (up2 < 0 ? 0.4 : 0) + Math.abs(sw) * 1.2 + (1 - sc) * 4 + ot * 8 + (1 - nx) * 3 + (sx * sw > 0 ? 0.3 : 0), c1 = [], c2 = [];
            for (const sx of (loopsOn || sewnItem ? [0] : [0, 0.06, -0.06, 0.12, -0.12])) for (const up2 of (sewnItem ? [0, 0.04] : loopsOn ? [0, 0.04, 0.08, 0.12, 0.16] : [0, 0.04, 0.08, 0.12])) for (const sw of (loopsOn ? [0] : [0, 0.3, -0.3])) for (const sc of [1, 0.9, 0.8]) for (const ot of (winged && !sewnItem ? [0, 0.03, 0.06] : [0]))
              c1.push([cst(sx, up2, sw, sc, ot, 1), [sx, up2, sw, 0, sc, ot, 1]]);
            for (const sx of (loopsOn || sewnItem ? [0] : [0, 0.09, -0.09, 0.18, -0.18])) for (const up2 of (sewnItem ? [0, 0.04] : loopsOn ? [0, 0.08, 0.16] : [0, 0.08, 0.16, -0.04, -0.08, -0.12])) for (const sw of (loopsOn ? [0, 0.3, -0.3] : [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9])) for (const sc of [1, 0.85, 0.7]) for (const nx of (nativeWings.length ? [1, 0.8, 0.65] : [1]))
              c2.push([cst(sx, up2, sw, sc, 0, nx) + 0.05, [sx, up2, sw, 0, sc, 0, nx]]);
            if (twoStrap) for (const ln of [0.2, 0.4]) for (const up2 of [0, 0.04, 0.08]) for (const sc of [1, 0.85, 0.7]) c2.push([cst(0, up2, 0, sc, 0, 1) + ln * 1.2 + 0.05, [0, up2, 0, ln, sc, 0, 1]]);   /* p94: lean back from the top edge */
            c1.sort((p, q) => p[0] - q[0]); c2.sort((p, q) => p[0] - q[0]); const cands = c1;
            let best = null;
            load(); const n0 = pen(smpItem, true, false);   // staying put is a candidate too
            let nRay = 0; const n0r = (load(), tailRays(true));
            /* p123 */ if (twoStrap && nativeWings.length) { const wd = []; for (const sc of [1, 0.9, 0.8, 0.7]) for (const nx of [1, 0.85, 0.7]) for (const up2 of [0, -0.02, -0.04, -0.06, -0.08, -0.1, -0.12, -0.14, -0.16, -0.18, -0.2]) wd.push([(1 - sc) * 4 + Math.abs(up2) * 5 + (1 - nx) * 3, [0, up2, 0, 0, sc, 0, nx]]); wd.sort((p, q) => p[0] - q[0]);
              const kset = new Set(); for (const k of kids) k.traverse((o) => kset.add(o)); const gapT = () => { backG.updateMatrixWorld(true); let mn = 9; for (const [o, pts] of smpItem) if (kset.has(o)) { const pc = o.geometry.attributes.position.count, nV = Math.ceil(pc / Math.max(1, Math.ceil(pc / 500))); for (let i = 0; i < nV; i++) { const p = pts[i];   /* the vertices only (as the first seat does): a flat pack sinks until its corners reach the back */ fv.copy(p).applyMatrix4(o.matrixWorld).applyMatrix4(invUp); const l = Math.hypot(fv.x / (0.27 * tx), (fv.y - tc) / (0.27 * ty), fv.z / (0.27 * tz)); mn = Math.min(mn, (l - 1) / l * Math.hypot(fv.x, fv.y - tc, fv.z)); } } return mn; };
              for (const [, cd] of wd) { cd[5] = 0; place(cd); for (let q = 0; q < 3; q++) { const gp = gapT(); if (Math.abs(gp + 0.003) < 0.0015) break; cd[5] -= gp + 0.003; place(cd); } if (!wasIn && inSkull()) continue; if (!pen(smpItem, true, false) && !tailRays(true)) { best = [0, cd]; break; } } }
            let nEv = 0; if (!best) for (const list of [c1, c2]) { for (const [cost, cd] of list) { if (!cost) continue; if (list === c2 && nEv > 200) break;   /* p101: of the second stage only the cheapest 200 placements - the exact test made a full pass too slow */ if (twoStrap && (cd[0] || cd[2] || (cd[5] && !nativeWings.length))) continue;   /* p103 */   /* round 7b: a two-strap pack stays centred, upright and against the back */ place(cd); if (list === c2) nEv++; if (!wasIn && inSkull()) continue; let n = pen(smpItem, true, false); if (!n && nRay < 24) { nRay++; n = tailRays(true) * 0.5; } if (!best || n < best[0]) best = [n, cd]; if (!n) break; } if (best && !best[0]) break; }   // stage 2 only when stage 1 leaves a crossing
            if (best && best[0] >= n0 + n0r * 0.5) best = null;
            memo.item = best ? best[1] : 0; }
          if (memo.item) { place(memo.item);   // a moved item is pushed back against the torso if the move left a gap
            const gap = () => { backG.updateMatrixWorld(true); let mn = 9; for (const [o, pts] of smpItem) for (let i = 0; i < pts.length; i += 3) { fv.copy(pts[i]).applyMatrix4(o.matrixWorld).applyMatrix4(invUp); if (fv.z > 0) continue; const k = Math.sqrt((fv.x / (0.27 * tx)) ** 2 + ((fv.y - tc) / (0.27 * ty)) ** 2 + (fv.z / (0.27 * tz)) ** 2); mn = Math.min(mn, (k - 1) * 0.27 * Math.min(tx, ty, tz)); } return mn; };
            if (memo.itemZ === undefined) { let dz = 0; if (nativeWings.length || (tailJoints.length > 0 && tailJoints[0].r1 >= 0.1)) memo.itemZ = 0; else for (let q = 0; q < 3; q++) { const gp2 = gap(); if (gp2 < 0.006 || gp2 > 1) break; let stp = gp2 - 0.003, okZ = false; for (let h2 = 0; h2 < 3 && !okZ; h2++) { for (const k of kids) k.position.z += stp; if (pen(smpItem, true, true)) { for (const k of kids) k.position.z -= stp; stp /= 2; } else okZ = true; } if (!okZ) break; dz += stp; } memo.itemZ = dz; }   /* p101: never back into the tail */ else if (memo.itemZ) for (const k of kids) k.position.z += memo.itemZ;
          } else load();
        }
      } else if (tailVsBack && memo.item === undefined) memo.item = 0;
      if (packReseat) {   // round 8 (p99): the two-strap pack goes back against the torso HERE, where the tail test is at hand - not if that puts it into the tail
        if (memo.seatZ === undefined) { packReseat(); if (memo.seatZ && pen(smpItem, true, true)) { for (const k of backG.children) if (!k.userData.fitStrap) k.position.z -= memo.seatZ; memo.seatZ = 0; root.updateMatrixWorld(true); } } else packReseat();
        packReseat = null; }
      if (GI.back === 'as_back' && (tailJoints.length || stubTail)) {   // round 8 (p99): nozzles and jet flames end above the tail
        const part = (tag) => { const ps = payload.filter((o) => o.userData[tag]); return [ps, (k) => { for (const o of ps) { if (o.userData.fitY0 === undefined) { o.userData.fitY0 = o.position.y; o.userData.fitS0 = o.scale.y; } o.visible = k > 0; o.scale.y = o.userData.fitS0 * (k || 1); o.position.y = o.userData.fitY0 + o.userData[tag] * o.userData.fitS0 * (1 - (k || 1)); } }]; };   // the upper end stays where it is
        const hitT = (ps) => { const smpP = sampler(ps), rp0 = rayPl.slice(); rayPl.length = 0; rayPl.push(...ps); const r = pen(smpP, false, true) || tailRays() > 0; rayPl.length = 0; rayPl.push(...rp0); return r; };
        const [nzs, cutN] = part('fitNozzle'), [fls, cutF] = part('fitFlame');
        if (memo.flame === undefined) { let kn = 1, kf = 1;
          if (nzs.length) while (kn && hitT(nzs)) { kn = kn > 0.6 ? 0.5 : 0; cutN(kn); }   // a nozzle in the tail: half length, then none (plain tank end)
          if (kn < 1) { kf = 0; cutF(0); } else if (fls.length) while (kf && hitT(fls)) { kf = kf > 0.35 ? kf * 0.75 : 0; cutF(kf); }   // a flame in the tail: shorter, then engines off
          memo.flame = kf; memo.nozzle = kn; }
        else { if (memo.nozzle !== 1) cutN(memo.nozzle); if (memo.flame !== 1) cutF(memo.flame); }
      }
      if (fitDome && pen(smpDome, false, true)) {   // astronaut bubble against a raised tail: a smaller bubble, moved forward, instead of a lowered tail
        let m = 0; while (m++ < 7 && pen(smpDome, false, true)) { headGear.scale.multiplyScalar(0.975); headGear.position.z += 0.006; }
      }
    }
    root.updateMatrixWorld(true);
    // (1c) round 7b (patch 92), re-routed in round 8 (patch 96): backpack shoulder straps are flat ribbons lying on this character's
    // torso mesh: pack top corner -> up the back -> over the torso top beside the neck (under the head, never on the head) -> down
    // the front of the shoulder -> back UNDER THE ARM AT ARMPIT HEIGHT -> pack bottom corner. The upper arm is fused with the torso
    // there, so the ribbon runs into the arm-torso crease and comes out of it behind the arm, as a real strap disappears under the
    // arm; it stays on the torso surface all the way (nothing shows when the arm is lifted). The part under the head is not built.
    // Shirt trims (hoops, sash) are bridged: the ribbon lies on top of them.
    if (loopSpecs.length && loopPack) {
      root.updateMatrixWorld(true);
      const V3 = THREE.Vector3, RW = 0.028, RT = 0.004, LIFT = 0.001, LIM = 0.002, ea = 0.27 * tx, eb = 0.27 * ty, ec = 0.27 * tz;
      const gpT = torso.geometry.parameters, NW = gpT.widthSegments, NH = gpT.heightSegments, dPh = Math.PI * 2 / NW, dTh = gpT.thetaLength / NH;
      const uvP = (ix, iy, o) => { const ph = ix * dPh, th = iy * dTh, s = Math.sin(th); return o.set(-Math.cos(ph) * s, Math.cos(th), Math.sin(ph) * s); };
      const q0 = new V3(), q1 = new V3(), q2 = new V3(), q3 = new V3(), e1 = new V3(), e2 = new V3(), nn = new V3(), dd = new V3(), hh = new V3();
      const triT = (a, b, c2, d) => { nn.crossVectors(e1.subVectors(b, a), e2.subVectors(c2, a)); const den = nn.dot(d); if (Math.abs(den) < 1e-12) return 0; const t = nn.dot(a) / den; if (t <= 0) return 0; hh.copy(d).multiplyScalar(t).sub(a);
        const d11 = e1.dot(e1), d12 = e1.dot(e2), d22 = e2.dot(e2), h1 = hh.dot(e1), h2 = hh.dot(e2), iv = 1 / (d11 * d22 - d12 * d12), u = (d22 * h1 - d12 * h2) * iv, v = (d11 * h2 - d12 * h1) * iv; return (u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001) ? t : 0; };
      // the real (faceted) torso mesh along the ray from the torso centre: the mesh is the unit lat/long sphere scaled by ea, eb, ec
      const meshT = (d) => { let ph = Math.atan2(d.z, -d.x); if (ph < 0) ph += Math.PI * 2; const ix = Math.min(NW - 1, Math.floor(ph / dPh)), iy0 = Math.min(NH - 1, Math.floor(Math.acos(THREE.MathUtils.clamp(d.y, -1, 1)) / dTh));
        for (const iy of [iy0, iy0 - 1, iy0 + 1]) { if (iy < 0 || iy >= NH) continue; uvP(ix + 1, iy, q0); uvP(ix, iy, q1); uvP(ix, iy + 1, q2); uvP(ix + 1, iy + 1, q3); const t = (iy > 0 ? triT(q0, q1, q3, d) : 0) || triT(q1, q2, q3, d); if (t) return t; }
        return Math.cos(dPh / 2); };
      const onMesh = (p, out, exact) => { dd.set(p.x / ea, (p.y - tc) / eb, p.z / ec); const l = dd.length() || 1; dd.multiplyScalar(1 / l); const t = exact ? meshT(dd) : 1; out.set(dd.x * t * ea, tc + dd.y * t * eb, dd.z * t * ec); return l / t; };   // returns how far out p was (1 = on the surface)
      const nrm = (p, out) => out.set(p.x / (ea * ea), (p.y - tc) / (eb * eb), p.z / (ec * ec)).normalize();
      const upSk = new THREE.Matrix4().multiplyMatrices(invSk, up.matrixWorld), skS = new V3().setFromMatrixScale(skull.matrixWorld), skMin = Math.min(skS.x, skS.y, skS.z), skD = (p) => (0.34 - fq.copy(p).applyMatrix4(upSk).length()) * skMin;   // depth inside the skull
      if (packReseat) packReseat();
      const xs = Math.max(0.085, Math.min(0.62 * ea, ea - 0.096));   // where the strap comes down the front of the shoulder: beside the neck, clear of the sleeve ball
      const ell = (a, y) => { const ky = Math.sqrt(Math.max(0.02, 1 - ((y - tc) / eb) ** 2)), s = Math.sin(a), c0 = Math.cos(a); return ky / Math.sqrt((s / ea) ** 2 + (c0 / ec) ** 2); };
      const yPit = shoulderY - 0.092;   // under the sleeve ball
      const trims = up.children.filter((o) => o.isMesh && !o.userData.isOutline && o !== torso && o.geometry.type === 'TorusGeometry' && o.geometry.parameters.radius > 0.2).map((o) => { o.updateMatrix(); return [new THREE.Matrix4().copy(o.matrix).invert(), o.geometry.parameters.radius, (o.geometry.parameters.tube + 0.0005) ** 2]; });
      const trimLift = (p, n) => { let lf = 0; for (const [iv, R, t2] of trims) for (let t = 0.054; t > lf; t -= 0.0015) { hh.copy(p).addScaledVector(n, t).applyMatrix4(iv); if ((Math.hypot(hh.x, hh.y) - R) ** 2 + hh.z * hh.z < t2) { lf = t + 0.0015; break; } } return lf; };
      const mkCurve = (sd, yArm, At, Ab) => {
        const keys = [At.clone()], xA = THREE.MathUtils.clamp(sd * At.x, 0.02, ea * 0.75), kA = Math.sqrt(1 - (xA / ea) ** 2), psA = Math.PI - Math.asin(THREE.MathUtils.clamp((At.y + 0.03 - tc) / (eb * kA), -0.5, 0.97));
        const k1 = Math.sqrt(1 - (xs / ea) ** 2), ps1 = Math.asin(THREE.MathUtils.clamp((yArm + 0.045 - tc) / (eb * k1), -0.6, 0.9));
        const sec = (ps) => { const f = THREE.MathUtils.smoothstep(ps, Math.PI / 2, psA), X = xs + (xA - xs) * f, k = Math.sqrt(1 - (X / ea) ** 2); return new V3(sd * X, tc + eb * k * Math.sin(ps), ec * k * Math.cos(ps)); };
        for (let i = 0; i <= 4; i++) keys.push(sec(psA + (Math.PI / 2 - psA) * i / 4));              // up the back, onto the top of the torso
        for (let i = 1; i <= 4; i++) keys.push(sec(Math.PI / 2 + (ps1 - Math.PI / 2) * i / 4));      // down the chest
        const pF = keys[keys.length - 1], aF = Math.atan2(sd * pF.x, pF.z), P2 = (a, y) => { const r = ell(a, y); return new V3(sd * Math.sin(a) * r, y, Math.cos(a) * r); };
        const aB = Math.atan2(Math.max(0.03, sd * Ab.x), Ab.z), yB = THREE.MathUtils.clamp(Ab.y, 0.365, tc + eb * 0.8);
        keys.push(P2(aF + (Math.PI / 2 - aF) * 0.5, yArm + 0.014), P2(Math.PI / 2, yArm), P2(Math.PI / 2 + (aB - Math.PI / 2) * 0.5, yArm + (yB - yArm) * 0.5), P2(aB, yB));   // into the crease under the arm, out behind it, to the pack
        return new THREE.CatmullRomCurve3(keys, false, 'centripetal'); };
      // stations of the ribbon: centre on the surface, the two edges projected on the surface too, flat side along the surface
      const stations = (sd, yArm, At, Ab, exact) => { const cv = mkCurve(sd, yArm, At, Ab), M = exact ? Math.max(60, Math.ceil(cv.getLength() / 0.006)) : 48, pts = [], out = [];
        for (let i = 0; i <= M; i++) { const p = new V3(); onMesh(cv.getPointAt(i / M), p, exact); pts.push(p); }
        for (let i = 0; i <= M; i++) { const p = pts[i], t = new V3().subVectors(pts[Math.min(M, i + 1)], pts[Math.max(0, i - 1)]).normalize(), n = nrm(p, new V3()), w = new V3().crossVectors(n, t).normalize(), st = { p, n, w };
          for (const [k, s] of [['L', -1], ['R', 1]]) { const c0 = new V3().copy(p).addScaledVector(w, s * RW / 2); onMesh(c0, c0, exact); st['c' + k] = c0; st['l' + k] = trims.length ? trimLift(c0, n) : 0; }
          out.push(st); }
        if (trims.length) { for (const k of ['lL', 'lR']) { const l0 = out.map((st) => st[k]); out.forEach((st, i) => { st[k] = Math.max(l0[i], (l0[i - 1] || 0) * 0.85, (l0[i + 1] || 0) * 0.85, (l0[i - 2] || 0) * 0.4, (l0[i + 2] || 0) * 0.4); }); } }   // each edge climbs over the trim by itself (the ribbon follows the bump like cloth), with a short ramp
        for (const st of out) { for (const k of ['L', 'R']) { const c0 = st['c' + k]; st['i' + k] = c0.addScaledVector(st.n, LIFT + st['l' + k]); st['o' + k] = new V3().copy(c0).addScaledVector(st.n, RT); st['d' + k] = Math.max(skD(st['i' + k]), skD(st['o' + k])); } st.vis = st.dL <= LIM && st.dR <= LIM; }
        return out; };
      // both ends of a ribbon lie on the back under the pack (the pack sits against the back and hides them)
      const gbx = loopPack.main.geometry.boundingBox || (loopPack.main.geometry.computeBoundingBox(), loopPack.main.geometry.boundingBox), mbx = new THREE.Box3().copy(gbx).applyMatrix4(new THREE.Matrix4().multiplyMatrices(invUp, loopPack.main.matrixWorld));
      const cxP = (mbx.min.x + mbx.max.x) / 2, xE = Math.min(0.06, (mbx.max.x - mbx.min.x) * 0.25), yTop = THREE.MathUtils.clamp(mbx.max.y - 0.04, 0.45, tc + eb * 0.9), yBot = THREE.MathUtils.clamp(mbx.min.y + 0.035, 0.37, yTop - 0.05);
      const onBack = (x, y) => new V3(x, y, -ec * Math.sqrt(Math.max(0.02, 1 - (x / ea) ** 2 - ((y - tc) / eb) ** 2)));
      const ends = loopSpecs.map((L) => [onBack(cxP + L.sd * xE, yTop), onBack(cxP + L.sd * xE, yBot)]);
      loopSpecs.forEach((L, li) => {
        const sts = stations(L.sd, yPit, ends[li][0], ends[li][1], true), pp = [], nv = [], path = [];
        const tri = (a, b, c2, n, s) => { pp.push(a.x, a.y, a.z, b.x, b.y, b.z, c2.x, c2.y, c2.z); for (let k = 0; k < 3; k++) nv.push(n.x * s, n.y * s, n.z * s); };
        const trim = (a, b) => { const st = { n: a.n, w: a.w };   // the last station before the head: each edge stops where it meets the skull
          for (const k of ['L', 'R']) { let lo = 0, hi = 1; if (b['d' + k] <= LIM) lo = 1; else for (let q = 0; q < 10; q++) { const m = (lo + hi) / 2; if (Math.max(skD(q0.lerpVectors(a['i' + k], b['i' + k], m)), skD(q0.lerpVectors(a['o' + k], b['o' + k], m))) <= LIM) lo = m; else hi = m; }
            st['i' + k] = new V3().lerpVectors(a['i' + k], b['i' + k], lo); st['o' + k] = new V3().lerpVectors(a['o' + k], b['o' + k], lo); }
          return st; };
        const runs = []; let run = null;
        for (let i = 0; i < sts.length; i++) { const st = sts[i]; { const lf = (st.lL + st.lR) / 2; path.push(st.p.x + st.n.x * lf, st.p.y + st.n.y * lf, st.p.z + st.n.z * lf); }
          if (st.vis) { if (!run) { run = []; runs.push(run); if (i > 0) run.push(trim(st, sts[i - 1])); } run.push(st); }
          else if (run) { run.push(trim(sts[i - 1], st)); run = null; } }
        for (const r of runs) { if (r.length < 2) continue;
          for (let k = 0; k + 1 < r.length; k++) { const a = r[k], b = r[k + 1];
            tri(a.oL, b.oR, a.oR, a.n, 1); tri(a.oL, b.oL, b.oR, a.n, 1); tri(a.iL, a.iR, b.iR, a.n, -1); tri(a.iL, b.iR, b.iL, a.n, -1);
            tri(a.oR, b.oR, a.iR, a.w, 1); tri(a.iR, b.oR, b.iR, a.w, 1); tri(a.oL, a.iL, b.oL, a.w, -1); tri(a.iL, b.iL, b.oL, a.w, -1); }
          const a = r[0], b = r[r.length - 1], ta = nn.crossVectors(a.w, a.n).clone(), tb = nn.crossVectors(b.w, b.n).clone();
          tri(a.oL, a.oR, a.iR, ta, -1); tri(a.oL, a.iR, a.iL, ta, -1); tri(b.oL, b.iR, b.oR, tb, 1); tri(b.oL, b.iL, b.iR, tb, 1); }
        const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); g2.setAttribute('normal', new THREE.Float32BufferAttribute(nv, 3));
        const m2 = new THREE.Mesh(g2, L.mat); m2.userData.noOutline = true; m2.userData.fitStrap = true; m2.userData.fitLoop = L.sd; m2.userData.fitRibbon = [RW, RT]; m2.userData.fitPath = path; m2.userData.fitPit = yPit; m2.renderOrder = L.ro; backG.add(m2);
      });
    }
    if (attachCordEnds) attachCordEnds();
    // (1b) slings, round 3: one smooth spline per strap, laid on this character's surface and round the resting arm.
    {
      const pad = 0.017, TA = [0.27 * tx + pad, 0.27 * ty + pad, 0.27 * tz + pad], wfS = P.wool ? 1.2 : 1, JA = P.sq.map((q) => 0.34 * P.head * q * wfS + pad + 0.006);
      const lim = (dx, dz, r3, dy) => (Math.abs(dy) >= r3[1] ? 0 : Math.sqrt((1 - (dy / r3[1]) ** 2) / ((dx / r3[0]) ** 2 + (dz / r3[2]) ** 2)));
      const armR = (dx, dz, y, cap) => { if (Math.abs(dx) <= 0.05) return 0; let best = 0; const X = shoulderX, zz = (X * dz) ** 2, hit = (rad, dyc) => { const q = (rad + pad) * (rad + pad) - dyc * dyc - zz; if (q > 0) best = Math.max(best, Math.abs(dx) * X + Math.sqrt(q)); };
        for (const [y0, y1, rad] of [[shoulderY - 0.03, shoulderY - 0.165, 0.052], [shoulderY - 0.165, shoulderY - 0.32, 0.049]]) hit(rad, y > y0 ? y - y0 : y < y1 ? y1 - y : 0);
        hit(0.066, y - (shoulderY - 0.32)); if (cap > 0) hit(0.08 * cap, y - shoulderY);   // paw; sleeve cap (not where the strap lies in the neck groove)
        return best; };
      const surf = (dx, dz, y, cap) => { const ar = 0;   // under the arm: the arm is not part of the surface (see patch 48)
        return Math.max(lim(dx, dz, TA, y - tc), y > headY - JA[1] ? lim(dx, dz, JA, y - headY) : 0, (y < 0.43 && y > 0.30) ? 1 / Math.sqrt((dx / (0.225 * tx + pad)) ** 2 + (dz / (0.198 * tz + pad)) ** 2) : 0, ar ? ar + pad : 0); };
      const groove = (dx, dz) => { let lo = tc, hi = tc + TA[1]; for (let k = 0; k < 10; k++) { const mid = (lo + hi) / 2; if (lim(dx, dz, TA, mid - tc) > lim(dx, dz, JA, mid - headY)) lo = mid; else hi = mid; } return hi; };
      const slings = []; backG.traverse((o) => { if (!o.isMesh || o.userData.isOutline) return; const gp = o.geometry.parameters || {};
        if (o.geometry.type === 'TorusGeometry' && Math.abs(gp.radius - 0.266) < 1e-6) slings.push([o, gp.tubularSegments + 1, gp.radialSegments, true, gp.tube, true]);
        });   // round 4: the sewn slings (cb / ch / b_bag / nj / wn) keep their own accepted shape
      for (const [o, nRing, nAround, closed, tubeR, torus] of slings) {
        const pos = o.geometry.attributes.position, toUp = new THREE.Matrix4().multiplyMatrices(invUp, o.matrixWorld), cen = [];
        for (let i = 0; i < nRing - (closed && torus ? 1 : 0); i++) { const c0 = new THREE.Vector3(); for (let j = 0; j < (torus ? nAround : nAround - 1); j++) c0.add(fv.fromBufferAttribute(pos, torus ? j * nRing + i : i * nAround + j)); cen.push(c0.multiplyScalar(1 / (torus ? nAround : nAround - 1)).applyMatrix4(toUp)); }
        const K = closed ? 36 : 30, ctl = [];
        for (let k = 0; k < K; k++) { const t = closed ? k / K * cen.length : k / (K - 1) * (cen.length - 1), i0 = Math.floor(t), f = t - i0, pA = cen[i0 % cen.length], pB = cen[closed ? (i0 + 1) % cen.length : Math.min(cen.length - 1, i0 + 1)]; ctl.push(new THREE.Vector3().lerpVectors(pA, pB, f)); }
        const fixed = (k) => !closed && (k === 0 || k === K - 1), yy = [], rr = [], dd = [], r0 = [], wN = [];
        let kTop = 0; for (let k = 1; k < K; k++) if (!fixed(k) && ctl[k].y > ctl[kTop].y) kTop = k;
        const aTop = Math.atan2(ctl[kTop].x, ctl[kTop].z);
        for (let k = 0; k < K; k++) { const p = ctl[k], r = Math.hypot(p.x, p.z) || 1e-6, dx = p.x / r, dz = p.z / r; let da = Math.abs(Math.atan2(p.x, p.z) - aTop); if (da > Math.PI) da = 2 * Math.PI - da;
          const w = fixed(k) ? 0 : 1 - THREE.MathUtils.smoothstep(da, 0.5, 1.2), gv = Math.max(groove(dx, dz), shoulderY + 0.076 + 0.022); let y = p.y; if (!fixed(k)) y = Math.min(y, gv) + (gv - Math.min(y, gv)) * w;   // against the neck round the top of the loop
          dd.push([dx, dz]); wN.push(w); yy.push(y); r0.push(r); rr.push(fixed(k) ? r : Math.max(surf(dx, dz, y, 1 - w), dz < -0.25 ? r : 0)); }
        for (let pass = 0; pass < 8; pass++) { const y1 = yy.slice(), r1 = rr.slice(); for (let k = 0; k < K; k++) { if (fixed(k)) continue; const ka = closed ? (k + K - 1) % K : Math.max(0, k - 1), kb = closed ? (k + 1) % K : Math.min(K - 1, k + 1); yy[k] = 0.25 * y1[ka] + 0.5 * y1[k] + 0.25 * y1[kb]; rr[k] = 0.25 * r1[ka] + 0.5 * r1[k] + 0.25 * r1[kb]; }
          for (let k = 0; k < K; k++) { if (fixed(k)) continue; const gv = Math.max(groove(dd[k][0], dd[k][1]), shoulderY + 0.098); if (yy[k] > gv) yy[k] = gv; rr[k] = Math.max(rr[k], surf(dd[k][0], dd[k][1], yy[k], 1 - wN[k])); } }
        const pts = [];
        for (let k = 0; k < K; k++) { let y = yy[k], r = rr[k]; if (!fixed(k)) { const gv = Math.max(groove(dd[k][0], dd[k][1]), shoulderY + 0.098); y = Math.min(y, gv) + (gv - Math.min(y, gv)) * (wN[k] > 0.85 ? 1 : 0); r = Math.max(r, surf(dd[k][0], dd[k][1], y, 1 - wN[k])); if (!closed && (k === 1 || k === K - 2)) { r = (r + r0[k]) / 2; y = (y + ctl[k].y) / 2; } }
          const p = new THREE.Vector3(dd[k][0] * r, y, dd[k][1] * r); pts.push(p); }
        const curve = new THREE.CatmullRomCurve3(pts, closed, 'centripetal'), ng = new THREE.TubeGeometry(curve, torus ? 100 : nRing - 1, tubeR, torus ? 7 : nAround - 1, closed);
        { const pa = ng.attributes.position; for (let i = 0; i < pa.count; i++) { const z = pa.getZ(i); if (z > 0) { const cz = chestZ(pa.getX(i), pa.getY(i)) + 0.002; if (z < cz) pa.setZ(i, cz); } } }   // never under the shirt front
        // cut away what lies under the head, round the ends
        { const g2 = ng.toNonIndexed(), P0 = g2.attributes.position, N0 = g2.attributes.normal, pp = [], nn = [], inHead = (v) => fq.copy(v).applyMatrix4(up.matrixWorld).applyMatrix4(invSk).length() < 0.34 * 0.955 * wfS; let cutAny = false;
          for (let i = 0; i < P0.count; i += 3) { let out = false; for (let k = 0; k < 3; k++) if (inHead(fv.fromBufferAttribute(P0, i + k))) out = true; if (out) { cutAny = true; continue; } for (let k = 0; k < 3; k++) { pp.push(P0.getX(i + k), P0.getY(i + k), P0.getZ(i + k)); nn.push(N0.getX(i + k), N0.getY(i + k), N0.getZ(i + k)); } }
          g2.dispose();
          if (cutAny) { ng.dispose(); const g3 = new THREE.BufferGeometry(); g3.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); g3.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3)); g3.userData.fitSling = true;
            const m2 = new THREE.Mesh(g3, o.material); m2.userData.noOutline = true; m2.userData.fitStrap = true; m2.renderOrder = o.renderOrder; backG.add(m2);
            let prev = inHead(curve.getPointAt(0)); for (let q = 1; q <= 200; q++) { const pt = curve.getPointAt(Math.min(1, q / 200)), now = inHead(pt); if (now !== prev) { const e = new THREE.Mesh(new THREE.SphereGeometry(tubeR * 1.15, 8, 6), o.material); e.position.copy(pt); e.userData.noOutline = true; e.renderOrder = o.renderOrder; backG.add(e); } prev = now; }
          } else { const m2 = new THREE.Mesh(ng, o.material); m2.userData.noOutline = true; m2.userData.fitStrap = true; m2.renderOrder = o.renderOrder; backG.add(m2); }
          o.parent.remove(o); o.geometry.dispose(); }
      }
    }
    // (1d) round 8 (p102): cords and ring straps pass above / below the root of the tail instead of through it   /* p102 */
    if (GI.back && GI.back !== 'dn_back' && (tailJoints.length || stubTail)) {
      root.updateMatrixWorld(true); const obsT = [], mS = new THREE.Matrix4(), mT = new THREE.Matrix4();   // each obstacle: torso frame -> its unit sphere, and its smallest radius
      for (const j of tailJoints.slice(0, 2)) obsT.push([new THREE.Matrix4().makeScale(1 / j.ea, 1 / j.eh, 1 / j.eb).multiply(mT.makeTranslation(0, -j.ec, 0)).multiply(mS.copy((j.fr || j.g).matrixWorld).invert()).multiply(up.matrixWorld), Math.min(j.ea, j.eb, j.eh)]);
      if (stubTail) { const sb = stubTail.geometry.boundingSphere || (stubTail.geometry.computeBoundingSphere(), stubTail.geometry.boundingSphere); obsT.push([new THREE.Matrix4().makeScale(1 / sb.radius, 1 / sb.radius, 1 / sb.radius).multiply(mT.makeTranslation(-sb.center.x, -sb.center.y, -sb.center.z)).multiply(mS.copy(stubTail.matrixWorld).invert()).multiply(up.matrixWorld), sb.radius * Math.min(...stubTail.getWorldScale(fv).toArray())]); }
      const ea = 0.27 * tx, eb = 0.27 * ty, ec = 0.27 * tz, straps = [], uy = new THREE.Vector3();
      backG.traverse((o) => { if (o.isMesh && !o.userData.isOutline && o.userData.fitStrap && o.userData.fitLoop === undefined && o.geometry.attributes.position) straps.push(o); });
      for (const o of straps) { const gp = o.geometry.parameters || {}, sAv = (o.scale.x + o.scale.y + o.scale.z) / 3; if (o.geometry.type === 'TorusGeometry' && gp.radius * Math.min(o.scale.x, o.scale.y) < 0.15) continue;   // a ring that is part of the item itself (bee body band, wing outline), not a strap round the body
        const tb = ((o.geometry.type === 'TorusGeometry' ? gp.tube : o.geometry.type === 'TubeGeometry' ? gp.radius : 0.012) || 0.012) * sAv;
        const M = new THREE.Matrix4().multiplyMatrices(invUp, o.matrixWorld), Mi = new THREE.Matrix4().copy(M).invert(), pa = o.geometry.attributes.position; let moved = 0;
        for (const [U, rmin] of obsT) { const lim = (1 + (tb + 0.004) / rmin) ** 2, limO = lim * 2.1, e = U.elements; uy.set(e[4], e[5], e[6]);   // U applied to the torso's up axis
          const A2 = uy.lengthSq(), sol = (q, L) => { const B2 = 2 * q.dot(uy), C2 = q.lengthSq() - L, D2 = B2 * B2 - 4 * A2 * C2; return D2 <= 0 ? null : [(-B2 - Math.sqrt(D2)) / (2 * A2), (-B2 + Math.sqrt(D2)) / (2 * A2)]; };
          let sUp = 0, sDn = 0, nIn = 0; for (let i = 0; i < pa.count; i++) { fq.fromBufferAttribute(pa, i).applyMatrix4(M).applyMatrix4(U); if (fq.lengthSq() >= lim) continue; const r = sol(fq, lim); if (!r) continue; sUp += r[1]; sDn -= r[0]; nIn++; }
          if (!nIn) continue; let goUp = sUp <= sDn * 1.3;   // the whole strap goes the same way round this part of the tail (up unless down is clearly shorter)
          if (goUp) for (let i = 0; i < pa.count && goUp; i++) { fv.fromBufferAttribute(pa, i).applyMatrix4(M); fq.copy(fv).applyMatrix4(U); if (fq.lengthSq() >= lim) continue; const r = sol(fq, limO); if (!r) continue; fv.y += r[1]; if (fv.applyMatrix4(up.matrixWorld).applyMatrix4(invSk).length() < 0.34 * 1.02) goUp = false; }   // never up into the head (fox: the tail root reaches the nape) - then it goes under the tail
          for (const L of [limO, lim]) for (let i = 0; i < pa.count; i++) { fv.fromBufferAttribute(pa, i).applyMatrix4(M); fq.copy(fv).applyMatrix4(U); const r2 = fq.lengthSq(); if (r2 >= L) continue; const r = sol(fq, L); if (!r) continue;   // first a soft bulge round the tail (no kinks), then the exact exit
            let w = L === lim ? 1 : THREE.MathUtils.clamp((1 - r2 / L) / (1 - lim / L), 0, 1); w = w * w * (3 - 2 * w);
            const l2 = (fv.x / ea) ** 2 + ((fv.y - tc) / eb) ** 2 + (fv.z / ec) ** 2, y1 = fv.y + w * (goUp ? r[1] : r[0]), q = l2 - ((y1 - tc) / eb) ** 2, q0 = (fv.x / ea) ** 2 + (fv.z / ec) ** 2;
            if (q > 1e-4 && q0 > 1e-6) { const sc2 = Math.sqrt(q / q0); fv.x *= sc2; fv.z *= sc2; } fv.y = y1; fv.applyMatrix4(Mi); pa.setXYZ(i, fv.x, fv.y, fv.z); moved++; } }
        if (moved) { pa.needsUpdate = true; o.geometry.computeVertexNormals(); o.geometry.boundingBox = null; o.geometry.boundingSphere = null; o.userData.fitOverTail = moved; } }
    }
    if (nativeWings.length && GI.back) {
      const p = new THREE.Vector3(), center = new THREE.Vector3();
      const parts = backG.children.filter(o => o.userData.fitStrap && o.userData.fitLoop === undefined);
      for (const part of parts) {
        const pos = part.geometry.attributes.position, old = new Float32Array(pos.array);
        for (let i = 0; i < pos.count; i++) {
          p.fromBufferAttribute(pos,i);
          const side = THREE.MathUtils.smoothstep(Math.abs(p.x),.035,.092);
          const rear = THREE.MathUtils.smoothstep(-p.z,.13,.23);
          if (!side || !rear) continue;
          const skin = -chestZ(p.x,p.y);
          const target = Math.min(skin - .012, -.19);
          const weight = side * rear * THREE.MathUtils.smoothstep(p.y,tc+.035,tc+.095);
          pos.setZ(i,p.z + Math.max(0,target-p.z)*weight);
        }
        pos.needsUpdate = true;
        part.geometry.computeVertexNormals();
        part.geometry.computeBoundingSphere();
        part.geometry.computeBoundingBox();
      }
    }
    // (5) eyewear, round 5: every lens is centred on its eye, frames it with 6 mm to spare and sits 6 mm in front of it
    if ((GI.face || GI.head === 'dv_head') && eyeMeshes.length) {
      root.updateMatrixWorld(true); const lgs = [];
      for (const top of (GI.head === 'dv_head' ? [faceG, headGear] : [faceG])) top.traverse((o) => { if (!o.isGroup || o === top) return; const ring = o.children.find((m) => m.isMesh && !m.userData.isOutline && m.geometry.type === 'TorusGeometry' && m.geometry.parameters.radius < 0.5 && m.geometry.parameters.arc > 6); if (ring) lgs.push([o, ring]); });
      for (const [lg] of lgs) { let inHead = false; for (let p = lg; p; p = p.parent) if (p === headGear) inHead = true; if (inHead) lg.rotation.y *= 0.4; } root.updateMatrixWorld(true);   // diving mask: flatter lenses
      const lens0 = lgs.map(([lg]) => lg.getWorldPosition(new THREE.Vector3()));
      const lensM = memo.lens || []; let lensI = 0;   /* p159: lens fit remembered */
      for (const [lg, ring] of lgs) { const lk = lensI++; if (memo.lens) { const L = lensM[lk]; if (L) { lg.position.x += L[0]; lg.position.y += L[1]; lg.position.z += L[2]; lg.scale.x *= L[3]; lg.scale.y *= L[4]; } continue; }
        const sd = Math.sign(fq.setFromMatrixPosition(lg.matrixWorld).applyMatrix4(invSk).x) || 1, inv = new THREE.Matrix4().copy(lg.matrixWorld).invert(), ws = lg.getWorldScale(new THREE.Vector3()).x || 1;
        let x0 = 9, x1 = -9, y0 = 9, y1 = -9, zm = -9, n = 0;
        for (const em of eyeMeshes) { const pa = em.geometry.attributes.position; for (let i = 0; i < pa.count; i++) { fv.fromBufferAttribute(pa, i).applyMatrix4(em.matrixWorld); if (Math.sign(fq.copy(fv).applyMatrix4(invSk).x) !== sd) continue; fv.applyMatrix4(inv); n++; x0 = Math.min(x0, fv.x); x1 = Math.max(x1, fv.x); y0 = Math.min(y0, fv.y); y1 = Math.max(y1, fv.y); zm = Math.max(zm, fv.z); } }
        if (!n) continue; const frG = P.eye === 'frog' && lg.parent === faceG, gp = ring.geometry.parameters, mg = 0.006 / ws, a = frG ? gp.radius * ring.scale.x + -0.011 / ws : gp.radius * ring.scale.x - gp.tube - mg, b = frG ? gp.radius * ring.scale.y + -0.011 / ws : gp.radius * ring.scale.y - gp.tube - mg; if (frG) { y0 -= 0.010 / ws; y1 -= 0.010 / ws; }   /* p190 */
        const kx = THREE.MathUtils.clamp((x1 - x0) / 2 / Math.max(1e-4, a), frG ? 0.7 : 1, 1.7), ky = THREE.MathUtils.clamp((y1 - y0) / 2 / Math.max(1e-4, b), frG ? 0.7 : 1, 1.7), dz = Math.max(0, zm + mg); lg.userData.dvZ = zm + mg;   /* p166 */
        fv.set((x0 + x1) / 2, (y0 + y1) / 2, dz).multiply(lg.scale).applyQuaternion(lg.quaternion); lensM[lk] = [fv.x, fv.y, fv.z, kx, ky]; lg.position.add(fv); lg.scale.x *= kx; lg.scale.y *= ky; }
      if (!memo.lens) memo.lens = lensM;
      if (P.eye === 'frog' && GI.face) { const lgF = lgs.filter(([lg]) => lg.parent === faceG);   /* p190: bridge reaches the smaller rims; the goggle cup is short (it ran back through the eye) */
        if (lgF.length === 2) { const [lg0, rg0] = lgF[0], half = Math.abs(lg0.position.x) - rg0.geometry.parameters.radius * rg0.scale.x * lg0.scale.x * 0.9 + 0.004, br = faceG.children.filter((o) => o.isMesh && o.geometry.type === 'CylinderGeometry' && Math.abs(o.position.x) < 0.03), b0 = br.find((o) => !o.userData.isOutline);
          if (b0) { const f = Math.max(0.2, half * 2 / b0.geometry.parameters.height); for (const o of br) o.scale.y *= f; }
          for (const [lg] of lgF) for (const o of lg.children) if (o.isMesh && o.geometry.type === 'CylinderGeometry' && o.geometry.parameters.openEnded) { o.scale.y *= 0.3; o.position.z *= 0.3; }
          root.updateMatrixWorld(true); } }
      for (const [lg] of lgs) { let inHead = false; for (let p = lg; p; p = p.parent) if (p === headGear) inHead = true; if (!(inHead || GI.face === 'e_shade' || GI.face === 'id_face') || (P.eye === 'frog' && !inHead)) continue;   /* p144: the frog's dive-mask skirt too (it stood up behind the lens like a black plate) */
        for (const o of lg.children) if (o.isMesh && o.geometry.type === 'CylinderGeometry' && o.geometry.parameters.openEnded) { o.scale.y *= 0.45; o.position.z *= 0.45; } }   // round 6: a shallower skirt behind the lens (it ran through the snout)
      const dvM = GI.head === 'dv_head' && !GI.face, fcM = !!GI.face && !faceG.rotation.x, fcP = fcM && !['e_sport', 'th_face'].includes(GI.face);   /* p168: face lenses too */
      if ((dvM || fcM) && P.eye !== 'frog') {   /* p162: dive-mask lenses rest ON the muzzle / cheeks, skirt cut to the face */
        const mine = lgs.filter(([lg]) => { if (fcM) return true; for (let p = lg; p; p = p.parent) if (p === headGear) return true; return false; }).map(([lg]) => lg), perchAll = (pc) => { for (const lg of mine) lg.position.z += pc; for (const o of faceG.children) if (o.isMesh && o.geometry.type === 'CylinderGeometry') o.position.z += pc; root.updateMatrixWorld(true); }, isSk = (o) => o.isMesh && o.geometry.type === 'CylinderGeometry' && o.geometry.parameters.openEnded;
        let dl = memo.dvLens, fcClipFn = null; if (dl && memo.dvPerch) perchAll(memo.dvPerch);
        if (!dl) { dl = []; root.updateMatrixWorld(true); const solid = [], skip = new Set(earAll.concat(hornParts, maneAll, markTop, eyeMeshes));
          (function walk(o) { if (o === headGear || o === faceG || !o.visible || skip.has(o)) return; if (o.isMesh && o !== skull && !o.userData.isOutline && o.geometry.attributes.position && !o.material.transparent) solid.push(o); for (const ch of o.children) walk(ch); })(head);
          const o3 = new THREE.Vector3();
          if (!eyeBoxDone) eyeBoxInit(); const kk9 = 0.008 / skME, inEye9 = (p) => { fq.copy(p).applyMatrix4(invSk); for (const e of eyeBox) { if (e[3] < e[0]) continue; if (fq.x > e[0] - kk9 && fq.x < e[3] + kk9 && fq.y > e[1] - kk9 && fq.y < e[4] + kk9 && fq.z > e[2] - kk9 && fq.z < e[5] + kk9) return true; } return false; };   // the skirt stops 8 mm short of either eye (sheep: eyes close together)
          const segS = new Map(solid.map((m) => { const ge = m.geometry; return [m, { pa: ge.attributes.position.array, ix: ge.index ? ge.index.array : null, n: ge.index ? ge.index.count : ge.attributes.position.count, bs: null, inv: null,   /* p179: segNear() is not used any more */ cull: m.material.side === THREE.FrontSide, back: m.material.side === THREE.BackSide }]; })), sA = new THREE.Vector3(), sB = new THREE.Vector3();
          const segNear = (p, q, list, tMax) => { let tb = tMax; for (const m of list) { const s = segS.get(m); sA.copy(p).applyMatrix4(s.inv); sB.copy(q).applyMatrix4(s.inv); const ox = sA.x, oy = sA.y, oz = sA.z, dx = sB.x - ox, dy = sB.y - oy, dz = sB.z - oz;   // nearest hit of the segment p -> q as a share of its length (three.js triangle test and face culling, raw arrays, bounding ball first)
              { const bc = s.bs.center, cx = bc.x - ox, cy = bc.y - oy, cz = bc.z - oz, dl = dx * dx + dy * dy + dz * dz; let t = dl > 0 ? (cx * dx + cy * dy + cz * dz) / dl : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; const ex = cx - dx * t, ey = cy - dy * t, ez = cz - dz * t; if (ex * ex + ey * ey + ez * ez > s.bs.radius * s.bs.radius) continue; }
              const pa = s.pa, ix = s.ix, cull = s.cull, back = s.back;
              for (let i = 0; i < s.n; i += 3) { const a = (ix ? ix[i] : i) * 3, b = (ix ? ix[i + 1] : i + 1) * 3, c3 = (ix ? ix[i + 2] : i + 2) * 3, ax = pa[a], ay = pa[a + 1], az = pa[a + 2], e1x = pa[b] - ax, e1y = pa[b + 1] - ay, e1z = pa[b + 2] - az, e2x = pa[c3] - ax, e2y = pa[c3 + 1] - ay, e2z = pa[c3 + 2] - az;
                const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x; let DdN = dx * nx + dy * ny + dz * nz, sg;
                if (DdN > 0) { if (cull) continue; sg = 1; } else if (DdN < 0) { if (back) continue; sg = -1; DdN = -DdN; } else continue;
                const fx = ox - ax, fy = oy - ay, fz = oz - az, u = sg * (dx * (fy * e2z - fz * e2y) + dy * (fz * e2x - fx * e2z) + dz * (fx * e2y - fy * e2x)); if (u < 0) continue;
                const w = sg * (dx * (e1y * fz - e1z * fy) + dy * (e1z * fx - e1x * fz) + dz * (e1x * fy - e1y * fx)); if (w < 0 || u + w > DdN) continue;
                const qn = -sg * (fx * nx + fy * ny + fz * nz); if (qn < 0 || qn > DdN * tb) continue; tb = qn / DdN; } } return tb; };
          const e3 = new THREE.Vector3(), ctr = new THREE.Vector3(), balls = [], NO9 = []; let lpB = new Float32Array(3072);
          // p179: the triangles of the head that can lie under a patch (centre cx, cy, half width rm, heights zl..zt) of the frame MW, sheared by (kx, ky) per unit of height: [x, y, z] x 3 per triangle, in that frame
          const mkTriF = (MW, kx, ky, cx, cy, rm, zt, zl) => { const L = [], iM = new THREE.Matrix4().copy(MW).invert(), mm = new THREE.Matrix4(), x0 = cx - rm, x1 = cx + rm, y0 = cy - rm, y1 = cy + rm;
            for (const m of solid) { const s = segS.get(m), pa = s.pa, ix = s.ix; mm.multiplyMatrices(iM, m.matrixWorld); const e = mm.elements, nV = pa.length / 3, flip = mm.determinant() < 0; if (lpB.length < nV * 3) lpB = new Float32Array(nV * 3 + 3072); const lp = lpB;
              for (let i = 0; i < nV; i++) { const x = pa[i * 3], y = pa[i * 3 + 1], z = pa[i * 3 + 2], lz = e[2] * x + e[6] * y + e[10] * z + e[14]; lp[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12] - lz * kx; lp[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13] - lz * ky; lp[i * 3 + 2] = lz; }
              for (let i = 0; i < s.n; i += 3) { const a = (ix ? ix[i] : i) * 3, b = (ix ? ix[i + 1] : i + 1) * 3, c3 = (ix ? ix[i + 2] : i + 2) * 3, ax = lp[a], ay = lp[a + 1], bx = lp[b], by = lp[b + 1], cx2 = lp[c3], cy2 = lp[c3 + 1];
                if ((ax < x0 && bx < x0 && cx2 < x0) || (ax > x1 && bx > x1 && cx2 > x1) || (ay < y0 && by < y0 && cy2 < y0) || (ay > y1 && by > y1 && cy2 > y1)) continue;
                const az = lp[a + 2], bz = lp[b + 2], cz = lp[c3 + 2]; if ((az < zl && bz < zl && cz < zl) || (az > zt && bz > zt && cz > zt)) continue;
                const nz = (bx - ax) * (cy2 - ay) - (by - ay) * (cx2 - ax); if (nz === 0) continue; const front = (nz > 0) !== flip; if ((s.cull && !front) || (s.back && front)) continue;
                L.push(ax, ay, az, bx, by, bz, cx2, cy2, cz); } }
            return L; };
          const triZ = (T, x, y, zt, zl, best) => { for (let i = 0; i < T.length; i += 9) { const ax = T[i] - x, ay = T[i + 1] - y, bx = T[i + 3] - x, by = T[i + 4] - y, cx2 = T[i + 6] - x, cy2 = T[i + 7] - y, w0 = bx * cy2 - by * cx2, w1 = cx2 * ay - cy2 * ax, w2 = ax * by - ay * bx;
              if ((w0 < 0 || w1 < 0 || w2 < 0) && (w0 > 0 || w1 > 0 || w2 > 0)) continue; const sw = w0 + w1 + w2; if (sw === 0) continue; const z = (w0 * T[i + 2] + w1 * T[i + 5] + w2 * T[i + 8]) / sw; if (z <= zt && z >= zl && (best === null || z > best)) best = z; } return best; };
          const fwdW = new THREE.Vector3(0, 0, 1).transformDirection(skull.matrixWorld), shearOf = (lg) => { if (dvM) return [0, 0, 1]; lg.updateWorldMatrix(true, false); const d = fwdW.clone().applyMatrix3(new THREE.Matrix3().setFromMatrix4(lg.matrixWorld).invert()); return d.z > 1e-6 ? [d.x / d.z, d.y / d.z, 1 / d.z] : [0, 0, 1]; };   /* p178: face lenses bend straight ahead */
          const ringOf = (lg) => { const rg = lgs.find((q) => q[0] === lg)[1], gp = rg.geometry.parameters; return dvM ? { rx: 0.33, ry: 0.33, u: 1, rr: [0.27 / 0.33, 0.41 / 0.33], zo: 0.07 } : { rx: gp.radius * rg.scale.x, ry: gp.radius * rg.scale.y, u: gp.radius * Math.max(rg.scale.x, rg.scale.y) / 0.33, rr: [1 - (gp.tube + 0.008) / gp.radius, 1 + (gp.tube + 0.008) / gp.radius], zo: gp.tube + 0.004 }; };
          const rayZ = (lg, x, y, u, list, kx = 0, ky = 0) => { o3.set(x + 0.9 * u * kx, y + 0.9 * u * ky, 0.9 * u).applyMatrix4(lg.matrixWorld); e3.set(x - 0.6 * u * kx, y - 0.6 * u * ky, -0.6 * u).applyMatrix4(lg.matrixWorld); let tb = 9;
            { const ox = fq.copy(o3).applyMatrix4(invSk), ax = ox.x, ay = ox.y, az = ox.z; fq.copy(e3).applyMatrix4(invSk); const dx = fq.x - ax, dy = fq.y - ay, dz = fq.z - az, qa = dx * dx + dy * dy + dz * dz, qb = ax * dx + ay * dy + az * dz, qc = ax * ax + ay * ay + az * az - 0.34 * 0.34, dd = qb * qb - qa * qc; if (dd >= 0) { const t = (-qb - Math.sqrt(dd)) / qa; if (t >= 0 && t <= 1) tb = t; } }   // the skull is an exact ellipsoid: no triangles
            if (list.length) tb = segNear(o3, e3, list, tb); return tb <= 1 ? (0.9 - 1.5 * tb) * u : null; };
          if (fcP) { let nw = 0; const fz = faceG.getWorldScale(new THREE.Vector3()).z || 1;   /* p168: glasses slide down the nose */
            for (const lg of mine) { lg.updateWorldMatrix(true, false); const q = ringOf(lg), sh = shearOf(lg), wz9 = sh[2], Tq = mkTriF(lg.matrixWorld, sh[0], sh[1], 0, 0, 1.1 * Math.max(q.rx, q.ry), 0.9 * q.u, -0.6 * q.u); for (let k = 0; k < 24; k++) { const xq = Math.cos(k / 24 * Math.PI * 2) * q.rx, yq = Math.sin(k / 24 * Math.PI * 2) * q.ry, z = triZ(Tq, xq, yq, 0.9 * q.u, -0.6 * q.u, rayZ(lg, xq, yq, q.u, NO9, sh[0], sh[1])); if (z !== null) nw = Math.max(nw, (z + q.zo) * wz9); } }   // (sh[2]: metres straight ahead per unit of lens height)
            const pc = Math.min(0.012, nw) / fz; memo.dvPerch = pc > 0.002 / fz ? pc : 0; if (memo.dvPerch) perchAll(memo.dvPerch); }
          const t9s = new Map();   /* p180: the triangle lists are kept for the cut */
          for (const lg of mine) { lg.updateWorldMatrix(true, false); const RQ = ringOf(lg), u = RQ.u, SH = shearOf(lg), kx = SH[0], ky = SH[1], wsL = lg.getWorldScale(new THREE.Vector3()), nearS = solid;   // (the lens rays stay within 1.6 lens units of the lens centre)
            let T9 = null; const zHit = (x, y) => { lg.updateWorldMatrix(true, false); if (!T9) T9 = mkTriF(lg.matrixWorld, kx, ky, 0, 0, 1.6 * Math.max(RQ.rx, RQ.ry), 0.9 * u, -0.6 * u); return triZ(T9, x, y, 0.9 * u, -0.6 * u, rayZ(lg, x, y, u, NO9, kx, ky)); };   /* p176 / p179 */
            /* p166: the rim follows the face */
            const NK = 24, TAU = Math.PI * 2, b = 0, cc = 0, a = dvM ? THREE.MathUtils.clamp(Math.min(0, lg.userData.dvZ || 0), -0.4, 0) : 0; if (a) lg.translateZ(a);
            const hs = [], zOut = []; for (let k = 0; k < NK; k++) { const cx = Math.cos(k / NK * TAU), sy = Math.sin(k / NK * TAU); let h = -9; for (const r of RQ.rr) { const z = zHit(cx * r * RQ.rx, sy * r * RQ.ry); if (r > 1) zOut.push(z); if (z !== null && z + RQ.zo > h) h = z + RQ.zo; } hs.push(THREE.MathUtils.clamp(h, dvM ? -0.32 : 0, 0.5 * u)); }
            const H = hs.slice(); for (let k = 0; k < NK; k++) for (let j = 0; j < NK; j++) { const d = Math.min((k - j + NK) % NK, (j - k + NK) % NK), v = hs[j] - 0.05 * u * d; if (v > H[k]) H[k] = v; }
            { const H1 = H.slice(); for (let k = 0; k < NK; k++) H[k] = Math.max(H1[k], 0.25 * H1[(k + NK - 1) % NK] + 0.5 * H1[k] + 0.25 * H1[(k + 1) % NK]); } if (fcM) H.fill(0); else for (let k = 0; k < NK; k++) H[k] = Math.min(H[k], 0.02);   /* p180: face lenses stay flat */   /* p183 */
            const Hi = (th) => { const u = ((th / TAU) % 1 + 1) % 1 * NK, k0 = Math.floor(u) % NK, f = u - Math.floor(u); return H[k0] * (1 - f) + H[(k0 + 1) % NK] * f; };
            const Zi = []; for (const f of [0.5, 0.8]) for (let k = 0; k < NK; k++) { let z = H[k] > 0 ? H[k] * f : H[k] * f ** 2.5; if (H[k] > 1e-4) { const zz = zHit(Math.cos(k / NK * TAU) * RQ.rx * f, Math.sin(k / NK * TAU) * RQ.ry * f); if (zz !== null && zz + 0.02 * u > z) z = Math.min(zz + 0.02 * u, 0.5 * u); } Zi.push(z); }
            let need9 = true; if (dvM) { need9 = Math.max(...hs) > 0.02 + 1e-6 || Math.max(...Zi) > 0.02 + 1e-6 || Math.abs(fq.setFromMatrixPosition(lg.matrixWorld).applyMatrix4(invSk).x) * skME < 0.44 * wsL.x; for (let i = 0; i < Zi.length; i++) Zi[i] = Math.min(Zi[i], 0.02); }   // need9: something to cut (muzzle above the 2 cm, or the rim reaches the middle plane)
            const sk = []; for (const o of lg.children) { if (!isSk(o)) continue; const pa = o.geometry.attributes.position, ys = []; if (sk.length && sk[0].length === pa.count) { sk.push(sk[0]); continue; }
              for (let i = 0; i < pa.count; i++) { const x = pa.getX(i) * o.scale.x, yv = -pa.getZ(i) * o.scale.z, hf = Hi(Math.atan2(-pa.getZ(i), pa.getX(i))); let y = fcM && hf < 1e-5 ? pa.getY(i) : (hf - o.position.z) / o.scale.y;
                if (pa.getY(i) < 0) { const uo = ((Math.atan2(-pa.getZ(i), pa.getX(i)) / TAU) % 1 + 1) % 1 * NK, k0 = Math.floor(uo) % NK, k1 = (k0 + 1) % NK, fo = uo - Math.floor(uo), z = zOut[k0] === null || zOut[k1] === null ? zHit(x, yv) : zOut[k0] * (1 - fo) + zOut[k1] * fo /* p174 */, zb = z === null ? hf - 0.05 * u : THREE.MathUtils.clamp(z - 0.03 * u, -0.7 * u, hf - 0.02 * u), st9 = 0.015 * u; let zk = hf - 0.02 * u; for (let zz = hf - 0.02 * u; zz >= zb - 1e-6; zz = zz - st9 < zb && zz > zb + 1e-6 ? zb : zz - st9) { o3.set(x + zz * kx, yv + zz * ky, zz).applyMatrix4(lg.matrixWorld); if (inEye9(o3)) break; zk = zz; } y = (zk - o.position.z) / o.scale.y; }
                ys.push(y); } sk.push(ys); }
            dl.push([b, cc, a, sk, dvM || Math.max(...H) > 1e-5 ? H : null, Zi, kx || ky ? [kx, ky] : null]); zHit(0, 0); t9s.set(lg, [T9, 0, kx, ky, RQ, need9]); }
          const p1s = mine.map((lg) => lg.getWorldPosition(new THREE.Vector3()));
          for (const lg of mine) { lg.translateZ(-dl[mine.indexOf(lg)][2]); lg.rotateX(-Math.atan(dl[mine.indexOf(lg)][1])); lg.rotateY(Math.atan(dl[mine.indexOf(lg)][0])); }
          { const mk9 = mine[0] && mine[0].parent, bxs = mk9 ? mk9.children.filter((o) => o.isMesh && o.geometry.type === 'BoxGeometry') : [];   /* p166: nose pocket on the surface between the lenses */
            if (bxs.length) { root.updateMatrixWorld(true); const mvW = new THREE.Vector3(); mine.forEach((lg, li) => { const qi = lgs.findIndex((q) => q[0] === lg), p0 = lg.getWorldPosition(new THREE.Vector3()); mvW.addScaledVector(p0.clone().sub(lens0[qi]), 1 / mine.length).addScaledVector(p1s[li].sub(p0), 1 / mine.length); });
              const c0 = mk9.worldToLocal(new THREE.Vector3(0, 0, 0)), c1 = mk9.worldToLocal(mvW).sub(c0); c1.x = 0; const bp = bxs[0].position.clone().add(c1), Tp = mkTriF(mk9.matrixWorld, 0, 0, bp.x, bp.y, 0.12, bp.z + 0.9, bp.z - 0.6); let zt = -9;
              for (const dx of [-0.09, 0, 0.09]) for (const dy of [-0.09, 0, 0.09]) { o3.set(bp.x + dx, bp.y + dy, bp.z + 0.9).applyMatrix4(mk9.matrixWorld); e3.set(bp.x + dx, bp.y + dy, bp.z - 0.6).applyMatrix4(mk9.matrixWorld); let tb = 9;
                { const ox = fq.copy(o3).applyMatrix4(invSk), ax = ox.x, ay = ox.y, az = ox.z; fq.copy(e3).applyMatrix4(invSk); const dx2 = fq.x - ax, dy2 = fq.y - ay, dz2 = fq.z - az, qa = dx2 * dx2 + dy2 * dy2 + dz2 * dz2, qb = ax * dx2 + ay * dy2 + az * dz2, qc = ax * ax + ay * ay + az * az - 0.34 * 0.34, dd = qb * qb - qa * qc; if (dd >= 0) { const t = (-qb - Math.sqrt(dd)) / qa; if (t >= 0 && t <= 1) tb = t; } }
                if (tb <= 1) zt = Math.max(zt, bp.z + 0.9 - 1.5 * tb); const z9 = triZ(Tp, bp.x + dx, bp.y + dy, bp.z + 0.9, bp.z - 0.6, null); if (z9 !== null) zt = Math.max(zt, z9); }
              if (zt > -8) memo.dvPk = [zt - 0.02 + 0.045, 0.75]; } }
          if (fcM || dvM) fcClipFn = (lg) => { const sdM = Math.sign(fq.setFromMatrixPosition(lg.matrixWorld).applyMatrix4(invSk).x) || 1, mwL = lg.matrixWorld.elements, iS = invSk.elements;   /* p180: cut what lies inside the muzzle / head, seen straight ahead */
            if (t9s.get(lg)[5] === false) return null; lg.updateWorldMatrix(true, false); const S9 = t9s.get(lg), T = S9[0], a9 = S9[1], kx = S9[2], ky = S9[3], RQ = S9[4], u = RQ.u, mg = 0.004 / (lg.getWorldScale(new THREE.Vector3()).z || 1), out = [];   // (T: frame of the lens before its slide a9 along the axis)
            const rm = 1.6 * Math.max(RQ.rx, RQ.ry), NG = 16, cs = 2 * rm / NG, cells = new Array(NG * NG), cl = (v) => { const k = Math.floor((v + rm) / cs); return k < 0 ? 0 : k >= NG ? NG - 1 : k; };   // the triangles in a 16 x 16 grid: a vertex asks its own cell only
            for (let i = 0; i < T.length; i += 9) { const a0 = cl(Math.min(T[i], T[i + 3], T[i + 6])), a1 = cl(Math.max(T[i], T[i + 3], T[i + 6])), b0 = cl(Math.min(T[i + 1], T[i + 4], T[i + 7])), b1 = cl(Math.max(T[i + 1], T[i + 4], T[i + 7])); for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) (cells[b * NG + a] || (cells[b * NG + a] = [])).push(i); }
            const zt = 0.9 * u, zl = -0.6 * u, triZg = (x, y, best) => { if (x < -rm || x > rm || y < -rm || y > rm) return best; const L = cells[cl(y) * NG + cl(x)]; if (!L) return best; for (let k = 0; k < L.length; k++) { const i = L[k], ax = T[i] - x, ay = T[i + 1] - y, bx = T[i + 3] - x, by = T[i + 4] - y, cx2 = T[i + 6] - x, cy2 = T[i + 7] - y, w0 = bx * cy2 - by * cx2, w1 = cx2 * ay - cy2 * ax, w2 = ax * by - ay * bx;
                if ((w0 < 0 || w1 < 0 || w2 < 0) && (w0 > 0 || w1 > 0 || w2 > 0)) continue; const sw = w0 + w1 + w2; if (sw === 0) continue; const z = (w0 * T[i + 2] + w1 * T[i + 5] + w2 * T[i + 8]) / sw; if (z <= zt && z >= zl && (best === null || z > best)) best = z; } return best; };
            const mS = new THREE.Matrix4().multiplyMatrices(invSk, lg.matrixWorld).elements, hu = 0.9 * u, o0x = mS[12] + hu * (mS[0] * kx + mS[4] * ky + mS[8]), o0y = mS[13] + hu * (mS[1] * kx + mS[5] * ky + mS[9]), o0z = mS[14] + hu * (mS[2] * kx + mS[6] * ky + mS[10]), Dx = -1.5 * u * (mS[0] * kx + mS[4] * ky + mS[8]), Dy = -1.5 * u * (mS[1] * kx + mS[5] * ky + mS[9]), Dz = -1.5 * u * (mS[2] * kx + mS[6] * ky + mS[10]), qa = Dx * Dx + Dy * Dy + Dz * Dz;
            const skZ = (x, y) => { const ax = o0x + x * mS[0] + y * mS[4], ay = o0y + x * mS[1] + y * mS[5], az = o0z + x * mS[2] + y * mS[6], qb = ax * Dx + ay * Dy + az * Dz, dd = qb * qb - qa * (ax * ax + ay * ay + az * az - 0.34 * 0.34); if (dd < 0) return null; const t = (-qb - Math.sqrt(dd)) / qa; return t >= 0 && t <= 1 ? (0.9 - 1.5 * t) * u : null; };   // the skull (exact ellipsoid) along the same ray as rayZ(), with the ray written out once per lens
            const gF = (px, py, pz) => { const x = px - pz * kx, y = py - pz * ky, sk9 = skZ(x, y), s = triZg(x, y, sk9 === null ? null : sk9 + a9); const g0 = s === null ? 1 : pz + a9 - s - mg; if (!dvM) return g0; const wx = mwL[0] * px + mwL[4] * py + mwL[8] * pz + mwL[12], wy = mwL[1] * px + mwL[5] * py + mwL[9] * pz + mwL[13], wz = mwL[2] * px + mwL[6] * py + mwL[10] * pz + mwL[14], hx = (iS[0] * wx + iS[4] * wy + iS[8] * wz + iS[12]) * sdM * 3; return Math.min(g0, hx); };
            for (const o of lg.children) { if (!o.isMesh || !o.geometry.attributes.position) { out.push(null); continue; } o.updateMatrix(); out.push(fitClipTris(o.geometry, o.matrix.elements, gF, o.userData.isOutline || o.geometry.type === 'CylinderGeometry' ? 0 : o.geometry.type === 'TorusGeometry' ? 1 : 2)); }   // (hulls, cup walls: no bisection - their cut edge is hidden in the muzzle; rim once; glass twice)
            return out; };
          memo.dvLens = dl; }
        const dvMv = new THREE.Vector3();
        mine.forEach((lg, li) => { const L = dl[li]; if (!L) return; const w0 = lg.getWorldPosition(new THREE.Vector3()); lg.userData.dvP0 = w0.clone(); lg.rotateY(-Math.atan(L[0])); lg.rotateX(Math.atan(L[1])); lg.translateZ(L[2]); { const w1 = lg.getWorldPosition(new THREE.Vector3()).sub(w0), qi = lgs.findIndex((q) => q[0] === lg); if (qi >= 0) lens0[qi].add(w1); dvMv.addScaledVector(w1, 1 / mine.length); }   // snorkel / strap keep their place (lens0 moves along); the nose pocket follows below
          if (L[4]) { const H = L[4], NK = H.length, TAU = Math.PI * 2, Hi = (th) => { const u = ((th / TAU) % 1 + 1) % 1 * NK, k0 = Math.floor(u) % NK, f = u - Math.floor(u); return H[k0] * (1 - f) + H[(k0 + 1) % NK] * f; };   /* p166 */
            for (const o of lg.children) { if (!o.isMesh) continue; const gt = o.geometry.type;
              if (gt === 'TorusGeometry') { const ng = o.geometry.clone(), pa = ng.attributes.position, kz = o.scale.z || 1; for (let i = 0; i < pa.count; i++) { const hz = Hi(Math.atan2(pa.getY(i), pa.getX(i))); if (L[6]) pa.setXY(i, pa.getX(i) + hz * L[6][0] / o.scale.x, pa.getY(i) + hz * L[6][1] / o.scale.y); pa.setZ(i, pa.getZ(i) + hz / kz); } pa.needsUpdate = true; ng.computeVertexNormals(); ng.computeBoundingSphere(); ng.computeBoundingBox(); o.geometry = ng; }
              else if (gt === 'CircleGeometry') { const R = o.geometry.parameters.radius, fr = [0.5, 0.8, 1], pos = [0, 0, 0], idx = [];
                for (let j = 0; j < 3; j++) for (let k = 0; k < NK; k++) { const t = k / NK * TAU; const zv = j < 2 ? L[5][j * NK + k] : H[k]; pos.push(Math.cos(t) * R * fr[j] + (L[6] ? zv * L[6][0] / o.scale.x : 0), Math.sin(t) * R * fr[j] + (L[6] ? zv * L[6][1] / o.scale.y : 0), zv); }
                for (let k = 0; k < NK; k++) { const k1 = (k + 1) % NK; idx.push(0, 1 + k, 1 + k1); for (let j = 0; j < 2; j++) { const a0 = 1 + j * NK + k, a1 = 1 + j * NK + k1, b0 = a0 + NK, b1 = a1 + NK; idx.push(a0, b0, b1, a0, b1, a1); } }
                const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ng.setIndex(idx); ng.computeVertexNormals(); ng.computeBoundingSphere(); ng.computeBoundingBox(); ng.type = 'CircleGeometry'; ng.parameters = Object.assign({}, o.geometry.parameters); o.geometry = ng; }
              else if (gt === 'PlaneGeometry') { const k = ((Math.round(Math.atan2(o.position.y, o.position.x) / TAU * NK) % NK) + NK) % NK; const dz9 = Math.max(L[5][k], L[5][NK + k], 0); o.position.z += dz9; if (L[6]) { o.position.x += dz9 * L[6][0]; o.position.y += dz9 * L[6][1]; } } } }
          let si = 0;
          for (const o of lg.children) { if (!isSk(o)) continue; const ys = L[3][si++]; if (!ys) continue; const ng = o.geometry.clone(), pa = ng.attributes.position; for (let i = 0; i < pa.count && i < ys.length; i++) { pa.setY(i, ys[i]); if (L[6]) { const zv = ys[i] * o.scale.y + o.position.z; pa.setX(i, pa.getX(i) + zv * L[6][0] / o.scale.x); pa.setZ(i, pa.getZ(i) - zv * L[6][1] / o.scale.z); } } pa.needsUpdate = true; ng.computeVertexNormals(); ng.computeBoundingSphere(); ng.computeBoundingBox(); o.geometry = ng; } });
        if (fcM || dvM) { root.updateMatrixWorld(true); if (!memo.fcClip && fcClipFn) memo.fcClip = mine.map((lg) => fcClipFn(lg));   /* p180 */
          if (memo.fcClip) mine.forEach((lg, li) => { const C = memo.fcClip[li]; if (!C) return; lg.children.forEach((o, oi) => { const c9 = C[oi]; if (!c9 || !o.isMesh) return; const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.BufferAttribute(c9[0], 3)); ng.setAttribute('normal', new THREE.BufferAttribute(c9[1], 3)); ng.type = o.geometry.type; ng.parameters = Object.assign({}, o.geometry.parameters); ng.computeBoundingSphere(); ng.computeBoundingBox(); o.geometry = ng; }); }); }
        if (mine.length && mine[0].parent) { const mk9 = mine[0].parent; root.updateMatrixWorld(true); const c0 = mk9.worldToLocal(new THREE.Vector3(0, 0, 0)), c1 = mk9.worldToLocal(dvMv.clone()).sub(c0); c1.x = 0; for (const o of mk9.children) if (o.isMesh && o.geometry.type === 'BoxGeometry') o.position.add(c1); }
        root.updateMatrixWorld(true);
      }
      if (fcM && (P.eye !== 'frog' || fcP) && lgs.length === 2) {   /* p169: temple arms / goggle strap follow the head */   /* p181 */
        root.updateMatrixWorld(true);
        const sport = !fcP, rods = faceG.children.filter((o) => o.isMesh && o.geometry.type === 'CylinderGeometry' && Math.abs(o.position.x) > 0.03);   // the arms (the bridge rods sit at x = 0)
        const stG = faceG.children.find((o) => o.isGroup && o.children.some((m) => m.isMesh && m.geometry.type === 'TorusGeometry' && m.geometry.parameters.radius > 0.5));
        const matA = sport ? (stG ? (stG.children.find((m) => m.isMesh && !m.userData.isOutline) || {}).material : null) : (rods.find((o) => !o.userData.isOutline) || {}).material;
        if (matA) { let fw = memo.faceWrap; const trA = sport ? 0 : rods.find((o) => !o.userData.isOutline).geometry.parameters.radiusTop;
          if (!fw) { const V3 = THREE.Vector3, sW = skull.getWorldScale(new V3()), toH = new THREE.Matrix4().makeScale(sW.x, sW.y, sW.z).multiply(invSk), HA = 0.34 * sW.x, HB = 0.34 * sW.y, HC = 0.34 * sW.z, HtoF = new THREE.Matrix4().copy(faceG.matrixWorld).invert().multiply(new THREE.Matrix4().copy(toH).invert()), fsc = faceG.getWorldScale(new V3()).x || 1;
            const rho = (th, y) => Math.sqrt(Math.max(0.02, 1 - (y / HB) ** 2)) / Math.sqrt((Math.sin(th) / HA) ** 2 + (Math.cos(th) / HC) ** 2);
            const obs = [], isEye = new Set(eyeMeshes);
            (function walk(o) { if (o === headGear || o === faceG || o === skull || !o.visible) return; if (o.isMesh && !o.userData.isOutline && o.geometry.attributes.position) { const pa = o.geometry.attributes.position, st = Math.max(1, Math.ceil(pa.count / 120)), mm = new THREE.Matrix4().multiplyMatrices(toH, o.matrixWorld), ey = isEye.has(o); for (let i = 0; i < pa.count; i += st) { const q = new V3().fromBufferAttribute(pa, i).applyMatrix4(mm); q.eye = ey; q.az = Math.atan2(q.x, q.z); q.rr = Math.hypot(q.x, q.z); obs.push(q); } } for (const ch of o.children) walk(ch); })(head);
            const wrapR = (az, y, win) => { const r0 = rho(az, y); let r = r0; for (const q of obs) { if (q.eye || Math.abs(q.y - y) > win) continue; let da = Math.abs(q.az - az); if (da > Math.PI) da = 2 * Math.PI - da; if (da < 0.13 && q.rr > r) r = q.rr; } return Math.min(r, r0 + 0.10); };
            const hp = lgs.map(([lg, rg], li) => { const gp = rg.geometry.parameters, sg = Math.sign(lg.position.x) || 1, L = (memo.dvLens || [])[li], zb = L && L[4] ? L[4][sg > 0 ? 0 : 12] : 0; return lg.localToWorld(new V3(sg * gp.radius * rg.scale.x + (L && L[6] ? zb * L[6][0] : 0), gp.radius * rg.scale.y * 0.15 + (L && L[6] ? zb * L[6][1] : 0), zb)).applyMatrix4(toH); });
            const flat = (arr) => { const o = []; for (const q of arr) { q.applyMatrix4(HtoF); o.push(q.x, q.y, q.z); } return o; };
            if (!sport) { const tr = trA * fsc; fw = { arms: hp.map((h) => { const sd = Math.sign(h.x) || 1, az0 = Math.atan2(Math.abs(h.x), h.z), y0 = THREE.MathUtils.clamp(h.y, -0.8 * HB, 0.8 * HB); const frg = P.eye === 'frog'; let azE = 1.35, hit = false;
                  scan: for (let az = az0 + 0.2; az <= 1.35; az += 0.05) for (const q of obs) { if (q.eye || q.x * sd < 0 || Math.abs(q.y - y0) > 0.03) continue; if (Math.abs(Math.abs(q.az) - az) < 0.06 && q.rr > rho(az, y0) + 0.05) { azE = Math.max(az0 + 0.2, az - 0.07); hit = true; break scan; } }
                  const pts = [h.clone()], N = 8; if (frg) { const wrapF = (az, y) => { let r = 0; for (const q of obs) { if (Math.abs(q.y - y) > 0.03 || q.x * sd < 0) continue; let da = Math.abs(Math.abs(q.az) - az); if (da < 0.13 && q.rr > r) r = q.rr; } return r || Math.hypot(h.x, h.z); }; const azF = Math.min(1.5, az0 + 0.6); for (let k = 1; k <= 6; k++) { const az = az0 + (azF - az0) * k / 6, y = h.y - 0.015 * (k / 6), r = k === 6 ? wrapF(az, y) - 0.012 : wrapF(az, y) + tr + 0.004; if (k === 1 && Math.hypot(h.x, h.z) > r + 0.02) continue; pts.push(new V3(sd * Math.sin(az) * r, y, Math.cos(az) * r)); } return flat(pts); } for (let k = 1; k <= N; k++) { const az = az0 + (azE - az0) * k / N, y = y0 - 0.012 * (k / N) ** 2, r = k === N ? (hit ? wrapR(sd * az, y, tr + 0.008) : rho(az, y) - 0.004) : wrapR(sd * az, y, tr + 0.008) + tr + 0.004; if (k === 1 && Math.hypot(h.x, h.z) > r + 0.02) continue; pts.push(new V3(sd * Math.sin(az) * r, y, Math.cos(az) * r)); }
                  return flat(pts); }) }; }
            else { const sr = 0.024 * fsc, th1 = (Math.atan2(Math.abs(hp[0].x), hp[0].z) + Math.atan2(Math.abs(hp[1].x), hp[1].z)) / 2 + 0.12, ys = THREE.MathUtils.clamp((hp[0].y + hp[1].y) / 2, -0.8 * HB, 0.8 * HB);
              const yAt = (az, dl) => THREE.MathUtils.clamp(ys + dl * (1 - Math.cos(az)) / 2, -0.85 * HB, 0.85 * HB);
              const sCost = (dl) => { let n = 0; for (const q of obs) { if (q.eye) continue; const az = q.az < 0 ? q.az + 2 * Math.PI : q.az; if (az < th1 || az > 2 * Math.PI - th1) continue; const y = yAt(az, dl); if (Math.abs(q.y - y) < sr + 0.004 && q.rr > rho(az, y) + 0.10) n++; } return n; };
              let bd = [1e9, 0]; for (const dl of [0, 0.04, -0.04, 0.08, -0.08, 0.12, -0.12, -0.16, 0.16, -0.2, 0.2, -0.26, 0.26]) { const v = sCost(dl) + Math.abs(dl) * 20; if (v < bd[0]) bd = [v, dl]; }
              const NS = 44, rs = [], sy = []; for (let k = 0; k <= NS; k++) { const az = th1 + (2 * Math.PI - 2 * th1) * k / NS, y = yAt(az, bd[1]); sy.push(y); rs.push(wrapR(az > Math.PI ? az - 2 * Math.PI : az, y, sr + 0.02)); }
              for (let pass = 0; pass < (c.ear === 'floppy' ? 2 : 7); pass++) { const r1 = rs.slice(); for (let k = 1; k < NS; k++) rs[k] = Math.max(r1[k], 0.25 * r1[k - 1] + 0.5 * r1[k] + 0.25 * r1[k + 1]); }   /* p194 */
              const hR = hp[0].x > 0 ? hp[0] : hp[1], hL = hp[0].x > 0 ? hp[1] : hp[0], sp = [hR.clone()]; for (let k = 0; k <= NS; k++) { const az = th1 + (2 * Math.PI - 2 * th1) * k / NS, r = rs[k] + 0.008 * fsc + 0.004; sp.push(new V3(Math.sin(az) * r, sy[k], Math.cos(az) * r)); } sp.push(hL.clone());
              fw = { strap: flat(sp) }; }
            memo.faceWrap = fw; }
          const unflat = (arr) => { const o = []; for (let i = 0; i < arr.length; i += 3) o.push(new THREE.Vector3(arr[i], arr[i + 1], arr[i + 2])); return o; };
          if (fw.arms) { for (const o of rods) { faceG.remove(o); o.geometry.dispose(); }
            for (const ar of fw.arms) { const cv = new THREE.CatmullRomCurve3(unflat(ar), false, 'centripetal'), hl = new THREE.Mesh(new THREE.TubeGeometry(cv, 22, trA + 0.007, 6), OUTLINE); hl.userData.isOutline = true; hl.userData.noOutline = true; faceG.add(hl); const tm = new THREE.Mesh(new THREE.TubeGeometry(cv, 22, trA, 6), matA); tm.userData.noOutline = true; faceG.add(tm); } }
          if (fw.strap && stG) { stG.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); faceG.remove(stG);
            const ribbon = (cv, n, w, t) => { const pos = [], idx = [], Pp = new THREE.Vector3(), Tt = new THREE.Vector3(), Nn = new THREE.Vector3(), Bb = new THREE.Vector3();
              for (let i = 0; i <= n; i++) { cv.getPoint(i / n, Pp); cv.getTangent(i / n, Tt); Nn.set(Pp.x, 0, Pp.z).normalize(); Bb.crossVectors(Tt, Nn).normalize(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pos.push(Pp.x + (Nn.x * a * t + Bb.x * b * w) / 2, Pp.y + (Nn.y * a * t + Bb.y * b * w) / 2, Pp.z + (Nn.z * a * t + Bb.z * b * w) / 2); }
              for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + (k + 1) % 4; idx.push(a, b, b + 4, a, b + 4, a + 4); }
              const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ge.setIndex(idx); ge.computeVertexNormals(); return ge; };
            const sc = new THREE.CatmullRomCurve3(unflat(fw.strap), false, 'centripetal'), hl = new THREE.Mesh(ribbon(sc, 70, 0.064, 0.03), OUTLINE); hl.userData.isOutline = true; hl.userData.noOutline = true; faceG.add(hl);
            const m2 = matA.clone(); m2.side = THREE.DoubleSide; const sm = new THREE.Mesh(ribbon(sc, 70, 0.048, 0.016), m2); sm.userData.noOutline = true; faceG.add(sm); }
          root.updateMatrixWorld(true); } }
      const dvl = lgs.find(([lg]) => { for (let p = lg; p; p = p.parent) if (p === headGear) return true; return false; });
      if (dvl && dvl[0].parent && dvl[0].parent.parent) { const mask = dvl[0].parent, fitG = mask.parent, snork = fitG.children.filter((o) => o !== mask && o.isMesh); root.updateMatrixWorld(true);
        { const mv = new THREE.Vector3(); let nm = 0; lgs.forEach(([lg], i) => { let inHead = false; for (let p = lg; p; p = p.parent) if (p === headGear) inHead = true; if (inHead) { mv.add(lg.getWorldPosition(new THREE.Vector3()).sub(lens0[i])); nm++; } });
          if (nm) { mv.multiplyScalar(1 / nm); const a0 = fitG.worldToLocal(new THREE.Vector3(0, 0, 0)), a1 = fitG.worldToLocal(mv.clone()); a1.sub(a0); a1.x = 0; for (const o of snork) o.position.add(a1); { const c0 = mask.worldToLocal(new THREE.Vector3(0, 0, 0)), c1 = mask.worldToLocal(mv.clone()).sub(c0); c1.x = 0; for (const o of mask.children) if (o.isMesh && o.geometry.type === 'BoxGeometry') o.position.add(c1); }   /* p144: nose pocket follows the lenses */ if (memo.dvPk && !GI.face && P.eye !== 'frog') for (const o of mask.children) if (o.isMesh && o.geometry.type === 'BoxGeometry') { o.position.z = memo.dvPk[0]; o.scale.z = memo.dvPk[1]; }   /* p166 */
            const straps = mask.children.filter((o) => o.isMesh && o.geometry.type === 'TorusGeometry' && o.geometry.parameters.radius >= 0.5), b0 = mask.worldToLocal(new THREE.Vector3(0, 0, 0)), b1 = mask.worldToLocal(mv.clone()).sub(b0); b1.x = 0; b1.z = 0; for (const o of straps) o.position.add(b1); root.updateMatrixWorld(true);
            let need = 1; for (const o of straps) { if (o.userData.isOutline) continue; const pa = o.geometry.attributes.position; for (let i = 0; i < pa.count; i += 2) { fq.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld).applyMatrix4(invSk); const rr = Math.hypot(fq.x, fq.z), hr = Math.sqrt(Math.max(0, 0.34 * 0.34 - fq.y * fq.y)); if (rr > 0.05 && fq.z < 0.15) need = Math.max(need, (hr + 0.006) / rr); } }
            need = Math.min(1.3, need); if (need > 1.001) for (const o of straps) o.scale.multiplyScalar(need); root.updateMatrixWorld(true); } }   // the snorkel and the strap follow the mask
        const eb = [[9, 9, 9, -9, -9, -9], [9, 9, 9, -9, -9, -9]];   // per side: bounding box of the eye in skull space
        for (const em of eyeMeshes) { const pa = em.geometry.attributes.position; for (let i = 0; i < pa.count; i++) { fq.fromBufferAttribute(pa, i).applyMatrix4(em.matrixWorld).applyMatrix4(invSk); const e = eb[fq.x < 0 ? 0 : 1]; e[0] = Math.min(e[0], fq.x); e[1] = Math.min(e[1], fq.y); e[2] = Math.min(e[2], fq.z); e[3] = Math.max(e[3], fq.x); e[4] = Math.max(e[4], fq.y); e[5] = Math.max(e[5], fq.z); } }
        const tubes = snork.filter((o) => o.geometry.type === 'TubeGeometry' && !o.userData.isOutline), zs = skull.getWorldScale(new THREE.Vector3()).z / (fitG.getWorldScale(new THREE.Vector3()).z || 1);
        const inEye = (dz) => { for (const o of tubes) { const pa = o.geometry.attributes.position; for (let i = 0; i < pa.count; i++) { fq.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld).applyMatrix4(invSk); fq.z += dz; const e = eb[fq.x < 0 ? 0 : 1]; if (e[3] < e[0]) continue;
            if (((fq.x - (e[0] + e[3]) / 2) / ((e[3] - e[0]) * 0.525)) ** 2 + ((fq.y - (e[1] + e[4]) / 2) / ((e[4] - e[1]) * 0.525)) ** 2 + ((fq.z - (e[2] + e[5]) / 2) / ((e[5] - e[2]) * 0.525)) ** 2 < 1) return true; } } return false; };
        let dz = 0; while (dz < 0.08 && inEye(dz)) dz += 0.01;
        if (dz > 0) for (const o of snork) o.position.z += dz * zs;
        if (hand === 'L' && P.eye === 'frog' && !GI.face) { for (const o of snork) { o.position.x *= -1; o.scale.x *= -1; } root.updateMatrixWorld(true); }   /* p157: the frog's snorkel on the side away from the racket hand */
        if (!GI.face && P.eye !== 'frog' && tubes.length) {   // round 6 (patches 82, 86): level strap, snorkel outside the head, both clear of ears and eyes
          root.updateMatrixWorld(true);
          const sW = skull.getWorldScale(new THREE.Vector3()), toH = new THREE.Matrix4().makeScale(sW.x, sW.y, sW.z).multiply(invSk), fs = fitG.getWorldScale(new THREE.Vector3()).x || 1;
          const old = mask.children.filter((o) => o.isMesh && o.geometry.type === 'TorusGeometry' && o.geometry.parameters.radius >= 0.5), dkM = (old.find((o) => !o.userData.isOutline) || {}).material;
          if (hand === 'L') { for (const o of snork) if (o.geometry.type === 'SphereGeometry') o.position.x *= -1; if (!memo.dvFit) for (const q of tubes[0].geometry.parameters.path.points) q.x *= -1; root.updateMatrixWorld(true); }   /* p150: snorkel on the side away from the racket hand */
          const tb = tubes[0], hullT = snork.find((o) => o.geometry.type === 'TubeGeometry' && o.userData.isOutline);
          let dv = memo.dvFit;
          if (!dv) {
            const HA = 0.34 * sW.x, HB = 0.34 * sW.y, HC = 0.34 * sW.z, HtoFit = new THREE.Matrix4().copy(fitG.matrixWorld).invert().multiply(new THREE.Matrix4().copy(toH).invert());   // head frame: metric, centre of the skull at 0
            const rho = (th, y) => Math.sqrt(Math.max(0.02, 1 - (y / HB) ** 2)) / Math.sqrt((Math.sin(th) / HA) ** 2 + (Math.cos(th) / HC) ** 2);
            const lp = lgs.filter(([lg]) => { for (let p = lg; p; p = p.parent) if (p === headGear) return true; return false; }).map(([lg]) => (lg.userData.dvP0 ? lg.userData.dvP0.clone() : lg.getWorldPosition(new THREE.Vector3())).applyMatrix4(toH));
            let ys = 0, th1 = 0; for (const q of lp) { ys += q.y / lp.length; th1 += Math.atan2(Math.abs(q.x), q.z) / lp.length; } th1 = (lp.length ? th1 : 0.5) + 0.3; ys = THREE.MathUtils.clamp(ys, -0.8 * HB, 0.8 * HB);
            // everything that sticks out of the skull (ears, horns, mane, wool, cheeks, muzzle, eyes) as points in the head frame
            const obs = [], isEye = new Set(eyeMeshes);
            (function walk(o) { if (o === headGear || o === faceG || o === skull || !o.visible) return; if (o.isMesh && !o.userData.isOutline && o.geometry.attributes.position) { const pa = o.geometry.attributes.position, st = Math.max(1, Math.ceil(pa.count / 120)), mm = new THREE.Matrix4().multiplyMatrices(toH, o.matrixWorld), ey = isEye.has(o); for (let i = 0; i < pa.count; i += st) { const q = new THREE.Vector3().fromBufferAttribute(pa, i).applyMatrix4(mm); q.eye = ey; q.az = Math.atan2(q.x, q.z); q.rr = Math.hypot(q.x, q.z); obs.push(q); } } for (const ch of o.children) walk(ch); })(head);
            const wrapR = (az, y, win) => { const r0 = rho(az, y); let r = r0; for (const q of obs) { if (q.eye || Math.abs(q.y - y) > win) continue; let da = Math.abs(q.az - az); if (da > Math.PI) da = 2 * Math.PI - da; if (da < 0.13 && q.rr > r) r = q.rr; } return Math.min(r, r0 + 0.10); };   /* p155 */
            // strap
            const sr = 0.06 * fs, yAt = (az, dl) => THREE.MathUtils.clamp(ys + dl * (1 - Math.cos(az)) / 2, -0.85 * HB, 0.85 * HB);
            const sCost = (dl) => { let n = 0; for (const q of obs) { if (q.eye) continue; const az = q.az < 0 ? q.az + 2 * Math.PI : q.az; if (az < th1 || az > 2 * Math.PI - th1) continue; const y = yAt(az, dl); if (Math.abs(q.y - y) < sr + 0.004 && q.rr > rho(az, y) + 0.10) n++; } return n; };
            let bd = [1e9, 0]; for (const dl of [0, 0.04, -0.04, 0.08, -0.08, 0.12, -0.12, -0.16, 0.16, -0.2, 0.2, -0.26, 0.26]) { const v = sCost(dl) + Math.abs(dl) * 20; if (v < bd[0]) bd = [v, dl]; }
            const rs = [], sy = []; for (let k = 0; k <= 44; k++) { const az = th1 + (2 * Math.PI - 2 * th1) * k / 44, y = yAt(az, bd[1]); sy.push(y); rs.push(wrapR(az > Math.PI ? az - 2 * Math.PI : az, y, sr + 0.02)); }
            for (let pass = 0; pass < 2; pass++) { const r1 = rs.slice(); for (let k = 1; k < 44; k++) rs[k] = Math.max(r1[k], 0.25 * r1[k - 1] + 0.5 * r1[k] + 0.25 * r1[k + 1]); }
            const sp = []; for (let k = 0; k <= 44; k++) { const az = th1 + (2 * Math.PI - 2 * th1) * k / 44, r = rs[k] + 0.02 * fs + 0.006;   /* p144: the flat strap lies on the surface */ sp.push(new THREE.Vector3(Math.sin(az) * r, sy[k], Math.cos(az) * r).applyMatrix4(HtoFit)); }
            // snorkel
            const path0 = tb.geometry.parameters.path, M = path0.getPoint(0).applyMatrix4(tb.matrixWorld).applyMatrix4(toH), sd = Math.sign(path0.getPoint(1).applyMatrix4(tb.matrixWorld).applyMatrix4(toH).x) || 1, wr = 0.075 * fs, eps = wr + 0.006;
            let ebot = 9; for (const q of obs) if (q.eye && q.x * sd > 0) ebot = Math.min(ebot, q.y);
            const side0 = obs.filter((q) => q.x * sd > -0.04), sst = Math.max(1, Math.ceil(side0.length / 500)), side = side0.filter((q, i) => q.eye || i % sst === 0);
            const wrapC = new Map(), wrapM = (az, y) => { const k = az + '|' + y; let r = wrapC.get(k); if (r === undefined) { r = wrapR(az, y, wr + 0.006); wrapC.set(k, r); } return r; };   /* p174 */
            const build = ([th, off, lean, top, dy]) => { const M2 = M.clone(); M2.y += dy; const yl = Math.max(-0.8 * HB, Math.min(M2.y, ebot - wr - 0.012)), ye = Math.max(ys, yl + 0.05), yTop = HB * top, Rv = rho(th, Math.min(Math.max(ye, 0), yTop)) + eps + off;
              const Pt = (t, y, rr) => new THREE.Vector3(sd * Math.sin(t) * rr, y, Math.cos(t) * rr), S = (t, y) => Pt(t, y, wrapM(sd * t, y) + eps), y3 = yl + 0.6 * (ye - yl);
              const pts = [M2, S(0.3, (M2.y + yl) / 2), S(0.62, yl), S(0.55 * th + 0.3, yl + 0.12 * (ye - yl)), Pt(th, y3, Math.max(Rv, wrapM(sd * th, y3) + eps)), Pt(th, ye, Rv), Pt(th, (ye + yTop) / 2, Rv), Pt(th, yTop, Rv)];
              pts[6].z -= lean * (pts[6].y - ye); pts[7].z -= lean * (pts[7].y - ye); return new THREE.CatmullRomCurve3(pts, false, 'centripetal'); };
            const tcH = new THREE.Vector3(0, tc, 0).applyMatrix4(up.matrixWorld).applyMatrix4(toH), us = up.getWorldScale(new THREE.Vector3()).x, lim2 = (wr + 0.006) ** 2;
            const gc = Math.sqrt(lim2) * 1.0001, grid = new Map(); for (const o of side) { const k = (Math.floor(o.x / gc) + 512) * 1048576 + (Math.floor(o.y / gc) + 512) * 1024 + Math.floor(o.z / gc) + 512; let cl = grid.get(k); if (!cl) grid.set(k, cl = []); cl.push(o); }   /* p174: head samples in cells */
            const cost = (c5) => { const cv = build(c5), M2y = M.y + c5[4]; let n = 0; for (let k = 2; k <= 36; k++) { const q = cv.getPoint(k / 36); if (((q.x - tcH.x) / (0.27 * tx * us + wr)) ** 2 + ((q.y - tcH.y) / (0.27 * ty * us + wr)) ** 2 + ((q.z - tcH.z) / (0.27 * tz * us + wr)) ** 2 < 1) n += 4;
                const nearM = Math.hypot(q.x - M.x, q.y - M2y, q.z - M.z) < 0.06, gx = Math.floor(q.x / gc), gy = Math.floor(q.y / gc), gz = Math.floor(q.z / gc); for (let ix = gx - 1; ix <= gx + 1; ix++) for (let iy = gy - 1; iy <= gy + 1; iy++) for (let iz = gz - 1; iz <= gz + 1; iz++) { const cl = grid.get((ix + 512) * 1048576 + (iy + 512) * 1024 + iz + 512); if (cl) for (const o of cl) if ((o.eye || !nearM) && q.distanceToSquared(o) < lim2) n += o.eye ? 6 : 1; } } return n; };
            let best = null;
            search: for (const dy of [0, 0.04]) for (const top of [1.25, 0.95]) for (const lean of [0, 0.3]) for (const off of [0, 0.02, 0.045, 0.08]) for (const th of [1.57, 1.85, 1.3, 2.1]) { const c5 = [th, off, lean, top, dy], n = cost(c5), v = n + off * 20 + Math.abs(th - 1.57) * 2 + lean * 2 + (1.25 - top) * 3 + dy * 30; if (!best || v < best[0]) best = [v, c5]; if (!n) break search; }
            const cvH = build(best[1]), cp = cvH.getPoints(40).map((q) => q.applyMatrix4(HtoFit));
            const flat = (arr) => { const o = []; for (const q of arr) o.push(q.x, q.y, q.z); return o; };
            dv = memo.dvFit = { strap: flat(sp), snork: flat(cp), dy: best[1][4] / (fitG.getWorldScale(new THREE.Vector3()).y || 1) };
          }
          const unflat = (arr) => { const o = []; for (let i = 0; i < arr.length; i += 3) o.push(new THREE.Vector3(arr[i], arr[i + 1], arr[i + 2])); return o; };
          if (dkM) { for (const o of old) { mask.remove(o); o.geometry.dispose(); }
            const ribbon = (cv, n, w, t) => { const pos = [], idx = [], Pp = new THREE.Vector3(), Tt = new THREE.Vector3(), Nn = new THREE.Vector3(), Bb = new THREE.Vector3();   /* p144: flat strap */
              for (let i = 0; i <= n; i++) { cv.getPoint(i / n, Pp); cv.getTangent(i / n, Tt); Nn.set(Pp.x, 0, Pp.z).normalize(); Bb.crossVectors(Tt, Nn).normalize(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pos.push(Pp.x + (Nn.x * a * t + Bb.x * b * w) / 2, Pp.y + (Nn.y * a * t + Bb.y * b * w) / 2, Pp.z + (Nn.z * a * t + Bb.z * b * w) / 2); }
              for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + (k + 1) % 4; idx.push(a, b, b + 4, a, b + 4, a + 4); }
              const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ge.setIndex(idx); ge.computeVertexNormals(); return ge; };
            const sc = new THREE.CatmullRomCurve3(unflat(dv.strap)), hl = new THREE.Mesh(ribbon(sc, 66, 0.165, 0.085), OUTLINE); hl.userData.isOutline = true; hl.userData.noOutline = true; fitG.add(hl);
            const sm = new THREE.Mesh(ribbon(sc, 66, 0.12, 0.04), dkM); sm.userData.noOutline = true; fitG.add(sm); }
          const cvF = new THREE.CatmullRomCurve3(unflat(dv.snork));
          tb.geometry.dispose(); tb.geometry = new THREE.TubeGeometry(cvF, 44, 0.075, 8); tb.position.set(0, 0, 0); if (hullT) { hullT.geometry.dispose(); hullT.geometry = new THREE.TubeGeometry(cvF, 44, 0.1, 8); hullT.position.set(0, 0, 0); }
          for (const o of snork) { if (o.geometry.type === 'SphereGeometry') o.position.y += dv.dy; else if (o.geometry.type === 'CylinderGeometry') { o.position.copy(cvF.getPoint(0.9)); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), cvF.getTangent(0.9).normalize()); } }
          root.updateMatrixWorld(true);
        }
      }
    }
    // The puff tails sit high on these three rigs. Keep the float's lower arc above them
    // after the general tail solver has finished its payload search.
    if (GI.back === 'bc_back' && ['bear','panda','sheep'].includes(c.id)) backG.position.y += .05;
    // Final seat correction for compact and winged back rigs.
     const seatZ = GI.back === 'as_back'
       ? ({ bunny: .014, fox: .088, duck: .040 }[c.id] || 0)
       : 0;   /* p123 */
    if (seatZ) for (const part of backG.children) {
      if (part.userData.fitStrap || part.userData.fitLoop !== undefined) continue;
      part.position.z += seatZ;
    }
     if (GI.back === 'as_back' && c.id === 'bunny') {
       for (const part of backG.children) {
         if (part.userData.fitStrap || part.userData.fitLoop !== undefined) continue;
         part.position.y += .05;
       }
     }
    FIT_MEMO.set(memoKey, memo);
  }
  { // pose round (pz02): the peach-branch sash lies round the chest - it does not go aside with the branch; a branch that the tail / wing fit
    // moved away is laid on the sash again (nearest point on the back) and leant outwards there, clear of the head
    const sash = backG.children.find((o) => o.userData.fitSash), stem = backG.children.find((o) => o.userData.fitStem);
    if (sash) { sash.position.set(0, 0, 0); sash.quaternion.identity(); sash.scale.set(1, 1, 1); const sv = TT_SASH[c.id]; if (sv) { sash.geometry.dispose(); sash.geometry = sash.userData.fitSashMake(sv[0], sv[1], sv[2] || 0); } }
    if (sash && stem) {
      const pa = sash.geometry.attributes.position, cen = [], ax = [], v = new THREE.Vector3(); stem.updateMatrix();
      for (let j = 0; j * 2 + 1 < pa.count; j++) { const p = new THREE.Vector3().fromBufferAttribute(pa, j * 2).add(v.fromBufferAttribute(pa, j * 2 + 1)).multiplyScalar(0.5); if (p.z < 0) { p.j = j; cen.push(p); } }
      for (const m of stem.children.filter((o) => o.isMesh && o.geometry.type === 'CylinderGeometry').slice(0, 2)) { m.updateMatrix(); const hh = m.geometry.parameters.height / 2; for (const s of [-1, -0.5, 0, 0.5, 1]) ax.push(new THREE.Vector3(0, s * hh, 0).applyMatrix4(m.matrix).applyMatrix4(stem.matrix)); }
      let best = Infinity, at = null, to = null; for (const p of cen) for (const q of ax) { const d = p.distanceToSquared(q); if (d < best) { best = d; at = q; to = p; } }
      const tb = TT_BRANCH[c.id] || [0.6, 1, 0, 0];   // [lean out, size, steps along the sash towards the spine, lean back]
      if (to && best > 0.03 * 0.03 && tb[0] !== null) { const Z = new THREE.Vector3(0, 0, 1), X = new THREE.Vector3(1, 0, 0), lean = -(Math.sign(at.x) || h) * tb[0];   // out = away from the side it stands on
        if (tb[2]) { const j2 = to.j + (to.j > 20 ? 1 : -1) * tb[2], p2 = cen.find((p) => p.j === j2); if (p2) to = p2; }
        stem.position.add(v.copy(to).sub(at)).sub(to).multiplyScalar(tb[1]).applyAxisAngle(Z, lean).applyAxisAngle(X, -tb[3]).add(to); stem.scale.multiplyScalar(tb[1]); stem.rotateOnWorldAxis(Z, lean); stem.rotateOnWorldAxis(X, -tb[3]);
        if (tb[4]) stem.position.add(v.set(to.x, 0, to.z).normalize().multiplyScalar(tb[4])); }
    }
  }
  for (const gg of [headGear, faceG, neckG, backG]) mergeStaticGroup(gg);
  root.traverse((m) => { if (m.isMesh && !m.userData.isOutline && !(m.material && m.material.transparent)) m.castShadow = true; });
  scene.add(root);
  for (const foot of feet) {
    const points = [], v = new THREE.Vector3();
    foot.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(foot.matrixWorld).invert();
    foot.traverseVisible(o => {
      if (!o.isMesh || o.userData.isOutline) return;
      const positions = o.geometry.attributes.position, matrix = new THREE.Matrix4().multiplyMatrices(inv,o.matrixWorld);
      for (let i = 0; i < positions.count; i++) {
        v.fromBufferAttribute(positions,i).applyMatrix4(matrix); points.push(v.x,v.y,v.z);
      }
    });
    foot.userData.solePoints = new Float32Array(points);
  }
  const mdl = { skull, root, body, head, arm, armEl: A.el, wrist, free, freeEl: F.el, freeWr: F.wr, freePaw: F.paw, feet, h, hips: hipsPv.p,
    rig: { hips: hipsPv.p, chest: chestPv.p, hipY, ankleY, legs },
    netRoom: Math.max(1, P.size * P.head * P.sq[0] / 1.274) * (c.ear === 'koala' ? 1.2 : 1),   // big-headed characters need more room in front of them at the net
    gear: { headGear, wristGear, shoes: feet, neck: neckG, back: backG, face: faceG, torso, shorts } };   // detachable groups for the later gear system
  // Both actual paws and their wristbands are children of the elbows.
  mdl.netOffset = 0;
  const netParts = (groups) => {
    const meshes = [];
    for (const group of groups) group.traverseVisible(mesh => {
      if (!mesh.isMesh) return;
      meshes.push(mesh);
      const geometry = mesh.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      while (netVertices.length < geometry.attributes.position.count) netVertices.push(new THREE.Vector3());
    });
    return meshes;
  };
  mdl.netRacket = netParts([mdl.armEl]);
  mdl.netOther = netParts([mdl.freeEl, headGear]);
  // dive clearance, measured once from this model's own meshes: how far the lying body has to be lifted for the torso
  // to rest on the floor, and how far the head tips back so the face / snout does not go through it
  {
    const V = new THREE.Vector3(), sets = { torso: [], head: [], legs: [] };
    body.traverseVisible((o) => {   /* divefix df01: what is drawn, outline hulls included - the same meshes the run-time floor guard (supportMatchPose) looks at */
      if (!o.isMesh || !o.geometry.attributes.position) return;
      let part = 'torso';
      for (let q = o; q && q !== body; q = q.parent) {
        if (q === head) { part = 'head'; break; }
        if (legs.some((l) => l.thigh === q)) { part = 'legs'; break; }   /* divefix df01: the legs are measured in their own lying pose */
        if (q === arm || q === free) { part = null; break; }
      }
      if (part) sets[part].push(o);
    });
    const lowB = new Map(), low = (list) => {
      root.updateMatrixWorld(true); let lo = Infinity;
      for (const o of list) { const p = o.geometry.attributes.position;
        if (p.isInterleavedBufferAttribute || p.normalized || p.itemSize !== 3) { for (let i = 0; i < p.count; i++) { V.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); if (V.y < lo) lo = V.y; } continue; }
        const A = p.array, n = p.count, e = o.matrixWorld.elements;
        if (e[3] === 0 && e[7] === 0 && e[11] === 0 && e[15] === 1 && n > 8) { let b = lowB.get(o); if (b === undefined) lowB.set(o, b = 0); else   // (the ball is worked out at the second visit: most builds measure the head once)
          if (!b || b.A !== A || b.n !== n) { let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity; for (let i = 0; i < n; i++) { const x = A[i * 3], y = A[i * 3 + 1], z = A[i * 3 + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
            const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2; let r2 = 0; for (let i = 0; i < n; i++) { const dx = A[i * 3] - cx, dy = A[i * 3 + 1] - cy, dz = A[i * 3 + 2] - cz, d2 = dx * dx + dy * dy + dz * dz; if (d2 > r2) r2 = d2; }
            b = { A, n, cx, cy, cz, r: Math.sqrt(r2) }; lowB.set(o, b); }
          if (b && e[1] * b.cx + e[5] * b.cy + e[9] * b.cz + e[13] - b.r * Math.sqrt(e[1] * e[1] + e[5] * e[5] + e[9] * e[9]) * 1.0001 - 1e-7 > lo) continue; }   // every vertex of this mesh is higher than the lowest point so far
        lo = fitLowY(A, n, e, lo); }
      return lo;
    };
    const keep = [body.rotation.x, body.position.y, head.rotation.x];
    /* divefix df01: rest on the real court top (the lines, courtLineY), signed - a body that hung above it is lowered too */
    const REST = courtLineY + 0.002;
    body.rotation.x = 1.25; body.position.y = 0.13;
    let lift = REST - low(sets.torso); body.position.y += lift;
    let bestX = 0, bestLo = -Infinity;
    // (a lying head may still glance 0.2 rad to either side: the tilt that clears the court has to clear it there too)
    const keepY = head.rotation.y, headLow = () => { let lo = low(sets.head); if (lo >= REST) for (const gy of [-0.2, 0.2]) { head.rotation.y = gy; lo = Math.min(lo, low(sets.head)); } head.rotation.y = 0; return lo; };
    head.rotation.y = 0;
    for (let hx = 0; hx >= -1.2001; hx -= 0.075) { head.rotation.x = hx; const lo = headLow(); if (lo > bestLo) { bestLo = lo; bestX = hx; } if (lo >= REST) break; }
    head.rotation.x = bestX; head.rotation.y = keepY;
    if (bestLo < REST) { lift += REST - bestLo; body.position.y += REST - bestLo; }
    // lying legs: straight back from the hips (phi = hip angle toward the floor), feet turned out and lying on their inner edge
    // (toes pointing out and a little back - a foot that keeps the body's pitch points its toes straight into the court);
    // phi is solved so the feet just touch
    const legLow = (phi) => { for (const leg of legs) { const L = (leg.L1 + leg.L2) * 0.985; SPAnim.legIK(mdl, leg, V.set(leg.hx * 1.15, leg.thigh.position.y - L * Math.cos(phi), L * Math.sin(phi)), 0.35, leg.side * 1.25); } return low(sets.legs); };
    let pLo = -0.5, pHi = 0.6, phi = pHi;
    if (legLow(pHi) < REST) {
      if (legLow(pLo) < REST) { phi = pLo; const d = REST - legLow(pLo); lift += d; body.position.y += d; }
      else { for (let i = 0; i < 8; i++) { const mid = (pLo + pHi) / 2; if (legLow(mid) >= REST) pLo = mid; else pHi = mid; } phi = pLo; }
    }
    mdl.diveLift = lift; mdl.diveHeadX = bestX; mdl.diveLeg = [phi, 0.35, 1.25];
    body.rotation.x = keep[0]; body.position.y = keep[1]; head.rotation.x = keep[2]; root.updateMatrixWorld(true);
  }
  for (const leg of legs) SPAnim.legIK(mdl, leg, new THREE.Vector3(leg.hx, ankleY, 0.03), 0, 0);   // stand: feet flat on the floor
  setArm(mdl, 'arm', POSE.ready, 0, 0); setArm(mdl, 'free', FREE.rest, 0, 0);
  // secondary motion: tail and soft ears lag behind the body like springs (call once per frame after posing)
  const sp = { x: 0, vx: 0, z: 0, vz: 0, e: 0, ve: 0, prev: null, pyaw: null };
  const wpos = new THREE.Vector3(), wq = new THREE.Quaternion(), hq = new THREE.Quaternion(), eul = new THREE.Euler();
  mdl.update = (dt, t) => {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.05);
    hipsPv.p.getWorldPosition(wpos); hipsPv.p.getWorldQuaternion(wq);
    eul.setFromQuaternion(wq, 'YXZ');
    let vF = 0, vS = 0, vY = 0, yawV = 0;
    if (sp.prev) {
      const dx = (wpos.x - sp.prev.x) / dt, dy = (wpos.y - sp.prev.y) / dt, dz = (wpos.z - sp.prev.z) / dt;
      const sy = Math.sin(eul.y), cy = Math.cos(eul.y);
      vF = dx * sy + dz * cy; vS = dx * cy - dz * sy; vY = dy;
      let dyaw = eul.y - sp.pyaw; while (dyaw > Math.PI) dyaw -= 2 * Math.PI; while (dyaw < -Math.PI) dyaw += 2 * Math.PI;
      yawV = dyaw / dt;
    }
    sp.prev = sp.prev || new THREE.Vector3(); sp.prev.copy(wpos); sp.pyaw = eul.y;
    // targets: moving forward lifts the tail back, sideways / turning swings it, falling flicks it up; plus a lazy idle wag
    const tx = clamp(vF * 0.09 - vY * 0.05, -0.6, 0.6) + Math.sin(t * 1.7) * 0.05;
    const tz = clamp(-vS * 0.12 - yawV * 0.06, -0.8, 0.8) + Math.sin(t * 2.3 + 1) * 0.12;
    const te = clamp(-vY * 0.08 + vF * 0.03, -0.5, 0.5);
    const K = 70, C = 9;   // spring stiffness / damping
    sp.vx += ((tx - sp.x) * K - sp.vx * C) * dt; sp.x += sp.vx * dt;
    sp.vz += ((tz - sp.z) * K - sp.vz * C) * dt; sp.z += sp.vz * dt;
    sp.ve += ((te - sp.e) * 110 - sp.ve * 10) * dt; sp.e += sp.ve * dt;
    for (const j of tailJoints) { j.g.rotation.x = j.rx + sp.x * j.k; j.g.rotation.z = sp.z * j.k * 0.8; }
    for (const e of earJoints) { e.g.rotation.x = e.rx + sp.e * e.soft * 0.6; e.g.rotation.z = e.rz - e.s * sp.z * e.soft * 0.15 + e.s * Math.abs(sp.e) * e.soft * 0.1; }
  };
  mdl.fitBubble = fitBubbleK;
  if (displayPose) {
    const spread = P.pouches ? .55 : .46;
    setArm(mdl, 'arm', lowerShoulders ? { s: [-.40, spread], e: [-.75, .15], w: -.73 } : POSE.serve, 0, 0);
    if (lowerShoulders) setArm(mdl, 'free', { s: [-.18, spread], e: [-.53, 0], w: 0 }, 0, 0);
  }
  return mdl;
}

function heldCork(mdl, target) {
  // Pin the near lip of the skirt to the fingers. The cork hangs outboard below it.
  mdl.freeWr.getWorldPosition(target);
  const side = new THREE.Vector3(-mdl.h*.35, 0, .937).applyQuaternion(mdl.root.quaternion);
  return target.addScaledVector(side,.222).addScaledVector(upV,-.17);
}
function buildShuttle() {
  const g = new THREE.Group();
  const cork = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(0xfff4e0)); g.add(cork);
  const cb = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.02, 12), toon(0xff7a59)); cb.position.y = -0.01; g.add(cb);
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.085, 0.12, 14, 1, true), lambert(0xffffff, { side: THREE.DoubleSide, transparent: true, opacity: 0.92 }));
  skirt.position.y = -0.08; g.add(skirt);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.004, 4, 16), basic(0x6b8cff)); ring.rotation.x = Math.PI / 2; ring.position.y = -0.06; g.add(ring);
  addOutlines(g, 0.008); g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  // Draw a small two-tone dot where foreground geometry hides the flying shuttle.
  const cue = new THREE.Mesh(new THREE.CircleGeometry(0.09, 20), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthFunc: THREE.GreaterDepth,
    vertexShader: `varying vec2 disk;
      void main() {
        disk = uv * 2.0 - 1.0;
        vec4 center = modelViewMatrix * vec4(0., 0., 0., 1.);
        vec4 projected = projectionMatrix * vec4(center.xy + position.xy, center.zw);
        // Test just ahead of the full shuttle so its feathers cannot trigger the cue.
        vec4 front = projectionMatrix * vec4(center.xy, center.z + 0.32, 1.);
        projected.z = (front.z / front.w) * projected.w;
        gl_Position = projected;
      }`,
    fragmentShader: `varying vec2 disk;
      void main() {
        vec3 color = mix(vec3(1., .95, .76), vec3(.19, .14, .12), smoothstep(.64, .78, length(disk)));
        gl_FragColor = vec4(color, .9);
      }`
  }));
  cue.renderOrder = 8; cue.visible = false; g.add(cue); g.userData.occlusionCue = cue;
  g.scale.setScalar(1.8); scene.add(g); return g;
}

const spriteCache = new Map();
function emojiSprite(e) {
  if (!spriteCache.has(e)) {
    const tex = canvasTex(128, 128, (g) => {
      g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 58, 50, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(52, 100); g.lineTo(64, 124); g.lineTo(76, 100); g.fill();
      g.font = '64px "Segoe UI Emoji","Apple Color Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e, 64, 62);
    });
    keepTex.add(tex); spriteCache.set(e, tex);
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: spriteCache.get(e), depthTest: false }));
  s.scale.set(0.8, 0.8, 1); s.renderOrder = 10; return s;
}
function nameSprite(text, color) {
  const tex = canvasTex(256, 64, (g, w) => {
    g.font = '800 30px Nunito, Segoe UI, sans-serif'; const tw = Math.min(w - 8, g.measureText(text).width + 28);
    g.fillStyle = color; g.beginPath();
    if (g.roundRect) g.roundRect((w - tw) / 2, 8, tw, 46, 23); else g.rect((w - tw) / 2, 8, tw, 46);
    g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, 32, w - 30);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(1.05, 0.27, 1); s.renderOrder = 9; return s;
}

// trail, markers, rings
const TRAIL_N = 18;
const trailGeo = new THREE.BufferGeometry();
trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 3), 3));
const trail = new THREE.Points(trailGeo, new THREE.PointsMaterial({ color: 0xfff3b0, size: 0.11, transparent: true, opacity: 0.85, depthWrite: false }));
trail.frustumCulled = false; trail.visible = false; scene.add(trail);
const trailPts = [];
const dropGeo = new THREE.BufferGeometry();
dropGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
const dropLine = new THREE.LineSegments(dropGeo, new THREE.LineDashedMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, dashSize: 0.12, gapSize: 0.1 }));
dropLine.frustumCulled = false; dropLine.visible = false; scene.add(dropLine);
// service courts lit up before each serve (server's box + the receiver's diagonal box)
const serveBoxes = [0xff7a59, 0x6b8cff].map((c) => {
  const b = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), basic(c, { transparent: true, opacity: 0.22, depthWrite: false }));
  b.rotation.x = -Math.PI / 2; b.position.y = 0.03; b.visible = false; scene.add(b); return b;
});
function updateServeBoxes(m, t) {
  const show = m.state === 'serve' && m.athletes[m.serverIdx];
  for (const b of serveBoxes) b.visible = !!(settings.showServeBox && show);   // optional (off by default)
  if (!show) return;
  const T = m.athletes[m.serverIdx].team, right = m.score[T] % 2 === 0;
  const W = m.doubles ? S.DBL_W : S.HALF_W, back = m.doubles ? S.HALF_L - S.LONG_SERVE : S.HALF_L;
  [T, 1 - T].forEach((team, k) => {
    const b = serveBoxes[k], sx = S.sgn(team) * (right ? 1 : -1), sz = S.sgn(team);
    b.scale.set(W, back - S.SHORT_LINE, 1);
    b.position.x = sx * W / 2; b.position.z = sz * (S.SHORT_LINE + back) / 2;
    b.material.color.setHex(team === session.myTeam ? 0xff7a59 : 0x6b8cff);
    b.material.opacity = 0.3 + Math.sin(t * 4) * 0.08;
  });
}
const marker = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.33, 32), basic(0xffffff, { transparent: true, opacity: 0.95, depthWrite: false }));
marker.rotation.x = -Math.PI / 2; marker.position.y = 0.045; marker.visible = false; scene.add(marker);
// an X inside the ring when the shuttle is going out (so in/out never depends on telling two colours apart)
const markerX = new THREE.Group();
for (const r of [Math.PI / 4, -Math.PI / 4]) { const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.08), basic(0xff3b3b, { transparent: true, opacity: 0.95, depthWrite: false })); bar.rotation.z = r; markerX.add(bar); }
const markerDot = new THREE.Mesh(new THREE.CircleGeometry(0.1, 20), basic(0xffffff, { transparent: true, opacity: 0.95, depthWrite: false }));
const markerEdge = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.38, 32), basic(0x14122e, { transparent: true, opacity: 0.85, depthWrite: false }));
markerEdge.position.z = -0.002; markerEdge.renderOrder = 19;
const markerDotEdge = new THREE.Mesh(new THREE.CircleGeometry(0.14, 20), basic(0x14122e, { transparent: true, opacity: 0.85, depthWrite: false }));
markerDotEdge.position.z = -0.001;
marker.add(markerEdge); marker.add(markerX); marker.add(markerDotEdge); marker.add(markerDot);
// Draw the call over its border, with both layers occluded by the player.
for (const mm of [marker, markerDot, ...markerX.children]) mm.renderOrder = 21;
for (const mm of [markerEdge, markerDotEdge]) mm.renderOrder = 20;
const reachRing = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.06, 40), basic(0xffffff, { transparent: true, opacity: 0.25, depthWrite: false }));
reachRing.rotation.x = -Math.PI / 2; reachRing.position.y = 0.04; reachRing.visible = false; scene.add(reachRing);
// aim preview: where the charged shot will land
const aimMark = new THREE.Group(); aimMark.visible = false; scene.add(aimMark);
const aimRing = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.55, 36), basic(0xff7a59, { transparent: true, opacity: 0.9, depthWrite: false }));
const aimDot = new THREE.Mesh(new THREE.CircleGeometry(0.16, 24), basic(0xffffff, { transparent: true, opacity: 0.95, depthWrite: false }));
const aimBand = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.7), basic(0xff7a59, { transparent: true, opacity: 0.25, depthWrite: false }));
for (const o of [aimRing, aimDot, aimBand]) { o.rotation.x = -Math.PI / 2; o.renderOrder = 3; aimMark.add(o); }
aimMark.position.y = 0.05;
const timingRing = new THREE.Mesh(new THREE.RingGeometry(0.94, 1.0, 48), basic(0xffd23f, { transparent: true, opacity: 0.9, depthWrite: false }));
timingRing.rotation.x = -Math.PI / 2; timingRing.position.y = 0.042; timingRing.visible = false; scene.add(timingRing);
let shuttleMesh = null, shuttleShadow = null;

// ================================================================ session
let session = null;
let excite = 0;
let paused = false;

function makeView(start) {
  const doubles = start.mode === '2v2';
  return {
    opts: { mode: start.mode, points: start.points, games: start.games || 1, venue: start.venue }, doubles, games: [0, 0], gameNo: 1, halfW: doubles ? S.DBL_W : S.HALF_W,
    athletes: start.slots.map((s, i) => ({
      i, team: doubles ? (i < 2 ? 0 : 1) : (i < 1 ? 0 : 1), name: s.name, char: s.char, hand: s.hand, ctrl: s.ctrl, st: S.charStats(s.char, s.gear), gear: s.gear || [],
      assist: s.ctrl === 'human' ? 1 : 0,                                            // the server plays every human with the same hit help
      diff: s.ctrl === 'bot' && Number.isInteger(s.diff) ? s.diff : undefined,       // server bots: difficulty (newer servers send it)
      x: 0, z: 0, jumpY: 0, vx: 0, vz: 0, swingT: -1, swingHigh: true, diveT: -1, recoverT: 0, diveDx: 0, diveDz: 0, mood: 0, emote: 0, splitT: 0,
      stats: {},
    })),
    shuttle: { p: { x: 0, y: 1, z: 0 }, v: { x: 0, y: 0, z: 0 }, live: false, held: true, netted: false, landed: false, last: -1, lastTeam: -1, pred: null },
    score: [0, 0], state: 'serve', stateT: 0, serverIdx: 0, wind: { x: 0, z: 0 }, events: [], rally: 0,
  };
}

function beginSession(kind, m, me, extra) {
  endSession();
  if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur();   // leave any menu/chat box
  hideScreens();
  session = Object.assign({ kind, m, me, myTeam: me >= 0 ? m.athletes[me].team : 0, acc: 0, snaps: [], presentationEvents: [], maxDeficit: 0, over: false }, extra || {});
  setVenue(m.opts.venue);
  const mates = new Set(m.athletes.filter((a) => a.team === session.myTeam).map((a) => a.i));
  session.models = m.athletes.map((a) => {
    const model = buildCharacter(charById(a.char), mates.has(a.i) ? 0xff7a59 : 0x6b8cff, PLAYER_SCALE, a.hand, a.gear);
    serveWarmStance(model);   // A8: serve clouds and grids, once per match character (serve4. + legs and racket, in the serve stance)
    const shadow = blob(0.95);
    let tag = null;
    if (kind !== 'local' || m.doubles) {
      tag = nameSprite(a.i === me ? 'Bạn' : a.name, mates.has(a.i) ? '#ff7a59' : '#6b8cff');
      model.root.add(tag); tag.position.y = 1.95;
    }
    model.root.rotation.y = a.team === 0 ? Math.PI : 0;   // start already facing the net (the model used to start facing the camera and turn round during the first second)
    return { model, shadow, tag, emoteSprite: null, emoteShown: 0, yaw: a.team === 0 ? Math.PI : 0 };
  });
  shuttleMesh = buildShuttle(); shuttleShadow = blob(0.4);
  session.officials = settings.gfx >= 1 ? buildOfficials() : null;   // umpire + scoreboard are scenery: left out at the low graphics level
  trailPts.length = 0;
  $('hud').classList.remove('hidden');
  $('over').classList.add('hidden'); $('pause').classList.add('hidden');
  $('touch').classList.toggle('hidden', !(isTouch && me >= 0));
  $('chatBtn').classList.toggle('hidden', kind === 'local' || !settings.chat);
  $('emoteBtn').classList.toggle('hidden', me < 0);
  $('pauseBtn').classList.toggle('hidden', kind === 'watch');
  $('spectBar').classList.toggle('hidden', kind !== 'watch');
  $('ping').classList.toggle('hidden', kind === 'local');
  $('chatLog').innerHTML = '';
  const teamNames = (t) => m.athletes.filter((a) => a.team === t).map((a) => (a.i === me ? 'Bạn' : a.name)).join(' & ');
  const L = session.myTeam;
  $('nameA').textContent = $('nameA').title = teamNames(L); $('nameB').textContent = $('nameB').title = teamNames(1 - L);
  session.gamesTxt = '';
  setTargetText();
  $('venueName').textContent = (S.VENUES[m.opts.venue] || S.VENUES[0]).name;
  $('wind').classList.toggle('hidden', (S.VENUES[m.opts.venue] || S.VENUES[0]).wind === 'none');
  lastScore = '';
  updateScore();
  paused = false;
  const help = $('ctrlHelp');
  if (me >= 0) {
    const K = (a) => '<kbd>' + esc(keyLabel(keymap[a])) + '</kbd>';
    const runTxt = kind === 'local' && settings.assist >= 1 ? 'chạy (đứng yên thì tự chạy tới cầu)' : kind === 'local' ? 'chạy tới dưới quả cầu' : 'chạy tới dưới quả cầu (online không tự chạy)';
    help.innerHTML = settings.ctrl === 'simple' ? (isTouch
      ? '<span>' + icon('stick') + 'Chạm bên trái</span><span>' + runTxt + '</span><span>' + icon('shuttle') + 'Nút cú đánh</span><span><b>PHÔNG</b> đánh cao · <b>ĐẬP</b> đập/tạt · <b>BỎ NHỎ</b> sát lưới · <b>NHẢY</b> rồi ĐẬP = đập trên cao</span><span>' + icon('clock') + 'Bấm sớm</span><span>cũng được — cầu tới vợt là tự vung</span><span>' + icon('target') + 'Kéo cần</span><span>sang trái/phải lúc đã bấm = đánh về góc đó</span>'
      : '<span>' + K('up') + K('left') + K('down') + K('right') + '</span><span>' + runTxt + '</span><span>' + K('hit') + ' / chuột trái</span><span><b>Phông cầu</b> (đánh cao, an toàn)</span><span>' + K('smash') + ' / chuột phải</span><span><b>Đập</b> khi cầu cao · <b>tạt</b> khi cầu ngang người</span><span>' + K('drop') + '</span><span><b>Bỏ nhỏ</b> sát lưới</span><span>' + K('jump') + '</span><span><b>Nhảy</b> — nhảy rồi bấm ' + K('smash') + ' = đập trên cao</span><span>' + icon('clock') + 'Bấm sớm</span><span>cũng được — cầu tới vợt là tự vung · ' + K('left') + '/' + K('right') + ' chọn góc</span>')
      : isTouch
      ? '<span>' + icon('stick') + 'Chạm bên trái</span><span>' + runTxt + '</span><span>' + icon('shuttle') + 'Giữ <b>ĐÁNH</b></span><span>nạp lực, <b>thả ra để đánh</b></span><span>' + icon('bolt') + 'Lực</span><span><b>nhẹ</b> bỏ nhỏ · <b>vừa</b> phông · <b>đầy</b> đập</span><span>' + icon('target') + 'Đang giữ</span><span>kéo cần <b>trái/phải</b> = đánh về góc đó</span>'
      : '<span>' + K('up') + K('left') + K('down') + K('right') + '</span><span>' + runTxt + '</span><span>Giữ ' + K('hit') + ' / chuột</span><span>nạp lực, <b>thả ra để đánh</b></span><span>' + icon('bolt') + 'Lực</span><span><b>nhẹ</b> = bỏ nhỏ · <b>vừa</b> = phông cầu · <b>đầy</b> = đập</span><span>' + icon('target') + 'Đang giữ</span><span>' + K('left') + '/' + K('right') + ' = <b>đánh sang trái/phải</b></span><span>' + icon('sparkle') + 'Vòng xanh</span><span>lúc thả đẹp nhất · <kbd>C</kbd> đổi góc nhìn</span>';
    // only for the first few matches; any key / tap closes it (the full guide is in the menu)
    if (settings.helpN < 4) {
      settings.helpN++; saveAll();
      help.classList.remove('hidden'); help.style.animation = 'none'; void help.offsetWidth; help.style.animation = '';
      clearTimeout(help._t); help._t = setTimeout(() => help.classList.add('hidden'), 6000);
    } else help.classList.add('hidden');
  } else help.classList.add('hidden');
  Sound.whistle();
  if (me >= 0 && !P.venues.includes((S.VENUES[m.opts.venue] || S.VENUES[0]).id)) { P.venues.push((S.VENUES[m.opts.venue] || S.VENUES[0]).id); saveAll(); }
}

function endSession() {
  if (!session) return;
  aimMark.visible = false;
  for (const md of session.models) { scene.remove(md.model.root); disposeTree(md.model.root); scene.remove(md.shadow); disposeTree(md.shadow); }
  if (session.officials) session.officials.dispose();
  if (shuttleMesh) { scene.remove(shuttleMesh); disposeTree(shuttleMesh); shuttleMesh = null; }
  if (shuttleShadow) { scene.remove(shuttleShadow); disposeTree(shuttleShadow); shuttleShadow = null; }
  marker.visible = reachRing.visible = timingRing.visible = trail.visible = dropLine.visible = false;
  for (const b of serveBoxes) b.visible = false;
  session = null;
  $('hud').classList.add('hidden'); $('touch').classList.add('hidden');
  $('emoteWheel').classList.add('hidden'); $('chatForm').classList.add('hidden');
}

function startLocal(opts) {
  const d = opts.diff;
  const oppPool = S.CHARS.filter((c) => c.id !== profile.char && !c.unlock);
  const pick = () => oppPool.splice(Math.floor(Math.random() * oppPool.length), 1)[0].id;
  const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
  const botHand = () => (Math.random() < 0.18 ? 'L' : 'R');
  const slots = [{ name: profile.name, char: profile.char, ctrl: 'human', assist: d >= 4 ? Math.min(1, settings.assist) : settings.assist, hand: settings.hand, gear: myGear() }];   // against the challenger: no auto-hit
  if (opts.mode === '2v2') slots.push({ name: names[0], char: pick(), ctrl: 'bot', diff: 3, hand: botHand() });   // the partner bot always plays at master level
  const dare = () => { if (d < 4) return undefined; const top = S.GEAR_SETS.filter((x) => S.GEAR.find((g) => g.set === x.id).rar >= 2), st = top[Math.floor(Math.random() * top.length)]; return S.GEAR.filter((g) => g.set === st.id).map((g) => g.id); };   // challenger bots wear a random full set
  slots.push({ name: opts.oppName || names[1], char: opts.opp || pick(), ctrl: 'bot', diff: d, hand: botHand(), gear: dare() });
  if (opts.mode === '2v2') slots.push({ name: names[2], char: pick(), ctrl: 'bot', diff: d, hand: botHand(), gear: dare() });
  const openV = S.VENUES.map((v, i) => i).filter((i) => venueOpen(i) || opts.anyVenue);   // a random venue comes from the ones this player has opened
  const venueIdx = opts.venue < 0 ? openV[Math.floor(Math.random() * openV.length)] : opts.venue;
  const m = S.createMatch({ mode: opts.mode, points: opts.points, games: opts.games || 1, venue: venueIdx, slots, hitStop: settings.hitStop, autoSplit: settings.autoSplit, moveAssist: d >= 4 ? false : undefined, autoSave: d >= 4 ? false : undefined });   // challenger matches play by the online rules: no auto-run, no auto-return, no auto-save
  if (d >= 4) {   // the challenger starts from the shared memory (60% of it) plus what it remembers about this player
    const G = store.get('sp.dareG', null) || { front: 0, bad: {} }, mem = store.get('sp.dare', null) || { front: 0, bad: {} }, bad = {};
    for (const k of ['smash', 'clear', 'drop', 'drive', 'net', 'lift']) bad[k] = 0.6 * (+(G.bad || {})[k] || 0) + (+(mem.bad || {})[k] || 0);
    const start = { front: S.clamp(0.6 * (+G.front || 0) + (+mem.front || 0), -0.8, 1.25), bad };
    for (const b of m.athletes) if (b.ctrl === 'bot' && b.diff >= 4) { b.learn = { front: start.front, bad: Object.assign({}, bad), pos: Object.assign(Object.fromEntries(['smash', 'clear', 'drop', 'drive', 'net', 'lift', 'serve'].map((k) => [k, S.clamp(0.6 * (+((G.pos || {})[k]) || 0) + (+((mem.pos || {})[k]) || 0), -0.8, 1.25)])), { _all: start.front * 2 }) }; b.home.z = S.sgn(b.team) * S.clamp(Math.abs(b.home.z) - start.front * 0.8, 2.5, 4.5); b.tz = b.home.z; }
    m.dare0 = { g: { front: 0.6 * (+G.front || 0), bad: Object.fromEntries(Object.keys(bad).map((k) => [k, 0.6 * (+(G.bad || {})[k] || 0)])) }, mem };
    { const GT = G.T || {}, MT = mem.T || {}, T0 = {}, gT = {};   // situation table: 60% of everyone's + this player's own
      for (const k of new Set(Object.keys(GT).concat(Object.keys(MT)))) { const a = GT[k] || [], q = MT[k] || [], n = Math.max(a.length, q.length); gT[k] = Array.from({ length: n }, (_, x) => 0.6 * (+a[x] || 0)); T0[k] = gT[k].map((v, x) => v + (+q[x] || 0)); }
      for (const b of m.athletes) if (b.ctrl === 'bot' && b.diff >= 4) { b.learn.T = {}; for (const k in T0) b.learn.T[k] = T0[k].slice(); b.learn.mem = (G.mem || []).concat(store.get('sp.dareM', []) || []).map((r) => r.slice()); }   // every remembered shot: everyone's, then this player's own
      m.dare0.gT = gT; m.dare0.memT = MT; }
  }
  beginSession('local', m, 0, { localOpts: opts, snapCam: true, tourRound: opts.tourRound });
}

// ================================================================ input
const keys = {};
const edges = { hit: false, jump: false, dive: false, emote: 0, power: -1 };
// hold-to-charge hitting
const CHARGE_TIME = 0.75;
const hold = { on: false, t0: 0, last: 0, shownUntil: 0 };
const chargeNow = () => (hold.on ? clamp((performance.now() - hold.t0) / 1000 / CHARGE_TIME, 0, 1) : 0);
// simple controls: one key per shot; each maps to a fixed power the sim understands
const SHOT_POWER = { hit: 0.55, smash: 0.9, drop: 0.12 };
const queued = { power: -1, until: 0 };
function submitShotPower(power) {
  edges.hit = true;
  edges.power = power;
  const m = session.m, shuttle = m.shuttle, player = m.athletes[session.me];
  if (session.kind !== 'local' && m.state === 'rally' && shuttle.live && shuttle.lastTeam !== player.team)
    session.windupInput = {power, until: performance.now() + 1000};
}
function pressShot(kind) {
  if (!session || session.me < 0 || paused || session.over) return;
  const p = SHOT_POWER[kind];
  submitShotPower(p);
  hold.last = p; hold.shownUntil = performance.now() + 450;
  queued.power = p; queued.until = performance.now() + 1500;
  if (tm.shown && tm.t !== null) tm.press = tm.t;   // mark on the timing meter where you pressed
  const meA = session.m.athletes[session.me];
  if (kind === 'smash' && meA && meA.sta !== undefined && meA.sta < 0.15) popup('Hết sức bật nhảy!', 'bad', { x: meA.x, y: 2.1, z: meA.z });   // too tired: K plays a drive
}
const isShotKey = (act) => act === 'hit' || act === 'smash' || act === 'drop';
function startHold() {
  if (!session || session.me < 0 || paused || session.over || hold.on) return;
  hold.on = true; hold.t0 = performance.now();
}
function releaseHold() {
  if (!hold.on) return;
  const p = chargeNow();
  hold.on = false; hold.last = p; hold.shownUntil = performance.now() + 450;
  submitShotPower(p);
}
const touchVec = { x: 0, y: 0 };
let rebinding = null;
// only a VISIBLE text box counts as typing (a hidden room-chat box that kept focus used to swallow every key in a match)
const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA') && a.offsetParent !== null; };
function actionFor(k) {
  for (const a in keymap) if (keymap[a] === k) return a;
  return ({ arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', ' ': 'jump', shift: 'dive' })[k] || null;
}
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  Sound.init();
  if (rebinding) { e.preventDefault(); if (k !== 'escape') { keymap[rebinding] = k; saveAll(); } rebinding = null; renderKeys(); return; }
  if (typing()) { if (k === 'escape') document.activeElement.blur(); return; }
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (!session) return;
  // Movement stays latched until keyup; one-shot actions must not repeat when held.
  if (e.repeat) return;
  if (k === 'escape' || k === 'p') { togglePause(); return; }
  const act = actionFor(k);
  if (act === 'chat' && session.kind !== 'local' && settings.chat) { e.preventDefault(); openChat(); return; }
  if (k === 'c') { cycleCam(); return; }
  if (/^[1-8]$/.test(k)) { if (session.me >= 0) edges.emote = +k; return; }
  if (act === 'emote') { if (session.me >= 0) $('emoteWheel').classList.toggle('hidden'); return; }
  if (isShotKey(act) && !keys[act]) { if (act === 'hit' && settings.ctrl === 'charge') startHold(); else pressShot(act); }
  else if (!keys[act] && (act === 'jump' || act === 'dive')) edges[act] = true;
  if (act) keys[act] = true;
});
const closeHelp = () => { const h = $('ctrlHelp'); if (h && !h.classList.contains('hidden')) h.classList.add('hidden'); };
addEventListener('pointerdown', closeHelp, true);
addEventListener('keyup', (e) => {
  if (session) closeHelp(); const act = actionFor(e.key.toLowerCase()); if (act) keys[act] = false; if (act === 'hit') releaseHold(); });
addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse' && e.button === 0) releaseHold(); });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; hold.on = false; if (session && session.kind === 'local' && !paused && !session.over) togglePause(); });

function readMove() {
  let x = (keys.right ? 1 : 0) - (keys.left ? 1 : 0), y = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
  x += touchVec.x; y += touchVec.y;
  const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  return { x, y };
}

const isTouch = ('ontouchstart' in window || navigator.maxTouchPoints > 0) && !(window.matchMedia && matchMedia('(pointer:fine)').matches);
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' || !session || session.me < 0 || paused) return;
  Sound.init();
  if (e.button === 0) { if (settings.ctrl === 'charge') startHold(); else pressShot('hit'); }
  else if (e.button === 2) pressShot('smash');
  else if (e.button === 1) { e.preventDefault(); pressShot('drop'); }
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
(function setupTouch() {
  const stick = $('stick'), knob = $('knob'), zone = $('stickZone');
  let id = null, cx = 0, cy = 0;
  zone.addEventListener('pointerdown', (e) => {
    id = e.pointerId; zone.setPointerCapture(id); cx = e.clientX; cy = e.clientY;
    const half = stick.offsetWidth / 2;
    stick.style.left = (cx - half) + 'px'; stick.style.top = (cy - half) + 'px'; stick.style.bottom = 'auto'; stick.style.right = 'auto';
    stick.classList.add('active'); move(e); Sound.init();
  });
  zone.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
  const end = (e) => { if (e.pointerId !== id) return; id = null; touchVec.x = touchVec.y = 0; knob.style.transform = ''; stick.classList.remove('active'); stick.style.left = ''; stick.style.top = ''; stick.style.bottom = ''; stick.style.right = ''; };
  zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
  function move(e) {
    const R = 56 * settings.touch, dead = 0.14 * R;     // generous radius, radial dead zone, full speed at the rim
    let dx = e.clientX - cx, dy = e.clientY - cy; const l = Math.hypot(dx, dy);
    if (l > R) { dx *= R / l; dy *= R / l; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    const m = Math.min(l, R), k = m > dead ? (m - dead) / (R - dead) / m : 0;
    touchVec.x = dx * k; touchVec.y = dy * k;
  }
  const buzz = () => { try { if (navigator.vibrate) navigator.vibrate(10); } catch (err) { /* not allowed: ignore */ } };
  document.querySelectorAll('.tb').forEach((b) => {
    const pad = document.createElement('i'); pad.className = 'pad'; b.appendChild(pad);   // invisible padding: bigger target than drawing
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ } const k = b.dataset.k; buzz();
      if (k === 'hit' && settings.ctrl === 'charge') startHold(); else if (isShotKey(k)) pressShot(k); else edges[k] = true;
      b.classList.add('down'); Sound.init();
    });
    const up = () => { b.classList.remove('down'); if (b.dataset.k === 'hit') releaseHold(); };
    b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); b.addEventListener('pointercancel', up);
  });
  // the touch layer never scrolls, zooms, selects or opens a context menu
  const layer = $('touch');
  for (const type of ['contextmenu', 'selectstart', 'dblclick', 'gesturestart', 'gesturechange']) layer.addEventListener(type, (e) => e.preventDefault());
  layer.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  if (isTouch) for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, (e) => e.preventDefault());
})();

// ================================================================ HUD helpers
function setHint(t) {
  const el = $('hint'); if (el.textContent === t) return;
  el.textContent = t;
  el.classList.toggle('keep', /giao/i.test(t));   // waiting for a serve: the prompt stays until the serve (on phones it used to fade and leave nothing)
  if (isTouch) { el.classList.remove('show'); if (t) { void el.offsetWidth; el.classList.add('show'); } }   // touch HUD declutter: show briefly, then fade
}
let lastScore = '';
function setTargetText() {
  const m = session.m, L = session.myTeam, g = m.games || [0, 0];
  const bo = (m.opts.games || 1) > 1;
  const txt = 'tới ' + m.opts.points + (bo ? ` · Ván ${m.gameNo || 1}` : '');
  const sub = bo ? `Ván thắng ${g[L]} – ${g[1 - L]}` : (session.tourRound !== undefined ? TOUR[session.tourRound].name : '');
  const key = txt + sub;
  if (session.gamesTxt === key) return;
  session.gamesTxt = key;
  $('target').innerHTML = esc(txt) + (sub ? '<small>' + esc(sub) + '</small>' : '');
}
function updateStamina() {
  const m = session.m, L = session.myTeam;
  const mine = session.me >= 0 ? m.athletes[session.me] : m.athletes.find((a) => a.team === L);
  const opp = m.athletes.filter((a) => a.team !== L).reduce((x, y) => ((y.sta ?? 1) < (x.sta ?? 1) ? y : x));
  for (const [id, a] of [['staA', mine], ['staB', opp]]) {
    const el = $(id); if (!el || !a) continue;
    const v = a.sta === undefined ? 1 : a.sta;
    el.firstChild.style.width = Math.round(v * 100) + '%';
    el.classList.toggle('sta-mid', v < 0.6 && v >= 0.3); el.classList.toggle('sta-low', v < 0.3);   // not 'mid' / 'low': '#score .mid' is the board's middle column (hidden on a phone in landscape)
  }
}
function updateScore(bump) {
  if (!session) return;
  updateStamina();
  setTargetText();
  const sc = session.m.score, L = session.myTeam;
  const key = sc[0] + ':' + sc[1];
  if (key === lastScore && bump === undefined) return;
  $('scoreA').textContent = sc[L]; $('scoreB').textContent = sc[1 - L];
  if (bump !== undefined) { const el = $(bump === L ? 'scoreA' : 'scoreB'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  lastScore = key;
}
const tmpV = new THREE.Vector3();
function popup(text, cls, pos) {
  const el = document.createElement('div'); el.className = 'pop ' + (cls || ''); el.textContent = text;
  const big = /(point|gp)/.test(cls || '');
  if (!big && !settings.hitWords) return;   // the words over the player (Tốt, Perfect, ĐẬP!...) can be switched off; who won the point always shows   // who won the point: in the middle of the screen and long enough to read, on phones too
  if (isTouch && !big && !pos && session && session.me >= 0) { const me = session.m.athletes[session.me]; pos = { x: me.x, y: 1.7 + (me.jumpY || 0), z: me.z }; }
  let x = viewW / 2, y = viewH * 0.36;
  if (pos) { tmpV.set(pos.x, pos.y, pos.z).project(camera); x = (tmpV.x + 1) / 2 * viewW; y = (1 - tmpV.y) / 2 * viewH; }
  el.style.left = clamp(x, 60, viewW - 60) + 'px'; el.style.top = clamp(y, 60, viewH - 60) + 'px';
  $('popups').appendChild(el); setTimeout(() => el.remove(), isTouch && !big ? 520 : 1100);
}
// Money shown in the top bars: whole up to 99 999, then 100K … 999K, 1.23M, 4.5B (cut, never rounded up: it must not show more than you have).
function fmtN(n) {
  n = Math.floor(+n || 0); if (n < 100000) return n.toLocaleString('vi-VN');
  const cut = (v, u) => { const d = v >= 100 ? 0 : v >= 10 ? 1 : 2, k = Math.pow(10, d); return String(Math.floor(v * k) / k) + u; };
  return n < 1e6 ? Math.floor(n / 1000) + 'K' : n < 1e9 ? cut(n / 1e6, 'M') : cut(n / 1e9, 'B');
}
// A notice at the top of the screen: icon in a disc, title, a quiet second line; an amount ("−600 vàng") becomes a chip with its coin.
function toast(title, sub, ic, detail) {
  const el = document.createElement('div'); el.className = 'toast';
  const m = /^([−+-])\s?(\d+)(?: (vàng|kim cương|mảnh))?$/.exec(sub || '');
  const unit = m ? m[3] || 'vàng' : '';
  const sign = m && m[1] === '+' ? '+' : '−';
  const amount = m ? Number(m[2]).toLocaleString('vi-VN') : '';
  const amt = m ? `<em class="t-amt${sign === '+' ? ' plus' : ''}"><span>${sign}</span><strong>${amount}</strong><i role="img" aria-label="${unit}" class="${unit === 'kim cương' ? 'gem' : unit === 'mảnh' ? 'shard' : 'coin'}"></i></em>` : '';
  if (m && sign === '−') el.classList.add('purchase');
  const caption = m ? detail : sub;
  el.innerHTML = (ic ? `<i class="t-ic">${icon(ic)}</i>` : '') + `<span class="t-tx"><b>${esc(title)}</b>${caption ? `<small>${esc(caption)}</small>` : ''}</span>` + amt;
  $('toasts').appendChild(el); while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
  setTimeout(() => el.remove(), 3200);
}
function chatLine(from, text) {
  const el = document.createElement('div');
  el.innerHTML = (from ? `<b>${esc(from)}:</b> ` : '') + esc(text);
  $('chatLog').appendChild(el);
  while ($('chatLog').children.length > 6) $('chatLog').firstChild.remove();
  setTimeout(() => el.remove(), 9000);
}
function openChat() { $('chatForm').classList.remove('hidden'); $('chatInput').focus(); }
$('chatForm').addEventListener('submit', (e) => {
  e.preventDefault(); const t = $('chatInput').value.trim();
  if (t) Net.send({ t: 'chat', text: t });
  $('chatInput').value = ''; $('chatInput').blur(); $('chatForm').classList.add('hidden');
});
$('chatInput').addEventListener('blur', () => setTimeout(() => $('chatForm').classList.add('hidden'), 100));
$('chatBtn').onclick = openChat;
(function buildEmoteWheel() {
  const w = $('emoteWheel');
  EMOTES.forEach((e, i) => {
    const b = document.createElement('button'); b.innerHTML = `${e}<small>${i + 1}</small>`;
    b.onclick = () => { edges.emote = i + 1; w.classList.add('hidden'); };
    w.appendChild(b);
  });
  $('emoteBtn').onclick = () => w.classList.toggle('hidden');
})();

// ---- rejoin: the server keeps the seat (a bot plays it) while the match runs; this bar is the way back in
function renderRejoin() {
  const o = Net.rejoin, show = !!(o && o.id) && !(session && !session.over);
  $('rejoinBar').classList.toggle('hidden', !show);
  if (show) $('rejoinText').textContent = 'Trận của bạn vẫn đang chạy' + (o.score ? ' · ' + o.score[0] + ' – ' + o.score[1] : '') + ', bot đang đánh thay';
}
$('rejoinBtn').onclick = () => { Sound.init(); Sound.boop(); if (Net.rejoin && Net.rejoin.id) Net.send({ t: 'rejoin', id: Net.rejoin.id }); };
$('rejoinX').onclick = () => { Net.rejoin = null; renderRejoin(); };
// ---- someone asks to trade seats with me
let swapAskT = null;
function showSwapAsk(msg) {
  const el = $('roomAsk'); clearTimeout(swapAskT);
  el.innerHTML = `<span><b>${esc(msg.name)}</b> muốn đổi chỗ với bạn</span><button class="pill" data-ok="1">Đồng ý</button><button class="pill" data-ok="0">Không</button>`;
  el.classList.remove('hidden'); Sound.pop();
  const done = (ok) => { clearTimeout(swapAskT); el.classList.add('hidden'); Net.send({ t: 'swapReply', from: msg.from, ok }); };
  el.querySelectorAll('button').forEach((b) => { b.onclick = () => done(b.dataset.ok === '1'); });
  swapAskT = setTimeout(() => done(false), 20000);
}

// ================================================================ gear / shop (the server owns items and gold; this shows them and sends requests)
// what one character wears: every character has its own outfit (wallet.outfits[char]); wallet.equip = the single loadout older servers send
const wornMap = (char) => (!wallet ? {} : wallet.outfits ? wallet.outfits[char || profile.char] || {} : wallet.equip || {});
const myGear = (char) => (wallet && wallet.items ? Object.values(wornMap(char)).filter((id) => wallet.items.includes(id) && S.gearById(id)).map((id) => (wallet.lv && wallet.lv[id] ? id + '+' + wallet.lv[id] : id)) : []);
let gearSlot = 'racket', gearTry = null, gearTrySet = null;
// what the stage character wears: my gear, with the item being looked at swapped into its slot
function previewGear() {
  const worn = myGear(), g = gearTry && S.gearById(gearTry);
  if (screen === 'shop' && gearSlot === 'sets' && gearTrySet) { const ps = S.GEAR.filter((x) => x.set === gearTrySet), sl = new Set(ps.map((x) => x.slot)); return worn.filter((id) => !sl.has(S.gearById(id).slot)).concat(ps.map((x) => x.id)); }
  const level = g && wallet?.lv?.[g.id];
  return g ? worn.filter((id) => S.gearById(id).slot !== g.slot).concat(level ? g.id + '+' + level : g.id) : worn;
}
const STAT_NAMES = { spd: 'Tốc độ', jmp: 'Bật nhảy', pow: 'Lực đập', rch: 'Tầm với', ctl: 'Khéo léo', sta: 'Thể lực' };
function setPerkLine(set, active) {
  const perk = S.SET_PERKS[S.perkOf(set)];
  return `<small class="set-perk"><b>${active ? 'Đã kích hoạt' : 'Khi đủ bộ'} · ${perk.name}</b> · +0,25 ${STAT_NAMES[perk.stat]}. ${perk.text}</small>`;
}
const gearModChips = (mods) => Object.entries(mods).filter(([, v]) => Math.abs(v) > 1e-9).map(([k, v]) => `<em class="${v > 0 ? 'up' : 'dn'}">${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100) / 100} ${STAT_NAMES[k]}</em>`).join('');
function renderGearStats(c, shown) {
  const eff = S.effStats(c.id, shown);
  const scale = Math.max(7, ...Object.values(eff));
  $('gearStats').innerHTML = Object.keys(STAT_NAMES).map((k) => {
    const d = Math.round((eff[k] - c.stats[k]) * 100) / 100;
    return `<span>${STAT_NAMES[k]}</span><div class="bar"><i style="width:${Math.max(0, eff[k]) / scale * 100}%"></i></div><b class="${d > 0 ? 'up' : d < 0 ? 'dn' : ''}">${eff[k].toLocaleString('vi-VN')}</b>`;
  }).join('');
}
// Wardrobe: wear what you already own. Slot tiles stand round the character; the panel lists the owned items of the chosen slot
// and compares the picked one with what is worn now.
// drag an owned item onto a slot tile or onto the character to wear it; drag a worn tile away to take it off.
// Mouse: drag starts after a few pixels. Touch: press and hold (a plain swipe still scrolls the list).
let wdDrag = null, wdDragEnd = 0;
function wdDragInit() {
  const clearHot = () => document.querySelectorAll('.wd-slot.hot').forEach((e) => e.classList.remove('hot'));
  const target = (d, x, y) => {     // what dropping here would do: 'on', 'off' or null
    const el = document.elementFromPoint(x, y); if (!el) return null;
    const tile = el.closest && el.closest('.wd-slot'), inPanel = el.closest && el.closest('.panel');
    if (d.from === 'inv') return tile || !inPanel ? 'on' : null;
    return tile ? null : 'off';
  };
  const begin = (d, x, y) => {
    const it = S.gearById(d.id); d.on = true;
    d.ghost = document.createElement('div'); d.ghost.className = 'wd-ghost r' + it.rar; d.ghost.innerHTML = gearIconImg(d.id); document.body.appendChild(d.ghost);
    document.body.classList.add('wd-dragging');
    const tile = document.querySelector(`#wdSlots .wd-slot[data-slot="${it.slot}"]`); if (tile && d.from === 'inv') tile.classList.add('drop');
    if (d.touch && navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* not allowed */ } }
    move(d, x, y);
  };
  const move = (d, x, y) => {
    d.ghost.style.left = x + 'px'; d.ghost.style.top = y + 'px';
    const act = target(d, x, y); clearHot(); d.ghost.classList.toggle('ok', !!act); d.ghost.classList.toggle('off', act === 'off');
    if (act === 'on') { const tile = document.querySelector(`#wdSlots .wd-slot[data-slot="${S.gearById(d.id).slot}"]`); if (tile) tile.classList.add('hot'); }
  };
  const start = (ev, id, from) => {
    if (ev.button > 0 || !id || screen !== 'gear') return;
    if (wdDrag) clearTimeout(wdDrag.timer);
    const d = wdDrag = { id, from, x0: ev.clientX, y0: ev.clientY, pid: ev.pointerId, on: false, touch: ev.pointerType === 'touch', ghost: null, timer: 0 };
    if (d.touch) d.timer = setTimeout(() => { if (wdDrag === d && !d.on) begin(d, d.x0, d.y0); }, 260);
  };
  $('wdInv').addEventListener('pointerdown', (ev) => { const el = ev.target.closest('.wd-item'); if (el) start(ev, el.dataset.item, 'inv'); });
  $('wdSlots').addEventListener('pointerdown', (ev) => { const el = ev.target.closest('.wd-slot'), it = el && S.gearSet(myGear())[el.dataset.slot]; if (it) start(ev, it.id, 'slot'); });
  window.addEventListener('pointermove', (ev) => {
    const d = wdDrag; if (!d || ev.pointerId !== d.pid) return;
    if (!d.on) {
      if (Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < 9) return;
      if (d.touch) { clearTimeout(d.timer); wdDrag = null; return; }     // a swipe: let the list scroll
      begin(d, ev.clientX, ev.clientY);
    } else move(d, ev.clientX, ev.clientY);
  });
  const end = (ev, cancelled) => {
    const d = wdDrag; if (!d || ev.pointerId !== d.pid) return;
    clearTimeout(d.timer); wdDrag = null; if (!d.on) return;
    const act = cancelled ? null : target(d, ev.clientX, ev.clientY), it = S.gearById(d.id);
    d.ghost.remove(); document.body.classList.remove('wd-dragging'); clearHot(); document.querySelectorAll('.wd-slot.drop').forEach((e) => e.classList.remove('drop'));
    wdDragEnd = performance.now();
    if (act) { Sound.boop(); gearTry = null; gearSlot = it.slot; if (act === 'on') wearItems([it]); else takeOff(it); showPreview(true); renderGear(); }
  };
  window.addEventListener('pointerup', (ev) => end(ev, false)); window.addEventListener('pointercancel', (ev) => end(ev, true));
  window.addEventListener('touchmove', (ev) => { if (wdDrag && wdDrag.on && ev.cancelable) ev.preventDefault(); }, { passive: false });
  window.addEventListener('contextmenu', (ev) => { if (wdDrag) ev.preventDefault(); });
}
function itemShardIcon(item) {
  return `<span class="item-shard-icon" aria-hidden="true">${gearIconImg(item.id)}<i class="shard sp"></i></span>`;
}
function upgradePanel(item, wallet) {
  const level = (wallet.lv || {})[item.id] || 0;
  const maxed = level >= S.GEAR_MAX_LV, worn = myGear(), character = profile.char;
  const otherSlots = worn.filter(id => S.gearById(id).slot !== item.slot);
  const power = S.powerOf(character, worn), wearing = wornMap()[item.slot] === item.id;
  const equippedPower = lv => S.powerOf(character, otherSlots.concat(item.id + '+' + lv));
  const powerRow = (label, value) => `<div><dt>${label}</dt><dd>${value.toLocaleString('vi-VN')}</dd></div>`;
  const totals = `<div class="upgrade-power"><h3 class="power-title">Sức mạnh tổng</h3><dl>${powerRow('Bộ đang mặc',power)}${wearing ? '' : powerRow('Nếu mặc món này ở +' + level,equippedPower(level))}${maxed ? '' : powerRow(wearing ? 'Sau khi nâng lên +' + (level+1) : 'Nếu mặc sau khi nâng lên +' + (level+1),equippedPower(level+1))}</dl></div>`;
  const price = S.ITEM_SHARD_PRICE[item.rar], goldPrice = (S.ITEM_SHARD_GOLD || [])[item.rar] || 0;
  const sources = `<div class="up-sources"><b>Cách kiếm mảnh</b> <span class="help-link" data-help="shards" role="button" tabindex="0">Mảnh dùng để làm gì?</span><p>Chỉ mảnh của chính ${esc(item.name)} mới nâng được món này. Mở rương để tìm, hoặc mua thẳng 10 mảnh.</p>${maxed ? '' : `<div class="up-buy"><b>Mua 10 mảnh ${esc(item.name)}</b>${cashLine()}<div class="pay-opts">${goldPrice ? payCell(`<button class="pill buy" id="buyItemShardsGold" ${wallet.gold >= goldPrice ? '' : 'disabled'}><i class="coin" role="img" aria-label="vàng"></i>${fmtN(goldPrice)}</button>`, 'gold', goldPrice) : ''}${payCell(`<button class="pill buy gemb" id="buyItemShards" ${wallet.gems >= price ? '' : 'disabled'}><i class="gem" role="img" aria-label="kim cương"></i>${fmtN(price)}</button>`, 'gems', price)}</div></div>`}</div>`;
  if (maxed) return `<section class="wd-up"><div class="up-level"><b>+${level}</b><span>Đã đạt tối đa</span></div>${totals}${sources}</section>`;
  const have = (wallet.sh || {})[item.id] || 0;
  const need = S.upgradeCost(level, item.rar, have).need, missing = Math.max(0, need - have);
  const current = S.gearAtLv(item, level).mods, next = S.gearAtLv(item, level + 1).mods;
  const stat = Object.keys(next).find((key) => next[key] > current[key]);
  const benefit = stat ? `<span>${STAT_NAMES[stat]} <strong>${current[stat].toLocaleString('vi-VN')} → ${next[stat].toLocaleString('vi-VN')}</strong></span>` : '';
  return `<section class="wd-up"><div class="up-level"><b>+${level} → +${level+1}</b>${benefit}</div>${totals}
    <div class="up-material">${itemShardIcon(item)}<div><b>Mảnh ${esc(item.name)}</b><small>Đang có ${have}</small></div><strong>Cần ${need}</strong></div>
    <p>${missing ? `<b>Thiếu ${missing} mảnh ${esc(item.name)}.</b>` : 'Đủ mảnh để nâng.'}</p>
    <button class="pill buy" id="wdUp" ${missing ? 'disabled' : ''}>Nâng lên +${level+1}</button>
    ${missing ? `<button class="pill" id="wdGetShards">Đến rương tìm mảnh</button>` : ''}
    ${sources}</section>`;
}
let upgrading = false;
function renderUpgradeView() {
  const owned = (wallet?.items || []).map(S.gearById).filter(Boolean);
  const worn = S.GEAR_SLOTS.map(([slot])=>owned.find(it=>it.id===wornMap()[slot])).filter(Boolean);
  const bag = owned.filter(it=>!worn.includes(it));
  const chosen = owned.find(it => it.id === gearTry) || owned.find(it => it.id === wornMap()[gearSlot]) ||
    worn.find(it => (wallet.lv?.[it.id] || 0) < S.GEAR_MAX_LV) || worn[0] || owned[0];
  const view = $('wdUpgradeView');
  if (!chosen) {
    view.innerHTML = wallet ? '<p>Bạn cần sở hữu một món trang bị để nâng cấp.</p><button class="pill buy" id="wdGetItem">Chọn món ở cửa hàng</button>' : '<p>Đang tải trang bị…</p>';
    if ($('wdGetItem')) $('wdGetItem').onclick = () => navigate('shop');
    return;
  }
  gearTry = chosen.id; gearSlot = chosen.slot;
  const slotNames = Object.fromEntries(S.GEAR_SLOTS);
  const itemLabel = it => `<span class="pick-art">${gearIconImg(it.id)}</span><span class="pick-name">${esc(it.name)}<small>${slotNames[it.slot]} · ${S.GEAR_RARITY[it.rar]} · +${wallet.lv?.[it.id] || 0}</small></span>`;
  view.innerHTML = `<details class="up-picker"><summary>${itemLabel(chosen)}<span class="pick-change">Đổi món ▾</span></summary><div class="up-options" aria-label="Chọn trang bị"></div></details>${upgradePanel(chosen,wallet)}`;
  const picker = view.querySelector('.up-picker'), options = view.querySelector('.up-options');
  const buttons = list => list.map(it => `<button type="button" data-item="${it.id}" aria-pressed="${it.id === chosen.id}">${itemLabel(it)}</button>`).join('');
  picker.ontoggle = () => {
    if (!picker.open || options.childElementCount) return;
    options.innerHTML = `<section><h3>Đang mặc · ${worn.length}</h3><div class="pick-grid">${buttons(worn) || '<small>Chưa mặc trang bị.</small>'}</div></section>
      <section><div class="pick-filter"><h3>Trong túi <span class="bag-count">${bag.length}</span></h3></div><div class="pick-grid bag-items"></div></section>`;
    const list = options.querySelector('.bag-items');
    const showBag = (slot = '') => {
      const visible = bag.filter(it => !slot || it.slot === slot);
      list.innerHTML = buttons(visible) || '<small>Túi trống.</small>';
      options.querySelector('.bag-count').textContent = visible.length;
    };
    showBag();
    if (bag.length) {
      const slots = [['','Tất cả vị trí'], ...S.GEAR_SLOTS.filter(([slot]) => bag.some(it => it.slot === slot))];
      options.querySelector('.pick-filter').insertAdjacentHTML('beforeend', `<details class="bag-filter"><summary aria-label="Lọc đồ trong túi theo vị trí"><span>Tất cả vị trí</span></summary><div class="bag-filter-list">${slots.map(([slot,label]) => `<button type="button" data-slot="${slot}" aria-pressed="${!slot}">${label}<small>${slot ? bag.filter(it=>it.slot===slot).length : bag.length}</small></button>`).join('')}</div></details>`);
      const filter = options.querySelector('.bag-filter'), trigger = filter.querySelector('summary');
      filter.onclick = e => {
        const choice = e.target.closest('button[data-slot]');
        if (!choice) return;
        const slot = choice.dataset.slot;
        for (const b of filter.querySelectorAll('button')) b.setAttribute('aria-pressed', b === choice);
        trigger.firstElementChild.textContent = slotNames[slot] || 'Tất cả vị trí';
        filter.open = false; showBag(slot); trigger.focus();
      };
      filter.onkeydown = e => { if (e.key === 'Escape' && filter.open) { filter.open = false; trigger.focus(); } };
    }
  };
  options.onclick = e => {
    const button = e.target.closest('button[data-item]'); if (!button) return;
    gearTry = button.dataset.item; renderGear(); showPreview(true); view.querySelector('summary').focus();
  };
  if ($('wdUp')) $('wdUp').onclick = () => { Sound.boop(); Net.send({t:'upgradeGear', id:chosen.id}); };
  if ($('buyItemShards')) $('buyItemShards').onclick = e => {
    if (!needNet()) return;
    e.currentTarget.disabled = true;
    e.currentTarget.textContent = 'Đang mua…';
    Net.send({t:'buyItemShards', id:chosen.id});
  };
  if ($('wdGetShards')) $('wdGetShards').onclick = () => {
    navigate('shop', false, 'chests'); document.querySelector('#gearList [data-chest]')?.scrollIntoView({block:'center'});
  };
  if ($('buyItemShardsGold')) $('buyItemShardsGold').onclick = e => {
    if (!needNet()) return;
    e.currentTarget.disabled = true; e.currentTarget.textContent = 'Đang mua…';
    Net.send({t:'buyItemShards', id:chosen.id, pay:'gold'});
  };
}
$('wdUpgradeMode').onclick = () => { upgrading = true; renderGear(); showPreview(true); };
$('wdWearMode').onclick = () => { upgrading = false; renderGear(); showPreview(true); };
function renderGear() {
  renderOutfitBar();
  const wornSets = S.setBonus(myGear()).sort((a,b) => b.n/b.size - a.n/a.size);
  $('wdSetStatus').innerHTML = wornSets.map(s => {
    const full = s.n === s.size, next = S.setTiers(s.id).find(([n]) => n > s.n);
    const bonus = s.bonus ? `Đang cộng +${s.bonus.toLocaleString('vi-VN')} ${STAT_NAMES[s.stat]}` : '';
    const goal = next ? `Thêm ${next[0]-s.n} món để đạt +${next[1].toLocaleString('vi-VN')} ${STAT_NAMES[s.stat]}` : '';
    return `<div class="set-status${full ? ' complete' : ''}"><div><b>Bộ ${esc(s.name)}</b><strong>${full ? '✓ Đủ bộ' : 'Đang mặc'} · ${s.n}/${s.size}</strong></div><div class="set-pieces" aria-hidden="true">${Array.from({length:s.size},(_,i)=>i<s.n?'<i class="worn"></i>':'<i></i>').join('')}</div><small>${[bonus,goal].filter(Boolean).join(' · ')}</small>${setPerkLine(s,full)}</div>`;
  }).join('');
  $('s-gear').classList.toggle('upgrading', upgrading);
  $('wdUpgradeMode').setAttribute('aria-pressed', String(upgrading));
  $('wdWearMode').setAttribute('aria-pressed', String(!upgrading));
  $('wdUpgradeView').classList.toggle('hidden', !upgrading);
  if (upgrading) { renderUpgradeView(); $('stageName').textContent = charById(profile.char).name; return; }
  $('wdUpgradeView').replaceChildren();
  if (gearSlot === 'sets' || gearSlot === 'chests' || gearSlot === 'daily') gearSlot = 'head';
  if (!wdDragInit.done) { wdDragInit.done = true; wdDragInit(); }
  const c = charById(profile.char), worn = myGear(), set = S.gearSet(worn), shown = previewGear(), items = (wallet && wallet.items) || [];
  const slotName = (S.GEAR_SLOTS.find((s) => s[0] === gearSlot) || ['', ''])[1], cur = set[gearSlot] || null;
  const levelBadge = id => wallet?.lv?.[id] > 0 ? `<strong class="wd-lv">+${wallet.lv[id]}</strong>` : '';
  $('wdSlots').innerHTML = S.GEAR_SLOTS.map(([k, n]) => { const it = set[k]; return `<button class="wd-slot${k === gearSlot ? ' on' : ''}${it ? ' r' + it.rar : ' empty'}" data-slot="${k}">${it ? gearIconImg(it.id) + levelBadge(it.id) : '<i>+</i>'}<span>${n}</span></button>`; }).join('');
  const own = S.GEAR.filter((it) => it.slot === gearSlot && items.includes(it.id));
  $('wdSlotName').textContent = slotName; $('wdCount').textContent = wallet ? `${own.length}/${S.GEAR.filter((it) => it.slot === gearSlot).length} món đã có` : '';
  const wm = wearerMap(), lentTo = (id) => (wm[id] && wm[id] !== profile.char && !(cur && cur.id === id) ? wm[id] : null);   // worn by another character
  $('wdInv').innerHTML = !wallet ? '<p class="tiny">Đang kết nối máy chủ… Trang bị cần có mạng.</p>'
    : own.length ? own.map((it) => `<button class="wd-item r${it.rar}${cur && cur.id === it.id ? ' worn' : ''}${lentTo(it.id) ? ' lent' : ''}${gearTry === it.id ? ' on' : ''}" data-item="${it.id}">${gearIconImg(it.id)}${levelBadge(it.id)}<span>${esc(it.name)}</span>${cur && cur.id === it.id ? '<em>Đang mặc</em>' : lentTo(it.id) ? `<em class="other">${whoFace(lentTo(it.id))}${esc(charById(lentTo(it.id)).name)} mặc</em>` : ''}</button>`).join('')
    : `<div class="wd-none"><p>Bạn chưa có món nào cho ô <b>${esc(slotName)}</b>.</p><button class="pill buy" id="wdToShop">Đến cửa hàng</button></div>`;
  const selected = gearTry && S.gearById(gearTry);
  const pick = selected && selected.slot === gearSlot ? S.gearAtLv(selected, (wallet?.lv || {})[selected.id] || 0) : cur;
  if (!pick) $('wdDetail').replaceChildren();
  else {
    const isWorn = !!cur && cur.id === pick.id, lent = lentTo(pick.id);
    const lentLine = lent ? `<div class="wd-cmp who-line">${whoFace(lent)}<small><b>${esc(charById(lent).name)}</b> đang mặc món này. Mỗi món chỉ một nhân vật mặc được: mặc cho <b>${esc(c.name)}</b> thì ${esc(charById(lent).name)} không còn mặc nữa.</small></div>` : '';
    let cmp = '';
    if (!isWorn && cur) {
      const diff = {}; for (const k of Object.keys(STAT_NAMES)) { const d = (pick.mods[k] || 0) - (cur.mods[k] || 0); if (Math.abs(d) > 1e-9) diff[k] = `<em class="${d>0?'up':'dn'}">${STAT_NAMES[k]} ${cur.mods[k] || 0} → ${pick.mods[k] || 0}</em>`; }
      cmp = `<div class="wd-cmp"><small>So với <b>${esc(cur.name)}</b> đang mặc:</small><div class="mods">${Object.values(diff).join('') || '<em>Như nhau</em>'}</div></div>`;
    } else if (!isWorn) cmp = '<div class="wd-cmp"><small>Ô này đang trống — mặc vào là được cộng nguyên chỉ số của món.</small></div>';
    $('wdDetail').innerHTML = `<div class="wd-card r${pick.rar}"><div class="wd-big">${gearIconImg(pick.id)}</div><div class="gi"><b>${esc(pick.name)}${pick.lv ? ' +' + pick.lv : ''}</b><span class="rar">${S.GEAR_RARITY[pick.rar]}</span>` +
      `<div class="mods">${gearModChips(pick.mods)}</div><small>${esc(pick.desc)}</small></div></div>${cmp}` +
      lentLine + `<button class="cta ${isWorn ? 'off' : 'wear'}" id="wdAct" data-act="${isWorn ? 'off' : 'on'}">${isWorn ? 'Tháo ra' : 'Mặc cho ' + esc(c.name)}</button>`;
    $('wdAct').onclick = () => { Sound.boop(); if (isWorn) takeOff(pick); else wearItems([pick]); gearTry = null; };
  }
  renderGearStats(c, shown);
  const trying = pick && !(cur && cur.id === pick.id);
  $('stageName').innerHTML = `${esc(c.name)}<small>Sức mạnh ${S.powerOf(c.id, shown)}${trying ? ' · đang thử ' + esc(pick.name) : ''}</small>`;
  $('wdPower').innerHTML = powerLink(S.powerOf(c.id, shown));
  $('wdSlots').querySelectorAll('button').forEach((b) => { b.onclick = () => { if (performance.now() - wdDragEnd < 400) return; gearSlot = b.dataset.slot; gearTry = null; Sound.boop(); showPreview(true); renderGear(); }; });
  $('wdInv').querySelectorAll('.wd-item').forEach((b) => {
    const id = b.dataset.item;
    b.onclick = () => { if (performance.now() - wdDragEnd < 400) return; gearTry = id; Sound.boop(); showPreview(true); renderGear(); };
    b.ondblclick = () => { Sound.boop(); gearTry = null; const it = S.gearById(id); if (it) wearItems([it]); };
  });
  if ($('wdToShop')) $('wdToShop').onclick = () => navigate('shop');
}
// Shop: buy new items (they can be tried on first). Wearing and taking off happens in the wardrobe.
function renderShop() {
  const c = charById(profile.char), shown = previewGear(), set = S.gearSet(myGear());
  const gold = wallet ? wallet.gold : 0, items = (wallet && wallet.items) || [], shopWm = wearerMap();
  $('s-shop').classList.toggle('daily', gearSlot === 'daily'); paintCash();
  { const cur = $('shopCurrency'); if (cur) cur.innerHTML = `${cashIcon('gold')}<b>Vàng</b>: đồ Thường, Hiếm · ${cashIcon('gems')}<b>Kim cương</b>: mảnh, rương, bộ Sử thi, Huyền thoại`; }
  { const hint = document.querySelector('#s-shop p.shop-hint');   // the line under the title says what THIS tab is for
    if (hint) hint.innerHTML = gearSlot === 'chests' ? 'Rương cho <b>mảnh</b> của một món ngẫu nhiên, đôi khi cho hẳn một món. Rương có hai giá: trả bằng vàng <b>hoặc</b> kim cương, chọn một.'
      : gearSlot === 'sets' ? 'Mua cả bộ một lần; món đã có được trừ vào giá. Bộ có hai giá: trả bằng vàng <b>hoặc</b> kim cương, chọn một. Bấm một bộ để mặc thử.'
      : 'Bấm một món để mặc thử. Mua xong game hỏi bạn mặc cho nhân vật nào. Món thuộc <b>bộ đồ</b> không bán lẻ: gom mảnh để ghép, hoặc mua cả bộ.'; }
  { const hd = document.querySelector('#s-shop header'); if (hd && hd.offsetHeight) document.documentElement.style.setProperty('--shopH', (hd.offsetHeight - 1) + 'px'); }
  $('gearTabs').innerHTML = [['daily', 'Hôm nay'], ['chests', 'Rương'], ['sets', 'Bộ đồ']].concat(S.GEAR_SLOTS).map(([k, n]) => `<button data-slot="${k}" class="${k === gearSlot ? 'on' : ''}">${n}</button>`).join('');
  $('gearList').innerHTML = !wallet ? '<p class="tiny">Đang kết nối máy chủ… Cửa hàng cần có mạng.</p>' : S.GEAR.filter((it) => it.slot === gearSlot).map((it) => {
    const own = items.includes(it.id), on = set[it.slot] && set[it.slot].id === it.id;
    const cc = ((wallet && wallet.rules && wallet.rules.craftShards) || S.CRAFT_SHARDS || [30, 40, 50, 60])[it.rar], sh = wallet ? (wallet.sh || {})[it.id] || 0 : 0;
    const st = shardState(it), open = shopBuy === it.id && !st.maxed;
    const lentTo = own && !on && shopWm[it.id] && shopWm[it.id] !== profile.char ? shopWm[it.id] : null;
    const main = own ? `<span class="own${on ? ' mine' : lentTo ? ' lent' : ' free'}">${on ? whoFace(profile.char, 'me') + esc(c.name) + ' đang mặc' : lentTo ? whoFace(lentTo) + esc(charById(lentTo).name) + ' đang mặc' : 'Đã có · chưa ai mặc'}${st.lv ? ' · +' + st.lv : ''}</span>` : it.set || sh >= cc ? `<span class="pay-cell"><button class="pill buy shd" data-act="craft" title="Ghép bằng mảnh của chính món này" ${sh >= cc ? '' : 'disabled'}>${sh >= cc ? 'Ghép · ' : 'Mảnh '}${Math.min(sh, cc)}/${cc}</button>${sh >= cc ? '' : `<small class="pay-after short">Thiếu ${cc - sh} mảnh</small>`}</span>` : payCell(`<button class="pill buy" data-act="buy" ${gold >= it.price ? '' : 'disabled'}><i class="coin"></i>${fmtN(it.price)}</button>`, 'gold', it.price);
    const btn = `<div class="shop-acts">${main}${st.maxed ? '' : `<button class="pill sm shards-btn" data-act="shards" aria-expanded="${open}" title="Mua 10 mảnh của chính món này">Mua mảnh</button>`}</div>`;
    return `<div class="gear-item r${it.rar}${gearTry === it.id ? ' try' : ''}${open ? ' open' : ''}" data-item="${it.id}"><span class="ic">${gearIconImg(it.id)}</span>` +
      `<div class="gi"><b>${esc(it.name)}</b><span class="rar">${S.GEAR_RARITY[it.rar]}</span><div class="mods">${gearModChips(it.mods)}</div><small>${esc(it.desc)}</small></div>${btn}${open ? bagBuyBox(it, st) : ''}</div>`;
  }).join('');
  const tryIt = gearTry && S.gearById(gearTry);
  $('stageName').innerHTML = `${esc(c.name)}<small>Sức mạnh ${S.powerOf(c.id, shown)}${tryIt ? ' · đang thử ' + esc(tryIt.name) : ''}</small>`;
  $('gearTabs').querySelectorAll('button').forEach((b) => { b.onclick = () => { gearSlot = b.dataset.slot; gearTry = null; gearTrySet = null; shopBuy = null; Sound.boop(); showPreview(true); renderShop(); }; });
  if (gearSlot === 'daily') { renderDaily(c, shown); return; }
  if (gearSlot === 'chests') {   // chests: a random item you do not own yet
    const gems = wallet ? wallet.gems || 0 : 0, tot = S.GEAR.length, have = items.length, gr = (wallet && wallet.gemRules) || {}, crR = ((wallet && wallet.rules) || {}).craft || [20, 60, 150];
    const gemSources = [];
    if (gr.online > 0) gemSources.push(`thắng online +${gr.online} (${gr.onlineWinsADay} trận thắng đầu ngày với người chơi khác)`);
    if (gr.champ > 0) gemSources.push(`vô địch Giải đấu +${gr.champ} (mỗi ngày một lần)`);
    if (gr.streak7 > 0) gemSources.push(`đăng nhập ngày thứ 7 +${gr.streak7}`);
    gemSources.push('nhiệm vụ ngày', 'lên cấp');
    const wishBox = () => { const w = wallet.wish; if (!w || !w.offers || !w.offers.length) return '';
      const picked = S.gearById(w.picked);
      const cards = w.offers.map(id => {
        const it = S.gearById(id);
        if (!it) return '';
        const active = id === w.picked;
        return `<button class="wish-card r${it.rar}${active ? ' picked' : ''}" data-wish="${active ? '' : id}" aria-pressed="${active}" ${w.got ? 'disabled' : ''}>${itemShardIcon(it)}<b>${esc(it.name)}</b><small>${S.GEAR_RARITY[it.rar]}${active ? (w.got ? ' · đã nhận' : ' · đang ghim, bấm để bỏ') : w.got ? '' : ' · bấm để ghim'}</small></button>`;
      }).join('');
      const hint = w.got ? `Đã nhận ${esc(picked?.name || 'món ước')}. Danh sách mới sau ${w.daysLeft} ngày.`
        : `Ghim một món để có ${w.chance}% cơ hội nhận khi mở rương cùng độ hiếm. Bạn được đổi hoặc bỏ ghim đến khi nhận món ước.`;
      return `<div class="wish-box"><b>Danh sách ước tuần này</b><small>${hint}</small><div class="wish-row">${cards}</div></div>`;
    };
    $('gearList').innerHTML = !wallet ? '<p class="tiny">Đang kết nối máy chủ… Cửa hàng cần có mạng.</p>' : wishBox() + (wallet.chests || []).map((ch, i) => {
      const od = ch.odds.map((o, k) => o ? `<em class="r${k}">${S.GEAR_RARITY[k]} ${o}%</em>` : '').join('');
      const whole = (ch.itemOdds || []).reduce((a, b) => a + b, 0), dry = (wallet.pity || {})[ch.id] || 0, sure = ch.pity ? ch.pity - dry : 0;
      const fr = (wallet.free || {})[ch.id] || 0;
      return `<div class="gear-item chest-row r${i}" data-chest="${ch.id}"><span class="chest t${i}"><i></i>${fr ? `<u class="free-n">${fr}</u>` : ''}</span><div class="gi"><b>${esc(ch.name)}</b><div class="mods">${od}</div><small>Chủ yếu ra mảnh của một món ngẫu nhiên${whole ? `; ${whole}% ra hẳn một món` : ''}.${sure ? (sure <= 1 ? ' <b>Rương tiếp theo chắc chắn ra món.</b>' : ` Còn ${sure} rương nữa là chắc chắn ra món.`) : ''}</small></div><div class="chest-pay">` +
        (fr ? `<span class="pay-cell free-cell"><button class="pill buy freeb" data-pay="free" title="Mở rương miễn phí (còn ${fr})">Miễn phí</button><small class="pay-after">còn ${fr} rương</small></span>` : '') +
        (ch.gold ? payCell(`<button class="pill buy" data-pay="gold" ${gold >= ch.gold ? '' : 'disabled'}><i class="coin"></i>${fmtN(ch.gold)}</button>`, 'gold', ch.gold) : '') + (ch.gold && ch.gems ? '<i class="pay-or">hoặc</i>' : '') +
        (ch.gems ? payCell(`<button class="pill buy gemb" data-pay="gems" ${gems >= ch.gems ? '' : 'disabled'}><i class="gem"></i>${fmtN(ch.gems)}</button>`, 'gems', ch.gems) : '') + '</div></div>';
    }).join('') + ((wallet && wallet.rules && wallet.rules.packs) || []).map((k) => `<div class="gear-item chest-row pack-row r0" data-pack="${k.id}"><span class="shard big"></span><div class="gi"><b>${k.shards} mảnh vạn năng</b><small>Thay cho mảnh riêng của bất kỳ món nào khi nâng cấp, và để ghép món của bộ đồ.</small></div><div class="chest-pay">` +
      (k.gems ? `<button class="pill buy gemb" ${gems >= k.gems ? '' : 'disabled'}><i class="gem"></i>${k.gems}</button>` : `<button class="pill buy" ${gold >= k.gold ? '' : 'disabled'}><i class="coin"></i>${k.gold}</button>`) + '</div></div>').join('') +
      `<p class="tiny shop-hint"><span class="help-link" data-help="shards" role="button" tabindex="0">Mảnh dùng để làm gì?</span> Mỗi món có mảnh riêng. Chưa có món: gom đủ ${crR[0]} / ${crR[1]} / ${crR[2]} / ${crR[3] || 60} mảnh của nó (Thường / Hiếm / Sử thi / Huyền thoại) thì ghép được ở tab của món. Đã có món: mảnh dùng để nâng cấp chính món đó. Ra trùng món thì nhận số mảnh bằng số cần để ghép món đó. Nếu đã nâng tối đa mọi món cùng độ hiếm, bạn nhận vàng.</p>` +
      `<p class="tiny shop-hint">Bạn đang có ${have}/${tot} món. Kim cương: ${gemSources.join(', ')}.</p>`;
    $('stageName').innerHTML = `${esc(c.name)}<small>Sức mạnh ${S.powerOf(c.id, shown)}</small>`;
    document.querySelectorAll('#gearList [data-wish]').forEach((b) => { b.onclick = () => { if (b.disabled) return; Sound.boop(); Net.send({ t: 'wishPick', id: b.dataset.wish }); }; }); $('gearList').querySelectorAll('.chest-row button').forEach((b) => { b.onclick = () => { Sound.boop(); const row = b.closest('.chest-row'); if (row.dataset.pack) Net.send({ t: 'buyShards', id: row.dataset.pack }); else Net.send({ t: 'openChest', id: row.dataset.chest, pay: b.dataset.pay }); }; });
    return;
  }
  if (gearSlot === 'sets') {   // outfit sets: try a whole set on, buy the missing pieces in one go
    $('gearList').innerHTML = !wallet ? '<p class="tiny">Đang kết nối máy chủ… Cửa hàng cần có mạng.</p>' : S.GEAR_SETS.map((st) => {
      const ps = S.GEAR.filter((g) => g.set === st.id), own = ps.filter((g) => items.includes(g.id)).length, cost = Math.ceil((((wallet.rules || {}).setGems) || [60, 150, 320])[ps[0].rar] * (ps.length - own) / 6), myGems = wallet.gems || 0;
      const goldCost = Math.ceil((((wallet.rules || {}).setGold) || [])[ps[0].rar] * (ps.length - own) / 6) || 0;
      return `<div class="gear-item set-row r${ps[0].rar}${gearTrySet === st.id ? ' try' : ''}" data-set="${st.id}"><div class="gi"><b>Bộ ${esc(st.name)}</b><span class="rar">${S.GEAR_RARITY[ps[0].rar]} · có ${own}/${ps.length}</span>` +
        `<div class="set-ics">${ps.map((g) => `<span class="ic${items.includes(g.id) ? ' has' : ''}">${gearIconImg(g.id)}</span>`).join('')}</div><small>${STAT_NAMES[st.stat]}: ${S.setTiers(st.id).map((t) => 'mặc ' + t[0] + ' món +' + t[1]).join(' · ')}</small>${setPerkLine(st,false)}</div>` +
        `<div class="set-pay">` + (cost ? (goldCost ? payCell(`<button class="pill buy" data-act="buyset" data-pay="gold" ${gold >= goldCost ? '' : 'disabled'}><i class="coin"></i>${fmtN(goldCost)}</button>`, 'gold', goldCost) : '') + (goldCost ? '<i class="pay-or">hoặc</i>' : '') + payCell(`<button class="pill buy gemb" data-act="buyset" data-pay="gems" ${myGems >= cost ? '' : 'disabled'}><i class="gem"></i>${fmtN(cost)}</button>`, 'gems', cost) : '<span class="own">Đã đủ bộ</span>') + '</div></div>';
    }).join('');
    const ts = gearTrySet && S.GEAR_SETS.find((x) => x.id === gearTrySet);
    $('stageName').innerHTML = `${esc(c.name)}<small>Sức mạnh ${S.powerOf(c.id, shown)}${ts ? ' · đang thử bộ ' + esc(ts.name) : ''}</small>`;
    $('gearList').querySelectorAll('.set-row').forEach((row) => {
      const id = row.dataset.set;
      row.onclick = () => { gearTrySet = id; Sound.boop(); showPreview(true); renderShop(); };
      row.querySelectorAll('button[data-act="buyset"]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); Sound.boop(); gearTrySet = null; Net.send({ t: 'buySet', id, char: profile.char, pay: b.dataset.pay === 'gold' ? 'gold' : 'gems' }); }; });
    });
    return;
  }
  $('gearList').querySelectorAll('.gear-item').forEach((row) => {
    const id = row.dataset.item;
    row.onclick = () => { gearTry = id; Sound.boop(); showPreview(true); renderShop(); };
    row.querySelectorAll('button').forEach((b) => { b.onclick = (ev) => {
      ev.stopPropagation(); Sound.boop();
      if (b.dataset.nav) { gearSlot = 'daily'; shopBuy = null; gearTry = null; showPreview(true); renderShop(); return; }
      if (b.dataset.act === 'shards') { shopBuy = shopBuy === id ? null : id; renderShop(); return; }
      if (!needNet()) return;
      if (b.dataset.buy) { row.querySelectorAll('[data-buy]').forEach((x) => { x.disabled = true; }); Net.send({ t: 'buyItemShards', id, pay: b.dataset.buy === 'gold' ? 'gold' : 'gems' }); return; }
      gearTry = null; b.disabled = true; Net.send({ t: b.dataset.act === 'craft' ? 'craftGear' : 'buyGear', id, char: profile.char });
    }; });
    const box = row.querySelector('.bag-buy'); if (box) box.onclick = (ev) => ev.stopPropagation();
  });
}

// ================================================================ wallet beside every price, outfit bar, bag (the server owns every number; this shows them and sends requests)
// what is left after paying, or how much is missing - shown under every button that spends gold or diamonds
const cashOf = (kind) => (wallet ? (kind === 'gems' ? wallet.gems || 0 : wallet.gold || 0) : 0);
const fullN = (n) => Math.floor(+n || 0).toLocaleString('vi-VN');   // exact, with thousands dots: next to a price the player must see every coin (the top-bar chips stay short)
const cashIcon = (kind) => `<i class="${kind === 'gems' ? 'gem' : 'coin'}" role="img" aria-label="${kind === 'gems' ? 'kim cương' : 'vàng'}"></i>`;
function payAfter(kind, price) {
  const d = cashOf(kind) - price;
  return `<small class="pay-after${d < 0 ? ' short' : ''}">${d < 0 ? 'Thiếu' : 'Còn lại'} ${cashIcon(kind)}<b>${fullN(Math.abs(d))}</b></small>`;
}
const payCell = (button, kind, price) => `<span class="pay-cell">${button}${payAfter(kind, price)}</span>`;
const cashLine = () => `<div class="up-cash"><small>Bạn đang có</small><span>${cashIcon('gold')}${fullN(cashOf('gold'))}</span><span>${cashIcon('gems')}${fullN(cashOf('gems'))}</span></div>`;
let shopBuy = null;   // shop item card whose "Mua mảnh" box is open
// ================================================================ "you got it" dialog: after crafting, buying an item or a whole set, or a whole item from a chest.
// Nothing is worn by itself any more: the dialog asks, and "Mặc ngay" sends ordinary equip requests for the character in use.
// what wearing these items would do to the character in use: what is replaced, which complete-set bonus is lost, power before / after
function wearEffect(list, char) {
  const to = char || profile.char, before = myGear(to), slots = new Set(list.map((g) => g.slot)), withLv = (g) => { const lv = (wallet.lv || {})[g.id]; return lv ? g.id + '+' + lv : g.id; };
  const replaced = before.map((id) => S.gearById(id)).filter((g) => g && slots.has(g.slot) && !list.some((x) => x.id === g.id));
  const after = before.filter((id) => !slots.has(S.gearById(id).slot)).concat(list.map(withLv));
  const full = (worn) => S.setBonus(worn).filter((s) => s.n === s.size).map((s) => s.id), keep = full(after);
  const lost = full(before).filter((id) => !keep.includes(id)).map((id) => S.GEAR_SETS.find((s) => s.id === id)).filter(Boolean);
  return { replaced, lost, already: list.every((g) => before.some((id) => S.gearById(id).id === g.id)), power: [S.powerOf(to, before), S.powerOf(to, after)] };
}
// items of the list that another character wears: wearing them asks first (askMove)
function wearMoveNote(list, char) {
  const to = char || profile.char, wm = wearerMap(), taken = list.filter((g) => wm[g.id] && wm[g.id] !== to); if (!taken.length) return '';
  const from = [...new Set(taken.map((g) => wm[g.id]))].map((c) => '<b>' + esc(charById(c).name) + '</b>').join(', ');
  return `<p class="got-note warn">${list.length === 1 ? 'Món này' : '<b>' + taken.length + ' món</b>'} đang được ${from} mặc. Mỗi món chỉ một nhân vật mặc được: bấm mặc sẽ hỏi bạn có chuyển sang <b>${esc(charById(to).name)}</b> không.</p>`;
}
function wearNote(list, char) { return wearMoveNote(list, char) + wearSwapNote(list, char); }
function wearSwapNote(list, char) {
  const fx = wearEffect(list, char), who = esc(charById(char || profile.char).name), names = (a) => (a.length > 2 ? '<b>' + a.length + ' món đang mặc</b>' : a.map((g) => '<b>' + esc(g.name) + '</b>').join(' và '));
  const power = `Sức mạnh của ${who}: ${fx.power[0].toLocaleString('vi-VN')} → <b>${fx.power[1].toLocaleString('vi-VN')}</b>`;
  if (fx.lost.length) return `<p class="got-note warn">Mặc ngay sẽ thay ${names(fx.replaced)} và <b>mất thưởng đủ bộ ${fx.lost.map((s) => esc(s.name)).join(', ')}</b> đang mặc.<br>${power}</p>`;
  if (fx.replaced.length) return `<p class="got-note">Mặc ngay sẽ thay ${names(fx.replaced)}.<br>${power}</p>`;
  return `<p class="got-note">${power}</p>`;
}
// ---- small help sheets (data-help="shards" | "power" on any element opens one). Numbers come from the wallet rules / sim.js.
function showHelp(kind) {
  let el = $('uiHelpPop'); if (!el) { el = document.createElement('div'); el.id = 'uiHelpPop'; document.body.appendChild(el); }
  const R = (wallet && wallet.rules) || {}, craft = R.craftShards || S.CRAFT_SHARDS, up = S.UPGRADE_COST, rar = S.GEAR_RARITY;
  const power = kind === 'power';
  const body = power
    ? `<p><b>Sức mạnh</b> = tổng 6 chỉ số của nhân vật (Tốc độ, Bật nhảy, Lực đập, Tầm với, Khéo léo, Thể lực) × 100.</p>` +
      `<p>Trong đó đã tính đồ đang mặc, cấp nâng của đồ và thưởng bộ. Nhân vật chưa mặc gì: ${S.powerOf(profile.char, [])}.</p>` +
      `<p>Ghép trận nhanh online chọn đối thủ có Sức mạnh gần bạn nhất trong số người đang chờ.</p>`
    : `<p><b>1. Ghép món chưa có.</b> Gom đủ mảnh của đúng món đó: ${rar.map((n, i) => n + ' ' + craft[i]).join(' · ')}.</p>` +
      `<p><b>2. Nâng cấp món đã có.</b> Cũng dùng mảnh của chính món đó: lên +1 cần ${up[0]} mảnh, tăng dần tới ${up[up.length - 1]} mảnh cho +${S.GEAR_MAX_LV}.</p>` +
      `<p><b>3. Rương ra món đã có.</b> Món đó đổi thành mảnh của nó, bằng số mảnh để ghép.</p>` +
      `<p>Mảnh có từ rương, Cửa hàng hôm nay, hoặc nút “Mua mảnh” trên từng món.</p>`;
  el.className = 'chest-pop help-pop';
  el.innerHTML = `<div class="cp-card help-card" role="dialog" aria-modal="true"><b>${power ? 'Sức mạnh là gì?' : 'Mảnh dùng để làm gì?'}</b><div class="help-body">${body}</div><div class="cp-btn"><button class="pill" id="helpClose">Đã hiểu</button></div></div>`;
  const close = () => { el.className = 'chest-pop hidden'; el.replaceChildren(); document.removeEventListener('keydown', key, true); };
  const key = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); } };
  document.addEventListener('keydown', key, true);
  el.onclick = (ev) => { if (ev.target === el) close(); };
  $('helpClose').onclick = () => { Sound.boop(); close(); };
}
document.addEventListener('click', (ev) => {       // capture: a help link inside a button (home chip) does not press that button
  const h = ev.target.closest && ev.target.closest('[data-help]'); if (!h) return;
  ev.preventDefault(); ev.stopPropagation(); Sound.boop(); showHelp(h.dataset.help);
}, true);
document.addEventListener('keydown', (ev) => { const h = (ev.key === 'Enter' || ev.key === ' ') && ev.target.closest && ev.target.closest('[data-help]'); if (h) { ev.preventDefault(); ev.stopPropagation(); showHelp(h.dataset.help); } }, true);
const powerLink = (n) => `<span class="power-help" data-help="power" role="button" tabindex="0">Sức mạnh ${n}</span>`;
// o: { title, cost (html), items: [gear], set (optional set record) }
function gotPop(o) {
  const list = o.items.filter(Boolean); if (!list.length || !wallet) return;
  let el = $('gotPop'); if (!el) { el = document.createElement('div'); el.id = 'gotPop'; document.body.appendChild(el); }
  const it = list[0], slotNames = Object.fromEntries(S.GEAR_SLOTS), lv = (g) => (wallet.lv || {})[g.id] || 0;
  el.className = 'chest-pop got-pop r' + it.rar;
  const head = o.set
    ? `<div class="set-ics got-set">${list.map((g) => `<span class="ic has">${gearIconImg(g.id)}</span>`).join('')}</div><b>Bộ ${esc(o.set.name)}</b><span class="rar">${S.GEAR_RARITY[it.rar]} · ${list.length} món</span>` +
      `<p class="got-set-line">${STAT_NAMES[o.set.stat]}: ${S.setTiers(o.set.id).map((t) => 'mặc ' + t[0] + ' món +' + t[1]).join(' · ')}</p>`
    : `<div class="cp-ic">${gearIconImg(it.id)}</div><b>${esc(it.name)}${lv(it) ? ' +' + lv(it) : ''}</b><span class="rar">${S.GEAR_RARITY[it.rar]} · ${slotNames[it.slot]}</span><div class="mods">${gearModChips(S.gearAtLv(it, lv(it)).mods)}</div>`;
  // which character gets it: the one in use unless the player picks another face in the dialog; the button names the character
  let target = profile.char; const many = manyChars();
  el.innerHTML = `<div class="cp-card got-card"><small>${esc(o.title)}</small>${head}${o.cost ? `<p class="got-cost">${o.cost}</p>` : ''}` +
    `<div class="got-who"><div class="got-who-line"></div><div class="cs-host${many ? '' : ' hidden'}"></div></div><div class="got-notes"></div>` +
    `<div class="cp-btn"><button class="cta wear" id="gotWear"></button><button class="pill" id="gotLater">Để sau</button></div>` +
    `<p class="got-foot">Để sau: món nằm trong Túi đồ, vào Trang bị hoặc Túi đồ để mặc bất cứ lúc nào.</p></div>`;
  const close = () => { el.className = 'chest-pop hidden'; el.replaceChildren(); };
  const paint = () => {
    const c = charById(target);
    el.querySelector('.got-who-line').innerHTML = `<span class="who-face big me">${faceImg(target)}</span><span class="got-who-txt"><small>${many ? 'Mặc cho nhân vật nào? Bấm vào mặt để chọn.' : 'Mặc cho'}</small><b>${esc(c.name)}</b>${many && target === profile.char ? '<i>đang dùng</i>' : ''}</span>`;
    el.querySelector('.got-notes').innerHTML = wearNote(list, target);
    $('gotWear').textContent = (o.set ? 'Mặc cả bộ cho ' : 'Mặc ngay cho ') + c.name;
    if (many) mountStrip(el.querySelector('.cs-host'), target, (id) => { target = id; paint(); });
  };
  paint();
  $('gotLater').onclick = () => { Sound.boop(); close(); };
  $('gotWear').onclick = () => { Sound.boop(); wearItems(list, target, close); };
}
const costText = (n, unit) => `−${fullN(n)} ${unit === 'gems' ? cashIcon('gems') + 'kim cương' : unit === 'shards' ? '<i class="shard sp"></i>mảnh' : cashIcon('gold') + 'vàng'}`;
// the top-bar chips: exact balance when it fits, the short form (823K) when the bar is too narrow; a tap always tells the exact numbers
function paintCash() {
  const val = (chip) => (wallet ? (chip.classList.contains('gem-chip') ? wallet.gems || 0 : wallet.gold || 0) : null);
  const chips = [...document.querySelectorAll('.gold-chip')].filter((c) => c.querySelector(':scope > .coin, :scope > .gem') && c.querySelector(':scope > b'));
  const put = (chip, exact) => { const v = val(chip); chip.querySelector('b').textContent = v === null ? '…' : exact ? fullN(v) : fmtN(v); chip.title = v === null ? '' : fullN(v) + (chip.classList.contains('gem-chip') ? ' kim cương' : ' vàng'); };
  for (const chip of chips) put(chip, true);
  for (const bar of new Set(chips.map((c) => c.parentElement))) {
    if (!bar.offsetWidth) continue;                                              // not on screen: painted again when its screen opens
    const mine = chips.filter((c) => c.parentElement === bar), h2 = bar.querySelector('h2');
    const tight = bar.classList.contains('lobby-cash') ? innerWidth < 900 : bar.scrollWidth > bar.clientWidth + 1 || (h2 && h2.scrollWidth > h2.clientWidth + 1);
    if (tight) for (const chip of mine) put(chip, false);
  }
}
document.addEventListener('click', (ev) => {
  const chip = ev.target.closest && ev.target.closest('.gold-chip'); if (!chip || !wallet || !chip.querySelector(':scope > .coin, :scope > .gem')) return;
  toast('Bạn đang có', fullN(wallet.gold) + ' vàng · ' + fullN(wallet.gems || 0) + ' kim cương', 'star');
});
window.addEventListener('resize', () => { if (!session) paintCash(); });
// what the player's shards of one item can do right now. Same rule as economy.js: only the item's own shards build or upgrade it.
function shardState(it) {
  const own = wallet.items.includes(it.id), lv = (wallet.lv || {})[it.id] || 0, have = (wallet.sh || {})[it.id] || 0, maxed = own && lv >= S.GEAR_MAX_LV;
  const need = maxed ? 0 : own ? S.upgradeCost(lv, it.rar, have).need : ((wallet.rules || {}).craftShards || S.CRAFT_SHARDS)[it.rar];
  return { own, lv, have, need, maxed, ready: !maxed && have >= need, miss: maxed ? 0 : Math.max(0, need - have) };
}
const shardReadyCount = () => (wallet && wallet.items ? Object.keys(wallet.sh || {}).filter((id) => wallet.sh[id] > 0 && S.gearById(id) && shardState(S.gearById(id)).ready).length : 0);

// ---- wardrobe: which character is being dressed. Every character has its own outfit; owned items are shared by the whole account,
// and one item is worn by ONE character at a time (the server enforces it; wallet.outfits tells who wears what).   [bagui 2026-11-28]
function useChar(id) {
  if (id === profile.char || !isUnlocked(charById(id))) return false;
  profile.char = id; saveAll(); Net.profile(); return true;
}
// item id -> the character wearing it
function wearerMap() {
  const m = {}; if (!wallet || !wallet.outfits) return m;
  for (const c of S.CHARS) { const f = wallet.outfits[c.id]; if (f) for (const s in f) if (!(f[s] in m)) m[f[s]] = c.id; }
  return m;
}
const whoFace = (cid, cls) => `<span class="who-face${cls ? ' ' + cls : ''}" title="${esc(charById(cid).name)} đang mặc">${faceImg(cid)}</span>`;
const takeOff = (g, char) => { if (needNet()) Net.send({ t: 'equip', char: char || profile.char, slot: g.slot, id: null }); };
// put items on one character. Items another character wears are moved only after the player answers "Chuyển".
function wearItems(list, char, done) {
  if (!needNet()) return;
  const to = char || profile.char, m = wearerMap(), taken = list.filter((g) => m[g.id] && m[g.id] !== to);
  const send = () => { for (const g of list) { const msg = { t: 'equip', char: to, slot: g.slot, id: g.id }; if (m[g.id] && m[g.id] !== to) msg.move = true; Net.send(msg); } if (done) done(); };
  if (taken.length) askMove(taken, to, send); else send();
}
// "Món này đang được A mặc. Chuyển sang B?"  (Chuyển / Hủy)
function askMove(taken, to, yes) {
  const m = wearerMap(), from = [...new Set(taken.map((g) => m[g.id]).filter((c) => c && c !== to))], B = charById(to), one = taken.length === 1;
  if (!from.length) { yes(); return; }
  let el = $('movePop'); if (!el) { el = document.createElement('div'); el.id = 'movePop'; document.body.appendChild(el); }
  const names = from.map((c) => '<b>' + esc(charById(c).name) + '</b>').join(', '), lv = (g) => (wallet.lv || {})[g.id] || 0, lost = [];
  const full = (worn) => S.setBonus(worn).filter((s) => s.n === s.size).map((s) => s.id);
  for (const c of from) {   // a giver that loses a complete-set bonus is told so
    const before = myGear(c), gone = new Set(taken.filter((g) => m[g.id] === c).map((g) => g.id)), keep = full(before.filter((id) => !gone.has(S.gearById(id).id)));
    for (const sid of full(before)) if (!keep.includes(sid)) { const st = S.GEAR_SETS.find((s) => s.id === sid); if (st) lost.push(`<b>${esc(charById(c).name)}</b> sẽ mất thưởng đủ bộ <b>${esc(st.name)}</b>`); }
  }
  el.className = 'chest-pop move-pop';
  el.innerHTML = `<div class="cp-card move-card" role="dialog" aria-modal="true" aria-labelledby="moveQ"><small>Chuyển đồ sang nhân vật khác</small>` +
    `<div class="move-row"><span class="move-who"><span class="move-faces">${from.slice(0, 3).map((c) => `<span class="who-face big">${faceImg(c)}</span>`).join('')}</span><b>${from.map((c) => esc(charById(c).name)).join(', ')}</b></span>` +
    `<span class="move-items">${taken.slice(0, 3).map((g) => `<span class="ic r${g.rar}">${gearIconImg(g.id)}</span>`).join('')}${taken.length > 3 ? `<em>+${taken.length - 3}</em>` : ''}</span><i class="move-arrow" aria-hidden="true">→</i>` +
    `<span class="move-who"><span class="move-faces"><span class="who-face big me">${faceImg(to)}</span></span><b>${esc(B.name)}</b></span></div>` +
    `<p class="move-q" id="moveQ">${one ? 'Món này' : taken.length + ' món này'} đang được ${names} mặc. Chuyển sang <b>${esc(B.name)}</b>?</p>` +
    `<p class="move-sub">${one ? `<b>${esc(taken[0].name)}${lv(taken[0]) ? ' +' + lv(taken[0]) : ''}</b>. ` : ''}Mỗi món chỉ một nhân vật mặc được: chuyển xong thì ${from.map((c) => esc(charById(c).name)).join(', ')} không còn mặc ${one ? 'món này' : 'các món này'}.` +
    `${lost.length ? '<span class="warn">' + lost.join('. ') + '.</span>' : ''}</p>` +
    `<div class="cp-btn"><button class="cta" id="moveYes">Chuyển</button><button class="pill" id="moveNo">Hủy</button></div></div>`;
  const close = () => { el.className = 'chest-pop hidden'; el.replaceChildren(); document.removeEventListener('keydown', key); };
  const key = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); close(); } };
  document.addEventListener('keydown', key);
  el.onclick = (ev) => { if (ev.target === el) close(); };
  $('moveNo').onclick = () => { Sound.boop(); close(); };
  $('moveYes').onclick = () => { Sound.boop(); close(); yes(); };
}

// ---- the character strip (faces of the unlocked characters), used by the wardrobe, the bag and the "you got it" dialog.
// Mouse wheel and mouse drag scroll it sideways, a finger swipes it, arrows and faded edges show when it overflows, and the
// chosen face is brought to the middle. The strip element is kept between renders so its scroll position does not jump.
function stripEdges(cs) {
  const row = cs.querySelector('.cs-row'), max = row.scrollWidth - row.clientWidth;
  cs.classList.toggle('over', max > 2); cs.classList.toggle('can-l', row.scrollLeft > 2); cs.classList.toggle('can-r', row.scrollLeft < max - 2);
}
function stripCentre(cs, smooth) {
  const row = cs.querySelector('.cs-row'), on = row.querySelector('.cs-char.on'); if (!on || !row.clientWidth) return false;
  const left = Math.max(0, Math.min(row.scrollWidth - row.clientWidth, on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2));
  if (smooth && row.scrollTo) row.scrollTo({ left, behavior: 'smooth' }); else row.scrollLeft = left;
  stripEdges(cs); return true;
}
function stripWire(cs) {
  const row = cs.querySelector('.cs-row'); let drag = null, dragged = 0;
  row.addEventListener('scroll', () => stripEdges(cs), { passive: true });
  row.addEventListener('wheel', (ev) => {                            // a vertical mouse wheel moves the strip sideways
    const max = row.scrollWidth - row.clientWidth; if (max <= 2) return;
    const d = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY, px = ev.deltaMode === 1 ? d * 32 : ev.deltaMode === 2 ? d * row.clientWidth : d;
    if ((px < 0 && row.scrollLeft <= 0) || (px > 0 && row.scrollLeft >= max - 1)) return;   // at its end: the panel scrolls as usual
    ev.preventDefault(); row.scrollLeft += px;
  }, { passive: false });
  row.addEventListener('pointerdown', (ev) => { if (ev.pointerType === 'mouse' && ev.button === 0) drag = { x: ev.clientX, left: row.scrollLeft, on: false, id: ev.pointerId }; });
  row.addEventListener('pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.id) return; const dx = ev.clientX - drag.x;
    if (!drag.on) { if (Math.abs(dx) < 6) return; drag.on = true; cs.classList.add('dragging'); try { row.setPointerCapture(ev.pointerId); } catch (e) { /* pointer already gone */ } }
    row.scrollLeft = drag.left - dx;
  });
  const end = (ev) => { if (!drag || ev.pointerId !== drag.id) return; if (drag.on) { dragged = performance.now(); cs.classList.remove('dragging'); } drag = null; };
  row.addEventListener('pointerup', end); row.addEventListener('pointercancel', end);
  row.addEventListener('click', (ev) => {
    const b = ev.target.closest('.cs-char'); if (!b) return;
    if (performance.now() - dragged < 300) return;                    // the end of a drag is not a choice
    Sound.boop(); if (cs.csPick) cs.csPick(b.dataset.char);
  });
  cs.querySelectorAll('.cs-arrow').forEach((a) => { a.onclick = () => {
    Sound.boop(); const step = Math.max(120, row.clientWidth * 0.7) * (a.classList.contains('l') ? -1 : 1);
    if (row.scrollBy) row.scrollBy({ left: step, behavior: 'smooth' }); else row.scrollLeft += step;
  }; });
  if (window.ResizeObserver) new ResizeObserver(() => { if (!stripCentre(cs, false)) stripEdges(cs); }).observe(row);   // first layout, rotation, panel resize
}
function mountStrip(host, cur, onPick) {
  const mine = S.CHARS.filter(isUnlocked), key = mine.map((c) => c.id).join(',');
  let cs = host.firstElementChild;
  if (!cs || !cs.classList.contains('cs') || cs.dataset.key !== key) {
    host.innerHTML = `<div class="cs" data-key="${key}"><button type="button" class="cs-arrow l" aria-label="Xem các nhân vật phía trước">‹</button>` +
      `<div class="cs-row" role="listbox" aria-label="Chọn nhân vật để mặc đồ">${mine.map((c) => `<button type="button" class="cs-char" role="option" data-char="${c.id}" title="${esc(c.name)}"><span class="cs-face">${faceImg(c.id)}</span><small>${esc(c.name)}</small></button>`).join('')}</div>` +
      `<button type="button" class="cs-arrow r" aria-label="Xem các nhân vật phía sau">›</button></div>`;
    cs = host.firstElementChild; cs.csCur = null; stripWire(cs);
  }
  cs.csPick = onPick;
  cs.querySelectorAll('.cs-char').forEach((b) => { const on = b.dataset.char === cur; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  if (cs.csCur !== cur) { const first = cs.csCur === null; if (stripCentre(cs, !first)) cs.csCur = cur; } else stripEdges(cs);
}
const manyChars = () => S.CHARS.filter(isUnlocked).length > 1;
// "Đang mặc cho: <face> <name>" - the header that says which character the Mặc / Tháo buttons act on
function whoBarHtml(c) {
  const n = myGear(c.id).length;
  return `<div class="who-bar"><span class="who-face big me">${faceImg(c.id)}</span><div class="who-txt"><small>Đang mặc cho</small><b>${esc(c.name)}</b></div>` +
    `<span class="who-meta"><span class="power-help" data-help="power" role="button" tabindex="0">Sức mạnh <b>${S.powerOf(c.id, myGear(c.id)).toLocaleString('vi-VN')}</b></span><br>${n ? 'đang mặc ' + n + ' món' : 'chưa mặc món nào'}</span></div>`;
}
function renderOutfitBar() {
  const el = $('wdChars'); if (!el) return;
  if (!el.querySelector('.who-top')) el.innerHTML = '<div class="who-top"></div><div class="cs-host"></div><p class="tiny who-hint"></p>';
  const cur = charById(profile.char), many = manyChars(), host = el.querySelector('.cs-host');
  el.querySelector('.who-top').innerHTML = whoBarHtml(cur);
  el.querySelector('.who-hint').textContent = (many ? 'Bấm vào mặt để đổi nhân vật. ' : '') + 'Mỗi món chỉ một nhân vật mặc được.';
  host.classList.toggle('hidden', !many);
  if (many) mountStrip(host, cur.id, (id) => { if (!useChar(id)) return; gearTry = null; showPreview(true); renderGear(); });
}
// the same header on top of the bag's Trang bị tab
function renderBagWho(show) {
  let el = $('bagWho');
  if (!el) { el = document.createElement('div'); el.id = 'bagWho'; el.className = 'bag-who'; el.innerHTML = '<div class="who-top"></div><div class="cs-host"></div>'; $('bagTabs').after(el); }
  el.classList.toggle('hidden', !show); if (!show) return;
  const cur = charById(profile.char), many = manyChars(), host = el.querySelector('.cs-host');
  el.querySelector('.who-top').innerHTML = whoBarHtml(cur);
  host.classList.toggle('hidden', !many); el.classList.toggle('solo', !many);
  if (many) mountStrip(host, cur.id, (id) => { if (useChar(id)) renderBag(); });
}

// ================================================================ daily shop (Cửa hàng hôm nay): six shard offers a day, each can be bought once; the server rolls and sells them
let dailyTick = 0;
const dailyLeftMs = () => (wallet && wallet.daily ? Math.max(0, wallet.daily.resetIn - (Date.now() - wallet.daily.at)) : 0);
function dailyClock() { const m = Math.max(1, Math.ceil(dailyLeftMs() / 60000)), h = Math.floor(m / 60); return h ? `${h} giờ ${m % 60} phút` : `${m} phút`; }
const dailySlotOf = (id) => (wallet && wallet.daily ? wallet.daily.slots.findIndex((s) => s.id === id && !s.bought) : -1);
// in the bag's buy box: the way to today's shop, and whether this very item is on offer there
function dailyHint(it) {
  if (!wallet || !wallet.daily) return '';
  const i = dailySlotOf(it.id), s = i >= 0 ? wallet.daily.slots[i] : null;
  return `<div class="bag-daily"><small>${s ? `Hôm nay món này đang giảm ${s.off}%: ${s.shards} mảnh giá ${cashIcon(s.cur)}<b>${fmtN(s.price)}</b>.` : 'Cửa hàng hôm nay bán mảnh giảm giá, mỗi ngày đổi hàng một lần.'}</small><button type="button" class="pill sm" data-nav="daily">Cửa hàng hôm nay ›</button></div>`;
}
function renderDaily(c, shown) {
  const D = wallet && wallet.daily, list = $('gearList'), tryIt = gearTry && S.gearById(gearTry);
  $('stageName').innerHTML = `${esc(c.name)}<small>Sức mạnh ${S.powerOf(c.id, shown)}${tryIt ? ' · đang thử ' + esc(tryIt.name) : ''}</small>`;
  if (!wallet) { list.innerHTML = '<p class="tiny">Đang kết nối máy chủ… Cửa hàng cần có mạng.</p>'; return; }
  if (!D) { list.innerHTML = '<p class="tiny">Máy chủ này chưa có Cửa hàng hôm nay.</p>'; return; }
  const slotNames = Object.fromEntries(S.GEAR_SLOTS);
  const tile = (s, i) => {
    const it = s.id ? S.gearById(s.id) : null, rarName = S.GEAR_RARITY[s.rar];
    if (!it) return `<div class="daily-tile none r${s.rar}"><span class="ic">?</span><b>Mảnh ${rarName}</b><small>${s.chance < 100 ? `Hôm nay không có. Mảnh ${rarName} chỉ xuất hiện khoảng ${s.chance}% số ngày, mai ghé lại nhé.` : `Hôm nay không có: mọi món ${rarName} của bạn đã ở cấp cao nhất.`}</small></div>`;
    const st = shardState(it), kind = s.cur === 'gems' ? 'gems' : 'gold';
    const have = st.maxed ? 'Món này đã tối đa' : `Có <b>${st.have}/${st.need}</b><i class="pre"> mảnh</i> ${st.own ? 'để lên +' + (st.lv + 1) : 'để ghép'}`;
    const pay = s.bought ? '<span class="own">Đã mua hôm nay</span>'
      : payCell(`<button class="pill buy${kind === 'gems' ? ' gemb' : ''}" data-daily-buy="${i}" ${cashOf(kind) >= s.price && !st.maxed ? '' : 'disabled'}>${cashIcon(kind)}${fmtN(s.price)}</button>`, kind, s.price);
    return `<div class="daily-tile r${it.rar}${s.bought ? ' bought' : ''}${gearTry === it.id ? ' try' : ''}" data-item="${it.id}"><span class="daily-off">−${s.off}%</span><span class="ic">${gearIconImg(it.id)}</span>` +
      `<b>${esc(it.name)}</b><span class="rar">${rarName}<i> · ${slotNames[it.slot]}</i></span><em class="daily-n"><i class="shard sp"></i>Gói ${s.shards} mảnh</em><small class="daily-have">${have}</small>` +
      `<small class="daily-base">Giá thường <s>${fullN(Math.round(s.base))}</s></small>${pay}</div>`;
  };
  list.innerHTML = `<div class="daily-head"><b>Cửa hàng hôm nay</b><small>Đổi hàng sau <span id="dailyClock">${dailyClock()}</span></small></div>${cashLine()}<div class="daily-grid">${D.slots.map(tile).join('')}</div>` +
    `<p class="tiny shop-hint">Mỗi ô mua được một lần mỗi ngày; mảnh mua ở đây là mảnh riêng của đúng món đó. Mảnh Thường và Hiếm ngày nào cũng có, bán bằng vàng. Mảnh Sử thi và Huyền thoại hiếm khi xuất hiện, bán bằng kim cương. Bấm vào một ô để thử món lên nhân vật.</p>`;
  list.querySelectorAll('.daily-tile[data-item]').forEach((el) => { el.onclick = () => { gearTry = el.dataset.item; Sound.boop(); showPreview(true); renderShop(); }; });
  list.querySelectorAll('[data-daily-buy]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); if (!needNet()) return; Sound.boop(); b.disabled = true; Net.send({ t: 'buyDaily', slot: +b.dataset.dailyBuy }); }; });
  clearInterval(dailyTick);
  dailyTick = setInterval(() => {
    const el = $('dailyClock'); if (!el || screen !== 'shop' || gearSlot !== 'daily') { clearInterval(dailyTick); return; }
    if (dailyLeftMs() <= 0) { clearInterval(dailyTick); Net.send({ t: 'wallet' }); return; }   // a new day on the server: ask for the new offers
    el.textContent = dailyClock();
  }, 20000);
}

// ================================================================ bag (Túi đồ): everything the account owns in one place - gear and item shards - with the action each entry allows
let bagTab = 'gear', bagSlot = '', bagRar = -1, bagShardF = 'all', bagBuy = null, bagWear = '', bagWm = {};   // bagWear: filter by wearer ('' | me | free | other); bagWm: item -> wearer
function bagBuyBox(it, st) {
  const R = (wallet && wallet.rules) || {}, gems = (R.itemShardGems || S.ITEM_SHARD_PRICE)[it.rar], gold = (R.itemShardGold || S.ITEM_SHARD_GOLD || [])[it.rar] || 0, after = st.have + 10;
  const goal = after >= st.need ? (st.own ? ' · đủ để nâng lên +' + (st.lv + 1) : ' · đủ để ghép') : ' · còn thiếu ' + (st.need - after);
  return `<div class="bag-buy"><div class="bag-buy-head"><b>Mua 10 mảnh ${esc(it.name)}</b><small>Sau khi mua: ${after}/${st.need} mảnh${goal}</small></div><div class="pay-opts">` +
    (gold ? payCell(`<button class="pill buy" data-buy="gold" ${cashOf('gold') >= gold ? '' : 'disabled'}>${cashIcon('gold')}${fmtN(gold)}</button>`, 'gold', gold) : '') +
    payCell(`<button class="pill buy gemb" data-buy="gems" ${cashOf('gems') >= gems ? '' : 'disabled'}>${cashIcon('gems')}${fmtN(gems)}</button>`, 'gems', gems) +
    `</div>${gold ? '' : '<small class="bag-buy-note">Mảnh Sử thi và Huyền thoại chỉ mua bằng kim cương.</small>'}${dailyHint(it)}</div>`;
}
function bagRow(it, st, gearTab) {
  const slotName = (S.GEAR_SLOTS.find((s) => s[0] === it.slot) || ['', ''])[1], worn = wornMap()[it.slot] === it.id, open = bagBuy === it.id && !st.maxed;
  const other = gearTab && st.own && !worn && bagWm[it.id] && bagWm[it.id] !== profile.char ? bagWm[it.id] : null;   // another character wears it
  const goal = st.maxed ? `Đã tối đa${st.have ? ' · dư ' + st.have + ' mảnh' : ''}` : `<b>${st.have}/${st.need}</b> mảnh để ${st.own ? 'lên +' + (st.lv + 1) : 'ghép'}`;
  const state = st.maxed ? '' : st.ready ? '<em class="bag-ok">Đủ mảnh</em>' : `<em class="bag-miss">Thiếu ${st.miss}</em>`;
  const acts = [];
  if (gearTab) acts.push(worn ? '<button class="pill off" data-act="wear">Tháo</button>' : '<button class="pill wear" data-act="wear">Mặc</button>');
  if (!st.maxed) {
    if (st.ready) acts.push(st.own ? `<button class="pill buy" data-act="up">Nâng lên +${st.lv + 1}</button>` : `<button class="pill buy shd" data-act="craft">Ghép món</button>`);
    acts.push(`<button class="pill${st.ready ? '' : ' buy gemb'}" data-act="shards" aria-expanded="${open}">${st.ready ? 'Mua thêm mảnh' : 'Mua mảnh'}</button>`);
  }
  return `<div class="bag-row r${it.rar}${st.ready ? ' ready' : ''}${open ? ' open' : ''}${gearTab && worn ? ' mine' : other ? ' lent' : ''}" data-item="${it.id}">` +
    `<span class="ic">${gearTab ? gearIconImg(it.id) + (st.lv ? `<strong class="wd-lv">+${st.lv}</strong>` : '') + (worn ? whoFace(profile.char, 'me') : other ? whoFace(other) : '') : itemShardIcon(it)}</span>` +
    `<div class="bag-main"><div class="bag-name"><b>${esc(it.name)}${st.own && st.lv ? ' +' + st.lv : ''}</b><span class="rar">${S.GEAR_RARITY[it.rar]} · ${slotName}</span>` +
    (gearTab ? '' : `<span class="bag-has${st.own ? ' own' : ''}">${st.own ? 'Đã có món' : 'Chưa có món'}</span>`) +
    (!gearTab ? '' : worn ? `<em class="bag-worn">${esc(charById(profile.char).name)} đang mặc</em>` : other ? `<em class="bag-worn other">${esc(charById(other).name)} đang mặc</em>` : '<span class="bag-free">Chưa ai mặc</span>') + `</div>` +
    (gearTab ? `<div class="mods">${gearModChips(S.gearAtLv(it, st.lv).mods)}</div>` : '') +
    (st.maxed ? `<div class="bag-prog max"><em class="bag-max">Tối đa +${S.GEAR_MAX_LV}</em>${st.have ? `<small>dư ${st.have} mảnh</small>` : ''}</div></div>`
      : `<div class="bag-prog"><div class="q-bar"><i style="width:${Math.min(100, Math.round(st.have / st.need * 100))}%"></i></div><small>${goal}</small>${state}</div></div>`) +
    `<div class="bag-acts">${acts.join('')}</div>${open ? bagBuyBox(it, st) : ''}</div>`;
}
function renderBag() {
  paintCash();
  const list = $('bagList'), tabs = $('bagTabs'), filters = $('bagFilters');
  if (!wallet || !wallet.items) { tabs.replaceChildren(); filters.replaceChildren(); if ($('bagWho')) $('bagWho').classList.add('hidden'); list.innerHTML = '<p class="tiny">Đang kết nối máy chủ… Túi đồ cần có mạng.</p>'; return; }
  const slotIdx = Object.fromEntries(S.GEAR_SLOTS.map((s, i) => [s[0], i])), cur = wornMap(); bagWm = wearerMap();
  const wearState = (it) => (cur[it.slot] === it.id ? 'me' : bagWm[it.id] && bagWm[it.id] !== profile.char ? 'other' : 'free'), wearRank = { me: 0, free: 1, other: 2 }, wearIdx = (it) => S.CHARS.findIndex((c) => c.id === bagWm[it.id]);
  const owned = wallet.items.map(S.gearById).filter(Boolean), stacks = Object.keys(wallet.sh || {}).filter((id) => wallet.sh[id] > 0).map(S.gearById).filter(Boolean);
  const states = new Map(); const stOf = (it) => { let s = states.get(it.id); if (!s) states.set(it.id, s = shardState(it)); return s; };
  const nReady = stacks.filter((it) => stOf(it).ready).length;
  tabs.innerHTML = `<button type="button" data-tab="gear" class="${bagTab === 'gear' ? 'on' : ''}">Trang bị<small>${owned.length}</small></button>` +
    `<button type="button" data-tab="shards" class="${bagTab === 'shards' ? 'on' : ''}">Mảnh<small>${stacks.length}</small>${nReady ? `<em title="Số món đủ mảnh">${nReady}</em>` : ''}</button>`;
  tabs.querySelectorAll('button').forEach((b) => { b.onclick = () => { if (bagTab === b.dataset.tab) return; bagTab = b.dataset.tab; bagBuy = null; Sound.boop(); renderBag(); const sc = $('bagList').closest('.panel-body') || $('bagList').closest('.panel'); if (sc) sc.scrollTop = 0; }; });
  const chip = (group, value, label, n, on, cls) => `<button type="button" data-f="${group}" data-v="${value}" class="${cls || ''}${on ? ' on' : ''}">${label}<small>${n}</small></button>`;
  let rows = [], note = '', empty = '';
  renderBagWho(bagTab === 'gear' && owned.length > 0);
  if (bagTab === 'gear') {
    if (bagSlot && !owned.some((it) => it.slot === bagSlot)) bagSlot = '';
    if (bagRar >= 0 && !owned.some((it) => it.rar === bagRar)) bagRar = -1;
    const bySlot = owned.filter((it) => bagRar < 0 || it.rar === bagRar), byRar = owned.filter((it) => !bagSlot || it.slot === bagSlot);
    filters.innerHTML = !owned.length ? '' : `<div class="bag-chips" aria-label="Lọc theo vị trí">${chip('slot', '', 'Mọi vị trí', bySlot.length, !bagSlot)}${S.GEAR_SLOTS.filter(([k]) => owned.some((it) => it.slot === k)).map(([k, n]) => chip('slot', k, n, bySlot.filter((it) => it.slot === k).length, bagSlot === k)).join('')}</div>` +
      `<div class="bag-chips" aria-label="Lọc theo độ hiếm">${chip('rar', -1, 'Mọi độ hiếm', byRar.length, bagRar < 0)}${S.GEAR_RARITY.map((n, k) => (owned.some((it) => it.rar === k) ? chip('rar', k, n, byRar.filter((it) => it.rar === k).length, bagRar === k, 'r' + k) : '')).join('')}</div>`;
    const base = owned.filter((it) => (!bagSlot || it.slot === bagSlot) && (bagRar < 0 || it.rar === bagRar)), nWear = { me: 0, free: 0, other: 0 }; for (const it of base) nWear[wearState(it)]++;
    if (bagWear && !nWear[bagWear]) bagWear = '';
    if (owned.length && owned.some((it) => wearState(it) !== 'free')) filters.innerHTML += `<div class="bag-chips" aria-label="Lọc theo người mặc">${chip('who', '', 'Tất cả', base.length, !bagWear)}${chip('who', 'me', esc(charById(profile.char).name) + ' đang mặc', nWear.me, bagWear === 'me')}${chip('who', 'free', 'Chưa ai mặc', nWear.free, bagWear === 'free')}${chip('who', 'other', 'Nhân vật khác mặc', nWear.other, bagWear === 'other')}</div>`;
    rows = base.filter((it) => !bagWear || wearState(it) === bagWear)
      .sort((a, b) => wearRank[wearState(a)] - wearRank[wearState(b)] || wearIdx(a) - wearIdx(b) || b.rar - a.rar || stOf(b).lv - stOf(a).lv || slotIdx[a.slot] - slotIdx[b.slot] || a.name.localeCompare(b.name, 'vi'));
    note = 'Mỗi món chỉ <b>một nhân vật</b> mặc được. Mặt nhỏ trên món cho biết ai đang mặc.';
    empty = owned.length ? '<p>Không có món nào khớp bộ lọc.</p>' : '<p>Bạn chưa có món trang bị nào.</p><button class="pill buy" data-nav="shop">Đến cửa hàng</button>';
  } else {
    const groups = { all: stacks, ready: stacks.filter((it) => stOf(it).ready), craft: stacks.filter((it) => !stOf(it).own), up: stacks.filter((it) => stOf(it).own) };
    if (!groups[bagShardF] || (bagShardF !== 'all' && !groups[bagShardF].length)) bagShardF = 'all';
    filters.innerHTML = !stacks.length ? '' : `<div class="bag-chips" aria-label="Lọc mảnh">${chip('sh', 'all', 'Tất cả', stacks.length, bagShardF === 'all')}${chip('sh', 'ready', 'Đủ mảnh', groups.ready.length, bagShardF === 'ready')}${chip('sh', 'craft', 'Chưa có món', groups.craft.length, bagShardF === 'craft')}${chip('sh', 'up', 'Đã có món', groups.up.length, bagShardF === 'up')}</div>`;
    const rank = (it) => { const s = stOf(it); return s.maxed ? 3 : s.ready ? 0 : 1; };
    rows = groups[bagShardF].slice().sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 ? stOf(b).have / stOf(b).need - stOf(a).have / stOf(a).need : 0) || b.rar - a.rar || a.name.localeCompare(b.name, 'vi'));
    note = 'Mảnh của món nào chỉ dùng cho chính món đó: chưa có món thì gom đủ để <b>ghép</b>, có rồi thì để <b>nâng cấp</b>. Món đủ mảnh xếp lên đầu. <span class="help-link" data-help="shards" role="button" tabindex="0">Mảnh dùng để làm gì?</span>';
    empty = '<p>Bạn chưa có mảnh nào. Mảnh ra từ rương; ở tab Trang bị bạn có thể mua thẳng mảnh cho món đã có.</p><p><span class="help-link" data-help="shards" role="button" tabindex="0">Mảnh dùng để làm gì?</span></p><button class="pill buy" data-nav="chests">Mở rương</button>';
  }
  if (bagBuy && !rows.some((it) => it.id === bagBuy)) bagBuy = null;
  filters.querySelectorAll('button').forEach((b) => { b.onclick = () => { const v = b.dataset.v; if (b.dataset.f === 'slot') bagSlot = v; else if (b.dataset.f === 'rar') bagRar = +v; else if (b.dataset.f === 'who') bagWear = v; else bagShardF = v; bagBuy = null; Sound.boop(); renderBag(); }; });
  list.innerHTML = rows.length ? `<p class="tiny bag-note">${note}</p><div class="bag-list">${rows.map((it) => bagRow(it, stOf(it), bagTab === 'gear')).join('')}</div>` : `<div class="wd-none bag-empty">${empty}</div>`;
  list.onclick = (ev) => {
    const b = ev.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.nav) { navigate('shop', false, b.dataset.nav === 'chests' ? 'chests' : b.dataset.nav === 'daily' ? 'daily' : undefined); return; }
    const row = b.closest('.bag-row'), it = row && S.gearById(row.dataset.item); if (!it) return;
    Sound.boop();
    if (b.dataset.act === 'shards') { bagBuy = bagBuy === it.id ? null : it.id; renderBag(); return; }
    if (!needNet()) return;
    if (b.dataset.buy) { row.querySelectorAll('[data-buy]').forEach((x) => { x.disabled = true; }); Net.send({ t: 'buyItemShards', id: it.id, pay: b.dataset.buy === 'gold' ? 'gold' : 'gems' }); }
    else if (b.dataset.act === 'craft') { b.disabled = true; Net.send({ t: 'craftGear', id: it.id, char: profile.char }); }
    else if (b.dataset.act === 'up') { b.disabled = true; Net.send({ t: 'upgradeGear', id: it.id }); }
    else if (b.dataset.act === 'wear') { if (wornMap()[it.slot] === it.id) takeOff(it); else wearItems([it]); }
  };
  if (bagBuy) list.querySelector('.bag-row.open')?.scrollIntoView({ block: 'nearest' });
}

// ================================================================ economy (the server owns every number; the client only shows them)
// chest opened: show what came out, with a button to wear it at once
// level progress on the end-of-match screen
function overLevel() { const el = $('overLevel'); if (!el) return; if (!wallet) { el.innerHTML = ''; return; }
  const p = S.clamp((wallet.xp - wallet.levelAt) / Math.max(1, wallet.levelNext - wallet.levelAt), 0, 1), nx = (wallet.levelRewards || [])[0];
  el.innerHTML = `<b>Cấp ${wallet.level}</b><div class="q-bar lvl-bar"><i style="width:${Math.round(p * 100)}%"></i></div><small>${nx ? `Cấp ${nx.level}: <i class="coin"></i>${nx.gold} <i class="gem"></i>${nx.gems}${nx.chest ? ' + rương' : ''}` : ''}</small>`; }
function chestPop(ch) {
  const it = S.gearById(ch.item); if (!it) { if (ch.gold) toast('Rương', '+' + ch.gold + ' vàng', 'check', 'Mọi món loại này đã ở cấp cao nhất'); return; }
  if (ch.kind !== 'shards' && !ch.dup) { gotPop({ title: 'Rương cho bạn một món mới', items: [it] }); return; }   // a whole new item: the same dialog as after buying or crafting
  let el = $('chestPop'); if (!el) { el = document.createElement('div'); el.id = 'chestPop'; document.body.appendChild(el); }
  el.className = 'chest-pop r' + it.rar;
  // three results: shards of an item (same icon as on the upgrade screen), an item already owned turned into shards, a new item
  const part = ch.kind === 'shards', conv = !part && ch.dup, rarName = S.GEAR_RARITY[it.rar];
  const progress = ch.owned ? 'Dùng để nâng cấp chính món này trong Trang bị.' : ch.have >= ch.craft ? `Đã đủ ${ch.craft} mảnh: ghép được món này trong Túi đồ.` : `Đang có ${ch.have}/${ch.craft} mảnh. Đủ ${ch.craft} thì ghép được món này trong Túi đồ.`;
  el.innerHTML = part
    ? `<div class="cp-card cp-shards"><small>Bạn nhận được mảnh</small><div class="cp-shard">${itemShardIcon(it)}<em>×${ch.shards}</em></div><b>${ch.shards} mảnh ${esc(it.name)}</b><span class="rar">Mảnh ${rarName}${ch.owned ? ' · món bạn đã có' : ' · bạn chưa có món này'}</span><p class="cp-dup"><small>${progress}</small></p><div class="cp-btn"><button class="cta" id="cpClose">Nhận mảnh</button></div></div>`
    : conv
    ? `<div class="cp-card cp-shards"><small>Ra món bạn đã có → đổi thành mảnh</small><div class="cp-conv"><span class="cp-had">${gearIconImg(it.id)}<u>Đã có</u></span><i>→</i><div class="cp-shard">${itemShardIcon(it)}<em>×${ch.shards}</em></div></div><b>${ch.shards} mảnh ${esc(it.name)}</b><span class="rar">${rarName}</span><p class="cp-dup"><small>Dùng để nâng cấp chính món này trong Trang bị.</small></p><div class="cp-btn"><button class="cta" id="cpClose">Nhận mảnh</button></div></div>`
    : `<div class="cp-card"><small>Bạn nhận được món mới</small><div class="cp-ic">${gearIconImg(it.id)}</div><b>${esc(it.name)}</b><span class="rar">${rarName}</span><div class="mods">${gearModChips(it.mods)}</div><div class="cp-btn"><button class="cta" id="cpWear">Mặc ngay</button><button class="pill" id="cpClose">Đóng</button></div></div>`;
  const close = () => { el.className = 'chest-pop hidden'; };
  $('cpClose').onclick = () => { Sound.boop(); close(); };
  if ($('cpWear')) $('cpWear').onclick = () => { Sound.boop(); Net.send({ t: 'equip', char: profile.char, slot: it.slot, id: it.id }); close(); };
}
function renderMatchRewards() {
  const el = $('overRewards');
  el.classList.toggle('hidden', session.me < 0);
  if (session.me < 0) return;
  const grant = session.reward;
  const parts = [];
  const amount = (value, unit) => value > 0 ? '+' + '\u00a0' + fmtN(value) + ' ' + unit : '';
  const line = (title, values) => {
    const items = values.filter(Boolean);
    return items.length ? '<b>' + esc(title) + '</b><p>' + items.map(esc).join(' · ') + '</p>' : '';
  };
  if (grant) {
    parts.push(line('Thưởng trận này', [amount(grant.gold, 'vàng'), amount(grant.xp, 'kinh nghiệm'), amount(grant.gems - (grant.levelGems || 0), 'kim cương')]));
    if (grant.levelUp) {
      const chests = (grant.levelChests || []).map(id => wallet.chests.find(c => c.id === id)?.name || 'Rương miễn phí');
      const venues = S.VENUES.filter((v, i) => i >= 6 && venueLevel(i) > wallet.level - grant.levelUp && venueLevel(i) <= wallet.level);
      parts.push(line('Lên cấp ' + wallet.level, [amount(grant.levelGold, 'vàng'), amount(grant.levelGems, 'kim cương'), ...chests.map(name => name + ' (mở ở Cửa hàng)'), ...venues.map(v => 'Mở sân ' + v.name)]));
    }
    if (!parts.some(Boolean)) parts.push('<b>Trận này không có thưởng</b>');
    if (grant.why) parts.push('<small>' + esc(grant.why) + '</small>');
  } else {
    parts.push('<b>Thưởng trận này</b><p>' + (Net.ok && !session.rewardDisconnected ? 'Đang tính phần thưởng…' : 'Chưa nhận được xác nhận thưởng từ máy chủ.') + '</p>');
  }
  el.innerHTML = parts.join('');
}
function onWallet(msg) {
  store.set('sp.level', msg.level || 1);
  wallet = { gold: msg.gold, owned: msg.owned, prices: msg.prices, login: msg.login, quests: msg.quests, localLeft: msg.localLeft, localXpLeft: msg.localXpLeft || 0, pity: msg.pity || {}, wish: msg.wish || null, items: msg.items || [], equip: msg.equip || {}, outfits: msg.outfits || null, level: msg.level || 1, xp: msg.xp || 0, levelAt: msg.levelAt || 0, levelNext: msg.levelNext || 40, gems: msg.gems || 0, shards: msg.shards || 0, sh: msg.sh || {}, lv: msg.lv || {}, daily: msg.daily ? Object.assign({ at: Date.now() }, msg.daily) : null, rules: msg.rules || {}, chests: msg.chests || [], gemRules: msg.gemRules || {}, free: msg.freeChests || {}, levelRewards: msg.levelRewards || [] };
  document.querySelectorAll('.gemN').forEach((b) => { b.textContent = fmtN(wallet.gems); }); document.querySelectorAll('.goldN').forEach((b) => { b.textContent = fmtN(wallet.gold); }); document.querySelectorAll('.shardN').forEach((b) => { b.textContent = fmtN(wallet.shards); });
  wallet.levelReceipts = msg.levelReceipts || [];
  if (msg.note) {
    const note = msg.note;
    if (note.ok) {
      Sound.ach();
      if (note.itemShards) toast(S.gearById(note.item).name, '−' + note.spent + (note.pay === 'gold' ? ' vàng' : ' kim cương'), 'check', 'Đã nhận ' + note.itemShards + ' mảnh riêng');
      else if (note.shards) toast('Đã nhận mảnh vạn năng', '+' + note.shards + ' mảnh', 'check');
      else if (note.set) {
        const set = S.GEAR_SETS.find((s) => s.id === note.set);
        gotPop({ title: 'Đã mua bộ trang phục', set: set || { name: note.set, id: note.set, stat: 'spd' }, cost: costText(note.spent, note.pay === 'gold' ? 'gold' : 'gems'), items: S.GEAR.filter((g) => g.set === note.set) });
      } else if (note.spent) gotPop({ title: 'Ghép thành công', cost: costText(note.spent, 'shards'), items: [S.gearById(note.item)] });
      else toast(note.why, '', 'check');
    } else toast(note.why, '', 'lock');
  }
  store.set('sp.wallet', wallet);
  if (!isUnlocked(charById(profile.char))) { profile.char = 'cat'; saveAll(); Net.profile(); }
  const g = msg.grant;
  // Local results and manual claims get one ordered grant reply each. Online results
  // arrive unsolicited, before the final score; only match grants carry an XP field.
  const onlineGrant = g && session?.kind === 'online' && g.xp !== undefined;
  const request = g && !onlineGrant ? Net.grantRequests.shift() : null;
  if (onlineGrant || request?.match) {
    if (onlineGrant || session === request.match) {
      session.reward = g;
      if (session.over) renderMatchRewards();
      if (g.gold || g.gems || g.xp) Sound.ach();
    }
  } else if (g) {
    if (g.gold > 0) { Sound.ach(); toast(g.why || 'Nhận thưởng', '+' + g.gold + ' vàng', 'star'); }
    if (g.gems > 0) toast(g.why || 'Nhận thưởng', '+' + g.gems + ' kim cương', 'star');
    if (!g.gold && !g.gems && g.why && screen === 'rewards') toast(g.why, '', 'clock');
  }
  overLevel();
  const ch = msg.chest; if (ch && ch.ok) { Sound.ach(); chestPop(ch); } else if (ch) toast(ch.why, '', 'lock');
  const b = msg.bought;
  if (b && b.ok) { profile.char = b.char; infoChar = b.char; saveAll(); Net.profile(); Sound.ach(); toast(charById(b.char).name, '−' + b.spent + ' vàng', 'check', 'Đã mở khóa nhân vật'); showPreview(true); }
  else if (b) toast(b.why, '', 'lock');
  const bg = msg.boughtGear;
  if (bg && bg.ok) { Sound.ach(); gotPop({ title: 'Đã mua', cost: costText(bg.spent, 'gold'), items: [S.gearById(bg.item)] }); } else if (bg) toast(bg.why, '', 'lock');
  { const no = msg.equipNo, g = no && no.taken ? S.gearById(no.item) : null;   // the item is on another character and this client did not know: ask now
    if (g) askMove([g], no.char, () => Net.send({ t: 'equip', char: no.char, slot: g.slot, id: g.id, move: true })); }
  renderWallet();
}
function renderWallet() {
  $('homeGold').textContent = wallet ? fmtN(wallet.gold) : '…'; paintCash();
  { const n = shardReadyCount(), dot = $('bagDot'); if (dot) { dot.textContent = n; dot.classList.toggle('hidden', !n); } }
  if (screen === 'bag') renderBag();
  const n = wallet ? (wallet.login.can ? 1 : 0) + wallet.quests.filter((q) => q.prog >= q.goal && !q.claimed).length : 0;
  $('rewardDot').textContent = n; $('rewardDot').classList.toggle('hidden', !n); $('rewardsBtn').classList.toggle('can', !!n);
  if (screen === 'rewards') renderRewards();
  if (screen === 'chars') renderChars();
  if (screen === 'gear') { renderGear(); showPreview(true); }
  if (screen === 'shop') { renderShop(); showPreview(true); }
  if (screen === 'home') { const c = charById(profile.char); $('homeChar').innerHTML = esc(c.name) + ' · Cấp ' + ((wallet && wallet.level) || 1) + ' · ' + powerLink(S.powerOf(c.id, myGear()));
    const sig = c.id + ':' + myGear().join(','); if (preview && !session && preview.gearSig !== sig) showPreview(true); }
}
function renderRewards() {
  const el = $('rewardsBody');
  if (!wallet) { el.innerHTML = '<p class="tiny">Đang kết nối máy chủ… Vàng và nhiệm vụ cần có mạng.</p>'; return; }
  const L = wallet.login, done = L.can ? L.streak - 1 : L.streak;
  const days = L.rewards.map((r, i) => `<div class="login-day${i < done ? ' done' : ''}${L.can && i === L.streak - 1 ? ' now' : ''}"><small>Ngày ${i + 1}</small><b><i class="coin"></i>${r}</b></div>`).join('');
  const quests = wallet.quests.map((q) => {
    const ok = q.prog >= q.goal;
    return `<div class="quest"><div class="q-main"><b>${esc(q.name)}</b><div class="q-bar"><i style="width:${Math.round(q.prog / q.goal * 100)}%"></i></div><small>${q.prog}/${q.goal}</small></div>` +
      `<button class="pill q-btn${q.claimed ? ' done' : ok ? ' can' : ''}" data-quest="${q.id}" ${ok && !q.claimed ? '' : 'disabled'}>${q.claimed ? 'Đã nhận' : (ok ? '<span class="q-get">Nhận</span>' : '') + '<span class="q-amt">' + (q.reward ? `<i class="coin"></i>${q.reward}` : '') + (q.reward && q.gems ? ' ' : '') + (q.gems ? `<i class="gem"></i>${q.gems}` : '') + '</span>'}</button></div>`;
  }).join('');
  const receipts = wallet.levelReceipts || [];
  const unopened = Object.values(wallet.free || {}).reduce((n,count)=>n+count,0);
  const chestName = id => wallet.chests.find(ch=>ch.id===id)?.name || 'Rương';
  const history = receipts.map(r=>`<li><b>Cấp ${r.level}</b> · ${fmtN(r.gold)} vàng · ${fmtN(r.gems)} kim cương${r.chest ? ' · 1 ' + esc(chestName(r.chest)) : ''}</li>`).join('');
  el.innerHTML =
    `<h3>Quà lên cấp</h3><div class="lvl-box"><p>Vàng và kim cương tự cộng vào ví. Rương miễn phí chờ bạn mở ở Cửa hàng.</p>${history ? `<details open><summary>Quà đã nhận gần đây</summary><ul>${history}</ul></details>` : ''}<p>Rương miễn phí chưa mở: <b>${unopened}</b></p>${unopened ? '<button class="pill buy" id="rewardChests">Đến mở rương</button>' : ''}</div>` +
    `<h3>Cấp ${wallet.level}</h3><div class="lvl-box"><div class="q-bar lvl-bar"><i style="width:${Math.round(S.clamp((wallet.xp - wallet.levelAt) / Math.max(1, wallet.levelNext - wallet.levelAt), 0, 1) * 100)}%"></i></div><small>${wallet.xp - wallet.levelAt}/${wallet.levelNext - wallet.levelAt} kinh nghiệm · đánh xong trận nào cũng được cộng</small>` +
    `<div class="lvl-row">${(wallet.levelRewards || []).map((r) => `<div class="lvl-card${r.chest ? ' has' : ''}"><small>Cấp ${r.level}</small><span class="lvl-slot">${r.chest ? `<span class="chest t${+r.chest[1]} mini"><i></i></span>` : '<em></em>'}</span><b><i class="coin"></i>${r.gold}</b><b><i class="gem"></i>${r.gems}</b><small class="lvl-map">${(S.VENUES.find((v, i) => i >= 6 && venueLevel(i) === r.level) || { name: '' }).name}</small></div>`).join('')}</div><small>Mỗi cấp từ 2 đến 10 mở thêm một sân đấu (tên sân ghi dưới mỗi ô).</small></div>` +
    `<h3>Quà đăng nhập</h3><div class="login-row">${days}</div>` +
    `<button class="cta" id="loginClaim" ${L.can ? '' : 'disabled'}>${L.can ? `Nhận quà ngày ${L.streak} · ${L.reward} vàng` : 'Hôm nay đã nhận · mai quay lại nhé'}</button>` +
    `<h3>Nhiệm vụ hôm nay</h3>${quests}` +
    `<p class="tiny">Thắng bot: 30–120 vàng tuỳ độ khó · thắng online: 80 vàng + ${(wallet.gemRules || {}).online || 5} kim cương (${(wallet.gemRules || {}).onlineWinsADay || 6} trận đầu mỗi ngày). Xong cả ${wallet.quests.length} nhiệm vụ: +${(wallet.gemRules || {}).allQuests || 6} kim cương. Đấu bot hôm nay còn nhận được: ${wallet.localLeft} vàng, ${wallet.localXpLeft} kinh nghiệm.</p>`;
  { const kids = [...el.children], i = kids.findIndex((n) => n.tagName === 'H3' && n.textContent === 'Quà đăng nhập'); if (i > 0) el.prepend(...kids.slice(i)); }   // login gift + quests first, level rewards after
  $('loginClaim').onclick = () => { Sound.boop(); Net.send({ t: 'claimLogin' }); };
  if ($('rewardChests')) $('rewardChests').onclick = () => navigate('shop', false, 'chests');
  el.querySelectorAll('[data-quest]').forEach((b) => { b.onclick = () => { Sound.boop(); Net.send({ t: 'claimQuest', id: b.dataset.quest }); }; });
}

// ================================================================ events
const LABELS = { perfect: ['Perfect!', 'perfect'], good: ['Tốt', 'good'], late: ['Muộn!', 'bad'], early: ['Sớm!', 'bad'], smash: ['ĐẬP!', 'smash'], save: ['Cứu!', 'good'] };
function handleEvent(e) {
  const m = session.m, me = session.me;
  switch (e.type) {
    case 'hit': {
      session.windupInput = null;
      if (session.models[e.i]) {
        const md = session.models[e.i];
        md.checkAt = { x: e.x, y: e.y, z: e.z };
        if (matchClipsEnabled) md.strokeEvent = { ...e, receivedClock: m.clock, athleteX: m.athletes[e.i].x, athleteZ: m.athletes[e.i].z };
        session.serveVisual=null;
        if (md.matchClip==='serveHold' && md.serveAddress && (e.shot==='serveShort' || e.shot==='serveHigh')) {
          const tossed = md.serveToss && md.serveToss.swing && !md.serveToss.swing.still ? md.serveToss : null;   // serve3: drop - the hit happens in the contact pose of the swing
          if (tossed) { serveSwingApply(md.model, tossed.swing, tossed.swing.t); md.model.arm.updateMatrixWorld(true); }
          const at=md.model.wrist.localToWorld(new THREE.Vector3(0,-.71,0));
          session.serveVisual={offset:at.clone().sub(new THREE.Vector3(e.x,e.y+.05,e.z)),time:m.clock};
          md.serveRelease={time:m.clock,high:e.shot==='serveHigh',joints:[md.model.arm,md.model.armEl,md.model.wrist].map(n=>n.quaternion.clone()),
            free:[md.model.free.quaternion.clone(),md.model.freeEl.quaternion.clone()],mv:md.serveSetup?md.serveSetup.mv:[0,0,0],chest:md.model.rig.chest.quaternion.clone(),head:md.model.head.quaternion.clone(),headY:md.model.head.rotation.y, swing: tossed ? tossed.swing : null};   // A8
          md.serveToss = null;
          md.checkAt={x:at.x,y:at.y,z:at.z};
        } else md.serveRelease=null;
        if (matchClipsEnabled && session.kind !== 'local') md.evSwingStart = e.c !== undefined && session.simNow !== undefined ? clamp(session.simNow - e.c, 0, 0.1) : 0;
      }
      const p = clamp(e.speed / 30, 0, 1);
      if (e.shot === 'smash') { Sound.smash(); excite = Math.min(1, excite + 0.4); camShake = Math.max(camShake, e.i === me ? 0.22 : 0.12) * (0.6 + 0.4 * clamp(e.q, 0, 1)); } else Sound.hit(p);
      if (e.label && (e.i === me || e.label === 'smash' || (me < 0 && e.label === 'perfect'))) {
        const [t, c] = LABELS[e.label]; popup(t, c, { x: e.x, y: e.y + 0.6, z: e.z });
        if (e.label === 'perfect' && e.i === me) Sound.perfect();
      }
      m.rally = (m.rally || 0) + 1;
      trailPts.length = 0;
      break;
    }
    case 'toss': {   // serve3: drop - the server let go of the shuttle; the hit follows e.d seconds later
      const md = session.models[e.i];
      if (md && matchClipsEnabled) serveTossBegin(md, m, e.c !== undefined ? e.c : m.clock, e.d || .18, !e.short, false);   // serve4. keeps a drop predicted from my own key
      break;
    }
    case 'swing': if (e.i === me) Sound.whoosh(); break;
    case 'jump': if (e.i === me) Sound.jump(); break;
    case 'net': Sound.net(); break;
    case 'setPerk': { const a = m.athletes[e.i], perk = S.SET_PERKS[e.kind]; if (a && perk) popup(perk.name, 'good', {x:a.x,y:2.15,z:a.z}); break; }
    case 'tired': { const a = m.athletes[e.i]; if (a) popup(e.i === me ? 'Mệt rồi!' : (a.team === session.myTeam ? 'Đồng đội mệt' : 'Đối thủ đuối sức!'), e.i === me ? 'bad' : 'gp', { x: a.x, y: 2.1, z: a.z }); break; }
    case 'netcord': Sound.net(); popup('Chạm lưới… vẫn qua!', 'gp', { x: m.shuttle.p.x, y: 2.2, z: 0 }); break;
    case 'interval': setTimeout(() => toast('Nghỉ giữa ván', e.ends ? 'Ván quyết định: hai bên đổi sân' : 'Uống nước, lau mồ hôi…', 'pause'), 900); break;
    case 'ends': if ((S.VENUES[m.opts.venue] || S.VENUES[0]).wind !== 'none') setTimeout(() => toast('Đổi sân', 'Gió giờ thổi theo chiều ngược lại', 'swap'), 1400); break;
    case 'land': Sound.land(); break;
    case 'emote': Sound.pop(); break;
    case 'serve': m.rally = 0; for (const md of session.models) if (md) md.serveToss = null; break;
    case 'point': {
      session.windupInput = null;
      if (session.officials) session.officials.onPoint(e);
      const mine = e.team === session.myTeam;
      const why = e.why === 'winner' ? (me < 0 ? 'Điểm!' : mine ? 'Ghi điểm!' : 'Mất điểm') : e.why;
      popup(why, 'point ' + (mine || me < 0 ? '' : 'lose'));
      excite = mine || me < 0 ? 1 : 0.55;
      if ((mine || me < 0) && settings.gfx >= 1) confettiBurst(session.myTeam === 0 || me < 0 ? 1 : -1);
      Sound.cheer(mine);
      m.score = e.score.slice();
      updateScore(e.team);
      const def = m.score[1 - session.myTeam] - m.score[session.myTeam];
      session.maxDeficit = Math.max(session.maxDeficit, def);
      if (e.gamePoint >= 0) {
        const mp = e.matchPoint && (m.opts.games || 1) > 1;
        const mine2 = e.gamePoint === session.myTeam || me < 0;
        setTimeout(() => popup(mp ? (mine2 ? 'Match point!' : 'Match point đối thủ') : (mine2 ? 'Game point!' : 'Game point đối thủ'), 'gp'), 700);
      }
      break;
    }
    case 'game': {
      if (e.games) m.games = e.games.slice();
      const mine = e.team === session.myTeam;
      setTimeout(() => popup(me < 0 ? `Hết ván ${e.gameNo}` : mine ? `Thắng ván ${e.gameNo}!` : `Thua ván ${e.gameNo}`, 'point ' + (mine || me < 0 ? '' : 'lose')), 900);
      const L = session.myTeam;
      setTimeout(() => toast(`Ván ${e.gameNo}: ${e.score[L]} – ${e.score[1 - L]}`, `Tỉ số ván: ${e.games[L]} – ${e.games[1 - L]} · nghỉ giữa ván…`), 1300);
      break;
    }
    case 'gameStart':
      m.gameNo = e.gameNo; m.score = [0, 0]; lastScore = ''; updateScore();
      if (session.officials) session.officials.reset();
      popup(`Ván ${e.gameNo}`, 'gp'); Sound.whistle();
      break;
    case 'over':
      if (session.kind === 'local') finishMatch({ winner: e.winner, score: e.score, games: e.games, gameScores: e.gameScores, stats: m.athletes.map((a) => a.stats), longest: m.longest });
      break;
  }
}

// ================================================================ match end / progress
function finishMatch(res) {
  if (!session || session.over) return;
  session.over = true;
  paused = false; $('pause').classList.add('hidden');
  const me = session.me, m = session.m;
  const won = res.winner === session.myTeam;
  $('touch').classList.add('hidden'); setHint('');
  $('overTitle').innerHTML = me < 0 ? 'Kết thúc trận' : won ? 'Bạn thắng!' + icon('cup') : 'Thua mất rồi';
  const L = session.myTeam;
  const multi = res.gameScores && res.gameScores.length > 1;
  $('overScore').innerHTML = multi
    ? `${res.games[L]} – ${res.games[1 - L]}<small class="games-line">${res.gameScores.map((g) => g[L] + '-' + g[1 - L]).join(' · ')}</small>`
    : `${res.score[L]} – ${res.score[1 - L]}`;
  const tr = session.tourRound;
  let tourMsg = '', champ = false;
  if (tr !== undefined && me >= 0) {
    if (won) {
      tour.round = tr + 1; tour.best = Math.max(tour.best, tour.round);
      if (tour.round >= TOUR.length) { champ = true; tour.cups++; tour.round = 0; tour.runs++; tourMsg = icon('cup', 'gold') + 'VÔ ĐỊCH GIẢI ĐẤU! Cúp thứ ' + tour.cups; }
      else tourMsg = icon('check', 'green') + 'Vào vòng tiếp: ' + esc(TOUR[tour.round].name);
    } else { tourMsg = icon('x', 'red') + 'Bị loại ở ' + esc(TOUR[tr].name) + ' — giải đấu bắt đầu lại từ Vòng loại'; tour.round = 0; tour.runs++; }
    if (champ) $('overTitle').innerHTML = 'VÔ ĐỊCH!' + icon('cup');
  }
  const st = (me >= 0 && res.stats[me]) || { perfect: 0, smash: 0, hits: 0, diveSaves: 0, winners: 0, errors: 0 };
  $('overStats').innerHTML = [['Perfect', st.perfect], ['Đập cầu', st.smash], ['Rally dài nhất', res.longest || 0], ['Cú đánh', st.hits], ['Ghi điểm trực tiếp', st.winners], ['Cứu cầu', st.diveSaves]]
    .map(([k, v]) => `<div><b>${v || 0}</b><small>${k}</small></div>`).join('');
  renderMatchRewards();
  $('overAch').innerHTML = ''; overLevel();
  $('rematchInfo').textContent = '';
  $('again').classList.toggle('hidden', session.kind === 'watch');
  $('again').textContent = session.kind === 'local' ? (tr !== undefined ? (won && !champ ? 'Trận tiếp: ' + TOUR[tour.round].name + ' ›' : 'Đấu giải mới') : 'Đấu lại') : 'Tái đấu';
  if (tourMsg) $('rematchInfo').innerHTML = tourMsg;
  if (me >= 0) {
    if (won) Sound.win(); else Sound.lose();
    if (session.kind === 'local') { const cb = m.athletes.find((b) => b.ctrl === 'bot' && b.diff >= 4 && b.learn), d0 = m.dare0;
      if (cb && d0) { const own = {}, rep = {}, r2 = (v) => Math.round(v * 100) / 100;   // own = half of what is not the shared part; rep = everything except this player's old memory
        for (const k in cb.learn.bad) { own[k] = r2(Math.max(0, cb.learn.bad[k] - (d0.g.bad[k] || 0)) * 0.5); rep[k] = r2(Math.max(0, cb.learn.bad[k] - (+(d0.mem.bad || {})[k] || 0))); }
        const pos = {}; for (const k in cb.learn.pos || {}) if (k !== '_all') pos[k] = r2(cb.learn.pos[k] * 0.6);   // where it stands after each of its shots against this player
        const ownT = {}, repT = {}, FT = cb.learn.T || {};   // own = 60% of what is not the shared part; repT = what this match added on top of this player's old table
        for (const k in FT) { const g0 = (d0.gT || {})[k] || [], m0 = (d0.memT || {})[k] || [], o = FT[k].map((v, x) => r2(Math.max(0, v - (g0[x] || 0)) * 0.6)), r = FT[k].map((v, x) => r2(Math.max(0, v - (+m0[x] || 0) - (g0[x] || 0)))); if (o.some((v) => v > 0)) ownT[k] = o; if (r.some((v) => v > 0)) repT[k] = r; }
        store.set('sp.dare', { front: r2((cb.learn.front - d0.g.front) * 0.7), bad: own, pos, T: ownT });
        const nm = (cb.newMem || []).map((r) => r.map((v) => Math.round(v * 100) / 100)); store.set('sp.dareM', S.dareCompact((store.get('sp.dareM', []) || []).concat(nm.map((r) => r.slice())), 400));   // the shots of this match, kept on this device
        const rpos = {}; for (const k in cb.learn.pos || {}) if (k !== '_all') rpos[k] = r2(cb.learn.pos[k] - (+((d0.mem.pos || {})[k]) || 0));
        if ((m.clock || 0) > 40) dareQueue({ t: 'dareLearn', front: r2(cb.learn.front - (+d0.mem.front || 0)), bad: rep, pos: rpos, T: repT, mem: nm.slice(-250), log: Net.dareLog !== false ? (m.dareLog || []).slice(-60) : undefined }); } }
    if (session.kind === 'local') Net.send({ t: 'localResult', win: won, champ: !!champ, diff: session.localOpts ? session.localOpts.diff : 0, dur: Math.round(m.clock || 0) });   // the server decides the gold
    P.matches++; if (won) { P.wins++; P.streak++; P.bestStreak = Math.max(P.bestStreak, P.streak); } else P.streak = 0;
    P.perfect += st.perfect || 0; P.smash += st.smash || 0; P.diveSaves += st.diveSaves || 0; P.hits += st.hits || 0;
    P.longest = Math.max(P.longest, res.longest || 0);
    if (session.kind === 'online') { P.onlinePlayed++; if (won) P.onlineWins++; }
    history.unshift({ won, s: [res.score[L], res.score[1 - L]], mode: m.opts.mode, kind: session.kind, diff: session.localOpts ? session.localOpts.diff : -1, venue: m.opts.venue, opp: m.athletes.filter((a) => a.team !== L).map((a) => a.name).join(' & '), t: Date.now() });
    history.length = Math.min(history.length, 25);
    const ctx = { won, st, champ, games: m.opts.games || 1, longest: res.longest || 0, kind: session.kind, diff: session.localOpts ? session.localOpts.diff : -1, mode: m.opts.mode, oppScore: res.score[1 - L], maxDeficit: session.maxDeficit };
    const fresh = [];
    for (const a of ACH) if (!achieved[a.id] && a.test(ctx)) { achieved[a.id] = Date.now(); fresh.push(a); }
    saveAll();
    fresh.forEach((a, i) => {
      const unlock = S.CHARS.find((c) => c.unlock === a.id);
      const html = `<div class="toast">${achIcon(a)}Thành tích mới: ${esc(a.name)}<small>${esc(a.desc)}${unlock ? ' · Mở khoá nhân vật: ' + faceImg(unlock.id) + esc(unlock.name) : ''}</small></div>`;
      $('overAch').insertAdjacentHTML('beforeend', html);
      setTimeout(() => Sound.ach(), 600 + i * 400);
    });
  }
  setTimeout(() => { if (session && session.over) $('over').classList.remove('hidden'); }, 400);
}

$('again').onclick = () => {
  if (!session) return;
  if (session.kind === 'local' && session.tourRound !== undefined) startTour();
  else if (session.kind === 'local') startLocal(session.localOpts);
  else { Net.send({ t: 'rematch' }); $('rematchInfo').textContent = 'Đang chờ đối thủ đồng ý…'; }
};
$('toMenu').onclick = () => {
  const kind = session && session.kind, wasTour = !!(session && session.tourRound !== undefined);
  $('over').classList.add('hidden');
  endSession();
  if (kind === 'online') { Net.send({ t: 'exitMatch' }); go(Net.room ? 'room' : 'online'); }
  else if (kind === 'watch') { Net.send({ t: 'unspectate' }); go(Net.room ? 'room' : 'online'); }
  else go(wasTour ? 'tour' : 'home');
};

function togglePause() {
  if (!session || session.over || session.kind === 'watch') return;
  paused = !paused;
  $('pause').classList.toggle('hidden', !paused);
  $('pauseOnline').classList.toggle('hidden', session.kind === 'local');
  $('restart').classList.toggle('hidden', session.kind !== 'local');
  setCamBtn();
}
$('resume').onclick = togglePause;
$('pauseBtn').onclick = togglePause;
$('restart').onclick = () => { paused = false; $('pause').classList.add('hidden'); const tr = session.tourRound; if (tr !== undefined) startTour(); else startLocal(session.localOpts); };
$('quit').onclick = () => {
  const kind = session && session.kind;
  paused = false; $('pause').classList.add('hidden');
  endSession();
  if (kind === 'online') { Net.send({ t: 'leaveMatch' }); go(Net.room ? 'room' : 'online'); } else go('home');
};
$('stopWatch').onclick = () => { Net.send({ t: 'unspectate' }); endSession(); go('online'); };

// ================================================================ animation
// Authored match clips are ON by default (verified 2026-11-15: all venues, low gfx, phones, online, spectate, 2v2);
// add ?matchClips=0 to the address to fall back to the old procedural swing.
const matchClipsEnabled = new URLSearchParams(location.search).get('matchClips') !== '0';
// Selection uses court-facing coordinates, not the old swing's racket-alignment yaw.
function selectMatchStroke(a, h, e) {
  const facing = a.team === 0 ? Math.PI : 0;
  const lateral = (e.x - a.x) * Math.cos(facing) - (e.z - a.z) * Math.sin(facing);
  const bh = lateral * h < -0.08, suffix = bh ? 'Bh' : 'Fh';
  const near = Math.abs(e.z) < 2.2;
  if (e.shot === 'serveHigh') return 'misc_serveHighFH';
  if (e.shot === 'serveShort') return 'misc_serveShortBH';
  if (e.shot === 'smash') return bh ? 'rear_rhSmash' : 'rear_smash';
  if (e.shot === 'drive') return 'mid_drive' + suffix;
  if (e.shot === 'clear' && e.y > 1.35) return bh ? 'rear_bhClear' : 'rear_clear';
  if (e.shot === 'lift' || e.shot === 'clear') return near ? 'net_lift' + (bh ? 'BH' : 'FH') : 'mid_lift' + suffix;
  if (e.shot === 'drop' && e.y > 1.35 && !near) return bh ? 'rear_bhDrop' : 'rear_drop';
  if (e.shot === 'drop' || e.shot === 'net') return 'net_shot' + (bh ? 'BH' : 'FH');
  return null;
}
// <shot-prediction>
// Which shots can the next hit produce at a predicted contact height? Mirrors of sim.js humanShot and
// botChooseShot (tests/shot-prediction-regression.js keeps them in step). Presentation only.
function humanShotAt(a, y, iy, pw) {
  const az = Math.abs(a.z);
  if (pw !== undefined) {
    if (y < 1.05) return pw < 0.4 ? 'net' : 'lift';
    if (y > 1.45 && (a.jumpY > 0.25 || a.assist) && pw >= 0.72 && a.sta >= 0.15) return 'smash';
    if (pw < 0.35) return y < 1.75 ? 'net' : 'drop';
    if (pw >= 0.72 && y > 1.35) return 'drive';
    return 'clear';
  }
  if ((a.jumpY > 0.25 || (a.assist && y > 1.7)) && y > 1.6 && iy <= 0.4) return 'smash';
  if (y < 1.05) return iy < -0.4 ? 'net' : (iy > 0.4 ? 'lift' : (az < 2.6 ? 'net' : 'lift'));
  if (iy > 0.4) return y < 1.75 ? 'net' : 'drop';
  if (iy < -0.4) return y > 1.58 && az > 2.5 ? 'smash' : 'drive';
  return 'clear';
}
// Every shot botChooseShot can return for this bot at this contact height (its choice is random until the hit).
function botShotOptions(b, y, diffs) {
  const d = diffs[b.diff], az = Math.abs(b.z), out = [];
  const add = (s) => { if (!out.includes(s)) out.push(s); };
  if (y > 1.58 && az < 5.6 && b.sta >= 0.15 && d.smash > 0) { add('smash'); if (d.smash * Math.min(1, Math.max(0.25, b.sta / 0.6)) >= 1) return out; }
  if (y < 1.05) { if (az < 2.6) add('net'); add('lift'); return out; }
  for (let shot of ['clear', 'drop', 'drive']) {
    if (shot === 'drive' && y < 1.5) shot = az < 3 ? 'net' : 'clear';
    if (shot === 'drop' && y < 1.75) shot = 'net';
    add(shot);
  }
  return out;
}
// Nothing known about the hitter's intent (online snapshots carry no plan or buffered press; no button pressed yet).
function genericShots(y) {
  if (y < 1.05) return ['net', 'lift'];
  const out = ['clear', 'drive'];
  if (y > 1.45) out.push('smash');
  out.push(y < 1.75 ? 'net' : 'drop');
  return out;
}
// </shot-prediction>
function predictedShots(m, a, at, y) {
  if (!session) return genericShots(y);
  if (a.ctrl === 'bot') return S.DIFF[a.diff] ? botShotOptions(at, y, S.DIFF) : genericShots(y);
  if (session.kind !== 'local') return genericShots(y);
  const inp = a.input || {}, iy = +inp.y || 0;
  if (a.hitQueue > 0) return [humanShotAt(at, y, iy, a.hitPower)];                                   // buffered press
  if (inp.hold && a.assist >= 1) return [humanShotAt(at, y, iy, clamp(inp.holdPower || 0, 0, 1))];   // held button
  if (a.assist >= 2 && !(m.opts && m.opts.autoSave === false)) return [humanShotAt(at, y, iy, 0.5)]; // auto hit
  return genericShots(y);
}
// Clips the hit can select at the predicted contact, through the same selector the hit path uses.
function prepClips(m, a, h, pred) {
  const at = pred.ax === undefined ? a : { ...a, x: pred.ax, z: pred.az }, clips = [];
  for (const shot of predictedShots(m, a, at, pred.shotY === undefined ? pred.y : pred.shotY)) {
    const c = selectMatchStroke(at, h, { x: pred.x, y: pred.y, z: pred.z, shot });
    if (c && !clips.includes(c)) clips.push(c);
  }
  return clips;
}
// Where and when will this athlete actually hit the incoming shuttle? Walks the sim's own hit conditions forward
// (mirrors of tickBot / tickHuman; presentation only, the simulation is untouched).
function predictMatchContact(m, a) {
  const s = m.shuttle, sg = S.sgn(a.team), DT = S.DT, local = !!session && session.kind === 'local';
  const bot = a.ctrl === 'bot' && !!S.DIFF[a.diff], inp = a.input || {};
  if (bot && a.plan && a.plan.leave) return null;                     // it has judged the shuttle out
  const mode = bot ? 'bot' : !local ? 'first' : a.hitQueue > 0 ? 'first' : inp.hold && a.assist >= 1 ? 'hold'
    : a.assist >= 2 && !(m.opts && m.opts.autoSave === false) ? 'auto' : 'first';
  const p = { x: s.p.x, y: s.p.y, z: s.p.z }, v = { x: s.v.x, y: s.v.y, z: s.v.z }, at = { ...a };
  if (bot) at._extra = a.plan && a.plan.p && a.plan.p.desperate && a.diff > 0 ? 0.35 : 0;
  const speed = Math.hypot(a.vx, a.vz);
  // a bot runs to (tx, tz) and stops there; anyone else is assumed to keep their velocity
  const toTarget = bot && a.tx !== undefined ? Math.hypot(a.tx - a.x, a.tz - a.z) : Infinity;
  let jy = a.jumpY || 0, vy = a.vy || 0;
  for (let k = 0; k < 70; k++) {
    const travel = Math.min(speed * k * DT, toTarget), ux = speed > 1e-6 ? a.vx / speed : 0, uz = speed > 1e-6 ? a.vz / speed : 0;
    at.x = a.x + ux * travel; at.z = a.z + uz * travel;
    if (bot && a.jumpAt > 0 && m.clock + k * DT >= a.jumpAt && jy === 0 && vy === 0) { vy = a.st.jumpVy * (1 - 0.15 * S.fatigue(a)); jy = 0.001; }
    at.jumpY = jy;
    const r = S.inReachAt(at, p);
    const ok = r.ok && (!(local || bot) || p.z * sg > 0.05) && (mode === 'first'
      || (mode === 'bot' && (v.y < 0 || r.dh < 0.55 || p.y < 1.2))
      || (mode === 'hold' && v.y < 0 && (r.dh < 0.65 || p.y < 1.25))
      || (mode === 'auto' && v.y < 0 && (p.y < 0.55 || r.dh < 0.7 || p.y < 1.3)));
    if (ok) {
      const pred = { t: k * DT, x: p.x, y: p.y, z: p.z, ax: at.x, az: at.z, jy };
      if (local && !bot && a.assist && a.sta >= 0.15) {
        // assisted smash: the sim takes the contact up to this height on the hit tick and starts the jump there
        const shots = predictedShots(m, a, at, p.y), lifted = 2.05 + (a.st.jumpVy - 4.94) * 0.2 + 0.30 * (1 - 0.15 * S.fatigue(a));
        if (shots.length === 1 && shots[0] === 'smash' && p.y < lifted) { pred.shotY = p.y; pred.y = lifted; pred.lift = true; }
      }
      return pred;
    }
    S.stepShuttle(p, v, DT, m.wind); if (p.y <= 0) return null;
    if (jy > 0 || vy > 0) { vy -= 13 * DT; jy += vy * DT; if (jy <= 0) { jy = 0; vy = 0; } }
  }
  return null;
}
// Bounded joint fitting: no teleporting the body/racket, no changing the simulation.
const matchFitJoints = mdl => [[mdl.arm.rotation,'x',-3.2,1.5], [mdl.arm.rotation,'z',-1.6,1.6],
    [mdl.armEl.rotation,'x',-2.6,0.05], [mdl.armEl.rotation,'z',-0.6,0.6], [mdl.wrist.rotation,'x',-1.5,1.5], [mdl.wrist.rotation,'y',-1.2,1.2], [mdl.rig.chest.rotation,'y',-0.45,0.45], [mdl.rig.chest.rotation,'x',-0.22,0.22]];
// Project a start pose onto the solver's joint limits. A quaternion has two Euler readings
// (a,b,c) and (a+pi, pi-b, c+pi); each is clamped and the one that moves the joint least is kept.
// Ties keep the reading whose middle angle is within +-pi/2: the branch every authored pose lives in.
function projectMatchFit(mdl) {
  const joints = matchFitJoints(mdl), wrap = v => Math.atan2(Math.sin(v), Math.cos(v));
  let moved = 0;
  for (const node of [mdl.arm, mdl.armEl, mdl.wrist, mdl.rig.chest]) {
    const r = node.rotation, o = r.order.toLowerCase(), original = node.quaternion.clone();
    const readings = [{ x: r.x, y: r.y, z: r.z }, { x: r.x, y: r.y, z: r.z }];
    readings[1][o[0]] = wrap(r[o[0]] + Math.PI); readings[1][o[1]] = wrap(Math.PI - r[o[1]]); readings[1][o[2]] = wrap(r[o[2]] + Math.PI);
    readings.sort((p, q) => Math.abs(p[o[1]]) - Math.abs(q[o[1]]));   // authored branch first
    let best = null;
    for (const reading of readings) {
      const v = { ...reading };
      for (const [jr, k, lo, hi] of joints) if (jr === r) v[k] = clamp(v[k], lo, hi);
      const angle = new THREE.Quaternion().setFromEuler(new THREE.Euler(v.x, v.y, v.z, r.order)).angleTo(original);
      if (!best || angle < best.angle - 1e-9) best = { v, angle };
    }
    r.set(best.v.x, best.v.y, best.v.z);
    moved = Math.max(moved, best.angle);
  }
  return moved;
}
function fitMatchRacket(mdl, target, weight) {
  const tip = new THREE.Vector3(0, -0.71, 0), world = new THREE.Vector3();
  const joints = matchFitJoints(mdl);
  // The coordinate search only clamps trial steps, so it must be entered with a feasible pose.
  projectMatchFit(mdl);
  if (window.__captureContactRig) window.__captureContactRig(mdl, target, weight);
  // Each trial only changes chest / shoulder / elbow / wrist: refresh just that chain (chest pivot down to the wrist)
  // instead of the whole athlete (about 150 nodes) - same matrices, a fraction of the work. The solver runs on every
  // prediction and stroke frame and was the reason frames hitched right at the contact.
  let chain = mdl.fitChain;
  if (!chain) { chain = []; for (let n = mdl.wrist; n; n = n.parent) { chain.unshift(n); if (n === mdl.rig.chest) break; } mdl.fitChain = chain; }
  mdl.root.updateMatrixWorld(true);
  const distance = () => {
    for (const n of chain) { n.updateMatrix(); n.matrixWorld.multiplyMatrices(n.parent.matrixWorld, n.matrix); }
    return world.copy(tip).applyMatrix4(mdl.wrist.matrixWorld).distanceTo(target);
  };
  let best=distance();
  for (const step of [0.32,0.16,0.08,0.04,0.02]) for (let pass=0; pass<6; pass++) {
    const start=best;
    for (const [r,k,lo,hi] of joints) {
      const original=r[k]; let value=original;
      for (const sign of [-1,1]) {
        r[k]=clamp(original+sign*step*weight,lo,hi);
        if (r[k]===original) continue;
        const d=distance(); if(d<best){best=d;value=r[k];}
      }
      r[k]=value;
    }
    if (best===start) break;
  }
  for (const [r,k,lo,hi] of joints) if (!(r[k] >= lo && r[k] <= hi)) {
    (window.__matchFitBoundViolations ||= []).push({ axis: k, value: r[k], lo, hi });
    console.assert(false, 'fitMatchRacket left a joint outside its limits', k, r[k], lo, hi);
  }
  return distance();
}
// Analytic two-bone start: fold the elbow hinge until the racket head is as far from the shoulder as the target is,
// then swing the shoulder so the head points at the target. Wrist, elbow side angle and chest are left as posed.
const foldSh = new THREE.Vector3(), foldTip = new THREE.Vector3();
function foldMatchArm(mdl, target) {
  mdl.root.updateMatrixWorld(true);
  mdl.arm.getWorldPosition(foldSh);
  const want = foldSh.distanceTo(target), original = clamp(mdl.armEl.rotation.x, -2.6, 0.05);
  const head = (x) => { mdl.armEl.rotation.x = x; mdl.armEl.updateMatrixWorld(true); return mdl.wrist.localToWorld(foldTip.set(0, -0.71, 0)).distanceTo(foldSh); };
  let bestX = original, bestGap = Math.abs(head(original) - want);
  for (let i = 0; i <= 53; i++) {           // 0.05 rad steps over the hinge range; ties keep the fold nearest the posed one
    const x = -2.6 + i * 0.05, gap = Math.abs(head(x) - want);
    if (gap < bestGap - 1e-6 || (gap < bestGap + 1e-6 && Math.abs(x - original) < Math.abs(bestX - original))) { bestGap = gap; bestX = x; }
  }
  head(bestX);
  const from = foldTip.clone().sub(foldSh), to = target.clone().sub(foldSh);
  if (from.lengthSq() < 1e-8 || to.lengthSq() < 1e-8) return;
  const swing = new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize());
  const armWorld = mdl.arm.getWorldQuaternion(new THREE.Quaternion()), parentWorld = mdl.arm.parent.getWorldQuaternion(new THREE.Quaternion());
  mdl.arm.quaternion.copy(parentWorld.invert().multiply(swing).multiply(armWorld));
}
// Clean solve = better of (posed start, analytic fold start). The fold must win by more than 1 cm.
function fitMatchClean(mdl, target) {
  const nodes = [mdl.arm, mdl.armEl, mdl.wrist, mdl.rig.chest], start = nodes.map(n => n.quaternion.clone());
  const posedError = fitMatchRacket(mdl, target, 1), posed = nodes.map(n => n.quaternion.clone());
  nodes.forEach((n, i) => n.quaternion.copy(start[i]));
  foldMatchArm(mdl, target);
  const foldError = fitMatchRacket(mdl, target, 1);
  if (window.__matchFoldTrace) window.__matchFoldTrace({ posed: posedError, fold: foldError });
  if (foldError < posedError - 0.01) return foldError;
  nodes.forEach((n, i) => n.quaternion.copy(posed[i]));
  return posedError;
}
// Racket-head position in the model's own frame (neutral stance) at a clip's authored contact pose.
// Joint Euler values are restored exactly: later code reads them component-wise.
function clipHeadLocal(md, clip) {
  const cache = md.clipHead || (md.clipHead = {});
  if (!cache[clip]) {
    const mdl = md.model, nodes = [mdl.body, mdl.rig.chest, mdl.arm, mdl.armEl, mdl.wrist];
    const keep = nodes.map(n => [n.rotation.x, n.rotation.y, n.rotation.z]), keepY = mdl.body.position.y;
    nodes.forEach(n => n.rotation.set(0, 0, 0)); mdl.body.position.y = 0;
    setArm(mdl, 'arm', SPAnim.sample(clip, SPAnim.CLIPS[clip].contact).arm, 0, 0); mdl.root.updateMatrixWorld(true);
    const v = mdl.wrist.localToWorld(new THREE.Vector3(0, -0.71, 0)); mdl.root.worldToLocal(v);
    cache[clip] = { x: v.x, y: v.y, z: v.z, r: Math.hypot(v.x, v.z), ang: Math.atan2(v.x, v.z) };
    nodes.forEach((n, i) => n.rotation.set(keep[i][0], keep[i][1], keep[i][2])); mdl.body.position.y = keepY;
  }
  return cache[clip];
}
const legTgt = new THREE.Vector3();
function animateAthlete(a, md, dt, t, m) {
  const mdl = md.model, facing = a.team === 0 ? Math.PI : 0;
  const previousFacing = mdl.root.rotation.y;
  const previousSolved=[mdl.arm,mdl.armEl,mdl.wrist,mdl.rig.chest].map(n=>n.quaternion.clone());
  md.frameNo = (md.frameNo || 0) + 1;
  if (matchClipsEnabled && session && session.kind !== 'local') {
    if (md.evSwingStart !== undefined) { md.evSwingT = md.evSwingStart; md.evSwingStart = undefined; }
    else if (md.evSwingT >= 0) { md.evSwingT += dt; if (md.evSwingT > 0.45) md.evSwingT = -1; }
    md.rawSwingAge = a.swingT >= 0 ? (md.rawSwingAge || 0) + dt : 0;
    // no hit event 0.25 s after the snapshots say "swinging": a miss - play that swing from its start (not from the middle)
    a.swingT = md.evSwingT >= 0 ? md.evSwingT : (md.rawSwingAge > 0.25 ? md.rawSwingAge - 0.25 : -1);
    if (dt > 0) a.vy = md.prevJumpY === undefined ? 0 : (a.jumpY - md.prevJumpY) / dt;        // snapshots carry no vertical speed
    md.prevJumpY = a.jumpY;
  }
  mdl.root.position.set(a.x, a.jumpY, a.z);
  // Restore clip-owned joints before the procedural path; clips never own simulation travel.
  if (md.matchClip && mdl.rig) {
    mdl.rig.hips.position.y = mdl.rig.hipY;
    mdl.rig.hips.rotation.set(0, 0, 0);
    mdl.rig.chest.rotation.set(0, 0, 0);
    md.matchClip = null;
  }
  let yaw = facing;
  const s = m.shuttle;
  // before the serve, server and receiver square up to each other across the diagonal; otherwise watch the shuttle
  const srv = m.state === 'serve' ? m.athletes[m.serverIdx] : null;
  const rcv = srv && m.receiverIdx !== undefined ? m.athletes[m.receiverIdx] : null;
  let lookAt = null;
  if (srv && rcv && (a === srv || a === rcv)) lookAt = a === srv ? rcv : srv;
  else if (s.live || (s.held && a !== srv)) lookAt = s.p;
  if (lookAt) {
    const ang = Math.atan2(lookAt.x - a.x, lookAt.z - a.z);
    let diff = ang - facing; while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
    yaw = facing + clamp(diff, -0.9, 0.9) * (srv && (a === srv || a === rcv) ? 0.85 : 0.6);
  }
  if (a === srv && s.held) yaw = matchClipsEnabled ? facing + mdl.h*serveTurn(m, a, md) : facing - mdl.h*.95;
  // predict where the shuttle will reach this player's racket (drives the visual swing so the racket meets it)
  md.pred = null;
  if (s.live && !s.netted && s.lastTeam !== a.team && (a.swingT < 0 || a.swingT > 0.2) && a.diveT < 0 && a.recoverT <= 0) {
    const p = { x: s.p.x, y: s.p.y, z: s.p.z }, v = { x: s.v.x, y: s.v.y, z: s.v.z };
    // Opt-in clips: the athlete keeps travelling until contact, so test reach from where it will be.
    // Presentation only; the simulation's own reach test and positions are untouched.
    if (matchClipsEnabled && !debugPose) { md.pred = predictMatchContact(m, a); if (md.pred) md.pred.type = swingType(md.pred.y); }
    else for (let k = 0; k < 70; k++) {
      if (S.inReachAt(a, p).ok) { md.pred = { t: k * S.DT, x: p.x, y: p.y, z: p.z, type: swingType(p.y) }; break; }
      S.stepShuttle(p, v, S.DT, m.wind); if (p.y <= 0) break;
    }
  }
  if (md.pred && matchClipsEnabled && !debugPose) {
    // Swing family by contact height relative to the athlete at contact: a jump moves the body, not the swing
    // (a bot can leap 1 m and meet the shuttle at waist height; the overhead pose cannot reach down there).
    md.pred.type = swingType(md.pred.y - md.pred.jy);
    if (md.closePrep && md.pred.t<.34) md.pred.type=md.closePrep.type;
    md.pred.clips = prepClips(m, a, mdl.h, md.pred);
    md.pred.clip = md.pred.clips.length === 1 ? md.pred.clips[0]
      : md.prepClip && md.pred.clips.includes(md.prepClip) ? md.prepClip   // already preparing it and it is still possible: keep it
      : null;                                                             // shot unknown: neutral preparation
  }
  if(md.pred && md.pred.t<.30) {
    if(!md.closePrep) md.closePrep={type:md.pred.type,clip:md.pred.clip};
    md.pred.clip=md.closePrep.clip;
  } else if(!md.pred || md.pred.t>=.34) md.closePrep=null;
  md.prepClip = md.pred ? md.pred.clip || null : null;
  if (md.pred && md.pred.t < 0.6) md.lastPred = Object.assign({ at: t }, md.pred);
  if (matchClipsEnabled && session && session.kind === 'online' && a.i === session.me)
    session.meSyncWant = (md.pred && md.pred.t < 0.35) || (md.stroke && md.stroke.elapsed < 0.2) || md.strokeEvent ? 1 : 0;
  // turn so the racket side faces the contact point (overhead: almost square on; side-arm: well turned)
  const movingToReceive = matchClipsEnabled && !debugPose && s.live && !s.netted && s.lastTeam !== a.team &&
    a.ctrl !== 'bot' && a.swingT < 0 && !md.strokeEvent && !md.stroke && !a.hitQueue &&
    !(session?.me===a.i && (hold.on || session.windupInput?.until>performance.now())) &&
    (Math.hypot(a.vx,a.vz)>.25 || md.runningReceive);
  md.runningReceive = movingToReceive;
  // A new footstep changes the predicted reach point. Keep locomotion in charge
  // until a press commits the player to reaching for that point.
  const cp = movingToReceive ? null : md.pred && md.pred.t < 0.6 ? md.pred : (a.swingT >= 0 && a.swingT < 0.25 && md.lastPred && t - md.lastPred.at < 0.5 ? md.lastPred : null);
  // where this model's racket head sits (in its own frame) at the contact frame of each swing type
  if (!md.headLocal) {
    md.headLocal = {};
    const keepRot = mdl.body.rotation.x, keepY = mdl.body.position.y;
    mdl.body.rotation.x = 0; mdl.body.position.y = 0;           // measure in the neutral stance
    for (const ty of ['hi', 'mid', 'lo']) {
      setArm(mdl, 'arm', swingPose(ty, 0.38), 0, 0); mdl.root.updateMatrixWorld(true);
      const v = mdl.wrist.localToWorld(new THREE.Vector3(0, -0.71, 0)); mdl.root.worldToLocal(v);
      md.headLocal[ty] = { x: v.x, y: v.y, z: v.z, r: Math.hypot(v.x, v.z), ang: Math.atan2(v.x, v.z) };
    }
    mdl.body.rotation.x = keepRot; mdl.body.position.y = keepY;
  }
  let lungeT = 0, crouch = 0, rise = 0, lungeStep = null;
  if (cp) {
    const stance = cp === md.pred && cp.ax !== undefined;
    const dx = cp.x - (stance ? cp.ax : a.x), dz = cp.z - (stance ? cp.az : a.z), dist = Math.hypot(dx, dz);
    let hl = md.headLocal[cp.type];
    if (matchClipsEnabled && !debugPose) {
      // Known shot: lean / lunge / rise for the clip that will be shown. Unknown shot: the neutral swing's contact
      // region, kept through the hit (cp.clip === null) so the root never re-targets in the middle of a stroke.
      const ev = md.strokeEvent;
      const reachClip = cp.clip !== undefined ? cp.clip : ev ? selectMatchStroke(a, mdl.h, ev) : md.stroke ? md.stroke.clip : null;
      if (reachClip) hl = clipHeadLocal(md, reachClip);
    }
    yaw = Math.atan2(dx, dz) - hl.ang;                         // turn so the racket head lines up with the shuttle
    lungeT = clamp(dist - hl.r, -0.2, 0.55);                    // step / lean in to close the gap
    // while the prediction is live the body is placed for the jump height it will have AT contact (a constant target);
    // an assisted smash is met by rising early: the sim only starts that jump on the hit tick
    const dh = cp.y - (hl.y + (stance && cp.jy !== undefined ? cp.jy : a.jumpY));
    crouch = clamp(-dh * 0.8, 0, 0.34);                         // bend down for low shuttles
    rise = clamp(dh, 0, cp.lift ? 0.95 : 0.6);                  // go up on the toes / hop for high ones
    md.lungeDir = dist > 0.01 ? { x: dx / dist, z: dz / dist } : md.lungeDir;
    if (matchClipsEnabled && !debugPose) {
      // The racket head lines up with the target only once the body has finished turning, and the turn is rate
      // limited. Step by what is still missing at the facing the body actually has (same 0.55 m limit).
      const c = Math.cos(previousFacing), s = Math.sin(previousFacing);
      const lx = dx - (hl.x * c + hl.z * s), lz = dz - (hl.z * c - hl.x * s), ll = Math.hypot(lx, lz), k = ll > 0.55 ? 0.55 / ll : 1;
      lungeStep = { x: lx * k, z: lz * k };
    }
  }
  // ease in quickly while the shuttle arrives, then settle back after the hit
  const near = cp && cp.t !== undefined && cp === md.pred ? clamp(1 - cp.t / 0.35, 0, 1) : cp ? 1 : 0;
  if (matchClipsEnabled && !debugPose && cp && cp === md.pred && near > 0) {
    // Time to contact is known: close the remaining gap linearly so the vertical placement (rise / crouch) is complete on the contact
    // frame. A damped chase of the ramp is still ~20% short there, which costs reach on high / wide contacts.
    const f = Math.min(1, dt / Math.max(cp.t, dt));
    md.lunge = damp(md.lunge || 0, lungeT * near, 16, dt);   // horizontal: unchanged damped chase
    const vmax = 4 * dt;   // m per frame; jump take-off speeds are 4.5-5.3 m/s
    md.crouch = (md.crouch || 0) + clamp((crouch - (md.crouch || 0)) * f, -vmax, vmax);
    md.rise = (md.rise || 0) + clamp((rise - (md.rise || 0)) * f, -vmax, vmax);
  } else {
    md.lunge = damp(md.lunge || 0, lungeT * near, cp ? 16 : 5, dt);
    md.crouch = damp(md.crouch || 0, crouch * near, cp ? 16 : 5, dt);
    const riseBefore = md.rise || 0;
    md.rise = damp(riseBefore, rise * near, cp ? 18 : 6, dt);
    if (matchClipsEnabled && !debugPose) md.rise = riseBefore + clamp(md.rise - riseBefore, -4 * dt, 4 * dt);   // never faster than a jump take-off
  }
  if (matchClipsEnabled && !debugPose) {
    const v = md.lungeVec || (md.lungeVec = { x: 0, z: 0 }), rate = cp ? 16 : 5;
    v.x = damp(v.x, lungeStep ? lungeStep.x * near : 0, rate, dt); v.z = damp(v.z, lungeStep ? lungeStep.z * near : 0, rate, dt);
    const downK = a.diveT >= 0 ? Math.min(1, a.diveT / 0.12) : a.recoverT > 0 ? Math.min(1, a.recoverT / 0.2) : 0;   // divefix df04: diving / lying - no reach rise under a body that is down
    mdl.root.position.set(a.x + v.x, a.jumpY + md.rise * (1 - downK), a.z + v.z);
  } else if (md.lungeDir) mdl.root.position.set(a.x + md.lungeDir.x * md.lunge, a.jumpY + md.rise, a.z + md.lungeDir.z * md.lunge);
  if (a.diveT >= 0 && (a.diveDx || a.diveDz)) {
    yaw = Math.atan2(a.diveDx, a.diveDz);
    // diving toward the net from close up: lie along the net instead of through it
    const sgT = S.sgn(a.team), dl = Math.hypot(a.diveDx, a.diveDz), toNet = -sgT * a.diveDz / dl, most = clamp((Math.abs(a.z) - 0.45) / 1.3, 0, 1);
    if (toNet > most) { const ph = Math.acos(most), sd = a.diveDx >= 0 ? 1 : -1; yaw = Math.atan2(sd * Math.sin(ph), -sgT * Math.cos(ph)); }
  }
  let dy = yaw - md.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
  md.yaw += dy * (1 - Math.exp(-12 * dt));
  // Clip-facing is acquired during prediction, not snapped at the hit event.
  if (matchClipsEnabled) {
    const serviceFacing = m.state === 'serve' && m.serverIdx === a.i && m.shuttle.held;
    const desired = serviceFacing ? facing + mdl.h*serveTurn(m, a, md) : md.clipFacing !== undefined ? md.clipFacing
      : cp ? facing + clamp(Math.atan2(Math.sin(md.yaw - facing), Math.cos(md.yaw - facing)), -1.2, 1.2) : md.yaw;
    const turn = Math.atan2(Math.sin(desired - previousFacing), Math.cos(desired - previousFacing));
    const planted = md.serveRelease && md.serveRelease.swing && m.clock - md.serveRelease.time < .2 && m.clock >= md.serveRelease.time;   // serve3: drop - feet planted through the follow-through
    mdl.root.rotation.y = planted ? previousFacing : serviceFacing && m.stateT < .1 ? desired : previousFacing + clamp(turn, -3.2 * dt, 3.2 * dt);   // servefix: placed for the serve = already turned
    if (serviceFacing && m.stateT < .1) md.yaw = desired;
    md.clipFacing = undefined;
  } else mdl.root.rotation.y = md.yaw;
  const speed = Math.hypot(a.vx, a.vz);
  // ---- locomotion: the step cycle advances with distance travelled (no foot sliding)
  const run = Math.min(1, speed / 3.2);
  md.phase = (md.phase || 0) + speed / 0.62 * Math.PI * dt;
  const sinY = Math.sin(md.yaw), cosY = Math.cos(md.yaw);
  const fwd = (a.vx * sinY + a.vz * cosY) / Math.max(0.01, speed), side = (a.vx * cosY - a.vz * sinY) / Math.max(0.01, speed);
  // acceleration (from the change in velocity) makes the body lean into starts and lean back on stops
  const ax = md.pvx === undefined ? 0 : (a.vx - md.pvx) / Math.max(dt, 1e-3), az = md.pvz === undefined ? 0 : (a.vz - md.pvz) / Math.max(dt, 1e-3);
  md.pvx = a.vx; md.pvz = a.vz;
  const accF = clamp((ax * sinY + az * cosY) / 30, -1, 1), accS = clamp((ax * cosY - az * sinY) / 30, -1, 1);
  md.accF = damp(md.accF || 0, accF, 10, dt); md.accS = damp(md.accS || 0, accS, 10, dt);
  // serve4. holding the shuttle (and through the follow-through) the server stands in the stance the address was verified for: no idle sway, no breathing bob, no tired hunch, half the walking lean
  const srvHold = matchClipsEnabled && !debugPose && a.team !== undefined && ((m.state === 'serve' && m.serverIdx === a.i && m.shuttle.held) || !!(md.serveRelease && md.serveRelease.swing && m.clock - md.serveRelease.time < .2));
  let by = Math.abs(Math.sin(md.phase)) * 0.055 * run;                       // two bounces per stride
  if (movingToReceive) by *= .45;
  if (speed < 0.3 && !srvHold) by += Math.sin(t * 2.6 + a.i * 1.7) * 0.012;                // idle: on the toes, breathing
  if (a.splitT > 0) by += Math.sin((0.28 - a.splitT) / 0.28 * Math.PI) * 0.1;
  // landing squash / take-off stretch
  if (md.wasAir && a.jumpY === 0) md.landT = 0.2;
  md.wasAir = a.jumpY > 0;
  md.landT = Math.max(0, (md.landT || 0) - dt);
  const squash = md.landT > 0 ? Math.sin(md.landT / 0.2 * Math.PI) * 0.12 : (a.vy > 0.5 ? -0.05 : 0);
  if (mdl.body.userData.s0 === undefined) mdl.body.userData.s0 = mdl.body.scale.x;   // the model's own size
  const s0 = mdl.body.userData.s0;
  mdl.body.scale.set(s0 * (1 + squash * 0.5), s0 * (1 - squash), s0 * (1 + squash * 0.5));
  if (srvHold && (md.serveToss || md.serveRelease)) md.accF = md.accS = 0;   // serve4. the drop stops the server: no lean from that stop
  let tiltX = ((fwd * 0.12 * run) + md.accF * 0.18) * (srvHold ? .5 : 1);                              // lean into the run / brake
  let tiltZ = (-(side * 0.1 * run) - md.accS * 0.16) * (srvHold ? .5 : 1) + (speed < 0.3 && !srvHold ? Math.sin(t * 1.3 + a.i) * 0.03 : 0);
  if (a.diveT >= 0 || a.recoverT > 0) {
    const k = a.diveT >= 0 ? Math.min(1, a.diveT / 0.12) : Math.min(1, a.recoverT / 0.2);
    tiltX = 1.25 * k; by = (0.13 + (mdl.diveLift || 0)) * k;   // lifted so belly/face rest on the floor when lying forward
  }
  if (m.state === 'point' || m.state === 'gameBreak' || m.state === 'overPending' || m.state === 'over') {
    if (a.diveT >= 0 || a.recoverT > 0) { /* divefix df02: still down from a dive - the lying pose finishes first */ }
    else if (a.mood > 0) by += Math.abs(Math.sin(t * 9)) * 0.25 * clamp(m.stateT / .2, 0, 1); else tiltX = 0.25;   // serve4. the cheer hop eases in (it started at any height: up to 0.25 m in one frame)
  }
  const fat = S.fatigue(a);
  if (fat > 0 && !srvHold && a.diveT < 0 && a.recoverT <= 0) { tiltX += 0.16 * fat; by += Math.sin(t * 7) * 0.02 * fat; }   // hunched, panting
  // low reach / lunge lean - but not on top of the dive pose: lying flat is already as low as the body goes (a crouch
  // left over from the reach used to push the chest and shoulders 0.3 m under the floor during dives)
  const lying = matchClipsEnabled && (a.diveT >= 0 || a.recoverT > 0) ? (a.diveT >= 0 ? Math.min(1, a.diveT / 0.12) : Math.min(1, a.recoverT / 0.2)) : 0;
  by -= (md.crouch || 0) * (1 - lying); tiltX += ((md.crouch || 0) * 0.9 + Math.max(0, md.lunge || 0) * 0.5) * (1 - lying);
  // how far the body is actually lying: follows the dive ramp, and on the way up stays with the (slower) body tilt, so
  // the lift and the raised chin are not dropped while the body is still pitched forward
  md.lie = Math.max(a.diveT >= 0 ? Math.min(1, a.diveT / 0.12) : a.recoverT > 0 ? Math.min(1, a.recoverT / 0.2) : 0,
    Math.min(md.lie || 0, Math.min(1, Math.max(0, mdl.body.rotation.x / 1.25))));
  if (md.lie > 0) by = Math.max(by, (0.13 + (mdl.diveLift || 0)) * md.lie);
  if (a.team !== undefined) {   // net guard: the room the pose needs in front of it (more when lying toward the net) is kept clear of the net plane
    const sgT = S.sgn(a.team), toNet = Math.max(0, -sgT * Math.cos(mdl.root.rotation.y));
    const lean = Math.max(md.lie, clamp(mdl.body.rotation.x / 1.25, 0, 1));   // lying, or just bent forward
    const need = (0.48 + toNet * (0.26 + lean * 1.15)) * (mdl.netRoom || 1), push = Math.max(0, need - mdl.root.position.z * sgT);
    md.netPush = push > (md.netPush || 0) ? push : damp(md.netPush || 0, push, 8, dt);
    mdl.root.position.z += sgT * md.netPush;

  }
  mdl.body.position.y = by;
  mdl.body.rotation.x = damp(mdl.body.rotation.x, tiltX, 14, dt);
  mdl.body.rotation.z = damp(mdl.body.rotation.z, tiltZ, 10, dt);
  // feet step along the direction of travel (forward/back or shuffling sideways) and lift off the floor
  if (mdl.rig) {
    // feet stay on the floor (the body bob/crouch bends the knees instead of lifting the feet)
    const bs = mdl.body.scale.y || 1, stance = speed < 0.3 ? 1.35 : 1.05;
    for (const leg of mdl.rig.legs) {
      const ph = md.phase + (leg.side > 0 ? 0 : Math.PI), stride = 0.13 * run;
      legTgt.set(leg.hx * stance + Math.cos(ph) * stride * side * 0.8, mdl.rig.ankleY + Math.max(0, Math.sin(ph)) * 0.07 * run - mdl.body.position.y / bs, 0.03 + Math.cos(ph) * stride * fwd);
      let footPitch = Math.sin(ph) * 0.35 * run * fwd, footYaw = 0;
      if (md.lie > 0 && mdl.diveLeg) {   // divefix df01: lying - legs straight back, toes pointed (pose solved at build time), not standing on the toes under a pitched body
        const L = (leg.L1 + leg.L2) * 0.985, phi = mdl.diveLeg[0], w = md.lie * md.lie * (3 - 2 * md.lie);
        legTgt.x += (leg.hx * 1.15 - legTgt.x) * w; legTgt.y += (leg.thigh.position.y - L * Math.cos(phi) - legTgt.y) * w; legTgt.z += (L * Math.sin(phi) - legTgt.z) * w;
        // the foot stays flat on the court while the body is still upright-ish and turns out onto its inner edge as the body goes down
        const rx = Math.max(0, mdl.body.rotation.x), u = clamp((rx / 1.25 - 0.1) / 0.5, 0, 1), s = u * u * (3 - 2 * u);
        footPitch = -rx * (1 - s) + mdl.diveLeg[1] * s; footYaw = leg.side * mdl.diveLeg[2] * s;
        legTgt.y += L * 0.25 * Math.sin(Math.PI * s) * w;
      }
      SPAnim.legIK(mdl, leg, legTgt, footPitch, footYaw);
    }
  }
  // head: small idle drift, droops when tired, glances toward the shuttle
  mdl.head.rotation.z = Math.sin(t * 1.7 + a.i * 2.1) * 0.04 - tiltZ * 0.4;
  mdl.head.rotation.x = damp(mdl.head.rotation.x, S.fatigue(a) * 0.18 - tiltX * 0.3, 4, dt);
  if (md.lie > 0) mdl.head.rotation.x = Math.min(mdl.head.rotation.x, (mdl.diveHeadX || 0) * md.lie);   // lying: chin up, face stays above the floor
  if (s.live || s.held) {
    const la = Math.atan2(s.p.x - a.x, s.p.z - a.z) - md.yaw;
    const hy = clamp(Math.atan2(Math.sin(la), Math.cos(la)), -0.6, 0.6);
    mdl.head.rotation.y = damp(mdl.head.rotation.y, hy, 6, dt);
  } else mdl.head.rotation.y = damp(mdl.head.rotation.y, Math.sin(t * 0.5 + a.i) * 0.2, 2, dt);
  if (md.lie > 0) { const lim = 0.6 - 0.4 * md.lie; mdl.head.rotation.y = clamp(mdl.head.rotation.y, -lim, lim); }   // divefix df01: a head turned far to the side put cheek / wool / whiskers through the court and the guard lifted the whole body
  // racket arm
  const sh = m.shuttle, holding = m.state === 'serve' && a.i === m.serverIdx && sh.held;
  const incoming = sh.live && !sh.netted && sh.lastTeam !== a.team;
  const ownInput = session && session.me === a.i;
  const charge = ownInput && hold.on;
  const power = a.hitQueue > 0 ? a.hitPower : charge ? chargeNow()
    : ownInput && session.windupInput?.until > performance.now() ? session.windupInput.power : undefined;
  const preparingShot = matchClipsEnabled && !debugPose && incoming && m.state === 'rally' &&
    a.swingT < 0 && a.diveT < 0 && a.recoverT <= 0 && power !== undefined;
  if (!preparingShot) md.windup = null;
  const RO = READY_OUT[a.char] || READY_OUT._;
  const bwR = mdl.fitBubble, RDY = mdl.fitReady || (mdl.fitReady = bwR ? { s: [POSE.ready.s[0] + 0.2, POSE.ready.s[1] + 0.14 + (bwR[0] - 1) * 0.3 + RO[0]], e: [POSE.ready.e[0] + 0.3, POSE.ready.e[1]], w: POSE.ready.w }   // helmet worn: racket lower and wider
    : RO[0] ? { s: [POSE.ready.s[0], POSE.ready.s[1] + RO[0]], e: POSE.ready.e, w: POSE.ready.w } : POSE.ready);
  const REST = mdl.fitRest || (mdl.fitRest = RO[1] ? { s: [FREE.rest.s[0], FREE.rest.s[1] + RO[1]], e: FREE.rest.e, w: FREE.rest.w } : FREE.rest);
  let pose = RDY, rate = 10, fpose = REST;
  // a new swing started: if we were tracking an incoming shuttle it was a real hit, so the racket is
  // already at the contact frame (k = 0.38); otherwise it is a fresh swing from the start
  if (a.swingT >= 0 && !(md.prevSwingT >= 0 && a.swingT >= md.prevSwingT)) {
    let lp = md.lastPred && t - md.lastPred.at < 0.2 ? md.lastPred : null;
    // not predicted (e.g. a quick exchange), but the shuttle is right here: treat it as the contact anyway
    const fromAddress = md.serveRelease && Math.abs(m.clock - md.serveRelease.time) < .06;   // servefix: a serve is hit from the address - no contact point to step / rise to
    if (!lp && !fromAddress && sh.live && Math.hypot(sh.p.x - a.x, sh.p.z - a.z) < 1.6) { lp = md.lastPred = { at: t, x: sh.p.x, y: sh.p.y, z: sh.p.z, type: swingType(sh.p.y) }; }
    md.swingMode = lp ? 'contact' : 'fresh';
    md.swingKind = lp ? lp.type : swingType(a.swingHigh ? 2 : 0.8);
  }
  md.prevSwingT = a.swingT;
  if (a.diveT >= 0 || a.recoverT > 0) {
    const reach = a.diveT >= 0 ? 1 : clamp(a.recoverT / .48, 0, 1);
    const blend = reach * reach * (3 - 2 * reach);
    pose = mixPose(RDY, POSE.dive, blend);
    fpose = mixPose(REST, FREE.dive, blend);
    rate = 16;
  }
  else if (a.swingT >= 0) {
    const k = md.swingMode === 'contact' ? 0.38 + clamp(a.swingT / 0.4, 0, 1) * 0.62 : clamp(a.swingT / 0.4, 0, 1);
    pose = swingPose(md.swingKind, k); rate = 0; if (md.swingKind === 'hi' && k < 0.6) fpose = FREE.up;
  }
  else if (preparingShot) {
    // Commit the wind-up on input. The hit event still owns contact and the follow-through.
    const at = md.pred || sh.p;
    const shot = humanShotAt(a, at.shotY ?? at.y, a.input?.y || 0, power);
    if (!md.windup || md.windup.shot !== shot) {
      const clip = selectMatchStroke(a, mdl.h, {x:at.x,y:at.y,z:at.z,shot});
      md.windup = {clip, shot, time:0};
    }
    if (md.windup.clip) {
      const contact = SPAnim.CLIPS[md.windup.clip].contact;
      const timeLeft = md.pred?.t ?? .3;
      const clock = Math.max(contact * .48, contact - Math.max(.045, timeLeft));
      md.windup.time = Math.max(md.windup.time, clock);
      const prep = SPAnim.sample(md.windup.clip, md.windup.time);
      pose = prep.arm; fpose = prep.free; rate = 17;
    }
  }
  else if (movingToReceive) {
    pose = POSE.runReady;
  }
  else if (md.pred && md.pred.t < 0.55 && a.diveT < 0 && a.recoverT <= 0) {
    const reach = clamp(1 - md.pred.t / .55, 0, 1);
    pose = mixPose(RDY, md.pred.type === 'hi' ? POSE.cockHi : RDY, .28 * reach);
  }
  else if (a.mood > 0 && (m.state === 'point' || m.state === 'gameBreak')) {
    const lift = Math.sin(Math.PI * clamp(m.stateT / .85, 0, 1));
    pose = mixPose(RDY, POSE.cheer, lift); fpose = mixPose(REST, FREE.up, lift);
  }
  else if (holding) {
    pose = POSE.serve;
    fpose = FREE.hold;
    if (a.char === 'panda') fpose = FREE.holdPanda;
    else if (a.char === 'penguin') fpose = FREE.holdPenguin;
    else if ((a.char === 'bear' || a.char === 'hamster' || a.char === 'frog') && a.gear?.includes('as_head')) fpose = FREE.holdHelmet;
    if (md.serveAddress && md.serveSetup && FREE[md.serveSetup.fp]) fpose = FREE[md.serveSetup.fp];   // A8: the hold of the chosen setup
  }
  else if (hold.on && session && a.i === session.me) { const c = chargeNow(); pose = mixPose(RDY, POSE.cockHi, c); mdl.body.position.y -= c * 0.06; }
  else if (incoming) {
    // get the racket back early as the shuttle comes in
    const d = Math.hypot(sh.p.x - a.x, sh.p.z - a.z);
    const prep = clamp(1 - (d - 0.6) / 2.2, 0, 1);
    if (prep > 0) { const hi = sh.p.y > 1.45; pose = mixPose(RDY, hi ? POSE.cockHi : POSE.cockLo, prep * 0.85); if (hi) fpose = mixPose(REST, FREE.up, prep); }
  }
  // the non-racket arm swings opposite the legs while running
  if (fpose === REST && run > 0.05) fpose = { s: [REST.s[0] + Math.sin(md.phase) * 0.7 * run * Math.sign(fwd || 1), REST.s[1]], e: [REST.e[0] - 0.3 * run, REST.e[1]], w: 0 };
  if (debugPose && session && a.i === session.me) { pose = debugPose.k !== undefined ? swingPose(debugPose.hi, debugPose.k) : POSE[debugPose.name]; fpose = debugPose.free ? FREE[debugPose.free] : fpose; rate = 0; }
  if (matchClipsEnabled && !debugPose) { mdl.arm.rotation.y = 0; mdl.armEl.rotation.y = 0; mdl.wrist.rotation.y = 0; mdl.wrist.rotation.z = 0; }
  if (matchClipsEnabled && !debugPose && rate > 0) {
    // Ease from the displayed grip to a complete target. Reusing individual Euler
    // angles from a clearance correction can keep the wrist folded after a dive.
    setArm(mdl, 'arm', pose, 0, dt);
    [mdl.arm, mdl.armEl, mdl.wrist].forEach((joint,i)=>{
      joint.quaternion.slerp(previousSolved[i], Math.exp(-rate*dt));
    });
  } else setArm(mdl, 'arm', pose, rate, dt);
  setArm(mdl, 'free', fpose, debugPose ? 0 : 9, dt);
  if (matchClipsEnabled && !debugPose) {
    const ev = md.strokeEvent;
    if (ev) {
      const clip = selectMatchStroke(a, mdl.h, ev);
      md.stroke = clip ? { clip, elapsed: 0, event: ev } : null;
      md.strokeEvent = null;
    }
    if (m.state !== 'rally' || a.diveT >= 0 || a.recoverT > 0) md.stroke = null;
    const stroke = md.stroke;
    if (stroke) {
      const clip = stroke.clip, ct = SPAnim.CLIPS[clip].contact + stroke.elapsed;
      const contact = SPAnim.CLIPS[clip].contact, length = SPAnim.clipLength(clip);
      const q = SPAnim.sample(clip, ct);
      // Layer authored arms over distance-driven feet. Recovery yields gradually to locomotion.
      const blend = clamp((length - ct) / .22, 0, 1);
      // Independent authored state: never derive it from last rendered corrected Euler angles.
      const ap=mixPose(pose,q.arm,blend);
      const armNodes=[mdl.arm,mdl.armEl,mdl.wrist];
      const clean=[new THREE.Quaternion().setFromEuler(new THREE.Euler(ap.s[0],0,ap.s[1]*mdl.h,'XYZ')),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(ap.e[0],0,ap.e[1]*mdl.h,'XYZ')),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(ap.w,0,0,'XYZ'))];
      const boundary=(m.state==='serve'?'serve':'rally')+':'+clip;
      if(!md.armLayer || md.armLayer.boundary!==boundary || (stroke && stroke.elapsed===0)) {
        md.armLayer={boundary,authored:clean.map(q=>q.clone()),correction:null};
      }
      md.armLayer.authored=clean.map(q=>q.clone());
      armNodes.forEach((n,i)=>n.quaternion.copy(md.armLayer.authored[i]));
      setArm(mdl, 'free', mixPose(fpose,q.free,blend), 0, dt);
      const target = stroke.event;
      if (target && stroke.elapsed < .16) {
        // Measure the selected clip's contact pose, not the old hi/mid/lo calibration.
        // Temporarily sampling joints does not render or move the root/feet.
        const rotations = [mdl.arm, mdl.armEl, mdl.wrist].map(n => n.quaternion.clone());
        const contactPose = SPAnim.sample(clip, contact);
        setArm(mdl, 'arm', contactPose.arm, 0, 0);
        mdl.root.updateMatrixWorld(true);
        const localTip = mdl.wrist.localToWorld(new THREE.Vector3(0,-0.71,0));
        mdl.root.worldToLocal(localTip);
        [mdl.arm, mdl.armEl, mdl.wrist].forEach((n,i)=>n.quaternion.copy(rotations[i]));
        const dx=target.x-(target.ax===undefined?a.x:target.ax), dz=target.z-(target.az===undefined?a.z:target.az);
        const desired=Math.atan2(dx,dz)-Math.atan2(localTip.x,localTip.z);
        const relative=Math.atan2(Math.sin(desired-facing),Math.cos(desired-facing));
        md.clipFacing=facing+clamp(relative,-1.2,1.2);
      }

      const w = clamp(1-stroke.elapsed/.16,0,1);
      const layerNodes=[mdl.arm,mdl.armEl,mdl.wrist,mdl.rig.chest];
      const base=layerNodes.map(n=>n.quaternion.clone());
      const aim=base;
      if(w>0){
        if(stroke && stroke.elapsed===0){
          md.armLayer.correction=base.map((q,i)=>q.clone().invert().multiply(previousSolved[i]));
        }
        // Solver warm start is a separate pose, not next frame's authored data.
        const fitTarget=new THREE.Vector3(target.x,target.y,target.z);
        if(stroke && stroke.elapsed===0) mdl.rig.chest.quaternion.copy(previousSolved[3]);   // clips do not author the chest: start it where it was rendered
        const fitError=fitMatchClean(mdl,fitTarget);
        if(stroke && md.armLayer.correction){
          // Lower contact error wins; an exact tie keeps the warm start (continuity).
          const cleanSolved=layerNodes.map(n=>n.quaternion.clone());
          layerNodes.forEach((n,i)=>n.quaternion.copy(aim[i]).multiply(md.armLayer.correction[i]));
          const warmError=fitMatchRacket(mdl,fitTarget,1);
          if(window.__matchFitTrace) window.__matchFitTrace({player:a.i,clip,clock:m.clock,first:!!(stroke && stroke.elapsed===0),stroke:!!stroke,clean:fitError,warm:warmError});
          // Keep the warm solution unless the clean solve is better by a full solver step.
          if(warmError>fitError+.02) layerNodes.forEach((n,i)=>n.quaternion.copy(cleanSolved[i]));
        }
        let correction=layerNodes.map((n,i)=>aim[i].clone().invert().multiply(n.quaternion));
        if(md.armLayer.correction && !(stroke && stroke.elapsed===0)) correction=correction.map((q,i)=>{
          const prev=md.armLayer.correction[i],angle=prev.angleTo(q);
          return prev.clone().slerp(q,angle?Math.min(1,8*dt/angle):1);
        });
        md.armLayer.correction=correction.map(q=>q.clone());
        const weight=w*w*(3-2*w);
        layerNodes.forEach((n,i)=>n.quaternion.copy(base[i]).multiply(new THREE.Quaternion().slerp(correction[i],weight)));
      }else{
        md.armLayer.correction=null;
        layerNodes.forEach((n,i)=>n.quaternion.copy(base[i]));
      }
      md.matchClip = clip;
      if (stroke) {
        if (stroke.elapsed === 0) {
          mdl.root.updateMatrixWorld(true);
          const hp=mdl.wrist.localToWorld(new THREE.Vector3(0,-0.71,0));
          md.clipMeasurement = {clip,shot:target.shot,team:a.team,hand:mdl.h,character:a.char,contactTime:ct,expected:contact,
            receivedClock:target.receivedClock,renderClock:m.clock,target:[target.x,target.y,target.z],
            athleteAtEvent:[target.athleteX,target.athleteZ],athleteAtRender:[a.x,a.z],
            error:hp.distanceTo(new THREE.Vector3(target.x,target.y,target.z))};
          (window.__matchClipHits ||= []).push(md.clipMeasurement);
          if(window.__matchClipHits.length>1000) window.__matchClipHits.shift();
        }
        stroke.elapsed += dt;
        if (ct >= length) {
          md.stroke=null;
          // Save the outgoing full-body pose before ready takes ownership.
          md.readyHandoff={elapsed:0,nodes:[mdl.body,mdl.rig.hips,mdl.rig.chest,mdl.head,...mdl.rig.legs.flatMap(l=>[l.thigh,l.knee,l.ankle])].map(node=>({node,p:node.position.clone(),q:node.quaternion.clone()}))};
        }
      }
    }
  }
  if(md.readyHandoff && (md.stroke || cp || a.swingT>=0 || a.diveT>=0 || speed>=0.3 || m.state!=='rally')) md.readyHandoff=null;
  if (matchClipsEnabled && !debugPose && holding && mdl.rig && !md.stroke) {
    // Prepare once, then carry the address with the player. Refitting a held
    // shuttle every frame makes the wrist oscillate between IK solutions.
    const joints=[mdl.arm,mdl.armEl,mdl.wrist,mdl.rig.chest];
    const turnNow = serveTurn(m, a, md);
    if (!md.serveAddress || md.serveAddressTurn !== turnNow) {   // serve4. also when the court changes without a rally in between
      md.serveAddressTurn = turnNow;
      setArm(mdl,'arm',SPAnim.sample('misc_serveShortBH',.60).arm,0,0);
      setArm(mdl,'free',fpose,0,0);
      // A8: one verified setup per character x hand x outfit (serveSetup, memoised). No online pose search any more.
      const setup = serveSetup(mdl, a, serveCross(m, a, mdl));
      md.serveSetup = setup; md.serviceGrip = setup ? setup.grip : undefined; md.serveGripAngle = setup ? setup.angle : 0;
      if (setup) {
        [mdl.arm, mdl.armEl, mdl.wrist].forEach((node,i) => node.quaternion.fromArray(setup.q[i]));
        if (FREE[setup.fp]) setArm(mdl,'free',FREE[setup.fp],0,0);
      }
      md.serveAddress=joints.map(j=>j.quaternion.clone());
    }
    joints.forEach((j,i)=>j.quaternion.copy(md.serveAddress[i]));
    md.matchClip='serveHold';
  } else md.serveAddress=null;
  if(md.armLayer && (!md.matchClip || a.diveT>=0 || m.state!=='rally')) md.armLayer=null;
  // Opt-in first integration: only grounded, stationary rally readiness/split-step.
  // Shot prediction, serves, movement, dives and all contact poses stay procedural.
  if (matchClipsEnabled && mdl.rig && m.state === 'rally' && speed < 0.3 &&
      a.jumpY === 0 && a.diveT < 0 && a.recoverT <= 0 && a.swingT < 0 &&
      !md.stroke && !cp && !movingToReceive && !preparingShot && !(hold.on && session && a.i === session.me) && !debugPose) {
    const name = a.splitT > 0 ? 'splitStep' : 'ready';
    const clipTime = name === 'splitStep' ? clamp((0.28 - a.splitT) / 0.28, 0, 1) * 0.6 : t;
    if (!md.readyHandoff && md.readyFrame !== md.frameNo - 1)   // fresh entry: blend in from the pose it has now
      md.readyHandoff={elapsed:0,nodes:[mdl.body,mdl.rig.hips,mdl.rig.chest,mdl.head,...mdl.rig.legs.flatMap(l=>[l.thigh,l.knee,l.ankle])].map(node=>({node,p:node.position.clone(),q:node.quaternion.clone()}))};
    md.readyFrame = md.frameNo;
    mdl.body.position.y = 0;
    mdl.body.rotation.x = 0; mdl.body.rotation.z = 0;
    SPAnim.apply(mdl, SPAnim.sample(name, clipTime), { noJump: true });
    if (RO[0]) mdl.arm.rotation.z += RO[0] * mdl.h;   // the clip snaps the racket arm to POSE.ready: same clearance as RDY
    if(md.readyHandoff) {
      const handoff=md.readyHandoff, u=clamp(handoff.elapsed/0.22,0,1), blend=u*u*(3-2*u);
      for(const prev of handoff.nodes) {
        const targetP=prev.node.position.clone(),targetQ=prev.node.quaternion.clone();
        prev.node.position.copy(prev.p).lerp(targetP,blend);
        prev.node.quaternion.copy(prev.q).slerp(targetQ,blend);
      }
      handoff.elapsed+=dt;
      if(u>=1)md.readyHandoff=null;
    }
    md.matchClip = name;
  }
  if (matchClipsEnabled && mdl.rig && !debugPose) {
    const owner = md.stroke ? 'stroke' : (md.matchClip || 'procedural');
    if (owner !== md.armOwner) md.armFade = owner === 'stroke' || md.armOwner === undefined ? null : { elapsed: 0, from: previousSolved };
    md.armOwner = owner;
    if (md.armFade) {
      md.armFade.elapsed += dt;
      const u = clamp(md.armFade.elapsed / 0.1, 0, 1), k = u * u * (3 - 2 * u);
      const layerOwned = owner !== 'procedural' && owner !== 'ready' && owner !== 'splitStep';
      [mdl.arm, mdl.armEl, mdl.wrist, mdl.rig.chest].forEach((n, i) => {
        if (i === 3 && !layerOwned) return;   // chest belongs to locomotion / ready handoff there
        const to = n.quaternion.clone(); n.quaternion.copy(md.armFade.from[i]).slerp(to, k);
      });
      if (u >= 1) md.armFade = null;
    }
  }
  if (matchClipsEnabled && !debugPose && mdl.rig) {
    // Continuous guard: blend the racket arm toward a pose that is clear of the floor (ready; lying in a dive: racket
    // held up) by the smallest amount that lifts the racket clear. The wrist-bending guard below is the safety net.
    mdl.root.updateMatrixWorld(true);
    const rimToo = md.lie > 0;   // divefix df03: lying, the rim of the racket head counts too (it went into the court while the axis was clear, and the body was lifted for it)
    const low = () => { let mn = 9; for (const y of [-0.4, -0.6, -0.71, -0.86]) mn = Math.min(mn, mdl.wrist.localToWorld(guardV.set(0, y, 0)).y);
      if (rimToo) for (const p of [[0.155, -0.71], [-0.155, -0.71], [0.11, -0.86], [-0.11, -0.86], [0, -0.925]]) mn = Math.min(mn, mdl.wrist.localToWorld(guardV.set(p[0], p[1], 0)).y - 0.012);
      return mn; };
    if (low() < 0.06) {
      const nodes = [mdl.arm, mdl.armEl, mdl.wrist], from = nodes.map(n => n.quaternion.clone());
      for (const p of [RDY, POSE.cockHi, POSE.hitHi]) {
      const safe = [new THREE.Quaternion().setFromEuler(new THREE.Euler(p.s[0], 0, p.s[1] * mdl.h, 'XYZ')), new THREE.Quaternion().setFromEuler(new THREE.Euler(p.e[0], 0, p.e[1] * mdl.h, 'XYZ')), new THREE.Quaternion().setFromEuler(new THREE.Euler(p.w, 0, 0, 'XYZ'))];
      const set = (u) => { nodes.forEach((n, i) => n.quaternion.copy(from[i]).slerp(safe[i], u)); mdl.arm.updateMatrixWorld(true); return low(); };
      let lo = 0, hi = 1;
      if (set(1) >= 0.06) { for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; if (set(mid) >= 0.06) hi = mid; else lo = mid; } set(hi); break; }
      set(0);
      }
    }
  }
  if (md.serveRelease && md.stroke) {
    const release=md.serveRelease, age=m.clock-release.time, joints=[mdl.arm,mdl.armEl,mdl.wrist];
    const push=Math.sin(Math.PI*.5*clamp(age/.12,0,1));
    const fade=release.swing ? clamp((age-.13)/.42,0,1) : clamp((age-.12)/.23,0,1), ease=release.swing ? fade*fade*fade*(fade*(fade*6-15)+10) : fade*fade*(3-2*fade), mv=release.mv||[1,1];   // serve4. swing: a slow smooth blend
    const target=joints.map(n=>n.quaternion.clone());
    joints.forEach((n,i)=>n.quaternion.copy(release.joints[i]));
    const swingAxis = new THREE.Vector3(0,mdl.h,-.32*mdl.h).normalize();
    if (release.swing) {   // serve3: drop - follow-through along the arc of the swing (decaying), then the hand-over below
      serveFollowPose(mdl, release.swing, age, release.high);
    } else {
    mdl.arm.quaternion.premultiply(sq1.setFromAxisAngle(swingAxis,(release.high ? .28 : .15)*push));
    mdl.armEl.rotation.x -= (release.high ? .28 : .10) * mv[1] * push;
    }
    // servefix: release tail - after the push the arm turns from where it was drawn toward the clip pose (rate limited), not along a slerp recomputed every frame
    if (release.swing) joints.forEach((n,i)=>n.quaternion.slerp(target[i],ease));   // serve4. from the follow-through pose to the clip pose, both moving: no rate limiter (it let the racket go 0.48 m in a frame)
    else if (fade > 0 && release.cur && dt > 0) joints.forEach((n,i)=>n.quaternion.copy(release.cur[i]).rotateTowards(target[i], dt*(3+24*ease)));
    else joints.forEach((n,i)=>n.quaternion.slerp(target[i],ease));
    release.cur = joints.map(n=>n.quaternion.clone());
    if (release.free) {   // A8: the hand that let go swings out of the racket's way, then joins the stroke clip
      const u=clamp(age/.09,0,1), out=.5*u*u*(3-2*u), way=serveAways[mv[2]||0], toFree=mdl.free.quaternion.clone(), toEl=mdl.freeEl.quaternion.clone();
      mdl.free.quaternion.copy(release.free[0]).premultiply(sq1.setFromAxisAngle(serveX,-way[1]*out)).premultiply(sq1.setFromAxisAngle(upV,-mdl.h*way[0]*out)).slerp(toFree,ease);
      mdl.freeEl.quaternion.copy(release.free[1]).slerp(toEl,ease);
      if (age<.12) mdl.head.rotation.y=release.headY;   // the glance follows the shuttle only after the racket has left the head's side
    }
    if(fade>=1)md.serveRelease=null;
  }
  const waitingForHit = md.closePrep && incoming && !movingToReceive && !preparingShot && a.swingT < 0 && a.diveT < 0 && a.recoverT <= 0 && !md.stroke && !debugPose;
  if (preparingShot && md.pred && md.pred.t < .15 && !md.stroke) {
    const shoulder = mdl.arm.quaternion.clone(), elbow = mdl.armEl.quaternion.clone();
    foldMatchArm(mdl, new THREE.Vector3(md.pred.x, md.pred.y, md.pred.z));
    const remaining = clamp(md.pred.t / .15, 0, 1);
    mdl.arm.quaternion.slerp(shoulder, remaining);
    mdl.armEl.quaternion.slerp(elbow, remaining);
  }
  if (waitingForHit && md.closePrep.grip) {
    [mdl.arm, mdl.armEl, mdl.wrist].forEach((joint,i)=>joint.quaternion.copy(md.closePrep.grip[i]));
  }
  const serviceArm = md.serveRelease && md.stroke && m.clock-md.serveRelease.time < (md.serveRelease.swing ? .56 : .35)
    ? [mdl.arm,mdl.armEl,mdl.wrist].map(j => j.quaternion.clone()) : null;
  const groundY = mdl.root.position.y;   // servefix: root height before the guards (they lift the body for a racket pose the hold does not keep)
  floorGuard(mdl);
  if (a.team !== undefined) guardMatchPose(mdl, a.team, !!md.checkAt, previousSolved, dt);
  if (waitingForHit) {
    // Carry the cleared grip with the torso until input commits a stroke.
    md.closePrep.grip = [mdl.arm, mdl.armEl, mdl.wrist].map(joint=>joint.quaternion.clone());
  }
  if (mdl.update) mdl.update(dt, t);
  if (a.team !== undefined) {
    supportMatchPose(mdl);
    guardNet(mdl, a.team, dt, !!md.checkAt);
  }
  if (serviceArm) {
    [mdl.arm,mdl.armEl,mdl.wrist].forEach((joint,i) => joint.quaternion.copy(serviceArm[i]));
    const age=m.clock-md.serveRelease.time;
    const keep=1-clamp((age-.09)/.22,0,1);
    mdl.rig.chest.quaternion.slerp(md.serveRelease.chest,keep);
    mdl.head.quaternion.slerp(md.serveRelease.head,keep);
    if (age > 0) serveFloor(mdl);   // servefix: the protected arm skips the floor guard - after the hit frame the racket is bent off the court again
    mdl.root.position.y = groundY; if (md.serveRelease.swing) serveHoldGround(mdl, a); else serveGround(mdl);   // and the body stands on the floor for THIS pose (as in the hold), not for the guarded one (serve4. on its feet, as the hold)
    md.serveTail = { q: [mdl.arm,mdl.armEl,mdl.wrist].map(j => j.quaternion.clone()), time: m.clock };
  } else if (md.serveTail) {   // servefix: release tail - the protected arm eases into the guarded pose instead of switching to it
    const u = clamp((m.clock - md.serveTail.time) / .22, 0, 1), k = u * u * (3 - 2 * u);
    if (u < 1 && m.clock >= md.serveTail.time && m.state === 'rally' && a.diveT < 0) { [mdl.arm,mdl.armEl,mdl.wrist].forEach((joint,i) => { const to = joint.quaternion.clone(); joint.quaternion.copy(md.serveTail.q[i]).slerp(to, k); }); serveFloor(mdl); mdl.root.position.y = groundY; serveGround(mdl); }
    else md.serveTail = null;
  }
  if (holding && md.serveAddress && md.serviceGrip?.free) mdl.free.quaternion.fromArray(md.serviceGrip.free);
  if (holding && md.serveAddress && md.serviceGrip?.palmAxis) {
    [mdl.arm,mdl.armEl,mdl.wrist].forEach((joint,i) => joint.quaternion.copy(md.serveAddress[i]));
    mdl.rig.chest.quaternion.identity(); mdl.head.rotation.set(.02,-mdl.h*.34,0);
  }
  if (holding && md.serveAddress && md.serviceGrip?.freeEl) mdl.freeEl.quaternion.fromArray(md.serviceGrip.freeEl);
  if (holding && md.serveAddress && md.serviceGrip?.palmAxis && a.team !== undefined) { mdl.root.position.y = groundY; serveHoldGround(mdl, a); }   // servefix: the address is back on the arm - stand on the floor for THIS pose (serve4. on the feet, never lifted for the racket)
  if (holding && md.serveAddress && md.serveToss) serveTossPose(mdl, md, m, a);   // serve3: drop - the racket swings to meet the falling shuttle
  if (holding && md.serveAddress && a.team !== undefined) serveRacketUp(mdl, md);   // serve4. a lean of the body must not put the racket under the court: the arm gives way, not the body
  servePrepSlice(md, a, m);   // serve4. address search and swing planning, a few ms per frame, long before the key
  if (matchClipsEnabled && md.checkAt && md.clipMeasurement) {
    mdl.root.updateMatrixWorld(true);
    const hp = mdl.wrist.localToWorld(new THREE.Vector3(0,-0.71,0));
    const c = md.checkAt;
    md.clipMeasurement.postGuardError = hp.distanceTo(new THREE.Vector3(c.x,c.y,c.z));
    md.clipMeasurement.racketAtRender = hp.toArray();
    md.clipMeasurement = null;
  }
  if (matchClipsEnabled) {
    mdl.root.updateMatrixWorld(true);
    const tip=mdl.wrist.localToWorld(new THREE.Vector3(0,-0.71,0));
    const joints=[mdl.root,mdl.arm,mdl.armEl,mdl.wrist].map(n=>n.quaternion.clone());
    if(md.continuity && window.__captureClipSequence) window.__captureClipSequence({player:a.i,clip:md.matchClip||null,dt,
      racketDelta:tip.distanceTo(md.continuity.tip), angles:joints.map((q,i)=>q.angleTo(md.continuity.joints[i])),
      clock:m.clock,root:[a.x,a.jumpY,a.z]});
    md.continuity={tip,joints};
  }
  if (md.checkAt && window.__contacts) {   // debug: how far the drawn racket head is from the shuttle at contact
    const hp = mdl.wrist.localToWorld(new THREE.Vector3(0, -0.71, 0)), c = md.checkAt;
    const hl = md.headLocal && md.headLocal[md.swingKind], ad = Math.hypot(c.x - a.x, c.z - a.z);
    window.__contacts.push({ d: +Math.hypot(hp.x - c.x, hp.y - c.y, hp.z - c.z).toFixed(2), dy: +(hp.y - c.y).toFixed(2), dxz: +Math.hypot(hp.x - c.x, hp.z - c.z).toFixed(2), h: +c.y.toFixed(2), reachDist: +ad.toFixed(2), headR: hl ? +hl.r.toFixed(2) : null, headY: hl ? +hl.y.toFixed(2) : null, lunge: +(md.lunge || 0).toFixed(2), swingT: +a.swingT.toFixed(2), yawErr: +(Math.atan2(Math.sin(md.yaw - yaw), Math.cos(md.yaw - yaw))).toFixed(2), kind: md.swingKind, mode: md.swingMode });
  }
  md.checkAt = null;
  md.shadow.position.set(mdl.root.position.x, courtLineY + .001, mdl.root.position.z);
  md.shadow.scale.setScalar(1 - Math.min(0.5, a.jumpY * 0.4));
  if (a.emote !== md.emoteShown) {
    if (md.emoteSprite) { mdl.root.remove(md.emoteSprite); md.emoteSprite.material.dispose(); md.emoteSprite = null; }
    if (a.emote) { md.emoteSprite = emojiSprite(EMOTES[a.emote - 1] || '❤️'); mdl.root.add(md.emoteSprite); md.emoteBorn = t; }
    md.emoteShown = a.emote;
  }
  if (md.emoteSprite) { const k = Math.min(1, (t - md.emoteBorn) * 6); md.emoteSprite.position.y = 2.35 + Math.sin(t * 4) * 0.05; md.emoteSprite.scale.setScalar(0.85 * k); }
}

// confetti burst from above the court when you score
const CONF_N = 260;
const confetti = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.12, 0.07), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }), CONF_N);
confetti.frustumCulled = false; confetti.visible = false; scene.add(confetti);
const confP = Array.from({ length: CONF_N }, () => ({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, r: 0, w: 0, life: 0 }));
{ const cc = [0xff5e7a, 0xffc94d, 0x6b8cff, 0x5bbf8a, 0xc58cff, 0xffffff, 0x7fe3ff], c = new THREE.Color(); for (let i = 0; i < CONF_N; i++) confetti.setColorAt(i, c.setHex(cc[i % cc.length])); }
let confLive = 0;
function confettiBurst(zs) {
  for (const p of confP) {
    p.x = rand(-6, 6); p.y = rand(6, 9); p.z = zs * rand(1, 8);
    p.vx = rand(-1.5, 1.5); p.vy = rand(-1, 2); p.vz = rand(-1.5, 1.5); p.r = rand(0, 6); p.w = rand(4, 11); p.life = rand(3, 4.5);
  }
  confLive = 4.5; confetti.visible = true;
}
const confD = new THREE.Object3D();
function confettiTick(dt) {
  if (confLive <= 0) return;
  confLive -= dt;
  for (let i = 0; i < CONF_N; i++) {
    const p = confP[i];
    p.life -= dt; p.vy = Math.max(p.vy - 4 * dt, -1.1); p.vx *= 1 - dt * 0.8; p.vz *= 1 - dt * 0.8;
    p.x += (p.vx + Math.sin(p.r) * 0.4) * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.r += p.w * dt;
    confD.position.set(p.x, p.life > 0 && p.y > 0.05 ? p.y : -20, p.z); confD.rotation.set(p.r, p.r * 0.7, p.r * 0.3); confD.updateMatrix();
    confetti.setMatrixAt(i, confD.matrix);
  }
  confetti.instanceMatrix.needsUpdate = true;
  if (confLive <= 0) confetti.visible = false;
}

const upV = new THREE.Vector3(0, 1, 0), vdir = new THREE.Vector3();
function animateShuttle(m) {
  const s = m.shuttle;
  const md = session.models[m.serverIdx];
  shuttleMesh.userData.occlusionCue.visible = !!s.live && !s.held;
  shuttleMesh.position.set(s.p.x, s.p.y + 0.05, s.p.z);
  if (s.held) {
    shuttleMesh.quaternion.setFromUnitVectors(upV, vdir.set(0, -1, 0));
    if (md && md.model.freeWr) {
      const mdl=md.model;
      if (md.serveAddress && md.serviceGrip) {
        mdl.freePaw.localToWorld(shuttleMesh.position.fromArray(md.serviceGrip.anchor));
        vdir.set(0,1,0).applyQuaternion(mdl.freePaw.getWorldQuaternion(sq1)).normalize();
        shuttleMesh.quaternion.setFromUnitVectors(upV, vdir);
      } else {
        heldCork(mdl,shuttleMesh.position);
        vdir.set(-mdl.h*.147,-.908,.394).applyQuaternion(mdl.root.quaternion).normalize();
        shuttleMesh.quaternion.setFromUnitVectors(upV,vdir);
        if (md.serveAddress && md.serveGripAngle) {
          // Rotate the held shuttle about the fingers in the player's frame.
          const axis = gripAxis.set(1,0,0).applyQuaternion(mdl.root.quaternion);
          gripTurn.setFromAxisAngle(axis,md.serveGripAngle);
          mdl.freeWr.getWorldPosition(gripPivot);
          shuttleMesh.position.sub(gripPivot).applyQuaternion(gripTurn).add(gripPivot);
          shuttleMesh.quaternion.premultiply(gripTurn);
        }
      }
    }
  if (md && md.serveCatch) { const u = clamp((m.clock - md.serveCatch.time) / .15, 0, 1); if (u >= 1 || md.serveToss) md.serveCatch = null; else shuttleMesh.position.lerpVectors(md.serveCatch.from, shuttleMesh.position, u * u * (3 - 2 * u)); }   // serve4. a predicted drop the server did not confirm: back into the paw
  if (md && md.serveToss && md.serveToss.swing && !md.serveToss.swing.noDrop) {   // serve3: drop - ballistic fall from the paw to where the racket meets it
    const T = md.serveToss, P = shuttleMesh.position;
    if (!T.from) { T.from = P.clone(); T.fromQ = shuttleMesh.quaternion.clone(); }
    serveDropPose(md.model, T.swing, T.from, T.fromQ, clamp((m.clock - T.time) / T.d, 0, 1), T.d, P, shuttleMesh.quaternion);
  }
  }
  else if (s.live) { vdir.set(s.v.x, s.v.y, s.v.z); if (vdir.lengthSq() > 0.01) shuttleMesh.quaternion.setFromUnitVectors(upV, vdir.normalize()); }
  else shuttleMesh.quaternion.setFromUnitVectors(upV, vdir.set(0.3, -0.2, 0.9).normalize());
  if (shuttleMesh.position.y < .35) {
    const axisY = vdir.copy(upV).applyQuaternion(shuttleMesh.quaternion).y;
    const radialY = Math.sqrt(Math.max(0, 1 - axisY * axisY));
    const low = Math.min(-.035, -.02 * axisY - .035 * radialY, -.14 * axisY - .085 * radialY);
    shuttleMesh.position.y = Math.max(shuttleMesh.position.y, courtLineY - low * shuttleMesh.scale.y);
  }
  const vp = shuttleMesh.position;   // visual position (follows the server's paw while held)
  if (session.serveVisual && s.live && !s.held && !s.netted) {
    const u=clamp((m.clock-session.serveVisual.time)/.15,0,1);
    vp.addScaledVector(session.serveVisual.offset,1-u*u*(3-2*u));
    if(u===1)session.serveVisual=null;
  } else session.serveVisual=null;
  if (md?.serveRelease && md.serveRelease.time === m.clock && !s.held) {
    const bed = md.model.wrist.children.find(o => o.isMesh && o.geometry?.type === 'CircleGeometry');
    if (bed) {
      const at = bed.getWorldPosition(new THREE.Vector3());
      const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(bed.getWorldQuaternion(new THREE.Quaternion()));
      md.serveRelease.face = 1;
      if (normal.dot(vdir.copy(s.v)) < 0) { normal.negate(); md.serveRelease.face = -1; }
      vp.copy(at).addScaledVector(normal, 0.045);
      shuttleMesh.quaternion.setFromUnitVectors(upV, normal.clone().negate());
    }
  } else if (md?.serveRelease && md.serveRelease.face && s.live && !s.held && m.clock - md.serveRelease.time < .15) {
    // A8: leaving, the shuttle stays in front of the bed it was hit from and clear of the frame
    const bed = md.model.wrist.children.find(o => o.isMesh && o.geometry?.type === 'CircleGeometry');
    if (bed) {
      const at = bed.getWorldPosition(new THREE.Vector3());
      const normal = new THREE.Vector3(0, 0, md.serveRelease.face).applyQuaternion(bed.getWorldQuaternion(new THREE.Quaternion()));
      const c = normal.dot(vdir.copy(upV).applyQuaternion(shuttleMesh.quaternion)), r = Math.sqrt(Math.max(0, 1 - c * c));
      const low = Math.min(-.035, -.02 * c - .035 * r, -.14 * c - .085 * r) * shuttleMesh.scale.y;   // lowest point of the shuttle along the normal
      const h = normal.dot(vdir.copy(vp).sub(at)), lat = Math.sqrt(Math.max(0, vdir.lengthSq() - h * h));
      const ku = clamp((m.clock - md.serveRelease.time - .055) / .07, 0, 1), keep = 1 - ku * ku * (3 - 2 * ku);   // servefix: exit fade - full for 55 ms, gone by 0.125 s (it used to end in one step at 0.15 s)
      if (lat < 1.1 && h + low < .05) {   // over the head, the shaft or the hand: 5 cm clear of the racket's plane
        const need = (.05 - h - low) * keep, sp = Math.hypot(s.v.x, s.v.y, s.v.z), along = sp > 1 ? (s.v.x * normal.x + s.v.y * normal.y + s.v.z * normal.z) / sp : 0;
        if (along > .3) vp.addScaledVector(vdir.set(s.v.x, s.v.y, s.v.z), Math.min(.3, need / along) / sp);   // serve4. ahead along its own flight (it stays on the simulated path)
        else vp.addScaledVector(normal, need);
      }
    }
  }
  if (!s.held && Math.abs(vp.z)<.37 && Math.abs(vp.x)<S.DBL_W+.24 && vp.y<S.NET_H+.36) {
    // The physics point can stop on the tape while the enlarged skirt still straddles it.
    // Project the cork and both rims onto the net normal and the vertical axis.
    const axis=vdir.copy(upV).applyQuaternion(shuttleMesh.quaternion), scale=shuttleMesh.scale.y;
    const extent = n => Math.max(.044, -.02*n + .044*Math.sqrt(Math.max(0,1-n*n)),
      -.147*n + .095*Math.sqrt(Math.max(0,1-n*n))) * scale;
    const side=s.netted ? S.sgn(s.lastTeam) : Math.sign(s.p.z) || S.sgn(s.lastTeam);
    const depth=.019+extent(-side*axis.z);
    if(vp.z*side<depth) {
      if(!s.netted && s.p.y>=S.NET_H-.04) vp.y=Math.max(vp.y,S.NET_H+.004+extent(-axis.y));
      else vp.z=side*depth;
    }
    shuttleMesh.userData.occlusionCue.visible=false;
  }
  shuttleShadow.position.set(vp.x, courtLineY + .001, vp.z);
  shuttleShadow.scale.setScalar(Math.max(0.55, 1.15 - s.p.y * 0.08));
  if (s.live) { trailPts.push(s.p.x, s.p.y, s.p.z); if (trailPts.length > TRAIL_N * 3) trailPts.splice(0, 3); }
  const arr = trailGeo.attributes.position.array, n = trailPts.length / 3;
  for (let i = 0; i < TRAIL_N; i++) {
    const j = Math.max(0, Math.min(n - 1, i - (TRAIL_N - n)));
    arr[i * 3] = n ? trailPts[j * 3] : s.p.x; arr[i * 3 + 1] = n ? trailPts[j * 3 + 1] : s.p.y; arr[i * 3 + 2] = n ? trailPts[j * 3 + 2] : s.p.z;
  }
  trailGeo.attributes.position.needsUpdate = true;
  trail.visible = settings.showTrail && s.live;   // optional (off by default)
  // guide line under the shuttle: an aid for games vs bots only
  dropLine.visible = settings.dropLine && session.kind === 'local' && !(session.localOpts && session.localOpts.diff >= 4) && (s.live || s.held) && s.p.y > 0.25;
  if (dropLine.visible) {
    const d = dropGeo.attributes.position.array;
    d[0] = vp.x; d[1] = vp.y; d[2] = vp.z; d[3] = vp.x; d[4] = 0.04; d[5] = vp.z;
    dropGeo.attributes.position.needsUpdate = true; dropLine.computeLineDistances();
  }
}

function updatePowerBar() {
  const bar = $('powerBar'), btn = $('hitBtn');
  const now = performance.now();
  const show = session && session.me >= 0 && !session.over && (hold.on || now < hold.shownUntil);
  const v = hold.on ? chargeNow() : hold.last;
  if (btn) btn.style.setProperty('--p', hold.on ? v.toFixed(3) : 0);
  if (!show || (settings.ctrl === 'simple' && !settings.shotName)) { bar.classList.add('hidden'); return; }   // the shot name can be switched off in the settings
  const a = session.m.athletes[session.me];
  tmpV.set(a.x, 2.2 + a.jumpY, a.z).project(camera);
  const barX = (tmpV.x + 1) / 2 * viewW, barY = (1 - tmpV.y) / 2 * viewH;
  bar.style.left = barX + 'px'; bar.style.top = barY + 'px';
  bar.classList.remove('hidden');
  bar.classList.toggle('full', hold.on && v >= 1);
  bar.classList.toggle('simple', settings.ctrl === 'simple'); bar.dataset.lv = v < 0.35 ? 'lo' : v < 0.72 ? 'mid' : 'hi';
  $('pbFill').style.height = (v * 100) + '%';
  const sh = session.m.shuttle.p;
  $('pbLabel').textContent = settings.ctrl === 'simple' && !hold.on
    ? (v < 0.35 ? 'Bỏ nhỏ' : v < 0.72 ? 'Phông cầu' : (sh.y > 2.0 ? 'ĐẬP!' : 'Tạt nhanh'))
    : v < 0.35 ? 'Nhẹ · bỏ nhỏ' : v < 0.72 ? 'Vừa · phông cầu' : (sh.y > 2.0 ? 'Mạnh · ĐẬP!' : 'Mạnh · tạt nhanh');
  // keep the whole bar on the screen (it is centred on the player: near a sideline on a phone it ran past the edge)
  const bw = bar.offsetWidth, bh = bar.offsetHeight, sc = $('score'), minY = bh + (sc ? sc.getBoundingClientRect().bottom : 0) + 6;
  if (bw && bw + 12 <= viewW) bar.style.left = Math.min(viewW - bw / 2 - 6, Math.max(bw / 2 + 6, barX)) + 'px';
  if (bh) bar.style.top = Math.min(viewH - 6, Math.max(minY, barY)) + 'px';
}
function updateAids(t) {
  const m = session.m, me = session.me, s = m.shuttle;
  const mine = me >= 0 ? m.athletes[me] : null;
  const incoming = s.live && !s.netted && s.lastTeam !== session.myTeam;
  const pr = s.pred;
  const sideOK = me < 0 || (pr && pr.z * S.sgn(session.myTeam) > 0);
  // landing call (white = in, red X = out): optional; on by default vs bots, off by default online
  const markerOn = session.kind === 'local' ? settings.marker : settings.markerOnline;
  marker.visible = !!(markerOn && s.live && pr && sideOK && !s.netted);
  if (marker.visible) {
    marker.position.x = pr.x; marker.position.z = pr.z;
    marker.material.color.setHex(pr.inside ? 0xffffff : 0xff3b3b);
    markerX.visible = !pr.inside; markerDot.visible = markerDotEdge.visible = pr.inside;
    marker.material.opacity = 0.85 + Math.sin(t * 8) * 0.12;
  }
  aimMark.visible = false;
  const queuedNow = mine && !hold.on && queued.power >= 0 && performance.now() < queued.until && (session.kind !== 'local' || mine.hitQueue > 0);
  if (mine && (hold.on || queuedNow) && m.state === 'rally') {
    const c = hold.on ? chargeNow() : queued.power, sg = S.sgn(session.myTeam), mv = readMove();
    const ax = mv.x > 0.35 ? 1 : mv.x < -0.35 ? -1 : 0;
    const W = m.doubles ? 2.6 : 2.2;
    let depth;
    if (c < 0.35) depth = lerp(0.8, 2.4, c / 0.35);
    else if (c < 0.72) depth = lerp(4.3, m.doubles ? 5.8 : 6.1, (c - 0.35) / 0.37);
    else depth = lerp(3.4, 5.4, (c - 0.72) / 0.28);
    aimMark.visible = settings.showAim;   // optional (off by default)
    aimMark.position.x = ax * (W - 0.38) * sg; aimMark.position.z = -sg * depth;
    const col = c < 0.35 ? 0x5bbf8a : c < 0.72 ? 0xffc94d : 0xff5e5e;
    aimRing.material.color.setHex(col); aimBand.material.color.setHex(col);
    aimRing.visible = aimDot.visible = ax !== 0;
    aimBand.visible = !aimRing.visible;
    if (aimBand.visible) { aimMark.position.x = 0; aimBand.scale.x = W * 2; }
    aimRing.scale.setScalar(1 + Math.sin(t * 10) * 0.08);
  }
  if (!mine) { reachRing.visible = timingRing.visible = false; return; }
  reachRing.visible = settings.showReach && (m.state === 'rally' || m.state === 'serve');   // optional (off by default)
  reachRing.position.set(mine.x, 0.04, mine.z);
  reachRing.scale.setScalar(mine.st.reach * 1.05);
  const r = incoming ? S.inReachAt(mine, s.p) : { ok: false };
  reachRing.material.opacity = r.ok ? 0.75 : 0.22;
  reachRing.material.color.setHex(r.ok ? 0xffd23f : 0xff9a7a);
  reachRing.material.opacity = r.ok ? 0.8 : 0.45;
  timingRing.visible = false;
  if (settings.ring && incoming && m.state === 'rally') {
    const p = { x: s.p.x, y: s.p.y, z: s.p.z }, v = { x: s.v.x, y: s.v.y, z: s.v.z };
    let tEnter = -1;
    for (let k = 0; k < 180; k++) {
      if (S.inReachAt(mine, p).ok) { tEnter = k * S.DT; break; }
      S.stepShuttle(p, v, S.DT, m.wind);
      if (p.y <= 0) break;
    }
    // timing meter: time until the shuttle reaches your racket (sim seconds); negative = it is already there
    const nowS = performance.now() / 1000 * TIME_SCALE;
    if (r.ok) { if (tm.since < 0) tm.since = nowS; } else tm.since = -1;
    if (tEnter >= 0) tm.hY = p.y;                      // height where it will meet the racket
    const tt = r.ok ? -(nowS - tm.since) : tEnter;
    if ((tEnter >= 0 && tEnter < 1.6) || r.ok) showMeter(tt, r.ok ? s.p.y : tm.hY, mine);
    else hideMeter();
  } else hideMeter();
}

// ---- timing meter: a dot slides toward the "racket" line; press while it is in green = Perfect, yellow = Good
const tm = { since: -1, t: null, press: null, hY: 1.5, el: null, shown: false, zonesFor: null };
// zones in sim seconds before contact, matching sim.js: assisted = up to 0.38 s early or 0.2 s after it arrives is Perfect,
// earlier presses lose quality slowly; 'Chuyên' = the swing must meet the shuttle 0.035..0.15 s after pressing
const TM_RANGE = [-0.45, 1.6];
function tmZones(assist) {
  return assist ? [['late', -0.45, -0.2], ['perf', -0.2, 0.38], ['good', 0.38, 1.0], ['early', 1.0, 1.6]]
    : [['late', -0.45, 0], ['good', 0, 0.035], ['perf', 0.035, 0.15], ['good', 0.15, 0.24], ['early', 0.24, 1.6]];
}
const tmX = (t) => ((clamp(t, TM_RANGE[0], TM_RANGE[1]) - TM_RANGE[0]) / (TM_RANGE[1] - TM_RANGE[0])) * 100;
function buildMeter() {
  const st = document.createElement('style');
  st.textContent = `.touchui #tmeter{bottom:auto;top:calc(76px + env(safe-area-inset-top))}
#tmeter{position:fixed;left:50%;bottom:calc(10px + env(safe-area-inset-bottom));transform:translateX(-50%);width:min(420px,78vw);pointer-events:none;z-index:6;opacity:0;transition:opacity .15s}
#tmeter.on{opacity:1}
#tmeter .tm-hint{text-align:center;color:#fff;font-weight:800;font-size:13px;margin-bottom:5px;text-shadow:0 2px 3px rgba(0,0,0,.6)}
#tmeter .tm-hint b{color:#ffd23f}
#tmeter .tm-bar{position:relative;height:16px;border-radius:9px;background:rgba(20,18,40,.7);border:2px solid rgba(255,255,255,.85)}
#tmeter .z{position:absolute;top:0;bottom:0}
#tmeter .z.perf{background:#3fd47f}#tmeter .z.good{background:#ffc94d}#tmeter .z.early,#tmeter .z.late{background:rgba(255,94,94,.75)}
#tmeter .z:first-child{border-radius:7px 0 0 7px}#tmeter .z:nth-last-child(4){border-radius:0 7px 7px 0}
#tmeter .tm-mid{position:absolute;top:-6px;bottom:-6px;width:3px;margin-left:-1.5px;background:#fff;border-radius:2px;box-shadow:0 0 6px #fff}
#tmeter .tm-dot{position:absolute;top:50%;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:#fff;border:3px solid #2b2340;box-shadow:0 2px 6px rgba(0,0,0,.4)}
#tmeter .tm-press{position:absolute;top:-9px;bottom:-9px;width:4px;margin-left:-2px;background:#ff3fa4;border-radius:2px;display:none}
#tmeter .tm-cap{position:relative;height:13px;color:rgba(255,255,255,.9);font-size:10.5px;font-weight:800;margin-top:3px;text-shadow:0 1px 2px rgba(0,0,0,.6)}
#tmeter .tm-cap span{position:absolute;transform:translateX(-50%);white-space:nowrap}`;
  document.head.appendChild(st);
  const el = document.createElement('div'); el.id = 'tmeter';
  el.innerHTML = '<div class="tm-hint"></div><div class="tm-bar"></div><div class="tm-cap"></div>';
  $('hud').appendChild(el); tm.el = el;
}
function showMeter(t, h, mine) {
  if (!tm.el) buildMeter();
  const el = tm.el, bar = el.querySelector('.tm-bar'), assist = mine.assist ? 1 : 0;
  if (tm.zonesFor !== assist) {
    bar.innerHTML = tmZones(assist).map(([c, a, b]) => `<i class="z ${c}" style="left:${tmX(a)}%;width:${tmX(b) - tmX(a)}%"></i>`).join('')
      + `<s class="tm-mid" style="left:${tmX(0)}%"></s><u class="tm-press"></u><b class="tm-dot"></b>`;
    el.querySelector('.tm-cap').innerHTML = `<span style="left:${tmX(-0.35)}%">muộn</span><span style="left:${tmX(0)}%">▲ chạm vợt</span><span style="left:${tmX(assist ? 0.8 : 0.6)}%">sớm</span><span style="left:${tmX(1.45)}%">quá sớm</span>`;
    tm.zonesFor = assist;
  }
  bar.querySelector('.tm-dot').style.left = tmX(t) + '%';
  const pr = bar.querySelector('.tm-press');
  if (tm.press !== null) { pr.style.display = 'block'; pr.style.left = tmX(tm.press) + '%'; } else pr.style.display = 'none';
  tm.t = t;
  // what each key does at this contact height (same rules as the sim's shot choice)
  const K = (a) => keyLabel(keymap[a]);
  const jumpNote = mine.assist ? '' : ' (nhảy)';
  const txt = h > 1.6 ? `Cầu cao: <b>${K('smash')}</b> = ĐẬP${jumpNote} · <b>${K('hit')}</b> = phông · <b>${K('drop')}</b> = bỏ nhỏ`
    : h > 1.2 ? `Ngang người: <b>${K('smash')}</b> = tạt nhanh · <b>${K('hit')}</b> = phông · <b>${K('drop')}</b> = bỏ lưới`
    : h > 1.05 ? `Cầu thấp: <b>${K('hit')}</b>/<b>${K('smash')}</b> = phông lên · <b>${K('drop')}</b> = bỏ lưới`
    : `Cầu sát đất: <b>${K('hit')}</b>/<b>${K('smash')}</b> = lốp lên · <b>${K('drop')}</b> = bỏ lưới`;
  const hint = el.querySelector('.tm-hint'); if (hint.innerHTML !== txt) hint.innerHTML = txt;
  if (!tm.shown) { el.classList.add('on'); tm.shown = true; }
  tm.hideAt = 0;
}
function hideMeter() {
  tm.since = -1;
  if (!tm.shown) { tm.press = null; return; }
  // linger a moment after the hit so you can see where your press landed
  const n = performance.now();
  if (!tm.hideAt) tm.hideAt = n + 700;
  if (n >= tm.hideAt) { tm.el.classList.remove('on'); tm.shown = false; tm.hideAt = 0; tm.press = null; }
}

const camPos = new THREE.Vector3(0, 7, 14), camLook = new THREE.Vector3(0, 1, -2);
let camShake = 0;   // smash impact
let camOverride = null, debugSpeed = 1, freeCam = null, debugPose = null;
const CAM_PRESET = (mode, portrait) => (mode === 'mid' ? { ty: portrait ? 12.5 : 8.0, tz: portrait ? 17 : 16.0, lz: portrait ? 0.3 : -0.5 } : mode === 'low' ? { ty: portrait ? 9.5 : 5.6, tz: portrait ? 19 : 17.5, lz: portrait ? -1.0 : -2.5 } : null);
const HIGH_FOV = [36, 50];   // [landscape, portrait]
let camExtra = 0;            // extra fov added while a high shuttle would leave the top of the screen
const shuttleNdc = new THREE.Vector3();
function updateCamera(dt, t) {
  const portrait = viewH > viewW;
  let tx, ty, tz, lx, ly, lz;
  if (!session && (screen === 'chars' || screen === 'gear' || screen === 'shop' || screen === 'home')) {
    const wideLobby = screen === 'home' && !portrait && viewW > 820 && viewH > 480;   // wide lobby: play cards along the bottom, so the character stands in the middle
    const side = portrait || wideLobby ? 0 : screen === 'home' ? 0.55 : 1.35;
    const lob = portrait && screen === 'home';   // lobby on a tall screen: the character stands just above the buttons, a little closer
    tx = side; ty = portrait ? 1.95 : 1.8; tz = 3.2 + (lob ? 6.3 : portrait ? 7.2 : 5.6); lx = side; ly = lob ? 0.35 : portrait ? -1.0 : wideLobby ? 0.55 : 1.2; lz = 3.2;
    if (screen === 'gear' || screen === 'shop') {   // dressing room: move in on the part of the body being dressed ([look height, distance])
      const f = gearSlot === 'head' ? [1.62, 4.4] : gearSlot === 'face' ? [1.56, 3.5] : gearSlot === 'neck' ? [1.3, 3.5] : gearSlot === 'sets' || gearSlot === 'chests' || gearSlot === 'daily' ? [1.05, 5.3] : gearSlot === 'shoes' ? [0.62, 3.5] : gearSlot === 'racket' ? [1.4, 5.2] : gearSlot === 'shorts' ? [0.95, 3.7] : gearSlot === 'wrist' ? [1.1, 3.6] : [1.25, 3.9];
      const d = f[1] * (portrait ? 1.5 : 1);
      tz = 3.2 + d; ty = f[0] + 0.4; ly = f[0] - (portrait ? 0.3 * d : 0); tx = lx = portrait ? 0 : 1.35 * d / 5.6;
    }
  } else if (!session) {
    const a = t * 0.15;
    tx = Math.sin(a) * 2.4; ty = 2.6; tz = 3.2 + Math.cos(a) * 1.0 + 4.4; lx = 0; ly = 1.2; lz = 3.2;
  } else {
    const sg = S.sgn(session.myTeam);
    const me = session.me >= 0 ? session.m.athletes[session.me] : null;
    const px = me ? me.x * sg : 0, pz = me ? Math.abs(me.z) : 4;
    const mode = session.me < 0 && settings.cam === 'close' ? 'high' : settings.cam;
    if (mode === 'close') {
      tx = px * 0.45; ty = portrait ? 9.5 : 6.6; tz = Math.max(pz, 2) + (portrait ? 9.5 : 7.4);
      lx = px * 0.2; ly = 0.6; lz = portrait ? -2.2 : -1.6;
      if (session.m.doubles) { ty += 1.6; tz += 1.6; }
    } else if (mode === 'full') {
      tx = 0; ty = portrait ? 25 : 17.5; tz = portrait ? 10 : 9.5; lx = 0; ly = 0; lz = portrait ? 0.3 : 0.6;
    } else {
      const o = camOverride || CAM_PRESET(mode, portrait) || {};   // 'mid' / 'low': the same camera, lower and further back, so the scenery behind the court shows
      tx = o.tx !== undefined ? o.tx : px * 0.25; ty = o.ty || (portrait ? 15.5 : 11.3); tz = (o.tz || (portrait ? 15 : 14.0)) + (pz - 4) * 0.35;
      lx = px * 0.1; ly = 0; lz = o.lz !== undefined ? o.lz : (portrait ? 1.1 : 1.6);   // aim a bit toward your end so your half is fully on screen
    }
    if (mode !== 'full') {
      const sh = session.m.shuttle;
      if (sh.live && sh.p.y > 2.6) {
        const k = Math.min(1, (sh.p.y - 2.6) / 5);
        ly += k * 2.4;                                         // look up with the shuttle
        lz = lerp(lz, sh.p.z * sg, k * 0.35);                  // and a little toward where it is
      }
    }
    tx *= sg; tz *= sg; lx *= sg; lz *= sg;
  }
  const k = session && session.snapCam ? 60 : 3;
  if (session) session.snapCam = false;
  camPos.x = damp(camPos.x, tx, k, dt); camPos.y = damp(camPos.y, ty, k, dt); camPos.z = damp(camPos.z, tz, k, dt);
  camLook.x = damp(camLook.x, lx, k, dt); camLook.y = damp(camLook.y, ly, k, dt); camLook.z = damp(camLook.z, lz, k, dt);
  // per-mode lens: the in-match 'high' view uses a long lens so the far half doesn't shrink
  const portrait2 = viewH > viewW;
  let fov = portrait2 ? 60 : 44;
  if (session && ['high', 'mid', 'low'].includes(session.me < 0 && settings.cam === 'close' ? 'high' : settings.cam)) fov = (camOverride && camOverride.fov) || (portrait2 ? HIGH_FOV[1] : HIGH_FOV[0]);
  if (freeCam) {   // debug: fixed camera for close-up screenshots
    camera.position.set(...freeCam.pos); camera.lookAt(...freeCam.look);
    if (camera.fov !== freeCam.fov) { camera.fov = freeCam.fov; camera.updateProjectionMatrix(); }
    if (venue && venue.overhead) for (const it of venue.overhead) it.o.visible = freeCam.pos[1] < it.y - 0.6;
    return;
  }
  const followShuttle = session && shuttleMesh;
  if (!followShuttle) camExtra = 0;
  fov += camExtra;
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  camera.position.copy(camPos);
  if (camShake > 0.002) { camShake = damp(camShake, 0, 9, dt); camera.position.x += (Math.random() - 0.5) * camShake; camera.position.y += (Math.random() - 0.5) * camShake; }
  camera.lookAt(camLook);
  // keep a high shuttle on screen: widen the lens while it is near / past the top edge, relax once it drops
  if (followShuttle) {
    camera.updateMatrixWorld();
    const sp = session.m.shuttle.p;
    const live = session.m.shuttle.live;
    // exact lens so the shuttle stays below the score bar AND your own player stays on screen
    const base = fov - camExtra, aspect = camera.aspect;
    let tanNeed = 0;
    const fit = (x, y, z, mY, mX) => {
      shuttleNdc.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
      const fwd = -shuttleNdc.z; if (fwd < 0.5) return;
      tanNeed = Math.max(tanNeed, (shuttleNdc.y > 0 ? shuttleNdc.y / mY : -shuttleNdc.y / 0.92) / fwd, Math.abs(shuttleNdc.x) / fwd / mX / aspect);
    };
    if (live) {
      fit(sp.x, sp.y + 0.45, sp.z, 0.8, 0.9);
      fit(sp.x, sp.y - 0.12, sp.z, 0.8, 0.9);
      const mine = session.me >= 0 ? session.m.athletes[session.me] : null;
      if (mine) fit(mine.x, 0, mine.z, 0.8, 0.9);
    }
    const need = tanNeed ? 2 * Math.atan(tanNeed) * 180 / Math.PI : 0;
    const want = clamp(need - base, 0, 34);
    // widen quickly (never let the shuttle slip out), relax slowly
    camExtra = want > camExtra ? want : damp(camExtra, want, 1.6, dt);
    const fittedFov = base + camExtra;
    if (Math.abs(camera.fov - fittedFov) > 0.01) { camera.fov = fittedFov; camera.updateProjectionMatrix(); }
  }
  // Both online sides need an unobstructed near baseline, not just the local player's end.
  if (venue && venue.endStands) for (const stand of venue.endStands) {
    stand.visible = !session || camera.position.z * stand.userData.endStand <= 0;
  }
  // hide ceiling gear that would hang between the camera and the court, and the light beams during play
  if (venue && venue.overhead) for (const it of venue.overhead) it.o.visible = camPos.y < it.y - 3;
  if (venue && venue.beams) for (const b of venue.beams) b.visible = !session;
}

function updateWindHud() {
  const w = session.m.wind;
  const str = Math.hypot(w.x, w.z);
  $('windText').textContent = 'Gió ' + str.toFixed(1); $('windText').dataset.n = str.toFixed(1);
  const sg = S.sgn(session.myTeam);
  $('windArrow').style.transform = `rotate(${Math.atan2(w.z * sg, w.x * sg)}rad)`;
  if (venue && venue.flags) for (const f of venue.flags) {
    f.rotation.y = -Math.atan2(w.z, w.x) + Math.sin(performance.now() / 120 + f.position.x) * 0.15 * (0.3 + str);
  }
}

// touch controls v2: size from the canvas's real CSS box (dynamic viewport), never from innerWidth/innerHeight, which
// on phones can disagree with the box while the URL bar animates or right after a rotation (stretched picture).
var viewW = innerWidth, viewH = innerHeight;   // var: read by HUD helpers defined earlier in the file
function resize() {
  const w = Math.max(1, canvas.clientWidth || innerWidth), h = Math.max(1, canvas.clientHeight || innerHeight);
  viewW = w; viewH = h;
  const pr = settings.gfx === 0 ? 0.75 : settings.gfx === 1 ? Math.min(devicePixelRatio, 1.25) : Math.min(devicePixelRatio, 2);
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.fov = w < h ? 60 : 44; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
if (window.visualViewport) visualViewport.addEventListener('resize', resize);
addEventListener('orientationchange', () => { resize(); setTimeout(resize, 120); setTimeout(resize, 500); });

// ================================================================ officials: umpire + flip scoreboard
const flipTexCache = new Map();
function flipCardTex(n, col) {
  const key = n + ':' + col;
  if (flipTexCache.has(key)) return flipTexCache.get(key);
  const t = canvasTex(128, 160, (g, w, h) => {
    g.fillStyle = col; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, h / 2 - 1, w, 2);          // the fold of a real flip card
    g.fillStyle = '#ffffff'; g.font = '900 118px Nunito, Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(n), w / 2, h / 2 + 6);
  });
  keepTex.add(t); flipTexCache.set(key, t); return t;
}
function buildOfficials() {
  const m = session.m, L = session.myTeam, sgL = S.sgn(L);
  const grp = new THREE.Group(); scene.add(grp);
  const teamCol = (t) => (t === L ? '#ff7a59' : '#6b8cff');
  const res = { grp, cards: [], anim: [], keeperT: -1, signalT: -1, signalTeam: 0 };
  // ---- umpire on the chair (faces the court, follows the shuttle with its head)
  const seat = venue && venue.seat;
  if (seat) {
    const ump = buildCharacter(charById('penguin'), 0x26324f, 0.95, 'L');
    ump.wrist.visible = false;
    ump.root.position.set(seat.x - 0.22, seat.y - 0.36, 0); ump.root.rotation.y = -Math.PI / 2;
    setArm(ump, 'arm', { s: [-0.2, 0.15], e: [-0.7, -0.2], w: 0 }, 0, 0); setArm(ump, 'free', { s: [-0.2, 0.15], e: [-0.7, -0.2], w: 0 }, 0, 0);
    scene.remove(ump.root); grp.add(ump.root);
    res.ump = ump;
  }
  // ---- flip scoreboard on the other side, angled toward your end
  const board = new THREE.Group();
  board.position.set(-(S.DBL_W + 1.45), 0, sgL * 0.6);
  board.rotation.y = Math.PI / 2 - sgL * 0.55;
  const frameM = toon(0x2b2340), legM = toon(0x9aa0ad);
  for (const dx of [-0.62, 0.62]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 8), legM); leg.position.set(dx, 0.5, 0); board.add(leg); }
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 0.08), frameM); back.position.set(0, 1.3, 0); board.add(back);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.5, 8), legM); bar.rotation.z = Math.PI / 2; bar.position.set(0, 1.76, 0.06); board.add(bar);
  const label = new THREE.Mesh(new THREE.PlaneGeometry(1.46, 0.16), new THREE.MeshBasicMaterial({ map: boardTex('ĐIỂM SỐ', '#2b2340', '#ffd23f', 512, 56) }));
  label.position.set(0, 1.86, 0.045); board.add(label);
  // one card stack per team: left = your team, right = opponents (as seen from your end)
  [L, 1 - L].forEach((team, k) => {
    const x = (k === 0 ? -0.36 : 0.36);
    const mat = new THREE.MeshBasicMaterial({ map: flipCardTex(m.score[team], teamCol(team)) });
    const card = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.75), mat); card.position.set(x, 1.29, 0.05); board.add(card);
    for (const rx of [-0.15, 0.15]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 6, 12), legM); ring.position.set(x + rx, 1.68, 0.06); board.add(ring); }
    res.cards[team] = { card, x, team, shown: m.score[team] };
  });
  grp.add(board); res.board = board;
  // ---- score keeper standing beside the board
  const keeper = buildCharacter(charById('koala'), 0x2e9e62, 0.9, 'L');
  keeper.wrist.visible = false;
  scene.remove(keeper.root); board.add(keeper.root);
  keeper.root.position.set(0.98, 0, 0.32); keeper.root.rotation.y = -0.5;
  res.keeper = keeper;
  res.flip = (team, n) => {
    const c = res.cards[team]; if (!c || c.shown === n) return;
    // the old number flips over the top hinge, revealing the new one underneath
    const hinge = new THREE.Group(); hinge.position.set(c.x, 1.665, 0.06); board.add(hinge);
    const old = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.75), new THREE.MeshBasicMaterial({ map: flipCardTex(c.shown, teamCol(team)), side: THREE.DoubleSide }));
    old.position.y = -0.375; hinge.add(old);
    c.card.material.map = flipCardTex(n, teamCol(team)); c.card.material.needsUpdate = true;
    c.shown = n;
    res.anim.push({ hinge, old, t: 0 });
    res.keeperT = 0; res.keeperX = c.x;
  };
  res.clapT = -9;
  res.onPoint = (e) => {
    res.signalT = 0; res.signalTeam = e.team;
    if ((e.rally || 0) >= 10) res.clapT = -1.4;   // a great rally earns a little applause after the flip
    setTimeout(() => { if (session && session.officials === res) { res.flip(0, e.score[0]); res.flip(1, e.score[1]); } }, 650);
  };
  res.reset = () => { res.flip(0, 0); res.flip(1, 0); };
  const tv = new THREE.Vector3();
  const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  // poses (x: forward(-)/back(+) from hanging down, z: outward)
  const K_REST = { s: [0.3, 0.18], e: [-0.7, -0.45], w: 0 };      // paws behind the back
  const K_REACH = { s: [-2.8, 0.22], e: [-0.12, 0], w: 0 };        // up to the top of the card
  const K_PULL = { s: [-1.5, 0.3], e: [-0.7, 0], w: 0 };           // pulling it over
  const K_CLAP = { s: [-0.9, 0.05], e: [-1.2, -0.35], w: 0 };
  const U_REST = { s: [-0.35, 0.12], e: [-1.0, -0.3], w: 0 };      // paws on the lap
  const U_SIG = { s: [-0.15, 1.72], e: [0, 0], w: 0 };             // arm straight out to the winning side
  const U_DIP = { s: [-0.05, 0.4], e: [-0.4, 0], w: 0 };
  let kLook = 0, kGlanceAt = 3, kGlance = 0, uGlanceAt = 4, uGlance = 0;
  res.update = (t, dt) => {
    const m2 = session.m, sp = m2.shuttle.p, rally = m2.state === 'rally';
    for (let i = res.anim.length - 1; i >= 0; i--) {
      const a = res.anim[i]; a.t += dt;
      // the keeper grabs the card first, then pulls it over the hinge
      a.hinge.rotation.x = -ease((a.t - 0.28) / 0.42) * Math.PI * 0.97;
      if (a.t > 0.95) { board.remove(a.hinge); a.old.geometry.dispose(); a.old.material.dispose(); res.anim.splice(i, 1); }
    }
    // ---- keeper: reach up, pull the card over, let go; otherwise shifts weight and watches the play
    if (res.keeperT >= 0) { res.keeperT += dt; if (res.keeperT > 1.25) res.keeperT = -1; }
    let kPose = K_REST, kFree = K_REST, kRate = 7;
    if (res.keeperT >= 0) {
      const kt = res.keeperT;
      kPose = kt < 0.28 ? mixPose(K_REST, K_REACH, ease(kt / 0.28)) : kt < 0.7 ? mixPose(K_REACH, K_PULL, ease((kt - 0.28) / 0.42)) : mixPose(K_PULL, K_REST, ease((kt - 0.7) / 0.55));
      kRate = 0;
    } else if (res.clapT > -2) {
      res.clapT += dt;
      if (res.clapT > 1.2) res.clapT = -9;
      else if (res.clapT > 0) { const cl = Math.abs(Math.sin(res.clapT * 13)); kPose = { s: K_CLAP.s, e: [K_CLAP.e[0], -0.35 - cl * 0.35], w: 0 }; kFree = kPose; kRate = 0; }
    }
    setArm(keeper, 'arm', kPose, kRate, dt); setArm(keeper, 'free', kFree, kRate, dt);
    keeper.body.rotation.z = Math.sin(t * 0.45) * 0.05;                       // weight from foot to foot
    keeper.body.position.y = Math.sin(t * 1.5) * 0.006 + (res.keeperT >= 0 ? Math.sin(Math.min(1, res.keeperT / 0.5) * Math.PI) * 0.04 : 0);
    // look: at the card while flipping, at the shuttle during rallies, otherwise glance around
    keeper.root.updateMatrixWorld(true);
    keeper.root.worldToLocal(tv.set(sp.x, sp.y, sp.z));
    if (t > kGlanceAt) { kGlance = (Math.random() - 0.5) * 1.4; kGlanceAt = t + 2.5 + Math.random() * 4; }
    const kT = res.keeperT >= 0 ? 0.9 : rally ? clamp(Math.atan2(tv.x, tv.z), -1.1, 1.1) : kGlance;
    kLook = damp(kLook, kT, res.keeperT >= 0 ? 8 : 3.5, dt);
    keeper.head.rotation.y = kLook;
    keeper.head.rotation.x = damp(keeper.head.rotation.x, res.keeperT >= 0 ? -0.25 : res.clapT > 0 ? 0.1 : Math.sin(t * 0.9) * 0.04, 6, dt);
    // ---- umpire
    if (res.ump) {
      const u = res.ump;
      u.root.updateMatrixWorld(true);
      u.root.worldToLocal(tv.set(sp.x, sp.y, sp.z));
      const toShuttle = clamp(Math.atan2(tv.x, tv.z), -1.2, 1.2);
      if (res.signalT >= 0) { res.signalT += dt; if (res.signalT > 1.9) res.signalT = -1; }
      const st = res.signalT, rightSide = res.signalTeam === 0;   // umpire faces -x, so its right hand points to +z (team 0's end)
      // signal: small anticipation dip, snap out, hold, lower
      let sig = null;
      if (st >= 0) sig = st < 0.12 ? mixPose(U_REST, U_DIP, ease(st / 0.12)) : st < 0.32 ? mixPose(U_DIP, U_SIG, ease((st - 0.12) / 0.2)) : st < 1.4 ? U_SIG : mixPose(U_SIG, U_REST, ease((st - 1.4) / 0.5));
      setArm(u, 'arm', sig && rightSide ? sig : U_REST, sig ? 0 : 8, dt);
      setArm(u, 'free', sig && !rightSide ? sig : U_REST, sig ? 0 : 8, dt);
      // head: tracks the shuttle in play, looks to the winning side when calling, glances at the board between points
      if (t > uGlanceAt) { uGlance = Math.random() < 0.5 ? -0.55 * sgL : (Math.random() - 0.5) * 1.2; uGlanceAt = t + 3 + Math.random() * 4; }
      const uT = st >= 0 && st < 1.4 ? (rightSide ? 1.0 : -1.0) : rally || m2.state === 'serve' ? toShuttle : uGlance;
      u.head.rotation.y = damp(u.head.rotation.y, uT, rally ? 7 : 4, dt);
      // leans in during the rally, settles back between points; breathes
      u.body.rotation.x = damp(u.body.rotation.x, rally ? 0.14 : 0.02, 3, dt);
      u.body.rotation.z = damp(u.body.rotation.z, st >= 0 && st < 1.4 ? (rightSide ? -0.08 : 0.08) : 0, 6, dt);
      u.body.position.y = Math.sin(t * 1.3) * 0.008;
      u.head.rotation.x = damp(u.head.rotation.x, rally ? 0.06 : Math.sin(t * 0.8) * 0.03, 4, dt);
    }
  };
  res.dispose = () => { scene.remove(grp); disposeTree(grp); };
  return res;
}

// ================================================================ local + online per-frame
function frameLocal(rdt) {
  const m = session.m, a = m.athletes[session.me];
  if (paused || session.over) { edges.hit = edges.jump = edges.dive = false; edges.emote = 0; hold.on = false; return; }
  const mv = readMove();
  a.input.x = mv.x; a.input.y = mv.y;
  if (edges.hit) { a.input.hit = true; a.input.power = edges.power; }
  a.input.hold = hold.on; a.input.holdPower = chargeNow();
  if (edges.jump) a.input.jump = true;
  if (edges.dive) a.input.dive = true;
  if (edges.emote) a.input.emote = edges.emote;
  edges.hit = edges.jump = edges.dive = false; edges.emote = 0;
  session.acc += rdt * TIME_SCALE * debugSpeed;
  while (session.acc >= S.DT) { session.acc -= S.DT; S.step(m); }
  const evs = m.events.splice(0);
  for (const e of evs) { if (!session) break; handleEvent(e); }
}

const INTERP = 0.1;
// Keep effects on the same receipt-time timeline as interpolated snapshots.
// Separate from snaps so pruning the interpolation buffer never loses events.
function presentOnlineEvents(owner, at) {
  const queue = owner.presentationEvents;
  while (session === owner && queue.length && queue[0].at <= at + 1e-9) {
    const item = queue.shift(); // consume before callbacks (including match end)
    if (item.result) finishMatch(item.result);
    else for (const e of item.events) {
      if (session !== owner) return;
      handleEvent(e);
    }
  }
}
const netIn = { h: 0, j: 0, d: 0, e: 0, em: 0, p: -1, lastSend: 0, last: '' };
function frameOnline(rdt, now) {
  const m = session.m;
  if (session.me >= 0 && !session.over) {
    const mv = paused ? { x: 0, y: 0 } : readMove();
    let changed = false;
    if (!paused) {
      if (edges.hit && matchClipsEnabled && S.SERVE_DROP > 0 && m.state === 'serve' && m.serverIdx === session.me && m.shuttle.held && m.clock !== undefined) {   // serve4. my own serve key: the drop is drawn at once and ends when the server's hit will be shown
        const md = session.models[session.me]; if (md && md.serveAddress && !md.serveToss) serveTossBegin(md, m, m.clock, S.SERVE_DROP + INTERP + clamp(Net.rtt || 0, 0, .35), true, true);
      }
      if (edges.hit) { netIn.h++; netIn.p = edges.power; changed = true; }
      if (edges.jump) { netIn.j++; changed = true; }
      if (edges.dive) { netIn.d++; changed = true; }
      if (edges.emote) { netIn.e++; netIn.em = edges.emote; changed = true; }
    }
    edges.hit = edges.jump = edges.dive = false; edges.emote = 0;
    const hp = chargeNow();
    const sig = mv.x.toFixed(2) + mv.y.toFixed(2) + (hold.on ? 'H' + hp.toFixed(1) : '');
    if (changed || (sig !== netIn.last && now - netIn.lastSend > 33) || now - netIn.lastSend > 250) {
      Net.send({ t: 'input', x: +mv.x.toFixed(2), y: +mv.y.toFixed(2), h: netIn.h, j: netIn.j, d: netIn.d, e: netIn.e, em: netIn.em, p: +netIn.p.toFixed(2), hd: hold.on ? 1 : 0, hp: +hp.toFixed(2), lag: +(INTERP + Net.rtt).toFixed(3) });
      netIn.last = sig; netIn.lastSend = now;
    }
  }
  const snaps = session.snaps;
  const rt = now / 1000 - INTERP;
  if (!snaps.length) { presentOnlineEvents(session, rt); return; }
  while (snaps.length > 2 && snaps[1].at <= rt) snaps.shift();
  const A = snaps[0], B = snaps[1] || snaps[0];
  const k = B === A ? 1 : clamp((rt - A.at) / (B.at - A.at), 0, 1);
  const sa = A.s, sb = B.s;
  const st0 = matchClipsEnabled && k < 1 ? sa : sb;   // state at the drawn time (the later snapshot already says "rally" before the serve is shown)
  m.state = st0.st; m.stateT = st0.sT; m.serverIdx = st0.srv; if (st0.rcv !== undefined) m.receiverIdx = st0.rcv; m.wind.x = sb.w[0]; m.wind.z = sb.w[1];
  m.score = sb.sc.slice(); if (sb.g) m.games = sb.g.slice();
  const sh = m.shuttle, ha = sa.sh, hb = sb.sh;
  const jump = Math.hypot(hb[0] - ha[0], hb[2] - ha[2]) > 3;
  sh.p.x = jump ? hb[0] : lerp(ha[0], hb[0], k); sh.p.y = jump ? hb[1] : lerp(ha[1], hb[1], k); sh.p.z = jump ? hb[2] : lerp(ha[2], hb[2], k);
  if (matchClipsEnabled && !jump && B !== A && (ha[6] & 1) && (hb[7] !== ha[7] || hb[8] !== ha[8])) {
    // the hit event that comes with the later snapshot says where (and, on newer servers, when) the shuttle was hit:
    // fly it to that point by that time and hold it there until the hit is shown
    const item = session.presentationEvents.find((q) => q.at === B.at && q.events), hit = item && item.events.find((e) => e.type === 'hit');
    if (hit) {
      const kHit = hit.c !== undefined && sa.c !== undefined && sb.c > sa.c ? clamp((hit.c - sa.c) / (sb.c - sa.c), 0.05, 1) : 0.5, u = Math.min(1, k / kHit);
      sh.p.x = lerp(ha[0], hit.x, u); sh.p.y = lerp(ha[1], hit.y, u); sh.p.z = lerp(ha[2], hit.z, u);
    } else { const ahead = clamp(rt - A.at, 0, 0.04); sh.p.x = ha[0] + ha[3] * ahead; sh.p.y = Math.max(0, ha[1] + ha[4] * ahead); sh.p.z = ha[2] + ha[5] * ahead; }
  }
  const early = matchClipsEnabled && !jump && k < 1, hs = early ? ha : hb, ss = early ? sa : sb;   // state at the drawn time (the later snapshot once its time is reached - that is when its events are shown)
  sh.v.x = hs[3]; sh.v.y = hs[4]; sh.v.z = hs[5];
  sh.live = !!(hs[6] & 1); sh.held = !!(hs[6] & 2); sh.netted = !!(hs[6] & 4); sh.landed = !!(hs[6] & 8); sh.last = hs[7]; sh.lastTeam = hs[8];
  sh.pred = ss.pr ? { x: ss.pr[0], z: ss.pr[1], inside: !!ss.pr[2] } : null;
  const latest = snaps[snaps.length - 1].s;
  session.simNow = sa.c !== undefined && sb.c !== undefined ? lerp(sa.c, sb.c, k) : undefined;
  m.clock = session.simNow !== undefined ? session.simNow : (m.clock || 0) + rdt;   // servefix: the view has a clock (serve hold / release are timed with it)
  session.meSync = matchClipsEnabled ? damp(session.meSync || 0, session.meSyncWant || 0, session.meSyncWant ? 14 : 6, rdt) : 0;
  m.athletes.forEach((a, i) => {
    if (i === session.me) {
      S.applyAthleteSnap(a, latest.a[i]);
      // my own athlete answers the stick at once (predicted locally), then settles onto the server's position
      const P = session.mePred || (session.mePred = { x: a.x, z: a.z, vx: a.vx, vz: a.vz, t: 0, h: [] });
      const mvp = paused || session.over ? { x: 0, y: 0 } : readMove();
      S.predictSelf(P, a, mvp.x, mvp.y, Math.min(0.3, Net.rtt + 0.02), rdt, (m.state === 'rally' || m.state === 'serve') && a.diveT < 0 && a.recoverT <= 0 && !(session.models[i] && (session.models[i].serveToss || (session.models[i].serveRelease && m.clock - session.models[i].serveRelease.time < (S.SERVE_PLANT || 0)))), m.state === 'serve' ? 14 : 6,
        m.state === 'serve' && S.serviceBox ? S.serviceBox(m, a) : null);   // serve3: same service-court edge as the server, no walking past it and being pulled back
      a.x = P.x; a.z = P.z; a.vx = P.vx; a.vz = P.vz;
      if (session.meSync > 0.001) {   // around a hit: onto the interpolated timeline the shuttle and the hit event are on
        const va = sa.a[i], vb = sb.a[i], w = session.meSync;
        a.x = lerp(a.x, lerp(va[0], vb[0], k), w); a.z = lerp(a.z, lerp(va[1], vb[1], k), w); a.jumpY = lerp(a.jumpY, lerp(va[2], vb[2], k), w);
      }
    } else {
      const va = sa.a[i], vb = sb.a[i];
      S.applyAthleteSnap(a, matchClipsEnabled && k < 1 ? va : vb);
      a.x = lerp(va[0], vb[0], k); a.z = lerp(va[1], vb[1], k); a.jumpY = lerp(va[2], vb[2], k);
    }
  });
  // The first snapshot is displayed immediately (there is no earlier sample).
  presentOnlineEvents(session, Math.max(rt, A.at));
}

// ================================================================ main loop
let last = performance.now(), fpsN = 0, fpsT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (now - last < 12.5) return;   // 90 / 120 Hz screens: draw at most ~60 times a second (half the work, same game speed)
  const elapsed = Math.max(0, (now - last) / 1000); last = now;
  const rdt = Math.min(0.05, elapsed);
  const t = now / 1000;
  fpsN++; fpsT += elapsed; if (fpsT > 0.5) { $('fps').textContent = Math.round(fpsN / fpsT) + ' FPS'; fpsN = 0; fpsT = 0; }
  if (session) {
    if (session.kind === 'local') frameLocal(rdt); else frameOnline(rdt, now);
  }
  if (session) {
    const m = session.m;
    session.models.forEach((md, i) => animateAthlete(m.athletes[i], md, rdt, t, m));
    animateShuttle(m);
    if (session.officials) session.officials.update(t, rdt);
    updateAids(t);
    updateServeBoxes(m, t);
    updatePowerBar();
    updateWindHud();
    updateScore();
    const me = session.me;
    if (m.state === 'serve' && me >= 0 && !session.over) {
      const srvTeam = m.athletes[m.serverIdx].team, even = m.score[srvTeam] % 2 === 0;
      const box = even ? 'Ô phải (điểm chẵn)' : 'Ô trái (điểm lẻ)';
      if (m.serverIdx === me) setHint(box + ' · ' + (settings.ctrl === 'charge' ? (isTouch ? 'Chạm: giao ngắn · Giữ: giao cao' : `${keyLabel(keymap.hit)}: chạm nhanh = giao ngắn · giữ rồi thả = giao cao`)
        : isTouch ? 'PHÔNG: giao cao · BỎ NHỎ: giao ngắn' : `${keyLabel(keymap.hit)}: giao cao · ${keyLabel(keymap.drop)}: giao ngắn`));
      else setHint('Chờ giao cầu · ' + box);
      const left = Math.ceil(S.SERVE_CLOCK - m.stateT);
      $('serveClock').classList.toggle('hidden', !(m.serverIdx === me && left <= 10));
      if ($('serveClock').dataset.v !== String(left)) { $('serveClock').dataset.v = left; $('serveClock').innerHTML = icon('clock') + left; }
    } else { setHint(''); $('serveClock').classList.add('hidden'); }
    if (session.kind !== 'local') $('ping').textContent = Math.round(Net.rtt * 1000) + ' ms';
  }
  if (preview) {
    previewTurn = damp(previewTurn, (screen === 'gear' || screen === 'shop') && gearSlot === 'back' ? Math.PI : 0, 6, rdt);   // back items: the character turns round to show them
    preview.root.rotation.y = previewYaw ?? (-0.35 + previewTurn);
    preview.rig.chest.rotation.x=.022*Math.sin(t*2.2);
    preview.head.rotation.y=.075*Math.sin(t*.9);
    preview.head.rotation.z=.022*Math.sin(t*1.3);
    preview.update?.(rdt,t);
    if (preview.podium) { const sg = preview.podium.userData.stars; sg.rotation.y = t * 0.5; sg.children.forEach((c, i) => { c.position.y = 0.6 + (i % 3) * 0.5 + Math.sin(t * 2 + i) * 0.12; c.rotation.y = t * 3; }); }
  }
  excite = damp(excite, 0, 0.8, rdt);
  if (venue) {
    venue.crowd(t, excite);
    for (const f of venueFx) f(t, rdt);
    confettiTick(rdt);
    if (venue.extra) venue.extra(t, rdt, session ? session.m.wind : { x: 0.3, z: 0 });
  }
  $('fps').classList.toggle('hidden', !settings.fps);
  updateCamera(rdt, t);
  renderer.render(scene, camera);
}

// ================================================================ UI screens
let preview = null;
let infoChar = null;
let previewTurn = 0;
let previewYaw = null, turning = null;
window.addEventListener('pointerdown', e => {
  if (!preview || session || turning || !e.isPrimary || e.button !== 0) return;
  if (!e.target.matches('#c, .screen, .lobby-char')) return;
  turning = {id:e.pointerId, x:e.clientX, yaw:preview.root.rotation.y};
  e.target.setPointerCapture(e.pointerId);
});
window.addEventListener('pointermove', e => {
  if (!turning || turning.id !== e.pointerId || !preview) return;
  const dx = e.clientX - turning.x;
  if (Math.abs(dx) > 3 || previewYaw !== null) preview.root.rotation.y = previewYaw = turning.yaw + dx * 0.012;
});
for (const event of ['pointerup','pointercancel','lostpointercapture']) window.addEventListener(event, e => {
  if (turning?.id === e.pointerId) turning = null;
});
function showPreview(on) {
  if (preview) { scene.remove(preview.root); disposeTree(preview.root); if (preview.podium) { scene.remove(preview.podium); disposeTree(preview.podium); } preview = null; }
  if (on && !session) {
    setVenue(0);
    const id = screen === 'chars' && infoChar ? infoChar : profile.char;
    preview = buildCharacter(charById(id), 0xff7a59, 1.35, settings.hand, screen === 'gear' || screen === 'shop' ? previewGear() : myGear(id), true); preview.root.position.set(0, 0.32, 3.2); preview.gearSig = id + ':' + myGear(id).join(',');
    const pod = new THREE.Group(); pod.position.set(0, 0, 3.2);
    const p1 = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 0.22, 48), toon(0x2b2340)); p1.position.y = 0.11; pod.add(p1);
    const p2 = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.18, 0.12, 48), toon(0xfff6ea)); p2.position.y = 0.27; p2.receiveShadow = true; pod.add(p2);
    const glow = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.035, 8, 64), basic(0xffd23f)); glow.rotation.x = Math.PI / 2; glow.position.y = 0.2; pod.add(glow);
    const glow2 = new THREE.Mesh(new THREE.TorusGeometry(1.14, 0.02, 6, 64), basic(0xff7a59)); glow2.rotation.x = Math.PI / 2; glow2.position.y = 0.335; pod.add(glow2);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 6, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff1c4, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 3.3; pod.add(beam);
    const stars = new THREE.Group();
    for (let i = 0; i < 10; i++) { const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), basic([0xffd23f, 0xffffff, 0xff9fb8][i % 3])); const a = i / 10 * Math.PI * 2; st.position.set(Math.cos(a) * 1.45, 0.5 + (i % 3) * 0.5, Math.sin(a) * 1.45); stars.add(st); }
    pod.add(stars); pod.userData.stars = stars;
    scene.add(pod); preview.podium = pod;
  }
}
const CAM_NAMES = { high: 'Trên cao', mid: 'Vừa', low: 'Thấp', close: 'Sau lưng', full: 'Toàn sân' };
let camSegSync = null;
function setCamBtn() { $('camBtn').innerHTML = icon('camera') + 'Góc nhìn: ' + CAM_NAMES[settings.cam]; if (camSegSync) camSegSync(); }   // also moves the highlight in Settings
function cycleCam() {
  const order = ['high', 'mid', 'low', 'close', 'full'];
  settings.cam = order[(order.indexOf(settings.cam) + 1) % order.length]; saveAll();
  setCamBtn();
  if (session) toast('Góc nhìn: ' + CAM_NAMES[settings.cam], '', 'camera');
}
$('camBtn').onclick = cycleCam;
$('camQuick').onclick = (e) => { e.stopPropagation(); Sound.boop(); cycleCam(); };
function bindCamSeg() { if (!CAM_NAMES[settings.cam]) settings.cam = 'high'; camSegSync = seg('setCam', () => settings.cam, (v) => { settings.cam = v; saveAll(); setCamBtn(); if (session) toast('Góc nhìn: ' + CAM_NAMES[settings.cam], '', 'camera'); }); }
bindCamSeg();   // bound once at start, so the row works wherever Settings is opened from (lobby or the pause menu)
const SCREENS = ['home', 'bot', 'tour', 'chars', 'gear', 'shop', 'bag', 'rewards', 'ach', 'stats', 'profile', 'settings', 'guide', 'online', 'room'];
let screen = 'home';
function hideScreens() { for (const s of SCREENS) $('s-' + s).classList.add('hidden'); $('stageName').classList.add('hidden'); $('wdSlots').classList.add('hidden'); showPreview(false); }
let charsBack = 'home';
function go(name, view = {}) {
  if (session && !session.over) return;
  if (name !== screen) { previewYaw = null; turning = null; }
  endSession();
  if (name === 'chars' && screen !== 'chars') { charsBack = screen; infoChar = profile.char; }
  gearTry = null;
  gearTrySet = null;
  if (name === 'shop') {
    gearSlot = view.slot || (screen === 'gear' ? gearSlot : 'daily');   // the shop opens on today's offers
  } else if (name === 'gear') {
    gearSlot = view.slot || 'racket';
    upgrading = !!view.upgrading;
    if (upgrading) gearTry = view.item;
  }
  screen = name; renderRejoin();
  $('stageName').classList.toggle('hidden', name !== 'chars' && name !== 'gear' && name !== 'shop'); $('stageName').classList.toggle('wd', name === 'gear'); $('stageName').classList.toggle('ch', name === 'chars');
  $('wdSlots').classList.toggle('hidden', name !== 'gear'); $('rejoinBar').classList.toggle('lobby', name === 'home');   // at the lobby the rejoin bar sits under the top bar, clear of the buttons
  for (const s of SCREENS) $('s-' + s).classList.toggle('hidden', s !== name);
  $('searching').classList.add('hidden'); $('over').classList.add('hidden');
  showPreview(true);
  ({ home: renderHome, bot: renderBot, tour: renderTour, chars: renderChars, ach: renderAch, gear: renderGear, shop: renderShop, bag: renderBag, rewards: renderRewards, stats: renderStats, profile: renderProfile, guide: renderGuide, settings: renderSettings, online: enterOnline, room: renderRoom }[name] || (() => {}))();
  paintCash();
  if (name === 'shop') {
    document.querySelector('#s-shop .panel').scrollTop = 0;
    $('gearTabs').querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}
// Back buttons lead to the screen the player came from (profile -> gear -> shop -> back -> gear -> back -> profile), not always to the menu.
const navStack = [];
function navigate(to, back = false, slot) {
  Sound.init(); Sound.boop();
  const from = screen;
  let view = { slot };
  if (back) {
    let prev = navStack.pop();
    while (prev && prev.name === from) prev = navStack.pop();
    if (prev) { to = prev.name; view = prev; }
  }
  else if (to === 'home') navStack.length = 0;
  else if (from && from !== to && SCREENS.includes(from)) {
    navStack.push(from === 'gear' ? { name: from, slot: gearSlot, upgrading, item: gearTry } : { name: from });
    if (navStack.length > 12) navStack.shift();
  }
  go(to, view);
  if (to === 'home') navStack.length = 0;
}
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => navigate(b.dataset.go, b.classList.contains('back'))));

function seg(id, getter, setter) {
  const el = $(id);
  const sync = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(getter())));
  el.querySelectorAll('button').forEach((b) => { b.onclick = () => { setter(b.dataset.v); sync(); Sound.boop(); }; });
  sync(); return sync;
}

function renderHome() {
  const c = charById(profile.char);
  $('homeFace').innerHTML = faceImg(c.id); $('homeName').textContent = profile.name; $('homeChar').innerHTML = esc(c.name) + ' · Cấp ' + ((wallet && wallet.level) || 1) + ' · ' + powerLink(S.powerOf(c.id, myGear()));
  renderWallet();
  $('homeStats').textContent = `${P.matches} trận · ${P.wins} thắng · ${Object.keys(achieved).length}/${ACH.length} thành tích`;
  $('homeTour').textContent = tour.cups ? `${tour.cups} cúp · đang ở ${TOUR[tour.round].name}` : tour.round ? `Đang ở ${TOUR[tour.round].name} · cố lên!` : '5 vòng đấu loại trực tiếp';
}

function renderTour() {
  fillChip($('tourChar'));
  $('tourCups').innerHTML = `<b>${tour.cups}</b> ${icon('cup', 'gold')}<br>vào sâu nhất: ${tour.cups ? 'Vô địch' : tour.best ? TOUR[Math.min(tour.best, TOUR.length - 1)].name : '—'}`;
  const next = TOUR[tour.round];
  $('tourInfo').textContent = tour.round === 0 ? 'Thắng liền 5 trận để giành cúp. Thua một trận là bị loại, phải đấu lại từ đầu!' : `Đang ở ${next.name}. Thua là bị loại — tập trung nhé!`;
  $('tourList').innerHTML = TOUR.map((r, i) => {
    const c = charById(r.opp), v = S.VENUES[r.venue] || S.VENUES[0];
    const cls = i < tour.round ? 'done' : i === tour.round ? 'next' : 'lock';
    const st = i < tour.round ? icon('check') + 'Đã thắng' : i === tour.round ? icon('play') + 'Trận tiếp' : icon('lock');
    return `<div class="tour-row ${cls}${i === TOUR.length - 1 ? ' final' : ''}"><span class="tf">${i === TOUR.length - 1 ? icon('cup') : faceImg(c.id)}</span>`
      + `<span class="tn"><b>${esc(r.name)} · ${esc(r.oppName)}</b><small>Bot ${esc(S.DIFF[r.diff].name)} · ${esc(v.name)} · ${r.points} điểm${r.games > 1 ? ' · 3 ván' : ''}</small></span><span class="ts">${st}</span></div>`;
  }).join('');
  $('tourStart').textContent = 'Vào trận: ' + next.name + ' ›';
  $('tourReset').classList.toggle('hidden', tour.round === 0);
}
function startTour() {
  const r = TOUR[tour.round];
  startLocal({ mode: '1v1', diff: r.diff, points: r.points, games: r.games, venue: r.venue, opp: r.opp, oppName: r.oppName, tourRound: tour.round });
}
$('tourStart').onclick = () => { Sound.init(); startTour(); };
$('tourReset').onclick = () => { tour.round = 0; saveAll(); renderTour(); Sound.boop(); };
$('tourChar').onclick = () => { Sound.boop(); go('chars'); };

// pinned title bars need each panel's top padding (it differs per screen size)
// A panel with a title bar does not scroll itself: everything under the bar is moved into an inner box that scrolls, so the bar can
// never be dragged, stretched or bounced away with the content (sticky bars did exactly that on real phones).
document.querySelectorAll('.panel').forEach((p) => { const h = p.querySelector(':scope > header'); if (!h) return;
  const b = document.createElement('div'); b.className = 'panel-body'; while (h.nextSibling) b.appendChild(h.nextSibling); p.appendChild(b); p.classList.add('hasbody'); });
document.querySelectorAll('.panel-body .cta.sticky').forEach((c) => { const f = document.createElement('div'); f.className = 'cta-foot'; c.parentNode.insertBefore(f, c); f.appendChild(c); });
function pinHeaders() { document.querySelectorAll('.panel').forEach((p) => { const cs = getComputedStyle(p);
  p.style.setProperty('--pt', cs.paddingTop); p.style.setProperty('--px', cs.paddingLeft); p.style.setProperty('--pb', cs.paddingBottom); p.style.setProperty('--pr', cs.borderBottomRightRadius); }); }
window.addEventListener('resize', pinHeaders); window.addEventListener('load', pinHeaders); setTimeout(pinHeaders, 0);
// Floating scroll indicator: shown at the right edge of whatever element is being scrolled, fades out when the scrolling stops.
(function () { let tip = null, timer = 0; const sticky = new WeakMap();
  document.addEventListener('scroll', (ev) => { const el = ev.target; if (!el || el.nodeType !== 1 || el.scrollHeight <= el.clientHeight + 2) return;
    if (!tip) { tip = document.createElement('div'); tip.id = 'scrollTip'; document.body.appendChild(tip); }
    // the track starts under whatever stays pinned at the top (title bar, tab rows), not over it
    let pin = sticky.get(el); if (!pin || performance.now() - pin.t > 1500) { const list = []; for (const c of el.children) { if (getComputedStyle(c).position === 'sticky') list.push(c); for (const d of c.children) if (getComputedStyle(d).position === 'sticky') list.push(d); } sticky.set(el, pin = { t: performance.now(), list }); }
    const r = el.getBoundingClientRect(); let top0 = r.top; for (const c of pin.list) { const q = c.getBoundingClientRect(); if (q.height && q.top < r.top + r.height * 0.5) top0 = Math.max(top0, q.bottom); }
    const cs = getComputedStyle(el), rad = (k) => Math.max(8, parseFloat(cs[k]) || 0), bw = parseFloat(cs.borderRightWidth) || 0;
    const a = Math.max(0, top0 === r.top ? r.top + rad('borderTopRightRadius') : top0 + 6), b = Math.min(innerHeight, r.bottom) - rad('borderBottomRightRadius');   // the track: below the pinned bars, above the bottom corner
    const room = b - a; if (room < 30) { tip.classList.remove('on'); return; }
    const h = Math.max(22, room * el.clientHeight / el.scrollHeight), p = S.clamp(el.scrollTop / (el.scrollHeight - el.clientHeight), 0, 1);
    tip.style.height = h + 'px'; tip.style.top = (a + (room - h) * p) + 'px'; tip.style.left = (Math.min(innerWidth, r.right) - bw - 7) + 'px'; tip.classList.add('on');
    clearTimeout(timer); timer = setTimeout(() => tip.classList.remove('on'), 700); }, true); })();
const botOpts = Object.assign({ mode: '1v1', diff: 1, points: 11, games: 1, venue: 0 }, store.get('sp.botOpts', {}));
// What challenger bots have learned from everyone: fetched over HTTP (gzip, cached, 304 when unchanged) only when this player is about
// to meet the challenger and the server has a newer version than this device. The signed copy is rebuilt here so it can be handed back.
// The report of a challenger match is kept on this device until the server says it has it: a match that ends while the connection is
// down (or while the server restarts) is sent at the next connect instead of being lost.
function dareQueue(rep) { store.set('sp.dareOut', rep); dareFlush(); }
function dareFlush() { const r = store.get('sp.dareOut', null); if (r && r.t === 'dareLearn') Net.send(r); }
let dareBusy = false;
function dareSync() {
  if (dareBusy || !Net.dareN || Net.dareN === ((store.get('sp.dareG', null) || {}).n || 0) || typeof fetch !== 'function') return; dareBusy = true;
  fetch('dare.json').then((r) => (r.status === 200 ? r.text().then((text) => { const d = JSON.parse(text), sig = r.headers.get('X-Dare-Sig');
    store.set('sp.dareG', d); if (sig) store.set('sp.dareT', btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + '.' + sig); }) : null)).catch(() => {}).then(() => { dareBusy = false; });
}
const VENUE_COLORS = { gym: 'linear-gradient(135deg,#f6b98f,#e58f63)', arena: 'linear-gradient(135deg,#2f3d7a,#151b33)', roof: 'linear-gradient(135deg,#ff8a65,#6a4c9c)', beach: 'linear-gradient(135deg,#7fd0f5,#d9b77a)', park: 'linear-gradient(135deg,#8fd47e,#4f9f4a)', snow: 'linear-gradient(135deg,#a9cdee,#6f93bb)' };
const WIND_TAG = { none: '', steady: icon('wind'), gusty: icon('gust'), any: icon('swirl') };
const venueLevel = (i) => (i < 6 ? 1 : i - 4);
const myLevel = () => (wallet ? wallet.level : +store.get('sp.level', 1) || 1);
const venueOpen = (i) => i < 0 || venueLevel(i) <= myLevel();
function venueCards(el, getter, setter, allowRandom) {
  el.innerHTML = '';
  const list = (allowRandom ? [{ id: 'random', name: 'Ngẫu nhiên', desc: 'Để số phận quyết định', wind: 'rand' }] : []).concat(S.VENUES);
  list.forEach((v, i) => {
    const idx = allowRandom ? i - 1 : i;
    const b = document.createElement('button');
    const open = venueOpen(idx); if (!open && getter() === idx) setter(allowRandom ? -1 : 0);
    b.className = 'venue' + (getter() === idx ? ' on' : '') + (open ? '' : ' locked');
    b.style.background = VENUE_COLORS[v.id] || 'linear-gradient(135deg,#ffb38a,#ff7a59)';
    const art = (window.VENUE_ART || {})[v.id]; if (art) b.style.setProperty('--vimg', 'url(' + art + ')'); else b.classList.add('noart');   // a picture of the venue behind the card
    b.innerHTML = `<span class="wind-tag">${WIND_TAG[v.wind] !== undefined ? WIND_TAG[v.wind] : icon('dice')}</span><b>${esc(v.name)}</b><small>${esc(v.desc)}</small>` + (open ? '' : `<em class="vlock">${icon('lock')}Cấp ${venueLevel(idx)}</em>`);
    b.onclick = () => { if (!open) { Sound.boop(); toast('Sân mở ở cấp ' + venueLevel(idx), 'Bạn đang ở cấp ' + myLevel() + '. Đánh xong trận nào cũng được kinh nghiệm.', 'lock'); return; } setter(idx); el.querySelectorAll('.venue').forEach((x) => x.classList.toggle('on', x === b)); Sound.boop(); };
    el.appendChild(b);
  });
}
// Online rooms pick the venue with the same cards: a button shows the current venue and opens the chooser.
function venuePick(btn, getter, setter) {
  const paint = () => { const i = getter(), v = i < 0 ? null : S.VENUES[i], art = v && (window.VENUE_ART || {})[v.id];
    btn.style.setProperty('--vimg', art ? 'url(' + art + ')' : 'none'); btn.classList.toggle('noart', !art);
    btn.innerHTML = `<b>${v ? esc(v.name) : 'Sân ngẫu nhiên'}</b><small>${v ? esc(v.desc) : 'Mỗi trận một sân bất kỳ bạn đã mở'}</small><em>Đổi ›</em>`; };
  btn.onclick = () => { Sound.boop(); $('venueSheet').classList.remove('hidden'); pinHeaders();
    venueCards($('venueSheetList'), getter, (i) => { setter(i); paint(); setTimeout(() => $('venueSheet').classList.add('hidden'), 120); }, true); };
  $('venueSheetClose').onclick = () => { Sound.boop(); $('venueSheet').classList.add('hidden'); };
  paint();
}
function fillChip(el) {
  const c = charById(profile.char);
  el.querySelector('.pf').innerHTML = faceImg(c.id); el.querySelector('.pn').textContent = c.name; el.querySelector('.pk').textContent = c.kind + ' · ' + profile.name;
}
$('botChar').onclick = () => { Sound.boop(); go('chars'); };
$('onChar').onclick = () => { Sound.boop(); go('chars'); };
const backTarget = () => (charsBack === 'chars' || !charsBack ? 'home' : charsBack);
$('charsBack').onclick = () => {
  Sound.boop();
  // The character grid is a preview until the player presses Chọn. Leaving it
  // must discard that preview so reopening the screen cannot look like a
  // character was selected by the back button.
  infoChar = profile.char;
  go(backTarget());
};
$('charsDone').onclick = () => {
  Sound.boop();
  const ic = charById(infoChar || profile.char), price = charPrice(ic.id);
  if (!isUnlocked(ic)) {   // not owned: this button buys it
    if (!price) return;
    if (!wallet) toast('Chưa kết nối máy chủ', 'Cần có mạng để mua nhân vật', 'lock');
    else if (wallet.gold < price) toast('Chưa đủ vàng', 'Còn thiếu ' + (price - wallet.gold) + ' vàng', 'lock');
    else Net.send({ t: 'buyChar', id: ic.id });
    return;
  }
  if (ic.id === profile.char) return;
  profile.char = ic.id;
  saveAll();
  Net.profile();
  showPreview(true);
  renderChars();
};
function renderBot() {
  fillChip($('botChar'));
  { const win = (($('botRewardSource') || {}).textContent || '').match(/\d+/g) || [];   // the reward sentence in index.html is the one client copy of these numbers
    $('botDiff').querySelectorAll('button').forEach((b, i) => { if (!b.dataset.label) b.dataset.label = b.textContent; b.innerHTML = `<span>${esc(b.dataset.label)}</span>${win[i] ? `<small>+${win[i]} vàng</small>` : ''}`; }); }
  seg('botAssist', () => settings.assist, (v) => { settings.assist = +v; saveAll(); Net.profile(); });
  const save = () => store.set('sp.botOpts', botOpts);
  seg('botMode', () => botOpts.mode, (v) => { botOpts.mode = v; save(); });
  seg('botDiff', () => botOpts.diff, (v) => { botOpts.diff = +v; save(); if (botOpts.diff >= 4) dareSync(); });
  seg('botPts', () => botOpts.points, (v) => { botOpts.points = +v; save(); });
  seg('botGames', () => botOpts.games, (v) => { botOpts.games = +v; save(); });
  venueCards($('botVenues'), () => botOpts.venue, (v) => { botOpts.venue = v; save(); }, true);
}
$('botStart').onclick = () => { Sound.init(); startLocal(Object.assign({}, botOpts)); };

function renderChars() {
  const grid = $('charGrid'); grid.innerHTML = '';
  infoChar = infoChar || profile.char;
  S.CHARS.forEach((c) => {
    const ok = isUnlocked(c);
    const b = document.createElement('button');
    b.className = 'char' + (c.id === profile.char ? ' on' : '') + (ok ? '' : ' locked');
    const col = '#' + c.body.toString(16).padStart(6, '0');
    b.innerHTML = `${ok ? '' : `<span class="lock">${icon('lock')}</span>`}<div class="dot" style="background:${col}40">${faceImg(c.id)}</div><small>${esc(c.name)}</small>`;
    b.onclick = () => {
      infoChar = c.id;
      showPreview(true); Sound.boop(); renderChars();
    };
    grid.appendChild(b);
  });
  const c = charById(infoChar), ok = isUnlocked(c);
  const req = c.unlock ? ACH.find((a) => a.id === c.unlock) : null, price = charPrice(c.id);
  const bars = [['Tốc độ', 'spd'], ['Bật nhảy', 'jmp'], ['Lực đập', 'pow'], ['Tầm với', 'rch'], ['Khéo léo', 'ctl'], ['Thể lực', 'sta']]
    .map(([n, k]) => `<span>${n}</span><div class="bar"><i style="width:${c.stats[k] * 20}%"></i></div>`).join('');
  // the buy button sits under the character on the stage (not in the side panel, where it pushed the list into scrolling)
  $('stageName').innerHTML = `${esc(c.name)}<small>${esc(c.kind)}${ok ? '' : ' · ' + icon('lock') + ' Chưa mở khoá'}</small>`;
  if (ok) $('charsDone').textContent = c.id === profile.char ? 'Đang dùng' : 'Chọn';
  else $('charsDone').innerHTML = price ? `Mua · <i class="coin"></i>${fmtN(price)}${wallet ? payAfter('gold', price) : ''}` : icon('lock') + 'Chưa mở khoá';
  $('charsDone').disabled = ok ? c.id === profile.char : !price; $('charsDone').classList.toggle('buy', !ok && !!price); $('charsDone').classList.toggle('short', !ok && !!price && !!wallet && wallet.gold < price);
  paintCash();
  $('charInfo').innerHTML = `<h3>${faceImg(c.id)}${esc(c.name)} <small style="color:var(--ink2)">· ${esc(c.kind)}</small></h3><p>${esc(c.desc)}</p>` +
    (ok ? '' : (req ? `<p>${icon('lock')} Mở khoá: <b>${esc(req.name)}</b>, ${esc(req.desc)}${price ? ' · hoặc mua bằng vàng' : ''}</p>` : '') +
      '') + `<div class="bars">${bars}</div>`;
}
$('nameInput').addEventListener('change', () => { profile.name = $('nameInput').value.trim().slice(0, 18) || randomName(); $('nameInput').value = profile.name; saveAll(); Net.profile(); });
// first launch: ask for a name once. Players who already have a server identity are not asked again.
if (profile.named === undefined) profile.named = !!profile.id;
function askName() {
  if (profile.named) return;
  $('firstName').value = profile.name; $('nameAsk').classList.remove('hidden');
  $('firstRand').onclick = () => { $('firstName').value = randomName(); Sound.init(); Sound.boop(); };
  const done = () => { profile.name = $('firstName').value.trim().slice(0, 18) || randomName(); profile.named = true; saveAll(); Net.profile(); $('nameAsk').classList.add('hidden'); Sound.init(); Sound.boop(); if (screen === 'home') renderHome(); };
  $('firstOk').onclick = done; $('firstName').onkeydown = (e) => { if (e.key === 'Enter') done(); };
}
$('randName').onclick = () => { profile.name = randomName(); $('nameInput').value = profile.name; saveAll(); Net.profile(); Sound.boop(); };

function renderAch() {
  $('achList').innerHTML = ACH.map((a) => {
    const got = achieved[a.id];
    const unlock = S.CHARS.find((c) => c.unlock === a.id);
    return `<div class="ach ${got ? '' : 'no'}"><div class="ic">${achIcon(a)}</div><div><b>${esc(a.name)}</b><small>${esc(a.desc)}</small>${unlock ? '<span class="ach-gift">' + faceImg(unlock.id) + 'Mở khoá ' + esc(unlock.name) + '</span>' : ''}</div>${got ? `<em>${icon('check')} ${new Date(got).toLocaleDateString('vi-VN')}</em>` : ''}</div>`;
  }).join('');
}
function renderStats() {
  const rate = P.matches ? Math.round(P.wins / P.matches * 100) : 0;
  const items = [['Trận đã chơi', P.matches], ['Trận thắng', P.wins], ['Tỉ lệ thắng', rate + '%'], ['Chuỗi thắng dài nhất', P.bestStreak], ['Cú Perfect', P.perfect], ['Cú đập', P.smash],
    ['Rally dài nhất', P.longest], ['Cứu cầu thành công', P.diveSaves], ['Thắng online', P.onlineWins], ['Trận online', P.onlinePlayed], ['Sân đã chơi', P.venues.length + '/' + S.VENUES.length], ['Thành tích', Object.keys(achieved).length + '/' + ACH.length]];
  $('statGrid').innerHTML = items.map(([k, v]) => `<div class="stat"><b>${v}</b><small>${k}</small></div>`).join('');
  $('historyList').innerHTML = history.length ? history.map((h) => `<div class="hist"><span class="r ${h.won ? 'w' : 'l'}">${h.won ? 'Thắng' : 'Thua'}</span><b>${h.s[0]}–${h.s[1]}</b><span>vs ${esc(h.opp)}</span><span>${h.kind === 'online' ? icon('globe') + ' Online' : icon('bot') + ' ' + [S.DIFF[h.diff] ? S.DIFF[h.diff].name : '', h.mode, esc((S.VENUES[h.venue] || {}).name || '')].filter(Boolean).join(' · ')}</span></div>`).join('') : '<div class="empty">Chưa có trận nào.</div>';
}

// The player's own page (opened from the chip in the top left corner): name, level, a summary and the recent matches.
function renderProfile() {
  renderStats();   // fills the full statistics and the match history; the profile shows a summary of both
  const c = charById(profile.char), w = wallet || { level: 1, xp: 0, levelAt: 0, levelNext: 40 }, rate = P.matches ? Math.round(P.wins / P.matches * 100) : 0;
  $('pfFace').innerHTML = faceImg(c.id); $('nameInput').value = profile.name;
  $('pfSub').textContent = c.name + ' · Cấp ' + w.level + ' · ' + (w.xp - w.levelAt) + '/' + (w.levelNext - w.levelAt) + ' kinh nghiệm';
  $('pfXp').style.width = Math.round(S.clamp((w.xp - w.levelAt) / Math.max(1, w.levelNext - w.levelAt), 0, 1) * 100) + '%';
  $('pfStats').innerHTML = [['Sức mạnh', S.powerOf(c.id, myGear())], ['Trận đã chơi', P.matches], ['Trận thắng', P.wins], ['Tỉ lệ thắng', rate + '%'], ['Chuỗi thắng dài nhất', P.bestStreak], ['Cúp giải đấu', tour.cups || 0]]
    .map(([k, v]) => `<div class="stat"><b>${v}</b><small>${k}</small></div>`).join('');
  const rows = [...$('historyList').children].slice(0, 8).map((e) => e.outerHTML).join('');
  $('pfHistory').innerHTML = rows || '<p class="tiny">Chưa có trận nào. Đánh một trận rồi quay lại đây nhé.</p>';
}

// How to play: written for what this player really uses - the touch buttons on a phone, the keys as they are set now on a computer.
function renderGuide() {
  const K = (a) => '<kbd>' + esc(keyLabel(keymap[a])) + '</kbd>', T = (s) => '<kbd>' + s + '</kbd>', charge = settings.ctrl === 'charge';
  const G = (ic, title, body) => `<div class="g"><b>${icon(ic)}${title}</b><p>${body}</p></div>`;
  const green = '<b style="color:#2e9e62">xanh</b>', red = '<b style="color:#e04848">đỏ</b>', gold = '<b class="gold">vàng</b>';
  const auto = ' Đứng yên thì nhân vật <b>tự chạy tới cầu</b> và <b>tự về giữa sân</b> sau khi đánh (chế độ hỗ trợ Thường/Dễ). Cầu bay ra ngoài (vòng đánh dấu ' + red + ') thì nhân vật tự bỏ, không đỡ.';
  const rows = [];
  if (isTouch) {
    rows.push(G('run', 'Di chuyển', 'Đặt ngón tay ở <b>nửa bên trái</b> màn hình rồi kéo: cần điều khiển hiện ngay dưới ngón tay.' + auto));
    rows.push(charge
      ? G('shuttle', 'Nút đánh', 'Giữ nút ' + T('ĐÁNH') + ' để nạp lực, <b>thả ra để đánh</b>. Lực <b>nhẹ</b> = bỏ nhỏ · <b>vừa</b> = phông cầu · <b>đầy</b> = đập. Muốn mỗi cú một nút? Vào <b>Cài đặt → Kiểu đánh</b>.')
      : G('shuttle', 'Ba nút đánh', '• ' + T('PHÔNG') + ': <b>Phông cầu</b> — đánh cao sâu về cuối sân, an toàn nhất<br>• ' + T('ĐẬP') + ': <b>Đập</b> khi cầu cao (tự nhảy), <b>tạt</b> nhanh khi cầu ngang người<br>• ' + T('BỎ NHỎ') + ': rơi sát lưới — khi cầu thấp thì thành cú <b>bỏ lưới</b> nhẹ nhàng'));
    rows.push(G('clock', 'Bấm lúc nào?', 'Bấm <b>khi cầu đang bay về phía bạn</b> — cầu tới vợt là tự vung. Bấm sớm vẫn được.'));
    rows.push(G('swap', 'Đánh sang trái / phải', 'Sau khi bấm nút đánh, <b>kéo cần sang trái hoặc phải</b> để chọn góc. Không chọn hướng: tự đánh vào chỗ trống.'));
  } else {
    rows.push(G('run', 'Di chuyển', K('up') + ' ' + K('left') + ' ' + K('down') + ' ' + K('right') + '.' + auto));
    rows.push(charge
      ? G('shuttle', 'Nút đánh', 'Giữ ' + K('hit') + ' hoặc chuột trái để nạp lực, <b>thả ra để đánh</b>. Lực <b>nhẹ</b> = bỏ nhỏ · <b>vừa</b> = phông cầu · <b>đầy</b> = đập. Muốn mỗi cú một phím? Vào <b>Cài đặt → Kiểu đánh</b>.')
      : G('shuttle', 'Ba nút đánh', '• ' + K('hit') + ' / chuột trái: <b>Phông cầu</b> — đánh cao sâu về cuối sân, an toàn nhất<br>• ' + K('smash') + ' / chuột phải: <b>Đập</b> khi cầu cao (tự nhảy), <b>tạt</b> nhanh khi cầu ngang người<br>• ' + K('drop') + ' / chuột giữa: <b>Bỏ nhỏ</b> rơi sát lưới — khi cầu thấp thì thành cú <b>bỏ lưới</b> nhẹ nhàng'));
    rows.push(G('clock', 'Bấm lúc nào?', 'Bấm <b>khi cầu đang bay về phía bạn</b> — cầu tới vợt là tự vung. Nhìn <b>thanh canh nhịp</b> dưới sân: bấm lúc chấm trắng ở vùng ' + green + ' = <b class="gold">Perfect</b> · ' + gold + ' = Tốt · ' + red + ' = lệch, dễ ra ngoài.'));
    rows.push(G('swap', 'Đánh sang trái / phải', 'Sau khi bấm nút đánh, giữ ' + K('left') + ' / ' + K('right') + ' để chọn góc. Vòng ngắm hiện trên sân đối thủ: ' + green + ' bỏ nhỏ · ' + gold + ' phông · ' + red + ' đập. Không chọn hướng: tự đánh vào chỗ trống.'));
  }
  rows.push(G('bulb', 'Mẹo thắng', 'Đối thủ đứng cuối sân → <b>bỏ nhỏ</b>. Đối thủ lên lưới → <b>phông</b> sâu. Cầu bổng cao bên sân mình → <b>đập</b>. Đập liên tục dễ hụt hơi, xen kẽ các cú mới khó đỡ.'));
  rows.push(isTouch
    ? G('bolt', 'Nhảy &amp; lao người', T('NHẢY') + ' rồi bấm ' + T(charge ? 'ĐÁNH' : 'ĐẬP') + ' để đập ở điểm cao nhất, cầu cắm xuống dốc và nhanh hơn · ' + T('LAO') + ' lao theo hướng đang kéo cần để cứu cầu ngoài tầm. Sau khi lao cần chút thời gian đứng dậy.')
    : G('bolt', 'Nhảy &amp; lao người', K('jump') + ' nhảy — nhảy lên rồi bấm ' + K(charge ? 'hit' : 'smash') + ' để đập ở điểm cao nhất, cầu cắm xuống dốc và nhanh hơn · ' + K('dive') + ' lao theo hướng đang giữ để cứu cầu ngoài tầm. Sau khi lao cần chút thời gian đứng dậy.'));
  rows.push(G('court', 'Giao cầu', (isTouch ? (charge ? 'Chạm nhanh ' + T('ĐÁNH') + ' = giao ngắn, giữ rồi thả = giao cao.' : T('PHÔNG') + ' = giao cao sâu, ' + T('BỎ NHỎ') + ' = giao ngắn sát vạch.')
    : (charge ? 'Bấm nhanh ' + K('hit') + ' = giao ngắn, giữ rồi thả = giao cao.' : K('hit') + ' = giao cao sâu, ' + K('drop') + ' = giao ngắn sát vạch.')) + ' Có 25 giây để giao; hết giờ máy tự giao cao. Giao chéo sân theo điểm chẵn/lẻ.'));
  rows.push(G('camera', 'Góc nhìn', (isTouch ? 'Bấm nút máy quay ở góc trên bên phải trong trận' : 'Bấm <kbd>C</kbd> hoặc nút máy quay ở góc trên bên phải trong trận') + ' để đổi góc nhìn: Trên cao · Vừa · Thấp · Sau lưng · Toàn sân.'));
  rows.push(G('wind', 'Gió', 'Sân ngoài trời có gió (mũi tên trên màn hình). Gió đẩy cầu bay lệch, nhất là cú phông cao.'));
  rows.push(G('ruler', 'Luật', 'Tính điểm từng pha (rally point). Chạm 11 hoặc 21, phải hơn 2 điểm. Có thể chơi <b>1 ván</b> hoặc <b>3 ván thắng 2</b>. Ai thắng pha thì giao tiếp. Đơn dùng biên dọc trong, đôi dùng biên dọc ngoài.'));
  rows.push(G('smile', 'Biểu cảm &amp; chat', isTouch ? 'Bấm nút mặt cười ở góc trên bên phải để thả biểu cảm. Khi online có thêm nút chat bên cạnh.' : 'Phím <kbd>1</kbd>–<kbd>8</kbd> hoặc ' + K('emote') + ' để thả biểu cảm. Khi online bấm ' + K('chat') + ' để chat.'));
  $('guideBox').innerHTML = rows.join('');
}

function renderSettings() {
  $('camNote').textContent = isTouch ? 'Trong trận bấm nút máy quay ở góc trên để đổi nhanh' : 'Phím C hoặc nút máy quay trong trận để đổi nhanh';
  $('setVol').value = settings.vol;
  $('setFps').checked = settings.fps; $('setMarker').checked = settings.marker; $('setMarkerOnline').checked = settings.markerOnline;
  for (const [id, key] of AID_TOGGLES) $(id).checked = settings[key]; $('setDropLine').checked = settings.dropLine; $('setRing').checked = settings.ring;
  $('nameInput').value = profile.name;
  $('setHitStop').checked = settings.hitStop; $('setSplit').checked = settings.autoSplit; $('setChat').checked = settings.chat;
  $('setTouch').value = settings.touch; $('setServer').value = settings.server; $('setTouchSwap').checked = !!settings.touchSwap;
  seg('setTouchSize', () => String(settings.touch), (v) => { settings.touch = +v; $('setTouch').value = settings.touch; document.documentElement.style.setProperty('--tscale', settings.touch); saveAll(); });
  bindCamSeg();
  seg('setAssist', () => settings.assist, (v) => { settings.assist = +v; saveAll(); Net.profile(); });
  seg('setCtrl', () => settings.ctrl, (v) => { settings.ctrl = v; saveAll(); syncCtrlUI(); });
  seg('setHand', () => settings.hand, (v) => { settings.hand = v; saveAll(); Net.profile(); showPreview(true); });
  seg('setGfx', () => settings.gfx, (v) => {
    settings.gfx = +v; saveAll(); renderer.shadowMap.enabled = settings.gfx >= 1;
    const size = settings.gfx >= 2 ? 2048 : 1024;
    if (sun.shadow.mapSize.x !== size || sun.shadow.mapSize.y !== size) {
      sun.shadow.mapSize.set(size, size);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      if (sun.shadow.mapPass) { sun.shadow.mapPass.dispose(); sun.shadow.mapPass = null; }
      sun.shadow.needsUpdate = true;
    }
    scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
    resize(); setVenue(venue ? venue.idx : 0, true);
  });
  renderKeys();
}
$('setVol').oninput = (e) => { settings.vol = +e.target.value; Sound.init(); Sound.setVol(settings.vol); saveAll(); };
for (const [id, key] of [...AID_TOGGLES, ['setFps', 'fps'], ['setMarker', 'marker'], ['setMarkerOnline', 'markerOnline'], ['setDropLine', 'dropLine'], ['setRing', 'ring'], ['setHitStop', 'hitStop'], ['setSplit', 'autoSplit'], ['setChat', 'chat']]) $(id).onchange = (e) => { settings[key] = e.target.checked; saveAll(); };
$('setTouch').oninput = (e) => { settings.touch = +e.target.value; document.documentElement.style.setProperty('--tscale', settings.touch); saveAll(); };
$('setTouchSwap').onchange = (e) => { settings.touchSwap = e.target.checked; document.body.classList.toggle('tswap', settings.touchSwap); saveAll(); };
$('setServer').onchange = (e) => { settings.server = e.target.value.trim(); saveAll(); Net.reconnect(); };
const keyLabel = (k) => ({ ' ': 'Space', enter: 'Enter', shift: 'Shift', control: 'Ctrl', alt: 'Alt', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', escape: 'Esc' })[k] || k.toUpperCase();
function renderKeys() {
  $('keyList').innerHTML = Object.keys(DEFAULT_KEYS).map((a) => `<div class="key">${KEY_NAMES[a]}<button data-a="${a}" class="${rebinding === a ? 'wait' : ''}">${rebinding === a ? 'Nhấn phím…' : esc(keyLabel(keymap[a]))}</button></div>`).join('');
  $('keyList').querySelectorAll('button').forEach((b) => { b.onclick = () => { rebinding = b.dataset.a; renderKeys(); }; });
}
$('resetKeys').onclick = () => { keymap = Object.assign({}, DEFAULT_KEYS); saveAll(); renderKeys(); };

// ================================================================ network
const Net = {
  ws: null, ok: false, rtt: 0.06, room: null, lobby: null, pendingJoin: null, searching: false, searchStart: 0, retry: 0,
  url() {
    if (settings.server) return settings.server;
    if (location.protocol === 'http:' || location.protocol === 'https:') return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
    return 'ws://localhost:3040';
  },
  connect() {
    if (this.ws && this.ws.readyState <= 1) return;
    this.status('Đang kết nối…', false);
    let ws;
    try { ws = new WebSocket(this.url()); } catch (e) { this.status('Địa chỉ server không hợp lệ', false); return; }
    this.ws = ws;
    ws.onopen = () => { this.send({ t: 'hello', dareN: (store.get('sp.dareG', null) || {}).n || 0, backup: store.get('sp.backup', null) || undefined, id: profile.id, secret: profile.secret, name: profile.name, char: profile.char, assist: settings.assist, hand: settings.hand }); this.retry = 0; };
    ws.onmessage = (ev) => { let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; } this.onMsg(msg); };
    ws.onclose = () => {
      this.grantRequests.length = 0;
      if (session?.over && !session.reward) { session.rewardDisconnected = true; renderMatchRewards(); }
      const was = this.ok; this.ok = false; this.ws = null; this.room = null;
      this.status('Mất kết nối · đang thử lại…', false);
      if (session && session.kind !== 'local') { if (session.kind === 'online' && !session.over) this.autoRejoin = session.netId; toast('Mất kết nối tới máy chủ', this.autoRejoin ? 'Bot đánh thay · sẽ tự vào lại khi có mạng' : ''); session.over = true; go('online'); }
      this.rejoin = null; renderRejoin();
      setTimeout(() => this.connect(), Math.min(8000, 1000 * ++this.retry));   // the wallet needs the server on every screen, so always retry
    };
    ws.onerror = () => this.status('Không kết nối được server', false);
  },
  reconnect() { this.grantRequests.length = 0; if (this.ws) { this.ws.onclose = null; this.ws.close(); this.ws = null; } this.ok = false; this.connect(); },
  grantRequests: [],
  send(o) {
    if (!this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify(o));
    if (o.t === 'localResult' || o.t === 'claimLogin' || o.t === 'claimQuest') {
      this.grantRequests.push({ match: o.t === 'localResult' ? session : null });
    }
  },
  profile() { this.send({ t: 'profile', name: profile.name, char: profile.char, assist: settings.assist, hand: settings.hand }); },
  status(text, ok) { const el = $('netStatus'); el.textContent = text; el.classList.toggle('ok', ok); },
  onMsg(msg) {
    switch (msg.t) {
      case 'wallet': onWallet(msg); break;
      case 'rejoinOffer':
        this.rejoin = msg.id ? msg : null;
        // dropped out of a match by a lost connection: go straight back in
        if (msg.id && this.autoRejoin === msg.id && !session) { toast('Đang vào lại trận…', '', 'refresh'); this.send({ t: 'rejoin', id: msg.id }); }
        this.autoRejoin = null; renderRejoin();
        break;
      case 'swapAsk': if (screen === 'room' && !session) showSwapAsk(msg); else this.send({ t: 'swapReply', from: msg.from, ok: false }); break;
      case 'backup': store.set('sp.backup', msg.v); break;
      case 'dareAck': store.set('sp.dareOut', null); break;   // the report of the last challenger match has arrived
      case 'dareWant': { const t = store.get('sp.dareT', null); if (t) this.send({ t: 'dareRestore', dareT: t }); break; }   // the server lost its memory and this device holds a newer signed copy
      case 'welcome':
        dareFlush(); this.dareN = msg.dareN || 0; this.dareLog = !!msg.dareLog; if (botOpts.diff >= 4 || store.get('sp.dare', null)) dareSync();   // only players who meet the challenger fetch what it has learned
        this.ok = true; profile.id = msg.id; profile.secret = msg.secret; saveAll();
        this.status(`● Online · ${msg.online} người`, true);
        this.send({ t: 'lobby' });
        if (this.pendingJoin) { this.send({ t: 'joinRoom', code: this.pendingJoin }); this.pendingJoin = null; }
        break;
      case 'pong': { const r = (performance.now() - msg.c) / 1000; this.rtt = this.rtt * 0.7 + r * 0.3; break; }
      case 'lobby': this.lobby = msg; this.status(`● Online · ${msg.online} người`, true); renderLobby(); break;
      case 'leaderboard': renderBoard(msg.top); break;
      case 'queued': this.searching = true; this.searchStart = performance.now(); $('searchTime').textContent = '0 giây'; $('searching').classList.remove('hidden'); break;
      case 'unqueued': case 'found':
        this.searching = false; $('searching').classList.add('hidden');
        if (msg.t === 'found') toast('Đã tìm thấy đối thủ!');
        break;
      case 'room':
        this.room = msg.room;
        // Keep the result screen (and rematch controls) until an explicit exit.
        // A room broadcast is not an exitMatch acknowledgement.
        if (session) break;
        // Room broadcasts (including character changes) must not close the picker.
        if (screen === 'chars' && charsBack === 'room' && !session) {
          if (!msg.room) { charsBack = 'online'; go('online'); }
          break;
        }
        if (msg.room) { if (screen !== 'room' || session) go('room'); else renderRoom(); }
        else if (screen === 'room') go('online');
        break;
      case 'kicked': this.room = null; toast(msg.reason || 'Bạn đã rời phòng'); if (screen === 'room') go('online'); break;
      case 'start': {
        this.searching = false; $('searching').classList.add('hidden'); $('over').classList.add('hidden');
        this.rejoin = null; this.autoRejoin = null; $('rejoinBar').classList.add('hidden');
        const view = makeView(msg);
        if (msg.you >= 0) view.athletes[msg.you].assist = 1;   // server plays everyone at the same level online
        beginSession(msg.you >= 0 ? 'online' : 'watch', view, msg.you, { netId: msg.id, snapCam: true });
        netIn.h = netIn.j = netIn.d = netIn.e = 0;
        break;
      }
      case 'snap': {
        if (!session || session.kind === 'local' || session.netId !== msg.id) break;
        const at = performance.now() / 1000;
        session.snaps.push({ at, s: msg.s });
        if (session.snaps.length > 30) session.snaps.shift();
        session.presentationEvents.push({ at, events: msg.ev });
        break;
      }
      case 'over':
        if (session && session.netId === msg.id && !session.over) {
          session.presentationEvents.push({ at: performance.now() / 1000, result: msg });
        }
        break;
      case 'rematchVote': $('rematchInfo').textContent = `Tái đấu: ${msg.n}/${msg.of} người đồng ý`; break;
      case 'chat':
        if (session && settings.chat) chatLine(msg.from, msg.text);
        else if (!session) roomChatLine(msg.from, msg.text);
        break;
      case 'notice': toast(msg.text); break;
      case 'error': toast(msg.text); break;
    }
  },
};
setInterval(() => { if (Net.ok) Net.send({ t: 'ping', c: performance.now() }); }, 2000);
setInterval(() => {
  if (Net.ok && screen === 'online' && !session) Net.send({ t: 'lobby' });
  if (Net.searching) $('searchTime').textContent = Math.floor((performance.now() - Net.searchStart) / 1000) + ' giây';
}, 1000);

let onTab = 'play';
const createOpts = { mode: '1v1', points: 11, games: 1, venue: -1, open: true };
function enterOnline() {
  fillChip($('onChar'));
  Net.connect();
  if (Net.ok) { Net.send({ t: 'lobby' }); Net.status(`● Online · ${(Net.lobby && Net.lobby.online) || 1} người`, true); }
  document.querySelectorAll('#onTabs button').forEach((b) => { b.onclick = () => { onTab = b.dataset.tab; showTab(); Sound.boop(); }; });
  showTab();
  const sel = $('crVenue');
  sel.innerHTML = `<option value="-1">Sân ngẫu nhiên</option>` + S.VENUES.map((v, i) => `<option value="${i}">${esc(v.name)}</option>`).join('');
  sel.value = String(createOpts.venue);
  venuePick($('crVenueBtn'), () => createOpts.venue, (i) => { createOpts.venue = i; sel.value = String(i); });
  seg('crMode', () => createOpts.mode, (v) => { createOpts.mode = v; });
  seg('crPts', () => createOpts.points, (v) => { createOpts.points = +v; });
  seg('crGames', () => createOpts.games, (v) => { createOpts.games = +v; });
  seg('crOpen', () => (createOpts.open ? '1' : '0'), (v) => { createOpts.open = v === '1'; });
}
function showTab() {
  document.querySelectorAll('#onTabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === onTab));
  for (const t of ['play', 'rooms', 'board']) $('tab-' + t).classList.toggle('hidden', t !== onTab);
  if (onTab === 'board') Net.send({ t: 'leaderboard' });
  if (onTab === 'rooms') { Net.send({ t: 'lobby' }); renderLobby(); }
}
$('crVenue').onchange = (e) => { createOpts.venue = +e.target.value; };
const needNet = () => { if (!Net.ok) { toast('Chưa kết nối được server', 'Chạy "node server.js" rồi mở http://localhost:3040'); Net.connect(); return false; } return true; };
$('quickBtn').onclick = () => { if (needNet()) Net.send({ t: 'quick' }); };
$('stopSearch').onclick = () => Net.send({ t: 'unquick' });
$('createRoom').onclick = () => { if (needNet()) { $('roomChat').innerHTML = ''; Net.send(Object.assign({ t: 'createRoom' }, createOpts)); } };
$('joinBtn').onclick = () => { const c = $('joinCode').value.trim().toUpperCase(); if (c && needNet()) { $('roomChat').innerHTML = ''; Net.send({ t: 'joinRoom', code: c }); } };
$('refreshLobby').onclick = () => Net.send({ t: 'lobby' });

function renderLobby() {
  const L = Net.lobby;
  if (!L) return;
  $('roomList').innerHTML = L.rooms.length ? L.rooms.map((r) => {
    const n = r.slots.filter(Boolean).length;
    const host = r.slots.find((s) => s && s.id === r.host) || r.slots.find(Boolean) || { name: '?' };
    return `<div class="item">${icon(r.mode === '2v2' ? 'users' : 'user', 'lg')}<div class="grow"><b>Phòng của ${esc(host.name)}</b><small>${r.mode} · tới ${r.points}${(r.games || 1) > 1 ? ' · 3 ván' : ''} · ${r.venue < 0 ? 'Sân ngẫu nhiên' : esc((S.VENUES[r.venue] || S.VENUES[0]).name)} · ${n}/${r.slots.length} người</small></div><button class="pill solid" data-join="${esc(r.code)}">Vào</button></div>`;
  }).join('') : '<div class="empty">Chưa có phòng mở nào. Tạo một phòng đi!</div>';
  $('matchList').innerHTML = L.matches.length ? L.matches.map((m) => {
    const half = m.names.length / 2;
    return `<div class="item">${icon('shuttle', 'lg')}<div class="grow"><b>${esc(m.names.slice(0, half).join(' & '))} <span style="color:var(--accent)">${m.score[0]}–${m.score[1]}</span> ${esc(m.names.slice(half).join(' & '))}</b><small>${m.mode} · ${esc(S.VENUES[m.venue].name)} · ${m.watchers} người xem</small></div><button class="pill" data-watch="${esc(m.id)}">${icon('eye')}Xem</button></div>`;
  }).join('') : '<div class="empty">Không có trận nào đang diễn ra.</div>';
  $('roomList').querySelectorAll('[data-join]').forEach((b) => { b.onclick = () => { $('roomChat').innerHTML = ''; Net.send({ t: 'joinRoom', code: b.dataset.join }); }; });
  $('matchList').querySelectorAll('[data-watch]').forEach((b) => { b.onclick = () => Net.send({ t: 'spectate', id: b.dataset.watch }); });
}
function renderBoard(top) {
  $('board').innerHTML = top.length ? top.map((p, i) => `<div class="item ${p.me ? 'me' : ''}"><b style="width:28px">${i < 3 ? icon('medal', ['gold', 'silver', 'bronze'][i] + ' lg') : i + 1}</b><div class="grow"><b>${esc(p.name)}</b><small>${p.played} trận · tỉ lệ thắng ${p.played ? Math.round(p.wins / p.played * 100) : 0}%</small></div><b>${p.wins} ${icon('cup', 'gold')}</b></div>`).join('') : '<div class="empty">Chưa ai thắng online. Hãy là người đầu tiên!</div>';
}

function renderRoom() {
  const r = Net.room;
  if (!r) return;
  $('roomCode').textContent = r.code;
  const isHost = r.host === profile.id;
  $('roomInfo').textContent = `${r.mode} · tới ${r.points}${(r.games || 1) > 1 ? ' · 3 ván thắng 2' : ' · 1 ván'} · ${r.venue < 0 ? 'Sân ngẫu nhiên' : (S.VENUES[r.venue] || S.VENUES[0]).name} · ${r.open ? 'Phòng mở, ai cũng vào được' : 'Chỉ bạn bè có mã/link'}`;
  const per = r.mode === '2v2' ? 2 : 1;
  const seated = r.slots.some((s) => s && s.id === profile.id), bench = r.bench || [];
  const slotHtml = (i) => {
    const s = r.slots[i];
    if (!s) return `<div class="slot open" data-slot="${i}">＋ ${seated ? 'Chuyển sang đây' : 'Vào chơi ở đây'} <small style="margin-left:auto">(bot nếu trống)</small></div>`;
    const c = charById(s.char);
    const mine = s.id === profile.id;
    return `<div class="slot ${mine ? 'mine' : 'other'}" ${mine ? 'data-me="1"' : `data-slot="${i}"`}><span class="f">${faceImg(c.id)}</span>${esc(s.name)}${mine ? ' (bạn)<span class="chg">đổi</span>' : ''}${s.power ? `<span class="pw power-help" data-help="power" role="button" tabindex="0" title="Sức mạnh">${s.power}</span>` : ''}${s.id === r.host ? '<span class="host">Chủ phòng</span>' : ''}</div>`;
  };
  let a = '', b = '';
  for (let i = 0; i < per; i++) a += slotHtml(i);
  for (let i = per; i < per * 2; i++) b += slotHtml(i);
  $('roomTeams').innerHTML = `<div class="team"><h4>Đội A</h4>${a}</div><div class="team b"><h4>Đội B</h4>${b}</div>`;
  // the bench: in the room but not playing; they watch the match and can take a seat or ask to trade
  $('roomBench').innerHTML = `<h4>${icon('eye')}Ngồi xem <small>${bench.length ? '' : '· chưa có ai'}</small>${seated ? '<button class="pill" id="benchDown">Xuống xem</button>' : ''}</h4>` +
    bench.map((s) => `<span class="who${s.id === profile.id ? ' mine' : ''}">${faceImg(s.char)}${esc(s.name)}${s.id === profile.id ? ' (bạn)' : ''}${s.id === r.host ? ' · chủ phòng' : ''}</span>`).join('') +
    `<p class="tiny">${seated ? 'Bấm vào chỗ của người khác để đổi chỗ' + (isHost ? '' : ' (họ cần đồng ý)') + ', hoặc bấm chỗ trống để chuyển sang.' : 'Bấm chỗ trống để vào chơi, hoặc bấm vào một người để xin đổi chỗ.'}</p>`;
  if ($('benchDown')) $('benchDown').onclick = () => { Sound.boop(); Net.send({ t: 'swap', slot: -1 }); };
  const meSlot = $('roomTeams').querySelector('[data-me]'); if (meSlot) meSlot.onclick = () => { Sound.boop(); go('chars'); };
  $('roomTeams').querySelectorAll('[data-slot]').forEach((el) => { el.onclick = () => { Sound.boop(); Net.send({ t: 'swap', slot: +el.dataset.slot }); }; });
  $('roomHost').classList.toggle('hidden', !isHost);
  if (isHost) {
    seg('rmMode', () => r.mode, (v) => Net.send({ t: 'roomSet', mode: v }));
    seg('rmPts', () => r.points, (v) => Net.send({ t: 'roomSet', points: +v }));
    seg('rmGames', () => r.games || 1, (v) => Net.send({ t: 'roomSet', games: +v }));
    seg('rmOpen', () => (r.open ? '1' : '0'), (v) => Net.send({ t: 'roomSet', open: v === '1' }));
    const sel = $('rmVenue');
    sel.innerHTML = `<option value="-1">Sân ngẫu nhiên</option>` + S.VENUES.map((v, i) => `<option value="${i}">${esc(v.name)}</option>`).join('');
    sel.value = String(r.venue);
    sel.onchange = () => Net.send({ t: 'roomSet', venue: +sel.value });
    venuePick($('rmVenueBtn'), () => r.venue, (i) => Net.send({ t: 'roomSet', venue: i }));
  }
  const filled = r.slots.filter(Boolean).length;
  $('roomStart').classList.toggle('hidden', !isHost);
  $('roomStart').textContent = filled < r.slots.length ? `Bắt đầu (bot vào ${r.slots.length - filled} chỗ trống)` : 'Bắt đầu trận';
  $('roomWait').textContent = r.state === 'playing' ? 'Phòng đang thi đấu.' : isHost ? 'Gửi mã phòng hoặc link cho bạn bè để cùng chơi.' : 'Đang chờ chủ phòng bắt đầu…';
}
function roomChatLine(from, text) {
  const el = document.createElement('div');
  if (!from) el.className = 'sys';
  el.innerHTML = from ? `<b>${esc(from)}:</b> ${esc(text)}` : esc(text);
  $('roomChat').appendChild(el); $('roomChat').scrollTop = 1e6;
}
$('roomChatForm').addEventListener('submit', (e) => { e.preventDefault(); const t = $('roomChatInput').value.trim(); if (t) Net.send({ t: 'chat', text: t }); $('roomChatInput').value = ''; });
$('roomStart').onclick = () => Net.send({ t: 'start' });
$('leaveRoom').onclick = () => { Net.send({ t: 'leaveRoom' }); Net.room = null; $('roomChat').innerHTML = ''; go('online'); };
$('copyLink').onclick = () => {
  if (!Net.room) return;
  const base = location.protocol.startsWith('http') ? location.origin + location.pathname : 'http://localhost:3040/';
  const link = base + '?room=' + Net.room.code;
  (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject(new Error('no clipboard'))).then(() => toast('Đã sao chép link', link), () => toast('Link phòng', link));
};

// ================================================================ boot
function syncCtrlUI() { $('hitSub').textContent = settings.ctrl === 'charge' ? 'giữ = mạnh' : 'đánh cao'; }
syncCtrlUI();
document.documentElement.style.setProperty('--tscale', settings.touch);
if (isTouch) document.body.classList.add('touchui');
if (/[?&]dev/.test(location.search) || /^(localhost|127\.|10\.|192\.168\.)/.test(location.hostname)) document.body.classList.add('dev');   // developer-only settings (server address)
document.body.classList.toggle('tswap', !!settings.touchSwap);   // touch controls v2: mirrored layout
resize();
const roomParam = new URLSearchParams(location.search).get('room');
if (roomParam) { Net.pendingJoin = roomParam.toUpperCase(); go('online'); } else go('home');
askName();
Net.connect();   // the wallet (gold, owned characters, rewards) lives on the server, so connect from the start
window.__sp = () => session && { kind: session.kind, state: session.m.state, score: session.m.score.slice(), me: session.me, last: session.m.shuttle.last, rally: session.m.rally, over: session.over };
window.__spDebug = { fmtN, toast, Net, startLocal, go, contactFit: fitMatchRacket, matchClips: () => ({ enabled: matchClipsEnabled, clips: session ? session.models.map(md => md.matchClip || null) : [] }),
  lab: { THREE, scene, buildCharacter, charById, setVenue, disposeTree, hideScreens, camera, setFree: (c) => { freeCam = c; }, chars: S.CHARS }, setCam: (o) => { camOverride = o; }, speed: (k) => { debugSpeed = k; }, pose: (p) => { debugPose = p; }, meter: () => (tm.shown ? tm.t : null),
  // camera placed in the player's own frame (x = its left, z = forward)
  camAt: (pos, look, fov) => { const r = session.models[session.me].model.root; r.updateMatrixWorld(true); const P = r.localToWorld(new THREE.Vector3(...pos)), L = r.localToWorld(new THREE.Vector3(...look)); freeCam = { pos: [P.x, P.y, P.z], look: [L.x, L.y, L.z], fov: fov || 40 }; },
  // racket rig in the player's own frame (x = its left, y up, z = forward) for a given pose
  rig: (pose) => { const md = session.models[session.me].model; if (pose) setArm(md, 'arm', pose, 0, 0); md.root.updateMatrixWorld(true); const W = (o2, y) => +o2.localToWorld(new THREE.Vector3(0, y, 0)).y.toFixed(2); const f = (o, y) => { const v = o.localToWorld(new THREE.Vector3(0, y, 0)); md.root.worldToLocal(v); return [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)]; }; return { elbow: f(md.armEl, 0), paw: f(md.wrist, 0), head: f(md.wrist, -0.71), h: md.h, worldY: { paw: W(md.wrist, 0), head: W(md.wrist, -0.71), freePaw: W(md.freeWr, 0) } }; },
  // lowest racket point for every pose and every frame of both swings (must stay above the floor)
  poseScan: () => {
    const md = session.models[session.me].model, out = {};
    const low = (p) => { setArm(md, 'arm', p, 0, 0); floorGuard(md); md.root.updateMatrixWorld(true); let mn = 9; for (const y of [0, -0.3, -0.56, -0.71, -0.86]) mn = Math.min(mn, md.wrist.localToWorld(new THREE.Vector3(0, y, 0)).y); return +mn.toFixed(2); };
    for (const k in POSE) out[k] = low(POSE[k]);
    for (const hi of [true, false]) { let mn = 9; for (let k = 0; k <= 1.0001; k += 0.02) mn = Math.min(mn, low(swingPose(hi, k))); out[hi ? 'swingHigh' : 'swingLow'] = mn; }
    return out;
  },
  pawOffset: () => { if (!session || !shuttleMesh) return null; const a = session.m.athletes[session.m.serverIdx]; return { dx: shuttleMesh.position.x - a.x, y: shuttleMesh.position.y, dz: shuttleMesh.position.z - a.z, team: a.team, hand: a.hand }; }, freeCam: (c) => { freeCam = c; },
  // screen position of the shuttle and your player (-1..1, 1 = top edge), for camera tests
  ndc: () => { if (!session) return null; const v = new THREE.Vector3(); const sp = session.m.shuttle.p; v.set(sp.x, sp.y, sp.z).project(camera); const r = { sy: v.y, sx: v.x, live: session.m.shuttle.live, h: sp.y, fov: camera.fov }; const a = session.m.athletes[session.me]; v.set(a.x, 0, a.z).project(camera); r.py = v.y; return r; } };
requestAnimationFrame(frame);
// render every character's portrait in the background (menus use them; each is ~1 small render)
setTimeout(() => { queuePortrait(profile.char); S.CHARS.forEach((c) => queuePortrait(c.id)); }, 200);
})();
