import {
  syncGooglePhotosAlbum,
  uploadGalleryPhoto,
  withBase,
  type BmtStoreData,
  type GalleryAlbum,
  type GalleryPhoto
} from '../lib/bmtStore';

export interface AdminCtx {
  getStore: () => BmtStoreData;
  saveAndRefresh: (store: BmtStoreData, msg?: string) => void;
  showToast: (msg: string, opts?: { bad?: boolean; actionLabel?: string; onAction?: () => void }) => void;
  escapeHtml: (s: string) => string;
  getSelectedSeason: () => number;
}

export function createGalleryModule(ctx: AdminCtx) {
  const albDialog = document.getElementById('albumDialog') as HTMLDialogElement;
  const albBody = document.getElementById('albumDialogBody')!;
  document.getElementById('closeAlbDialogBtn')!.onclick = () => albDialog.close('cancel');

  let yearFilter: number | 'all' = 'all';

  function openAlbumModal(albumId: string | null) {
    const store = ctx.getStore();
    const existing = albumId ? store.galleryAlbums.find((x) => x.id === albumId) : null;
    const draft: GalleryAlbum = existing
      ? structuredClone(existing)
      : {
          id: 'alb-' + Date.now().toString(36),
          year: new Date().getFullYear(),
          title_eu: '',
          title_es: '',
          description_eu: '',
          description_es: '',
          source_type: 'google_photos',
          source_url: '',
          cover_url: '',
          activity_id: '',
          is_hidden: false,
          sort_order: store.galleryAlbums.length + 1,
          photos: []
        };

    document.getElementById('albDialogTitle')!.textContent = existing ? 'Editar álbum de galería' : 'Nuevo álbum de galería';

    const drawModal = () => {
      const actOpts =
        '<option value="">— Sin actividad vinculada —</option>' +
        store.activities
          .map(
            (a) =>
              `<option value="${ctx.escapeHtml(a.id)}" ${draft.activity_id === a.id ? 'selected' : ''}>${ctx.escapeHtml(
                a.title_es || a.title_eu
              )} (${ctx.escapeHtml(a.start_date || '')})</option>`
          )
          .join('');

      albBody.innerHTML = `
        <form id="albModalForm">
          <fieldset>
            <legend>1 · Origen y Sincronización con Google Photos</legend>
            <div class="f-grid3">
              <div class="f-group">
                <label for="alb-source">Tipo de álbum</label>
                <select id="alb-source">
                  <option value="google_photos" ${draft.source_type === 'google_photos' ? 'selected' : ''}>Google Photos (enlace compartido)</option>
                  <option value="local" ${draft.source_type === 'local' ? 'selected' : ''}>Álbum local (subida directa / manual)</option>
                  <option value="manual" ${draft.source_type === 'manual' ? 'selected' : ''}>URLs externas manuales</option>
                </select>
              </div>
              <div class="f-group">
                <label for="alb-year">Año *</label>
                <input id="alb-year" type="number" min="1990" max="2100" value="${draft.year}" required>
              </div>
              <div class="f-group">
                <label for="alb-act">Actividad vinculada</label>
                <select id="alb-act">${actOpts}</select>
              </div>
            </div>

            <div class="f-group">
              <label for="alb-url">Enlace compartido de Google Photos (photos.app.goo.gl/...)</label>
              <div style="display:flex;gap:.55rem;flex-wrap:wrap">
                <input id="alb-url" type="url" style="flex:1;min-width:240px" value="${ctx.escapeHtml(
                  draft.source_url || ''
                )}" placeholder="https://photos.app.goo.gl/...">
                <button type="button" id="albSyncGpBtn" class="btn-adm btn-adm--primary">🔄 Sincronizar Google Photos</button>
                <button type="button" id="albTestLocalBtn" class="btn-adm btn-adm--edit" title="Carga fotos reales de muestra del club sin necesitar enlace público">🧪 Cargar álbum prueba local</button>
              </div>
              <span class="f-hint">En local usa el proxy de desarrollo; en producción usa la Edge Function <code>sync-google-photos</code>. Si Google bloquea o no tienes enlace a mano, puedes añadir fotos locales o el álbum de prueba.</span>
            </div>
            <div id="albSyncStatus" class="adm-notice" style="display:none"></div>
          </fieldset>

          <fieldset>
            <legend>2 · Títulos, Portada y Visibilidad</legend>
            <div class="f-grid2">
              <div class="f-group">
                <label for="alb-title-eu">Título en Euskera *</label>
                <input id="alb-title-eu" type="text" value="${ctx.escapeHtml(draft.title_eu)}" required>
              </div>
              <div class="f-group">
                <label for="alb-title-es">Título en Castellano *</label>
                <input id="alb-title-es" type="text" value="${ctx.escapeHtml(draft.title_es)}" required>
              </div>
            </div>
            <div class="f-grid2">
              <div class="f-group">
                <label for="alb-desc-eu">Descripción (Euskera)</label>
                <input id="alb-desc-eu" type="text" value="${ctx.escapeHtml(draft.description_eu || '')}">
              </div>
              <div class="f-group">
                <label for="alb-desc-es">Descripción (Castellano)</label>
                <input id="alb-desc-es" type="text" value="${ctx.escapeHtml(draft.description_es || '')}">
              </div>
            </div>
            <div class="f-grid2">
              <div class="f-group">
                <label for="alb-cover">URL de portada (o usa la 1ª foto)</label>
                <input id="alb-cover" type="text" value="${ctx.escapeHtml(draft.cover_url || '')}">
              </div>
              <div class="f-group" style="justify-content:center">
                <label class="adm-chk" style="margin-top:1rem">
                  <input id="alb-hidden" type="checkbox" ${draft.is_hidden ? 'checked' : ''}>
                  <span>Álbum oculto (no visible en la web pública)</span>
                </label>
              </div>
            </div>
          </fieldset>

          <fieldset>
            <legend>3 · Fotos del Álbum (${draft.photos.length})</legend>
            <div style="display:flex;gap:.6rem;flex-wrap:wrap;margin-bottom:.75rem">
              <label class="btn-adm btn-adm--edit" style="cursor:pointer">
                📷 Subir fotos desde el equipo
                <input id="albUploadFiles" type="file" accept="image/*" multiple hidden>
              </label>
              <button type="button" id="albAddManualUrlBtn" class="btn-adm btn-adm--edit">+ Añadir URL de foto</button>
              ${
                draft.photos.length
                  ? `<button type="button" id="albClearPhotosBtn" class="btn-adm btn-adm--del">Vaciar fotos</button>`
                  : ''
              }
            </div>
            <div class="adm-gal-thumbs" id="albThumbsGrid">
              ${
                draft.photos.length
                  ? draft.photos
                      .map(
                        (p, idx) => `
                  <div class="adm-gal-thumb" title="Clic para usar como portada">
                    <img src="${ctx.escapeHtml(withBase(p.thumb_url || p.url))}" alt="Foto ${idx + 1}" data-set-cover="${idx}" style="cursor:pointer">
                    <button type="button" data-del-photo="${idx}" aria-label="Quitar foto">&times;</button>
                  </div>`
                      )
                      .join('')
                  : '<p class="f-hint">Todavía no hay fotos en este álbum. Sincroniza un enlace de Google Photos, carga el álbum de prueba o sube fotos locales.</p>'
              }
            </div>
          </fieldset>

          <div style="display:flex;justify-content:flex-end;gap:.65rem;margin-top:.8rem">
            <button type="submit" class="btn-adm btn-adm--primary">Guardar álbum</button>
          </div>
        </form>`;

      const readFieldsIntoDraft = () => {
        draft.source_type = (document.getElementById('alb-source') as HTMLSelectElement).value as GalleryAlbum['source_type'];
        draft.year = Number((document.getElementById('alb-year') as HTMLInputElement).value || new Date().getFullYear());
        draft.activity_id = (document.getElementById('alb-act') as HTMLSelectElement).value || '';
        draft.source_url = (document.getElementById('alb-url') as HTMLInputElement).value.trim();
        draft.title_eu = (document.getElementById('alb-title-eu') as HTMLInputElement).value.trim();
        draft.title_es = (document.getElementById('alb-title-es') as HTMLInputElement).value.trim() || draft.title_eu;
        draft.description_eu = (document.getElementById('alb-desc-eu') as HTMLInputElement).value.trim();
        draft.description_es = (document.getElementById('alb-desc-es') as HTMLInputElement).value.trim();
        draft.cover_url = (document.getElementById('alb-cover') as HTMLInputElement).value.trim();
        draft.is_hidden = (document.getElementById('alb-hidden') as HTMLInputElement).checked;
      };

      document.getElementById('albSyncGpBtn')!.onclick = async () => {
        readFieldsIntoDraft();
        const url = draft.source_url || '';
        const stEl = document.getElementById('albSyncStatus')!;
        if (!url) {
          stEl.style.display = 'block';
          stEl.className = 'adm-notice warn';
          stEl.textContent = 'Pega primero un enlace compartido de Google Photos (photos.app.goo.gl/...).';
          return;
        }
        stEl.style.display = 'block';
        stEl.className = 'adm-notice warn';
        stEl.textContent = 'Sincronizando fotos desde Google Photos…';
        try {
          const res = await syncGooglePhotosAlbum(url);
          if (!draft.title_eu && res.title) {
            draft.title_eu = res.title;
            draft.title_es = res.title;
          }
          draft.cover_url = res.coverUrl || draft.cover_url;
          draft.synced_at = res.syncedAt;
          draft.source_type = 'google_photos';
          draft.photos = res.photos.map((p, idx) => ({
            id: `gp-${Date.now()}-${idx}`,
            url: p.url,
            thumb_url: p.thumbUrl,
            caption_eu: draft.title_eu,
            caption_es: draft.title_es
          }));
          drawModal();
          const st2 = document.getElementById('albSyncStatus')!;
          st2.style.display = 'block';
          st2.className = 'adm-notice ok';
          st2.textContent = `Sincronizadas ${res.photos.length} fotos de "${res.title}". Pulsa Guardar álbum para publicarlas.`;
        } catch (err: any) {
          stEl.style.display = 'block';
          stEl.className = 'adm-notice bad';
          stEl.textContent = err?.message || 'No se pudo sincronizar el álbum.';
        }
      };

      document.getElementById('albTestLocalBtn')!.onclick = () => {
        readFieldsIntoDraft();
        const samplePhotos: GalleryPhoto[] = [1, 2, 3, 4, 5, 6].map((n) => ({
          id: `loc-test-${Date.now()}-${n}`,
          url: `/img/galeria/2026/foto-0${n}.jpg`,
          thumb_url: `/img/galeria/2026/foto-0${n}.jpg`,
          caption_eu: draft.title_eu || 'Irteerako argazkia',
          caption_es: draft.title_es || 'Foto de salida'
        }));
        draft.photos = [...draft.photos, ...samplePhotos];
        if (!draft.title_eu) {
          draft.title_eu = 'Gorbeia · Proba lokala (Google Photos sim.)';
          draft.title_es = 'Gorbea · Álbum de prueba local';
        }
        if (!draft.cover_url) draft.cover_url = samplePhotos[0].url;
        draft.synced_at = new Date().toISOString();
        drawModal();
        const st2 = document.getElementById('albSyncStatus')!;
        st2.style.display = 'block';
        st2.className = 'adm-notice ok';
        st2.textContent = 'Cargadas 6 fotos locales de prueba en el álbum sin necesidad de enlace externo.';
      };

      document.getElementById('albUploadFiles')!.onchange = async (ev) => {
        readFieldsIntoDraft();
        const batch = [...((ev.target as HTMLInputElement).files || [])].slice(0, 18);
        if (!batch.length) return;
        const stEl = document.getElementById('albSyncStatus')!;
        stEl.style.display = 'block';
        stEl.className = 'adm-notice warn';
        stEl.textContent = `Subiendo ${batch.length} foto(s)...`;
        let uploadedCount = 0;
        let lastError = '';
        for (const f of batch) {
          try {
            const url = await uploadGalleryPhoto(f, draft.id);
            draft.photos.push({
              id: `up-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              url,
              thumb_url: url,
              caption_eu: draft.title_eu || f.name,
              caption_es: draft.title_es || f.name
            });
            uploadedCount += 1;
          } catch (err: any) {
            lastError = err?.message || 'Error subiendo imagen';
          }
        }
        if (!draft.cover_url && draft.photos[0]) draft.cover_url = draft.photos[0].url;
        if (draft.source_type === 'google_photos' && !draft.source_url) draft.source_type = 'local';
        drawModal();
        const st2 = document.getElementById('albSyncStatus')!;
        st2.style.display = 'block';
        if (uploadedCount > 0 && !lastError) {
          st2.className = 'adm-notice ok';
          st2.textContent = `Subidas ${uploadedCount} foto(s). Pulsa Guardar álbum para publicarlas.`;
        } else if (uploadedCount > 0) {
          st2.className = 'adm-notice warn';
          st2.textContent = `Subidas ${uploadedCount} foto(s), pero alguna falló: ${lastError}`;
        } else {
          st2.className = 'adm-notice bad';
          st2.textContent = lastError || 'No se pudieron subir las fotos.';
        }
      };

      document.getElementById('albAddManualUrlBtn')!.onclick = () => {
        readFieldsIntoDraft();
        const u = prompt('Pega la URL completa de la imagen (https://... o /img/...)');
        if (!u?.trim()) return;
        draft.photos.push({
          id: `man-${Date.now()}`,
          url: u.trim(),
          thumb_url: u.trim(),
          caption_eu: draft.title_eu,
          caption_es: draft.title_es
        });
        if (!draft.cover_url) draft.cover_url = u.trim();
        drawModal();
      };

      document.getElementById('albClearPhotosBtn')?.addEventListener('click', () => {
        readFieldsIntoDraft();
        draft.photos = [];
        drawModal();
      });

      albBody.querySelectorAll<HTMLElement>('[data-del-photo]').forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          readFieldsIntoDraft();
          const idx = Number(btn.dataset.delPhoto);
          draft.photos.splice(idx, 1);
          drawModal();
        };
      });

      albBody.querySelectorAll<HTMLElement>('[data-set-cover]').forEach((img) => {
        img.onclick = () => {
          readFieldsIntoDraft();
          const idx = Number(img.dataset.setCover);
          if (draft.photos[idx]) {
            draft.cover_url = draft.photos[idx].url;
            drawModal();
          }
        };
      });

      document.getElementById('albModalForm')!.onsubmit = (e) => {
        e.preventDefault();
        readFieldsIntoDraft();
        if (!draft.title_eu) {
          ctx.showToast('El título del álbum es obligatorio', { bad: true });
          return;
        }
        if (!draft.cover_url && draft.photos[0]) {
          draft.cover_url = draft.photos[0].url;
        }
        const st = ctx.getStore();
        const idx = st.galleryAlbums.findIndex((x) => x.id === draft.id);
        if (idx >= 0) st.galleryAlbums[idx] = draft;
        else st.galleryAlbums.unshift(draft);

        // Si está vinculado a una actividad con crónica, enlazar bidireccionalmente si procede
        if (draft.activity_id) {
          const act = st.activities.find((a) => a.id === draft.activity_id);
          if (act && act.chronicle && !act.chronicle.gallery_album_id) {
            act.chronicle.gallery_album_id = draft.id;
          }
        }

        ctx.saveAndRefresh(st, existing ? `Álbum "${draft.title_es}" actualizado` : `Álbum "${draft.title_es}" publicado`);
        albDialog.close('saved');
      };
    };

    drawModal();
    albDialog.showModal();
  }

  function render() {
    const root = document.getElementById('admGalleryRoot');
    if (!root) return;
    const store = ctx.getStore();
    const albums = [...store.galleryAlbums].sort((a, b) => b.year - a.year || a.sort_order - b.sort_order);
    const years = [...new Set(albums.map((a) => a.year))].sort((a, b) => b - a);
    const visible = yearFilter === 'all' ? albums : albums.filter((a) => a.year === yearFilter);

    root.innerHTML = `
      <div class="adm-toolbar">
        <div class="adm-filters">
          <button type="button" class="adm-filter-btn ${yearFilter === 'all' ? 'on' : ''}" data-gal-y="all">Todos (${albums.length})</button>
          ${years
            .map(
              (y) =>
                `<button type="button" class="adm-filter-btn ${yearFilter === y ? 'on' : ''}" data-gal-y="${y}">${y}</button>`
            )
            .join('')}
        </div>
        <button type="button" id="admNewAlbumBtn" class="btn-adm btn-adm--primary">+ Nuevo Álbum / Google Photos</button>
      </div>
      <div class="adm-notice warn">
        <strong>Sincronización con Google Photos (Opción A):</strong> Pega el enlace compartido (<code>photos.app.goo.gl/...</code>) dentro de un álbum y pulsa <b>Sincronizar</b>. Si añades fotos después en Google Photos, vuelve a pulsar <b>Re-sincronizar</b> aquí. También puedes subir fotos locales o crear un álbum de prueba con 1 clic.
      </div>
      <div class="adm-gal-grid">
        ${
          visible.length
            ? visible
                .map((alb) => {
                  const isGp = alb.source_type === 'google_photos';
                  const cover = alb.cover_url || alb.photos[0]?.url || '/img/hero-bg.jpg';
                  return `
              <article class="adm-gal-card ${alb.is_hidden ? 'is-hidden' : ''}">
                <div class="adm-gal-card__cover" style="background-image:url('${ctx.escapeHtml(withBase(cover))}')">
                  <span class="adm-cat-pill">${isGp ? 'Google Photos' : 'Álbum Local'} · ${alb.year}</span>
                </div>
                <div class="adm-gal-card__body">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:.5rem">
                    <h3 style="font-family:var(--display);font-size:1.25rem;text-transform:uppercase">${ctx.escapeHtml(
                      alb.title_es || alb.title_eu
                    )}</h3>
                    <span class="adm-badge ${alb.is_hidden ? 'no' : 'ok'}">${alb.is_hidden ? 'Oculto' : `${alb.photos.length} fotos`}</span>
                  </div>
                  <p style="font-size:.82rem;color:var(--muted)">${ctx.escapeHtml(alb.description_es || alb.description_eu || '')}</p>
                  ${
                    alb.synced_at
                      ? `<span class="f-hint">Última sincronización: ${new Date(alb.synced_at).toLocaleDateString('es-ES')}</span>`
                      : ''
                  }
                  <div style="display:flex;gap:.45rem;flex-wrap:wrap;margin-top:auto;padding-top:.65rem;border-top:1px solid var(--line)">
                    <button type="button" class="btn-adm btn-adm--edit btn-adm--sm js-edit-alb" data-id="${ctx.escapeHtml(alb.id)}">Editar / Fotos</button>
                    ${
                      isGp && alb.source_url && alb.source_url.includes('photos')
                        ? `<button type="button" class="btn-adm btn-adm--primary btn-adm--sm js-resync-alb" data-id="${ctx.escapeHtml(
                            alb.id
                          )}">🔄 Re-sincronizar</button>`
                        : ''
                    }
                    <button type="button" class="btn-adm btn-adm--del btn-adm--sm js-del-alb" data-id="${ctx.escapeHtml(alb.id)}">Eliminar</button>
                  </div>
                </div>
              </article>`;
                })
                .join('')
            : '<div class="adm-card-box"><p style="color:var(--muted)">No hay álbumes para este año.</p></div>'
        }
      </div>`;

    root.querySelectorAll<HTMLButtonElement>('[data-gal-y]').forEach((b) => {
      b.onclick = () => {
        const v = b.dataset.galY!;
        yearFilter = v === 'all' ? 'all' : Number(v);
        render();
      };
    });

    document.getElementById('admNewAlbumBtn')!.onclick = () => openAlbumModal(null);

    root.querySelectorAll<HTMLButtonElement>('.js-edit-alb').forEach((b) => {
      b.onclick = () => openAlbumModal(b.dataset.id!);
    });

    root.querySelectorAll<HTMLButtonElement>('.js-resync-alb').forEach((b) => {
      b.onclick = async () => {
        const st = ctx.getStore();
        const alb = st.galleryAlbums.find((x) => x.id === b.dataset.id);
        if (!alb?.source_url) return;
        ctx.showToast('Sincronizando álbum con Google Photos…');
        try {
          const res = await syncGooglePhotosAlbum(alb.source_url);
          alb.photos = res.photos.map((p, idx) => ({
            id: `gp-${Date.now()}-${idx}`,
            url: p.url,
            thumb_url: p.thumbUrl,
            caption_eu: alb.title_eu,
            caption_es: alb.title_es
          }));
          alb.cover_url = res.coverUrl || alb.cover_url;
          alb.synced_at = res.syncedAt;
          ctx.saveAndRefresh(st, `Álbum re-sincronizado (${res.photos.length} fotos)`);
        } catch (err: any) {
          ctx.showToast(err?.message || 'Error al re-sincronizar (verifica que sea un enlace público compartido)', { bad: true });
        }
      };
    });

    root.querySelectorAll<HTMLButtonElement>('.js-del-alb').forEach((b) => {
      b.onclick = () => {
        const st = ctx.getStore();
        const alb = st.galleryAlbums.find((x) => x.id === b.dataset.id);
        if (!alb) return;
        if (confirm(`¿Eliminar el álbum "${alb.title_es || alb.title_eu}"?`)) {
          st.galleryAlbums = st.galleryAlbums.filter((x) => x.id !== alb.id);
          ctx.saveAndRefresh(st, 'Álbum eliminado');
        }
      };
    });
  }

  return { render };
}
