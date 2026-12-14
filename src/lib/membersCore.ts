// Lógica pura de dominio: Socios, Tarifario por Temporada, Remesas SEPA, Licencias Federativas e Importación.
// Sin dependencias del DOM para poder probarse directamente en Node o en navegador.

export type MemberCategory = 'Adulto' | 'Juvenil' | 'Infantil';
export type MemberGender = '' | 'Masculino' | 'Femenino' | 'Otro';
export type DueStatus = 'paid' | 'pending' | 'returned' | 'exempt';
export type PaymentMethod = 'remesa' | 'efectivo' | 'transferencia' | 'manual' | 'legacy';

export type FederationModalityId =
  | 't_recreativa'
  | 'infantil'
  | 'juvenil'
  | 'adulto'
  | 'beneficiario'
  | 'mayor65'
  | 'beneficiario65';

export type FederationScopeId = 'estado' | 'pirineos' | 'mundo';
export type FederationAddonId = 'esqui_alpino' | 'snow' | 'btt' | 'expediciones';
export type FederationProcedureId = 'ampliacion' | 'duplicado';
export type FederationStatus = 'requested' | 'paid' | 'processed_emf' | 'delivered';

export interface MemberItem {
  id: string;
  member_number: number | null;
  first_name: string;
  last_name_1: string;
  last_name_2: string;
  dni: string;
  birth_date: string; // YYYY-MM-DD
  gender: MemberGender;
  address: string;
  postal_code: string;
  city: string;
  province: string;
  phone: string;
  mobile: string;
  email: string;
  basauri_kirolak_pass: boolean;
  join_date: string; // YYYY-MM-DD
  leave_date: string; // YYYY-MM-DD | ''
  category_manual: boolean;
  category: MemberCategory | '';
  direct_debit: boolean;
  iban: string;
  account_holder: string;
  mandate_ref: string;
  mandate_date: string; // YYYY-MM-DD
  notes: string;
  legacy_data?: Record<string, unknown>;
}

export interface MemberDueRecord {
  id: string;
  member_id: string;
  year: number;
  status: DueStatus;
  amount_eur: number;
  category_snapshot: string;
  is_new_member?: boolean;
  paid_at: string;
  payment_method: PaymentMethod;
  remittance_id?: string | null;
  return_reason?: string;
  notes?: string;
}

export interface ModalityRateRow {
  estado: number;
  estado_beneficiario?: number;
  pirineos: number;
  pirineos_beneficiario?: number;
  mundo: number;
  mundo_beneficiario?: number;
  fedme: number;
  club_category: MemberCategory;
}

export interface SeasonTariff {
  year: number;
  club_rates: {
    Adulto: number;
    Juvenil: number;
    Infantil: number;
    SocioNuevo: number;
    Exento?: number;
  };
  age_rules: {
    juvenil_from: number;
    adulto_from: number;
  };
  federation_rates: {
    modalities: Record<FederationModalityId, ModalityRateRow>;
    addons: Record<FederationAddonId, number>;
    procedures: Record<FederationProcedureId, number>;
  };
}

export interface SepaRemittanceRecord {
  id: string;
  year: number;
  collection_date: string;
  concept: string;
  receipts_count: number;
  total_eur: number;
  status: 'generated' | 'undone';
  items_snapshot: {
    member_id: string;
    member_number: number;
    name: string;
    iban: string;
    mandate_ref: string;
    mandate_date: string;
    amount_eur: number;
  }[];
  created_at: string;
}

export interface ClubBillingSettings {
  club_name: string;
  nif: string;
  address: string;
  email: string;
  iban: string;
  bic: string;
  creditor_id: string;
  last_member_number: number;
  first_season_year: number;
  mask_iban_on_exports: boolean;
}

export interface FederationAmendment {
  id: string;
  type: FederationProcedureId;
  description: string;
  fee_eur: number;
  date: string;
}

export interface FederationItem {
  id: string;
  member_id: string;
  year: number;
  order_number: number;
  is_new_member: boolean;
  basauri_kirolak_pass: boolean;
  modality: FederationModalityId;
  is_beneficiary_minor: boolean;
  scope: FederationScopeId;
  fedme: boolean;
  addons: FederationAddonId[];
  club_fee_eur: number;
  federation_fee_eur: number;
  total_eur: number;
  status: FederationStatus;
  paid_at: string;
  payment_method: PaymentMethod;
  guardian_signature_required: boolean;
  amendments: FederationAmendment[];
  notes: string;
  created_at: string;
}

export interface MemberFilterState {
  q: string;
  num: string;
  estado: '' | 'activos' | 'bajas';
  categoria: '' | MemberCategory;
  genero: '' | Exclude<MemberGender, ''>;
  domiciliado: '' | 'si' | 'no';
  cuota: '' | 'pagada' | 'pendiente' | 'devuelta';
  edadMin: string;
  edadMax: string;
  altaDesde: string;
  altaHasta: string;
  email: '' | 'con' | 'sin';
}

