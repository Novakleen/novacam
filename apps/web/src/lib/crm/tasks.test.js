import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, isOverdue, sortTasks, taskPayload, taskStatusPatch, todayIso } from './tasks.js';

test('CA-TAC-1: a task needs title, due date, owner, type and a link', () => {
  const { errors } = taskPayload({ type: 'call' });
  for (const k of ['title', 'due_date', 'owner_id', 'links']) assert.ok(errors[k], k);
  const ok = taskPayload({ title: ' Rappeler ', type: 'call', due_date: '2026-12-01', owner_id: 'u' }, { deal_id: 'd', contact_id: 'c' });
  assert.deepEqual(ok.errors, {});
  assert.equal(ok.payload.title, 'Rappeler');
  assert.equal(ok.payload.deal_id, 'd');
  assert.equal(ok.payload.contact_id, 'c');
});

test('CA-TAC-1: postpone, finish, cancel, reopen', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  const now = new Date('2026-11-28T10:00:00Z');
  assert.deepEqual(taskStatusPatch('done', 'joint', now), { status: 'done', done_at: now.toISOString(), result: 'joint' });
  assert.equal(taskStatusPatch('cancelled').status, 'cancelled');
  assert.deepEqual(taskStatusPatch('todo'), { status: 'todo', done_at: null, result: null });
});

test('open tasks first by due date; overdue detection in Brussels time', () => {
  const sorted = sortTasks([
    { id: 'a', status: 'done', done_at: '2026-11-01' },
    { id: 'b', status: 'todo', due_date: '2026-12-05' },
    { id: 'c', status: 'todo', due_date: '2026-11-30' },
  ]);
  assert.deepEqual(sorted.map((t) => t.id), ['c', 'b', 'a']);
  assert.equal(todayIso(new Date('2026-11-28T23:30:00Z')), '2026-11-29');
  assert.ok(isOverdue({ status: 'todo', due_date: '2026-11-27' }, '2026-11-28'));
  assert.ok(!isOverdue({ status: 'done', due_date: '2026-11-27' }, '2026-11-28'));
});
