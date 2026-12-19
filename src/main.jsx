import { StrictMode, Component } from 'react';
import { createRoot } from 'react-dom/client';
import * as C from './core.js';
import './player.js';
import App from './App.jsx';
import './styles.css';

// Якщо щось несподівано зламається — замість порожнього екрана показуємо кнопку перезапуску (музика тим часом грає далі)
class Guard extends Component {
  state = { err: null };
  static getDerivedStateFromError(err) { return { err }; }
  componentDidCatch(err) { console.error(err); }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="crash">
        <p>Щось пішло не так.</p>
        <button className="btn-primary" onClick={() => location.reload()}>Перезапустити</button>
        <small>{String(this.state.err && this.state.err.message || this.state.err)}</small>
      </div>
    );
  }
}

createRoot(document.getElementById('root')).render(<StrictMode><Guard><App /></Guard></StrictMode>);
C.load().then(revealApp);

// Chrome на Android справді вигинає сторінку під склом Glisse щокадру й сильно гальмує. Вигин там вимикаємо
// (офіційний перемикач Glisse), розмиття лишається.
if (/Android/i.test(navigator.userAgent)) document.documentElement.setAttribute('data-glisse-refraction', 'off');

// Service worker тримає сам застосунок у пам'яті телефону, щоб він відкривався без інтернету
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => {});

/* Показати інтерфейс, коли все на місці: шрифт завантажено, а відступи iPhone
   (виріз/острівець зверху) вже відомі — у застосунку з іконки iOS іноді повідомляє їх із запізненням. */
async function revealApp() {
  const done = () => document.documentElement.classList.remove('booting');
  const safety = setTimeout(done, 2000);       // за будь-яких умов — не довше 2 с
  try {
    await Promise.race([document.fonts.ready, C.sleep(500)]);
    if (navigator.standalone) {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top);visibility:hidden';
      document.body.appendChild(probe);
      for (let i = 0; i < 20 && probe.offsetHeight === 0; i++) await C.sleep(25);
      probe.remove();
    }
    // Чекаємо, поки React справді намалює екран зі списком: інакше інколи на мить було видно саму нижню панель
    for (let i = 0; i < 60 && !document.querySelector('main.screen .large-title'); i++) await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  } catch (_) { /* показуємо як є */ }
  clearTimeout(safety);
  done();
}
