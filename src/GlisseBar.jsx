// Скляні перемикачі: нижня панель і папки на «Аудіо». Бібліотека Glisse (MIT, npm glisse 1.0.2) з нашою латкою (glisse-patch.js) — та сама, що в «Комуналці».
// Рецепт і правила плавності: komunalka/GLASS-RECIPE.md. Лінзу малює лише Glisse, її положення ззовні не чіпаємо:
//  • дотик: скло одразу піднімається над поточною вкладкою;
//  • натискання: відпустили — лінза пливе піднятою до нової вкладки, витягується краплею й сідає трохи після прибуття;
//  • свайп: палець зрушив більш як на 6 пікселів — далі жест веде Glisse, лінза їде за пальцем.
//    З tapOnly (папки) свайпу немає: вкладка вибирається, лише якщо палець відпустили на ній же; лінза рушає до неї одразу від дотику.
import { useRef } from 'react';
import { TabBar } from 'glisse';
import { motion } from 'motion/react';
import { iconPath } from './icons.jsx';

const LAND = 260;                      // мс: скільки лінза ще пливе піднятою після відпускання
const LAND_TAP = 160;                  // з tapOnly лінза рушає ще від дотику, тож і сідає раніше

// Іконка щойно вибраної вкладки коротко «підстрибує». Розмір і колір SVG задає Glisse (правило навику).
const PopIcon = ({ n, on }) => (
  <motion.svg viewBox="0 0 24 24" aria-hidden="true"
    animate={on ? { scale: [1, 1.18, 1], y: [0, -2, 0] } : { scale: 1, y: 0 }} transition={{ duration: 0.4, ease: 'easeOut' }}>
    {iconPath(n)}
  </motion.svg>
);

export function GlassTabs({ items, value, onPick, label, className, style, tapOnly }) {
  const wrap = useRef(null);
  const press = useRef(null);          // натискання, яке ще не стало свайпом
  const held = useRef(null);           // палець, під яким скло підняте
  const swallow = useRef(false);       // ковтаємо клацання браузера після нашого натискання
  const drop = useRef(0);              // таймер, коли опустити скло
  const bar = () => wrap.current?.querySelector('.lg-tab-bar');
  const lift = (on) => {
    clearTimeout(drop.current);
    if (on) bar()?.__glisseLift?.(true);
    else drop.current = setTimeout(() => bar()?.__glisseLift?.(false), tapOnly ? LAND_TAP : LAND);
  };

  // Дотик: скло піднімаємо самі, а вкладку вибираємо на відпусканні (покладатися на «клацання» браузера не можна:
  // після свайпу Glisse ковтає наступне клацання).
  const down = (e) => {
    if (press.current?.handing) return;                       // це наш передаваний дотик для Glisse
    press.current = null; swallow.current = false;
    const t = e.target.closest?.('.lg-tab');
    if (!e.isPrimary || e.button || !t) return;
    e.stopPropagation();
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, target: e.target, i: [...wrap.current.querySelectorAll('.lg-tab')].indexOf(t) };
    held.current = e.pointerId; lift(true);
    if (tapOnly) bar()?.__glisseAim?.(press.current.i);       // папки: лінза рушає одразу від дотику, список — на відпусканні
  };
  // Палець зрушив — це свайп: віддаємо його Glisse, ніби палець щойно торкнувся.
  const move = (e) => {
    const pr = press.current;
    if (tapOnly || !pr || e.pointerId !== pr.id || Math.abs(e.clientX - pr.x) < 6) return;
    press.current = null;
    const pe = { pointerId: pr.id, isPrimary: true, button: 0, buttons: 1, pointerType: e.pointerType, clientX: pr.x, clientY: pr.y, bubbles: true, cancelable: true };
    const hand = { handing: true }; press.current = hand;
    pr.target.dispatchEvent(new PointerEvent('pointerdown', pe));
    if (press.current === hand) press.current = null;
  };
  const up = (e) => {
    if (held.current === e.pointerId) { held.current = null; lift(false); }
    const pr = press.current; if (pr?.id !== e.pointerId) return;
    press.current = null;
    const back = () => { if (tapOnly) bar()?.__glisseAim?.(); };   // папку не вибрали — лінза повертається
    if (e.type !== 'pointerup') return back();
    swallow.current = true;                                   // наступне клацання браузера вже не потрібне
    if (tapOnly) {
      const r = wrap.current.querySelectorAll('.lg-tab')[pr.i]?.getBoundingClientRect();
      if (!r || e.clientX < r.left || e.clientX > r.right || Math.abs(e.clientY - (r.top + r.bottom) / 2) > 44) return back();   // палець з'їхав — нічого не вибираємо
    }
    if (items[pr.i]) onPick(items[pr.i].value);               // і для вже вибраної: повторний дотик прокручує нагору
  };
  // Клацання від дотику ковтаємо; клацання з клавіатури чи VoiceOver (без дотику) лишаємо Glisse.
  const click = (e) => { if (e.isTrusted && e.detail && swallow.current) { swallow.current = false; e.stopPropagation(); e.preventDefault(); } };

  // data-theme="dark" — лише для Glisse: на <html> цей атрибут зайнятий темою плеєра (school / graphite).
  return (
    <div className={className} style={style} data-theme="dark" ref={wrap}
      onPointerDownCapture={down} onPointerMoveCapture={move} onPointerUpCapture={up} onPointerCancelCapture={up} onClickCapture={click}>
      <TabBar className="glisse-bar" aria-label={label} value={value} onValueChange={onPick} items={items} />
    </div>
  );
}

export default function GlisseBar({ tabs, tab, go }) {
  return <GlassTabs className="nav-wrap" label="Розділи" value={tab} onPick={go}
    items={tabs.map(([id, label, icon]) => ({ value: id, label, icon: <PopIcon n={icon} on={id === tab} /> }))} />;
}
