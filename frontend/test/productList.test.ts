// Products (CD-539, board C-Products): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { activeCatalog, billingTag, deleteBlocker, firstDir, opportunitiesWith, pickableProducts, priceLabel, priceProblem, productUse, sortProducts, vatProblem } from '../src/store/productList.ts';
import type { CatalogItem } from '../src/store/types.ts';

const item = (id: string, over: Partial<CatalogItem> = {}): CatalogItem => ({ id, name: id, description: '', unit: '', price: 100, qty: 1, vat: 20, frequency: 'one_time', cycles: null, createdAt: '2026-01-0' + id.length + 'T10:00:00Z', ...over });

describe('archived products', () => {
  const catalog = [item('a'), item('bb', { archived: true }), item('ccc')];
  it('are left out of the catalog', () => {
    assert.deepEqual(
      activeCatalog({ catalog }).map((c) => c.id),
      ['a', 'ccc'],
    );
  });
  it('stay in the picker of a line that already has them, and only there', () => {
    assert.deepEqual(
      pickableProducts({ catalog }, 'bb').map((c) => c.id),
      ['a', 'bb', 'ccc'],
    );
    assert.deepEqual(
      pickableProducts({ catalog }, 'a').map((c) => c.id),
      ['a', 'ccc'],
    );
  });
});

describe('usage', () => {
  const lines: Record<string, { itemId: string }[]> = {
    open1: [{ itemId: 'p' }, { itemId: 'p' }, { itemId: 'q' }],
    open2: [{ itemId: 'p' }],
    wonNow: [{ itemId: 'p' }],
    wonLastYear: [{ itemId: 'p' }],
    wonTomorrow: [{ itemId: 'q' }],
    lost: [{ itemId: 'q' }],
  };
  const leads = [
    { id: 'open1', outcome: 'open' as const },
    { id: 'open2', outcome: 'open' as const },
    { id: 'wonNow', outcome: 'won' as const, closeDate: '2026-03-14' },
    { id: 'wonLastYear', outcome: 'won' as const, closeDate: '2025-12-31' },
    { id: 'wonTomorrow', outcome: 'won' as const, closeDate: '2026-12-06' },
    { id: 'lost', outcome: 'lost' as const, closeDate: '2026-02-01' },
  ];
  const use = productUse(leads, (id) => lines[id] ?? [], '2026-12-05');
  it('counts open opportunities with the product once each', () => {
    assert.equal(use.get('p')?.open, 2);
    assert.deepEqual(use.get('p')?.openIds, ['open1', 'open2']);
    assert.equal(use.get('q')?.open, 1);
  });
  it('counts opportunities won from 1 January to today, not last year, not lost ones', () => {
    assert.equal(use.get('p')?.wonThisYear, 1);
    assert.equal(use.get('q')?.wonThisYear, 0);
  });
});

describe('the table', () => {
  it('tags billing as the board: Yearly violet, Monthly blue, One time grey', () => {
    assert.deepEqual(billingTag('annually'), { label: 'Yearly', tone: 'violet' });
    assert.deepEqual(billingTag('monthly'), { label: 'Monthly', tone: 'blue' });
    assert.deepEqual(billingTag('one_time'), { label: 'One time', tone: 'grey' });
    assert.deepEqual(billingTag('quarterly'), { label: 'Quarterly', tone: 'blue' });
  });

  it('writes the price in the workspace currency, with "per" and the unit', () => {
    const fmt = { money: (n: number) => '€' + n.toLocaleString('en-US'), exact: (n: number) => '€' + n.toLocaleString('en-US', { minimumFractionDigits: 2 }) };
    assert.deepEqual(priceLabel({ price: 12000, unit: 'store' }, fmt), { amount: '€12,000', unit: 'per store' });
    assert.deepEqual(priceLabel({ price: 1800.5, unit: 'per day' }, fmt), { amount: '€1,800.50', unit: 'per day' });
    assert.deepEqual(priceLabel({ price: 55000, unit: '' }, fmt), { amount: '€55,000', unit: '' });
  });

  it('lists as added until a header sorts; numbers sort largest first', () => {
    const rows = [item('ccc', { price: 5 }), item('a', { price: 50, name: 'Zeta' }), item('bb', { price: 500, name: 'alpha' })];
    const use = new Map([['ccc', { open: 3, wonThisYear: 0, openIds: [] }]]);
    assert.deepEqual(
      sortProducts(rows, use, null).map((r) => r.id),
      ['a', 'bb', 'ccc'],
    );
    assert.deepEqual(
      sortProducts(rows, use, { key: 'price', dir: firstDir('price') }).map((r) => r.id),
      ['bb', 'a', 'ccc'],
    );
    assert.deepEqual(
      sortProducts(rows, use, { key: 'name', dir: firstDir('name') }).map((r) => r.name),
      ['alpha', 'ccc', 'Zeta'],
    );
    assert.deepEqual(
      sortProducts(rows, use, { key: 'open', dir: -1 }).map((r) => r.id),
      ['ccc', 'a', 'bb'],
    );
  });
});

describe('the dialog', () => {
  it('needs a price that is a number', () => {
    assert.equal(priceProblem(''), 'Enter the price, for example 1800 or 1800.50.');
    assert.equal(priceProblem('12k'), 'Numbers only, for example 1800 or 1800.50.');
    assert.equal(priceProblem('-5'), "The price can't be negative.");
    assert.equal(priceProblem('1800.50'), '');
    assert.equal(priceProblem('12,000'), '');
  });
  it('needs VAT from 0 to 100', () => {
    assert.equal(vatProblem(''), 'Enter the VAT, for example 20.');
    assert.equal(vatProblem('twenty'), 'Numbers only, for example 20.');
    assert.equal(vatProblem('120'), 'VAT can be at most 100.');
    assert.equal(vatProblem('0'), '');
  });
});

describe('the Status filter and deleting (Aleksandar, CD-539 local check)', () => {
  it('counts every opportunity that has the product, whatever its outcome', () => {
    const lines = { open: [{ itemId: 'p' }, { itemId: 'p' }], lost: [{ itemId: 'p' }], other: [{ itemId: 'q' }] };
    assert.equal(opportunitiesWith(lines, 'p'), 2);
    assert.equal(opportunitiesWith(lines, 'z'), 0);
  });
  it('says why an archived product on opportunities cannot be deleted, as the API does', () => {
    assert.equal(deleteBlocker('Training day', 3), 'Training day is on 3 opportunities. Remove it from them first.');
    assert.equal(deleteBlocker('Training day', 1), 'Training day is on 1 opportunity. Remove it from that opportunity first.');
    assert.equal(deleteBlocker('Training day', 0), '');
  });
});
