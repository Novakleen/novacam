-- v1.32.1 — LOT 1 CRM, correctif 1.6.1 (CA-TAC-9 / CA-ACT-6, retour Nova PO).
-- Un contact réel loggé depuis la fiche contact (sans deal_id) remet aussi à zéro le compteur
-- « jours sans activité » de toutes les transactions OUVERTES de ce contact (les retire des
-- dormantes). Additif : CREATE OR REPLACE de crm_activities_contact_touch, search_path fixé,
-- idempotent. Aucune table hors crm_* touchée. Aucun montant. Pas d'envoi d'e-mail/SMS.
-- Prérequis : migration CRM 1.6 (crm_activities_contact_touch).

create or replace function public.crm_activities_contact_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.kind not in ('note_contact', 'call', 'email', 'sms', 'whatsapp') then
    return null;
  end if;
  if new.contact_id is not null then
    update public.crm_contacts
    set last_real_contact_at = greatest(coalesce(last_real_contact_at, new.occurred_at), new.occurred_at)
    where id = new.contact_id
      and last_real_contact_at is distinct from greatest(coalesce(last_real_contact_at, new.occurred_at), new.occurred_at);
    -- Sans deal_id (fiche contact) : toutes les transactions ouvertes de ce contact.
    if new.deal_id is null then
      update public.crm_deals d
      set last_real_contact_at = greatest(coalesce(d.last_real_contact_at, new.occurred_at), new.occurred_at)
      where d.contact_id = new.contact_id
        and exists (
          select 1 from public.crm_list_values lv
          where lv.list = 'stage' and lv.code = d.stage and coalesce(lv.meta->>'family', 'open') = 'open'
        )
        and d.last_real_contact_at is distinct from greatest(coalesce(d.last_real_contact_at, new.occurred_at), new.occurred_at);
    end if;
  end if;
  return null;
end;
$$;

-- Reprise : uniquement last_real_contact_at des transactions ouvertes, à partir des contacts
-- réels déjà loggés sur la fiche contact (sans deal_id). Idempotente.
update public.crm_deals d
set last_real_contact_at = greatest(coalesce(d.last_real_contact_at, a.last_at), a.last_at)
from (
  select contact_id, max(occurred_at) as last_at
  from public.crm_activities
  where kind in ('note_contact', 'call', 'email', 'sms', 'whatsapp')
    and contact_id is not null and deal_id is null
  group by contact_id
) a
where d.contact_id = a.contact_id
  and exists (
    select 1 from public.crm_list_values lv
    where lv.list = 'stage' and lv.code = d.stage and coalesce(lv.meta->>'family', 'open') = 'open'
  )
  and d.last_real_contact_at is distinct from greatest(coalesce(d.last_real_contact_at, a.last_at), a.last_at);
