import { useState } from 'react';
import { type DateRange, DateRangePicker, rangeText } from '../../components/DateRangePicker';
import { type ApiHoliday, holidaysApi, shortHours } from '../../lib/timesheetApi';
import { type ApiTimeOffSettings, timeOffApi } from '../../lib/timeOffApi';
import { projectError, useProjectsRead } from '../../store/projects';
import { useStore } from '../../store/store';
import { useCompanyField } from './CompanyCard';
import { askGlassConfirm, Block, Card, Dropdown, Modal, RemoveX, Row, Section, Switch, Table, TextField } from './parts';
import { holidayYears, type NamedSettings } from './requestTypes';
import { RequestTypesSection } from './TimeOffRequests';

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/**
 * Workspace settings → Time off (CD-582, board TO-Set-TimeOff): one page with three sections. Time
 * off requests (every request type in one table, the vacation policies inside Vacation's Edit, and
 * the paid time off yearly limit), Vacation documentation (the vacation decision settings) and
 * Holidays (by year). Not built because the app doesn't have them: the request rules (approver,
 * notice, half days).
 */
export function TimeOffPage() {
  const settings = useProjectsRead<NamedSettings>(true, () => timeOffApi.settings(), 'timeoff:settings', 'timeOffRev');
  return (
    <>
      <RequestTypesSection settings={settings.data} setSettings={settings.set} />
      <DocumentationSection settings={settings.data} setSettings={settings.set} />
      <HolidaysSection />
    </>
  );
}

/**
 * Time off → Vacation documentation (CD-167; renamed from Vacation decisions in CD-582): who else gets
 * a copy, and the legal basis the Serbian decision starts with (only with the country set to Serbia;
 * it is saved in the company details).
 */
function DocumentationSection({ settings, setSettings }: { settings: NamedSettings | null; setSettings: (s: NamedSettings) => void }) {
  const { s, flash, canEditWorkspace } = useStore();
  const company = useCompanyField();
  const save = async (patch: Partial<ApiTimeOffSettings>) => {
    try {
      setSettings(await timeOffApi.updateSettings(patch));
      flash('Changes saved');
    } catch {
      flash('Could not save. Try again.', 4000, true);
    }
  };
  const list = (text: string) =>
    text
      .split(/[\s,;]+/)
      .map((e) => e.trim())
      .filter(Boolean);
  return (
    <Section title="Vacation documentation" desc="The decision sent to the employee when vacation is approved. Needs the country set to Serbia in Company details." testId="decision-recipients">
      {settings && (
        <Card>
          <Row label="Copy to the owners and admins" switchRow>
            <Switch on={settings.decisionCopyAdmins} disabled={!canEditWorkspace} label="Copy to the workspace's owners and admins" onChange={(on) => void save({ decisionCopyAdmins: on })} />
          </Row>
          <Row label="HR mailbox" desc="Up to 5 addresses, separated by commas">
            <TextField
              label="HR mailbox"
              testId="decision-copy-emails"
              width={300}
              placeholder="hr@company.rs"
              disabled={!canEditWorkspace}
              value={settings.decisionCopyEmails.join(', ')}
              validate={(v) => {
                const all = list(v);
                if (all.length > 5) return 'Up to 5 addresses.';
                const bad = all.find((e) => !EMAIL.test(e));
                return bad ? `${bad} is not an email address.` : '';
              }}
              onSave={(v) => void save({ decisionCopyEmails: list(v) })}
            />
          </Row>
          {s.workspace.country === 'RS' && (
            // The law reference is long: its own full-width text box under the label, at every width.
            <div className="gs-row">
              <div className="gs-row-text">
                <b>Legal basis</b>
                <span className="gs-sub">Serbian decisions start with "Na osnovu". Update it when the gazette numbers of the Labor Law change.</span>
              </div>
              <LegalBasisField key={`legalBasis:${company.round}`} value={company.value('legalBasis')} disabled={company.readOnly} onSave={(v) => void company.save('legalBasis', v)} />
            </div>
          )}
        </Card>
      )}
    </Section>
  );
}

