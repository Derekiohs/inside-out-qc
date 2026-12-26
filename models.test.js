// Run: node tests/models.test.js   (no installs needed)
'use strict';
const assert = require('assert');
const DATA = require('../scripts/templates-data.js');
const T = require('../scripts/templates-model.js');
const J = require('../scripts/jobs-model.js');

let passed = 0;
function test(name, fn) { try { fn(); passed++; } catch (e) { console.error('FAIL', name, '\n ', e.message); process.exitCode = 1; } }
let n = 0; const idFn = () => 's' + (++n);
const H = 3600 * 1000;

test('parseStep reads every proof code', () => {
  assert.deepStrictEqual(T.parseStep('C | Load tools'), { proof: 'check', text: 'Load tools', tip: '', minHours: 0 });
  assert.strictEqual(T.parseStep('P | Photo | a tip').tip, 'a tip');
  assert.strictEqual(T.parseStep('V | Video').proof, 'video');
  const vv = T.parseStep('VV24 | Flood test | wait');
  assert.strictEqual(vv.proof, 'videoPair'); assert.strictEqual(vv.minHours, 24);
  assert.strictEqual(T.parseStep('VV | x').minHours, 24);
  assert.strictEqual(T.parseStep('VV1.5 | x').minHours, 1.5);
});

test('stepToLine round-trips', () => {
  ['C | a', 'P | b | tip', 'V | c', 'VV12 | d | e'].forEach((line) => {
    assert.strictEqual(T.stepToLine(T.parseStep(line)), line);
  });
});

test('every default template parses with no empty steps and valid includes', () => {
  const ts = T.mergeTemplates(DATA, []);
  const ids = new Set(ts.map((t) => t.id));
  assert.strictEqual(ids.size, ts.length, 'duplicate template ids');
  ts.forEach((t) => {
    assert.ok(T.countSteps(t) > 5, t.id + ' has too few steps');
    t.phases.forEach((p) => p.steps.forEach((s) => assert.ok(s.text.length > 3, t.id + ' empty step')));
    t.includes.forEach((inc) => {
      assert.ok(ids.has(inc.id), t.id + ' includes missing ' + inc.id);
      const target = ts.find((x) => x.id === inc.id);
      inc.skip.forEach((name) => assert.ok(target.phases.some((p) => p.name === name), t.id + ' skips unknown phase ' + name));
    });
    const kinds = t.phases.map((p) => p.kind);
    assert.strictEqual(kinds[0], 'tools', t.id + ' should start with tools');
    assert.ok(kinds.includes('protect') && kinds.includes('cleanup') && kinds.includes('walkout'), t.id + ' missing shared phases');
  });
});

test('one template builds steps in order tools > protect > work > cleanup > walkout', () => {
  const ts = T.mergeTemplates(DATA, []);
  const steps = T.buildJobSteps(['drywall-patch'], ts, { newId: idFn });
  const order = { tools: 0, protect: 1, work: 2, cleanup: 3, walkout: 4 };
  for (let i = 1; i < steps.length; i++) assert.ok(order[steps[i - 1].kind] <= order[steps[i].kind]);
  assert.ok(steps.every((s) => s.id && s.text && s.proof));
  assert.strictEqual(steps[0].phase, 'Tools & materials');
  assert.ok(steps.some((s) => s.phase === 'Patch'));
});

test('two templates merge shared steps once and prefix work phases', () => {
  const ts = T.mergeTemplates(DATA, []);
  const a = T.buildJobSteps(['interior-paint'], ts, { newId: idFn });
  const both = T.buildJobSteps(['interior-paint', 'drywall-patch'], ts, { newId: idFn });
  const asFound = both.filter((s) => /^Room as found/.test(s.text));
  assert.strictEqual(asFound.length, 1, 'shared protect step should appear once');
  assert.ok(both.length > a.length);
  assert.ok(both.some((s) => s.phase === 'Drywall patch & paint: Patch'));
  assert.ok(both.some((s) => s.phase === 'Interior painting: Paint'));
});

test('includes pull in other templates and honor skip', () => {
  const ts = T.mergeTemplates(DATA, []);
  const steps = T.buildJobSteps(['new-construction'], ts, { newId: idFn });
  assert.ok(steps.some((s) => s.templateId === 'roof-replacement'));
  assert.ok(!steps.some((s) => /Tear-off & deck/.test(s.phase)), 'tear-off should be skipped');
  assert.ok(steps.some((s) => s.templateId === 'interior-paint'));
  // includes are not repeated when also picked directly
  const again = T.buildJobSteps(['new-construction', 'interior-paint'], ts, { newId: idFn });
  assert.strictEqual(again.length, steps.length);
});

