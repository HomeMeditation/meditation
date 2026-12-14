// Дані й логіка плеєра без інтерфейсу: Google Drive, завантаження, сховище, синхронізація.
// Сховище (IndexedDB «meditation-player») і всі ключі ті самі, що й у версії 2.x,
// тож завантажені треки й налаштування переходять у нову версію без змін.
import { API_KEY, PROXY_URL } from './config.js';

export const VERSION = '3.0.1';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const AUDIO_EXT = /\.(mp3|m4a|aac|wav|mp4|m4b|ogg|oga|opus|flac|aiff?)$/i;
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|heic|heif)$/i;
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const IMG_SIZE = 'w1290'; // ширина екрана iPhone Pro Max

export const apiKey = () => (/ВСТАВ/.test(API_KEY || '') ? '' : (API_KEY || '').trim());
export const proxyUrl = () => (PROXY_URL || '').replace(/\/+$/, '');

/* ================= Сховище змін для React ================= */
// Компоненти перемальовуються після emit(). Часті зміни (відсотки завантаження) збираються в одну.
const listeners = new Set();
let version = 0, pending = false;
export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const getVersion = () => version;
export function emit() {
  if (pending) return;
  pending = true;
  setTimeout(() => { pending = false; version++; listeners.forEach((f) => f()); }, 30);
}

// Сповіщення й підтвердження малює інтерфейс (ui.jsx підставляє свої функції)
export let toast = () => {};
export const setToast = (fn) => { toast = fn; };

/* ================= IndexedDB ================= */
let dbPromise;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('meditation-player', 2);
      req.onupgradeneeded = () => {
        const d = req.result;
        for (const s of ['audio', 'kv', 'images']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}
async function idb(store, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, mode);
    const r = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(r ? r.result : undefined);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
export const kvGet = (k) => idb('kv', 'readonly', (s) => s.get(k));
export const kvSet = (k, v) => idb('kv', 'readwrite', (s) => s.put(v, k));
export const blobGet = (store, id) => idb(store, 'readonly', (s) => s.get(id));
const blobPut = (store, id, b) => idb(store, 'readwrite', (s) => s.put(b, id));
const blobDel = (store, id) => idb(store, 'readwrite', (s) => s.delete(id));
const blobClear = (store) => idb(store, 'readwrite', (s) => s.clear());

/* ================= Стан ================= */
export const state = {
  ready: false,
  folderId: null,
  library: null,     // { folders: [{name, tracks}], imageGroups: [{name, images}], syncedAt }
  files: {},         // id аудіо -> modifiedTime завантаженої версії
  imgFiles: {},      // id зображення -> modifiedTime
  durations: {},     // id аудіо -> секунди
  tab: 0,            // вибрана папка
  view: 'audio',
  current: null,     // { track, folderName, fi }
  paused: true,
  finished: false,
  repeat: true,
  playerOpen: false,
  syncing: false,
  bulk: null,        // { paused, running, done, total }
  hintClosed: false,
  lastSync: 0,
};

/* ================= Утиліти ================= */
export function parseFolderId(text) {
  const s = (text || '').trim();
  const m = s.match(/\/folders\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1];
  return /^[\w-]{10,}$/.test(s) ? s : null;
}
const byName = (a, b) => a.name.localeCompare(b.name, 'uk', { numeric: true, sensitivity: 'base' });
const cleanName = (n) => n.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
const num = (n, d = 1) => n.toLocaleString('uk-UA', { maximumFractionDigits: d });
export function fmtBytes(b) {
  if (b >= 1073741824) return num(b / 1073741824) + ' ГБ';
  return num(b / 1048576, b >= 104857600 ? 0 : 1) + ' МБ';
}
export function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}
export function fmtDur(sec) {
  const m = Math.round(sec / 60);
  if (m < 60) return `${Math.max(1, m)} хв`;
  return `${Math.floor(m / 60)} год ${m % 60 ? (m % 60) + ' хв' : ''}`.trim();
}
export function plural(n, one, few, many) {
  const a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return one;
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
  return many;
}
export const tracksWord = (n) => plural(n, 'трек', 'треки', 'треків');
export const imagesWord = (n) => plural(n, 'зображення', 'зображення', 'зображень');
function blobType(file) {
  const t = file.mimeType || '';
  if (/x-m4a|m4a|aac|mp4/.test(t) || /\.(m4a|m4b|mp4|aac)$/i.test(file.name)) return 'audio/mp4';
  if (/\.mp3$/i.test(file.name)) return 'audio/mpeg';
  return t.startsWith('audio/') ? t : 'audio/mpeg';
}
const isAudio = (f) => (f.mimeType || '').startsWith('audio/') || AUDIO_EXT.test(f.name);
const isImage = (f) => (f.mimeType || '').startsWith('image/') || IMAGE_EXT.test(f.name);
export const displayName = (name) => name.replace(/^\s*\d{1,3}[\s.)_-]+(?=\S)/, '');
export function trackNum(name) { const m = name.match(/^\s*(\d{1,3})\b/); return m ? m[1] : (name.trim()[0] || '').toUpperCase(); }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ================= Google Drive ================= */
async function driveError(res) {
  let msg = '';
  try { msg = (await res.json()).error.message || ''; } catch (_) { /* ignore */ }
  if (res.status === 404) return new Error('Папку не знайдено. Перевір посилання і доступ «Усі, хто має посилання».');
  if (res.status === 400 && /API key/i.test(msg)) return new Error('Неправильний API-ключ у config.js.');
  if (res.status === 403 && /referer|referrer/i.test(msg)) return new Error('API-ключ не дозволяє цей сайт.');
  if (res.status === 403) return new Error('Немає доступу до Google Drive (403).');
  return new Error(`Помилка Google Drive (${res.status}).`);
}

