import { useEffect, useState, useSyncExternalStore } from 'react';
import { motion, AnimatePresence, animate, useMotionValue, useTransform } from 'motion/react';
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
export const pop = { type: 'spring', stiffness: 500, damping: 22 };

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