export const MEMBER_CATS: MemberCategory[] = ['Adulto', 'Juvenil', 'Infantil'];
export const MEMBER_GENDERS: Exclude<MemberGender, ''>[] = ['Masculino', 'Femenino', 'Otro'];

export interface FieldDescriptor {
  k: keyof MemberItem;
  l: string;
  date?: boolean;
}

export const MEMBER_FIELDS: FieldDescriptor[] = [
  { k: 'member_number', l: 'Nº de socio' },
  { k: 'first_name', l: 'Nombre' },
  { k: 'last_name_1', l: 'Apellido 1' },
  { k: 'last_name_2', l: 'Apellido 2' },
  { k: 'dni', l: 'DNI / NIE' },
  { k: 'birth_date', l: 'Fecha de nacimiento', date: true },
  { k: 'gender', l: 'Género' },
  { k: 'address', l: 'Dirección' },
  { k: 'postal_code', l: 'Código postal' },
  { k: 'city', l: 'Localidad' },
  { k: 'province', l: 'Provincia' },
  { k: 'phone', l: 'Teléfono' },
  { k: 'mobile', l: 'Móvil' },
  { k: 'email', l: 'Correo electrónico' },
  { k: 'basauri_kirolak_pass', l: 'Abono Basauri Kirolak' },
  { k: 'join_date', l: 'Fecha de alta', date: true },
  { k: 'leave_date', l: 'Fecha de baja', date: true },
  { k: 'category', l: 'Categoría' },
  { k: 'direct_debit', l: 'Domiciliado' },
  { k: 'iban', l: 'IBAN' },
  { k: 'account_holder', l: 'Titular de la cuenta' },
  { k: 'mandate_ref', l: 'Referencia mandato SEPA' },
  { k: 'mandate_date', l: 'Fecha firma mandato', date: true },
  { k: 'notes', l: 'Nota' }
];
const FIELD_BY_KEY = Object.fromEntries(MEMBER_FIELDS.map((f) => [f.k, f]));

/* ---------- utilidades texto y fechas ---------- */
export const strip = (s: unknown): string =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

export const norm = (s: unknown): string =>
  strip(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const clean = (v: unknown): string => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
export const pad = (n: number | string, w = 2): string => String(n).padStart(w, '0');
export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export function isoFromParts(y: number | string, m: number | string, d: number | string): string {
  let yn = +y;
  const mn = +m;
  const dn = +d;
  if (yn < 100) yn += yn > 30 ? 1900 : 2000;
  if (!(yn > 1850 && yn < 2200 && mn >= 1 && mn <= 12 && dn >= 1 && dn <= 31)) return '';
  const dt = new Date(Date.UTC(yn, mn - 1, dn));
  if (dt.getUTCMonth() !== mn - 1) return '';
  return `${yn}-${pad(mn)}-${pad(dn)}`;
}

export function parseDate(v: unknown): string {
  if (v == null || v === '') return '';
  if (v instanceof Date && !isNaN(v.getTime())) {
    const t = new Date(v.getTime() + 60000);
    return isoFromParts(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  if (typeof v === 'number' && v > 1000 && v < 80000) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return isoFromParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  const s = String(v).trim();
  if (!s || /^0{4}-0{2}-0{2}/.test(s)) return '';
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return isoFromParts(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) return isoFromParts(m[3], m[2], m[1]);
  if (/^\d{5}(\.\d+)?$/.test(s)) return parseDate(+s);
  return '';
}

export const fmtDate = (iso: string): string =>
  iso && iso.length >= 10 ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '';

export const todayISO = (): string => {
  const d = new Date();
  return isoFromParts(d.getFullYear(), d.getMonth() + 1, d.getDate());
};

export function ageAt(birthISO: string, refISO?: string): number | null {
  if (!birthISO) return null;
  const ref = refISO || todayISO();
  let a = +ref.slice(0, 4) - +birthISO.slice(0, 4);
  if (ref.slice(5) < birthISO.slice(5)) a--;
  return a;
}

/* ---------- DNI, email, IBAN & SEPA ---------- */
export function dniValid(s: string): boolean {
  const v = ibanCompact(s);
  if (!v) return true;
  const m = v.match(/^([XYZ]?)(\d{7,8})([A-Z])$/);
  if (!m) return false;
  const prefix = m[1] === 'X' ? '0' : m[1] === 'Y' ? '1' : m[1] === 'Z' ? '2' : '';
  const n = +(prefix + m[2]);
  return 'TRWAGMYFPDXBNJZSQVHLCKE'[n % 23] === m[3];
}

export const emailOk = (e: string): boolean => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || '').trim());

function mod97(str: string): number {
  let r = 0;
  for (const ch of str) {
    const v = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v) r = (r * 10 + +d) % 97;
  }
  return r;
}

export const ibanCompact = (s: unknown): string =>
  String(s || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

export function ibanValid(s: string): boolean {
  const i = ibanCompact(s);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(i)) return false;
  if (i.startsWith('ES') && i.length !== 24) return false;
  return mod97(i.slice(4) + i.slice(0, 4)) === 1;
}

