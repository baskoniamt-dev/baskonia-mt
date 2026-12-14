import { I18N_ES } from '../data/i18n';
import {
  loadStore,
  subscribeStore,
  addRegistration,
  generateIcsForActivity,
  hydrateStoreFromSupabase,
  withBase,
  type BmtStoreData,
  type ActivityItem
} from '../lib/bmtStore';
import {
  calculateFederationBreakdown,
  resolveTariff,
  todayISO,
  type FederationAddonId,
  type FederationModalityId,
  type FederationScopeId
} from '../lib/membersCore';

declare global {
  interface Window {
    T: (s: string) => string;
    BMT_LANG: () => 'eu' | 'es';
    setLang: (l: 'eu' | 'es', save?: boolean) => void;
    i18nApply: (root?: Node) => void;
    jspdf?: any;
  }
}

export function initHomeClient(): void {
  const KEY = 'bmt-lang';
  let LANG: 'eu' | 'es' = (() => {
    try {
      const s = localStorage.getItem(KEY);
      if (s === 'eu' || s === 'es') return s;
    } catch {
      // ignore
    }
    return 'eu';
  })();

  let currentStore: BmtStoreData = loadStore();

  // Estados de interfaz dinámica
  const sectionMode: Record<'ikastaroa' | 'irteera' | 'jardunaldia', 'upcoming' | 'chronicles'> = {
    ikastaroa: 'upcoming',
    irteera: 'upcoming',
    jardunaldia: 'upcoming'
  };

  let calView: 'upcoming' | 'month' | 'year' = 'upcoming';
  let calCat: 'all' | ActivityItem['category'] = 'all';
  const initCalDate = new Date();
  let calMonth = initCalDate.getMonth(); // 0..11
  let calYear = initCalDate.getFullYear();

  let selectedGalleryYear: number | null = null;
  let openAlbumId: string | null = null;
  let lbPhotos: { url: string; caption: string }[] = [];
  let lbIndex = 0;

  function escapeHtml(s: string): string {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ===== I18N HELPERS ===== */
  function core(raw: string) {
    const m = raw.match(/^([\s\u00A0]*)([\s\S]*?)([\s\u00A0]*)$/);
    return m ? { pre: m[1], txt: m[2], post: m[3] } : { pre: '', txt: raw, post: '' };
  }
  function lookup(t: string): string | undefined {
    let v = I18N_ES[t];
    if (v === undefined) {
      const m = t.match(/^(\d+)\s+plaza$/);
      if (m) v = m[1] + ' plazas';
    }
    if (v === undefined) {
      const m2 = t.match(/^Lekuak:\s*(.+)$/);
      if (m2) v = 'Plazas: ' + m2[1];
    }
    return v;
  }
  function translate(raw: string): string | null {
    const c = core(raw);
    if (!c.txt) return null;
    const v = lookup(c.txt);
    return v === undefined ? null : c.pre + v + c.post;
  }

  window.T = (s: string) => {
    if (LANG !== 'es') return s;
    const v = lookup(String(s).trim());
    return v === undefined ? s : v;
  };
  window.BMT_LANG = () => LANG;

  const ATTRS = ['placeholder', 'alt', 'title', 'aria-label'];
  function applyTo(root: Node = document.body) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentNode as HTMLElement | null;
        if (!p) return NodeFilter.FILTER_REJECT;
        const tag = p.nodeName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEXTAREA')
          return NodeFilter.FILTER_REJECT;
        if (p.closest && p.closest('[data-i18n-skip]')) return NodeFilter.FILTER_REJECT;
        if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes: any[] = [];
    let n: Node | null;
    while ((n = w.nextNode())) nodes.push(n);
    nodes.forEach((node) => {
      if (node.__eu === undefined) node.__eu = node.nodeValue;
      if (LANG === 'eu') {
        if (node.nodeValue !== node.__eu) node.nodeValue = node.__eu;
        return;
      }
      const t = translate(node.__eu);
      if (t !== null && node.nodeValue !== t) node.nodeValue = t;
    });

    const rootEl = root as Element;
    if (rootEl.querySelectorAll) {
      const sel = ATTRS.map((a) => '[' + a + ']').join(',');
      rootEl.querySelectorAll(sel).forEach((el: any) => {
        if (el.closest('[data-i18n-skip]')) return;
        ATTRS.forEach((a) => {
          if (!el.hasAttribute(a)) return;
          const k = '__eu_' + a;
          if (el[k] === undefined) el[k] = el.getAttribute(a);
          if (LANG === 'eu') {
            el.setAttribute(a, el[k]);
            return;
          }
          const t = translate(el[k]);
          if (t !== null) el.setAttribute(a, t);
        });
      });
    }
  }

  function refreshSwitches() {
    document.querySelectorAll('.langsw').forEach((sw) => {
      sw.querySelectorAll('button').forEach((b) => {
        const btn = b as HTMLButtonElement;
        const on = btn.dataset.lang === LANG;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    });
  }

  /* ===== HEADER & DRAWER ===== */
  const header = document.getElementById('header')!;
  const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 40);
  onScroll();
  addEventListener('scroll', onScroll, { passive: true });
  const drawer = document.getElementById('drawer')!;
  document.getElementById('burger')!.onclick = () => drawer.classList.add('open');
  document.getElementById('drawerClose')!.onclick = () => drawer.classList.remove('open');
  drawer.querySelectorAll('a').forEach((a) => {
    (a as HTMLElement).onclick = () => drawer.classList.remove('open');
  });

  /* ===== INTERSECTION OBSERVERS ===== */
  const io = new IntersectionObserver(
    (es) =>
      es.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          io.unobserve(e.target);
        }
      }),
    { threshold: 0.12 }
  );
  function observeReveals(root: ParentNode = document) {
    root.querySelectorAll('.reveal:not(.in)').forEach((el) => io.observe(el));
  }
  observeReveals();

  const cAnim = (el: HTMLElement) => {
    const t = +(el.dataset.target || 0);
    const s = el.dataset.suffix || '';
    const d = 1400;
    const st = performance.now();
    const yr = t > 1900;
    const fr = yr ? t - 60 : 0;
    const step = (n: number) => {
      const p = Math.min((n - st) / d, 1);
      const e = 1 - Math.pow(1 - p, 3);
      const v = Math.round(fr + (t - fr) * e);
      el.textContent = v.toLocaleString('eu') + s;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const sIO = new IntersectionObserver(
    (es) =>
      es.forEach((e) => {
        if (e.isIntersecting) {
          cAnim(e.target as HTMLElement);
          sIO.unobserve(e.target);
        }
      }),
    { threshold: 0.6 }
  );
  document.querySelectorAll('.stat__num').forEach((el) => sIO.observe(el));

  /* ===== LIGHTBOX CON NAVEGACIÓN ===== */
  const lb = document.getElementById('lightbox')!;
  const lbImg = document.getElementById('lbImg') as HTMLImageElement;
  const lbPrev = document.getElementById('lbPrev') as HTMLButtonElement;
  const lbNext = document.getElementById('lbNext') as HTMLButtonElement;
  const lbMeta = document.getElementById('lbMeta') as HTMLElement;

  function renderLightboxFrame() {
    const item = lbPhotos[lbIndex];
    if (!item) return;
    lbImg.src = withBase(item.url);
    lbImg.alt = item.caption || 'Baskonia Mendi Taldea';
    const multi = lbPhotos.length > 1;
    lbPrev.style.display = multi ? 'grid' : 'none';
    lbNext.style.display = multi ? 'grid' : 'none';
    lbMeta.style.display = multi || item.caption ? 'block' : 'none';
    lbMeta.textContent = `${lbIndex + 1} / ${lbPhotos.length}${item.caption ? ' · ' + item.caption : ''}`;
  }

  function openLightbox(photos: { url: string; caption: string }[], startIdx = 0) {
    lbPhotos = photos;
    lbIndex = Math.max(0, Math.min(photos.length - 1, startIdx));
    renderLightboxFrame();
    lb.classList.add('open');
  }

  document.getElementById('lbClose')!.onclick = () => lb.classList.remove('open');
  lbPrev.onclick = (e) => {
    e.stopPropagation();
    if (!lbPhotos.length) return;
    lbIndex = (lbIndex - 1 + lbPhotos.length) % lbPhotos.length;
    renderLightboxFrame();
  };
  lbNext.onclick = (e) => {
    e.stopPropagation();
    if (!lbPhotos.length) return;
    lbIndex = (lbIndex + 1) % lbPhotos.length;
    renderLightboxFrame();
  };
  lb.onclick = (e) => {
    if (e.target === lb) lb.classList.remove('open');
  };

  /* ===== REGISTRATION MODAL (#ficha) ===== */
  const ficha = document.getElementById('ficha')!;
  const fForm = document.getElementById('fichaForm')!;
  const fOk = document.getElementById('fichaOk')!;
  const bazkideSel = document.getElementById('f-bazkide') as HTMLSelectElement;
  const zbkWrap = document.getElementById('f-bazkidezbk-wrap')!;

  function toggleZbk() {
    zbkWrap.style.display = bazkideSel.value === 'bai' ? 'flex' : 'none';
  }
  bazkideSel.onchange = toggleZbk;
  let curAct: string | null = null;

  function openFicha(actId: string, title: string) {
    curAct = actId;
    document.getElementById('fichaTitle')!.textContent = title;
    fForm.style.display = 'block';
    fOk.style.display = 'none';
    bazkideSel.value = 'bai';
    toggleZbk();
    ['f-izena', 'f-abizenak', 'f-nan', 'f-jaiotza', 'f-tel', 'f-eposta', 'f-bazkidezbk', 'f-oharrak'].forEach(
      (id) => ((document.getElementById(id) as HTMLInputElement).value = '')
    );
    document.getElementById('detail')!.classList.remove('open');
    ficha.classList.add('open');
  }

  document.getElementById('fichaSubmit')!.onclick = async () => {
    const izena = (document.getElementById('f-izena') as HTMLInputElement).value.trim();
    const abizenak = (document.getElementById('f-abizenak') as HTMLInputElement).value.trim();
    const eposta = (document.getElementById('f-eposta') as HTMLInputElement).value.trim();
    if (!izena || !abizenak || !eposta) {
      alert(window.T('Bete izena, abizenak eta e-posta mesedez.'));
      return;
    }
    const bazkidea = bazkideSel.value === 'bai';
    const btn = document.getElementById('fichaSubmit') as HTMLButtonElement;
    btn.disabled = true;
    btn.textContent = window.T('Bidaltzen…');
    try {
      await addRegistration({
        activity_key: curAct || 'general',
        activity_title: document.getElementById('fichaTitle')!.textContent || '',
        izena,
        abizenak,
        nan: (document.getElementById('f-nan') as HTMLInputElement).value.trim(),
        jaiotza: (document.getElementById('f-jaiotza') as HTMLInputElement).value || '',
        telefonoa: (document.getElementById('f-tel') as HTMLInputElement).value.trim(),
        eposta,
        bazkidea,
        bazkide_zenbakia: bazkidea ? (document.getElementById('f-bazkidezbk') as HTMLInputElement).value.trim() : '',
        oharrak: (document.getElementById('f-oharrak') as HTMLTextAreaElement).value.trim()
      });
      fForm.style.display = 'none';
      fOk.style.display = 'block';
      const subEl = document.querySelector('#fichaOk .sub');
      if (subEl) {
        subEl.textContent = window.T('Zure izen-ematea jaso dugu. Eskerrik asko.');
      }
    } catch (e: any) {
      alert('Errorea: ' + e.message);
    } finally {
      btn.disabled = false;
      btn.textContent = window.T('Bidali izen-ematea');
    }
  };

  /* ===== ACTIVITY DETAIL MODAL + CRÓNICA (#detail) ===== */
  function actInfo(i: ActivityItem['info']) {
    if (!i) return '';
    const tStr = (s: string) => window.T(s);
    const val = (v: any) =>
      Array.isArray(v)
        ? '<ul class="dt-ul">' + v.map((x) => '<li>' + escapeHtml(tStr(String(x))) + '</li>').join('') + '</ul>'
        : escapeHtml(tStr(String(v)));
    const row = (ic: string, k: string, v: any) =>
      v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)
        ? ''
        : '<div class="dt-row"><span class="dt-k"><i>' +
          ic +
          '</i>' +
          escapeHtml(tStr(k)) +
          '</span><span class="dt-v">' +
          val(v) +
          '</span></div>';
    const wl =
      i.wikiloc && i.wikiloc.length
        ? '<ul class="dt-ul">' +
          i.wikiloc
            .map((w) => '<li><a href="' + escapeHtml(w.u) + '" target="_blank" rel="noopener">' + escapeHtml(tStr(w.t)) + '</a></li>')
            .join('') +
          '</ul>'
        : '';
    return (
      '<div class="dt-sec"><h4>' +
      escapeHtml(tStr('Informazioa')) +
      '</h4><div class="dt-info">' +
      row('&#128197;', 'Noiz', i.noiz) +
      row('&#128347;', 'Ordutegia', i.ordutegia) +
      row('&#128205;', 'Non', i.non) +
      row('&#127956;', 'Zer', i.zer) +
      row('&#128506;', 'Planninga', i.planninga) +
      row('&#9968;', 'Zailtasuna', i.zailtasuna) +
      row('&#128652;', 'Irteera-orduak', i.geltokiak) +
      row('&#128101;', 'Plazak', i.plazak) +
      row('&#128181;', 'Prezioa', i.prezioa) +
      row('&#128179;', 'Ordainketa', i.ordainketa) +
      row('&#128221;', 'Izena ematea', i.izena) +
      row('&#127968;', 'Bulegoa', i.bulegoa) +
      row('&#128100;', 'Antolatzailea', i.antolatzailea) +
      row('&#128222;', 'Telefonoa', i.telefonoa) +
      row('&#128279;', 'Wikiloc', wl) +
      '</div></div>'
    );
  }

  function actLaster() {
    return (
      '<div class="dt-laster"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 7v5l3 2"/></svg>' +
      '<div><b>' +
      window.T('Laster, informazio gehiago') +
      '</b><span>' +
      window.T(
        'Jarduera honen xehetasunak (ordutegia, prezioa, izen-ematea eta plazak) laster argitaratuko ditugu hemen bertan.'
      ) +
      '</span></div></div>'
    );
  }

  function getCategoryLabel(cat: ActivityItem['category']): string {
    if (LANG === 'es') {
      if (cat === 'ikastaroa') return 'Curso';
      if (cat === 'irteera') return 'Salida';
      if (cat === 'jardunaldia') return 'Jornada';
      return 'Evento';
    }
    if (cat === 'ikastaroa') return 'Ikastaroa';
    if (cat === 'irteera') return 'Irteera';
    if (cat === 'jardunaldia') return 'Jardunaldia';
    return 'Ekitaldia';
  }

  function formatSeatBadge(a: ActivityItem): { text: string; cls: string; available: number } {
    const available = Math.max(0, (a.capacity || 0) - (a.occupied || 0));
    if (a.chronicle?.enabled) {
      return {
        text: LANG === 'es' ? 'Crónica' : 'Kronika',
        cls: 'chronicle-pill',
        available: 0
      };
    }
    if (a.status === 'soon') {
      return {
        text: LANG === 'es' ? 'Próximamente' : 'Laster',
        cls: 'lekuak laster-badge',
        available: 0
      };
    }
    if (a.status === 'closed') {
      return {
        text: LANG === 'es' ? 'Cerrado' : 'Itxita',
        cls: 'lekuak betea',
        available: 0
      };
    }
    if (a.status === 'full' || (a.capacity > 0 && available === 0)) {
      return {
        text: LANG === 'es' ? 'Completo (0 plazas)' : 'Betea (0 plaza)',
        cls: 'lekuak betea',
        available: 0
      };
    }
    if (a.capacity > 0) {
      const warn = available <= 6 ? ' warn' : '';
      const txt =
        a.occupied > 0
          ? LANG === 'es'
            ? `${available} / ${a.capacity} plazas libres`
            : `${available} / ${a.capacity} plaza libre`
          : LANG === 'es'
            ? `${a.capacity} plazas`
            : `${a.capacity} plaza`;
      return { text: txt, cls: 'lekuak' + warn, available };
    }
    return { text: '', cls: 'lekuak', available: 0 };
  }

  function renderChronicleHtml(a: ActivityItem): { html: string; albumId?: string } {
    const ch = a.chronicle;
    if (!ch || !ch.enabled) return { html: '' };
    const title = LANG === 'es' ? ch.title_es || ch.title_eu || a.title_es : ch.title_eu || ch.title_es || a.title_eu;
    const bodyRaw = LANG === 'es' ? ch.body_es || ch.body_eu || '' : ch.body_eu || ch.body_es || '';
    const paragraphs = bodyRaw
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
      .join('');
    const hl = LANG === 'es' ? ch.highlights_es || ch.highlights_eu : ch.highlights_eu || ch.highlights_es;
    const hlHtml = hl?.length
      ? `<ul class="dt-ul" style="margin:.6rem 0">${hl.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`
      : '';

    const album = ch.gallery_album_id
      ? currentStore.galleryAlbums.find((alb) => alb.id === ch.gallery_album_id && !alb.is_hidden)
      : undefined;
    const thumbsHtml =
      album && album.photos.length
        ? `<div class="dt-chronicle__thumbs">${album.photos
            .slice(0, 6)
            .map(
              (p, i) =>
                `<img src="${escapeHtml(withBase(p.thumb_url || p.url))}" alt="${escapeHtml(
                  title
                )}" loading="lazy" data-ch-photo="${i}">`
            )
            .join('')}</div>
           <div style="margin-top:.75rem;display:flex;gap:.6rem;flex-wrap:wrap">
             <button type="button" class="btn btn--dark btn--sm" id="detailOpenAlbumBtn">${
               LANG === 'es' ? `Ver álbum completo (${album.photos.length} fotos)` : `Ikusi album osoa (${album.photos.length} argazki)`
             }</button>
             ${
               ch.wikiloc_url
                 ? `<a class="btn btn--ghost-dark btn--sm" href="${escapeHtml(ch.wikiloc_url)}" target="_blank" rel="noopener">${
                     LANG === 'es' ? 'Ver track en Wikiloc ↗' : 'Ikusi track-a Wikiloc-en ↗'
                   }</a>`
                 : ''
             }
           </div>`
        : ch.wikiloc_url
          ? `<div style="margin-top:.75rem"><a class="btn btn--ghost-dark btn--sm" href="${escapeHtml(
              ch.wikiloc_url
            )}" target="_blank" rel="noopener">${LANG === 'es' ? 'Ver track en Wikiloc ↗' : 'Ikusi track-a Wikiloc-en ↗'}</a></div>`
          : '';

    return {
      albumId: album?.id,
      html: `<div class="dt-chronicle">
        <span class="chronicle-pill">${LANG === 'es' ? 'Crónica de la actividad' : 'Jardueraren kronika'}</span>
        <h4 style="margin-top:.45rem">${escapeHtml(title)}</h4>
        <div class="dt-chronicle__meta">
          ${ch.author ? `<span>✍️ ${escapeHtml(ch.author)}</span>` : ''}
          ${ch.attendees_count ? `<span>🥾 ${ch.attendees_count} ${LANG === 'es' ? 'asistentes' : 'parte-hartzaile'}</span>` : ''}
          ${ch.published_at ? `<span>📅 ${escapeHtml(ch.published_at)}</span>` : ''}
        </div>
        <div class="dt-chronicle__body">${paragraphs}</div>
        ${hlHtml}
        ${thumbsHtml}
      </div>`
    };
  }

  function openDetail(actId: string) {
    const a = currentStore.activities.find((x) => x.id === actId && x.status !== 'hidden');
    if (!a) return;
    const title = LANG === 'es' ? a.title_es || a.title_eu : a.title_eu;
    const summary = LANG === 'es' ? a.summary_es || a.summary_eu : a.summary_eu;
    const dateBadge = LANG === 'es' ? a.date_badge_es || a.date_badge_eu : a.date_badge_eu;
    const level = LANG === 'es' ? a.level_es || a.level_eu : a.level_eu;
    const badge = formatSeatBadge(a);

    let stats = '';
    if (a.days != null || (a.capacity > 0 && a.status !== 'soon' && !a.chronicle?.enabled)) {
      stats =
        '<div class="dt-stats">' +
        (a.days != null
          ? '<div class="dt-stat"><b>' + a.days + '</b><span>' + (LANG === 'es' ? 'días' : 'egun') + '</span></div>'
          : '') +
        (a.capacity > 0 && a.status !== 'soon' && !a.chronicle?.enabled
          ? '<div class="dt-stat"><b>' +
            Math.max(0, a.capacity - (a.occupied || 0)) +
            ' / ' +
            a.capacity +
            '</b><span>' +
            (LANG === 'es' ? 'plazas libres' : 'plaza libre') +
            '</span></div>'
          : '') +
        '</div>';
    }

    const chronicleRes = renderChronicleHtml(a);
    const hasInfo = a.info && Object.keys(a.info).length > 0 && a.status !== 'soon';
    const s = chronicleRes.html ? chronicleRes.html + (hasInfo ? actInfo(a.info) : '') : hasInfo ? actInfo(a.info) : actLaster();
    const canRegister = a.registration_enabled && a.status === 'open' && badge.available > 0;
    const footBtn = `<div class="dt-foot" style="display:flex;gap:.65rem;flex-wrap:wrap">
      ${
        canRegister
          ? `<button type="button" class="btn btn--primary" id="detailRegisterBtn">${
              LANG === 'es' ? 'Inscribirse ahora' : 'Izena eman orain'
            }</button>`
          : ''
      }
      ${
        a.start_date
          ? `<button type="button" class="btn btn--dark" id="detailIcsBtn">📅 ${
              LANG === 'es' ? 'Añadir a mi calendario (.ics)' : 'Gehitu egutegira (.ics)'
            }</button>`
          : ''
      }
    </div>`;

    const detailBody = document.getElementById('detailBody')!;
    detailBody.setAttribute('data-i18n-skip', 'true');
    detailBody.innerHTML =
      '<div class="dt-head"><div class="dt-tags"><span class="dt-tag mota">' +
      escapeHtml(getCategoryLabel(a.category)) +
      '</span>' +
      (dateBadge ? '<span class="dt-tag">' + escapeHtml(dateBadge) + '</span>' : '') +
      (level ? '<span class="dt-tag">' + escapeHtml(level) + '</span>' : '') +
      (badge.text ? `<span class="${badge.cls}">${escapeHtml(badge.text)}</span>` : '') +
      '</div>' +
      '<h3>' +
      escapeHtml(title) +
      '</h3>' +
      (summary ? '<p class="dt-lead">' + escapeHtml(summary) + '</p>' : '') +
      stats +
      '</div>' +
      s +
      footBtn;

    const regBtn = document.getElementById('detailRegisterBtn');
    if (regBtn) {
      regBtn.onclick = () => openFicha(a.id, title);
    }
    const icsBtn = document.getElementById('detailIcsBtn');
    if (icsBtn) {
      icsBtn.onclick = () => {
        const ics = generateIcsForActivity(a, LANG);
        const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `${a.id}.ics`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      };
    }

    if (chronicleRes.albumId) {
      const album = currentStore.galleryAlbums.find((alb) => alb.id === chronicleRes.albumId);
      if (album) {
        detailBody.querySelectorAll<HTMLElement>('[data-ch-photo]').forEach((img) => {
          img.onclick = () => {
            openLightbox(
              album.photos.map((p) => ({ url: p.url, caption: LANG === 'es' ? p.caption_es || album.title_es : p.caption_eu || album.title_eu })),
              Number(img.dataset.chPhoto || 0)
            );
          };
        });
        const openAlbBtn = document.getElementById('detailOpenAlbumBtn');
        if (openAlbBtn) {
          openAlbBtn.onclick = () => {
            document.getElementById('detail')!.classList.remove('open');
            selectedGalleryYear = album.year;
            openAlbumId = album.id;
            renderGallery();
            document.getElementById('galeria')?.scrollIntoView({ behavior: 'smooth' });
          };
        }
      }
    }

    document.getElementById('detail')!.classList.add('open');
  }

  /* ===== CALENDAR HELPERS (#egutegia) ===== */
  const MONTHS_EU = [
    'Urtarrila',
    'Otsaila',
    'Martxoa',
    'Apirila',
    'Maiatza',
    'Ekaina',
    'Uztaila',
    'Abuztua',
    'Iraila',
    'Urria',
    'Azaroa',
    'Abendua'
  ];
  const MONTHS_ES = [
    'Enero',
    'Febrero',
    'Marzo',
    'Abril',
    'Mayo',
    'Junio',
    'Julio',
    'Agosto',
    'Septiembre',
    'Octubre',
    'Noviembre',
    'Diciembre'
  ];
  const WEEKDAYS_EU = ['Al', 'As', 'Az', 'Og', 'Or', 'Lr', 'Ig'];
  const WEEKDAYS_ES = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];

  function activityMatchesDate(a: ActivityItem, iso: string): boolean {
    if (a.extra_dates && a.extra_dates.length) {
      return a.extra_dates.includes(iso);
    }
    if (!a.start_date) return false;
    const end = a.end_date || a.start_date;
    return iso >= a.start_date && iso <= end;
  }

  function renderCalendar() {
    const listEl = document.getElementById('egutegiaList');
    const monthEl = document.getElementById('egutegiaMonthView');
    const yearEl = document.getElementById('egutegiaYearView');
    if (!listEl || !monthEl || !yearEl) return;

    document.querySelectorAll<HTMLButtonElement>('#calViewTabs .cal-tab').forEach((btn) => {
      const m = btn.dataset.calview!;
      btn.classList.toggle('on', m === calView);
      btn.textContent =
        m === 'upcoming'
          ? LANG === 'es'
            ? 'Próximas'
            : 'Datozenak'
          : m === 'month'
            ? LANG === 'es'
              ? 'Vista mensual'
              : 'Hileko egutegia'
            : LANG === 'es'
              ? 'Vista anual'
              : 'Urteko egutegia';
    });

    document.querySelectorAll<HTMLButtonElement>('#calCatFilters .cal-chip').forEach((btn) => {
      const c = btn.dataset.calcat!;
      btn.classList.toggle('on', c === calCat);
      btn.textContent =
        c === 'all'
          ? LANG === 'es'
            ? 'Todas'
            : 'Guztiak'
          : c === 'irteera'
            ? LANG === 'es'
              ? 'Salidas'
              : 'Irteerak'
            : c === 'ikastaroa'
              ? LANG === 'es'
                ? 'Cursos'
                : 'Ikastaroak'
              : c === 'jardunaldia'
                ? LANG === 'es'
                  ? 'Jornadas'
                  : 'Jardunaldiak'
                : LANG === 'es'
                  ? 'Eventos'
                  : 'Ekitaldiak';
    });

    const allCalItems = currentStore.activities
      .filter((a) => a.status !== 'hidden' && a.visible_in_calendar && (calCat === 'all' || a.category === calCat))
      .sort((a, b) => (a.start_date || '9999').localeCompare(b.start_date || '9999') || a.sort_order - b.sort_order);

    listEl.style.display = calView === 'upcoming' ? '' : 'none';
    monthEl.style.display = calView === 'month' ? '' : 'none';
    yearEl.style.display = calView === 'year' ? '' : 'none';

    if (calView === 'upcoming') {
      const today = todayISO();
      let upcoming = allCalItems.filter((a) => (a.end_date || a.start_date || '9999') >= today);
      if (!upcoming.length) upcoming = allCalItems;
      listEl.innerHTML = upcoming.length
        ? upcoming
            .map((c) => {
              const title = LANG === 'es' ? c.title_es || c.title_eu : c.title_eu;
              const month = LANG === 'es' ? c.cal_month_es || c.cal_month_eu : c.cal_month_eu;
              const sub = LANG === 'es' ? c.cal_subtitle_es || c.cal_subtitle_eu : c.cal_subtitle_eu;
              const isJa = c.category === 'jardunaldia';
              const badge = formatSeatBadge(c);
              return `
              <div class="cal-row" data-act="${escapeHtml(c.id)}" data-i18n-skip="true">
                <div class="date">${escapeHtml(c.cal_day)}<small>${escapeHtml(month)}</small></div>
                <div class="what">${escapeHtml(title)}<span>${escapeHtml(sub)}${badge.text ? ` · ${escapeHtml(badge.text)}` : ''}</span></div>
                <div class="lvl ${isJa ? 'ja' : 'ir'}">${escapeHtml(getCategoryLabel(c.category))}</div>
              </div>`;
            })
            .join('')
        : `<div class="sec-empty" style="background:rgba(255,255,255,.05);color:#cfc9bc;border-color:rgba(255,255,255,.15)">${
            LANG === 'es' ? 'No hay actividades próximas para este filtro.' : 'Ez dago datozen jarduerarik iragazki honetarako.'
          }</div>`;

      listEl.querySelectorAll('.cal-row[data-act]').forEach((row) => {
        row.addEventListener('click', () => openDetail((row as HTMLElement).dataset.act!));
      });
    }

    if (calView === 'month') {
      const monthName = (LANG === 'es' ? MONTHS_ES : MONTHS_EU)[calMonth];
      const wds = LANG === 'es' ? WEEKDAYS_ES : WEEKDAYS_EU;
      const firstDay = new Date(calYear, calMonth, 1);
      const offset = (firstDay.getDay() + 6) % 7; // lunes=0
      const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
      const today = todayISO();

      const cells: string[] = [];
      for (let i = 0; i < offset; i++) cells.push('<div class="cal-day empty"></div>');
      for (let d = 1; d <= daysInMonth; d++) {
        const iso = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const evs = allCalItems.filter((a) => activityMatchesDate(a, iso));
        const chips = evs
          .map((a) => {
            const title = LANG === 'es' ? a.title_es || a.title_eu : a.title_eu;
            const cls = a.category === 'ikastaroa' ? 'ik' : a.category === 'jardunaldia' ? 'ja' : '';
            return `<button type="button" class="cal-ev-chip ${cls}" data-act="${escapeHtml(a.id)}" title="${escapeHtml(title)}">${escapeHtml(title)}</button>`;
          })
          .join('');
        cells.push(`<div class="cal-day ${iso === today ? 'today' : ''}"><span class="cal-day__num">${d}</span>${chips}</div>`);
      }

      monthEl.innerHTML = `
        <div class="cal-nav">
          <h3>${escapeHtml(monthName)} ${calYear}</h3>
          <div class="cal-nav__btns">
            <button type="button" class="cal-nav__btn" id="calPrevM" aria-label="${LANG === 'es' ? 'Mes anterior' : 'Aurreko hilabetea'}">&#8249;</button>
            <button type="button" class="cal-nav__btn" id="calNextM" aria-label="${LANG === 'es' ? 'Mes siguiente' : 'Hurrengo hilabetea'}">&#8250;</button>
          </div>
        </div>
        <div class="cal-grid-wrap">
          <div class="cal-weekdays">${wds.map((w) => `<span>${w}</span>`).join('')}</div>
          <div class="cal-days">${cells.join('')}</div>
        </div>`;

      document.getElementById('calPrevM')!.onclick = () => {
        calMonth--;
        if (calMonth < 0) {
          calMonth = 11;
          calYear--;
        }
        renderCalendar();
      };
      document.getElementById('calNextM')!.onclick = () => {
        calMonth++;
        if (calMonth > 11) {
          calMonth = 0;
          calYear++;
        }
        renderCalendar();
      };
      monthEl.querySelectorAll<HTMLElement>('[data-act]').forEach((b) => {
        b.onclick = () => openDetail(b.dataset.act!);
      });
    }

    if (calView === 'year') {
      const mNames = LANG === 'es' ? MONTHS_ES : MONTHS_EU;
      const yearCards = mNames
        .map((mName, mIdx) => {
          const monthPrefix = `${calYear}-${String(mIdx + 1).padStart(2, '0')}`;
          const items = allCalItems.filter(
            (a) =>
              (a.start_date && a.start_date.startsWith(monthPrefix)) ||
              (a.extra_dates && a.extra_dates.some((d) => d.startsWith(monthPrefix)))
          );
          const rows = items.length
            ? items
                .map((a) => {
                  const title = LANG === 'es' ? a.title_es || a.title_eu : a.title_eu;
                  return `<div class="cal-yitem" data-act="${escapeHtml(a.id)}"><b>${escapeHtml(a.cal_day)}</b><span>${escapeHtml(title)}${
                    a.chronicle?.enabled ? ' · 📖' : ''
                  }</span></div>`;
                })
                .join('')
            : `<div style="font-size:.78rem;color:rgba(236,231,221,.45)">${LANG === 'es' ? 'Sin actividades' : 'Jarduerarik ez'}</div>`;
          return `<div class="cal-ycard"><h4>${escapeHtml(mName)}</h4>${rows}</div>`;
        })
        .join('');

      yearEl.innerHTML = `
        <div class="cal-nav">
          <h3>${LANG === 'es' ? `Calendario completo ${calYear}` : `${calYear}ko egutegi osoa`}</h3>
          <div class="cal-nav__btns">
            <button type="button" class="cal-nav__btn" id="calPrevY" aria-label="${LANG === 'es' ? 'Año anterior' : 'Aurreko urtea'}">&#8249;</button>
            <button type="button" class="cal-nav__btn" id="calNextY" aria-label="${LANG === 'es' ? 'Año siguiente' : 'Hurrengo urtea'}">&#8250;</button>
          </div>
        </div>
        <div class="cal-year-grid">${yearCards}</div>`;

      document.getElementById('calPrevY')!.onclick = () => {
        calYear--;
        renderCalendar();
      };
      document.getElementById('calNextY')!.onclick = () => {
        calYear++;
        renderCalendar();
      };
      yearEl.querySelectorAll<HTMLElement>('[data-act]').forEach((b) => {
        b.onclick = () => openDetail(b.dataset.act!);
      });
    }
  }

  document.querySelectorAll<HTMLButtonElement>('#calViewTabs .cal-tab').forEach((btn) => {
    btn.onclick = () => {
      calView = btn.dataset.calview as typeof calView;
      renderCalendar();
    };
  });
  document.querySelectorAll<HTMLButtonElement>('#calCatFilters .cal-chip').forEach((btn) => {
    btn.onclick = () => {
      calCat = btn.dataset.calcat as typeof calCat;
      renderCalendar();
    };
  });

  /* ===== DYNAMIC GALLERY BY ALBUMS (#galeria) ===== */
  function renderGallery() {
    const yearTabs = document.getElementById('galleryYearTabs');
    const albumsGrid = document.getElementById('galleryAlbumsGrid');
    const viewer = document.getElementById('galleryAlbumViewer');
    if (!yearTabs || !albumsGrid || !viewer) return;

    const visibleAlbums = currentStore.galleryAlbums
      .filter((alb) => !alb.is_hidden)
      .sort((a, b) => b.year - a.year || a.sort_order - b.sort_order);

    const years = [...new Set(visibleAlbums.map((a) => a.year))].sort((a, b) => b - a);
    if (!years.length) {
      yearTabs.innerHTML = '';
      albumsGrid.innerHTML = `<div class="sec-empty">${LANG === 'es' ? 'No hay álbumes publicados todavía.' : 'Oraindik ez dago albumik argitaratuta.'}</div>`;
      viewer.style.display = 'none';
      return;
    }
    if (!selectedGalleryYear || !years.includes(selectedGalleryYear)) {
      selectedGalleryYear = years[0];
    }

    yearTabs.innerHTML = years
      .map(
        (y) =>
          `<button type="button" class="gyear-tab ${y === selectedGalleryYear ? 'on' : ''}" data-gal-year="${y}">${y}</button>`
      )
      .join('');

    yearTabs.querySelectorAll<HTMLButtonElement>('[data-gal-year]').forEach((btn) => {
      btn.onclick = () => {
        selectedGalleryYear = Number(btn.dataset.galYear);
        openAlbumId = null;
        renderGallery();
      };
    });

    const activeAlbum = openAlbumId ? visibleAlbums.find((a) => a.id === openAlbumId) : null;
    if (activeAlbum) {
      albumsGrid.style.display = 'none';
      viewer.style.display = 'block';
      const title = LANG === 'es' ? activeAlbum.title_es || activeAlbum.title_eu : activeAlbum.title_eu;
      const desc = LANG === 'es' ? activeAlbum.description_es || activeAlbum.description_eu || '' : activeAlbum.description_eu || '';
      viewer.innerHTML = `
        <div class="gal-viewer__head">
          <div>
            <button type="button" class="btn btn--dark btn--sm" id="galBackBtn">← ${LANG === 'es' ? 'Volver a álbumes' : 'Itzuli albumetara'}</button>
            <h3 style="margin-top:.65rem">${escapeHtml(title)}</h3>
            ${desc ? `<p style="color:var(--muted);font-size:.92rem">${escapeHtml(desc)}</p>` : ''}
          </div>
          <div style="display:flex;gap:.5rem;flex-wrap:wrap;align-items:center">
            ${
              activeAlbum.source_type === 'google_photos' && activeAlbum.source_url
                ? `<a class="btn btn--primary btn--sm" href="${escapeHtml(activeAlbum.source_url)}" target="_blank" rel="noopener">Google Photos ↗</a>`
                : ''
            }
          </div>
        </div>
        <div class="gal-photo-grid">
          ${activeAlbum.photos
            .map(
              (p, i) => `
            <figure class="gal-photo-tile" data-pidx="${i}">
              <img src="${escapeHtml(withBase(p.thumb_url || p.url))}" alt="${escapeHtml(
                (LANG === 'es' ? p.caption_es : p.caption_eu) || title
              )}" loading="lazy">
            </figure>`
            )
            .join('')}
        </div>`;

      document.getElementById('galBackBtn')!.onclick = () => {
        openAlbumId = null;
        renderGallery();
      };
      viewer.querySelectorAll<HTMLElement>('[data-pidx]').forEach((tile) => {
        tile.onclick = () => {
          openLightbox(
            activeAlbum.photos.map((p) => ({
              url: p.url,
              caption: (LANG === 'es' ? p.caption_es || title : p.caption_eu || title) || ''
            })),
            Number(tile.dataset.pidx || 0)
          );
        };
      });
      return;
    }

    viewer.style.display = 'none';
    albumsGrid.style.display = 'grid';
    const yearAlbums = visibleAlbums.filter((a) => a.year === selectedGalleryYear);
    albumsGrid.innerHTML = yearAlbums
      .map((alb) => {
        const title = LANG === 'es' ? alb.title_es || alb.title_eu : alb.title_eu;
        const desc = LANG === 'es' ? alb.description_es || alb.description_eu || '' : alb.description_eu || '';
        const cover = alb.cover_url || alb.photos[0]?.url || '/img/hero-bg.jpg';
        const isGp = alb.source_type === 'google_photos';
        return `
        <article class="gal-album-card" data-alb="${escapeHtml(alb.id)}">
          <div class="gal-album-card__cover" style="background-image:url('${escapeHtml(withBase(cover))}')">
            <span class="gal-album-card__badge ${isGp ? 'gp' : ''}">${
          isGp ? 'Google Photos' : LANG === 'es' ? 'Álbum BMT' : 'BMT Albuma'
        }</span>
            <span class="gal-album-card__count">${alb.photos.length} ${LANG === 'es' ? 'fotos' : 'argazki'}</span>
          </div>
          <div class="gal-album-card__body">
            <h3>${escapeHtml(title)}</h3>
            ${desc ? `<p>${escapeHtml(desc)}</p>` : ''}
          </div>
        </article>`;
      })
      .join('');

    albumsGrid.querySelectorAll<HTMLElement>('[data-alb]').forEach((card) => {
      card.onclick = () => {
        openAlbumId = card.dataset.alb!;
        renderGallery();
      };
    });
  }

  /* ===== RENDER DYNAMIC STORE SECTIONS ===== */
  function renderStoreSections() {
    currentStore = loadStore();

    // 1. Office hours & Shop settings
    const officeSpan = document.getElementById('heroOfficeText');
    if (officeSpan) {
      const label = LANG === 'es' ? 'Oficina' : 'Bulegoa';
      const hrs = LANG === 'es' ? currentStore.settings.office_hours_es : currentStore.settings.office_hours_eu;
      officeSpan.innerHTML = `<b>${escapeHtml(label)}</b> ${escapeHtml(hrs)}`;
    }

    const dendaPrice = document.getElementById('dendaPriceVal');
    if (dendaPrice) dendaPrice.textContent = `${currentStore.settings.shirt_price_eur} €`;
    const dendaWhere = document.getElementById('dendaWhereVal');
    if (dendaWhere)
      dendaWhere.textContent = LANG === 'es' ? currentStore.settings.shirt_where_es : currentStore.settings.shirt_where_eu;
    const dendaSizes = document.getElementById('dendaSizesBox');
    if (dendaSizes) {
      dendaSizes.innerHTML = currentStore.settings.shirt_sizes.map((sz) => `<span>${escapeHtml(sz)}</span>`).join('');
    }

    // Update calendar posters modal if customized
    const calPagesBox = document.querySelector('#egutegiaModal .cal-pages');
    if (calPagesBox && currentStore.settings.calendar_posters?.length) {
      calPagesBox.innerHTML = currentStore.settings.calendar_posters
        .map((cp) => {
          const t = LANG === 'es' ? cp.title_es || cp.title_eu : cp.title_eu;
          return `<figure class="cal-page"><img src="${escapeHtml(withBase(cp.url))}" alt="${escapeHtml(
            t
          )}" loading="lazy"><figcaption><span>${escapeHtml(t)}</span></figcaption></figure>`;
        })
        .join('');
      calPagesBox.querySelectorAll('img').forEach((el) => {
        el.addEventListener('click', () => {
          const im = el as HTMLImageElement;
          openLightbox([{ url: im.src, caption: im.alt }], 0);
        });
      });
    }

    // Update section switcher labels + counts
    (['ikastaroa', 'irteera', 'jardunaldia'] as const).forEach((cat) => {
      const sw = document.querySelector(`[data-cat-switch="${cat}"]`);
      if (!sw) return;
      const vis = currentStore.activities.filter((a) => a.category === cat && a.status !== 'hidden' && a.visible_in_cards);
      const upCnt = vis.filter((a) => !a.chronicle?.enabled).length;
      const chCnt = vis.filter((a) => !!a.chronicle?.enabled).length;
      const btnUp = sw.querySelector<HTMLButtonElement>('[data-mode="upcoming"]');
      const btnCh = sw.querySelector<HTMLButtonElement>('[data-mode="chronicles"]');
      if (btnUp) {
        btnUp.classList.toggle('on', sectionMode[cat] === 'upcoming');
        btnUp.innerHTML = `${LANG === 'es' ? 'Próximas' : 'Datozenak'} <span class="sec-switch__badge">${upCnt}</span>`;
      }
      if (btnCh) {
        btnCh.classList.toggle('on', sectionMode[cat] === 'chronicles');
        btnCh.innerHTML = `${LANG === 'es' ? 'Crónicas' : 'Kronikak'} <span class="sec-switch__badge">${chCnt}</span>`;
      }
    });

    // 2. Ikastaroak (#ikastaroakGrid)
    const ikGrid = document.getElementById('ikastaroakGrid');
    if (ikGrid) {
      const wantChron = sectionMode.ikastaroa === 'chronicles';
      const courses = currentStore.activities
        .filter((a) => a.category === 'ikastaroa' && a.status !== 'hidden' && a.visible_in_cards)
        .filter((a) => (wantChron ? !!a.chronicle?.enabled : !a.chronicle?.enabled))
        .sort((a, b) => a.sort_order - b.sort_order);

      ikGrid.innerHTML = courses.length
        ? courses
            .map((c) => {
              const title = LANG === 'es' ? c.title_es || c.title_eu : c.title_eu;
              const summary = LANG === 'es' ? c.summary_es || c.summary_eu : c.summary_eu;
              const badge = formatSeatBadge(c);
              const canReg = c.registration_enabled && c.status === 'open' && badge.available > 0 && !c.chronicle?.enabled;
              return `
              <article class="card reveal in" data-act="${escapeHtml(c.id)}" data-i18n-skip="true" style="cursor:pointer">
                <div class="card__img" style="background-image:url('${escapeHtml(withBase(c.image || '/img/hero-bg.jpg'))}')"></div>
                <div class="card__body">
                  <h3>${escapeHtml(title)}</h3>
                  <p>${escapeHtml(summary)}</p>
                  <div class="card__actions">
                    ${badge.text ? `<span class="${badge.cls}" data-act="${escapeHtml(c.id)}">${escapeHtml(badge.text)}</span>` : '<span></span>'}
                    ${
                      c.chronicle?.enabled
                        ? `<span style="font-size:.78rem;font-weight:800;text-transform:uppercase">${
                            LANG === 'es' ? 'Leer crónica →' : 'Irakurri kronika →'
                          }</span>`
                        : canReg
                          ? `<button type="button" class="btn btn--primary btn--sm js-reg-btn" data-act="${escapeHtml(c.id)}" data-title="${escapeHtml(title)}">${
                              LANG === 'es' ? 'Inscribirse' : 'Izena eman'
                            }</button>`
                          : ''
                    }
                  </div>
                </div>
              </article>`;
            })
            .join('')
        : `<div class="sec-empty">${
            wantChron
              ? LANG === 'es'
                ? 'Aún no hay crónicas publicadas en cursos.'
                : 'Oraindik ez dago ikastaroen kronikarik.'
              : LANG === 'es'
                ? 'Próximamente publicaremos nuevos cursos.'
                : 'Laster ikastaro berriak argitaratuko ditugu.'
          }</div>`;

      ikGrid.querySelectorAll('article[data-act]').forEach((card) => {
        card.addEventListener('click', (e) => {
          if ((e.target as HTMLElement).closest('.js-reg-btn')) return;
          openDetail((card as HTMLElement).dataset.act!);
        });
      });
    }

    // 3. Irteerak (#irteerakGrid) & 4. Jardunaldiak (#jardunaldiakGrid)
    (
      [
        ['irteera', 'irteerakGrid'],
        ['jardunaldia', 'jardunaldiakGrid']
      ] as const
    ).forEach(([cat, gridId]) => {
      const grid = document.getElementById(gridId);
      if (!grid) return;
      const wantChron = sectionMode[cat] === 'chronicles';
      const items = currentStore.activities
        .filter((a) => a.category === cat && a.status !== 'hidden' && a.visible_in_cards)
        .filter((a) => (wantChron ? !!a.chronicle?.enabled : !a.chronicle?.enabled))
        .sort((a, b) => a.sort_order - b.sort_order);

      grid.innerHTML = items.length
        ? items
            .map((r) => {
              const title = LANG === 'es' ? r.title_es || r.title_eu : r.title_eu;
              const summary = LANG === 'es' ? r.summary_es || r.summary_eu : r.summary_eu;
              const dateTag = LANG === 'es' ? r.date_badge_es || r.date_badge_eu : r.date_badge_eu;
              const badge = formatSeatBadge(r);
              const canReg = r.registration_enabled && r.status === 'open' && badge.available > 0 && !r.chronicle?.enabled;
              const statsHtml =
                r.days != null
                  ? `<div class="route__stats">
                      <div class="route__stat"><b>${r.days}</b><span>${LANG === 'es' ? 'días' : 'egun'}</span></div>
                      ${r.km ? `<div class="route__stat"><b>${escapeHtml(r.km)}</b><span>km</span></div>` : ''}
                      ${r.elevation ? `<div class="route__stat"><b>${escapeHtml(r.elevation)}</b><span>m &#8597;</span></div>` : ''}
                    </div>`
                  : '';
              return `
              <article class="route reveal in" data-act="${escapeHtml(r.id)}" data-i18n-skip="true" style="background-image:url('${escapeHtml(
                withBase(r.image || '/img/hero-bg.jpg')
              )}');cursor:pointer">
                <div class="route__top">
                  <span class="route__tag">${escapeHtml(dateTag)}</span>
                  ${badge.text ? `<span class="${badge.cls}">${escapeHtml(badge.text)}</span>` : ''}
                </div>
                <h3>${escapeHtml(title)}</h3>
                <p>${escapeHtml(summary)}</p>
                ${statsHtml}
                ${
                  r.chronicle?.enabled
                    ? `<div class="route__actions"><span style="color:var(--yellow);font-size:.82rem;font-weight:800;text-transform:uppercase">${
                        LANG === 'es' ? 'Leer crónica y fotos →' : 'Irakurri kronika eta argazkiak →'
                      }</span></div>`
                    : canReg
                      ? `<div class="route__actions"><button type="button" class="btn btn--primary btn--sm js-reg-btn" data-act="${escapeHtml(r.id)}" data-title="${escapeHtml(title)}">${
                          LANG === 'es' ? 'Inscribirse' : 'Izena eman'
                        }</button></div>`
                      : ''
                }
              </article>`;
            })
            .join('')
        : `<div class="sec-empty">${
            wantChron
              ? LANG === 'es'
                ? 'Aún no hay crónicas publicadas en esta sección.'
                : 'Oraindik ez dago kronikarik atal honetan.'
              : LANG === 'es'
                ? 'No hay actividades próximas publicadas.'
                : 'Ez dago datozen jarduerarik argitaratuta.'
          }</div>`;

      grid.querySelectorAll('article[data-act]').forEach((card) => {
        card.addEventListener('click', (e) => {
          if ((e.target as HTMLElement).closest('.js-reg-btn')) return;
          openDetail((card as HTMLElement).dataset.act!);
        });
      });
    });

    document.querySelectorAll('.js-reg-btn').forEach((btn) => {
      (btn as HTMLButtonElement).onclick = (e) => {
        e.stopPropagation();
        const el = e.currentTarget as HTMLElement;
        openFicha(el.dataset.act!, el.dataset.title!);
      };
    });

    // 5. Calendar (#egutegia)
    renderCalendar();

    // 6. Gallery (#galeria)
    renderGallery();

    // 7. Wikiloc routes (#wikiGrid)
    const wikiGrid = document.getElementById('wikiGrid');
    if (wikiGrid) {
      wikiGrid.innerHTML = currentStore.wikiloc
        .map((w) => {
          const title = LANG === 'es' ? w.title_es || w.title_eu : w.title_eu;
          const diffLabel =
            w.difficulty === 'erraza'
              ? LANG === 'es'
                ? 'Fácil'
                : 'Erraza'
              : w.difficulty === 'zaila'
                ? LANG === 'es'
                  ? 'Difícil'
                  : 'Zaila'
                : LANG === 'es'
                  ? 'Media'
                  : 'Ertaina';
          return `
          <article class="wiki-card reveal in" data-wtitle="${escapeHtml((w.title_eu + ' ' + w.title_es).toLowerCase())}" data-i18n-skip="true">
            <div class="wiki-card__map">
              <svg class="wiki-topo" viewBox="0 0 400 88" preserveAspectRatio="none" aria-hidden="true">
                <path d="M-10,60 C60,40 120,66 200,48 C280,32 340,58 410,42"/>
                <path d="M-10,72 C60,54 120,80 200,60 C280,46 340,70 410,56"/>
              </svg>
              <span class="wiki-diff ${w.difficulty}">${escapeHtml(diffLabel)}</span>
            </div>
            <div class="wiki-card__b">
              <h3>${escapeHtml(title)}</h3>
              <div class="wiki-meta">
                <span class="wiki-lvl ${w.difficulty}">${LANG === 'es' ? 'Dificultad:' : 'Zailtasuna:'} <b>${escapeHtml(diffLabel)}</b></span>
                <span class="wiki-num"><b>${escapeHtml(w.km)}</b> km</span>
                <span class="wiki-num up"><b>${escapeHtml(w.up_m)}</b> m &#8593;</span>
                <span class="wiki-num down"><b>${escapeHtml(w.down_m)}</b> m &#8595;</span>
              </div>
              <a class="btn btn--ghost-dark" href="${escapeHtml(w.url)}" target="_blank" rel="noopener">${
                LANG === 'es' ? 'Ver en Wikiloc' : 'Wikiloc-en ikusi'
              }</a>
            </div>
          </article>`;
        })
        .join('');
    }

    // 8. Material grid (#materialGrid)
    const matGrid = document.getElementById('materialGrid');
    if (matGrid) {
      matGrid.innerHTML = currentStore.materials
        .map((m) => {
          const name = LANG === 'es' ? m.name_es || m.name_eu : m.name_eu;
          const unit = LANG === 'es' ? m.unit_es || m.unit_eu : m.unit_eu;
          const isAvail = m.available && m.stock_available > 0;
          const stockText = isAvail
            ? LANG === 'es'
              ? `${m.stock_available} disponibles`
              : `${m.stock_available} eskuragarri`
            : LANG === 'es'
              ? 'Agotado'
              : 'Agortuta';
          return `
          <div class="mat-card" data-i18n-skip="true">
            <img src="${escapeHtml(withBase(m.image))}" alt="${escapeHtml(name)}">
            <div class="mat-card__b">
              <div>
                <h3>${escapeHtml(name)}</h3>
                <span class="mat-stock ${isAvail ? '' : 'out'}">${escapeHtml(stockText)}</span>
              </div>
              <div class="mat-card__price">${m.price_eur} €<small>${escapeHtml(unit)}</small></div>
            </div>
          </div>`;
        })
        .join('');
    }
  }

  // Conmutadores Datozenak / Kronikak
  document.querySelectorAll<HTMLElement>('[data-cat-switch]').forEach((sw) => {
    const cat = sw.dataset.catSwitch as 'ikastaroa' | 'irteera' | 'jardunaldia';
    sw.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
      btn.onclick = () => {
        sectionMode[cat] = btn.dataset.mode as 'upcoming' | 'chronicles';
        renderStoreSections();
      };
    });
  });

  window.i18nApply = (root?: Node) => applyTo(root || document.body);
  window.setLang = (l: 'eu' | 'es', save?: boolean) => {
    if (l !== LANG) {
      LANG = l;
      if (save !== false) {
        try {
          localStorage.setItem(KEY, l);
        } catch {
          // ignore
        }
      }
    }
    document.documentElement.setAttribute('lang', LANG);
    applyTo(document.body);
    renderStoreSections();
    refreshSwitches();
    if (document.getElementById('calc')?.classList.contains('open')) {
      renderCalc();
    }
  };

  /* ===== STATIC MODALS & BUTTONS ===== */
  document.getElementById('historyBtn')!.onclick = () => document.getElementById('history')!.classList.add('open');
  document.getElementById('armarriaBtn')!.onclick = () => document.getElementById('armarria')!.classList.add('open');
  document.getElementById('egutegiaBtn')!.onclick = () =>
    document.getElementById('egutegiaModal')!.classList.add('open');

  /* ===== PWA INSTALL ===== */
  (function () {
    const btn = document.getElementById('installBtn') as HTMLButtonElement | null;
    const help = document.getElementById('installHelp');
    const note = document.getElementById('installNote');
    const modal = document.getElementById('installModal');
    if (help && modal) help.onclick = () => modal.classList.add('open');

    const standalone =
      matchMedia('(display-mode: standalone)').matches ||
      matchMedia('(display-mode: window-controls-overlay)').matches ||
      matchMedia('(display-mode: minimal-ui)').matches ||
      (navigator as any).standalone === true;
    const ua = navigator.userAgent;
    const ios = /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const touch = navigator.maxTouchPoints > 0;
    let deferred: any = null;

    if (standalone) {
      if (btn) btn.style.display = 'none';
      if (help) help.style.display = 'none';
      if (note) note.textContent = 'Aplikazioa instalatuta duzu. Ondo etorri!';
      return;
    }

    addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferred = e;
      if (btn) {
        btn.disabled = false;
        btn.textContent = touch ? 'Instalatu aplikazioa' : 'Instalatu ordenagailuan';
      }
      if (note) note.textContent = '';
    });

    if (btn)
      btn.onclick = async () => {
        if (deferred) {
          deferred.prompt();
          let outcome = 'dismissed';
          try {
            outcome = (await deferred.userChoice).outcome;
          } catch {
            // ignore
          }
          deferred = null;
          if (note)
            note.textContent =
              outcome === 'accepted'
                ? 'Instalatzen… ikonoa zure pantailan agertuko da.'
                : 'Noiznahi instala dezakezu, botoi honetatik.';
          return;
        }
        if (modal) modal.classList.add('open');
      };

    if (ios && note) {
      note.textContent = 'iPhone eta iPaden, sakatu «Nola egin?» eta jarraitu Safariko urratsak.';
    } else if (!touch && btn) {
      btn.textContent = 'Instalatu ordenagailuan';
    }

    addEventListener('appinstalled', () => {
      if (btn) btn.style.display = 'none';
      if (note) note.textContent = 'Aplikazioa ondo instalatu da. Eskerrik asko!';
    });

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      addEventListener('load', () => navigator.serviceWorker.register(withBase('/sw.js')).catch(() => {}));
    }
  })();

  const fpb = document.getElementById('fedPrezioakBtn');
  if (fpb) fpb.onclick = () => document.getElementById('fedPrezioak')!.classList.add('open');
  [
    ['aterpeHistoriaBtn', 'aterpeHistoria'],
    ['aterpeTarifakBtn', 'aterpeTarifak'],
    ['aterpeArauakBtn', 'aterpeArauak']
  ].forEach(([b, m]) => {
    const el = document.getElementById(b);
    if (el) el.onclick = () => document.getElementById(m)!.classList.add('open');
  });

  const calBtn = document.getElementById('calDownloadAll');
  if (calBtn)
    calBtn.onclick = () => {
      document.querySelectorAll('.cal-page img').forEach((im, i) => {
        const img = im as HTMLImageElement;
        setTimeout(() => {
          const a = document.createElement('a');
          a.href = img.src;
          a.download = 'BMT-egutegia-' + (i + 1) + '.jpg';
          document.body.appendChild(a);
          a.click();
          a.remove();
        }, i * 350);
      });
    };

  document.querySelectorAll('.cal-page img, .zona-img, .armarri-fig img').forEach((el) => {
    el.addEventListener('click', () => {
      const img = el as HTMLImageElement;
      openLightbox([{ url: img.src, caption: img.alt }], 0);
    });
  });

  document.querySelectorAll('[data-close]').forEach((b) => {
    (b as HTMLElement).onclick = () => b.closest('.modal')!.classList.remove('open');
  });
  document.querySelectorAll('.modal').forEach((m) => {
    (m as HTMLElement).onclick = (e) => {
      if (e.target === m) m.classList.remove('open');
    };
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal.open,.lightbox.open').forEach((x) => x.classList.remove('open'));
      drawer.classList.remove('open');
    } else if (lb.classList.contains('open')) {
      if (e.key === 'ArrowLeft') lbPrev.click();
      if (e.key === 'ArrowRight') lbNext.click();
    }
  });

  /* ===== WIKILOC SEARCH & RAIL ===== */
  (function () {
    const rail = document.getElementById('wikiGrid');
    if (!rail) return;
    const inp = document.getElementById('wikiSearch') as HTMLInputElement | null;
    const empty = document.getElementById('wikiEmpty');
    const prev = document.getElementById('wikiPrev') as HTMLButtonElement | null;
    const next = document.getElementById('wikiNext') as HTMLButtonElement | null;
    const cards = () => [...rail.querySelectorAll('.wiki-card')] as HTMLElement[];
    function step() {
      const c = rail!.querySelector('.wiki-card:not([hidden])');
      return c ? c.getBoundingClientRect().width + 19 : 300;
    }
    function upd() {
      if (!prev || !next) return;
      prev.disabled = rail!.scrollLeft <= 4;
      next.disabled = rail!.scrollLeft >= rail!.scrollWidth - rail!.clientWidth - 4;
    }
    if (prev) prev.onclick = () => rail.scrollBy({ left: -step(), behavior: 'smooth' });
    if (next) next.onclick = () => rail.scrollBy({ left: step(), behavior: 'smooth' });
    rail.addEventListener('scroll', upd, { passive: true });
    addEventListener('resize', upd);

    let down = false,
      sx = 0,
      sl = 0,
      moved = false;
    rail.addEventListener('pointerdown', (e) => {
      down = true;
      moved = false;
      sx = e.clientX;
      sl = rail.scrollLeft;
      rail.classList.add('dragging');
    });
    rail.addEventListener('pointermove', (e) => {
      if (!down) return;
      const d = e.clientX - sx;
      if (Math.abs(d) > 4) moved = true;
      rail.scrollLeft = sl - d;
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) =>
      rail.addEventListener(ev, () => {
        down = false;
        rail.classList.remove('dragging');
        upd();
      })
    );
    rail.addEventListener(
      'click',
      (e) => {
        if (moved) e.preventDefault();
      },
      true
    );

    if (inp)
      inp.addEventListener('input', () => {
        const q = inp.value.trim().toLowerCase();
        let n = 0;
        cards().forEach((c) => {
          const ok = !q || (c.dataset.wtitle || '').includes(q);
          c.hidden = !ok;
          c.style.display = ok ? '' : 'none';
          if (ok) n++;
        });
        if (empty) empty.classList.toggle('on', n === 0);
        rail.scrollLeft = 0;
        upd();
      });
    setTimeout(upd, 50);
  })();

  /* ===== FEDERATION SIMULATOR (SINCRONIZADO CON TARIFARIO 2027) ===== */
  const MOD_META: { id: FederationModalityId; eu: string; es: string; desc_eu: string; desc_es: string }[] = [
    { id: 't_recreativa', eu: 'Aisialdi-txartela', es: 'T. Recreativa', desc_eu: 'Aisialdirako lizentzia (mendiko aseguru oinarrizkoa).', desc_es: 'Tarjeta recreativa básica de montaña.' },
    { id: 'infantil', eu: 'Haurra', es: 'Infantil', desc_eu: '13 urtera artekoak.', desc_es: 'Menores de 14 años.' },
    { id: 'juvenil', eu: 'Gaztea', es: 'Juvenil', desc_eu: '14–17 urte bitartekoak.', desc_es: 'De 14 a 17 años.' },
    { id: 'adulto', eu: 'Heldua', es: 'Adulto', desc_eu: '18–64 urte bitartekoak.', desc_es: 'De 18 a 64 años.' },
    { id: 'beneficiario', eu: 'Onuraduna', es: 'Beneficiario', desc_eu: 'Bizileku berean beste federatu batekin bizi den heldua.', desc_es: 'Adulto que convive en el mismo domicilio con otro federado.' },
    { id: 'mayor65', eu: '65 urtetik gorakoa', es: 'Mayor 65 años', desc_eu: '65 urte edo gehiago dituztenak.', desc_es: 'Personas de 65 años o más.' },
    { id: 'beneficiario65', eu: 'Onuraduna +65', es: 'Beneficiario +65', desc_eu: '65 urtetik gorako bizikidea.', desc_es: 'Mayor de 65 años conviviente con otro federado.' }
  ];

  const SCOPE_META: { id: FederationScopeId; eu: string; es: string; desc_eu: string; desc_es: string }[] = [
    { id: 'estado', eu: 'Estatua', es: 'Estado', desc_eu: 'Espainiako lurraldea.', desc_es: 'Territorio español.' },
    { id: 'pirineos', eu: 'Estatua + Pirinioak', es: 'Estado + Pirineos', desc_eu: 'Espainia + Frantzia/Andorra Pirinioetan.', desc_es: 'España + Pirineos (Francia y Andorra).' },
    { id: 'mundo', eu: 'Mundua', es: 'Mundo', desc_eu: 'Mundu osoko estaldura.', desc_es: 'Cobertura mundial.' }
  ];

  const ADDON_META: { id: FederationAddonId; eu: string; es: string; desc_eu: string; desc_es: string }[] = [
    { id: 'esqui_alpino', eu: 'Eski alpinoa', es: 'Esquí alpino', desc_eu: 'Eski alpinoaren estaldura.', desc_es: 'Cobertura de esquí alpino.' },
    { id: 'snow', eu: 'Snowboard', es: 'Snowboard', desc_eu: 'Snowboard-aren estaldura.', desc_es: 'Cobertura de snowboard.' },
    { id: 'btt', eu: 'BTT (mendiko bizikleta)', es: 'BTT (bicicleta de montaña)', desc_eu: 'Mendiko bizikletaren estaldura.', desc_es: 'Cobertura de BTT.' },
    { id: 'expediciones', eu: 'Espedizioak', es: 'Expediciones', desc_eu: 'Espedizio handietarako estaldura.', desc_es: 'Cobertura para expediciones.' }
  ];

  let fedSeasonYear = 2027;
  let selMod: FederationModalityId = 'adulto';
  let selScope: FederationScopeId = 'estado';
  let selIsNew = false;
  let selBenefMinor = false;
  let selFedme = false;
  const selAdd = new Set<FederationAddonId>();

  function money(n: number) {
    return n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  }

  function activeFedTariff() {
    const years = currentStore.seasonTariffs.map((t) => t.year).sort((a, b) => b - a);
    fedSeasonYear = years[0] || 2027;
    return resolveTariff(currentStore.seasonTariffs, fedSeasonYear);
  }

  function renderCalc() {
    const tariff = activeFedTariff();
    const seasonTag = document.getElementById('calcSeasonTag');
    if (seasonTag) seasonTag.textContent = String(tariff.year);

    const calcBreakdown = calculateFederationBreakdown(
      {
        modality: selMod,
        isBeneficiaryMinor: selBenefMinor,
        scope: selScope,
        fedme: selFedme,
        addons: [...selAdd],
        isNewMember: selIsNew,
        includeClubFee: true,
        year: tariff.year
      },
      tariff
    );

    const clubBox = document.getElementById('calcClubStatus')!;
    const modCat = tariff.federation_rates.modalities[selMod].club_category;
    const normalClubFee = tariff.club_rates[modCat] ?? 0;
    const newClubFee = tariff.club_rates.SocioNuevo ?? 22;
    clubBox.innerHTML = `
      <label class="opt ${!selIsNew ? 'sel' : ''}"><span class="t"><span><input type="radio" name="fc_new" value="0" ${
      !selIsNew ? 'checked' : ''
    }>${LANG === 'es' ? 'Ya soy socio/a (renovación)' : 'Bazkidea naiz dagoeneko'}</span><span class="pz">${money(
      normalClubFee
    )}</span></span></label>
      <label class="opt ${selIsNew ? 'sel' : ''}"><span class="t"><span><input type="radio" name="fc_new" value="1" ${
      selIsNew ? 'checked' : ''
    }>${LANG === 'es' ? 'Socio/a nuevo/a (alta en el club)' : 'Bazkide berria (alta berria)'}</span><span class="pz">${money(
      newClubFee
    )}</span></span></label>`;
    clubBox.querySelectorAll<HTMLInputElement>('input[name="fc_new"]').forEach((r) => {
      r.onchange = () => {
        selIsNew = r.value === '1';
        renderCalc();
      };
    });

    const modBox = document.getElementById('calcMod')!;
    modBox.innerHTML = MOD_META.map((m) => {
      const label = LANG === 'es' ? m.es : m.eu;
      const desc = LANG === 'es' ? m.desc_es : m.desc_eu;
      return `<label class="opt ${m.id === selMod ? 'sel' : ''}"><span class="t"><span><input type="radio" name="m" value="${
        m.id
      }" ${m.id === selMod ? 'checked' : ''}>${escapeHtml(label)}</span></span><span class="d">${escapeHtml(desc)}</span></label>`;
    }).join('');
    modBox.querySelectorAll<HTMLInputElement>('input[name="m"]').forEach((r) => {
      r.onchange = () => {
        selMod = r.value as FederationModalityId;
        if (selMod !== 't_recreativa' && selMod !== 'infantil' && selMod !== 'juvenil') selBenefMinor = false;
        renderCalc();
      };
    });

    const benWrap = document.getElementById('calcBeneficiaryWrap')!;
    if (calcBreakdown.beneficiaryApplies) {
      benWrap.style.display = 'block';
      benWrap.innerHTML = `<label class="opt ${selBenefMinor ? 'sel' : ''}" style="margin-bottom:.7rem"><span class="t"><span><input type="checkbox" id="fcBenefChk" ${
        selBenefMinor ? 'checked' : ''
      }>${
        LANG === 'es' ? 'Tarifa Beneficiario familiar (2ª columna)' : 'Onuradun tarifa (2. zutabea)'
      }</span></span><span class="d">${
        LANG === 'es'
          ? 'Aplica si convive en el mismo domicilio con otro federado del club.'
          : 'Etxe berean klubeko beste federatu batekin bizi bada.'
      }</span></label>`;
      (document.getElementById('fcBenefChk') as HTMLInputElement).onchange = (e) => {
        selBenefMinor = (e.target as HTMLInputElement).checked;
        renderCalc();
      };
    } else {
      benWrap.style.display = 'none';
      benWrap.innerHTML = '';
    }

    const scopeBox = document.getElementById('calcScope')!;
    const modRow = tariff.federation_rates.modalities[selMod];
    scopeBox.innerHTML = SCOPE_META.map((s) => {
      const benKey = `${s.id}_beneficiario` as keyof typeof modRow;
      const pz =
        calcBreakdown.beneficiaryApplies && selBenefMinor && typeof modRow[benKey] === 'number'
          ? (modRow[benKey] as number)
          : (modRow[s.id] as number);
      return `<label class="opt ${s.id === selScope ? 'sel' : ''}"><span class="t"><span><input type="radio" name="s" value="${
        s.id
      }" ${s.id === selScope ? 'checked' : ''}>${escapeHtml(LANG === 'es' ? s.es : s.eu)}</span><span class="pz">${money(
        pz
      )}</span></span><span class="d">${escapeHtml(LANG === 'es' ? s.desc_es : s.desc_eu)}</span></label>`;
    }).join('');
    scopeBox.querySelectorAll<HTMLInputElement>('input[name="s"]').forEach((r) => {
      r.onchange = () => {
        selScope = r.value as FederationScopeId;
        renderCalc();
      };
    });

    const fedmeWrap = document.getElementById('calcFedmeWrap')!;
    fedmeWrap.innerHTML = `<label class="opt ${selFedme ? 'sel' : ''}"><span class="t"><span><input type="checkbox" id="fcFedmeChk" ${
      selFedme ? 'checked' : ''
    }>FEDME</span><span class="pz">+${money(modRow.fedme)}</span></span><span class="d">${
      LANG === 'es'
        ? 'Habilitación estatal FEDME (opcional y acumulable).'
        : 'Estatuko FEDME gaikuntza gehigarria (aukerakoa).'
    }</span></label>`;
    (document.getElementById('fcFedmeChk') as HTMLInputElement).onchange = (e) => {
      selFedme = (e.target as HTMLInputElement).checked;
      renderCalc();
    };

    const addBox = document.getElementById('calcAddons')!;
    addBox.innerHTML = ADDON_META.map((a) => {
      const p = tariff.federation_rates.addons[a.id];
      return `<label class="opt ${selAdd.has(a.id) ? 'sel' : ''}"><span class="t"><span><input type="checkbox" value="${
        a.id
      }" ${selAdd.has(a.id) ? 'checked' : ''}>${escapeHtml(LANG === 'es' ? a.es : a.eu)}</span><span class="pz">+${money(
        p
      )}</span></span><span class="d">${escapeHtml(LANG === 'es' ? a.desc_es : a.desc_eu)}</span></label>`;
    }).join('');
    addBox.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((chk) => {
      chk.onchange = () => {
        const id = chk.value as FederationAddonId;
        chk.checked ? selAdd.add(id) : selAdd.delete(id);
        renderCalc();
      };
    });

    const bd = document.getElementById('calcBreakdown')!;
    bd.innerHTML = `
      <div class="calc-breakdown__row"><span>${
        LANG === 'es' ? 'Licencia base' : 'Oinarrizko lizentzia'
      }</span><b>${money(calcBreakdown.baseLicenseFee)}</b></div>
      ${
        calcBreakdown.fedmeFee > 0
          ? `<div class="calc-breakdown__row"><span>FEDME</span><b>+${money(calcBreakdown.fedmeFee)}</b></div>`
          : ''
      }
      ${
        calcBreakdown.addonsFee > 0
          ? `<div class="calc-breakdown__row"><span>${
              LANG === 'es' ? 'Suplementos' : 'Gehigarriak'
            }</span><b>+${money(calcBreakdown.addonsFee)}</b></div>`
          : ''
      }
      <div class="calc-breakdown__row"><span>${
        LANG === 'es' ? `Cuota club (${selIsNew ? 'Socio nuevo' : modCat})` : `Klubeko kuota (${selIsNew ? 'Bazkide berria' : modCat})`
      }</span><b>${money(calcBreakdown.clubFee)}</b></div>`;

    document.getElementById('calcTotal')!.textContent = money(calcBreakdown.total);
  }

  document.getElementById('openCalc')!.onclick = () => {
    renderCalc();
    document.getElementById('calc')!.classList.add('open');
  };

  document.getElementById('calcPdf')!.onclick = () => {
    const izInput = document.getElementById('c-izena') as HTMLInputElement;
    if (!izInput.value.trim()) {
      izInput.focus();
      izInput.reportValidity ? izInput.reportValidity() : alert(window.T('Mesedez, idatzi zure izena.'));
      return;
    }
    const tariff = activeFedTariff();
    const calcBreakdown = calculateFederationBreakdown(
      {
        modality: selMod,
        isBeneficiaryMinor: selBenefMinor,
        scope: selScope,
        fedme: selFedme,
        addons: [...selAdd],
        isNewMember: selIsNew,
        includeClubFee: true,
        year: tariff.year
      },
      tariff
    );
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const Y = [247, 196, 12],
      B = [23, 21, 19];
    let y = 20;
    doc.setFillColor(...B);
    doc.rect(0, 0, 210, 26, 'F');
    doc.setFillColor(...Y);
    doc.rect(0, 26, 210, 2, 'F');
    doc.setTextColor(255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('BASKONIA MENDI TALDEA', 14, 13);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`${LANG === 'es' ? 'Simulación de licencia federativa' : 'Federazio-simulazioa'} · ${tariff.year}`, 14, 20);
    y = 40;
    doc.setTextColor(...B);
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.text(window.T('Zure federazio-simulazioa'), 14, y);
    const cIz = izInput.value.trim();
    const cNan = ((document.getElementById('c-nan') as HTMLInputElement).value || '').trim();
    const cBz = ((document.getElementById('c-bazkide') as HTMLInputElement).value || '').trim();
    const cKirol = (document.getElementById('c-kirolak') as HTMLInputElement).checked;
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(90);
    y += 6;
    doc.text(window.T('Izen-abizenak: ') + cIz, 14, y);
    y += 5;
    if (cNan) {
      doc.text(window.T('NAN / NIF: ') + cNan, 14, y);
      y += 5;
    }
    if (cBz) {
      doc.text(window.T('Bazkide zenbakia: ') + cBz, 14, y);
      y += 5;
    }
    doc.text(`Abono Basauri Kirolak: ${cKirol ? 'SI' : 'NO'}`, 14, y);
    y += 5;

    const mod = MOD_META.find((m) => m.id === selMod)!;
    const sc = SCOPE_META.find((s) => s.id === selScope)!;
    const rows: [string, string, string][] = [
      [
        window.T('Lizentzia mota'),
        (LANG === 'es' ? mod.es : mod.eu) + (selBenefMinor ? ' (Beneficiario)' : ''),
        ''
      ],
      [window.T('Estaldura-eremua'), LANG === 'es' ? sc.es : sc.eu, money(calcBreakdown.baseLicenseFee)]
    ];
    if (selFedme) rows.push(['FEDME', 'Suplemento estatal', '+' + money(calcBreakdown.fedmeFee)]);
    selAdd.forEach((id) => {
      const a = ADDON_META.find((x) => x.id === id)!;
      rows.push([window.T('Gehigarria'), LANG === 'es' ? a.es : a.eu, '+' + money(tariff.federation_rates.addons[id])]);
    });
    rows.push([
      window.T('Klubeko kuota'),
      selIsNew ? 'Socio nuevo' : tariff.federation_rates.modalities[selMod].club_category,
      money(calcBreakdown.clubFee)
    ]);
    y += 6;
    doc.setFontSize(10);
    rows.forEach((r) => {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...B);
      doc.text(String(r[0]), 14, y);
      doc.setFont('helvetica', 'normal');
      doc.text(String(r[1]), 70, y);
      doc.text(String(r[2]), 196, y, { align: 'right' });
      y += 6;
      doc.setDrawColor(220);
      doc.line(14, y - 2, 196, y - 2);
    });
    y += 4;
    doc.setFillColor(...B);
    doc.rect(14, y, 182, 11, 'F');
    doc.setTextColor(255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(window.T('GUZTIRA (gutxi gorabehera)'), 18, y + 7);
    doc.setTextColor(...Y);
    doc.setFontSize(13);
    doc.text(money(calcBreakdown.total), 192, y + 7.5, { align: 'right' });
    y += 20;
    doc.setTextColor(90);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const txt = window.T(
      'Simulazio honek gutxi gorabeherako prezioak erakusten ditu, informazio-helburuetarako soilik. Federatzea klubaren egoitzan egiten da: Fleming doktorea 2, 48970 Basauri (Bizkaia).'
    );
    doc.text(doc.splitTextToSize(txt, 182), 14, y);
    doc.save(`BMT-federazio-${tariff.year}.pdf`);
  };

  /* ===== ACCORDIONS & REFUGE CALCULATOR ===== */
  const matBtn = document.getElementById('materialArauakBtn');
  const matPanel = document.getElementById('materialArauakPanel');
  if (matBtn && matPanel) {
    matBtn.addEventListener('click', () => {
      const o = matPanel.classList.toggle('open');
      matBtn.setAttribute('aria-expanded', o ? 'true' : 'false');
    });
  }

  const AC = { bazkide: 5, fede: 7, nag: 11, txiki: 7, gordailua: 12 };
  function acNum(id: string) {
    return Math.max(0, +(document.getElementById(id) as HTMLInputElement).value || 0);
  }
  function acCalc() {
    const g = Math.max(1, +(document.getElementById('ac-gauak') as HTMLInputElement).value || 1);
    const nB = acNum('ac-bazkide'),
      nF = acNum('ac-fede'),
      nN = acNum('ac-nag'),
      nT = acNum('ac-txiki');
    const ostatua = (nB * AC.bazkide + nF * AC.fede + nN * AC.nag + nT * AC.txiki) * g;
    const egurra = +(document.getElementById('ac-egurra') as HTMLSelectElement).value || 0;
    return { g, nB, nF, nN, nT, ostatua, egurra, gord: AC.gordailua, total: ostatua + egurra };
  }
  function acRender() {
    document.getElementById('acTotal')!.textContent = money(acCalc().total);
  }
  ['ac-gauak', 'ac-bazkide', 'ac-fede', 'ac-nag', 'ac-txiki', 'ac-egurra'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('input', acRender);
      el.addEventListener('change', acRender);
    }
  });
  const openAc = document.getElementById('openAterpeCalc');
  if (openAc)
    openAc.onclick = () => {
      acRender();
      document.getElementById('aterpeCalc')!.classList.add('open');
    };
  const acPdfBtn = document.getElementById('acPdf');
  if (acPdfBtn)
    acPdfBtn.onclick = () => {
      const acIz = document.getElementById('ac-izena') as HTMLInputElement;
      if (!acIz.value.trim()) {
        acIz.focus();
        acIz.reportValidity ? acIz.reportValidity() : alert(window.T('Mesedez, idatzi zure izena.'));
        return;
      }
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ unit: 'mm', format: 'a4' });
      const Y = [247, 196, 12],
        B = [23, 21, 19];
      let y = 20;
      doc.setFillColor(...B);
      doc.rect(0, 0, 210, 26, 'F');
      doc.setFillColor(...Y);
      doc.rect(0, 26, 210, 2, 'F');
      doc.setTextColor(255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.text('BASKONIA MENDI TALDEA', 14, 13);
      doc.setFontSize(9);
      doc.setFont('helvetica', 'normal');
      doc.text(window.T('Aterpearen erreserba · aurrekontua'), 14, 20);
      const r = acCalc();
      y = 40;
      doc.setTextColor(...B);
      doc.setFontSize(13);
      doc.setFont('helvetica', 'bold');
      doc.text(window.T('Zure egonaldiaren aurrekontua'), 14, y);
      const izena = acIz.value.trim();
      const datak = ((document.getElementById('ac-data') as HTMLInputElement).value || '').trim();
      doc.setFontSize(9.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(90);
      if (izena) {
        y += 6;
        doc.text(window.T('Izen-abizenak: ') + izena, 14, y);
      }
      if (datak) {
        y += 5;
        doc.text(window.T('Datak: ') + datak, 14, y);
      }
      y += 5;
      doc.text(window.T('Gau kopurua: ') + r.g, 14, y);
      const rows: [string, string][] = [];
      if (r.nB) rows.push([window.T('Bazkideak') + ' (' + r.nB + ' x 5 EUR x ' + r.g + ' gau)', money(r.nB * 5 * r.g)]);
      if (r.nF)
        rows.push([window.T('Federatuak') + ' (' + r.nF + ' x 7 EUR x ' + r.g + ' gau)', money(r.nF * 7 * r.g)]);
      if (r.nN)
        rows.push([
          window.T('Bazkide ez, adin nagusiak') + ' (' + r.nN + ' x 11 EUR x ' + r.g + ' gau)',
          money(r.nN * 11 * r.g)
        ]);
      if (r.nT)
        rows.push([
          window.T('Bazkide ez, adin txikikoak') + ' (' + r.nT + ' x 7 EUR x ' + r.g + ' gau)',
          money(r.nT * 7 * r.g)
        ]);
      if (r.egurra) rows.push(['Egurra', money(r.egurra)]);
      if (!rows.length) rows.push([window.T('Ez da lagunik sartu'), '—']);
      y += 8;
      doc.setFontSize(10);
      rows.forEach((rw) => {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...B);
        doc.text(String(rw[0]), 14, y);
        doc.text(String(rw[1]), 196, y, { align: 'right' });
        y += 6;
        doc.setDrawColor(220);
        doc.line(14, y - 2, 196, y - 2);
      });
      y += 4;
      doc.setFillColor(...B);
      doc.rect(14, y, 182, 11, 'F');
      doc.setTextColor(255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text(window.T('GUZTIRA (gutxi gorabehera)'), 18, y + 7);
      doc.setTextColor(...Y);
      doc.setFontSize(13);
      doc.text(money(r.total), 192, y + 7.5, { align: 'right' });
      y += 18;
      doc.setTextColor(...B);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(window.T('+ Diru gordailua: 12 EUR (derrigorrezkoa, erreserba-egunean ordaintzekoa eta itzulgarria).'), 14, y);
      doc.save('BMT-aterpea-aurrekontua.pdf');
    };

  /* ===== CAROUSELS (Aterpea & Denda) ===== */
  document.querySelectorAll('.carousel').forEach((carEl) => {
    const car = carEl as HTMLElement;
    const track = car.querySelector('.carousel__track') as HTMLElement | null;
    const slides = [...car.querySelectorAll('.carousel__slide')] as HTMLElement[];
    const dots = [...car.querySelectorAll('.carousel__dots span')] as HTMLElement[];
    if (!track || slides.length < 2) return;
    let idx = 0,
      startX = 0,
      dx = 0,
      dragging = false,
      moved = false;
    const w = () => car.clientWidth;
    function go(i: number) {
      idx = Math.max(0, Math.min(slides.length - 1, i));
      track!.style.transform = 'translateX(' + -idx * 100 + '%)';
      dots.forEach((d, k) => d.classList.toggle('on', k === idx));
    }
    dots.forEach((d, k) =>
      d.addEventListener('click', (ev) => {
        ev.stopPropagation();
        go(k);
      })
    );
    const prev = car.querySelector('.prev'),
      next = car.querySelector('.next');
    if (prev)
      prev.addEventListener('click', (ev) => {
        ev.stopPropagation();
        go(idx - 1);
      });
    if (next)
      next.addEventListener('click', (ev) => {
        ev.stopPropagation();
        go(idx + 1);
      });
    car.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('.carousel__nav,.carousel__dots')) return;
      dragging = true;
      moved = false;
      startX = e.clientX;
      dx = 0;
      track.classList.add('drag');
      if (car.setPointerCapture) car.setPointerCapture(e.pointerId);
    });
    car.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      dx = e.clientX - startX;
      if (Math.abs(dx) > 6) moved = true;
      track.style.transform = 'translateX(' + (-idx * 100 + (dx / w()) * 100) + '%)';
    });
    function end() {
      if (!dragging) return;
      dragging = false;
      track!.classList.remove('drag');
      if (Math.abs(dx) > w() * 0.18) go(idx + (dx < 0 ? 1 : -1));
      else go(idx);
    }
    car.addEventListener('pointerup', end);
    car.addEventListener('pointercancel', end);
    slides.forEach((s, i) =>
      s.addEventListener('click', () => {
        if (moved) return;
        const list = slides
          .map((sl) => {
            const m = sl.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/);
            return m ? { url: m[1], caption: '' } : null;
          })
          .filter(Boolean) as { url: string; caption: string }[];
        if (list.length) openLightbox(list, Math.min(i, list.length - 1));
      })
    );
  });

  /* ===== LANGUAGE SWITCHER INIT & LIVE STORE SUBSCRIPTION ===== */
  document.querySelectorAll('.langsw button').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.preventDefault();
      window.setLang(((b as HTMLElement).dataset.lang as 'eu' | 'es') || 'eu');
    });
  });

  window.setLang(LANG, false);
  subscribeStore(() => {
    renderStoreSections();
    if (document.getElementById('calc')?.classList.contains('open')) renderCalc();
  });
  hydrateStoreFromSupabase('public').catch(() => {});
}