async function listChildren(folderId) {
  const out = [];
  let pageToken = '';
  do {
    const p = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType, size, modifiedTime, imageMediaMetadata(width, height))',
      pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', key: apiKey(),
    });
    if (pageToken) p.set('pageToken', pageToken);
    let res;
    try { res = await fetch(`${DRIVE}?${p}`); } catch (e) { throw new Error('Немає зʼєднання з Google Drive.'); }
    if (!res.ok) throw await driveError(res);
    const j = await res.json();
    out.push(...(j.files || []));
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return out;
}

const toTrack = (it, prefix = '') => ({
  id: it.id, name: prefix + cleanName(it.name), fileName: it.name,
  size: Number(it.size) || 0, modifiedTime: it.modifiedTime, mimeType: it.mimeType,
});
const toImage = (it) => ({
  id: it.id, name: cleanName(it.name), size: Number(it.size) || 0, modifiedTime: it.modifiedTime,
  w: (it.imageMediaMetadata || {}).width || 0, h: (it.imageMediaMetadata || {}).height || 0,
});

async function collectMedia(folderId, prefix = '') {
  const items = (await listChildren(folderId)).sort(byName);
  const audio = [], images = [];
  for (const it of items) {
    if (it.mimeType === FOLDER_MIME) {
      const sub = await collectMedia(it.id, prefix + it.name + ' / ');
      audio.push(...sub.audio); images.push(...sub.images);
    } else if (isAudio(it)) audio.push(toTrack(it, prefix));
    else if (isImage(it)) images.push(toImage(it));
  }
  return { audio, images };
}

async function buildLibrary(rootId) {
  const items = (await listChildren(rootId)).sort(byName);
  const folders = [], imageGroups = [], looseA = [], looseI = [];
  for (const it of items) {
    if (it.mimeType === FOLDER_MIME) {
      const { audio, images } = await collectMedia(it.id);
      if (audio.length) folders.push({ name: it.name, tracks: audio });
      if (images.length) imageGroups.push({ name: it.name, images });
    } else if (isAudio(it)) looseA.push(toTrack(it));
    else if (isImage(it)) looseI.push(toImage(it));
  }
  if (looseA.length) folders.push({ name: folders.length ? 'Інше' : 'Усі треки', tracks: looseA });
  if (looseI.length) imageGroups.push({ name: 'Інше', images: looseI });
  return { folders, imageGroups, syncedAt: Date.now() };
}

export const allTracks = () => (state.library ? state.library.folders.flatMap((f) => f.tracks) : []);
export const allImages = () => (state.library ? (state.library.imageGroups || []).flatMap((g) => g.images) : []);
export const isDownloaded = (t) => !!state.files[t.id];
export const isFresh = (t) => state.files[t.id] === t.modifiedTime;

