-- v1.27.0 — LOT 1 CRM, sous-lot 1.1 : fondation (schéma, rôles, listes, paramètres).
--
-- Additif uniquement : nouvelles tables crm_* + hubspot_owner_map, fonctions crm_*.
-- Seule extension d'une table existante : profiles.hubspot_owner_id (nullable, CA-IMP-2).
-- contacts, quotes, tasks et projects existants ne sont pas touchés (tables crm_* neuves).
-- Base vide : aucune donnée métier, seulement les listes de valeurs (§ 9.3) et les
-- paramètres admin à leur valeur initiale (§ 11.1 : vide / « à confirmer »).
--
-- Rôles (profils existants, aucun compte créé) :
--   profiles.role = 'Admin'   -> admin CRM (tout, y compris paramètres)
--   profiles.role = 'Manager' -> commercial (tout le CRM sauf paramètres / listes / modèles)
--   autres rôles              -> aucun accès CRM

-- ─── rôles ───────────────────────────────────────────────────────────────────

create or replace function public.crm_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case p.role when 'Admin' then 'admin' when 'Manager' then 'commercial' end
  from public.profiles p
  where p.id = auth.uid();
$$;

create or replace function public.crm_is_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.crm_role() in ('admin', 'commercial'), false);
$$;

create or replace function public.crm_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.crm_role() = 'admin', false);
$$;

revoke all on function public.crm_role() from public, anon;
revoke all on function public.crm_is_member() from public, anon;
revoke all on function public.crm_is_admin() from public, anon;
grant execute on function public.crm_role() to authenticated;
grant execute on function public.crm_is_member() to authenticated;
grant execute on function public.crm_is_admin() to authenticated;

create or replace function public.crm_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ─── configuration (admin) ───────────────────────────────────────────────────

-- Paramètres commerciaux (§ 11.1) : une ligne par clé, valeur jsonb.
create table if not exists public.crm_settings (
  key text primary key,
  value jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

-- Listes de valeurs modifiables par l'admin (CA-IMP-3).
create table if not exists public.crm_list_values (
  id uuid primary key default gen_random_uuid(),
  list text not null check (list in (
    'stage', 'prestation', 'service', 'source', 'loss_reason', 'client_type',
    'contact_status', 'company_type', 'quote_status', 'language', 'segment'
  )),
  code text not null,
  label text not null,
  sort integer not null default 0,
  active boolean not null default true,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (list, code)
);

-- CA-IMP-2 : seule extension d'une table existante, une colonne nullable sur profiles
-- (aucune donnée modifiée). La table de correspondance porte aussi les owners
-- HubSpot désactivés, sans profil Novacam.
alter table public.profiles add column if not exists hubspot_owner_id text;
create unique index if not exists profiles_hubspot_owner_id_uidx
  on public.profiles (hubspot_owner_id) where hubspot_owner_id is not null;

-- Correspondance owner HubSpot -> profil Novacam (ou « inactif / sans correspondance »).
create table if not exists public.hubspot_owner_map (
  hubspot_owner_id text primary key,
  profile_id uuid references public.profiles (id) on delete set null,
  label text,
  status text not null default 'unmatched' check (status in ('mapped', 'inactive', 'unmatched')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists hubspot_owner_map_profile_uidx
  on public.hubspot_owner_map (profile_id) where profile_id is not null;

create table if not exists public.crm_products (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  unit text not null default 'piece',
  price_ht numeric(12,2),
  tranche_m2 numeric(10,2),
  tax_category text,
  names jsonb not null default '{}'::jsonb,
  descriptions jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  hubspot_id text unique,
  hubspot_created_at timestamptz,
  hubspot_source text,
  import_batch_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.crm_quote_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  variant text not null default 'standard' check (variant in ('standard', 'syndic')),
  blocks jsonb not null default '[]'::jsonb,
  version integer not null default 1,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);

create table if not exists public.crm_quote_template_versions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.crm_quote_templates (id) on delete cascade,
  version integer not null,
  blocks jsonb not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  unique (template_id, version)
);

create table if not exists public.crm_message_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  channel text not null check (channel in ('email', 'sms', 'call_note', 'whatsapp')),
  language text not null default 'fr' check (language in ('fr', 'nl', 'en')),
  subject text,
  body text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);

-- ─── données CRM (admin + commercial) ────────────────────────────────────────

create table if not exists public.crm_companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  vat_number text unique,
  domain text,
  street text,
  street_number text,
  postal_code text,
  city text,
  country text default 'BE',
  phone text,
  type text,
  status text,
  owner_id uuid references public.profiles (id) on delete set null,
  archived_at timestamptz,
  hubspot_id text unique,
  hubspot_created_at timestamptz,
  hubspot_source text,
  import_batch_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);

