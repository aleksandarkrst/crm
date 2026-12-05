import { useEffect, useState } from 'react';
import { DocProgress } from '../../components/DocProgress';
import { Icon } from '../../components/icons';
import { paths } from '../../lib/paths';
import { canManageTemplates, type DealDoc, hasLiveProposal, docBusy, docMoment, fileExtension, fileSize, MAX_UPLOAD_FILES, suggestedTemplate, UPLOAD_TYPES, type UploadType, uploadFileProblem } from '../../store/documents';
import { stageOf } from '../../store/selectors';
import { useStore } from '../../store/store';
import type { Lead } from '../../store/types';
import { opportunityCopy } from '../../store/wording';
import { Confirm, Dropdown, RemoveX } from '../settings/parts';
import { docState } from './docs';
import { ProposalActions } from './ProposalActions';

/** The tile's colour by file type (board C-Opportunity): PDF red, spreadsheets green, Word blue. */
const FILE_TONE: Record<string, string> = { pdf: 'pdf', xlsx: 'xls', xls: 'xls', docx: 'doc', doc: 'doc' };

/**
 * The deal's Documents tab (CD-13; the glass redesign, CD-558, board C-Opportunity): its documents,
 * each with its file type, who made it and when, its state and Download; generate one from a template
 * or import your own (CD-120): proposals and documents made outside Pultly, each with its type; one
 * Proposal per opportunity. Once there is a proposal, the row offers supporting documents ("Add
 * documents", no second Proposal). The proposal's approval (request, approve, decline, revoke, send)
 * is the last row. Today's "Review" link (`?tab=docs`) opens this tab.
 */
