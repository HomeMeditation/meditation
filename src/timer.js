// Таймер медитації з проміжними дзвонами (як «Timer → Presets» в Insight Timer), без інтерфейсу.
// Пресети зберігаються в телефоні (localStorage) і повністю редагуються. Дзвони синтезуються Web Audio —
// власні звуки, без чужих записів, працюють без інтернету. Годинник — час AudioContext: дзвони заплановані
// наперед з точністю до мілісекунд, а пауза просто зупиняє цей годинник.
// Екран під час практики не гасне (Screen Wake Lock), а «темний екран» лишає лише цифри.
import { useSyncExternalStore } from 'react';
import { state, allTracks, toast } from './core.js';
import * as P from './player.js';

/* ================= Звуки ================= */
export const SOUNDS = {
  bowl: 'Чаша',
  deep: 'Глибока чаша',
  small: 'Мала чаша',
  crystal: 'Кришталева чаша',
  gong: 'Гонг',
  temple: 'Храмовий дзвін',
  tingsha: 'Тінгша',
  hand: 'Дзвоник',
  chimes: 'Вітрові дзвіночки',
  wood: "Дерев'яна рибка",
};
export const START_SOUNDS = { none: 'Тиша', soft: 'Тихий дзвін' };

// Співоча чаша: кілька негармонійних обертонів, кожен — пара трохи розстроєних тонів (звідси «биття», живе тремтіння звуку)
const VOICES = {
  bowl: { f: 288, gap: 2.4, parts: [[1, 1, 11], [2.71, 0.42, 7], [5.12, 0.2, 4], [8.21, 0.08, 2.4]], beat: 0.7, click: 2600 },
  deep: { f: 176, gap: 3.2, parts: [[1, 1, 16], [2.76, 0.5, 10], [5.4, 0.22, 5.5], [8.9, 0.09, 3]], beat: 0.45, click: 1700 },
  gong: { f: 96, gap: 3.6, parts: [[1, 1, 13], [1.52, 0.55, 10], [2.03, 0.42, 8], [2.67, 0.3, 6], [3.21, 0.22, 4.5], [4.12, 0.12, 3]], beat: 0.9, click: 900, swell: 0.07 },
  // Невелика тибетська чаша: вищий, коротший, світліший звук
  small: { f: 523, gap: 1.8, parts: [[1, 1, 7], [2.78, 0.38, 4.5], [5.3, 0.16, 2.5]], beat: 1.1, click: 3600, vol: 0.8 },
  // Кришталева чаша: майже чистий тон, що довго тане; торкання м'яке
  crystal: { f: 432, gap: 3, parts: [[1, 1, 20], [2, 0.05, 6], [3, 0.025, 3]], beat: 0.3, click: 4200, clickGain: 0.25, swell: 0.04 },
  // Японський храмовий дзвін (бонсьо): дуже низький, з довгим гулом
  temple: { f: 64, gap: 6, parts: [[1, 1, 24], [2.02, 0.6, 17], [2.92, 0.36, 11], [4.13, 0.26, 7.5], [5.45, 0.15, 5], [6.84, 0.08, 3]], beat: 0.35, click: 480, swell: 0.02, vol: 1.35 },
  // Тінгша: дві маленькі тарілочки, що дзвенять одна об одну
  tingsha: { f: 2480, gap: 1.6, parts: [[1, 1, 5], [1.007, 0.8, 5], [2.62, 0.18, 1.8]], beat: 4, click: 6500, clickGain: 0.5, double: 0.022, vol: 0.45 },
  // Ручний дзвоник
  hand: { f: 880, gap: 0.9, parts: [[1, 1, 3.6], [2.4, 0.5, 2], [3.9, 0.3, 1.3], [5.6, 0.15, 0.8]], beat: 1.5, click: 5200, vol: 0.6 },
  // Вітрові дзвіночки: кілька нот пентатоніки, що спадають одна за одною
  chimes: { f: 1047, gap: 2.4, parts: [[1, 1, 3.4], [2.76, 0.28, 1.4]], beat: 1, click: 7000, clickGain: 0.3, vol: 0.55, chimes: [1047, 1175, 1319, 1568, 1760, 2093] },
  // Дерев'яна рибка (мокугьо): короткий глухий стук
  wood: { f: 430, gap: 0.55, parts: [[1, 1, 0.2], [2.31, 0.45, 0.1], [3.92, 0.2, 0.06]], beat: 0, click: 1700, clickGain: 2.4, vol: 1.3 },
};

