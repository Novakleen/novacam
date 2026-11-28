import test from 'node:test';
import assert from 'node:assert/strict';
import { IMPORT_COLUMNS, csvColumns, toCsv } from './csv.js';

test('CA-IMP-6: empty export still carries the import-prep columns', () => {
  assert.equal(toCsv([]), `\uFEFF${IMPORT_COLUMNS.join(';')}\r\n`);
});

test('CA-IMP-6: export keeps every column, quotes separators and accents survive', () => {
  const csv = toCsv([{ id: 'a', name: 'Résidence "Les Tilleuls"; bloc B', hubspot_id: '42', services: ['SC', 'GUT'] }]);
  const [header, line] = csv.slice(1).trim().split('\r\n');
  assert.deepEqual(header.split(';'), ['id', 'name', 'hubspot_id', 'services', 'hubspot_created_at', 'hubspot_source', 'import_batch_id']);
  assert.equal(line, 'a;"Résidence ""Les Tilleuls""; bloc B";42;"[""SC"",""GUT""]";;;');
});

test('csvColumns unions keys across rows', () => {
  assert.deepEqual(csvColumns([{ a: 1 }, { b: 2 }]).slice(0, 2), ['a', 'b']);
});
