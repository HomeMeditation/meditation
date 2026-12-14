import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { motion, AnimatePresence, animate, useMotionValue, useTransform, useVelocity, useSpring, useReducedMotion } from 'motion/react';
import { subscribe, getVersion, setToast } from './core.js';
import { subscribeTime, getTime, getDuration } from './player.js';
import { Icon } from './icons.jsx';

// Перемальовує компонент після кожної зміни стану (core.js → emit)
export const useStore = () => useSyncExternalStore(subscribe, getVersion);
// Поточний час і тривалість треку — окремо, щоб щосекунди оновлювались лише смужки й цифри
export const useTime = () => useSyncExternalStore(subscribeTime, getTime);
export const useDuration = () => useSyncExternalStore(subscribeTime, getDuration);

/* ---------- Пружини й варіанти, спільні для всього застосунку ---------- */
export const spring = { type: 'spring', stiffness: 380, damping: 32 };
export const soft = { type: 'spring', stiffness: 220, damping: 26 };
export const pop = { type: 'spring', stiffness: 500, damping: 22 };

// Екран в'їжджає з боку вкладки, а його вміст з'являється по черзі
// Без зміни прозорості: на iPhone «скляні» панелі (backdrop-filter) блимають, коли їм або їхнім батькам анімують opacity.
// Тому екран лише в'їжджає збоку, а блоки злегка підіймаються; новий екран з'являється одразу, без порожньої паузи.
export const screenV = {
  hidden: (d) => ({ x: d * 22 }),
  show: { x: 0, transition: { type: 'spring', stiffness: 320, damping: 32, staggerChildren: 0.035 } },
};
export const itemV = {
  hidden: { y: 12 },
  show: { y: 0, transition: soft },
};
// Текст (не скло) може ще й м'яко проявлятись
export const textV = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: soft },
};
// Список: рядки спливають один за одним
export const listV = { hidden: {}, show: { transition: { staggerChildren: 0.035 } } };
export const rowV = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: soft },
};

/* ---------- Іконка, що змінюється з пружним «вискоком» (плей ↔ пауза, стрілка ↔ галочка) ---------- */
export const SwapIcon = ({ n, className, rotate = 0 }) => (
  <AnimatePresence mode="popLayout" initial={false}>
    <motion.span key={n} className={'swap ' + (className || '')} initial={{ scale: 0.4, opacity: 0, rotate: -rotate }}
      animate={{ scale: 1, opacity: 1, rotate: 0 }} exit={{ scale: 0.4, opacity: 0, transition: { duration: 0.12 } }} transition={pop}>
      <Icon n={n} />
    </motion.span>
  </AnimatePresence>
);

/* ---------- Числа, що «набігають» ---------- */
export function AnimatedNumber({ value, format = (v) => Math.round(v) }) {
  const mv = useMotionValue(value);
  const text = useTransform(mv, (v) => format(v));
  useEffect(() => {
    const c = animate(mv, value, { duration: 0.8, ease: [0.16, 1, 0.3, 1] });
    return () => c.stop();
  }, [value]);
  return <motion.span>{text}</motion.span>;
}

/* ---------- Сповіщення зверху ---------- */
export function Toaster() {
  const [m, set] = useState(null);
  useEffect(() => {
    let timer;
    setToast((text, kind = '', ms = 2600) => {
      set({ text, kind, k: Date.now() });
      clearTimeout(timer);
      timer = setTimeout(() => set(null), ms);
    });
  }, []);
  return (
    <div className="toast-wrap" role="status" aria-live="polite">
      <AnimatePresence>
        {m && <motion.div key={m.k} className={'toast ' + m.kind} initial={{ y: -90, scale: 0.9 }} animate={{ y: 0, scale: 1 }}
          exit={{ y: -90, scale: 0.94, transition: { duration: 0.28, ease: [0.4, 0, 1, 1] } }} transition={spring}>
          {m.kind === 'ok' && <svg viewBox="0 0 24 24" className="toast-ic" aria-hidden="true">
            <motion.path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"
              initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.35, delay: 0.12, ease: 'easeOut' }} />
          </svg>}
          {m.kind === 'err' && <Icon n="alert" className="toast-ic" />}
          <span>{m.text}</span>
        </motion.div>}
      </AnimatePresence>
    </div>
  );
}

/* ---------- Підтвердження ---------- */
let askSet = () => {};
export const ask = (title, text, yes = 'Видалити') => new Promise((res) => askSet({ title, text, yes, res }));

