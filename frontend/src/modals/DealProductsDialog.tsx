import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BillingFields } from '../components/BillingFields';
import { DateRangePicker } from '../components/DateRangePicker';
import { Icon } from '../components/icons';
import { Confirm, Dropdown, Modal, RemoveX, Segmented } from '../screens/settings/parts';
import { amountProblem, billingText, dealTotals, isRecurring, MAX_DEAL_VALUE, MAX_PRICE, quantityProblem, TAX_MODES } from '../store/dealMath';
import { paths } from '../lib/paths';
import { currencyOptions } from '../store/seed';
import { closeIsoOf, curOf, currencySymbol, defaultStart, leadById, linesOf, moneyExact, num, todayIso } from '../store/selectors';
import { type DealProductsDraft, useStore } from '../store/store';
import { activeCatalog, pickableProducts } from '../store/productList';
import type { DealDiscount, DealLine, DiscountKind, Installment } from '../store/types';

let seq = 0;
const newId = () => `new-${Date.now().toString(36)}-${++seq}`;

/**
 * "Add products to opportunity" (CD-83; the glass design, CD-557, Aleksandar's local check of 4 Dec):
 * the opportunity's currency, whether prices include tax, its products (each with its billing),
 * discounts on the one-time products, and installments. Everything is saved together; the opportunity
 * value is the contract value without tax. Every control is glass: dropdowns, the calendar, segmented
 * choices, no native selects or date inputs. Escape, the backdrop and × ask before dropping changes.
 */
