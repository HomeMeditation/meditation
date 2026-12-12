'use strict';

/* ================= Налаштування ================= */
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const AUDIO_EXT = /\.(mp3|m4a|aac|wav|mp4|m4b|ogg|oga|opus|flac|aiff?)$/i;
const FOLDER_MIME = 'application/vnd.google-apps.folder';

function apiKey() {
  const k = (window.APP_CONFIG && window.APP_CONFIG.API_KEY) || '';
  return /ВСТАВ/.test(k) ? '' : k.trim();
}

const $ = (id) => document.getElementById(id);

/* ================= IndexedDB ================= */
let dbPromise;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('meditation-player', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('audio');
        req.result.createObjectStore('kv');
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
const audioGet = (id) => idb('audio', 'readonly', (s) => s.get(id));
const audioPut = (id, blob) => idb('audio', 'readwrite', (s) => s.put(blob, id));
const audioDelete = (id) => idb('audio', 'readwrite', (s) => s.delete(id));
const audioClear = () => idb('audio', 'readwrite', (s) => s.clear());

/* ================= Стан ================= */
const state = {
  folderId: null,
  library: null,      // { folders: [{ name, tracks: [{id,name,size,modifiedTime,mimeType}] }], syncedAt }
  files: {},          // id -> modifiedTime завантаженої версії
  tab: 0,
  current: null,      // { track, folderName }
  objectUrl: null,
  syncing: false,
};

/* ================= Утиліти ================= */
function parseFolderId(text) {
  const s = (text || '').trim();
  let m = s.match(/\/folders\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1];
  if (/^[\w-]{10,}$/.test(s)) return s;
  return null;
}
const byName = (a, b) => a.name.localeCompare(b.name, 'uk', { numeric: true, sensitivity: 'base' });
const cleanName = (n) => n.replace(/\.[^.]+$/, '').replace(/_/g, ' ');
function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}
const fmtMB = (b) => (b / 1048576).toFixed(b > 104857600 ? 0 : 1) + ' МБ';
function blobType(file) {
  const t = file.mimeType || '';
  if (/x-m4a|m4a|aac|mp4/.test(t) || /\.(m4a|m4b|mp4|aac)$/i.test(file.name)) return 'audio/mp4';
  if (/\.mp3$/i.test(file.name)) return 'audio/mpeg';
  return t.startsWith('audio/') ? t : 'audio/mpeg';
}
const isAudio = (f) => (f.mimeType || '').startsWith('audio/') || AUDIO_EXT.test(f.name);

/* ================= Google Drive ================= */
async function driveError(res) {
  let msg = '';
  try { msg = (await res.json()).error.message || ''; } catch (_) { /* ignore */ }
  if (res.status === 404) return new Error('Папку або файл не знайдено. Перевір посилання і що доступ до папки — «Усі, хто має посилання».');
  if (res.status === 400 && /API key/i.test(msg)) return new Error('Неправильний API-ключ у config.js.');
  if (res.status === 403 && /referer|referrer/i.test(msg)) return new Error('API-ключ не дозволяє цей сайт. Перевір обмеження ключа в Google Cloud (крок 2 інструкції).');
  if (res.status === 403 && /not been used|disabled/i.test(msg)) return new Error('У Google Cloud не ввімкнено Google Drive API.');
  if (res.status === 403) return new Error('Немає доступу (403). ' + msg);
  return new Error(`Помилка Google Drive (${res.status}). ${msg}`);
}

async function listChildren(folderId) {
  const out = [];
  let pageToken = '';
  do {
    const p = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType, size, modifiedTime)',
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      key: apiKey(),
    });
    if (pageToken) p.set('pageToken', pageToken);
    const res = await fetch(`${DRIVE}?${p}`);
    if (!res.ok) throw await driveError(res);
    const j = await res.json();
    out.push(...(j.files || []));
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return out;
}