/**
 * The legal basis as a full-width text box (CD-582): the whole law reference stays readable. It saves
 * when left, as the other settings fields do; under 10 characters it isn't saved and says why.
 */
function LegalBasisField({ value, disabled, onSave }: { value: string; disabled: boolean; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [tried, setTried] = useState(false);
  const problem = draft.trim().length >= 10 ? '' : 'The legal basis is needed on every decision; write at least 10 characters.';
  return (
    <span className="gs-field" style={{ flex: '1 1 100%' }}>
      <textarea
        className="gs-input"
        rows={2}
        maxLength={1000}
        aria-label="Legal basis on vacation decisions"
        aria-invalid={tried && !!problem}
        value={draft}
        disabled={disabled}
        data-testid="company-legalBasis"
        onChange={(e) => {
          setDraft(e.target.value);
          if (tried && e.target.value.trim().length >= 10) setTried(false);
        }}
        onBlur={() => {
          if (draft === value) return;
          if (problem) return setTried(true);
          onSave(draft);
        }}
      />
      {tried && problem && (
        <span className="gs-error" role="alert" data-testid="company-legalBasis-error">
          {problem}
        </span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------- Holidays

/** The month the date picker opens on: this month in the current year, else January. */
const monthIn = (year: number) => (year === new Date().getFullYear() ? new Date().toISOString().slice(0, 7) : `${year}-01`);

/**
 * Time off → Holidays (CD-153, CD-318): the workspace's public holidays by year. A holiday is a day
 * or a span of days; it repeats every year from the year it was added. The year is a dropdown of
 * last, this and next year (CD-582). Add holiday opens a modal; an empty year offers the Serbian
 * holidays (milestone 16: Orthodox Easter and moved Sunday holidays included; a generated year is
 * never overwritten).
 */
function HolidaysSection() {
  const { flash } = useStore();
  const now = new Date().getFullYear();
  const [year, setYear] = useState(now);
  const { data, error, reload } = useProjectsRead<ApiHoliday[]>(true, () => holidaysApi.list(year), `holidays:${year}`, 'timesheetRev');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  // A holiday added for a year outside the three still shows its year (Add holiday switches to it).
  const years = [...new Set([...holidayYears(now), year])].sort((a, b) => a - b).map((y) => ({ value: String(y), label: String(y) }));
  const preload = async () => {
    setBusy(true);
    try {
      const res = await holidaysApi.setPreload({ country: 'serbia', year });
      flash(res.added ? `${res.added} ${res.added === 1 ? 'holiday' : 'holidays'} added` : 'Nothing to add: this year was generated already');
      await reload();
    } catch (err) {
      flash(projectError(err), 4000, true);
    }
    setBusy(false);
  };
  const remove = async (h: ApiHoliday) => {
    if (!(await askGlassConfirm({ title: `Delete ${h.name}?`, text: 'It goes from every year. The Timesheet expects the standard day on these dates again.', confirmLabel: 'Delete holiday' }))) return;
    try {
      await holidaysApi.remove(h.id);
      flash(`${h.name} deleted`);
      await reload();
    } catch (err) {
      flash(projectError(err), 4000, true);
    }
  };
  return (
    <Section
      title="Holidays"
      desc="Public holidays are days off for everyone. They are skipped in timesheets, leave and deadlines."
      action={
        <button type="button" className="gs-btn" data-testid="holiday-add" onClick={() => setAdding(true)}>
          Add holiday
        </button>
      }
      testId="holidays"
    >
      <Card>
        <Row label="Year">
          <Dropdown label="Year" value={String(year)} options={years} onChange={(v) => setYear(Number(v))} width={120} testId="holidays-year" />
        </Row>
      </Card>
      <Block title={`Holidays in ${year}`}>
        {error && <span className="gs-error">{error}</span>}
        {data?.length !== 0 && (
          <Table cols={[{ label: 'Dates' }, { label: 'Name' }, { label: '', align: 'end' }]} minWidth={480}>
            {data?.map((h) => (
              <tr key={`${h.id}:${h.date}:${h.endDate}:${h.name}:${h.minutes}`} data-testid="holiday-row" data-date={h.date}>
                <td style={{ whiteSpace: 'nowrap' }}>{rangeText({ from: h.date, to: h.endDate })}</td>
                <td>
                  <span className="gs-cell">
                    <b style={{ fontWeight: 500 }}>{h.name}</b>
                    <span className="gs-sub">
                      {h.minutes ? `${shortHours(h.minutes, 'decimal')} h off, ` : ''}
                      {!h.repeats ? `${h.since} only` : h.since < year ? `every year since ${h.since}` : 'repeats every year'}
                      {h.source === 'preload' ? ', preloaded' : ''}
                    </span>
                  </span>
                </td>
                <td className="end">
                  <RemoveX label={`Remove ${h.name}`} testId="holiday-remove" onClick={() => void remove(h)} />
                </td>
              </tr>
            ))}
          </Table>
        )}
        {data?.length === 0 && (
          <div className="gs-card gs-glass" style={{ padding: '22px 18px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }} data-testid="holidays-empty">
            <span className="gs-sub" style={{ fontSize: 13.5 }}>
              No holidays in {year} yet.
            </span>
            <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button type="button" className="gs-btn primary" disabled={busy} onClick={() => void preload()} data-testid="holiday-preload-year">
                Preload holidays for Serbia
              </button>
              <button type="button" className="gs-btn" onClick={() => setAdding(true)}>
                Pick the dates
              </button>
            </span>
          </div>
        )}
      </Block>
      <p className="gs-note">A holiday repeats every year from the year it is added; a preloaded moving day (Orthodox Easter, a moved Sunday holiday) holds in its year only.</p>
      {adding && (
        <HolidayModal
          year={year}
          onClose={() => setAdding(false)}
          onAdded={async (h) => {
            if (h.since === year) await reload();
            else setYear(h.since);
          }}
        />
      )}
    </Section>
  );
}

/** Add holiday (board TO-Set-AddHoliday): the dates, a day or a span, and the name. */
function HolidayModal({ year, onClose, onAdded }: { year: number; onClose: () => void; onAdded: (h: ApiHoliday) => Promise<void> }) {
  const { flash } = useStore();
  const [range, setRange] = useState<DateRange | null>(null);
  const [name, setName] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  // The field holds something that isn't a date: Add waits, so it never saves the last good range the field no longer shows.
  const [datesBad, setDatesBad] = useState(false);
  const add = async () => {
    setTried(true);
    if (datesBad || !range || !name.trim()) return;
    setBusy(true);
    try {
      const h = await holidaysApi.create({ date: range.from, endDate: range.to === range.from ? null : range.to, name: name.trim() });
      flash(`${h.name} added`);
      await onAdded(h);
      onClose();
    } catch (err) {
      flash(projectError(err), 4000, true);
      setBusy(false);
    }
  };
  return (
    <Modal title="Add holiday" desc="A day or a span of days. It repeats every year from the year it is added." onClose={onClose} testId="holiday-dialog">
      <div className="gs-label">
        <span>
          Dates
          <span className="gs-req" aria-hidden="true">
            *
          </span>
        </span>
        <DateRangePicker label="Dates" value={range} month={monthIn(year)} onChange={setRange} onClear={() => setRange(null)} onBad={setDatesBad} placeholder="Pick the dates" testId="holiday-add-dates" glass typeable />
        {tried && !range && !datesBad && (
          <span className="gs-error" role="alert">
            Pick the dates.
          </span>
        )}
      </div>
      <label className="gs-label">
        <span>
          Name
          <span className="gs-req" aria-hidden="true">
            *
          </span>
        </span>
        <input className="gs-input" value={name} maxLength={100} placeholder="e.g. Statehood Day" aria-required="true" aria-invalid={tried && !name.trim()} onChange={(e) => setName(e.target.value)} data-testid="holiday-add-name" />
        {tried && !name.trim() && (
          <span className="gs-error" role="alert">
            Enter a name.
          </span>
        )}
      </label>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" onClick={() => void add()} disabled={busy || datesBad} data-testid="holiday-add-go">
          Add holiday
        </button>
      </div>
    </Modal>
  );
}
