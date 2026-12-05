// The Pipeline's moves, pills and labels (CD-535): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GROUP } from '../src/store/filters.ts';
import { blockedText, compareRows, DEFAULT_STATUS, dueLabel, lateLabel, movedText, nextTodo, ownerLine, pillsOf, planMove, statusOfPills, type TableRow, zeroWonText } from '../src/store/pipeline.ts';

const stages = [
  { id: 'new', name: 'New opportunity' },
  { id: 'call', name: 'Discovery call' },
  { id: 'prop', name: 'Proposal' },
  { id: 'won', name: 'Won', won: true },
];
const plan = (from: string, to: string, over: { lost?: boolean; value?: number; blockers?: string[] } = {}) =>
  planMove({ name: 'Store pilot', from, to: stages.find((s) => s.id === to)!, stages, lost: !!over.lost, value: over.value ?? 1000, zero: '€0', blockers: () => over.blockers ?? [] });

describe('a drag on the Pipeline (CD-535)', () => {
  it('stays when dropped on its own stage', () => {
    assert.deepEqual(plan('call', 'call'), { kind: 'stay' });
  });

  it('refuses a forward move with what blocks, in the spec\'s words', () => {
    const got = plan('call', 'prop', { blockers: ['2 to-dos open in Discovery call', 'Proposal approval is pending'] });
    assert.deepEqual(got, { kind: 'refused', message: "Can't move Store pilot to Proposal: 2 to-dos open in Discovery call; Proposal approval is pending." });
  });

  it('always lets it move back, whatever blocks forward', () => {
    let asked = false;
    const back = planMove({ name: 'x', from: 'prop', to: stages[0]!, stages, lost: false, value: 5, zero: '€0', blockers: () => ((asked = true), ['blocked']) });
    assert.deepEqual(back, { kind: 'move', forward: false, confirm: null });
    assert.equal(asked, false, 'the gate is not even asked going back');
  });

  it('moves forward when nothing blocks', () => {
    assert.deepEqual(plan('new', 'call'), { kind: 'move', forward: true, confirm: null });
  });

  it('asks first before Won with no value, not with a value', () => {
    assert.deepEqual(plan('prop', 'won', { value: 0 }), { kind: 'move', forward: true, confirm: 'The value is €0. Add products or a value first, or mark it won anyway.' });
    assert.deepEqual(plan('prop', 'won', { value: 10 }), { kind: 'move', forward: true, confirm: null });
  });

  it('refuses any move of a lost opportunity', () => {
    assert.equal(plan('call', 'new', { lost: true }).kind, 'refused');
  });

  it('says the toasts as written', () => {
    assert.equal(movedText('Proposal'), 'Moved to Proposal.');
    assert.equal(blockedText('A', 'B', ['c']), "Can't move A to B: c.");
    assert.equal(zeroWonText('$0'), 'The value is $0. Add products or a value first, or mark it won anyway.');
  });
});

describe('the Open, Won and Lost pills (CD-535)', () => {
  it('Open and Won are on by default', () => {
    assert.deepEqual(pillsOf(DEFAULT_STATUS), { open: true, won: true, lost: false });
  });

  it('read what Overview hands over: Open only, or Won only', () => {
    assert.deepEqual(pillsOf({ op: 'is', vals: [GROUP] }), { open: true, won: false, lost: false });
    assert.deepEqual(pillsOf({ op: 'is', vals: ['__won'] }), { open: false, won: true, lost: false });
  });

  it('read older values: single stages turn Open on, "is not" turns them round, nothing is everything', () => {
    assert.deepEqual(pillsOf({ op: 'is', vals: ['stage-1', '__lost'] }), { open: true, won: false, lost: true });
    assert.deepEqual(pillsOf({ op: 'isnot', vals: ['__lost'] }), { open: true, won: true, lost: false });
    assert.deepEqual(pillsOf(undefined), { open: true, won: true, lost: true });
    assert.deepEqual(pillsOf({ op: 'is', vals: [] }), { open: true, won: true, lost: true });
  });

  it('every pill off stays off after saving (not read back as "any")', () => {
    const none = statusOfPills({ open: false, won: false, lost: false });
    assert.deepEqual(pillsOf(none), { open: false, won: false, lost: false });
  });

  it('round-trips each combination', () => {
    for (const open of [true, false]) for (const won of [true, false]) for (const lost of [true, false]) assert.deepEqual(pillsOf(statusOfPills({ open, won, lost })), { open, won, lost });
  });
});

describe('card and column labels (CD-535)', () => {
  it('late tags', () => {
    assert.equal(lateLabel(1), '1 day late');
    assert.equal(lateLabel(3), '3 days late');
    assert.equal(lateLabel(2, true), '2d late');
  });

  it('due dates', () => {
    const today = '2026-11-30';
    assert.deepEqual(dueLabel('2026-11-27', today), { text: '3 days late', late: true });
    assert.deepEqual(dueLabel(today, today), { text: 'Today', late: false });
    assert.deepEqual(dueLabel('2026-12-01', today), { text: 'Tomorrow', late: false });
    assert.deepEqual(dueLabel('2026-12-04', today), { text: '4 Dec', late: false });
  });

  it('the next to-do is the open task due first, else the first open playbook to-do', () => {
    const today = '2026-11-30';
    const tasks = [
      { title: 'No date', due: '', done: false },
      { title: 'Later', due: '2026-12-04', done: false },
      { title: 'Done', due: '2026-11-01', done: true },
      { title: 'Overdue', due: '2026-11-29', done: false },
    ];
    assert.deepEqual(nextTodo(tasks, ['Research'], today), { text: 'Overdue', due: '1 day late', late: true });
    assert.deepEqual(nextTodo([{ title: 'No date', due: '', done: false }], [], today), { text: 'No date', due: '', late: false });
    assert.deepEqual(nextTodo([], ['Research', 'Call'], today), { text: 'Research', due: '', late: false });
    assert.equal(nextTodo([], [], today), null);
  });

  it('the stage owner line', () => {
    assert.equal(ownerLine('Ana Petrović', 6.6), 'Ana, 7d');
    assert.equal(ownerLine('Ana Petrović', null), 'Ana');
    assert.equal(ownerLine(null, 3), '3d');
    assert.equal(ownerLine(null, null), '');
  });
});

describe('the table sort (CD-535)', () => {
  const row = (over: Partial<TableRow>): TableRow => ({ name: 'A', company: 'C', stage: 0, owner: 'O', value: 0, close: '', approval: 0, qualified: false, ...over });

  it('sorts by every column both ways', () => {
    const a = row({ name: 'Alpha', stage: 1, owner: 'Ana', value: 10, close: '2026-12-01', approval: 1, qualified: true });
    const b = row({ name: 'Beta', stage: 2, owner: 'Bojan', value: 20, close: '2026-12-02', approval: 3, qualified: false });
    for (const key of ['name', 'stage', 'owner', 'value', 'close', 'approval'] as const) {
      assert.ok(compareRows(a, b, key, 1) < 0, key + ' ascending');
      assert.ok(compareRows(a, b, key, -1) > 0, key + ' descending');
    }
    assert.ok(compareRows(a, b, 'qualified', -1) < 0, 'qualified first when descending');
  });

  it('puts an empty closing date last both ways', () => {
    const dated = row({ close: '2026-12-01' });
    const none = row({ close: '' });
    assert.ok(compareRows(none, dated, 'close', 1) > 0);
    assert.ok(compareRows(none, dated, 'close', -1) > 0);
  });
});
