export function withBase(p: string): string {
  if (!p || p.startsWith('http') || p.startsWith('data:') || p.startsWith('blob:')) return p;
  const rawBase = import.meta.env.BASE_URL || '/';
  const base = rawBase.endsWith('/') ? rawBase.slice(0, -1) : rawBase;
  const clean = p.startsWith('/') ? p : '/' + p;
  if (base && clean.startsWith(base + '/')) return clean;
  return base + clean;
}

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_BMT_DATA,
  type BmtStoreData,
  type ActivityItem,
  type ActivityChronicle,
  type RegistrationItem,
  type MaterialItem,
  type WikilocRouteItem,
  type ClubSettings,
  type GalleryAlbum,
  type GalleryPhoto
} from '../data/bmtDefaultData';
import type {
  ClubBillingSettings,
  FederationItem,
  MemberDueRecord,
  MemberItem,
  SeasonTariff,
  SepaRemittanceRecord
} from './membersCore';

const STORAGE_KEY = 'bmt_cms_store_v2';
const LEGACY_STORAGE_KEY = 'bmt_cms_store_v1';
const SUPA_CFG_KEY = 'bmt_supabase_cfg_v1';
const LOCAL_ROLE_KEY = 'bmt_admin_local_role_v1';
const CHANNEL_NAME = 'bmt_live_sync';

export type AdminRole = 'admin_tesoreria' | 'editor_web';

export interface SupabaseRuntimeConfig {
  url: string;
  anonKey: string;
}

export function isSupabaseEnvConfigured(): boolean {
  const envUrl = import.meta.env.PUBLIC_SUPABASE_URL || '';
  const envKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY || '';
  return envUrl.startsWith('http') && envKey.length > 20;
}

export function getSupabaseConfig(): SupabaseRuntimeConfig | null {
  const envUrl = import.meta.env.PUBLIC_SUPABASE_URL || '';
  const envKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY || '';
  if (envUrl.startsWith('http') && envKey.length > 20) {
    return { url: envUrl, anonKey: envKey };
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(SUPA_CFG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SupabaseRuntimeConfig;
        if (parsed.url?.startsWith('http') && parsed.anonKey?.length > 20) {
          return parsed;
        }
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export function setSupabaseConfig(url: string, anonKey: string): void {
  if (typeof window === 'undefined') return;
  if (!url.trim() || !anonKey.trim()) {
    localStorage.removeItem(SUPA_CFG_KEY);
  } else {
    localStorage.setItem(SUPA_CFG_KEY, JSON.stringify({ url: url.trim(), anonKey: anonKey.trim() }));
  }
  cachedSupa = null;
  lastSyncedSnapshot = null;
  notifySubscribers();
}

let cachedSupa: { url: string; key: string; client: SupabaseClient } | null = null;
export function getSupabaseClient(): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (!cfg) return null;
  if (cachedSupa && cachedSupa.url === cfg.url && cachedSupa.key === cfg.anonKey) {
    return cachedSupa.client;
  }
  try {
    const client = createClient(cfg.url, cfg.anonKey);
    cachedSupa = { url: cfg.url, key: cfg.anonKey, client };
    return client;
  } catch {
    return null;
  }
}

export function getLocalRole(): AdminRole {
  if (typeof window === 'undefined') return 'admin_tesoreria';
  try {
    const r = localStorage.getItem(LOCAL_ROLE_KEY);
    if (r === 'editor_web' || r === 'admin_tesoreria') return r;
  } catch {
    // ignore
  }
  return 'admin_tesoreria';
}

export function setLocalRole(role: AdminRole): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(LOCAL_ROLE_KEY, role);
  notifySubscribers();
}

let cachedAuthRole: AdminRole = 'admin_tesoreria';
let cachedSignedIn = false;

export async function getSupabaseAuthState(): Promise<{
  configured: boolean;
  signedIn: boolean;
  email: string;
  role: AdminRole;
}> {
  const supa = getSupabaseClient();
  if (!supa) {
    cachedSignedIn = false;
    cachedAuthRole = getLocalRole();
    return { configured: false, signedIn: true, email: 'local', role: cachedAuthRole };
  }
  try {
    const { data } = await supa.auth.getSession();
    const user = data?.session?.user;
    if (!user) {
      cachedSignedIn = false;
      cachedAuthRole = 'editor_web';
      return { configured: true, signedIn: false, email: '', role: 'editor_web' };
    }
    const { data: prof } = await supa
      .from('admin_profiles')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle();
    const role: AdminRole = prof?.role === 'editor_web' ? 'editor_web' : 'admin_tesoreria';
    cachedSignedIn = true;
    cachedAuthRole = role;
    return { configured: true, signedIn: true, email: user.email || '', role };
  } catch {
    cachedSignedIn = false;
    return { configured: true, signedIn: false, email: '', role: 'editor_web' };
  }
}

export async function signInSupabase(email: string, password: string): Promise<{ ok: boolean; error?: string }> {
  const supa = getSupabaseClient();
  if (!supa) return { ok: false, error: 'Supabase no está configurado' };
  const { error } = await supa.auth.signInWithPassword({ email, password });
  if (error) return { ok: false, error: error.message };
  cachedSignedIn = true;
  notifySubscribers();
  return { ok: true };
}

export async function signOutSupabase(): Promise<void> {
  const supa = getSupabaseClient();
  if (supa) {
    await supa.auth.signOut();
  }
  cachedSignedIn = false;
  lastSyncedSnapshot = null;
  notifySubscribers();
}

function hydrateActivities(list: ActivityItem[]): ActivityItem[] {
  const defaultById = new Map(DEFAULT_BMT_DATA.activities.map((a) => [a.id, a]));
  return list.map((a) => {
    const def = defaultById.get(a.id);
    return {
      ...a,
      start_date: a.start_date || def?.start_date || '2026-09-01',
      end_date: a.end_date || def?.end_date || a.start_date || def?.start_date,
      extra_dates: a.extra_dates || def?.extra_dates,
      chronicle: a.chronicle || def?.chronicle
    };
  });
}

export function loadStore(): BmtStoreData {
  if (typeof window === 'undefined') {
    return structuredClone(DEFAULT_BMT_DATA);
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) {
      return structuredClone(DEFAULT_BMT_DATA);
    }
    const parsed = JSON.parse(raw) as Partial<BmtStoreData>;
    const rawActs = Array.isArray(parsed.activities) ? parsed.activities : structuredClone(DEFAULT_BMT_DATA.activities);
    return {
      version: 2,
      activities: hydrateActivities(rawActs),
      registrations: Array.isArray(parsed.registrations)
        ? parsed.registrations
        : structuredClone(DEFAULT_BMT_DATA.registrations),
      materials: Array.isArray(parsed.materials) ? parsed.materials : structuredClone(DEFAULT_BMT_DATA.materials),
      wikiloc: Array.isArray(parsed.wikiloc) ? parsed.wikiloc : structuredClone(DEFAULT_BMT_DATA.wikiloc),
      settings: parsed.settings
        ? {
            ...DEFAULT_BMT_DATA.settings,
            ...parsed.settings,
            calendar_posters: parsed.settings.calendar_posters?.length
              ? parsed.settings.calendar_posters
              : structuredClone(DEFAULT_BMT_DATA.settings.calendar_posters)
          }
        : structuredClone(DEFAULT_BMT_DATA.settings),
      galleryAlbums: Array.isArray(parsed.galleryAlbums)
        ? parsed.galleryAlbums
        : structuredClone(DEFAULT_BMT_DATA.galleryAlbums),
      members: Array.isArray(parsed.members) ? parsed.members : structuredClone(DEFAULT_BMT_DATA.members),
      memberDues: Array.isArray(parsed.memberDues) ? parsed.memberDues : structuredClone(DEFAULT_BMT_DATA.memberDues),
      seasonTariffs:
        Array.isArray(parsed.seasonTariffs) && parsed.seasonTariffs.length
          ? parsed.seasonTariffs
          : structuredClone(DEFAULT_BMT_DATA.seasonTariffs),
      sepaRemittances: Array.isArray(parsed.sepaRemittances)
        ? parsed.sepaRemittances
        : structuredClone(DEFAULT_BMT_DATA.sepaRemittances),
      memberFederations: Array.isArray(parsed.memberFederations)
        ? parsed.memberFederations
        : structuredClone(DEFAULT_BMT_DATA.memberFederations),
      billingSettings: parsed.billingSettings
        ? { ...DEFAULT_BMT_DATA.billingSettings, ...parsed.billingSettings }
        : structuredClone(DEFAULT_BMT_DATA.billingSettings)
    };
  } catch {
    return structuredClone(DEFAULT_BMT_DATA);
  }
}