// Збирає всі аудіо з папки рекурсивно (вкладені папки дають префікс у назві)
async function collectAudio(folderId, prefix = '') {
  const items = (await listChildren(folderId)).sort(byName);
  const tracks = [];
  for (const it of items) {
    if (it.mimeType === FOLDER_MIME) {
      tracks.push(...await collectAudio(it.id, prefix + it.name + ' / '));
    } else if (isAudio(it)) {
      tracks.push({
        id: it.id, name: prefix + cleanName(it.name), fileName: it.name,
        size: Number(it.size) || 0, modifiedTime: it.modifiedTime, mimeType: it.mimeType,
      });
    }
  }
  return tracks;
}

async function buildLibrary(rootId) {
  const items = (await listChildren(rootId)).sort(byName);
  const folders = [];
  const loose = [];
  for (const it of items) {
    if (it.mimeType === FOLDER_MIME) {
      const tracks = await collectAudio(it.id);
      if (tracks.length) folders.push({ name: it.name, tracks });
    } else if (isAudio(it)) {
      loose.push({
        id: it.id, name: cleanName(it.name), fileName: it.name,
        size: Number(it.size) || 0, modifiedTime: it.modifiedTime, mimeType: it.mimeType,
      });
    }
  }
  if (loose.length) folders.push({ name: folders.length ? 'Інше' : 'Усі треки', tracks: loose });
  return { folders, syncedAt: Date.now() };
}

// Відкриває потік файлу. Google не віддає файли Drive напряму веб-сторінкам,
// тому основний шлях — через наш проксі на Cloudflare (PROXY_URL у config.js), запасний — Drive API.
function proxyUrl() {
  return ((window.APP_CONFIG && window.APP_CONFIG.PROXY_URL) || '').replace(/\/+$/, '');
}
async function openTrackStream(track) {
  const id = encodeURIComponent(track.id);
  const proxy = proxyUrl();
  if (proxy) {
    try {
      const res = await fetch(`${proxy}/?id=${id}`);
      const ct = res.headers.get('content-type') || '';
      if (res.ok && !/text\/html|application\/json/i.test(ct)) return res;
      console.warn('Проксі не віддав файл', res.status, ct);
    } catch (e) {
      console.warn('Проксі недоступний', e);
    }
  }
  let res;
  try {
    res = await fetch(`${DRIVE}/${id}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(apiKey())}`);
  } catch (e) {
    throw new Error('Google тимчасово не віддає файл (можливо, забагато завантажень з цієї мережі). Спробуй пізніше або через мобільний інтернет.');
  }
  if (!res.ok) throw await driveError(res);
  return res;
}

async function downloadTrack(track, onBytes) {
  const res = await openTrackStream(track);
  const type = blobType({ mimeType: track.mimeType, name: track.fileName || track.name });
  if (!res.body || !res.body.getReader) {
    const b = await res.blob();
    onBytes(b.size);
    return new Blob([b], { type });
  }
  const reader = res.body.getReader();
  const chunks = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    onBytes(value.byteLength);
  }
  const blob = new Blob(chunks, { type });
  if (track.size && blob.size !== track.size) {
    throw new Error(`Файл завантажився не повністю (${fmtMB(blob.size)} з ${fmtMB(track.size)}). Спробуй ще раз.`);
  }
  return blob;
}

/* ================= Синхронізація ================= */
function setStatus(text, kind = '') {
  const el = $('syncStatus');
  el.textContent = text;
  el.className = 'status ' + (kind || 'muted');
}
function setProgress(frac) {
  $('progress').hidden = frac == null;
  $('progressBar').style.width = Math.round((frac || 0) * 100) + '%';
}

async function requestWakeLock() {
  try { return await navigator.wakeLock.request('screen'); } catch (_) { return null; }
}

function preflight() {
  if (!apiKey()) { setStatus('Не вставлено API-ключ у файл config.js (див. інструкцію).', 'err'); return false; }
  if (!state.folderId) { openSettings(); return false; }
  if (!navigator.onLine) { setStatus('Немає інтернету. Вимкни авіарежим, щоб завантажити.', 'err'); return false; }
  return true;
}

