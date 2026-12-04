import { useState } from 'react';
import { Icon } from '../../components/icons';
import { billingText } from '../../store/dealMath';
import { discountText, lineNumberInput, vatLabel } from '../../store/opportunityTabs';
import { curOf, EMPTY, isoLabel, itemById, linesOf, moneyExact, num, totalsOf } from '../../store/selectors';
import { useStore } from '../../store/store';
import type { DealLine, Lead } from '../../store/types';
import { RemoveX } from '../settings/parts';

/**
 * A quantity or price cell: edited in place, saved on Enter or when it loses the focus. Text that
 * isn't a number is not saved; the table says why (the board's message) and the cell stays as typed
 * until it is fixed, or Escape puts the saved value back.
 */
function NumberCell({ leadId, kind, line, label, onError }: { leadId: string; kind: 'qty' | 'price'; line: DealLine; label: string; onError: (msg: string) => void }) {
  const { setDealLine } = useStore();
  const saved = String(num(line[kind]));
  const [draft, setDraft] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const shown = draft ?? saved;
  const commit = () => {
    if (draft === null || draft.trim() === saved) return setDraft(null);
    const parsed = lineNumberInput(kind, draft);
    if (!parsed.ok) {
      setBad(true);
      return onError(parsed.error);
    }
    setBad(false);
    onError('');
    // The cell shows the saved value once the products come back from the API.
    void setDealLine(leadId, line.id, { [kind]: parsed.value }).finally(() => setDraft(null));
  };
  return (
    <input
      className={'gs-input s op-pcell' + (kind === 'qty' ? ' qty' : '')}
      inputMode="decimal"
      aria-label={label}
      aria-invalid={bad || undefined}
      value={shown}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape' && draft !== null) {
          e.stopPropagation();
          setDraft(null);
          setBad(false);
          onError('');
        }
      }}
    />
  );
}

/**
 * The Products tab (CD-83; the redesign, CD-557, board C-Opportunity): what the opportunity sells,
 * one row per product with its quantity and price edited in place, its discount, amount without VAT
 * and billing; then the totals without VAT, the VAT (its rate when every line has the same one) and
 * the contract value with VAT. The opportunity's value is the total without VAT, and follows the
 * products. "Add product" opens the products dialog (tax mode, discounts, billing, installments).
 */
export function DealProducts({ lead }: { lead: Lead }) {
  const { s, openDealProducts, removeDealLine } = useStore();
  const [error, setError] = useState('');
  const lines = linesOf(s, lead);
  const totals = totalsOf(s, lead);
  const cur = curOf(s, lead);
  const fmt = (n: number) => moneyExact(n, cur);
  const installments = lead.installments;
  const dates = installments.map((i) => i.date).filter(Boolean).sort();
  const vat = vatLabel(lines, lead.taxMode);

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
                const t = totals.lines[i]!;
                return (
                  <tr key={ln.id} data-testid="deal-product">
                    <td>
                      <span className="op-pname">
                        <b>{it.name}</b>
                        {ln.description.trim() && <span className="cp-sub">{ln.description}</span>}
                      </span>
                    </td>
                    <td className="num">
                      <NumberCell leadId={lead.id} kind="qty" line={ln} label={`Quantity of ${it.name}`} onError={setError} />
                    </td>
                    <td className="num">
                      <NumberCell leadId={lead.id} kind="price" line={ln} label={`Price of ${it.name}`} onError={setError} />
                    </td>
                    <td className="num">{discountText(ln, fmt)}</td>
                    <td className="num op-pamount">{fmt(t.net)}</td>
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
        {error && (
          <span className="gs-error" role="alert" data-testid="product-error">
            {error}
          </span>
        )}
      </div>
      {installments.length > 0 && (
        <div data-testid="deal-installments" className="op-pinst">
          <span className="cp-sub">Installments</span>
          <b>{installments.length}</b>
          <span className="cp-sub">Total installments value</span>
          <b>{fmt(installments.reduce((a, x) => a + num(x.amount), 0))}</b>
          <span className="cp-sub">Start date</span>
          <b>{dates[0] ? isoLabel(dates[0]) : EMPTY}</b>
          <span className="cp-sub">End date</span>
          <b>{dates.at(-1) ? isoLabel(dates.at(-1)!) : EMPTY}</b>
        </div>
      )}
      {lines.length > 0 && (
        <div className="op-ptotals" data-testid="deal-totals">
          {totals.discount > 0 && (
            <span>
              <span className="cp-sub">Opportunity discount</span>
              <span>−{fmt(totals.discount)}</span>
            </span>
          )}
          <span>
            <span className="cp-sub">Amount excl. VAT</span>
            <b data-testid="total-excl">{fmt(totals.subtotal)}</b>
          </span>
          {vat && (
            <span>
              <span className="cp-sub">{vat}</span>
              <span data-testid="total-vat">{fmt(totals.tax)}</span>
            </span>
          )}
          <span className="op-ptcv">
            <b>Total contract value incl. VAT</b>
            <b data-testid="total-incl">{fmt(totals.total)}</b>
          </span>
        </div>
      )}
    </div>
  );
}
