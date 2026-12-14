import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  activeInYear,
  ageAt,
  blankMember,
  blankMemberFilter,
  buildSepaXml,
  calculateFederationBreakdown,
  categoryFor,
  clean,
  clubFeeFor,
  creditorId,
  dniValid,
  emailOk,
  fmtDate,
  fullName,
  guessMemberMapping,
  guessPayMapping,
  ibanCompact,
  ibanFormat,
  ibanValid,
  isActive,
  maskIban,
  matchesMemberFilter,
  MEMBER_CATS,
  MEMBER_FIELDS,
  MEMBER_GENDERS,
  norm,
  pad,
  parseDate,
  parseSQL,
  resolveTariff,
  round2,
  rowsToMembers,
  rowsToPayments,
  sortName,
  strip,
  todayISO,
  type ClubBillingSettings,
  type FederationAddonId,
  type FederationAmendment,
  type FederationItem,
  type FederationModalityId,
  type FederationScopeId,
  type FederationStatus,
  type MemberCategory,
  type MemberDueRecord,
  type MemberFilterState,
  type MemberItem,
  type PaymentMethod,
  type SeasonTariff,
  type SepaRemittanceRecord
} from '../lib/membersCore';
import type { AdminCtx } from './adminGallery';

const MOD_LABELS: Record<FederationModalityId, string> = {
  t_recreativa: 'T. Recreativa',
  infantil: 'Infantil',
  juvenil: 'Juvenil',
  adulto: 'Adulto',
  beneficiario: 'Beneficiario',
  mayor65: 'Mayor 65 años',
  beneficiario65: 'Beneficiario +65'
};

const SCOPE_LABELS: Record<FederationScopeId, string> = {
  estado: 'Estado',
  pirineos: 'Estado + Pirineos',
  mundo: 'Mundo'
};

const ADDON_LABELS: Record<FederationAddonId, string> = {
  esqui_alpino: 'Esquí Alpino',
  snow: 'Snow',
  btt: 'BTT',
  expediciones: 'Expediciones'
};

const FED_STATUS_LABELS: Record<FederationStatus, { label: string; badge: string }> = {
  requested: { label: 'Solicitada', badge: 'warn' },
  paid: { label: 'Pagada', badge: 'ok' },
  processed_emf: { label: 'Tramitada EMF', badge: 'ok' },
  delivered: { label: 'Entregada', badge: 'ok' }
};

const eur = (n: number) =>
  (Math.round((+n || 0) * 100) / 100).toLocaleString('es-ES', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }) + ' €';

function saveBlob(filename: string, data: Blob | string) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function xlsxBlob(sheets: [string, unknown[][], { filter?: boolean }?][]): Blob {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa, opts] of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = (aoa[0] || []).map((h, i) => ({
      wch: Math.min(
        46,
        Math.max(String(h ?? '').length + 2, ...aoa.slice(1, 250).map((r) => String(r[i] ?? '').length + 1), 8)
      )
    }));
    if (opts?.filter && aoa.length > 1) {
      ws['!autofilter'] = {
        ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: aoa[0].length - 1 } })
      };
    }
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
  }
  return new Blob([XLSX.write(wb, { bookType: 'xlsx', type: 'array' })], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
}

function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return parseDate(d);
}