const allTracks = () => (state.library ? state.library.folders.flatMap((f) => f.tracks) : []);
const isDownloaded = (t) => !!state.files[t.id];
const isFresh = (t) => state.files[t.id] === t.modifiedTime;

function summaryStatus() {
  const all = allTracks();
  if (!all.length) return;
  const have = all.filter(isDownloaded).length;
  const n = all.length, w = (n % 10 === 1 && n % 100 !== 11) ? 'трек' : ([2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)) ? 'треки' : 'треків';
  if (have === n) setStatus(`Усі ${n} ${w} на телефоні ✓ Можна вмикати авіарежим.`, 'ok');
  else setStatus(`На телефоні ${have} з ${all.length} треків. Натисни ↓ біля треку або «Завантажити все».`);
}

// Отримати лише список треків з Drive (без завантаження аудіо)
async function refreshLibrary() {
  const lib = await buildLibrary(state.folderId);
  const all = lib.folders.flatMap((f) => f.tracks);
  if (!all.length) throw new Error('У папці не знайдено аудіофайлів.');
  state.library = lib;
  await kvSet('library', lib);
  if (state.tab >= lib.folders.length) state.tab = 0;

  // Прибрати з телефону треки, яких більше немає на Drive
  const keep = new Set(all.map((t) => t.id));
  for (const id of Object.keys(state.files)) {
    if (!keep.has(id) && !(state.current && state.current.track.id === id)) {
      await audioDelete(id);
      delete state.files[id];
    }
  }
  await kvSet('files', state.files);
  render();
  return all;
}

async function updateList() {
  if (state.syncing || !preflight()) return;
  state.syncing = true;
  setButtons(true);
  try {
    setStatus('Отримую список треків…');
    await refreshLibrary();
    summaryStatus();
  } catch (e) {
    console.error(e);
    setStatus(e.message || String(e), 'err');
  } finally {
    state.syncing = false;
    setButtons(false);
  }
}

// Завантаження одного треку. Повторний виклик для того ж треку чекає вже запущене завантаження.
const downloads = new Map(); // id -> { promise, loaded, pct, listeners }
function ensureDownloaded(t, onBytes) {
  if (isFresh(t)) return Promise.resolve();
  let entry = downloads.get(t.id);
  if (entry) {
    if (onBytes) entry.listeners.push(onBytes);
    return entry.promise;
  }
  entry = { loaded: 0, pct: 0, listeners: onBytes ? [onBytes] : [] };
  downloads.set(t.id, entry);
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (_) { /* ignore */ }
  entry.promise = (async () => {
    try {
      const blob = await downloadTrack(t, (n) => {
        entry.loaded += n;
        entry.listeners.forEach((fn) => fn(n));
        const pct = t.size ? Math.min(99, Math.floor((entry.loaded / t.size) * 100)) : 0;
        if (pct !== entry.pct) { entry.pct = pct; updateTrackRow(t.id); }
      });
      await audioPut(t.id, blob);
      state.files[t.id] = t.modifiedTime;
      await kvSet('files', state.files);
    } catch (e) {
      if (e && e.name === 'QuotaExceededError') throw new Error('На телефоні не вистачає місця.');
      throw e;
    } finally {
      downloads.delete(t.id);
      updateTrackRow(t.id);
    }
  })();
  updateTrackRow(t.id);
  return entry.promise;
}

async function downloadOne(t) {
  if (!preflight()) return;
  try {
    await ensureDownloaded(t);
    if (!state.syncing) summaryStatus();
  } catch (e) {
    console.error(e);
    setStatus(`Не вдалося завантажити «${t.name}». ${e.message || e}`, 'err');
  }
}

function setButtons(busy) {
  $('syncBtn').disabled = busy;
  $('refreshBtn').disabled = busy;
}