export const ibanFormat = (s: string): string =>
  ibanCompact(s)
    .replace(/(.{4})/g, '$1 ')
    .trim();

export const maskIban = (s: string): string => {
  const c = ibanCompact(s);
  return c ? `${c.slice(0, 4)} **** **** **** ${c.slice(-4)}` : '';
};

export function cccToIban(ccc: string): string {
  const c = String(ccc).replace(/\D/g, '');
  if (c.length !== 20) return '';
  const chk = 98 - mod97(c + 'ES00');
  return 'ES' + pad(chk) + c;
}

export function accountToIban(raw: string): string {
  const c = ibanCompact(raw);
  if (!c) return '';
  if (/^\d{20}$/.test(c)) return cccToIban(c);
  return c;
}

export function creditorId(nif: string, suffix = '000'): string {
  const n = ibanCompact(nif);
  if (!n) return '';
  const chk = 98 - mod97(n + 'ES00');
  return 'ES' + pad(chk) + pad(suffix, 3) + n;
}

/* ---------- tarifas y categorías ---------- */
export function resolveTariff(tariffs: SeasonTariff[], year: number): SeasonTariff {
  const sorted = [...tariffs].sort((a, b) => a.year - b.year);
  const exact = sorted.find((t) => t.year === year);
  if (exact) return exact;
  const prev = sorted.filter((t) => t.year <= year).pop();
  if (prev) return prev;
  if (sorted.length) return sorted[0];
  throw new Error('No hay tarifas configuradas');
}

export function categoryFor(m: Pick<MemberItem, 'category_manual' | 'category' | 'birth_date'>, year: number, tariff: SeasonTariff): MemberCategory {
  if (m.category_manual && m.category) return m.category;
  if (!m.birth_date) return m.category || 'Adulto';
  const edad = year - +m.birth_date.slice(0, 4);
  const rules = tariff.age_rules || { juvenil_from: 14, adulto_from: 18 };
  if (edad >= rules.adulto_from) return 'Adulto';
  if (edad >= rules.juvenil_from) return 'Juvenil';
  return 'Infantil';
}

export function clubFeeFor(
  m: Pick<MemberItem, 'category_manual' | 'category' | 'birth_date'>,
  year: number,
  tariff: SeasonTariff,
  isNewMember = false
): number {
  if (isNewMember) {
    return tariff.club_rates.SocioNuevo ?? 22;
  }
  const cat = categoryFor(m, year, tariff);
  return tariff.club_rates[cat] ?? 0;
}

export interface FederationCalcInput {
  modality: FederationModalityId;
  isBeneficiaryMinor: boolean;
  scope: FederationScopeId;
  fedme: boolean;
  addons: FederationAddonId[];
  isNewMember: boolean;
  includeClubFee?: boolean;
  extraProcedures?: FederationProcedureId[];
  birthDate?: string;
  year: number;
}

export interface FederationBreakdown {
  baseLicenseFee: number;
  fedmeFee: number;
  addonsFee: number;
  proceduresFee: number;
  federationFee: number;
  clubFee: number;
  total: number;
  guardianRequired: boolean;
  beneficiaryApplies: boolean;
}

export function calculateFederationBreakdown(input: FederationCalcInput, tariff: SeasonTariff): FederationBreakdown {
  const modRow = tariff.federation_rates.modalities[input.modality];
  const canBeneficiaryMinor =
    (input.modality === 't_recreativa' || input.modality === 'infantil' || input.modality === 'juvenil') &&
    input.isBeneficiaryMinor;

  const benKey = `${input.scope}_beneficiario` as keyof ModalityRateRow;
  const rawBase =
    canBeneficiaryMinor && typeof modRow[benKey] === 'number'
      ? (modRow[benKey] as number)
      : (modRow[input.scope] as number);

  const baseLicenseFee = round2(rawBase || 0);
  const fedmeFee = input.fedme ? round2(modRow.fedme || 0) : 0;
  const addonsFee = round2(
    (input.addons || []).reduce((acc, a) => acc + (tariff.federation_rates.addons[a] || 0), 0)
  );
  const proceduresFee = round2(
    (input.extraProcedures || []).reduce((acc, p) => acc + (tariff.federation_rates.procedures[p] || 0), 0)
  );
  const federationFee = round2(baseLicenseFee + fedmeFee + addonsFee + proceduresFee);

  let clubFee = 0;
  if (input.includeClubFee !== false) {
    clubFee = input.isNewMember
      ? round2(tariff.club_rates.SocioNuevo ?? 22)
      : round2(tariff.club_rates[modRow.club_category] ?? 0);
  }

  const birthYear = input.birthDate ? +input.birthDate.slice(0, 4) : null;
  const minorByAge = birthYear !== null && input.year - birthYear < 18;
  const guardianRequired =
    input.modality === 't_recreativa' || input.modality === 'infantil' || input.modality === 'juvenil' || minorByAge;

  return {
    baseLicenseFee,
    fedmeFee,
    addonsFee,
    proceduresFee,
    federationFee,
    clubFee,
    total: round2(federationFee + clubFee),
    guardianRequired,
    beneficiaryApplies:
      input.modality === 't_recreativa' || input.modality === 'infantil' || input.modality === 'juvenil'
  };
}

