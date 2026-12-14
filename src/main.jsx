import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import * as C from './core.js';
import './player.js';
import App from './App.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
C.load().then(revealApp);

// Service worker тримає сам застосунок у пам'яті телефону, щоб він відкривався без інтернету
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => {});

/* Показати інтерфейс, коли все на місці: шрифт завантажено, а відступи iPhone
   (виріз/острівець зверху) вже відомі — у застосунку з іконки iOS іноді повідомляє їх із запізненням. */
async function revealApp() {
  const done = () => document.documentElement.classList.remove('booting');
  const safety = setTimeout(done, 1200);       // за будь-яких умов — не довше 1.2 с
  try {
    await Promise.race([document.fonts.ready, C.sleep(500)]);
    if (navigator.standalone) {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top);visibility:hidden';
      document.body.appendChild(probe);
      for (let i = 0; i < 20 && probe.offsetHeight === 0; i++) await C.sleep(25);
      probe.remove();
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  } catch (_) { /* показуємо як є */ }
  clearTimeout(safety);
  done();
}
