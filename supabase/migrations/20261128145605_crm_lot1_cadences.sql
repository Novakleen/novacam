-- v1.31.0 — LOT 1 CRM, sous-lot 1.5 : cadences de relance et modèles de messages,
-- plus les compléments 1.4 demandés par KOOK / Nova PO (section « Devis : compléments 1.4 »).
-- Additif : colonnes sur crm_message_templates et crm_quotes, fonctions et triggers nouveaux,
-- données initiales (10 modèles de messages × FR/NL/EN, étapes des cadences préremplies,
-- nouvelle version des 2 modèles de devis s'ils n'ont jamais été modifiés). Seule fonction
-- existante remplacée : crm_quotes_assign_number (CA-DEV-13). Aucune table hors crm_* touchée ;
-- aucun prix. Aucun envoi d'e-mail ou de SMS : la cadence crée des tâches. pg_cron est activé.
-- Prérequis : migrations CRM 1.1 (socle), 1.3 (transactions) et 1.4 (devis) appliquées.

-- ─── modèles de messages (CA-MOD-4) ─────────────────────────────────────────
-- code = même modèle dans ses trois langues ; category = regroupement de l'écran 13.
alter table public.crm_message_templates add column if not exists code text;
alter table public.crm_message_templates add column if not exists category text;
create unique index if not exists crm_message_templates_code_lang_idx
  on public.crm_message_templates (code, language) where code is not null;

