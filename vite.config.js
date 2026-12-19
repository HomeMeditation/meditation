import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import glissePatch from './glisse-patch.js';

// Сайт живе за адресою https://homemeditation.github.io/meditation/
// Service worker збирається разом із сайтом: у нього вписується список усіх файлів поточної версії,
// щоб застосунок повністю відкривався без інтернету.
function serviceWorker() {
  const walk = (dir, base = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name), base + e.name + '/') : [base + e.name]);
  return {
    name: 'service-worker',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = ['./', ...Object.keys(bundle).filter((f) => f !== 'index.html'), ...walk('public')];
      const version = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
      const source = fs.readFileSync('src/sw.js', 'utf8')
        .replace('__VERSION__', version)
        .replace('__FILES__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  base: '/meditation/',
  plugins: [glissePatch(), react(), serviceWorker()],
  // Glisse не пакуємо наперед у режимі розробки — інакше латка до нього не дійде
  optimizeDeps: { exclude: ['glisse'] },
  server: { port: 8123, strictPort: true },
});
