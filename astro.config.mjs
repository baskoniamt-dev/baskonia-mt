import { defineConfig } from 'astro/config';

function googlePhotosDevProxy() {
  return {
    name: 'bmt-google-photos-dev-proxy',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/sync-google-photos', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }
        try {
          const chunks = [];
          for await (const ch of req) chunks.push(Buffer.from(ch));
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          const albumUrl = String(body.albumUrl || '').trim();
          const parsed = new URL(albumUrl);
          if (!['photos.app.goo.gl', 'photos.google.com'].includes(parsed.hostname)) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'URL no válida. Usa un enlace compartido de Google Photos.' }));
            return;
          }
          const resp = await fetch(parsed.toString(), {
            redirect: 'follow',
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
              Accept: 'text/html,application/xhtml+xml'
            }
          });
          if (!resp.ok) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: `Google Photos devolvió HTTP ${resp.status}` }));
            return;
          }
          const html = await resp.text();
          const titleMatch =
            html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i) || html.match(/<title>([^<]+)<\/title>/i);
          let title = titleMatch ? titleMatch[1].replace(/\s*-\s*Google Photos.*$/i, '').trim() : 'Álbum Google Photos';
          title = title.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
          const ogImgMatch = html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i);
          const ogImg = ogImgMatch ? ogImgMatch[1].split('=')[0] + '=w1200' : '';

          const found = new Set();
          const regex = /https:\/\/lh3\.googleusercontent\.com\/pw\/[A-Za-z0-9_-]+/g;
          let m;
          while ((m = regex.exec(html)) !== null) found.add(m[0]);
          if (found.size === 0) {
            const fb = /https:\/\/lh3\.googleusercontent\.com\/[A-Za-z0-9_/-]{35,}/g;
            while ((m = fb.exec(html)) !== null) {
              if (!m[0].includes('=s') && !m[0].includes('/a/')) found.add(m[0].split('=')[0]);
            }
          }
          const photos = [...found].map((u, idx) => ({
            url: `${u}=w1600`,
            thumbUrl: `${u}=w600`,
            order: idx
          }));
          res.statusCode = photos.length ? 200 : 422;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify(
              photos.length
                ? { title, coverUrl: ogImg || photos[0].thumbUrl, photos, syncedAt: new Date().toISOString() }
                : { error: 'No se encontraron fotos públicas en ese enlace.' }
            )
          );
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: (err && err.message) || 'Error al sincronizar' }));
        }
      });
    }
  };
}

export default defineConfig({
  site: process.env.SITE_URL || 'https://baskoniamt-dev.github.io',
  base: process.env.BASE_PATH || '/',
  compressHTML: true,
  vite: {
    plugins: [googlePhotosDevProxy()]
  }
});
