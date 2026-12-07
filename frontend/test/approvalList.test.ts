// Approvals list (CD-572): the Status chip, the row button and the texts of the confirm and the squares.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { approvalFields, approvalFilterSet, approvalStatusKeys, approveLabel, approveState, approveTexts, daySquareTitle, normalizeApprovalFilter, phoneWeekLabel, weekTagLabel } from '../src/store/approvalList.ts';
import { applyFilters, canClear, clearAll, setField, valueText } from '../src/store/filters.ts';

type Row = Parameters<typeof approvalStatusKeys>[0] & { id: string };
const row = (id: string, p: Partial<Row> = {}): Row => ({ id, missing: [], late: false, returned: 0, right: 'approver', waiting: 0, ...p });
const rows: Row[] = [
  row('submitted', { waiting: 5 }),
  row('draft', { missing: ['2026-10-05'] }),
  row('late', { late: true, waiting: 5 }),
  row('rejected', { returned: 2 }),
  row('override', { right: 'override', waiting: 5 }),
  row('readonly', { right: null, waiting: 5 }),
];
const fields = approvalFields() as never as Parameters<typeof applyFilters<Row>>[1];
const pick = (val: string) => setField(clearAll(fields), 'status', { op: 'is', vals: [val] });
const shown = (val: string) => applyFilters(rows, fields, pick(val), { today: '2026-10-12' }).map((r) => r.id);

describe('the Approvals Status chip (CD-572)', () => {
  it('starts at Any, which shows everyone and is not "set"', () => {
    const start = clearAll(fields);
    assert.deepEqual(start.f.status?.vals, ['any']);
    assert.equal(valueText(fields[0] as never, start.f.status), 'Any');
    assert.equal(approvalFilterSet(start), false);
    assert.equal(canClear(fields, start), false);
    assert.deepEqual(applyFilters(rows, fields, start, { today: '2026-10-12' }).length, rows.length);
  });

  it('offers Any, Not submitted, Late, Rejected and Waiting for me, one at a time, and no Partly submitted', () => {
    const fd = fields[0]!;
    assert.deepEqual(
      fd.options?.map((o) => o.name),
      ['Any', 'Not submitted', 'Late', 'Rejected', 'Waiting for me'],
    );
    assert.equal(fd.single, true);
  });

  it('shows only the matching people for each value', () => {
    assert.deepEqual(shown('not_submitted'), ['draft']);
    assert.deepEqual(shown('late'), ['late']);
    assert.deepEqual(shown('rejected'), ['rejected']);
    // Only where the caller is the approver: an Admin's override and read-only rows don't count.
    assert.deepEqual(shown('waiting'), ['submitted', 'late']);
    assert.equal(approvalFilterSet(pick('late')), true);
    assert.equal(valueText(fields[0] as never, pick('waiting').f.status), 'Waiting for me');
  });

  it('turns "Clear selection" (no value) back into Any', () => {
    const cleared = setField(clearAll(fields), 'status', { vals: [] });
    assert.deepEqual(normalizeApprovalFilter(cleared).f.status?.vals, ['any']);
    assert.deepEqual(normalizeApprovalFilter(pick('late')).f.status?.vals, ['late']);
  });
});

describe('the Approvals row and confirm texts (CD-572)', () => {
  it('turns Approve on, off until the week can be approved, or leaves it out', () => {
    const r = { right: 'approver' as const, status: 'submitted' as const, approvable: true, waiting: 5, missing: [] as string[], returned: 0 };
    assert.equal(approveState(r, 'week'), 'on');
    assert.equal(approveState({ ...r, status: 'draft', approvable: false, waiting: 0, missing: ['2026-10-05'] }, 'week'), 'off');
    // Days back with the employee: no button at all (board AP-List).
    assert.equal(approveState({ ...r, status: 'rejected', approvable: false, waiting: 4, returned: 1 }, 'week'), null);
    assert.equal(approveState({ ...r, status: 'rejected', approvable: false, waiting: 0, returned: 5 }, 'week'), null);
    assert.equal(approveState({ ...r, status: 'rejected', approvable: true, waiting: 4, returned: 1 }, 'day'), 'on');
    // Day by day: nothing waiting is nothing to approve, not a disabled "Approve all (0)".
    assert.equal(approveState({ ...r, status: 'draft', approvable: false, waiting: 0, missing: ['2026-10-05'] }, 'day'), null);
    assert.equal(approveState({ ...r, status: 'approved', approvable: false, waiting: 0 }, 'week'), null);
    assert.equal(approveState({ ...r, right: null }, 'week'), null);
    assert.equal(approveState({ ...r, right: 'override' }, 'week'), 'on');
  });

  it('tags an open week with hours "Not submitted", not "Draft"', () => {
    assert.equal(weekTagLabel('draft', 'Draft'), 'Not submitted');
    assert.equal(weekTagLabel('not_submitted', 'Not submitted'), 'Not submitted');
    assert.equal(weekTagLabel('rejected', 'Rejected (1 day)'), 'Rejected (1 day)');
  });

  it('names the row button by the approval mode', () => {
    assert.equal(approveLabel('week', 5), 'Approve week');
    assert.equal(approveLabel('day', 3), 'Approve all (3)');
  });

  it('asks and confirms without a middle dot', () => {
    assert.deepEqual(approveTexts('week', 41, 'Luka Đurić', 5, '40'), { title: 'Approve week 41 for Luka Đurić?', text: '5 days, 40 h entered', done: 'Week 41 approved for Luka Đurić' });
    assert.deepEqual(approveTexts('day', 41, 'Luka Đurić', 1, '8'), { title: 'Approve 1 waiting day of Luka Đurić?', text: '1 day, 8 h entered', done: '1 day approved for Luka Đurić' });
    for (const t of Object.values(approveTexts('day', 41, 'Luka', 3, '24'))) assert.ok(!t.includes('·'), t);
  });

  it('titles a day square with its day and status', () => {
    const label = (d: string) => (d === '2026-10-05' ? 'Mon 5 Oct' : 'Sat 10 Oct');
    assert.equal(daySquareTitle({ date: '2026-10-05', status: 'submitted', required: true, minutes: 480 }, label), 'Mon 5 Oct: Submitted');
    assert.equal(daySquareTitle({ date: '2026-10-10', status: 'draft', required: false, minutes: 0 }, label), 'Sat 10 Oct: No entry needed');
    assert.equal(daySquareTitle({ date: '2026-10-10', status: 'approved', required: false, minutes: 60 }, label), 'Sat 10 Oct: Approved');
  });

  it('drops the year from the week label at phone width', () => {
    assert.equal(phoneWeekLabel('Week 41, 5 to 11 Oct 2026'), 'Week 41, 5 to 11 Oct');
    assert.equal(phoneWeekLabel('Week 1, 29 Dec to 4 Jan 2027'), 'Week 1, 29 Dec to 4 Jan');
  });
});