/* ---------- estado socio y filtros ---------- */
export const fullName = (m: Pick<MemberItem, 'first_name' | 'last_name_1' | 'last_name_2'>): string =>
  [m.first_name, m.last_name_1, m.last_name_2].filter(Boolean).join(' ');

export const sortName = (m: Pick<MemberItem, 'first_name' | 'last_name_1' | 'last_name_2'>): string =>
  [m.last_name_1, m.last_name_2].filter(Boolean).join(' ') + (m.first_name ? ', ' + m.first_name : '');

export const isActive = (m: Pick<MemberItem, 'leave_date'>, refISO?: string): boolean =>
  !m.leave_date || m.leave_date > (refISO || todayISO());

export const activeInYear = (m: Pick<MemberItem, 'join_date' | 'leave_date'>, y: number): boolean =>
  (!m.join_date || +m.join_date.slice(0, 4) <= y) && (!m.leave_date || +m.leave_date.slice(0, 4) >= y);

export function parseNumFilter(s: string): ((n: number | null) => boolean) | null {
  const v = String(s || '').replace(/\s+/g, '');
  if (!v) return null;
  if (/^\d+(,\d+)+$/.test(v)) {
    const set = new Set(v.split(',').map(Number));
    return (n) => n != null && set.has(n);
  }
  const m = v.match(/^(\d*)-(\d*)$/);
  if (m && (m[1] || m[2])) {
    const a = m[1] ? +m[1] : -Infinity;
    const b = m[2] ? +m[2] : Infinity;
    return (n) => n != null && n >= a && n <= b;
  }
  if (/^\d+$/.test(v)) return (n) => n === +v;
  return () => false;
}

export function blankMemberFilter(): MemberFilterState {
  return {
    q: '',
    num: '',
    estado: 'activos',
    categoria: '',
    genero: '',
    domiciliado: '',
    cuota: '',
    edadMin: '',
    edadMax: '',
    altaDesde: '',
    altaHasta: '',
    email: ''
  };
}

export function matchesMemberFilter(
  m: MemberItem,
  f: MemberFilterState,
  year: number,
  tariff: SeasonTariff,
  dueByMemberId: Map<string, MemberDueRecord>
): boolean {
  if (f.estado === 'activos' && !isActive(m)) return false;
  if (f.estado === 'bajas' && isActive(m)) return false;
  if (f.categoria && categoryFor(m, year, tariff) !== f.categoria) return false;
  if (f.genero && m.gender !== f.genero) return false;
  if (f.domiciliado === 'si' && !m.direct_debit) return false;
  if (f.domiciliado === 'no' && m.direct_debit) return false;

  const due = dueByMemberId.get(m.id);
  const isPaid = due?.status === 'paid' || due?.status === 'exempt';
  const isReturned = due?.status === 'returned';
  if (f.cuota === 'pagada' && !isPaid) return false;
  if (f.cuota === 'devuelta' && !isReturned) return false;
  if (f.cuota === 'pendiente' && (isPaid || !activeInYear(m, year))) return false;

  if (f.edadMin !== '') {
    const a = ageAt(m.birth_date);
    if (a == null || a < +f.edadMin) return false;
  }
  if (f.edadMax !== '') {
    const a = ageAt(m.birth_date);
    if (a == null || a > +f.edadMax) return false;
  }
  if (f.altaDesde && (!m.join_date || +m.join_date.slice(0, 4) < +f.altaDesde)) return false;
  if (f.altaHasta && (!m.join_date || +m.join_date.slice(0, 4) > +f.altaHasta)) return false;
  if (f.email === 'con' && !emailOk(m.email)) return false;
  if (f.email === 'sin' && emailOk(m.email)) return false;

  const nfil = parseNumFilter(f.num);
  if (nfil && !nfil(m.member_number)) return false;

  if (f.q) {
    const hay = norm(
      [m.member_number, m.first_name, m.last_name_1, m.last_name_2, m.dni, m.email, m.city, m.phone, m.mobile, m.notes].join(
        ' '
      )
    );
    if (!norm(f.q).split(' ').every((w) => hay.includes(w))) return false;
  }
  return true;
}

