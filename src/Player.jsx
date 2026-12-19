import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, animate, useTransform } from 'motion/react';
import { Glass } from 'glisse';
import * as C from './core.js';
import * as P from './player.js';
import { Icon } from './icons.jsx';
import { useTime, useDuration, spring, pop, SwapIcon } from './ui.jsx';

const { state } = C;

/* ---------- Перемотка смужкою ----------
   Позиція змінюється лише при русі пальця вбік (відносно місця дотику),
   тому випадковий дотик до смужки трек не перескакує. */
function useScrub(onPreview) {
  const st = useRef({ active: false, moved: false, x0: 0, t0: 0, t: 0, w: 1 });
  const [active, setActive] = useState(false);
  const handlers = {
    onPointerDown: (e) => {
      const d = P.getDuration();
      if (!state.current || !d) return;
      e.stopPropagation();
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      st.current = { active: true, moved: false, x0: e.clientX, t0: P.audio.currentTime, t: P.audio.currentTime, w: e.currentTarget.clientWidth };
    },
    onPointerMove: (e) => {
      const s = st.current;
      if (!s.active) return;
      const dx = e.clientX - s.x0;
      if (!s.moved) { if (Math.abs(dx) < 8) return; s.moved = true; setActive(true); }
      const d = P.getDuration();
      s.t = Math.max(0, Math.min(d - 0.5, s.t0 + (dx / s.w) * d));
      P.setPreview(s.t);
      if (onPreview) onPreview(s.t);
    },
    onPointerUp: () => finish(true),
    onPointerCancel: () => finish(false),
    onClick: (e) => e.stopPropagation(),
    onKeyDown: (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { P.skip(-15); e.preventDefault(); }
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { P.skip(15); e.preventDefault(); }
    },
  };
  function finish(commit) {
    const s = st.current;
    if (!s.active) return;
    s.active = false;
    if (s.moved) {
      if (commit) P.seekTo(s.t);
      P.setPreview(null);
      setActive(false);
      if (onPreview) onPreview(null);
    }
  }
  return [active, handlers];
}

function useProgress() {
  const t = useTime(), d = useDuration();
  return { t, d, p: d > 0 ? Math.min(100, (t / d) * 100) : 0 };
}
const sliderAria = (t, d) => ({
  role: 'slider', tabIndex: 0, 'aria-label': 'Перемотка', 'aria-valuemin': 0, 'aria-valuemax': Math.round(d || 0),
  'aria-valuenow': Math.round(t), 'aria-valuetext': `${C.fmtTime(t)} з ${C.fmtTime(d)}`,
});

