'use strict';

const VERSION = '2.9.7';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const AUDIO_EXT = /\.(mp3|m4a|aac|wav|mp4|m4b|ogg|oga|opus|flac|aiff?)$/i;
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|heic|heif)$/i;
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const IMG_SIZE = 'w1290'; // ширина екрана iPhone Pro Max

const cfg = () => window.APP_CONFIG || {};
function apiKey() { const k = cfg().API_KEY || ''; return /ВСТАВ/.test(k) ? '' : k.trim(); }
const proxyUrl = () => (cfg().PROXY_URL || '').replace(/\/+$/, '');
const $ = (id) => document.getElementById(id);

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
const kvGet = (k) => idb('kv', 'readonly', (s) => s.get(k));
const kvSet = (k, v) => idb('kv', 'readwrite', (s) => s.put(v, k));
const blobGet = (store, id) => idb(store, 'readonly', (s) => s.get(id));
const blobPut = (store, id, b) => idb(store, 'readwrite', (s) => s.put(b, id));
const blobDel = (store, id) => idb(store, 'readwrite', (s) => s.delete(id));
const blobClear = (store) => idb(store, 'readwrite', (s) => s.clear());

/* ================= Стан ================= */
const state = {
  folderId: null,
  library: null,     // { folders: [{name, tracks}], imageGroups: [{name, images}], syncedAt }
  files: {},         // id аудіо -> modifiedTime завантаженої версії
  imgFiles: {},      // id зображення -> modifiedTime
  durations: {},     // id аудіо -> секунди
  tab: 0,
  view: 'audio',
  current: null,     // { track, folderName }
  objectUrl: null,
  syncing: false,
  bulk: null,        // { stop, done, total }
};

/* ================= Утиліти ================= */
function parseFolderId(text) {
  const s = (text || '').trim();
  const m = s.match(/\/folders\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1];
  return /^[\w-]{10,}$/.test(s) ? s : null;
}
const byName = (a, b) => a.name.localeCompare(b.name, 'uk', { numeric: true, sensitivity: 'base' });
const cleanName = (n) => n.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
const num = (n, d = 1) => n.toLocaleString('uk-UA', { maximumFractionDigits: d });
function fmtBytes(b) {
  if (b >= 1073741824) return num(b / 1073741824) + ' ГБ';
  return num(b / 1048576, b >= 104857600 ? 0 : 1) + ' МБ';
}
function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}
function fmtDur(sec) {
  const m = Math.round(sec / 60);
  if (m < 60) return `${Math.max(1, m)} хв`;
  return `${Math.floor(m / 60)} год ${m % 60 ? (m % 60) + ' хв' : ''}`.trim();
}
function plural(n, one, few, many) {
  const a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return one;
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
  return many;
}
const tracksWord = (n) => plural(n, 'трек', 'треки', 'треків');
function blobType(file) {
  const t = file.mimeType || '';
  if (/x-m4a|m4a|aac|mp4/.test(t) || /\.(m4a|m4b|mp4|aac)$/i.test(file.name)) return 'audio/mp4';
  if (/\.mp3$/i.test(file.name)) return 'audio/mpeg';
  return t.startsWith('audio/') ? t : 'audio/mpeg';
}
const isAudio = (f) => (f.mimeType || '').startsWith('audio/') || AUDIO_EXT.test(f.name);
const isImage = (f) => (f.mimeType || '').startsWith('image/') || IMAGE_EXT.test(f.name);
function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }
const displayName = (name) => name.replace(/^\s*\d{1,3}[\s.)_-]+(?=\S)/, '');
function trackNum(name) { const m = name.match(/^\s*(\d{1,3})\b/); return m ? m[1] : (name.trim()[0] || '♪').toUpperCase(); }

/* ================= Анімації (бібліотека Motion, vendor/motion.js) =================
   Якщо бібліотека не завантажилась або на телефоні ввімкнено «Зменшити рух»,
   усе працює як раніше — на звичайних CSS-переходах. */
const M = window.Motion || null;
const FX = !!M && !matchMedia('(prefers-reduced-motion: reduce)').matches;
if (FX) document.documentElement.classList.add('fx');
const EASE = [0.22, 1, 0.36, 1];
const SHEET_SPRING = { type: 'spring', stiffness: 230, damping: 30 }; // м'яко, майже без підстрибування

const settle = (a) => Promise.resolve(a && (a.finished || a)).catch(() => {});
function fx(el, keyframes, opts) { return FX && el ? settle(M.animate(el, keyframes, opts)) : Promise.resolve(); }

/* Плавно ховає елемент, потім ставить hidden. Якщо його встигли показати знову — нічого не ховає. */
function fxHide(el, keyframes, opts) {
  if (!FX || el.hidden) { el.hidden = true; return Promise.resolve(); }
  if (el._fxAnim) return el._fxDone; // уже ховається
  const tok = (el._fxTok = (el._fxTok || 0) + 1);
  const anim = (el._fxAnim = M.animate(el, keyframes, opts));
  return (el._fxDone = settle(anim).then(() => {
    if (el._fxTok !== tok) return;
    el._fxAnim = null;
    el.hidden = true;
    el.style.removeProperty('transform'); el.style.removeProperty('opacity');
  }));
}
/* Показує елемент; якщо він саме ховався — зупиняє це */
function fxShow(el) {
  el._fxTok = (el._fxTok || 0) + 1;
  if (el._fxAnim) { el._fxAnim.stop(); el._fxAnim = null; }
  el.style.removeProperty('transform'); el.style.removeProperty('opacity');
  el.hidden = false;
}

/* Рядки списку з'являються по черзі, ніби спливають */
function revealRows(rows, withMove = true) {
  if (!FX) return;
  rows = [...rows].slice(0, 14);
  if (!rows.length) return;
  const kf = withMove ? { opacity: [0, 1], y: [12, 0] } : { opacity: [0, 1] };
  fx(rows, kf, { duration: 0.5, ease: EASE, delay: M.stagger(0.04) })
    .then(() => rows.forEach((r) => { r.style.removeProperty('transform'); r.style.removeProperty('opacity'); }));
}

/* ================= Тост і підтвердження ================= */
let toastTimer;
function toast(text, kind = '', ms = 2600) {
  const el = $('toast');
  el.textContent = text;
  el.className = 'toast show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast ' + kind; }, ms);
}

function confirmSheet({ title, text, ok }) {
  return new Promise((resolve) => {
    $('asTitle').textContent = title;
    $('asText').textContent = text;
    $('asOk').textContent = ok;
    fxShow($('actionSheet'));
    fxShow($('sheetScrim'));
    const done = (v) => {
      fxHide($('actionSheet'), { y: ['0%', '115%'] }, { duration: 0.32, ease: [0.4, 0, 1, 1] });
      fxHide($('sheetScrim'), { opacity: [1, 0] }, { duration: 0.3 });
      $('asOk').onclick = $('asCancel').onclick = $('sheetScrim').onclick = null;
      resolve(v);
    };
    $('asOk').onclick = () => done(true);
    $('asCancel').onclick = () => done(false);
    $('sheetScrim').onclick = () => done(false);
  });
}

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
    try { res = await fetch(`${DRIVE}?${p}`); } catch (e) { throw new Error('Немає з\'єднання з Google Drive.'); }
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

