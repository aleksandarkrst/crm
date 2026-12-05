import { useRef, useState } from 'react';
import { datedName, downloadText } from '../lib/csv';
import { ImportDialog } from '../modals/ImportDialog';
import { RowMenu } from '../screens/settings/parts';
import { Popover } from './Popover';
import { canImportExport, type ImportType } from '../store/importExport';
import { useStore } from '../store/store';

/**
 * The "⋯" menu of the Pipeline, Companies, Contacts, Products and Projects screens (CD-81, CD-278),
 * for owners and admins: "Export filter results" downloads the rows the screen shows (its filters
 * applied) as CSV (CD-65), "Import data" opens the CSV import for this kind of record (CD-64).
 * Projects have no import: their menu only exports.
 */
export function DataActions({ type, exportCsv, count }: { type: ImportType | 'projects'; exportCsv: () => string; count: number }) {
  const { session, flash } = useStore();
  const [open, setOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  if (!canImportExport(session.tenant.role)) return null;

  const doExport = () => {
    setOpen(false);
    if (count === 0) {
      flash('Nothing to export: no rows match the filters');
      return;
    }
    downloadText(datedName(type), exportCsv());
    flash(`Exported ${count.toLocaleString('en-US')} ${count === 1 ? 'row' : 'rows'} to CSV`);
  };
  // The CRM lists are glass (v1.0.3, CD-539): the glass ⋯ menu; Projects keeps its own until its redesign.
  if (type !== 'projects')
    return (
      <>
        <RowMenu
          label="Import and export"
          buttonClass="gs-btn cl-more"
          testId="data-menu"
          items={[
            { label: 'Export filter results', hint: `${count.toLocaleString('en-US')} ${count === 1 ? 'row' : 'rows'}`, onClick: doExport, testId: 'data-export' },
            { label: 'Import data', onClick: () => setImporting(true), testId: 'data-import' },
          ]}
        />
        {importing && <ImportDialog initialType={type} onClose={() => setImporting(false)} />}
      </>
    );
  return (
    <div className="new-menu">
      <button ref={ref} type="button" className="btn btn-secondary" data-testid="data-menu" aria-label="More actions" title="Import and export" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} style={{ padding: '9px 13px' }}>
        ⋯
      </button>
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} className="menu-pop data-menu-pop" role="menu" label="Import and export">
          <button type="button" role="menuitem" className="menu-item" onClick={doExport} title="Download the rows shown, as CSV">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ color: 'var(--text-2)' }}>
              <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 15v4h14v-4" />
            </svg>
            <span className="menu-item-title">Export filter results</span>
            <span className="menu-item-sub">{count.toLocaleString('en-US')}</span>
          </button>
          {type !== 'projects' && (
            <>
              <div className="menu-divider" />
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  // The trigger gets focus back first: the import dialog returns it there on close (CD-490).
                  ref.current?.focus();
                  setOpen(false);
                  setImporting(true);
                }}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ color: 'var(--text-2)' }}>
                  <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 15v4h14v-4" />
                </svg>
                <span className="menu-item-title">Import data</span>
              </button>
            </>
          )}
        </Popover>
      )}
      {importing && type !== 'projects' && <ImportDialog initialType={type} onClose={() => setImporting(false)} />}
    </div>
  );
}
