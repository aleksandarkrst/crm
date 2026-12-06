// The Work orders Kanban (CD-568, board W-Kanban): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApiWorkOrder } from '../src/lib/workOrdersApi.ts';
import { applyFilters, canClear, clearAll } from '../src/store/filters.ts';
import { countText, durationLabel, scheduleProblem, technicianPeople, totalDuration, WORK_ORDER_FILTERS, workOrderCompanies, workOrderFields } from '../src/store/workOrderBoard.ts';

const wo = (number: number, over: Partial<ApiWorkOrder> = {}): ApiWorkOrder =>
  ({ id: 'w' + number, number, title: 'W' + number, companyId: 'c1', companyName: 'Northwind', type: 'repair', priority: 'normal', status: 'unscheduled', durationHours: 2, technicians: [], ...over }) as ApiWorkOrder;
const tech = (employeeId: string, name: string) => ({ employeeId, name, isLead: false }) as ApiWorkOrder['technicians'][number];

describe('the board', () => {
  it('writes durations and column totals in hours and minutes', () => {
    assert.equal(durationLabel(8.5), '8 h 30 min');
    assert.equal(durationLabel(0.25), '15 min');
    assert.equal(durationLabel(0), '');
    assert.equal(totalDuration([wo(1, { durationHours: 2 }), wo(2, { durationHours: 6.5 })]), '8 h 30 min');
  });
  it('counts work orders and the urgent ones not completed', () => {
    assert.equal(countText([wo(1, { priority: 'urgent' }), wo(2), wo(3, { priority: 'urgent', status: 'completed' })]), '3 work orders, 1 urgent');
    assert.equal(countText([wo(1)]), '1 work order');
  });
  it('asks for both the date and the start, or neither', () => {
    assert.equal(scheduleProblem('2026-12-09', ''), 'Set both the date and the start, or neither.');
    assert.equal(scheduleProblem('', '08:30'), 'Set both the date and the start, or neither.');
    assert.equal(scheduleProblem('2026-12-09', '08:30'), null);
    assert.equal(scheduleProblem('', ''), null);
  });
});

describe('the filter row', () => {
  const orders = [wo(1, { technicians: [tech('e1', 'Marko')], type: 'repair' }), wo(2, { companyId: 'c2', companyName: 'Acme', type: 'inspection', priority: 'urgent' }), wo(3, { technicians: [tech('e2', 'Ana'), tech('e1', 'Marko')], type: 'repair' })];
  const fields = workOrderFields(workOrderCompanies(orders));
  const ctx = { today: '2026-12-06' };
  const pick = (id: string, vals: string[], extra: string[] = []) => ({ order: [...WORK_ORDER_FILTERS.order, ...extra], f: { ...WORK_ORDER_FILTERS.f, [id]: { op: 'is' as const, vals } } });
  const ids = (v: ReturnType<typeof pick>) => applyFilters(orders, fields, v, ctx).map((w) => w.number);
  it('narrows by technician, type, priority and company', () => {
    assert.deepEqual(ids(pick('technician', ['e1'])), [1, 3]);
    assert.deepEqual(ids(pick('type', ['inspection'])), [2]);
    assert.deepEqual(ids(pick('priority', ['urgent'], ['priority'])), [2]);
    assert.deepEqual(ids(pick('company', ['c2'], ['company'])), [2]);
  });
  it('Clear goes back to Any and drops the added chips', () => {
    assert.equal(canClear(fields, WORK_ORDER_FILTERS), false);
    assert.equal(canClear(fields, pick('company', ['c2'], ['company'])), true);
    assert.deepEqual(clearAll(fields), WORK_ORDER_FILTERS);
  });
  it('offers the technicians and companies on the work orders, by name', () => {
    assert.deepEqual(
      technicianPeople(orders).map((p) => p.name),
      ['Ana', 'Marko'],
    );
    assert.deepEqual(
      workOrderCompanies(orders).map((c) => c.name),
      ['Acme', 'Northwind'],
    );
  });
});

describe('the work order page (CD-569)', () => {
  it('writes the completed notice, the created row and time spans', async () => {
    const { completedNotice, createdText, spanText } = await import('../src/store/workOrderBoard.ts');
    assert.equal(completedNotice('2026-10-15T09:40:00Z', true), 'Completed on 15.10.2026. Reopen it to change it.');
    assert.equal(completedNotice(null, false), 'Completed. It can no longer be changed.');
    assert.equal(createdText('2026-10-14T08:00:00Z', 'Ana Petrović'), '14.10.2026, Ana Petrović');
    assert.equal(createdText('2026-10-14T08:00:00Z', null), '14.10.2026');
    // The workspace's calendar day, not the UTC one (Bugbot on #275).
    assert.equal(createdText('2026-10-14T23:30:00Z', null, 'Europe/Belgrade'), '15.10.2026');
    assert.equal(completedNotice('2026-10-14T23:30:00Z', true, 'Europe/Belgrade'), 'Completed on 15.10.2026. Reopen it to change it.');
    assert.equal(spanText('10:00', '11:30'), '10:00 to 11:30');
  });

  it('defaults the customer who signs to the site contact, and keeps a typed name', async () => {
    const { customerOf } = await import('../src/store/workOrderBoard.ts');
    assert.equal(customerOf({ customerName: null, siteContactName: 'Sara Site' }), 'Sara Site');
    assert.equal(customerOf({ customerName: 'Petra Customer', siteContactName: 'Sara Site' }), 'Petra Customer');
    assert.equal(customerOf({ customerName: '  ', siteContactName: null }), '');
  });
});
