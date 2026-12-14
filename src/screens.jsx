import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import * as C from './core.js';
import * as P from './player.js';
import { Icon } from './icons.jsx';
import * as T from './timer.js';
import { itemV, textV, listV, spring, SwapIcon, AnimatedNumber, Segmented, ask } from './ui.jsx';

const { state } = C;
const soft2 = { type: 'spring', stiffness: 120, damping: 24 };

const Title = ({ children, sub }) => (
  <motion.div variants={textV} className="large-title">
    <h1>{children}</h1>
    <AnimatePresence mode="wait" initial={false}>
      {sub && <motion.p key={sub} className="subtitle" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }}>{sub}</motion.p>}
    </AnimatePresence>
  </motion.div>
);

/* ================= Аудіо ================= */
export function Audio() {
  const lib = state.library;
  const all = C.allTracks();
  const have = all.filter(C.isDownloaded).length;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const showHint = ios && navigator.standalone === false && !state.hintClosed;
  const fi = lib && lib.folders.length ? Math.min(state.tab, lib.folders.length - 1) : 0;
  const folder = lib && lib.folders[fi];

  return <>
    <Title sub={all.length ? `${all.length} ${C.tracksWord(all.length)} · ${have} на телефоні` : ''}>Медитація</Title>

    {showHint && <motion.div variants={itemV} className="card glass hint">
      <p>Щоб треки зберігались надійно, додай плеєр на початковий екран: <b>Поділитися</b> → <b>На початковий екран</b>.</p>
      <button className="hint-x" onClick={C.closeHint} aria-label="Сховати"><Icon n="x" /></button>
    </motion.div>}

    {!state.folderId && <Setup />}

    {state.folderId && (!lib || !lib.folders.length) &&
      <motion.p variants={itemV} className="empty">Список медитацій завантажиться сам, щойно зʼявиться інтернет. Або: Налаштування → Оновити зараз.</motion.p>}

    {folder && <>
      {lib.folders.length > 1 && <motion.div variants={itemV}>
        <Segmented id="folders" items={lib.folders.map((f) => f.name)} value={fi} onChange={C.setTab} />
      </motion.div>}
      <motion.div variants={itemV}>
        <ul className="list glass">
          {folder.tracks.map((t, i) => <TrackRow key={t.id} t={t} folder={folder.name} fi={fi} i={i} />)}
        </ul>
      </motion.div>
    </>}
  </>;
}

function Setup() {
  const [v, setV] = useState('');
  return (
    <motion.div variants={itemV} className="card glass setup">
      <div className="setup-icon"><Icon n="cloud" /></div>
      <h2>Підключи папку</h2>
      <p>Встав посилання на папку Google Drive з медитаціями (доступ «Усі, хто має посилання»).</p>
      <input className="field" type="url" inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false}
        placeholder="https://drive.google.com/drive/folders/…" value={v} onChange={(e) => setV(e.target.value)} />
      <motion.button className="btn-primary" whileTap={{ scale: 0.97 }} transition={spring} onClick={() => C.saveFolder(v)}>Підключити</motion.button>
    </motion.div>
  );
}

