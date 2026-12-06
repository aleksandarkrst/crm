// The Project page (CD-565, boards PR-*): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApiTask } from '../src/lib/tasksApi.ts';
import { cancelReasonOf, comingUp, comingUpSub, countLine, dueLabel, hoursUsed, loadOf, longDay, opportunityLine, planBands, planHeadline, tabOf } from '../src/store/projectPage.ts';

const task = (number: number, over: Partial<ApiTask> = {}): ApiTask => ({ id: 't' + number, number, name: 'T' + number, status: 'todo', dueDate: null, stageId: null, stageName: null, estimateHours: null, ...over }) as ApiTask;
const words = { task: 'task', tasks: 'tasks' };

describe('due labels', () => {
  const today = '2026-12-06';
  it('reads Due, Late in red once past, No due date without one', () => {
    assert.deepEqual(dueLabel({ dueDate: '2026-12-10', status: 'todo' }, today), { text: 'Due 10 Dec', tone: '' });
    assert.deepEqual(dueLabel({ dueDate: '2026-11-25', status: 'in_progress' }, today), { text: 'Late, 25 Nov', tone: 'late' });
    assert.deepEqual(dueLabel({ dueDate: null, status: 'todo' }, today), { text: 'No due date', tone: 'muted' });
  });
  it('is never late for a done task, and reads Done on the Plan', () => {
    assert.equal(dueLabel({ dueDate: '2026-11-25', status: 'done' }, today).tone, '');
    assert.deepEqual(dueLabel({ dueDate: '2026-11-25', status: 'done' }, today, true), { text: 'Done', tone: 'muted' });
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
  it('counts tasks and estimated hours, without a middle dot', () => {
    assert.equal(countLine(1, 0, words), '1 task');
    assert.equal(countLine(3, 6.5, words), '3 tasks, 6.5 h');
    assert.equal(planHeadline([task(1, { estimateHours: 8 }), task(2, { estimateHours: 16 })], words), '2 tasks, 24 h estimated');
    assert.equal(planHeadline([task(1)], { task: 'activity', tasks: 'activities' }), '1 activity');
  });
});

describe('the status card, Team and cancel', () => {
  const fmt = (m: number) => String(m / 60);
  it('shows hours against the budget, red over it, or the hours alone', () => {
    assert.deepEqual(hoursUsed(96 * 60, '640', fmt), { text: '96 of 640', over: false });
    assert.deepEqual(hoursUsed(700 * 60, 640, fmt), { text: '700 of 640', over: true });
    assert.deepEqual(hoursUsed(96 * 60, null, fmt), { text: '96 h', over: false });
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
  });
});

describe('the Overview KPIs (CD-565, local check)', () => {
  const fmt = (m: number) => String(Number((m / 60).toFixed(2)));
  const base = { donePercent: 40, loggedMinutes: 96 * 60, budgetHours: '120', workOrders: [], endDate: '2026-12-20', open: true, today: '2026-12-06', fmt, words };
  const t = (status: ApiTask['status'], dueDate: string | null = null) => ({ status, dueDate });
  it('reads progress, hours, open and overdue tasks', async () => {
    const { projectKpis } = await import('../src/store/projectPage.ts');
    const k = projectKpis({ ...base, tasks: [t('done'), t('todo', '2026-12-01'), t('in_progress', '2026-12-10')] });
    assert.deepEqual(k.map((x) => [x.value, x.sub]), [
      ['40%', '1 of 3 tasks done'],
      ['96 of 120 h', '24 h left'],
      ['2', '1 overdue'],
      ['0', '0 scheduled this week'],
      ['14', 'Finish 20 Dec 2026'],
    ]);
    assert.equal(k[2]!.red, true);
  });
  it('says over budget, late and no end date in its own words', async () => {
    const { projectKpis } = await import('../src/store/projectPage.ts');
    const over = projectKpis({ ...base, tasks: [], loggedMinutes: 130 * 60, endDate: '2026-12-01' });
    assert.deepEqual([over[1]!.value, over[1]!.sub, over[1]!.valueRed], ['130 of 120 h', '10 h over', true]);
    assert.deepEqual([over[4]!.value, over[4]!.valueRed], ['Late by 5 days', true]);
    assert.deepEqual([over[0]!.value, over[0]!.sub], ['-', 'No tasks yet']);
    assert.equal(over[2]!.sub, 'None overdue');
    const none = projectKpis({ ...base, tasks: [], budgetHours: null, endDate: null });
    assert.deepEqual([none[1]!.value, none[1]!.sub, none[4]!.value, none[4]!.sub], ['96 h', 'No budget', '-', 'No end date']);
  });
  it('counts open work orders and those scheduled this week (Monday to Sunday)', async () => {
    const { projectKpis, weekOf } = await import('../src/store/projectPage.ts');
    assert.deepEqual(weekOf('2026-12-06'), { start: '2026-11-30', end: '2026-12-06' });
    const k = projectKpis({ ...base, tasks: [], workOrders: [{ status: 'scheduled', scheduledDate: '2026-12-02' }, { status: 'unscheduled', scheduledDate: null }, { status: 'completed', scheduledDate: '2026-12-03' }] });
    assert.deepEqual([k[3]!.value, k[3]!.sub], ['2', '1 scheduled this week']);
  });
});
