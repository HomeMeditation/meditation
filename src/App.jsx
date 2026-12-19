import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, MotionConfig, useMotionValue, useTransform, animate } from 'motion/react';
import * as C from './core.js';
import { Icon } from './icons.jsx';
import { useStore, Toaster, Dialog } from './ui.jsx';
import GlisseBar from './GlisseBar.jsx';
import { Audio, Images, Settings } from './screens.jsx';
import { Mini, Player, useDepth } from './Player.jsx';
import { Viewer } from './Viewer.jsx';
import { TimerScreen, PresetEditor, Practice } from './Timer.jsx';

const { state } = C;
// Підпис вкладки коротший за назву екрана «Налаштування»: так рівніше на вузьких iPhone
const TABS = [['audio', 'Аудіо', 'note'], ['timer', 'Таймер', 'timer'], ['images', 'Зображення', 'photo'], ['settings', 'Опції', 'gear']];

/* ---------- Скло «живе» під пальцем (аналог .interactive() з iOS) ----------
   У місці дотику на склі спалахує м'яке світло й ковзає за пальцем; після відпускання повільно гасне.
   Світло — окремий шар (::after) всередині скла, тож самому склу прозорість не змінюємо. */
const LIT = '.glass-btn, .ctl, .mini, .opt, .dialog-btn';
function useGlassLight() {
  useEffect(() => {
    let el = null;
    const at = (e) => { const r = el.getBoundingClientRect(); el.style.setProperty('--lx', `${e.clientX - r.left}px`); el.style.setProperty('--ly', `${e.clientY - r.top}px`); };
    const down = (e) => { el = e.target.closest && e.target.closest(LIT); if (el) { at(e); el.classList.add('lit'); } };
    const move = (e) => { if (el) at(e); };
    const up = () => { if (el) { el.classList.remove('lit'); el = null; } };
    const o = { capture: true, passive: true };
    window.addEventListener('pointerdown', down, o); window.addEventListener('pointermove', move, o);
    window.addEventListener('pointerup', up, o); window.addEventListener('pointercancel', up, o);
    return () => {
      window.removeEventListener('pointerdown', down, o); window.removeEventListener('pointermove', move, o);
      window.removeEventListener('pointerup', up, o); window.removeEventListener('pointercancel', up, o);
    };
  }, []);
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

/* З'явився міні-плеєр, а сторінка стоїть у самому низу — підсуваємо її, щоб він не накрив останній рядок */
function useMiniRoom(on) {
  const bottom = useRef(false);
  useEffect(() => {
    const f = () => { bottom.current = window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 72; };
    f(); window.addEventListener('scroll', f, { passive: true });
    return () => window.removeEventListener('scroll', f);
  }, []);
  useLayoutEffect(() => { if (on && bottom.current) window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }); }, [on]);
}

export default function App() {
  useStore();
  useGlassLight();
  useMiniRoom(!!state.current);
  const tab = state.view;
  const idx = Math.max(0, TABS.findIndex((t) => t[0] === tab));
  const [viewer, setViewer] = useState(null); // { i, from }
  const sheetY = useMotionValue(typeof window !== 'undefined' ? Math.max(window.innerHeight, window.screen ? window.screen.height : 0) : 900);
  const depth = useDepth(sheetY);

  const go = (id) => {
    if (id === tab) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; } // повторний дотик — нагору
    window.scrollTo({ top: 0 });
    C.setView(id);
  };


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

  const Screen = [Audio, TimerScreen, Images, Settings][idx];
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
        <div className="bar" aria-hidden="true" />
        <motion.div style={{ y: pageY }}>
          {/* Сторінки перемикаються миттєво, без ковзання й фейду: інакше під склом панелі все рухається,
              телефон щокадру заново розмиває сторінку, і панель гальмує (перевірено на iPhone в «Комуналці») */}
          {state.ready && <main key={tab} className={'screen' + (state.current ? ' has-mini' : '')}>
            <Screen openViewer={(i, from) => setViewer({ i, from })} />
          </main>}
        </motion.div>
      </motion.div>

      <Mini />
      <GlisseBar tabs={TABS} tab={tab} go={go} />
      <Player sheetY={sheetY} />
      <AnimatePresence>
        {viewer && <Viewer key="viewer" start={viewer.i} from={viewer.from} onClose={() => setViewer(null)} />}
      </AnimatePresence>
      <PresetEditor />
      <Practice />
      <Toaster />
      <Dialog />
    </MotionConfig>
  );
}