function TrackRow({ t, folder, fi, i }) {
  const have = C.isDownloaded(t), fresh = C.isFresh(t);
  const dl = C.downloads.get(t.id);
  const cur = state.current && state.current.track.id === t.id;
  const parts = [];
  if (state.durations[t.id]) parts.push(C.fmtDur(state.durations[t.id]));
  if (dl) parts.push(`завантаження ${dl.pct}%`);
  else if (!have) parts.push(C.fmtBytes(t.size));
  else if (!fresh) parts.push('є новіша версія');
  else if (!parts.length) parts.push(C.fmtBytes(t.size));
  const name = C.displayName(t.name);
  const play = () => P.playTrack(t, folder, fi);
  const onDl = (e) => {
    e.stopPropagation();
    if (dl) C.cancelDownload(t.id);
    else if (!fresh) C.downloadOne(t);
  };
  return (
    <motion.li initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ ...soft2, delay: Math.min(i, 12) * 0.025 }} className={'track' + (cur ? ' playing' : '') + (cur && state.paused ? ' paused' : '') + (!have && !dl ? ' missing' : '')}
      onClick={play} whileTap={{ scale: 0.985 }}>
      <div className="art art-sm" aria-hidden="true">
        <AnimatePresence initial={false} mode="popLayout">
          {cur
            ? <motion.div key="eq" className="eq" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} transition={spring}><i /><i /><i /></motion.div>
            : <motion.span key="num" className="num" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} transition={spring}>{C.trackNum(t.name)}</motion.span>}
        </AnimatePresence>
      </div>
      <div className="info" role="button" tabIndex={0}
        aria-label={`${name}, ${parts.join(', ')}${cur ? (state.paused ? ', на паузі' : ', зараз грає') : ''}`}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(); } }}>
        <div className="name">{name}</div>
        <div className="meta">{parts.join(' · ')}</div>
      </div>
      <motion.button className={'dl' + (dl ? ' busy' : fresh ? ' done' : '')} type="button" onClick={onDl} whileTap={{ scale: 0.82 }} transition={spring}
        aria-label={dl ? `Завантаження ${dl.pct}%. Натисни, щоб скасувати` : fresh ? 'Завантажено' : 'Завантажити'}>
        <AnimatePresence mode="popLayout" initial={false}>
          {dl
            ? <motion.span key="ring" className="swap" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }} transition={spring}>
                <Ring pct={dl.pct} /><Icon n="stop" className="stop" />
              </motion.span>
            : <motion.span key={fresh ? 'done' : 'down'} className="swap" initial={{ scale: 0.4, opacity: 0, rotate: fresh ? -90 : 0 }} animate={{ scale: 1, opacity: 1, rotate: 0 }}
                exit={{ scale: 0.4, opacity: 0, transition: { duration: 0.1 } }} transition={{ type: 'spring', stiffness: 500, damping: 20 }}>
                <Icon n={fresh ? 'done' : 'down'} />
              </motion.span>}
        </AnimatePresence>
      </motion.button>
    </motion.li>
  );
}

// Кільце прогресу завантаження: плавно доростає до нового відсотка
const Ring = ({ pct }) => (
  <svg className="ring" viewBox="0 0 26 26" aria-hidden="true">
    <circle cx="13" cy="13" r="11.2" className="ring-bg" />
    <motion.circle cx="13" cy="13" r="11.2" className="ring-fg" initial={false} animate={{ pathLength: Math.max(0.02, pct / 100) }} transition={soft2} />
  </svg>
);

/* ================= Зображення ================= */
export function Images({ openViewer }) {
  const groups = (state.library && state.library.imageGroups) || [];
  const n = C.allImages().length;
  let idx = 0;
  return <>
    <Title sub={n ? `${n} ${C.imagesWord(n)}` : ''}>Зображення</Title>
    {!n && <motion.p variants={textV} className="empty">{state.folderId ? 'Зображень поки немає. Додай папку з ними в Google Drive.' : 'Спершу підключи папку в налаштуваннях.'}</motion.p>}
    {groups.map((g) => (
      <motion.div key={g.name} variants={itemV}>
        {groups.length > 1 && <h2 className="gal-title">{g.name}</h2>}
        <motion.div className="grid" variants={listV} initial="hidden" animate="show">
          {g.images.map((im) => { const i = idx++; return <Tile key={im.id} im={im} onOpen={(el) => openViewer(i, el)} />; })}
        </motion.div>
      </motion.div>
    ))}
  </>;
}

