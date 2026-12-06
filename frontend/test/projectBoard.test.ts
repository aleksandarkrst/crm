// The Projects Kanban (CD-564, board S-Projects): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApiProject } from '../src/lib/projectsApi.ts';
import type { ApiTask } from '../src/lib/tasksApi.ts';
import { applyFilters, canClear, clearAll } from '../src/store/filters.ts';
import { countOf, dayMonth, endLine, nextLine, PROJECT_FILTERS, projectFields, progressLine, progressPct, projectTag, wonHintText, workByProject } from '../src/store/projectBoard.ts';

const task = (projectId: string, number: number, over: Partial<ApiTask> = {}): ApiTask => ({ id: `${projectId}-${number}`, number, name: `Task ${number}`, projectId, status: 'todo', dueDate: null, ...over }) as ApiTask;
const project = (over: Partial<ApiProject> = {}): ApiProject => ({ id: 'p', name: 'P', status: 'open', health: 'on_track', endDate: null, leadUserId: 'u1', ...over }) as ApiProject;

describe('workByProject', () => {
  it('counts done of all and picks the open task due first, undated last, then by number', () => {
    const w = workByProject([task('a', 1, { status: 'done' }), task('a', 2), task('a', 3, { dueDate: '2026-12-20' }), task('a', 4, { dueDate: '2026-12-10' }), task('a', 5, { dueDate: '2026-12-10' })]).get('a')!;
    assert.equal(w.total, 5);
    assert.equal(w.done, 1);
    assert.equal(w.next?.number, 4);
  });
  it('falls back to the lowest number when no open task has a date', () => {
    assert.equal(workByProject([task('b', 7), task('b', 3)]).get('b')!.next?.number, 3);
  });
  it('has no next task when every task is done', () => {
    assert.equal(workByProject([task('c', 1, { status: 'done' })]).get('c')!.next, null);
  });
});

describe('the card lines', () => {
  const today = '2026-12-06';
  it('names the next task with its date, red once the date has passed', () => {
    const work = workByProject([task('a', 1, { name: 'Migrate data', dueDate: '2026-12-10' })]).get('a');
    assert.deepEqual(nextLine(project(), work, today), { text: 'Next: Migrate data, 10 Dec', late: false });
    assert.deepEqual(nextLine(project(), work, '2026-12-11'), { text: 'Next: Migrate data, 10 Dec', late: true });
  });
  it('leaves the date out for an undated task, and says when nothing is open', () => {
    assert.equal(nextLine(project(), workByProject([task('a', 1, { name: 'Pick a vendor' })]).get('a'), today).text, 'Next: Pick a vendor');
    assert.equal(nextLine(project(), undefined, today).text, 'Next: no open tasks');
    assert.equal(nextLine(project({ status: 'completed' }), workByProject([task('a', 1)]).get('a'), today).text, 'Next: no open tasks');
    assert.equal(nextLine(project(), undefined, today, 'jobs').text, 'Next: no open jobs');
  });
  it('shows progress as done of all, or no tasks yet', () => {
    const work = workByProject([task('a', 1, { status: 'done' }), task('a', 2), task('a', 3)]).get('a');
    assert.equal(progressLine(work), '1 of 3 tasks done');
    assert.equal(progressPct(work), 33);
    assert.equal(progressLine(undefined), 'No tasks yet');
    assert.equal(progressPct(undefined), 0);
  });
  it('words the end date by status', () => {
    assert.equal(endLine(project({ endDate: '2027-03-15' })), 'Finish 15 Mar');
    assert.equal(endLine(project({ status: 'completed', endDate: '2026-08-18' })), 'Finished 18 Aug');
    assert.equal(endLine(project({ status: 'cancelled', endDate: '2026-11-30' })), 'Was due 30 Nov');
    assert.equal(endLine(project()), null);
  });
  it('tags an open project with its health and a closed one with its status, grey', () => {
    assert.deepEqual(projectTag(project({ health: 'at_risk' })), { label: 'At risk', tone: 'amber' });
    assert.deepEqual(projectTag(project({ health: 'off_track' })), { label: 'Off track', tone: 'red' });
    assert.deepEqual(projectTag(project({ status: 'cancelled', health: 'off_track' })), { label: 'Cancelled', tone: 'grey' });
  });
  it('writes dates and counts without a leading zero or a middle dot', () => {
    assert.equal(dayMonth('2026-12-06'), '6 Dec');
    assert.equal(countOf(1, 'project', 'projects'), '1 project');
    assert.equal(countOf(4, 'job', 'jobs'), '4 jobs');
    assert.equal(wonHintText(1), '1 won opportunity has no project yet: ');
    assert.equal(wonHintText(3, 'job'), '3 won opportunities have no job yet, for example ');
  });
});

describe('the filter row', () => {
  const fields = projectFields();
  const ctx = { today: '2026-12-06' };
  const all = [project({ id: 'a' }), project({ id: 'b', status: 'completed' }), project({ id: 'c', leadUserId: 'u2', health: 'at_risk' })];
  it('starts on open projects of any lead', () => {
    assert.deepEqual(
      applyFilters(all, fields, PROJECT_FILTERS, ctx).map((p) => p.id),
      ['a', 'c'],
    );
    assert.equal(canClear(fields, PROJECT_FILTERS), false);
  });
  it('filters by lead and health, and Clear goes back to Open and Any', () => {
    const v = { order: ['lead', 'status', 'health'], f: { ...PROJECT_FILTERS.f, lead: { op: 'is' as const, vals: ['u2'] }, health: { op: 'is' as const, vals: ['at_risk'] } } };
    assert.deepEqual(
      applyFilters(all, fields, v, ctx).map((p) => p.id),
      ['c'],
    );
    assert.equal(canClear(fields, v), true);
    assert.deepEqual(clearAll(fields), PROJECT_FILTERS);
  });
  it('shows completed projects when Status is Completed', () => {
    const v = { ...PROJECT_FILTERS, f: { ...PROJECT_FILTERS.f, status: { op: 'is' as const, vals: ['completed'] } } };
    assert.deepEqual(
      applyFilters(all, fields, v, ctx).map((p) => p.id),
      ['b'],
    );
    assert.equal(canClear(fields, v), true);
  });
});