/* ================= Міні-плеєр ================= */
export function Mini() {
  const cur = state.current;
  const [preview, setPreview] = useState(null);
  const [active, scrub] = useScrub(setPreview);
  const { t, d, p } = useProgress();
  return (
    <AnimatePresence>
      {cur && <motion.div key="mini" className="mini" data-theme="dark" initial={{ y: 220 }} animate={{ y: 0 }}
        exit={{ y: 220, transition: { duration: 0.3, ease: [0.4, 0, 1, 1] } }} transition={{ type: 'spring', stiffness: 300, damping: 30 }}>
        {/* Те саме скло, що й у панелей вкладок і папок. Лежить окремим шаром під вмістом */}
        <Glass className="mini-glass" aria-hidden="true" />
        <motion.button className="mini-main" onClick={P.openPlayer} aria-label="Відкрити плеєр" whileTap={{ scale: 0.98 }}>
          <MiniArt t={cur.track} />
          <div className="mini-text">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div key={cur.track.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={spring}>
                <div className="mini-title">{C.displayName(cur.track.name)}</div>
                <div className="mini-sub">{preview != null ? `${C.fmtTime(preview)} / ${C.fmtTime(d)}` : cur.folderName}</div>
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.button>
        <motion.button className="mini-play" onClick={P.togglePlay} aria-label={state.paused ? 'Відтворити' : 'Пауза'} whileTap={{ scale: 0.82 }} transition={spring}>
          <SwapIcon n={state.paused ? 'play' : 'pause'} />
        </motion.button>
        <div className={'mini-seek' + (active ? ' active' : '')} {...scrub} {...sliderAria(t, d)}>
          <div className="mini-progress"><div style={{ width: p + '%' }} /></div>
        </div>
      </motion.div>}
    </AnimatePresence>
  );
}

// Обкладинка в міні-плеєрі — те саме зображення, що й у великому плеєрі. Малюнок вписаний у коло цілком:
// масштаб береться від найдальшої від центру точки малюнка, а чорні поля картинки лишаються за колом
const MINI_ART = 44, MINI_ART_GAP = 2;
function fitCircle({ x0, x1, y0, y1, aspect, r }) {
  const S = (MINI_ART / 2 - MINI_ART_GAP) / r;
  return {
    backgroundSize: `auto ${S.toFixed(1)}px`,
    backgroundPosition: `${(MINI_ART / 2 - ((x0 + x1) / 2) * aspect * S).toFixed(1)}px ${(MINI_ART / 2 - ((y0 + y1) / 2) * S).toFixed(1)}px`,
  };
}
function MiniArt({ t }) {
  const im = C.playerImage();
  const [url, setUrl] = useState(() => C.cachedImageUrl(im));
  const [, measured] = useState(null);
  useEffect(() => { if (im) C.imageUrl(im).then(setUrl).catch(() => {}); }, [im && im.id]);
  useEffect(() => {
    if (!url || boxes.has(url)) return;
    let on = true;
    measureArt(url).catch(() => boxes.set(url, null)).then(() => { if (on) measured(url); });
    return () => { on = false; };
  }, [url]);
  const ready = !!url && boxes.has(url); // до вимірювання малюнок не показуємо, щоб він не стрибав
  const box = ready && boxes.get(url);
  return <div className={'art art-sm' + (ready ? ' has-img' : '')}
    style={ready ? { backgroundImage: `url("${url}")`, ...(box ? fitCircle(box) : { backgroundSize: 'contain' }) } : undefined}>
    <span className="num">{C.trackNum(t.name)}</span>
  </div>;
}

/* ================= Повноекранний плеєр ================= */
// Вписує малюнок повністю у вільне місце між верхом і панеллю керування.
// Межі малюнка (без чорного тла) міряються з самої картинки, тож підійде й інше зображення.
const boxes = new Map(); // url → межі малюнка
async function measureArt(url) {
  if (boxes.get(url)) return boxes.get(url);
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
  const aspect = im.naturalWidth / im.naturalHeight;
  let box;
  if (x1 < 0) box = { x0: 0, x1: 1, y0: 0, y1: 1, aspect, r: Math.hypot(aspect, 1) / 2 };
  else {
    // r — відстань від центру малюнка до його найдальшої точки, у частках висоти картинки
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    let far = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = (y * w + x) * 4;
      if (Math.max(d[i], d[i + 1], d[i + 2]) > 40) far = Math.max(far, Math.hypot(x - mx, y - my));
    }
    box = { x0: x0 / w, x1: (x1 + 1) / w, y0: y0 / h, y1: (y1 + 1) / h, aspect, r: (far + 0.5) / h };
  }
  boxes.set(url, box);
  return box;
}

