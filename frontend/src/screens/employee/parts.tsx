import { createContext, type ReactNode, useContext } from 'react';
import { DateRangePicker } from '../../components/DateRangePicker';
import type { EmployeeField } from '../../lib/api';
import type { Draft } from '../../store/cardDraft';
import { Dropdown } from '../settings/parts';

/**
 * Building blocks of the Person page (CD-140; glass since CD-589, boards HRM-Person*): a glass section
 * card whose fields are inputs wherever the caller may change them (CD-225: one draft for the whole
 * page, one Save in the header), the label and value rows (`emr-row`: a 128 px label beside the value,
 * the label above it on phones), labels and date formatting. Styles in `styles/employees.css`.
 */

/** "3 Oct 2026" for `yyyy-mm-dd`. */
export function dateLabel(date: string | null | undefined): string {
  if (!date) return '';
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** Today in this browser, `yyyy-mm-dd`. */
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Field names as the page and its history show them. */
export const FIELD_LABEL: Record<string, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  workEmail: 'Work email',
  jobTitle: 'Job title',
  workPhone: 'Work phone',
  workLocation: 'Work location',
  employeeNumber: 'Employee number',
  employmentStartDate: 'Start date',
  employmentType: 'Employment type',
  weeklyHours: 'Weekly hours',
  timesheetRequired: 'Timesheet required',
  attendanceTracked: 'Attendance tracked',
  workType: 'Work type',
  employmentEndDate: 'Employment end date',
  deactivatedAt: 'Deactivated',
  leavingReason: 'Reason for leaving',
  // The unit is called Team since CD-589 (the Team picker).
  unitId: 'Team',
  departmentId: 'Department',
  teamId: 'Team',
  managerId: 'Manager',
  userId: 'Account',
  dateOfBirth: 'Date of birth',
  privateEmail: 'Private email',
  privatePhone: 'Private phone',
  addressStreet: 'Street',
  addressPostalCode: 'Postal code',
  addressCity: 'City',
  addressCountry: 'Country',
  emergencyContactName: 'Emergency contact',
  emergencyContactPhone: 'Emergency phone',
  spouse: 'Spouse',
  children: 'Children',
  pets: 'Pets',
  iban: 'IBAN',
  bankName: 'Bank',
  fxSameAsIban: 'Foreign currency account same as IBAN',
  fxIban: 'Foreign currency IBAN',
  swiftBic: 'SWIFT/BIC',
  fxBankName: 'Foreign currency bank',
  fxBankAddress: "Foreign currency bank's address",
};

/** A label and its value (or editor) in a section card. */
export function Row({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="emr-row" data-testid={testId}>
      <span className="emr-k">{label}</span>
      <span className="emr-v">{children}</span>
    </div>
  );
}

/** A line under a field, in the value's column (the Team hint, what saving will change). */
export function Hint({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className="emr-row">
      <span aria-hidden="true" />
      <span className="tp-hint" data-testid={testId}>
        {children}
      </span>
    </div>
  );
}

/** A value, or a muted dash when there is none. */
export function Val({ v, hint }: { v: ReactNode; hint?: string }) {
  if (v === null || v === undefined || v === '') return <span className="emr-empty">{hint ?? '-'}</span>;
  return <>{v}</>;
}

