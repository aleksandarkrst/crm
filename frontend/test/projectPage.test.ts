// The Project page (CD-565, boards PR-*): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApiTask } from '../src/lib/tasksApi.ts';
import { cancelReasonOf, comingUp, comingUpSub, dueLabel, loadOf, longDay, opportunityLine, planBands, tabOf, titleToSave } from '../src/store/projectPage.ts';

const task = (number: number, over: Partial<ApiTask> = {}): ApiTask => ({ id: 't' + number, number, name: 'T' + number, status: 'todo', dueDate: null, stageId: null, stageName: null, estimateHours: null, ...over }) as ApiTask;
const words = { task: 'task', tasks: 'tasks' };

describe('due labels', () => {
  const today = '2026-12-06';
  it('reads Due, Late in red once past, No due date without one', () => {
    assert.deepEqual(dueLabel({ dueDate: '2026-12-10', status: 'todo' }, today), { text: 'Due 10 Dec', tone: '' });
    assert.deepEqual(dueLabel({ dueDate: '2026-11-25', status: 'in_progress' }, today), { text: 'Late, 25 Nov', tone: 'late' });
    assert.deepEqual(dueLabel({ dueDate: null, status: 'todo' }, today), { text: 'No due date', tone: 'muted' });
  });
  it('is never late for a done task, which shows its due date (the Plan, CD-565 approval)', () => {
    assert.deepEqual(dueLabel({ dueDate: '2026-11-25', status: 'done' }, today), { text: 'Due 25 Nov', tone: '' });
  });
});

describe('Coming up', () => {
  it('lists up to five open tasks by due date, undated last, then by number', () => {
    const tasks = [task(1, { status: 'done', dueDate: '2026-01-01' }), task(2), task(3, { dueDate: '2026-12-20' }), task(4, { dueDate: '2026-12-08' }), task(5), task(6, { dueDate: '2026-12-09' }), task(7, { dueDate: '2026-12-30' })];
    assert.deepEqual(
      comingUp(tasks).map((t) => t.number),
      [4, 6, 3, 7, 2],
    );
  });
  it('says the stage and estimate, or No stage', () => {
    assert.equal(comingUpSub({ stageName: 'In progress', estimateHours: 24 }), 'In progress, 24 h');
    assert.equal(comingUpSub({ stageName: 'Review', estimateHours: null }), 'Review');
    assert.equal(comingUpSub({ stageName: null, estimateHours: null }), 'No stage');
  });
});

describe('the Plan', () => {
  const stages = [
    { id: 's1', name: 'Planning' },
    { id: 's2', name: 'Delivery' },
    { id: 's3', name: 'Review' },
  ];
  it('bands the tasks by stage in the type order, No stage last, empty stages left out', () => {
    const tasks = [task(3, { stageId: 's3', estimateHours: 4 }), task(1, { stageId: 's1', estimateHours: 8 }), task(2), task(4, { stageId: 's3', estimateHours: 2.5 }), task(5, { stageId: 'gone' })];
    const bands = planBands(tasks, stages);
    assert.deepEqual(
      bands.map((b) => [b.label, b.tasks.map((t) => t.number), b.estimate]),
      [
        ['Planning', [1], 8],
        ['Review', [3, 4], 6.5],
        ['No stage', [2, 5], 0],
      ],
    );
  });
});

describe('the status card, Team and cancel', () => {
  it('writes the finish date in full', () => {
    // The hours are the Overview's Hours used tile now (projectKpis, below).
    assert.equal(longDay('2027-03-15'), '15 Mar 2027');
  });
  it('writes the load with a comma and flags over 100 %', () => {
    assert.deepEqual(loadOf({ loadHours: 36, weeklyHours: 40 }), { text: '36 h of 40 h, 90%', pct: 90, over: false });
    assert.equal(loadOf({ loadHours: 44, weeklyHours: 40 }).over, true);
    assert.equal(loadOf({ loadHours: 4, weeklyHours: 0 }).pct, 0);
  });
  it('saves a preset reason, or the text typed for Other (required, 200 at most)', () => {
    assert.equal(cancelReasonOf(null, ''), null);
    assert.equal(cancelReasonOf('Budget cut', 'ignored'), 'Budget cut');
    assert.equal(cancelReasonOf('Other', '  '), null);
    assert.equal(cancelReasonOf('Other', ' Merged with another firm '), 'Merged with another firm');
    assert.equal(cancelReasonOf('Other', 'x'.repeat(201)), null);
  });
  it('words the opportunity line and keeps the tab in the URL', () => {
    assert.equal(opportunityLine({ value: '€14,000', outcome: 'won', stage: 'Won', wonOn: '2026-11-03T10:00:00Z'.slice(0, 10), owner: 'Ana Petrović' }), '€14,000, won 3 Nov, Ana Petrović');
    assert.equal(opportunityLine({ value: '€9,000', outcome: 'open', stage: 'Proposal', wonOn: null, owner: 'Vuk' }), '€9,000, Proposal, Vuk');
    assert.equal(tabOf('plan'), 'plan');
    assert.equal(tabOf('documents'), 'overview');
    assert.equal(tabOf(null), 'overview');
    // The old History tab's links open Activity (Bugbot on #271).
    assert.equal(tabOf('history'), 'activity');
  });
});