const allTracks = () => (state.library ? state.library.folders.flatMap((f) => f.tracks) : []);
const allImages = () => (state.library ? (state.library.imageGroups || []).flatMap((g) => g.images) : []);
const isDownloaded = (t) => !!state.files[t.id];
const isFresh = (t) => state.files[t.id] === t.modifiedTime;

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
async function saveDuration(id, sec) {
  if (!sec || state.durations[id] === sec) return;
  state.durations[id] = sec;
  await kvSet('durations', state.durations);
}

const downloads = new Map(); // id -> { ctrl, keep, loaded, pct, listeners, promise }
const partials = new Map();  // id -> { chunks, loaded } — недокачані частини (для паузи й обривів)

function ensureDownloaded(t, onBytes) {
  if (isFresh(t)) return Promise.resolve();
  let entry = downloads.get(t.id);
  if (entry) { if (onBytes) entry.listeners.push(onBytes); return entry.promise; }
  const part = partials.get(t.id) || { chunks: [], loaded: 0 };
  partials.set(t.id, part);
  entry = { ctrl: new AbortController(), keep: false, loaded: part.loaded, listeners: onBytes ? [onBytes] : [] };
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
            entry.listeners.forEach((fn) => fn(value.byteLength));
            const pct = t.size ? Math.min(99, Math.floor((part.loaded / t.size) * 100)) : 0;
            if (pct !== entry.pct) { entry.pct = pct; updateTrackRow(t.id); }
          });
          break;
        } catch (e) {
          if (outer.aborted) { const a = new Error('aborted'); a.name = 'AbortError'; throw a; }
          const retryable = e.name === 'AbortError' || e.name === 'TypeError' || e.retryable;
          if (!retryable || ++fails > 8) throw e;
          await waitUntilActive();
          await sleep(Math.min(800 * fails, 5000));
          if (outer.aborted) { const a = new Error('aborted'); a.name = 'AbortError'; throw a; }
        } finally {
          clearInterval(watchdog);
          outer.removeEventListener('abort', relay);
        }
      }
      const blob = new Blob(part.chunks, { type: blobType({ mimeType: t.mimeType, name: t.fileName || t.name }) });
      if (t.size && blob.size !== t.size) { partials.delete(t.id); throw new Error('Файл завантажився не повністю. Спробуй ще раз.'); }
      if (t.size && blob.size !== t.size) throw new Error('Файл завантажився не повністю. Спробуй ще раз.');
      try { await blobPut('audio', t.id, blob); } catch (e) {
        if (e && e.name === 'QuotaExceededError') throw new Error('На телефоні не вистачає місця.');
        throw e;
      }
      state.files[t.id] = t.modifiedTime;
      await kvSet('files', state.files);
      ok = true;
      probeDuration(blob).then((d) => saveDuration(t.id, d)).then(() => updateTrackRow(t.id));
    } finally {
      if (ok || (outer.aborted && !entry.keep)) partials.delete(t.id);
      downloads.delete(t.id);
      syncWakeLock();
      updateTrackRow(t.id);
      renderCounts();
    }
  })();
  updateTrackRow(t.id);
  return entry.promise;
}
// Скасувати (недокачане відкидається) / призупинити (недокачане зберігається)
function cancelDownload(id) { const e = downloads.get(id); if (e) { e.keep = false; e.ctrl.abort(); } }
function pauseDownload(id) { const e = downloads.get(id); if (e) { e.keep = true; e.ctrl.abort(); } }

function preflight() {
  if (!apiKey()) { toast('Не вставлено API-ключ у config.js', 'err'); return false; }
  if (!state.folderId) { setView('settings'); return false; }
  if (!navigator.onLine) { toast('Немає інтернету', 'err'); return false; }
  return true;
}

async function downloadOne(t) {
  if (!preflight()) return;
  try { await ensureDownloaded(t); }
  catch (e) { if (e.name !== 'AbortError') toast(`«${t.name}»: ${e.message || e}`, 'err', 4000); }
}

/* ================= Зображення ================= */
const imgUrls = new Map(); // id -> objectURL
const imgLoads = new Map();
const isImgFresh = (im) => state.imgFiles[im.id] === im.modifiedTime;

async function imageUrl(im) {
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
function artFor() {
  const imgs = allImages();
  if (!imgs.length) return null;
  return imgs.find((im) => im.name === PLAYER_IMAGE) || imgs[0];
}
async function paintArt(el, t, folderIdx, withImage = true) {
  el.style.setProperty('--h', String([24, 168, 335, 200, 45][folderIdx % 5]));
  if (!el.querySelector('.num')) {
    const n = document.createElement('span'); n.className = 'num'; el.appendChild(n);
  }
  el.querySelector('.num').textContent = trackNum(t.name);
  const im = withImage ? artFor(t) : null;
  if (!im) { el.classList.remove('has-img'); el.style.backgroundImage = ''; return; }
  try {
    const url = await imageUrl(im);
    if (url) { el.style.backgroundImage = `url("${url}")`; el.classList.add('has-img'); }
  } catch (_) { /* залишаємо градієнт */ }
}

/* ================= Синхронізація ================= */
function setSyncing(on) {
  state.syncing = on;
  $('syncNow').classList.toggle('spinning', on);
}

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
}

async function sync() {
  if (state.syncing || !preflight()) return;
  setSyncing(true);
  try {
    await refreshLibrary();
    for (const im of allImages()) { try { await imageUrl(im); } catch (_) { /* пропускаємо */ } }
    markSynced();
    renderAll();
    const t = allTracks().length, i = allImages().length;
    toast(`Оновлено · ${t} ${tracksWord(t)}${i ? `, ${i} ${plural(i, 'зображення', 'зображення', 'зображень')}` : ''}`, 'ok');
  } catch (e) {
    console.error(e);
    toast(e.message || String(e), 'err', 4000);
  } finally {
    setSyncing(false);
  }
}

/* Тиха автосинхронізація: при відкритті й поверненні в застосунок, не частіше ніж раз на 10 хв.
   Повідомлення — лише якщо щось змінилось. Помилки мовчки ігноруються (спробуємо наступного разу). */
