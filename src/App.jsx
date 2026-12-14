import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, MotionConfig, useMotionValue, useTransform, animate, useVelocity, useSpring, useScroll, useMotionValueEvent } from 'motion/react';
import * as C from './core.js';
import { Icon } from './icons.jsx';
import { useStore, screenV, spring, Toaster, Dialog } from './ui.jsx';
import { Audio, Images, Settings } from './screens.jsx';
import { Mini, Player, useDepth } from './Player.jsx';
import { Viewer } from './Viewer.jsx';

const { state } = C;
const TABS = [['audio', 'Аудіо', 'note', 'Медитація'], ['images', 'Зображення', 'photo', 'Зображення'], ['settings', 'Налаштування', 'gear', 'Налаштування']];

/* ---------- Нижня панель ----------
   Вкладку можна вибрати дотиком або провести пальцем по панелі: підсвітка-«лінза» їде за пальцем,
   розтягується від швидкості, іконки під нею збільшуються, а при відпусканні вона пружно сідає на вкладку. */
const lensSpring = { type: 'spring', stiffness: 420, damping: 34 };

function TabButton({ id, label, icon, lit, finger, refs, onKey }) {
  const ref = useRef(null);
  const scale = useTransform(finger, (f) => {
    const b = ref.current;
    if (f < -500 || !b) return 1;
    const d = Math.abs(f - (b.offsetLeft + b.offsetWidth / 2));
    return 1 + 0.26 * Math.max(0, 1 - d / 70);
  });
  const s = useSpring(scale, { stiffness: 500, damping: 30 });
  return (
    <button ref={(el) => { ref.current = el; refs.current[id] = el; }} className={'tab' + (lit ? ' active' : '')} role="tab"
      onClick={(e) => e.detail === 0 && onKey(id)} aria-selected={lit} aria-label={label}>
      <motion.span style={{ display: 'grid', scale: s, originY: 0.7 }}>
        <motion.span style={{ display: 'grid' }} animate={lit ? { scale: [1, 1.16, 1], y: [0, -2, 0] } : { scale: 1, y: 0 }} transition={{ duration: 0.4, ease: 'easeOut' }}>
          <Icon n={icon} />
        </motion.span>
      </motion.span>
      <span className="tab-lbl">{label}</span>
    </button>
  );
}

