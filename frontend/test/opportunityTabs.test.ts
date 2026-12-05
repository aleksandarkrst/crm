// The Qualification and Products tabs (CD-557): the saved toasts, a quantity or price typed in the
// products table, the VAT line and a line's discount.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clampCycles, cyclesText, discountText, lineNumberInput, lineSaveQueue, productsTableMessage, QUALIFICATION_SAVED, qualifiedMeta, qualifiedToast, sponsorContacts, sponsorCreatedToast, vatRows } from '../src/store/opportunityTabs.ts';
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

describe('the products table saves one after another (Bugbot on #260)', () => {
  /** A save that finishes when the test says so. */
  const gate = () => {
    let open!: () => void;
    const done = new Promise<void>((r) => (open = r));
    return { done, open };
  };

  it('a queued edit starts from what the previous save returned', async () => {
    const q = lineSaveQueue<string>();
    const first = gate();
    const seen: (string[] | undefined)[] = [];
    const a = q.run('deal-1', async () => {
      await first.done;
      q.record('deal-1', ['saved by the first']);
      return true;
    });
    const b = q.run('deal-1', async () => {
      seen.push(q.saved('deal-1'));
      return true;
    });
    first.open();
    await Promise.all([a, b]);
    assert.deepEqual(seen, [['saved by the first']]);
  });

  it('keeps nothing once the queue is empty, so the store lines (with others changes) count again', async () => {
    const q = lineSaveQueue<string>();
    await q.run('deal-1', async () => {
      q.record('deal-1', ['old']);
      return true;
    });
    assert.equal(q.saved('deal-1'), undefined);
  });

  it('a dialog save, then a change from elsewhere, then a table edit: the edit keeps that change (the lost update)', async () => {
    // How the store uses it: `editDealLines` runs an edit through the queue, starting from
    // `startFrom`, and every products save (the dialog's too) calls `record`.
    type Line = { id: string; qty: number; price: number };
    const q = lineSaveQueue<Line>();
    let store: Line[] = [{ id: 'setup', qty: 1, price: 1000 }];
    const save = (lines: Line[]) => {
      q.record('deal-1', lines);
      store = lines;
    };
    // 1. The products dialog saves (outside the queue).
    save([{ id: 'setup', qty: 1, price: 1200 }]);
    // 2. Someone else adds a product; the refresh brings it into the store.
    store = [...store, { id: 'support', qty: 3, price: 50 }];
    // 3. Qty of Setup is edited in the table.
    await q.run('deal-1', async () => save(q.startFrom('deal-1', () => store).map((l) => (l.id === 'setup' ? { ...l, qty: 2 } : l))));
    assert.deepEqual(store, [
      { id: 'setup', qty: 2, price: 1200 },
      { id: 'support', qty: 3, price: 50 },
    ]);
  });

  it('a save outside the queue (the products dialog) leaves nothing a later table edit would start from', () => {
    const q = lineSaveQueue<string>();
    q.record('deal-1', ['saved by the dialog']);
    assert.equal(q.saved('deal-1'), undefined);
  });

  it('opportunities queue apart: one finishing clears its copy while another is still saving', async () => {
    const q = lineSaveQueue<string>();
    const slow = gate();
    const other = q.run('deal-2', async () => {
      await slow.done;
      return true;
    });
    await q.run('deal-1', async () => {
      q.record('deal-1', ['deal 1 lines']);
      return true;
    });
    assert.equal(q.saved('deal-1'), undefined);
    slow.open();
    await other;
  });

  it('a failed save does not stop the next one', async () => {
    const q = lineSaveQueue<string>();
    const failed = q.run('deal-1', () => Promise.reject(new Error('offline')));
    const next = q.run('deal-1', async () => 'ran');
    await assert.rejects(failed);
    assert.equal(await next, 'ran');
  });
});

describe('the message under the products table (Bugbot on #260)', () => {
  it('shows the first cell message in table order', () => {
    assert.equal(productsTableMessage({ 'b:qty': 'Quantity must be a number.', 'a:price': 'Price must be a number.' }, ['a', 'b']), 'Price must be a number.');
  });
  it('drops the message of a removed line, or of another opportunity', () => {
    assert.equal(productsTableMessage({ 'gone:qty': 'Quantity must be a number.' }, ['a']), '');
    assert.equal(productsTableMessage({ 'a:qty': '' }, ['a']), '');
  });
});

describe('the billing cycles field (Bugbot on #260)', () => {
  it('is 1 to 1000, empty or zero is 1', () => {
    assert.equal(clampCycles(''), 1);
    assert.equal(clampCycles('0'), 1);
    assert.equal(clampCycles('24'), 24);
    assert.equal(clampCycles('2000'), 1000);
  });
  it('keeps what is being typed when the change came from it', () => {
    assert.equal(cyclesText('0', 1), '0');
    assert.equal(cyclesText('2000', 1000), '2000');
    assert.equal(cyclesText('24', 24), '24');
  });
  it('shows the new number when another product changed the cycles', () => {
    assert.equal(cyclesText('12', 24), '24');
  });
});
