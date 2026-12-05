import { useState } from 'react';
import { Dropdown, Segmented } from '../screens/settings/parts';
import { FREQUENCIES } from '../store/dealMath';
import { clampCycles as clamp, cyclesText } from '../store/opportunityTabs';
import type { BillingFrequency } from '../store/types';

/**
 * The number of billing cycles as text: digits only while typing (so "12" can be retyped as "24"), 1 to
 * 1000 once left. Cycles changed from outside (another product picked on the line) show here at once.
 */
function CyclesInput({ cycles, onChange }: { cycles: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(cycles));
  const [shown, setShown] = useState(cycles);
  if (cycles !== shown) {
    setShown(cycles);
    setText(cyclesText(text, cycles));
  }
  return (
    <input
      className="gs-input s pd-cycles"
      aria-label="Number of billing cycles"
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

/**
 * Billing frequency and, for recurring billing, how long it runs (CD-83): "Renew until canceled"
 * or a fixed number of billing cycles. Used by the product dialog and the deal's products dialog.
 * `glass` (CD-557, the opportunity's Add products dialog): a glass dropdown and a segmented choice, no native controls.
 */
export function BillingFields({ frequency, cycles, onChange, idPrefix, glass }: { frequency: BillingFrequency; cycles: number | null; onChange: (frequency: BillingFrequency, cycles: number | null) => void; idPrefix: string; glass?: boolean }) {
  const recurring = frequency !== 'one_time';
  if (glass)
    return (
      <div className="pd-billing">
        <div className="gs-field pd-label">
          <span>Billing frequency</span>
          <Dropdown label="Billing frequency" value={frequency} options={FREQUENCIES} onChange={(f) => onChange(f, f === 'one_time' ? null : cycles)} width="100%" testId={idPrefix + '-frequency'} />
        </div>
        {recurring && (
          <div className="gs-field pd-label">
            <span>Billing cycles</span>
            <Segmented
              label="Billing cycles"
              value={cycles === null ? 'renew' : 'fixed'}
              options={[
                { value: 'renew', label: 'Renew until canceled' },
                { value: 'fixed', label: 'Fixed number', testId: idPrefix + '-fixed' },
              ]}
              onChange={(v) => onChange(frequency, v === 'renew' ? null : (cycles ?? 12))}
            />
            {cycles !== null && <CyclesInput cycles={cycles} onChange={(n) => onChange(frequency, n)} />}
          </div>
        )}
      </div>
    );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <label className="form-label">
        Billing frequency
        <select className="form-input" value={frequency} onChange={(e) => onChange(e.target.value as BillingFrequency, e.target.value === 'one_time' ? null : cycles)}>
          {FREQUENCIES.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
      {recurring && (
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <legend className="form-label" style={{ padding: 0, marginBottom: 6 }}>
            Billing cycles
          </legend>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input type="radio" name={idPrefix + '-cycles'} checked={cycles === null} onChange={() => onChange(frequency, null)} />
            Renew until canceled
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, flexWrap: 'wrap' }}>
            <input type="radio" name={idPrefix + '-cycles'} checked={cycles !== null} onChange={() => onChange(frequency, cycles ?? 12)} />
            Fixed number of billing cycles
            {cycles !== null && (
              <input
                className="form-input"
                aria-label="Number of billing cycles"
                type="number"
                min={1}
                max={1000}
                value={cycles}
                onChange={(e) => onChange(frequency, Math.min(1000, Math.max(1, Math.round(Number(e.target.value)) || 1)))}
                style={{ width: 90, padding: '6px 9px' }}
              />
            )}
          </label>
        </fieldset>
      )}
    </div>
  );
}
