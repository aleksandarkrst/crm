import { useState } from 'react';
import { ApiError } from '../lib/api';
import { downloadText } from '../lib/csv';
import { Confirm, Dropdown, Modal } from '../screens/settings/parts';
import {
  currentFunnelId,
  type DuplicateMode,
  failuresCsv,
  funnelOptions,
  importApi,
  type ImportPreview,
  type ImportResult,
  type ImportType,
  type Mapping,
  MAX_IMPORT_BYTES,
  type RowStatus,
} from '../store/importExport';
import { useStore } from '../store/store';
import { importTemplateLink } from '../store/wording';

const TYPES: { key: ImportType; label: string; sub: string }[] = [
  { key: 'companies', label: 'Companies', sub: 'Duplicates are matched by name' },
  { key: 'contacts', label: 'Contacts', sub: 'Duplicates are matched by email' },
  { key: 'deals', label: 'Opportunities', sub: 'Matched to companies, funnels, stages and owners' },
  { key: 'products', label: 'Products', sub: 'Duplicates are matched by name' },
];
const STEPS = ['File', 'Columns', 'Preview', 'Done'] as const;
type Step = (typeof STEPS)[number];

const STATUS: Record<RowStatus, { label: string; tone: string }> = {
  create: { label: 'New', tone: 'green' },
  update: { label: 'Update', tone: 'amber' },
  skip: { label: 'Skip', tone: '' },
  invalid: { label: 'Error', tone: 'red' },
};

const DUPLICATE_LABEL: Record<ImportType, string> = {
  companies: 'Same name as an existing company',
  contacts: 'Same email as an existing contact',
  deals: '',
  products: 'Same name as an existing product',
};

/** The API's message, plus the first field problem when validation failed. */
const errText = (err: unknown) => {
  const issue = err instanceof ApiError ? (err.body as { issues?: { path?: string; message?: string }[] } | null)?.issues?.[0] : undefined;
  const msg = err instanceof Error ? err.message : String(err);
  return issue?.message ? `${msg}: ${issue.path ? issue.path + ' ' : ''}${issue.message}` : msg;
};
const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const badge = (tone: string) => 'gs-badge' + (tone ? ' ' + tone : '');

/**
 * CSV import (CD-64): pick the type and a file, map columns to fields (guessed from the headers),
 * preview the rows with their errors and duplicates, import, then a summary with the failed rows
 * as a download. The server parses and validates; this dialog only shows what it says. (The
 * employee import of CD-141 was removed by CD-226: people join by invitation.) In the glass design
 * since CD-539 (opened from Products, Companies, Contacts and the Pipeline): glass dropdowns for the
 * funnel and the columns, a glass file button, and the glass confirm before discarding.
 */