function TabBar({ tab, go }) {
  const nav = useRef(null), refs = useRef({}), st = useRef({ down: false, moved: false, x0: 0, id: null });
  const x = useMotionValue(0), w = useMotionValue(0), finger = useMotionValue(-1000);
  const [drag, setDrag] = useState(false);
  const [hover, setHover] = useState(null);
  const vx = useVelocity(x);
  const stretch = useSpring(useTransform(vx, (v) => 1 + Math.min(Math.abs(v) / 2600, 0.3)), { stiffness: 500, damping: 30 });
  const squash = useTransform(stretch, (v) => 1 - (v - 1) * 0.45);

  const rect = (id) => { const b = refs.current[id]; return b && { l: b.offsetLeft, w: b.offsetWidth }; };
  const snap = (id, instant) => {
    const r = rect(id); if (!r) return;
    if (instant) { x.set(r.l); w.set(r.w); } else { animate(x, r.l, lensSpring); animate(w, r.w, lensSpring); }
  };
  const first = useRef(true);
  useLayoutEffect(() => { snap(tab, first.current); first.current = false; }, [tab]);
  useEffect(() => {
    const ro = new ResizeObserver(() => !st.current.down && snap(tab, true));
    ro.observe(nav.current);
    return () => ro.disconnect();
  }, [tab]);

  const idAt = (px) => {
    let best = tab, bd = Infinity;
    for (const [id] of TABS) { const r = rect(id); if (!r) continue; const d = Math.abs(px - (r.l + r.w / 2)); if (d < bd) { bd = d; best = id; } }
    return best;
  };
  const local = (e) => e.clientX - nav.current.getBoundingClientRect().left;
  const down = (e) => {
    st.current = { down: true, moved: false, x0: e.clientX, id: idAt(local(e)) };
    try { nav.current.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
  };
  const move = (e) => {
    const s = st.current; if (!s.down) return;
    if (!s.moved && Math.abs(e.clientX - s.x0) < 6) return;
    const px = local(e);
    if (!s.moved) { s.moved = true; setDrag(true); }
    finger.set(px);
    const id = idAt(px);
    if (id !== s.id) { s.id = id; const r = rect(id); r && animate(w, r.w, lensSpring); }
    setHover(id);
    const navW = nav.current.offsetWidth, ww = w.get();
    x.set(Math.min(Math.max(px - ww / 2, 5), navW - ww - 5));
  };
  const up = (e) => {
    const s = st.current; if (!s.down) return;
    s.down = false;
    const id = s.moved ? s.id : idAt(local(e));
    setDrag(false); setHover(null); finger.set(-1000);
    snap(id);
    if (e.type !== 'pointercancel' || s.moved) go(id);
  };

  return (
    <nav ref={nav} className="tabbar" role="tablist" aria-label="Розділи" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <motion.div className="tab-lens" style={{ x, width: w }}>
        <motion.div className="tab-lens-in" style={{ scaleX: stretch, scaleY: squash }}>
          <motion.div className={'tab-pill' + (drag ? ' drag' : '')} animate={drag ? { scale: 1.1 } : { scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 26 }} />
        </motion.div>
      </motion.div>
      {TABS.map(([id, label, icon]) => (
        <TabButton key={id} id={id} label={label} icon={icon} lit={drag ? hover === id : id === tab} finger={finger} refs={refs} onKey={go} />
      ))}
    </nav>
  );
}

/* ---------- Потягнути список униз від самого верху — оновити з Google Drive ---------- */
function usePullToSync(enabled, onTrigger) {
  const pull = useMotionValue(0);
  const trigger = useRef(onTrigger);
  trigger.current = onTrigger;
  useEffect(() => {
    if (!enabled) return;
    let start = null;
    const down = (e) => { start = window.scrollY <= 0 && !document.body.style.overflow && !state.playerOpen ? e.touches[0].clientY : null; };
    const move = (e) => { if (start == null) return; const d = e.touches[0].clientY - start; pull.set(d > 0 ? Math.min(d * 0.5, 110) : 0); };
    const up = () => {
      if (start == null) return;
      start = null;
      if (pull.get() > 70) trigger.current();
      animate(pull, 0, { type: 'spring', stiffness: 300, damping: 30 });
    };
    window.addEventListener('touchstart', down, { passive: true });
    window.addEventListener('touchmove', move, { passive: true });
    window.addEventListener('touchend', up);
    return () => { window.removeEventListener('touchstart', down); window.removeEventListener('touchmove', move); window.removeEventListener('touchend', up); };
  }, [enabled]);
  return pull;
}

export default function App() {
  useStore();
  const tab = state.view;
  const idx = Math.max(0, TABS.findIndex((t) => t[0] === tab));
  const dir = useRef(1);
  const [viewer, setViewer] = useState(null); // { i, from }
  const booted = useRef(false); // перший екран при запуску з'являється без в'їзду збоку
  useEffect(() => { if (state.ready) { const id = setTimeout(() => { booted.current = true; }, 300); return () => clearTimeout(id); } }, [state.ready]);
  const sheetY = useMotionValue(typeof window !== 'undefined' ? Math.max(window.innerHeight, window.screen ? window.screen.height : 0) : 900);
  const depth = useDepth(sheetY);

  const go = (id) => {
    if (id === tab) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; } // повторний дотик — нагору
    dir.current = TABS.findIndex((t) => t[0] === id) > idx ? 1 : -1;
    window.scrollTo({ top: 0 });
    C.setView(id);
  };

  // Заголовок угорі з'являється, коли великий заголовок сторінки сховався під час прокрутки
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  useMotionValueEvent(scrollY, 'change', (v) => setScrolled(v > 36));

  const [ptr, setPtr] = useState(null); // null | 'run' | 'ok' | 'err'
  const pull = usePullToSync(!!state.folderId, async () => {
    if (ptr) return;
    setPtr('run');
    const t0 = Date.now();
    const ok = await C.sync();
    await new Promise((r) => setTimeout(r, Math.max(0, 1000 - (Date.now() - t0)))); // щоб обертання було помітне
    setPtr(ok ? 'ok' : 'err');
    setTimeout(() => setPtr(null), 1200);
  });
  const ptrY = useTransform(pull, [0, 110], [-50, 50]);
  const ptrRot = useTransform(pull, [0, 110], [0, 300]);
  const ptrOpacity = useTransform(pull, [0, 30, 70], [0, 0.6, 1]);
  const ptrScale = useTransform(pull, [0, 70, 90], [0.6, 1, 1.12]);
  const pageY = useTransform(pull, (v) => v * 0.35);

  const Screen = [Audio, Images, Settings][idx];
  return (
    <MotionConfig reducedMotion="user">
      <div className="bg" aria-hidden="true" />
      {!ptr && <motion.div className="ptr" style={{ y: ptrY, rotate: ptrRot, opacity: ptrOpacity, scale: ptrScale }}><Icon n="sync" /></motion.div>}
      <AnimatePresence>
        {ptr && <motion.div key="ptr" className={'ptr ' + ptr} initial={{ y: 50, scale: 1.12 }} animate={{ y: 50, scale: 1 }}
          exit={{ y: -50, scale: 0.6, opacity: 0, transition: { duration: 0.25 } }} transition={{ type: 'spring', stiffness: 500, damping: 24 }}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={ptr} style={{ display: 'grid' }} initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.3, opacity: 0, transition: { duration: 0.1 } }} transition={{ type: 'spring', stiffness: 500, damping: 22 }}>
              {ptr === 'run'
                ? <span className="spin"><Icon n="sync" /></span>
                : <svg viewBox="0 0 24 24" aria-hidden="true"><motion.path d={ptr === 'ok' ? 'M5 12.5l4.5 4.5L19 7.5' : 'M7 7l10 10M17 7L7 17'} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"
                    initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.3, ease: 'easeOut' }} /></svg>}
            </motion.span>
          </AnimatePresence>
        </motion.div>}
      </AnimatePresence>

      <motion.div className="depth" style={{ scale: depth.scale, opacity: depth.opacity }}>
        <header className={'bar' + (scrolled ? ' scrolled' : '')}>
          <div className="bar-title">{TABS[idx][3]}</div>
        </header>
        <motion.div style={{ y: pageY }}>
          {state.ready && <motion.main key={tab} className="screen" custom={dir.current} variants={screenV} initial={booted.current ? 'hidden' : false} animate="show">
            <Screen openViewer={(i, from) => setViewer({ i, from })} />
          </motion.main>}
        </motion.div>
      </motion.div>

      <Mini />
      <TabBar tab={tab} go={go} />
      <Player sheetY={sheetY} />
      <AnimatePresence>
        {viewer && <Viewer key="viewer" start={viewer.i} from={viewer.from} onClose={() => setViewer(null)} />}
      </AnimatePresence>
      <Toaster />
      <Dialog />
    </MotionConfig>
  );
}
