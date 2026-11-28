# CRM Novacam (lot 1)

## Tables de référence

Les tables `crm_*` sont **la source de vérité du CRM** : `crm_contacts`, `crm_companies`,
`crm_contact_companies`, `crm_deals`, `crm_quotes`, `crm_tasks`, `crm_activities`,
`crm_saved_views` et les tables de configuration (`crm_settings`, `crm_list_values`, …).

Les anciennes tables `contacts`, `quotes` et `tasks` (outil devis historique) restent en place,
**ne sont ni modifiées ni supprimées** par le lot 1 et ne sont pas lues par les écrans CRM.
Aucun nouvel écran ne doit y écrire.

## Migrations

| Sous-lot | Version | Fichier |
|---|---|---|
| 1.1 Socle et Paramètres | v1.27.0 | `supabase/migrations/20261128130849_crm_lot1_foundation.sql` |
| 1.2 Contacts et entreprises | v1.28.0 | `supabase/migrations/20261128132946_crm_lot1_contacts.sql` |
| 1.3 Transactions et pipeline | v1.29.0 | `supabase/migrations/20261128135034_crm_lot1_deals.sql` |
| 1.4 Devis | v1.30.0 | `supabase/migrations/20261128143146_crm_lot1_quotes.sql` |
| 1.5 Cadences et modèles de messages (+ compléments 1.4) | v1.31.0 | `supabase/migrations/20261128145605_crm_lot1_cadences.sql` |
| 1.6 Tableau de bord et alertes (+ retours recette 1.5) | v1.32.0 | `supabase/migrations/20261128151921_crm_lot1_dashboard.sql` |
| 1.6.1 Contact réel depuis la fiche contact (TAC-9 / ACT-6) | v1.32.1 | `supabase/migrations/20261128153320_crm_lot1_contact_open_deals.sql` (le préfixe changera à l'application) |

La migration 1.2 est additive : vues enregistrées (`crm_saved_views`), fusion de contacts
(`crm_merge_contacts`, fonction en droits de l'appelant, RLS appliquée) et verrou de
`profiles.hubspot_owner_id` (seul un admin ou le service peut le modifier).

La migration 1.3 est additive (aucune table créée, aucune table existante modifiée) : deux
triggers `AFTER` sur `crm_deals` et `crm_quotes` :

- perdu/parqué → tâches de cadence à faire annulées ; perdu avec date de réexamen → tâche
  « Réexamen » ; réouverture et modification du motif tracées dans le fil d'activité ;
- passage en « Réalisé » → tâche « Proposer Toit Tranquille » (paramètre `tt_proposal`) ;
- devis marqué envoyé → transaction « Nouveau » passée en « Devis envoyé » ; montant recalculé
  (dernier devis accepté, sinon dernier devis envoyé, sinon montant manuel).

La migration 1.4 est additive : colonnes `crm_quotes.clean_roof_guarantee` et
`crm_quotes.extension_reason`, triggers `crm_quotes_guard` (BEFORE) et `crm_quotes_lifecycle`
(AFTER), fonction `crm_quotes_expire_due()` (droits de l'appelant ; planifiée chaque nuit via
pg_cron si l'extension existe, sinon appelée à l'ouverture des écrans devis) et données initiales :
catalogue de 15 codes **sans prix** et 2 modèles de devis (Standard particulier, Syndic /
copropriété) en FR/NL/EN. Règles serveur :

- 2 formules maximum (3 si le paramètre `third_formula` est activé) ; jamais d'abonnement /
  Toit Tranquille comme ligne ou formule ;
- remise : palier obligatoire, plafond du palier, contrepartie obligatoire (jamais la 1re visite
  déjà offerte), « phrase de prix » sur la transaction dès que la remise est > 0 ; chaque remise
  est journalisée dans le fil d'activité ;
- montant HTVA du devis calculé par le serveur (`crm_quote_formula_ht`) : formule acceptée,
  sinon formule recommandée ; une ligne Toit Tranquille n'y entre jamais ; c'est ce montant que
  le trigger 1.3 reporte sur la transaction ;
- numérotation D-AAAA-NNNN : `crm_quotes_assign_number` (1.1) est SECURITY DEFINER avec
  `search_path` fixé ; `crm_quote_counters` reste sans policy (inaccessible en direct) ;
- statuts : brouillon ↔ prêt → envoyé → accepté / refusé / expiré, remplacé à la nouvelle
  version ; « envoyé » exige une validité future et un instantané sans élément bloquant (contenu
  figé) ; acceptation = formule, date, canal et preuve, puis transaction en « Signé » et cadence
  arrêtée ; prolongation = nouvelle date + motif, tracée (un devis expiré prolongé redevient
  « envoyé »).

La migration 1.5 est additive : colonnes `crm_message_templates.code` / `category`,
`crm_quotes.vat6_attestation` / `vat6_attested_at` / `vat6_attested_by`, triggers
`crm_quotes_cadence` (AFTER), `crm_tasks_cadence_exit_done` (AFTER), `crm_quotes_send_checks`
(BEFORE), 10 modèles de messages × FR/NL/EN, étapes des cadences préremplies, paramètres
`cadence_closing` et `insurance_policy`. Règles serveur :

- devis brouillon/prêt → envoyé : la cadence démarre (tâches avec texte figé dans la langue du
  contact, owner de la transaction). Cadence = choix manuel de la transaction, sinon Syndic si le
  contact est syndic / ACP ou si le devis atteint `syndic_threshold_ht`, sinon Standard
  (J+3 e-mail, J+8 appel, J+14 sortie). Syndic : J+7 e-mail, J+21 appel, sortie J−7 avant la
  réunion du conseil ; une étape postérieure à la sortie n'est pas créée ; sans date de réunion :
  Standard + « Demander la date de réunion ». Un nouvel envoi remplace la cadence en cours ;
- arrêt : acceptation, refus, perte, parquage, « Réponse reçue » (fiche transaction) ; sortie
  faite et transaction ouverte → « Proposer la clôture : pas de réponse » (aucune clôture auto) ;
- un modèle modifié ou supprimé ne change pas les tâches déjà créées (CA-TAC-11) ;
- CA-DEV-13 : le numéro est toujours attribué par le serveur (hors import) ;
- CA-DEV-20 : TVA 6 % → case « logement de plus de 10 ans, attestation du client reçue »
  obligatoire avant l'envoi, enregistrée (qui, quand) et figée après l'envoi ;
- modèles de devis v2 (si jamais modifiés) : textes validés par Remy le 28/11 (« toit propre »,
  facturation à la validation, assurance AXA Talensia, FAQ TVA et conseil), bloc 14 selon
  `pricing_mode`. Restent « à confirmer » et non imprimés, sans bloquer l'envoi : le contenu de
  la garantie 24 mois (la mention reste), les références clients, annulation / approbation
  technique / méthode ;
- `crm_quotes` : TRUNCATE / TRIGGER / REFERENCES retirés à anon et authenticated ;
- pg_cron activé : `crm_quotes_expire_due` chaque jour à 23:15 UTC (00:15 à Bruxelles en hiver,
  01:15 en été), planification idempotente.

Aucun envoi de devis par e-mail : le PDF est imprimé depuis le navigateur (A4), l'instantané
JSON du devis envoyé fait foi.

## Écrans 1.2

- `/crm/contacts`, `/crm/contacts/:id` (écrans 01 et 03)
- `/crm/entreprises`, `/crm/entreprises/:id` (écrans 02 et 04)
- Accès : rôles Admin et Manager (`CRM_ROLES`). Aperçu dev sans Supabase : `/dev/crm/contacts`.

## Écrans 1.3

- `/crm/transactions` : pipeline kanban (écran 05) et vue liste avec filtres, export CSV et vues enregistrées
- `/crm/transactions/:id` : fiche transaction (écran 07) ; création (écran 06) et clôture perdue (écran 08) en dialogues
- Fiches contact et entreprise : recherche locale dans les transactions, devis et tâches liés, filtres étape et owner sur les transactions
- Aperçu dev : `/dev/crm/transactions`.

## Écrans 1.4

- `/crm/devis` : liste des devis (statut, recherche) ; création depuis la fiche transaction (« + Nouveau devis »)
- `/crm/devis/:id` : éditeur (écran 09) — formules, lignes catalogue ou libres, remises, validité, TVA, garantie « toit propre », nouvelle version, duplication, acceptation, prolongation
- `/crm/devis/:id/apercu` : aperçu PDF FR/NL/EN (écran 10), téléchargement par l'impression du navigateur
- `/crm/modeles` : modèles de devis par blocs avec historique des versions (écran 12) et catalogue produits (prix saisis par l'admin) ; lecture seule hors admin
- Le dossier syndic une page (écran 11, CA-DEV-12) est livré au sous-lot 1.6.
- Aperçu dev : `/dev/crm/devis`, `/dev/crm/modeles` (`?as=p2` : vue commercial).

## Écrans 1.5

- `/crm/modeles?onglet=messages` : modèles de messages (écran 13) — filtres canal, langue, catégorie ; éditeur FR/NL/EN avec variables et nombre de SMS ; « Utilisé par » lu dans les cadences ; lecture seule hors admin
- Fiche transaction : tâches de cadence avec message préparé à copier (aucun envoi), bouton « Réponse reçue », cadence choisie (Automatique / Standard / Syndic) dans « Modifier »
- Éditeur de devis : avertissement et case obligatoire à 6 % de TVA
- Paramètres › Cadences de relance : modèle de chaque étape, sortie et « sans date de réunion » Syndic, proposition de clôture ; Paramètres › Offre : n° de police RC
- Aperçu dev : `/dev/crm/modeles?onglet=messages`.

## Migration 1.6

Additive, idempotente, `search_path` fixé, aucune table hors `crm_*` touchée, aucun montant :

- paramètres `dashboard_baseline` (valeur, devis, € HTVA, période, ancienne définition) et
  `dashboard_target_per_quote`, **vides** : saisis par l'admin (Paramètres › Validité et alertes) ;
- `crm_contacts.last_real_contact_at` (CA-ACT-6), tenu par `crm_activities_contact_touch`
  (note de contact, appel, e-mail, SMS, WhatsApp ; reprise de l'historique) ;
- `crm_quotes.ready_at` (trigger `crm_quotes_ready_at`) : « prêt non envoyé > 48 h » (CA-TDB-6) ;
- `crm_tasks.alert_kind` + index unique (devis, alerte) ; `crm_alerts_run()` (droits de
  l'appelant) crée « Prolonger ou relancer » J−`validity_alert_days` avant la validité d'un devis
  envoyé (CA-TAC-12), une fois par date de validité ; pg_cron `crm_alerts_run` à 23:30 UTC et appel
  à l'ouverture de l'écran Relances ;
- trigger `crm_tasks_alert_message` : la tâche « Proposer Toit Tranquille » (créée en 1.3 au passage
  à « Réalisé ») reçoit le modèle `proposer_tt` dans la langue du contact, variables remplies
  (CA-TAC-13) ;
- retours recette 1.5 : `revoke delete on crm_quotes from anon` ; expiration des devis à 00:15
  Bruxelles toute l'année (jobs `crm_quotes_expire_due` 23:15 UTC et
  `crm_quotes_expire_due_summer` 22:15 UTC, fonction idempotente).

## Correctif 1.6.1

`CREATE OR REPLACE` de `crm_activities_contact_touch` : un contact réel (note de contact, appel,
e-mail, SMS, WhatsApp) loggé sur la fiche contact, **sans** `deal_id`, met aussi à jour
`last_real_contact_at` de toutes les transactions **ouvertes** de ce contact (les retire des
dormantes, remet le compteur F5 à zéro). Une reprise idempotente ne touche que cette colonne
sur les transactions ouvertes, à partir des activités déjà sans `deal_id`. Même logique dans
la couche mémoire (`touchRealContact`).

## Écrans 1.6

- `/crm/relances` : relances du jour (écran 14) — tâches échues ou du jour de l'utilisateur, triées
  par échéance puis montant ; l'admin change d'owner ; Faire (message préparé), Fait + résultat,
  Reporter, Réponse reçue, Clôturer ; onglets Dormantes (contact réel seulement) et Alertes
  (étape à mettre à jour, devis prêts > 48 h, expirations J−7, sans prochaine action)
- `/crm/tableau-de-bord` : tableau de bord hebdomadaire (écran 15) — cohorte = semaine du premier
  envoi non brouillon ; tests et doublons/clones exclus ; ventilations owner / type / source /
  segment ; tendance 9 semaines avec objectif et baseline ; qualité ; export CSV ; lecture seule
- `/crm/devis/:id/dossier` : dossier conseil une page A4 (écran 11, CA-DEV-12), bouton
  « Dossier conseil » dans l'éditeur d'un devis syndic
- Transactions et contacts : colonne « Dernière activité » (jours sans contact réel) ; marqueur
  « sans prochaine action » (kanban, liste)
- Aperçu dev : `/dev/crm/relances`, `/dev/crm/tableau-de-bord`, `/dev/crm/devis/q2/dossier`.

Voir aussi `hubspot-mapping.md`.