// Плитки спокійно проявляються одна за одною, без пружини й масштабу (раніше це виглядало як тремтіння)
const tileV = {
  hidden: { opacity: 0, y: 6 },
  show: { opacity: 1, y: 0, transition: { duration: 0.32, ease: [0.25, 0.1, 0.25, 1] } },
};
function Tile({ im, onOpen }) {
  const [url, setUrl] = useState(() => C.cachedImageUrl(im));
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { let on = true; C.imageUrl(im).then((u) => on && setUrl(u)).catch(() => {}); return () => { on = false; }; }, [im.id, im.modifiedTime]);
  return (
    <motion.button variants={tileV}
      className={'tile' + (!loaded && url !== null ? ' loading' : '')} aria-label={im.name}
      whileTap={{ scale: 0.96, transition: { duration: 0.12 } }} onClick={(e) => onOpen(e.currentTarget.querySelector('img'))}>
      {url && <img src={url} alt={im.name} className={loaded ? 'loaded' : ''} ref={(el) => { if (el && el.complete && el.naturalWidth && !loaded) setLoaded(true); }} onLoad={() => setLoaded(true)} draggable={false} />}
    </motion.button>
  );
}

/* ================= Налаштування ================= */
export function Settings() {
  const all = C.allTracks();
  const have = all.filter(C.isDownloaded);
  const total = all.reduce((s, t) => s + t.size, 0);
  const got = have.reduce((s, t) => s + t.size, 0);
  const b = state.bulk;
  const [folder, setFolder] = useState(state.folderId ? `https://drive.google.com/drive/folders/${state.folderId}` : '');
  const [store, setStore] = useState({ used: '—', persist: '—' });
  useEffect(() => {
    (async () => {
      const s = {};
      try { s.used = C.fmtBytes((await navigator.storage.estimate()).usage || 0); } catch (_) { s.used = '—'; }
      try { s.persist = (navigator.storage.persisted && await navigator.storage.persisted()) ? 'Увімкнено' : 'Вимкнено'; } catch (_) { s.persist = '—'; }
      setStore(s);
    })();
  }, [have.length]);

  const clear = async () => {
    const n = Object.keys(state.files).length;
    if (!n) { C.toast('На телефоні немає завантажених треків'); return; }
    if (!await ask('Видалити завантажене?', `${n} ${C.tracksWord(n)} буде видалено з телефону. Завантажити знову можна будь-коли.`)) return;
    P.stopPlayback();
    await C.clearDownloads();
    C.toast('Завантажене видалено');
  };
  const when = (() => {
    const t = state.lastSync;
    if (!t) return '';
    const d = new Date(t), hm = d.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? `сьогодні о ${hm}` : d.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' }) + ` о ${hm}`;
  })();
  const pct = total ? (got / total) * 100 : 0;
  const sizeName = (P.SIZES.find(([k]) => k === state.textSize) || P.SIZES[0])[1];

  return <>
    <Title>Налаштування</Title>

    <Group label="Оформлення">
      {Object.entries(P.THEMES).map(([key, th]) => (
        <motion.button key={key} className={'row choice' + (state.theme === key ? ' active' : '')} aria-pressed={state.theme === key}
          onClick={() => P.applyTheme(key)} whileTap={{ backgroundColor: 'rgba(255,255,255,.06)' }}>
          <span className="sw" style={{ background: th.sw }} /><span className="lbl">{th.name}</span>
          <AnimatePresence>{state.theme === key && <motion.span key="ck" className="ck" initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 20 }}><Icon n="check" /></motion.span>}</AnimatePresence>
        </motion.button>
      ))}
      <div className="row slider-row">
        <div className="slider-head"><span>Затемнення панелей</span><span className="muted">{state.shade}%</span></div>
        <input className="slider" type="range" min="0" max="100" step="1" aria-label="Затемнення панелей"
          value={state.shade} style={{ '--v': state.shade + '%' }} onChange={(e) => P.applyShade(+e.target.value, true)} />
        <div className="slider-ends"><span>Скло</span><span>Темні</span></div>
      </div>
      <div className="row slider-row">
        <div className="slider-head"><span>Розмір тексту</span><span className="muted">{sizeName}</span></div>
        <div className="size-pick" role="radiogroup" aria-label="Розмір тексту">
          {P.SIZES.map(([k, name, px]) => (
            <motion.button key={k} type="button" role="radio" aria-checked={state.textSize === k} aria-label={name} style={{ '--a': px + 'px' }}
              whileTap={{ scale: 0.92 }} transition={spring} onClick={() => P.applyTextSize(k, true)}>
              {state.textSize === k && <motion.span layoutId="size-pill" className="size-pill" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
              <span className="size-a">{k === 'system' ? 'Авто' : 'А'}</span>
            </motion.button>
          ))}
        </div>
      </div>
    </Group>

    <Group label="Аудіо на телефоні" foot="Завантажені треки грають без інтернету. Окремий трек можна завантажити стрілочкою в списку.">
      <div className="row stat">
        <div className="stat-line">
          <span>{all.length ? <><AnimatedNumber value={have.length} /> з {all.length} {C.plural(all.length, 'треку', 'треків', 'треків')}</> : 'Список ще не отримано'}</span>
          <span className="muted">{all.length ? `${C.fmtBytes(got)} з ${C.fmtBytes(total)}` : ''}</span>
        </div>
        <div className="meter"><motion.div className="meter-fill" initial={{ width: 0 }} animate={{ width: pct + '%' }} transition={{ type: 'spring', stiffness: 120, damping: 22 }} /></div>
      </div>
      <ActionRow icon={!b ? 'cloud' : b.paused ? 'play' : 'pause'} className="accent" disabled={!all.length} onClick={C.downloadAll}>
        {!b ? 'Завантажити все' : b.paused ? `Продовжити · ${b.done} з ${b.total}` : `Пауза · ${b.done} з ${b.total}`}
      </ActionRow>
      <ActionRow icon="trash" className="danger" disabled={!have.length || !!(b && b.running)} onClick={clear}>Видалити завантажене</ActionRow>
    </Group>

    <Group label="Google Drive" foot="Список треків і зображень оновлюється сам, коли відкриваєш застосунок з інтернетом.">
      <div className="row"><input className="field bare" type="url" inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false}
        placeholder="Посилання на папку" value={folder} onChange={(e) => setFolder(e.target.value)} /></div>
      <ActionRow className="accent" onClick={() => C.saveFolder(folder)}>Зберегти посилання</ActionRow>
      <motion.button className="row action kv" disabled={!state.folderId} onClick={C.sync} whileTap={{ backgroundColor: 'rgba(255,255,255,.06)' }}>
        <span className="sync-lbl"><span className={state.syncing ? 'spin' : ''} style={{ display: 'grid' }}><Icon n="sync" className="sync-ic" /></span>Оновити зараз</span>
        <span className="muted">{when}</span>
      </motion.button>
    </Group>

    <Group label="Таймер" foot="Усі пресети таймера повернуться до початкових: назви, порядок, дзвони й музика. Пресети, створені вручну, буде видалено.">
      <ActionRow icon="repeat" className="danger" onClick={async () => {
        if (!await ask('Скинути пресети таймера?', 'Усі зміни в пресетах буде втрачено.', 'Скинути')) return;
        T.resetAll(); C.toast('Пресети таймера скинуто до початкових', 'ok');
      }}>Скинути пресети таймера до початкових</ActionRow>
    </Group>

    <Group label="Пам'ять">
      <div className="row kv"><span>Зайнято на телефоні</span><span className="muted">{store.used}</span></div>
      <div className="row kv"><span>Захист від очищення</span><span className="muted">{store.persist}</span></div>
      <div className="row kv"><span>Версія</span><span className="muted">{C.VERSION}</span></div>
    </Group>
  </>;
}

const Group = ({ label, foot, children }) => (
  <motion.div variants={itemV}>
    <h3 className="group-label">{label}</h3>
    <div className="group glass">{children}</div>
    {foot && <p className="group-foot">{foot}</p>}
  </motion.div>
);

const ActionRow = ({ icon, className = '', children, ...p }) => (
  <motion.button className={'row action ' + className} whileTap={p.disabled ? undefined : { backgroundColor: 'rgba(255,255,255,.06)' }} {...p}>
    {icon && <SwapIcon n={icon} />}<span>{children}</span>
  </motion.button>
);
