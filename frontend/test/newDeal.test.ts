// The New opportunity dialog (CD-556): the optional value as typed, a lead's reason, the name, the
// funnel cards and the toast.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createdToast, dealTitle, dealValueInput, funnelCard, leadReason } from '../src/store/newDeal.ts';
import type { Funnel, Stage } from '../src/store/types.ts';

const stage = (name: string, won = false): Stage => ({ id: name, name, activity: '', channel: 'call' as Stage['channel'], doc: 'None', checklist: [], checklistIds: [], prob: '', won, ownerId: null, targetDays: null }) as Stage;
const funnel: Funnel = { id: 'f', label: 'SMB', note: 'The owner decides', targetDays: null, proposalApproval: false, approverId: null, stages: [stage('New opportunity'), stage('Proposal'), stage('Negotiation'), stage('Won', true)] };

describe('dealValueInput', () => {
  it('is no value when empty', () => {
    assert.deepEqual(dealValueInput(''), { ok: true, amount: null });
    assert.deepEqual(dealValueInput('  '), { ok: true, amount: null });
  });
  it('reads thousands separators, a decimal comma, spaces and the euro sign', () => {
    assert.deepEqual(dealValueInput('12.500'), { ok: true, amount: '12500.00' });
    assert.deepEqual(dealValueInput('12,500'), { ok: true, amount: '12500.00' });
    assert.deepEqual(dealValueInput('€ 12 500'), { ok: true, amount: '12500.00' });
    assert.deepEqual(dealValueInput('12500,5'), { ok: true, amount: '12500.50' });
    assert.deepEqual(dealValueInput('1.234.567,89 €'), { ok: true, amount: '1234567.89' });
  });
  it("reads the workspace's own currency", () => {
    assert.deepEqual(dealValueInput('$5,000', { code: 'USD', symbol: '$' }), { ok: true, amount: '5000.00' });
    assert.deepEqual(dealValueInput('5.000 RSD', { code: 'RSD', symbol: 'RSD' }), { ok: true, amount: '5000.00' });
  });
  it('says why text or a negative value is not a value', () => {
    assert.equal(dealValueInput('abc').ok, false);
    assert.equal(dealValueInput('-5').ok, false);
    assert.equal(dealValueInput('9999999999999').ok, false);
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
