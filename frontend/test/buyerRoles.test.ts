// The roles the Contacts "Buyer role" filter offers (CD-534): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BUYER_ROLES, buyerRoleFilterRoles } from '../src/store/buyerRoles.ts';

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