// «Завантажити все» — тільки вручну
async function sync() {
  if (state.syncing || !preflight()) return;
  state.syncing = true;
  setButtons(true);
  $('syncBtn').textContent = 'Завантаження…';
  const lock = await requestWakeLock();

  let failed = 0;
  let lastError = null;
  try {
    setStatus('Отримую список треків…');
    setProgress(0);
    const all = await refreshLibrary();
    const todo = all.filter((t) => !isFresh(t));
    const totalBytes = todo.reduce((s, t) => s + t.size, 0) || 1;
    let doneBytes = 0;

    for (let i = 0; i < todo.length; i++) {
      const t = todo[i];
      setStatus(`Завантажую ${i + 1} з ${todo.length}: ${t.name}`);
      let fileBytes = 0;
      try {
        await ensureDownloaded(t, (n) => {
          fileBytes += n;
          setProgress(Math.min(1, (doneBytes + fileBytes) / totalBytes));
        });
      } catch (e) {
        failed++;
        lastError = e;
        console.error('Помилка завантаження', t.name, e);
        if (/місця/.test(e.message || '')) throw e;
      }
      doneBytes += t.size;
      setProgress(Math.min(1, doneBytes / totalBytes));
    }

    setProgress(null);
    if (failed) {
      setStatus(`Не вдалося завантажити ${failed} трек(и). Спробуй ще раз.\n${lastError ? lastError.message : ''}`, 'err');
    } else {
      summaryStatus();
    }
  } catch (e) {
    console.error(e);
    setProgress(null);
    setStatus(e.message || String(e), 'err');
  } finally {
    state.syncing = false;
    setButtons(false);
    $('syncBtn').textContent = 'Завантажити все';
    if (lock) lock.release().catch(() => {});
  }
}

/* ================= Відображення ================= */
function render() {
  $('setupCard').hidden = !!state.folderId;
  $('syncCard').hidden = !state.folderId;

  const lib = state.library;
  const tabs = $('tabs');
  const list = $('trackList');
  const empty = $('emptyMsg');
  list.innerHTML = '';
  tabs.innerHTML = '';

  if (!state.folderId) { tabs.hidden = true; empty.hidden = true; return; }
  if (!lib || !lib.folders.length) {
    tabs.hidden = true;
    empty.hidden = false;
    empty.textContent = 'Натисни «Оновити список», щоб побачити медитації з Google Drive.';
    return;
  }
  empty.hidden = true;

  tabs.hidden = lib.folders.length < 2;
  lib.folders.forEach((f, i) => {
    const b = document.createElement('button');
    b.className = 'tab' + (i === state.tab ? ' active' : '');
    b.textContent = f.name;
    b.onclick = () => { state.tab = i; kvSet('tab', i); render(); };
    tabs.appendChild(b);
  });

  const folder = lib.folders[state.tab] || lib.folders[0];
  for (const t of folder.tracks) list.appendChild(trackRow(t, folder.name));
}

const ICON_DL = '<svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M11 4h2v9.17l3.59-3.58L18 11l-6 6-6-6 1.41-1.41L11 13.17zM5 19h14v2H5z"/></svg>';
const ICON_OK = '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>';

function trackRow(t, folderName) {
  const li = document.createElement('li');
  li.className = 'track';
  li.dataset.id = t.id;
  li.innerHTML = `
    <div class="dot"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M8 5v14l11-7z"/></svg></div>
    <div class="info"><div class="name"></div><div class="meta"></div></div>
    <button class="dl" type="button"></button>`;
  li.querySelector('.name').textContent = t.name;
  li.onclick = () => playTrack(t, folderName);
  li.querySelector('.dl').onclick = (e) => {
    e.stopPropagation();
    if (!isFresh(t) && !downloads.has(t.id)) downloadOne(t);
  };
  paintRow(li, t);
  return li;
}