let channel: BroadcastChannel | null = null;
function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    channel = new BroadcastChannel(CHANNEL_NAME);
  }
  return channel;
}

function notifySubscribers(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('bmt:store-updated'));
  try {
    getChannel()?.postMessage({ type: 'STORE_UPDATED', ts: Date.now() });
  } catch {
    // ignore
  }
}

function emitCloudSync(state: 'saving' | 'saved' | 'error', message?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('bmt:cloud-sync', { detail: { state, message } }));
}

/* ---------- Mappers JS <-> PostgreSQL & Persistencia Diff ---------- */
const nullIfEmpty = (s?: string | null): string | null => {
  const t = String(s ?? '').trim();
  return t ? t : null;
};
const str = (v: unknown): string => (v == null ? '' : String(v));

let lastSyncedSnapshot: BmtStoreData | null = null;
let syncTimer: any = null;
let syncChain: Promise<void> = Promise.resolve();

function flattenPhotos(albums: GalleryAlbum[]): { id: string; album_id: string; url: string; thumb_url: string; caption_eu: string; caption_es: string; sort_order: number }[] {
  const out: { id: string; album_id: string; url: string; thumb_url: string; caption_eu: string; caption_es: string; sort_order: number }[] = [];
  for (const alb of albums) {
    (alb.photos || []).forEach((p, idx) => {
      out.push({
        id: p.id,
        album_id: alb.id,
        url: p.url,
        thumb_url: p.thumb_url || '',
        caption_eu: p.caption_eu || '',
        caption_es: p.caption_es || '',
        sort_order: idx
      });
    });
  }
  return out;
}

