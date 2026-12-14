import {
  addRegistration,
  getLocalRole,
  getSupabaseAuthState,
  getSupabaseConfig,
  hydrateStoreFromSupabase,
  isSupabaseEnvConfigured,
  loadStore,
  resetStoreToDefaults,
  saveStore,
  setLocalRole,
  setSupabaseConfig,
  signInSupabase,
  signOutSupabase,
  subscribeStore,
  withBase,
  type ActivityChronicle,
  type ActivityItem,
  type AdminRole,
  type BmtStoreData
} from '../lib/bmtStore';
import { isActive, norm } from '../lib/membersCore';
import { createGalleryModule, type AdminCtx } from './adminGallery';
import { createMembersModule } from './adminMembers';

export function initAdminClient(): void {
  let store: BmtStoreData = loadStore();
  let currentCatFilter = 'all';
  let currentRegFilter = 'all';
  let editingActId: string | null = null;
  let editingChronicleActId: string | null = null;
  let selectedSeason = new Date().getFullYear() >= 2026 ? 2026 : new Date().getFullYear();
  let activeRole: AdminRole = getLocalRole();

  const toastEl = document.getElementById('adminToast')!;
  let toastTimer: any = null;

  function escapeHtml(s: string): string {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg: string, opts?: { bad?: boolean; actionLabel?: string; onAction?: () => void }) {
    toastEl.className = 'adm-toast show' + (opts?.bad ? ' bad' : '');
    toastEl.innerHTML =
      `<span>${escapeHtml(msg)}</span>` +
      (opts?.actionLabel && opts.onAction
        ? `<button type="button" id="toastActionBtn" class="btn-adm btn-adm--primary btn-adm--sm">${escapeHtml(
            opts.actionLabel
          )}</button>`
        : '');
    if (opts?.actionLabel && opts.onAction) {
      document.getElementById('toastActionBtn')!.onclick = () => {
        toastEl.classList.remove('show');
        opts.onAction!();
      };
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), opts?.onAction ? 7000 : 3200);
  }

  // Fallback for <dialog closedby="any">
  if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e: PointerEvent, dialog: HTMLDialogElement) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e, dialog)) dialog.close();
      });
    }
  }

  const ctx: AdminCtx = {
    getStore: () => store,
    saveAndRefresh: (newStore, msg) => {
      store = newStore;
      saveStore(store);
      renderAll();
      if (msg) showToast(msg);
    },
    showToast,
    escapeHtml,
    getSelectedSeason: () => selectedSeason
  };

  const galleryMod = createGalleryModule(ctx);
  const membersMod = createMembersModule(ctx);

  /* ===== GLOBAL SEASON SELECTOR ===== */
  const seasonSel = document.getElementById('globalSeasonSel') as HTMLSelectElement;
  function populateSeasons() {
    const first = store.billingSettings.first_season_year || 1997;
    const maxY = Math.max(2027, ...store.seasonTariffs.map((t) => t.year));
    const opts: string[] = [];
    for (let y = maxY; y >= first; y--) {
      opts.push(`<option value="${y}" ${y === selectedSeason ? 'selected' : ''}>${y}</option>`);
    }
    seasonSel.innerHTML = opts.join('');
  }
  seasonSel.onchange = () => {
    selectedSeason = Number(seasonSel.value);
    renderAll();
  };

  /* ===== ROLE & SUPABASE AUTH GATE (FASE 0) ===== */
  const authGate = document.getElementById('authGate')!;
  const admMainWrap = document.getElementById('admMainWrap')!;
  const localRoleSel = document.getElementById('localRoleSel') as HTMLSelectElement;
  const localRoleWrap = document.getElementById('localRoleWrap')!;
  const authActionBtn = document.getElementById('authActionBtn') as HTMLButtonElement;
  const authClearSupaBtn = document.getElementById('authClearSupaBtn') as HTMLButtonElement;
  const authSubmitBtn = document.getElementById('authSubmitBtn') as HTMLButtonElement;
  const authPassInput = document.getElementById('auth-pass') as HTMLInputElement;
  const toggleAuthPassBtn = document.getElementById('toggleAuthPassBtn') as HTMLButtonElement;
  const seasonWrap = seasonSel.closest('.adm-season-box') as HTMLElement | null;

  toggleAuthPassBtn.onclick = () => {
    const show = authPassInput.type === 'password';
    authPassInput.type = show ? 'text' : 'password';
    toggleAuthPassBtn.textContent = show ? 'Ocultar' : 'Mostrar';
    toggleAuthPassBtn.setAttribute('aria-pressed', show ? 'true' : 'false');
  };

  function applyRoleVisibility() {
    const isTesoreria = activeRole === 'admin_tesoreria';
    document.querySelectorAll<HTMLElement>('[data-tesoreria-only]').forEach((el) => {
      el.hidden = !isTesoreria;
      if (el.classList.contains('adm-tab') && el.classList.contains('on') && !isTesoreria) {
        switchTab('activities');
      }
    });
  }

  let lastHydratedSessionKey = '';
  let resetModeCloud = false;

  async function refreshAuthUi() {
    const auth = await getSupabaseAuthState();
    const modeBadge = document.getElementById('connBadge')!;
    const resetBtn = document.getElementById('resetDemoBtn')!;
    if (auth.configured) {
      localRoleWrap.style.display = 'none';
      const cfg = getSupabaseConfig()!;
      modeBadge.textContent = auth.signedIn
        ? `${new URL(cfg.url).hostname} (${auth.role === 'admin_tesoreria' ? 'Tesorería' : 'Editor'})`
        : 'Supabase · Sin sesión';
      authActionBtn.style.display = auth.signedIn ? 'inline-flex' : 'none';
      activeRole = auth.role;
      resetModeCloud = auth.signedIn;
      resetBtn.textContent = auth.signedIn ? '🔄 Recargar nube' : 'Restablecer datos';
      resetBtn.style.display = auth.signedIn ? 'inline-flex' : 'none';
      if (seasonWrap) seasonWrap.style.display = auth.signedIn ? 'inline-flex' : 'none';
      authClearSupaBtn.style.display = !auth.signedIn && !isSupabaseEnvConfigured() ? 'inline-flex' : 'none';

      if (!auth.signedIn) {
        lastHydratedSessionKey = '';
        authGate.hidden = false;
        admMainWrap.hidden = true;
      } else {
        authGate.hidden = true;
        admMainWrap.hidden = false;
        const sessionKey = `${cfg.url}|${auth.email || ''}|${auth.role}`;
        if (lastHydratedSessionKey !== sessionKey) {
          lastHydratedSessionKey = sessionKey;
          try {
            await hydrateStoreFromSupabase('admin', auth.role);
            renderAll();
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Error sincronizando con Supabase', { bad: true });
          }
        }
      }
    } else {
      lastHydratedSessionKey = '';
      resetModeCloud = false;
      resetBtn.textContent = 'Restablecer datos';
      resetBtn.style.display = 'inline-flex';
      if (seasonWrap) seasonWrap.style.display = 'inline-flex';
      authClearSupaBtn.style.display = 'none';
      authGate.hidden = true;
      admMainWrap.hidden = false;
      localRoleWrap.style.display = 'inline-flex';
      authActionBtn.style.display = 'none';
      modeBadge.textContent = 'Almacenamiento Local';
      activeRole = getLocalRole();
      localRoleSel.value = activeRole;
    }
    applyRoleVisibility();
  }

  localRoleSel.onchange = () => {
    setLocalRole(localRoleSel.value as AdminRole);
    activeRole = getLocalRole();
    applyRoleVisibility();
    showToast(`Perfil activo: ${activeRole === 'admin_tesoreria' ? 'Admin · Tesorería' : 'Editor Web'}`);
  };

  authActionBtn.onclick = async () => {
    await signOutSupabase();
    refreshAuthUi();
  };

  authClearSupaBtn.onclick = () => {
    setSupabaseConfig('', '');
    refreshAuthUi();
    showToast('Modo de almacenamiento local activado');
  };

  document.getElementById('authForm')!.onsubmit = async (e) => {
    e.preventDefault();
    const email = (document.getElementById('auth-email') as HTMLInputElement).value.trim();
    const pass = authPassInput.value;
    const errBox = document.getElementById('authErr')!;
    errBox.style.display = 'none';
    authSubmitBtn.disabled = true;
    authSubmitBtn.textContent = 'Entrando...';
    try {
      const res = await signInSupabase(email, pass);
      if (!res.ok) {
        errBox.style.display = 'block';
        errBox.textContent = res.error || 'Credenciales incorrectas';
        return;
      }
      refreshAuthUi();
    } finally {
      authSubmitBtn.disabled = false;
      authSubmitBtn.textContent = 'Iniciar sesión';
    }
  };

  /* ===== TABS NAVIGATION ===== */
  function switchTab(tab: string) {
    document.querySelectorAll<HTMLButtonElement>('.adm-tab').forEach((b) => {
      const active = b.dataset.tab === tab;
      b.classList.toggle('on', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll<HTMLElement>('.adm-panel').forEach((p) => {
      p.classList.toggle('on', p.dataset.panel === tab);
    });
  }

  document.querySelectorAll<HTMLButtonElement>('.adm-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab!));
  });

  /* ===== KPI RENDER ===== */
  function renderKPIs() {
    const visibleActs = store.activities.filter((a) => a.status !== 'hidden').length;
    const openActs = store.activities.filter((a) => a.status === 'open');
    const freeSeats = openActs.reduce((acc, a) => acc + Math.max(0, (a.capacity || 0) - (a.occupied || 0)), 0);
    const activeMembersCount = store.members.filter((m) => isActive(m)).length;
    const yrSt = membersMod.yearStats(selectedSeason);
    const paidPct = yrSt.dueMembers.length ? Math.round((yrSt.paidMembers.length / yrSt.dueMembers.length) * 100) : 0;
    const yearFedsCount = store.memberFederations.filter((f) => f.year === selectedSeason).length;

    document.getElementById('kpiActs')!.textContent = String(visibleActs);
    document.getElementById('kpiSeats')!.textContent = String(freeSeats);
    document.getElementById('kpiActiveMembers')!.textContent = String(activeMembersCount);
    document.getElementById('kpiDuesPaid')!.textContent = `${paidPct}%`;
    document.getElementById('kpiDuesLbl')!.textContent = `Cuotas ${selectedSeason} (${yrSt.paidMembers.length}/${yrSt.dueMembers.length})`;
    document.getElementById('kpiAlbums')!.textContent = String(store.galleryAlbums.filter((a) => !a.is_hidden).length);

    document.getElementById('tabRegCount')!.textContent = String(store.registrations.length);
    document.getElementById('tabMembersCount')!.textContent = String(activeMembersCount);
    document.getElementById('tabFedCount')!.textContent = String(yearFedsCount);
  }

  /* ===== TAB 1: ACTIVITIES & CHRONICLES ===== */
  function renderActivities() {
    const listEl = document.getElementById('admActList')!;
    const filtered = store.activities
      .filter((a) => {
        if (currentCatFilter === 'all') return true;
        if (currentCatFilter === 'hidden') return a.status === 'hidden';
        if (currentCatFilter === 'chronicles') return !!a.chronicle?.enabled;
        return a.category === currentCatFilter;
      })
      .sort((a, b) => (a.start_date || '9999').localeCompare(b.start_date || '9999') || a.sort_order - b.sort_order);

    listEl.innerHTML = filtered.length
      ? filtered
          .map((a) => {
            const avail = Math.max(0, (a.capacity || 0) - (a.occupied || 0));
            const pct = a.capacity > 0 ? Math.min(100, Math.round(((a.occupied || 0) / a.capacity) * 100)) : 0;
            const catLabel =
              a.category === 'ikastaroa'
                ? 'Ikastaroa'
                : a.category === 'irteera'
                  ? 'Irteera'
                  : a.category === 'jardunaldia'
                    ? 'Jardunaldia'
                    : 'Ekitaldia';

            return `
            <article class="adm-act-card ${a.status === 'hidden' ? 'is-hidden' : ''}" data-id="${escapeHtml(a.id)}">
              <div class="adm-act-thumb" style="background-image:url('${escapeHtml(withBase(a.image || '/img/hero-bg.jpg'))}')">
                <span class="adm-cat-pill">${escapeHtml(catLabel)}${a.status === 'hidden' ? ' · OCULTA' : ''}</span>
              </div>
              <div class="adm-act-main">
                <div class="adm-act-top">
                  <div>
                    <span class="adm-date-tag">${escapeHtml(a.date_badge_eu)} · ${escapeHtml(a.start_date || 'Sin fecha')} ${
              a.chronicle?.enabled ? ' · <span class="adm-badge ok">Crónica publicada</span>' : ''
            }</span>
                    <h3>${escapeHtml(a.title_eu)} <small>/ ${escapeHtml(a.title_es)}</small></h3>
                  </div>
                  <div class="adm-act-btns">
                    <button type="button" class="btn-adm btn-adm--edit btn-adm--sm js-edit-act" data-id="${escapeHtml(a.id)}">Editar</button>
                    <button type="button" class="btn-adm btn-adm--primary btn-adm--sm js-edit-chronicle" data-id="${escapeHtml(a.id)}">${
              a.chronicle?.enabled ? '📖 Editar Crónica' : '+ Publicar Crónica'
            }</button>
                    <button type="button" class="btn-adm btn-adm--del btn-adm--sm js-del-act" data-id="${escapeHtml(a.id)}">Eliminar</button>
                  </div>
                </div>
                <p class="adm-act-desc">${escapeHtml(a.summary_es || a.summary_eu)}</p>

                <div class="adm-controls-row">
                  <div class="adm-ctrl-box">
                    <label class="adm-ctrl-label" for="status-${escapeHtml(a.id)}">Estado y Visibilidad</label>
                    <select id="status-${escapeHtml(a.id)}" class="adm-select js-status-sel" data-id="${escapeHtml(a.id)}">
                      <option value="open" ${a.status === 'open' ? 'selected' : ''}>🟢 Abierta (Plazas visibles)</option>
                      <option value="full" ${a.status === 'full' ? 'selected' : ''}>🔴 Betea / Completa</option>
                      <option value="soon" ${a.status === 'soon' ? 'selected' : ''}>🕒 Próximamente (Laster)</option>
                      <option value="closed" ${a.status === 'closed' ? 'selected' : ''}>⚪ Cerrada / Finalizada</option>
                      <option value="hidden" ${a.status === 'hidden' ? 'selected' : ''}>🙈 Oculta (Solo Backoffice)</option>
                    </select>
                  </div>

                  <div class="adm-ctrl-box">
                    <span class="adm-ctrl-label">Ocupación: <b>${a.occupied}</b> / ${a.capacity} (${avail} libres)</span>
                    <div class="adm-seat-stepper">
                      <button type="button" class="js-occ-step" data-id="${escapeHtml(a.id)}" data-delta="-1">−1</button>
                      <div class="adm-progress"><span style="width:${pct}%" class="${avail === 0 ? 'full' : avail <= 5 ? 'warn' : ''}"></span></div>
                      <button type="button" class="js-occ-step" data-id="${escapeHtml(a.id)}" data-delta="1">+1</button>
                    </div>
                  </div>

                  <div class="adm-ctrl-box adm-ctrl-checks">
                    <label class="adm-chk"><input type="checkbox" class="js-toggle-prop" data-id="${escapeHtml(a.id)}" data-prop="visible_in_cards" ${
              a.visible_in_cards ? 'checked' : ''
            }><span>Tarjetas</span></label>
                    <label class="adm-chk"><input type="checkbox" class="js-toggle-prop" data-id="${escapeHtml(a.id)}" data-prop="visible_in_calendar" ${
              a.visible_in_calendar ? 'checked' : ''
            }><span>Calendario</span></label>
                    <label class="adm-chk"><input type="checkbox" class="js-toggle-prop" data-id="${escapeHtml(a.id)}" data-prop="registration_enabled" ${
              a.registration_enabled ? 'checked' : ''
            }><span>Inscribirse</span></label>
                  </div>
                </div>
              </div>
            </article>`;
          })
          .join('')
      : '<div class="adm-card-box"><p style="color:var(--muted)">No hay actividades en esta categoría o filtro.</p></div>';

    listEl.querySelectorAll<HTMLSelectElement>('.js-status-sel').forEach((sel) => {
      sel.onchange = () => {
        const act = store.activities.find((x) => x.id === sel.dataset.id);
        if (!act) return;
        act.status = sel.value as ActivityItem['status'];
        if (act.status === 'open' && !act.registration_enabled) act.registration_enabled = true;
        saveStore(store);
        showToast(`Estado actualizado: ${act.title_eu}`);
      };
    });

    listEl.querySelectorAll<HTMLButtonElement>('.js-occ-step').forEach((btn) => {
      btn.onclick = () => {
        const act = store.activities.find((x) => x.id === btn.dataset.id);
        if (!act) return;
        const delta = Number(btn.dataset.delta || 0);
        act.occupied = Math.max(0, Math.min(act.capacity || 999, (act.occupied || 0) + delta));
        if (act.capacity > 0 && act.occupied >= act.capacity) act.status = 'full';
        else if (act.status === 'full' && act.occupied < act.capacity) act.status = 'open';
        saveStore(store);
        showToast(`Plazas (${act.occupied}/${act.capacity})`);
      };
    });

    listEl.querySelectorAll<HTMLInputElement>('.js-toggle-prop').forEach((chk) => {
      chk.onchange = () => {
        const act = store.activities.find((x) => x.id === chk.dataset.id) as any;
        if (!act) return;
        act[chk.dataset.prop!] = chk.checked;
        saveStore(store);
        showToast(`Visibilidad actualizada: ${act.title_eu}`);
      };
    });

    listEl.querySelectorAll<HTMLButtonElement>('.js-edit-act').forEach((btn) => {
      btn.onclick = () => openActivityEditor(btn.dataset.id!);
    });
    listEl.querySelectorAll<HTMLButtonElement>('.js-edit-chronicle').forEach((btn) => {
      btn.onclick = () => openChronicleModal(btn.dataset.id!);
    });
    listEl.querySelectorAll<HTMLButtonElement>('.js-del-act').forEach((btn) => {
      btn.onclick = () => {
        const act = store.activities.find((x) => x.id === btn.dataset.id);
        if (!act || !confirm(`¿Eliminar "${act.title_eu}"?`)) return;
        store.activities = store.activities.filter((x) => x.id !== act.id);
        saveStore(store);
        showToast('Actividad eliminada');
      };
    });
  }

  document.querySelectorAll<HTMLButtonElement>('.js-cat-filter').forEach((btn) => {
    btn.onclick = () => {
      currentCatFilter = btn.dataset.cat!;
      document.querySelectorAll('.js-cat-filter').forEach((b) => b.classList.toggle('on', b === btn));
      renderActivities();
    };
  });

  /* ===== ACTIVITY MODAL EDITOR ===== */
  const actDialog = document.getElementById('actEditorDialog') as HTMLDialogElement;
  const actForm = document.getElementById('actEditorForm') as HTMLFormElement;
  document.getElementById('closeActDialogBtn')!.onclick = () => actDialog.close('cancel');

  function openActivityEditor(actId: string | null) {
    editingActId = actId;
    document.getElementById('actEditorTitle')!.textContent = actId ? 'Editar actividad' : 'Nueva actividad';
    const a: ActivityItem = actId
      ? structuredClone(store.activities.find((x) => x.id === actId)!)
      : {
          id: 'act-' + Date.now().toString().slice(-4),
          category: 'irteera',
          sort_order: store.activities.length + 1,
          visible_in_cards: true,
          visible_in_calendar: true,
          title_eu: '',
          title_es: '',
          summary_eu: '',
          summary_es: '',
          date_badge_eu: 'Urria 18',
          date_badge_es: '18 de octubre',
          cal_day: '18',
          cal_month_eu: 'Urria',
          cal_month_es: 'Octubre',
          cal_subtitle_eu: 'Irteera',
          cal_subtitle_es: 'Salida',
          start_date: new Date().toISOString().slice(0, 10),
          end_date: new Date().toISOString().slice(0, 10),
          image: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=900&q=80&auto=format&fit=crop',
          capacity: 40,
          occupied: 0,
          status: 'open',
          registration_enabled: true,
          days: 1,
          level_eu: 'Ertaina',
          level_es: 'Media',
          info: { geltokiak: ['07:00 Bilbo', '07:15 Basauri (Miradores)'], prezioa: ['Bazkidea: 15 €', 'Ez-bazkidea: 20 €'] }
        };

    (document.getElementById('ed-category') as HTMLSelectElement).value = a.category;
    (document.getElementById('ed-status') as HTMLSelectElement).value = a.status;
    (document.getElementById('ed-title-eu') as HTMLInputElement).value = a.title_eu;
    (document.getElementById('ed-title-es') as HTMLInputElement).value = a.title_es;
    (document.getElementById('ed-summary-eu') as HTMLTextAreaElement).value = a.summary_eu;
    (document.getElementById('ed-summary-es') as HTMLTextAreaElement).value = a.summary_es;
    (document.getElementById('ed-start-date') as HTMLInputElement).value = a.start_date || '';
    (document.getElementById('ed-end-date') as HTMLInputElement).value = a.end_date || a.start_date || '';
    (document.getElementById('ed-extra-dates') as HTMLInputElement).value = (a.extra_dates || []).join(', ');
    (document.getElementById('ed-date-eu') as HTMLInputElement).value = a.date_badge_eu;
    (document.getElementById('ed-date-es') as HTMLInputElement).value = a.date_badge_es;
    (document.getElementById('ed-cal-day') as HTMLInputElement).value = a.cal_day;
    (document.getElementById('ed-cal-month-eu') as HTMLInputElement).value = a.cal_month_eu;
    (document.getElementById('ed-cal-month-es') as HTMLInputElement).value = a.cal_month_es;
    (document.getElementById('ed-capacity') as HTMLInputElement).value = String(a.capacity);
    (document.getElementById('ed-occupied') as HTMLInputElement).value = String(a.occupied);
    (document.getElementById('ed-days') as HTMLInputElement).value = String(a.days ?? 1);
    (document.getElementById('ed-level-eu') as HTMLInputElement).value = a.level_eu || 'Ertaina';
    (document.getElementById('ed-level-es') as HTMLInputElement).value = a.level_es || 'Media';
    (document.getElementById('ed-image') as HTMLInputElement).value = a.image || '';
    (document.getElementById('ed-non') as HTMLInputElement).value = a.info?.non || '';
    (document.getElementById('ed-ordutegia') as HTMLInputElement).value = a.info?.ordutegia || '';
    (document.getElementById('ed-geltokiak') as HTMLTextAreaElement).value = (a.info?.geltokiak || []).join('\n');
    (document.getElementById('ed-prezioa') as HTMLTextAreaElement).value = (a.info?.prezioa || []).join('\n');
    (document.getElementById('ed-cards') as HTMLInputElement).checked = a.visible_in_cards;
    (document.getElementById('ed-cal') as HTMLInputElement).checked = a.visible_in_calendar;
    (document.getElementById('ed-reg') as HTMLInputElement).checked = a.registration_enabled;
    actDialog.showModal();
  }

  document.getElementById('newActBtn')!.onclick = () => openActivityEditor(null);

  actForm.onsubmit = (e) => {
    e.preventDefault();
    const titleEu = (document.getElementById('ed-title-eu') as HTMLInputElement).value.trim();
    if (!titleEu) return;
    const titleEs = (document.getElementById('ed-title-es') as HTMLInputElement).value.trim() || titleEu;
    const start_date = (document.getElementById('ed-start-date') as HTMLInputElement).value;
    const end_date = (document.getElementById('ed-end-date') as HTMLInputElement).value || start_date;
    const extraRaw = (document.getElementById('ed-extra-dates') as HTMLInputElement).value;
    const extra_dates = extraRaw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s));

    const category = (document.getElementById('ed-category') as HTMLSelectElement).value as ActivityItem['category'];
    const existing = editingActId ? store.activities.find((x) => x.id === editingActId) : null;
    const non = (document.getElementById('ed-non') as HTMLInputElement).value.trim();

    const updated: ActivityItem = {
      id: existing ? existing.id : 'act-' + Date.now().toString(36),
      category,
      sort_order: existing ? existing.sort_order : store.activities.length + 1,
      visible_in_cards: (document.getElementById('ed-cards') as HTMLInputElement).checked,
      visible_in_calendar: (document.getElementById('ed-cal') as HTMLInputElement).checked,
      title_eu: titleEu,
      title_es: titleEs,
      summary_eu: (document.getElementById('ed-summary-eu') as HTMLTextAreaElement).value.trim(),
      summary_es: (document.getElementById('ed-summary-es') as HTMLTextAreaElement).value.trim() || titleEs,
      date_badge_eu: (document.getElementById('ed-date-eu') as HTMLInputElement).value.trim(),
      date_badge_es: (document.getElementById('ed-date-es') as HTMLInputElement).value.trim(),
      cal_day: (document.getElementById('ed-cal-day') as HTMLInputElement).value.trim(),
      cal_month_eu: (document.getElementById('ed-cal-month-eu') as HTMLInputElement).value.trim(),
      cal_month_es: (document.getElementById('ed-cal-month-es') as HTMLInputElement).value.trim(),
      cal_subtitle_eu: existing?.cal_subtitle_eu || non || category,
      cal_subtitle_es: existing?.cal_subtitle_es || non || category,
      start_date,
      end_date,
      extra_dates: extra_dates.length ? extra_dates : undefined,
      image: (document.getElementById('ed-image') as HTMLInputElement).value.trim() || '/img/hero-bg.jpg',
      capacity: Math.max(0, Number((document.getElementById('ed-capacity') as HTMLInputElement).value || 0)),
      occupied: Math.max(0, Number((document.getElementById('ed-occupied') as HTMLInputElement).value || 0)),
      status: (document.getElementById('ed-status') as HTMLSelectElement).value as ActivityItem['status'],
      registration_enabled: (document.getElementById('ed-reg') as HTMLInputElement).checked,
      days: Math.max(1, Number((document.getElementById('ed-days') as HTMLInputElement).value || 1)),
      level_eu: (document.getElementById('ed-level-eu') as HTMLInputElement).value.trim(),
      level_es: (document.getElementById('ed-level-es') as HTMLInputElement).value.trim(),
      chronicle: existing?.chronicle,
      info: {
        ...(existing?.info || {}),
        noiz: (document.getElementById('ed-date-eu') as HTMLInputElement).value.trim(),
        ordutegia: (document.getElementById('ed-ordutegia') as HTMLInputElement).value.trim(),
        non,
        geltokiak: (document.getElementById('ed-geltokiak') as HTMLTextAreaElement).value
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        prezioa: (document.getElementById('ed-prezioa') as HTMLTextAreaElement).value
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
      }
    };

    if (existing) {
      const idx = store.activities.findIndex((x) => x.id === existing.id);
      store.activities[idx] = updated;
    } else {
      store.activities.push(updated);
    }
    saveStore(store);
    actDialog.close('saved');
    showToast(`Actividad "${titleEs}" guardada`);
  };

  /* ===== CHRONICLE MODAL EDITOR (FASE 2) ===== */
  const chDialog = document.getElementById('chronicleDialog') as HTMLDialogElement;
  const chForm = document.getElementById('chronicleForm') as HTMLFormElement;
  document.getElementById('closeChDialogBtn')!.onclick = () => chDialog.close('cancel');

  function openChronicleModal(actId: string) {
    const act = store.activities.find((a) => a.id === actId);
    if (!act) return;
    editingChronicleActId = actId;
    document.getElementById('chDialogTitle')!.textContent = `Crónica · ${act.title_es || act.title_eu}`;
    const ch: ActivityChronicle = act.chronicle || {
      enabled: false,
      published_at: new Date().toISOString().slice(0, 10),
      author: 'Baskonia Mendi Taldea',
      attendees_count: act.occupied || 0,
      title_eu: act.title_eu,
      title_es: act.title_es,
      body_eu: '',
      body_es: '',
      gallery_album_id: '',
      wikiloc_url: ''
    };

    const albumSel = document.getElementById('ch-album') as HTMLSelectElement;
    albumSel.innerHTML =
      '<option value="">— Sin álbum vinculado —</option>' +
      store.galleryAlbums
        .map(
          (alb) =>
            `<option value="${escapeHtml(alb.id)}" ${ch.gallery_album_id === alb.id ? 'selected' : ''}>${alb.year} · ${escapeHtml(
              alb.title_es || alb.title_eu
            )} (${alb.photos.length} fotos)</option>`
        )
        .join('');

    (document.getElementById('ch-enabled') as HTMLInputElement).checked = !!ch.enabled;
    (document.getElementById('ch-date') as HTMLInputElement).value = ch.published_at || new Date().toISOString().slice(0, 10);
    (document.getElementById('ch-author') as HTMLInputElement).value = ch.author || '';
    (document.getElementById('ch-att') as HTMLInputElement).value = String(ch.attendees_count ?? '');
    (document.getElementById('ch-title-eu') as HTMLInputElement).value = ch.title_eu || act.title_eu;
    (document.getElementById('ch-title-es') as HTMLInputElement).value = ch.title_es || act.title_es;
    (document.getElementById('ch-body-eu') as HTMLTextAreaElement).value = ch.body_eu || '';
    (document.getElementById('ch-body-es') as HTMLTextAreaElement).value = ch.body_es || '';
    (document.getElementById('ch-wiki') as HTMLInputElement).value = ch.wikiloc_url || '';

    chDialog.showModal();
  }

  chForm.onsubmit = (e) => {
    e.preventDefault();
    const act = store.activities.find((a) => a.id === editingChronicleActId);
    if (!act) return;
    act.chronicle = {
      ...(act.chronicle || {}),
      enabled: (document.getElementById('ch-enabled') as HTMLInputElement).checked,
      published_at: (document.getElementById('ch-date') as HTMLInputElement).value,
      author: (document.getElementById('ch-author') as HTMLInputElement).value.trim(),
      attendees_count: Number((document.getElementById('ch-att') as HTMLInputElement).value || 0) || undefined,
      title_eu: (document.getElementById('ch-title-eu') as HTMLInputElement).value.trim(),
      title_es: (document.getElementById('ch-title-es') as HTMLInputElement).value.trim(),
      body_eu: (document.getElementById('ch-body-eu') as HTMLTextAreaElement).value.trim(),
      body_es: (document.getElementById('ch-body-es') as HTMLTextAreaElement).value.trim(),
      gallery_album_id: (document.getElementById('ch-album') as HTMLSelectElement).value || undefined,
      wikiloc_url: (document.getElementById('ch-wiki') as HTMLInputElement).value.trim() || undefined
    };
    saveStore(store);
    chDialog.close('saved');
    showToast(act.chronicle.enabled ? 'Crónica publicada en la web' : 'Borrador de crónica guardado');
  };

  /* ===== TAB 2: REGISTRATIONS (CON VERIFICACIÓN CONTRA CENSO SOCIOS) ===== */
  function renderRegistrations() {
    const sel = document.getElementById('regActFilter') as HTMLSelectElement;
    const prevVal = currentRegFilter;
    sel.innerHTML =
      `<option value="all">Todas (${store.registrations.length})</option>` +
      store.activities
        .map((a) => {
          const cnt = store.registrations.filter((r) => r.activity_key === a.id).length;
          return `<option value="${escapeHtml(a.id)}" ${prevVal === a.id ? 'selected' : ''}>${escapeHtml(
            a.title_es || a.title_eu
          )} (${cnt})</option>`;
        })
        .join('');

    const rows = store.registrations.filter((r) => currentRegFilter === 'all' || r.activity_key === currentRegFilter);
    const tbody = document.getElementById('regTableBody')!;
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:2rem;color:var(--muted)">No hay inscripciones para este filtro.</td></tr>';
      return;
    }

    tbody.innerHTML = rows
      .map((r) => {
        const dt = new Date(r.created_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
        const matchedMember = store.members.find(
          (m) =>
            (r.bazkide_zenbakia && String(m.member_number) === r.bazkide_zenbakia.trim()) ||
            (r.nan && norm(m.dni) === norm(r.nan))
        );
        const memberBadge = r.bazkidea
          ? matchedMember
            ? `<span class="adm-badge ok">✓ Socio #${matchedMember.member_number}${isActive(matchedMember) ? '' : ' (Baja)'}</span>`
            : `<span class="adm-badge warn">Declara #${escapeHtml(r.bazkide_zenbakia || '—')} (no verif.)</span>`
          : '<span class="adm-badge">No socio</span>';

        return `
        <tr>
          <td><b>${escapeHtml(r.izena)} ${escapeHtml(r.abizenak)}</b><br><small>${escapeHtml(r.nan || '—')}</small></td>
          <td>${escapeHtml(r.activity_title)}</td>
          <td>${memberBadge}</td>
          <td><a href="tel:${escapeHtml(r.telefonoa)}">${escapeHtml(r.telefonoa || '—')}</a><br><small>${escapeHtml(r.eposta)}</small></td>
          <td>${escapeHtml(r.oharrak || '—')}</td>
          <td><small>${escapeHtml(dt)}</small></td>
          <td><button type="button" class="btn-adm btn-adm--del btn-adm--sm js-del-reg" data-id="${escapeHtml(r.id)}">Dar de baja</button></td>
        </tr>`;
      })
      .join('');

    tbody.querySelectorAll<HTMLButtonElement>('.js-del-reg').forEach((btn) => {
      btn.onclick = () => {
        const reg = store.registrations.find((x) => x.id === btn.dataset.id);
        if (!reg) return;
        store.registrations = store.registrations.filter((x) => x.id !== reg.id);
        const act = store.activities.find((a) => a.id === reg.activity_key);
        if (act && act.occupied > 0) {
          act.occupied--;
          if (act.status === 'full' && act.occupied < act.capacity) act.status = 'open';
        }
        saveStore(store);
        showToast(`Inscripción de ${reg.izena} eliminada`);
      };
    });
  }

  document.getElementById('regActFilter')!.onchange = (e) => {
    currentRegFilter = (e.target as HTMLSelectElement).value;
    renderRegistrations();
  };

  document.getElementById('simRegBtn')!.onclick = async () => {
    const names = [
      ['Leire', 'Mendieta Orozko', '78945123Z', '3179', 'Miradores geltokian'],
      ['Maialen', 'Urrutia Landa', '45892311X', '3177', 'Kalero geltokian 06:40']
    ];
    const pick = names[Math.floor(Math.random() * names.length)];
    const targetAct = store.activities.find((a) => a.status === 'open') || store.activities[0];
    await addRegistration({
      activity_key: targetAct.id,
      activity_title: targetAct.title_eu,
      izena: pick[0],
      abizenak: pick[1],
      nan: pick[2],
      jaiotza: '1992-07-15',
      telefonoa: '688 554 433',
      eposta: pick[0].toLowerCase() + '@example.com',
      bazkidea: true,
      bazkide_zenbakia: pick[3],
      oharrak: pick[4]
    });
    showToast(`Alta en "${targetAct.title_eu}" registrada`);
  };

  document.getElementById('exportCsvBtn')!.onclick = () => {
    const rows = store.registrations.filter((r) => currentRegFilter === 'all' || r.activity_key === currentRegFilter);
    const headers = ['Actividad', 'Nombre', 'Apellidos', 'DNI', 'Nacimiento', 'Telefono', 'Email', 'Socio', 'Num Socio', 'Notas', 'Fecha'];
    const lines = [
      headers.join(';'),
      ...rows.map((r) =>
        [r.activity_title, r.izena, r.abizenak, r.nan, r.jaiotza, r.telefonoa, r.eposta, r.bazkidea ? 'SI' : 'NO', r.bazkide_zenbakia, r.oharrak, r.created_at]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(';')
      )
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `BMT-inscripciones-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('CSV exportado');
  };

  /* ===== TAB 7: MATERIAL, SHOP & CALENDAR POSTERS ===== */
  function renderMaterialsAndShop() {
    const matBox = document.getElementById('admMatGrid')!;
    matBox.innerHTML = store.materials
      .map(
        (m) => `
      <div class="adm-mat-card">
        <img src="${escapeHtml(withBase(m.image))}" alt="${escapeHtml(m.name_eu)}">
        <div class="adm-mat-body">
          <h3>${escapeHtml(m.name_eu)} <small>/ ${escapeHtml(m.name_es)}</small></h3>
          <div class="adm-mat-row">
            <label>Precio (€ / ${escapeHtml(m.unit_es)})</label>
            <input type="number" min="0" step="0.5" value="${m.price_eur}" class="adm-in-sm js-mat-price" data-id="${escapeHtml(m.id)}">
          </div>
          <div class="adm-mat-row">
            <span>Disponibles: <b>${m.stock_available}</b> / ${m.stock_total}</span>
            <div class="adm-seat-stepper">
              <button type="button" class="js-mat-step" data-id="${escapeHtml(m.id)}" data-delta="-1">−1</button>
              <button type="button" class="js-mat-step" data-id="${escapeHtml(m.id)}" data-delta="1">+1</button>
            </div>
          </div>
          <label class="adm-chk"><input type="checkbox" class="js-mat-avail" data-id="${escapeHtml(m.id)}" ${
          m.available && m.stock_available > 0 ? 'checked' : ''
        }><span>Disponible en web</span></label>
        </div>
      </div>`
      )
      .join('');

    matBox.querySelectorAll<HTMLInputElement>('.js-mat-price').forEach((inp) => {
      inp.onchange = () => {
        const m = store.materials.find((x) => x.id === inp.dataset.id);
        if (!m) return;
        m.price_eur = Math.max(0, Number(inp.value || 0));
        saveStore(store);
        showToast(`Precio actualizado: ${m.name_eu}`);
      };
    });
    matBox.querySelectorAll<HTMLButtonElement>('.js-mat-step').forEach((btn) => {
      btn.onclick = () => {
        const m = store.materials.find((x) => x.id === btn.dataset.id);
        if (!m) return;
        m.stock_available = Math.max(0, Math.min(m.stock_total, m.stock_available + Number(btn.dataset.delta || 0)));
        m.available = m.stock_available > 0;
        saveStore(store);
        showToast(`Stock de ${m.name_eu}: ${m.stock_available}`);
      };
    });
    matBox.querySelectorAll<HTMLInputElement>('.js-mat-avail').forEach((chk) => {
      chk.onchange = () => {
        const m = store.materials.find((x) => x.id === chk.dataset.id);
        if (!m) return;
        m.available = chk.checked;
        if (!m.available) m.stock_available = 0;
        else if (m.stock_available === 0) m.stock_available = m.stock_total;
        saveStore(store);
        showToast(`Estado actualizado: ${m.name_eu}`);
      };
    });

    (document.getElementById('set-office-eu') as HTMLInputElement).value = store.settings.office_hours_eu;
    (document.getElementById('set-office-es') as HTMLInputElement).value = store.settings.office_hours_es;
    (document.getElementById('set-shirt-price') as HTMLInputElement).value = String(store.settings.shirt_price_eur);
    (document.getElementById('set-shirt-sizes') as HTMLInputElement).value = store.settings.shirt_sizes.join(', ');
    (document.getElementById('set-shirt-where-eu') as HTMLInputElement).value = store.settings.shirt_where_eu;
    (document.getElementById('set-shirt-where-es') as HTMLInputElement).value = store.settings.shirt_where_es;
    (document.getElementById('set-posters') as HTMLTextAreaElement).value = (store.settings.calendar_posters || [])
      .map((p) => `${p.title_eu} | ${p.url}`)
      .join('\n');
  }

  document.getElementById('shopSettingsForm')!.onsubmit = (e) => {
    e.preventDefault();
    store.settings.office_hours_eu = (document.getElementById('set-office-eu') as HTMLInputElement).value.trim();
    store.settings.office_hours_es = (document.getElementById('set-office-es') as HTMLInputElement).value.trim();
    store.settings.shirt_price_eur = Number((document.getElementById('set-shirt-price') as HTMLInputElement).value || 18);
    store.settings.shirt_sizes = (document.getElementById('set-shirt-sizes') as HTMLInputElement).value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    store.settings.shirt_where_eu = (document.getElementById('set-shirt-where-eu') as HTMLInputElement).value.trim();
    store.settings.shirt_where_es = (document.getElementById('set-shirt-where-es') as HTMLInputElement).value.trim();
    store.settings.calendar_posters = (document.getElementById('set-posters') as HTMLTextAreaElement).value
      .split('\n')
      .map((ln) => ln.trim())
      .filter(Boolean)
      .map((ln) => {
        const [title, url] = ln.split('|').map((s) => s.trim());
        return { title_eu: title || 'Egutegia', title_es: title || 'Calendario', url: url || title };
      });
    saveStore(store);
    showToast('Configuración de tienda y carteles guardada');
  };

  /* ===== TAB 8: WIKILOC & SUPABASE ===== */
  function renderWikilocAndSupa() {
    const wlList = document.getElementById('admWikiList')!;
    wlList.innerHTML = store.wikiloc
      .map(
        (w) => `
      <div class="adm-wl-row">
        <div>
          <b>${escapeHtml(w.title_eu)}</b> <small>(${escapeHtml(w.title_es)})</small>
          <div class="adm-wl-meta">${escapeHtml(w.difficulty.toUpperCase())} · ${escapeHtml(w.km)} km · +${escapeHtml(w.up_m)} m</div>
        </div>
        <div style="display:flex;gap:.45rem">
          <a href="${escapeHtml(w.url)}" target="_blank" rel="noopener" class="btn-adm btn-adm--edit btn-adm--sm">Track ↗</a>
          <button type="button" class="btn-adm btn-adm--del btn-adm--sm js-del-wl" data-id="${escapeHtml(w.id)}">Eliminar</button>
        </div>
      </div>`
      )
      .join('');

    wlList.querySelectorAll<HTMLButtonElement>('.js-del-wl').forEach((btn) => {
      btn.onclick = () => {
        store.wikiloc = store.wikiloc.filter((x) => x.id !== btn.dataset.id);
        saveStore(store);
        showToast('Ruta eliminada');
      };
    });

    const cfg = getSupabaseConfig();
    if (cfg) {
      (document.getElementById('supa-url') as HTMLInputElement).value = cfg.url;
      (document.getElementById('supa-key') as HTMLInputElement).value = cfg.anonKey;
    }
  }

  document.getElementById('newWikiForm')!.onsubmit = (e) => {
    e.preventDefault();
    const tEu = (document.getElementById('wl-title-eu') as HTMLInputElement).value.trim();
    const url = (document.getElementById('wl-url') as HTMLInputElement).value.trim();
    if (!tEu || !url) return;
    store.wikiloc.unshift({
      id: 'wl-' + Date.now().toString(36),
      title_eu: tEu,
      title_es: (document.getElementById('wl-title-es') as HTMLInputElement).value.trim() || tEu,
      difficulty: (document.getElementById('wl-diff') as HTMLSelectElement).value as 'erraza' | 'ertaina' | 'zaila',
      km: (document.getElementById('wl-km') as HTMLInputElement).value.trim() || '—',
      up_m: (document.getElementById('wl-up') as HTMLInputElement).value.trim() || '—',
      down_m: (document.getElementById('wl-down') as HTMLInputElement).value.trim() || '—',
      url
    });
    saveStore(store);
    (e.target as HTMLFormElement).reset();
    showToast(`Ruta "${tEu}" añadida`);
  };

  document.getElementById('supaConfigForm')!.onsubmit = (e) => {
    e.preventDefault();
    const url = (document.getElementById('supa-url') as HTMLInputElement).value.trim();
    const key = (document.getElementById('supa-key') as HTMLInputElement).value.trim();
    setSupabaseConfig(url, key);
    refreshAuthUi();
    showToast(url ? 'Configuración Supabase guardada' : 'Almacenamiento local activado');
  };

  document.getElementById('resetDemoBtn')!.onclick = async () => {
    if (resetModeCloud) {
      try {
        await hydrateStoreFromSupabase('admin', activeRole);
        renderAll();
        showToast('Datos recargados desde Supabase');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Error recargando desde Supabase', { bad: true });
      }
      return;
    }
    if (!confirm('¿Restablecer todos los datos iniciales (actividades, galería, socios, tarifas y federación)?')) return;
    store = resetStoreToDefaults();
    renderAll();
    showToast('Datos iniciales restablecidos');
  };

  function renderAll() {
    store = loadStore();
    populateSeasons();
    renderKPIs();
    renderActivities();
    renderRegistrations();
    galleryMod.render();
    membersMod.renderAll();
    renderMaterialsAndShop();
    renderWikilocAndSupa();
  }

  window.addEventListener('bmt:cloud-sync', (ev) => {
    const detail = (ev as CustomEvent<{ state: 'saving' | 'saved' | 'error'; message?: string }>).detail;
    const modeBadge = document.getElementById('connBadge');
    if (!detail || !modeBadge) return;
    if (detail.state === 'saving') {
      modeBadge.textContent = 'Guardando en Supabase...';
    } else if (detail.state === 'saved') {
      const cfg = getSupabaseConfig();
      if (cfg) {
        modeBadge.textContent = `${new URL(cfg.url).hostname} (${activeRole === 'admin_tesoreria' ? 'Tesorería' : 'Editor'})`;
      }
    } else if (detail.state === 'error') {
      showToast(detail.message || 'Error al guardar en Supabase', { bad: true });
      refreshAuthUi();
    }
  });

  refreshAuthUi();
  renderAll();
  subscribeStore(() => {
    refreshAuthUi();
    renderAll();
  });
}