const AUTO_SYNC_EVERY = 10 * 60 * 1000;
function markSynced() {
  state.lastSync = Date.now();
  kvSet('lastSync', state.lastSync);
  renderSyncWhen();
}
function renderSyncWhen() {
  const t = state.lastSync;
  if (!t) { $('syncWhen').textContent = ''; return; }
  const d = new Date(t), now = new Date();
  const hm = d.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
  $('syncWhen').textContent = d.toDateString() === now.toDateString() ? `сьогодні о ${hm}` : d.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' }) + ` о ${hm}`;
}
async function autoSync() {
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
    if (added || removed || imgChanged) {
      renderAll();
      if (oldIds.size) {
        const parts = [];
        if (added) parts.push(`нових ${added}`);
        if (removed) parts.push(`прибрано ${removed}`);
        toast(parts.length ? `Список оновлено · ${parts.join(', ')}` : 'Зображення оновлено', 'ok');
      }
    }
  } catch (e) {
    console.warn('autoSync', e);
  } finally {
    setSyncing(false);
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoSync(); });
window.addEventListener('online', () => autoSync());

async function downloadAll() {
  const b = state.bulk;
  if (b && b.running) { // призупинити
    b.paused = true;
    for (const id of downloads.keys()) pauseDownload(id);
    renderCounts();
    return;
  }
  if (!preflight()) return;
  const todo = allTracks().filter((t) => !isFresh(t));
  if (!todo.length) { state.bulk = null; renderCounts(); toast('Усі треки вже на телефоні', 'ok'); return; }
  if (b && b.paused) { b.paused = false; b.total = b.done + todo.length; }  // продовжити
  else state.bulk = { paused: false, running: false, done: 0, total: todo.length };
  const bulk = state.bulk;
  bulk.running = true;
  setSyncing(state.syncing);
  syncWakeLock();
  renderCounts();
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
    renderCounts();
  }
  bulk.running = false;
  if (!bulk.paused) state.bulk = null;
  setSyncing(state.syncing);
  syncWakeLock();
  renderCounts();
  if (bulk.paused) toast('Завантаження на паузі');
  else if (failed) toast(`Не вдалося завантажити ${failed} ${tracksWord(failed)}. ${lastErr ? lastErr.message : ''}`, 'err', 4500);
  else toast('Усі треки на телефоні ✓ Можна вмикати авіарежим', 'ok', 3500);
}

async function clearDownloads() {
  const n = Object.keys(state.files).length;
  if (!n) { toast('На телефоні немає завантажених треків'); return; }
  const ok = await confirmSheet({
    title: 'Видалити завантажене?',
    text: `${n} ${tracksWord(n)} буде видалено з телефону. Завантажити знову можна будь-коли.`,
    ok: 'Видалити',
  });
  if (!ok) return;
  stopPlayback();
  state.bulk = null;
  partials.clear();
  await blobClear('audio');
  state.files = {};
  await kvSet('files', state.files);
  renderAll();
  toast('Завантажене видалено');
}

/* ================= Відображення ================= */
const VIEWS = ['audio', 'images', 'settings'];
function setView(v) {
  const from = VIEWS.indexOf(state.view), to = VIEWS.indexOf(v);
  state.view = v;
  kvSet('view', v);
  for (const s of VIEWS) $('view-' + s).hidden = s !== v;
  $('tabbar').style.setProperty('--i', String(to));
  document.querySelectorAll('#tabbar .tab').forEach((b) => {
    const on = b.dataset.view === v;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  // Екран в'їжджає з боку вкладки: праворуч — справа, ліворуч — зліва
  if (from >= 0 && from !== to) {
    const sec = $('view-' + v), dir = to > from ? 1 : -1;
    if (FX) sec.style.animation = 'none';                     // CSS-поява не заважає руху вбік
    if (FX) fx(sec, { opacity: [0, 1], x: [dir * 28, 0] }, { duration: 0.42, ease: EASE })
      .then(() => { sec.style.removeProperty('transform'); sec.style.removeProperty('opacity'); });
  }
  $('barTitle').textContent = $('view-' + v).dataset.title;
  window.scrollTo(0, 0);
  renderAll();
  if (v === 'audio') revealRows($('trackList').children);
  else if (v === 'images') revealRows($('gallery').querySelectorAll('.tile'), false);
  else revealRows($('view-settings').querySelectorAll('.group'));
}

function renderAll() {
  if (state.view === 'audio') renderAudio();
  else if (state.view === 'images') renderImages();
  else renderSettings();
  $('syncNow').disabled = !state.folderId;
  renderSyncWhen();
}

function renderCounts() {
  const all = allTracks();
  const have = all.filter(isDownloaded);
  if (state.view === 'audio') {
    $('audioSub').textContent = all.length ? `${all.length} ${tracksWord(all.length)} · ${have.length} на телефоні` : '';
  }
  if (state.view === 'settings') renderSettings();
}

function renderAudio() {
  const lib = state.library;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  $('installHint').hidden = !(ios && navigator.standalone === false) || state.hintClosed;
  $('setup').hidden = !!state.folderId;
  const seg = $('seg'), list = $('trackList'), empty = $('audioEmpty');
  list.innerHTML = '';
  renderCounts();
  if (!state.folderId) { seg.hidden = true; empty.hidden = true; return; }
  if (!lib || !lib.folders.length) {
    seg.hidden = true; empty.hidden = false;
    empty.textContent = 'Список медитацій завантажиться сам, щойно зʼявиться інтернет. Або: Налаштування → Оновити зараз.';
    return;
  }
  empty.hidden = true;

  seg.hidden = lib.folders.length < 2;
  seg.querySelectorAll('.seg-btn').forEach((b) => b.remove());
  seg.style.setProperty('--n', lib.folders.length);
  seg.style.setProperty('--i', state.tab);
  lib.folders.forEach((f, i) => {
    const b = document.createElement('button');
    b.className = 'seg-btn' + (i === state.tab ? ' active' : '');
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(i === state.tab));
    b.textContent = f.name;
    b.onclick = () => {
      if (state.tab === i) return;
      state.tab = i; kvSet('tab', i);
      seg.style.setProperty('--i', i);
      seg.querySelectorAll('.seg-btn').forEach((x, j) => { x.classList.toggle('active', j === i); x.setAttribute('aria-selected', String(j === i)); });
      renderTracks();
      revealRows($('trackList').children);
    };
    seg.appendChild(b);
  });
  renderTracks();
}

function renderTracks() {
  const list = $('trackList');
  list.innerHTML = '';
  const lib = state.library;
  const fi = Math.min(state.tab, lib.folders.length - 1);
  const folder = lib.folders[fi];
  for (const t of folder.tracks) list.appendChild(trackRow(t, folder.name, fi));
}

function trackRow(t, folderName, fi) {
  const li = document.createElement('li');
  li.className = 'track';
  li.dataset.id = t.id;
  li.innerHTML = `
    <div class="art art-sm" aria-hidden="true"><div class="eq"><i></i><i></i><i></i></div></div>
    <div class="info" role="button" tabindex="0"><div class="name"></div><div class="meta"></div></div>
    <button class="dl" type="button"></button>`;
  li.querySelector('.name').textContent = displayName(t.name);
  li.onclick = () => playTrack(t, folderName, fi);
  // Для VoiceOver і клавіатури: назва треку — кнопка «слухати»
  li.querySelector('.info').onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); playTrack(t, folderName, fi); }
  };
  li.querySelector('.dl').onclick = (e) => {
    e.stopPropagation();
    if (downloads.has(t.id)) cancelDownload(t.id);
    else if (!isFresh(t)) downloadOne(t);
  };
  paintArt(li.querySelector('.art'), t, fi, false);
  paintRow(li, t);
  return li;
}