create table if not exists public.crm_contacts (
  id uuid primary key default gen_random_uuid(),
  first_name text,
  last_name text,
  email text,
  phone text,
  street text,
  street_number text,
  postal_code text,
  city text,
  country text default 'BE',
  language text not null default 'fr' check (language in ('fr', 'nl', 'en')),
  client_type text,
  status text not null default 'prospect',
  source text,
  owner_id uuid references public.profiles (id) on delete set null,
  do_not_contact boolean not null default false,
  archived_at timestamptz,
  merged_into uuid references public.crm_contacts (id) on delete set null,
  hubspot_id text unique,
  hubspot_created_at timestamptz,
  hubspot_source text,
  import_batch_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  -- CA-CON-1 : prénom ou nom, et e-mail ou téléphone (l'import peut déroger).
  constraint crm_contacts_identity check (
    import_batch_id is not null
    or (
      coalesce(btrim(first_name), '') || coalesce(btrim(last_name), '') <> ''
      and coalesce(btrim(email), '') || coalesce(btrim(phone), '') <> ''
    )
  )
);
create index if not exists crm_contacts_email_idx on public.crm_contacts (lower(email));
create index if not exists crm_contacts_phone_idx on public.crm_contacts (phone);

create table if not exists public.crm_contact_companies (
  contact_id uuid not null references public.crm_contacts (id) on delete cascade,
  company_id uuid not null references public.crm_companies (id) on delete cascade,
  role text,
  created_at timestamptz not null default now(),
  primary key (contact_id, company_id)
);

create table if not exists public.crm_deals (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  pipeline text not null default 'prospects',
  stage text not null default 'nouveau',
  contact_id uuid references public.crm_contacts (id) on delete restrict,
  company_id uuid references public.crm_companies (id) on delete set null,
  owner_id uuid references public.profiles (id) on delete set null,
  prestation_type text,
  services text[] not null default '{}',
  surface_m2 numeric(10,2),
  roof_support text,
  source text,
  segment text,
  site_street text,
  site_number text,
  site_postal_code text,
  site_city text,
  site_country text default 'BE',
  amount_ht numeric(12,2),
  amount_origin text check (amount_origin in ('accepted', 'recommended', 'manual')),
  intervention_date date,
  wake_date date,
  meeting_date date,
  loss_reason text,
  loss_class text check (loss_class in ('KEEP', 'HOLD', 'DQ')),
  loss_comment text,
  loss_unconfirmed boolean not null default false,
  reopen_date date,
  price_phrase text,
  is_test boolean not null default false,
  cadence text check (cadence in ('standard', 'syndic')),
  stage_changed_at timestamptz not null default now(),
  last_real_contact_at timestamptz,
  closed_at timestamptz,
  hubspot_id text unique,
  hubspot_created_at timestamptz,
  hubspot_source text,
  import_batch_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  -- CA-TRA-1/2 : owner, contact, type et source obligatoires (sauf processus d'import).
  constraint crm_deals_required check (
    import_batch_id is not null
    or (owner_id is not null and contact_id is not null
        and prestation_type is not null and source is not null)
  ),
  -- CA-PER-1 : pas de « Perdu » sans motif. CA-TRA-6 : pas de « Parqué » sans date de réveil.
  constraint crm_deals_lost_reason check (stage <> 'perdu' or loss_reason is not null),
  constraint crm_deals_parked_wake check (stage <> 'parque' or wake_date is not null or import_batch_id is not null)
);
create index if not exists crm_deals_stage_idx on public.crm_deals (stage);
create index if not exists crm_deals_contact_idx on public.crm_deals (contact_id);

create table if not exists public.crm_quote_counters (
  year integer primary key,
  last_value integer not null default 0
);

create table if not exists public.crm_quotes (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  deal_id uuid not null references public.crm_deals (id) on delete restrict,
  contact_id uuid references public.crm_contacts (id) on delete set null,
  company_id uuid references public.crm_companies (id) on delete set null,
  owner_id uuid references public.profiles (id) on delete set null,
  title text,
  language text not null default 'fr' check (language in ('fr', 'nl', 'en')),
  template_id uuid references public.crm_quote_templates (id) on delete set null,
  template_version integer,
  variant text not null default 'standard' check (variant in ('standard', 'syndic')),
  vat_rate numeric(4,2) not null default 21 check (vat_rate in (0, 6, 21)),
  validity_date date,
  validity_reason text,
  status text not null default 'brouillon' check (status in (
    'brouillon', 'pret', 'envoye', 'accepte', 'refuse', 'expire', 'remplace'
  )),
  version integer not null default 1,
  previous_quote_id uuid references public.crm_quotes (id) on delete set null,
  formulas jsonb not null default '[]'::jsonb,
  snapshot jsonb,
  amount_ht numeric(12,2),
  sent_at timestamptz,
  accepted_at date,
  accepted_channel text check (accepted_channel in ('email', 'phone', 'on_site')),
  accepted_formula integer,
  accepted_proof text,
  accepted_month text,
  internal_note text,
  is_test boolean not null default false,
  hubspot_id text unique,
  hubspot_quote_number text,
  hubspot_created_at timestamptz,
  hubspot_source text,
  import_batch_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  -- CA-DEV-5 : pas d'envoi sans date de validité.
  constraint crm_quotes_validity check (status not in ('envoye', 'accepte') or validity_date is not null or import_batch_id is not null)
);
create index if not exists crm_quotes_deal_idx on public.crm_quotes (deal_id);

create table if not exists public.crm_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  type text not null default 'other' check (type in ('call', 'email', 'sms', 'whatsapp', 'visit', 'other')),
  due_date date not null,
  owner_id uuid references public.profiles (id) on delete set null,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  status text not null default 'todo' check (status in ('todo', 'done', 'cancelled')),
  origin text not null default 'manual' check (origin in ('manual', 'cadence', 'review', 'alert')),
  cadence text check (cadence in ('standard', 'syndic')),
  cadence_step integer,
  is_exit boolean not null default false,
  message_template_id uuid references public.crm_message_templates (id) on delete set null,
  message_subject text,
  message_body text,
  deal_id uuid references public.crm_deals (id) on delete cascade,
  contact_id uuid references public.crm_contacts (id) on delete cascade,
  quote_id uuid references public.crm_quotes (id) on delete cascade,
  done_at timestamptz,
  result text,
  hubspot_id text unique,
  hubspot_created_at timestamptz,
  hubspot_source text,
  import_batch_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);
create index if not exists crm_tasks_owner_due_idx on public.crm_tasks (owner_id, due_date) where status = 'todo';

create table if not exists public.crm_activities (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in (
    'note_contact', 'note_internal', 'call', 'email', 'sms', 'whatsapp', 'system'
  )),
  body text,
  meta jsonb not null default '{}'::jsonb,
  pinned boolean not null default false,
  deal_id uuid references public.crm_deals (id) on delete cascade,
  contact_id uuid references public.crm_contacts (id) on delete cascade,
  company_id uuid references public.crm_companies (id) on delete cascade,
  quote_id uuid references public.crm_quotes (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null default auth.uid(),
  origin text not null default 'manual' check (origin in ('manual', 'system', 'import')),
  occurred_at timestamptz not null default now(),
  edited_at timestamptz,
  hubspot_id text unique,
  hubspot_created_at timestamptz,
  hubspot_source text,
  import_batch_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists crm_activities_contact_idx on public.crm_activities (contact_id, occurred_at desc);
create index if not exists crm_activities_deal_idx on public.crm_activities (deal_id, occurred_at desc);
create index if not exists crm_activities_company_idx on public.crm_activities (company_id, occurred_at desc);

-- ─── règles serveur ──────────────────────────────────────────────────────────

-- CA-DEV-13 : numéro D-AAAA-NNNN attribué à l'insertion, sans trou ni doublon
-- (compteur verrouillé par ligne ; les devis ne se suppriment pas).
create or replace function public.crm_quotes_assign_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  y integer := extract(year from (now() at time zone 'Europe/Brussels'))::integer;
  n integer;
begin
  if new.number is null and new.import_batch_id is null then
    insert into public.crm_quote_counters (year, last_value) values (y, 1)
    on conflict (year) do update set last_value = public.crm_quote_counters.last_value + 1
    returning last_value into n;
    new.number := 'D-' || y || '-' || lpad(n::text, 4, '0');
  end if;
  return new;
end;
$$;
revoke all on function public.crm_quotes_assign_number() from public, anon, authenticated;

-- CA-DEV-10 : un devis envoyé est figé (prix, TVA, formules).
create or replace function public.crm_quotes_freeze()
returns trigger
language plpgsql
as $$
begin
  if old.status not in ('brouillon', 'pret')
     and (new.formulas is distinct from old.formulas
          or new.vat_rate is distinct from old.vat_rate
          or new.language is distinct from old.language
          or new.snapshot is distinct from old.snapshot) then
    raise exception 'crm_quote_frozen: créer une nouvelle version pour modifier un devis envoyé';
  end if;
  return new;
end;
$$;

-- CA-PER-3 + CA-TRA-4/5/7 : contrôles d'étape et historique.
create or replace function public.crm_deals_guard()
returns trigger
language plpgsql
as $$
declare
  requires text;
  reason_class text;
begin
  if new.stage = 'perdu' and new.import_batch_id is null
     and (tg_op = 'INSERT' or old.stage is distinct from 'perdu' or new.loss_reason is distinct from old.loss_reason) then
    select meta->>'requires', meta->>'class' into requires, reason_class
    from public.crm_list_values where list = 'loss_reason' and code = new.loss_reason;
    if not found then
      raise exception 'crm_loss_reason_unknown: %', new.loss_reason;
    end if;
    if requires = 'reopen_date' and new.reopen_date is null then
      raise exception 'crm_loss_requires_reopen_date';
    end if;
    if requires in ('comment', 'competitor') and coalesce(btrim(new.loss_comment), '') = '' then
      raise exception 'crm_loss_requires_comment';
    end if;
    new.loss_class := coalesce(reason_class, 'KEEP');
    new.closed_at := coalesce(new.closed_at, now());
  end if;

  if tg_op = 'UPDATE' and new.stage is distinct from old.stage and new.import_batch_id is null then
    if new.stage = 'devis_envoye' and old.stage not in ('perdu', 'parque') and not exists (
      select 1 from public.crm_quotes q
      where q.deal_id = new.id and q.status in ('envoye', 'accepte', 'expire')
    ) then
      raise exception 'crm_stage_requires_sent_quote';
    end if;
    if new.stage = 'signe' and not exists (
      select 1 from public.crm_quotes q where q.deal_id = new.id and q.status = 'accepte'
    ) then
      raise exception 'crm_stage_requires_accepted_quote';
    end if;
    if old.stage = 'perdu' then
      new.closed_at := null;
    end if;
    new.stage_changed_at := now();
    insert into public.crm_activities (kind, body, meta, deal_id, contact_id, origin)
    values ('system', null,
            jsonb_build_object('event', 'stage_change', 'from', old.stage, 'to', new.stage,
                               'loss_reason', new.loss_reason),
            new.id, new.contact_id, 'system');
  end if;
  return new;
end;
$$;

-- CA-ACT-2 : auteur et horodatage non modifiables ; modification marquée.
-- CA-ACT-6 : un contact réel remet à zéro le compteur de dormance.
create or replace function public.crm_activities_guard()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' then
    new.author_id := old.author_id;
    new.created_at := old.created_at;
    new.occurred_at := old.occurred_at;
    new.kind := old.kind;
    if old.kind = 'system' and (new.body is distinct from old.body or new.meta is distinct from old.meta) then
      raise exception 'crm_system_activity_readonly';
    end if;
    if new.body is distinct from old.body then
      new.edited_at := now();
    end if;
    return new;
  end if;
  if new.kind in ('note_contact', 'call', 'email', 'sms', 'whatsapp') and new.deal_id is not null then
    update public.crm_deals
    set last_real_contact_at = greatest(coalesce(last_real_contact_at, new.occurred_at), new.occurred_at)
    where id = new.deal_id;
  end if;
  return new;
end;
$$;

-- CA-MOD-6 : chaque modification des blocs d'un modèle archive la version précédente.
create or replace function public.crm_quote_templates_version()
returns trigger
language plpgsql
as $$
begin
  if new.blocks is distinct from old.blocks then
    insert into public.crm_quote_template_versions (template_id, version, blocks, created_by)
    values (old.id, old.version, old.blocks, auth.uid())
    on conflict (template_id, version) do nothing;
    new.version := old.version + 1;
  end if;
  return new;
end;
$$;

drop trigger if exists crm_quotes_assign_number on public.crm_quotes;
create trigger crm_quotes_assign_number before insert on public.crm_quotes
  for each row execute function public.crm_quotes_assign_number();
drop trigger if exists crm_quotes_freeze on public.crm_quotes;
create trigger crm_quotes_freeze before update on public.crm_quotes
  for each row execute function public.crm_quotes_freeze();
drop trigger if exists crm_deals_guard on public.crm_deals;
create trigger crm_deals_guard before insert or update on public.crm_deals
  for each row execute function public.crm_deals_guard();
drop trigger if exists crm_activities_guard on public.crm_activities;
create trigger crm_activities_guard before insert or update on public.crm_activities
  for each row execute function public.crm_activities_guard();
drop trigger if exists crm_quote_templates_version on public.crm_quote_templates;
create trigger crm_quote_templates_version before update on public.crm_quote_templates
  for each row execute function public.crm_quote_templates_version();

do $$
declare t text;
begin
  foreach t in array array[
    'crm_list_values', 'hubspot_owner_map', 'crm_products', 'crm_quote_templates',
    'crm_message_templates', 'crm_companies', 'crm_contacts', 'crm_deals', 'crm_quotes', 'crm_tasks'
  ] loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.crm_set_updated_at()',
      t || '_set_updated_at', t
    );
  end loop;
end;
$$;

-- ─── RLS ─────────────────────────────────────────────────────────────────────

-- Configuration : lecture CRM (admin + commercial), écriture admin seulement.
do $$
declare t text;
begin
  foreach t in array array[
    'crm_settings', 'crm_list_values', 'hubspot_owner_map', 'crm_products',
    'crm_quote_templates', 'crm_quote_template_versions', 'crm_message_templates'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_crm_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.crm_is_member())', t || '_crm_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_write', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.crm_is_admin()) with check (public.crm_is_admin())',
      t || '_admin_write', t
    );
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
  end loop;
