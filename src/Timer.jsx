// Таймер: список пресетів, редактор і екран практики з «темним екраном» (видно лише цифри).
import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, Reorder, useDragControls } from 'motion/react';
import * as C from './core.js';
import * as T from './timer.js';
import { Icon } from './icons.jsx';
import { itemV, textV, spring, ask } from './ui.jsx';

const { state } = C;
const sheet = { type: 'spring', stiffness: 300, damping: 34 };
const bellsWord = (n) => C.plural(n, 'дзвін', 'дзвони', 'дзвонів');
// Підпис музики: для «по днях» — що гратиме сьогодні (і що це саме музика дня)
const todayName = () => T.DAYS.find(([d]) => d === new Date().getDay())[1].toLowerCase();
function musicLabel(p, long) {
  const mn = musicName(T.musicFor(p));
  if (!p.musicDays) return mn;
  if (long) return mn ? `${todayName()[0].toUpperCase() + todayName().slice(1)}: ${mn}` : `Сьогодні (${todayName()}) без музики`;
  return mn ? `сьогодні ${mn}` : 'сьогодні тиша';
}
const musicName = (id) => { if (!id) return null; const f = T.findTrack(id); return f ? C.displayName(f.t.name) : null; };

/* ================= Список пресетів ================= */
export function TimerScreen() {
  const { presets } = T.useTimer();
  return <>
    <motion.div variants={textV} className="large-title">
      <h1>Таймер</h1>
      <p className="subtitle">{presets.length} {C.plural(presets.length, 'пресет', 'пресети', 'пресетів')}</p>
    </motion.div>
    <motion.div variants={itemV}>
      <PresetList presets={presets} />
    </motion.div>
    <motion.div variants={itemV}>
      <div className="group glass" style={{ marginTop: 14 }}>
        <motion.button className="row action accent" whileTap={{ backgroundColor: 'rgba(255,255,255,.06)' }} onClick={() => T.openEditor(null)}>
          <Icon n="plus" /><span>Новий пресет</span>
        </motion.button>
      </div>
      <p className="group-foot">Дотик до пресета відкриває таймер, відлік починається кнопкою ▶. Олівець — змінити дзвони, час і музику. Щоб переставити пресет, затисніть його й перетягніть.</p>
    </motion.div>
  </>;
}

/* Порядок пресетів: довгий дотик (≈0,4 с) «піднімає» рядок, далі його можна перетягнути на нове місце.
   Короткий рух пальцем до спрацювання — це звичайне гортання списку. */
function PresetList({ presets }) {
  const [order, setOrder] = useState(presets);
  const dragging = useRef(false);
  useEffect(() => { if (!dragging.current) setOrder(presets); }, [presets]);
  const done = () => { dragging.current = false; T.setOrder(order.map((p) => p.id)); };
  return (
    <Reorder.Group as="ul" axis="y" values={order} onReorder={setOrder} className="list glass presets">
      {order.map((p) => <PresetRow key={p.id} p={p} onLift={() => { dragging.current = true; }} onDrop={done} />)}
    </Reorder.Group>
  );
}