function paintRow(li, t) {
  const have = isDownloaded(t);
  const dl = downloads.get(t.id);
  const cur = state.current && state.current.track.id === t.id;
  li.classList.toggle('missing', !have && !dl);
  li.classList.toggle('playing', !!cur);
  li.classList.toggle('paused', !!cur && audio.paused);
  const parts = [];
  if (state.durations[t.id]) parts.push(fmtDur(state.durations[t.id]));
  if (dl) parts.push(`завантаження ${dl.pct}%`);
  else if (!have) parts.push(fmtBytes(t.size));
  else if (!isFresh(t)) parts.push('є новіша версія');
  else if (!parts.length) parts.push(fmtBytes(t.size));
  li.querySelector('.meta').textContent = parts.join(' · ');
  li.querySelector('.info').setAttribute('aria-label',
    `${displayName(t.name)}, ${parts.join(', ')}${cur ? (audio.paused ? ', на паузі' : ', зараз грає') : ''}`);

  const btn = li.querySelector('.dl');
  btn.className = 'dl';
  if (dl) {
    btn.classList.add('busy');
    btn.innerHTML = `<span class="ring" style="--p:${dl.pct}"></span><svg class="stop"><use href="#i-stop"/></svg>`;
    btn.setAttribute('aria-label', `Завантаження ${dl.pct}%. Натисни, щоб скасувати`);
  } else if (isFresh(t)) {
    btn.classList.add('done');
    btn.innerHTML = '<svg><use href="#i-done"/></svg>';
    btn.setAttribute('aria-label', 'Завантажено');
  } else {
    btn.innerHTML = '<svg><use href="#i-down"/></svg>';
    btn.setAttribute('aria-label', 'Завантажити');
  }
}

function updateTrackRow(id) {
  const li = document.querySelector(`.track[data-id="${CSS.escape(id)}"]`);
  if (!li) return;
  const t = allTracks().find((x) => x.id === id);
  if (t) paintRow(li, t);
}
function repaintRows() { allTracks().forEach((t) => updateTrackRow(t.id)); }

function renderImages() {
  const gal = $('gallery'), empty = $('imgEmpty');
  gal.innerHTML = '';
  const groups = (state.library && state.library.imageGroups) || [];
  const n = allImages().length;
  $('imgSub').textContent = n ? `${n} ${plural(n, 'зображення', 'зображення', 'зображень')}` : '';
  if (!n) {
    empty.hidden = false;
    empty.textContent = state.folderId ? 'Зображень поки немає. Додай папку з ними в Google Drive і натисни ⟳.' : 'Спершу підключи папку в налаштуваннях.';
    return;
  }
  empty.hidden = true;
  let idx = 0;
  for (const g of groups) {
    if (groups.length > 1) {
      const h = document.createElement('h2'); h.className = 'gal-title'; h.textContent = g.name; gal.appendChild(h);
    }
    const grid = document.createElement('div'); grid.className = 'grid';
    for (const im of g.images) {
      const i = idx++;
      const tile = document.createElement('button');
      tile.className = 'tile loading';
      tile.setAttribute('aria-label', im.name);
      const img = document.createElement('img');
      img.alt = im.name;
      img.onload = () => { img.classList.add('loaded'); tile.classList.remove('loading'); };
      tile.appendChild(img);
      tile.onclick = () => openViewer(i);
      grid.appendChild(tile);
      imageUrl(im).then((u) => { if (u) img.src = u; else tile.classList.remove('loading'); })
        .catch(() => tile.classList.remove('loading'));
    }
    gal.appendChild(grid);
  }
}

async function renderSettings() {
  const all = allTracks();
  const have = all.filter(isDownloaded);
  const total = all.reduce((s, t) => s + t.size, 0);
  const got = have.reduce((s, t) => s + t.size, 0);
  $('dlCount').textContent = all.length ? `${have.length} з ${all.length} ${plural(all.length, 'треку', 'треків', 'треків')}` : 'Список ще не отримано';
  $('dlSize').textContent = all.length ? `${fmtBytes(got)} з ${fmtBytes(total)}` : '';
  $('dlMeter').style.width = total ? `${Math.round((got / total) * 100)}%` : '0%';
  const b = state.bulk;
  $('dlAllLabel').textContent = !b ? 'Завантажити все'
    : b.paused ? `Продовжити · ${b.done} з ${b.total}` : `Пауза · ${b.done} з ${b.total}`;
  $('dlAllBtn').querySelector('use').setAttribute('href', !b ? '#i-cloud' : b.paused ? '#i-play' : '#i-pause');
  $('dlAllBtn').disabled = !all.length;
  $('clearBtn').disabled = !have.length || !!(b && b.running);
  if (document.activeElement !== $('folderInput')) {
    $('folderInput').value = state.folderId ? `https://drive.google.com/drive/folders/${state.folderId}` : '';
  }
  $('appVersion').textContent = VERSION;
  try {
    const est = await navigator.storage.estimate();
    $('storeUsed').textContent = fmtBytes(est.usage || 0);
  } catch (_) { $('storeUsed').textContent = '—'; }
  try {
    $('storePersist').textContent = (navigator.storage.persisted && await navigator.storage.persisted()) ? 'Увімкнено' : 'Вимкнено';
  } catch (_) { $('storePersist').textContent = '—'; }
}

/* ================= Нижня панель вкладок ================= */
document.querySelectorAll('#tabbar .tab').forEach((b) => {
  b.onclick = () => {
    if (state.view === b.dataset.view) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; } // повторний дотик — нагору
    setView(b.dataset.view);
  };
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('viewer').hidden) closeViewer();
  else if ($('player').classList.contains('open')) closePlayer();
});

window.addEventListener('scroll', () => {
  $('bar').classList.toggle('scrolled', window.scrollY > 36);
}, { passive: true });

/* ================= Плеєр ================= */
const audio = $('audio');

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
  // айфон дозволяє звук лише після дотику, тож «розблоковуємо» аудіо одразу при натисканні
  if (audioUnlocked || (audio.src && !audio.paused)) return;
  audioUnlocked = true;
  if (audio.src) return;
  audio.src = silentWav();
  audio.play().then(() => audio.pause()).catch(() => {});
}