export function DealDocuments({ lead }: { lead: Lead }) {
  const { s, session, navigate, ensureDocs, loadTemplates, generateDoc, downloadDoc, deleteDoc, startGeneration } = useStore();
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Generate or Import, once picked (the row's switch); none: just the row.
  const [mode, setMode] = useState<'generate' | 'import' | null>(null);
  const [deleting, setDeleting] = useState<DealDoc | null>(null);
  useEffect(() => {
    ensureDocs(lead.id);
    // Quiet: a failed load shows under Generate with Try again, not as a toast.
    void loadTemplates(true);
  }, [lead.id, ensureDocs, loadTemplates]);

  const docs = s.dealDocs[lead.id] || [];
  // The empty state waits for the list, so it doesn't flash before the documents load.
  const empty = !!s.dealDocs[lead.id] && docs.length === 0;
  // A proposal generated (or being generated) or imported; a failed generation doesn't count.
  const settled = hasLiveProposal(docs);
  // One Proposal per opportunity: once it has one, the other templates only.
  const templates = settled ? s.templates?.filter((t) => t.docType !== 'Proposal') : s.templates;
  const templateId = picked && templates?.some((t) => t.id === picked) ? picked : templates ? suggestedTemplate(templates, stageOf(s, lead).doc)?.id : undefined;
  const isAdmin = canManageTemplates(session.tenant.role);

  const generate = async () => {
    if (!templateId) return;
    setBusy(true);
    await generateDoc(lead.id, templateId);
    setBusy(false);
    setMode(null);
  };

  return (
    <div className="gs-glass cp-card op-docs" data-testid="deal-documents">
      {docs.map((d) => {
        const state = docState(d);
        return (
          <div key={d.id} className="cp-row op-doc" data-doc={d.name}>
            <span className={'op-doc-file ' + (FILE_TONE[fileExtension(d).toLowerCase()] ?? '')} aria-hidden="true">
              {fileExtension(d).toUpperCase()}
            </span>
            <span className="op-doc-text">
              <b>{d.name}</b>
              <span className="cp-sub">
                {d.source === 'uploaded' ? 'Imported' : `Generated from ${d.templateName}`} · {d.createdByName || 'someone who left'} · {docMoment(d.createdAt, s.workspace.timezone)}
                {d.sizeBytes ? ` · ${fileSize(d.sizeBytes)}` : ''}
              </span>
              <DocProgress doc={d} />
              {d.status === 'failed' && <span className="gs-error">{d.error}</span>}
              {d.status === 'ready' && d.missingFields.length > 0 && <span className="op-doc-warn">Left empty: {d.missingFields.map(opportunityCopy).join(', ')}</span>}
            </span>
            {/* The board's tag is the document type; the state shows only until it is ready. */}
            {state !== 'ready' && <span className={'gs-badge ' + (state === 'failed' ? 'red' : 'amber')}>{state === 'failed' ? 'Failed' : 'Generating'}</span>}
            <span className={'gs-badge' + (d.docType === 'Proposal' ? ' violet' : '')}>{d.docType}</span>
            {d.status === 'ready' && (
              <button type="button" className="gs-btn small" onClick={() => void downloadDoc(d)}>
                Download .{fileExtension(d)}
              </button>
            )}
            {(isAdmin || d.createdByUserId === session.userId) && !docBusy(d) && <RemoveX label={`Delete ${d.name}`} onClick={() => setDeleting(d)} testId="doc-delete" />}
          </div>
        );
      })}
      <div className={'cp-row op-docs-add' + (empty ? ' empty' : '')}>
        {/* With no documents the row is the empty state (Aleksandar's check, 4 Dec): a tile, one short line. */}
        {empty && (
          <span className="op-doc-file add" aria-hidden="true">
            <Icon name="template" size={18} />
          </span>
        )}
        <span className="op-doc-text">
          <b>Add documents</b>
          <span className="cp-sub">{settled ? 'Supporting documents: a quote, a contract or any other file.' : 'Start with the proposal.'}</span>
        </span>
        <span className="gs-seg" role="group" aria-label="Add documents">
          <button type="button" className={mode === 'generate' ? 'on' : ''} aria-pressed={mode === 'generate'} data-testid="docs-mode-generate" onClick={() => setMode(mode === 'generate' ? null : 'generate')}>
            Generate
          </button>
          <button type="button" className={mode === 'import' ? 'on' : ''} aria-pressed={mode === 'import'} data-testid="docs-mode-import" onClick={() => setMode(mode === 'import' ? null : 'import')}>
            Import
          </button>
        </span>
      </div>
      {mode === 'import' && (
        <div className="op-docs-body">
          <ImportDocuments lead={lead} hasProposal={settled} onDone={() => setMode(null)} />
        </div>
      )}
      {mode === 'generate' && !templates && (
        <div className="op-docs-body">
          {s.templatesError ? (
            <span className="gs-error" role="alert">
              {s.templatesError}{' '}
              <button type="button" className="gs-btn small" onClick={() => void loadTemplates(true)}>
                Try again
              </button>
            </span>
          ) : (
            <span className="cp-sub">Loading templates…</span>
          )}
        </div>
      )}
      {mode === 'generate' && templates && (
        <div className="op-docs-body">
          {templates.length > 0 ? (
            <div className="op-docs-gen">
              <Dropdown label="Document template" testId="docs-template" width="auto" value={templateId ?? ''} options={templates.map((t) => ({ value: t.id, label: `${t.name} · ${t.docType}` }))} onChange={setPicked} />
              {/* The Generate dialog follows the job step by step (CD-13). */}
              <button type="button" className="gs-btn small" data-testid="docs-more" onClick={() => startGeneration(lead.id)}>
                More options
              </button>
              <button type="button" className="gs-btn primary small" disabled={busy || !templateId} onClick={() => void generate()}>
                {busy ? 'Starting…' : 'Generate document'}
              </button>
            </div>
          ) : (
            <div className="op-docs-none" data-testid="docs-no-templates">
              <span className="op-doc-text">
                <b>{settled ? 'No templates besides proposals yet' : 'No document templates yet'}</b>
                <span className="cp-sub">{isAdmin ? 'Upload a Word template in Settings.' : 'Ask an owner or admin to upload one in Settings.'}</span>
              </span>
              {/* Upload a template is the way forward here; no More options (Aleksandar's check, 5 Dec). */}
              {isAdmin && (
                <span className="op-prop-actions">
                  <button type="button" className="gs-btn primary small" data-testid="docs-upload-template" onClick={() => navigate(paths.settings('templates'))}>
                    Upload a template
                  </button>
                </span>
              )}
            </div>
          )}
        </div>
      )}
      <ProposalActions lead={lead} />
      {deleting && (
        <Confirm
          title={`Delete ${deleting.name}?`}
          text="The file is removed for everyone."
          confirmLabel="Delete"
          onConfirm={() => {
            void deleteDoc(deleting);
            setDeleting(null);
          }}
          onCancel={() => setDeleting(null)}
          testId="glass-confirm"
        />
      )}
    </div>
  );
}

/** "Import my own" (CD-120): pick or drop files, give each a document type, then save them together. */
function ImportDocuments({ lead, hasProposal, onDone }: { lead: Lead; hasProposal: boolean; onDone: () => void }) {
  const { uploadDocs } = useStore();
  const [files, setFiles] = useState<{ file: File; type: UploadType | '' }[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  const add = (list: FileList | null | undefined) => {
    if (!list?.length) return;
    const picked = [...list];
    const bad = picked.map((f) => [f, uploadFileProblem(f)] as const).find(([, p]) => p);
    if (bad) return setProblem(`${bad[0].name}: ${bad[1]}`);
    if (files.length + picked.length > MAX_UPLOAD_FILES) return setProblem(`Up to ${MAX_UPLOAD_FILES} files at a time.`);
    setProblem(null);
    setFiles((cur) => [...cur, ...picked.map((file) => ({ file, type: '' as const }))]);
  };
  const untyped = files.filter((f) => !f.type).length;
  const proposals = files.filter((f) => f.type === 'Proposal').length;
  const blocker = untyped
    ? `${untyped} ${untyped === 1 ? 'file still needs' : 'files still need'} a document type`
    : proposals > 1
      ? 'Only one file can be the Proposal'
      : proposals && hasProposal
        ? 'This opportunity already has a proposal; delete it first, or pick another type'
        : null;
  const save = async () => {
    setBusy(true);
    const ok = await uploadDocs(
      lead.id,
      files.map((f) => ({ file: f.file, type: f.type as UploadType })),
    );
    setBusy(false);
    if (ok) {
      setFiles([]);
      onDone();
    }
  };

  return (
    <div data-testid="docs-import" className="op-import">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(e.dataTransfer.files);
        }}
        className={'gs-drop op-drop' + (over ? ' over' : '')}
      >
        <input
          type="file"
          multiple
          aria-label="Documents to upload"
          data-testid="docs-import-input"
          accept=".pdf,.docx,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => {
            add(e.target.files);
            e.target.value = '';
          }}
        />
        <b>
          Drop files here or <span className="op-drop-link">browse</span>
        </b>
        <span className="cp-sub">PDF, DOCX or XLSX, up to 25 MB each.</span>
      </label>
      {problem && (
        <div role="alert" className="gs-error">
          {problem}
        </div>
      )}
      {files.map((f, i) => (
        <div key={i} data-testid="docs-import-file" className="op-import-file">
          <div className="op-doc-text">
            <b>{f.file.name}</b>
            <span className="cp-sub">{fileSize(f.file.size)}</span>
          </div>
          <Dropdown<UploadType | ''>
            label={`Document type of ${f.file.name}`}
            testId="docs-import-type"
            width={210}
            placeholder="Choose a type"
            value={f.type}
            options={UPLOAD_TYPES.filter((t) => t !== 'Proposal' || !hasProposal).map((t) => ({ value: t, label: t }))}
            onChange={(type) => setFiles((cur) => cur.map((x, j) => (j === i ? { ...x, type } : x)))}
          />
          <RemoveX label={`Remove ${f.file.name}`} onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))} />
        </div>
      ))}
      {files.length > 0 && !hasProposal && <span className="cp-sub">The file typed Proposal goes for approval and to the client; the rest are supporting documents.</span>}
      {files.length > 0 && (
        <div className="op-import-actions">
          {blocker && <span className="op-doc-warn">{blocker}</span>}
          <button type="button" className="gs-btn small" disabled={busy} onClick={() => setFiles([])}>
            Cancel
          </button>
          <button type="button" className="gs-btn primary small" data-testid="docs-import-save" disabled={busy || !!blocker} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save documents'}
          </button>
        </div>
      )}
    </div>
  );
}
