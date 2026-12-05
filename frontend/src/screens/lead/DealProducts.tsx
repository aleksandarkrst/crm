import { useState } from 'react';
import { Icon } from '../../components/icons';
import { billingText, dealTotals, MAX_DEAL_VALUE } from '../../store/dealMath';
import { discountText, lineNumberInput, productsTableMessage, vatRows } from '../../store/opportunityTabs';
import { curOf, EMPTY, isoLabel, itemById, linesOf, moneyExact, num, totalsOf } from '../../store/selectors';
import { useStore } from '../../store/store';
import type { DealLine, Lead } from '../../store/types';
import { RemoveX } from '../settings/parts';

type Kind = 'qty' | 'price';

/**
 * A quantity or price cell: edited in place, saved on Enter or when it loses the focus. A value that
 * can't be saved (not a number, out of range, or a total the opportunity can't hold) is kept as
 * typed, the table says why, and Escape puts the saved value back.
 */
function NumberCell({ kind, line, label, check, save, onError }: { kind: Kind; line: DealLine; label: string; check: (v: number) => string; save: (patch: Partial<Pick<DealLine, Kind>>) => Promise<boolean>; onError: (msg: string) => void }) {
  const saved = num(line[kind]);
  const [draft, setDraft] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const fail = (msg: string) => {
    setBad(!!msg);
    onError(msg);
  };
  const commit = () => {
    if (draft === null) return;
    const parsed = lineNumberInput(kind, draft);
    if (!parsed.ok) return fail(parsed.error);
    fail('');
    // The same number ("1800.50" for 1800.5) isn't saved again.
    if (parsed.value === saved) return setDraft(null);
    const tooBig = check(parsed.value);
    if (tooBig) return fail(tooBig);
    const sent = draft;
    // The cell shows the saved value once the products come back, unless something new was typed meanwhile.
    void save({ [kind]: parsed.value }).finally(() => setDraft((d) => (d === sent ? null : d)));
  };
  return (
    <input
      className={'gs-input s op-pcell' + (kind === 'qty' ? ' qty' : '')}
      inputMode="decimal"
      aria-label={label}
      aria-invalid={bad || undefined}
      value={draft ?? String(saved)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape' && draft !== null) {
          e.stopPropagation();
          setDraft(null);
          fail('');
        }
      }}
    />
  );
}

/**
 * The Products tab (CD-83; the redesign, CD-557, board C-Opportunity): what the opportunity sells,
 * one row per product with its quantity and price edited in place, its discount, its amount without
 * VAT (before the opportunity's own discount) and billing; then the totals: the opportunity discount
 * when there is one, the amount without VAT (the opportunity's value, which follows the products),
 * the VAT per rate (tax is set per line) and the contract value with VAT. "Add product" opens the
 * products dialog (tax mode, discounts, billing, installments).
 */
