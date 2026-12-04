// The Qualification and Products tabs (CD-557): the saved toasts, a quantity or price typed in the
// products table, the VAT line and a line's discount.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { discountText, lineNumberInput, QUALIFICATION_SAVED, qualifiedMeta, qualifiedToast, vatLabel } from '../src/store/opportunityTabs.ts';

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

describe('vatLabel', () => {
  it('shows the rate when every line has the same one', () => {
    assert.equal(vatLabel([{ vat: 20 }, { vat: '20' }], 'exclusive'), 'VAT 20%');
  });
  it('shows no rate when the lines differ', () => {
    assert.equal(vatLabel([{ vat: 20 }, { vat: 10 }], 'inclusive'), 'VAT');
  });
  it('has no VAT line without tax', () => {
    assert.equal(vatLabel([{ vat: 20 }], 'none'), null);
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
