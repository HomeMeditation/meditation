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
export const soft = { type: 'spring', stiffness: 220, damping: 26 };
export const pop = { type: 'spring', stiffness: 500, damping: 22 };

// Екран в'їжджає з боку вкладки, а його вміст з'являється по черзі
export const screenV = {
  hidden: (d) => ({ opacity: 0, x: d * 28 }),
  show: { opacity: 1, x: 0, transition: { ...soft, staggerChildren: 0.04, delayChildren: 0.03 } },
  exit: (d) => ({ opacity: 0, x: d * -28, transition: { duration: 0.16 } }),
};
export const itemV = {
  hidden: { opacity: 0, y: 16, scale: 0.985 },
  show: { opacity: 1, y: 0, scale: 1, transition: soft },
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
        {m && <motion.div key={m.k} className={'toast ' + m.kind} initial={{ opacity: 0, y: -28, scale: 0.92 }} animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -18, scale: 0.96, transition: { duration: 0.18 } }} transition={spring}>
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
        <motion.div key="d" className="dialog glass-strong" role="alertdialog" aria-label={q.title} style={{ x: '-50%', y: '-50%' }}
          initial={{ opacity: 0, scale: 0.86 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.92, transition: { duration: 0.16 } }} transition={spring}>
          <h3>{q.title}</h3><p>{q.text}</p>
          <div className="dialog-row">
            <motion.button className="dialog-btn" whileTap={{ scale: 0.95 }} onClick={() => done(false)}>Скасувати</motion.button>
            <motion.button className="dialog-btn danger" whileTap={{ scale: 0.95 }} onClick={() => done(true)}>{q.yes}</motion.button>
          </div>
        </motion.div>
      </>}
    </AnimatePresence>
  );
}

/* ---------- Сегментований перемикач: підкладка перетікає на вибраний пункт ---------- */
export function Segmented({ items, value, onChange, id }) {
  return (
    <div className="segmented" role="tablist">
      {items.map((name, i) => (
        <button key={name + i} className={'seg-btn' + (i === value ? ' active' : '')} role="tab" aria-selected={i === value} onClick={() => onChange(i)}>
          {i === value && <motion.span layoutId={'seg-' + id} className="seg-thumb" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
          <span className="seg-lbl">{name}</span>
        </button>
      ))}
    </div>
  );
}