function diffItems<T>(prev: T[], next: T[], keyFn: (x: T) => string | number) {
  const prevMap = new Map(prev.map((x) => [String(keyFn(x)), x]));
  const nextMap = new Map(next.map((x) => [String(keyFn(x)), x]));
  const upserts: T[] = [];
  const deletes: (string | number)[] = [];
  for (const [k, item] of nextMap) {
    const old = prevMap.get(k);
    if (!old || JSON.stringify(old) !== JSON.stringify(item)) {
      upserts.push(item);
    }
  }
  for (const [k, old] of prevMap) {
    if (!nextMap.has(k)) {
      deletes.push(keyFn(old));
    }
  }
  return { upserts, deletes };
}

function mapActivityToRow(a: ActivityItem) {
  return {
    id: a.id,
    category: a.category,
    sort_order: a.sort_order ?? 10,
    visible_in_cards: !!a.visible_in_cards,
    visible_in_calendar: !!a.visible_in_calendar,
    title_eu: a.title_eu,
    title_es: a.title_es || '',
    summary_eu: a.summary_eu || '',
    summary_es: a.summary_es || '',
    date_badge_eu: a.date_badge_eu || '',
    date_badge_es: a.date_badge_es || '',
    cal_day: a.cal_day || '',
    cal_month_eu: a.cal_month_eu || '',
    cal_month_es: a.cal_month_es || '',
    cal_subtitle_eu: a.cal_subtitle_eu || '',
    cal_subtitle_es: a.cal_subtitle_es || '',
    start_date: nullIfEmpty(a.start_date),
    end_date: nullIfEmpty(a.end_date),
    extra_dates: a.extra_dates || [],
    image: a.image || '',
    capacity: a.capacity ?? 0,
    occupied: a.occupied ?? 0,
    status: a.status,
    registration_enabled: !!a.registration_enabled,
    days: a.days ?? null,
    km: a.km ?? null,
    elevation: a.elevation ?? null,
    level_eu: a.level_eu ?? 'Ertaina',
    level_es: a.level_es ?? 'Media',
    info: a.info || {},
    chronicle: a.chronicle || {},
    updated_at: new Date().toISOString()
  };
}

function mapMemberToRow(m: MemberItem) {
  return {
    id: m.id,
    member_number: m.member_number,
    first_name: m.first_name || '',
    last_name_1: m.last_name_1 || '',
    last_name_2: m.last_name_2 || '',
    dni: m.dni || '',
    birth_date: nullIfEmpty(m.birth_date),
    gender: nullIfEmpty(m.gender),
    address: m.address || '',
    postal_code: m.postal_code || '',
    city: m.city || '',
    province: m.province || '',
    phone: m.phone || '',
    mobile: m.mobile || '',
    email: m.email || '',
    basauri_kirolak_pass: !!m.basauri_kirolak_pass,
    join_date: nullIfEmpty(m.join_date),
    leave_date: nullIfEmpty(m.leave_date),
    category_manual: !!m.category_manual,
    category: m.category || '',
    direct_debit: !!m.direct_debit,
    iban: m.iban || '',
    account_holder: m.account_holder || '',
    mandate_ref: m.mandate_ref || '',
    mandate_date: nullIfEmpty(m.mandate_date),
    notes: m.notes || '',
    legacy_data: m.legacy_data || {},
    updated_at: new Date().toISOString()
  };
}

function mapRowToMember(r: any): MemberItem {
  return {
    id: String(r.id),
    member_number: r.member_number != null ? Number(r.member_number) : null,
    first_name: str(r.first_name),
    last_name_1: str(r.last_name_1),
    last_name_2: str(r.last_name_2),
    dni: str(r.dni),
    birth_date: str(r.birth_date),
    gender: str(r.gender) as MemberItem['gender'],
    address: str(r.address),
    postal_code: str(r.postal_code),
    city: str(r.city),
    province: str(r.province),
    phone: str(r.phone),
    mobile: str(r.mobile),
    email: str(r.email),
    basauri_kirolak_pass: !!r.basauri_kirolak_pass,
    join_date: str(r.join_date),
    leave_date: str(r.leave_date),
    category_manual: !!r.category_manual,
    category: str(r.category) as MemberItem['category'],
    direct_debit: !!r.direct_debit,
    iban: str(r.iban),
    account_holder: str(r.account_holder),
    mandate_ref: str(r.mandate_ref),
    mandate_date: str(r.mandate_date),
    notes: str(r.notes),
    legacy_data: r.legacy_data || undefined
  };
}

