-- v1.30.0 — LOT 1 CRM, sous-lot 1.4 : devis par blocs.
-- Additif : 2 colonnes sur crm_quotes, 4 fonctions, 2 triggers, données initiales
-- (catalogue sans prix, 2 modèles de devis). Aucune fonction ni contrainte des sous-lots
-- précédents n'est modifiée ; aucune table existante hors crm_* n'est touchée.
-- Prérequis : migrations CRM 1.1 (socle) et 1.3 (transactions) appliquées.

alter table public.crm_quotes add column if not exists clean_roof_guarantee boolean not null default false;
alter table public.crm_quotes add column if not exists extension_reason text;

-- ─── remises du devis (CA-TAC-7, CA-DEV-14) ─────────────────────────────────
-- Une entrée par remise de formule ou de ligne : formules → lignes → discount.
create or replace function public.crm_quote_discount_entries(f jsonb)
returns table (entry jsonb)
language sql
immutable
as $$
  select jsonb_build_object('formula', x.fi - 1, 'line', null, 'tier', x.f->'discount'->'tier',
           'pct', coalesce((x.f->'discount'->>'pct')::numeric, 0), 'counterpart', x.f->'discount'->>'counterpart')
  from jsonb_array_elements(coalesce(f, '[]'::jsonb)) with ordinality as x(f, fi)
  where jsonb_typeof(x.f->'discount') = 'object'
  union all
  select jsonb_build_object('formula', x.fi - 1, 'line', y.li - 1, 'code', y.l->>'code', 'tier', y.l->'discount'->'tier',
           'pct', coalesce((y.l->'discount'->>'pct')::numeric, 0), 'counterpart', y.l->'discount'->>'counterpart',
           'amount', round(coalesce((y.l->>'qty')::numeric, 0) * coalesce((y.l->>'unit_price')::numeric, 0)
                           * coalesce((y.l->'discount'->>'pct')::numeric, 0) / 100, 2))
  from jsonb_array_elements(coalesce(f, '[]'::jsonb)) with ordinality as x(f, fi),
       jsonb_array_elements(case when jsonb_typeof(x.f->'lines') = 'array' then x.f->'lines' else '[]'::jsonb end) with ordinality as y(l, li)
  where jsonb_typeof(y.l->'discount') = 'object'
$$;

-- ─── montant HTVA d'une formule (CA-TRA-8, CA-DEV-16) ───────────────────────
-- Même calcul que l'éditeur : ligne = qté × PU − remise de ligne (arrondi au cent), puis remise
-- de formule. Une ligne Toit Tranquille / abonnement n'entre jamais dans le montant.
create or replace function public.crm_quote_formula_ht(f jsonb)
returns numeric
language sql
immutable
set search_path = public
as $$
  select round(coalesce(sum(round(round(coalesce((l.v->>'qty')::numeric, 0) * coalesce((l.v->>'unit_price')::numeric, 0), 2)
                                  * (1 - coalesce((l.v->'discount'->>'pct')::numeric, 0) / 100), 2)), 0)
               * (1 - coalesce((f->'discount'->>'pct')::numeric, 0) / 100), 2)
  from jsonb_array_elements(case when jsonb_typeof(f->'lines') = 'array' then f->'lines' else '[]'::jsonb end) as l(v)
  where not (coalesce(l.v->>'code', '') || ' ' || coalesce(l.v->'labels'->>'fr', '') || ' ' || coalesce(l.v->'labels'->>'nl', '')
             || ' ' || coalesce(l.v->'labels'->>'en', '')
             ~* 'toit[[:space:]-]*tranquille|rustig[[:space:]-]*dak|abonnement|subscription')
$$;

-- ─── règles du devis (avant écriture) ───────────────────────────────────────
-- CA-DEV-4/16 : Toit Tranquille jamais formule ni ligne ; 1 ou 2 formules (3 si activée).
-- CA-TAC-7    : remise = palier connu, % ≤ palier, contrepartie, phrase de prix ;
--               la 1re visite offerte (bonus inclus) n'est jamais une contrepartie.
-- CA-DEV-5/6/8/10/11 : cycle de vie (envoi, expiration, prolongation, acceptation).
create or replace function public.crm_quotes_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  today date := (now() at time zone 'Europe/Brussels')::date;
  third jsonb;
  max_formulas integer;
  tiers jsonb;
  tier jsonb;
  e jsonb;
  phrase text;
  allowed text[];
  idx integer;
  tt constant text := 'toit[[:space:]-]*tranquille|rustig[[:space:]-]*dak|abonnement|subscription';
  first_visit constant text := '(1re|1ère|1ere|premi[eè]re|first|1st|eerste|1e)[^a-z]+.*(visite|visit|bezoek)';