function paintRow(li, t) {
  const have = isDownloaded(t);
  const dl = downloads.get(t.id);
  const playing = state.current && state.current.track.id === t.id;
  li.classList.toggle('missing', !have && !dl);
  li.classList.toggle('playing', !!playing);
  let meta = t.size ? fmtMB(t.size) : '';
  if (dl) meta += ` · завантаження ${dl.pct}%`;
  else if (!have) meta += ' · не завантажено';
  else if (!isFresh(t)) meta += ' · є новіша версія';
  li.querySelector('.meta').textContent = meta;

  const btn = li.querySelector('.dl');
  btn.className = 'dl';
  if (dl) {
    btn.classList.add('busy');
    btn.innerHTML = `<span class="ring" style="--p:${dl.pct}"></span>`;
    btn.setAttribute('aria-label', `Завантаження ${dl.pct}%`);
  } else if (isFresh(t)) {
    btn.classList.add('done');
    btn.innerHTML = ICON_OK;
    btn.setAttribute('aria-label', 'Завантажено');
  } else {
    btn.innerHTML = ICON_DL;
    btn.setAttribute('aria-label', 'Завантажити');
  }
}

function updateTrackRow(id) {
  const li = document.querySelector(`.track[data-id="${CSS.escape(id)}"]`);
  if (!li || !state.library) return;
  const t = state.library.folders.flatMap((f) => f.tracks).find((x) => x.id === id);
  if (t) paintRow(li, t);
}

/* ================= Плеєр ================= */
const audio = $('audio');

// Коротка тиша: айфон дозволяє запускати звук лише після дотику, тож «розблоковуємо»
// аудіо одразу при натисканні, а справжній трек вмикаємо, коли він завантажиться.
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
  if (audio.src) return; // елемент уже грав після дотику
  audio.src = silentWav();
  audio.play().then(() => audio.pause()).catch(() => {});
}

let pendingPlay = null;
async function playTrack(t, folderName) {
  if (state.current && state.current.track.id === t.id) { togglePlay(); return; }
  if (!isDownloaded(t)) {
    if (!preflight()) return;
    unlockAudio(); // має виконатися одразу, у момент дотику
    pendingPlay = t.id;
    setStatus(`Завантажую «${t.name}»… Трек увімкнеться автоматично.`);
    try {
      await ensureDownloaded(t);
    } catch (e) {
      console.error(e);
      setStatus(`Не вдалося завантажити «${t.name}». ${e.message || e}`, 'err');
      return;
    }
    if (pendingPlay !== t.id) return; // за цей час обрали інший трек
    if (!state.syncing) summaryStatus();
  }
  pendingPlay = t.id;
  const blob = await audioGet(t.id);
  if (!blob) {
    setStatus(`«${t.name}» не знайдено на телефоні. Спробуй завантажити ще раз.`, 'err');
    return;
  }
  if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
  state.objectUrl = URL.createObjectURL(blob);
  state.current = { track: t, folderName };
  audio.src = state.objectUrl;
  $('nowTitle').textContent = t.name;
  $('nowFolder').textContent = folderName;
  $('player').hidden = false;
  document.body.classList.add('has-player');
  setupMediaSession(t, folderName);
  document.querySelectorAll('.track').forEach((li) => li.classList.toggle('playing', li.dataset.id === t.id));
  try {
    await audio.play();
  } catch (e) {
    console.warn(e);
    updatePlayUi(); // якщо айфон не дав запустити автоматично — достатньо натиснути ▶
  }
}

function togglePlay() {
  if (!audio.src) return;
  if (audio.paused) audio.play().catch(() => {}); else audio.pause();
}
function skip(sec) {
  if (!audio.src) return;
  audio.currentTime = Math.max(0, Math.min((audio.duration || 0), audio.currentTime + sec));
}

function updatePlayUi() {
  const paused = audio.paused;
  $('playIcon').style.display = paused ? '' : 'none';
  $('pauseIcon').style.display = paused ? 'none' : '';
  $('playBtn').setAttribute('aria-label', paused ? 'Відтворити' : 'Пауза');
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = paused ? 'paused' : 'playing';
}

let seeking = false;
function updateTime() {
  const d = audio.duration;
  $('durTime').textContent = fmtTime(d);
  $('curTime').textContent = fmtTime(audio.currentTime);
  if (!seeking) {
    $('seek').max = isFinite(d) ? Math.floor(d) : 0;
    $('seek').value = Math.floor(audio.currentTime);
  }
}
function updatePositionState() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  const d = audio.duration;
  if (!isFinite(d) || d <= 0) return;
  try {
    navigator.mediaSession.setPositionState({ duration: d, position: Math.min(audio.currentTime, d), playbackRate: audio.playbackRate || 1 });
  } catch (_) { /* ignore */ }
}

