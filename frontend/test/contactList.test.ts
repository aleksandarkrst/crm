// The Contacts list and New contact (CD-537): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { byCompanyThenName, canCreate, compareColumn, contactSummary, CREATED, CREATED_INCOMPLETE, createdToast, emptyRequired, requiredHint } from '../src/store/contactList.ts';

const draft = (d: Partial<Record<'name' | 'company' | 'jobTitle' | 'buyerRole', string>>) => ({ name: '', company: '', jobTitle: '', buyerRole: '', ...d });

describe('the summary line', () => {
  it('counts contacts, the companies they are at and those without a role in the decision', () => {
    const list = [
      { companyId: 'a', buyerRole: 'Decision maker' },
      { companyId: 'a', buyerRole: '' },
      { companyId: 'b', buyerRole: null },
      { companyId: null, buyerRole: 'Influencer' },
    ];
    assert.equal(contactSummary(list), '4 contacts at 2 companies, 2 without a role in the decision');
  });

  it('says one contact and one company, and an empty workspace reads plainly', () => {
    assert.equal(contactSummary([{ companyId: 'a', buyerRole: 'User' }]), '1 contact at 1 company, 0 without a role in the decision');
    assert.equal(contactSummary([]), '0 contacts at 0 companies, 0 without a role in the decision');
  });
});

describe('the default order', () => {
  it('is by company, then name, with contacts without a company last, ignoring accents and case', () => {
    const list = [
      { name: 'Zoran', company: null, companyId: null },
      { name: 'Milan', company: 'Telekom', companyId: 't' },
      { name: 'Ana', company: 'Telekom', companyId: 't' },
      { name: 'Đorđe', company: 'delhaize', companyId: 'd' },
      { name: 'Bojan', company: 'Delhaize', companyId: 'd' },
    ];
    assert.deepEqual(
      [...list].sort(byCompanyThenName).map((c) => c.name),
      ['Bojan', 'Đorđe', 'Ana', 'Milan', 'Zoran'],
    );
  });

  it('a column sort keeps empty values last both ways', () => {
    const vals = ['Influencer', '', 'Decision maker'];
    assert.deepEqual([...vals].sort((x, y) => compareColumn(x, y, 1)), ['Decision maker', 'Influencer', '']);
    assert.deepEqual([...vals].sort((x, y) => compareColumn(x, y, -1)), ['Influencer', 'Decision maker', '']);
  });
});

describe('New contact', () => {
  it('needs only a name and a company to create', () => {
    assert.equal(canCreate(draft({ name: 'Ana' })), false);
    assert.equal(canCreate(draft({ company: 'c1' })), false);
    assert.equal(canCreate(draft({ name: '  ', company: 'c1' })), false);
    assert.equal(canCreate(draft({ name: 'Ana', company: 'c1' })), true);
  });

  it('is incomplete until the job title and the role are in, and the toast says so', () => {
    const half = draft({ name: 'Ana', company: 'c1' });
    assert.deepEqual(emptyRequired(half), ['jobTitle', 'buyerRole']);
    assert.equal(createdToast(half), CREATED_INCOMPLETE);
    assert.equal(createdToast(draft({ name: 'Ana', company: 'c1', jobTitle: 'CFO', buyerRole: 'Signs off budget' })), CREATED);
    assert.equal(CREATED_INCOMPLETE, 'Contact created. It is incomplete until the required fields are in.');
  });

  it('a name or company hint says the contact needs it; the others say it can stay incomplete', () => {
    assert.equal(requiredHint('name'), 'Fill this in to create the contact.');
    assert.equal(requiredHint('company'), 'Fill this in to create the contact.');
    assert.equal(requiredHint('jobTitle'), 'Fill this in, or leave the contact incomplete for now.');
    assert.equal(requiredHint('buyerRole'), 'Fill this in, or leave the contact incomplete for now.');
  });
});