export async function hydrateStoreFromSupabase(
  mode: 'public' | 'admin',
  role: AdminRole = 'editor_web'
): Promise<{ ok: boolean; error?: string }> {
  const supa = getSupabaseClient();
  if (!supa) return { ok: true };

  try {
    const current = loadStore();

    const [actsRes, matsRes, wikiRes, setRes, albsRes, photosRes, tariffsRes] = await Promise.all([
      supa.from('activities').select('*').order('sort_order', { ascending: true }),
      supa.from('materials').select('*'),
      supa.from('wikiloc_routes').select('*').order('sort_order', { ascending: true }),
      supa.from('site_settings').select('*').eq('id', 'default').maybeSingle(),
      supa.from('gallery_albums').select('*').order('year', { ascending: false }).order('sort_order', { ascending: true }),
      supa.from('gallery_photos').select('*').order('sort_order', { ascending: true }),
      supa.from('season_tariffs').select('*').order('year', { ascending: true })
    ]);

    const firstErr = [actsRes, matsRes, wikiRes, setRes, albsRes, photosRes, tariffsRes].find((r) => r.error)?.error;
    if (firstErr) return { ok: false, error: firstErr.message };

    if (actsRes.data && actsRes.data.length > 0) {
      current.activities = actsRes.data.map((r: any) => ({
        id: r.id,
        category: r.category,
        sort_order: r.sort_order ?? 10,
        visible_in_cards: !!r.visible_in_cards,
        visible_in_calendar: !!r.visible_in_calendar,
        title_eu: str(r.title_eu),
        title_es: str(r.title_es),
        summary_eu: str(r.summary_eu),
        summary_es: str(r.summary_es),
        date_badge_eu: str(r.date_badge_eu),
        date_badge_es: str(r.date_badge_es),
        cal_day: str(r.cal_day),
        cal_month_eu: str(r.cal_month_eu),
        cal_month_es: str(r.cal_month_es),
        cal_subtitle_eu: str(r.cal_subtitle_eu),
        cal_subtitle_es: str(r.cal_subtitle_es),
        start_date: str(r.start_date),
        end_date: str(r.end_date) || undefined,
        extra_dates: Array.isArray(r.extra_dates) && r.extra_dates.length ? r.extra_dates : undefined,
        image: str(r.image),
        capacity: Number(r.capacity || 0),
        occupied: Number(r.occupied || 0),
        status: r.status,
        registration_enabled: !!r.registration_enabled,
        days: r.days ?? undefined,
        km: r.km ?? undefined,
        elevation: r.elevation ?? undefined,
        level_eu: r.level_eu ?? undefined,
        level_es: r.level_es ?? undefined,
        info: r.info && Object.keys(r.info).length ? r.info : undefined,
        chronicle: r.chronicle && Object.keys(r.chronicle).length ? r.chronicle : undefined
      }));
    }

    if (matsRes.data && matsRes.data.length > 0) {
      current.materials = matsRes.data.map((m: any) => ({
        id: m.id,
        name_eu: str(m.name_eu),
        name_es: str(m.name_es),
        price_eur: Number(m.price_eur || 0),
        unit_eu: str(m.unit_eu),
        unit_es: str(m.unit_es),
        stock_total: Number(m.stock_total || 0),
        stock_available: Number(m.stock_available || 0),
        image: str(m.image),
        available: !!m.available
      }));
    }

    if (wikiRes.data && wikiRes.data.length > 0) {
      current.wikiloc = wikiRes.data.map((w: any) => ({
        id: w.id,
        title_eu: str(w.title_eu),
        title_es: str(w.title_es),
        difficulty: w.difficulty,
        km: str(w.km),
        up_m: str(w.up_m),
        down_m: str(w.down_m),
        url: str(w.url)
      }));
    }

    if (setRes.data) {
      const s: any = setRes.data;
      current.settings = {
        office_hours_eu: str(s.office_hours_eu),
        office_hours_es: str(s.office_hours_es),
        shirt_price_eur: Number(s.shirt_price_eur || 18),
        shirt_sizes: Array.isArray(s.shirt_sizes) ? s.shirt_sizes : ['S', 'M', 'L', 'XL'],
        shirt_where_eu: str(s.shirt_where_eu),
        shirt_where_es: str(s.shirt_where_es),
        calendar_posters: Array.isArray(s.calendar_posters) ? s.calendar_posters : current.settings.calendar_posters
      };
    }

    if (albsRes.data) {
      const photosByAlbum = new Map<string, GalleryPhoto[]>();
      for (const p of photosRes.data || []) {
        const list = photosByAlbum.get(p.album_id) || [];
        list.push({
          id: String(p.id),
          url: str(p.url),
          thumb_url: str(p.thumb_url) || undefined,
          caption_eu: str(p.caption_eu) || undefined,
          caption_es: str(p.caption_es) || undefined
        });
        photosByAlbum.set(p.album_id, list);
      }
      if (albsRes.data.length > 0) {
        current.galleryAlbums = albsRes.data.map((a: any) => ({
          id: a.id,
          year: Number(a.year),
          title_eu: str(a.title_eu),
          title_es: str(a.title_es),
          description_eu: str(a.description_eu) || undefined,
          description_es: str(a.description_es) || undefined,
          source_type: a.source_type,
          source_url: str(a.source_url) || undefined,
          cover_url: str(a.cover_url),
          activity_id: str(a.activity_id) || undefined,
          is_hidden: !!a.is_hidden,
          sort_order: Number(a.sort_order || 10),
          synced_at: str(a.synced_at) || undefined,
          photos: photosByAlbum.get(a.id) || []
        }));
      }
    }

    if (tariffsRes.data && tariffsRes.data.length > 0) {
      current.seasonTariffs = tariffsRes.data.map((t: any) => ({
        year: Number(t.year),
        club_rates: t.club_rates,
        age_rules: t.age_rules,
        federation_rates: t.federation_rates
      }));
    }

    if (mode === 'admin') {
      cachedSignedIn = true;
      cachedAuthRole = role;
      const regsRes = await supa.from('izena_emateak').select('*').order('created_at', { ascending: false });
      if (regsRes.error) return { ok: false, error: regsRes.error.message };
      if (regsRes.data) {
        current.registrations = regsRes.data.map((r: any) => ({
          id: String(r.id),
          activity_key: str(r.activity_key),
          activity_title: str(r.activity_title),
          izena: str(r.izena),
          abizenak: str(r.abizenak),
          nan: str(r.nan),
          jaiotza: str(r.jaiotza),
          telefonoa: str(r.telefonoa),
          eposta: str(r.eposta),
          bazkidea: !!r.bazkidea,
          bazkide_zenbakia: str(r.bazkide_zenbakia),
          oharrak: str(r.oharrak),
          created_at: str(r.created_at)
        }));
      }

      if (role === 'admin_tesoreria') {
        const [memRes, dueRes, remRes, fedRes, billRes] = await Promise.all([
          supa.from('members').select('*').order('member_number', { ascending: true }),
          supa.from('member_dues').select('*'),
          supa.from('sepa_remittances').select('*').order('created_at', { ascending: false }),
          supa.from('member_federations').select('*').order('year', { ascending: false }).order('order_number', { ascending: true }),
          supa.from('club_billing_settings').select('*').eq('id', 'default').maybeSingle()
        ]);
        const tErr = [memRes, dueRes, remRes, fedRes, billRes].find((r) => r.error)?.error;
        if (tErr) return { ok: false, error: tErr.message };

        if (memRes.data) current.members = memRes.data.map(mapRowToMember);
        if (dueRes.data) {
          current.memberDues = dueRes.data.map((d: any) => ({
            id: String(d.id),
            member_id: str(d.member_id),
            year: Number(d.year),
            status: d.status,
            amount_eur: Number(d.amount_eur || 0),
            category_snapshot: str(d.category_snapshot),
            is_new_member: !!d.is_new_member,
            paid_at: str(d.paid_at),
            payment_method: d.payment_method,
            remittance_id: d.remittance_id || undefined,
            return_reason: str(d.return_reason) || undefined,
            notes: str(d.notes) || undefined
          }));
        }
        if (remRes.data) {
          current.sepaRemittances = remRes.data.map((r: any) => ({
            id: str(r.id),
            year: Number(r.year),
            collection_date: str(r.collection_date),
            concept: str(r.concept),
            receipts_count: Number(r.receipts_count || 0),
            total_eur: Number(r.total_eur || 0),
            status: r.status,
            items_snapshot: Array.isArray(r.items_snapshot) ? r.items_snapshot : [],
            created_at: str(r.created_at)
          }));
        }
        if (fedRes.data) {
          current.memberFederations = fedRes.data.map((f: any) => ({
            id: String(f.id),
            member_id: str(f.member_id),
            year: Number(f.year),
            order_number: Number(f.order_number),
            is_new_member: !!f.is_new_member,
            basauri_kirolak_pass: !!f.basauri_kirolak_pass,
            modality: f.modality,
            is_beneficiary_minor: !!f.is_beneficiary_minor,
            scope: f.scope,
            fedme: !!f.fedme,
            addons: Array.isArray(f.addons) ? f.addons : [],
            club_fee_eur: Number(f.club_fee_eur || 0),
            federation_fee_eur: Number(f.federation_fee_eur || 0),
            total_eur: Number(f.total_eur || 0),
            status: f.status,
            paid_at: str(f.paid_at),
            payment_method: f.payment_method,
            guardian_signature_required: !!f.guardian_signature_required,
            amendments: Array.isArray(f.amendments) ? f.amendments : [],
            notes: str(f.notes),
            created_at: str(f.created_at)
          }));
        }
        if (billRes.data) {
          const b: any = billRes.data;
          current.billingSettings = {
            club_name: str(b.club_name),
            nif: str(b.nif),
            address: str(b.address),
            email: str(b.email),
            iban: str(b.iban),
            bic: str(b.bic),
            creditor_id: str(b.creditor_id),
            last_member_number: Number(b.last_member_number || 0),
            first_season_year: Number(b.first_season_year || 1997),
            mask_iban_on_exports: !!b.mask_iban_on_exports
          };
        }
      }
    }

    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...current, version: 2 }));
    lastSyncedSnapshot = structuredClone(current);
    notifySubscribers();
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Error al conectar con Supabase' };
  }
}

