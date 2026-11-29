// The roles the Contacts "Buyer role" filter offers (CD-534): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BUYER_ROLES, buyerRoleFilterOptions, buyerRoleFilterRoles, buyerRoleValue, NO_ROLE, NO_ROLE_LABEL } from '../src/store/buyerRoles.ts';
import { applyFilters, clearAll, type FilterField, restoreValue } from '../src/store/filters.ts';

describe('the Buyer role filter', () => {
  it('always offers the five current roles, in their order', () => {
    assert.deepEqual(buyerRoleFilterRoles([]), ['Decision maker', 'Signs off budget', 'Influencer', 'User', 'Not involved']);
    assert.deepEqual(buyerRoleFilterRoles([]), BUYER_ROLES);
  });

  it('offers an older role while a contact still carries it (Ana stays an Economic buyer until someone changes her)', () => {
    assert.deepEqual(buyerRoleFilterRoles(['Economic buyer', null, 'Decision maker', undefined, '']), [...BUYER_ROLES, 'Economic buyer']);
  });

  it('lists the older roles in use in their own order, each once, and leaves out the ones nobody has', () => {
    assert.deepEqual(buyerRoleFilterRoles(['End user', 'Champion', 'End user']), [...BUYER_ROLES, 'Champion', 'End user']);
    assert.ok(!buyerRoleFilterRoles(['Champion']).includes('Gatekeeper'));
  });

  it('offers nothing beyond the current and the older roles', () => {
    assert.deepEqual(buyerRoleFilterRoles(['Chief wizard']), BUYER_ROLES);
  });
});

describe('the no-role option (CD-537)', () => {
  type Row = { name: string; buyerRole: string | null };
  const rows: Row[] = [
    { name: 'Ana', buyerRole: 'Decision maker' },
    { name: 'Nina', buyerRole: null },
  ];
  const field: FilterField<Row> = { id: 'buyerRole', label: 'Role in the decision', group: 'Contact', kind: 'list', pinned: true, options: buyerRoleFilterOptions(rows.map((r) => r.buyerRole)), get: (r) => buyerRoleValue(r.buyerRole) };
  const ctx = { today: '2026-11-29', fiscalMonth: 1 };

  it('is shown as "Missing" but stored as "No role yet"', () => {
    assert.deepEqual(buyerRoleFilterOptions([]).at(-1), { id: NO_ROLE, name: NO_ROLE_LABEL });
    assert.equal(NO_ROLE, 'No role yet');
    assert.equal(NO_ROLE_LABEL, 'Missing');
  });

  it('a filter saved before CD-537 with "No role yet" still finds the contacts without a role', () => {
    const saved = JSON.parse(JSON.stringify({ order: ['buyerRole'], f: { buyerRole: { vals: ['No role yet'] } } }));
    const value = restoreValue(saved, clearAll([field]));
    assert.deepEqual(
      applyFilters(rows, [field], value, ctx).map((r) => r.name),
      ['Nina'],
    );
  });
});
