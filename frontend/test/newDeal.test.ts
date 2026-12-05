// The New opportunity dialog (CD-556): the contacts it offers, a lead's reason, the name, the funnel
// cards and the toast.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { companyContactsToPick, contactLine, createdToast, dealTitle, funnelCard, leadReason } from '../src/store/newDeal.ts';
import type { Funnel, Person, Stage } from '../src/store/types.ts';

const stage = (name: string, won = false): Stage => ({ id: name, name, activity: '', channel: 'call' as Stage['channel'], doc: 'None', checklist: [], checklistIds: [], prob: '', won, ownerId: null, targetDays: null }) as Stage;
const funnel: Funnel = { id: 'f', label: 'SMB', note: 'The owner decides', targetDays: null, proposalApproval: false, approverId: null, stages: [stage('New opportunity'), stage('Proposal'), stage('Negotiation'), stage('Won', true)] };

const person = (name: string, companyId: string | null, contactId?: string): Person => ({ id: contactId ?? name, leadId: '', contactId, companyId, primary: false, name, role: '', email: '', phone: '', initials: '' });

describe('companyContactsToPick', () => {
  it("offers the company's contacts once each, by name, and nothing typed by hand", () => {
    const people = [person('Zoran', 'c1', 'z'), person('Ana', 'c1', 'a'), person('Ana', 'c1', 'a'), person('Other', 'c2', 'o'), person('No id', 'c1')];
    assert.deepEqual(
      companyContactsToPick(people, 'c1').map((p) => p.contactId),
      ['a', 'z'],
    );
    assert.deepEqual(companyContactsToPick(people, 'c3'), []);
  });
});

describe('contactLine', () => {
  it('reads the job title and the role, else a dash', () => {
    assert.equal(contactLine('CEO', 'Decision maker'), 'CEO · Decision maker');
    assert.equal(contactLine('', 'Decision maker'), 'Decision maker');
    assert.equal(contactLine(' ', undefined), '-');
  });
});

describe('leadReason', () => {
  it('lists what the lead misses, or that it was set back by hand', () => {
    assert.equal(leadReason(['Matični broj', 'Address.']), 'Missing: Matični broj; Address');
    assert.equal(leadReason([]), 'Set back to Lead by hand');
  });
});

describe('dealTitle', () => {
  it("is the typed name, else the company's", () => {
    assert.equal(dealTitle('  Studio rollout ', 'Vega'), 'Studio rollout');
    assert.equal(dealTitle('   ', 'Vega'), 'Vega');
  });
});

describe('funnelCard', () => {
  it('counts the stages before Won and bars every stage', () => {
    const card = funnelCard(funnel, true);
    assert.equal(card.count, 3);
    assert.equal(card.first, 'New opportunity');
    assert.equal(card.last, 'Won');
    assert.deepEqual(
      card.bar.map((b) => b.tone),
      ['var(--ov-shade-0)', 'var(--ov-shade-4)', 'var(--ov-shade-7)', 'var(--ov-shade-won)'],
    );
  });
  it('is grey when not picked', () => {
    assert.ok(funnelCard(funnel, false).bar.every((b) => b.tone === 'var(--gs-chip-2)'));
  });
});

describe('createdToast', () => {
  it('names the funnel and the first stage', () => {
    assert.equal(createdToast('SMB', 'New opportunity'), 'Opportunity created in SMB · New opportunity.');
    assert.equal(createdToast('SMB', undefined), 'Opportunity created in SMB.');
  });
});