function setupMediaSession(t, folderName) {
  if (!('mediaSession' in navigator)) return;
  const icon = new URL('icons/icon-512.png', location.href).href;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.name, artist: folderName, album: 'Медитації',
    artwork: [{ src: icon, sizes: '512x512', type: 'image/png' }],
  });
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
audio.addEventListener('ended', updatePlayUi);
audio.addEventListener('timeupdate', updateTime);
audio.addEventListener('loadedmetadata', () => { updateTime(); updatePositionState(); });
audio.addEventListener('seeked', updatePositionState);
audio.addEventListener('error', () => setStatus('Не вдалося відтворити файл. Можливо, формат не підтримується айфоном.', 'err'));

$('playBtn').onclick = togglePlay;
$('backBtn').onclick = () => skip(-15);
$('fwdBtn').onclick = () => skip(15);
$('seek').addEventListener('input', () => { seeking = true; $('curTime').textContent = fmtTime(+$('seek').value); });
$('seek').addEventListener('change', () => { audio.currentTime = +$('seek').value; seeking = false; });

/* ================= Налаштування ================= */
async function saveFolder(input, errEl) {
  const id = parseFolderId(input.value);
  if (!id) {
    errEl.textContent = 'Не схоже на посилання на папку Google Drive. Воно має містити «/folders/…».';
    errEl.hidden = false;
    return false;
  }
  errEl.hidden = true;
  const changed = id !== state.folderId;
  state.folderId = id;
  await kvSet('folderId', id);
  if (changed) {
    state.library = null;
    state.tab = 0;
    await kvSet('library', null);
  }
  render();
  return changed;
}

async function updateStorageInfo() {
  const n = Object.keys(state.files).length;
  let text = `Треків: ${n}`;
  try {
    const est = await navigator.storage.estimate();
    text += ` · зайнято ${fmtMB(est.usage || 0)}`;
  } catch (_) { /* ignore */ }
  try {
    if (navigator.storage.persisted && await navigator.storage.persisted()) text += ' · захищено від очищення';
  } catch (_) { /* ignore */ }
  $('storageInfo').textContent = text;
}

function openSettings() {
  $('folderInput').value = state.folderId ? `https://drive.google.com/drive/folders/${state.folderId}` : '';
  $('folderError').hidden = true;
  updateStorageInfo();
  $('settings').showModal();
}

$('settingsBtn').onclick = openSettings;
$('setupSave').onclick = async () => {
  if (await saveFolder($('setupInput'), $('setupError'))) updateList();
};
$('folderSave').onclick = async () => {
  const changed = await saveFolder($('folderInput'), $('folderError'));
  if ($('folderError').hidden) {
    $('settings').close();
    if (changed) updateList();
  }
};
$('clearBtn').onclick = async () => {
  if (!confirm('Видалити всі завантажені треки з телефону? Їх можна буде завантажити знову.')) return;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  state.current = null;
  $('player').hidden = true;
  document.body.classList.remove('has-player');
  await audioClear();
  state.files = {};
  await kvSet('files', state.files);
  updateStorageInfo();
  render();
  summaryStatus();
};
$('syncBtn').onclick = sync;
$('refreshBtn').onclick = updateList;

/* ================= Старт ================= */
(async function init() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (ios && navigator.standalone === false) $('installHint').hidden = false;

  try {
    state.folderId = (await kvGet('folderId')) || null;
    state.library = (await kvGet('library')) || null;
    state.files = (await kvGet('files')) || {};
    state.tab = (await kvGet('tab')) || 0;
    if (state.library && state.tab >= state.library.folders.length) state.tab = 0;
  } catch (e) {
    console.error(e);
  }
  render();
  summaryStatus();
  if (!apiKey()) setStatus('Не вставлено API-ключ у файл config.js (див. інструкцію).', 'err');

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  }
})();