insert into public.crm_message_templates (code, category, channel, language, name, subject, body)
select m.code, m.category, m.channel, m.language, m.name, m.subject, m.body
from jsonb_to_recordset($seed$[{"code": "relance_j3", "category": "cadence_standard", "channel": "email", "language": "fr", "name": "Relance 1 (J+3)", "subject": "Votre devis {{numero}} – des questions ?", "body": "Bonjour {{contact.prenom}},\n\nJe reviens vers vous au sujet du devis {{numero}} pour {{adresse}}. Avez-vous pu le parcourir ? Je réponds volontiers à vos questions.\n\n{{owner.prenom}} · Novakleen"}, {"code": "relance_j3", "category": "cadence_standard", "channel": "email", "language": "nl", "name": "Relance 1 (J+3)", "subject": "Uw offerte {{numero}} – vragen?", "body": "Beste {{contact.prenom}},\n\nIk kom terug op offerte {{numero}} voor {{adresse}}. Hebt u ze kunnen bekijken? Ik beantwoord graag uw vragen.\n\n{{owner.prenom}} · Novakleen"}, {"code": "relance_j3", "category": "cadence_standard", "channel": "email", "language": "en", "name": "Relance 1 (J+3)", "subject": "Your quote {{numero}} – any questions?", "body": "Hello {{contact.prenom}},\n\nI am following up on quote {{numero}} for {{adresse}}. Have you had a chance to look at it? Happy to answer any questions.\n\n{{owner.prenom}} · Novakleen"}, {"code": "appel_j8", "category": "cadence_standard", "channel": "call_note", "language": "fr", "name": "Script appel (J+8)", "subject": null, "body": "Appeler {{contact.prenom}} au sujet du devis {{numero}} ({{adresse}}).\n1. Le devis est-il bien arrivé ?\n2. Une question sur la formule ou la date ?\n3. Noter la réponse dans la fiche."}, {"code": "appel_j8", "category": "cadence_standard", "channel": "call_note", "language": "nl", "name": "Script appel (J+8)", "subject": null, "body": "{{contact.prenom}} bellen over offerte {{numero}} ({{adresse}}).\n1. Is de offerte goed aangekomen?\n2. Een vraag over de formule of de datum?\n3. Het antwoord noteren in de fiche."}, {"code": "appel_j8", "category": "cadence_standard", "channel": "call_note", "language": "en", "name": "Script appel (J+8)", "subject": null, "body": "Call {{contact.prenom}} about quote {{numero}} ({{adresse}}).\n1. Did the quote arrive?\n2. Any question about the option or the date?\n3. Log the answer on the record."}, {"code": "sortie", "category": "cadence_standard", "channel": "email", "language": "fr", "name": "Message de sortie", "subject": "Votre devis : dois-je clôturer le dossier ?", "body": "Bonjour {{contact.prenom}},\n\nJe vous ai écrit et appelé au sujet de votre devis ({{adresse}}), sans réponse. Avez-vous renoncé à ce projet ?\n\n{{owner.prenom}} · Novakleen"}, {"code": "sortie", "category": "cadence_standard", "channel": "email", "language": "nl", "name": "Message de sortie", "subject": "Uw offerte: mag ik het dossier afsluiten?", "body": "Beste {{contact.prenom}},\n\nIk heb u geschreven en gebeld over uw offerte ({{adresse}}), zonder antwoord. Hebt u dit project opgegeven?\n\n{{owner.prenom}} · Novakleen"}, {"code": "sortie", "category": "cadence_standard", "channel": "email", "language": "en", "name": "Message de sortie", "subject": "Your quote: should I close the file?", "body": "Hello {{contact.prenom}},\n\nI wrote and called about your quote ({{adresse}}) but have not heard back. Have you given up on this project?\n\n{{owner.prenom}} · Novakleen"}, {"code": "syndic_dossier", "category": "cadence_syndic", "channel": "email", "language": "fr", "name": "Dossier bien reçu ? (J+7)", "subject": "Devis {{numero}} : dossier bien reçu ?", "body": "Bonjour {{contact.prenom}},\n\nAvez-vous bien reçu notre devis {{numero}} pour {{adresse}} ? Si des questions se posent avant la réunion du conseil du {{date_reunion}}, je suis disponible pour y répondre.\n\n{{owner.prenom}} · Novakleen"}, {"code": "syndic_dossier", "category": "cadence_syndic", "channel": "email", "language": "nl", "name": "Dossier bien reçu ? (J+7)", "subject": "Offerte {{numero}}: dossier goed ontvangen?", "body": "Beste {{contact.prenom}},\n\nHebt u onze offerte {{numero}} voor {{adresse}} goed ontvangen? Als er vragen zijn vóór de vergadering van de raad op {{date_reunion}}, beantwoord ik ze graag.\n\n{{owner.prenom}} · Novakleen"}, {"code": "syndic_dossier", "category": "cadence_syndic", "channel": "email", "language": "en", "name": "Dossier bien reçu ? (J+7)", "subject": "Quote {{numero}}: did you receive the file?", "body": "Hello {{contact.prenom}},\n\nDid you receive our quote {{numero}} for {{adresse}}? If any questions come up before the board meeting on {{date_reunion}}, I am happy to answer them.\n\n{{owner.prenom}} · Novakleen"}, {"code": "syndic_appel", "category": "cadence_syndic", "channel": "call_note", "language": "fr", "name": "Appel avant la réunion (J+21)", "subject": null, "body": "Appeler {{contact.prenom}} (devis {{numero}}, {{adresse}}).\n1. Le devis est-il à l’ordre du jour de la réunion du {{date_reunion}} ?\n2. Des questions des copropriétaires ?\n3. Noter la réponse."}, {"code": "syndic_appel", "category": "cadence_syndic", "channel": "call_note", "language": "nl", "name": "Appel avant la réunion (J+21)", "subject": null, "body": "{{contact.prenom}} bellen (offerte {{numero}}, {{adresse}}).\n1. Staat de offerte op de agenda van de vergadering van {{date_reunion}}?\n2. Vragen van de mede-eigenaars?\n3. Het antwoord noteren."}, {"code": "syndic_appel", "category": "cadence_syndic", "channel": "call_note", "language": "en", "name": "Appel avant la réunion (J+21)", "subject": null, "body": "Call {{contact.prenom}} (quote {{numero}}, {{adresse}}).\n1. Is the quote on the agenda of the meeting on {{date_reunion}}?\n2. Any questions from the co-owners?\n3. Log the answer."}, {"code": "date_reunion", "category": "cadence_syndic", "channel": "email", "language": "fr", "name": "Demander la date de réunion", "subject": "Devis {{numero}} : date de la réunion du conseil ?", "body": "Bonjour {{contact.prenom}},\n\nPour bien préparer le suivi du devis {{numero}} ({{adresse}}), pouvez-vous m’indiquer la date de la prochaine réunion du conseil ?\n\n{{owner.prenom}} · Novakleen"}, {"code": "date_reunion", "category": "cadence_syndic", "channel": "email", "language": "nl", "name": "Demander la date de réunion", "subject": "Offerte {{numero}}: datum van de vergadering van de raad?", "body": "Beste {{contact.prenom}},\n\nOm de opvolging van offerte {{numero}} ({{adresse}}) goed voor te bereiden: wanneer is de volgende vergadering van de raad?\n\n{{owner.prenom}} · Novakleen"}, {"code": "date_reunion", "category": "cadence_syndic", "channel": "email", "language": "en", "name": "Demander la date de réunion", "subject": "Quote {{numero}}: date of the board meeting?", "body": "Hello {{contact.prenom}},\n\nTo plan the follow-up of quote {{numero}} ({{adresse}}), could you tell me the date of the next board meeting?\n\n{{owner.prenom}} · Novakleen"}, {"code": "cloture_pas_de_reponse", "category": "cadence_standard", "channel": "call_note", "language": "fr", "name": "Proposer la clôture : pas de réponse", "subject": null, "body": "Message de sortie envoyé sans réponse pour {{adresse}} (devis {{numero}}). Proposer la clôture en « Perdu – Pas de réponse » ou relancer une dernière fois. Aucune clôture automatique."}, {"code": "cloture_pas_de_reponse", "category": "cadence_standard", "channel": "call_note", "language": "nl", "name": "Proposer la clôture : pas de réponse", "subject": null, "body": "Afsluitbericht verstuurd zonder antwoord voor {{adresse}} (offerte {{numero}}). Afsluiten voorstellen als « Verloren – Geen antwoord » of nog één keer opvolgen. Geen automatische afsluiting."}, {"code": "cloture_pas_de_reponse", "category": "cadence_standard", "channel": "call_note", "language": "en", "name": "Proposer la clôture : pas de réponse", "subject": null, "body": "Exit message sent with no answer for {{adresse}} (quote {{numero}}). Suggest closing as “Lost – No answer” or follow up one last time. No automatic closing."}, {"code": "prolonger_relancer", "category": "alerte", "channel": "email", "language": "fr", "name": "Prolonger ou relancer (J−7)", "subject": "Votre devis {{numero}} arrive à échéance", "body": "Bonjour {{contact.prenom}},\n\nLe devis {{numero}} pour {{adresse}} est valable jusqu’au {{validite}}. Souhaitez-vous que je le prolonge ?\n\n{{owner.prenom}} · Novakleen"}, {"code": "prolonger_relancer", "category": "alerte", "channel": "email", "language": "nl", "name": "Prolonger ou relancer (J−7)", "subject": "Uw offerte {{numero}} verloopt binnenkort", "body": "Beste {{contact.prenom}},\n\nOfferte {{numero}} voor {{adresse}} is geldig tot {{validite}}. Wilt u dat ik ze verleng?\n\n{{owner.prenom}} · Novakleen"}, {"code": "prolonger_relancer", "category": "alerte", "channel": "email", "language": "en", "name": "Prolonger ou relancer (J−7)", "subject": "Your quote {{numero}} is about to expire", "body": "Hello {{contact.prenom}},\n\nQuote {{numero}} for {{adresse}} is valid until {{validite}}. Would you like me to extend it?\n\n{{owner.prenom}} · Novakleen"}, {"code": "proposer_tt", "category": "toit_tranquille", "channel": "email", "language": "fr", "name": "Proposer Toit Tranquille", "subject": "Garder un toit propre : Toit Tranquille", "body": "Bonjour {{contact.prenom}},\n\nSuite au contrôle sur place à {{adresse}}, je vous propose Toit Tranquille pour garder la toiture propre dans la durée. Je vous envoie les détails si cela vous intéresse.\n\n{{owner.prenom}} · Novakleen"}, {"code": "proposer_tt", "category": "toit_tranquille", "channel": "email", "language": "nl", "name": "Proposer Toit Tranquille", "subject": "Een proper dak houden: Rustig Dak", "body": "Beste {{contact.prenom}},\n\nNa de controle ter plaatse in {{adresse}} stel ik u Rustig Dak voor om het dak op lange termijn proper te houden. Ik stuur u graag de details als u interesse hebt.\n\n{{owner.prenom}} · Novakleen"}, {"code": "proposer_tt", "category": "toit_tranquille", "channel": "email", "language": "en", "name": "Proposer Toit Tranquille", "subject": "Keep your roof clean: Toit Tranquille", "body": "Hello {{contact.prenom}},\n\nFollowing the on-site check at {{adresse}}, I suggest Toit Tranquille to keep the roof clean over time. I can send you the details if you are interested.\n\n{{owner.prenom}} · Novakleen"}, {"code": "rappel_reunion", "category": "cadence_syndic", "channel": "sms", "language": "fr", "name": "Rappel de réunion du conseil", "subject": null, "body": "Bonjour {{contact.prenom}}, petit rappel : notre devis {{numero}} pour la réunion du {{date_reunion}}. Une question ? {{owner.prenom}}, Novakleen"}, {"code": "rappel_reunion", "category": "cadence_syndic", "channel": "sms", "language": "nl", "name": "Rappel de réunion du conseil", "subject": null, "body": "Beste {{contact.prenom}}, korte herinnering: onze offerte {{numero}} voor de vergadering van {{date_reunion}}. Een vraag? {{owner.prenom}}, Novakleen"}, {"code": "rappel_reunion", "category": "cadence_syndic", "channel": "sms", "language": "en", "name": "Rappel de réunion du conseil", "subject": null, "body": "Hello {{contact.prenom}}, a quick reminder: our quote {{numero}} for the meeting on {{date_reunion}}. Any question? {{owner.prenom}}, Novakleen"}]$seed$::jsonb)
  as m(code text, category text, channel text, language text, name text, subject text, body text)