/* ================= Завантаження аудіо ================= */
// offset > 0 — докачування з місця обриву (запит Range)
async function openTrackStream(track, signal, offset = 0) {
  const id = encodeURIComponent(track.id);
  const headers = offset > 0 ? { Range: `bytes=${offset}-` } : {};
  const proxy = proxyUrl();
  if (proxy) {
    try {
      const res = await fetch(`${proxy}/?id=${id}`, { signal, headers });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && !/text\/html|application\/json/i.test(ct)) return res;
    } catch (e) {
      if (e.name === 'AbortError') throw e;
    }
  }
  let res;
  try {
    res = await fetch(`${DRIVE}/${id}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(apiKey())}`, { signal, headers });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    const err = new Error('Google тимчасово не віддає файл. Спробуй пізніше.');
    err.retryable = true;
    throw err;
  }
  if (!res.ok) throw await driveError(res);
  return res;
}

async function readBody(res, onChunk) {
  if (!res.body || !res.body.getReader) { onChunk(new Uint8Array(await res.arrayBuffer())); return; }
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    onChunk(value);
  }
}

/* Екран не гасне, поки йдуть завантаження (iOS знімає блокування, коли застосунок згорнуто,
   тому відновлюємо його щоразу, як застосунок знову на екрані). */
let wakeLock = null;
async function syncWakeLock() {
  const need = downloads.size > 0 || (state.bulk && !state.bulk.paused);
  if (need && !wakeLock && document.visibilityState === 'visible' && navigator.wakeLock) {
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (_) { /* ignore */ }
  } else if (!need && wakeLock) {
    wakeLock.release().catch(() => {}); wakeLock = null;
  }
}
document.addEventListener('visibilitychange', syncWakeLock);

// Чекаємо, поки застосунок знову відкритий і є інтернет
function waitUntilActive() {
  return new Promise((resolve) => {
    const ok = () => document.visibilityState === 'visible' && navigator.onLine;
    if (ok()) { resolve(); return; }
    const check = () => { if (ok()) { cleanup(); resolve(); } };
    const cleanup = () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
      clearInterval(timer);
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    const timer = setInterval(check, 2000);
  });
}

function probeDuration(blob) {
  return new Promise((resolve) => {
    const a = new Audio();
    const url = URL.createObjectURL(blob);
    const end = (v) => { URL.revokeObjectURL(url); a.removeAttribute('src'); resolve(v); };
    a.preload = 'metadata';
    a.onloadedmetadata = () => end(isFinite(a.duration) ? a.duration : null);
    a.onerror = () => end(null);
    setTimeout(() => end(null), 10000);
    a.src = url;
  });
}
export async function saveDuration(id, sec) {
  if (!sec || state.durations[id] === sec) return;
  state.durations[id] = sec;
  emit();
  await kvSet('durations', state.durations);
}

export const downloads = new Map(); // id -> { ctrl, keep, loaded, pct, promise }
const partials = new Map();          // id -> { chunks, loaded } — недокачані частини (для паузи й обривів)
const aborted = () => { const a = new Error('aborted'); a.name = 'AbortError'; return a; };

