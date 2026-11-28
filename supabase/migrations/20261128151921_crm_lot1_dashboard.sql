-- v1.32.0 — LOT 1 CRM, sous-lot 1.6 : tableau de bord hebdomadaire et alertes.
-- Additif : colonnes crm_contacts.last_real_contact_at, crm_quotes.ready_at, crm_tasks.alert_kind ;
-- fonctions et triggers nouveaux ; 2 paramètres admin VIDES (baseline et objectif du tableau de
-- bord : aucun montant dans le dépôt, saisis par l'admin). Aucune table hors crm_* touchée.
-- Retours recette 1.5 : revoke DELETE crm_quotes pour anon ; expiration à 00:15 Bruxelles été comme hiver.
-- Alertes in-app uniquement (tâches, listes, compteurs) : aucun e-mail ni SMS.
-- Prérequis : migrations CRM 1.1 à 1.5 appliquées (pg_cron activé par la 1.5).

-- ─── paramètres du tableau de bord (CA-TDB-3, CA-TDB-4) ─────────────────────
-- Baseline « € signés par devis créé » et sa cohorte de référence : saisies par l'admin.
insert into public.crm_settings (key, value) values
  ('dashboard_baseline', '{"value":null,"quotes":null,"amount_ht":null,"period":null,"old_value":null}'),
  ('dashboard_target_per_quote', 'null')
on conflict (key) do nothing;

-- ─── CA-ACT-6 : dernier contact réel du contact ─────────────────────────────
-- (le dernier contact réel de la transaction est tenu depuis 1.1 par crm_activities_guard)
alter table public.crm_contacts add column if not exists last_real_contact_at timestamptz;

create or replace function public.crm_activities_contact_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.kind in ('note_contact', 'call', 'email', 'sms', 'whatsapp') and new.contact_id is not null then
    update public.crm_contacts
    set last_real_contact_at = greatest(coalesce(last_real_contact_at, new.occurred_at), new.occurred_at)
    where id = new.contact_id
      and last_real_contact_at is distinct from greatest(coalesce(last_real_contact_at, new.occurred_at), new.occurred_at);
  end if;
  return null;
end;
$$;

drop trigger if exists crm_activities_contact_touch on public.crm_activities;
create trigger crm_activities_contact_touch after insert on public.crm_activities
  for each row execute function public.crm_activities_contact_touch();

-- Reprise de l'historique (idempotente).
update public.crm_contacts c
set last_real_contact_at = a.last_at
from (
  select contact_id, max(occurred_at) as last_at
  from public.crm_activities
  where kind in ('note_contact', 'call', 'email', 'sms', 'whatsapp') and contact_id is not null
  group by contact_id
) a
where a.contact_id = c.id and c.last_real_contact_at is distinct from a.last_at
  and (c.last_real_contact_at is null or c.last_real_contact_at < a.last_at);

-- ─── devis « prêt » depuis quand (CA-TDB-6 : prêt non envoyé > 48 h) ─────────
alter table public.crm_quotes add column if not exists ready_at timestamptz;

create or replace function public.crm_quotes_ready_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'pret' and (tg_op = 'INSERT' or old.status is distinct from 'pret') then
    new.ready_at := now();
  elsif new.status <> 'pret' then
    new.ready_at := null;
  elsif tg_op = 'UPDATE' then
    new.ready_at := old.ready_at;
  end if;
  return new;
end;
$$;

drop trigger if exists crm_quotes_ready_at on public.crm_quotes;
create trigger crm_quotes_ready_at before insert or update of status on public.crm_quotes
  for each row execute function public.crm_quotes_ready_at();

-- ─── tâches d'alerte (CA-TAC-12, CA-TAC-13) ─────────────────────────────────
-- alert_kind identifie une alerte : 'validity_AAAAMMJJ' (une par devis et date de validité,
-- une prolongation en crée une nouvelle) ou 'tt_proposal'.
alter table public.crm_tasks add column if not exists alert_kind text;
create unique index if not exists crm_tasks_quote_alert_idx
  on public.crm_tasks (quote_id, alert_kind) where alert_kind is not null and quote_id is not null;

-- Variables d'une transaction (devis accepté, sinon dernier envoyé) pour les messages d'alerte.
create or replace function public.crm_deal_vars(d_id uuid)
returns jsonb
language sql
stable
set search_path = public
as $$
  select coalesce(
    (select public.crm_cadence_vars(q.id) from public.crm_quotes q
     where q.deal_id = d_id
     order by (q.status = 'accepte') desc, q.sent_at desc nulls last, q.created_at desc limit 1),
    (select jsonb_build_object(
       'contact.prenom', coalesce(c.first_name, ''), 'contact.nom', coalesce(c.last_name, ''),
       'adresse', coalesce(nullif(concat_ws(', ', nullif(concat_ws(' ', d.site_street, d.site_number), ''),
                                            nullif(concat_ws(' ', d.site_postal_code, d.site_city), '')), ''), d.name),
       'numero', '', 'owner.prenom', coalesce(split_part(p.full_name, ' ', 1), ''),
       'date_reunion', coalesce(to_char(d.meeting_date, 'DD/MM/YYYY'), ''), 'validite', '',
       '_lang', coalesce(c.language, 'fr'))
     from public.crm_deals d
     left join public.crm_contacts c on c.id = d.contact_id
     left join public.profiles p on p.id = d.owner_id
     where d.id = d_id))
$$;

-- CA-TAC-13 : la tâche « Proposer Toit Tranquille » (créée en 1.3 au passage à « Réalisé », après le
-- contrôle sur place) porte le modèle « proposer_tt » dans la langue du contact, variables remplies.
create or replace function public.crm_tasks_alert_message()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  vars jsonb;
  m public.crm_message_templates%rowtype;
begin
  if new.import_batch_id is not null or new.deal_id is null or new.origin <> 'alert' then
    return new;
  end if;
  if new.title like 'Proposer Toit Tranquille%' then
    new.alert_kind := coalesce(new.alert_kind, 'tt_proposal');
    vars := public.crm_deal_vars(new.deal_id);
    select * into m from public.crm_message_templates
    where code = 'proposer_tt' and active and language in (vars->>'_lang', 'fr')
    order by (language = vars->>'_lang') desc limit 1;
    if found then
      new.message_template_id := m.id;
      new.message_subject := m.subject;
      new.message_body := m.body;
    end if;
  end if;
  if coalesce(new.message_body, '') like '%{{%' or coalesce(new.message_subject, '') like '%{{%' then
    vars := coalesce(vars, public.crm_deal_vars(new.deal_id));
    new.message_subject := public.crm_message_fill(new.message_subject, vars);
    new.message_body := public.crm_message_fill(new.message_body, vars);
  end if;
  return new;
end;
$$;

drop trigger if exists crm_tasks_alert_message on public.crm_tasks;
create trigger crm_tasks_alert_message before insert on public.crm_tasks
  for each row execute function public.crm_tasks_alert_message();

-- CA-TAC-12 : J−N avant la validité d'un devis envoyé non accepté → « Prolonger ou relancer » pour
-- l'owner (N = validity_alert_days, défaut 7). Une seule tâche par devis et date de validité.
-- Droits de l'appelant (RLS) : appelée chaque nuit par pg_cron et à l'ouverture des relances.
create or replace function public.crm_alerts_run()
returns integer
language plpgsql
set search_path = public
as $$
declare
  days integer;
  today date := (now() at time zone 'Europe/Brussels')::date;
  q public.crm_quotes%rowtype;
  d public.crm_deals%rowtype;
  vars jsonb;
  m public.crm_message_templates%rowtype;
  n integer := 0;
begin
  select coalesce((value #>> '{}')::integer, 7) into days from public.crm_settings where key = 'validity_alert_days';
  days := coalesce(days, 7);
  for q in
    select * from public.crm_quotes x
    where x.status = 'envoye' and x.import_batch_id is null and x.validity_date is not null
      and x.validity_date >= today and x.validity_date - days <= today
      and not exists (select 1 from public.crm_tasks t
                      where t.quote_id = x.id and t.alert_kind = 'validity_' || to_char(x.validity_date, 'YYYYMMDD'))
  loop
    select * into d from public.crm_deals where id = q.deal_id;
    continue when d.stage in ('perdu', 'parque');
    vars := public.crm_cadence_vars(q.id);
    select * into m from public.crm_message_templates
    where code = 'prolonger_relancer' and active and language in (vars->>'_lang', 'fr')
    order by (language = vars->>'_lang') desc limit 1;
    insert into public.crm_tasks (title, type, due_date, owner_id, origin, alert_kind, deal_id, contact_id, quote_id,
      message_template_id, message_subject, message_body)
    values ('Prolonger ou relancer – ' || q.number, 'email', greatest(q.validity_date - days, today), d.owner_id, 'alert',
      'validity_' || to_char(q.validity_date, 'YYYYMMDD'), q.deal_id, coalesce(q.contact_id, d.contact_id), q.id,
      m.id, public.crm_message_fill(m.subject, vars), public.crm_message_fill(m.body, vars))
    on conflict do nothing;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.crm_alerts_run() from public, anon;
grant execute on function public.crm_alerts_run() to authenticated;

-- Chaque nuit à 23:30 UTC (00:30 Bruxelles en hiver, 01:30 en été), après l'expiration de 23:15 UTC.
-- pg_cron est activé par la migration 1.5. Idempotent.
create extension if not exists pg_cron;
do $$
begin
  if exists (select 1 from cron.job where jobname = 'crm_alerts_run') then
    perform cron.unschedule('crm_alerts_run');
  end if;
  perform cron.schedule('crm_alerts_run', '30 23 * * *', 'select public.crm_alerts_run()');
end $$;

-- ─── retours recette 1.5 (Nova PO) ──────────────────────────────────────────
-- 1) Les devis ne se suppriment pas : aucun droit DELETE pour anon non plus.
revoke delete on table public.crm_quotes from anon;

-- 3) Expiration à 00:15 Bruxelles toute l'année : 23:15 UTC (heure d'hiver) et 22:15 UTC
-- (heure d'été). La fonction est idempotente : le passage « en trop » ne change rien.
-- Remplace le job unique du 1.5 (même nom), sans doublon.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'crm_quotes_expire_due') then
    perform cron.unschedule('crm_quotes_expire_due');
  end if;
  if exists (select 1 from cron.job where jobname = 'crm_quotes_expire_due_summer') then
    perform cron.unschedule('crm_quotes_expire_due_summer');
  end if;
  perform cron.schedule('crm_quotes_expire_due', '15 23 * * *', 'select public.crm_quotes_expire_due()');
  perform cron.schedule('crm_quotes_expire_due_summer', '15 22 * * *', 'select public.crm_quotes_expire_due()');
end $$;