where not exists (
  select 1 from public.crm_message_templates t where t.code = m.code and t.language = m.language
);

-- ─── paramètres des cadences (préremplis, éditables dans Paramètres) ────────
-- Standard : on ajoute seulement le modèle de chaque étape si la valeur est encore celle d'origine.
update public.crm_settings set value = $seed$[{"day": 3, "type": "email", "title": "Relance J+3", "template": "relance_j3"}, {"day": 8, "type": "call", "title": "Relance J+8", "template": "appel_j8"}, {"day": 14, "type": "email", "title": "Message de sortie J+14", "exit": true, "template": "sortie"}]$seed$::jsonb
where key = 'cadence_standard' and value = $seed$[{"day":3,"type":"email","title":"Relance J+3"},{"day":8,"type":"call","title":"Relance J+8"},{"day":14,"type":"email","title":"Message de sortie J+14","exit":true}]$seed$::jsonb;
-- Syndic (Nova PO) : J+7 e-mail, J+21 appel, sortie J−7 avant la réunion ; sans date de réunion,
-- cadence Standard + tâche « Demander la date de réunion ». Rempli seulement si encore vide.
update public.crm_settings
set value = value
  || jsonb_build_object('steps', $seed$[{"day": 7, "type": "email", "title": "Dossier bien reçu ? Questions avant la réunion", "template": "syndic_dossier"}, {"day": 21, "type": "call", "title": "Appel avant la réunion", "template": "syndic_appel"}]$seed$::jsonb)
  || jsonb_build_object('exit', $seed${"type": "email", "title": "Message de sortie (J−7 avant la réunion)", "template": "sortie"}$seed$::jsonb || coalesce(value->'exit', '{}'::jsonb))
  || jsonb_build_object('no_meeting', coalesce(value->'no_meeting', $seed${"day": 0, "type": "email", "title": "Demander la date de réunion", "template": "date_reunion"}$seed$::jsonb))
where key = 'cadence_syndic' and coalesce(jsonb_array_length(value->'steps'), 0) = 0;
-- CA-TAC-6 : après le message de sortie fait, tâche « Proposer la clôture » (aucune clôture auto).
insert into public.crm_settings (key, value) values ('cadence_closing', $seed${"days": 7, "type": "call", "title": "Proposer la clôture : pas de réponse", "template": "cloture_pas_de_reponse"}$seed$::jsonb)
on conflict (key) do nothing;

-- ─── texte d'un message (CA-TAC-11) ─────────────────────────────────────────
-- Les variables sont remplacées à la création : la tâche garde son texte même si le modèle
-- est modifié ou supprimé ensuite.
create or replace function public.crm_message_fill(t text, vars jsonb)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  k text;
  v text;
begin
  if t is null then
    return null;
  end if;
  for k, v in select key, value from jsonb_each_text(coalesce(vars, '{}'::jsonb)) loop
    t := replace(t, '{{' || k || '}}', coalesce(v, ''));
  end loop;
  return t;
end;
$$;

create or replace function public.crm_cadence_vars(q_id uuid)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'contact.prenom', coalesce(c.first_name, ''),
    'contact.nom', coalesce(c.last_name, ''),
    'adresse', coalesce(nullif(concat_ws(', ', nullif(concat_ws(' ', d.site_street, d.site_number), ''),
                                         nullif(concat_ws(' ', d.site_postal_code, d.site_city), '')), ''), d.name),
    'numero', coalesce(q.number, ''),
    'owner.prenom', coalesce(split_part(p.full_name, ' ', 1), ''),
    'date_reunion', coalesce(to_char(d.meeting_date, 'DD/MM/YYYY'), ''),
    'validite', coalesce(to_char(q.validity_date, 'DD/MM/YYYY'), ''),
    '_lang', coalesce(c.language, q.language, 'fr'))
  from public.crm_quotes q
  join public.crm_deals d on d.id = q.deal_id
  left join public.crm_contacts c on c.id = coalesce(q.contact_id, d.contact_id)
  left join public.profiles p on p.id = d.owner_id
  where q.id = q_id
$$;

-- Une tâche de cadence : titre, type et modèle de l'étape ; texte figé ; owner de la transaction.
create or replace function public.crm_cadence_add_task(q public.crm_quotes, step jsonb, due date,
  cad text, step_no integer, exit_step boolean, vars jsonb)
returns void
language plpgsql
set search_path = public
as $$
declare
  d public.crm_deals%rowtype;
  m public.crm_message_templates%rowtype;
begin
  select * into d from public.crm_deals where id = q.deal_id;
  select * into m from public.crm_message_templates
  where code = step->>'template' and active and language in (vars->>'_lang', 'fr')
  order by (language = vars->>'_lang') desc limit 1;
  insert into public.crm_tasks (title, type, due_date, owner_id, origin, cadence, cadence_step, is_exit,
    message_template_id, message_subject, message_body, deal_id, contact_id, quote_id)
  values (coalesce(nullif(btrim(step->>'title'), ''), m.name, 'Relance'),
    case when step->>'type' in ('call', 'email', 'sms', 'whatsapp', 'visit', 'other') then step->>'type' else 'other' end,
    due, d.owner_id, 'cadence', cad, step_no, exit_step,
    m.id, public.crm_message_fill(m.subject, vars), public.crm_message_fill(m.body, vars),
    q.deal_id, coalesce(q.contact_id, d.contact_id), q.id);
end;
$$;

-- ─── démarrage de la cadence à l'envoi (CA-TAC-2, CA-TAC-3, CA-PAR-5) ───────
-- Cadence : choix manuel de la transaction (crm_deals.cadence), sinon Syndic si le contact est
-- syndic / ACP ou si le devis ≥ seuil, sinon Standard. Un nouvel envoi remplace la cadence en cours.
-- Un devis expiré prolongé (expire → envoye) ne relance pas la cadence.
create or replace function public.crm_quotes_cadence()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  d public.crm_deals%rowtype;
  syndic_cfg jsonb;
  ex jsonb;
  cad text;
  base date;
  exit_due date;
  due date;
  s jsonb;
  i integer := 0;
  n integer := 0;
  vars jsonb;
  threshold numeric;
  ask boolean := false;
