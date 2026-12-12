// Cloudflare Worker: посередник між плеєром і Google Drive.
// Google не віддає файли Drive напряму веб-сторінкам, тому Worker бере файл на сервері
// і передає його плеєру. Віддає лише публічні файли Google Drive і лише сайту плеєра.
// ?id=ФАЙЛ — оригінал; ?id=ФАЙЛ&thumb=w1290 — зменшена копія зображення (ширина в пікселях).

const ALLOWED_ORIGINS = ['https://homemeditation.github.io', 'http://localhost:8123'];

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': allowed ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Range',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Content-Type',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: cors });
    if (!allowed) return new Response('Forbidden', { status: 403, headers: cors });

    const params = new URL(request.url).searchParams;
    const id = params.get('id') || '';
    const thumb = params.get('thumb') || '';
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(id)) return json({ error: 'bad_id' }, 400, cors);
    if (thumb && !/^w[0-9]{2,4}$/.test(thumb)) return json({ error: 'bad_thumb' }, 400, cors);

    const url = thumb
      ? 'https://drive.google.com/thumbnail?id=' + id + '&sz=' + thumb
      : 'https://drive.usercontent.google.com/download?id=' + id + '&export=download&confirm=t';
    const headers = {};
    const range = request.headers.get('Range');
    if (range && !thumb) headers.Range = range;

    let upstream;
    try {
      upstream = await fetch(url, { headers, redirect: 'follow' });
    } catch (e) {
      return json({ error: 'upstream_failed', message: String(e) }, 502, cors);
    }
    const type = upstream.headers.get('Content-Type') || '';
    if (!upstream.ok || type.includes('text/html')) {
      return json({ error: 'drive_refused', status: upstream.status }, 502, cors);
    }
    const out = new Headers(cors);
    for (const h of ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges']) {
      const v = upstream.headers.get(h);
      if (v) out.set(h, v);
    }
    if (thumb) out.set('Cache-Control', 'public, max-age=86400');
    return new Response(upstream.body, { status: upstream.status, headers: out });
  },
};

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}
