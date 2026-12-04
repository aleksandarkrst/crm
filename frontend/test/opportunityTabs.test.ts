// The Qualification and Products tabs (CD-557): the saved toasts, a quantity or price typed in the
// products table, the VAT line and a line's discount.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { discountText, lineNumberInput, QUALIFICATION_SAVED, qualifiedMeta, qualifiedToast, sponsorContacts, sponsorCreatedToast, vatRows } from '../src/store/opportunityTabs.ts';
import type { Person } from '../src/store/types.ts';

describe('qualification toasts', () => {
  it('name the field that was saved', () => {
    assert.equal(QUALIFICATION_SAVED.pain, 'Pain saved.');
    assert.equal(QUALIFICATION_SAVED.powerSponsorContactId, 'Power sponsor saved.');
  });
  it('the Qualified switch says it is in the activity', () => {
    assert.equal(qualifiedToast(true), 'Marked Qualified. Added to the activity.');
    assert.equal(qualifiedToast(false), 'No longer Qualified. Added to the activity.');
  });
  it('the line under Qualified says who and when, or what it is for', () => {
    assert.equal(qualifiedMeta('Ana Petrović', '4 Nov 2026'), 'Turned on by Ana Petrović on 4 Nov 2026');
    assert.equal(qualifiedMeta(null, '4 Nov 2026'), 'Qualified on 4 Nov 2026');
    assert.match(qualifiedMeta(null, null), /^Turn on when the opportunity is real/);
  });
});

describe('lineNumberInput', () => {
  it('reads a quantity and a price, a decimal comma too', () => {
    assert.deepEqual(lineNumberInput('qty', ' 12 '), { ok: true, value: 12 });
    assert.deepEqual(lineNumberInput('price', '1800.50'), { ok: true, value: 1800.5 });
    assert.deepEqual(lineNumberInput('price', '1800,50'), { ok: true, value: 1800.5 });
    assert.deepEqual(lineNumberInput('price', '12,000'), { ok: true, value: 12000 });
  });
  it("gives the board's messages for text", () => {
    assert.deepEqual(lineNumberInput('qty', 'abc'), { ok: false, error: 'Quantity must be a number.' });
    assert.deepEqual(lineNumberInput('price', 'abc'), { ok: false, error: 'Price must be a number, for example 1800 or 1800.50.' });
    assert.deepEqual(lineNumberInput('price', ''), { ok: false, error: 'Price must be a number, for example 1800 or 1800.50.' });
  });
  it('refuses a negative or zero quantity and a negative price', () => {
    assert.equal(lineNumberInput('qty', '0').ok, false);
    assert.deepEqual(lineNumberInput('price', '-5'), { ok: false, error: "Price can't be negative." });
  });
});

describe('vatRows', () => {
  it('is one row when every line has the same rate', () => {
    assert.deepEqual(vatRows([{ vat: 20 }, { vat: '20' }], [100, 50], 'exclusive'), [{ label: 'VAT 20%', amount: 150 }]);
  });
  it('is a row per rate when the lines differ', () => {
    assert.deepEqual(vatRows([{ vat: 20 }, { vat: 10 }, { vat: 20 }], [100, 10, 40], 'inclusive'), [
      { label: 'VAT 10%', amount: 10 },
      { label: 'VAT 20%', amount: 140 },
    ]);
  });
  it('has no VAT row without tax', () => {
    assert.deepEqual(vatRows([{ vat: 20 }], [0], 'none'), []);
  });
});

describe('discountText', () => {
  const money = (n: number) => `€${n.toFixed(2)}`;
  it('is a percentage, an amount or "-"', () => {
    assert.equal(discountText({ discount: 10, discountKind: 'percent' }, money), '10%');
    assert.equal(discountText({ discount: '50', discountKind: 'amount' }, money), '€50.00');
    assert.equal(discountText({ discount: 0, discountKind: 'percent' }, money), '-');
  });
});

describe('the Sponsor and Power sponsor pickers', () => {
  const person = (id: string, name: string, companyId: string | null, extra: Partial<Person> = {}): Person => ({ id, contactId: id, leadId: '', companyId, primary: false, name, role: '', email: '', phone: '', initials: '', ...extra });
  const lead = { companyId: 'acme', sponsorContactId: '', powerSponsorContactId: '' };

  it("list the company's contacts by name, also those on none of its opportunities", () => {
    // Aleksandar's check (4 Dec): the dropdown has to list who is at the company, not only the opportunity's people.
    const people = [person('c2', 'Zora Zec', 'acme'), person('c1', 'Ana Antić', 'acme'), person('x', 'Other Person', 'globex')];
    assert.deepEqual(sponsorContacts(people, lead), [
      { value: 'c1', label: 'Ana Antić' },
      { value: 'c2', label: 'Zora Zec' },
    ]);
  });
  it('list nobody when the company has no contacts yet (the picker then says so and offers New contact)', () => {
    assert.deepEqual(sponsorContacts([person('x', 'Other Person', 'globex')], lead), []);
  });
  it('list every contact while the opportunity has no company', () => {
    assert.equal(sponsorContacts([person('a', 'A', 'acme'), person('b', 'B', 'globex')], { ...lead, companyId: null }).length, 2);
  });
  it('keep a sponsor from another company, and name a missing one "Former contact"', () => {
    const list = sponsorContacts([person('x', 'Moved Away', 'globex')], { ...lead, sponsorContactId: 'x', powerSponsorContactId: 'gone' });
    assert.deepEqual(list, [
      { value: 'gone', label: 'Former contact' },
      { value: 'x', label: 'Moved Away' },
    ]);
  });
  it('a primary contact counts once, by its contact id', () => {
    const people = [person('d1:p', 'Hank Scorpio', 'acme', { contactId: 'h1' }), person('h1', 'Hank Scorpio', 'acme')];
    assert.deepEqual(sponsorContacts(people, lead), [{ value: 'h1', label: 'Hank Scorpio' }]);
  });
  it('a contact made from the picker says it became the sponsor, and whether it is complete', () => {
    assert.equal(sponsorCreatedToast('sponsorContactId', 'Contact created.'), 'Contact created and set as Sponsor.');
    assert.equal(sponsorCreatedToast('powerSponsorContactId', 'Contact created. It is incomplete until the required fields are in.'), 'Contact created and set as Power sponsor. It is incomplete until the required fields are in.');
  });
});
