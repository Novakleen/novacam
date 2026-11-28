-- v1.29.0 — LOT 1 CRM, sous-lot 1.3 : transactions et pipeline.
-- Additif : deux triggers AFTER (transactions, devis). Les fonctions et
-- contraintes du sous-lot 1.1 ne sont pas modifiées.
-- Prérequis : migration CRM sous-lot 1.1 (socle) ; le sous-lot 1.2 n’est pas requis.

-- ─── effets d'un changement de transaction ──────────────────────────────────
-- CA-PER-4 : date de réouverture → tâche « Réexamen – <transaction> » pour l'owner.
-- CA-PER-5 : Perdu (ou Parqué) → tâches de relance automatiques restantes annulées.
-- CA-PER-8 : réouverture d'une perdue → ancien motif conservé dans l'historique.
-- CA-PER-9 : motif / « non confirmé » modifiés après clôture → tracés.
-- Décision KOOK : passage à « Réalisé » → tâche « Proposer Toit Tranquille »
--   (après le contrôle sur place), avec le modèle de message associé s'il existe.
create or replace function public.crm_deals_after_change()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  tt jsonb;
  tpl record;
  lang text;
begin
  if new.import_batch_id is not null then
    return null;
  end if;

  if new.stage in ('perdu', 'parque') and old.stage is distinct from new.stage then
    update public.crm_tasks
    set status = 'cancelled', result = 'cadence arrêtée : ' || new.stage
    where deal_id = new.id and origin = 'cadence' and status = 'todo';
  end if;

  if new.stage = 'perdu' and new.reopen_date is not null
     and (old.stage is distinct from 'perdu' or old.reopen_date is distinct from new.reopen_date)
     and not exists (
       select 1 from public.crm_tasks
       where deal_id = new.id and origin = 'review' and status = 'todo' and due_date = new.reopen_date
     ) then
    insert into public.crm_tasks (title, type, due_date, owner_id, origin, deal_id, contact_id)
    values ('Réexamen – ' || new.name, 'call', new.reopen_date, new.owner_id, 'review', new.id, new.contact_id);
  end if;

  if old.stage = 'perdu' and new.stage <> 'perdu' then
    insert into public.crm_activities (kind, meta, deal_id, contact_id, origin)
    values ('system', jsonb_build_object(
              'event', 'reopened', 'to', new.stage, 'old_loss_reason', old.loss_reason,
              'old_loss_class', old.loss_class, 'old_loss_comment', old.loss_comment,
              'old_loss_unconfirmed', old.loss_unconfirmed),
            new.id, new.contact_id, 'system');
  elsif old.stage = 'perdu' and new.stage = 'perdu'
     and (old.loss_reason is distinct from new.loss_reason
          or old.loss_unconfirmed is distinct from new.loss_unconfirmed
          or old.loss_comment is distinct from new.loss_comment
          or old.reopen_date is distinct from new.reopen_date) then
    insert into public.crm_activities (kind, meta, deal_id, contact_id, origin)
    values ('system', jsonb_build_object(
              'event', 'loss_updated', 'loss_reason', new.loss_reason, 'loss_class', new.loss_class,
              'loss_unconfirmed', new.loss_unconfirmed, 'old_loss_reason', old.loss_reason,
              'old_loss_unconfirmed', old.loss_unconfirmed),
            new.id, new.contact_id, 'system');
  end if;

  if new.stage = 'realise' and old.stage is distinct from 'realise' then
    select value into tt from public.crm_settings where key = 'tt_proposal';
    if coalesce(tt->>'moment', 'after_site_check') = 'after_site_check' and not exists (
      select 1 from public.crm_tasks
      where deal_id = new.id and origin = 'alert' and title like 'Proposer Toit Tranquille%' and status <> 'cancelled'
    ) then
      select language into lang from public.crm_contacts where id = new.contact_id;
      select id, subject, body into tpl from public.crm_message_templates
      where active and name ilike '%toit tranquille%'
      order by (language = coalesce(lang, 'fr')) desc, created_at
      limit 1;
      insert into public.crm_tasks (title, type, due_date, owner_id, origin, deal_id, contact_id,
                                    message_template_id, message_subject, message_body)
      values ('Proposer Toit Tranquille – ' || new.name,
              case coalesce(tt->>'channel', 'email') when 'sms' then 'sms' when 'call' then 'call' else 'email' end,
              (now() at time zone 'Europe/Brussels')::date, new.owner_id, 'alert', new.id, new.contact_id,
              tpl.id, tpl.subject, tpl.body);
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists crm_deals_after_change on public.crm_deals;
create trigger crm_deals_after_change after update on public.crm_deals
  for each row execute function public.crm_deals_after_change();

-- ─── effets d'un changement de devis ────────────────────────────────────────
-- CA-TRA-4 : devis « Envoyé » → la transaction en « Nouveau » passe en « Devis envoyé ».
-- CA-TRA-8 : montant = devis accepté, sinon dernier devis envoyé (formule recommandée),
--            sinon saisie manuelle conservée ; l'origine est enregistrée.
create or replace function public.crm_quotes_after_change()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  d public.crm_deals%rowtype;
  amount numeric(12,2);
  origin text;
begin
  select * into d from public.crm_deals where id = new.deal_id;
  if not found or d.import_batch_id is not null then
    return null;
  end if;

  if new.status = 'envoye' and d.stage = 'nouveau' then
    update public.crm_deals set stage = 'devis_envoye' where id = d.id;
  end if;

  select q.amount_ht, 'accepted' into amount, origin
  from public.crm_quotes q
  where q.deal_id = d.id and q.status = 'accepte' and q.amount_ht is not null
  order by q.accepted_at desc nulls last, q.updated_at desc
  limit 1;
  if amount is null then
    select q.amount_ht, 'recommended' into amount, origin
    from public.crm_quotes q
    where q.deal_id = d.id and q.sent_at is not null and q.status <> 'remplace' and q.amount_ht is not null
    order by q.sent_at desc
    limit 1;
  end if;
  if amount is not null then
    update public.crm_deals set amount_ht = amount, amount_origin = origin
    where id = d.id and (amount_ht is distinct from amount or amount_origin is distinct from origin);
  end if;
  return null;
end;
$$;

drop trigger if exists crm_quotes_after_change on public.crm_quotes;
create trigger crm_quotes_after_change after insert or update of status, amount_ht, sent_at, accepted_at on public.crm_quotes
  for each row execute function public.crm_quotes_after_change();
