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

async function downloadTrack(track, onBytes) {
  const url = `${DRIVE}/${encodeURIComponent(track.id)}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(apiKey())}`;
  const res = await fetch(url);
  if (!res.ok) throw await driveError(res);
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
  return new Blob(chunks, { type });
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

async function sync() {
  if (state.syncing) return;
  if (!apiKey()) { setStatus('Не вставлено API-ключ у файл config.js (див. інструкцію).', 'err'); return; }
  if (!state.folderId) { openSettings(); return; }
  if (!navigator.onLine) { setStatus('Немає інтернету. Вимкни авіарежим для синхронізації.', 'err'); return; }

  state.syncing = true;
  $('syncBtn').disabled = true;
  $('syncBtn').textContent = 'Синхронізація…';
  const lock = await requestWakeLock();
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (_) { /* ignore */ }

  let failed = 0;
  let lastError = null;
  try {
    setStatus('Отримую список треків…');
    setProgress(0);
    const lib = await buildLibrary(state.folderId);
    const all = lib.folders.flatMap((f) => f.tracks);
    if (!all.length) throw new Error('У папці не знайдено аудіофайлів.');

    state.library = lib;
    await kvSet('library', lib);
    if (state.tab >= lib.folders.length) state.tab = 0;
    render();

    const todo = all.filter((t) => state.files[t.id] !== t.modifiedTime);
    const totalBytes = todo.reduce((s, t) => s + t.size, 0) || 1;
    let doneBytes = 0;

    for (let i = 0; i < todo.length; i++) {
      const t = todo[i];
      const label = `Завантажую ${i + 1} з ${todo.length}: ${t.name}`;
      setStatus(label);
      let fileBytes = 0;
      try {
        const blob = await downloadTrack(t, (n) => {
          fileBytes += n;
          setProgress(Math.min(1, (doneBytes + fileBytes) / totalBytes));
        });
        await audioPut(t.id, blob);
        state.files[t.id] = t.modifiedTime;
        await kvSet('files', state.files);
        updateTrackRow(t.id);
      } catch (e) {
        failed++;
        lastError = e;
        console.error('Помилка завантаження', t.name, e);
        if (e && e.name === 'QuotaExceededError') {
          throw new Error('На телефоні не вистачає місця для всіх треків.');
        }
      }
      doneBytes += t.size;
    }

    // Прибрати треки, яких більше немає на Drive
    const keep = new Set(all.map((t) => t.id));
    for (const id of Object.keys(state.files)) {
      if (!keep.has(id) && !(state.current && state.current.track.id === id)) {
        await audioDelete(id);
        delete state.files[id];
      }
    }
    await kvSet('files', state.files);

    setProgress(null);
    if (failed) {
      setStatus(`Не вдалося завантажити ${failed} трек(и). Спробуй ще раз.\n${lastError ? lastError.message : ''}`, 'err');
    } else {
      setStatus(`Готово ✓ Усі ${all.length} треків на телефоні. Можна вмикати авіарежим.`, 'ok');
    }
  } catch (e) {
    console.error(e);
    setProgress(null);
    setStatus(e.message || String(e), 'err');
  } finally {
    state.syncing = false;
    $('syncBtn').disabled = false;
    $('syncBtn').textContent = 'Синхронізувати';
    if (lock) lock.release().catch(() => {});
    render();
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
    empty.textContent = 'Натисни «Синхронізувати», щоб завантажити медитації на телефон.';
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

function trackRow(t, folderName) {
  const li = document.createElement('li');
  li.className = 'track';
  li.dataset.id = t.id;
  li.innerHTML = `
    <div class="dot"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M8 5v14l11-7z"/></svg></div>
    <div class="info"><div class="name"></div><div class="meta"></div></div>`;
  li.querySelector('.name').textContent = t.name;
  li.onclick = () => playTrack(t, folderName);
  paintRow(li, t);
  return li;
}

function paintRow(li, t) {
  const have = !!state.files[t.id];
  const playing = state.current && state.current.track.id === t.id;
  li.classList.toggle('missing', !have);
  li.classList.toggle('playing', !!playing);
  li.querySelector('.meta').textContent = (t.size ? fmtMB(t.size) : '') + (have ? '' : ' · не завантажено');
}

function updateTrackRow(id) {
  const li = document.querySelector(`.track[data-id="${CSS.escape(id)}"]`);
  if (!li || !state.library) return;
  const t = state.library.folders.flatMap((f) => f.tracks).find((x) => x.id === id);
  if (t) paintRow(li, t);
}

/* ================= Плеєр ================= */
const audio = $('audio');

async function playTrack(t, folderName) {
  if (state.current && state.current.track.id === t.id) { togglePlay(); return; }
  const blob = await audioGet(t.id);
  if (!blob) {
    setStatus(`«${t.name}» ще не завантажено. Натисни «Синхронізувати» (потрібен інтернет).`, 'err');
    $('syncCard').scrollIntoView({ behavior: 'smooth' });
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
  try { await audio.play(); } catch (e) { console.warn(e); }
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
  if (await saveFolder($('setupInput'), $('setupError'))) sync();
};
$('folderSave').onclick = async () => {
  const changed = await saveFolder($('folderInput'), $('folderError'));
  if ($('folderError').hidden) {
    $('settings').close();
    if (changed) sync();
  }
};
$('clearBtn').onclick = async () => {
  if (!confirm('Видалити всі завантажені треки з телефону? Їх можна буде завантажити знову через «Синхронізувати».')) return;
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
  setStatus('');
  render();
};
$('syncBtn').onclick = sync;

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
  if (!apiKey()) setStatus('Не вставлено API-ключ у файл config.js (див. інструкцію).', 'err');

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  }
})();