export function ensureDownloaded(t) {
  if (isFresh(t)) return Promise.resolve();
  let entry = downloads.get(t.id);
  if (entry) return entry.promise;
  const part = partials.get(t.id) || { chunks: [], loaded: 0 };
  partials.set(t.id, part);
  entry = { ctrl: new AbortController(), keep: false, loaded: part.loaded };
  entry.pct = t.size ? Math.min(99, Math.floor((part.loaded / t.size) * 100)) : 0;
  downloads.set(t.id, entry);
  syncWakeLock();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (_) { /* ignore */ }
  const outer = entry.ctrl.signal;
  entry.promise = (async () => {
    let ok = false;
    try {
      // Обрив зв'язку чи блокування екрана не скасовує завантаження:
      // чекаємо, поки застосунок знову відкритий, і докачуємо з того самого місця.
      let fails = 0;
      for (;;) {
        const inner = new AbortController();
        const relay = () => inner.abort();
        outer.addEventListener('abort', relay);
        let last = Date.now();
        const watchdog = setInterval(() => {   // зависле з'єднання після розблокування
          if (document.visibilityState === 'visible' && Date.now() - last > 15000) inner.abort();
        }, 2000);
        try {
          const res = await openTrackStream(t, inner.signal, part.loaded);
          if (part.loaded > 0 && res.status !== 206) { // сервер віддав файл з початку
            part.chunks = []; part.loaded = 0; entry.loaded = 0;
          }
          await readBody(res, (value) => {
            last = Date.now(); fails = 0;
            part.chunks.push(value); part.loaded += value.byteLength; entry.loaded = part.loaded;
            const pct = t.size ? Math.min(99, Math.floor((part.loaded / t.size) * 100)) : 0;
            if (pct !== entry.pct) { entry.pct = pct; emit(); }
          });
          break;
        } catch (e) {
          if (outer.aborted) throw aborted();
          const retryable = e.name === 'AbortError' || e.name === 'TypeError' || e.retryable;
          if (!retryable || ++fails > 8) throw e;
          await waitUntilActive();
          await sleep(Math.min(800 * fails, 5000));
          if (outer.aborted) throw aborted();
        } finally {
          clearInterval(watchdog);
          outer.removeEventListener('abort', relay);
        }
      }
      const blob = new Blob(part.chunks, { type: blobType({ mimeType: t.mimeType, name: t.fileName || t.name }) });
      if (t.size && blob.size !== t.size) { partials.delete(t.id); throw new Error('Файл завантажився не повністю. Спробуй ще раз.'); }
      try { await blobPut('audio', t.id, blob); } catch (e) {
        if (e && e.name === 'QuotaExceededError') throw new Error('На телефоні не вистачає місця.');
        throw e;
      }
      state.files[t.id] = t.modifiedTime;
      await kvSet('files', state.files);
      ok = true;
      probeDuration(blob).then((d) => saveDuration(t.id, d));
    } finally {
      if (ok || (outer.aborted && !entry.keep)) partials.delete(t.id);
      downloads.delete(t.id);
      syncWakeLock();
      emit();
    }
  })();
  emit();
  return entry.promise;
}
// Скасувати (недокачане відкидається) / призупинити (недокачане зберігається)
export function cancelDownload(id) { const e = downloads.get(id); if (e) { e.keep = false; e.ctrl.abort(); } }
function pauseDownload(id) { const e = downloads.get(id); if (e) { e.keep = true; e.ctrl.abort(); } }

export function preflight() {
  if (!apiKey()) { toast('Не вставлено API-ключ у config.js', 'err'); return false; }
  if (!state.folderId) { setView('settings'); return false; }
  if (!navigator.onLine) { toast('Немає інтернету', 'err'); return false; }
  return true;
}

export async function downloadOne(t) {
  if (!preflight()) return;
  try { await ensureDownloaded(t); }
  catch (e) { if (e.name !== 'AbortError') toast(`«${t.name}»: ${e.message || e}`, 'err', 4000); }
}

/* ================= Зображення ================= */
const imgUrls = new Map(); // id -> objectURL
const imgLoads = new Map();
const isImgFresh = (im) => state.imgFiles[im.id] === im.modifiedTime;
export const cachedImageUrl = (im) => (im && isImgFresh(im) ? imgUrls.get(im.id) : null) || null;

export async function imageUrl(im) {
  if (imgUrls.has(im.id) && isImgFresh(im)) return imgUrls.get(im.id);
  if (imgLoads.has(im.id)) return imgLoads.get(im.id);
  const p = (async () => {
    let blob = isImgFresh(im) ? await blobGet('images', im.id) : null;
    if (!blob) {
      if (!navigator.onLine || !proxyUrl()) {
        blob = await blobGet('images', im.id); // стара версія краще, ніж нічого
        if (!blob) return null;
      } else {
        const res = await fetch(`${proxyUrl()}/?id=${encodeURIComponent(im.id)}&thumb=${IMG_SIZE}`);
        if (!res.ok) throw new Error('Не вдалося завантажити зображення');
        blob = await res.blob();
        await blobPut('images', im.id, blob);
        state.imgFiles[im.id] = im.modifiedTime;
        await kvSet('imgFiles', state.imgFiles);
      }
    }
    if (imgUrls.has(im.id)) URL.revokeObjectURL(imgUrls.get(im.id));
    const url = URL.createObjectURL(blob);
    imgUrls.set(im.id, url);
    return url;
  })().finally(() => imgLoads.delete(im.id));
  imgLoads.set(im.id, p);
  return p;
}