function strikeOnce(ctx, out, sound, when, gain) {
  const v = typeof sound === 'string' ? (VOICES[sound] || VOICES.bowl) : sound;
  if (v.chimes) {   // дзвіночки: 7 нот у випадковому порядку, з легким розкидом у часі й силі
    let t = when;
    for (let k = 0; k < 7; k++) {
      const f = v.chimes[Math.floor(Math.random() * v.chimes.length)];
      strikeOnce(ctx, out, { ...v, f, chimes: null }, t, gain * (0.55 + Math.random() * 0.45));
      t += 0.16 + Math.random() * 0.28;
    }
    return;
  }
  if (v.double) strikeOnce(ctx, out, { ...v, double: 0 }, when + v.double, gain * 0.8);
  gain *= v.vol || 1;
  const attack = v.swell || 0.006;
  for (const [ratio, amp, decay] of v.parts) {
    for (const det of [-v.beat / 2, v.beat / 2]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = v.f * ratio + det * ratio;
      g.gain.setValueAtTime(0.0001, when);
      g.gain.exponentialRampToValueAtTime(gain * amp * 0.16, when + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, when + decay);
      o.connect(g).connect(out);
      o.start(when); o.stop(when + decay + 0.1);
    }
  }
  // М'який «удар» калатала: короткий шум крізь смуговий фільтр
  const len = Math.floor(ctx.sampleRate * 0.05), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  const n = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), ng = ctx.createGain();
  n.buffer = buf; bp.type = 'bandpass'; bp.frequency.value = v.click; bp.Q.value = 1.2; ng.gain.value = gain * 0.12 * (v.clickGain || 1);
  n.connect(bp).connect(ng).connect(out); n.start(when);
}
// Дзвін з кількома ударами; повертає тривалість звучання (секунди)
function ring(ctx, out, sound, strikes, when, gain) {
  const v = VOICES[sound] || VOICES.bowl;
  for (let i = 0; i < strikes; i++) strikeOnce(ctx, out, sound, when + i * v.gap, gain);
  return (strikes - 1) * v.gap + v.parts[0][2];
}
function makeOut(ctx) {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10; comp.ratio.value = 3;
  const master = ctx.createGain(); master.gain.value = 0.9;
  master.connect(comp).connect(ctx.destination);
  return master;
}
// iPhone: звук Web Audio має грати й при вимкненому перемикачі «Без звуку», як музика
function playbackSession() { try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) { /* ignore */ } }

// Прослухати звук у редакторі
let previewCtx = null;
export function previewSound(sound, strikes = 1) {
  playbackSession();
  try {
    if (previewCtx) previewCtx.close();
    previewCtx = new (window.AudioContext || window.webkitAudioContext)();
    ring(previewCtx, makeOut(previewCtx), sound, Math.min(strikes, 3), previewCtx.currentTime + 0.05, sound === 'soft' ? 0.35 : 0.85);
  } catch (_) { /* ignore */ }
}

/* ================= Пресети ================= */
const m = (x) => x * 60;
const b = (at, strikes = 1, sound = 'bowl') => ({ at: m(at), sound, strikes });
// Перенесено з Insight Timer (Zhada → «Чаша», Shürong → «Глибока чаша», Gong → «Гонг»; вібрацію на старті iPhone у вебі не вміє → тихий дзвін)
const DEFAULTS = [
  ['Дзамбала', 15, 0, 'deep', []],
  ['Пустой сосуд', 30, 60, 'bowl', [b(10), b(20)]],
  ['нити', 22, 60, 'bowl', [b(5), b(10), b(15)]],
  ['Тон', 20, 60, 'bowl', [b(15)]],
  ['медитация дзен', 12, 0, 'deep', [b(5, 1, 'gong'), b(6, 1, 'gong'), b(11, 1, 'gong')]],
  ['Любовь выявление', 40, 0, 'bowl', [b(5), b(30)]],
  ['Любовь уничтожение', 41, 0, 'bowl', [5, 20, 23, 25, 27, 29, 31, 33, 35, 37].map((x) => b(x))],
  ['Злость выявление', 30, 0, 'bowl', [b(5), b(15)]],
  ['Злость уничтожение', 55, 0, 'bowl', [5, 20, 25, 40, 50].map((x) => b(x))],
  ['грусть выявление', 38, 0, 'bowl', [b(15), b(25), b(35)]],
  ['грусть уничтожение', 70, 60, 'bowl', [b(15), b(30, 2), b(40, 3)]],
  ['Страх выявление', 30, 0, 'deep', [b(5), b(20)]],
  ['Страх уничтожение', 65, 0, 'deep', [5, 10, 15, 20, 25, 30, 35].map((x) => b(x))],
].map(([name, min, warmup, end, bells], i) => ({
  id: 'p' + (i + 1), name, dur: m(min), warmup, start: 'soft', bells, end: { sound: end, strikes: 1 }, music: null,
}));

