// Таймер: список пресетів, редактор і екран практики з «темним екраном» (видно лише цифри).
import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import * as C from './core.js';
import * as T from './timer.js';
import { Icon } from './icons.jsx';
import { itemV, textV, spring, ask } from './ui.jsx';

const { state } = C;
const sheet = { type: 'spring', stiffness: 300, damping: 34 };
const bellsWord = (n) => C.plural(n, 'дзвін', 'дзвони', 'дзвонів');
const musicName = (id) => { const f = T.findTrack(id); return f ? C.displayName(f.t.name) : null; };

/* ================= Список пресетів ================= */
export function TimerScreen() {
  const { presets } = T.useTimer();
  return <>
    <motion.div variants={textV} className="large-title">
      <h1>Таймер</h1>
      <p className="subtitle">{presets.length} {C.plural(presets.length, 'пресет', 'пресети', 'пресетів')}</p>
    </motion.div>
    <motion.div variants={itemV}>
      <ul className="list glass">
        {presets.map((p) => <PresetRow key={p.id} p={p} />)}
      </ul>
    </motion.div>
    <motion.div variants={itemV}>
      <div className="group glass" style={{ marginTop: 14 }}>
        <motion.button className="row action accent" whileTap={{ backgroundColor: 'rgba(255,255,255,.06)' }} onClick={() => T.openEditor(null)}>
          <Icon n="plus" /><span>Новий пресет</span>
        </motion.button>
      </div>
      <p className="group-foot">Дотик до пресета відкриває таймер, відлік починається кнопкою ▶. Олівець — змінити дзвони, час і музику.</p>
    </motion.div>
  </>;
}

function PresetRow({ p }) {
  const parts = [T.fmtMin(p.dur)];
  if (p.bells.length) parts.push(`${p.bells.length} ${bellsWord(p.bells.length)}`);
  if (p.warmup) parts.push(`підготовка ${p.warmup >= 60 ? p.warmup / 60 + ' хв' : p.warmup + ' с'}`);
  const mn = p.music && musicName(p.music);
  return (
    <motion.li className="track preset" whileTap={{ scale: 0.985 }} onClick={() => T.openPreset(p)}>
      <div className="art art-sm" aria-hidden="true"><Icon n={mn ? 'note' : 'timer'} /></div>
      <div className="info" role="button" tabIndex={0} aria-label={`${p.name}, ${parts.join(', ')}`}
        onKeyDown={(e) => { if (e.key === 'Enter') T.openPreset(p); }}>
        <div className="name">{p.name}</div>
        <div className="meta">{parts.join(' · ')}{mn && <> · <span className="mus">♪ {mn}</span></>}</div>
      </div>
      <motion.button className="dl" type="button" aria-label={`Змінити «${p.name}»`} whileTap={{ scale: 0.82 }} transition={spring}
        onClick={(e) => { e.stopPropagation(); T.openEditor(p); }}>
        <Icon n="edit" />
      </motion.button>
    </motion.li>
  );
}