function PresetRow({ p, onLift, onDrop }) {
  const parts = [T.fmtMin(p.dur)];
  if (p.bells.length) parts.push(`${p.bells.length} ${bellsWord(p.bells.length)}`);
  if (p.warmup) parts.push(`підготовка ${p.warmup >= 60 ? p.warmup / 60 + ' хв' : p.warmup + ' с'}`);
  const mn = musicLabel(p);
  const controls = useDragControls();
  const ref = useRef(null), press = useRef(null);
  const [lifted, setLifted] = useState(false);
  // Поки рядок піднятий, сторінка не гортається (iPhone слухає лише не-пасивний touchmove)
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const stop = (e) => { if (press.current && press.current.on) e.preventDefault(); };
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, []);
  const down = (e) => {
    if (e.button > 0 || e.target.closest('.dl')) return;
    const ev = e.nativeEvent;
    const s = { x: e.clientX, y: e.clientY, on: false };
    s.timer = setTimeout(() => { s.on = true; setLifted(true); onLift(); controls.start(ev); }, 420);
    press.current = s;
  };
  const move = (e) => { const s = press.current; if (s && !s.on && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 8) { clearTimeout(s.timer); press.current = null; } };
  const up = () => { const s = press.current; if (s) { clearTimeout(s.timer); if (!s.on) press.current = null; else setTimeout(end, 40); } };
  // Відпустили: рядок сідає на місце (спрацьовує і коли пальцем так і не рушили)
  const end = () => {
    const s = press.current; if (!s || !s.on || s.ended) return;
    s.ended = true; setLifted(false); onDrop();
    setTimeout(() => { if (press.current === s) press.current = null; }, 350);   // щоб «клік» після відпускання не відкрив таймер
  };
  const open = () => { if (!press.current || !press.current.on) T.openPreset(p); };
  return (
    <Reorder.Item ref={ref} value={p} as="li" className={'track preset' + (lifted ? ' lifted' : '')} dragListener={false} dragControls={controls}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDragEnd={end} onContextMenu={(e) => e.preventDefault()}
      animate={{ scale: lifted ? 1.03 : 1 }} transition={spring} onClick={open}>
      <div className="art art-sm" aria-hidden="true"><Icon n={mn || p.musicDays ? 'note' : 'timer'} /></div>
      <div className="info" role="button" tabIndex={0} aria-label={`${p.name}, ${parts.join(', ')}`}
        onKeyDown={(e) => { if (e.key === 'Enter') T.openPreset(p); }}>
        <div className="name">{p.name}</div>
        <div className="meta">{parts.join(' · ')}{p.musicDays && <> · <span className="mus">♪ по днях</span></>}{mn && <> · <span className="mus">{p.musicDays ? mn : `♪ ${mn}`}</span></>}</div>
      </div>
      <motion.button className="dl" type="button" aria-label={`Змінити «${p.name}»`} whileTap={{ scale: 0.82 }} transition={spring}
        onClick={(e) => { e.stopPropagation(); T.openEditor(p); }}>
        <Icon n="edit" />
      </motion.button>
    </Reorder.Item>
  );
}