let pendingPlay = null;
async function playTrack(t, folderName, fi) {
  if (state.current && state.current.track.id === t.id) { togglePlay(); return; }
  if (!isDownloaded(t)) {
    if (!preflight()) return;
    unlockAudio();
    pendingPlay = t.id;
    toast(`Завантажую «${t.name}»…`, '', 2000);
    try { await ensureDownloaded(t); }
    catch (e) { if (e.name !== 'AbortError') toast(`«${t.name}»: ${e.message || e}`, 'err', 4000); return; }
    if (pendingPlay !== t.id) return;
  }
  pendingPlay = t.id;
  const blob = await blobGet('audio', t.id);
  if (!blob) { toast('Трек не знайдено на телефоні. Завантаж його ще раз.', 'err'); return; }
  if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
  state.objectUrl = URL.createObjectURL(blob);
  state.current = { track: t, folderName, fi };
  audio.src = state.objectUrl;
  showNowPlaying();
  try { await audio.play(); } catch (e) { updatePlayUi(); }
}

function stopPlayback() {
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  state.current = null;
  fxHide($('mini'), { y: ['0%', '140%'], opacity: [1, 0] }, { duration: 0.4, ease: [0.4, 0, 1, 1] });
  closePlayer();
  if (state.objectUrl) { URL.revokeObjectURL(state.objectUrl); state.objectUrl = null; }
}

/* Вписує малюнок повністю у вільне місце між верхом і панеллю керування.
   Межі малюнка (без чорного тла) міряються з самої картинки, тож підійде й інше зображення. */
let artBox = null, artBoxUrl = '';
async function measureArt(url) {
  if (url === artBoxUrl) return;
  artBoxUrl = url; artBox = null;
  try {
    const im = new Image(); im.src = url; await im.decode();
    const w = 160, h = Math.max(1, Math.round(w * im.naturalHeight / im.naturalWidth));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(im, 0, 0, w, h);
    const d = cx.getImageData(0, 0, w, h).data;
    let x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (Math.max(d[i], d[i + 1], d[i + 2]) > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (url !== artBoxUrl) return;
    artBox = x1 < 0
      ? { x0: 0, x1: 1, y0: 0, y1: 1, aspect: w / h }
      : { x0: x0 / w, x1: (x1 + 1) / w, y0: y0 / h, y1: (y1 + 1) / h, aspect: im.naturalWidth / im.naturalHeight };
  } catch (_) { artBox = null; }
  layoutPlayerArt();
}
function layoutPlayerArt() {
  const player = $('player'), bg = $('playerBg');
  if (!player.classList.contains('wall') || !artBox) return;
  const sheet = $('playerSheet').getBoundingClientRect();
  const panel = document.querySelector('.player-panel').getBoundingClientRect();
  const grab = $('playerGrab').getBoundingClientRect();
  const top = grab.bottom - sheet.top + 8;            // під смужкою-ручкою
  const bottom = panel.top - sheet.top - 22;          // з відступом над панеллю
  const boxH = bottom - top, boxW = sheet.width - 48;
  if (boxH < 80) return;
  const { x0, x1, y0, y1, aspect } = artBox;
  // висота всієї картинки в px, щоб орнамент влазив і по висоті, і по ширині
  const S = Math.min(boxH / (y1 - y0), boxW / ((x1 - x0) * aspect));
  const ornH = (y1 - y0) * S;
  const left = sheet.width / 2 - ((x0 + x1) / 2) * aspect * S;
  const imgTop = top + (boxH - ornH) / 2 - y0 * S;
  bg.style.backgroundSize = `auto ${S.toFixed(1)}px`;
  bg.style.backgroundPosition = `${left.toFixed(1)}px ${imgTop.toFixed(1)}px`;
  bg.style.setProperty('--art-cy', `${(top + boxH / 2).toFixed(1)}px`);
}
window.addEventListener('resize', () => requestAnimationFrame(layoutPlayerArt));

function showNowPlaying() {
  const { track: t, folderName, fi } = state.current;
  $('miniTitle').textContent = $('playerTitle').textContent = displayName(t.name);
  $('miniSub').textContent = $('playerSub').textContent = folderName;
  if ($('mini').hidden || $('mini')._fxAnim) fxShow($('mini'));
  paintArt($('miniArt'), t, fi);
  paintArt($('playerArt'), t, fi).then(() => {
    const img = $('playerArt').style.backgroundImage;
    $('playerBg').style.backgroundImage = img;
    $('player').classList.toggle('wall', !!img);
    const m = img && img.match(/url\("?(.*?)"?\)/);
    if (m) measureArt(m[1]); else layoutPlayerArt();
  });
  setupMediaSession(t, folderName);
  repaintRows();
}

function togglePlay() {
  if (!audio.src || !state.current) return;
  if (audio.paused) audio.play().catch(() => {}); else audio.pause();
}
function skip(sec) {
  if (!audio.src) return;
  audio.currentTime = Math.max(0, Math.min(audio.duration || 0, audio.currentTime + sec));
}

let lastPaused = null;
function updatePlayUi() {
  const paused = audio.paused;
  // Значок плей/пауза м'яко «розкривається» при зміні
  if (lastPaused !== null && lastPaused !== paused) {
    fx([$('playBtn').querySelector('svg'), $('miniPlay').querySelector('svg')], { scale: [0.6, 1], opacity: [0.4, 1] }, { type: 'spring', stiffness: 420, damping: 22 });
  }
  lastPaused = paused;
  const icon = paused ? '#i-play' : '#i-pause';
  $('playBtn').querySelector('use').setAttribute('href', icon);
  $('miniPlay').querySelector('use').setAttribute('href', icon);
  $('playBtn').setAttribute('aria-label', paused ? 'Відтворити' : 'Пауза');
  $('miniPlay').setAttribute('aria-label', paused ? 'Відтворити' : 'Пауза');
  $('player').classList.toggle('playing', !paused);
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = paused ? 'paused' : 'playing';
  if (state.current) updateTrackRow(state.current.track.id);
}

let seeking = false;
function renderProgress(c) {
  const d = isFinite(audio.duration) ? audio.duration : 0;
  const p = d > 0 ? (c / d) * 100 : 0;
  $('miniBar').style.width = p + '%';
  $('seekFill').style.width = p + '%';
  $('curTime').textContent = fmtTime(c);
  $('remTime').textContent = '−' + fmtTime(d - c);
  for (const id of ['seek', 'miniSeek']) {
    const el = $(id);
    el.setAttribute('aria-valuemin', '0');
    el.setAttribute('aria-valuemax', String(Math.round(d || 0)));
    el.setAttribute('aria-valuenow', String(Math.round(c)));
    el.setAttribute('aria-valuetext', `${fmtTime(c)} з ${fmtTime(d)}`);
  }
}
function updateTime() {
  if (!state.current || seeking) return;
  renderProgress(audio.currentTime);
}
function updatePositionState() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  const d = audio.duration;
  if (!isFinite(d) || d <= 0) return;
  try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(audio.currentTime, d), playbackRate: audio.playbackRate || 1 }); } catch (_) { /* ignore */ }
}
function setupMediaSession(t, folderName) {
  if (!('mediaSession' in navigator)) return;
  // iOS бере колір Dynamic Island з обкладинки, тому вона — у кольорі оформлення
  const art = new URL(`icons/${THEMES[currentTheme()].art}`, location.href).href;
  const artwork = [{ src: art, sizes: '512x512', type: 'image/png' }];
  navigator.mediaSession.metadata = new MediaMetadata({ title: displayName(t.name), artist: folderName, album: 'Медитація', artwork });
  const set = (a, h) => { try { navigator.mediaSession.setActionHandler(a, h); } catch (_) { /* ignore */ } };
  set('play', () => audio.play());
  set('pause', () => audio.pause());
  set('seekbackward', (d) => skip(-(d.seekOffset || 15)));
  set('seekforward', (d) => skip(d.seekOffset || 15));
  set('seekto', (d) => { audio.currentTime = d.seekTime; updatePositionState(); });
  set('previoustrack', null);
  set('nexttrack', null);
}