begin
  if new.import_batch_id is not null then
    return new;
  end if;

  if tg_op = 'INSERT' or new.formulas is distinct from old.formulas then
    select value into third from public.crm_settings where key = 'third_formula';
    max_formulas := 2 + (coalesce((third->>'enabled')::boolean, false))::int;
    if jsonb_typeof(new.formulas) <> 'array' or jsonb_array_length(new.formulas) > max_formulas then
      raise exception 'crm_quote_formula_count';
    end if;
    if exists (
      select 1 from jsonb_array_elements(new.formulas) as f(v)
      where coalesce(f.v->>'name', '') ~* tt
         or exists (
           select 1 from jsonb_array_elements(case when jsonb_typeof(f.v->'lines') = 'array' then f.v->'lines' else '[]'::jsonb end) as l(v)
           where coalesce(l.v->>'code', '') ~* tt or coalesce(l.v->'labels'->>'fr', '') ~* tt
              or coalesce(l.v->'labels'->>'nl', '') ~* tt or coalesce(l.v->'labels'->>'en', '') ~* tt)
    ) then
      raise exception 'crm_quote_tt_forbidden';
    end if;

    select value into tiers from public.crm_settings where key = 'discount_tiers';
    select price_phrase into phrase from public.crm_deals where id = new.deal_id;
    for e in select entry from public.crm_quote_discount_entries(new.formulas) loop
      select t.v into tier from jsonb_array_elements(coalesce(tiers, '[]'::jsonb)) as t(v)
      where (t.v->>'tier') = (e->>'tier') limit 1;
      if tier is null then
        raise exception 'crm_discount_tier_required';
      end if;
      if (e->>'pct')::numeric < 0 or (e->>'pct')::numeric > coalesce((tier->>'max_pct')::numeric, 0) then
        raise exception 'crm_discount_over_tier';
      end if;
      if coalesce(btrim(e->>'counterpart'), '') = '' then
        raise exception 'crm_discount_counterpart_required';
      end if;
      if (e->>'pct')::numeric > 0 and coalesce(btrim(phrase), '') = '' then
        raise exception 'crm_discount_price_phrase_required';
      end if;
      if lower(e->>'counterpart') ~ first_visit then
        raise exception 'crm_discount_counterpart_is_bonus';
      end if;
      tier := null;
    end loop;
  end if;

  if tg_op = 'UPDATE' then
    -- Prolongation d'un devis envoyé ou expiré : date plus tardive + motif (tracés après écriture).
    if old.status in ('envoye', 'expire') and new.validity_date is distinct from old.validity_date then
      if new.validity_date is null or new.validity_date <= old.validity_date or coalesce(btrim(new.extension_reason), '') = '' then
        raise exception 'crm_quote_extension_invalid';
      end if;
      if old.status = 'expire' and new.status = 'expire' and new.validity_date >= today then
        new.status := 'envoye';
      end if;
    elsif old.status not in ('brouillon', 'pret') and new.validity_date is distinct from old.validity_date then
      raise exception 'crm_quote_frozen';
    end if;
  end if;

  if tg_op = 'INSERT' and new.status not in ('brouillon', 'pret') then
    raise exception 'crm_quote_transition: nouveau devis en brouillon';
  end if;

  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if old.status = 'brouillon' then allowed := array['pret', 'envoye', 'remplace'];
    elsif old.status = 'pret' then allowed := array['brouillon', 'envoye', 'remplace'];
    elsif old.status = 'envoye' then allowed := array['accepte', 'refuse', 'expire', 'remplace'];
    elsif old.status = 'expire' then allowed := array['envoye', 'refuse', 'remplace'];
    elsif old.status = 'refuse' then allowed := array['remplace'];
    else allowed := array[]::text[];
    end if;
    if not (new.status = any(allowed)) then
      raise exception 'crm_quote_transition: % → %', old.status, new.status;
    end if;
    if new.status = 'envoye' then
      if new.validity_date is null or new.validity_date < today then
        raise exception 'crm_quote_expired';
      end if;
      if new.snapshot is null or jsonb_array_length(coalesce(new.snapshot->'blockers', '[]'::jsonb)) > 0 then
        raise exception 'crm_quote_send_blocked';
      end if;
      new.sent_at := coalesce(new.sent_at, now());
    end if;
    if new.status = 'expire' and (new.validity_date is null or new.validity_date >= today) then
      raise exception 'crm_quote_transition: pas encore expiré';
    end if;
    if new.status = 'accepte' then
      if old.validity_date < today then
        raise exception 'crm_quote_expired';
      end if;
      if new.accepted_formula is null or new.accepted_at is null or new.accepted_channel is null
         or coalesce(btrim(new.accepted_proof), '') = ''
         or new.accepted_formula < 0 or new.accepted_formula >= jsonb_array_length(new.formulas) then
        raise exception 'crm_quote_accept_incomplete';
      end if;
    end if;
  end if;

  -- CA-TRA-8 : montant HTVA calculé par le serveur (jamais celui envoyé par le client) :
  -- formule acceptée, sinon formule recommandée (à défaut la première). Le trigger 1.3 le
  -- reporte sur la transaction.
  if jsonb_typeof(new.formulas) = 'array' and jsonb_array_length(new.formulas) > 0 then
    if new.status = 'accepte' and new.accepted_formula is not null then
      idx := new.accepted_formula;
    else
      select coalesce(min(x.o - 1) filter (where x.v->'recommended' = 'true'::jsonb), 0)::int into idx
      from jsonb_array_elements(new.formulas) with ordinality as x(v, o);
    end if;
    new.amount_ht := public.crm_quote_formula_ht(new.formulas->idx);
  else
    new.amount_ht := null;
  end if;
  return new;
end;
$$;

drop trigger if exists crm_quotes_guard on public.crm_quotes;
create trigger crm_quotes_guard before insert or update on public.crm_quotes
  for each row execute function public.crm_quotes_guard();