test('app edits override defaults; deleted hides; custom added', () => {
  const edited = { id: 'drywall-patch', name: 'Patch (ours)', category: 'Small jobs', phases: [{ kind: 'work', name: 'W', steps: [{ proof: 'video', text: 'Do it', tip: '' }] }] };
  const custom = { id: 'custom-x', name: 'Fence', category: 'Outdoor', phases: [{ kind: 'work', name: 'Build', steps: ['P | Post holes'] }] };
  const ts = T.mergeTemplates(DATA, [edited, custom, { id: 'gutters', deleted: true }]);
  const p = ts.find((t) => t.id === 'drywall-patch');
  assert.strictEqual(p.name, 'Patch (ours)'); assert.ok(p.edited); assert.strictEqual(T.countSteps(p), 1);
  assert.ok(ts.find((t) => t.id === 'custom-x').custom);
  assert.ok(!ts.find((t) => t.id === 'gutters'));
});

// ── jobs-model ─────────────────────────────────────────────────────────────
function makeJob(ids) {
  const ts = T.mergeTemplates(DATA, []);
  return { id: 'j1', name: 'Test', status: 'active', state: {}, steps: T.buildJobSteps(ids, ts, { newId: idFn }) };
}

test('photo proof marks a step done; progress counts it', () => {
  const job = makeJob(['drywall-patch']);
  const step = job.steps.find((s) => s.proof === 'photo');
  const st = J.applyProof(step, {}, { type: 'photo', takenAt: 1000, at: 2000, by: 'Lead' }, 2000);
  assert.ok(st.done); assert.strictEqual(st.proofs.length, 1); assert.strictEqual(st.proofs[0].stale, false);
  job.state[step.id] = st;
  assert.strictEqual(J.progress(job).done, 1);
});

test('old file is flagged as maybe from the camera roll', () => {
  const step = { id: 'x', proof: 'photo' };
  const now = 10 * H;
  const st = J.applyProof(step, {}, { type: 'photo', takenAt: now - 2 * H, at: now }, now);
  assert.strictEqual(st.proofs[0].stale, true);
});

test('start + end video: end locked until the wait time passes', () => {
  const step = { id: 'f', proof: 'videoPair', minHours: 24, text: 'Flood test: x' };
  const t0 = 100 * H;
  let st = J.applyProof(step, {}, { type: 'video', at: t0, takenAt: t0 }, t0);
  assert.strictEqual(st.done, false); assert.strictEqual(st.proofs[0].role, 'start');
  assert.strictEqual(J.pairStage(step, st, t0 + H).stage, 'waiting');
  assert.throws(() => J.applyProof(step, st, { type: 'video', at: t0 + H }, t0 + H), /unlocks/);
  const t1 = t0 + 24 * H + 1;
  assert.strictEqual(J.pairStage(step, st, t1).stage, 'end');
  st = J.applyProof(step, st, { type: 'video', at: t1, takenAt: t1 }, t1);
  assert.ok(st.done); assert.strictEqual(st.proofs[1].role, 'end');
  assert.throws(() => J.applyProof(step, st, { type: 'video', at: t1 }, t1), /already/);
});

test('nextSteps skips steps waiting on a timer', () => {
  const job = { id: 'j', status: 'active', state: {}, steps: [
    { id: 'a', kind: 'work', proof: 'videoPair', minHours: 24, text: 'Flood' },
    { id: 'b', kind: 'work', proof: 'photo', text: 'Tile' }] };
  const t0 = 5 * H;
  job.state.a = J.applyProof(job.steps[0], {}, { type: 'video', at: t0 }, t0);
  const ns = J.nextSteps(job, t0 + H);
  assert.strictEqual(ns.next.id, 'b'); assert.strictEqual(ns.waiting.length, 1);
});

test('checkbox and undo', () => {
  let st = J.applyCheck({}, true, 50, 'Lead');
  assert.ok(st.done); assert.strictEqual(st.by, 'Lead');
  st = J.applyCheck(st, false, 60, 'Lead');
  assert.ok(!st.done); assert.strictEqual(st.doneAt, null);
});