end;
$$;

-- Données : admin + commercial lisent, créent et modifient ; seul l'admin supprime.
do $$
declare t text;
begin
  foreach t in array array[
    'crm_companies', 'crm_contacts', 'crm_contact_companies', 'crm_deals', 'crm_quotes', 'crm_tasks'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_crm_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.crm_is_member())', t || '_crm_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_crm_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.crm_is_member())', t || '_crm_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_crm_update', t);
    execute format(
      'create policy %I on public.%I for update to authenticated using (public.crm_is_member()) with check (public.crm_is_member())',
      t || '_crm_update', t
    );
    execute format('drop policy if exists %I on public.%I', t || '_admin_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.crm_is_admin())', t || '_admin_delete', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
  end loop;
end;
$$;

-- Les devis ne se suppriment pas (numérotation sans trou) : aucune policy delete.
drop policy if exists crm_quotes_admin_delete on public.crm_quotes;
revoke delete on table public.crm_quotes from authenticated;

-- Activités : CA-ACT-3, les événements système ne sont supprimables par personne
-- côté client ; une note manuelle l'est par son auteur ou l'admin.
alter table public.crm_activities enable row level security;
drop policy if exists crm_activities_crm_select on public.crm_activities;
create policy crm_activities_crm_select on public.crm_activities
  for select to authenticated using (public.crm_is_member());
drop policy if exists crm_activities_crm_insert on public.crm_activities;
create policy crm_activities_crm_insert on public.crm_activities
  for insert to authenticated with check (public.crm_is_member() and (kind <> 'system' or origin = 'system'));
drop policy if exists crm_activities_crm_update on public.crm_activities;
create policy crm_activities_crm_update on public.crm_activities
  for update to authenticated using (public.crm_is_member()) with check (public.crm_is_member());
drop policy if exists crm_activities_delete on public.crm_activities;
create policy crm_activities_delete on public.crm_activities
  for delete to authenticated
  using (kind <> 'system' and (public.crm_is_admin() or (public.crm_is_member() and author_id = auth.uid())));
grant select, insert, update, delete on table public.crm_activities to authenticated;

-- Compteur de numérotation : jamais accessible en direct.
alter table public.crm_quote_counters enable row level security;
revoke all on table public.crm_quote_counters from anon, authenticated;

-- ─── listes de valeurs (§ 9.3, F3, F4) ───────────────────────────────────────

insert into public.crm_list_values (list, code, label, sort, active, meta) values
  ('stage', 'nouveau', 'Nouveau', 10, true, '{"family":"open"}'),
  ('stage', 'devis_envoye', 'Devis envoyé', 20, true, '{"family":"open"}'),
  ('stage', 'decision', 'Décision en cours', 30, true, '{"family":"open"}'),
  ('stage', 'signe', 'Signé – à planifier', 40, true, '{"family":"won"}'),
  ('stage', 'planifie', 'Planifié', 50, true, '{"family":"won"}'),
  ('stage', 'realise', 'Réalisé', 60, true, '{"family":"won"}'),
  ('stage', 'facture', 'Facturé', 70, true, '{"family":"won"}'),
  ('stage', 'parque', 'Parqué (pour plus tard)', 80, true, '{"family":"parked"}'),
  ('stage', 'perdu', 'Perdu', 90, true, '{"family":"lost"}'),
  ('prestation', 'toiture', 'Toiture', 10, true, '{}'),
  ('prestation', 'facade', 'Façade', 20, true, '{}'),
  ('prestation', 'panneaux_solaires', 'Panneaux solaires', 30, true, '{}'),
  ('prestation', 'gouttieres', 'Gouttières', 40, true, '{}'),
  ('prestation', 'entretien', 'Entretien', 50, true, '{}'),
  ('prestation', 'autre', 'Autre', 60, true, '{}'),
  ('service', 'SC', 'SC', 10, true, '{}'),
  ('service', 'SPRE', 'SPRE', 20, true, '{}'),
  ('service', 'SCSTE', 'SCSTE', 30, true, '{}'),
  ('service', 'FCHOT', 'FCHOT', 40, true, '{}'),
  ('service', 'FCSTE', 'FCSTE', 50, true, '{}'),
  ('service', 'SP', 'SP', 60, true, '{}'),
  ('service', 'GUT', 'GUT', 70, true, '{}'),
  ('service', 'SPRAQ', 'SPRAQ', 80, true, '{}'),
  ('service', 'GI', 'GI', 90, true, '{}'),
  ('service', 'SPRO', 'SPRO', 100, true, '{}'),
  ('service', 'SCRAP', 'SCRAP', 110, true, '{}'),
  ('service', 'SPRE24', 'SPRE24', 120, true, '{}'),
  ('source', 'paid_social', 'Publicité Meta / TikTok', 10, true, '{"hubspot":"PAID_SOCIAL"}'),
  ('source', 'offline', 'Saisie / prospection', 20, true, '{"hubspot":"OFFLINE"}'),
  ('source', 'organic_search', 'Recherche web', 30, true, '{"hubspot":"ORGANIC_SEARCH"}'),
  ('source', 'direct', 'Direct', 40, true, '{"hubspot":"DIRECT_TRAFFIC"}'),
  ('source', 'social_media', 'Réseaux sociaux', 50, true, '{"hubspot":"SOCIAL_MEDIA"}'),
  ('source', 'recommandation', 'Recommandation', 60, true, '{}'),
  ('source', 'appel_entrant', 'Appel entrant', 70, true, '{}'),
  ('source', 'client_existant', 'Client existant', 80, true, '{}'),
  ('source', 'autre', 'Autre', 90, true, '{}'),
  ('loss_reason', 'prix', 'Prix trop élevé', 10, true, '{"class":"KEEP"}'),
  ('loss_reason', 'pas_de_reponse', 'Pas de réponse (après le message de sortie)', 20, true, '{"class":"KEEP","warn_exit_message":true}'),
  ('loss_reason', 'timing', 'Timing / pas prioritaire', 30, true, '{"class":"HOLD","requires":"reopen_date"}'),
  ('loss_reason', 'concurrent', 'Concurrent', 40, true, '{"class":"HOLD","requires":"competitor"}'),
  ('loss_reason', 'deja_fait', 'Déjà fait / fait soi-même', 50, true, '{"class":"HOLD"}'),
  ('loss_reason', 'abandonne', 'Projet abandonné / annulé', 60, true, '{"class":"HOLD"}'),
  ('loss_reason', 'support_non_eligible', 'Support non éligible (amiante…)', 70, true, '{"class":"HOLD"}'),
  ('loss_reason', 'vente_demenagement', 'Vente / déménagement', 80, true, '{"class":"DQ"}'),
  ('loss_reason', 'hors_zone', 'Hors zone', 90, true, '{"class":"DQ","no_reopen":true}'),
  ('loss_reason', 'doublon', 'Doublon / test / clone', 100, true, '{"class":"DQ","exclude_kpi":true}'),
  ('loss_reason', 'autre', 'Autre', 110, true, '{"class":"KEEP","requires":"comment"}'),
  ('loss_reason', 'import_non_renseigne', 'Non renseigné (import)', 900, false, '{"class":"KEEP","import_only":true}'),
  ('client_type', 'particulier', 'Particulier', 10, true, '{"segment":"particulier"}'),
  ('client_type', 'syndic', 'Syndic', 20, true, '{"segment":"b2b","variant":"syndic"}'),
  ('client_type', 'acp', 'ACP / copropriété', 30, true, '{"segment":"b2b","variant":"syndic"}'),
  ('client_type', 'agence_immobiliere', 'Agence immobilière', 40, true, '{"segment":"b2b"}'),
  ('client_type', 'gestionnaire_bien', 'Gestionnaire de bien', 50, true, '{"segment":"b2b"}'),
  ('client_type', 'promoteur', 'Promoteur', 60, true, '{"segment":"b2b"}'),
  ('client_type', 'installateur_couvreur', 'Installateur PV / couvreur', 70, true, '{"segment":"b2b"}'),
  ('client_type', 'autre', 'Autre', 80, true, '{}'),
  ('contact_status', 'prospect', 'Prospect', 10, true, '{}'),
  ('contact_status', 'client', 'Client', 20, true, '{}'),
  ('contact_status', 'plus_tard', 'À recontacter plus tard', 30, true, '{}'),
  ('contact_status', 'injoignable', 'Injoignable', 40, true, '{}'),
  ('contact_status', 'deja_pris_en_charge', 'Déjà pris en charge', 50, true, '{}'),
  ('contact_status', 'exclu', 'Exclu', 60, true, '{}'),
  ('company_type', 'syndic', 'Syndic', 10, true, '{}'),
  ('company_type', 'agence_immobiliere', 'Agence immobilière', 20, true, '{}'),
  ('company_type', 'acp', 'ACP / copropriété', 30, true, '{}'),
  ('company_type', 'gestionnaire_bien', 'Gestionnaire de bien', 40, true, '{}'),
  ('company_type', 'installateur_pv', 'Installateur PV', 50, true, '{}'),
  ('company_type', 'couvreur', 'Couvreur', 60, true, '{}'),
  ('company_type', 'promoteur', 'Promoteur', 70, true, '{}'),
  ('company_type', 'public', 'Public / logement social', 80, true, '{}'),
  ('company_type', 'autre', 'Autre', 90, true, '{}'),
  ('quote_status', 'brouillon', 'Brouillon', 10, true, '{}'),
  ('quote_status', 'pret', 'Prêt', 20, true, '{}'),
  ('quote_status', 'envoye', 'Envoyé', 30, true, '{}'),
  ('quote_status', 'accepte', 'Accepté', 40, true, '{}'),
  ('quote_status', 'refuse', 'Refusé', 50, true, '{}'),
  ('quote_status', 'expire', 'Expiré', 60, true, '{}'),
  ('quote_status', 'remplace', 'Remplacé', 70, true, '{}'),
  ('language', 'fr', 'Français', 10, true, '{}'),
  ('language', 'nl', 'Nederlands', 20, true, '{}'),
  ('language', 'en', 'English', 30, true, '{}'),
  ('segment', 'particulier', 'Particulier', 10, true, '{}'),
  ('segment', 'b2b', 'B2B / collectif', 20, true, '{}')
on conflict (list, code) do nothing;

-- ─── paramètres admin, valeurs initiales v2.2 (§ 11.1, CA-PAR-2) ─────────────
-- Valeurs tranchées le 28/11 (Remy 13:50 et Chief KOOK), préremplies et éditables.
-- Restent vides : tolérance % et les deux prix gouttières (hautes / accessibles).
-- Le motif « Autre » est une ligne de crm_list_values (active = interrupteur).

insert into public.crm_settings (key, value) values
  ('default_validity_days', '90'),
  ('pricing_mode', '"ferme"'),
  ('measure_tolerance_pct', 'null'),
  ('payment_delay_days', '7'),
  ('deposit', '{"allowed":"no","pct":null}'),
  ('gutter_price_high', 'null'),
  ('gutter_price_accessible', 'null'),
  ('third_formula', '{"enabled":false,"label":""}'),
  ('cadence_standard', '[{"day":3,"type":"email","title":"Relance J+3"},{"day":8,"type":"call","title":"Relance J+8"},{"day":14,"type":"email","title":"Message de sortie J+14","exit":true}]'),
  ('cadence_syndic', '{"steps":[],"exit":{"mode":"before_meeting","days":7}}'),
  ('syndic_threshold_ht', '3000'),
  ('tt_proposal', '{"moment":"after_site_check","channel":"email"}'),
  ('out_of_zone', '{"mode":"outside_countries","countries":["BE"],"communes":[]}'),
  ('discount_tiers', '[{"tier":0,"label":"Bonus sans baisse de prix","max_pct":0}]'),
  ('validity_alert_days', '7'),
  ('dormant_days', '14'),
  ('ready_unsent_hours', '48'),
  ('won_stale_days', '7')
on conflict (key) do nothing;