-- ─── effets (après écriture) ────────────────────────────────────────────────
-- CA-DEV-10 : une nouvelle version marque la précédente « Remplacé ».
-- CA-DEV-11 / CA-TAC-5 : accepté → transaction « Signé – à planifier », cadence arrêtée ;
--                        refusé → cadence arrêtée.
-- CA-DEV-6 : prolongation tracée (date et motif). CA-TAC-7 : journal des remises.
create or replace function public.crm_quotes_lifecycle()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  d public.crm_deals%rowtype;
  e jsonb;
begin
  if new.import_batch_id is not null then
    return null;
  end if;
  select * into d from public.crm_deals where id = new.deal_id;

  if tg_op = 'INSERT' and new.previous_quote_id is not null then
    update public.crm_quotes set status = 'remplace'
    where id = new.previous_quote_id and status in ('brouillon', 'pret', 'envoye', 'expire', 'refuse');
  end if;

  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    insert into public.crm_activities (kind, meta, deal_id, contact_id, quote_id, origin)
    values ('system', jsonb_build_object('event', 'quote_status', 'number', new.number, 'from', old.status, 'to', new.status),
            new.deal_id, d.contact_id, new.id, 'system');
    if new.status in ('accepte', 'refuse') then
      update public.crm_tasks
      set status = 'cancelled', result = 'cadence arrêtée : devis ' || new.status
      where deal_id = new.deal_id and origin = 'cadence' and status = 'todo';
    end if;
    if new.status = 'accepte' and d.stage in (
      select code from public.crm_list_values where list = 'stage' and meta->>'family' = 'open'
    ) then
      update public.crm_deals set stage = 'signe' where id = d.id;
    end if;
  end if;

  if tg_op = 'UPDATE' and new.validity_date is distinct from old.validity_date and old.status in ('envoye', 'expire') then
    insert into public.crm_activities (kind, meta, deal_id, contact_id, quote_id, origin)
    values ('system', jsonb_build_object('event', 'validity_extended', 'number', new.number,
              'from', old.validity_date, 'to', new.validity_date, 'reason', new.extension_reason),
            new.deal_id, d.contact_id, new.id, 'system');
  end if;

  if tg_op = 'INSERT' or new.formulas is distinct from old.formulas then
    for e in
      select n.entry from public.crm_quote_discount_entries(new.formulas) n
      where tg_op = 'INSERT' or not exists (
        select 1 from public.crm_quote_discount_entries(old.formulas) o where o.entry = n.entry)
    loop
      insert into public.crm_activities (kind, meta, deal_id, contact_id, quote_id, origin)
      values ('system', e || jsonb_build_object('event', 'discount', 'number', new.number),
              new.deal_id, d.contact_id, new.id, 'system');
    end loop;
  end if;
  return null;
end;
$$;

drop trigger if exists crm_quotes_lifecycle on public.crm_quotes;
create trigger crm_quotes_lifecycle after insert or update on public.crm_quotes
  for each row execute function public.crm_quotes_lifecycle();