export function createMembersModule(ctx: AdminCtx) {
  let filter: MemberFilterState = blankMemberFilter();
  let sortState: { k: string; dir: 1 | -1 } = { k: 'member_number', dir: 1 };
  let page = 0;
  let pageSize = 25;
  const selectedIds = new Set<string>();

  // Estado SEPA cobros
  const cobroState: {
    year: number;
    collectionDate: string;
    concept: string;
    markPaid: boolean;
    excludedIds: Set<string>;
  } = {
    year: ctx.getSelectedSeason(),
    collectionDate: addDays(todayISO(), 7),
    concept: '',
    markPaid: true,
    excludedIds: new Set()
  };

  // Estado Federación filtro
  let fedSearch = '';
  let fedStatusFilter: 'all' | FederationStatus = 'all';

  // Estado Tarifario editor
  let tariffEditYear: number | null = null;

  // Estado Importador
  let impState: {
    file: string;
    kind: 'sql' | 'excel';
    sources: { name: string; headers: string[]; rows: unknown[][] }[];
    srcIdx: number;
    tipo: 'socios' | 'pagos';
    mapping: string[];
    modo: 'fusionar' | 'reemplazar';
  } | null = null;

  // Drawer Ficha de Socio
  const scrim = document.getElementById('memberDrawerScrim')!;
  const drawerEl = document.getElementById('memberDrawerContent')!;
  let drawerCtx: { id: string | null; orig: MemberItem | null; draft: MemberItem; dues: Map<number, MemberDueRecord>; dirty: boolean; autoNum: boolean } | null = null;

  // Generic dialog refs
  const genDialog = document.getElementById('admGenericDialog') as HTMLDialogElement;
  const genTitle = document.getElementById('genDialogTitle')!;
  const genBody = document.getElementById('genDialogBody')!;
  document.getElementById('closeGenDialogBtn')!.onclick = () => genDialog.close('cancel');

  // Federation dialog refs
  const fedDialog = document.getElementById('federationDialog') as HTMLDialogElement;
  const fedBody = document.getElementById('fedDialogBody')!;
  document.getElementById('closeFedDialogBtn')!.onclick = () => fedDialog.close('cancel');

  /* ---------- Helpers de datos ---------- */
  function maxMemberNum(members: MemberItem[]): number {
    return Math.max(0, ...members.map((m) => m.member_number || 0));
  }

  function nextMemberNum(store = ctx.getStore()): number {
    return Math.max(store.billingSettings.last_member_number || 0, maxMemberNum(store.members)) + 1;
  }

  function dueMapForYear(store = ctx.getStore(), year = ctx.getSelectedSeason()): Map<string, MemberDueRecord> {
    const map = new Map<string, MemberDueRecord>();
    for (const d of store.memberDues) {
      if (d.year === year) map.set(d.member_id, d);
    }
    return map;
  }

  function yearStats(year: number) {
    const store = ctx.getStore();
    const tariff = resolveTariff(store.seasonTariffs, year);
    const nowY = new Date().getFullYear();
    const duesMap = dueMapForYear(store, year);
    const dueMembers = store.members.filter(
      (m) => activeInYear(m, year) && (year < nowY || isActive(m) || (m.leave_date && +m.leave_date.slice(0, 4) >= year))
    );
    const paidMembers = dueMembers.filter((m) => duesMap.get(m.id)?.status === 'paid' || duesMap.get(m.id)?.status === 'exempt');
    const returnedMembers = dueMembers.filter((m) => duesMap.get(m.id)?.status === 'returned');
    const expected = dueMembers.reduce((acc, m) => acc + clubFeeFor(m, year, tariff), 0);
    const collected = paidMembers.reduce((acc, m) => {
      const rec = duesMap.get(m.id);
      return acc + (rec && rec.amount_eur != null ? rec.amount_eur : clubFeeFor(m, year, tariff));
    }, 0);
    return { dueMembers, paidMembers, returnedMembers, duesMap, tariff, expected, collected };
  }

  function mandateRefOf(m: MemberItem): string {
    return m.mandate_ref || 'BMT' + pad(m.member_number || 0, 6);
  }
  function mandateDateOf(m: MemberItem): string {
    return m.mandate_date || m.join_date || '2009-10-31';
  }

  /* ============================================================================
   * 1. FICHA LATERAL DE SOCIO (DRAWER)
   * ========================================================================== */
  function closeMemberDrawer(force = false) {
    if (!drawerCtx) return;
    if (!force && drawerCtx.dirty && !confirm('Hay cambios sin guardar en esta ficha. ¿Salir sin guardar?')) return;
    scrim.hidden = true;
    drawerEl.innerHTML = '';
    drawerCtx = null;
  }

  scrim.addEventListener('mousedown', (e) => {
    if (e.target === scrim) closeMemberDrawer();
  });

  function openMemberDrawer(memberId: string | null) {
    const store = ctx.getStore();
    const orig = memberId ? store.members.find((m) => m.id === memberId) || null : null;
    const draft: MemberItem = orig
      ? structuredClone(orig)
      : {
          ...blankMember(),
          member_number: nextMemberNum(store),
          join_date: todayISO()
        };
    const dues = new Map<number, MemberDueRecord>();
    if (orig) {
      for (const d of store.memberDues) {
        if (d.member_id === orig.id) dues.set(d.year, structuredClone(d));
      }
    }
    drawerCtx = { id: memberId, orig, draft, dues, dirty: false, autoNum: !orig };
    scrim.hidden = false;
    renderMemberDrawer();
  }

  function renderMemberDrawer() {
    if (!drawerCtx) return;
    const store = ctx.getStore();
    const Y = ctx.getSelectedSeason();
    const tariff = resolveTariff(store.seasonTariffs, Y);
    const m = drawerCtx.draft;
    const isNew = !drawerCtx.orig;
    const active = isActive(m);
    const autoCat = categoryFor({ ...m, category_manual: false }, Y, tariff);

    const paidYears = [...drawerCtx.dues.keys()];
    const joinY = m.join_date ? +m.join_date.slice(0, 4) : Y;
    const fromY = Math.min(joinY, ...paidYears, Y);
    const toY = Math.max(new Date().getFullYear() + 1, Y, ...paidYears);

    let yearsHtml = '';
    let pendingCount = 0;
    let pendingAmt = 0;
    for (let y = fromY; y <= toY; y++) {
      const rec = drawerCtx.dues.get(y);
      const tY = resolveTariff(store.seasonTariffs, y);
      const inYear = activeInYear(m, y);
      const isPaid = rec?.status === 'paid' || rec?.status === 'exempt';
      const isRet = rec?.status === 'returned';
      const isDue = !isPaid && !isRet && inYear && y <= new Date().getFullYear();
      const fee = rec?.amount_eur ?? clubFeeFor(m, y, tY);
      if (isDue || isRet) {
        pendingCount++;
        pendingAmt += fee;
      }
      const cls = isPaid ? 'paid' : isRet ? 'ret' : isDue ? 'due' : '';
      const lbl = isPaid
        ? rec?.paid_at
          ? fmtDate(rec.paid_at).slice(0, 5) + '/' + rec.paid_at.slice(2, 4)
          : 'Pagada'
        : isRet
          ? 'Devuelta'
          : isDue
            ? 'Pendiente'
            : inYear
              ? '—'
              : 'Fuera alta';
      yearsHtml += `<button type="button" class="yr-btn ${cls} ${!inYear && !rec ? 'out' : ''} ${y === Y ? 'cur' : ''}" data-yr="${y}" title="${y} · ${categoryFor(
        m,
        y,
        tY
      )} · ${eur(fee)}${rec?.return_reason ? ' · ' + rec.return_reason : ''}">
        <b>${y}</b><span>${ctx.escapeHtml(lbl)}</span>
      </button>`;
    }

    const memberFeds = isNew ? [] : store.memberFederations.filter((f) => f.member_id === m.id);

    drawerEl.innerHTML = `
      <div class="adm-drawer__head">
        <span class="adm-drawer__num">${m.member_number ?? '—'}</span>
        <div style="flex:1;min-width:160px">
          <h2 id="mdTitle" style="font-family:var(--display);text-transform:uppercase;font-size:1.38rem">${ctx.escapeHtml(
            fullName(m) || (isNew ? 'Nuevo socio' : '(Sin nombre)')
          )}</h2>
          <span style="font-size:.78rem;color:#d6d0c4">${
            isNew ? 'Sin guardar' : active ? `Activo desde ${fmtDate(m.join_date) || '—'}` : `Baja desde ${fmtDate(m.leave_date)}`
          }</span>
        </div>
        ${isNew ? '' : `<button type="button" class="btn-adm btn-adm--ghost btn-adm--sm" id="mdPdfBtn">Ficha PDF</button>`}
        <button type="button" class="btn-adm btn-adm--primary btn-adm--sm" id="mdSaveBtn">Guardar</button>
        <button type="button" class="btn-adm btn-adm--ghost btn-adm--sm" id="mdCloseBtn">&times;</button>
      </div>
      <div class="adm-drawer__body">
        <div id="mdErrors"></div>
        <div class="adm-card-box" style="margin:0">
          <h3>Datos personales</h3>
          <div class="f-grid6">
            <div class="f-group c2 half">
              <label for="mf-num">Nº de socio *</label>
              <input id="mf-num" type="number" min="1" data-mk="member_number" value="${m.member_number ?? ''}">
              <span class="f-hint" id="mh-num"></span>
            </div>
            <div class="f-group c4">
              <label for="mf-fn">Nombre *</label>
              <input id="mf-fn" type="text" data-mk="first_name" value="${ctx.escapeHtml(m.first_name)}">
            </div>
            <div class="f-group c3">
              <label for="mf-ln1">Apellido 1 *</label>
              <input id="mf-ln1" type="text" data-mk="last_name_1" value="${ctx.escapeHtml(m.last_name_1)}">
            </div>
            <div class="f-group c3">
              <label for="mf-ln2">Apellido 2</label>
              <input id="mf-ln2" type="text" data-mk="last_name_2" value="${ctx.escapeHtml(m.last_name_2)}">
            </div>
            <div class="f-group c2">
              <label for="mf-dni">DNI / NIE</label>
              <input id="mf-dni" type="text" data-mk="dni" value="${ctx.escapeHtml(m.dni)}">
              <span class="f-hint" id="mh-dni"></span>
            </div>
            <div class="f-group c2 half">
              <label for="mf-birth">Fecha nacimiento</label>
              <input id="mf-birth" type="date" data-mk="birth_date" value="${ctx.escapeHtml(m.birth_date)}">
              <span class="f-hint" id="mh-age"></span>
            </div>
            <div class="f-group c2 half">
              <label for="mf-gen">Género</label>
              <select id="mf-gen" data-mk="gender">
                <option value="">Sin indicar</option>
                ${MEMBER_GENDERS.map((g) => `<option value="${g}" ${m.gender === g ? 'selected' : ''}>${g}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>

        <div class="adm-card-box" style="margin:0">
          <h3>Contacto</h3>
          <div class="f-grid6">
            <div class="f-group c6"><label for="mf-addr">Dirección</label><input id="mf-addr" type="text" data-mk="address" value="${ctx.escapeHtml(m.address)}"></div>
            <div class="f-group c2 half"><label for="mf-cp">Código postal</label><input id="mf-cp" type="text" data-mk="postal_code" value="${ctx.escapeHtml(m.postal_code)}"></div>
            <div class="f-group c2 half"><label for="mf-city">Localidad</label><input id="mf-city" type="text" data-mk="city" value="${ctx.escapeHtml(m.city)}"></div>
            <div class="f-group c2"><label for="mf-prov">Provincia</label><input id="mf-prov" type="text" data-mk="province" value="${ctx.escapeHtml(m.province)}"></div>
            <div class="f-group c2 half"><label for="mf-tel">Teléfono</label><input id="mf-tel" type="tel" data-mk="phone" value="${ctx.escapeHtml(m.phone)}"></div>
            <div class="f-group c2 half"><label for="mf-mob">Móvil</label><input id="mf-mob" type="tel" data-mk="mobile" value="${ctx.escapeHtml(m.mobile)}"></div>
            <div class="f-group c2"><label for="mf-email">Correo electrónico</label><input id="mf-email" type="email" data-mk="email" value="${ctx.escapeHtml(m.email)}"></div>
          </div>
        </div>

        <div class="adm-card-box" style="margin:0">
          <h3>Club y Categoría</h3>
          <div class="f-grid6">
            <div class="f-group c2 half"><label for="mf-join">Fecha de alta</label><input id="mf-join" type="date" data-mk="join_date" value="${ctx.escapeHtml(m.join_date)}"></div>
            <div class="f-group c2 half"><label for="mf-leave">Fecha de baja</label><input id="mf-leave" type="date" data-mk="leave_date" value="${ctx.escapeHtml(m.leave_date)}"></div>
            <div class="f-group c2">
              <label for="mf-cat">Categoría (${Y})</label>
              <select id="mf-cat">
                <option value="">Automática (${autoCat})</option>
                ${MEMBER_CATS.map((c) => `<option value="${c}" ${m.category_manual && m.category === c ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
            <div class="f-group c6">
              <label class="adm-chk"><input id="mf-kirolak" type="checkbox" ${m.basauri_kirolak_pass ? 'checked' : ''}><span>Tiene Abono Basauri Kirolak</span></label>
            </div>
            <div class="f-group c6"><label for="mf-notes">Notas internas</label><textarea id="mf-notes" data-mk="notes" rows="2">${ctx.escapeHtml(m.notes)}</textarea></div>
          </div>
        </div>

        <div class="adm-card-box" style="margin:0">
          <h3>Domiciliación Bancaria (SEPA)</h3>
          <div class="f-grid6">
            <div class="f-group c6">
              <label class="adm-chk"><input id="mf-dd" type="checkbox" ${m.direct_debit ? 'checked' : ''}><span>Cobrar la cuota por domiciliación (remesa SEPA)</span></label>
            </div>
            <div class="f-group c3">
              <label for="mf-iban">IBAN</label>
              <input id="mf-iban" type="text" data-mk="iban" value="${ctx.escapeHtml(ibanFormat(m.iban))}" placeholder="ES00 0000 0000 0000 0000 0000">
              <span class="f-hint" id="mh-iban"></span>
            </div>
            <div class="f-group c3"><label for="mf-holder">Titular (si no es el socio)</label><input id="mf-holder" type="text" data-mk="account_holder" value="${ctx.escapeHtml(m.account_holder)}"></div>
            <div class="f-group c3"><label for="mf-mref">Referencia mandato SEPA</label><input id="mf-mref" type="text" data-mk="mandate_ref" value="${ctx.escapeHtml(m.mandate_ref)}" placeholder="${ctx.escapeHtml(mandateRefOf(m))}"></div>
            <div class="f-group c3"><label for="mf-mdate">Fecha firma mandato</label><input id="mf-mdate" type="date" data-mk="mandate_date" value="${ctx.escapeHtml(m.mandate_date)}"></div>
          </div>
        </div>

        <div class="adm-card-box" style="margin:0">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.5rem;margin-bottom:.75rem">
            <h3 style="margin:0">Histórico de Cuotas</h3>
            <span style="font-size:.82rem;font-weight:700;color:${pendingCount ? 'var(--full)' : 'var(--ok)'}">
              ${pendingCount ? `Pendientes: ${pendingCount} años · ${eur(pendingAmt)}` : 'Al corriente de pago'}
            </span>
          </div>
          <div class="yr-grid" id="mdYearsGrid">${yearsHtml}</div>
          <p class="f-hint" style="margin-top:.65rem">Clic normal alterna Pagada / Pendiente. Ctrl+Clic (o botón derecho) marca como Recibo Devuelto con motivo. Confirma arriba con <b>Guardar</b>.</p>
        </div>

        ${
          !isNew
            ? `<div class="adm-card-box" style="margin:0">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.6rem">
                  <h3 style="margin:0">Licencias Federativas (${memberFeds.length})</h3>
                  <button type="button" class="btn-adm btn-adm--edit btn-adm--sm" id="mdFedNewBtn">+ Tramitar licencia ${Y}</button>
                </div>
                ${
                  memberFeds.length
                    ? `<table class="adm-table"><thead><tr><th>Año</th><th>Nº Orden</th><th>Modalidad</th><th>Ámbito</th><th>Total</th><th>Estado</th></tr></thead><tbody>
                      ${memberFeds
                        .sort((a, b) => b.year - a.year)
                        .map(
                          (f) => `<tr>
                            <td><b>${f.year}</b></td>
                            <td>#${f.order_number}</td>
                            <td>${MOD_LABELS[f.modality]}${f.fedme ? ' + FEDME' : ''}</td>
                            <td>${SCOPE_LABELS[f.scope]}</td>
                            <td><b>${eur(f.total_eur)}</b></td>
                            <td><span class="adm-badge ${FED_STATUS_LABELS[f.status].badge}">${FED_STATUS_LABELS[f.status].label}</span></td>
                          </tr>`
                        )
                        .join('')}
                    </tbody></table>`
                    : '<p class="f-hint">Sin licencias federativas registradas.</p>'
                }
              </div>`
            : ''
        }

        ${
          !isNew
            ? `<div style="display:flex;gap:.65rem;flex-wrap:wrap">
                ${
                  active
                    ? `<button type="button" id="mdBajaBtn" class="btn-adm btn-adm--edit">Dar de baja hoy</button>`
                    : `<button type="button" id="mdAltaBtn" class="btn-adm btn-adm--edit">Reactivar socio</button>`
                }
                <button type="button" id="mdDelBtn" class="btn-adm btn-adm--del">Eliminar definitivamente</button>
              </div>`
            : ''
        }
      </div>`;

    const refreshHints = () => {
      const hn = document.getElementById('mh-num')!;
      if (!drawerCtx!.orig) {
        const nx = nextMemberNum();
        hn.textContent =
          m.member_number === nx
            ? `Siguiente libre automático (${nx - 1} + 1).`
            : `El siguiente número correlativo es ${nx}.`;
        hn.className = m.member_number === nx ? 'f-hint' : 'f-hint bad';
      } else hn.textContent = '';

      const hd = document.getElementById('mh-dni')!;
      hd.textContent = m.dni && !dniValid(m.dni) ? 'La letra del DNI/NIE no cuadra' : '';
      hd.className = 'f-hint bad';

      const age = ageAt(m.birth_date);
      document.getElementById('mh-age')!.textContent = age != null ? `${age} años` : '';

      const hi = document.getElementById('mh-iban')!;
      const ib = ibanCompact(m.iban);
      if (!ib) {
        hi.textContent = m.direct_debit ? 'Falta IBAN para domiciliar' : '';
        hi.className = 'f-hint bad';
      } else if (!ibanValid(ib)) {
        hi.textContent = 'IBAN no válido: revisa dígitos';
        hi.className = 'f-hint bad';
      } else {
        hi.textContent = 'IBAN correcto';
        hi.className = 'f-hint';
      }
    };

    drawerEl.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[data-mk]').forEach((el) => {
      el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
        const k = el.dataset.mk as keyof MemberItem;
        if (k === 'member_number') {
          m.member_number = parseInt(el.value, 10) || null;
          drawerCtx!.autoNum = false;
          drawerEl.querySelector('.adm-drawer__num')!.textContent = String(m.member_number ?? '—');
        } else {
          (m as any)[k] = el.value;
        }
        drawerCtx!.dirty = true;
        if (k === 'first_name' || k === 'last_name_1' || k === 'last_name_2') {
          document.getElementById('mdTitle')!.textContent = fullName(m) || 'Nuevo socio';
        }
        refreshHints();
      });
    });

    (document.getElementById('mf-cat') as HTMLSelectElement).onchange = (e) => {
      const val = (e.target as HTMLSelectElement).value as MemberCategory | '';
      m.category_manual = !!val;
      m.category = val;
      drawerCtx!.dirty = true;
      renderMemberDrawer();
    };
    (document.getElementById('mf-dd') as HTMLInputElement).onchange = (e) => {
      m.direct_debit = (e.target as HTMLInputElement).checked;
      drawerCtx!.dirty = true;
      refreshHints();
    };
    (document.getElementById('mf-kirolak') as HTMLInputElement).onchange = (e) => {
      m.basauri_kirolak_pass = (e.target as HTMLInputElement).checked;
      drawerCtx!.dirty = true;
    };

    document.getElementById('mdCloseBtn')!.onclick = () => closeMemberDrawer();
    document.getElementById('mdPdfBtn')?.addEventListener('click', () => exportSingleMemberPdf(m));
    document.getElementById('mdFedNewBtn')?.addEventListener('click', () => openFederationModal(null, m.id));

    document.getElementById('mdBajaBtn')?.addEventListener('click', () => {
      m.leave_date = todayISO();
      drawerCtx!.dirty = true;
      renderMemberDrawer();
      ctx.showToast('Fecha de baja puesta. Pulsa Guardar para confirmar.');
    });
    document.getElementById('mdAltaBtn')?.addEventListener('click', () => {
      m.leave_date = '';
      drawerCtx!.dirty = true;
      renderMemberDrawer();
      ctx.showToast('Socio reactivado. Pulsa Guardar para confirmar.');
    });
    document.getElementById('mdDelBtn')?.addEventListener('click', () => {
      const w = prompt(`Se borrará definitivamente a ${fullName(m)} (nº ${m.member_number}) y sus cuotas.\nEscribe ELIMINAR para confirmar:`);
      if (w?.trim().toUpperCase() !== 'ELIMINAR') return;
      const st = ctx.getStore();
      st.billingSettings.last_member_number = Math.max(st.billingSettings.last_member_number, m.member_number || 0);
      st.members = st.members.filter((x) => x.id !== m.id);
      st.memberDues = st.memberDues.filter((d) => d.member_id !== m.id);
      ctx.saveAndRefresh(st, `Socio nº ${m.member_number} eliminado`);
      closeMemberDrawer(true);
    });

    const yearsGrid = document.getElementById('mdYearsGrid')!;
    yearsGrid.querySelectorAll<HTMLButtonElement>('[data-yr]').forEach((btn) => {
      const y = Number(btn.dataset.yr);
      btn.onclick = (e) => {
        const cur = drawerCtx!.dues.get(y);
        const tY = resolveTariff(store.seasonTariffs, y);
        if (e.ctrlKey || e.metaKey) {
          const reason = prompt(`Motivo devolución bancaria ${y}:`, cur?.return_reason || 'Recibo devuelto por el banco');
          if (!reason) return;
          drawerCtx!.dues.set(y, {
            id: cur?.id || `due-${m.id}-${y}`,
            member_id: m.id,
            year: y,
            status: 'returned',
            amount_eur: clubFeeFor(m, y, tY),
            category_snapshot: categoryFor(m, y, tY),
            paid_at: todayISO(),
            payment_method: 'remesa',
            return_reason: reason
          });
        } else if (cur?.status === 'paid') {
          drawerCtx!.dues.delete(y);
        } else {
          drawerCtx!.dues.set(y, {
            id: cur?.id || `due-${m.id}-${y}`,
            member_id: m.id,
            year: y,
            status: 'paid',
            amount_eur: clubFeeFor(m, y, tY),
            category_snapshot: categoryFor(m, y, tY),
            paid_at: todayISO(),
            payment_method: 'manual'
          });
        }
        drawerCtx!.dirty = true;
        renderMemberDrawer();
      };
    });

    document.getElementById('mdSaveBtn')!.onclick = () => {
      const errs: string[] = [];
      const st = ctx.getStore();
      if (!drawerCtx!.id && drawerCtx!.autoNum) m.member_number = nextMemberNum(st);
      if (!m.member_number) errs.push('Pon un número de socio.');
      else if (st.members.some((x) => x.member_number === m.member_number && x.id !== drawerCtx!.id)) {
        errs.push(`El nº ${m.member_number} ya pertenece a otro socio.`);
      }
      if (!m.first_name.trim() && !m.last_name_1.trim()) errs.push('Pon al menos el nombre o primer apellido.');
      if (m.leave_date && m.join_date && m.leave_date < m.join_date) errs.push('La fecha de baja es anterior al alta.');
      if (m.email && !emailOk(m.email)) errs.push('El correo electrónico no parece válido.');
      if (m.direct_debit && !ibanValid(m.iban)) errs.push('Para domiciliar hace falta un IBAN válido.');

      const errEl = document.getElementById('mdErrors')!;
      if (errs.length) {
        errEl.innerHTML = `<div class="adm-notice bad">${errs.map((x) => ctx.escapeHtml(x)).join('<br>')}</div>`;
        return;
      }
      errEl.innerHTML = '';

      for (const k of ['first_name', 'last_name_1', 'last_name_2', 'address', 'city', 'province', 'account_holder'] as const) {
        m[k] = clean(m[k]).toUpperCase();
      }
      m.dni = ibanCompact(m.dni);
      m.iban = ibanCompact(m.iban);
      m.email = m.email.trim().toLowerCase();
      if (m.direct_debit && !m.mandate_ref) m.mandate_ref = mandateRefOf(m);
      if (m.direct_debit && !m.mandate_date) m.mandate_date = m.join_date || todayISO();
      if (!m.category_manual) m.category = '';
      if (!m.id) m.id = `mem-${m.member_number}`;

      const existingIdx = st.members.findIndex((x) => x.id === drawerCtx!.id);
      if (existingIdx >= 0) st.members[existingIdx] = structuredClone(m);
      else {
        st.members.push(structuredClone(m));
        st.billingSettings.last_member_number = Math.max(st.billingSettings.last_member_number, m.member_number || 0);
      }

      st.memberDues = st.memberDues.filter((d) => d.member_id !== m.id);
      for (const rec of drawerCtx!.dues.values()) {
        st.memberDues.push({ ...rec, member_id: m.id, id: `due-${m.id}-${rec.year}` });
      }

      drawerCtx!.id = m.id;
      drawerCtx!.orig = structuredClone(m);
      drawerCtx!.dirty = false;
      ctx.saveAndRefresh(st, existingIdx >= 0 ? `Ficha de socio nº ${m.member_number} guardada` : `Socio nº ${m.member_number} creado`);
      renderMemberDrawer();
    };

    refreshHints();
  }

  function exportSingleMemberPdf(m: MemberItem) {
    const store = ctx.getStore();
    const Y = ctx.getSelectedSeason();
    const tariff = resolveTariff(store.seasonTariffs, Y);
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    doc.setFillColor(23, 21, 19);
    doc.rect(0, 0, 210, 26, 'F');
    doc.setFillColor(247, 196, 12);
    doc.rect(0, 26, 210, 2, 'F');
    doc.setTextColor(255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text('BASKONIA MENDI TALDEA · FICHA DE SOCIO', 14, 15);
    doc.setTextColor(247, 196, 12);
    doc.setFontSize(16);
    doc.text(`Nº ${m.member_number ?? ''}`, 196, 15, { align: 'right' });

    doc.setTextColor(20, 24, 28);
    doc.setFontSize(15);
    doc.text(fullName(m), 14, 38);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(90);
    doc.text(
      isActive(m) ? `Socio activo desde ${fmtDate(m.join_date) || '—'}` : `Baja desde ${fmtDate(m.leave_date)} (alta ${fmtDate(m.join_date)})`,
      14,
      44
    );

    const age = ageAt(m.birth_date);
    const ibanShown = m.iban ? (store.billingSettings.mask_iban_on_exports ? maskIban(m.iban) : ibanFormat(m.iban)) : '';

    autoTable(doc, {
      startY: 50,
      head: [[{ content: 'Datos Personales y Contacto', colSpan: 4 }]],
      body: [
        ['DNI / NIE', m.dni, 'Nacimiento', m.birth_date ? `${fmtDate(m.birth_date)} (${age} años)` : ''],
        ['Categoría', categoryFor(m, Y, tariff), 'Basauri Kirolak', m.basauri_kirolak_pass ? 'SÍ' : 'NO'],
        ['Dirección', m.address, 'CP / Localidad', `${m.postal_code} ${m.city}`],
        ['Teléfono / Móvil', [m.phone, m.mobile].filter(Boolean).join(' · '), 'Email', m.email],
        ['Domiciliado', m.direct_debit ? 'SÍ' : 'NO', 'IBAN', ibanShown],
        ['Mandato SEPA', m.direct_debit ? `${mandateRefOf(m)} (${fmtDate(mandateDateOf(m))})` : '', 'Titular', m.account_holder]
      ],
      theme: 'grid',
      margin: { left: 14, right: 14 },
      headStyles: { fillColor: [35, 35, 35], textColor: [247, 196, 12] },
      styles: { fontSize: 8.8, cellPadding: 2 }
    });

    const dues = store.memberDues.filter((d) => d.member_id === m.id).sort((a, b) => a.year - b.year);
    if (dues.length) {
      autoTable(doc, {
        startY: (doc as any).lastAutoTable.finalY + 6,
        head: [['Año', 'Estado', 'Importe', 'Fecha pago', 'Método']],
        body: dues.map((d) => [String(d.year), d.status.toUpperCase(), eur(d.amount_eur), fmtDate(d.paid_at), d.payment_method]),
        margin: { left: 14, right: 14 },
        headStyles: { fillColor: [35, 35, 35], textColor: [247, 196, 12] },
        styles: { fontSize: 8.5 }
      });
    }

    doc.save(`BMT_Ficha_Socio_${m.member_number}.pdf`);
    ctx.showToast(`Ficha PDF de socio nº ${m.member_number} descargada`);
  }

  /* ============================================================================
   * 2. PANEL 4: SOCIOS (DASHBOARD + BUSCADOR + TABLA + ACCIONES LOTE)
   * ========================================================================== */
  function build12YearSvg(currentYear: number): string {
    const years: number[] = [];
    for (let y = currentYear - 11; y <= currentYear; y++) years.push(y);
    const data = years.map((y) => {
      const s = yearStats(y);
      return { y, due: s.dueMembers.length, paid: s.paidMembers.length };
    });
    const max = Math.max(10, ...data.map((d) => d.due));
    const step = max > 500 ? 200 : max > 100 ? 50 : max > 30 ? 10 : 5;
    const top = Math.ceil(max / step) * step;
    const W = 620, H = 200, L = 36, B = 22, T = 10, R = 8;
    const bw = (W - L - R) / years.length;
    const ys = (v: number) => T + (H - T - B) * (1 - v / top);
    let g = '';
    for (let v = 0; v <= top; v += step) {
      g += `<line x1="${L}" x2="${W - R}" y1="${ys(v)}" y2="${ys(v)}" stroke="#D8CFBF"/><text x="${L - 6}" y="${ys(v) + 4}" text-anchor="end" font-size="10" fill="#6E6555">${v}</text>`;
    }
    data.forEach((d, i) => {
      const x = L + i * bw + bw * 0.18;
      const w = bw * 0.64;
      g += `<rect x="${x}" y="${ys(d.due)}" width="${w}" height="${ys(0) - ys(d.due)}" fill="#EDE7DB" rx="2"><title>${d.y}: ${d.paid}/${d.due}</title></rect>`;
      g += `<rect x="${x}" y="${ys(d.paid)}" width="${w}" height="${ys(0) - ys(d.paid)}" fill="${d.y === currentYear ? '#F7C40C' : '#2c7a47'}" rx="2"><title>${d.y}: ${d.paid}/${d.due}</title></rect>`;
      g += `<text x="${x + w / 2}" y="${H - 5}" text-anchor="middle" font-size="10" font-weight="${d.y === currentYear ? '800' : '500'}" fill="#14181C">${String(d.y).slice(2)}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Histórico de cuotas pagadas últimos 12 años">${g}</svg>`;
  }

  function getFilteredMembers() {
    const store = ctx.getStore();
    const Y = ctx.getSelectedSeason();
    const tariff = resolveTariff(store.seasonTariffs, Y);
    const duesMap = dueMapForYear(store, Y);
    const list = store.members.filter((m) => matchesMemberFilter(m, filter, Y, tariff, duesMap));
    const dir = sortState.dir;
    const k = sortState.k;
    list.sort((a, b) => {
      let va: string | number = a.member_number ?? 999999;
      let vb: string | number = b.member_number ?? 999999;
      if (k === 'name') {
        va = norm(sortName(a));
        vb = norm(sortName(b));
      } else if (k === 'dni') {
        va = a.dni;
        vb = b.dni;
      } else if (k === 'city') {
        va = norm(a.city);
        vb = norm(b.city);
      } else if (k === 'age') {
        va = a.birth_date ? -Date.parse(a.birth_date) : 1e15;
        vb = b.birth_date ? -Date.parse(b.birth_date) : 1e15;
      } else if (k === 'category') {
        va = categoryFor(a, Y, tariff);
        vb = categoryFor(b, Y, tariff);
      } else if (k === 'due') {
        va = duesMap.get(a.id)?.status === 'paid' ? 1 : 0;
        vb = duesMap.get(b.id)?.status === 'paid' ? 1 : 0;
      }
      return (va < vb ? -1 : va > vb ? 1 : 0) * dir || (a.member_number ?? 0) - (b.member_number ?? 0);
    });
    return { list, duesMap, tariff, Y, store };
  }

  function renderMembersPanel() {
    const root = document.getElementById('admMembersRoot');
    if (!root) return;
    const Y = ctx.getSelectedSeason();
    const store = ctx.getStore();
    const st = yearStats(Y);
    const activeCount = store.members.filter((m) => isActive(m)).length;
    const pct = st.dueMembers.length ? Math.round((st.paidMembers.length / st.dueMembers.length) * 100) : 0;
    const pend = st.dueMembers.filter((m) => st.duesMap.get(m.id)?.status !== 'paid' && st.duesMap.get(m.id)?.status !== 'exempt');
    const pendDom = pend.filter((m) => m.direct_debit).length;

    const catsSummary = MEMBER_CATS.map((c) => {
      const catDue = st.dueMembers.filter((m) => categoryFor(m, Y, st.tariff) === c);
      const catPaid = catDue.filter((m) => st.duesMap.get(m.id)?.status === 'paid');
      return { c, total: catDue.length, paid: catPaid.length, fee: st.tariff.club_rates[c] ?? 0 };
    });

    root.innerHTML = `
      <div class="adm-toolbar">
        <div>
          <h2 style="font-family:var(--display);text-transform:uppercase;font-size:1.7rem">Censo de Socios · Temporada ${Y}</h2>
          <p style="font-size:.86rem;color:var(--muted)">Consulta rápida, altas, bajas e histórico anual de cuotas (${store.members.length} registros totales · Próximo nº libre: <b>${nextMemberNum(store)}</b>)</p>
        </div>
        <div style="display:flex;gap:.55rem;flex-wrap:wrap">
          <button type="button" id="mNewBtn" class="btn-adm btn-adm--primary">+ Nuevo socio</button>
          <button type="button" id="mExportXlsBtn" class="btn-adm btn-adm--edit">📥 Exportar Excel</button>
          <button type="button" id="mExportPdfBtn" class="btn-adm btn-adm--dark">📄 Listado PDF</button>
        </div>
      </div>

      <div class="adm-kpis" style="margin-bottom:1.1rem">
        <div class="adm-kpi"><div class="adm-kpi__val">${activeCount}</div><div class="adm-kpi__lbl">Socios activos</div><div class="adm-kpi__sub">${store.members.length - activeCount} de baja histórica</div></div>
        <div class="adm-kpi"><div class="adm-kpi__val">${st.paidMembers.length} / ${st.dueMembers.length}</div><div class="adm-kpi__lbl">Cuota ${Y} pagada (${pct}%)</div><div class="adm-meter"><span style="width:${pct}%"></span></div></div>
        <div class="adm-kpi"><div class="adm-kpi__val">${eur(st.collected)}</div><div class="adm-kpi__lbl">Recaudado ${Y}</div><div class="adm-kpi__sub">Previsto: ${eur(st.expected)}</div></div>
        <div class="adm-kpi"><div class="adm-kpi__val" style="color:var(--full)">${pend.length}</div><div class="adm-kpi__lbl">Pendientes ${Y}</div><div class="adm-kpi__sub">${pendDom} domiciliados · ${pend.length - pendDom} sin domiciliar · ${st.returnedMembers.length} devueltos</div></div>
      </div>

      <div class="adm-two" style="margin-bottom:1.1rem">
        <div class="adm-card-box" style="margin:0">
          <h3>Histórico de Cuotas Pagadas (12 temporadas)</h3>
          ${build12YearSvg(Y)}
        </div>
        <div class="adm-card-box" style="margin:0">
          <h3>Desglose por Categoría (${Y})</h3>
          <table class="adm-table">
            <thead><tr><th>Categoría</th><th class="r">Socios</th><th class="r">Pagadas</th><th class="r">Tarifa</th></tr></thead>
            <tbody>
              ${catsSummary
                .map(
                  (r) =>
                    `<tr><td><b>${r.c}</b></td><td class="r">${r.total}</td><td class="r">${r.paid}</td><td class="r">${eur(
                      r.fee
                    )}</td></tr>`
                )
                .join('')}
            </tbody>
          </table>
          <p class="f-hint" style="margin-top:.65rem">Tarifa alta nueva (${Y}): <b>${eur(st.tariff.club_rates.SocioNuevo)}</b> (aplica a Adulto, Juvenil e Infantil nuevos).</p>
        </div>
      </div>

      <div class="adm-card-box">
        <div class="m-filters">
          <div class="f-group"><label for="mfQ">Buscar</label><input id="mfQ" type="search" placeholder="Nombre, apellidos, DNI, email, localidad..." value="${ctx.escapeHtml(
            filter.q
          )}"></div>
          <div class="f-group"><label for="mfNum">Nº o rango</label><input id="mfNum" type="text" placeholder="3172 o 3170-3180" value="${ctx.escapeHtml(
            filter.num
          )}"></div>
          <div class="f-group"><label for="mfEstado">Estado</label><select id="mfEstado"><option value="activos" ${
            filter.estado === 'activos' ? 'selected' : ''
          }>Activos</option><option value="bajas" ${filter.estado === 'bajas' ? 'selected' : ''}>De baja</option><option value="" ${
      filter.estado === '' ? 'selected' : ''
    }>Todos</option></select></div>
          <div class="f-group"><label for="mfCat">Categoría</label><select id="mfCat"><option value="">Todas</option>${MEMBER_CATS.map(
            (c) => `<option value="${c}" ${filter.categoria === c ? 'selected' : ''}>${c}</option>`
          ).join('')}</select></div>
          <div class="f-group"><label for="mfCuota">Cuota ${Y}</label><select id="mfCuota"><option value="">Todas</option><option value="pagada" ${
            filter.cuota === 'pagada' ? 'selected' : ''
          }>Pagada</option><option value="pendiente" ${filter.cuota === 'pendiente' ? 'selected' : ''}>Pendiente</option><option value="devuelta" ${
      filter.cuota === 'devuelta' ? 'selected' : ''
    }>Devuelta</option></select></div>
          <div class="f-group"><label for="mfDom">Domiciliado</label><select id="mfDom"><option value="">Todos</option><option value="si" ${
            filter.domiciliado === 'si' ? 'selected' : ''
          }>Sí</option><option value="no" ${filter.domiciliado === 'no' ? 'selected' : ''}>No</option></select></div>
          <div class="f-group"><label for="mfGen">Género</label><select id="mfGen"><option value="">Todos</option>${MEMBER_GENDERS.map(
            (g) => `<option value="${g}" ${filter.genero === g ? 'selected' : ''}>${g}</option>`
          ).join('')}</select></div>
        </div>
        <div class="m-more">
          <button type="button" id="mf50" class="adm-filter-btn ${filter.edadMin === '50' && !filter.edadMax ? 'on' : ''}">+50 años</button>
          <div class="f-group" style="width:95px;margin:0"><label for="mfEdadMin">Edad mín.</label><input id="mfEdadMin" type="number" min="0" value="${ctx.escapeHtml(
            filter.edadMin
          )}"></div>
          <div class="f-group" style="width:95px;margin:0"><label for="mfEdadMax">Edad máx.</label><input id="mfEdadMax" type="number" min="0" value="${ctx.escapeHtml(
            filter.edadMax
          )}"></div>
          <div class="f-group" style="width:105px;margin:0"><label for="mfAltaDesde">Alta desde</label><input id="mfAltaDesde" type="number" min="1900" placeholder="Año" value="${ctx.escapeHtml(
            filter.altaDesde
          )}"></div>
          <div class="f-group" style="width:105px;margin:0"><label for="mfAltaHasta">Alta hasta</label><input id="mfAltaHasta" type="number" min="1900" placeholder="Año" value="${ctx.escapeHtml(
            filter.altaHasta
          )}"></div>
          <div class="f-group" style="width:130px;margin:0"><label for="mfEmail">Correo</label><select id="mfEmail"><option value="">Todos</option><option value="con" ${
            filter.email === 'con' ? 'selected' : ''
          }>Con correo</option><option value="sin" ${filter.email === 'sin' ? 'selected' : ''}>Sin correo</option></select></div>
          <button type="button" id="mfClear" class="btn-adm btn-adm--edit btn-adm--sm">Limpiar filtros</button>
        </div>
        <div id="mBulkBar"></div>
        <div id="mTableContainer" style="margin-top:.85rem"></div>
      </div>`;

    document.getElementById('mNewBtn')!.onclick = () => openMemberDrawer(null);
    document.getElementById('mExportXlsBtn')!.onclick = () => exportMembersXlsx(getFilteredMembers().list);
    document.getElementById('mExportPdfBtn')!.onclick = () => exportMembersPdf(getFilteredMembers().list);

    let qTimer: any;
    (document.getElementById('mfQ') as HTMLInputElement).oninput = (e) => {
      clearTimeout(qTimer);
      qTimer = setTimeout(() => {
        filter.q = (e.target as HTMLInputElement).value;
        page = 0;
        renderMembersTable();
      }, 140);
    };

    const bindVal = (id: string, key: keyof MemberFilterState) => {
      const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement;
      el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
        (filter as any)[key] = el.value;
        page = 0;
        renderMembersTable();
      });
    };
    bindVal('mfNum', 'num');
    bindVal('mfEstado', 'estado');
    bindVal('mfCat', 'categoria');
    bindVal('mfCuota', 'cuota');
    bindVal('mfDom', 'domiciliado');
    bindVal('mfGen', 'genero');
    bindVal('mfEdadMin', 'edadMin');
    bindVal('mfEdadMax', 'edadMax');
    bindVal('mfAltaDesde', 'altaDesde');
    bindVal('mfAltaHasta', 'altaHasta');
    bindVal('mfEmail', 'email');

    document.getElementById('mf50')!.onclick = () => {
      const on = filter.edadMin === '50' && !filter.edadMax;
      filter.edadMin = on ? '' : '50';
      filter.edadMax = '';
      page = 0;
      renderMembersPanel();
    };
    document.getElementById('mfClear')!.onclick = () => {
      filter = blankMemberFilter();
      page = 0;
      renderMembersPanel();
    };

    renderMembersTable();
  }

  function renderMembersTable() {
    const container = document.getElementById('mTableContainer');
    const bulkBox = document.getElementById('mBulkBar');
    if (!container || !bulkBox) return;

    const { list, duesMap, tariff, Y, store } = getFilteredMembers();
    for (const id of [...selectedIds]) {
      if (!store.members.some((m) => m.id === id)) selectedIds.delete(id);
    }

    if (selectedIds.size) {
      bulkBox.innerHTML = `<div class="m-bulk">
        <b>${selectedIds.size} seleccionados</b>
        <button type="button" class="btn-adm btn-adm--primary btn-adm--sm" data-mbulk="pay">Marcar cuota ${Y} pagada</button>
        <button type="button" class="btn-adm btn-adm--edit btn-adm--sm" data-mbulk="unpay">Quitar pago ${Y}</button>
        <button type="button" class="btn-adm btn-adm--edit btn-adm--sm" data-mbulk="xls">Excel selección</button>
        <button type="button" class="btn-adm btn-adm--del btn-adm--sm" data-mbulk="baja">Dar de baja</button>
        <button type="button" class="btn-adm btn-adm--edit btn-adm--sm" data-mbulk="clear">Deseleccionar</button>
      </div>`;
      bulkBox.querySelectorAll<HTMLButtonElement>('[data-mbulk]').forEach((b) => {
        b.onclick = () => runBulkMemberAction(b.dataset.mbulk!);
      });
    } else {
      bulkBox.innerHTML = '';
    }

    const size = pageSize === 0 ? list.length || 1 : pageSize;
    const totalPages = Math.max(1, Math.ceil(list.length / size));
    page = Math.min(page, totalPages - 1);
    const slice = list.slice(page * size, page * size + size);

    const arrow = (k: string) => (sortState.k === k ? (sortState.dir > 0 ? ' ▲' : ' ▼') : '');
    const allChecked = list.length > 0 && list.every((m) => selectedIds.has(m.id));

    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.5rem;flex-wrap:wrap;gap:.5rem">
        <span style="font-size:.86rem;font-weight:800">${list.length} socios en la lista</span>
        <div style="display:flex;gap:.4rem;align-items:center">
          <select id="mPageSize" class="adm-select" style="min-height:32px;padding:.25rem .5rem">
            ${[25, 50, 100, 0].map((n) => `<option value="${n}" ${pageSize === n ? 'selected' : ''}>${n ? `${n}/pág` : 'Todos'}</option>`).join('')}
          </select>
          <button type="button" class="btn-adm btn-adm--edit btn-adm--sm" id="mPrevP" ${page === 0 ? 'disabled' : ''}>‹</button>
          <span style="font-size:.82rem;font-weight:700">${page + 1} / ${totalPages}</span>
          <button type="button" class="btn-adm btn-adm--edit btn-adm--sm" id="mNextP" ${page >= totalPages - 1 ? 'disabled' : ''}>›</button>
        </div>
      </div>
      <div class="adm-table-wrap">
        <table class="adm-table">
          <thead>
            <tr>
              <th style="width:32px"><input type="checkbox" id="mSelAll" ${allChecked ? 'checked' : ''} aria-label="Seleccionar todos"></th>
              <th><button type="button" style="all:unset;cursor:pointer" data-msort="member_number">Nº${arrow('member_number')}</button></th>
              <th><button type="button" style="all:unset;cursor:pointer" data-msort="name">Socio${arrow('name')}</button></th>
              <th><button type="button" style="all:unset;cursor:pointer" data-msort="dni">DNI${arrow('dni')}</button></th>
              <th>Teléfono</th>
              <th><button type="button" style="all:unset;cursor:pointer" data-msort="city">Localidad${arrow('city')}</button></th>
              <th><button type="button" style="all:unset;cursor:pointer" data-msort="age">Edad${arrow('age')}</button></th>
              <th><button type="button" style="all:unset;cursor:pointer" data-msort="category">Cat.${arrow('category')}</button></th>
              <th><button type="button" style="all:unset;cursor:pointer" data-msort="due">Cuota ${Y}${arrow('due')}</button></th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            ${
              slice.length
                ? slice
                    .map((m) => {
                      const act = isActive(m);
                      const due = duesMap.get(m.id);
                      const inYear = activeInYear(m, Y);
                      const age = ageAt(m.birth_date);
                      let pill = `<span class="adm-badge">No aplica</span>`;
                      if (due?.status === 'paid' || due?.status === 'exempt') {
                        pill = `<button type="button" class="adm-badge ok js-quick-pay" data-id="${ctx.escapeHtml(m.id)}" title="${
                          due.paid_at ? 'Pagada ' + fmtDate(due.paid_at) : 'Pagada'
                        } · clic para quitar">Pagada</button>`;
                      } else if (due?.status === 'returned') {
                        pill = `<button type="button" class="adm-badge warn js-quick-pay" data-id="${ctx.escapeHtml(m.id)}" title="${ctx.escapeHtml(
                          due.return_reason || 'Recibo devuelto'
                        )} · clic para cobrar">Devuelta</button>`;
                      } else if (inYear) {
                        pill = `<button type="button" class="adm-badge no js-quick-pay" data-id="${ctx.escapeHtml(
                          m.id
                        )}" title="Clic para marcar como pagada">Pendiente</button>`;
                      }
                      return `<tr class="row-click ${act ? '' : 'is-baja'}" data-mid="${ctx.escapeHtml(m.id)}">
                        <td><input type="checkbox" class="js-msel" data-id="${ctx.escapeHtml(m.id)}" ${
                        selectedIds.has(m.id) ? 'checked' : ''
                      } aria-label="Seleccionar socio"></td>
                        <td class="num">${m.member_number ?? '—'}</td>
                        <td><b>${ctx.escapeHtml(sortName(m))}</b>${
                        m.email ? `<br><small style="color:var(--muted)">${ctx.escapeHtml(m.email)}</small>` : ''
                      }</td>
                        <td>${ctx.escapeHtml(m.dni)}</td>
                        <td>${ctx.escapeHtml([m.phone, m.mobile].filter(Boolean).join(' · '))}</td>
                        <td>${ctx.escapeHtml(m.city)}</td>
                        <td>${age ?? '—'}</td>
                        <td>${categoryFor(m, Y, tariff)}</td>
                        <td>${pill}</td>
                        <td>${
                          act
                            ? `<small>Alta ${fmtDate(m.join_date) || '—'}</small>`
                            : `<span class="adm-badge">Baja ${fmtDate(m.leave_date)}</span>`
                        }</td>
                      </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="10" style="text-align:center;padding:2rem;color:var(--muted)">Ningún socio coincide con los filtros.</td></tr>'
            }
          </tbody>
        </table>
      </div>`;

    document.getElementById('mPageSize')!.onchange = (e) => {
      pageSize = Number((e.target as HTMLSelectElement).value);
      page = 0;
      renderMembersTable();
    };
    document.getElementById('mPrevP')!.onclick = () => {
      page--;
      renderMembersTable();
    };
    document.getElementById('mNextP')!.onclick = () => {
      page++;
      renderMembersTable();
    };

    document.getElementById('mSelAll')!.onchange = (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      if (checked) list.forEach((m) => selectedIds.add(m.id));
      else selectedIds.clear();
      renderMembersTable();
    };

    container.querySelectorAll<HTMLButtonElement>('[data-msort]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.msort!;
        sortState = { k, dir: sortState.k === k ? ((sortState.dir * -1) as 1 | -1) : 1 };
        renderMembersTable();
      };
    });

    container.querySelectorAll<HTMLInputElement>('.js-msel').forEach((chk) => {
      chk.onclick = (e) => e.stopPropagation();
      chk.onchange = () => {
        chk.checked ? selectedIds.add(chk.dataset.id!) : selectedIds.delete(chk.dataset.id!);
        renderMembersTable();
      };
    });

    container.querySelectorAll<HTMLButtonElement>('.js-quick-pay').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const id = btn.dataset.id!;
        const curStore = ctx.getStore();
        const m = curStore.members.find((x) => x.id === id);
        if (!m) return;
        const prevIdx = curStore.memberDues.findIndex((d) => d.member_id === id && d.year === Y);
        const prevSnapshot = prevIdx >= 0 ? structuredClone(curStore.memberDues[prevIdx]) : null;
        if (prevSnapshot?.status === 'paid') {
          curStore.memberDues.splice(prevIdx, 1);
          ctx.saveAndRefresh(curStore);
          ctx.showToast(`${fullName(m)}: pago ${Y} quitado`, {
            actionLabel: 'Deshacer',
            onAction: () => {
              const s2 = ctx.getStore();
              if (prevSnapshot) s2.memberDues.push(prevSnapshot);
              ctx.saveAndRefresh(s2, 'Acción deshecha');
            }
          });
        } else {
          const newDue: MemberDueRecord = {
            id: `due-${m.id}-${Y}`,
            member_id: m.id,
            year: Y,
            status: 'paid',
            amount_eur: clubFeeFor(m, Y, tariff),
            category_snapshot: categoryFor(m, Y, tariff),
            paid_at: todayISO(),
            payment_method: 'manual'
          };
          if (prevIdx >= 0) curStore.memberDues[prevIdx] = newDue;
          else curStore.memberDues.push(newDue);
          ctx.saveAndRefresh(curStore);
          ctx.showToast(`${fullName(m)}: cuota ${Y} marcada pagada`, {
            actionLabel: 'Deshacer',
            onAction: () => {
              const s2 = ctx.getStore();
              s2.memberDues = s2.memberDues.filter((d) => !(d.member_id === id && d.year === Y));
              if (prevSnapshot) s2.memberDues.push(prevSnapshot);
              ctx.saveAndRefresh(s2, 'Acción deshecha');
            }
          });
        }
      };
    });

    container.querySelectorAll<HTMLTableRowElement>('tr[data-mid]').forEach((row) => {
      row.onclick = () => openMemberDrawer(row.dataset.mid!);
    });
  }

  function runBulkMemberAction(action: string) {
    const st = ctx.getStore();
    const Y = ctx.getSelectedSeason();
    const tariff = resolveTariff(st.seasonTariffs, Y);
    const selMembers = st.members.filter((m) => selectedIds.has(m.id));
    if (action === 'clear') {
      selectedIds.clear();
      renderMembersTable();
      return;
    }
    if (action === 'xls') {
      exportMembersXlsx(selMembers);
      return;
    }
    if (action === 'pay') {
      let cnt = 0;
      for (const m of selMembers) {
        const idx = st.memberDues.findIndex((d) => d.member_id === m.id && d.year === Y);
        if (idx >= 0 && st.memberDues[idx].status === 'paid') continue;
        const rec: MemberDueRecord = {
          id: `due-${m.id}-${Y}`,
          member_id: m.id,
          year: Y,
          status: 'paid',
          amount_eur: clubFeeFor(m, Y, tariff),
          category_snapshot: categoryFor(m, Y, tariff),
          paid_at: todayISO(),
          payment_method: 'manual'
        };
        if (idx >= 0) st.memberDues[idx] = rec;
        else st.memberDues.push(rec);
        cnt++;
      }
      selectedIds.clear();
      ctx.saveAndRefresh(st, `${cnt} cuotas de ${Y} marcadas como pagadas`);
    } else if (action === 'unpay') {
      if (!confirm(`¿Quitar la marca de pago ${Y} a ${selMembers.length} socios?`)) return;
      st.memberDues = st.memberDues.filter((d) => !(selectedIds.has(d.member_id) && d.year === Y));
      selectedIds.clear();
      ctx.saveAndRefresh(st, `Pagos de ${Y} retirados`);
    } else if (action === 'baja') {
      if (!confirm(`¿Dar de baja con fecha de hoy a ${selMembers.length} socios?`)) return;
      const today = todayISO();
      for (const m of selMembers) {
        if (isActive(m)) m.leave_date = today;
      }
      selectedIds.clear();
      ctx.saveAndRefresh(st, `${selMembers.length} socios dados de baja`);
    }
  }

  function exportMembersXlsx(list: MemberItem[], includeHistory = true) {
    const store = ctx.getStore();
    const Y = ctx.getSelectedSeason();
    const tariff = resolveTariff(store.seasonTariffs, Y);
    const duesMap = dueMapForYear(store, Y);
    const histYears = includeHistory
      ? [...new Set(store.memberDues.map((d) => d.year))].sort((a, b) => a - b)
      : [];

    const headers = [
      ...MEMBER_FIELDS.map((f) => f.l),
      `Categoría ${Y}`,
      `Cuota ${Y}`,
      ...histYears.map((y) => `Cuota ${y}`)
    ];
    const rows = list.map((m) => {
      const due = duesMap.get(m.id);
      const baseCells = MEMBER_FIELDS.map((f) => {
        const v = m[f.k];
        if (f.k === 'direct_debit' || f.k === 'basauri_kirolak_pass') return v ? 'Sí' : 'No';
        if (f.k === 'iban') return store.billingSettings.mask_iban_on_exports ? maskIban(String(v)) : ibanFormat(String(v));
        if (f.date) return fmtDate(String(v || ''));
        return v ?? '';
      });
      const dueStr =
        due?.status === 'paid'
          ? `Pagada (${fmtDate(due.paid_at)})`
          : due?.status === 'returned'
            ? 'Devuelta'
            : activeInYear(m, Y)
              ? 'Pendiente'
              : '—';
      const histCells = histYears.map((y) => {
        const hd = store.memberDues.find((d) => d.member_id === m.id && d.year === y);
        return hd ? (hd.status === 'paid' ? fmtDate(hd.paid_at) || 'Sí' : hd.status) : '';
      });
      return [...baseCells, categoryFor(m, Y, tariff), dueStr, ...histCells];
    });
    saveBlob(`BMT_Socios_${Y}_${todayISO()}.xlsx`, xlsxBlob([['Socios', [headers, ...rows], { filter: true }]]));
    ctx.showToast(`Excel con ${list.length} socios descargado`);
  }

  function exportMembersPdf(list: MemberItem[]) {
    const store = ctx.getStore();
    const Y = ctx.getSelectedSeason();
    const tariff = resolveTariff(store.seasonTariffs, Y);
    const duesMap = dueMapForYear(store, Y);
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(`Baskonia Mendi Taldea · Listado de Socios (${Y})`, 14, 15);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(`Generado: ${fmtDate(todayISO())} · ${list.length} socios`, 14, 21);

    autoTable(doc, {
      startY: 25,
      head: [['Nº', 'Apellidos y Nombre', 'DNI', 'Teléfono', 'Localidad', 'Cat.', `Cuota ${Y}`, 'Estado']],
      body: list.map((m) => {
        const d = duesMap.get(m.id);
        return [
          String(m.member_number ?? ''),
          sortName(m),
          m.dni,
          [m.mobile, m.phone].filter(Boolean).join(' / '),
          m.city,
          categoryFor(m, Y, tariff),
          d?.status === 'paid' ? 'Pagada' : d?.status === 'returned' ? 'Devuelta' : activeInYear(m, Y) ? 'Pendiente' : '—',
          isActive(m) ? 'Activo' : `Baja ${fmtDate(m.leave_date)}`
        ];
      }),
      headStyles: { fillColor: [35, 35, 35], textColor: [247, 196, 12] },
      styles: { fontSize: 8, cellPadding: 1.6 }
    });
    doc.save(`BMT_Listado_Socios_${Y}.pdf`);
    ctx.showToast(`PDF con ${list.length} socios descargado`);
  }

  /* ============================================================================
   * 3. PANEL 5: CUOTAS Y REMESAS SEPA (pain.008.001.02)
   * ========================================================================== */
  function renderDuesAndSepaPanel() {
    const root = document.getElementById('admDuesRoot');
    if (!root) return;
    const store = ctx.getStore();
    const Y = ctx.getSelectedSeason();
    if (cobroState.year !== Y || !cobroState.concept) {
      cobroState.year = Y;
      cobroState.concept = `Cuota socio ${Y} Baskonia Mendi Taldea`;
      cobroState.excludedIds.clear();
    }
    const st = yearStats(Y);
    const pend = st.dueMembers.filter((m) => {
      const status = st.duesMap.get(m.id)?.status;
      return isActive(m) && status !== 'paid' && status !== 'exempt';
    });
    const domOk = pend
      .filter((m) => m.direct_debit && ibanValid(m.iban))
      .sort((a, b) => (a.member_number ?? 0) - (b.member_number ?? 0));
    const domBad = pend.filter((m) => m.direct_debit && !ibanValid(m.iban));
    const noDom = pend.filter((m) => !m.direct_debit).sort((a, b) => sortName(a).localeCompare(sortName(b)));

    const included = domOk.filter((m) => !cobroState.excludedIds.has(m.id));
    const totalBatch = included.reduce((acc, m) => acc + clubFeeFor(m, Y, st.tariff), 0);
    const club = store.billingSettings;
    const clubOk = !!club.club_name && ibanValid(club.iban) && /^[A-Z]{2}\d{2}[A-Z0-9]{3}[A-Z0-9]{5,}$/.test(club.creditor_id || '');

    root.innerHTML = `
      <div class="adm-toolbar">
        <div>
          <h2 style="font-family:var(--display);text-transform:uppercase;font-size:1.7rem">Cuotas y Remesas SEPA · ${Y}</h2>
          <p style="font-size:.86rem;color:var(--muted)">Genera el fichero bancario ISO 20022 (<code>pain.008.001.02</code>), detecta IBANs erróneos y cobra cuotas en sede.</p>
        </div>
      </div>

      <div class="adm-kpis" style="margin-bottom:1.1rem">
        <div class="adm-kpi"><div class="adm-kpi__val" style="color:var(--ok)">${st.paidMembers.length}</div><div class="adm-kpi__lbl">Pagadas ${Y}</div><div class="adm-kpi__sub">${eur(st.collected)} recaudados</div></div>
        <div class="adm-kpi"><div class="adm-kpi__val">${domOk.length}</div><div class="adm-kpi__lbl">Domiciliados listos SEPA</div><div class="adm-kpi__sub">Con IBAN válido</div></div>
        <div class="adm-kpi"><div class="adm-kpi__val" style="color:${domBad.length ? 'var(--warn)' : 'inherit'}">${domBad.length}</div><div class="adm-kpi__lbl">IBAN erróneo o vacío</div><div class="adm-kpi__sub">Requieren revisión</div></div>
        <div class="adm-kpi"><div class="adm-kpi__val" style="color:var(--full)">${noDom.length}</div><div class="adm-kpi__lbl">Sin domiciliar pendientes</div><div class="adm-kpi__sub">Cobro en sede o transferencia</div></div>
      </div>

      <div class="adm-card-box">
        <h3>1 · Nueva Remesa SEPA Core (pain.008.001.02)</h3>
        ${
          clubOk
            ? ''
            : `<div class="adm-notice warn">Completa los datos bancarios del club (IBAN y Acreedor SEPA) en la pestaña <b>8 · Tarifas, Importar y Config</b> para habilitar la descarga.</div>`
        }
        <div class="f-grid6">
          <div class="f-group c2"><label for="sepaDate">Fecha de cobro (mín. +2 días)</label><input id="sepaDate" type="date" value="${cobroState.collectionDate}" min="${addDays(todayISO(), 2)}"></div>
          <div class="f-group c4"><label for="sepaConc">Concepto bancario (máx. 140 car.)</label><input id="sepaConc" type="text" maxlength="140" value="${ctx.escapeHtml(cobroState.concept)}"></div>
          <div class="f-group c6"><label class="adm-chk"><input id="sepaMark" type="checkbox" ${cobroState.markPaid ? 'checked' : ''}><span>Marcar estas cuotas como pagadas al generar el ZIP</span></label></div>
        </div>
        ${
          domOk.length
            ? `<div class="adm-table-wrap" style="max-height:320px;overflow:auto">
                <table class="adm-table">
                  <thead><tr><th style="width:30px"><input type="checkbox" id="sepaAll" ${cobroState.excludedIds.size === 0 ? 'checked' : ''}></th><th>Nº</th><th>Socio / Titular</th><th>IBAN</th><th>Mandato</th><th class="r">Importe</th></tr></thead>
                  <tbody>
                    ${domOk
                      .map((m) => {
                        const fee = clubFeeFor(m, Y, st.tariff);
                        return `<tr>
                          <td><input type="checkbox" class="js-sepa-inc" data-id="${ctx.escapeHtml(m.id)}" ${cobroState.excludedIds.has(m.id) ? '' : 'checked'}></td>
                          <td class="num">${m.member_number}</td>
                          <td><b>${ctx.escapeHtml(m.account_holder || sortName(m))}</b></td>
                          <td><small>${maskIban(m.iban)}</small></td>
                          <td><small>${ctx.escapeHtml(mandateRefOf(m))} · ${fmtDate(mandateDateOf(m))}</small></td>
                          <td class="r"><b>${eur(fee)}</b></td>
                        </tr>`;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>`
            : `<p class="f-hint">No hay domiciliados pendientes con IBAN válido en ${Y}.</p>`
        }
        <div style="display:flex;justify-content:space-between;align-items:center;gap:1rem;margin-top:1rem;flex-wrap:wrap">
          <span><b>${included.length}</b> recibos · Total remesa: <b>${eur(totalBatch)}</b></span>
          <button type="button" id="sepaGenBtn" class="btn-adm btn-adm--primary" ${clubOk && included.length ? '' : 'disabled'}>📦 Descargar ZIP Remesa SEPA (.xml + .xlsx)</button>
        </div>
      </div>

      ${
        domBad.length
          ? `<div class="adm-card-box">
              <h3>2 · Domiciliados con IBAN erróneo o vacío (clic para corregir)</h3>
              <table class="adm-table">
                <thead><tr><th>Nº</th><th>Socio</th><th>IBAN guardado</th><th>Estado ${Y}</th></tr></thead>
                <tbody>
                  ${domBad
                    .map((m) => {
                      const d = st.duesMap.get(m.id);
                      return `<tr class="row-click js-open-mem" data-id="${ctx.escapeHtml(m.id)}">
                        <td class="num">${m.member_number}</td>
                        <td><b>${ctx.escapeHtml(sortName(m))}</b></td>
                        <td><span class="adm-badge no">${ctx.escapeHtml(m.iban || '(Vacío)')}</span></td>
                        <td>${d?.status === 'returned' ? `<span class="adm-badge warn">${ctx.escapeHtml(d.return_reason || 'Devuelto')}</span>` : 'Pendiente'}</td>
                      </tr>`;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>`
          : ''
      }

      <div class="adm-two">
        <div class="adm-card-box" style="margin:0">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.75rem;flex-wrap:wrap;gap:.5rem">
            <h3 style="margin:0">3 · Sin domiciliar pendientes (${noDom.length})</h3>
            ${noDom.length ? `<button type="button" id="noDomXlsBtn" class="btn-adm btn-adm--edit btn-adm--sm">📥 Excel pendientes</button>` : ''}
          </div>
          ${
            noDom.length
              ? `<div class="adm-table-wrap" style="max-height:360px;overflow:auto">
                  <table class="adm-table">
                    <thead><tr><th>Nº</th><th>Socio</th><th>Teléfono</th><th class="r">Cuota</th><th class="r">Cobrar</th></tr></thead>
                    <tbody>
                      ${noDom
                        .map(
                          (m) => `<tr>
                          <td class="num">${m.member_number}</td>
                          <td><a href="#" class="js-open-mem" data-id="${ctx.escapeHtml(m.id)}"><b>${ctx.escapeHtml(sortName(m))}</b></a></td>
                          <td><small>${ctx.escapeHtml([m.mobile, m.phone].filter(Boolean).join(' · '))}</small></td>
                          <td class="r">${eur(clubFeeFor(m, Y, st.tariff))}</td>
                          <td class="r"><button type="button" class="btn-adm btn-adm--primary btn-adm--sm js-cash-pay" data-id="${ctx.escapeHtml(m.id)}">Pagada</button></td>
                        </tr>`
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>`
              : `<p class="f-hint">Todos los socios sin domiciliar han pagado ${Y}.</p>`
          }
        </div>

        <div class="adm-card-box" style="margin:0">
          <h3>Historial de Remesas Generadas</h3>
          ${
            store.sepaRemittances.length
              ? `<table class="adm-table">
                  <thead><tr><th>Fecha</th><th>Año</th><th class="r">Recibos</th><th class="r">Total</th><th>Acciones</th></tr></thead>
                  <tbody>
                    ${store.sepaRemittances
                      .map(
                        (r) => `<tr>
                        <td>${fmtDate(r.collection_date)}<br><small style="color:var(--muted)">${r.status === 'undone' ? 'Anulada' : 'Generada'}</small></td>
                        <td><b>${r.year}</b></td>
                        <td class="r">${r.receipts_count}</td>
                        <td class="r"><b>${eur(r.total_eur)}</b></td>
                        <td>
                          <button type="button" class="btn-adm btn-adm--edit btn-adm--sm js-redo-rem" data-id="${ctx.escapeHtml(r.id)}">Re-descargar</button>
                          ${
                            r.status === 'generated'
                              ? `<button type="button" class="btn-adm btn-adm--del btn-adm--sm js-undo-rem" data-id="${ctx.escapeHtml(r.id)}">Deshacer</button>`
                              : ''
                          }
                        </td>
                      </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>`
              : '<p class="f-hint">Aún no se ha generado ninguna remesa SEPA.</p>'
          }
        </div>
      </div>`;

    (document.getElementById('sepaDate') as HTMLInputElement).onchange = (e) => {
      cobroState.collectionDate = (e.target as HTMLInputElement).value;
    };
    (document.getElementById('sepaConc') as HTMLInputElement).oninput = (e) => {
      cobroState.concept = (e.target as HTMLInputElement).value;
    };
    (document.getElementById('sepaMark') as HTMLInputElement).onchange = (e) => {
      cobroState.markPaid = (e.target as HTMLInputElement).checked;
    };
    document.getElementById('sepaAll')?.addEventListener('change', (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      cobroState.excludedIds = checked ? new Set() : new Set(domOk.map((m) => m.id));
      renderDuesAndSepaPanel();
    });
    root.querySelectorAll<HTMLInputElement>('.js-sepa-inc').forEach((chk) => {
      chk.onchange = () => {
        chk.checked ? cobroState.excludedIds.delete(chk.dataset.id!) : cobroState.excludedIds.add(chk.dataset.id!);
        renderDuesAndSepaPanel();
      };
    });

    root.querySelectorAll<HTMLElement>('.js-open-mem').forEach((el) => {
      el.onclick = (e) => {
        e.preventDefault();
        openMemberDrawer(el.dataset.id!);
      };
    });

    root.querySelectorAll<HTMLButtonElement>('.js-cash-pay').forEach((b) => {
      b.onclick = () => {
        const s = ctx.getStore();
        const m = s.members.find((x) => x.id === b.dataset.id);
        if (!m) return;
        const idx = s.memberDues.findIndex((d) => d.member_id === m.id && d.year === Y);
        const rec: MemberDueRecord = {
          id: `due-${m.id}-${Y}`,
          member_id: m.id,
          year: Y,
          status: 'paid',
          amount_eur: clubFeeFor(m, Y, st.tariff),
          category_snapshot: categoryFor(m, Y, st.tariff),
          paid_at: todayISO(),
          payment_method: 'efectivo'
        };
        if (idx >= 0) s.memberDues[idx] = rec;
        else s.memberDues.push(rec);
        ctx.saveAndRefresh(s, `Cobrada cuota ${Y} a ${fullName(m)}`);
      };
    });

    document.getElementById('noDomXlsBtn')?.addEventListener('click', () => exportMembersXlsx(noDom, false));

    document.getElementById('sepaGenBtn')?.addEventListener('click', async () => {
      if (!cobroState.collectionDate || cobroState.collectionDate < addDays(todayISO(), 2)) {
        ctx.showToast('La fecha de cobro debe ser al menos dentro de 2 días', { bad: true });
        return;
      }
      const remId = `rem-${Y}-${todayISO().replace(/-/g, '')}-${Math.random().toString(36).slice(2, 5)}`;
      const items = included.map((m) => ({
        member_id: m.id,
        member_number: m.member_number || 0,
        name: m.account_holder || fullName(m),
        iban: m.iban,
        mandate_ref: mandateRefOf(m),
        mandate_date: mandateDateOf(m),
        amount_eur: clubFeeFor(m, Y, st.tariff)
      }));
      const rem: SepaRemittanceRecord = {
        id: remId,
        year: Y,
        collection_date: cobroState.collectionDate,
        concept: cobroState.concept,
        receipts_count: items.length,
        total_eur: round2(items.reduce((a, i) => a + i.amount_eur, 0)),
        status: 'generated',
        items_snapshot: items,
        created_at: new Date().toISOString()
      };
      await downloadRemittanceZip(rem, store.billingSettings);

      const s = ctx.getStore();
      s.sepaRemittances.unshift(rem);
      if (cobroState.markPaid) {
        for (const it of items) {
          const m = s.members.find((x) => x.id === it.member_id);
          const idx = s.memberDues.findIndex((d) => d.member_id === it.member_id && d.year === Y);
          const rec: MemberDueRecord = {
            id: `due-${it.member_id}-${Y}`,
            member_id: it.member_id,
            year: Y,
            status: 'paid',
            amount_eur: it.amount_eur,
            category_snapshot: m ? categoryFor(m, Y, st.tariff) : 'Adulto',
            paid_at: rem.collection_date,
            payment_method: 'remesa',
            remittance_id: remId
          };
          if (idx >= 0) s.memberDues[idx] = rec;
          else s.memberDues.push(rec);
        }
      }
      cobroState.excludedIds.clear();
      ctx.saveAndRefresh(s, `Remesa SEPA (${items.length} recibos) generada`);
    });

    root.querySelectorAll<HTMLButtonElement>('.js-redo-rem').forEach((b) => {
      b.onclick = () => {
        const rem = store.sepaRemittances.find((r) => r.id === b.dataset.id);
        if (rem) downloadRemittanceZip(rem, store.billingSettings);
      };
    });

    root.querySelectorAll<HTMLButtonElement>('.js-undo-rem').forEach((b) => {
      b.onclick = () => {
        const s = ctx.getStore();
        const rem = s.sepaRemittances.find((r) => r.id === b.dataset.id);
        if (!rem) return;
        if (!confirm(`¿Quitar la marca de pago de los recibos cobrados en esta remesa (${rem.year})?`)) return;
        s.memberDues = s.memberDues.filter((d) => d.remittance_id !== rem.id);
        rem.status = 'undone';
        ctx.saveAndRefresh(s, 'Pagos de remesa anulados');
      };
    });
  }

  async function downloadRemittanceZip(rem: SepaRemittanceRecord, club: ClubBillingSettings) {
    const xml = buildSepaXml({
      club: { nombre: club.club_name, iban: club.iban, bic: club.bic, acreedorId: club.creditor_id },
      items: rem.items_snapshot.map((it) => ({
        e2e: `BMT${rem.year}-${it.member_number}-${rem.id.slice(-4)}`,
        importe: it.amount_eur,
        mandatoRef: it.mandate_ref,
        mandateFecha: undefined,
        mandatoFecha: it.mandate_date,
        nombre: it.name,
        iban: it.iban
      })) as any,
      fechaCobro: rem.collection_date,
      concepto: rem.concept,
      msgId: 'BMT-' + rem.id
    });
    const zip = new JSZip();
    const baseName = `remesa_BMT_${rem.year}_${rem.collection_date}`;
    zip.file(baseName + '.xml', xml);
    const aoa: unknown[][] = [
      ['Nº Socio', 'Titular / Socio', 'IBAN', 'Ref. Mandato', 'Fecha Mandato', 'Importe (€)'],
      ...rem.items_snapshot.map((it) => [
        it.member_number,
        it.name,
        club.mask_iban_on_exports ? maskIban(it.iban) : ibanFormat(it.iban),
        it.mandate_ref,
        fmtDate(it.mandate_date),
        it.amount_eur
      ]),
      [],
      ['', 'TOTAL REMESA', '', '', '', rem.total_eur]
    ];
    zip.file(baseName + '_resumen.xlsx', await xlsxBlob([['Remesa', aoa]]).arrayBuffer());
    const blob = await zip.generateAsync({ type: 'blob' });
    saveBlob(baseName + '.zip', blob);
  }

  /* ============================================================================
   * 4. PANEL 6: FEDERACIÓN (EMF / FVM / FEDME · HOJA OFICIAL 2027)
   * ========================================================================== */
  function openFederationModal(fedId: string | null, preselectMemberId?: string) {
    const store = ctx.getStore();
    const Y = ctx.getSelectedSeason();
    const tariff = resolveTariff(store.seasonTariffs, Y);
    const existing = fedId ? store.memberFederations.find((f) => f.id === fedId) : null;
    const nextOrd = Math.max(0, ...store.memberFederations.filter((f) => f.year === Y).map((f) => f.order_number)) + 1;

    let isNewMemberMode = false;
    const firstActiveMember = store.members.find((m) => isActive(m)) || store.members[0];
    const draft: FederationItem = existing
      ? structuredClone(existing)
      : {
          id: 'fed-' + Date.now().toString(36),
          member_id: preselectMemberId || firstActiveMember?.id || '',
          year: Y,
          order_number: nextOrd,
          is_new_member: false,
          basauri_kirolak_pass: false,
          modality: 'adulto',
          is_beneficiary_minor: false,
          scope: 'estado',
          fedme: false,
          addons: [],
          club_fee_eur: 11,
          federation_fee_eur: 95.91,
          total_eur: 106.91,
          status: 'requested',
          paid_at: '',
          payment_method: 'efectivo',
          guardian_signature_required: false,
          amendments: [],
          notes: '',
          created_at: new Date().toISOString()
        };

    const newMemberDraft: MemberItem = {
      ...blankMember(),
      member_number: nextMemberNum(store),
      join_date: todayISO()
    };

    const suggestModalityForMember = (m: MemberItem) => {
      const age = ageAt(m.birth_date, `${Y}-12-31`);
      if (age == null) return;
      if (age >= 65) draft.modality = 'mayor65';
      else if (age >= 18) draft.modality = 'adulto';
      else if (age >= 14) draft.modality = 'juvenil';
      else draft.modality = 'infantil';
      draft.basauri_kirolak_pass = !!m.basauri_kirolak_pass;
    };

    if (!existing && draft.member_id) {
      const m = store.members.find((x) => x.id === draft.member_id);
      if (m) suggestModalityForMember(m);
    }

    document.getElementById('fedDialogTitle')!.textContent = existing
      ? `Editar Licencia #${draft.order_number} (${draft.year})`
      : `Tramitar Licencia Federativa (${Y})`;

    const renderFedModal = () => {
      const tSel = resolveTariff(store.seasonTariffs, draft.year);
      const selectedMem = !isNewMemberMode ? store.members.find((m) => m.id === draft.member_id) : newMemberDraft;
      const bDate = selectedMem?.birth_date || '';
      const bd = calculateFederationBreakdown(
        {
          modality: draft.modality,
          isBeneficiaryMinor: draft.is_beneficiary_minor,
          scope: draft.scope,
          fedme: draft.fedme,
          addons: draft.addons,
          isNewMember: draft.is_new_member,
          includeClubFee: true,
          birthDate: bDate,
          year: draft.year
        },
        tSel
      );
      const amendSum = round2((draft.amendments || []).reduce((a, am) => a + am.fee_eur, 0));
      draft.club_fee_eur = bd.clubFee;
      draft.federation_fee_eur = round2(bd.federationFee + amendSum);
      draft.total_eur = round2(bd.total + amendSum);
      draft.guardian_signature_required = bd.guardianRequired;

      const sortedMems = [...store.members].sort((a, b) => (a.member_number ?? 0) - (b.member_number ?? 0));

      fedBody.innerHTML = `
        <form id="fedModalForm">
          <fieldset>
            <legend>1 · Titular de la Licencia (${draft.year})</legend>
            ${
              !existing
                ? `<div style="display:flex;gap:.8rem;flex-wrap:wrap;margin-bottom:.8rem">
                    <label class="adm-chk"><input type="radio" name="fmMode" value="existing" ${!isNewMemberMode ? 'checked' : ''}><span>Socio existente</span></label>
                    <label class="adm-chk"><input type="radio" name="fmMode" value="new" ${isNewMemberMode ? 'checked' : ''}><span>Alta simultánea de Socio Nuevo (cuota 22,00 €)</span></label>
                  </div>`
                : ''
            }
            ${
              !isNewMemberMode
                ? `<div class="f-grid3">
                    <div class="f-group" style="grid-column:span 2">
                      <label for="fm-mem">Socio *</label>
                      <select id="fm-mem" ${existing ? 'disabled' : ''}>
                        ${sortedMems
                          .map(
                            (m) =>
                              `<option value="${ctx.escapeHtml(m.id)}" ${m.id === draft.member_id ? 'selected' : ''}>#${m.member_number} · ${ctx.escapeHtml(
                                sortName(m)
                              )} (${ctx.escapeHtml(m.dni || 'Sin DNI')})</option>`
                          )
                          .join('')}
                      </select>
                    </div>
                    <div class="f-group">
                      <label for="fm-order">Nº Orden</label>
                      <input id="fm-order" type="number" min="1" value="${draft.order_number}" required>
                    </div>
                  </div>`
                : `<div class="f-grid3">
                    <div class="f-group"><label>Nº Socio</label><input id="fnm-num" type="number" value="${newMemberDraft.member_number ?? ''}" required></div>
                    <div class="f-group"><label>Nombre *</label><input id="fnm-fn" type="text" value="${ctx.escapeHtml(newMemberDraft.first_name)}" required></div>
                    <div class="f-group"><label>Apellido 1 *</label><input id="fnm-ln1" type="text" value="${ctx.escapeHtml(newMemberDraft.last_name_1)}" required></div>
                    <div class="f-group"><label>Apellido 2</label><input id="fnm-ln2" type="text" value="${ctx.escapeHtml(newMemberDraft.last_name_2)}"></div>
                    <div class="f-group"><label>DNI</label><input id="fnm-dni" type="text" value="${ctx.escapeHtml(newMemberDraft.dni)}"></div>
                    <div class="f-group"><label>Fecha nacimiento</label><input id="fnm-birth" type="date" value="${ctx.escapeHtml(newMemberDraft.birth_date)}"></div>
                    <div class="f-group"><label>Móvil</label><input id="fnm-mob" type="tel" value="${ctx.escapeHtml(newMemberDraft.mobile)}"></div>
                    <div class="f-group"><label>Email</label><input id="fnm-email" type="email" value="${ctx.escapeHtml(newMemberDraft.email)}"></div>
                    <div class="f-group"><label>Nº Orden</label><input id="fm-order" type="number" min="1" value="${draft.order_number}" required></div>
                  </div>`
            }
            <div style="display:flex;gap:1.2rem;flex-wrap:wrap;margin-top:.4rem">
              <label class="adm-chk"><input id="fm-isnew" type="checkbox" ${draft.is_new_member ? 'checked' : ''}><span>Aplicar cuota Socio Nuevo (${eur(tSel.club_rates.SocioNuevo)})</span></label>
              <label class="adm-chk"><input id="fm-kirolak" type="checkbox" ${draft.basauri_kirolak_pass ? 'checked' : ''}><span>Abono Basauri Kirolak (SÍ)</span></label>
            </div>
          </fieldset>

          <fieldset>
            <legend>2 · Modalidad, Ámbito y Suplementos (Tarifas ${draft.year})</legend>
            <div class="f-grid3">
              <div class="f-group">
                <label for="fm-mod">Tipo de Licencia</label>
                <select id="fm-mod">
                  ${(Object.keys(MOD_LABELS) as FederationModalityId[])
                    .map((k) => `<option value="${k}" ${draft.modality === k ? 'selected' : ''}>${MOD_LABELS[k]}</option>`)
                    .join('')}
                </select>
              </div>
              <div class="f-group">
                <label for="fm-scope">Ámbito Territorial</label>
                <select id="fm-scope">
                  ${(Object.keys(SCOPE_LABELS) as FederationScopeId[])
                    .map((k) => `<option value="${k}" ${draft.scope === k ? 'selected' : ''}>${SCOPE_LABELS[k]}</option>`)
                    .join('')}
                </select>
              </div>
              <div class="f-group">
                <label for="fm-status">Estado de Tramitación</label>
                <select id="fm-status">
                  ${(Object.keys(FED_STATUS_LABELS) as FederationStatus[])
                    .map((k) => `<option value="${k}" ${draft.status === k ? 'selected' : ''}>${FED_STATUS_LABELS[k].label}</option>`)
                    .join('')}
                </select>
              </div>
            </div>

            <div style="display:flex;gap:1.1rem;flex-wrap:wrap;margin:.4rem 0 .7rem">
              ${
                bd.beneficiaryApplies
                  ? `<label class="adm-chk"><input id="fm-benmin" type="checkbox" ${
                      draft.is_beneficiary_minor ? 'checked' : ''
                    }><span>Tarifa Beneficiario familiar (2ª columna)</span></label>`
                  : ''
              }
              <label class="adm-chk"><input id="fm-fedme" type="checkbox" ${draft.fedme ? 'checked' : ''}><span>FEDME (+${eur(
        tSel.federation_rates.modalities[draft.modality].fedme
      )})</span></label>
              ${(Object.keys(ADDON_LABELS) as FederationAddonId[])
                .map(
                  (a) =>
                    `<label class="adm-chk"><input type="checkbox" class="js-fm-addon" value="${a}" ${
                      draft.addons.includes(a) ? 'checked' : ''
                    }><span>${ADDON_LABELS[a]} (+${eur(tSel.federation_rates.addons[a])})</span></label>`
                )
                .join('')}
            </div>

            <div class="f-grid3">
              <div class="f-group"><label for="fm-method">Forma de pago</label><select id="fm-method">
                <option value="efectivo" ${draft.payment_method === 'efectivo' ? 'selected' : ''}>Efectivo</option>
                <option value="transferencia" ${draft.payment_method === 'transferencia' ? 'selected' : ''}>Transferencia</option>
                <option value="remesa" ${draft.payment_method === 'remesa' ? 'selected' : ''}>Remesa</option>
              </select></div>
              <div class="f-group"><label for="fm-paidat">Fecha de pago</label><input id="fm-paidat" type="date" value="${ctx.escapeHtml(draft.paid_at)}"></div>
              <div class="f-group"><label for="fm-notes">Observaciones</label><input id="fm-notes" type="text" value="${ctx.escapeHtml(draft.notes)}"></div>
            </div>
          </fieldset>

          <fieldset>
            <legend>3 · Ampliaciones / Duplicados (${eur(tSel.federation_rates.procedures.ampliacion)}) y Desglose</legend>
            <div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:.65rem">
              <button type="button" id="fmAddAmpBtn" class="btn-adm btn-adm--edit btn-adm--sm">+ Añadir Ampliación (${eur(tSel.federation_rates.procedures.ampliacion)})</button>
              <button type="button" id="fmAddDupBtn" class="btn-adm btn-adm--edit btn-adm--sm">+ Añadir Duplicado (${eur(tSel.federation_rates.procedures.duplicado)})</button>
            </div>
            ${
              draft.amendments.length
                ? `<div style="margin-bottom:.7rem">${draft.amendments
                    .map(
                      (am, idx) =>
                        `<span class="adm-badge warn" style="margin-right:.4rem">${am.type.toUpperCase()} · ${eur(
                          am.fee_eur
                        )} <button type="button" data-del-am="${idx}" style="border:0;background:none;cursor:pointer;font-weight:800">&times;</button></span>`
                    )
                    .join('')}</div>`
                : ''
            }
            <div class="adm-notice ok" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.8rem">
              <span>Licencia + Extras: <b>${eur(draft.federation_fee_eur)}</b> · Cuota Club: <b>${eur(draft.club_fee_eur)}</b>${
        draft.guardian_signature_required ? ' · <b>Requiere firma Madre/Padre</b>' : ''
      }</span>
              <span style="font-size:1.15rem">TOTAL A PAGAR: <b>${eur(draft.total_eur)}</b></span>
            </div>
          </fieldset>

          <div style="display:flex;justify-content:space-between;gap:.6rem;flex-wrap:wrap">
            ${existing ? `<button type="button" id="fmPdfBtn" class="btn-adm btn-adm--dark">📄 Imprimir Hoja Oficial PDF</button>` : '<span></span>'}
            <button type="submit" class="btn-adm btn-adm--primary">Guardar Licencia Federativa</button>
          </div>
        </form>`;

      const syncNewMemFields = () => {
        if (!isNewMemberMode) return;
        newMemberDraft.member_number = parseInt((document.getElementById('fnm-num') as HTMLInputElement).value, 10) || null;
        newMemberDraft.first_name = (document.getElementById('fnm-fn') as HTMLInputElement).value;
        newMemberDraft.last_name_1 = (document.getElementById('fnm-ln1') as HTMLInputElement).value;
        newMemberDraft.last_name_2 = (document.getElementById('fnm-ln2') as HTMLInputElement).value;
        newMemberDraft.dni = (document.getElementById('fnm-dni') as HTMLInputElement).value;
        newMemberDraft.birth_date = (document.getElementById('fnm-birth') as HTMLInputElement).value;
        newMemberDraft.mobile = (document.getElementById('fnm-mob') as HTMLInputElement).value;
        newMemberDraft.email = (document.getElementById('fnm-email') as HTMLInputElement).value;
      };

      fedBody.querySelectorAll<HTMLInputElement>('input[name="fmMode"]').forEach((r) => {
        r.onchange = () => {
          isNewMemberMode = r.value === 'new';
          draft.is_new_member = isNewMemberMode;
          renderFedModal();
        };
      });

      document.getElementById('fm-mem')?.addEventListener('change', (e) => {
        draft.member_id = (e.target as HTMLSelectElement).value;
        const m = store.members.find((x) => x.id === draft.member_id);
        if (m) suggestModalityForMember(m);
        renderFedModal();
      });

      document.getElementById('fnm-birth')?.addEventListener('change', () => {
        syncNewMemFields();
        suggestModalityForMember(newMemberDraft);
        renderFedModal();
      });

      (document.getElementById('fm-order') as HTMLInputElement).oninput = (e) => {
        draft.order_number = Math.max(1, Number((e.target as HTMLInputElement).value || 1));
      };
      (document.getElementById('fm-isnew') as HTMLInputElement).onchange = (e) => {
        draft.is_new_member = (e.target as HTMLInputElement).checked;
        renderFedModal();
      };
      (document.getElementById('fm-kirolak') as HTMLInputElement).onchange = (e) => {
        draft.basauri_kirolak_pass = (e.target as HTMLInputElement).checked;
      };
      (document.getElementById('fm-mod') as HTMLSelectElement).onchange = (e) => {
        draft.modality = (e.target as HTMLSelectElement).value as FederationModalityId;
        renderFedModal();
      };
      (document.getElementById('fm-scope') as HTMLSelectElement).onchange = (e) => {
        draft.scope = (e.target as HTMLSelectElement).value as FederationScopeId;
        renderFedModal();
      };
      (document.getElementById('fm-status') as HTMLSelectElement).onchange = (e) => {
        draft.status = (e.target as HTMLSelectElement).value as FederationStatus;
        if ((draft.status === 'paid' || draft.status === 'processed_emf' || draft.status === 'delivered') && !draft.paid_at) {
          draft.paid_at = todayISO();
          (document.getElementById('fm-paidat') as HTMLInputElement).value = draft.paid_at;
        }
      };
      document.getElementById('fm-benmin')?.addEventListener('change', (e) => {
        draft.is_beneficiary_minor = (e.target as HTMLInputElement).checked;
        renderFedModal();
      });
      (document.getElementById('fm-fedme') as HTMLInputElement).onchange = (e) => {
        draft.fedme = (e.target as HTMLInputElement).checked;
        renderFedModal();
      };
      fedBody.querySelectorAll<HTMLInputElement>('.js-fm-addon').forEach((chk) => {
        chk.onchange = () => {
          const val = chk.value as FederationAddonId;
          draft.addons = chk.checked ? [...new Set([...draft.addons, val])] : draft.addons.filter((x) => x !== val);
          renderFedModal();
        };
      });

      document.getElementById('fmAddAmpBtn')!.onclick = () => {
        draft.amendments.push({
          id: 'am-' + Date.now(),
          type: 'ampliacion',
          description: 'Ampliación de cobertura',
          fee_eur: tSel.federation_rates.procedures.ampliacion,
          date: todayISO()
        });
        renderFedModal();
      };
      document.getElementById('fmAddDupBtn')!.onclick = () => {
        draft.amendments.push({
          id: 'dup-' + Date.now(),
          type: 'duplicado',
          description: 'Duplicado de licencia',
          fee_eur: tSel.federation_rates.procedures.duplicado,
          date: todayISO()
        });
        renderFedModal();
      };
      fedBody.querySelectorAll<HTMLButtonElement>('[data-del-am]').forEach((b) => {
        b.onclick = () => {
          draft.amendments.splice(Number(b.dataset.delAm), 1);
          renderFedModal();
        };
      });

      document.getElementById('fmPdfBtn')?.addEventListener('click', () => {
        const mem = store.members.find((x) => x.id === draft.member_id);
        if (mem) exportOfficialFederationPdf(draft, mem, tSel);
      });

      document.getElementById('fedModalForm')!.onsubmit = (e) => {
        e.preventDefault();
        syncNewMemFields();
        draft.payment_method = (document.getElementById('fm-method') as HTMLSelectElement).value as PaymentMethod;
        draft.paid_at = (document.getElementById('fm-paidat') as HTMLInputElement).value;
        draft.notes = (document.getElementById('fm-notes') as HTMLInputElement).value.trim();

        const st = ctx.getStore();
        let targetMember: MemberItem | undefined;
        if (isNewMemberMode) {
          if (!newMemberDraft.first_name.trim() || !newMemberDraft.last_name_1.trim() || !newMemberDraft.member_number) {
            ctx.showToast('Rellena Nº de socio, Nombre y Apellido 1 para el alta', { bad: true });
            return;
          }
          newMemberDraft.id = `mem-${newMemberDraft.member_number}`;
          newMemberDraft.first_name = clean(newMemberDraft.first_name).toUpperCase();
          newMemberDraft.last_name_1 = clean(newMemberDraft.last_name_1).toUpperCase();
          newMemberDraft.last_name_2 = clean(newMemberDraft.last_name_2).toUpperCase();
          newMemberDraft.dni = ibanCompact(newMemberDraft.dni);
          newMemberDraft.email = newMemberDraft.email.trim().toLowerCase();
          newMemberDraft.basauri_kirolak_pass = draft.basauri_kirolak_pass;
          st.members.push(newMemberDraft);
          st.billingSettings.last_member_number = Math.max(st.billingSettings.last_member_number, newMemberDraft.member_number);
          draft.member_id = newMemberDraft.id;
          targetMember = newMemberDraft;
        } else {
          targetMember = st.members.find((x) => x.id === draft.member_id);
          if (targetMember) targetMember.basauri_kirolak_pass = draft.basauri_kirolak_pass;
        }

        const idx = st.memberFederations.findIndex((f) => f.id === draft.id);
        if (idx >= 0) st.memberFederations[idx] = draft;
        else st.memberFederations.unshift(draft);

        // Si la licencia está pagada/tramitada/entregada, marcar también su cuota de socio de ese año como pagada automáticamente
        if (targetMember && ['paid', 'processed_emf', 'delivered'].includes(draft.status)) {
          const dIdx = st.memberDues.findIndex((d) => d.member_id === targetMember!.id && d.year === draft.year);
          const dueRec: MemberDueRecord = {
            id: `due-${targetMember.id}-${draft.year}`,
            member_id: targetMember.id,
            year: draft.year,
            status: 'paid',
            amount_eur: draft.club_fee_eur,
            category_snapshot: tSel.federation_rates.modalities[draft.modality].club_category,
            is_new_member: draft.is_new_member,
            paid_at: draft.paid_at || todayISO(),
            payment_method: draft.payment_method
          };
          if (dIdx >= 0) st.memberDues[dIdx] = dueRec;
          else st.memberDues.push(dueRec);
        }

        ctx.saveAndRefresh(st, `Licencia federativa #${draft.order_number} (${draft.year}) guardada`);
        fedDialog.close('saved');
      };
    };

    renderFedModal();
    fedDialog.showModal();
  }

  function exportOfficialFederationPdf(fed: FederationItem, m: MemberItem, tariff: SeasonTariff) {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(`URTEA ${fed.year}`, 105, 16, { align: 'center' });
    doc.setFontSize(14);
    doc.text('BASKONIA MENDI TALDEA', 105, 24, { align: 'center' });
    doc.setFontSize(10);
    doc.text(`LICENCIAS FEDERATIVAS AÑO ${fed.year}`, 105, 31, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.text(`Nº Orden: ${fed.order_number}`, 14, 24);
    doc.text(`BAZKIDEA / SOCIO Nº: ${m.member_number ?? 'NUEVO'}`, 196, 24, { align: 'right' });

    autoTable(doc, {
      startY: 36,
      body: [
        ['DNI', m.dni || '—', 'FECHA NACIMIENTO', fmtDate(m.birth_date) || '—'],
        ['NOMBRE', m.first_name, 'PRIMER APELLIDO', m.last_name_1],
        ['SEGUNDO APELLIDO', m.last_name_2 || '—', 'DOMICILIO', m.address || '—'],
        ['POBLACION', m.city || '—', 'COD. POSTAL', m.postal_code || '—'],
        ['TELEFONO / MOVIL', [m.phone, m.mobile].filter(Boolean).join(' · ') || '—', 'E-MAIL', m.email || '—'],
        ['ABONO BASAURI KIROLAK', fed.basauri_kirolak_pass ? 'SÍ' : 'NO', 'SOCIO NUEVO', fed.is_new_member ? 'SÍ (22,00 €)' : 'NO (Renovación)']
      ],
      theme: 'grid',
      margin: { left: 14, right: 14 },
      styles: { fontSize: 8.8, cellPadding: 2.2 },
      columnStyles: {
        0: { fontStyle: 'bold', fillColor: [242, 242, 242], cellWidth: 42 },
        2: { fontStyle: 'bold', fillColor: [242, 242, 242], cellWidth: 42 }
      }
    });

    const mods = tariff.federation_rates.modalities;
    const modOrder: FederationModalityId[] = [
      't_recreativa',
      'infantil',
      'juvenil',
      'adulto',
      'beneficiario',
      'mayor65',
      'beneficiario65'
    ];
    autoTable(doc, {
      startY: (doc as any).lastAutoTable.finalY + 6,
      head: [['TIPOS LICENCIAS', 'ESTADO', 'ESTADO + PIRINEOS', 'MUNDO', 'FEDME', 'CUOTA SOCIO']],
      body: modOrder.map((k) => {
        const r = mods[k];
        const mark = k === fed.modality ? '▶ ' : '';
        const est = r.estado_beneficiario ? `${r.estado.toFixed(2)}  /  ${r.estado_beneficiario.toFixed(2)}` : r.estado.toFixed(2);
        const pir = r.pirineos_beneficiario ? `${r.pirineos.toFixed(2)}  /  ${r.pirineos_beneficiario.toFixed(2)}` : r.pirineos.toFixed(2);
        const mun = r.mundo_beneficiario ? `${r.mundo.toFixed(2)}  /  ${r.mundo_beneficiario.toFixed(2)}` : r.mundo.toFixed(2);
        const clubStr =
          k === 'beneficiario'
            ? 'SOCIOS NUEVOS'
            : k === 'mayor65'
              ? `${tariff.club_rates.SocioNuevo.toFixed(2)}`
              : k === 'beneficiario65'
                ? ''
                : tariff.club_rates[r.club_category].toFixed(2);
        return [mark + MOD_LABELS[k], est, pir, mun, r.fedme.toFixed(2), clubStr];
      }),
      theme: 'grid',
      margin: { left: 14, right: 14 },
      headStyles: { fillColor: [35, 35, 35], textColor: [255, 255, 255], fontSize: 8 },
      styles: { fontSize: 8, halign: 'center' },
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } }
    });

    let y = (doc as any).lastAutoTable.finalY + 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    const resumenSelecc = `SELECCIÓN: ${MOD_LABELS[fed.modality]}${fed.is_beneficiary_minor ? ' (Beneficiario)' : ''} · ${
      SCOPE_LABELS[fed.scope]
    }${fed.fedme ? ' + FEDME' : ''}${fed.addons.length ? ' + ' + fed.addons.map((a) => ADDON_LABELS[a]).join(', ') : ''}`;
    doc.text(resumenSelecc, 14, y);
    y += 6;
    doc.text(`Cuota Club: ${eur(fed.club_fee_eur)}    |    Licencia + Suplementos: ${eur(fed.federation_fee_eur)}    |    TOTAL A PAGAR: ${eur(fed.total_eur)}`, 14, y);
    y += 12;

    doc.setFont('helvetica', 'normal');
    doc.text(
      fed.guardian_signature_required ? 'FIRMA Madre / Padre (*Obligatorio menores): _______________________' : 'FIRMA titular: _______________________',
      14,
      y
    );

    // Resguardo inferior recortable
    y += 16;
    doc.setLineDashPattern([2, 2], 0);
    doc.line(14, y, 196, y);
    doc.setLineDashPattern([], 0);
    y += 6;
    doc.setFont('helvetica', 'bold');
    doc.text(`RESGUARDO DE PAGO · BASKONIA MENDI TALDEA · ${fed.year} (Orden #${fed.order_number})`, 14, y);
    y += 6;
    doc.setFont('helvetica', 'normal');
    doc.text(`Nombre y apellidos: ${fullName(m)}`, 14, y);
    y += 5;
    doc.text(`Importe pagado: ${eur(fed.total_eur)}        Fecha: ${fmtDate(fed.paid_at || todayISO())}`, 14, y);

    doc.save(`BMT_Licencia_${fed.year}_${fed.order_number}_${m.last_name_1}.pdf`);
    ctx.showToast('Hoja oficial PDF de licencia descargada');
  }

  function renderFederationPanel() {
    const root = document.getElementById('admFederationRoot');
    if (!root) return;
    const store = ctx.getStore();
    const Y = ctx.getSelectedSeason();
    const tariff = resolveTariff(store.seasonTariffs, Y);

    const yearFeds = store.memberFederations
      .filter((f) => f.year === Y)
      .sort((a, b) => a.order_number - b.order_number);

    const visible = yearFeds.filter((f) => {
      if (fedStatusFilter !== 'all' && f.status !== fedStatusFilter) return false;
      if (fedSearch) {
        const m = store.members.find((x) => x.id === f.member_id);
        const hay = norm(`${f.order_number} ${m ? fullName(m) + ' ' + m.dni + ' ' + m.member_number : ''} ${MOD_LABELS[f.modality]}`);
        if (!hay.includes(norm(fedSearch))) return false;
      }
      return true;
    });

    const totalMoney = yearFeds.reduce((a, f) => a + f.total_eur, 0);
    const pendingTramit = yearFeds.filter((f) => f.status === 'requested' || f.status === 'paid').length;

    root.innerHTML = `
      <div class="adm-toolbar">
        <div>
          <h2 style="font-family:var(--display);text-transform:uppercase;font-size:1.7rem">Licencias Federativas · ${Y}</h2>
          <p style="font-size:.86rem;color:var(--muted)">Gestión de altas, renovaciones EMF/FVM + FEDME, cuotas club integradas e impresos oficiales PDF.</p>
        </div>
        <div style="display:flex;gap:.55rem;flex-wrap:wrap">
          <button type="button" id="fedNewBtn" class="btn-adm btn-adm--primary">+ Nueva Licencia / Socio Nuevo</button>
          <button type="button" id="fedExportXlsBtn" class="btn-adm btn-adm--edit">📥 Exportar Excel EMF</button>
        </div>
      </div>

      <div class="adm-kpis" style="margin-bottom:1.1rem">
        <div class="adm-kpi"><div class="adm-kpi__val">${yearFeds.length}</div><div class="adm-kpi__lbl">Licencias ${Y}</div></div>
        <div class="adm-kpi"><div class="adm-kpi__val">${pendingTramit}</div><div class="adm-kpi__lbl">Pendientes tramitar/entregar</div></div>
        <div class="adm-kpi"><div class="adm-kpi__val">${eur(totalMoney)}</div><div class="adm-kpi__lbl">Importe total tramitado</div></div>
      </div>

      <div class="adm-card-box">
        <div class="adm-toolbar" style="margin-bottom:.8rem">
          <div style="display:flex;gap:.5rem;flex-wrap:wrap;align-items:center">
            <input id="fedSearchIn" type="search" placeholder="Buscar socio, DNI o nº orden..." value="${ctx.escapeHtml(fedSearch)}" style="padding:.42rem .75rem;border:1px solid var(--line);border-radius:8px;min-width:230px">
            ${(['all', 'requested', 'paid', 'processed_emf', 'delivered'] as const)
              .map(
                (stKey) =>
                  `<button type="button" class="adm-filter-btn ${fedStatusFilter === stKey ? 'on' : ''}" data-fed-st="${stKey}">${
                    stKey === 'all' ? 'Todas' : FED_STATUS_LABELS[stKey].label
                  }</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="adm-table-wrap">
          <table class="adm-table">
            <thead>
              <tr><th>Orden</th><th>Socio</th><th>Modalidad</th><th>Ámbito / Extras</th><th>Club</th><th>Fed.</th><th>Total</th><th>Estado</th><th>Acciones</th></tr>
            </thead>
            <tbody>
              ${
                visible.length
                  ? visible
                      .map((f) => {
                        const m = store.members.find((x) => x.id === f.member_id);
                        const stMeta = FED_STATUS_LABELS[f.status];
                        return `<tr>
                          <td class="num">#${f.order_number}</td>
                          <td><b>${ctx.escapeHtml(m ? sortName(m) : f.member_id)}</b><br><small style="color:var(--muted)">Socio #${
                          m?.member_number ?? '—'
                        } · ${ctx.escapeHtml(m?.dni || '')}${f.is_new_member ? ' · <span style="color:var(--full)">NUEVO</span>' : ''}</small></td>
                          <td>${MOD_LABELS[f.modality]}${f.is_beneficiary_minor ? ' <small>(Ben.)</small>' : ''}${
                          f.guardian_signature_required ? '<br><small>✍️ Firma tutor</small>' : ''
                        }</td>
                          <td>${SCOPE_LABELS[f.scope]}${f.fedme ? ' + <b>FEDME</b>' : ''}${
                          f.addons.length ? '<br><small>' + f.addons.map((a) => ADDON_LABELS[a]).join(', ') + '</small>' : ''
                        }</td>
                          <td>${eur(f.club_fee_eur)}</td>
                          <td>${eur(f.federation_fee_eur)}</td>
                          <td><b>${eur(f.total_eur)}</b></td>
                          <td><span class="adm-badge ${stMeta.badge}">${stMeta.label}</span></td>
                          <td>
                            <button type="button" class="btn-adm btn-adm--edit btn-adm--sm js-edit-fed" data-id="${ctx.escapeHtml(f.id)}">Editar</button>
                            <button type="button" class="btn-adm btn-adm--dark btn-adm--sm js-pdf-fed" data-id="${ctx.escapeHtml(f.id)}">PDF</button>
                          </td>
                        </tr>`;
                      })
                      .join('')
                  : `<tr><td colspan="9" style="text-align:center;padding:2rem;color:var(--muted)">No hay licencias para ${Y} con este filtro.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>`;

    document.getElementById('fedNewBtn')!.onclick = () => openFederationModal(null);
    document.getElementById('fedExportXlsBtn')!.onclick = () => {
      const aoa: unknown[][] = [
        ['Orden', 'Temporada', 'Nº Socio', 'DNI', 'Nombre', 'Apellidos', 'Nacimiento', 'Modalidad', 'Beneficiario', 'Ámbito', 'FEDME', 'Extras', 'Basauri Kirolak', 'Cuota Club', 'Importe Fed', 'Total', 'Estado'],
        ...yearFeds.map((f) => {
          const m = store.members.find((x) => x.id === f.member_id);
          return [
            f.order_number,
            f.year,
            m?.member_number ?? '',
            m?.dni ?? '',
            m?.first_name ?? '',
            [m?.last_name_1, m?.last_name_2].filter(Boolean).join(' '),
            fmtDate(m?.birth_date || ''),
            MOD_LABELS[f.modality],
            f.is_beneficiary_minor ? 'Sí' : 'No',
            SCOPE_LABELS[f.scope],
            f.fedme ? 'Sí' : 'No',
            f.addons.map((a) => ADDON_LABELS[a]).join(', '),
            f.basauri_kirolak_pass ? 'Sí' : 'No',
            f.club_fee_eur,
            f.federation_fee_eur,
            f.total_eur,
            FED_STATUS_LABELS[f.status].label
          ];
        })
      ];
      saveBlob(`BMT_Federacion_EMF_${Y}.xlsx`, xlsxBlob([[`Licencias ${Y}`, aoa, { filter: true }]]));
      ctx.showToast(`Excel de Federación ${Y} descargado`);
    };

    (document.getElementById('fedSearchIn') as HTMLInputElement).oninput = (e) => {
      fedSearch = (e.target as HTMLInputElement).value;
      renderFederationPanel();
    };
    root.querySelectorAll<HTMLButtonElement>('[data-fed-st]').forEach((b) => {
      b.onclick = () => {
        fedStatusFilter = b.dataset.fedSt as typeof fedStatusFilter;
        renderFederationPanel();
      };
    });
    root.querySelectorAll<HTMLButtonElement>('.js-edit-fed').forEach((b) => {
      b.onclick = () => openFederationModal(b.dataset.id!);
    });
    root.querySelectorAll<HTMLButtonElement>('.js-pdf-fed').forEach((b) => {
      b.onclick = () => {
        const fed = store.memberFederations.find((x) => x.id === b.dataset.id);
        const mem = fed ? store.members.find((m) => m.id === fed.member_id) : undefined;
        if (fed && mem) exportOfficialFederationPdf(fed, mem, tariff);
      };
    });
  }

  /* ============================================================================
   * 5. PANEL 8: TARIFARIO TEMPORADAS, IMPORTADOR UNIVERSAL Y CONFIG CLUB SEPA
   * ========================================================================== */
  async function readTabularFile(file: File): Promise<{ kind: 'sql' | 'excel'; sources: { name: string; headers: string[]; rows: unknown[][] }[] }> {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const buf = await file.arrayBuffer();
    const decodeText = () => {
      let txt = new TextDecoder('utf-8').decode(buf);
      if (txt.includes('\uFFFD')) txt = new TextDecoder('windows-1252').decode(buf);
      return txt;
    };
    if (ext === 'sql' || ext === 'txt') {
      const txt = decodeText();
      if (/INSERT\s+INTO/i.test(txt)) {
        return {
          kind: 'sql',
          sources: parseSQL(txt).map((t) => ({ name: t.name, headers: t.columns, rows: t.rows }))
        };
      }
    }
    const wb =
      ext === 'csv'
        ? XLSX.read(decodeText(), { type: 'string', raw: true })
        : XLSX.read(buf, { type: 'array', cellDates: true });
    const sources: { name: string; headers: string[]; rows: unknown[][] }[] = [];
    for (const sn of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sn], { header: 1, raw: true, defval: null, blankrows: false });
      const hi = rows.slice(0, 15).findIndex((r) => r.filter((c) => typeof c === 'string' && c.trim()).length >= 2);
      if (hi < 0) continue;
      const headers = rows[hi].map((h, i) => (h == null || h === '' ? `Columna ${i + 1}` : String(h).trim()));
      const body = rows.slice(hi + 1).filter((r) => r.some((c) => c != null && c !== ''));
      if (body.length) sources.push({ name: sn, headers, rows: body });
    }
    return { kind: 'excel', sources };
  }

  function renderTariffsAndImportPanel() {
    const root = document.getElementById('admTariffsAndImportRoot');
    if (!root) return;
    const store = ctx.getStore();
    const sortedTariffs = [...store.seasonTariffs].sort((a, b) => b.year - a.year);
    if (!tariffEditYear || !sortedTariffs.some((t) => t.year === tariffEditYear)) {
      tariffEditYear = sortedTariffs[0]?.year || 2027;
    }
    const activeTariff = sortedTariffs.find((t) => t.year === tariffEditYear)!;
    const club = store.billingSettings;

    root.innerHTML = `
      <div class="adm-two">
        <!-- BLOQUE A: TARIFARIO POR TEMPORADA -->
        <div class="adm-card-box" style="margin:0">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:.6rem;flex-wrap:wrap;margin-bottom:.75rem">
            <h3 style="margin:0">Tarifario por Temporada (Club + Federación)</h3>
            <div style="display:flex;gap:.4rem;align-items:center">
              <select id="tYearSel" class="adm-select" style="min-height:34px">
                ${sortedTariffs.map((t) => `<option value="${t.year}" ${t.year === tariffEditYear ? 'selected' : ''}>Temporada ${t.year}</option>`).join('')}
              </select>
              <button type="button" id="tDupBtn" class="btn-adm btn-adm--edit btn-adm--sm">+ Duplicar siguiente año</button>
            </div>
          </div>

          <form id="tariffForm">
            <div class="f-grid6">
              <div class="f-group c2 half"><label>Cuota Adulto (€)</label><input id="tr-adu" type="number" step="0.01" value="${activeTariff.club_rates.Adulto}"></div>
              <div class="f-group c2 half"><label>Cuota Juvenil (€)</label><input id="tr-juv" type="number" step="0.01" value="${activeTariff.club_rates.Juvenil}"></div>
              <div class="f-group c2 half"><label>Cuota Infantil (€)</label><input id="tr-inf" type="number" step="0.01" value="${activeTariff.club_rates.Infantil}"></div>
              <div class="f-group c2 half"><label>Alta Socio Nuevo (€)</label><input id="tr-new" type="number" step="0.01" value="${activeTariff.club_rates.SocioNuevo}"></div>
              <div class="f-group c2 half"><label>Juvenil desde (años)</label><input id="tr-agej" type="number" value="${activeTariff.age_rules.juvenil_from}"></div>
              <div class="f-group c2 half"><label>Adulto desde (años)</label><input id="tr-agea" type="number" value="${activeTariff.age_rules.adulto_from}"></div>
            </div>

            <div class="adm-table-wrap" style="margin-bottom:.75rem">
              <table class="adm-table">
                <thead><tr><th>Modalidad (${activeTariff.year})</th><th class="r">Estado</th><th class="r">Pirineos</th><th class="r">Mundo</th><th class="r">FEDME</th></tr></thead>
                <tbody>
                  ${(Object.keys(MOD_LABELS) as FederationModalityId[])
                    .map((k) => {
                      const r = activeTariff.federation_rates.modalities[k];
                      return `<tr>
                        <td><b>${MOD_LABELS[k]}</b></td>
                        <td class="r"><input type="number" step="0.01" class="adm-in-sm" data-fr="${k}|estado" value="${r.estado}"></td>
                        <td class="r"><input type="number" step="0.01" class="adm-in-sm" data-fr="${k}|pirineos" value="${r.pirineos}"></td>
                        <td class="r"><input type="number" step="0.01" class="adm-in-sm" data-fr="${k}|mundo" value="${r.mundo}"></td>
                        <td class="r"><input type="number" step="0.01" class="adm-in-sm" data-fr="${k}|fedme" value="${r.fedme}"></td>
                      </tr>`;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
            <button type="submit" class="btn-adm btn-adm--primary btn-adm--sm">Guardar tarifas ${activeTariff.year}</button>
          </form>
        </div>

        <!-- BLOQUE B: CONFIGURACIÓN BANCARIA SEPA & NUMERACIÓN -->
        <div class="adm-card-box" style="margin:0">
          <h3>Datos del Club (Remesas SEPA y Numeración)</h3>
          <form id="billingCfgForm">
            <div class="f-grid6">
              <div class="f-group c4"><label for="bc-name">Nombre Acreedor SEPA</label><input id="bc-name" type="text" value="${ctx.escapeHtml(club.club_name)}"></div>
              <div class="f-group c2"><label for="bc-nif">NIF / CIF</label><input id="bc-nif" type="text" value="${ctx.escapeHtml(club.nif)}"></div>
              <div class="f-group c4"><label for="bc-iban">IBAN del Club</label><input id="bc-iban" type="text" value="${ctx.escapeHtml(ibanFormat(club.iban))}"></div>
              <div class="f-group c2"><label for="bc-bic">BIC (opcional)</label><input id="bc-bic" type="text" value="${ctx.escapeHtml(club.bic)}"></div>
              <div class="f-group c4"><label for="bc-cred">Id. Acreedor SEPA</label><input id="bc-cred" type="text" value="${ctx.escapeHtml(club.creditor_id)}"></div>
              <div class="f-group c2" style="justify-content:flex-end"><button type="button" id="bcCalcCredBtn" class="btn-adm btn-adm--edit btn-adm--sm">Calcular NIF</button></div>
              <div class="f-group c3"><label for="bc-lastnum">Último nº socio asignado</label><input id="bc-lastnum" type="number" value="${Math.max(club.last_member_number, maxMemberNum(store.members))}"></div>
              <div class="f-group c3"><label for="bc-firsty">Primer año temporada</label><input id="bc-firsty" type="number" value="${club.first_season_year}"></div>
              <div class="f-group c6"><label class="adm-chk"><input id="bc-mask" type="checkbox" ${club.mask_iban_on_exports ? 'checked' : ''}><span>Ocultar IBAN completo en PDF y listados exportados</span></label></div>
            </div>
            <button type="submit" class="btn-adm btn-adm--dark btn-adm--sm">Guardar configuración SEPA</button>
          </form>
        </div>
      </div>

      <!-- BLOQUE C: ASISTENTE DE IMPORTACIÓN Y COPIA COMPLETA -->
      <div class="adm-card-box" style="margin-top:1.2rem">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.6rem;margin-bottom:.85rem">
          <div>
            <h3 style="margin:0">Importar Socios y Cuotas (Excel, CSV o Volcado MySQL .sql)</h3>
            <p style="font-size:.84rem;color:var(--muted)">Detecta columnas automáticamente, reconstruye cuentas antiguas CCC → IBAN y previsualiza avisos antes de guardar.</p>
          </div>
          <div style="display:flex;gap:.5rem;flex-wrap:wrap">
            <button type="button" id="impTplBtn" class="btn-adm btn-adm--edit btn-adm--sm">📄 Plantilla Excel vacía</button>
            <button type="button" id="impFullBackupBtn" class="btn-adm btn-adm--primary btn-adm--sm">💾 Descargar copia completa Excel</button>
          </div>
        </div>
        <div id="impWizardBox"></div>
      </div>`;

    document.getElementById('tYearSel')!.onchange = (e) => {
      tariffEditYear = Number((e.target as HTMLSelectElement).value);
      renderTariffsAndImportPanel();
    };
    document.getElementById('tDupBtn')!.onclick = () => {
      const s = ctx.getStore();
      const maxY = Math.max(...s.seasonTariffs.map((t) => t.year));
      const newY = maxY + 1;
      const copy = structuredClone(activeTariff);
      copy.year = newY;
      s.seasonTariffs.push(copy);
      tariffEditYear = newY;
      ctx.saveAndRefresh(s, `Temporada ${newY} creada a partir de ${activeTariff.year}`);
    };
    document.getElementById('tariffForm')!.onsubmit = (e) => {
      e.preventDefault();
      const s = ctx.getStore();
      const target = s.seasonTariffs.find((t) => t.year === tariffEditYear)!;
      target.club_rates.Adulto = Number((document.getElementById('tr-adu') as HTMLInputElement).value || 0);
      target.club_rates.Juvenil = Number((document.getElementById('tr-juv') as HTMLInputElement).value || 0);
      target.club_rates.Infantil = Number((document.getElementById('tr-inf') as HTMLInputElement).value || 0);
      target.club_rates.SocioNuevo = Number((document.getElementById('tr-new') as HTMLInputElement).value || 0);
      target.age_rules.juvenil_from = Number((document.getElementById('tr-agej') as HTMLInputElement).value || 14);
      target.age_rules.adulto_from = Number((document.getElementById('tr-agea') as HTMLInputElement).value || 18);
      root.querySelectorAll<HTMLInputElement>('[data-fr]').forEach((inp) => {
        const [mod, key] = inp.dataset.fr!.split('|') as [FederationModalityId, 'estado' | 'pirineos' | 'mundo' | 'fedme'];
        target.federation_rates.modalities[mod][key] = Number(inp.value || 0);
      });
      ctx.saveAndRefresh(s, `Tarifario ${target.year} actualizado`);
    };

    document.getElementById('bcCalcCredBtn')!.onclick = () => {
      const nif = (document.getElementById('bc-nif') as HTMLInputElement).value;
      if (!nif.trim()) return ctx.showToast('Escribe primero el NIF del club', { bad: true });
      (document.getElementById('bc-cred') as HTMLInputElement).value = creditorId(nif);
    };
    document.getElementById('billingCfgForm')!.onsubmit = (e) => {
      e.preventDefault();
      const s = ctx.getStore();
      const ib = ibanCompact((document.getElementById('bc-iban') as HTMLInputElement).value);
      if (ib && !ibanValid(ib)) {
        ctx.showToast('El IBAN del club no es válido', { bad: true });
        return;
      }
      s.billingSettings = {
        ...s.billingSettings,
        club_name: (document.getElementById('bc-name') as HTMLInputElement).value.trim(),
        nif: ibanCompact((document.getElementById('bc-nif') as HTMLInputElement).value),
        iban: ib,
        bic: ibanCompact((document.getElementById('bc-bic') as HTMLInputElement).value),
        creditor_id: ibanCompact((document.getElementById('bc-cred') as HTMLInputElement).value),
        last_member_number: Math.max(
          maxMemberNum(s.members),
          Number((document.getElementById('bc-lastnum') as HTMLInputElement).value || 0)
        ),
        first_season_year: Number((document.getElementById('bc-firsty') as HTMLInputElement).value || 1997),
        mask_iban_on_exports: (document.getElementById('bc-mask') as HTMLInputElement).checked
      };
      ctx.saveAndRefresh(s, 'Configuración SEPA y numeración guardada');
    };

    document.getElementById('impTplBtn')!.onclick = () => {
      const headers = [...MEMBER_FIELDS.map((f) => f.l), `Cuota ${ctx.getSelectedSeason() - 1}`, `Cuota ${ctx.getSelectedSeason()}`];
      const notes = [
        ['Instrucciones para rellenar la plantilla'],
        ['Fechas: dd/mm/aaaa. Género: Masculino / Femenino / Otro.'],
        ['Cuota AAAA: pon Sí (o fecha dd/mm/aaaa) si está pagada; vacío si está pendiente.'],
        ['Si la columna de cuenta viene partida (entidad/oficina/DC/cuenta), se convierte sola a IBAN.']
      ];
      saveBlob('BMT_Plantilla_Importacion_Socios.xlsx', xlsxBlob([['Socios', [headers]], ['Instrucciones', notes]]));
      ctx.showToast('Plantilla Excel descargada');
    };

    document.getElementById('impFullBackupBtn')!.onclick = () => exportMembersXlsx(store.members, true);

    renderImportWizard();
  }

  function renderImportWizard() {
    const box = document.getElementById('impWizardBox');
    if (!box) return;

    if (!impState) {
      box.innerHTML = `
        <label class="adm-drop" id="impDropZone">
          <b>Arrastra aquí el archivo (.xlsx, .xls, .csv o .sql de MySQL) o haz clic para elegirlo</b>
          <span class="f-hint">Podrás revisar el mapeo de columnas y la vista previa antes de aplicar ningún cambio.</span>
          <input id="impFileIn" type="file" accept=".xlsx,.xls,.csv,.sql,.txt" hidden>
        </label>`;
      const drop = document.getElementById('impDropZone')!;
      const fileIn = document.getElementById('impFileIn') as HTMLInputElement;
      const handleFile = async (f: File) => {
        try {
          const res = await readTabularFile(f);
          if (!res.sources.length) {
            ctx.showToast('No se encontraron tablas con columnas válidas en ese archivo', { bad: true });
            return;
          }
          const src = res.sources[0];
          const pm = guessPayMapping(src.headers);
          const sm = guessMemberMapping(src.headers);
          const socioScore = sm.filter((x) => ['first_name', 'last_name_1', 'dni', 'email'].includes(x)).length;
          const tipo = socioScore === 0 && pm.includes('numero') && (pm.includes('anio') || pm.includes('fecha')) ? 'pagos' : 'socios';
          impState = {
            file: f.name,
            kind: res.kind,
            sources: res.sources,
            srcIdx: 0,
            tipo,
            mapping: tipo === 'pagos' ? pm : sm,
            modo: 'fusionar'
          };
          renderImportWizard();
        } catch (err: any) {
          ctx.showToast(err?.message || 'Error al leer el archivo', { bad: true });
        }
      };
      fileIn.onchange = () => {
        if (fileIn.files?.[0]) handleFile(fileIn.files[0]);
      };
      drop.ondragover = (e) => {
        e.preventDefault();
        drop.classList.add('over');
      };
      drop.ondragleave = () => drop.classList.remove('over');
      drop.ondrop = (e) => {
        e.preventDefault();
        drop.classList.remove('over');
        if (e.dataTransfer?.files[0]) handleFile(e.dataTransfer.files[0]);
      };
      return;
    }

    const src = impState.sources[impState.srcIdx];
    const targetOptsSocios = () => {
      let opts = `<option value="">— No importar —</option><optgroup label="Ficha de socio">${MEMBER_FIELDS.map(
        (f) => `<option value="${f.k}">${ctx.escapeHtml(f.l)}</option>`
      ).join('')}<option value="ccc">Parte de cuenta (entidad/oficina/DC/cuenta)</option></optgroup><optgroup label="Cuotas por año">`;
      for (let y = new Date().getFullYear() + 1; y >= 1970; y--) opts += `<option value="cuota:${y}">Cuota ${y}</option>`;
      return opts + '</optgroup>';
    };
    const targetOptsPagos = () =>
      `<option value="">— No importar —</option><option value="numero">Nº de socio</option><option value="anio">Año cuota</option><option value="fecha">Fecha pago</option><option value="importe">Importe</option><option value="pagado">Pagado (sí/no)</option>`;

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.75rem;flex-wrap:wrap;gap:.5rem">
        <b>Archivo: ${ctx.escapeHtml(impState.file)} (${impState.kind.toUpperCase()})</b>
        <button type="button" id="impCancelBtn" class="btn-adm btn-adm--edit btn-adm--sm">Cancelar</button>
      </div>
      <div class="f-grid2" style="margin-bottom:.75rem">
        ${
          impState.sources.length > 1
            ? `<div class="f-group"><label>${impState.kind === 'sql' ? 'Tabla SQL' : 'Hoja Excel'}</label><select id="impSrcSel">${impState.sources
                .map((s, i) => `<option value="${i}" ${i === impState!.srcIdx ? 'selected' : ''}>${ctx.escapeHtml(s.name)} (${s.rows.length} filas)</option>`)
                .join('')}</select></div>`
            : ''
        }
        <div class="f-group">
          <label>Tipo de contenido</label>
          <select id="impTipoSel">
            <option value="socios" ${impState.tipo === 'socios' ? 'selected' : ''}>Socios (1 fila por socio + cuotas por columna)</option>
            <option value="pagos" ${impState.tipo === 'pagos' ? 'selected' : ''}>Pagos de cuotas (1 fila por socio y año)</option>
          </select>
        </div>
      </div>

      <div class="adm-table-wrap" style="max-height:280px;overflow:auto;margin-bottom:.85rem">
        <table class="adm-table">
          <thead><tr><th>Columna del archivo</th><th>Ejemplos</th><th>Guardar como</th></tr></thead>
          <tbody>
            ${src.headers
              .map((h, i) => {
                const samples = src.rows
                  .map((r) => r[i])
                  .filter((v) => v != null && v !== '')
                  .slice(0, 3)
                  .join(' · ');
                return `<tr><td><b>${ctx.escapeHtml(h)}</b></td><td><small>${ctx.escapeHtml(samples.slice(0, 48))}</small></td>
                  <td><select class="adm-select js-imp-map" data-ci="${i}">${
                  impState!.tipo === 'pagos' ? targetOptsPagos() : targetOptsSocios()
                }</select></td></tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
      <div id="impDryRunBox"></div>`;

    box.querySelectorAll<HTMLSelectElement>('.js-imp-map').forEach((sel) => {
      sel.value = impState!.mapping[Number(sel.dataset.ci)] || '';
      sel.onchange = () => {
        impState!.mapping[Number(sel.dataset.ci)] = sel.value;
        drawDryRun();
      };
    });

    document.getElementById('impCancelBtn')!.onclick = () => {
      impState = null;
      renderImportWizard();
    };
    document.getElementById('impSrcSel')?.addEventListener('change', (e) => {
      impState!.srcIdx = Number((e.target as HTMLSelectElement).value);
      const s = impState!.sources[impState!.srcIdx];
      impState!.mapping = impState!.tipo === 'pagos' ? guessPayMapping(s.headers) : guessMemberMapping(s.headers);
      renderImportWizard();
    });
    document.getElementById('impTipoSel')!.onchange = (e) => {
      impState!.tipo = (e.target as HTMLSelectElement).value as 'socios' | 'pagos';
      const s = impState!.sources[impState!.srcIdx];
      impState!.mapping = impState!.tipo === 'pagos' ? guessPayMapping(s.headers) : guessMemberMapping(s.headers);
      renderImportWizard();
    };

    function drawDryRun() {
      const dry = document.getElementById('impDryRunBox')!;
      const store = ctx.getStore();
      if (impState!.tipo === 'pagos') {
        const pays = rowsToPayments(src.rows, impState!.mapping);
        const byNum = new Map(store.members.map((m) => [m.member_number, m]));
        const validPays = pays.filter((p) => byNum.has(p.member_number));
        dry.innerHTML = `
          <div class="adm-notice ok">Detectados <b>${validPays.length}</b> pagos asociables a socios existentes (${pays.length - validPays.length} números no encontrados).</div>
          <button type="button" id="impExecPaysBtn" class="btn-adm btn-adm--primary" ${validPays.length ? '' : 'disabled'}>Importar ${validPays.length} pagos</button>`;
        document.getElementById('impExecPaysBtn')?.addEventListener('click', () => {
          const s = ctx.getStore();
          const mapN = new Map(s.members.map((m) => [m.member_number, m]));
          let added = 0;
          for (const p of validPays) {
            const mem = mapN.get(p.member_number);
            if (!mem) continue;
            const tY = resolveTariff(s.seasonTariffs, p.year);
            const idx = s.memberDues.findIndex((d) => d.member_id === mem.id && d.year === p.year);
            const rec: MemberDueRecord = {
              id: `due-${mem.id}-${p.year}`,
              member_id: mem.id,
              year: p.year,
              status: 'paid',
              amount_eur: p.amount_eur ?? clubFeeFor(mem, p.year, tY),
              category_snapshot: categoryFor(mem, p.year, tY),
              paid_at: p.paid_at,
              payment_method: 'legacy'
            };
            if (idx >= 0) s.memberDues[idx] = rec;
            else s.memberDues.push(rec);
            added++;
          }
          impState = null;
          ctx.saveAndRefresh(s, `Importados ${added} pagos históricos`);
        });
        return;
      }

      const { members: parsed, warnings } = rowsToMembers(src.rows, impState!.mapping, { domiciliarConIban: true });
      const existingNums = new Set(store.members.map((m) => m.member_number));
      const updates = parsed.filter((p) => p.member.member_number != null && existingNums.has(p.member.member_number)).length;
      dry.innerHTML = `
        <div class="adm-notice ok">Vista previa: <b>${parsed.length}</b> socios en el archivo (${parsed.length - updates} nuevos · ${updates} ya existen y se actualizarían).</div>
        ${
          warnings.length
            ? `<details style="margin-bottom:.75rem"><summary style="cursor:pointer;color:var(--warn);font-weight:700">${warnings.length} avisos de validación</summary><ul class="f-hint">${warnings
                .slice(0, 40)
                .map((w) => `<li>${ctx.escapeHtml(w)}</li>`)
                .join('')}</ul></details>`
            : ''
        }
        <div style="display:flex;gap:1rem;flex-wrap:wrap;margin-bottom:.75rem">
          <label class="adm-chk"><input type="radio" name="impM" value="fusionar" ${impState!.modo === 'fusionar' ? 'checked' : ''}><span>Añadir y actualizar por Nº de socio</span></label>
          <label class="adm-chk"><input type="radio" name="impM" value="reemplazar" ${impState!.modo === 'reemplazar' ? 'checked' : ''}><span>Reemplazar todo el censo actual</span></label>
        </div>
        <button type="button" id="impExecMembersBtn" class="btn-adm btn-adm--primary" ${parsed.length ? '' : 'disabled'}>Ejecutar importación (${parsed.length} socios)</button>`;

      dry.querySelectorAll<HTMLInputElement>('input[name="impM"]').forEach((r) => {
        r.onchange = () => {
          impState!.modo = r.value as 'fusionar' | 'reemplazar';
        };
      });

      document.getElementById('impExecMembersBtn')?.addEventListener('click', () => {
        if (impState!.modo === 'reemplazar' && !confirm('Se sustituirán todos los socios actuales por los del archivo. ¿Continuar?')) {
          return;
        }
        const s = ctx.getStore();
        if (impState!.modo === 'reemplazar') {
          s.members = [];
          s.memberDues = [];
        }
        let nextNum =
          Math.max(
            impState!.modo === 'reemplazar' ? 0 : s.billingSettings.last_member_number,
            maxMemberNum(s.members),
            ...parsed.map((p) => p.member.member_number || 0)
          ) + 1;

        let added = 0;
        let updated = 0;
        for (const item of parsed) {
          const incoming = item.member;
          if (incoming.member_number == null) incoming.member_number = nextNum++;
          const ex = s.members.find((x) => x.member_number === incoming.member_number);
          let targetId: string;
          if (ex) {
            for (const f of MEMBER_FIELDS) {
              if (f.k === 'member_number') continue;
              const v = incoming[f.k];
              if (typeof v === 'boolean' || (v !== '' && v != null)) (ex as any)[f.k] = v;
            }
            targetId = ex.id;
            updated++;
          } else {
            incoming.id = `mem-${incoming.member_number}`;
            s.members.push(incoming);
            targetId = incoming.id;
            added++;
          }

          const targetMem = s.members.find((x) => x.id === targetId)!;
          for (const [yrStr, pay] of Object.entries(item.cuotas)) {
            const yr = Number(yrStr);
            const tY = resolveTariff(s.seasonTariffs, yr);
            const dIdx = s.memberDues.findIndex((d) => d.member_id === targetId && d.year === yr);
            const rec: MemberDueRecord = {
              id: `due-${targetId}-${yr}`,
              member_id: targetId,
              year: yr,
              status: 'paid',
              amount_eur: pay.amount_eur ?? clubFeeFor(targetMem, yr, tY),
              category_snapshot: categoryFor(targetMem, yr, tY),
              paid_at: pay.paid_at,
              payment_method: 'legacy'
            };
            if (dIdx >= 0) s.memberDues[dIdx] = rec;
            else s.memberDues.push(rec);
          }
        }
        s.billingSettings.last_member_number = Math.max(s.billingSettings.last_member_number, maxMemberNum(s.members));
        impState = null;
        ctx.saveAndRefresh(s, `Importación completada: ${added} socios nuevos y ${updated} actualizados`);
      });
    }

    drawDryRun();
  }

  function renderAll() {
    renderMembersPanel();
    renderDuesAndSepaPanel();
    renderFederationPanel();
    renderTariffsAndImportPanel();
  }

  return {
    renderAll,
    openMemberDrawer,
    openFederationModal,
    yearStats
  };
}
