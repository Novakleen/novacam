/** Export CSV pour Excel (UTF-8 avec BOM, séparateur « ; »), CA-IMP-6 / CA-REC-4. */
export const IMPORT_COLUMNS = ['hubspot_id', 'hubspot_created_at', 'hubspot_source', 'import_batch_id'];

function cell(value) {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Colonnes = union ordonnée des clés des lignes, plus les colonnes d'import toujours présentes. */
export function csvColumns(rows) {
  const columns = [];
  for (const row of rows) for (const key of Object.keys(row)) if (!columns.includes(key)) columns.push(key);
  for (const key of IMPORT_COLUMNS) if (!columns.includes(key)) columns.push(key);
  return columns;
}

export function toCsv(rows, columns = csvColumns(rows)) {
  const lines = [columns.map(cell).join(';')];
  for (const row of rows) lines.push(columns.map((c) => cell(row[c])).join(';'));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** `columns = 'plain'` : uniquement les clés des lignes (sans colonnes d'import). */
export function downloadCsv(filename, rows, columns) {
  const cols = columns === 'plain' ? [...new Set(rows.flatMap((r) => Object.keys(r)))] : columns;
  const blob = new Blob([toCsv(rows, cols)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