/* ================= Редактор ================= */
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const WARMUPS = [[0, 'Без підготовки'], [10, '10 секунд'], [30, '30 секунд'], [60, '1 хвилина'], [120, '2 хвилини'], [300, '5 хвилин']];
const STRIKES = [[1, '1 удар'], [2, '2 удари'], [3, '3 удари']];
const Sel = ({ value, onChange, opts, groups, label, className = '' }) => (
  <select className={'pick ' + className} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
    {opts && opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    {groups && groups.map(([g, list]) => <optgroup key={g} label={g}>{list.map((k) => <option key={k} value={k}>{T.SOUNDS[k]}</option>)}</optgroup>)}
  </select>
);
const Listen = ({ sound, strikes, label }) => (
  <motion.button type="button" className="listen" aria-label={label || 'Прослухати'} whileTap={{ scale: 0.85 }} onClick={() => T.previewSound(sound, strikes)}>
    <Icon n="bell" />
  </motion.button>
);

// Список треків з плеєра, згрупований за папками
function MusicSelect({ value, onChange, first, folders, label, disabled }) {
  return (
    <select className="pick wide" aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {first.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      {value && value !== 'none' && !T.findTrack(value) && <option value={value}>Трек більше не знайдено</option>}
      {folders.map((f) => (
        <optgroup key={f.name} label={f.name}>
          {f.tracks.map((t) => <option key={t.id} value={t.id}>{C.displayName(t.name)}{C.isDownloaded(t) ? '' : ' (не завантажено)'}</option>)}
        </optgroup>
      ))}
    </select>
  );
}
function daysSummary(p) {
  const own = T.DAYS.filter(([d]) => p.musicByDay && p.musicByDay[d] && p.musicByDay[d] !== 'none').map(([, , s]) => s);
  if (!own.length) return 'Музику для днів ще не вибрано';
  if (own.length === 7) return 'Музика на кожен день';
  return `Музика: ${own.join(', ')}; інші дні — тиша`;
}

export function PresetEditor() {
  const { editing } = T.useTimer();
  return (
    <AnimatePresence>
      {editing && <EditorSheet key={editing.id} init={editing} />}
    </AnimatePresence>
  );
}

function EditorSheet({ init }) {
  const [p, setP] = useState(init);
  const set = (k, v) => setP((x) => ({ ...x, [k]: v }));
  const totalMin = Math.round(p.dur / 60);
  const [daysOpen, setDaysOpen] = useState(true);
  const today = new Date().getDay();
  useEffect(() => { document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, []);

  const setDur = (h, mm) => set('dur', Math.max(1, h * 60 + mm) * 60);
  const setBell = (i, k, v) => setP((x) => ({ ...x, bells: x.bells.map((b, j) => (j === i ? { ...b, [k]: v } : b)) }));
  const addBell = () => setP((x) => {
    const last = x.bells.length ? Math.max(...x.bells.map((b) => b.at)) : 0;
    const at = Math.min(last + 300, x.dur - 60);
    const sound = x.bells.length ? x.bells[x.bells.length - 1].sound : T.DEFAULT_BELL;
    return { ...x, bells: [...x.bells, { at: Math.max(60, at), sound, strikes: 1 }] };
  });
  const fill = (every) => {
    if (!every) return;
    const bells = [];
    for (let s = every * 60; s < p.dur; s += every * 60) bells.push({ at: s, sound: p.bells[0] ? p.bells[0].sound : T.DEFAULT_BELL, strikes: 1 });
    set('bells', bells);
  };
  const save = () => { T.savePreset(p); T.closeEditor(); C.toast('Пресет збережено', 'ok'); };
  const reset = async () => {
    if (!await ask('Повернути початкові налаштування?', '', 'Повернути')) return;
    T.resetPreset(p.id); T.closeEditor(); C.toast('Пресет повернуто до початкових налаштувань', 'ok');
  };
  const del = async () => {
    if (!await ask('Видалити пресет?', `«${p.name || 'Без назви'}» зникне зі списку.`)) return;
    T.deletePreset(p.id); T.closeEditor();
  };
  const folders = (state.library && state.library.folders) || [];
  const minuteOpts = range(1, Math.max(1, totalMin - 1)).map((x) => [x * 60, `${x} хв`]);
  const sorted = p.bells.map((b, i) => ({ b, i })).sort((a, z) => a.b.at - z.b.at);

  return (
    <motion.div className="editor" role="dialog" aria-modal="true" aria-label="Пресет таймера"
      initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={sheet}>
      <div className="editor-bar">
        <button className="ed-btn" onClick={T.closeEditor}>Скасувати</button>
        <span className="ed-title">{init.isNew ? 'Новий пресет' : 'Пресет'}</span>
        <button className="ed-btn strong" onClick={save}>Зберегти</button>
      </div>
      <div className="editor-body">
        <div className="group glass">
          <div className="row"><input className="field bare" placeholder="Назва" value={p.name} onChange={(e) => set('name', e.target.value)} /></div>
        </div>

        <h3 className="group-label">Час</h3>
        <div className="group glass">
          <div className="row kv"><span>Тривалість</span>
            <span className="picks">
              <Sel label="Години" value={Math.floor(totalMin / 60)} onChange={(v) => setDur(+v, totalMin % 60)} opts={range(0, 4).map((x) => [x, `${x} год`])} />
              <Sel label="Хвилини" value={totalMin % 60} onChange={(v) => setDur(Math.floor(totalMin / 60), +v)} opts={range(0, 59).map((x) => [x, `${x} хв`])} />
            </span>
          </div>
          <div className="row kv"><span>Підготовка</span><Sel label="Підготовка" value={p.warmup} onChange={(v) => setP((x) => ({ ...x, warmup: +v, start: x.start === T.startFor(x.warmup) ? T.startFor(+v) : x.start }))} opts={WARMUPS} /></div>
          <div className="row kv"><span>Початок</span>
            <span className="picks"><Sel label="Звук на початку" className="start" value={T.startSound(p)} onChange={(v) => set('start', v)}
                opts={[['none', 'Тиша']]} groups={T.SOUND_GROUPS} />
              {T.startSound(p) !== 'none' && <Listen sound={T.startSound(p)} label="Прослухати звук початку" />}</span>
          </div>
        </div>
        <p className="group-foot">Підготовка — час, щоб зручно сісти. Відлік практики почнеться після неї, а на початку прозвучить храмовий дзвін. Без підготовки — тиша.</p>

        <h3 className="group-label">Проміжні дзвони · від початку практики</h3>
        <div className="group glass">
          <AnimatePresence initial={false}>
            {sorted.map(({ b, i }) => {
              const late = b.at >= p.dur;
              return (
                <motion.div key={i} className={'row bell-row' + (late ? ' late' : '')} layout="position"
                  initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring}>
                  <Sel label="Хвилина" className="min" value={late ? '' : b.at} onChange={(v) => setBell(i, 'at', +v)} opts={late ? [['', 'після кінця'], ...minuteOpts] : minuteOpts} />
                  <Sel label="Звук" className="snd" value={b.sound} onChange={(v) => setBell(i, 'sound', v)} groups={T.SOUND_GROUPS} />
                  <Sel label="Удари" value={b.strikes} onChange={(v) => setBell(i, 'strikes', +v)} opts={STRIKES.map(([v]) => [v, '×' + v])} />
                  <Listen sound={b.sound} strikes={b.strikes} />
                  <motion.button type="button" className="bell-x" aria-label="Прибрати дзвін" whileTap={{ scale: 0.85 }}
                    onClick={() => setP((x) => ({ ...x, bells: x.bells.filter((_, j) => j !== i) }))}><Icon n="x" /></motion.button>
                </motion.div>
              );
            })}
          </AnimatePresence>
          <motion.button className="row action accent" whileTap={{ backgroundColor: 'rgba(255,255,255,.06)' }} onClick={addBell} disabled={totalMin < 2}>
            <Icon n="plus" /><span>Додати дзвін</span>
          </motion.button>
          <div className="row kv"><span className="muted">Заповнити: дзвін кожні</span>
            <Sel label="Заповнити рівномірно" value="" onChange={(v) => fill(+v)} opts={[['', '…'], ...[2, 3, 5, 10, 15, 20, 30].map((x) => [x, `${x} хв`])]} />
          </div>
        </div>

        <h3 className="group-label">Кінець</h3>
        <div className="group glass">
          <div className="row kv"><span>Дзвін</span>
            <span className="picks">
              <Sel label="Звук кінця" value={p.end.sound} onChange={(v) => set('end', { ...p.end, sound: v })} groups={T.SOUND_GROUPS} />
              <Sel label="Удари в кінці" value={p.end.strikes} onChange={(v) => set('end', { ...p.end, strikes: +v })} opts={STRIKES.map(([v]) => [v, '×' + v])} />
              <Listen sound={p.end.sound} strikes={p.end.strikes} label="Прослухати звук кінця" />
            </span>
          </div>
        </div>

        <h3 className="group-label">Музика</h3>
        <div className="group glass">
          <div className="row">
            <MusicSelect label={p.musicDays ? 'Основна музика (вимкнена: діє музика по днях)' : 'Музика під час практики'} value={p.music || ''} onChange={(v) => set('music', v || null)}
              first={[['', 'Без музики, тиша']]} folders={folders} disabled={!!p.musicDays} />
          </div>
          <button type="button" className="row kv switch-row" role="switch" aria-checked={!!p.musicDays} onClick={() => { set('musicDays', !p.musicDays); setDaysOpen(true); }}>
            <span>Різна музика по днях</span><span className={'switch' + (p.musicDays ? ' on' : '')} aria-hidden="true"><i /></span>
          </button>
          <AnimatePresence initial={false}>
            {p.musicDays && <motion.div key="days" className="days" initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} transition={spring}>
              <button type="button" className="row kv days-head" aria-expanded={daysOpen} onClick={() => setDaysOpen(!daysOpen)}>
                <span className="muted">{daysSummary(p)}</span>
                <motion.span className="chev" animate={{ rotate: daysOpen ? 90 : 0 }} transition={spring}><Icon n="chev" /></motion.span>
              </button>
              <AnimatePresence initial={false}>
                {daysOpen && <motion.div key="list" style={{ overflow: 'hidden' }} initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} transition={spring}>
                  {T.DAYS.map(([d, name, short]) => (
                    <div key={d} className={'row day-row' + (d === today ? ' today' : '')}>
                      <span className="day-name" title={name}>{short}</span>
                      <MusicSelect label={name} value={p.musicByDay && p.musicByDay[d] && p.musicByDay[d] !== 'none' ? p.musicByDay[d] : ''} folders={folders}
                        onChange={(v) => set('musicByDay', { ...(p.musicByDay || {}), [d]: v || undefined })}
                        first={[['', 'Тиша']]} />
                    </div>
                  ))}
                </motion.div>}
              </AnimatePresence>
            </motion.div>}
          </AnimatePresence>
        </div>
        <p className="group-foot">{p.musicDays
          ? 'Поки увімкнено музику по днях, основна музика не діє: для кожного дня вибирається свій трек або тиша. Сьогоднішній день підсвічено.'
          : 'Музика з плеєра грає разом із таймером, а з кінцевим дзвоном замовкає. Якщо трек коротший — він повторюється.'}</p>

        {!init.isNew && T.hasDefault(p.id) && <>
          <div className="group glass" style={{ marginTop: 26 }}>
            <motion.button className="row action accent" whileTap={{ backgroundColor: 'rgba(255,255,255,.06)' }} onClick={reset}><Icon n="repeat" /><span>Повернути початкові налаштування</span></motion.button>
          </div>
          <p className="group-foot">Назва, час, дзвони й музика цього пресета стануть такими, як були спочатку.</p>
        </>}
        {!init.isNew && <div className="group glass" style={{ marginTop: 26 }}>
          <motion.button className="row action danger" whileTap={{ backgroundColor: 'rgba(255,255,255,.06)' }} onClick={del}><Icon n="trash" /><span>Видалити пресет</span></motion.button>
        </div>}
      </div>
    </motion.div>
  );
}