export function Player({ sheetY }) {
  const cur = state.current;
  const open = state.playerOpen && !!cur;
  const root = useRef(null), inner = useRef(null), grab = useRef(null), panel = useRef(null), bg = useRef(null);
  const [art, setArt] = useState(null);   // { url, box }
  const [doneTop, setDoneTop] = useState(null);
  const { t, d, p } = useProgress();
  const [scrubbing, scrub] = useScrub();

  // Зображення плеєра (файл «1» з Диска)
  const im = C.playerImage();
  useEffect(() => {
    if (!im) { setArt(null); return; }
    let on = true;
    C.imageUrl(im).then(async (url) => {
      if (!url || !on) return;
      let box = null;
      try { box = await measureArt(url); } catch (_) { /* без вимірювання */ }
      if (on) setArt({ url, box });
    }).catch(() => {});
    return () => { on = false; };
  }, [im && im.id, im && im.modifiedTime]);

  const layout = () => {
    const el = bg.current;
    if (!el || !art || !art.box || !inner.current) return;
    const sheet = inner.current.getBoundingClientRect();
    const pan = panel.current.getBoundingClientRect();
    const g = grab.current.getBoundingClientRect();
    const top = g.bottom - sheet.top + 8;            // під смужкою-ручкою
    const bottom = pan.top - sheet.top - 22;         // з відступом над панеллю
    const boxH = bottom - top, boxW = sheet.width - 48;
    if (boxH < 80) return;
    const { x0, x1, y0, y1, aspect } = art.box;
    const S = Math.min(boxH / (y1 - y0), boxW / ((x1 - x0) * aspect));
    const ornH = (y1 - y0) * S;
    const left = sheet.width / 2 - ((x0 + x1) / 2) * aspect * S;
    const imgTop = top + (boxH - ornH) / 2 - y0 * S;
    el.style.backgroundSize = `auto ${S.toFixed(1)}px`;
    el.style.backgroundPosition = `${left.toFixed(1)}px ${imgTop.toFixed(1)}px`;
    el.style.setProperty('--art-cy', `${(top + boxH / 2).toFixed(1)}px`);
    setDoneTop(Math.max(100, (pan.top - sheet.top) / 2 - 10));
  };
  useLayoutEffect(layout, [art, open, cur && cur.track.id, state.textSize]);
  useEffect(() => {
    const on = () => requestAnimationFrame(layout);
    window.addEventListener('resize', on); window.addEventListener('textsize', on);
    return () => { window.removeEventListener('resize', on); window.removeEventListener('textsize', on); };
  });

  // Відкриття й закриття: пружина, що продовжує рух пальця з тією ж швидкістю
  // Згорнутий плеєр після анімації повністю ховається (gone): у застосунку з іконки iOS у першу мить запуску
  // повідомляє меншу висоту екрана, і без цього край плеєра міг визирати знизу поверх панелі вкладок.
  const [gone, setGone] = useState(true);
  useEffect(() => {
    const H = Math.max(window.innerHeight, document.documentElement.clientHeight, window.screen ? window.screen.height : 0);
    if (open) {
      setGone(false);
      if (sheetY.get() > H) sheetY.jump(H);
      animate(sheetY, 0, { type: 'spring', stiffness: 230, damping: 30, velocity: drag.current.v || 0 });
    } else {
      animate(sheetY, H, { type: 'spring', stiffness: 260, damping: 34, velocity: Math.max(0, drag.current.v || 0) })
        .then(() => { if (!state.playerOpen) setGone(true); });
    }
    drag.current.v = 0;
  }, [open]);

  // Згортання жестом униз з будь-якого місця, крім кнопок і смужки перемотки
  const drag = useRef({ y0: null, v: 0 });
  const [dragging, setDragging] = useState(false);
  const onDown = (e) => {
    if (!open || e.target.closest('button, input, .scrub')) return;
    sheetY.stop();
    drag.current = { y0: e.clientY - sheetY.get(), v: 0, id: e.pointerId };
    try { root.current.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    setDragging(true);
  };
  const onMove = (e) => {
    if (drag.current.y0 == null) return;
    sheetY.set(Math.max(0, e.clientY - drag.current.y0));
  };
  const onUp = () => {
    if (drag.current.y0 == null) return;
    drag.current.y0 = null;
    setDragging(false);
    const dy = sheetY.get(), v = sheetY.getVelocity();
    drag.current.v = v;
    if (dy > 140 || (v > 600 && dy > 40)) P.closePlayer();
    else { animate(sheetY, 0, { type: 'spring', stiffness: 230, damping: 30, velocity: v }); drag.current.v = 0; }
  };

  const wall = !!(art && art.url);
  const cls = 'player' + (open ? ' open' : '') + (gone && !open ? ' gone' : '') + (wall ? ' wall' : '') + (!state.paused ? ' playing' : '') + (state.finished ? ' finished' : '') + (dragging ? ' dragging' : '');
  return (
    <motion.div ref={root} className={cls} style={{ y: sheetY }} aria-hidden={!open}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div className="player-bg" ref={bg} style={wall ? { backgroundImage: `url("${art.url}")` } : undefined} />
      <div className="player-inner" ref={inner}>
        <button className="grabber" ref={grab} onClick={P.closePlayer} aria-label="Згорнути"><span /></button>
        <motion.button className="glass-btn player-x" onClick={P.closePlayer} aria-label="Закрити плеєр" whileTap={{ scale: 1.1 }} transition={spring}><Icon n="x" /></motion.button>
        {!wall && cur && <motion.div className="player-art art" animate={{ scale: state.paused ? 0.88 : 1 }} transition={{ type: 'spring', stiffness: 160, damping: 22 }}>
          <span className="num">{C.trackNum(cur.track.name)}</span>
        </motion.div>}
        <AnimatePresence>
          {state.finished && <motion.div key="done" className="player-done" style={{ top: doneTop || '42%' }} aria-live="polite"
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { duration: 2.2, delay: 1.8, ease: [0.32, 0.72, 0, 1] } }} exit={{ opacity: 0, transition: { duration: 0.3 } }}>
            <div className="done-title">Дякую за практику</div>
            <div className="orn-rule" aria-hidden="true" />
          </motion.div>}
        </AnimatePresence>
        <div className="player-panel glass" ref={panel}>
          <div className="player-meta">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div key={cur ? cur.track.id : 'none'} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={spring}>
                <div className="player-title">{cur ? C.displayName(cur.track.name) : ''}</div>
                <div className="player-sub">{cur ? cur.folderName : ''}</div>
              </motion.div>
            </AnimatePresence>
          </div>
          <div className={'scrub' + (scrubbing ? ' active' : '')} {...scrub} {...sliderAria(t, d)}>
            <div className="scrub-track"><div className="scrub-fill" style={{ width: p + '%' }} /></div>
          </div>
          <div className="times"><span>{C.fmtTime(t)}</span><span>−{C.fmtTime(d - t)}</span></div>
          <div className="controls">
            <motion.button className="ctl" onClick={() => P.skip(-15)} aria-label="Назад 15 секунд" whileTap={{ scale: 1.08, rotate: -18 }} transition={pop}><Icon n="back15" /></motion.button>
            <motion.button className="ctl ctl-play" onClick={P.togglePlay} aria-label={state.paused ? 'Відтворити' : 'Пауза'} whileTap={{ scale: 1.06 }} transition={pop}>
              <SwapIcon n={state.paused ? 'play' : 'pause'} rotate={30} />
            </motion.button>
            <motion.button className="ctl" onClick={() => P.skip(15)} aria-label="Вперед 15 секунд" whileTap={{ scale: 1.08, rotate: 18 }} transition={pop}><Icon n="fwd15" /></motion.button>
          </div>
          <div className="options">
            <motion.button className={'opt' + (state.repeat ? ' on' : '')} aria-pressed={state.repeat} whileTap={{ scale: 0.92 }} transition={spring}
              onClick={() => { P.setRepeat(!state.repeat); C.toast(state.repeat ? 'Повтор увімкнено' : 'Повтор вимкнено'); }}>
              <motion.span style={{ display: 'grid' }} animate={{ rotate: state.repeat ? 180 : 0 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}><Icon n="repeat" /></motion.span>
              <span>Повтор</span>
            </motion.button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

// Сторінка позаду плеєра трохи «відступає» в глибину, поки плеєр відкритий (як в iOS)
export function useDepth(sheetY) {
  const scale = useTransform(sheetY, (v) => 0.94 + 0.06 * Math.min(1, Math.max(0, v / (window.innerHeight || 800))));
  const opacity = useTransform(sheetY, (v) => 0.5 + 0.5 * Math.min(1, Math.max(0, v / (window.innerHeight || 800))));
  return { scale, opacity };
}