describe('the Overview KPIs (CD-565, local check)', () => {
  const fmt = (m: number) => String(Number((m / 60).toFixed(2)));
  const base = { health: 'on_track' as const, loggedMinutes: 96 * 60, budgetHours: '120', workOrders: [], endDate: '2026-12-20', open: true, today: '2026-12-06', fmt, words };
  const t = (status: ApiTask['status'], dueDate: string | null = null) => ({ status, dueDate });
  const tile = (k: { testId: string }[], id: string) => k.find((x) => x.testId === 'kpi-' + id)! as { value: string; sub: string; red?: boolean; valueTone?: string };
  it('reads health, progress, hours, open and overdue tasks, work orders and days left, in that order', async () => {
    const { projectKpis } = await import('../src/store/projectPage.ts');
    const k = projectKpis({ ...base, tasks: [t('done'), t('todo', '2026-12-01'), t('in_progress', '2026-12-10')] });
    assert.deepEqual(k.map((x) => [x.label, x.value, x.sub]), [
      ['Health', 'On track', 'Set in Details'],
      // Done of all tasks, as the Kanban card (round 3), not by estimate.
      ['Progress', '33%', '1 of 3 tasks done'],
      ['Hours used', '96 of 120 h', '24 h left'],
      ['Open tasks', '2', '1 overdue'],
      ['Work orders', '0', '0 scheduled this week'],
      ['Days left', '14', 'Finish 20 Dec 2026'],
    ]);
    assert.equal(tile(k, 'open-tasks').red, true);
    assert.equal(tile(k, 'hours').valueTone, undefined);
  });
  it('colours the health as its tag', async () => {
    const { projectKpis } = await import('../src/store/projectPage.ts');
    const tones = (['on_track', 'at_risk', 'off_track'] as const).map((health) => tile(projectKpis({ ...base, health, tasks: [] }), 'health'));
    assert.deepEqual(tones.map((x) => [x.value, x.valueTone]), [['On track', 'ok'], ['At risk', 'amber'], ['Off track', 'red']]);
  });
  it('says over budget, late and no end date in its own words', async () => {
    const { projectKpis } = await import('../src/store/projectPage.ts');
    const over = projectKpis({ ...base, tasks: [], loggedMinutes: 130 * 60, endDate: '2026-12-01' });
    const h = tile(over, 'hours');
    assert.deepEqual([h.value, h.sub, h.valueTone], ['130 of 120 h', '10 h over', 'red']);
    const d = tile(over, 'days-left');
    assert.deepEqual([d.value, d.sub, d.red], ['0', 'Late by 5 days', true]);
    const closed = tile(projectKpis({ ...base, tasks: [], endDate: '2026-12-05', open: false }), 'days-left');
    assert.deepEqual([closed.value, closed.sub, closed.red], ['0', 'Finish 5 Dec 2026', false]);
    assert.equal(tile(projectKpis({ ...base, tasks: [], endDate: '2026-12-05' }), 'days-left').sub, 'Late by 1 day');
    assert.deepEqual([tile(over, 'progress').value, tile(over, 'progress').sub], ['-', 'No tasks yet']);
    assert.equal(tile(over, 'open-tasks').sub, 'None overdue');
    const none = projectKpis({ ...base, tasks: [], budgetHours: null, endDate: null });
    assert.deepEqual([tile(none, 'hours').value, tile(none, 'hours').sub, tile(none, 'days-left').value, tile(none, 'days-left').sub], ['96 h', 'No budget', '-', 'No end date']);
  });
  it('counts open work orders and those scheduled this week (Monday to Sunday)', async () => {
    const { projectKpis, weekOf } = await import('../src/store/projectPage.ts');
    assert.deepEqual(weekOf('2026-12-06'), { start: '2026-11-30', end: '2026-12-06' });
    const k = projectKpis({ ...base, tasks: [], workOrders: [{ status: 'scheduled', scheduledDate: '2026-12-02' }, { status: 'unscheduled', scheduledDate: null }, { status: 'completed', scheduledDate: '2026-12-03' }] });
    assert.deepEqual([tile(k, 'work-orders').value, tile(k, 'work-orders').sub], ['2', '1 scheduled this week']);
  });
});

describe('titleToSave (the record title field)', () => {
  it('saves a real change, squeezed and trimmed', () => {
    assert.equal(titleToSave('  Klima   Novi Sad ', 'Klima Beograd'), 'Klima Novi Sad');
    assert.equal(titleToSave('Klima\nBeograd 2', 'Klima Beograd'), 'Klima Beograd 2');
  });
  it('saves nothing when only the spacing differs from the saved name (review of #277)', () => {
    assert.equal(titleToSave('Klima  Beograd', 'Klima  Beograd'), null);
    assert.equal(titleToSave('Klima Beograd', 'Klima  Beograd'), null);
    assert.equal(titleToSave(' Klima Beograd ', 'Klima Beograd'), null);
  });
  it('saves nothing when emptied: the name is required', () => {
    assert.equal(titleToSave('', 'Klima Beograd'), null);
    assert.equal(titleToSave('   ', 'Klima Beograd'), null);
  });
});