export function DealProducts({ lead }: { lead: Lead }) {
  const { s, openDealProducts, removeDealLine, setDealLine } = useStore();
  // Each cell's message, by line and field; the first one of a line still listed shows under the table.
  const [errors, setErrors] = useState<Record<string, string>>({});
  const lines = linesOf(s, lead);
  const totals = totalsOf(s, lead);
  // The lines' own amounts, before the discount on the whole opportunity.
  const gross = dealTotals(lines, lead.taxMode, []);
  const cur = curOf(s, lead);
  const fmt = (n: number) => moneyExact(n, cur);
  const installments = lead.installments;
  const dates = installments.map((i) => i.date).filter(Boolean).sort();
  const vats = vatRows(
    lines,
    totals.lines.map((t) => t.tcv - t.net),
    lead.taxMode,
  );
  const discount = Math.round((gross.subtotal - totals.subtotal) * 100) / 100;
  const installmentSum = installments.reduce((a, x) => a + num(x.amount), 0);
  const mismatch = installments.length > 0 && Math.abs(installmentSum - totals.oneTimeTotal) >= 0.01;
  const message = productsTableMessage(
    errors,
    lines.map((l) => l.id),
  );
  const setError = (key: string) => (msg: string) => setErrors((e) => ({ ...e, [key]: msg }));
  // A change that would pass what an opportunity can hold is refused here, with the dialog's message.
  const checkFor = (line: DealLine, kind: Kind) => (v: number) =>
    dealTotals(
      lines.map((l) => (l.id === line.id ? { ...l, [kind]: v } : l)),
      lead.taxMode,
      lead.discounts,
    ).subtotal > MAX_DEAL_VALUE
      ? `The opportunity value can be at most ${MAX_DEAL_VALUE.toLocaleString('en-US', { minimumFractionDigits: 2 })}. Lower a price or a quantity.`
      : '';

  return (
    <div className="gs-glass cp-card op-products" data-testid="deal-products">
      {lines.length === 0 ? (
        <div className="cp-empty op-pempty">No products yet. Add one and the opportunity's value follows them.</div>
      ) : (
        <div className="gs-table op-ptable">
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th className="num">Qty</th>
                <th className="num">Price</th>
                <th className="num">Discount</th>
                <th className="num">Amount excl. VAT</th>
                <th>Billing</th>
                <th aria-label="Remove" />
              </tr>
            </thead>
            <tbody>
              {lines.map((ln, i) => {
                const it = itemById(s, ln.itemId);
                return (
                  <tr key={ln.id} data-testid="deal-product">
                    <td>
                      <span className="op-pname">
                        <b>{it.name}</b>
                        {ln.description.trim() && <span className="cp-sub">{ln.description}</span>}
                      </span>
                    </td>
                    <td className="num">
                      <NumberCell kind="qty" line={ln} label={`Quantity of ${it.name}`} check={checkFor(ln, 'qty')} save={(p) => setDealLine(lead.id, ln.id, p)} onError={setError(ln.id + ':qty')} />
                    </td>
                    <td className="num">
                      <NumberCell kind="price" line={ln} label={`Price of ${it.name}`} check={checkFor(ln, 'price')} save={(p) => setDealLine(lead.id, ln.id, p)} onError={setError(ln.id + ':price')} />
                    </td>
                    <td className="num">{discountText(ln, fmt)}</td>
                    <td className="num op-pamount">{fmt(gross.lines[i]!.net)}</td>
                    <td>
                      <span className="cp-sub">{billingText(ln.frequency, ln.cycles)}</span>
                    </td>
                    <td>
                      <RemoveX label={`Remove ${it.name}`} onClick={() => void removeDealLine(lead.id, ln.id, it.name)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="cp-row op-pfoot">
        <button type="button" className="gs-btn small" data-testid="add-product" onClick={() => openDealProducts(lead.id)}>
          <Icon name="plus" size={13} />
          Add product
        </button>
        {message && (
          <span className="gs-error" role="alert" data-testid="product-error">
            {message}
          </span>
        )}
      </div>
      {installments.length > 0 && (
        <div data-testid="deal-installments" className="op-pinst">
          <span className="cp-sub">Installments</span>
          <b>{installments.length}</b>
          <span className="cp-sub">Total installments value</span>
          <b>{fmt(installmentSum)}</b>
          <span className="cp-sub">Start date</span>
          <b>{dates[0] ? isoLabel(dates[0]) : EMPTY}</b>
          <span className="cp-sub">End date</span>
          <b>{dates.at(-1) ? isoLabel(dates.at(-1)!) : EMPTY}</b>
          {mismatch && (
            <span className="gs-error op-pinst-warn" data-testid="installments-off">
              The installments no longer add up to {fmt(totals.oneTimeTotal)}. Fix them in Add product.
            </span>
          )}
        </div>
      )}
      {lines.length > 0 && (
        <div className="op-ptotals" data-testid="deal-totals">
          {discount > 0 && (
            <>
              <span>
                <span className="cp-sub">Products excl. VAT</span>
                <span>{fmt(gross.subtotal)}</span>
              </span>
              <span>
                <span className="cp-sub">Opportunity discount</span>
                <span>−{fmt(discount)}</span>
              </span>
            </>
          )}
          <span>
            <span className="cp-sub">Amount excl. VAT</span>
            <b data-testid="total-excl">{fmt(totals.subtotal)}</b>
          </span>
          {vats.map((v) => (
            <span key={v.label}>
              <span className="cp-sub">{v.label}</span>
              <span data-testid="total-vat">{fmt(v.amount)}</span>
            </span>
          ))}
          <span className="op-ptcv">
            <b>{lead.taxMode === 'none' ? 'Total contract value' : 'Total contract value incl. VAT'}</b>
            <b data-testid="total-incl">{fmt(totals.total)}</b>
          </span>
        </div>
      )}
    </div>
  );
}
