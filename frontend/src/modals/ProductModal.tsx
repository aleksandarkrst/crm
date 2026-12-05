import { useState, type ReactNode } from 'react';
import { Confirm, Modal, Segmented } from '../screens/settings/parts';
import { FREQUENCIES } from '../store/dealMath';
import { deleteBlocker, opportunitiesWith, priceProblem, vatProblem } from '../store/productList';
import { curOf, currencySymbol } from '../store/selectors';
import { type ProductDraft, useStore } from '../store/store';
import type { BillingFrequency } from '../store/types';

/** The billing choices of the board (One time, Monthly, Yearly); a product billed weekly or quarterly also shows its own. */
const BOARD_BILLING: BillingFrequency[] = ['one_time', 'monthly', 'annually'];
const billingLabel = (f: BillingFrequency) => (f === 'annually' ? 'Yearly' : (FREQUENCIES.find((x) => x.value === f)?.label ?? f));

/**
 * New product and Edit product (CD-539, board C-Products), in the glass design: Name, Price excl. VAT
 * in the workspace currency, VAT % (every product has its own, Aleksandar 28 Nov), Billing as a
 * segmented control and, when it recurs, how long; then optional Unit and Description. Errors show
 * under the fields after a try. A product keeps its default quantity, which the dialog doesn't show.
 * Editing adds a red "Archive product" for owners and admins: the product leaves the catalog and the
 * product pickers and stays on the opportunities that have it. An archived product offers Unarchive
 * and "Delete product", which works only while no opportunity has it; otherwise its confirm says why
 * (Aleksandar, CD-539 local check; the API holds the same rule). Escape, the scrim and × ask before
 * dropping what was typed; Cancel doesn't.
 */