// У плеєрі завжди одне зображення: орнамент без дракона (файл «1» на диску)
const PLAYER_IMAGE = '1';
export function playerImage() {
  const imgs = allImages();
  if (!imgs.length) return null;
  return imgs.find((im) => im.name === PLAYER_IMAGE) || imgs[0];
}

/* ================= Синхронізація ================= */
/* careful: автоматичне оновлення не видаляє завантажене, якщо список із Диска
   раптом помітно коротший (збій зв'язку чи неповна відповідь) — краще зайве лишити, ніж стерти */
async function refreshLibrary({ careful = false } = {}) {
  const lib = await buildLibrary(state.folderId);
  if (!lib.folders.length && !lib.imageGroups.length) throw new Error('У папці не знайдено аудіо чи зображень.');
  const before = state.library ? state.library.folders.reduce((n, f) => n + f.tracks.length, 0) : 0;
  const after = lib.folders.reduce((n, f) => n + f.tracks.length, 0);
  if (careful && before && after < before * 0.8) throw new Error('suspicious-shrink');
  state.library = lib;
  await kvSet('library', lib);
  if (state.tab >= lib.folders.length) state.tab = 0;

  const keepA = new Set(lib.folders.flatMap((f) => f.tracks).map((t) => t.id));
  for (const id of Object.keys(state.files)) {
    if (!keepA.has(id) && !(state.current && state.current.track.id === id)) {
      await blobDel('audio', id); delete state.files[id];
    }
  }
  await kvSet('files', state.files);
  const keepI = new Set(allImages().map((i) => i.id));
  for (const id of Object.keys(state.imgFiles)) {
    if (!keepI.has(id)) { await blobDel('images', id); delete state.imgFiles[id]; }
  }
  await kvSet('imgFiles', state.imgFiles);
  emit();
}

function setSyncing(on) { state.syncing = on; emit(); }
function markSynced() { state.lastSync = Date.now(); kvSet('lastSync', state.lastSync); emit(); }

export async function sync() {
  if (state.syncing || !preflight()) return false;
  setSyncing(true);
  try {
    await refreshLibrary();
    for (const im of allImages()) { try { await imageUrl(im); } catch (_) { /* пропускаємо */ } }
    markSynced();
    const t = allTracks().length, i = allImages().length;
    toast(`Оновлено · ${t} ${tracksWord(t)}${i ? `, ${i} ${imagesWord(i)}` : ''}`, 'ok');
    return true;
  } catch (e) {
    console.error(e);
    toast(e.message || String(e), 'err', 4000);
    return false;
  } finally {
    setSyncing(false);
  }
}

/* Тиха автосинхронізація: при відкритті й поверненні в застосунок, не частіше ніж раз на 10 хв.
   Повідомлення — лише якщо щось змінилось. Помилки мовчки ігноруються (спробуємо наступного разу). */
const AUTO_SYNC_EVERY = 10 * 60 * 1000;
export async function autoSync() {
  if (state.syncing || !state.folderId || !apiKey() || !navigator.onLine) return;
  if (document.visibilityState !== 'visible') return;
  if (state.lastSync && Date.now() - state.lastSync < AUTO_SYNC_EVERY) return;
  const ids = (lib) => new Set(lib ? lib.folders.flatMap((f) => f.tracks).map((t) => t.id + ':' + t.modifiedTime) : []);
  const oldIds = ids(state.library);
  const oldImgs = new Set(allImages().map((i) => i.id));
  setSyncing(true);
  try {
    await refreshLibrary({ careful: true });
    for (const im of allImages()) { try { await imageUrl(im); } catch (_) { /* пропускаємо */ } }
    markSynced();
    const newIds = ids(state.library);
    const added = [...newIds].filter((x) => !oldIds.has(x)).length;
    const removed = [...oldIds].filter((x) => !newIds.has(x)).length;
    const imgChanged = allImages().some((i) => !oldImgs.has(i.id)) || allImages().length !== oldImgs.size;
    if ((added || removed || imgChanged) && oldIds.size) {
      const parts = [];
      if (added) parts.push(`нових ${added}`);
      if (removed) parts.push(`прибрано ${removed}`);
      toast(parts.length ? `Список оновлено · ${parts.join(', ')}` : 'Зображення оновлено', 'ok');
    }
  } catch (e) {
    console.warn('autoSync', e);
  } finally {
    setSyncing(false);
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoSync(); });
window.addEventListener('online', () => autoSync());

