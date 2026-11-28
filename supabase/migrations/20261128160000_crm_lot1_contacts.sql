-- v1.28.0 — LOT 1 CRM, sous-lot 1.2 : contacts et entreprises.
-- Additif : table crm_saved_views, fonction crm_merge_contacts, verrou sur
-- profiles.hubspot_owner_id (trigger séparé, la fonction existante n'est pas modifiée).
-- Prérequis : 20261128140000_crm_lot1_foundation.sql.

-- ─── verrou profiles.hubspot_owner_id ────────────────────────────────────────
-- La policy « Users can update own profile » laisserait un utilisateur changer
-- sa propre correspondance HubSpot : seuls un Admin, le service_role ou une
-- connexion SQL directe (sans JWT : migrations, éditeur SQL) le peuvent.
create or replace function public.profiles_protect_hubspot_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') in ('', 'service_role') or public.profiles_is_admin() then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.hubspot_owner_id is not null)
     or (tg_op = 'UPDATE' and new.hubspot_owner_id is distinct from old.hubspot_owner_id) then
    raise exception 'PROFILES_HUBSPOT_OWNER_LOCKED: only an Admin can change profiles.hubspot_owner_id'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.profiles_protect_hubspot_owner() from public, anon;

drop trigger if exists profiles_protect_hubspot_owner on public.profiles;
create trigger profiles_protect_hubspot_owner
  before insert or update of hubspot_owner_id on public.profiles
  for each row execute function public.profiles_protect_hubspot_owner();

-- ─── vues enregistrées (CA-REC-3) ────────────────────────────────────────────
create table if not exists public.crm_saved_views (
  id uuid primary key default gen_random_uuid(),
  object text not null check (object in ('contacts', 'companies', 'deals', 'quotes')),
  name text not null check (btrim(name) <> ''),
  config jsonb not null default '{}'::jsonb,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  shared boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists crm_saved_views_owner_idx on public.crm_saved_views (object, owner_id);

drop trigger if exists crm_saved_views_set_updated_at on public.crm_saved_views;
create trigger crm_saved_views_set_updated_at before update on public.crm_saved_views
  for each row execute function public.crm_set_updated_at();

alter table public.crm_saved_views enable row level security;
drop policy if exists crm_saved_views_select on public.crm_saved_views;
create policy crm_saved_views_select on public.crm_saved_views
  for select to authenticated
  using (public.crm_is_member() and (owner_id = auth.uid() or shared));
-- Seul l'admin partage une vue.
drop policy if exists crm_saved_views_insert on public.crm_saved_views;
create policy crm_saved_views_insert on public.crm_saved_views
  for insert to authenticated
  with check (public.crm_is_member() and owner_id = auth.uid() and (not shared or public.crm_is_admin()));
drop policy if exists crm_saved_views_update on public.crm_saved_views;
create policy crm_saved_views_update on public.crm_saved_views
  for update to authenticated
  using (public.crm_is_member() and (owner_id = auth.uid() or public.crm_is_admin()))
  with check (public.crm_is_member() and (owner_id = auth.uid() or public.crm_is_admin()) and (not shared or public.crm_is_admin()));
drop policy if exists crm_saved_views_delete on public.crm_saved_views;
create policy crm_saved_views_delete on public.crm_saved_views
  for delete to authenticated
  using (public.crm_is_member() and (owner_id = auth.uid() or public.crm_is_admin()));
grant select, insert, update, delete on table public.crm_saved_views to authenticated;

-- ─── fusion de contacts (CA-CON-5) ───────────────────────────────────────────
-- Rattache transactions, devis, tâches, activités et entreprises du contact absorbé
-- au contact conservé, archive l'absorbé (merged_into) et trace l'opération.
-- security invoker : la RLS de l'appelant s'applique.
create or replace function public.crm_merge_contacts(keep_id uuid, absorb_id uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  absorbed public.crm_contacts%rowtype;
begin
  if not public.crm_is_member() then
    raise exception 'crm_forbidden' using errcode = '42501';
  end if;
  if keep_id is null or absorb_id is null or keep_id = absorb_id then
    raise exception 'crm_merge_invalid';
  end if;
  select * into absorbed from public.crm_contacts where id = absorb_id and merged_into is null for update;
  if not found or not exists (select 1 from public.crm_contacts where id = keep_id and merged_into is null) then
    raise exception 'crm_merge_not_found';
  end if;

  update public.crm_deals set contact_id = keep_id where contact_id = absorb_id;
  update public.crm_quotes set contact_id = keep_id where contact_id = absorb_id;
  update public.crm_tasks set contact_id = keep_id where contact_id = absorb_id;
  update public.crm_activities set contact_id = keep_id where contact_id = absorb_id;
  insert into public.crm_contact_companies (contact_id, company_id, role)
    select keep_id, company_id, role from public.crm_contact_companies where contact_id = absorb_id
    on conflict (contact_id, company_id) do nothing;
  delete from public.crm_contact_companies where contact_id = absorb_id;

  update public.crm_contacts
  set merged_into = keep_id, archived_at = coalesce(archived_at, now())
  where id = absorb_id;

  insert into public.crm_activities (kind, meta, contact_id, origin)
  values ('system',
          jsonb_build_object('event', 'contact_merged', 'absorbed_id', absorb_id,
                             'absorbed_name', btrim(coalesce(absorbed.first_name, '') || ' ' || coalesce(absorbed.last_name, '')),
                             'absorbed_email', absorbed.email, 'absorbed_phone', absorbed.phone),
          keep_id, 'system');
end;
$$;
revoke all on function public.crm_merge_contacts(uuid, uuid) from public, anon;
grant execute on function public.crm_merge_contacts(uuid, uuid) to authenticated;