/* ================= Редактор ================= */
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const WARMUPS = [[0, 'Без підготовки'], [10, '10 секунд'], [30, '30 секунд'], [60, '1 хвилина'], [120, '2 хвилини'], [300, '5 хвилин']];
const STRIKES = [[1, '1 удар'], [2, '2 удари'], [3, '3 удари']];
const Sel = ({ value, onChange, opts, label, className = '' }) => (
  <select className={'pick ' + className} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
    {opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
  </select>
);
const Listen = ({ sound, strikes, label }) => (
  <motion.button type="button" className="listen" aria-label={label || 'Прослухати'} whileTap={{ scale: 0.85 }} onClick={() => T.previewSound(sound, strikes)}>
    <Icon n="bell" />
  </motion.button>
);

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
  useEffect(() => { document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, []);

  const setDur = (h, mm) => set('dur', Math.max(1, h * 60 + mm) * 60);
  const setBell = (i, k, v) => setP((x) => ({ ...x, bells: x.bells.map((b, j) => (j === i ? { ...b, [k]: v } : b)) }));
  const addBell = () => setP((x) => {
    const last = x.bells.length ? Math.max(...x.bells.map((b) => b.at)) : 0;
    const at = Math.min(last + 300, x.dur - 60);
    const sound = x.bells.length ? x.bells[x.bells.length - 1].sound : 'bowl';
    return { ...x, bells: [...x.bells, { at: Math.max(60, at), sound, strikes: 1 }] };
  });
  const fill = (every) => {
    if (!every) return;
    const bells = [];
    for (let s = every * 60; s < p.dur; s += every * 60) bells.push({ at: s, sound: p.bells[0] ? p.bells[0].sound : 'bowl', strikes: 1 });
    set('bells', bells);
  };
  const save = () => { T.savePreset(p); T.closeEditor(); C.toast('Пресет збережено', 'ok'); };
  const del = async () => {
    if (!await ask('Видалити пресет?', `«${p.name || 'Без назви'}» зникне зі списку.`)) return;
    T.deletePreset(p.id); T.closeEditor();
  };
  const folders = (state.library && state.library.folders) || [];
  const sounds = Object.entries(T.SOUNDS);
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
          <div className="row kv"><span>Підготовка</span><Sel label="Підготовка" value={p.warmup} onChange={(v) => set('warmup', +v)} opts={WARMUPS} /></div>
          <div className="row kv"><span>Початок</span>
            <span className="picks"><Sel label="Звук на початку" value={p.start} onChange={(v) => set('start', v)} opts={Object.entries(T.START_SOUNDS)} />
              {p.start !== 'none' && <Listen sound="soft" label="Прослухати звук початку" />}</span>
          </div>
        </div>
        <p className="group-foot">Підготовка — час, щоб зручно сісти. Відлік практики почнеться після неї.</p>

        <h3 className="group-label">Проміжні дзвони · від початку практики</h3>
        <div className="group glass">
          <AnimatePresence initial={false}>
            {sorted.map(({ b, i }) => {
              const late = b.at >= p.dur;
              return (
                <motion.div key={i} className={'row bell-row' + (late ? ' late' : '')} layout="position"
                  initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring}>
                  <Sel label="Хвилина" className="min" value={late ? '' : b.at} onChange={(v) => setBell(i, 'at', +v)} opts={late ? [['', 'після кінця'], ...minuteOpts] : minuteOpts} />
                  <Sel label="Звук" className="snd" value={b.sound} onChange={(v) => setBell(i, 'sound', v)} opts={sounds} />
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
              <Sel label="Звук кінця" value={p.end.sound} onChange={(v) => set('end', { ...p.end, sound: v })} opts={sounds} />
              <Sel label="Удари в кінці" value={p.end.strikes} onChange={(v) => set('end', { ...p.end, strikes: +v })} opts={STRIKES.map(([v]) => [v, '×' + v])} />
              <Listen sound={p.end.sound} strikes={p.end.strikes} label="Прослухати звук кінця" />
            </span>
          </div>
        </div>

        <h3 className="group-label">Музика</h3>
        <div className="group glass">
          <div className="row">
            <select className="pick wide" aria-label="Музика під час практики" value={p.music || ''} onChange={(e) => set('music', e.target.value || null)}>
              <option value="">Без музики, тиша</option>
              {p.music && !T.findTrack(p.music) && <option value={p.music}>Трек більше не знайдено</option>}
              {folders.map((f) => (
                <optgroup key={f.name} label={f.name}>
                  {f.tracks.map((t) => <option key={t.id} value={t.id}>{C.displayName(t.name)}{C.isDownloaded(t) ? '' : ' (не завантажено)'}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
        </div>
        <p className="group-foot">Музика з плеєра грає разом із таймером, а з кінцевим дзвоном замовкає. Якщо трек коротший — він повторюється.</p>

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
  const mn = p.music && musicName(p.music);
  const finish = () => T.stopRun();
  return (
    <motion.div className="practice" role="dialog" aria-modal="true" aria-label={`Практика «${p.name}»`}
      initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={sheet}>
      <div className="pr-top">
        <h2 className="pr-name">{p.name}</h2>
        <p className="pr-phase">{done ? 'Практику завершено' : run.paused ? 'Пауза' : warm ? 'Підготовка' : ready ? readyInfo(p) : mn ? `♪ ${mn}` : T.fmtMin(run.total)}</p>
        {ready && mn && <p className="pr-phase pr-mus">♪ {mn}</p>}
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
              onClick={async () => { if (await ask('Завершити практику?', 'Дзвони, що лишились, не прозвучать.', 'Завершити')) finish(); }}><Icon n="x" /><span>Завершити</span></motion.button>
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