const KEY = 'timerPresets';
let presets = null;
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (Array.isArray(s)) return s; } catch (_) { /* ignore */ }
  return DEFAULTS.map((p) => JSON.parse(JSON.stringify(p)));
}
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(presets)); } catch (_) { /* ignore */ } };
presets = load();

const listeners = new Set();
let snap = { presets, run: null, editing: null };
let editing = null;   // пресет, відкритий у редакторі (копія)
function publish() { snap = { presets, run: run && { ...run }, editing }; listeners.forEach((f) => f()); }
export function openEditor(p) { editing = JSON.parse(JSON.stringify(p || newPreset())); editing.isNew = !p; publish(); }
export function closeEditor() { editing = null; publish(); }
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const useTimer = () => useSyncExternalStore(subscribe, () => snap);

export const newPreset = () => ({ id: 'p' + Date.now().toString(36), name: '', dur: m(20), warmup: 0, start: 'soft', bells: [], end: { sound: 'bowl', strikes: 1 }, music: null });
export function savePreset(p) {
  const { isNew, ...rest } = p;
  const clean = { ...rest, name: p.name.trim() || 'Без назви',
    bells: p.bells.filter((x) => x.at > 0 && x.at < p.dur).sort((a, z) => a.at - z.at) };
  const i = presets.findIndex((x) => x.id === p.id);
  presets = i < 0 ? [...presets, clean] : presets.map((x) => (x.id === p.id ? clean : x));
  persist(); publish();
}
export function deletePreset(id) { presets = presets.filter((x) => x.id !== id); persist(); publish(); }
export function movePreset(id, dir) {
  const i = presets.findIndex((x) => x.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= presets.length) return;
  const a = [...presets]; [a[i], a[j]] = [a[j], a[i]]; presets = a; persist(); publish();
}
export const findTrack = (id) => {
  if (!id || !state.library) return null;
  for (let fi = 0; fi < state.library.folders.length; fi++) {
    const f = state.library.folders[fi], t = f.tracks.find((x) => x.id === id);
    if (t) return { t, folder: f.name, fi };
  }
  return null;
};
export const trackExists = (id) => allTracks().some((t) => t.id === id);

/* ================= Практика ================= */
// run: { preset, phase: 'ready'|'warmup'|'practice'|'done', paused, left, total, nextBell, dark }
let run = null, ctx = null, t0 = 0, tick = null, wake = null, music = null, musicStarted = false;