audio.addEventListener('play', updatePlayUi);
audio.addEventListener('pause', updatePlayUi);
audio.addEventListener('ended', () => { updatePlayUi(); showFinished(true); });
audio.addEventListener('play', () => showFinished(false));
/* Медитація завершилась (без повтору): малюнок світлішає і з'являється тихий напис */
function showFinished(on) {
  $('player').classList.toggle('finished', on);
  const d = $('playerDone');
  if (on) {
    // напис — по центру місця, де був малюнок
    const panel = document.querySelector('.player-panel').getBoundingClientRect();
    const sheet = $('playerSheet').getBoundingClientRect();
    d.style.setProperty('--done-top', `${Math.max(100, (panel.top - sheet.top) / 2 - 10)}px`);
  }
  d.hidden = !on;
}
audio.addEventListener('timeupdate', updateTime);
audio.addEventListener('loadedmetadata', () => {
  updateTime(); updatePositionState();
  if (state.current && isFinite(audio.duration)) saveDuration(state.current.track.id, audio.duration);
});
audio.addEventListener('seeked', updatePositionState);
audio.addEventListener('error', () => { if (state.current) toast('Не вдалося відтворити файл', 'err'); });

$('playBtn').onclick = togglePlay;
$('miniPlay').onclick = togglePlay;
$('backBtn').onclick = () => skip(-15);
$('fwdBtn').onclick = () => skip(15);
/* Перемотка смужкою. Позиція змінюється лише при русі пальця вбік (відносно місця дотику),
   тому випадковий дотик до смужки трек не перескакує. */
function makeScrubber(el, { onStart, onMove, onEnd } = {}) {
  let x0 = 0, t0 = 0, t = 0, moved = false, active = false;
  el.addEventListener('pointerdown', (e) => {
    if (!state.current || !isFinite(audio.duration)) return;
    e.stopPropagation();
    try { el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    x0 = e.clientX; t0 = t = audio.currentTime; moved = false; active = true;
  });
  el.addEventListener('pointermove', (e) => {
    if (!active) return;
    const dx = e.clientX - x0;
    if (!moved) {
      if (Math.abs(dx) < 8) return;
      moved = true; seeking = true; el.classList.add('active');
      if (onStart) onStart();
    }
    const d = audio.duration;
    t = Math.max(0, Math.min(d - 0.5, t0 + (dx / el.clientWidth) * d));
    renderProgress(t);
    if (onMove) onMove(t);
  });
  const finish = (commit) => {
    if (!active) return;
    active = false;
    if (moved) {
      if (commit) { audio.currentTime = t; updatePositionState(); }
      el.classList.remove('active');
      seeking = false;
      renderProgress(audio.currentTime);
      if (onEnd) onEnd();
    }
  };
  el.addEventListener('pointerup', () => finish(true));
  el.addEventListener('pointercancel', () => finish(false));
  el.addEventListener('click', (e) => e.stopPropagation());
  el.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { skip(-15); e.preventDefault(); }
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { skip(15); e.preventDefault(); }
    if (e.key === 'ArrowDown') { skip(-15); e.preventDefault(); }
  });
}
makeScrubber($('seek'));
makeScrubber($('miniSeek'), {
  onMove: (t) => { $('miniSub').textContent = `${fmtTime(t)} / ${fmtTime(audio.duration)}`; },
  onEnd: () => { if (state.current) $('miniSub').textContent = state.current.folderName; },
});

/* Повноекранний плеєр: відкриття, згортання жестом униз.
   З Motion екран рухається пружиною і продовжує рух з тією швидкістю, з якою його відпустив палець.
   У спокої (повністю відкритий чи закритий) положення знову задає CSS. */
const sheetY = FX ? M.motionValue(0) : null;
if (sheetY) sheetY.on('change', (v) => { $('player').style.transform = `translate3d(0, ${v.toFixed(1)}px, 0)`; });
function sheetTo(target, velocity = 0, spring = SHEET_SPRING) {
  const p = $('player');
  M.animate(sheetY, target, {
    ...spring, velocity,
    onComplete: () => { if (p.classList.contains('open') === (target === 0)) p.style.transform = ''; },
  });
}
function openPlayer() {
  const p = $('player');
  if (FX && !p.style.transform && !p.classList.contains('open')) sheetY.jump(p.offsetHeight); // старт знизу
  p.classList.add('open');
  p.setAttribute('aria-hidden', 'false');
  layoutPlayerArt();
  if (FX) sheetTo(0);
}
function closePlayer(velocity = 0) {
  const p = $('player');
  const wasOpen = p.classList.contains('open');
  p.classList.remove('open', 'dragging');
  p.setAttribute('aria-hidden', 'true');
  if (!FX) { p.style.transform = ''; return; }
  if (!wasOpen && !p.style.transform) return; // і так закритий
  if (!p.style.transform) sheetY.jump(0);
  sheetTo(p.offsetHeight, velocity, { type: 'spring', stiffness: 260, damping: 34 });
}
$('miniOpen').onclick = openPlayer;
$('playerClose').onclick = () => closePlayer();
$('playerGrab').onclick = () => closePlayer();