-- ─── CA-DEV-6 : expiration automatique ──────────────────────────────────────
-- Appelée par l'application à l'ouverture des devis (droits de l'appelant, RLS appliquée)
-- et chaque nuit par pg_cron si l'extension est installée.
create or replace function public.crm_quotes_expire_due()
returns integer
language sql
set search_path = public
as $$
  with expired as (
    update public.crm_quotes set status = 'expire'
    where status = 'envoye' and import_batch_id is null
      and validity_date < (now() at time zone 'Europe/Brussels')::date
    returning 1
  )
  select count(*)::integer from expired
$$;
revoke all on function public.crm_quotes_expire_due() from public, anon;
grant execute on function public.crm_quotes_expire_due() to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('crm_quotes_expire_due', '15 0 * * *', 'select public.crm_quotes_expire_due()');
  end if;
end;
$$;

-- ─── données initiales ──────────────────────────────────────────────────────
-- Catalogue : codes et libellés FR/NL/EN, SANS prix (dépôt public) ; l'admin saisit les prix.
-- GUT (accessibles) et GUTH (hautes) lisent les paramètres gutter_price_* (vides : PU manuel).
insert into public.crm_products (code, unit, tranche_m2, names, descriptions) values
  ('SC', 'm2_tranche', 20, $seed${"fr": "Nettoyage eau froide moyenne pression", "nl": "Reiniging koud water middeldruk", "en": "Cold-water medium-pressure cleaning"}$seed$::jsonb, $seed${"fr": "Nettoyage de la toiture à l’eau froide, moyenne pression (surface cleaner).", "nl": "Reiniging van het dak met koud water op middeldruk (surface cleaner).", "en": "Roof cleaning with cold water at medium pressure (surface cleaner)."}$seed$::jsonb),
  ('SCSTE', 'm2_tranche', 20, $seed${"fr": "Nettoyage eau chaude basse pression", "nl": "Reiniging warm water lage druk", "en": "Hot-water low-pressure cleaning"}$seed$::jsonb, $seed${"fr": "Nettoyage de la toiture à l’eau chaude, basse pression.", "nl": "Reiniging van het dak met warm water op lage druk.", "en": "Roof cleaning with hot water at low pressure."}$seed$::jsonb),
  ('SPRE', 'm2_tranche', 20, $seed${"fr": "Pulvérisation préventive (enzymes)", "nl": "Preventieve besproeiing (enzymen)", "en": "Preventive spraying (enzymes)"}$seed$::jsonb, $seed${"fr": "Traitement préventif par pulvérisation d’enzymes.", "nl": "Preventieve behandeling door besproeiing met enzymen.", "en": "Preventive treatment by spraying enzymes."}$seed$::jsonb),
  ('SPRAQ', 'm2_tranche', 20, $seed${"fr": "Pulvérisation préventive et curative", "nl": "Preventieve en curatieve besproeiing", "en": "Preventive and curative spraying"}$seed$::jsonb, $seed${"fr": "Traitement préventif et curatif (ammonium quaternaire).", "nl": "Preventieve en curatieve behandeling (quaternair ammonium).", "en": "Preventive and curative treatment (quaternary ammonium)."}$seed$::jsonb),
  ('SPRO', 'm2_tranche', 20, $seed${"fr": "Pulvérisation du produit du client", "nl": "Besproeiing met product van de klant", "en": "Spraying the customer’s product"}$seed$::jsonb, $seed${"fr": "Pulvérisation d’un produit fourni par le client.", "nl": "Besproeiing met een product geleverd door de klant.", "en": "Spraying a product supplied by the customer."}$seed$::jsonb),
  ('SCRAP', 'm2_tranche', 20, $seed${"fr": "Brossage manuel ou mécanique des mousses", "nl": "Manueel of mechanisch borstelen van mos", "en": "Manual or mechanical moss brushing"}$seed$::jsonb, $seed${"fr": "Retrait des mousses par brossage.", "nl": "Verwijderen van mos door borstelen.", "en": "Moss removal by brushing."}$seed$::jsonb),
  ('FCHOT', 'm2_tranche', 20, $seed${"fr": "Façade eau chaude (brique, béton)", "nl": "Gevel warm water (baksteen, beton)", "en": "Façade hot water (brick, concrete)"}$seed$::jsonb, $seed${"fr": "Nettoyage de façade à l’eau chaude.", "nl": "Gevelreiniging met warm water.", "en": "Façade cleaning with hot water."}$seed$::jsonb),
  ('FCSTE', 'm2_tranche', 20, $seed${"fr": "Façade vapeur (crépi)", "nl": "Gevel stoom (crepi)", "en": "Façade steam (render)"}$seed$::jsonb, $seed${"fr": "Nettoyage de façade à la vapeur.", "nl": "Gevelreiniging met stoom.", "en": "Façade cleaning with steam."}$seed$::jsonb),
  ('GUT', 'ml', null, $seed${"fr": "Gouttières accessibles", "nl": "Toegankelijke dakgoten", "en": "Accessible gutters"}$seed$::jsonb, $seed${"fr": "Nettoyage des gouttières accessibles, au mètre.", "nl": "Reiniging van toegankelijke dakgoten, per meter.", "en": "Cleaning of accessible gutters, per metre."}$seed$::jsonb),
  ('GUTH', 'ml', null, $seed${"fr": "Gouttières hautes", "nl": "Hoge dakgoten", "en": "High gutters"}$seed$::jsonb, $seed${"fr": "Nettoyage des gouttières hautes ou complexes, au mètre.", "nl": "Reiniging van hoge of complexe dakgoten, per meter.", "en": "Cleaning of high or complex gutters, per metre."}$seed$::jsonb),
  ('GUTD', 'piece', null, $seed${"fr": "Déconnexion de descente de gouttière", "nl": "Afkoppeling regenpijp", "en": "Downpipe disconnection"}$seed$::jsonb, $seed${"fr": "Déconnexion d’une descente de gouttière.", "nl": "Afkoppelen van een regenpijp.", "en": "Disconnecting a downpipe."}$seed$::jsonb),
  ('SP', 'm2_tranche', 5, $seed${"fr": "Nettoyage de panneaux photovoltaïques", "nl": "Reiniging zonnepanelen", "en": "Solar panel cleaning"}$seed$::jsonb, $seed${"fr": "Nettoyage des panneaux photovoltaïques.", "nl": "Reiniging van de zonnepanelen.", "en": "Cleaning of the solar panels."}$seed$::jsonb),
  ('ACRO', 'forfait', null, $seed${"fr": "Acrotères et bandeaux (formule projet)", "nl": "Dakranden en boeidelen (projectformule)", "en": "Parapets and fascias (project package)"}$seed$::jsonb, $seed${"fr": "Nettoyage des acrotères et bandeaux.", "nl": "Reiniging van dakranden en boeidelen.", "en": "Cleaning of parapets and fascias."}$seed$::jsonb),
  ('CD', 'forfait', null, $seed${"fr": "Coût de démarrage", "nl": "Opstartkosten", "en": "Start-up cost"}$seed$::jsonb, $seed${"fr": "Préparation, autorisations et mesures.", "nl": "Voorbereiding, vergunningen en metingen.", "en": "Preparation, permits and measurements."}$seed$::jsonb),
  ('PRODAQ', 'piece', null, $seed${"fr": "Produit curatif professionnel", "nl": "Professioneel curatief product", "en": "Professional curative product"}$seed$::jsonb, $seed${"fr": "Coût du produit curatif.", "nl": "Kost van het curatieve product.", "en": "Cost of the curative product."}$seed$::jsonb)
on conflict (code) do nothing;

-- Modèles « Standard particulier » et « Syndic / copropriété » : 14 blocs, textes FR/NL/EN
-- éditables par l'admin. Les clauses « à confirmer » ne sont pas imprimées tant que non validées.
insert into public.crm_quote_templates (name, variant, blocks)
select 'Standard particulier', 'standard', $seed$[{"key": "result", "active": true, "items": [{"key": "offer_name", "label": "Nom de l’offre", "text": {"fr": "Toit propre.", "nl": "Proper dak.", "en": "Clean roof."}}, {"key": "promise", "label": "Promesse", "text": {"fr": "Le jour de l’intervention.", "nl": "Op de dag van de interventie.", "en": "On the day of the job."}}, {"key": "result_phrase", "label": "Phrase de résultat", "text": {"fr": "{{adresse}} : {{surface_m2}} m² de toiture ({{support}}) nettoyés puis protégés.", "nl": "{{adresse}}: {{surface_m2}} m² dak ({{support}}) gereinigd en beschermd.", "en": "{{adresse}}: {{surface_m2}} m² of roof ({{support}}) cleaned and protected."}}, {"key": "banner", "label": "Bandeau validité", "text": {"fr": "Prix tenu jusqu’au {{validite}} {{validite_motif}}", "nl": "Prijs gegarandeerd tot {{validite}} {{validite_motif}}", "en": "Price held until {{validite}} {{validite_motif}}"}}, {"key": "payment", "label": "Paiement (lu au bloc 14)", "text": {"fr": "{{conditions.paiement}}", "nl": "{{conditions.paiement}}", "en": "{{conditions.paiement}}"}}]}, {"key": "measure", "active": true, "items": [{"key": "measure", "label": "Mesure", "text": {"fr": "Toit mesuré : {{surface_m2}} m² · gouttières : {{gouttieres_m}} m", "nl": "Gemeten dak: {{surface_m2}} m² · dakgoten: {{gouttieres_m}} m", "en": "Measured roof: {{surface_m2}} m² · gutters: {{gouttieres_m}} m"}}]}, {"key": "before_after", "active": true, "items": [{"key": "photos", "label": "Photos", "text": {"fr": "Avant / après", "nl": "Voor / na", "en": "Before / after"}}]}, {"key": "included", "active": true, "items": [{"key": "title", "label": "Titre", "text": {"fr": "Ce qui est inclus", "nl": "Wat is inbegrepen", "en": "What is included"}}]}, {"key": "guarantee", "active": true, "items": [{"key": "g24", "label": "Garantie 24 mois", "text": {"fr": "Garantie écrite de 24 mois.", "nl": "Schriftelijke garantie van 24 maanden.", "en": "Written 24-month guarantee."}}, {"key": "g24_included", "label": "Ce qu’elle inclut", "text": {"fr": "Elle inclut un contrôle de la toiture et, si nécessaire, un nouveau traitement préventif sans frais.", "nl": "Ze omvat een controle van het dak en, indien nodig, een nieuwe preventieve behandeling zonder kosten.", "en": "It includes a roof check and, if needed, a new preventive treatment at no cost."}}, {"key": "clean_roof", "label": "Garantie « toit propre » (case par devis)", "text": {"fr": "Garantie « toit propre » : si des mousses réapparaissent pendant la garantie, nous revenons.", "nl": "Garantie « proper dak »: als er tijdens de garantie opnieuw mos verschijnt, komen we terug.", "en": "“Clean roof” guarantee: if moss comes back during the guarantee, we come back."}, "condition": "clean_roof"}]}, {"key": "bonus", "active": true, "items": [{"key": "bonus", "label": "Bonus", "text": {"fr": "Bonus : première visite de contrôle offerte (ce n’est pas une remise).", "nl": "Bonus: eerste controlebezoek gratis (geen korting).", "en": "Bonus: first check-up visit included (not a discount)."}}]}, {"key": "formulas", "active": true, "items": [{"key": "title", "label": "Titre", "text": {"fr": "Vos formules", "nl": "Uw formules", "en": "Your options"}}]}, {"key": "proofs", "active": false, "items": [{"key": "insurance", "label": "Assurance RC", "text": {"fr": "Assurance RC : police n° {{assurance.police}}", "nl": "BA-verzekering: polis nr. {{assurance.police}}", "en": "Liability insurance: policy no. {{assurance.police}}"}, "to_confirm": true}, {"key": "references", "label": "Références", "text": {"fr": "Références clients sur demande.", "nl": "Klantreferenties op aanvraag.", "en": "Customer references on request."}, "to_confirm": true}]}, {"key": "validity", "active": true, "items": [{"key": "validity", "label": "Validité", "text": {"fr": "Prix tenu jusqu’au {{validite}} {{validite_motif}}", "nl": "Prijs gegarandeerd tot {{validite}} {{validite_motif}}", "en": "Price held until {{validite}} {{validite_motif}}"}}]}, {"key": "next_steps", "active": true, "items": [{"key": "step1", "label": "Étape 1", "text": {"fr": "Vous répondez par e-mail", "nl": "U antwoordt per e-mail", "en": "You reply by e-mail"}}, {"key": "step2", "label": "Étape 2", "text": {"fr": "Nous proposons une date", "nl": "Wij stellen een datum voor", "en": "We propose a date"}}, {"key": "step3", "label": "Étape 3", "text": {"fr": "Intervention et contrôle", "nl": "Interventie en controle", "en": "Job and check"}}, {"key": "step4", "label": "Étape 4", "text": {"fr": "Facture", "nl": "Factuur", "en": "Invoice"}}, {"key": "acceptance", "label": "Phrase d’acceptation", "text": {"fr": "Pour accepter : répondez « bon pour accord » et indiquez le mois souhaité.", "nl": "Om te aanvaarden: antwoord « akkoord » en vermeld de gewenste maand.", "en": "To accept: reply “approved” and tell us the month you prefer."}}]}, {"key": "detail", "active": true, "items": [{"key": "title", "label": "Titre", "text": {"fr": "Ce que vous payez, ligne par ligne", "nl": "Wat u betaalt, lijn per lijn", "en": "What you pay, line by line"}}]}, {"key": "conditions", "active": true, "items": [{"key": "payment", "label": "Paiement et facturation ({{conditions.paiement}})", "text": {"fr": "Facture émise à la validation du résultat, payable à {{delai_paiement}} jours. {{acompte}} Prix ferme sur les m² mesurés. {{clause_tolerance}}", "nl": "Factuur bij goedkeuring van het resultaat, betaalbaar binnen {{delai_paiement}} dagen. {{acompte}} Vaste prijs op de gemeten m². {{clause_tolerance}}", "en": "Invoice issued once the result is approved, payable within {{delai_paiement}} days. {{acompte}} Firm price on the measured m². {{clause_tolerance}}"}}, {"key": "deposit_no", "label": "Texte « aucun acompte »", "text": {"fr": "Aucun acompte.", "nl": "Geen voorschot.", "en": "No deposit."}, "condition": "deposit_no"}, {"key": "deposit_yes", "label": "Texte « acompte »", "text": {"fr": "Acompte de {{acompte_pct}} % à la commande.", "nl": "Voorschot van {{acompte_pct}} % bij bestelling.", "en": "{{acompte_pct}} % deposit on order."}, "condition": "deposit_yes"}, {"key": "tolerance", "label": "Clause de tolérance (imprimée si le % est saisi)", "text": {"fr": "Un écart de mesure jusqu’à {{tolerance_pct}} % ne modifie pas le prix.", "nl": "Een meetverschil tot {{tolerance_pct}} % wijzigt de prijs niet.", "en": "A measurement difference of up to {{tolerance_pct}} % does not change the price."}, "condition": "tolerance"}, {"key": "vat", "label": "TVA", "text": {"fr": "Taux de TVA appliqué : {{taux_tva}}.", "nl": "Toegepast btw-tarief: {{taux_tva}}.", "en": "VAT rate applied: {{taux_tva}}."}}, {"key": "cancel", "label": "Annulation < 24 h", "text": {"fr": "Toute annulation moins de 24 h avant l’intervention peut être facturée.", "nl": "Elke annulering minder dan 24 u voor de interventie kan aangerekend worden.", "en": "Cancellation less than 24 h before the job may be charged."}, "to_confirm": true, "hide_unconfirmed": true}, {"key": "tech_approval", "label": "Approbation technique requise", "text": {"fr": "L’intervention est soumise à une approbation technique sur place.", "nl": "De interventie is onderworpen aan een technische goedkeuring ter plaatse.", "en": "The job is subject to on-site technical approval."}, "to_confirm": true, "hide_unconfirmed": true}, {"key": "method", "label": "Méthode adaptable sur le chantier", "text": {"fr": "La méthode peut être adaptée sur le chantier selon l’état du support.", "nl": "De methode kan ter plaatse aangepast worden volgens de staat van de ondergrond.", "en": "The method may be adapted on site depending on the surface."}, "to_confirm": true, "hide_unconfirmed": true}]}, {"key": "faq", "active": false, "items": [{"key": "q_pay", "label": "Quand payons-nous ?", "text": {"fr": "{{conditions.paiement}}", "nl": "{{conditions.paiement}}", "en": "{{conditions.paiement}}"}, "title": {"fr": "Quand payons-nous ?", "nl": "Wanneer betalen we?", "en": "When do we pay?"}}, {"key": "q_vat", "label": "TVA", "text": {"fr": "Réponse à compléter par l’admin.", "nl": "Antwoord aan te vullen door de admin.", "en": "Answer to be completed by the admin."}, "title": {"fr": "Quel taux de TVA s’applique ?", "nl": "Welk btw-tarief is van toepassing?", "en": "Which VAT rate applies?"}, "to_confirm": true}, {"key": "q_council", "label": "Présentation au conseil", "text": {"fr": "Réponse à compléter par l’admin.", "nl": "Antwoord aan te vullen door de admin.", "en": "Answer to be completed by the admin."}, "title": {"fr": "Pouvez-vous présenter le devis au conseil ?", "nl": "Kunt u de offerte aan de raad voorstellen?", "en": "Can you present the quote to the board?"}, "to_confirm": true}, {"key": "q_insurance", "label": "Assurance", "text": {"fr": "Réponse à compléter par l’admin.", "nl": "Antwoord aan te vullen door de admin.", "en": "Answer to be completed by the admin."}, "title": {"fr": "Êtes-vous assurés ?", "nl": "Bent u verzekerd?", "en": "Are you insured?"}, "to_confirm": true}, {"key": "q_guarantee", "label": "Garantie", "text": {"fr": "{{garantie_24m}} {{garantie_24m_inclus}}", "nl": "{{garantie_24m}} {{garantie_24m_inclus}}", "en": "{{garantie_24m}} {{garantie_24m_inclus}}"}, "title": {"fr": "Quelle garantie ?", "nl": "Welke garantie?", "en": "What guarantee?"}}]}, {"key": "internal_note", "active": true, "items": []}]$seed$::jsonb
where not exists (select 1 from public.crm_quote_templates where name = 'Standard particulier');

insert into public.crm_quote_templates (name, variant, blocks)
select 'Syndic / copropriété', 'syndic', $seed$[{"key": "result", "active": true, "items": [{"key": "offer_name", "label": "Nom de l’offre", "text": {"fr": "Toit propre.", "nl": "Proper dak.", "en": "Clean roof."}}, {"key": "promise", "label": "Promesse", "text": {"fr": "Le jour de l’intervention.", "nl": "Op de dag van de interventie.", "en": "On the day of the job."}}, {"key": "result_phrase", "label": "Phrase de résultat", "text": {"fr": "{{adresse}} : {{surface_m2}} m² de toiture ({{support}}) nettoyés puis protégés.", "nl": "{{adresse}}: {{surface_m2}} m² dak ({{support}}) gereinigd en beschermd.", "en": "{{adresse}}: {{surface_m2}} m² of roof ({{support}}) cleaned and protected."}}, {"key": "banner", "label": "Bandeau validité", "text": {"fr": "Prix tenu jusqu’au {{validite}} {{validite_motif}}", "nl": "Prijs gegarandeerd tot {{validite}} {{validite_motif}}", "en": "Price held until {{validite}} {{validite_motif}}"}}, {"key": "payment", "label": "Paiement (lu au bloc 14)", "text": {"fr": "{{conditions.paiement}}", "nl": "{{conditions.paiement}}", "en": "{{conditions.paiement}}"}}]}, {"key": "measure", "active": true, "items": [{"key": "measure", "label": "Mesure", "text": {"fr": "Toit mesuré : {{surface_m2}} m² · gouttières : {{gouttieres_m}} m", "nl": "Gemeten dak: {{surface_m2}} m² · dakgoten: {{gouttieres_m}} m", "en": "Measured roof: {{surface_m2}} m² · gutters: {{gouttieres_m}} m"}}]}, {"key": "before_after", "active": true, "items": [{"key": "photos", "label": "Photos", "text": {"fr": "Avant / après", "nl": "Voor / na", "en": "Before / after"}}]}, {"key": "included", "active": true, "items": [{"key": "title", "label": "Titre", "text": {"fr": "Ce qui est inclus", "nl": "Wat is inbegrepen", "en": "What is included"}}]}, {"key": "guarantee", "active": true, "items": [{"key": "g24", "label": "Garantie 24 mois", "text": {"fr": "Garantie écrite de 24 mois.", "nl": "Schriftelijke garantie van 24 maanden.", "en": "Written 24-month guarantee."}}, {"key": "g24_included", "label": "Ce qu’elle inclut", "text": {"fr": "Elle inclut un contrôle de la toiture et, si nécessaire, un nouveau traitement préventif sans frais.", "nl": "Ze omvat een controle van het dak en, indien nodig, een nieuwe preventieve behandeling zonder kosten.", "en": "It includes a roof check and, if needed, a new preventive treatment at no cost."}}, {"key": "clean_roof", "label": "Garantie « toit propre » (case par devis)", "text": {"fr": "Garantie « toit propre » : si des mousses réapparaissent pendant la garantie, nous revenons.", "nl": "Garantie « proper dak »: als er tijdens de garantie opnieuw mos verschijnt, komen we terug.", "en": "“Clean roof” guarantee: if moss comes back during the guarantee, we come back."}, "condition": "clean_roof"}]}, {"key": "bonus", "active": true, "items": [{"key": "bonus", "label": "Bonus", "text": {"fr": "Bonus : dossier prêt pour l’assemblée générale.", "nl": "Bonus: dossier klaar voor de algemene vergadering.", "en": "Bonus: file ready for the general meeting."}}]}, {"key": "formulas", "active": true, "items": [{"key": "title", "label": "Titre", "text": {"fr": "Vos formules", "nl": "Uw formules", "en": "Your options"}}]}, {"key": "proofs", "active": false, "items": [{"key": "insurance", "label": "Assurance RC", "text": {"fr": "Assurance RC : police n° {{assurance.police}}", "nl": "BA-verzekering: polis nr. {{assurance.police}}", "en": "Liability insurance: policy no. {{assurance.police}}"}, "to_confirm": true}, {"key": "references", "label": "Références", "text": {"fr": "Références clients sur demande.", "nl": "Klantreferenties op aanvraag.", "en": "Customer references on request."}, "to_confirm": true}]}, {"key": "validity", "active": true, "items": [{"key": "validity", "label": "Validité", "text": {"fr": "Prix tenu jusqu’au {{validite}} {{validite_motif}}", "nl": "Prijs gegarandeerd tot {{validite}} {{validite_motif}}", "en": "Price held until {{validite}} {{validite_motif}}"}}]}, {"key": "next_steps", "active": true, "items": [{"key": "step1", "label": "Étape 1", "text": {"fr": "Vous répondez par e-mail", "nl": "U antwoordt per e-mail", "en": "You reply by e-mail"}}, {"key": "step2", "label": "Étape 2", "text": {"fr": "Nous proposons une date", "nl": "Wij stellen een datum voor", "en": "We propose a date"}}, {"key": "step3", "label": "Étape 3", "text": {"fr": "Intervention et contrôle", "nl": "Interventie en controle", "en": "Job and check"}}, {"key": "step4", "label": "Étape 4", "text": {"fr": "Facture", "nl": "Factuur", "en": "Invoice"}}, {"key": "acceptance", "label": "Phrase d’acceptation", "text": {"fr": "Pour accepter : répondez « bon pour accord » et indiquez le mois souhaité.", "nl": "Om te aanvaarden: antwoord « akkoord » en vermeld de gewenste maand.", "en": "To accept: reply “approved” and tell us the month you prefer."}}]}, {"key": "detail", "active": true, "items": [{"key": "title", "label": "Titre", "text": {"fr": "Ce que vous payez, ligne par ligne", "nl": "Wat u betaalt, lijn per lijn", "en": "What you pay, line by line"}}]}, {"key": "conditions", "active": true, "items": [{"key": "payment", "label": "Paiement et facturation ({{conditions.paiement}})", "text": {"fr": "Facture émise à la validation du résultat, payable à {{delai_paiement}} jours. {{acompte}} Prix ferme sur les m² mesurés. {{clause_tolerance}}", "nl": "Factuur bij goedkeuring van het resultaat, betaalbaar binnen {{delai_paiement}} dagen. {{acompte}} Vaste prijs op de gemeten m². {{clause_tolerance}}", "en": "Invoice issued once the result is approved, payable within {{delai_paiement}} days. {{acompte}} Firm price on the measured m². {{clause_tolerance}}"}}, {"key": "deposit_no", "label": "Texte « aucun acompte »", "text": {"fr": "Aucun acompte.", "nl": "Geen voorschot.", "en": "No deposit."}, "condition": "deposit_no"}, {"key": "deposit_yes", "label": "Texte « acompte »", "text": {"fr": "Acompte de {{acompte_pct}} % à la commande.", "nl": "Voorschot van {{acompte_pct}} % bij bestelling.", "en": "{{acompte_pct}} % deposit on order."}, "condition": "deposit_yes"}, {"key": "tolerance", "label": "Clause de tolérance (imprimée si le % est saisi)", "text": {"fr": "Un écart de mesure jusqu’à {{tolerance_pct}} % ne modifie pas le prix.", "nl": "Een meetverschil tot {{tolerance_pct}} % wijzigt de prijs niet.", "en": "A measurement difference of up to {{tolerance_pct}} % does not change the price."}, "condition": "tolerance"}, {"key": "vat", "label": "TVA", "text": {"fr": "Taux de TVA appliqué : {{taux_tva}}.", "nl": "Toegepast btw-tarief: {{taux_tva}}.", "en": "VAT rate applied: {{taux_tva}}."}}, {"key": "cancel", "label": "Annulation < 24 h", "text": {"fr": "Toute annulation moins de 24 h avant l’intervention peut être facturée.", "nl": "Elke annulering minder dan 24 u voor de interventie kan aangerekend worden.", "en": "Cancellation less than 24 h before the job may be charged."}, "to_confirm": true, "hide_unconfirmed": true}, {"key": "tech_approval", "label": "Approbation technique requise", "text": {"fr": "L’intervention est soumise à une approbation technique sur place.", "nl": "De interventie is onderworpen aan een technische goedkeuring ter plaatse.", "en": "The job is subject to on-site technical approval."}, "to_confirm": true, "hide_unconfirmed": true}, {"key": "method", "label": "Méthode adaptable sur le chantier", "text": {"fr": "La méthode peut être adaptée sur le chantier selon l’état du support.", "nl": "De methode kan ter plaatse aangepast worden volgens de staat van de ondergrond.", "en": "The method may be adapted on site depending on the surface."}, "to_confirm": true, "hide_unconfirmed": true}]}, {"key": "faq", "active": true, "items": [{"key": "q_pay", "label": "Quand payons-nous ?", "text": {"fr": "{{conditions.paiement}}", "nl": "{{conditions.paiement}}", "en": "{{conditions.paiement}}"}, "title": {"fr": "Quand payons-nous ?", "nl": "Wanneer betalen we?", "en": "When do we pay?"}}, {"key": "q_vat", "label": "TVA", "text": {"fr": "Réponse à compléter par l’admin.", "nl": "Antwoord aan te vullen door de admin.", "en": "Answer to be completed by the admin."}, "title": {"fr": "Quel taux de TVA s’applique ?", "nl": "Welk btw-tarief is van toepassing?", "en": "Which VAT rate applies?"}, "to_confirm": true}, {"key": "q_council", "label": "Présentation au conseil", "text": {"fr": "Réponse à compléter par l’admin.", "nl": "Antwoord aan te vullen door de admin.", "en": "Answer to be completed by the admin."}, "title": {"fr": "Pouvez-vous présenter le devis au conseil ?", "nl": "Kunt u de offerte aan de raad voorstellen?", "en": "Can you present the quote to the board?"}, "to_confirm": true}, {"key": "q_insurance", "label": "Assurance", "text": {"fr": "Réponse à compléter par l’admin.", "nl": "Antwoord aan te vullen door de admin.", "en": "Answer to be completed by the admin."}, "title": {"fr": "Êtes-vous assurés ?", "nl": "Bent u verzekerd?", "en": "Are you insured?"}, "to_confirm": true}, {"key": "q_guarantee", "label": "Garantie", "text": {"fr": "{{garantie_24m}} {{garantie_24m_inclus}}", "nl": "{{garantie_24m}} {{garantie_24m_inclus}}", "en": "{{garantie_24m}} {{garantie_24m_inclus}}"}, "title": {"fr": "Quelle garantie ?", "nl": "Welke garantie?", "en": "What guarantee?"}}]}, {"key": "internal_note", "active": true, "items": []}]$seed$::jsonb
where not exists (select 1 from public.crm_quote_templates where name = 'Syndic / copropriété');
