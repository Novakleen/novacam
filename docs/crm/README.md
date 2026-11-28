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
| 1.3 Transactions et pipeline | v1.29.0 | `supabase/migrations/20261128170000_crm_lot1_deals.sql` |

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

## Écrans 1.2

- `/crm/contacts`, `/crm/contacts/:id` (écrans 01 et 03)
- `/crm/entreprises`, `/crm/entreprises/:id` (écrans 02 et 04)
- Accès : rôles Admin et Manager (`CRM_ROLES`). Aperçu dev sans Supabase : `/dev/crm/contacts`.

## Écrans 1.3

- `/crm/transactions` : pipeline kanban (écran 05) et vue liste avec filtres, export CSV et vues enregistrées
- `/crm/transactions/:id` : fiche transaction (écran 07) ; création (écran 06) et clôture perdue (écran 08) en dialogues
- Fiches contact et entreprise : recherche locale dans les transactions, devis et tâches liés, filtres étape et owner sur les transactions
- Aperçu dev : `/dev/crm/transactions`.

Voir aussi `hubspot-mapping.md`.
