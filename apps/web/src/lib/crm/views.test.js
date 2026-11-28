import test from 'node:test';
import assert from 'node:assert/strict';
import { exportRows, nextSort, sortRows, viewConfig } from './views.js';

test('sortRows sorts with French collation, empties last', () => {
  const rows = [{ n: 'émile' }, { n: '' }, { n: 'Zoé' }, { n: 'adam' }];
  assert.deepEqual(sortRows(rows, { key: 'n', dir: 'asc' }).map((r) => r.n), ['adam', 'émile', 'Zoé', '']);
  assert.deepEqual(sortRows(rows, { key: 'n', dir: 'desc' }).map((r) => r.n), ['Zoé', 'émile', 'adam', '']);
  assert.deepEqual(nextSort({ key: 'n', dir: 'asc' }, 'n'), { key: 'n', dir: 'desc' });
  assert.deepEqual(nextSort({ key: 'n', dir: 'asc' }, 'x'), { key: 'x', dir: 'asc' });
});

test('CA-REC-3: a saved view keeps filters, known columns and sort', () => {
  const cfg = viewConfig({ filters: { q: 'jan', status: '', owner_id: 'u' }, columns: ['name', 'ghost'], sort: { key: 'name', dir: 'desc' } }, ['name', 'email']);
  assert.deepEqual(cfg, { filters: { q: 'jan', owner_id: 'u' }, columns: ['name'], sort: { key: 'name', dir: 'desc' } });
});

test('CA-REC-4: export holds exactly the displayed columns plus import columns', () => {
  const rows = [{ id: 1, first_name: 'Jan', email: 'j@x.be', hubspot_id: '42' }];
  const out = exportRows(rows, [{ key: 'first_name', label: 'Prénom' }], (r, k) => r[k], ['hubspot_id', 'import_batch_id']);
  assert.deepEqual(out, [{ Prénom: 'Jan', hubspot_id: '42', import_batch_id: '' }]);
});

test('CA-REC-5: linked lists search stays local, every word must match', async () => {
  const { matchesText } = await import('./views.js');
  assert.ok(matchesText('', ['x']));
  assert.ok(matchesText('rue ixelles', ['Rue Test 8', 'Ixelles']));
  assert.ok(!matchesText('rue namur', ['Rue Test 8', 'Ixelles']));
});