/** A glass section card: the title row (with what sits on its right) and the body. */
export function Card({ title, aside, testId, children, className }: { title: string; aside?: ReactNode; testId?: string; children: ReactNode; className?: string }) {
  return (
    <section className={'gs-glass emr-card' + (className ? ` ${className}` : '')} data-testid={testId}>
      <div className="emr-cardh">
        <h2>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export type { Draft };
type SetField = (key: string, value: string | boolean) => void;

/** The page's draft (CD-225), provided by the page: current values, a setter and what the caller may change. */
export interface CardEdit {
  values: Draft;
  setField: SetField;
  can: (f: EmployeeField) => boolean;
}
export const CardEditContext = createContext<CardEdit>({ values: {}, setField: () => {}, can: () => false });

/**
 * A section card (spec 4.5). When the caller may change any of `fields` (the server's
 * `editableFields`), it shows `edit` with the page's draft: inputs for what they may change, plain
 * values for the rest. Otherwise `view`. Saving is the header's one Save (CD-225). `note` is the grey
 * line at the bottom ("Visible to the employee and Admins.").
 */
export function EditableSection({
  title,
  fields,
  view,
  edit,
  testId,
  note,
  extraAction,
}: {
  title: string;
  fields: EmployeeField[];
  view: ReactNode;
  edit: (draft: Draft, setField: SetField, can: (f: EmployeeField) => boolean) => ReactNode;
  testId?: string;
  note?: string;
  /** On the right of the title row (the unused Bank account card's Remove IBAN). */
  extraAction?: ReactNode;
}) {
  const { values, setField, can } = useContext(CardEditContext);
  const editing = fields.some(can);
  return (
    <section className="gs-glass emr-card" data-testid={testId} data-editing={editing || undefined}>
      <div className="emr-cardh">
        <h2>{title}</h2>
        {extraAction}
      </div>
      <div className="emr-kvs">{editing ? edit(values, setField, can) : view}</div>
      {note && <p className="emr-cnote">{note}</p>}
    </section>
  );
}

/** "01.03.2021" for the month a date field opens on: the value's month, else this one. */
const monthOf = (iso: string) => (iso ? iso.slice(0, 7) : todayIso().slice(0, 7));

/**
 * The standard white date field (CD-568, `dd.mm.yyyy`), typed or picked from its calendar. `clearable`
 * lets an emptied field clear the date (the birthday); without it the date comes back (the start date).
 */
export function DateField({ label, value, onChange, clearable, testId }: { label: string; value: string; onChange: (iso: string) => void; clearable?: boolean; testId: string }) {
  return (
    <DateRangePicker
      glass
      single
      label={label}
      month={monthOf(value)}
      placeholder="dd.mm.yyyy"
      value={value ? { from: value, to: value } : null}
      onChange={(r) => onChange(r.from)}
      {...(clearable ? { onClear: () => onChange('') } : {})}
      testId={testId}
    />
  );
}

/** A text input row in an editing section; read-only when the caller may not change the field. */
export function TextField({
  field,
  draft,
  setField,
  can,
  type = 'text',
  placeholder,
  maxLength,
  label,
  testId,
}: {
  field: EmployeeField;
  draft: Draft;
  setField: SetField;
  can: (f: EmployeeField) => boolean;
  type?: 'text' | 'email' | 'tel' | 'date' | 'number';
  placeholder?: string;
  maxLength?: number;
  /** Instead of the field's usual label ("Birthday" for the date of birth on the Personal tab, CD-361). */
  label?: string;
  testId?: string;
}) {
  const value = String(draft[field] ?? '');
  const name = label ?? FIELD_LABEL[field] ?? field;
  if (type === 'date')
    return (
      <Row label={name} testId={testId}>
        {can(field) ? <DateField label={name} value={value} onChange={(v) => setField(field, v)} clearable={field !== 'employmentStartDate'} testId={`emp-${field}`} /> : <Val v={dateLabel(value)} />}
      </Row>
    );
  return (
    <Row label={name} testId={testId}>
      {can(field) ? <input className="gs-input s" aria-label={name} name={field} type={type} value={value} placeholder={placeholder} maxLength={maxLength} onChange={(e) => setField(field, e.target.value)} /> : <Val v={value} />}
    </Row>
  );
}

/** A glass dropdown row in an editing section. */
export function SelectField({
  field,
  draft,
  setField,
  can,
  options,
  label,
  testId,
}: {
  field: EmployeeField;
  draft: Draft;
  setField: SetField;
  can: (f: EmployeeField) => boolean;
  options: { value: string; label: string }[];
  label?: string;
  testId?: string;
}) {
  const value = String(draft[field] ?? '');
  const name = label ?? FIELD_LABEL[field] ?? field;
  return (
    <Row label={name} testId={testId}>
      {can(field) ? <Dropdown label={name} value={value} options={options} width="100%" onChange={(v) => setField(field, v)} testId={`emp-${field}`} /> : <Val v={options.find((o) => o.value === value)?.label} />}
    </Row>
  );
}

/** A yes/no row in an editing section. */
export function CheckField({ field, draft, setField, can, label }: { field: EmployeeField; draft: Draft; setField: SetField; can: (f: EmployeeField) => boolean; label?: string }) {
  const on = draft[field] === true;
  return (
    <Row label={label ?? FIELD_LABEL[field] ?? field}>
      {can(field) ? (
        <label className="emi-check">
          <input type="checkbox" name={field} checked={on} onChange={(e) => setField(field, e.target.checked)} />
          {on ? 'Yes' : 'No'}
        </label>
      ) : (
        <span>{on ? 'Yes' : 'No'}</span>
      )}
    </Row>
  );
}