async function keepAwake() {
  try { if ('wakeLock' in navigator && !wake && document.visibilityState === 'visible') { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (_) { wake = null; }
}
document.addEventListener('visibilitychange', () => { if (run && run.phase !== 'done' && document.visibilityState === 'visible') keepAwake(); });

// Дотик до пресета лише відкриває екран практики; відлік починається кнопкою «Почати»
export function openPreset(p) {
  stopRun(true);
  run = { preset: p, phase: 'ready', paused: false, left: p.dur, total: p.dur, elapsed: 0, warm: p.warmup || 0, dark: false, nextBell: null };
  document.body.style.overflow = 'hidden';
  publish();
}
export function beginRun() { if (run && run.phase === 'ready') startPreset(run.preset); }

async function startPreset(p) {
  if (tick) { clearInterval(tick); tick = null; }
  if (ctx) { ctx.close().catch(() => {}); ctx = null; }
  playbackSession();
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  const out = makeOut(ctx);
  t0 = ctx.currentTime + 0.15;
  const W = p.warmup || 0, T = p.dur;
  if (p.start === 'soft') ring(ctx, out, 'bowl', 1, t0 + W, 0.35);
  for (const x of p.bells) ring(ctx, out, x.sound, x.strikes, t0 + W + x.at, 0.8);
  ring(ctx, out, p.end.sound, p.end.strikes, t0 + W + T, 1);
  run = { preset: p, phase: W ? 'warmup' : 'practice', paused: false, left: W || T, total: T, elapsed: 0, warm: W, dark: false };
  musicStarted = false;
  if (!P.audio.paused) P.audio.pause();   // медитація, що грала, не має накладатися на практику
  music = findTrack(p.music);
  if (music) {
    // Музику готуємо одразу (поки є дотик пальця — iPhone дозволяє звук лише так), а вмикаємо після підготовки
    try {
      await P.playTrack(music.t, music.folder, music.fi);
      if (state.current && state.current.track.id === music.t.id) { pauseMusic(); P.audio.currentTime = 0; }
    } catch (_) { music = null; }
  } else if (p.music) toast('Музику з цього пресета не знайдено в списку', 'err', 3500);
  keepAwake();
  document.body.style.overflow = 'hidden';
  ctx.onstatechange = () => { if (run && ctx && ctx.state !== 'running' && !run.paused && run.phase !== 'done') pauseRun(); };
  tick = setInterval(update, 250);
  update();
}

function update() {
  if (!run || !ctx) return;
  const e = Math.max(0, ctx.currentTime - t0), W = run.warm, T = run.total;
  if (e < W) { run.phase = 'warmup'; run.left = W - e; run.elapsed = 0; }
  else if (e < W + T) {
    run.phase = 'practice'; run.elapsed = e - W; run.left = T - run.elapsed;
    if (music && !musicStarted) { musicStarted = true; P.audio.currentTime = 0; P.audio.play().catch(() => {}); }
  } else if (run.phase !== 'done') {
    run.phase = 'done'; run.elapsed = T; run.left = 0; run.dark = false;
    if (music && state.current && state.current.track.id === music.t.id) pauseMusic();   // музику накриває кінцевий дзвін
    if (wake) { wake.release().catch(() => {}); wake = null; }
  }
  if (run.paused && music && musicStarted) pauseMusic();   // на паузі музика мовчить, хай що
  const nb = run.phase === 'practice' ? run.preset.bells.find((x) => x.at > run.elapsed) : null;
  run.nextBell = nb ? nb.at - run.elapsed : null;
  publish();
}

export function pauseRun() {
  if (!run || run.phase === 'done' || run.paused) return;
  run.paused = true;
  if (ctx && ctx.state === 'running') ctx.suspend();
  if (music) pauseMusic();
  publish();
}
export function resumeRun() {
  if (!run || !run.paused) return;
  run.paused = false;
  if (ctx) ctx.resume();
  if (musicStarted && run.phase === 'practice') P.audio.play().catch(() => {});
  keepAwake();
  publish();
}
// Музика й таймер завжди разом: пауза/відтворення з Dynamic Island чи екрана блокування керує й таймером
let selfPause = false;
const pauseMusic = () => { if (!P.audio.paused) { selfPause = true; P.audio.pause(); selfPause = false; } };
P.audio.addEventListener('play', () => {
  if (!run || !music || !state.current || state.current.track.id !== music.t.id) return;
  if (run.phase === 'warmup' || run.phase === 'done' || !musicStarted) pauseMusic();
  else if (run.paused) resumeRun();
});
P.audio.addEventListener('pause', () => {
  if (selfPause || !run || !music || !musicStarted || run.phase !== 'practice' || run.paused) return;
  pauseRun();
});
export function setDark(on) { if (run) { run.dark = on; publish(); } }
// Завершити: дзвони, що ще не пролунали, скасовуються; кінцевий, якщо вже звучить, — дозвучить
export function stopRun(silent) {
  if (tick) { clearInterval(tick); tick = null; }
  if (ctx) {
    const c = ctx; ctx = null;
    if (run && run.phase === 'done' && !silent) setTimeout(() => c.close().catch(() => {}), 15000);
    else c.close().catch(() => {});
  }
  const m = music; music = null; musicStarted = false;
  if (m && state.current && state.current.track.id === m.t.id) P.stopPlayback();
  if (wake) { wake.release().catch(() => {}); wake = null; }
  document.body.style.overflow = '';
  run = null;
  publish();
}

export const fmtClock = (sec) => {
  sec = Math.ceil(Math.max(0, sec));
  const h = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
  return (h ? h + ':' + String(mm).padStart(2, '0') : String(mm)) + ':' + String(ss).padStart(2, '0');
};
export const fmtMin = (sec) => {
  const h = Math.floor(sec / 3600), mm = Math.round((sec % 3600) / 60);
  return h ? `${h} год${mm ? ' ' + mm + ' хв' : ''}` : `${mm} хв`;
};