export function DealProductsDialog() {
  const { s, set, flash, saveDealProducts } = useStore();
  const navigate = useNavigate();
  const lead = leadById(s, s.dealProductsId);
  const [draft, setDraft] = useState<DealProductsDraft | null>(() =>
    lead
      ? {
          currency: curOf(s, lead).currency,
          taxMode: lead.taxMode,
          lines: linesOf(s, lead).map((l) => ({ ...l })),
          discounts: lead.discounts.map((d) => ({ ...d })),
          installments: lead.installments.map((i) => ({ ...i })),
        }
      : null,
  );
  // What it opened with, to tell whether closing drops anything.
  const opened = useRef(JSON.stringify(draft));
  const [tab, setTab] = useState<'products' | 'installments'>(lead?.installments.length ? 'installments' : 'products');
  const [billingOpen, setBillingOpen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Asking before changes are dropped: on closing, or on the way to the Products page (then it goes there).
  const [discarding, setDiscarding] = useState<false | 'close' | 'products'>(false);
  const close = () => set({ dealProductsId: null });
  if (!lead || !draft) return null;
  const dirty = JSON.stringify(draft) !== opened.current;
  const dismiss = () => (dirty ? setDiscarding('close') : close());

  const cur = { ...curOf(s, lead), currency: draft.currency };
  const sym = currencySymbol(cur);
  const fmt = (n: number) => moneyExact(n, cur);
  const closeIso = closeIsoOf(lead);
  const calendarMonth = (iso: string) => (iso || closeIso || todayIso(s.workspace.timezone)).slice(0, 7);
  const kinds = [
    { value: 'percent' as const, label: '%' },
    { value: 'amount' as const, label: sym },
  ];
  /** A line's out-of-range numbers (CD-479), shown under it and blocking Save. */
  const discountProblem = (value: unknown, kind: DiscountKind) => (kind === 'percent' ? amountProblem(value, 'Discount %', 100) : amountProblem(value, 'Discount', MAX_PRICE));
  const problemsOf = (l: DealLine) => ({
    price: amountProblem(l.price, 'Price', MAX_PRICE),
    qty: quantityProblem(l.qty),
    discount: discountProblem(l.discount, l.discountKind),
    vat: draft.taxMode === 'none' ? '' : amountProblem(l.vat, 'Tax %', 100),
  });
  // Checked once per render: the messages, Save and the totals all read these (CD-479 QA).
  const lineProblems = draft.lines.map(problemsOf);
  const lineErrors = lineProblems.map((bad) => bad.price || bad.qty || bad.discount || bad.vat);
  const discountErrors = draft.discounts.map((d) => discountProblem(d.value, d.kind));
  const installmentErrors = draft.installments.map((i) => amountProblem(i.amount, 'Amount', MAX_PRICE));
  // A refused value never feeds the amounts or totals: a line with one counts as 0, a refused deal
  // discount takes nothing off and a refused installment adds nothing, until the value is fixed.
  const totals = dealTotals(
    draft.lines.map((l, i) => (lineErrors[i] ? { ...l, qty: 0, discount: 0 } : l)),
    draft.taxMode,
    draft.discounts.map((d, i) => (discountErrors[i] ? { ...d, value: 0 } : d)),
  );
  // Each value has its own maximum, but together they can pass what an opportunity holds.
  const valueError =
    totals.subtotal > MAX_DEAL_VALUE
      ? `The opportunity value can be at most ${MAX_DEAL_VALUE.toLocaleString('en-US', { minimumFractionDigits: 2 })}. Lower a price, a quantity or the number of billing cycles.`
      : '';
  const recurring = draft.lines.some(isRecurring);
  const installmentSum = draft.installments.reduce((a, x, i) => a + (installmentErrors[i] ? 0 : num(x.amount)), 0);
  const mismatch = draft.installments.length > 0 && Math.abs(installmentSum - totals.oneTimeTotal) >= 0.01;

  const patch = (fn: (d: DealProductsDraft) => DealProductsDraft) => {
    setError('');
    setDraft((d) => (d ? fn(d) : d));
  };
  const patchLine = (id: string, change: Partial<DealLine>) => patch((d) => ({ ...d, lines: d.lines.map((l) => (l.id === id ? { ...l, ...change } : l)) }));
  const pickProduct = (id: string, itemId: string) => {
    const it = s.catalog.find((c) => c.id === itemId);
    if (!it) return;
    patchLine(id, { itemId, price: it.price, qty: it.qty, vat: it.vat, frequency: it.frequency, cycles: it.cycles, description: it.description });
  };
  const addLine = () => {
    // Archived products are not offered (CD-539).
    const it = activeCatalog(s)[0];
    if (!it) return setError('There are no products in the catalog yet. Add them on the Products page first.');
    patch((d) => ({
      ...d,
      lines: [
        ...d.lines,
        { id: newId(), itemId: it.id, description: it.description, qty: it.qty, price: it.price, discountKind: 'percent', discount: 0, vat: it.vat, frequency: it.frequency, cycles: it.cycles, start: defaultStart(lead) },
      ],
    }));
  };
  const patchDiscount = (id: string, change: Partial<DealDiscount>) => patch((d) => ({ ...d, discounts: d.discounts.map((x) => (x.id === id ? { ...x, ...change } : x)) }));
  const patchInstallment = (id: string, change: Partial<Installment>) => patch((d) => ({ ...d, installments: d.installments.map((x) => (x.id === id ? { ...x, ...change } : x)) }));
  // A line's picker offers the active catalog, plus its own product when that was archived since (CD-539).
  const catalogFor = (id: string) => pickableProducts(s, id).map((c) => ({ value: c.id, label: c.name }));

  const submit = async () => {
    if (draft.lines.some((l) => !l.itemId)) return setError('Pick a product on every line.');
    const problem = [...lineErrors, ...discountErrors, ...installmentErrors, valueError].find(Boolean);
    if (problem) return setError(problem);
    if (draft.installments.length && recurring) return setError('Installments are for opportunities with one-time products only. Remove the recurring products or the installments.');
    if (closeIso && (draft.lines.some((l) => l.start && l.start < closeIso) || draft.installments.some((i) => i.date && i.date < closeIso))) return setError('Billing dates must fall after the closing date.');
    setBusy(true);
    const ok = await saveDealProducts(lead.id, draft);
    setBusy(false);
    if (ok) {
      close();
      flash('Products saved · opportunity value ' + moneyExact(totals.subtotal, cur));
    }
  };

  /** The glass calendar for a billing date (dd.mm.yyyy); it can be cleared. */
  const dateField = (label: string, value: string, onChange: (iso: string) => void, testId: string) => (
    <DateRangePicker glass single label={label} value={value ? { from: value, to: value } : null} month={calendarMonth(value)} placeholder="Pick a date" onChange={(r) => onChange(r.from)} onClear={() => onChange('')} testId={testId} />
  );

  return (
    <Modal title={`Add products to opportunity · ${lead.title || lead.company}`} onClose={dismiss} xl testId="deal-products-dialog">
      <Segmented
        label="Products or installments"
        value={tab}
        onChange={setTab}
        testId="deal-products-tabs"
        options={[
          { value: 'products', label: `Products (${draft.lines.length})` },
          { value: 'installments', label: `Installments (${draft.installments.length})` },
        ]}
      />

      {tab === 'products' ? (
        <>
          <div className="pd-head">
            <div className="gs-field pd-label">
              <span>Opportunity currency</span>
              <Dropdown label="Opportunity currency" value={draft.currency} options={currencyOptions(draft.currency)} onChange={(v) => patch((d) => ({ ...d, currency: v }))} width={200} testId="deal-currency" />
            </div>
            <div className="gs-field pd-label">
              <span>Amounts are</span>
              <Dropdown label="Amounts are" value={draft.taxMode} options={TAX_MODES} onChange={(v) => patch((d) => ({ ...d, taxMode: v }))} width={180} testId="deal-tax-mode" />
            </div>
          </div>

          <div className="gs-card pd-card">
            <div className="pd-scroll">
              <div className="pd-grid pd-th" aria-hidden="true">
                <span>Product</span>
                <span>Billing start</span>
                <span className="num">Price</span>
                <span className="num">Quantity</span>
                <span>Discount</span>
                <span className="num">Tax %</span>
                <span className="num">Amount</span>
                <span />
              </div>
              {draft.lines.length === 0 && (
                <div className="gs-table-empty" data-testid="deal-lines-empty">
                  {activeCatalog(s).length ? (
                    'No products on this opportunity yet.'
                  ) : (
                    <>
                      No products in the catalog yet.{' '}
                      <Link
                        to={paths.products}
                        className="pd-link"
                        onClick={(e) => {
                          // Changed currency, tax, discounts or installments are not dropped without asking.
                          if (dirty) {
                            e.preventDefault();
                            setDiscarding('products');
                          } else close();
                        }}
                      >
                        Add them on the Products page
                      </Link>
                    </>
                  )}
                </div>
              )}
              {draft.lines.map((l, i) => {
                const it = s.catalog.find((c) => c.id === l.itemId);
                const t = totals.lines[i]!;
                const bad = lineProblems[i]!;
                const lineError = lineErrors[i];
                return (
                  <div key={l.id} className="pd-line" data-testid="deal-line">
                    <div className="pd-grid">
                      <Dropdown label="Product" value={l.itemId} options={it ? catalogFor(l.itemId) : [{ value: l.itemId, label: 'Removed product' }, ...catalogFor(l.itemId)]} onChange={(v) => pickProduct(l.id, v)} width="100%" testId="line-product" />
                      {dateField('Billing start date', l.start, (start) => patchLine(l.id, { start }), `line-start-${i}`)}
                      <input className="gs-input s num" inputMode="decimal" aria-label="Price" aria-invalid={!!bad.price || undefined} value={l.price} onChange={(e) => patchLine(l.id, { price: e.target.value })} />
                      <input className="gs-input s num" inputMode="decimal" aria-label="Quantity" aria-invalid={!!bad.qty || undefined} title={it?.unit || undefined} value={l.qty} onChange={(e) => patchLine(l.id, { qty: e.target.value })} />
                      <span className="pd-disc">
                        <input className="gs-input s num" inputMode="decimal" aria-label="Discount" aria-invalid={!!bad.discount || undefined} value={l.discount} onChange={(e) => patchLine(l.id, { discount: e.target.value })} />
                        <Segmented label="Discount type" value={l.discountKind} options={kinds} onChange={(v) => patchLine(l.id, { discountKind: v })} />
                      </span>
                      <input className="gs-input s num" inputMode="decimal" aria-label="Tax %" aria-invalid={!!bad.vat || undefined} value={l.vat} disabled={draft.taxMode === 'none'} onChange={(e) => patchLine(l.id, { vat: e.target.value })} />
                      <span className="pd-amount" data-testid="line-amount">
                        {fmt(t.perCycle)}
                      </span>
                      <RemoveX label="Remove product" onClick={() => patch((d) => ({ ...d, lines: d.lines.filter((x) => x.id !== l.id) }))} />
                    </div>
                    {lineError && (
                      <span className="gs-error" role="alert" data-testid="line-error">
                        {lineError}
                      </span>
                    )}
                    <div className="pd-meta">
                      <button type="button" className="gs-btn small" data-testid="line-billing" aria-expanded={billingOpen === l.id} onClick={() => setBillingOpen(billingOpen === l.id ? null : l.id)}>
                        {billingText(l.frequency, l.cycles)}
                        <Icon name="pencil" size={12} />
                      </button>
                      <input className="gs-input s pd-desc" aria-label="Description" placeholder="Description" value={l.description} maxLength={2000} onChange={(e) => patchLine(l.id, { description: e.target.value })} />
                      <span className="gs-sub pd-tcv">
                        TCV <b>{fmt(t.tcv)}</b>
                      </span>
                    </div>
                    {billingOpen === l.id && (
                      <div className="pd-billbox" data-testid="line-billing-box">
                        <BillingFields glass idPrefix={'line-' + l.id} frequency={l.frequency} cycles={l.cycles} onChange={(frequency, cycles) => patchLine(l.id, { frequency, cycles })} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="pd-add">
              <button type="button" className="gs-btn small" data-testid="add-line" onClick={addLine}>
                <Icon name="plus" size={13} />
                Add product
              </button>
            </div>
          </div>

          <div className="pd-bottom">
            <div className="pd-discounts">
              <span className="gs-field">
                <b>Additional discounts</b>
                <span className="gs-sub">Apply to one-time products only.</span>
              </span>
              {draft.discounts.map((x, i) => {
                const discountError = discountErrors[i];
                return (
                  <div key={x.id} className="pd-drow-wrap">
                    <div data-testid="deal-discount" className="pd-drow">
                      <input className="gs-input s" aria-label="Discount name" placeholder="For example: Loyalty" value={x.label} maxLength={100} onChange={(e) => patchDiscount(x.id, { label: e.target.value })} />
                      <input className="gs-input s num" inputMode="decimal" aria-label="Discount value" aria-invalid={!!discountError || undefined} value={x.value} onChange={(e) => patchDiscount(x.id, { value: e.target.value })} />
                      <Segmented label="Discount kind" value={x.kind} options={kinds} onChange={(v) => patchDiscount(x.id, { kind: v })} />
                      <RemoveX label="Remove discount" onClick={() => patch((d) => ({ ...d, discounts: d.discounts.filter((y) => y.id !== x.id) }))} />
                    </div>
                    {discountError && (
                      <span className="gs-error" role="alert" data-testid="discount-error">
                        {discountError}
                      </span>
                    )}
                  </div>
                );
              })}
              <span>
                <button type="button" className="gs-btn small" data-testid="add-discount" onClick={() => patch((d) => ({ ...d, discounts: [...d.discounts, { id: newId(), label: '', kind: 'percent', value: '' }] }))}>
                  <Icon name="plus" size={13} />
                  Add discount
                </button>
              </span>
            </div>
            <DealSummary totals={totals} fmt={fmt} taxMode={draft.taxMode} error={valueError} />
          </div>
        </>
      ) : (
        <div className="pd-inst">
          {recurring ? (
            <div className="pd-note" data-testid="installments-blocked">
              Installments are for opportunities with one-time products only. This opportunity has recurring products: they are billed on their own schedule.
            </div>
          ) : (
            <span className="gs-sub">Split the one-time products into dated payments. With installments, the opportunity can't have recurring products.</span>
          )}
          {draft.installments.length > 0 && (
            <div className="gs-card pd-card">
              <div className="pd-scroll">
                <div className="pd-igrid pd-th" aria-hidden="true">
                  <span>Description</span>
                  <span>Billing date</span>
                  <span className="num">Amount</span>
                  <span />
                </div>
                {draft.installments.map((x, i) => (
                  <div key={x.id} className="pd-line">
                    <div data-testid="installment" className="pd-igrid">
                      <input className="gs-input s" aria-label="Installment description" placeholder={`Installment ${i + 1}`} value={x.description} maxLength={200} onChange={(e) => patchInstallment(x.id, { description: e.target.value })} />
                      {dateField('Billing date', x.date, (date) => patchInstallment(x.id, { date }), `installment-date-${i}`)}
                      <input className="gs-input s num" inputMode="decimal" aria-label="Installment amount" aria-invalid={!!installmentErrors[i] || undefined} value={x.amount} onChange={(e) => patchInstallment(x.id, { amount: e.target.value })} />
                      <RemoveX label="Remove installment" onClick={() => patch((d) => ({ ...d, installments: d.installments.filter((y) => y.id !== x.id) }))} />
                    </div>
                    {installmentErrors[i] && (
                      <span className="gs-error" role="alert" data-testid="installment-error">
                        {installmentErrors[i]}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="pd-ifoot">
            <button
              type="button"
              className="gs-btn small"
              data-testid="add-installment"
              disabled={recurring}
              onClick={() => {
                const left = Math.max(0, Math.round((totals.oneTimeTotal - installmentSum) * 100) / 100);
                patch((d) => ({ ...d, installments: [...d.installments, { id: newId(), description: '', date: d.installments.at(-1)?.date || defaultStart(lead), amount: left }] }));
              }}
            >
              <Icon name="plus" size={13} />
              Add installment
            </button>
            {draft.installments.length > 0 && (
              <div className="pd-isum">
                Total installments <b>{fmt(installmentSum)}</b> of {fmt(totals.oneTimeTotal)}
                {mismatch && (
                  <span className="pd-warn" role="status" data-testid="installments-mismatch">
                    The installments add up to {fmt(installmentSum)}, but the one-time products come to {fmt(totals.oneTimeTotal)} with tax.
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {error && (
        <span className="gs-error" role="alert" data-testid="deal-products-error">
          {error}
        </span>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" data-testid="deal-products-cancel" onClick={close}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" data-testid="deal-products-save" disabled={busy} onClick={() => void submit()}>
          {busy ? 'Saving' : 'Save'}
        </button>
      </div>
      {discarding && (
        <Confirm
          title="Discard these changes?"
          text="The products, discounts and installments you changed here are not saved."
          confirmLabel="Discard"
          onConfirm={() => {
            close();
            if (discarding === 'products') navigate(paths.products);
          }}
          onCancel={() => setDiscarding(false)}
          testId="deal-products-discard"
        />
      )}
    </Modal>
  );
}

function DealSummary({ totals, fmt, taxMode, error }: { totals: ReturnType<typeof dealTotals>; fmt: (n: number) => string; taxMode: DealProductsDraft['taxMode']; error: string }) {
  const row = (label: string, value: string, strong = false, testId?: string) => (
    <span className={'pd-srow' + (strong ? ' strong' : '')}>
      <span>{label}</span>
      <span data-testid={testId}>{value}</span>
    </span>
  );
  return (
    <div className="pd-summary" data-testid="deal-products-summary">
      <b>Summary</b>
      {totals.discount > 0 && row('Discounts', '−' + fmt(totals.discount))}
      {row('Subtotal excluding tax', fmt(totals.subtotal), false, 'summary-subtotal')}
      {taxMode !== 'none' && row('Tax', fmt(totals.tax))}
      {row('Total with tax', fmt(totals.total), true, 'summary-total')}
      {error && (
        <span className="gs-error" role="alert" data-testid="summary-error">
          {error}
        </span>
      )}
      {totals.mrr > 0 && <span className="gs-sub">MRR {fmt(totals.mrr)} · ARR {fmt(totals.arr)} · ACV {fmt(totals.acv)}</span>}
    </div>
  );
}
