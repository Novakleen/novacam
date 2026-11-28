/** Listes : tri, colonnes visibles, vues enregistrées (CA-REC-3/4). */

export function sortRows(rows, sort, getValue = (row, key) => row[key]) {
  if (!sort?.key) return rows;
  const dir = sort.dir === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const va = getValue(a, sort.key);
    const vb = getValue(b, sort.key);
    if (va === vb) return 0;
    if (va === null || va === undefined || va === '') return 1;
    if (vb === null || vb === undefined || vb === '') return -1;
    return String(va).localeCompare(String(vb), 'fr', { numeric: true, sensitivity: 'base' }) * dir;
  });
}

export const nextSort = (sort, key) => (sort?.key === key ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' });

/** Config d'une vue : filtres, colonnes, tri. Les colonnes inconnues sont ignorées. */
export function viewConfig({ filters, columns, sort }, knownColumns) {
  const known = new Set(knownColumns);
  return {
    filters: Object.fromEntries(Object.entries(filters || {}).filter(([, v]) => v !== '' && v !== null && v !== undefined)),
    columns: (columns || []).filter((c) => known.has(c)),
    sort: sort?.key && known.has(sort.key) ? sort : null,
  };
}

/** Lignes exportées = lignes et colonnes affichées (valeurs lisibles) + colonnes d'origine. */
export function exportRows(rows, columns, displayValue, importColumns) {
  return rows.map((row) => {
    const out = {};
    for (const col of columns) out[col.label] = displayValue(row, col.key);
    for (const key of importColumns) out[key] = row[key] ?? '';
    return out;
  });
}

/** Filtre d'archivage des listes (vide = actifs seulement). */
export const ARCHIVE_OPTIONS = [
  { value: 'only', label: 'Archivés' },
  { value: 'all', label: 'Actifs et archivés' },
];

/** Recherche locale (listes liées, CA-REC-5) : chaque mot doit apparaître dans un des champs. */
export function matchesText(query, fields) {
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const hay = fields.map((f) => String(f ?? '').toLowerCase()).join(' ');
  return terms.every((t) => hay.includes(t));
}