/* ================= Практика ================= */
const readyInfo = (p) => {
  const a = [T.fmtMin(p.dur)];
  if (p.bells.length) a.push(`${p.bells.length} ${bellsWord(p.bells.length)}`);
  if (p.warmup) a.push(`підготовка ${p.warmup >= 60 ? p.warmup / 60 + ' хв' : p.warmup + ' с'}`);
  return a.join(' · ');
};
const R = 128, LEN = 2 * Math.PI * R;
export function Practice() {
  const { run } = T.useTimer();
  return <AnimatePresence>{run && <PracticeView key={run.preset.id} run={run} />}</AnimatePresence>;
}

function PracticeView({ run }) {
  const p = run.preset, done = run.phase === 'done', warm = run.phase === 'warmup', ready = run.phase === 'ready';
  const frac = warm ? 0 : run.elapsed / run.total;
  const mn = musicName(T.musicFor(p));
  const finish = () => T.stopRun();
  return (
    <motion.div className="practice" role="dialog" aria-modal="true" aria-label={`Практика «${p.name}»`}
      initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={sheet}>
      <div className="pr-top">
        <h2 className="pr-name">{p.name}</h2>
        <p className="pr-phase">{done ? 'Практику завершено' : run.paused ? 'Пауза' : warm ? 'Підготовка' : ready ? readyInfo(p) : mn ? `♪ ${mn}` : T.fmtMin(run.total)}</p>
        {ready && (mn || p.musicDays) && <p className="pr-phase pr-mus">♪ {p.musicDays ? musicLabel(p, true) : mn}</p>}
      </div>

      <div className="pr-dial">
        <svg viewBox="0 0 300 300" aria-hidden="true">
          <circle cx="150" cy="150" r={R} className="pr-track" />
          <motion.circle cx="150" cy="150" r={R} className="pr-arc" transform="rotate(-90 150 150)" strokeDasharray={LEN}
            animate={{ strokeDashoffset: LEN * (1 - frac) }} transition={{ duration: 0.3, ease: 'linear' }} />
          {p.bells.map((b, i) => {
            const a = (b.at / run.total) * 2 * Math.PI - Math.PI / 2;
            const passed = !warm && !ready && run.elapsed >= b.at;
            return <circle key={i} cx={150 + R * Math.cos(a)} cy={150 + R * Math.sin(a)} r={b.strikes > 1 ? 5.5 : 4.2} className={'pr-tick' + (passed ? ' on' : '')} />;
          })}
        </svg>
        <div className="pr-time" role="timer" aria-live="off">
          {done ? <span className="pr-done"><Icon n="check" /></span> : T.fmtClock(run.left)}
          {!done && <small>{ready ? 'натисніть ▶, щоб почати' : run.nextBell != null ? `дзвін через ${T.fmtClock(run.nextBell)}` : warm ? 'до початку' : 'до кінця'}</small>}
        </div>
      </div>

      {done
        ? <div className="pr-end">
            <div className="orn-rule" />
            <p>Дякую за практику</p>
            <motion.button className="btn-primary" whileTap={{ scale: 0.97 }} onClick={finish}>Готово</motion.button>
          </div>
        : ready ? <div className="pr-ctl">
            <motion.button className="glass-btn pr-side" aria-label="Змінити пресет" whileTap={{ scale: 1.1 }} onClick={() => { T.stopRun(true); T.openEditor(p); }}><Icon n="edit" /><span>Змінити</span></motion.button>
            <motion.button className="ctl ctl-play" aria-label="Почати" whileTap={{ scale: 1.06 }} onClick={T.beginRun}><Icon n="play" /></motion.button>
            <motion.button className="glass-btn pr-side" aria-label="Закрити" whileTap={{ scale: 1.1 }} onClick={() => T.stopRun(true)}><Icon n="x" /><span>Закрити</span></motion.button>
          </div>
        : <div className="pr-ctl">
            <motion.button className="glass-btn pr-side" aria-label="Темний екран" whileTap={{ scale: 1.1 }} onClick={() => T.setDark(true)}><Icon n="moon" /><span>Темно</span></motion.button>
            <motion.button className="ctl ctl-play" aria-label={run.paused ? 'Продовжити' : 'Пауза'} whileTap={{ scale: 1.06 }} onClick={run.paused ? T.resumeRun : T.pauseRun}>
              <Icon n={run.paused ? 'play' : 'pause'} />
            </motion.button>
            <motion.button className="glass-btn pr-side" aria-label="Завершити практику" whileTap={{ scale: 1.1 }}
              onClick={async () => { if (await ask('Завершити практику?', '', 'Завершити')) finish(); }}><Icon n="x" /><span>Завершити</span></motion.button>
          </div>}

      <AnimatePresence>{run.dark && !done && <Dark key="dark" run={run} />}</AnimatePresence>
    </motion.div>
  );
}

// Темний екран: чорне тло й лише цифри. Цифри щохвилини трохи зміщуються, щоб не «випалювати» OLED-екран.
function Dark({ run }) {
  const [hint, setHint] = useState(true);
  useEffect(() => { const id = setTimeout(() => setHint(false), 3500); return () => clearTimeout(id); }, []);
  const k = Math.floor((run.elapsed + (run.phase === 'warmup' ? 0 : run.warm)) / 60);
  const dx = Math.sin(k * 1.7) * 40, dy = Math.cos(k * 1.3) * 90;
  return (
    <motion.div className="dark" onClick={() => T.setDark(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.6 }}>
      <motion.div className="dark-time" animate={{ x: dx, y: dy }} transition={{ duration: 2, ease: 'easeInOut' }}>
        {T.fmtClock(run.left)}
        {run.paused && <small>пауза</small>}
      </motion.div>
      <AnimatePresence>{hint && <motion.p key="h" className="dark-hint" exit={{ opacity: 0 }} transition={{ duration: 1 }}>Торкніться, щоб показати керування</motion.p>}</AnimatePresence>
    </motion.div>
  );
}
