-- ============================================================================
-- BASKONIA MENDI TALDEA · SUPABASE SCHEMA, STORAGE & SEED DATA (2026–2027)
-- Ejecuta este script completo en el SQL Editor de tu proyecto Supabase (Región UE).
-- ============================================================================

create extension if not exists pgcrypto;
create extension if not exists unaccent;
create extension if not exists pg_trgm;

create or replace function public.immutable_unaccent(text)
returns text
language sql
immutable
parallel safe
as $$
  select public.unaccent($1);
$$;

-- ============================================================================
-- 1. PERFILES DE ADMINISTRACIÓN Y HELPERS DE AUTORIZACIÓN (RBAC)
-- ============================================================================
create table if not exists public.admin_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role text not null default 'editor_web' check (role in ('admin_tesoreria', 'editor_web')),
  created_at timestamptz not null default now()
);

create or replace function public.has_admin_role(allowed text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_profiles ap
    where ap.user_id = auth.uid()
      and ap.role = any(allowed)
  );
$$;

-- ============================================================================
-- 2. ACTIVIDADES, INSCRIPCIONES Y CRÓNICAS
-- ============================================================================
create table if not exists public.activities (
  id text primary key,
  category text not null check (category in ('ikastaroa', 'irteera', 'jardunaldia', 'ekitaldia')),
  sort_order int not null default 10,
  visible_in_cards boolean not null default true,
  visible_in_calendar boolean not null default true,
  title_eu text not null,
  title_es text not null default '',
  summary_eu text not null default '',
  summary_es text not null default '',
  date_badge_eu text not null default '',
  date_badge_es text not null default '',
  cal_day text not null default '',
  cal_month_eu text not null default '',
  cal_month_es text not null default '',
  cal_subtitle_eu text not null default '',
  cal_subtitle_es text not null default '',
  start_date date,
  end_date date,
  extra_dates date[] default '{}',
  image text not null default '',
  capacity int not null default 0,
  occupied int not null default 0,
  status text not null default 'open' check (status in ('open', 'full', 'soon', 'closed', 'hidden')),
  registration_enabled boolean not null default true,
  days int,
  km text,
  elevation text,
  level_eu text default 'Ertaina',
  level_es text default 'Media',
  info jsonb default '{}'::jsonb,
  chronicle jsonb default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.izena_emateak (
  id text primary key default gen_random_uuid()::text,
  activity_key text not null references public.activities(id) on delete cascade,
  activity_title text not null,
  izena text not null,
  abizenak text not null,
  nan text default '',
  jaiotza date,
  telefonoa text default '',
  eposta text not null,
  bazkidea boolean not null default true,
  bazkide_zenbakia text default '',
  oharrak text default '',
  created_at timestamptz not null default now()
);

create table if not exists public.materials (
  id text primary key,
  name_eu text not null,
  name_es text not null,
  price_eur numeric(6,2) not null default 3.00,
  unit_eu text not null default 'astea',
  unit_es text not null default 'semana',
  stock_total int not null default 10,
  stock_available int not null default 8,
  image text not null,
  available boolean not null default true
);

create table if not exists public.wikiloc_routes (
  id text primary key,
  title_eu text not null,
  title_es text not null,
  difficulty text not null default 'ertaina' check (difficulty in ('erraza', 'ertaina', 'zaila')),
  km text not null default '—',
  up_m text not null default '—',
  down_m text not null default '—',
  url text not null,
  sort_order int not null default 10
);

create table if not exists public.site_settings (
  id text primary key default 'default',
  office_hours_eu text not null default 'asteazkenetan zabalik · 19:00 – 21:00',
  office_hours_es text not null default 'abierta los miércoles · 19:00 – 21:00',
  shirt_price_eur numeric(6,2) not null default 18.00,
  shirt_sizes text[] not null default array['S','M','L','XL'],
  shirt_where_eu text not null default 'Egoitzan',
  shirt_where_es text not null default 'En la sede',
  calendar_posters jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- 3. GALERÍA DE ÁLBUMES Y FOTOS (GOOGLE PHOTOS + STORAGE)
-- ============================================================================
create table if not exists public.gallery_albums (
  id text primary key,
  year int not null,
  title_eu text not null,
  title_es text not null default '',
  description_eu text not null default '',
  description_es text not null default '',
  source_type text not null default 'local' check (source_type in ('google_photos', 'local', 'manual')),
  source_url text default '',
  cover_url text not null default '',
  activity_id text references public.activities(id) on delete set null,
  is_hidden boolean not null default false,
  sort_order int not null default 10,
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.gallery_photos (
  id text primary key default gen_random_uuid()::text,
  album_id text not null references public.gallery_albums(id) on delete cascade,
  url text not null,
  thumb_url text not null default '',
  caption_eu text not null default '',
  caption_es text not null default '',
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_gallery_photos_album on public.gallery_photos(album_id, sort_order);

-- ============================================================================
-- 4. SOCIOS, TARIFARIO POR TEMPORADA, CUOTAS Y REMESAS SEPA
-- ============================================================================
create table if not exists public.members (
  id text primary key default gen_random_uuid()::text,
  member_number int unique not null,
  first_name text not null default '',
  last_name_1 text not null default '',
  last_name_2 text not null default '',
  dni text not null default '',
  birth_date date,
  gender text check (gender in ('Masculino', 'Femenino', 'Otro', '') or gender is null),
  address text not null default '',
  postal_code text not null default '',
  city text not null default '',
  province text not null default '',
  phone text not null default '',
  mobile text not null default '',
  email text not null default '',
  basauri_kirolak_pass boolean not null default false,
  join_date date,
  leave_date date,
  category_manual boolean not null default false,
  category text check (category in ('Adulto', 'Juvenil', 'Infantil') or category is null or category = ''),
  direct_debit boolean not null default false,
  iban text not null default '',
  account_holder text not null default '',
  mandate_ref text not null default '',
  mandate_date date,
  notes text not null default '',
  legacy_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

create index if not exists idx_members_number on public.members(member_number);
create index if not exists idx_members_dni on public.members(dni);
create index if not exists idx_members_fullname_trgm on public.members
  using gin (public.immutable_unaccent(lower(coalesce(first_name,'') || ' ' || coalesce(last_name_1,'') || ' ' || coalesce(last_name_2,''))) gin_trgm_ops);

create table if not exists public.club_billing_settings (
  id text primary key default 'default',
  club_name text not null default 'Baskonia Mendi Taldea',
  nif text not null default '',
  address text not null default 'Doctor Fleming 2, 48970 Basauri (Bizkaia)',
  email text not null default 'BaskoniaMT@gmail.com',
  iban text not null default '',
  bic text not null default '',
  creditor_id text not null default '',
  last_member_number int not null default 0,
  first_season_year int not null default 1997,
  mask_iban_on_exports boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.season_tariffs (
  year int primary key,
  club_rates jsonb not null,
  age_rules jsonb not null default '{"juvenil_from": 14, "adulto_from": 18}'::jsonb,
  federation_rates jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.sepa_remittances (
  id text primary key,
  year int not null,
  collection_date date not null,
  concept text not null,
  receipts_count int not null default 0,
  total_eur numeric(10,2) not null default 0,
  status text not null default 'generated' check (status in ('generated', 'undone')),
  items_snapshot jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

create table if not exists public.member_dues (
  id text primary key default gen_random_uuid()::text,
  member_id text not null references public.members(id) on delete cascade,
  year int not null,
  status text not null default 'paid' check (status in ('paid', 'pending', 'returned', 'exempt')),
  amount_eur numeric(8,2) not null default 0,
  category_snapshot text not null default '',
  is_new_member boolean not null default false,
  paid_at date,
  payment_method text not null default 'manual' check (payment_method in ('remesa', 'efectivo', 'transferencia', 'manual', 'legacy')),
  remittance_id text references public.sepa_remittances(id) on delete set null,
  return_reason text not null default '',
  notes text not null default '',
  updated_at timestamptz not null default now(),
  unique(member_id, year)
);

create index if not exists idx_member_dues_year on public.member_dues(year, status);

-- ============================================================================
-- 5. LICENCIAS FEDERATIVAS (EMF / FVM / FEDME)
-- ============================================================================
create table if not exists public.member_federations (
  id text primary key default gen_random_uuid()::text,
  member_id text not null references public.members(id) on delete cascade,
  year int not null,
  order_number int not null,
  is_new_member boolean not null default false,
  basauri_kirolak_pass boolean not null default false,
  modality text not null check (modality in ('t_recreativa', 'infantil', 'juvenil', 'adulto', 'beneficiario', 'mayor65', 'beneficiario65')),
  is_beneficiary_minor boolean not null default false,
  scope text not null check (scope in ('estado', 'pirineos', 'mundo')),
  fedme boolean not null default false,
  addons text[] not null default '{}',
  club_fee_eur numeric(8,2) not null default 0,
  federation_fee_eur numeric(8,2) not null default 0,
  total_eur numeric(8,2) not null default 0,
  status text not null default 'requested' check (status in ('requested', 'paid', 'processed_emf', 'delivered')),
  paid_at date,
  payment_method text not null default 'efectivo',
  guardian_signature_required boolean not null default false,
  amendments jsonb not null default '[]'::jsonb,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(member_id, year)
);

create index if not exists idx_member_federations_year on public.member_federations(year, order_number);

-- ============================================================================
-- 6. FUNCIONES RPC ATÓMICAS Y VERIFICACIÓN DE SOCIO SIN EXPONER TABLA MEMBERS
-- ============================================================================
create or replace function public.next_member_number()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max_member int;
  v_next int;
begin
  if not public.has_admin_role(array['admin_tesoreria']) then
    raise exception 'No autorizado';
  end if;

  insert into public.club_billing_settings (id) values ('default')
  on conflict (id) do nothing;

  select coalesce(max(member_number), 0) into v_max_member from public.members;

  update public.club_billing_settings
  set last_member_number = greatest(last_member_number, v_max_member) + 1,
      updated_at = now()
  where id = 'default'
  returning last_member_number into v_next;

  return v_next;
end;
$$;

create or replace function public.next_federation_order(p_year int)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(max(order_number), 0) + 1
  from public.member_federations
  where year = p_year;
$$;

create or replace function public.verify_member_active(
  p_dni text,
  p_member_number int,
  p_year int default extract(year from current_date)::int
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_member public.members%rowtype;
  v_paid boolean;
begin
  select * into v_member
  from public.members m
  where m.member_number = p_member_number
    and upper(regexp_replace(m.dni, '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(coalesce(p_dni, ''), '[^A-Za-z0-9]', '', 'g'))
  limit 1;

  if not found then
    return jsonb_build_object('valid', false, 'reason', 'not_found');
  end if;

  if v_member.leave_date is not null and v_member.leave_date <= current_date then
    return jsonb_build_object('valid', false, 'reason', 'inactive');
  end if;

  select exists(
    select 1 from public.member_dues d
    where d.member_id = v_member.id and d.year = p_year and d.status = 'paid'
  ) into v_paid;

  return jsonb_build_object(
    'valid', true,
    'dues_paid', v_paid,
    'member_number', v_member.member_number
  );
end;
$$;

-- ============================================================================
-- 7. STORAGE BUCKET PARA FOTOS DE GALERÍA ('bmt-gallery')
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bmt-gallery', 'bmt-gallery', true, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update set public = true;

drop policy if exists "Public read bmt-gallery" on storage.objects;
create policy "Public read bmt-gallery" on storage.objects
  for select using (bucket_id = 'bmt-gallery');

drop policy if exists "Admins upload bmt-gallery" on storage.objects;
create policy "Admins upload bmt-gallery" on storage.objects
  for insert with check (
    bucket_id = 'bmt-gallery'
    and public.has_admin_role(array['editor_web', 'admin_tesoreria'])
  );

drop policy if exists "Admins update bmt-gallery" on storage.objects;
create policy "Admins update bmt-gallery" on storage.objects
  for update using (
    bucket_id = 'bmt-gallery'
    and public.has_admin_role(array['editor_web', 'admin_tesoreria'])
  );

drop policy if exists "Admins delete bmt-gallery" on storage.objects;
create policy "Admins delete bmt-gallery" on storage.objects
  for delete using (
    bucket_id = 'bmt-gallery'
    and public.has_admin_role(array['editor_web', 'admin_tesoreria'])
  );

-- ============================================================================
-- 8. POLÍTICAS RLS ESTRICTAS
-- ============================================================================
alter table public.admin_profiles enable row level security;
alter table public.activities enable row level security;
alter table public.izena_emateak enable row level security;
alter table public.materials enable row level security;
alter table public.wikiloc_routes enable row level security;
alter table public.site_settings enable row level security;
alter table public.gallery_albums enable row level security;
alter table public.gallery_photos enable row level security;
alter table public.members enable row level security;
alter table public.club_billing_settings enable row level security;
alter table public.season_tariffs enable row level security;
alter table public.sepa_remittances enable row level security;
alter table public.member_dues enable row level security;
alter table public.member_federations enable row level security;

drop policy if exists "Public read visible activities" on public.activities;
create policy "Public read visible activities" on public.activities
  for select using (status <> 'hidden' or public.has_admin_role(array['editor_web', 'admin_tesoreria']));

drop policy if exists "Public read materials" on public.materials;
create policy "Public read materials" on public.materials
  for select using (true);

drop policy if exists "Public read wikiloc" on public.wikiloc_routes;
create policy "Public read wikiloc" on public.wikiloc_routes
  for select using (true);

drop policy if exists "Public read site_settings" on public.site_settings;
create policy "Public read site_settings" on public.site_settings
  for select using (true);

drop policy if exists "Public read visible albums" on public.gallery_albums;
create policy "Public read visible albums" on public.gallery_albums
  for select using (not is_hidden or public.has_admin_role(array['editor_web', 'admin_tesoreria']));

drop policy if exists "Public read photos of visible albums" on public.gallery_photos;
create policy "Public read photos of visible albums" on public.gallery_photos
  for select using (
    exists (
      select 1 from public.gallery_albums a
      where a.id = album_id
        and (not a.is_hidden or public.has_admin_role(array['editor_web', 'admin_tesoreria']))
    )
  );

drop policy if exists "Public read season_tariffs" on public.season_tariffs;
create policy "Public read season_tariffs" on public.season_tariffs
  for select using (true);

drop policy if exists "Public insert registrations" on public.izena_emateak;
create policy "Public insert registrations" on public.izena_emateak
  for insert with check (true);

drop policy if exists "Editors manage activities" on public.activities;
create policy "Editors manage activities" on public.activities
  for all using (public.has_admin_role(array['editor_web', 'admin_tesoreria']))
  with check (public.has_admin_role(array['editor_web', 'admin_tesoreria']));

drop policy if exists "Editors manage registrations" on public.izena_emateak;
create policy "Editors manage registrations" on public.izena_emateak
  for all using (public.has_admin_role(array['editor_web', 'admin_tesoreria']))
  with check (public.has_admin_role(array['editor_web', 'admin_tesoreria']));

drop policy if exists "Editors manage materials" on public.materials;
create policy "Editors manage materials" on public.materials
  for all using (public.has_admin_role(array['editor_web', 'admin_tesoreria']))
  with check (public.has_admin_role(array['editor_web', 'admin_tesoreria']));

drop policy if exists "Editors manage wikiloc" on public.wikiloc_routes;
create policy "Editors manage wikiloc" on public.wikiloc_routes
  for all using (public.has_admin_role(array['editor_web', 'admin_tesoreria']))
  with check (public.has_admin_role(array['editor_web', 'admin_tesoreria']));

drop policy if exists "Editors manage site_settings" on public.site_settings;
create policy "Editors manage site_settings" on public.site_settings
  for all using (public.has_admin_role(array['editor_web', 'admin_tesoreria']))
  with check (public.has_admin_role(array['editor_web', 'admin_tesoreria']));

drop policy if exists "Editors manage gallery_albums" on public.gallery_albums;
create policy "Editors manage gallery_albums" on public.gallery_albums
  for all using (public.has_admin_role(array['editor_web', 'admin_tesoreria']))
  with check (public.has_admin_role(array['editor_web', 'admin_tesoreria']));

drop policy if exists "Editors manage gallery_photos" on public.gallery_photos;
create policy "Editors manage gallery_photos" on public.gallery_photos
  for all using (public.has_admin_role(array['editor_web', 'admin_tesoreria']))
  with check (public.has_admin_role(array['editor_web', 'admin_tesoreria']));

drop policy if exists "Editors update tariffs" on public.season_tariffs;
create policy "Editors update tariffs" on public.season_tariffs
  for all using (public.has_admin_role(array['admin_tesoreria']))
  with check (public.has_admin_role(array['admin_tesoreria']));

drop policy if exists "Read own admin profile" on public.admin_profiles;
create policy "Read own admin profile" on public.admin_profiles
  for select using (user_id = auth.uid() or public.has_admin_role(array['admin_tesoreria']));

drop policy if exists "Tesoreria manage admin profiles" on public.admin_profiles;
create policy "Tesoreria manage admin profiles" on public.admin_profiles
  for all using (public.has_admin_role(array['admin_tesoreria']))
  with check (public.has_admin_role(array['admin_tesoreria']));

drop policy if exists "Tesoreria manage members" on public.members;
create policy "Tesoreria manage members" on public.members
  for all using (public.has_admin_role(array['admin_tesoreria']))
  with check (public.has_admin_role(array['admin_tesoreria']));

drop policy if exists "Tesoreria manage billing settings" on public.club_billing_settings;
create policy "Tesoreria manage billing settings" on public.club_billing_settings
  for all using (public.has_admin_role(array['admin_tesoreria']))
  with check (public.has_admin_role(array['admin_tesoreria']));

drop policy if exists "Tesoreria manage member dues" on public.member_dues;
create policy "Tesoreria manage member dues" on public.member_dues
  for all using (public.has_admin_role(array['admin_tesoreria']))
  with check (public.has_admin_role(array['admin_tesoreria']));

drop policy if exists "Tesoreria manage sepa remittances" on public.sepa_remittances;
create policy "Tesoreria manage sepa remittances" on public.sepa_remittances
  for all using (public.has_admin_role(array['admin_tesoreria']))
  with check (public.has_admin_role(array['admin_tesoreria']));

drop policy if exists "Tesoreria manage member federations" on public.member_federations;
create policy "Tesoreria manage member federations" on public.member_federations
  for all using (public.has_admin_role(array['admin_tesoreria']))
  with check (public.has_admin_role(array['admin_tesoreria']));

-- Permisos SQL base para roles API de Supabase (complementados por RLS)
grant usage on schema public to anon, authenticated;

grant select on
  public.activities,
  public.materials,
  public.wikiloc_routes,
  public.site_settings,
  public.gallery_albums,
  public.gallery_photos,
  public.season_tariffs
to anon;

grant insert on public.izena_emateak to anon;

grant select, insert, update, delete on
  public.admin_profiles,
  public.activities,
  public.izena_emateak,
  public.materials,
  public.wikiloc_routes,
  public.site_settings,
  public.gallery_albums,
  public.gallery_photos,
  public.members,
  public.club_billing_settings,
  public.season_tariffs,
  public.sepa_remittances,
  public.member_dues,
  public.member_federations
to authenticated;

grant execute on function public.has_admin_role(text[]) to anon, authenticated;
grant execute on all functions in schema public to authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;

-- ============================================================================
-- 9. DATOS SEMILLA INICIALES (IDEMPOTENTES)
-- ============================================================================
insert into public.club_billing_settings (id, nif, creditor_id, last_member_number)
values ('default', 'G48001913', 'ES85000G48001913', 3183)
on conflict (id) do nothing;

insert into public.site_settings (
  id, office_hours_eu, office_hours_es, shirt_price_eur, shirt_sizes, shirt_where_eu, shirt_where_es, calendar_posters
) values (
  'default',
  'asteazkenetan zabalik · 19:00 – 21:00',
  'abierta los miércoles · 19:00 – 21:00',
  18.00,
  array['S','M','L','XL'],
  'Egoitzan',
  'En la sede',
  '[
    {"title_eu":"Egutegia 2026","title_es":"Calendario 2026","url":"/img/docs/BMT-egutegia-2026.jpg"},
    {"title_eu":"Bilerak, formazioak eta jardunaldiak","title_es":"Reuniones, formaciones y jornadas","url":"/img/docs/BMT-bilerak-formazioak-jardunaldiak-2026.jpg"},
    {"title_eu":"Irteerak / Salidas","title_es":"Salidas / Irteerak","url":"/img/docs/BMT-irteerak-2026.jpg"}
  ]'::jsonb
) on conflict (id) do nothing;

insert into public.materials (id, name_eu, name_es, price_eur, unit_eu, unit_es, stock_total, stock_available, image, available)
values
  ('mat-kranpoiak', 'Kranpoiak', 'Crampones', 3.00, 'astea', 'semana', 12, 8, '/img/materiala/kranpoiak.jpg', true),
  ('mat-erraketak', 'Erraketak', 'Raquetas', 3.00, 'astea', 'semana', 15, 11, '/img/materiala/erraketak.jpg', true),
  ('mat-pioletak', 'Pioletak', 'Piolets', 3.00, 'astea', 'semana', 10, 6, '/img/materiala/pioletak.jpg', true)
on conflict (id) do nothing;

insert into public.wikiloc_routes (id, title_eu, title_es, difficulty, km, up_m, down_m, url, sort_order)
values
  ('wl-gorbeia-gauez', 'Basauri – Gorbeia gauez', 'Basauri – Gorbea nocturna', 'zaila', '41,4', '2.118', '1.223', 'https://es.wikiloc.com/rutas-senderismo/marcha-nocturna-basauri-gorbea-10021132', 1),
  ('wl-mugarriz-mugarri', 'Mugarriz mugarri Basauri', 'Basauri de muga en muga', 'ertaina', '—', '—', '—', 'https://es.wikiloc.com/rutas-senderismo/basauri-mugarriz-mugarri-66993395', 2),
  ('wl-basauriko-bira', 'Basauriko Bira', 'Vuelta a Basauri', 'ertaina', '—', '—', '—', 'https://es.wikiloc.com/rutas-senderismo/basauriko-bira-kukurrustu-oiarkrutze-malmasin-casco-titigana-san-bizente-titigane-217422520', 3)
on conflict (id) do nothing;

insert into public.activities (
  id, category, sort_order, visible_in_cards, visible_in_calendar, title_eu, title_es, summary_eu, summary_es,
  date_badge_eu, date_badge_es, cal_day, cal_month_eu, cal_month_es, cal_subtitle_eu, cal_subtitle_es,
  start_date, end_date, extra_dates, image, capacity, occupied, status, registration_enabled, days, km, elevation, level_eu, level_es, info, chronicle
) values
  (
    'ir-anboto-negua-2026', 'irteera', 0, true, true,
    'Anboto neguko zeharkaldia', 'Travesía invernal al Anboto',
    'Urkiolatik Anbotora egindako neguko irteera, giro ederrean eta ikuspegi bikainekin.',
    'Salida invernal desde Urkiola al Anboto, con gran ambiente y vistas espectaculares.',
    'Otsailak 15', '15 de febrero', '15', 'Otsaila', 'Febrero', 'Anboto (1.331 m) · Kronika', 'Anboto (1.331 m) · Crónica',
    '2026-02-15', '2026-02-15', '{}', '/img/galeria/2026/foto-01.jpg', 42, 42, 'closed', false, 1, '13,5', '820', 'Ertaina', 'Media',
    '{"noiz":"Otsailak 15 · 2026","non":"Urkiola – Anboto (Bizkaia)","zer":"Urteko lehen irteera handia Urkiolako santutegitik.","zailtasuna":"Ertaina"}'::jsonb,
    '{"enabled":true,"published_at":"2026-02-17","author":"Jon Agirre & Ane Etxebarria","attendees_count":42,"gallery_album_id":"alb-2026-irteerak","wikiloc_url":"https://es.wikiloc.com/rutas-senderismo/urkiola-anboto","title_eu":"Eguraldi hotza baina zeru garbia Anbotoko gailurrean","title_es":"Frío invernal pero cielo despejado en la cima del Anboto","body_eu":"Goizeko 07:00etan abiatu ginen Basauritik autobusa goraino beteta. Urkiolako pagadietan behe-lainoa genuen arren, Zabalandiko lepora iristean eguzki ederrak hartu gintuen.","body_es":"Salimos a las 07:00 desde Basauri con el autobús al completo. Al llegar al collado de Zabalandi nos recibió un sol espléndido."}'::jsonb
  ),
  (
    'ik-orientazioa-2026', 'ikastaroa', 1, true, true,
    'Mendi-orientazio ikastaroa', 'Curso de orientación en montaña',
    'Mapa, iparrorratza eta GPSaren erabilera praktikoa Gorbeiako magalean.',
    'Uso práctico de mapa, brújula y GPS en las faldas del Gorbea.',
    'Martxoak 21', '21 de marzo', '21', 'Martxoa', 'Marzo', 'Ikastaroa · Kronika', 'Curso · Crónica',
    '2026-03-21', '2026-03-21', '{}', '/img/galeria/2026/foto-12.jpg', 24, 22, 'closed', false, 1, null, null, 'Hasiberriak', 'Principiantes',
    '{}'::jsonb,
    '{"enabled":true,"published_at":"2026-03-23","author":"Mendi Eskola · BMT","attendees_count":22,"gallery_album_id":"alb-2026-ikastaroak","title_eu":"22 lagunek praktikatu zuten baliza-bilaketa Pagomakurren","title_es":"22 participantes practicaron búsqueda de balizas en Pagomakurre","body_eu":"Pagomakurren jarri genituen praktikak abian, mapan kokatu eta laino artetik zuzen nabigatzen trebatuz.","body_es":"Llevamos todo lo aprendido al terreno en Pagomakurre trabajando rumbo y lectura de track."}'::jsonb
  ),
  (
    'ik-eskalada-hastapena-2026', 'ikastaroa', 2, true, true,
    'Eskaladako hastapena', 'Iniciación a la escalada',
    'Eskalada-teknika oinarrizkoak, segurtasuna eta lehen igoerak gidari batekin.',
    'Técnicas básicas de escalada, seguridad y primeras subidas con guía.',
    'Maiatzak 30–31', '30–31 de mayo', '30–31', 'Maiatza', 'Mayo', 'Ikastaroa · Urduliz', 'Curso · Urduliz',
    '2026-05-30', '2026-05-31', '{}', 'https://images.unsplash.com/photo-1522163182402-834f871fd851?w=700&q=80&auto=format&fit=crop', 20, 14, 'open', true, 2, null, null, 'Hasiberriak', 'Principiantes',
    '{"noiz":"Maiatzak 30 eta 31","non":"Urduliz","plazak":"20","prezioa":["Bazkidea: 55 €","Ez-bazkidea: 80 €"]}'::jsonb, '{}'::jsonb
  ),
  (
    'ik-autoerreskatea-2026', 'ikastaroa', 3, true, true,
    'Eskaladako autoerreskatea', 'Autorrescate en escalada',
    'Larrialdietan jarduteko teknikak: maniobrak, jaitsierak eta erreskate-sistemak.',
    'Técnicas de actuación en emergencias: maniobras, descensos y sistemas de rescate.',
    'Maiatzak 23–24', '23–24 de mayo', '23–24', 'Maiatza', 'Mayo', 'Ikastaroa · Mañaria', 'Curso · Mañaria',
    '2026-05-23', '2026-05-24', '{}', 'https://images.unsplash.com/photo-1551524559-8af4e6624178?w=700&q=80&auto=format&fit=crop', 16, 12, 'open', true, 2, null, null, 'Esperientzia beharrezkoa', 'Se requiere experiencia',
    '{"noiz":"Maiatzak 23 eta 24","non":"Mañaria","plazak":"16"}'::jsonb, '{}'::jsonb
  ),
  (
    'ir-bidarrai-2026', 'irteera', 4, true, true,
    'Iparraldeko ehun mendiak', 'Cien montes de Iparralde',
    'Iparla (1.044 m) eta Behorlegi (1.265 m) inguruko irteera, Ipar Euskal Herrian.',
    'Salida por el entorno de Iparla (1.044 m) y Behorlegi (1.265 m), en Iparralde.',
    'Iraila 12–13', '12–13 de septiembre', '12–13', 'Iraila', 'Septiembre', 'Iparla – Behorlegi', 'Iparla – Behorlegi',
    '2026-09-12', '2026-09-13', '{}', 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=900&q=80&auto=format&fit=crop', 40, 31, 'open', true, 2, null, null, 'Ertaina', 'Media',
    '{"noiz":"Irailak 12 eta 13 · 2026","non":"Ipar Euskal Herria","geltokiak":["06:00 Bilbo (Begoña)","06:15 Kalero","06:20 San Miguel","06:30 Miradores (Ariz)"]}'::jsonb, '{}'::jsonb
  ),
  (
    'ir-besaide-2026', 'irteera', 5, true, true,
    'Oroimenaren eguna Besaiden', 'Día del recuerdo en Besaide',
    'Besaideko oroimen-eguna, mendizaleak gogoratzeko urteroko hitzordua.',
    'Día del recuerdo en Besaide, cita anual en memoria de los montañeros.',
    'Iraila 20', '20 de septiembre', '20', 'Iraila', 'Septiembre', 'Irteera', 'Salida',
    '2026-09-20', '2026-09-20', '{}', 'https://images.unsplash.com/photo-1454496522488-7a8e488e8606?w=900&q=80&auto=format&fit=crop', 50, 0, 'soon', false, 1, null, null, 'Erraza', 'Fácil',
    '{}'::jsonb, '{}'::jsonb
  ),
  (
    'ir-bardenak-2026', 'irteera', 6, true, true,
    'Bardeak', 'Las Bardenas',
    'Nafarroako Bardeak: Pisquerra (465 m) eta Rallón (493 m), paisaia lehor ikusgarrian.',
    'Bardenas de Navarra: Pisquerra (465 m) y Rallón (493 m), en un paisaje árido espectacular.',
    'Urria 3–4', '3–4 de octubre', '3–4', 'Urria', 'Octubre', 'Irteera', 'Salida',
    '2026-10-03', '2026-10-04', '{}', 'https://images.unsplash.com/photo-1470770841072-f978cf4d019e?w=900&q=80&auto=format&fit=crop', 45, 40, 'open', true, 2, null, null, 'Ertaina', 'Media',
    '{"noiz":"Urriak 3 eta 4 · 2026","non":"Nafarroako Bardeak","geltokiak":["Bilbo 6:30","El Kalero 6:40","San Miguel 6:50","Basauri 7:00"]}'::jsonb, '{}'::jsonb
  ),
  (
    'ja-mendi-jardunaldiak-2026', 'jardunaldia', 7, true, true,
    'Mendi jardunaldiak', 'Jornadas de montaña',
    'Azaroko lau asteartez, mendiari buruzko hitzaldi eta jardunaldien zikloa.',
    'Cuatro martes de noviembre, ciclo de charlas y jornadas sobre montaña.',
    'Azaroa 3·10·17·24', 'Noviembre 3·10·17·24', '3·10·17·24', 'Azaroa', 'Noviembre', 'Jardunaldia', 'Jornada',
    '2026-11-03', '2026-11-24', array['2026-11-03'::date,'2026-11-10'::date,'2026-11-17'::date,'2026-11-24'::date],
    'https://images.unsplash.com/photo-1486870591958-9b9d0d1dda99?w=900&q=80&auto=format&fit=crop', 60, 0, 'soon', false, null, null, null, 'Ertaina', 'Media',
    '{}'::jsonb, '{}'::jsonb
  ),
  (
    'ir-castrovalnera-2026', 'irteera', 9, true, true,
    'Castrovalnera', 'Castrovalnera',
    'Castrovalnera (1.718 m), urteko azken irteera handietako bat.',
    'Castrovalnera (1.718 m), una de las grandes salidas finales del año.',
    'Abendua 13', '13 de diciembre', '13', 'Abendua', 'Diciembre', 'Irteera', 'Salida',
    '2026-12-13', '2026-12-13', '{}', 'https://images.unsplash.com/photo-1551632811-561732d1e306?w=900&q=80&auto=format&fit=crop', 40, 18, 'open', true, 1, null, null, 'Zaila', 'Difícil',
    '{}'::jsonb, '{}'::jsonb
  ),
  (
    'ir-pirinioak-2027-borradorea', 'irteera', 12, true, true,
    'Uda Pirinioetan · zirriborroa', 'Verano en Pirineos · borrador',
    'Egitaraua eta aterpea ixten ari gara 2027ko udarako.',
    'Cerrando refugio y etapas para la salida estival de 2027.',
    'Uztaila 2027', 'Julio 2027', '17–19', 'Uztaila', 'Julio', 'Borrador oculto', 'Borrador oculto',
    '2027-07-17', '2027-07-19', '{}', 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=900&q=80&auto=format&fit=crop', 45, 0, 'hidden', false, 3, null, null, 'Ertaina', 'Media',
    '{}'::jsonb, '{}'::jsonb
  )
on conflict (id) do nothing;

insert into public.gallery_albums (id, year, title_eu, title_es, description_eu, description_es, source_type, source_url, cover_url, activity_id, is_hidden, sort_order)
values
  ('alb-2026-irteerak', 2026, 'Neguko eta Udaberriko Irteerak · Anboto', 'Salidas de Invierno y Primavera · Anboto', 'Anbotoko neguko zeharkaldia eta mendi giroa.', 'Travesía invernal al Anboto y ambiente de grupo.', 'google_photos', 'https://photos.google.com/', '/img/galeria/2026/foto-01.jpg', 'ir-anboto-negua-2026', false, 1),
  ('alb-2026-ikastaroak', 2026, 'Mendi Eskola · Orientazioa eta Eskalada', 'Escuela de Montaña · Orientación y Escalada', 'Pagomakurreko orientazio praktika eta formazio saioak.', 'Prácticas de orientación en Pagomakurre y cursos técnicos.', 'local', '', '/img/galeria/2026/foto-12.jpg', 'ik-orientazioa-2026', false, 2),
  ('alb-2025-oroigarriak', 2025, '2025eko Irteerak eta Elkarte Bizitza', 'Salidas y Vida Social 2025', '2025eko denboraldiko argazki bilduma.', 'Álbum fotográfico de la temporada 2025.', 'google_photos', 'https://photos.google.com/', '/img/galeria/2025/foto-01.jpg', null, false, 1)
on conflict (id) do nothing;

insert into public.gallery_photos (id, album_id, url, thumb_url, caption_eu, caption_es, sort_order)
values
  ('gp-2026-01', 'alb-2026-irteerak', '/img/galeria/2026/foto-01.jpg', '/img/galeria/2026/foto-01.jpg', 'Baskonia Mendi Taldea · 2026', 'Baskonia Mendi Taldea · 2026', 1),
  ('gp-2026-02', 'alb-2026-irteerak', '/img/galeria/2026/foto-02.jpg', '/img/galeria/2026/foto-02.jpg', 'Baskonia Mendi Taldea · 2026', 'Baskonia Mendi Taldea · 2026', 2),
  ('gp-2026-03', 'alb-2026-irteerak', '/img/galeria/2026/foto-03.jpg', '/img/galeria/2026/foto-03.jpg', 'Baskonia Mendi Taldea · 2026', 'Baskonia Mendi Taldea · 2026', 3),
  ('gp-2026-12', 'alb-2026-ikastaroak', '/img/galeria/2026/foto-12.jpg', '/img/galeria/2026/foto-12.jpg', 'Baskonia Mendi Taldea · 2026', 'Baskonia Mendi Taldea · 2026', 1),
  ('gp-2026-13', 'alb-2026-ikastaroak', '/img/galeria/2026/foto-13.jpg', '/img/galeria/2026/foto-13.jpg', 'Baskonia Mendi Taldea · 2026', 'Baskonia Mendi Taldea · 2026', 2),
  ('gp-2025-01', 'alb-2025-oroigarriak', '/img/galeria/2025/foto-01.jpg', '/img/galeria/2025/foto-01.jpg', 'Baskonia Mendi Taldea · 2025', 'Baskonia Mendi Taldea · 2025', 1),
  ('gp-2025-02', 'alb-2025-oroigarriak', '/img/galeria/2025/foto-02.jpg', '/img/galeria/2025/foto-02.jpg', 'Baskonia Mendi Taldea · 2025', 'Baskonia Mendi Taldea · 2025', 2)
on conflict (id) do nothing;

insert into public.season_tariffs (year, club_rates, age_rules, federation_rates)
values (
  2027,
  '{"Adulto": 11.00, "Juvenil": 2.50, "Infantil": 2.00, "SocioNuevo": 22.00}'::jsonb,
  '{"juvenil_from": 14, "adulto_from": 18}'::jsonb,
  '{
    "modalities": {
      "t_recreativa": {"estado": 25.67, "estado_beneficiario": 16.24, "pirineos": 44.66, "pirineos_beneficiario": 25.73, "mundo": 91.58, "mundo_beneficiario": 49.19, "fedme": 2.50, "club_category": "Infantil"},
      "infantil": {"estado": 25.67, "estado_beneficiario": 16.24, "pirineos": 44.66, "pirineos_beneficiario": 25.73, "mundo": 91.58, "mundo_beneficiario": 49.19, "fedme": 2.50, "club_category": "Infantil"},
      "juvenil": {"estado": 31.39, "estado_beneficiario": 19.10, "pirineos": 50.38, "pirineos_beneficiario": 28.59, "mundo": 97.30, "mundo_beneficiario": 52.05, "fedme": 8.00, "club_category": "Juvenil"},
      "adulto": {"estado": 95.91, "pirineos": 114.90, "mundo": 161.82, "fedme": 15.50, "club_category": "Adulto"},
      "beneficiario": {"estado": 87.55, "pirineos": 106.54, "mundo": 153.46, "fedme": 15.50, "club_category": "Adulto"},
      "mayor65": {"estado": 71.56, "pirineos": 90.55, "mundo": 137.47, "fedme": 15.50, "club_category": "Adulto"},
      "beneficiario65": {"estado": 63.20, "pirineos": 82.19, "mundo": 129.11, "fedme": 15.50, "club_category": "Adulto"}
    },
    "addons": {"esqui_alpino": 38.44, "snow": 50.99, "btt": 21.56, "expediciones": 2065.62},
    "procedures": {"ampliacion": 3.50, "duplicado": 3.50}
  }'::jsonb
)
on conflict (year) do update set
  club_rates = excluded.club_rates,
  federation_rates = excluded.federation_rates,
  updated_at = now();

insert into public.season_tariffs (year, club_rates, age_rules, federation_rates)
select 2026, club_rates, age_rules, federation_rates
from public.season_tariffs where year = 2027
on conflict (year) do nothing;

-- ============================================================================
-- 10. DAR ALTA DE ADMINISTRADORES (EJECUTAR TRAS CREAR USUARIOS EN AUTH)
-- Sustituye el email por el usuario creado en Authentication -> Users:
--
--   insert into public.admin_profiles (user_id, email, full_name, role)
--   select id, email, 'Junta Directiva', 'admin_tesoreria'
--   from auth.users
--   where email = 'junta@baskoniamt.com'
--   on conflict (user_id) do update set role = excluded.role;
--
-- (Usa 'editor_web' si solo debe editar salidas/crónicas/galería sin ver socios.)
--
-- LIMPIEZA RÁPIDA ANTES DE PRODUCCIÓN (OPCIONAL):
--   truncate table public.izena_emateak, public.member_federations,
--     public.member_dues, public.sepa_remittances, public.members restart identity cascade;
-- ============================================================================