/* Повтор треку */
function setRepeat(on) {
  audio.loop = on;
  $('repeatBtn').classList.toggle('on', on);
  $('repeatBtn').setAttribute('aria-pressed', String(on));
  try { localStorage.setItem('repeat', on ? '1' : ''); } catch (_) { /* ignore */ }
}
$('repeatBtn').onclick = () => { setRepeat(!audio.loop); toast(audio.loop ? 'Повтор увімкнено' : 'Повтор вимкнено'); };
// Повтор увімкнений за замовчуванням: зазвичай за раз слухають одну медитацію
try { const r = localStorage.getItem('repeat'); setRepeat(r === null ? true : r === '1'); } catch (_) { setRepeat(true); }
(() => {
  const p = $('player');
  let y0 = null, dy = 0, t0 = 0;
  p.addEventListener('pointerdown', (e) => {
    if (e.target.closest('input, button, .scrub') || !p.classList.contains('open')) return;
    let base = 0;
    if (FX) { sheetY.stop(); if (p.style.transform) base = sheetY.get(); else sheetY.jump(0); }
    y0 = e.clientY - base; dy = base; t0 = Date.now();
    p.classList.add('dragging');
  });
  p.addEventListener('pointermove', (e) => {
    if (y0 == null) return;
    dy = Math.max(0, e.clientY - y0);
    if (FX) sheetY.set(dy); else p.style.transform = `translateY(${dy}px)`;
  });
  const end = () => {
    if (y0 == null) return;
    y0 = null;
    p.classList.remove('dragging');
    const v = FX ? sheetY.getVelocity() : (dy / Math.max(1, Date.now() - t0)) * 1000; // пікселів за секунду
    if (dy > 140 || (v > 600 && dy > 40)) closePlayer(FX ? Math.max(0, v) : 0);
    else if (FX) sheetTo(0, v);
    else p.style.transform = '';
  };
  p.addEventListener('pointerup', end);
  p.addEventListener('pointercancel', end);
})();

/* ================= Перегляд зображень ================= */
let viewerIdx = 0;
function openViewer(i) {
  const imgs = allImages();
  const track = $('viewerTrack');
  track.innerHTML = '';
  imgs.forEach((im) => {
    const s = document.createElement('div'); s.className = 'slide';
    const img = document.createElement('img'); img.alt = im.name;
    s.appendChild(img); track.appendChild(s);
    imageUrl(im).then((u) => { if (u) img.src = u; }).catch(() => {});
  });
  fxShow($('viewer'));
  $('viewer').classList.remove('bare');
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => { track.scrollLeft = i * track.clientWidth; setViewerIdx(i); });
}
function setViewerIdx(i) {
  viewerIdx = i;
  $('viewerCount').textContent = `${i + 1} з ${allImages().length}`;
}
function closeViewer() {
  document.body.style.overflow = '';
  fxHide($('viewer'), { opacity: [1, 0] }, { duration: 0.28, ease: 'easeOut' });
}
$('viewerTrack').addEventListener('scroll', () => {
  const t = $('viewerTrack');
  const i = Math.round(t.scrollLeft / Math.max(1, t.clientWidth));
  if (i !== viewerIdx) setViewerIdx(i);
}, { passive: true });
$('viewerTrack').addEventListener('click', () => {
  if (viewerDragged) { viewerDragged = false; return; }   // після свайпу не перемикаємо кнопки
  $('viewer').classList.toggle('bare');
});

/* Закриття зображення свайпом угору або вниз (як у Фото на iPhone):
   картинка їде за пальцем, тло світлішає; відпустив далеко чи швидко — закривається, інакше повертається. */
