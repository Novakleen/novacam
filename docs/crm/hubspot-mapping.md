# CRM lot 1 — correspondance HubSpot → Novacam (CA-IMP-4)

Préparation seulement : **aucun import dans le lot 1**. Schéma livré par la migration
`supabase/migrations/20261128130849_crm_lot1_foundation.sql` (v1.27.0, sous-lot 1.1).

## Colonnes d'origine (§ 9.1)

Présentes sur `crm_contacts`, `crm_companies`, `crm_deals`, `crm_quotes`, `crm_products`,
`crm_tasks`, `crm_activities` :

| Colonne | Type | Règle |
|---|---|---|
| `hubspot_id` | text, unique, nullable | idempotence de l'import (CA-IMP-5) |
| `hubspot_created_at` | timestamptz | date de création d'origine |
| `hubspot_source` | text | source brute (`hs_analytics_source`, formulaire…) |
| `import_batch_id` | uuid | lot d'import, annulable par lot ; seul le processus d'import peut déroger aux champs obligatoires |

Owners : `profiles.hubspot_owner_id` (text, unique, nullable) et `hubspot_owner_map`
(`hubspot_owner_id` → `profile_id`, `status` = mapped / inactive / unmatched) pour les anciens
commerciaux sans profil.

## Objets

| HubSpot | Novacam | Remarque |
|---|---|---|
| contact `hs_object_id` | `crm_contacts.hubspot_id` | |
| `firstname`, `lastname` | `first_name`, `last_name` | |
| `email` | `email` (minuscules, trim) | dédoublonnage 1 |
| `phone`, `mobilephone` | `phone` (E.164) | dédoublonnage 2 |
| `address`, `city`, `zip`, `country` | `street`, `street_number`, `postal_code`, `city`, `country` | |
| `hubspot_owner_id` | `owner_id` via `hubspot_owner_map` | |
| `lifecyclestage` | `client_type` + `status` | scindé (listes `client_type`, `contact_status`) |
| `hs_analytics_source` | `source` + `hubspot_source` | liste `source`, `meta.hubspot` porte la valeur HubSpot |
| `createdate` | `hubspot_created_at` | |
| `hs_language` | `language` (fr/nl/en) | |
| company `name`, `domain`, `address`, `phone` | `crm_companies.name`, `domain`, adresse, `phone` | |
| company `type` / `lifecyclestage` | `type` / `status` | liste `company_type` |
| — | `vat_number` | vide à l'import |
| deal `dealname` | `crm_deals.name` (+ `site_*` si extraction validée) | |
| `pipeline`, `dealstage` | `pipeline` = `prospects`, `stage` (liste `stage`) | 15 étapes → 9 |
| `amount` | `amount_ht` | HTVA |
| `type_of_service` | `services` (text[]) + `prestation_type` | liste `service` / `prestation` |
| `total_surface_in_m2` | `surface_m2` | |
| `date_intervention` | `intervention_date` | |
| `closedate` | `closed_at` | convertir en date Europe/Brussels |
| `motif_de_perte`, `closed_lost_reason` | `loss_reason`, `loss_comment` | motif `import_non_renseigne` réservé à l'import |
| quote `hs_title` | `crm_quotes.title` | |
| `hs_quote_number` | `hubspot_quote_number` | le numéro Novacam reste `D-AAAA-NNNN` (`number`) |
| `hs_language`, `hs_status`, `hs_expiration_date` | `language`, `status`, `validity_date` | |
| lignes de devis | `crm_quotes.formulas` (jsonb : formules → lignes) | **écart** : pas de table `quote_lines` séparée (voir ci-dessous) |
| produits (16 × 3 langues) | `crm_products` (`code`, `unit`, `price_ht`, `names`/`descriptions` jsonb par langue) | **écart** : traductions en jsonb, pas de table `product_translations` |

## Étapes (§ 9.3)

| HubSpot | `stage` |
|---|---|
| Offre informative envoyée | `devis_envoye` |
| High | `decision` |
| Planning accepted by the client, Closed won | `signe` |
| Added to planning | `planifie` |
| Invoiced | `facture` |
| For later | `parque` (date de réveil à compléter, autorisée vide pour l'import) |
| Never responded | `perdu` + `pas_de_reponse` |
| Closed lost | `perdu` + `import_non_renseigne` |
| Closed lost on price / timing / canceled / competitor / already done | `perdu` + `prix` / `timing` / `abandonne` / `concurrent` / `deja_fait` |
| Out of reach | `perdu` + `hors_zone` (DQ) |

Statuts de devis : brouillon → `brouillon` ; publié → `envoye` ; expiré → `expire` ;
signé/accepté → `accepte` ; autres → `envoye`.

## Écarts signalés par rapport au § 9.2

1. Les lignes de devis et les traductions de produits sont en jsonb (`crm_quotes.formulas`,
   `crm_products.names`) au lieu de tables `quote_lines` / `product_translations` : plus simple
   pour figer un devis envoyé ; l'import écrira dans ces champs.
2. Les tables CRM sont neuves (`crm_contacts`, `crm_quotes`, `crm_tasks`…) : les tables
   existantes `contacts`, `quotes`, `tasks` (ébauches, 6 / 0 / 0 lignes) ne sont pas étendues.
3. Le catalogue produits est préchargé par la migration 1.4 **sans prix** (dépôt public : pas
   de prix dans le code) : 15 codes (SC, SCSTE, SPRE, SPRAQ, SPRO, SCRAP, FCHOT, FCSTE, GUT,
   GUTH, GUTD, SP, ACRO, CD, PRODAQ) avec libellés FR/NL/EN. L'admin saisit les prix, ou l'import
   les chargera (rapprochement par `code`, `hubspot_id` à compléter). GUT = gouttières
   accessibles, GUTH = gouttières hautes : prix lus d'abord dans les paramètres
   `gutter_price_accessible` / `gutter_price_high` (vides au départ). Les packs SPRE_* et
   Toit Tranquille ne sont pas des produits du devis.
4. Champs propres à Novacam sur `crm_quotes` (vides à l'import) : `clean_roof_guarantee`
   (case « toit propre »), `extension_reason` (motif de prolongation), `snapshot` (devis figé à
   l'envoi). Les devis importés gardent leurs lignes HubSpot dans `formulas` (une formule) ;
   les contrôles serveur (formules, remises, transitions) ne s'appliquent pas aux lignes
   portant un `import_batch_id`.
