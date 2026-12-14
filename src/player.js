// Відтворення: один <audio> на весь застосунок, екран блокування (Media Session), повтор, оформлення.
import { state, emit, toast, blobGet, isDownloaded, preflight, ensureDownloaded, saveDuration, displayName, VERSION } from './core.js';

export const audio = document.createElement('audio');
audio.preload = 'auto';
audio.setAttribute('playsinline', '');
document.body.appendChild(audio);

/* ---------- Час відтворення: окремо від решти стану, щоб щосекунди не перемальовувати весь застосунок ---------- */
const timeListeners = new Set();
let preview = null; // поки тягнеш смужку перемотки — показуємо цей час
export const subscribeTime = (fn) => {
  timeListeners.add(fn);
  return () => timeListeners.delete(fn);
};
// Значення запам'ятовуються лише в момент події. На iPhone audio.currentTime при кожному читанні вже трохи інший,
// а React вимагає, щоб між двома читаннями значення не змінювалось, — інакше перемальовує без кінця й падає.
let curTime = 0, curDur = 0;
const notifyTime = () => {
  curTime = audio.currentTime || 0;
  curDur = isFinite(audio.duration) ? audio.duration : 0;
  timeListeners.forEach((f) => f());
};
for (const ev of ['timeupdate', 'loadedmetadata', 'seeked', 'emptied', 'durationchange']) audio.addEventListener(ev, notifyTime);
export const getTime = () => (preview != null ? preview : curTime);
export const getDuration = () => curDur;
export function setPreview(t) { preview = t; timeListeners.forEach((f) => f()); }

/* ---------- Розблокування звуку (айфон дозволяє звук лише після дотику) ---------- */
function silentWav() {
  const n = 800, b = new Uint8Array(44 + n * 2), v = new DataView(b.buffer);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}
let audioUnlocked = false;
function unlockAudio() {
  if (audioUnlocked || (audio.src && !audio.paused)) return;
  audioUnlocked = true;
  if (audio.src) return;
  audio.src = silentWav();
  audio.play().then(() => audio.pause()).catch(() => {});
}

/* ---------- Керування ---------- */
let objectUrl = null, pendingPlay = null;
export async function playTrack(t, folderName, fi) {
  if (state.current && state.current.track.id === t.id) { togglePlay(); return; }
  if (!isDownloaded(t)) {
    if (!preflight()) return;
    unlockAudio();
    pendingPlay = t.id;
    toast(`Завантажую «${displayName(t.name)}»…`, '', 2000);
    try { await ensureDownloaded(t); }
    catch (e) { if (e.name !== 'AbortError') toast(`«${t.name}»: ${e.message || e}`, 'err', 4000); return; }
    if (pendingPlay !== t.id) return;
  }
  pendingPlay = t.id;
  const blob = await blobGet('audio', t.id);
  if (!blob) { toast('Трек не знайдено на телефоні. Завантаж його ще раз.', 'err'); return; }
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(blob);
  state.current = { track: t, folderName, fi };
  state.finished = false;
  audio.src = objectUrl;
  setupMediaSession();
  emit();
  try { await audio.play(); } catch (e) { syncPaused(); }
}

export function togglePlay() {
  if (!audio.src || !state.current) return;
  if (audio.paused) audio.play().catch(() => {}); else audio.pause();
}
export function skip(sec) {
  if (!audio.src) return;
  audio.currentTime = Math.max(0, Math.min(audio.duration || 0, audio.currentTime + sec));
}
export function seekTo(t) { audio.currentTime = t; updatePositionState(); }

export function stopPlayback() {
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  state.current = null;
  state.playerOpen = false;
  if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = null; }
  emit();
}

export function openPlayer() { if (state.current) { state.playerOpen = true; emit(); } }
export function closePlayer() { state.playerOpen = false; emit(); }

/* Повтор треку: увімкнений за замовчуванням — зазвичай за раз слухають одну медитацію */
export function setRepeat(on) {
  audio.loop = on;
  state.repeat = on;
  try { localStorage.setItem('repeat', on ? '1' : ''); } catch (_) { /* ignore */ }
  emit();
}
try { const r = localStorage.getItem('repeat'); setRepeat(r === null ? true : r === '1'); } catch (_) { setRepeat(true); }

/* ---------- Події відтворення ---------- */
function syncPaused() {
  state.paused = audio.paused;
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
  emit();
}
audio.addEventListener('play', () => { state.finished = false; syncPaused(); });
audio.addEventListener('pause', syncPaused);
audio.addEventListener('ended', () => { state.finished = true; syncPaused(); }); // медитація завершилась (без повтору)
audio.addEventListener('loadedmetadata', () => {
  updatePositionState();
  if (state.current && isFinite(audio.duration)) saveDuration(state.current.track.id, audio.duration);
});
audio.addEventListener('seeked', updatePositionState);
audio.addEventListener('error', () => { if (state.current) toast('Не вдалося відтворити файл', 'err'); });