export async function downloadAll() {
  const b = state.bulk;
  if (b && b.running) { // призупинити
    b.paused = true;
    for (const id of downloads.keys()) pauseDownload(id);
    emit();
    return;
  }
  if (!preflight()) return;
  const todo = allTracks().filter((t) => !isFresh(t));
  if (!todo.length) { state.bulk = null; emit(); toast('Усі треки вже на телефоні', 'ok'); return; }
  if (b && b.paused) { b.paused = false; b.total = b.done + todo.length; }  // продовжити
  else state.bulk = { paused: false, running: false, done: 0, total: todo.length };
  const bulk = state.bulk;
  bulk.running = true;
  syncWakeLock();
  emit();
  let failed = 0, lastErr = null;
  for (const t of todo) {
    if (bulk.paused) break;
    try { await ensureDownloaded(t); }
    catch (e) {
      if (e.name === 'AbortError') { if (bulk.paused) break; continue; }
      failed++; lastErr = e;
      if (/місця/.test(e.message || '')) break;
    }
    if (bulk.paused) break;
    bulk.done++;
    emit();
  }
  bulk.running = false;
  if (!bulk.paused) state.bulk = null;
  syncWakeLock();
  emit();
  if (bulk.paused) toast('Завантаження на паузі');
  else if (failed) toast(`Не вдалося завантажити ${failed} ${tracksWord(failed)}. ${lastErr ? lastErr.message : ''}`, 'err', 4500);
  else toast('Усі треки на телефоні. Можна вмикати авіарежим', 'ok', 3500);
}

export async function clearDownloads() {
  state.bulk = null;
  partials.clear();
  await blobClear('audio');
  state.files = {};
  await kvSet('files', state.files);
  emit();
}

/* ================= Навігація й налаштування ================= */
export function setView(v) {
  if (state.view === v) return;
  state.view = v;
  kvSet('view', v);
  emit();
}
export function setTab(i) {
  if (state.tab === i) return;
  state.tab = i;
  kvSet('tab', i);
  emit();
}
export function closeHint() { state.hintClosed = true; kvSet('hintClosed', true); emit(); }

export async function saveFolder(text) {
  const id = parseFolderId(text);
  if (!id) { toast('Це не схоже на посилання на папку Google Drive', 'err', 3500); return; }
  const changed = id !== state.folderId;
  state.folderId = id;
  await kvSet('folderId', id);
  if (changed) {
    state.library = null; state.tab = 0;
    await kvSet('library', null);
  }
  setView('audio');
  emit();
  if (changed) sync(); else toast('Збережено', 'ok');
}

/* ================= Старт ================= */
export async function load() {
  try {
    state.folderId = (await kvGet('folderId')) || null;
    state.library = (await kvGet('library')) || null;
    if (state.library && !state.library.imageGroups) state.library.imageGroups = [];
    state.files = (await kvGet('files')) || {};
    state.imgFiles = (await kvGet('imgFiles')) || {};
    state.durations = (await kvGet('durations')) || {};
    state.tab = (await kvGet('tab')) || 0;
    state.hintClosed = !!(await kvGet('hintClosed'));
    state.lastSync = (await kvGet('lastSync')) || 0;
    const v = await kvGet('view');
    if (v && state.folderId) state.view = v;
    if (state.library && state.tab >= state.library.folders.length) state.tab = 0;
  } catch (e) { console.error(e); }
  state.ready = true;
  emit();
  if (!apiKey()) toast('Не вставлено API-ключ у config.js', 'err', 5000);

  // Тривалість уже завантажених треків визначаємо у фоні
  (async () => {
    for (const t of allTracks()) {
      if (!isDownloaded(t) || state.durations[t.id]) continue;
      const b = await blobGet('audio', t.id);
      if (b) await saveDuration(t.id, await probeDuration(b));
    }
  })();
  setTimeout(autoSync, 1200);   // тихе оновлення списку після запуску
}