async function persistDiffToSupabase(next: BmtStoreData): Promise<void> {
  const supa = getSupabaseClient();
  if (!supa || !cachedSignedIn) return;
  const prev = lastSyncedSnapshot || loadStore();

  emitCloudSync('saving');

  try {
    // 1. Deletes hijos -> padres (web)
    const photoDiff = diffItems(flattenPhotos(prev.galleryAlbums), flattenPhotos(next.galleryAlbums), (p) => p.id);
    if (photoDiff.deletes.length) {
      const { error } = await supa.from('gallery_photos').delete().in('id', photoDiff.deletes);
      if (error) throw error;
    }

    const albumDiff = diffItems(prev.galleryAlbums, next.galleryAlbums, (a) => a.id);
    if (albumDiff.deletes.length) {
      const { error } = await supa.from('gallery_albums').delete().in('id', albumDiff.deletes);
      if (error) throw error;
    }

    const regDiff = diffItems(prev.registrations, next.registrations, (r) => r.id);
    if (regDiff.deletes.length) {
      const { error } = await supa.from('izena_emateak').delete().in('id', regDiff.deletes);
      if (error) throw error;
    }

    const actDiff = diffItems(prev.activities, next.activities, (a) => a.id);
    if (actDiff.deletes.length) {
      const { error } = await supa.from('activities').delete().in('id', actDiff.deletes);
      if (error) throw error;
    }

    const matDiff = diffItems(prev.materials, next.materials, (m) => m.id);
    if (matDiff.deletes.length) {
      const { error } = await supa.from('materials').delete().in('id', matDiff.deletes);
      if (error) throw error;
    }

    const wlDiff = diffItems(prev.wikiloc, next.wikiloc, (w) => w.id);
    if (wlDiff.deletes.length) {
      const { error } = await supa.from('wikiloc_routes').delete().in('id', wlDiff.deletes);
      if (error) throw error;
    }

    // 2. Deletes hijos -> padres (tesorería)
    if (cachedAuthRole === 'admin_tesoreria') {
      const fedDiff = diffItems(prev.memberFederations, next.memberFederations, (f) => f.id);
      if (fedDiff.deletes.length) {
        const { error } = await supa.from('member_federations').delete().in('id', fedDiff.deletes);
        if (error) throw error;
      }

      const dueDiff = diffItems(prev.memberDues, next.memberDues, (d) => d.id);
      if (dueDiff.deletes.length) {
        const { error } = await supa.from('member_dues').delete().in('id', dueDiff.deletes);
        if (error) throw error;
      }

      const remDiff = diffItems(prev.sepaRemittances, next.sepaRemittances, (r) => r.id);
      if (remDiff.deletes.length) {
        const { error } = await supa.from('sepa_remittances').delete().in('id', remDiff.deletes);
        if (error) throw error;
      }

      const memDiff = diffItems(prev.members, next.members, (m) => m.id);
      if (memDiff.deletes.length) {
        const { error } = await supa.from('members').delete().in('id', memDiff.deletes);
        if (error) throw error;
      }

      const tarDiff = diffItems(prev.seasonTariffs, next.seasonTariffs, (t) => t.year);
      if (tarDiff.deletes.length) {
        const { error } = await supa.from('season_tariffs').delete().in('year', tarDiff.deletes);
        if (error) throw error;
      }
    }

    // 3. Upserts padres -> hijos (web)
    if (actDiff.upserts.length) {
      const { error } = await supa.from('activities').upsert(actDiff.upserts.map(mapActivityToRow));
      if (error) throw error;
    }

    if (albumDiff.upserts.length) {
      const { error } = await supa.from('gallery_albums').upsert(
        albumDiff.upserts.map((a) => ({
          id: a.id,
          year: a.year,
          title_eu: a.title_eu,
          title_es: a.title_es || '',
          description_eu: a.description_eu || '',
          description_es: a.description_es || '',
          source_type: a.source_type,
          source_url: a.source_url || '',
          cover_url: a.cover_url || '',
          activity_id: nullIfEmpty(a.activity_id),
          is_hidden: !!a.is_hidden,
          sort_order: a.sort_order ?? 10,
          synced_at: nullIfEmpty(a.synced_at),
          updated_at: new Date().toISOString()
        }))
      );
      if (error) throw error;
    }

    if (photoDiff.upserts.length) {
      const { error } = await supa.from('gallery_photos').upsert(photoDiff.upserts);
      if (error) throw error;
    }

    if (regDiff.upserts.length) {
      const { error } = await supa.from('izena_emateak').upsert(
        regDiff.upserts.map((r) => ({
          id: r.id,
          activity_key: r.activity_key,
          activity_title: r.activity_title,
          izena: r.izena,
          abizenak: r.abizenak,
          nan: r.nan || '',
          jaiotza: nullIfEmpty(r.jaiotza),
          telefonoa: r.telefonoa || '',
          eposta: r.eposta,
          bazkidea: !!r.bazkidea,
          bazkide_zenbakia: r.bazkide_zenbakia || '',
          oharrak: r.oharrak || '',
          created_at: r.created_at || new Date().toISOString()
        }))
      );
      if (error) throw error;
    }

    if (matDiff.upserts.length) {
      const { error } = await supa.from('materials').upsert(matDiff.upserts);
      if (error) throw error;
    }

    if (wlDiff.upserts.length) {
      const { error } = await supa.from('wikiloc_routes').upsert(
        wlDiff.upserts.map((w, idx) => ({
          ...w,
          sort_order: next.wikiloc.indexOf(w) >= 0 ? next.wikiloc.indexOf(w) + 1 : idx + 1
        }))
      );
      if (error) throw error;
    }

    if (JSON.stringify(prev.settings) !== JSON.stringify(next.settings)) {
      const { error } = await supa.from('site_settings').upsert({
        id: 'default',
        office_hours_eu: next.settings.office_hours_eu,
        office_hours_es: next.settings.office_hours_es,
        shirt_price_eur: next.settings.shirt_price_eur,
        shirt_sizes: next.settings.shirt_sizes,
        shirt_where_eu: next.settings.shirt_where_eu,
        shirt_where_es: next.settings.shirt_where_es,
        calendar_posters: next.settings.calendar_posters || [],
        updated_at: new Date().toISOString()
      });
      if (error) throw error;
    }

    // 4. Upserts padres -> hijos (tesorería)
    if (cachedAuthRole === 'admin_tesoreria') {
      const tarDiff = diffItems(prev.seasonTariffs, next.seasonTariffs, (t) => t.year);
      if (tarDiff.upserts.length) {
        const { error } = await supa.from('season_tariffs').upsert(
          tarDiff.upserts.map((t) => ({
            year: t.year,
            club_rates: t.club_rates,
            age_rules: t.age_rules,
            federation_rates: t.federation_rates,
            updated_at: new Date().toISOString()
          }))
        );
        if (error) throw error;
      }

      if (JSON.stringify(prev.billingSettings) !== JSON.stringify(next.billingSettings)) {
        const { error } = await supa.from('club_billing_settings').upsert({
          id: 'default',
          ...next.billingSettings,
          updated_at: new Date().toISOString()
        });
        if (error) throw error;
      }

      const memDiff = diffItems(prev.members, next.members, (m) => m.id);
      if (memDiff.upserts.length) {
        const { error } = await supa.from('members').upsert(memDiff.upserts.map(mapMemberToRow));
        if (error) throw error;
      }

      const remDiff = diffItems(prev.sepaRemittances, next.sepaRemittances, (r) => r.id);
      if (remDiff.upserts.length) {
        const { error } = await supa.from('sepa_remittances').upsert(
          remDiff.upserts.map((r) => ({
            id: r.id,
            year: r.year,
            collection_date: r.collection_date,
            concept: r.concept,
            receipts_count: r.receipts_count,
            total_eur: r.total_eur,
            status: r.status,
            items_snapshot: r.items_snapshot,
            created_at: r.created_at || new Date().toISOString()
          }))
        );
        if (error) throw error;
      }

      const dueDiff = diffItems(prev.memberDues, next.memberDues, (d) => d.id);
      if (dueDiff.upserts.length) {
        const { error } = await supa.from('member_dues').upsert(
          dueDiff.upserts.map((d) => ({
            id: d.id,
            member_id: d.member_id,
            year: d.year,
            status: d.status,
            amount_eur: d.amount_eur,
            category_snapshot: d.category_snapshot || '',
            is_new_member: !!d.is_new_member,
            paid_at: nullIfEmpty(d.paid_at),
            payment_method: d.payment_method,
            remittance_id: nullIfEmpty(d.remittance_id),
            return_reason: d.return_reason || '',
            notes: d.notes || '',
            updated_at: new Date().toISOString()
          }))
        );
        if (error) throw error;
      }

      const fedDiff = diffItems(prev.memberFederations, next.memberFederations, (f) => f.id);
      if (fedDiff.upserts.length) {
        const { error } = await supa.from('member_federations').upsert(
          fedDiff.upserts.map((f) => ({
            id: f.id,
            member_id: f.member_id,
            year: f.year,
            order_number: f.order_number,
            is_new_member: !!f.is_new_member,
            basauri_kirolak_pass: !!f.basauri_kirolak_pass,
            modality: f.modality,
            is_beneficiary_minor: !!f.is_beneficiary_minor,
            scope: f.scope,
            fedme: !!f.fedme,
            addons: f.addons || [],
            club_fee_eur: f.club_fee_eur,
            federation_fee_eur: f.federation_fee_eur,
            total_eur: f.total_eur,
            status: f.status,
            paid_at: nullIfEmpty(f.paid_at),
            payment_method: f.payment_method || 'efectivo',
            guardian_signature_required: !!f.guardian_signature_required,
            amendments: f.amendments || [],
            notes: f.notes || '',
            created_at: f.created_at || new Date().toISOString(),
            updated_at: new Date().toISOString()
          }))
        );
        if (error) throw error;
      }
    }

    lastSyncedSnapshot = structuredClone(next);
    emitCloudSync('saved');
  } catch (err: any) {
    emitCloudSync('error', err?.message || 'Error guardando en Supabase');
  }
}