export function ImportDialog({ initialType, onClose }: { initialType: ImportType; onClose: () => void }) {
  const { s, reload } = useStore();
  const funnels = funnelOptions(s);
  const [step, setStep] = useState<Step>('File');
  const [type, setType] = useState<ImportType>(initialType);
  const [funnelId, setFunnelId] = useState(() => currentFunnelId(s) ?? '');
  const [fileName, setFileName] = useState('');
  const [csv, setCsv] = useState('');
  const [mapping, setMapping] = useState<Mapping>({});
  const [duplicates, setDuplicates] = useState<DuplicateMode>('skip');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [discarding, setDiscarding] = useState(false);

  const request = (over: { mapping?: Mapping; duplicates?: DuplicateMode; csv?: string } = {}) => ({
    csv: over.csv ?? csv,
    mapping: over.mapping,
    duplicates: over.duplicates ?? duplicates,
    funnelId: type === 'deals' && funnelId ? funnelId : undefined,
  });
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  /** Sends the file's text for the first preview, which guesses the mapping from the header names. */
  const start = async (text: string) => {
    if (new Blob([text]).size > MAX_IMPORT_BYTES) throw new Error(`The data is larger than ${MAX_IMPORT_BYTES / 1024 / 1024} MB. Split it into smaller files.`);
    setCsv(text);
    const p = await importApi.preview(type, request({ csv: text }));
    setPreview(p);
    setMapping(p.mapping);
    setStep('Columns');
  };
  const pickFile = (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    if (file.size > MAX_IMPORT_BYTES) {
      setError(`The file is larger than ${MAX_IMPORT_BYTES / 1024 / 1024} MB. Split it into smaller files.`);
      return;
    }
    void run(async () => start(await file.text()));
  };
  const showPreview = (over: { mapping?: Mapping; duplicates?: DuplicateMode } = {}) =>
    run(async () => {
      const p = await importApi.preview(type, request({ mapping: over.mapping ?? mapping, duplicates: over.duplicates }));
      setPreview(p);
      setStep('Preview');
    });
  const commit = () =>
    run(async () => {
      const r = await importApi.commit(type, request({ mapping }));
      setResult(r);
      setStep('Done');
      await reload();
    });
  const downloadTemplate = () => run(async () => downloadText(`pultly-${type}-template.csv`, await importApi.template(type)));
  const restart = () => {
    setStep('File');
    setCsv('');
    setFileName('');
    setPreview(null);
    setResult(null);
    setError('');
  };

  // After the file was read, its columns are mapped: ask before throwing that away (CD-224).
  // Once imported (Done) there is nothing to discard.
  const cancel = () => {
    if (step !== 'File' && step !== 'Done') setDiscarding(true);
    else onClose();
  };

  const fields = preview?.fields ?? [];
  const isMapped = (key: string | undefined) => !!key && (mapping[key] ?? null) !== null;
  const missing = fields.filter((f) => f.required && !isMapped(f.key) && !isMapped(f.alternative)).map((f) => f.label);
  const shownFields = fields.filter((f) => isMapped(f.key)).slice(0, 4);
  const title = `Import ${TYPES.find((t) => t.key === type)!.label.toLowerCase()}`;
  const sub = 'Upload a CSV (UTF-8, comma or semicolon separated, with a header row). Nothing is saved until you import.';
  const columnOptions = preview ? [{ value: '', label: "Don't import" }, ...preview.headers.map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` }))] : [];

  return (
    <Modal title={title} desc={sub} onClose={cancel} xl={step === 'Preview'} wide={step !== 'Preview'} testId="import-dialog">
      <div className="im-steps" aria-label="Import steps">
        {STEPS.map((x, i) => (
          <span key={x} className={badge(x === step ? 'green' : '')} aria-current={x === step ? 'step' : undefined}>
            {i + 1}. {x}
          </span>
        ))}
      </div>

      {step === 'File' && (
        <>
          <div className="im-types" role="radiogroup" aria-label="What to import">
            {TYPES.map((t) => (
              <button key={t.key} type="button" role="radio" aria-checked={t.key === type} className={'im-type' + (t.key === type ? ' on' : '')} onClick={() => setType(t.key)}>
                <b>{t.label}</b>
                <span>{t.sub}</span>
              </button>
            ))}
          </div>
          {type === 'deals' && (
            <div className="gs-label">
              <span>Funnel</span>
              <Dropdown label="Funnel" value={funnelId} options={funnels.map((f) => ({ value: f.id, label: f.label }))} onChange={setFunnelId} width="100%" testId="import-funnel" />
            </div>
          )}
          <div className="gs-label">
            <span>CSV file</span>
            <span className="im-file">
              <label className={'gs-btn' + (busy ? ' off' : '')}>
                <input className="im-file-input" type="file" accept=".csv,text/csv,text/plain" disabled={busy} data-testid="import-file" onChange={(e) => pickFile(e.target.files?.[0])} />
                Choose a file
              </label>
              <span className="gs-sub">{busy ? 'Reading…' : fileName || 'No file chosen'}</span>
            </span>
          </div>
          <p className="gs-sub im-hint">
            Up to 5,000 rows and 2 MB per file. {type === 'deals' ? 'Rows without a funnel or stage go to the funnel above, in its first stage; companies are matched by name and created if new. ' : ''}
            Not sure about the columns?{' '}
            <button type="button" className="cl-link" onClick={() => void downloadTemplate()}>
              {importTemplateLink(type)}
            </button>
          </p>
        </>
      )}

      {step === 'Columns' && preview && (
        <>
          <p className="gs-sub im-hint">
            {fileName} · {plural(preview.counts.rows, 'row')} · {preview.delimiter === ';' ? 'semicolon' : 'comma'} separated. We matched the columns we recognised; check them below.
          </p>
          <div className="im-fields">
            {fields.map((f) => (
              <div key={f.key} className="gs-label" title={f.hint}>
                <span>
                  {f.label}
                  {f.required && (
                    <>
                      <span className="gs-req" aria-hidden="true">
                        *
                      </span>
                      {f.alternative && <span className="im-or"> or {fields.find((x) => x.key === f.alternative)?.label ?? f.alternative}</span>}
                    </>
                  )}
                </span>
                <Dropdown
                  label={f.label}
                  value={mapping[f.key] == null ? '' : String(mapping[f.key])}
                  options={columnOptions}
                  onChange={(v) => setMapping((m) => ({ ...m, [f.key]: v === '' ? null : Number(v) }))}
                  width="100%"
                  testId={`import-field-${f.key}`}
                />
                {f.hint && <span className="im-field-hint">{f.hint}</span>}
              </div>
            ))}
          </div>
          {missing.length > 0 && <p className="gs-error im-hint">Choose a column for {missing.join(' and ')}.</p>}
        </>
      )}

      {step === 'Preview' && preview && (
        <>
          <div className="im-counts" data-testid="import-counts">
            <span className={badge('')}>{plural(preview.counts.rows, 'row')}</span>
            <span className={badge('green')}>{preview.counts.create} new</span>
            {preview.counts.update > 0 && <span className={badge('amber')}>{preview.counts.update} to update</span>}
            {preview.counts.skip > 0 && <span className={badge('')}>{preview.counts.skip} to skip</span>}
            {preview.counts.invalid > 0 && <span className={badge('red')}>{plural(preview.counts.invalid, 'row')} with errors</span>}
            {!!preview.counts.newCompanies && <span className={badge('')}>{plural(preview.counts.newCompanies, 'new company', 'new companies')}</span>}
            {!!preview.counts.newContacts && <span className={badge('')}>{plural(preview.counts.newContacts, 'new contact')}</span>}
          </div>
          {/* Only when some row matches an existing record (CD-224): otherwise there is nothing to skip or update. */}
          {type !== 'deals' && preview.counts.update + preview.counts.skip > 0 && (
            <div className="im-dupes" data-testid="import-duplicates">
              <span className="gs-sub">{DUPLICATE_LABEL[type]}</span>
              {/* Not Segmented: clicking the chosen option again runs the preview again. */}
              <span className="gs-seg" role="group" aria-label={DUPLICATE_LABEL[type]}>
                {(['skip', 'update'] as DuplicateMode[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={d === duplicates ? 'on' : ''}
                    aria-pressed={d === duplicates}
                    disabled={busy}
                    onClick={() => {
                      setDuplicates(d);
                      void showPreview({ duplicates: d });
                    }}
                  >
                    {d === 'skip' ? 'Skip it' : 'Update it'}
                  </button>
                ))}
              </span>
            </div>
          )}
          {preview.warnings.map((w) => (
            <p key={w} className="gs-sub im-hint">
              {w}
            </p>
          ))}
          <div className="im-table-wrap">
            <table className="cl-table im-table">
              <thead>
                <tr>
                  <th>Line</th>
                  <th>Status</th>
                  {shownFields.map((f) => (
                    <th key={f.key}>{f.label}</th>
                  ))}
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.line} data-status={r.status}>
                    <td className="im-line">{r.line}</td>
                    <td>
                      <span className={badge(STATUS[r.status].tone)}>{STATUS[r.status].label}</span>
                    </td>
                    {shownFields.map((f) => (
                      <td key={f.key} className="im-cell">
                        {r.values[f.key] || '-'}
                      </td>
                    ))}
                    <td className={'im-notes' + (r.status === 'invalid' ? ' bad' : '')}>{[...r.messages, ...r.notes].join(' · ') || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.counts.rows > preview.rows.length && <p className="gs-sub im-hint">Showing the first {preview.rows.length} rows; the counts cover all {preview.counts.rows.toLocaleString('en-US')}.</p>}
          {preview.problems.some((p) => !preview.rows.some((r) => r.line === p.line)) && (
            <p className="gs-error im-hint">
              Other rows with errors:{' '}
              {preview.problems
                .filter((p) => !preview.rows.some((r) => r.line === p.line))
                .slice(0, 10)
                .map((p) => `line ${p.line}: ${p.messages.join('; ')}`)
                .join(' · ')}
              {preview.counts.invalid > 10 ? ' …' : ''}
            </p>
          )}
          {preview.counts.invalid > 0 && <p className="gs-sub im-hint">Rows with errors are left out; you can download them after the import.</p>}
        </>
      )}

      {step === 'Done' && result && (
        <>
          <div className="im-summary" data-testid="import-summary">
            {(
              [
                ['Created', result.created],
                ['Updated', result.updated],
                ['Skipped', result.skipped],
                ['Failed', result.failed],
              ] as const
            ).map(([label, n]) => (
              <div key={label} className="im-sum">
                <span className="im-sum-label">{label}</span>
                <span className={'im-sum-n' + (label === 'Failed' && n > 0 ? ' bad' : '')}>{n.toLocaleString('en-US')}</span>
              </div>
            ))}
          </div>
          {(!!result.newCompanies || !!result.newContacts) && (
            <p className="gs-sub im-hint">
              Also created {[result.newCompanies ? plural(result.newCompanies, 'company', 'companies') : '', result.newContacts ? plural(result.newContacts, 'contact') : ''].filter(Boolean).join(' and ')} for the rows.
            </p>
          )}
          {result.failed > 0 && (
            <p className="gs-sub im-hint im-failed">
              <span>
                {plural(result.failed, 'row')} failed, e.g. line {result.failures[0]!.line}: {result.failures[0]!.reason}
              </span>
              <button type="button" className="cl-link" onClick={() => downloadText(`pultly-${type}-import-failed.csv`, failuresCsv(result))}>
                Download failed rows
              </button>
            </p>
          )}
        </>
      )}

      {error && (
        <p className="gs-error im-hint" role="alert">
          {error}
        </p>
      )}

      <div className="gs-sheet-actions">
        {step === 'Done' ? (
          <>
            <button type="button" className="gs-btn" onClick={restart}>
              Import another file
            </button>
            <button type="button" className="gs-btn primary" onClick={onClose}>
              Done
            </button>
          </>
        ) : (
          <>
            <button type="button" className="gs-btn" data-testid="import-cancel" onClick={cancel}>
              Cancel
            </button>
            {step === 'Columns' && (
              <>
                <button type="button" className="gs-btn" onClick={restart}>
                  Back
                </button>
                <button type="button" className="gs-btn primary" disabled={busy || missing.length > 0} onClick={() => void showPreview()}>
                  {busy ? 'Checking…' : 'Preview'}
                </button>
              </>
            )}
            {step === 'Preview' && preview && (
              <>
                <button type="button" className="gs-btn" onClick={() => setStep('Columns')}>
                  Back
                </button>
                <button type="button" className="gs-btn primary" disabled={busy || preview.counts.create + preview.counts.update === 0} onClick={() => void commit()}>
                  {busy ? 'Importing…' : `Import ${plural(preview.counts.create + preview.counts.update, 'row')}`}
                </button>
              </>
            )}
          </>
        )}
      </div>
      {discarding && <Confirm title="Discard this import?" text="The file and the column mapping are not kept." confirmLabel="Discard" onConfirm={onClose} onCancel={() => setDiscarding(false)} testId="import-discard" />}
    </Modal>
  );
}
