// Supabase Edge Function: sync-google-photos
// Extrae las imágenes públicas de un álbum compartido de Google Photos (photos.app.goo.gl/... o photos.google.com/share/...)

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function extractAlbumData(html: string) {
  const titleMatch = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i) || html.match(/<title>([^<]+)<\/title>/i);
  let title = titleMatch ? titleMatch[1].replace(/\s*-\s*Google Photos.*$/i, '').trim() : 'Álbum Google Photos';
  title = title.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');

  const ogImgMatch = html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i);
  const ogImg = ogImgMatch ? ogImgMatch[1].split('=')[0] + '=w1200' : '';

  const found = new Set<string>();
  const regex = /https:\/\/lh3\.googleusercontent\.com\/pw\/[A-Za-z0-9_-]+/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(html)) !== null) {
    found.add(m[0]);
  }

  // Fallback para otros formatos antiguos de googleusercontent
  if (found.size === 0) {
    const fallbackRegex = /https:\/\/lh3\.googleusercontent\.com\/[A-Za-z0-9_/-]{35,}/g;
    while ((m = fallbackRegex.exec(html)) !== null) {
      if (!m[0].includes('=s') && !m[0].includes('/a/')) {
        found.add(m[0].split('=')[0]);
      }
    }
  }

  const photos = [...found].map((baseUrl, idx) => ({
    url: `${baseUrl}=w1600`,
    thumbUrl: `${baseUrl}=w600`,
    order: idx
  }));

  return {
    title,
    coverUrl: ogImg || photos[0]?.thumbUrl || '',
    photos,
    syncedAt: new Date().toISOString()
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const albumUrl = String(body?.albumUrl || '').trim();
    if (!albumUrl) {
      return new Response(JSON.stringify({ error: 'albumUrl es obligatorio' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const parsed = new URL(albumUrl);
    const allowedHosts = ['photos.app.goo.gl', 'photos.google.com'];
    if (!allowedHosts.includes(parsed.hostname)) {
      return new Response(JSON.stringify({ error: 'Solo se admiten enlaces de photos.app.goo.gl o photos.google.com' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const resp = await fetch(parsed.toString(), {
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml'
      }
    });

    if (!resp.ok) {
      return new Response(JSON.stringify({ error: `Google Photos devolvió HTTP ${resp.status}` }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const html = await resp.text();
    const data = extractAlbumData(html);
    if (!data.photos.length) {
      return new Response(
        JSON.stringify({ error: 'No se pudieron extraer fotos. Verifica que el álbum sea público (compartir enlace).' }),
        { status: 422, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message || 'Error interno' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});