export function saveStore(data: BmtStoreData): void {
  if (typeof window === 'undefined') return;
  const payload = { ...data, version: 2 };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  notifySubscribers();

  if (getSupabaseClient() && cachedSignedIn) {
    clearTimeout(syncTimer);
    const snapshotToPersist = structuredClone(payload);
    syncTimer = setTimeout(() => {
      syncChain = syncChain.then(() => persistDiffToSupabase(snapshotToPersist));
    }, 350);
  }
}

export function resetStoreToDefaults(): BmtStoreData {
  if (typeof window !== 'undefined') {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    lastSyncedSnapshot = null;
    notifySubscribers();
  }
  return structuredClone(DEFAULT_BMT_DATA);
}

export function subscribeStore(callback: (data: BmtStoreData) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => callback(loadStore());
  const storageHandler = (e: StorageEvent) => {
    if (
      e.key === STORAGE_KEY ||
      e.key === LEGACY_STORAGE_KEY ||
      e.key === SUPA_CFG_KEY ||
      e.key === LOCAL_ROLE_KEY ||
      e.key === null
    ) {
      handler();
    }
  };
  const bc = getChannel();
  const bcHandler = () => handler();

  window.addEventListener('bmt:store-updated', handler);
  window.addEventListener('storage', storageHandler);
  bc?.addEventListener('message', bcHandler);

  return () => {
    window.removeEventListener('bmt:store-updated', handler);
    window.removeEventListener('storage', storageHandler);
    bc?.removeEventListener('message', bcHandler);
  };
}