let viewerDragged = false;
(() => {
  const viewer = $('viewer'), track = $('viewerTrack');
  let on = false, x0 = 0, y0 = 0, dy = 0, mode = null, img = null, lastY = 0, lastT = 0, vel = 0;
  const reset = () => {
    viewer.classList.remove('dragging');
    viewer.style.backgroundColor = ''; viewer.style.transition = '';
    if (img) { img.style.transform = ''; img.style.transition = ''; img.style.opacity = ''; }
  };
  // Спільна логіка для пальця й мишки
  const start = (x, y) => {
    on = true; x0 = x; y0 = y; dy = 0; mode = null; vel = 0;
    lastY = y; lastT = performance.now();
    img = track.children[viewerIdx] && track.children[viewerIdx].querySelector('img');
  };
  const move = (x, y) => {                                   // повертає true, якщо рух вертикальний (наш)
    if (!on || mode === 'none' || mode === 'x') return false;
    const dx = x - x0;
    dy = y - y0;
    if (!mode) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.2) { mode = 'y'; viewer.classList.add('dragging'); }
      else if (Math.abs(dx) > 10) { mode = 'x'; return false; }
      else return false;
    }
    const now = performance.now();
    vel = (y - lastY) / Math.max(1, now - lastT); lastY = y; lastT = now;
    const k = Math.min(1, Math.abs(dy) / 420);
    if (img) img.style.transform = `translate3d(0, ${dy}px, 0) scale(${1 - k * 0.12})`;
    viewer.style.backgroundColor = `rgba(0, 0, 0, ${1 - k * 0.85})`;
    return true;
  };
  const finish = (cancelled) => {
    if (!on) return;
    on = false;
    if (mode !== 'y') { mode = null; return; }
    mode = null;
    viewerDragged = true; setTimeout(() => { viewerDragged = false; }, 350);
    const close = !cancelled && (Math.abs(dy) > 110 || (Math.abs(vel) > 0.6 && Math.sign(vel) === Math.sign(dy)));
    // Закриття — м'яке: картинка відпливає в бік свайпу, зменшується й тане разом із тлом
    const dur = close ? 180 : 135;                          // у 1.7 раза швидше за 310/230 — за побажанням
    const ease = 'cubic-bezier(.32, .72, 0, 1)';            // як у системних переходах iOS
    if (img) {
      img.style.transition = close ? `transform ${dur}ms ${ease}, opacity ${dur}ms ease-out` : `transform ${dur}ms ${ease}`;
      img.style.transform = close ? `translate3d(0, ${Math.sign(dy) * innerHeight * 0.45}px, 0) scale(.8)` : '';
      if (close) img.style.opacity = '0';
    }
    viewer.style.transition = `background-color ${dur}ms ease-out`;
    viewer.style.backgroundColor = close ? 'rgba(0, 0, 0, 0)' : '';
    setTimeout(() => {
      if (close) { viewer.hidden = true; document.body.style.overflow = ''; }
      reset();
    }, dur);
  };

  // Палець (iPhone)
  track.addEventListener('touchstart', (e) => {
    if (e.touches.length > 1) { mode = 'none'; return; }   // два пальці — масштаб, не свайп
    start(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  track.addEventListener('touchmove', (e) => {
    if (e.touches.length > 1) { if (mode === 'y') reset(); mode = 'none'; return; }
    if (move(e.touches[0].clientX, e.touches[0].clientY)) e.preventDefault(); // сторінка не прокручується
  }, { passive: false });
  track.addEventListener('touchend', () => finish(false));
  track.addEventListener('touchcancel', () => finish(true));

  // Мишка (комп'ютер): затиснув на зображенні — потягнув угору/вниз — відпустив
  track.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    start(e.clientX, e.clientY);
    const mm = (ev) => { if (move(ev.clientX, ev.clientY)) ev.preventDefault(); };
    const mu = () => { window.removeEventListener('pointermove', mm); window.removeEventListener('pointerup', mu); finish(false); };
    window.addEventListener('pointermove', mm);
    window.addEventListener('pointerup', mu);
  });
  track.addEventListener('dragstart', (e) => e.preventDefault());   // не тягнути картинку як файл
})();
$('viewerClose').onclick = closeViewer;
$('viewerShare').onclick = async () => {
  const im = allImages()[viewerIdx];
  if (!im) return;
  const blob = await blobGet('images', im.id);
  if (!blob) { toast('Зображення ще не завантажено', 'err'); return; }
  const file = new File([blob], `${im.name}.jpg`, { type: blob.type || 'image/jpeg' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (_) { /* скасовано */ }
  } else {
    const a = document.createElement('a');
    a.href = imgUrls.get(im.id) || URL.createObjectURL(blob);
    a.download = file.name; a.click();
  }
};

/* ================= Налаштування ================= */
async function saveFolder(input) {
  const id = parseFolderId(input.value);
  if (!id) { toast('Це не схоже на посилання на папку Google Drive', 'err', 3500); return; }
  const changed = id !== state.folderId;
  state.folderId = id;
  await kvSet('folderId', id);
  if (changed) {
    state.library = null; state.tab = 0;
    await kvSet('library', null);
  }
  if (state.view !== 'audio') setView('audio'); else renderAll();
  if (changed) sync(); else toast('Збережено', 'ok');
}
$('setupSave').onclick = () => saveFolder($('setupInput'));
$('folderSave').onclick = () => saveFolder($('folderInput'));
$('dlAllBtn').onclick = downloadAll;
$('clearBtn').onclick = clearDownloads;
$('syncNow').onclick = sync;
$('hintClose').onclick = () => { state.hintClosed = true; kvSet('hintClosed', true); $('installHint').hidden = true; };

/* ================= Оформлення ================= */
const THEMES = {
  burgundy: { meta: '#10090b', art: 'art.png' },
  neutral: { meta: '#0e0e10', art: 'art-neutral.png' },
  ornament: { meta: '#120a0b', art: 'art-ornament.png' },   // «В стилі школи У-ВЕЙ»: кольори орнаменту
};
// За замовчуванням — «В стилі школи У-ВЕЙ». Мітка themeV переводить на неї один раз
// тих, у кого вже була збережена інша тема; далі вибір користувача зберігається.
const THEME_VERSION = '3';
function currentTheme() {
  try {
    if (localStorage.getItem('themeV') !== THEME_VERSION) {
      localStorage.setItem('themeV', THEME_VERSION);
      localStorage.setItem('theme', 'ornament');
    }
    const t = localStorage.getItem('theme');
    return THEMES[t] ? t : 'ornament';
  } catch (_) { return 'ornament'; }
}
function applyTheme(name) {
  if (name !== 'burgundy') document.documentElement.dataset.theme = name;
  else delete document.documentElement.dataset.theme;
  try { localStorage.setItem('theme', name); } catch (_) { /* ignore */ }
  document.querySelector('meta[name="theme-color"]').content = THEMES[name].meta;
  document.querySelectorAll('#themes .choice').forEach((b) => {
    const on = b.dataset.theme === name;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  if (state.current) setupMediaSession(state.current.track, state.current.folderName);
}
document.querySelectorAll('#themes .choice').forEach((b) => { b.onclick = () => applyTheme(b.dataset.theme); });
applyTheme(currentTheme());

/* Затемнення панелей: 0 — прозоре скло, 100 — майже суцільні темні */
const SHADE_DEFAULT = 65;
function applyShade(v, save) {
  v = Math.max(0, Math.min(100, Math.round(v)));
  document.documentElement.style.setProperty('--shade', (v / 100 * 0.8).toFixed(3));
  const r = $('shadeRange');
  r.value = v;
  r.style.setProperty('--v', v + '%');
  $('shadeVal').textContent = v + '%';
  if (save) { try { localStorage.setItem('shade', String(v)); } catch (_) { /* ignore */ } }
}
$('shadeRange').addEventListener('input', (e) => applyShade(+e.target.value, true));

/* Розмір тексту: свій вибір не залежить від налаштувань iPhone; «Авто» — як у системі */
const SIZE_NAMES = { 1: 'Стандартний', 1.12: 'Більший', 1.25: 'Великий', 1.4: 'Найбільший', system: 'Як у iPhone' };
function applyTextSize(pick, save) {
  if (!(pick in SIZE_NAMES)) pick = '1';
  const ts = pick === 'system' ? (window.SYSTEM_TS || 1) : parseFloat(pick);
  document.documentElement.style.setProperty('--ts', ts.toFixed(3));
  for (const b of document.querySelectorAll('#sizePick button')) b.setAttribute('aria-checked', String(b.dataset.size === pick));
  $('sizeName').textContent = SIZE_NAMES[pick];
  if (save) { try { localStorage.setItem('textSize', pick); } catch (_) { /* ignore */ } }
  requestAnimationFrame(layoutPlayerArt);
}
$('sizePick').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-size]');
  if (b) applyTextSize(b.dataset.size, true);
});
try { applyTextSize(localStorage.getItem('textSize') || '1', false); } catch (_) { applyTextSize('1', false); }
try { const s = localStorage.getItem('shade'); applyShade(s === null ? SHADE_DEFAULT : +s, false); } catch (_) { applyShade(SHADE_DEFAULT, false); }

/* ================= Старт ================= */
(async function init() {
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
    if (v) state.view = v;
    if (state.library && state.tab >= state.library.folders.length) state.tab = 0;
  } catch (e) { console.error(e); }
  setView(state.folderId ? state.view : 'audio');
  if (!apiKey()) toast('Не вставлено API-ключ у config.js', 'err', 5000);

  // Тривалість уже завантажених треків визначаємо у фоні
  (async () => {
    for (const t of allTracks()) {
      if (!isDownloaded(t) || state.durations[t.id]) continue;
      const b = await blobGet('audio', t.id);
      if (b) { await saveDuration(t.id, await probeDuration(b)); updateTrackRow(t.id); }
    }
  })();

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  await revealApp();
  setTimeout(autoSync, 1200);   // тихе оновлення списку після запуску
})();

/* Показати інтерфейс, коли все на місці: шрифт завантажено, а відступи iPhone
   (виріз/острівець зверху) вже відомі — у застосунку з іконки iOS іноді повідомляє їх із запізненням. */
async function revealApp() {
  const done = () => document.documentElement.classList.remove('booting');
  const safety = setTimeout(done, 1200);       // за будь-яких умов — не довше 1.2 с
  try {
    await Promise.race([document.fonts.ready, sleep(500)]);
    if (navigator.standalone) {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top);visibility:hidden';
      document.body.appendChild(probe);
      for (let i = 0; i < 20 && probe.offsetHeight === 0; i++) await sleep(25);
      probe.remove();
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  } catch (_) { /* показуємо як є */ }
  clearTimeout(safety);
  done();
}