begin
  if new.import_batch_id is not null or new.status <> 'envoye' or old.status not in ('brouillon', 'pret') then
    return null;
  end if;
  select * into d from public.crm_deals where id = new.deal_id;
  base := coalesce((new.sent_at at time zone 'Europe/Brussels')::date, (now() at time zone 'Europe/Brussels')::date);
  select value into syndic_cfg from public.crm_settings where key = 'cadence_syndic';
  select (value #>> '{}')::numeric into threshold from public.crm_settings where key = 'syndic_threshold_ht';

  cad := d.cadence;
  if cad is null then
    if exists (
      select 1 from public.crm_contacts c join public.crm_list_values l on l.list = 'client_type' and l.code = c.client_type
      where c.id = coalesce(new.contact_id, d.contact_id) and l.meta->>'variant' = 'syndic'
    ) or (threshold is not null and coalesce(new.amount_ht, 0) >= threshold) then
      cad := 'syndic';
    else
      cad := 'standard';
    end if;
  end if;

  ex := syndic_cfg->'exit';
  if cad = 'syndic' and ex->>'mode' = 'before_meeting' and d.meeting_date is null then
    cad := 'standard';
    ask := true;
  end if;

  update public.crm_tasks set status = 'cancelled', result = 'cadence remplacée : nouvel envoi'
  where deal_id = new.deal_id and origin = 'cadence' and status = 'todo';

  vars := public.crm_cadence_vars(new.id);

  if cad = 'syndic' then
    if ex->>'mode' = 'before_meeting' and (ex->>'days') ~ '^\d+$' then
      exit_due := greatest(base, d.meeting_date - (ex->>'days')::int);
    elsif ex->>'mode' = 'after_send' and (ex->>'days') ~ '^\d+$' then
      exit_due := base + (ex->>'days')::int;
    end if;
    for s in select v from jsonb_array_elements(coalesce(syndic_cfg->'steps', '[]'::jsonb)) as t(v) order by (t.v->>'day')::int loop
      i := i + 1;
      due := base + coalesce((s->>'day')::int, 0);
      continue when exit_due is not null and due > exit_due; -- étape postérieure à la sortie : non créée
      perform public.crm_cadence_add_task(new, s, due, 'syndic', i, false, vars);
      n := n + 1;
    end loop;
    if exit_due is not null then
      perform public.crm_cadence_add_task(new, ex, exit_due, 'syndic', i + 1, true, vars);
      n := n + 1;
    end if;
  else
    for s in select v from public.crm_settings, jsonb_array_elements(case when jsonb_typeof(value) = 'array' then value else '[]'::jsonb end) as t(v)
             where key = 'cadence_standard' order by (t.v->>'day')::int loop
      i := i + 1;
      perform public.crm_cadence_add_task(new, s, base + coalesce((s->>'day')::int, 0), 'standard', i,
        coalesce((s->>'exit')::boolean, false), vars);
      n := n + 1;
    end loop;
    if ask then
      s := coalesce(syndic_cfg->'no_meeting', '{"day":0,"type":"email","title":"Demander la date de réunion"}'::jsonb);
      perform public.crm_cadence_add_task(new, s, base + coalesce((s->>'day')::int, 0), 'standard', 0, false, vars);
      n := n + 1;
    end if;
  end if;

  insert into public.crm_activities (kind, meta, deal_id, contact_id, quote_id, origin)
  values ('system', jsonb_build_object('event', 'cadence_started', 'cadence', cad, 'tasks', n, 'number', new.number,
            'ask_meeting', ask, 'exit_date', exit_due), new.deal_id, coalesce(new.contact_id, d.contact_id), new.id, 'system');
  return null;
end;
$$;

drop trigger if exists crm_quotes_cadence on public.crm_quotes;
create trigger crm_quotes_cadence after update of status on public.crm_quotes
  for each row execute function public.crm_quotes_cadence();

-- ─── après le message de sortie (CA-TAC-6) ──────────────────────────────────
-- Sortie marquée faite, transaction encore ouverte → « Proposer la clôture : pas de réponse »
-- à J+N (paramètre cadence_closing). Elle reste une tâche de cadence : « Réponse reçue »,
-- acceptation, refus, perte ou parquage l'annulent.
create or replace function public.crm_tasks_cadence_exit_done()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  cfg jsonb;
  q public.crm_quotes%rowtype;
begin
  if new.import_batch_id is not null or new.origin <> 'cadence' or not new.is_exit
     or new.status <> 'done' or old.status = 'done' or new.quote_id is null then
    return null;
  end if;
  if not exists (
    select 1 from public.crm_deals d join public.crm_list_values l on l.list = 'stage' and l.code = d.stage
    where d.id = new.deal_id and l.meta->>'family' = 'open'
  ) then
    return null;
  end if;
  select value into cfg from public.crm_settings where key = 'cadence_closing';
  cfg := coalesce(cfg, '{"days":7,"type":"call","title":"Proposer la clôture : pas de réponse"}'::jsonb);
  select * into q from public.crm_quotes where id = new.quote_id;
  perform public.crm_cadence_add_task(q, cfg,
    (now() at time zone 'Europe/Brussels')::date + coalesce((cfg->>'days')::int, 7),
    new.cadence, null, false, public.crm_cadence_vars(q.id));
  return null;
end;
$$;

drop trigger if exists crm_tasks_cadence_exit_done on public.crm_tasks;
create trigger crm_tasks_cadence_exit_done after update of status on public.crm_tasks
  for each row execute function public.crm_tasks_cadence_exit_done();

-- ═══ Devis : compléments 1.4 ════════════════════════════════════════════════

-- (3) CA-DEV-13 : le numéro D-AAAA-NNNN est toujours attribué par le serveur (valeur cliente ignorée),
-- sauf pour l'import qui garde le numéro d'origine.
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
  if new.import_batch_id is null then
    insert into public.crm_quote_counters (year, last_value) values (y, 1)
    on conflict (year) do update set last_value = public.crm_quote_counters.last_value + 1
    returning last_value into n;
    new.number := 'D-' || y || '-' || lpad(n::text, 4, '0');
  end if;
  return new;
end;
$$;
revoke all on function public.crm_quotes_assign_number() from public, anon, authenticated;

-- (6) Hygiène des droits.
revoke truncate, trigger, references on public.crm_quotes from anon, authenticated;

-- (1) Paramètre admin : n° de police RC professionnelle (AXA Talensia), imprimé dans le bloc 9 et
-- la FAQ syndic. Information publique (conditions générales NovaKleen), validée par Remy le 28/11.
insert into public.crm_settings (key, value) values ('insurance_policy', '"011.901.262.092"')
on conflict (key) do nothing;

-- (5) CA-DEV-20 : TVA 6 % → attestation « logement de plus de 10 ans » reçue, enregistrée sur le devis.
alter table public.crm_quotes add column if not exists vat6_attestation boolean not null default false;
alter table public.crm_quotes add column if not exists vat6_attested_at timestamptz;
alter table public.crm_quotes add column if not exists vat6_attested_by uuid references auth.users (id) on delete set null;

create or replace function public.crm_quotes_send_checks()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.import_batch_id is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status not in ('brouillon', 'pret')
     and new.vat6_attestation is distinct from old.vat6_attestation then
    raise exception 'crm_quote_frozen: créer une nouvelle version pour modifier un devis envoyé';
  end if;
  if coalesce(new.vat_rate, 0) <> 6 then
    new.vat6_attestation := false;
  end if;
  if not new.vat6_attestation then
    new.vat6_attested_at := null;
    new.vat6_attested_by := null;
  elsif tg_op = 'INSERT' or not old.vat6_attestation then
    new.vat6_attested_at := now();
    new.vat6_attested_by := auth.uid();
  else
    new.vat6_attested_at := old.vat6_attested_at;
    new.vat6_attested_by := old.vat6_attested_by;
  end if;
  if tg_op = 'UPDATE' and new.status = 'envoye' and old.status is distinct from 'envoye' and old.status in ('brouillon', 'pret') then
    if new.vat_rate = 6 and not new.vat6_attestation then
      raise exception 'crm_quote_vat6_attestation';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists crm_quotes_send_checks on public.crm_quotes;
create trigger crm_quotes_send_checks before insert or update on public.crm_quotes
  for each row execute function public.crm_quotes_send_checks();

-- (1)(2)(4) Modèles de devis : nouvelle version (l'ancienne est archivée) seulement s'ils n'ont
-- jamais été modifiés. Textes validés par Remy (Nova PO, 28/11 15:41), FR + NL/EN : « toit propre »,
-- « Facture émise à la validation du résultat », assurance (bloc 9 et FAQ syndic, imprimés si le
-- n° de police est saisi), FAQ TVA et présentation au conseil. Restent « à confirmer » et non
-- imprimés (sans bloquer l'envoi) : le contenu de la garantie 24 mois (la mention reste), les
-- références clients, et les clauses annulation / approbation technique / méthode.
-- Le bloc 14 suit le mode de prix (prix ferme ou m² réellement exécutés).
update public.crm_quote_templates set blocks = $seed$[{"key": "result", "active": true, "items": [{"key": "offer_name", "label": "Nom de l’offre", "text": {"fr": "Toit propre.", "nl": "Proper dak.", "en": "Clean roof."}}, {"key": "promise", "label": "Promesse", "text": {"fr": "Le jour de l’intervention.", "nl": "Op de dag van de interventie.", "en": "On the day of the job."}}, {"key": "result_phrase", "label": "Phrase de résultat", "text": {"fr": "{{adresse}} : {{surface_m2}} m² de toiture ({{support}}) nettoyés puis protégés.", "nl": "{{adresse}}: {{surface_m2}} m² dak ({{support}}) gereinigd en beschermd.", "en": "{{adresse}}: {{surface_m2}} m² of roof ({{support}}) cleaned and protected."}}, {"key": "banner", "label": "Bandeau validité", "text": {"fr": "Prix tenu jusqu’au {{validite}} {{validite_motif}}", "nl": "Prijs gegarandeerd tot {{validite}} {{validite_motif}}", "en": "Price held until {{validite}} {{validite_motif}}"}}, {"key": "payment", "label": "Paiement (lu au bloc 14)", "text": {"fr": "{{conditions.paiement}}", "nl": "{{conditions.paiement}}", "en": "{{conditions.paiement}}"}}]}, {"key": "measure", "active": true, "items": [{"key": "measure", "label": "Mesure", "text": {"fr": "Toit mesuré : {{surface_m2}} m² · gouttières : {{gouttieres_m}} m", "nl": "Gemeten dak: {{surface_m2}} m² · dakgoten: {{gouttieres_m}} m", "en": "Measured roof: {{surface_m2}} m² · gutters: {{gouttieres_m}} m"}}]}, {"key": "before_after", "active": true, "items": [{"key": "photos", "label": "Photos", "text": {"fr": "Avant / après", "nl": "Voor / na", "en": "Before / after"}}]}, {"key": "included", "active": true, "items": [{"key": "title", "label": "Titre", "text": {"fr": "Ce qui est inclus", "nl": "Wat is inbegrepen", "en": "What is included"}}]}, {"key": "guarantee", "active": true, "items": [{"key": "g24", "label": "Garantie 24 mois", "text": {"fr": "Garantie écrite de 24 mois.", "nl": "Schriftelijke garantie van 24 maanden.", "en": "Written 24-month guarantee."}}, {"key": "g24_included", "label": "Ce qu’elle inclut", "text": {"fr": "Elle inclut un contrôle de la toiture et, si nécessaire, un nouveau traitement préventif sans frais.", "nl": "Ze omvat een controle van het dak en, indien nodig, een nieuwe preventieve behandeling zonder kosten.", "en": "It includes a roof check and, if needed, a new preventive treatment at no cost."}, "to_confirm": true, "hide_unconfirmed": true}, {"key": "clean_roof", "label": "Garantie « toit propre » (case par devis)", "text": {"fr": "Garantie « toit propre » : si des mousses réapparaissent pendant la garantie, nous revenons.", "nl": "Garantie « proper dak »: als er tijdens de garantie opnieuw mos verschijnt, komen we terug.", "en": "“Clean roof” guarantee: if moss comes back during the guarantee, we come back."}, "condition": "clean_roof"}]}, {"key": "bonus", "active": true, "items": [{"key": "bonus", "label": "Bonus", "text": {"fr": "Bonus : première visite de contrôle offerte (ce n’est pas une remise).", "nl": "Bonus: eerste controlebezoek gratis (geen korting).", "en": "Bonus: first check-up visit included (not a discount)."}}]}, {"key": "formulas", "active": true, "items": [{"key": "title", "label": "Titre", "text": {"fr": "Vos formules", "nl": "Uw formules", "en": "Your options"}}]}, {"key": "proofs", "active": true, "items": [{"key": "insurance", "label": "Assurance RC (imprimée si le n° de police est saisi dans les paramètres)", "text": {"fr": "RC professionnelle AXA Talensia, police n° {{assurance.police}}.", "nl": "Beroepsaansprakelijkheid AXA Talensia, polis nr. {{assurance.police}}.", "en": "Professional liability insurance AXA Talensia, policy no. {{assurance.police}}."}, "condition": "insurance"}, {"key": "references", "label": "Références", "text": {"fr": "Références clients sur demande.", "nl": "Klantreferenties op aanvraag.", "en": "Customer references on request."}, "to_confirm": true, "hide_unconfirmed": true}]}, {"key": "validity", "active": true, "items": [{"key": "validity", "label": "Validité", "text": {"fr": "Prix tenu jusqu’au {{validite}} {{validite_motif}}", "nl": "Prijs gegarandeerd tot {{validite}} {{validite_motif}}", "en": "Price held until {{validite}} {{validite_motif}}"}}]}, {"key": "next_steps", "active": true, "items": [{"key": "step1", "label": "Étape 1", "text": {"fr": "Vous répondez par e-mail", "nl": "U antwoordt per e-mail", "en": "You reply by e-mail"}}, {"key": "step2", "label": "Étape 2", "text": {"fr": "Nous proposons une date", "nl": "Wij stellen een datum voor", "en": "We propose a date"}}, {"key": "step3", "label": "Étape 3", "text": {"fr": "Intervention et contrôle", "nl": "Interventie en controle", "en": "Job and check"}}, {"key": "step4", "label": "Étape 4", "text": {"fr": "Facture", "nl": "Factuur", "en": "Invoice"}}, {"key": "acceptance", "label": "Phrase d’acceptation", "text": {"fr": "Pour accepter : répondez « bon pour accord » et indiquez le mois souhaité.", "nl": "Om te aanvaarden: antwoord « akkoord » en vermeld de gewenste maand.", "en": "To accept: reply “approved” and tell us the month you prefer."}}]}, {"key": "detail", "active": true, "items": [{"key": "title", "label": "Titre", "text": {"fr": "Ce que vous payez, ligne par ligne", "nl": "Wat u betaalt, lijn per lijn", "en": "What you pay, line by line"}}]}, {"key": "conditions", "active": true, "items": [{"key": "payment", "label": "Paiement et facturation ({{conditions.paiement}})", "text": {"fr": "{{facturation}} Paiement à {{delai_paiement}} jours. {{acompte}} {{mode_prix}} {{clause_tolerance}}", "nl": "{{facturation}} Betaling binnen {{delai_paiement}} dagen. {{acompte}} {{mode_prix}} {{clause_tolerance}}", "en": "{{facturation}} Payment within {{delai_paiement}} days. {{acompte}} {{mode_prix}} {{clause_tolerance}}"}}, {"key": "invoice", "label": "Facturation", "text": {"fr": "Facture émise à la validation du résultat.", "nl": "Factuur uitgereikt na goedkeuring van het resultaat.", "en": "Invoice issued once the result is approved."}, "condition": "invoice"}, {"key": "pricing_ferme", "label": "Mode de prix : prix ferme", "text": {"fr": "Prix ferme sur les m² mesurés.", "nl": "Vaste prijs op de gemeten m².", "en": "Firm price on the measured m²."}, "condition": "pricing_ferme"}, {"key": "pricing_execute", "label": "Mode de prix : m² réellement exécutés", "text": {"fr": "Facturation sur les m² réellement traités, constatés après l’intervention.", "nl": "Facturatie op de werkelijk behandelde m², vastgesteld na de interventie.", "en": "Invoiced on the m² actually treated, measured after the job."}, "condition": "pricing_execute"}, {"key": "deposit_no", "label": "Texte « aucun acompte »", "text": {"fr": "Aucun acompte.", "nl": "Geen voorschot.", "en": "No deposit."}, "condition": "deposit_no"}, {"key": "deposit_yes", "label": "Texte « acompte »", "text": {"fr": "Acompte de {{acompte_pct}} % à la commande.", "nl": "Voorschot van {{acompte_pct}} % bij bestelling.", "en": "{{acompte_pct}} % deposit on order."}, "condition": "deposit_yes"}, {"key": "tolerance", "label": "Clause de tolérance (imprimée si le % est saisi)", "text": {"fr": "Un écart de mesure jusqu’à {{tolerance_pct}} % ne modifie pas le prix.", "nl": "Een meetverschil tot {{tolerance_pct}} % wijzigt de prijs niet.", "en": "A measurement difference of up to {{tolerance_pct}} % does not change the price."}, "condition": "tolerance"}, {"key": "vat", "label": "TVA", "text": {"fr": "Taux de TVA appliqué : {{taux_tva}}.", "nl": "Toegepast btw-tarief: {{taux_tva}}.", "en": "VAT rate applied: {{taux_tva}}."}}, {"key": "cancel", "label": "Annulation < 24 h", "text": {"fr": "Toute annulation moins de 24 h avant l’intervention peut être facturée.", "nl": "Elke annulering minder dan 24 u voor de interventie kan aangerekend worden.", "en": "Cancellation less than 24 h before the job may be charged."}, "to_confirm": true, "hide_unconfirmed": true}, {"key": "tech_approval", "label": "Approbation technique requise", "text": {"fr": "L’intervention est soumise à une approbation technique sur place.", "nl": "De interventie is onderworpen aan een technische goedkeuring ter plaatse.", "en": "The job is subject to on-site technical approval."}, "to_confirm": true, "hide_unconfirmed": true}, {"key": "method", "label": "Méthode adaptable sur le chantier", "text": {"fr": "La méthode peut être adaptée sur le chantier selon l’état du support.", "nl": "De methode kan ter plaatse aangepast worden volgens de staat van de ondergrond.", "en": "The method may be adapted on site depending on the surface."}, "to_confirm": true, "hide_unconfirmed": true}]}, {"key": "faq", "active": false, "items": [{"key": "q_pay", "label": "Quand payons-nous ?", "text": {"fr": "{{conditions.paiement}}", "nl": "{{conditions.paiement}}", "en": "{{conditions.paiement}}"}, "title": {"fr": "Quand payons-nous ?", "nl": "Wanneer betalen we?", "en": "When do we pay?"}}, {"key": "q_vat", "label": "TVA", "text": {"fr": "6 % si l’immeuble est un logement de plus de 10 ans, sur attestation signée ; sinon 21 %.", "nl": "6 % als het gebouw een woning van meer dan 10 jaar is, op ondertekend attest; anders 21 %.", "en": "6 % if the building is a dwelling over 10 years old, with a signed certificate; otherwise 21 %."}, "title": {"fr": "Quel taux de TVA s’applique ?", "nl": "Welk btw-tarief is van toepassing?", "en": "Which VAT rate applies?"}}, {"key": "q_council", "label": "Présentation au conseil", "text": {"fr": "Oui, sur demande, nous présentons le devis au conseil ou en assemblée.", "nl": "Ja, op aanvraag stellen we de offerte voor aan de raad of op de algemene vergadering.", "en": "Yes, on request we present the quote to the board or at the general meeting."}, "title": {"fr": "Pouvez-vous présenter le devis au conseil ?", "nl": "Kunt u de offerte aan de raad voorstellen?", "en": "Can you present the quote to the board?"}}, {"key": "q_insurance", "label": "Assurance", "text": {"fr": "Oui, RC professionnelle AXA Talensia, police n° {{assurance.police}}.", "nl": "Ja, beroepsaansprakelijkheid AXA Talensia, polis nr. {{assurance.police}}.", "en": "Yes, professional liability insurance AXA Talensia, policy no. {{assurance.police}}."}, "title": {"fr": "Êtes-vous assurés ?", "nl": "Bent u verzekerd?", "en": "Are you insured?"}, "condition": "insurance"}, {"key": "q_guarantee", "label": "Garantie", "text": {"fr": "{{garantie_24m}} {{garantie_24m_inclus}}", "nl": "{{garantie_24m}} {{garantie_24m_inclus}}", "en": "{{garantie_24m}} {{garantie_24m_inclus}}"}, "title": {"fr": "Quelle garantie ?", "nl": "Welke garantie?", "en": "What guarantee?"}}]}, {"key": "internal_note", "active": true, "items": []}]$seed$::jsonb
where variant = 'standard' and name = 'Standard particulier' and version = 1;
update public.crm_quote_templates set blocks = $seed$[{"key": "result", "active": true, "items": [{"key": "offer_name", "label": "Nom de l’offre", "text": {"fr": "Toit propre.", "nl": "Proper dak.", "en": "Clean roof."}}, {"key": "promise", "label": "Promesse", "text": {"fr": "Le jour de l’intervention.", "nl": "Op de dag van de interventie.", "en": "On the day of the job."}}, {"key": "result_phrase", "label": "Phrase de résultat", "text": {"fr": "{{adresse}} : {{surface_m2}} m² de toiture ({{support}}) nettoyés puis protégés.", "nl": "{{adresse}}: {{surface_m2}} m² dak ({{support}}) gereinigd en beschermd.", "en": "{{adresse}}: {{surface_m2}} m² of roof ({{support}}) cleaned and protected."}}, {"key": "banner", "label": "Bandeau validité", "text": {"fr": "Prix tenu jusqu’au {{validite}} {{validite_motif}}", "nl": "Prijs gegarandeerd tot {{validite}} {{validite_motif}}", "en": "Price held until {{validite}} {{validite_motif}}"}}, {"key": "payment", "label": "Paiement (lu au bloc 14)", "text": {"fr": "{{conditions.paiement}}", "nl": "{{conditions.paiement}}", "en": "{{conditions.paiement}}"}}]}, {"key": "measure", "active": true, "items": [{"key": "measure", "label": "Mesure", "text": {"fr": "Toit mesuré : {{surface_m2}} m² · gouttières : {{gouttieres_m}} m", "nl": "Gemeten dak: {{surface_m2}} m² · dakgoten: {{gouttieres_m}} m", "en": "Measured roof: {{surface_m2}} m² · gutters: {{gouttieres_m}} m"}}]}, {"key": "before_after", "active": true, "items": [{"key": "photos", "label": "Photos", "text": {"fr": "Avant / après", "nl": "Voor / na", "en": "Before / after"}}]}, {"key": "included", "active": true, "items": [{"key": "title", "label": "Titre", "text": {"fr": "Ce qui est inclus", "nl": "Wat is inbegrepen", "en": "What is included"}}]}, {"key": "guarantee", "active": true, "items": [{"key": "g24", "label": "Garantie 24 mois", "text": {"fr": "Garantie écrite de 24 mois.", "nl": "Schriftelijke garantie van 24 maanden.", "en": "Written 24-month guarantee."}}, {"key": "g24_included", "label": "Ce qu’elle inclut", "text": {"fr": "Elle inclut un contrôle de la toiture et, si nécessaire, un nouveau traitement préventif sans frais.", "nl": "Ze omvat een controle van het dak en, indien nodig, een nieuwe preventieve behandeling zonder kosten.", "en": "It includes a roof check and, if needed, a new preventive treatment at no cost."}, "to_confirm": true, "hide_unconfirmed": true}, {"key": "clean_roof", "label": "Garantie « toit propre » (case par devis)", "text": {"fr": "Garantie « toit propre » : si des mousses réapparaissent pendant la garantie, nous revenons.", "nl": "Garantie « proper dak »: als er tijdens de garantie opnieuw mos verschijnt, komen we terug.", "en": "“Clean roof” guarantee: if moss comes back during the guarantee, we come back."}, "condition": "clean_roof"}]}, {"key": "bonus", "active": true, "items": [{"key": "bonus", "label": "Bonus", "text": {"fr": "Bonus : dossier prêt pour l’assemblée générale.", "nl": "Bonus: dossier klaar voor de algemene vergadering.", "en": "Bonus: file ready for the general meeting."}}]}, {"key": "formulas", "active": true, "items": [{"key": "title", "label": "Titre", "text": {"fr": "Vos formules", "nl": "Uw formules", "en": "Your options"}}]}, {"key": "proofs", "active": true, "items": [{"key": "insurance", "label": "Assurance RC (imprimée si le n° de police est saisi dans les paramètres)", "text": {"fr": "RC professionnelle AXA Talensia, police n° {{assurance.police}}.", "nl": "Beroepsaansprakelijkheid AXA Talensia, polis nr. {{assurance.police}}.", "en": "Professional liability insurance AXA Talensia, policy no. {{assurance.police}}."}, "condition": "insurance"}, {"key": "references", "label": "Références", "text": {"fr": "Références clients sur demande.", "nl": "Klantreferenties op aanvraag.", "en": "Customer references on request."}, "to_confirm": true, "hide_unconfirmed": true}]}, {"key": "validity", "active": true, "items": [{"key": "validity", "label": "Validité", "text": {"fr": "Prix tenu jusqu’au {{validite}} {{validite_motif}}", "nl": "Prijs gegarandeerd tot {{validite}} {{validite_motif}}", "en": "Price held until {{validite}} {{validite_motif}}"}}]}, {"key": "next_steps", "active": true, "items": [{"key": "step1", "label": "Étape 1", "text": {"fr": "Vous répondez par e-mail", "nl": "U antwoordt per e-mail", "en": "You reply by e-mail"}}, {"key": "step2", "label": "Étape 2", "text": {"fr": "Nous proposons une date", "nl": "Wij stellen een datum voor", "en": "We propose a date"}}, {"key": "step3", "label": "Étape 3", "text": {"fr": "Intervention et contrôle", "nl": "Interventie en controle", "en": "Job and check"}}, {"key": "step4", "label": "Étape 4", "text": {"fr": "Facture", "nl": "Factuur", "en": "Invoice"}}, {"key": "acceptance", "label": "Phrase d’acceptation", "text": {"fr": "Pour accepter : répondez « bon pour accord » et indiquez le mois souhaité.", "nl": "Om te aanvaarden: antwoord « akkoord » en vermeld de gewenste maand.", "en": "To accept: reply “approved” and tell us the month you prefer."}}]}, {"key": "detail", "active": true, "items": [{"key": "title", "label": "Titre", "text": {"fr": "Ce que vous payez, ligne par ligne", "nl": "Wat u betaalt, lijn per lijn", "en": "What you pay, line by line"}}]}, {"key": "conditions", "active": true, "items": [{"key": "payment", "label": "Paiement et facturation ({{conditions.paiement}})", "text": {"fr": "{{facturation}} Paiement à {{delai_paiement}} jours. {{acompte}} {{mode_prix}} {{clause_tolerance}}", "nl": "{{facturation}} Betaling binnen {{delai_paiement}} dagen. {{acompte}} {{mode_prix}} {{clause_tolerance}}", "en": "{{facturation}} Payment within {{delai_paiement}} days. {{acompte}} {{mode_prix}} {{clause_tolerance}}"}}, {"key": "invoice", "label": "Facturation", "text": {"fr": "Facture émise à la validation du résultat.", "nl": "Factuur uitgereikt na goedkeuring van het resultaat.", "en": "Invoice issued once the result is approved."}, "condition": "invoice"}, {"key": "pricing_ferme", "label": "Mode de prix : prix ferme", "text": {"fr": "Prix ferme sur les m² mesurés.", "nl": "Vaste prijs op de gemeten m².", "en": "Firm price on the measured m²."}, "condition": "pricing_ferme"}, {"key": "pricing_execute", "label": "Mode de prix : m² réellement exécutés", "text": {"fr": "Facturation sur les m² réellement traités, constatés après l’intervention.", "nl": "Facturatie op de werkelijk behandelde m², vastgesteld na de interventie.", "en": "Invoiced on the m² actually treated, measured after the job."}, "condition": "pricing_execute"}, {"key": "deposit_no", "label": "Texte « aucun acompte »", "text": {"fr": "Aucun acompte.", "nl": "Geen voorschot.", "en": "No deposit."}, "condition": "deposit_no"}, {"key": "deposit_yes", "label": "Texte « acompte »", "text": {"fr": "Acompte de {{acompte_pct}} % à la commande.", "nl": "Voorschot van {{acompte_pct}} % bij bestelling.", "en": "{{acompte_pct}} % deposit on order."}, "condition": "deposit_yes"}, {"key": "tolerance", "label": "Clause de tolérance (imprimée si le % est saisi)", "text": {"fr": "Un écart de mesure jusqu’à {{tolerance_pct}} % ne modifie pas le prix.", "nl": "Een meetverschil tot {{tolerance_pct}} % wijzigt de prijs niet.", "en": "A measurement difference of up to {{tolerance_pct}} % does not change the price."}, "condition": "tolerance"}, {"key": "vat", "label": "TVA", "text": {"fr": "Taux de TVA appliqué : {{taux_tva}}.", "nl": "Toegepast btw-tarief: {{taux_tva}}.", "en": "VAT rate applied: {{taux_tva}}."}}, {"key": "cancel", "label": "Annulation < 24 h", "text": {"fr": "Toute annulation moins de 24 h avant l’intervention peut être facturée.", "nl": "Elke annulering minder dan 24 u voor de interventie kan aangerekend worden.", "en": "Cancellation less than 24 h before the job may be charged."}, "to_confirm": true, "hide_unconfirmed": true}, {"key": "tech_approval", "label": "Approbation technique requise", "text": {"fr": "L’intervention est soumise à une approbation technique sur place.", "nl": "De interventie is onderworpen aan een technische goedkeuring ter plaatse.", "en": "The job is subject to on-site technical approval."}, "to_confirm": true, "hide_unconfirmed": true}, {"key": "method", "label": "Méthode adaptable sur le chantier", "text": {"fr": "La méthode peut être adaptée sur le chantier selon l’état du support.", "nl": "De methode kan ter plaatse aangepast worden volgens de staat van de ondergrond.", "en": "The method may be adapted on site depending on the surface."}, "to_confirm": true, "hide_unconfirmed": true}]}, {"key": "faq", "active": true, "items": [{"key": "q_pay", "label": "Quand payons-nous ?", "text": {"fr": "{{conditions.paiement}}", "nl": "{{conditions.paiement}}", "en": "{{conditions.paiement}}"}, "title": {"fr": "Quand payons-nous ?", "nl": "Wanneer betalen we?", "en": "When do we pay?"}}, {"key": "q_vat", "label": "TVA", "text": {"fr": "6 % si l’immeuble est un logement de plus de 10 ans, sur attestation signée ; sinon 21 %.", "nl": "6 % als het gebouw een woning van meer dan 10 jaar is, op ondertekend attest; anders 21 %.", "en": "6 % if the building is a dwelling over 10 years old, with a signed certificate; otherwise 21 %."}, "title": {"fr": "Quel taux de TVA s’applique ?", "nl": "Welk btw-tarief is van toepassing?", "en": "Which VAT rate applies?"}}, {"key": "q_council", "label": "Présentation au conseil", "text": {"fr": "Oui, sur demande, nous présentons le devis au conseil ou en assemblée.", "nl": "Ja, op aanvraag stellen we de offerte voor aan de raad of op de algemene vergadering.", "en": "Yes, on request we present the quote to the board or at the general meeting."}, "title": {"fr": "Pouvez-vous présenter le devis au conseil ?", "nl": "Kunt u de offerte aan de raad voorstellen?", "en": "Can you present the quote to the board?"}}, {"key": "q_insurance", "label": "Assurance", "text": {"fr": "Oui, RC professionnelle AXA Talensia, police n° {{assurance.police}}.", "nl": "Ja, beroepsaansprakelijkheid AXA Talensia, polis nr. {{assurance.police}}.", "en": "Yes, professional liability insurance AXA Talensia, policy no. {{assurance.police}}."}, "title": {"fr": "Êtes-vous assurés ?", "nl": "Bent u verzekerd?", "en": "Are you insured?"}, "condition": "insurance"}, {"key": "q_guarantee", "label": "Garantie", "text": {"fr": "{{garantie_24m}} {{garantie_24m_inclus}}", "nl": "{{garantie_24m}} {{garantie_24m_inclus}}", "en": "{{garantie_24m}} {{garantie_24m_inclus}}"}, "title": {"fr": "Quelle garantie ?", "nl": "Welke garantie?", "en": "What guarantee?"}}]}, {"key": "internal_note", "active": true, "items": []}]$seed$::jsonb
where variant = 'syndic' and name = 'Syndic / copropriété' and version = 1;

-- (7) Expiration nocturne : pg_cron (GO KOOK). pg_cron tourne en UTC : 23:15 UTC = 00:15 à Bruxelles
-- en hiver (UTC+1), 01:15 en été (UTC+2) ; toujours après minuit à Bruxelles. Idempotent.
create extension if not exists pg_cron;
do $$
begin
  if exists (select 1 from cron.job where jobname = 'crm_quotes_expire_due') then
    perform cron.unschedule('crm_quotes_expire_due');
  end if;
  perform cron.schedule('crm_quotes_expire_due', '15 23 * * *', 'select public.crm_quotes_expire_due()');
end $$;
