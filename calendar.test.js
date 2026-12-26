// Run: node tests/calendar.test.js
'use strict';
const assert = require('assert');
const C = require('../scripts/calendar-model.js');
let passed = 0;
function test(name, fn) { try { fn(); passed++; } catch (e) { console.error('FAIL', name, '\n ', e.message); process.exitCode = 1; } }

test('date helpers', () => {
  assert.strictEqual(C.addDays('2026-12-31', 1), '2027-01-01');
  assert.strictEqual(C.addDays('2026-03-01', -1), '2026-02-28');
  assert.strictEqual(C.diffDays('2026-12-20', '2026-12-27'), 7);
  assert.strictEqual(C.weekStart('2026-12-23'), '2026-12-20'); // Wed -> Sun
});

test('month weeks cover the whole month', () => {
  const w = C.monthWeeks(2026, 11); // December 2026
  assert.strictEqual(w[0], '2026-11-29');
  assert.strictEqual(w[w.length - 1], '2026-12-27');
  assert.strictEqual(w.length, 5);
  assert.strictEqual(C.monthWeeks(2027, 1).length, 4 + (C.weekStart('2027-02-01') !== '2027-02-01' ? 1 : 0));
});

test('span: no finish = one day; no start = unscheduled', () => {
  assert.deepStrictEqual(C.span({ startDate: '2026-12-21' }), { start: '2026-12-21', end: '2026-12-21' });
  assert.strictEqual(C.span({}), null);
  assert.deepStrictEqual(C.span({ startDate: '2026-12-21', dueDate: '2026-12-19' }), { start: '2026-12-21', end: '2026-12-21' });
});

test('layoutWeek clips to the week and stacks overlapping jobs in lanes', () => {
  const jobs = [
    { id: 'a', startDate: '2026-12-18', dueDate: '2026-12-22' }, // starts last week
    { id: 'b', startDate: '2026-12-21', dueDate: '2026-12-21' }, // overlaps a on Mon
    { id: 'c', startDate: '2026-12-23', dueDate: '2027-01-02' }, // runs into next week
    { id: 'd', startDate: '2027-01-05' }                         // not this week
  ];
  const bars = C.layoutWeek(jobs, '2026-12-20');
  const by = Object.fromEntries(bars.map((b) => [b.job.id, b]));
  assert.ok(!by.d);
  assert.deepStrictEqual([by.a.startCol, by.a.endCol, by.a.continuesLeft], [0, 2, true]);
  assert.deepStrictEqual([by.c.startCol, by.c.endCol, by.c.continuesRight], [3, 6, true]);
  assert.notStrictEqual(by.a.lane, by.b.lane);
  assert.strictEqual(by.c.lane, 0); // free again after a ends
});

test('busyDays counts unfinished jobs over the limit', () => {
  const jobs = [
    { id: 'a', status: 'active', startDate: '2026-12-21', dueDate: '2026-12-23' },
    { id: 'b', status: 'active', startDate: '2026-12-22' },
    { id: 'c', status: 'active', startDate: '2026-12-22', dueDate: '2026-12-24' },
    { id: 'd', status: 'done', startDate: '2026-12-22' }
  ];
  const busy = C.busyDays(jobs, '2026-12-20', '2026-12-26', 2);
  assert.deepStrictEqual(busy.map((b) => b.day), ['2026-12-22']);
  assert.strictEqual(busy[0].jobs.length, 3);
});

test('shiftTo keeps the job length; barStatus', () => {
  assert.deepStrictEqual(C.shiftTo({ startDate: '2026-12-21', dueDate: '2026-12-23' }, '2026-12-28'), { startDate: '2026-12-28', dueDate: '2026-12-30' });
  assert.deepStrictEqual(C.shiftTo({}, '2026-12-28'), { startDate: '2026-12-28', dueDate: '2026-12-28' });
  assert.strictEqual(C.barStatus({ status: 'active', startDate: '2026-12-01', dueDate: '2026-12-10' }, '2026-12-20'), 'late');
  assert.strictEqual(C.barStatus({ status: 'done', startDate: '2026-12-01' }, '2026-12-20'), 'done');
  assert.strictEqual(C.barStatus({ status: 'paused', startDate: '2026-12-21' }, '2026-12-20'), 'paused');
});

console.log(passed + ' calendar tests passed.');