export function Dialog() {
  const [q, set] = useState(null);
  askSet = set;
  const done = (v) => { q.res(v); set(null); };
  return (
    <AnimatePresence>
      {q && <>
        <motion.div key="b" className="dialog-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => done(false)} />
        {/* Скло не згасає прозорістю: воно виростає з меншого розміру (як .materialize в iOS), а текст у ньому проявляється */}
        <motion.div key="d" className="dialog" role="alertdialog" aria-label={q.title} style={{ x: '-50%', y: '-50%' }}
          initial={{ scale: 0.7 }} animate={{ scale: 1 }} exit={{ scale: 0.6, transition: { duration: 0.16, ease: [0.4, 0, 1, 1] } }} transition={{ type: 'spring', stiffness: 420, damping: 28 }}>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.2, delay: 0.05 } }} exit={{ opacity: 0, transition: { duration: 0.1 } }}>
          <h3>{q.title}</h3>{q.text && <p>{q.text}</p>}
          <div className="dialog-row">
            <motion.button className="dialog-btn" whileTap={{ scale: 0.95 }} onClick={() => done(false)}>Скасувати</motion.button>
            <motion.button className="dialog-btn danger" whileTap={{ scale: 0.95 }} onClick={() => done(true)}>{q.yes}</motion.button>
          </div>
          </motion.div>
        </motion.div>
      </>}
    </AnimatePresence>
  );
}

/* ---------- Сегментований перемикач (папки) ----------
   Як нижня панель: пункт вибирається дотиком або проведенням пальця — підкладка-«лінза» їде за пальцем,
   тягнеться від швидкості й пружно сідає на пункт, над яким палець відпустили. */
const lensSpring = { type: 'spring', stiffness: 420, damping: 34 };
export function Segmented({ items, value, onChange }) {
  const box = useRef(null), refs = useRef([]), st = useRef({ down: false, moved: false, x0: 0, i: 0 });
  const x = useMotionValue(0), w = useMotionValue(0);
  const [drag, setDrag] = useState(false);
  const [hover, setHover] = useState(null);
  const still = useReducedMotion();
  const vx = useVelocity(x);
  const stretch = useSpring(useTransform(vx, (v) => still ? 1 : 1 + Math.min(Math.abs(v) / 2600, 0.3)), { stiffness: 500, damping: 30 });
  const squash = useTransform(stretch, (v) => 1 - (v - 1) * 0.45);

  const rect = (i) => { const b = refs.current[i]; return b && { l: b.offsetLeft, w: b.offsetWidth }; };
  const snap = (i, instant) => {
    const r = rect(i); if (!r) return;
    if (instant || still) { x.set(r.l); w.set(r.w); } else { animate(x, r.l, lensSpring); animate(w, r.w, lensSpring); }
  };
  const first = useRef(true);
  useLayoutEffect(() => { snap(value, first.current); first.current = false; }, [value, items.length]);
  useEffect(() => {
    const ro = new ResizeObserver(() => !st.current.down && snap(value, true));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [value]);

  const idxAt = (px) => {
    let best = value, bd = Infinity;
    items.forEach((_, i) => { const r = rect(i); if (!r) return; const d = Math.abs(px - (r.l + r.w / 2)); if (d < bd) { bd = d; best = i; } });
    return best;
  };
  const local = (e) => e.clientX - box.current.getBoundingClientRect().left;
  const down = (e) => {
    st.current = { down: true, moved: false, x0: e.clientX, i: idxAt(local(e)) };
    try { box.current.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
  };
  const move = (e) => {
    const s = st.current; if (!s.down) return;
    if (!s.moved && Math.abs(e.clientX - s.x0) < 6) return;
    const px = local(e);
    if (!s.moved) { s.moved = true; setDrag(true); }
    const i = idxAt(px);
    if (i !== s.i) { s.i = i; const r = rect(i); r && animate(w, r.w, lensSpring); }
    setHover(i);
    const W = box.current.offsetWidth, ww = w.get();
    x.set(Math.min(Math.max(px - ww / 2, 3), W - ww - 3));
  };
  const up = (e) => {
    const s = st.current; if (!s.down) return;
    s.down = false;
    const i = s.moved ? s.i : idxAt(local(e));
    setDrag(false); setHover(null);
    snap(i);
    if (e.type !== 'pointercancel' || s.moved) onChange(i);
  };

  return (
    <div ref={box} className="segmented" role="tablist" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <motion.div className="seg-lens" style={{ x, width: w }}>
        <motion.div className="seg-lens-in" style={{ scaleX: stretch, scaleY: squash }}>
          <motion.div className={'seg-thumb' + (drag ? ' drag' : '')} animate={drag && !still ? { scale: 1.08 } : { scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 26 }} />
        </motion.div>
      </motion.div>
      {items.map((name, i) => {
        const lit = drag ? hover === i : i === value;
        return (
          <button key={name + i} ref={(el) => { refs.current[i] = el; }} className={'seg-btn' + (lit ? ' active' : '')} role="tab" aria-selected={i === value}
            onClick={(e) => e.detail === 0 && onChange(i)}>
            <span className="seg-lbl">{name}</span>
          </button>
        );
      })}
    </div>
  );
}
