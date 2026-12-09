// Unit tests of Time off → Approvals (CD-577): the Status chip's values and what each shows, a sick leave's
// status as a row shows it, the row ⋯ per the spec's table, the order of the rows and who "Request for an
// employee" lists. `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { APPROVAL_FILTERS, byStartThenName, decidesRequest, emptyLine, matchesFilter, requestablePeople, requestActions, type RowStatus, shownToCaller, sickActions, sickRowStatus, type SickLike } from '../src/store/timeOffApprovals.ts';

const request = (status: RowStatus, extra: Partial<{ canShorten: boolean; canCancel: boolean; decision: { status: string } | null }> = {}) => ({ status, canShorten: false, canCancel: false, decision: null, ...extra });
const sick = (status: string, extra: Partial<SickLike> = {}): SickLike => ({ status, endDate: null, canConfirm: false, canReject: false, canEdit: false, canSetEnd: false, canCancel: false, ...extra });
/** An Admin's view of a record: what the API's view gives them (sick-leave.service.ts). */
const adminSick = (status: string, endDate: string | null = null): SickLike => {
  const off = status === 'cancelled' || status === 'rejected';
  return { status, endDate, canConfirm: status === 'reported', canReject: status === 'reported', canEdit: !off, canSetEnd: !off, canCancel: !off };
};

describe('the Status chip', () => {
  it('offers Pending first (the default), then Withdrawn, Approved, Rejected, Cancelled and Any, without counts', () => {
    assert.deepEqual(
      APPROVAL_FILTERS.map((f) => f.label),
      ['Pending', 'Withdrawn', 'Approved', 'Rejected', 'Cancelled', 'Any'],
    );
  });
  it('shows only the matching rows; Any shows them all', () => {
    const all: RowStatus[] = ['pending', 'approved', 'rejected', 'withdrawn', 'cancelled'];
    for (const f of APPROVAL_FILTERS) {
      const shown = all.filter((s) => matchesFilter(s, f.value));
      assert.deepEqual(shown, f.value === 'any' ? all : [f.value]);
    }
  });
  it('says nothing waits on Pending, and that nothing has the status otherwise', () => {
    assert.equal(emptyLine('pending'), 'Nothing is waiting for a decision.');
    assert.equal(emptyLine('approved'), 'No requests with this status.');
    assert.equal(emptyLine('any'), 'No requests with this status.');
  });
});

describe("a sick leave's status", () => {
  it('reads Pending until confirmed, then Approved; rejected and cancelled keep their own', () => {
    assert.equal(sickRowStatus('reported'), 'pending');
    assert.equal(sickRowStatus('confirmed'), 'approved');
    assert.equal(sickRowStatus('rejected'), 'rejected');
    assert.equal(sickRowStatus('cancelled'), 'cancelled');
  });
});

describe("a request's ⋯", () => {
  it('pending and decided by the caller: Details, Approve, Reject', () => {
    assert.deepEqual(requestActions(request('pending'), true), ['details', 'approve', 'reject']);
  });
  it('pending but someone else decides it: Details only', () => {
    assert.deepEqual(requestActions(request('pending'), false), ['details']);
  });
  it('approved: neither Approve nor Reject; Download PDF once the decision is ready, Shorten or Cancel leave as allowed', () => {
    assert.deepEqual(requestActions(request('approved'), true), ['details']);
    assert.deepEqual(requestActions(request('approved', { decision: { status: 'ready' }, canCancel: true }), true), ['details', 'pdf', 'cancelLeave']);
    assert.deepEqual(requestActions(request('approved', { decision: { status: 'generating' }, canShorten: true }), true), ['details', 'shorten']);
  });
  it('withdrawn and cancelled: Details, and Download PDF while its decision PDF is ready (as on My time off)', () => {
    assert.deepEqual(requestActions(request('withdrawn', { canCancel: true }), true), ['details']);
    assert.deepEqual(requestActions(request('cancelled'), true), ['details']);
    assert.deepEqual(requestActions(request('cancelled', { decision: { status: 'ready' } }), true), ['details', 'pdf']);
  });
});

describe("a sick leave's ⋯", () => {
  it("an Admin's pending one: Details, Approve, Reject, Edit and Set end date, no Cancel sick leave", () => {
    assert.deepEqual(sickActions(adminSick('reported')), ['details', 'approve', 'reject', 'edit', 'end']);
    // A pending one with its end known still offers Set end date.
    assert.deepEqual(sickActions(adminSick('reported', '2026-10-14')), ['details', 'approve', 'reject', 'edit', 'end']);
  });
  it("an Admin's approved one: Cancel sick leave, no Reject; Set end date only while the end is open", () => {
    assert.deepEqual(sickActions(adminSick('confirmed')), ['details', 'edit', 'end', 'cancelSick']);
    assert.deepEqual(sickActions(adminSick('confirmed', '2026-10-14')), ['details', 'edit', 'cancelSick']);
  });
  it('rejected and cancelled: Details only', () => {
    assert.deepEqual(sickActions(adminSick('rejected')), ['details']);
    assert.deepEqual(sickActions(adminSick('cancelled')), ['details']);
  });
  it("the direct manager: Details and Set end date, never Approve or Reject", () => {
    assert.deepEqual(sickActions(sick('reported', { canSetEnd: true })), ['details', 'end']);
    assert.deepEqual(sickActions(sick('confirmed', { canSetEnd: true, endDate: '2026-10-14' })), ['details']);
  });
});

describe('the rows and the people', () => {
  it('sorts by start date, the newest first, then by name', () => {
    const rows = byStartThenName([
      { start: '2026-10-01', name: 'Zoran' },
      { start: '2026-11-02', name: 'Mila' },
      { start: '2026-10-01', name: 'Ana' },
    ]);
    assert.deepEqual(
      rows.map((r) => r.name),
      ['Mila', 'Ana', 'Zoran'],
    );
  });
  it('Request for an employee lists everyone active for Admins, the active direct reports for a manager', () => {
    const people = [
      { id: 'a', status: 'active' },
      { id: 'b', status: 'inactive' },
      { id: 'c', status: null },
      { id: 'd', status: 'active' },
    ];
    assert.deepEqual(
      requestablePeople(people, true, []).map((p) => p.id),
      ['a', 'c', 'd'],
    );
    assert.deepEqual(
      requestablePeople(people, false, ['b', 'd']).map((p) => p.id),
      ['d'],
    );
  });
});

describe('who decides and who sees (Aleksandar, 8 Dec)', () => {
  it('an Admin decides every pending request but their own; their own only when the approver rule names them', () => {
    assert.equal(decidesRequest('ana', false, true, 'jelena'), true);
    assert.equal(decidesRequest('jelena', false, true, 'jelena'), false);
    assert.equal(decidesRequest('jelena', true, true, 'jelena'), true);
  });
  it('a manager decides only what is in their GET /timeoff/approvals', () => {
    assert.equal(decidesRequest('ana', true, false, 'dragan'), true);
    assert.equal(decidesRequest('mila', false, false, 'dragan'), false);
  });
  it("a manager's own rows stay off the list; an Admin sees theirs", () => {
    assert.equal(shownToCaller('dragan', false, 'dragan'), false);
    assert.equal(shownToCaller('ana', false, 'dragan'), true);
    assert.equal(shownToCaller('jelena', true, 'jelena'), true);
  });
});