/* ---------- SEPA pain.008.001.02 ---------- */
const xmlEsc = (s: unknown): string =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export const sepaText = (s: string, max: number): string =>
  strip(s)
    .replace(/[^A-Za-z0-9 /\-?:().,'+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

export interface SepaXmlInput {
  club: { nombre: string; iban: string; bic?: string; acreedorId: string };
  items: {
    e2e: string;
    importe: number;
    mandatoRef: string;
    mandatoFecha: string;
    nombre: string;
    iban: string;
    concepto?: string;
  }[];
  fechaCobro: string;
  concepto: string;
  msgId: string;
  now?: Date;
}

export function buildSepaXml({ club, items, fechaCobro, concepto, msgId, now }: SepaXmlInput): string {
  const total = items.reduce((a, it) => a + Math.round(it.importe * 100), 0) / 100;
  const amt = (n: number) => n.toFixed(2);
  const creDt = (now || new Date()).toISOString().slice(0, 19);
  const agent = (bic?: string) =>
    bic ? `<FinInstnId><BIC>${xmlEsc(bic)}</BIC></FinInstnId>` : `<FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId>`;

  const tx = items
    .map(
      (it) => `
      <DrctDbtTxInf>
        <PmtId><EndToEndId>${xmlEsc(sepaText(it.e2e, 35))}</EndToEndId></PmtId>
        <InstdAmt Ccy="EUR">${amt(it.importe)}</InstdAmt>
        <DrctDbtTx><MndtRltdInf><MndtId>${xmlEsc(sepaText(it.mandatoRef, 35))}</MndtId><DtOfSgntr>${xmlEsc(
        it.mandatoFecha
      )}</DtOfSgntr></MndtRltdInf></DrctDbtTx>
        <DbtrAgt>${agent('')}</DbtrAgt>
        <Dbtr><Nm>${xmlEsc(sepaText(it.nombre, 70))}</Nm></Dbtr>
        <DbtrAcct><Id><IBAN>${ibanCompact(it.iban)}</IBAN></Id></DbtrAcct>
        <RmtInf><Ustrd>${xmlEsc(sepaText(it.concepto || concepto, 140))}</Ustrd></RmtInf>
      </DrctDbtTxInf>`
    )
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.008.001.02" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <CstmrDrctDbtInitn>
    <GrpHdr>
      <MsgId>${xmlEsc(sepaText(msgId, 35))}</MsgId>
      <CreDtTm>${creDt}</CreDtTm>
      <NbOfTxs>${items.length}</NbOfTxs>
      <CtrlSum>${amt(total)}</CtrlSum>
      <InitgPty><Nm>${xmlEsc(sepaText(club.nombre, 70))}</Nm><Id><OrgId><Othr><Id>${xmlEsc(
    club.acreedorId
  )}</Id></Othr></OrgId></Id></InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${xmlEsc(sepaText(msgId + '-1', 35))}</PmtInfId>
      <PmtMtd>DD</PmtMtd>
      <BtchBookg>true</BtchBookg>
      <NbOfTxs>${items.length}</NbOfTxs>
      <CtrlSum>${amt(total)}</CtrlSum>
      <PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl><LclInstrm><Cd>CORE</Cd></LclInstrm><SeqTp>RCUR</SeqTp></PmtTpInf>
      <ReqdColltnDt>${xmlEsc(fechaCobro)}</ReqdColltnDt>
      <Cdtr><Nm>${xmlEsc(sepaText(club.nombre, 70))}</Nm></Cdtr>
      <CdtrAcct><Id><IBAN>${ibanCompact(club.iban)}</IBAN></Id></CdtrAcct>
      <CdtrAgt>${agent(ibanCompact(club.bic))}</CdtrAgt>
      <ChrgBr>SLEV</ChrgBr>
      <CdtrSchmeId><Id><PrvtId><Othr><Id>${xmlEsc(
        club.acreedorId
      )}</Id><SchmeNm><Prtry>SEPA</Prtry></SchmeNm></Othr></PrvtId></Id></CdtrSchmeId>${tx}
    </PmtInf>
  </CstmrDrctDbtInitn>
</Document>
`;
}

/* ---------- importación (Excel / CSV / SQL MySQL) ---------- */
export function blankMember(): MemberItem {
  return {
    id: '',
    member_number: null,
    first_name: '',
    last_name_1: '',
    last_name_2: '',
    dni: '',
    birth_date: '',
    gender: '',
    address: '',
    postal_code: '',
    city: '',
    province: '',
    phone: '',
    mobile: '',
    email: '',
    basauri_kirolak_pass: false,
    join_date: '',
    leave_date: '',
    category_manual: false,
    category: '',
    direct_debit: false,
    iban: '',
    account_holder: '',
    mandate_ref: '',
    mandate_date: '',
    notes: ''
  };
}

const SYN: Record<string, string[]> = {
  member_number: [
    'numero',
    'n de socio',
    'bazkide zenbakia',
    'zk',
    'no socio',
    'num',
    'n socio',
    'numero socio',
    'num socio',
    'nsocio',
    'socio',
    'id',
    'id socio',
    'codigo',
    'n'
  ],
  first_name: ['nombre', 'name', 'izena'],
  last_name_1: ['apellido 1', '1 abizena', 'apellido1', 'primer apellido', 'apellido', 'apellidos', 'ape1', 'abizena'],
  last_name_2: ['apellido 2', '2 abizena', 'apellido2', 'segundo apellido', 'ape2'],
  dni: ['dni', 'dni nie', 'nan aiz', 'nif', 'nie', 'documento', 'dni nif', 'nan'],
  birth_date: ['fecha de nacimiento', 'fecha nacimiento', 'nacimiento', 'f nacimiento', 'fnacimiento', 'fecha nac', 'jaiotze data'],
  gender: ['genero', 'sexo', 'sex', 'generoa'],
  address: ['direccion', 'domicilio', 'calle', 'helbidea', 'address'],
  postal_code: ['codigo postal', 'cp', 'c p', 'cod postal', 'codpostal', 'posta kodea'],
  city: ['localidad', 'poblacion', 'municipio', 'ciudad', 'herria'],
  province: ['provincia', 'probintzia', 'lurraldea'],
  phone: ['telefono', 'tfno', 'tlf', 'telf', 'telefono 1', 'telefonoa'],
  mobile: ['movil', 'telefono movil', 'telefono 2', 'celular', 'mugikorra'],
  email: ['correo electronico', 'correo', 'email', 'e mail', 'mail', 'posta elektronikoa'],
  basauri_kirolak_pass: ['basauri kirolak', 'abono basauri kirolak', 'kirolak'],
  join_date: ['fecha de inscripcion', 'alta data', 'fecha inscripcion', 'fecha alta', 'fecha de alta', 'alta', 'f alta', 'fecha ingreso'],
  leave_date: ['fecha de baja', 'baja data', 'fecha baja', 'baja', 'f baja'],
  category: ['categoria', 'tipo', 'tipo socio', 'kategoria'],
  direct_debit: ['domiciliado', 'helbideratuta', 'domiciliacion', 'domiciliada', 'banco si no'],
  iban: ['iban', 'cuenta', 'cuenta bancaria', 'ccc', 'numero cuenta', 'n cuenta', 'kontu zenbakia'],
  account_holder: ['titular', 'kontuaren titularra', 'titular cuenta', 'titular de la cuenta'],
  mandate_ref: ['referencia mandato', 'sepa aginduaren erreferentzia', 'referencia mandato sepa', 'mandato', 'ref mandato'],
  mandate_date: ['fecha mandato', 'agindua sinatzeko data', 'fecha firma mandato', 'firma mandato'],
  notes: ['nota', 'notas', 'observaciones', 'comentarios', 'oharra'],
  _ccc: ['entidad', 'oficina', 'sucursal', 'dc', 'digito control', 'digitos control', 'num cuenta']
};

export function yearFromHeader(h: string): number | null {
  const n = norm(h).replace(/\s/g, '');
  let m = n.match(/^(?:cuota|cuotas|c|pago|pagado|kuota|ano|year|y)?_?((?:19|20)\d{2})$/);
  if (m) return +m[1];
  m = n.match(/^((?:19|20)\d{2})ko(?:kuota)?$/);
  if (m) return +m[1];
  m = n.match(/^(?:cuota|kuota|pago)((?:19|20)\d{2})/);
  return m ? +m[1] : null;
}

export function guessMemberTarget(header: string): string {
  const y = yearFromHeader(header);
  if (y) return 'cuota:' + y;
  const n = norm(header);
  const f = MEMBER_FIELDS.find((x) => norm(x.l) === n);
  if (f) return f.k;
  for (const [k, list] of Object.entries(SYN)) if (list.includes(n)) return k === '_ccc' ? 'ccc' : k;
  for (const [k, list] of Object.entries(SYN))
    if (list.some((s) => s.length > 3 && (n.startsWith(s) || n.endsWith(s)))) return k === '_ccc' ? 'ccc' : k;
  return '';
}

export function guessMemberMapping(headers: string[]): string[] {
  const used = new Set<string>();
  const map = headers.map((h) => {
    const t = guessMemberTarget(h);
    if (!t || (t !== 'ccc' && used.has(t))) return '';
    used.add(t);
    return t;
  });
  if (map.includes('ccc')) {
    map.forEach((t, i) => {
      if (t === 'iban' && !/iban/.test(norm(headers[i]))) map[i] = 'ccc';
    });
  }
  return map;
}

const PAY_SYN: Record<string, string[]> = {
  numero: ['socio', 'id socio', 'idsocio', 'socio id', 'numero', 'num socio', 'n socio', 'numero socio', 'id'],
  anio: ['anio', 'ano', 'year', 'temporada', 'ejercicio', 'urtea', 'cuota'],
  fecha: ['fecha', 'fecha pago', 'fecha de pago', 'data'],
  importe: ['importe', 'cantidad', 'euros', 'precio', 'zenbatekoa'],
  pagado: ['pagado', 'pagada', 'estado', 'ordainduta']
};

export function guessPayMapping(headers: string[]): string[] {
  const used = new Set<string>();
  return headers.map((h) => {
    const n = norm(h).replace(/_/g, ' ');
    for (const [k, list] of Object.entries(PAY_SYN)) {
      if (!used.has(k) && list.includes(n)) {
        used.add(k);
        return k;
      }
    }
    return '';
  });
}

export function truthy(v: unknown): boolean {
  if (v == null) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  const s = norm(v);
  if (!s) return false;
  if (['0', 'no', 'n', 'false', 'f', 'ez', 'pendiente', 'null'].includes(s)) return false;
  return true;
}

function normGenero(v: unknown): MemberGender {
  const s = norm(v);
  if (!s) return '';
  if (['m', 'h', 'v', 'masculino', 'hombre', 'varon', 'male', 'gizona', 'gizonezkoa', '1'].includes(s) || s.startsWith('masc'))
    return 'Masculino';
  if (['f', 'mujer', 'femenino', 'female', 'emakumea', 'emakumezkoa', '2'].includes(s) || s.startsWith('fem'))
    return 'Femenino';
  return 'Otro';
}

function normCategoria(v: unknown): MemberCategory | '' {
  const s = norm(v);
  if (!s) return '';
  if (s.startsWith('adul') || s === 'a' || s.startsWith('held')) return 'Adulto';
  if (s.startsWith('juv') || s === 'j' || s.startsWith('gazte')) return 'Juvenil';
  if (s.startsWith('inf') || s === 'i' || s.startsWith('haur')) return 'Infantil';
  return '';
}

export interface ParsedImportMember {
  member: MemberItem;
  cuotas: Record<number, { paid_at: string; amount_eur?: number }>;
}

export function rowsToMembers(
  rows: unknown[][],
  mapping: string[],
  opts: { domiciliarConIban?: boolean } = {}
): { members: ParsedImportMember[]; warnings: string[] } {
  const out: ParsedImportMember[] = [];
  const warnings: string[] = [];
  const seen = new Map<number, number>();

  rows.forEach((row, ri) => {
    const m = blankMember();
    const cuotas: Record<number, { paid_at: string; amount_eur?: number }> = {};
    let ccc = '';
    let any = false;
    let domMapped = false;

    mapping.forEach((t, ci) => {
      if (!t) return;
      const v = row[ci];
      if (v == null || v === '') return;
      any = true;
      if (t.startsWith('cuota:')) {
        const y = +t.slice(6);
        if (truthy(v)) {
          const d = parseDate(v);
          cuotas[y] = { paid_at: d && typeof v !== 'number' ? d : `${y}-01-15` };
        }
      } else if (t === 'ccc') {
        ccc += String(v);
      } else if (t === 'direct_debit') {
        m.direct_debit = truthy(v);
        domMapped = true;
      } else if (t === 'basauri_kirolak_pass') {
        m.basauri_kirolak_pass = truthy(v);
      } else if (t === 'gender') {
        m.gender = normGenero(v);
      } else if (t === 'category') {
        m.category = normCategoria(v);
      } else if (t === 'member_number') {
        m.member_number = parseInt(String(v).replace(/\D/g, ''), 10) || null;
      } else if (FIELD_BY_KEY[t]?.date) {
        (m as any)[t] = parseDate(v);
      } else if (t === 'iban') {
        m.iban = accountToIban(String(v));
      } else if (t === 'dni') {
        m.dni = ibanCompact(v);
      } else if (t === 'email') {
        m.email = clean(v).toLowerCase();
      } else if (t === 'postal_code') {
        const cp = clean(v);
        m.postal_code = /^\d{4}$/.test(cp) ? '0' + cp : cp;
      } else {
        (m as any)[t] = clean(v);
      }
    });

    if (!any) return;
    if (ccc && !m.iban) m.iban = accountToIban(ccc);
    if (m.iban && !ibanValid(m.iban)) warnings.push(`Fila ${ri + 2}: IBAN no válido (${m.iban})`);
    if (m.dni && !dniValid(m.dni)) warnings.push(`Fila ${ri + 2}: letra de DNI no cuadra (${m.dni})`);
    if (m.iban && opts.domiciliarConIban && !domMapped) m.direct_debit = true;
    if (!m.first_name && !m.last_name_1) warnings.push(`Fila ${ri + 2}: sin nombre ni apellidos`);
    if (m.member_number == null) warnings.push(`Fila ${ri + 2}: sin número de socio (se asignará uno)`);
    else if (seen.has(m.member_number))
      warnings.push(`Fila ${ri + 2}: número ${m.member_number} repetido (fila ${(seen.get(m.member_number) ?? 0) + 2})`);
    else seen.set(m.member_number, ri);

    m.category_manual = !!m.category && !m.birth_date;
    if (!m.mandate_ref && m.member_number) m.mandate_ref = 'BMT' + pad(m.member_number, 6);
    out.push({ member: m, cuotas });
  });

  return { members: out, warnings };
}

export interface ParsedImportPayment {
  member_number: number;
  year: number;
  paid_at: string;
  amount_eur?: number;
}

export function rowsToPayments(rows: unknown[][], mapping: string[]): ParsedImportPayment[] {
  const out: ParsedImportPayment[] = [];
  rows.forEach((row) => {
    const r: Record<string, unknown> = {};
    mapping.forEach((t, ci) => {
      if (t) r[t] = row[ci];
    });
    const num = parseInt(String(r.numero ?? '').replace(/\D/g, ''), 10);
    let y = parseInt(String(r.anio ?? '').replace(/\D/g, ''), 10);
    const f = parseDate(r.fecha);
    if (!y && f) y = +f.slice(0, 4);
    if (!num || !y || y < 1900) return;
    if ('pagado' in r && !truthy(r.pagado)) return;
    const imp = parseFloat(String(r.importe ?? '').replace(',', '.'));
    out.push({
      member_number: num,
      year: y,
      paid_at: f || `${y}-01-15`,
      amount_eur: !isNaN(imp) ? imp : undefined
    });
  });
  return out;
}

/* ---------- Parser de volcados SQL (MySQL / MariaDB) ---------- */
export interface ParsedSqlTable {
  name: string;
  columns: string[];
  rows: unknown[][];
}

function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let q: string | null = null;
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      cur += ch;
      if (ch === '\\') cur += s[++i] ?? '';
      else if (ch === q) q = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') q = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === sep && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

function readTuple(s: string, startIndex: number): { values: unknown[]; end: number } {
  const values: unknown[] = [];
  let i = startIndex;
  for (;;) {
    while (/\s/.test(s[i])) i++;
    const ch = s[i];
    if (ch === "'" || ch === '"') {
      const q = ch;
      let v = '';
      i++;
      while (i < s.length) {
        const c = s[i];
        if (c === '\\') {
          const n = s[i + 1];
          const escMap: Record<string, string> = { n: '\n', r: '\r', t: '\t', '0': '\0', Z: '\x1a' };
          v += escMap[n] ?? n;
          i += 2;
          continue;
        }
        if (c === q) {
          if (s[i + 1] === q) {
            v += q;
            i += 2;
            continue;
          }
          i++;
          break;
        }
        v += c;
        i++;
      }
      values.push(v);
    } else {
      let j = i;
      while (j < s.length && s[j] !== ',' && s[j] !== ')') j++;
      const raw = s.slice(i, j).trim();
      values.push(
        /^null$/i.test(raw)
          ? null
          : /^-?\d+(\.\d+)?$/.test(raw)
            ? +raw
            : /^b'([01]+)'$/i.test(raw)
              ? parseInt(raw.slice(2, -1), 2)
              : raw
      );
      i = j;
    }
    while (/\s/.test(s[i])) i++;
    if (s[i] === ',') {
      i++;
      continue;
    }
    if (s[i] === ')') return { values, end: i + 1 };
    return { values, end: i };
  }
}

export function parseSQL(text: string): ParsedSqlTable[] {
  const tables: Record<string, { name: string; columns: string[] | null; rows: unknown[][] }> = {};
  const get = (name: string) => (tables[name] ||= { name, columns: null, rows: [] });

  const createRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"\[]?([\w.]+)[`"\]]?\s*\(/gi;
  let cm: RegExpExecArray | null;
  while ((cm = createRe.exec(text))) {
    const name = cm[1].split('.').pop() || cm[1];
    let i = createRe.lastIndex;
    let depth = 1;
    const start = i;
    while (i < text.length && depth) {
      const ch = text[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      i++;
    }
    const body = text.slice(start, i - 1);
    const cols: string[] = [];
    splitTop(body, ',').forEach((line) => {
      const l = line.trim();
      const mm = l.match(/^[`"\[]?([\w\u00C0-\u017F]+)[`"\]]?\s+\w/);
      if (mm && !/^(PRIMARY|KEY|UNIQUE|INDEX|CONSTRAINT|FOREIGN|FULLTEXT|CHECK)\b/i.test(l)) {
        cols.push(mm[1]);
      }
    });
    get(name).columns = cols;
  }

  const insRe = /INSERT\s+(?:IGNORE\s+)?INTO\s+[`"\[]?([\w.]+)[`"\]]?\s*(\(([^)]*)\))?\s*VALUES\s*/gi;
  let im: RegExpExecArray | null;
  while ((im = insRe.exec(text))) {
    const t = get(im[1].split('.').pop() || im[1]);
    if (im[3] && !t.columns) t.columns = im[3].split(',').map((s) => s.trim().replace(/[`"\[\]]/g, ''));
    let i = insRe.lastIndex;
    while (i < text.length) {
      while (/\s|,/.test(text[i])) i++;
      if (text[i] !== '(') break;
      const { values, end } = readTuple(text, i + 1);
      t.rows.push(values);
      i = end;
      while (i < text.length && /\s/.test(text[i])) i++;
      if (text[i] === ';') {
        i++;
        break;
      }
    }
    insRe.lastIndex = i;
  }

  return Object.values(tables)
    .filter((t) => t.rows.length > 0)
    .map((t) => {
      const w = Math.max(t.columns?.length || 0, ...t.rows.map((r) => r.length), 0);
      const c = t.columns || [];
      return {
        name: t.name,
        columns: c.length >= w ? c : Array.from({ length: w }, (_, k) => c[k] || `columna${k + 1}`),
        rows: t.rows
      };
    });
}