test('red flags: quiet job, skipped steps, late, overdue end video', () => {
  const now = new Date(2026, 11, 21, 14, 0).getTime(); // 2 pm
  const job = { id: 'j', name: 'Smith bath', status: 'active', startDate: '2026-12-01', dueDate: '2026-12-20', state: {}, steps: [
    { id: 'a', kind: 'work', proof: 'photo', text: 'A' },
    { id: 'b', kind: 'work', proof: 'photo', text: 'B' },
    { id: 'c', kind: 'work', proof: 'videoPair', minHours: 24, text: 'Flood test: c' }] };
  job.state.b = { done: true, doneAt: now - 48 * H, proofs: [] };
  job.state.c = { done: false, proofs: [{ type: 'video', role: 'start', at: now - 40 * H }] };
  const types = J.flags([job], now).map((f) => f.type);
  assert.ok(types.includes('quiet'), 'quiet'); assert.ok(types.includes('skipped'), 'skipped');
  assert.ok(types.includes('late'), 'late'); assert.ok(types.includes('pair-overdue'), 'overdue');
  const sk = J.flags([job], now).find((f) => f.type === 'skipped');
  assert.deepStrictEqual(sk.steps.map((s) => s.id), ['a']);
  // finished jobs never flag
  assert.strictEqual(J.flags([Object.assign({}, job, { status: 'done' })], now).length, 0);
});

test('no quiet flag before 11 am or when there is activity today', () => {
  const morning = new Date(2026, 11, 21, 9, 0).getTime();
  const job = { id: 'j', name: 'x', status: 'active', state: {}, steps: [{ id: 'a', kind: 'work', proof: 'photo', text: 'A' }] };
  assert.ok(!J.flags([job], morning).some((f) => f.type === 'quiet'));
  const afternoon = new Date(2026, 11, 21, 15, 0).getTime();
  job.state.a = { done: true, doneAt: afternoon - H, proofs: [{ type: 'photo', at: afternoon - H }] };
  assert.ok(!J.flags([job], afternoon).some((f) => f.type === 'quiet'));
});

test('a brand-new job with nothing done has no skipped steps', () => {
  const job = makeJob(['drywall-patch']);
  assert.strictEqual(J.skippedSteps(job, Date.now()).length, 0);
});

test('a job created today is not flagged as quiet', () => {
  const now = new Date(2026, 11, 21, 15, 0).getTime();
  const job = { id: 'j', name: 'x', status: 'active', createdAt: now - 2 * H, state: {}, steps: [{ id: 'a', kind: 'work', proof: 'photo', text: 'A' }] };
  assert.ok(!J.flags([job], now).some((f) => f.type === 'quiet'));
  job.createdAt = now - 30 * H;
  assert.ok(J.flags([job], now).some((f) => f.type === 'quiet'));
});

test('behind-schedule flag', () => {
  const now = new Date(2026, 11, 15, 9, 0).getTime();
  const job = { id: 'j', name: 'x', status: 'active', startDate: '2026-12-01', dueDate: '2026-12-21', state: {},
    steps: [1, 2, 3, 4].map((i) => ({ id: 's' + i, kind: 'work', proof: 'photo', text: 'S' + i })) };
  assert.ok(J.flags([job], now).some((f) => f.type === 'behind'));
});

test('feed lists proofs and check-offs newest first; daySummary counts today', () => {
  const now = new Date(2026, 11, 21, 16, 0).getTime();
  const job = { id: 'j', name: 'x', status: 'active', state: {}, steps: [
    { id: 'a', kind: 'tools', proof: 'check', text: 'Tools', phase: 'Tools' },
    { id: 'b', kind: 'work', proof: 'photo', text: 'Patch', phase: 'Patch' },
    { id: 'c', kind: 'work', proof: 'video', text: 'Sand', phase: 'Patch' }] };
  job.state.a = { done: true, doneAt: now - 3 * H, proofs: [] };
  job.state.b = { done: true, doneAt: now - 2 * H, proofs: [{ type: 'photo', at: now - 2 * H }] };
  job.state.c = { done: true, doneAt: now - 1 * H, proofs: [{ type: 'video', at: now - 1 * H }] };
  const f = J.feed([job]);
  assert.deepStrictEqual(f.map((x) => x.kind), ['video', 'photo', 'check']);
  const sum = J.daySummary([job], now)[0];
  assert.strictEqual(sum.stepsDone, 3); assert.strictEqual(sum.photos, 1); assert.strictEqual(sum.videos, 1);
  assert.deepStrictEqual(sum.phases.sort(), ['Patch', 'Tools']);
});

const total = T.mergeTemplates(DATA, []);
console.log(passed + ' tests passed. ' + total.length + ' templates, ' + total.reduce((n, t) => n + T.countSteps(t), 0) + ' steps.');