export function ProductModal() {
  const { s, set, flash, saveProduct, setProductArchived, deleteProduct, canDelete } = useStore();
  const editing = s.catalog.find((c) => c.id === s.productEditId) ?? null;
  const start: ProductDraft = editing
    ? { name: editing.name, description: editing.description, unit: editing.unit, price: String(editing.price), qty: String(editing.qty), vat: String(editing.vat), frequency: editing.frequency, cycles: editing.cycles }
    : { name: '', description: '', unit: '', price: '', qty: '1', vat: '20', frequency: 'one_time', cycles: null };
  const [p, setP] = useState<ProductDraft>(start);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const close = () => set({ productOpen: false, productEditId: null });
  const changed = (Object.keys(start) as (keyof ProductDraft)[]).some((k) => String(start[k] ?? '') !== String(p[k] ?? ''));
  const dismiss = () => {
    if (changed) setDiscarding(true);
    else close();
  };
  const edit = (k: 'name' | 'description' | 'unit' | 'price' | 'vat') => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setP((x) => ({ ...x, [k]: e.target.value }));

  const symbol = currencySymbol(curOf(s));
  const problems = { name: p.name.trim() ? '' : 'Give the product a name.', price: priceProblem(p.price), vat: vatProblem(p.vat) };
  const shown = (k: keyof typeof problems) => (tried ? problems[k] : '');
  const recurring = p.frequency !== 'one_time';
  const billing = BOARD_BILLING.includes(p.frequency) ? BOARD_BILLING : [...BOARD_BILLING.slice(0, 1), p.frequency, ...BOARD_BILLING.slice(1)];

  const submit = async () => {
    if (busy) return;
    if (Object.values(problems).some(Boolean)) return setTried(true);
    setBusy(true);
    const ok = await saveProduct(editing?.id ?? null, { ...p, name: p.name.trim(), price: p.price.replace(/,/g, ''), vat: p.vat.replace(/,/g, '') });
    setBusy(false);
    if (!ok) return;
    close();
    flash(editing ? 'Product saved.' : 'Product created.');
  };
  // One request at a time: Save, Archive, Unarchive and Delete wait while another is on its way.
  const archive = async (archived: boolean) => {
    if (!editing || busy) return;
    setArchiving(false);
    setBusy(true);
    const ok = await setProductArchived(editing.id, archived);
    setBusy(false);
    if (!ok) return;
    // Archiving sends only that; with unsaved edits the dialog stays open so they can still be saved.
    if (!changed) close();
    flash(archived ? 'Product archived.' : 'Product is back in the catalog.');
  };
  // An archived product can be deleted only while no opportunity has it (Aleksandar, CD-539 local check).
  const blocker = editing?.archived ? deleteBlocker(editing.name, opportunitiesWith(s.dealLines, editing.id)) : '';
  const remove = async () => {
    if (!editing || blocker || busy) return;
    setDeleting(false);
    setBusy(true);
    const ok = await deleteProduct(editing.id);
    setBusy(false);
    if (ok) {
      close();
      flash('Product deleted.');
    }
  };
  const onEnter = (e: React.KeyboardEvent) => e.key === 'Enter' && void submit();

  return (
    <Modal title={editing ? 'Edit product' : 'New product'} onClose={dismiss} wide testId="product-dialog">
      <Field label="Name" required error={shown('name')}>
        <input className="gs-input" data-testid="product-name" autoFocus={!editing} placeholder="For example: Training day" maxLength={200} value={p.name} aria-invalid={!!shown('name')} onChange={edit('name')} onKeyDown={onEnter} />
      </Field>
      <div className="td-dialog-row kn-row">
        <Field label={`Price excl. VAT, ${symbol}`} required error={shown('price')}>
          <input className="gs-input" data-testid="product-price-input" inputMode="decimal" placeholder="0" value={p.price} aria-invalid={!!shown('price')} onChange={edit('price')} onKeyDown={onEnter} />
        </Field>
        <Field label="VAT %" required error={shown('vat')}>
          <input className="gs-input" data-testid="product-vat" inputMode="decimal" placeholder="20" value={p.vat} aria-invalid={!!shown('vat')} onChange={edit('vat')} onKeyDown={onEnter} />
        </Field>
      </div>
      <Field label="Billing" div>
        <Segmented
          label="Billing"
          value={p.frequency}
          options={billing.map((f) => ({ value: f, label: billingLabel(f), testId: 'product-billing-' + f }))}
          onChange={(frequency) => setP((x) => ({ ...x, frequency, cycles: frequency === 'one_time' ? null : x.cycles }))}
          testId="product-billing"
        />
      </Field>
      {recurring && (
        <Field label="Billed" div>
          <span className="pr-cycles">
            <Segmented
              label="Billed"
              value={p.cycles === null ? 'renew' : 'fixed'}
              options={[
                { value: 'renew', label: 'Until canceled', testId: 'product-cycles-renew' },
                { value: 'fixed', label: 'A fixed number of times', testId: 'product-cycles-fixed' },
              ]}
              onChange={(v) => setP((x) => ({ ...x, cycles: v === 'renew' ? null : (x.cycles ?? 12) }))}
            />
            {p.cycles !== null && <CyclesInput cycles={p.cycles} onChange={(cycles) => setP((x) => ({ ...x, cycles }))} />}
          </span>
        </Field>
      )}
      <Field label="Unit (optional)">
        <input className="gs-input pr-unit-field" data-testid="product-unit" placeholder="For example: day" maxLength={40} value={p.unit} onChange={edit('unit')} onKeyDown={onEnter} />
      </Field>
      <Field label="Description (optional)">
        <textarea className="gs-input" data-testid="product-description" rows={2} maxLength={2000} placeholder="What the customer gets" value={p.description} onChange={edit('description')} />
      </Field>
      <div className="gs-sheet-actions">
        {editing && canDelete && !editing.archived && (
          <button type="button" className="gs-btn text-red" data-testid="product-archive" disabled={busy} onClick={() => setArchiving(true)}>
            Archive product
          </button>
        )}
        {editing && canDelete && editing.archived && (
          <>
            <button type="button" className="gs-btn text-red" data-testid="product-delete" disabled={busy} onClick={() => setDeleting(true)}>
              Delete product
            </button>
            <button type="button" className="gs-btn" data-testid="product-unarchive" disabled={busy} onClick={() => void archive(false)}>
              Unarchive
            </button>
          </>
        )}
        <span className="grow" />
        <button type="button" className="gs-btn" onClick={close}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" data-testid="product-save" disabled={busy} onClick={() => void submit()}>
          {busy ? 'Saving…' : editing ? 'Save' : 'Create product'}
        </button>
      </div>
      {discarding && <Confirm title={editing ? 'Discard your changes?' : 'Discard this product?'} text="What you entered here is not saved." confirmLabel="Discard" onConfirm={close} onCancel={() => setDiscarding(false)} testId="product-discard" />}
      {archiving && editing && (
        <Confirm
          title={`Archive ${editing.name}?`}
          text="It leaves the catalog and can't be added to opportunities any more. Opportunities that already have it keep it."
          confirmLabel="Archive product"
          icon="archive"
          onConfirm={() => void archive(true)}
          onCancel={() => setArchiving(false)}
          testId="product-archive-confirm"
        />
      )}
      {deleting && editing && (
        <Confirm
          title={blocker ? `${editing.name} can't be deleted` : `Delete ${editing.name}?`}
          text={blocker || 'It is removed for good. No opportunity has it.'}
          confirmLabel="Delete product"
          blocked={!!blocker}
          onConfirm={() => void remove()}
          onCancel={() => setDeleting(false)}
          testId="product-delete-confirm"
        />
      )}
    </Modal>
  );
}

/** How many times a recurring product is billed: digits only while typing, 1 to 1000 once left. */
function CyclesInput({ cycles, onChange }: { cycles: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(cycles));
  const clamp = (raw: string) => Math.min(1000, Math.max(1, Number(raw) || 1));
  return (
    <input
      className="gs-input pr-cycles-n"
      aria-label="Number of billing cycles"
      data-testid="product-cycles"
      inputMode="numeric"
      value={text}
      onChange={(e) => {
        const digits = e.target.value.replace(/[^0-9]/g, '');
        setText(digits);
        if (digits) onChange(clamp(digits));
      }}
      onBlur={() => {
        const n = clamp(text);
        setText(String(n));
        onChange(n);
      }}
    />
  );
}

/** A label over its field, a red asterisk when it is required and the error under it. `div` for a control that is a button of its own. */
function Field({ label, required, error, div, children }: { label: string; required?: boolean; error?: string; div?: boolean; children: ReactNode }) {
  const body = (
    <>
      <span>
        {label}
        {required && (
          <span className="gs-req" aria-hidden="true">
            *
          </span>
        )}
      </span>
      {children}
      {error && (
        <span className="gs-error" role="alert" data-testid="field-error">
          {error}
        </span>
      )}
    </>
  );
  return div ? <div className={'gs-label' + (error ? ' kn-bad' : '')}>{body}</div> : <label className="gs-label">{body}</label>;
}
