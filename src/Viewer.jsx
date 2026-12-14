import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, animate } from 'motion/react';
import * as C from './core.js';
import { Icon } from './icons.jsx';
import { spring } from './ui.jsx';

/* Перегляд зображень на весь екран.
   Відкривається «з плитки»: картинка виростає з того місця, де вона була в сітці, і туди ж повертається.
   Гортання вбік — між зображеннями, свайп угору чи вниз — закриття (як у Фото на iPhone). */
export function Viewer({ start, from, onClose }) {
  const imgs = C.allImages();
  const [idx, setIdx] = useState(start);
  const [bare, setBare] = useState(false);
  const [dragging, setDragging] = useState(false);
  const root = useRef(null), track = useRef(null);
  const dragged = useRef(false);
  const imgAt = (i) => track.current && track.current.children[i] && track.current.children[i].querySelector('img');

  // Ставимо потрібний слайд і «виростаємо» з плитки
  useLayoutEffect(() => {
    const tr = track.current;
    tr.scrollLeft = start * tr.clientWidth;
    document.body.style.overflow = 'hidden';
    const img = imgAt(start);
    if (from && img) {
      const go = () => {
        const a = from.getBoundingClientRect(), b = img.getBoundingClientRect();
        if (!b.width || !a.width) return;
        const s = Math.max(a.width / b.width, a.height / b.height);
        animate(img, { x: [a.left + a.width / 2 - (b.left + b.width / 2), 0], y: [a.top + a.height / 2 - (b.top + b.height / 2), 0], scale: [s, 1], opacity: [0.6, 1] },
          { type: 'spring', stiffness: 260, damping: 30 });
      };
      if (img.complete && img.naturalWidth) go(); else img.addEventListener('load', go, { once: true });
    }
    return () => { document.body.style.overflow = ''; };
  }, []);

  // Закрити кнопкою: картинка повертається в свою плитку, якщо та на виду
  const close = () => {
    const img = imgAt(idx);
    const tile = document.querySelectorAll('.tile img')[idx];
    if (img && tile) {
      const a = tile.getBoundingClientRect(), b = img.getBoundingClientRect();
      if (a.width && b.width && a.bottom > 0 && a.top < window.innerHeight) {
        const s = Math.max(a.width / b.width, a.height / b.height);
        animate(root.current, { backgroundColor: 'rgba(0,0,0,0)' }, { duration: 0.25 });
        animate(img, { x: a.left + a.width / 2 - (b.left + b.width / 2), y: a.top + a.height / 2 - (b.top + b.height / 2), scale: s }, { type: 'spring', stiffness: 380, damping: 36 })
          .then(() => onClose(true));
        return;
      }
    }
    onClose();
  };

  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  });

  // Свайп угору/вниз: картинка їде за пальцем, тло світлішає; відпустив далеко чи швидко — закривається
  useEffect(() => {
    const viewer = root.current, tr = track.current;
    let on = false, x0 = 0, y0 = 0, dy = 0, mode = null, img = null, lastY = 0, lastT = 0, vel = 0;
    let cur = start;
    const onScroll = () => { const i = Math.round(tr.scrollLeft / Math.max(1, tr.clientWidth)); if (i !== cur) { cur = i; setIdx(i); } };
    const reset = () => {
      setDragging(false);
      viewer.style.backgroundColor = ''; viewer.style.transition = '';
      if (img) { img.style.transform = ''; img.style.transition = ''; img.style.opacity = ''; }
    };
    const begin = (x, y) => {
      on = true; x0 = x; y0 = y; dy = 0; mode = null; vel = 0; lastY = y; lastT = performance.now();
      img = imgAt(cur);
    };
    const move = (x, y) => {
      if (!on || mode === 'none' || mode === 'x') return false;
      const dx = x - x0;
      dy = y - y0;
      if (!mode) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.2) { mode = 'y'; setDragging(true); }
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
      dragged.current = true; setTimeout(() => { dragged.current = false; }, 350);
      const shut = !cancelled && (Math.abs(dy) > 110 || (Math.abs(vel) > 0.6 && Math.sign(vel) === Math.sign(dy)));
      const dur = shut ? 180 : 135;                 // швидкість підібрана разом з користувачем
      const ease = 'cubic-bezier(.32, .72, 0, 1)';
      if (img) {
        img.style.transition = shut ? `transform ${dur}ms ${ease}, opacity ${dur}ms ease-out` : `transform ${dur}ms ${ease}`;
        img.style.transform = shut ? `translate3d(0, ${Math.sign(dy) * innerHeight * 0.45}px, 0) scale(.8)` : '';
        if (shut) img.style.opacity = '0';
      }
      viewer.style.transition = `background-color ${dur}ms ease-out`;
      viewer.style.backgroundColor = shut ? 'rgba(0, 0, 0, 0)' : '';
      setTimeout(() => { if (shut) onClose(true); else reset(); }, dur);
    };
    const ts = (e) => { if (e.touches.length > 1) { mode = 'none'; return; } begin(e.touches[0].clientX, e.touches[0].clientY); };
    const tm = (e) => {
      if (e.touches.length > 1) { if (mode === 'y') reset(); mode = 'none'; return; }
      if (move(e.touches[0].clientX, e.touches[0].clientY)) e.preventDefault();
    };
    const te = () => finish(false), tc = () => finish(true);
    // Мишка (комп'ютер): затиснув — потягнув — відпустив
    const pd = (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      begin(e.clientX, e.clientY);
      const mm = (ev) => { if (move(ev.clientX, ev.clientY)) ev.preventDefault(); };
      const mu = () => { window.removeEventListener('pointermove', mm); window.removeEventListener('pointerup', mu); finish(false); };
      window.addEventListener('pointermove', mm);
      window.addEventListener('pointerup', mu);
    };
    const ds = (e) => e.preventDefault();
    tr.addEventListener('scroll', onScroll, { passive: true });
    tr.addEventListener('touchstart', ts, { passive: true });
    tr.addEventListener('touchmove', tm, { passive: false });
    tr.addEventListener('touchend', te);
    tr.addEventListener('touchcancel', tc);
    tr.addEventListener('pointerdown', pd);
    tr.addEventListener('dragstart', ds);
    return () => {
      tr.removeEventListener('scroll', onScroll); tr.removeEventListener('touchstart', ts); tr.removeEventListener('touchmove', tm);
      tr.removeEventListener('touchend', te); tr.removeEventListener('touchcancel', tc); tr.removeEventListener('pointerdown', pd); tr.removeEventListener('dragstart', ds);
    };
  }, []);

  const share = async () => {
    const im = imgs[idx];
    if (!im) return;
    const blob = await C.blobGet('images', im.id);
    if (!blob) { C.toast('Зображення ще не завантажено', 'err'); return; }
    const file = new File([blob], `${im.name}.jpg`, { type: blob.type || 'image/jpeg' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); } catch (_) { /* скасовано */ }
    } else {
      const a = document.createElement('a');
      a.href = C.cachedImageUrl(im) || URL.createObjectURL(blob);
      a.download = file.name; a.click();
    }
  };

  return (
    <motion.div ref={root} className={'viewer' + (bare ? ' bare' : '') + (dragging ? ' dragging' : '')}
      initial={{ backgroundColor: 'rgba(0,0,0,0)' }} animate={{ backgroundColor: 'rgba(0,0,0,1)' }} exit={{ opacity: 0, transition: { duration: 0.2 } }} transition={{ duration: 0.25 }}>
      <div className="viewer-track" ref={track} onClick={() => { if (!dragged.current) setBare((b) => !b); }}>
        {imgs.map((im) => <Slide key={im.id} im={im} />)}
      </div>
      <motion.div className="viewer-top" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.1 }}>
        <motion.button className="glass-btn" onClick={share} aria-label="Поділитися або зберегти" whileTap={{ scale: 0.88 }} transition={spring}><Icon n="share" /></motion.button>
        <div className="viewer-count">{idx + 1} з {imgs.length}</div>
        <motion.button className="glass-btn" onClick={close} aria-label="Закрити" whileTap={{ scale: 0.88 }} transition={spring}><Icon n="x" /></motion.button>
      </motion.div>
    </motion.div>
  );
}

function Slide({ im }) {
  const [url, setUrl] = useState(() => C.cachedImageUrl(im));
  useEffect(() => { if (!url) C.imageUrl(im).then(setUrl).catch(() => {}); }, []);
  return <div className="slide">{url && <img src={url} alt={im.name} draggable={false} />}</div>;
}
