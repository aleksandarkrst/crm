import { useState } from 'react';
import { datedName, downloadText } from '../lib/csv';
import { ImportDialog } from '../modals/ImportDialog';
import { RowMenu } from '../screens/settings/parts';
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
  const [importing, setImporting] = useState(false);
  if (!canImportExport(session.tenant.role)) return null;

  const doExport = () => {
    if (count === 0) {
      flash('Nothing to export: no rows match the filters');
      return;
    }
    downloadText(datedName(type), exportCsv());
    flash(`Exported ${count.toLocaleString('en-US')} ${count === 1 ? 'row' : 'rows'} to CSV`);
  };
  // Every list is glass now (v1.0.3, CD-539; Projects, CD-564): the glass ⋯ menu. Projects have no import.
  const exportItem = { label: 'Export filter results', hint: `${count.toLocaleString('en-US')} ${count === 1 ? 'row' : 'rows'}`, onClick: doExport, testId: 'data-export' };
  return (
    <>
      <RowMenu label="Import and export" buttonClass="gs-btn cl-more" testId="data-menu" items={type === 'projects' ? [exportItem] : [exportItem, { label: 'Import data', onClick: () => setImporting(true), testId: 'data-import' }]} />
      {importing && type !== 'projects' && <ImportDialog initialType={type} onClose={() => setImporting(false)} />}
    </>
  );
}