/* ---------- Екран блокування ---------- */
function updatePositionState() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  const d = audio.duration;
  if (!isFinite(d) || d <= 0) return;
  try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(audio.currentTime, d), playbackRate: audio.playbackRate || 1 }); } catch (_) { /* ignore */ }
}
export function setupMediaSession() {
  if (!('mediaSession' in navigator) || !state.current) return;
  const { track: t, folderName } = state.current;
  // Обкладинка для екрана блокування й Dynamic Island: золотий «Плей» на тлі теми. iOS фарбує хвилю звуку в Dynamic Island у колір обкладинки, тож вона теж золота
  // ?v= — номер версії в адресі: iOS запам'ятовує обкладинку за адресою, і без цього показує стару картинку
  const art = new URL(`${import.meta.env.BASE_URL}icons/${THEMES[state.theme].art}?v=${VERSION}`, location.origin).href;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: displayName(t.name), artist: folderName, album: 'Медитація',
    artwork: [{ src: art, sizes: '512x512', type: 'image/png' }],
  });
  const set = (a, h) => { try { navigator.mediaSession.setActionHandler(a, h); } catch (_) { /* ignore */ } };
  set('play', () => audio.play());
  set('pause', () => audio.pause());
  set('seekbackward', (d) => skip(-(d.seekOffset || 15)));
  set('seekforward', (d) => skip(d.seekOffset || 15));
  set('seekto', (d) => seekTo(d.seekTime));
  set('previoustrack', null);
  set('nexttrack', null);
}

/* ================= Оформлення ================= */
export const THEMES = {
  school: { name: 'Школа', meta: '#120a0b', art: 'art-school.png', sw: 'radial-gradient(circle at 50% 45%,#d8b26a 0 24%,#4a1420 25% 40%,#190d10)' },
  graphite: { name: 'Онікс', meta: '#151515', art: 'art-onyx.png', sw: 'radial-gradient(circle at 50% 45%,#d8b26a 0 24%,#2b2b2b 25% 40%,#151515)' },
};
// За замовчуванням — «Школа». Мітка themeV переводить на неї один раз
// тих, у кого вже була збережена інша тема; далі вибір користувача зберігається.
const THEME_VERSION = '3';
function savedTheme() {
  try {
    if (localStorage.getItem('themeV') !== THEME_VERSION) {
      localStorage.setItem('themeV', THEME_VERSION);
      localStorage.setItem('theme', 'school');
    }
    const t = localStorage.getItem('theme');
    return THEMES[t] ? t : 'school';
  } catch (_) { return 'school'; }
}
export function applyTheme(name) {
  state.theme = name;
  document.documentElement.dataset.theme = name;
  try { localStorage.setItem('theme', name); } catch (_) { /* ignore */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = THEMES[name].meta;
  setupMediaSession();
  emit();
}
applyTheme(savedTheme());

/* Затемнення панелей: 0 — прозоре скло, 100 — майже суцільні темні */
export const SHADE_DEFAULT = 47;
export function applyShade(v, save) {
  v = Math.max(0, Math.min(100, Math.round(v)));
  state.shade = v;
  document.documentElement.style.setProperty('--shade', (v / 100 * 0.8).toFixed(3));
  if (save) { try { localStorage.setItem('shade', String(v)); } catch (_) { /* ignore */ } }
  emit();
}
// Мітка shadeV один раз (після оновлення до 3.2) ставить усім нове затемнення 47% замість старого;
// далі вибір користувача зберігається як завжди. Той самий ключ перевіряє скрипт в index.html.
const SHADE_VERSION = '2';
try {
  if (localStorage.getItem('shadeV') !== SHADE_VERSION) {
    localStorage.setItem('shadeV', SHADE_VERSION);
    localStorage.setItem('shade', String(SHADE_DEFAULT));
  }
  const s = localStorage.getItem('shade');
  applyShade(s === null ? SHADE_DEFAULT : +s, false);
} catch (_) { applyShade(SHADE_DEFAULT, false); }

/* Розмір тексту: свій вибір не залежить від налаштувань iPhone; «Авто» — як у системі */
export const SIZES = [['1', 'Стандартний', 15], ['1.12', 'Більший', 18], ['1.25', 'Великий', 21], ['1.4', 'Найбільший', 24], ['system', 'Як у iPhone', 14]];
export function applyTextSize(pick, save) {
  if (!SIZES.some(([k]) => k === pick)) pick = '1';
  const ts = pick === 'system' ? (window.SYSTEM_TS || 1) : parseFloat(pick);
  state.textSize = pick;
  document.documentElement.style.setProperty('--ts', ts.toFixed(3));
  if (save) { try { localStorage.setItem('textSize', pick); } catch (_) { /* ignore */ } }
  emit();
  window.dispatchEvent(new Event('textsize'));
}
try { applyTextSize(localStorage.getItem('textSize') || '1', false); } catch (_) { applyTextSize('1', false); }