export async function addRegistration(
  reg: Omit<RegistrationItem, 'id' | 'created_at'>
): Promise<{ ok: boolean; mode: 'supabase' | 'local'; error?: string }> {
  const store = loadStore();
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : 'reg-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);

  const newReg: RegistrationItem = {
    ...reg,
    id,
    created_at: new Date().toISOString()
  };

  store.registrations.unshift(newReg);

  const act = store.activities.find((a) => a.id === reg.activity_key);
  if (act) {
    act.occupied = Math.min(act.capacity || 999, (act.occupied || 0) + 1);
    if (act.capacity > 0 && act.occupied >= act.capacity) {
      act.status = 'full';
    }
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...store, version: 2 }));
  notifySubscribers();

  const supa = getSupabaseClient();
  if (supa) {
    const { error } = await supa.from('izena_emateak').insert({
      id: newReg.id,
      activity_key: reg.activity_key,
      activity_title: reg.activity_title,
      izena: reg.izena,
      abizenak: reg.abizenak,
      nan: reg.nan,
      jaiotza: reg.jaiotza || null,
      telefonoa: reg.telefonoa,
      eposta: reg.eposta,
      bazkidea: reg.bazkidea,
      bazkide_zenbakia: reg.bazkide_zenbakia,
      oharrak: reg.oharrak
    });
    if (error) {
      return { ok: false, mode: 'supabase', error: error.message };
    }
    lastSyncedSnapshot = structuredClone(store);
    return { ok: true, mode: 'supabase' };
  }

  return { ok: true, mode: 'local' };
}

