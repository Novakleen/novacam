// Dev-only fixture for /dev/crm-parametres: values are parsed from the migration seed,
// so the preview never carries its own copy of the commercial parameters.
// eslint-disable-next-line import/no-unresolved -- Vite ?raw suffix (dev-only fixture)
import migrationSql from '../../../../../supabase/migrations/20261128140000_crm_lot1_foundation.sql?raw';

const settingsSql = migrationSql.slice(migrationSql.indexOf('insert into public.crm_settings'));
const listsSql = migrationSql.slice(
  migrationSql.indexOf('insert into public.crm_list_values'),
  migrationSql.indexOf('insert into public.crm_settings'),
);

const settings = {};
for (const [, key, value] of settingsSql.matchAll(/\('([a-z_]+)', '([^']*)'\)/g)) settings[key] = JSON.parse(value);

const lists = [];
const listPattern = /\('([a-z_]+)', '([A-Za-z0-9_]+)', '([^']*)', (\d+), (true|false), '([^']*)'\)/g;
for (const [, list, code, label, sort, active, meta] of listsSql.matchAll(listPattern)) {
  lists.push({ id: `${list}-${code}`, list, code, label, sort: Number(sort), active: active === 'true', meta: JSON.parse(meta) });
}

export const PREVIEW_CRM_SETTINGS = {
  settings,
  lists,
  profiles: [
    { id: 'p1', full_name: 'Admin Démo', email: 'admin@example.test', role: 'Admin' },
    { id: 'p2', full_name: 'Commercial Démo', email: 'commercial@example.test', role: 'Manager' },
    { id: 'p3', full_name: 'Terrain Démo', email: 'terrain@example.test', role: 'Member' },
  ],
};
