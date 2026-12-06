// The Tasks Kanban (CD-567, board G-MyTasks): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApiTask } from '../src/lib/tasksApi.ts';
import { applyFilters, canClear, clearAll } from '../src/store/filters.ts';
import { assigneePeople, byDueThenNumber, cannotChangeText, cardDue, countText, datesProblem, dueKinds, holdDesc, TASK_FILTERS, taskFields, taskProjects } from '../src/store/taskBoard.ts';

const task = (number: number, over: Partial<ApiTask> = {}): ApiTask =>
  ({ id: 't' + number, number, name: 'T' + number, projectId: 'p1', projectName: 'Fit-out', status: 'todo', dueDate: null, estimateHours: null, assignees: [], ...over }) as ApiTask;
const person = (employeeId: string, name: string, active = true) => ({ employeeId, name, active }) as ApiTask['assignees'][number];
const words = { task: 'task', tasks: 'tasks' };
const today = '2026-12-06';

describe('cards', () => {
  it('order by due date, undated last, then by number', () => {
    const tasks = [task(3), task(1, { dueDate: '2026-12-10' }), task(2), task(4, { dueDate: '2026-12-08' }), task(5, { dueDate: '2026-12-08' })];
    assert.deepEqual(
      tasks.sort(byDueThenNumber).map((t) => t.number),
      [4, 5, 1, 2, 3],
    );
  });
  it('show Due or Late, and nothing when undated or done', () => {
    assert.deepEqual(cardDue({ dueDate: '2026-12-13', status: 'todo' }, today), { text: 'Due 13 Dec', late: false });
    assert.deepEqual(cardDue({ dueDate: '2026-12-01', status: 'in_progress' }, today), { text: 'Late, 1 Dec', late: true });
    assert.equal(cardDue({ dueDate: '2026-12-01', status: 'done' }, today), null);
    assert.equal(cardDue({ dueDate: null, status: 'todo' }, today), null);
  });
  it('count the tasks and the open ones\' estimates, with a comma', () => {
    assert.equal(countText([task(1, { estimateHours: 4 }), task(2, { estimateHours: 2.5, status: 'done' }), task(3, { estimateHours: 8 })], words), '3 tasks, 12 h estimated');
    assert.equal(countText([task(1)], words), '1 task');
    assert.equal(countText([], { task: 'job', tasks: 'jobs' }), '0 jobs');
  });
});

describe('the filter row', () => {
  const tasks = [
    task(1, { projectId: 'p1', assignees: [person('e1', 'Ana')], dueDate: '2026-12-01' }),
    task(2, { projectId: 'p2', projectName: 'Annual service', assignees: [person('e2', 'Marko'), person('e1', 'Ana', false)], dueDate: '2026-12-10' }),
    task(3, { projectId: 'p1', dueDate: null }),
    task(4, { projectId: 'p2', projectName: 'Annual service', dueDate: '2026-12-01', status: 'done' }),
  ];
  const fields = taskFields(taskProjects(tasks), today);
  const pick = (id: string, vals: string[]) => ({ order: [...TASK_FILTERS.order, ...(id === 'due' ? ['due'] : [])], f: { ...TASK_FILTERS.f, [id]: { op: 'is' as const, vals } } });
  const ids = (v: ReturnType<typeof pick>) => applyFilters(tasks, fields, v, { today }).map((t) => t.number);
  it('starts on every task, with nothing to clear', () => {
    assert.deepEqual(ids(TASK_FILTERS as ReturnType<typeof pick>), [1, 2, 3, 4]);
    assert.equal(canClear(fields, TASK_FILTERS), false);
  });
  it('narrows by project and by active assignee', () => {
    assert.deepEqual(ids(pick('project', ['p2'])), [2, 4]);
    assert.deepEqual(ids(pick('assignee', ['e1'])), [1]);
  });
  it('narrows by due: overdue and not done, due in 7 days, no due date', () => {
    assert.deepEqual(ids(pick('due', ['overdue'])), [1]);
    assert.deepEqual(ids(pick('due', ['week'])), [2]);
    assert.deepEqual(ids(pick('due', ['none'])), [3]);
    assert.deepEqual(dueKinds({ dueDate: '2026-12-20', status: 'todo' }, today), []);
  });
  it('Clear goes back to Any and drops Due', () => {
    assert.equal(canClear(fields, pick('due', ['none'])), true);
    assert.deepEqual(clearAll(fields), TASK_FILTERS);
  });
  it('offers the projects and the active people on the visible tasks, by name', () => {
    assert.deepEqual(
      taskProjects(tasks).map((p) => p.name),
      ['Annual service', 'Fit-out'],
    );
    assert.deepEqual(
      assigneePeople(tasks).map((p) => p.name),
      ['Ana', 'Marko'],
    );
  });
});

describe('New task', () => {
  it('refuses a due date before the start', () => {
    assert.equal(datesProblem('2026-12-10', '2026-12-09'), "The due date can't be before the start date.");
    assert.equal(datesProblem('2026-12-10', '2026-12-10'), null);
    assert.equal(datesProblem('', '2026-12-01'), null);
  });
});

describe('Put on hold in the workspace words (CD-567 QA: "The task stays…" with Task renamed)', () => {
  it('names the task by its workspace word, in the dialog and the read-only toast', () => {
    // The screens pass useTerms(): the word inside a sentence ("Job" → "job"); the wiring is in e2e workspace-terms.
    const job = { task: 'job' };
    assert.equal(holdDesc(job), 'The job stays with its assignee. Tell the team why the work is paused.');
    assert.equal(cannotChangeText(job), 'You can see this job but not change it');
    assert.equal(holdDesc({ task: 'task' }), 'The task stays with its assignee. Tell the team why the work is paused.');
    for (const text of [holdDesc(job), cannotChangeText(job)]) assert.doesNotMatch(text, /\btasks?\b/i);
  });
});