async function resizeImageToJpegBlob(file: File, maxDim = 1600, quality = 0.84): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w >= h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const c2d = canvas.getContext('2d');
        if (!c2d) {
          resolve(file);
          return;
        }
        c2d.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else resolve(file);
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => reject(new Error('No se pudo leer la imagen'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Error leyendo archivo'));
    reader.readAsDataURL(file);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Error convirtiendo imagen'));
    r.readAsDataURL(blob);
  });
}

export async function uploadGalleryPhoto(file: File, albumId: string): Promise<{ url: string; thumbUrl: string; storedIn: 'supabase' | 'local' }> {
  const resizedBlob = await resizeImageToJpegBlob(file);
  const supa = getSupabaseClient();
  if (supa && cachedSignedIn) {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.[^.]+$/, '') || 'foto';
    const path = `${albumId}/${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${safeName}.jpg`;
    const { error } = await supa.storage.from('bmt-gallery').upload(path, resizedBlob, {
      contentType: 'image/jpeg',
      cacheControl: '31536000',
      upsert: false
    });
    if (error) {
      throw new Error(`Error subiendo a Storage: ${error.message}`);
    }
    const { data } = supa.storage.from('bmt-gallery').getPublicUrl(path);
    return { url: data.publicUrl, thumbUrl: data.publicUrl, storedIn: 'supabase' };
  }
  const dataUrl = await blobToDataUrl(resizedBlob);
  return { url: dataUrl, thumbUrl: dataUrl, storedIn: 'local' };
}

export interface SyncedGoogleAlbumResult {
  title: string;
  coverUrl: string;
  photos: { url: string; thumbUrl: string; order: number }[];
  syncedAt: string;
}

export async function syncGooglePhotosAlbum(albumUrl: string): Promise<SyncedGoogleAlbumResult> {
  const supaCfg = getSupabaseConfig();
  const endpoint = supaCfg
    ? `${supaCfg.url.replace(/\/$/, '')}/functions/v1/sync-google-photos`
    : '/api/sync-google-photos';

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (supaCfg) {
    headers['Authorization'] = `Bearer ${supaCfg.anonKey}`;
    headers['apikey'] = supaCfg.anonKey;
  }

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ albumUrl })
  });

  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(payload?.error || `Error HTTP ${resp.status} al sincronizar álbum`);
  }
  return payload as SyncedGoogleAlbumResult;
}

export function generateIcsForActivity(act: ActivityItem, lang: 'eu' | 'es'): string {
  const title = lang === 'es' ? act.title_es || act.title_eu : act.title_eu;
  const desc = lang === 'es' ? act.summary_es || act.summary_eu : act.summary_eu;
  const location = act.info?.non || 'Basauri / Euskal Herria';
  const start = (act.start_date || '2026-09-01').replace(/-/g, '');
  const endRaw = act.end_date || act.start_date || '2026-09-01';
  const endDt = new Date(endRaw + 'T12:00:00Z');
  endDt.setUTCDate(endDt.getUTCDate() + 1);
  const end = endDt.toISOString().slice(0, 10).replace(/-/g, '');
  const uid = `${act.id}@baskoniamt.com`;
  const dtstamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';

  const escIcs = (s: string) =>
    String(s || '')
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Baskonia Mendi Taldea//Web BMT//EU',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART;VALUE=DATE:${start}`,
    `DTEND;VALUE=DATE:${end}`,
    `SUMMARY:${escIcs(title)} · Baskonia Mendi Taldea`,
    `DESCRIPTION:${escIcs(desc)}`,
    `LOCATION:${escIcs(location)}`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');
}

export type {
  BmtStoreData,
  ActivityItem,
  ActivityChronicle,
  RegistrationItem,
  MaterialItem,
  WikilocRouteItem,
  ClubSettings,
  GalleryAlbum,
  GalleryPhoto,
  MemberItem,
  MemberDueRecord,
  SeasonTariff,
  SepaRemittanceRecord,
  FederationItem,
  ClubBillingSettings
};
