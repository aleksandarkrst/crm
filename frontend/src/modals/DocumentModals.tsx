import { useEffect, useState } from 'react';
import { Modal, ModalHeader } from '../components/ui';
import { paths } from '../lib/paths';
import { DocProgress } from '../components/DocProgress';
import { Icon } from '../components/icons';
import { Dropdown, Modal as GlassModal } from '../screens/settings/parts';
import { canManageTemplates, DOC_TYPES, type DocType, docBusy, fileSize, hasLiveProposal, type ScanResult, suggestedTemplate, templateFileProblem } from '../store/documents';
import { leadById, stageOf } from '../store/selectors';
import { useStore } from '../store/store';
import { opportunityCopy } from '../store/wording';

/**
 * Generating a document on a deal (CD-13): pick a template, the worker fills it with the deal's
 * data, and the dialog follows the real job until the file is ready to download. Opens from the
 * deal's Documents tab and when a deal enters a stage whose entry document is a Proposal.
 */
export function GenerationModal() {
  const { s, set, session, navigate, generateInDialog, downloadDoc, ensureDocs, loadTemplates } = useStore();
  const lead = leadById(s, s.genLead);
  const stageDoc = lead ? stageOf(s, lead).doc : undefined;
  useEffect(() => {
    if (s.genLead) ensureDocs(s.genLead);
  }, [s.genLead, ensureDocs]);
  // One Proposal per opportunity (CD-120): once it has one, the Proposal templates aren't offered.
  const hasProposal = !!lead && hasLiveProposal(s.dealDocs[lead.id]);
  const templates = hasProposal ? s.templates?.filter((t) => t.docType !== 'Proposal') : s.templates;
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!lead) return null;
  const templateId = picked ?? (templates ? suggestedTemplate(templates, stageDoc)?.id : undefined);
  const doc = s.genDocId ? (s.dealDocs[lead.id] || []).find((d) => d.id === s.genDocId) : undefined;
  const template = templates?.find((t) => t.id === (doc?.templateId ?? templateId));
  const close = () => set({ genOpen: false, genDocId: null });

  const steps = doc
    ? [
        { label: 'Queued for the worker', done: doc.status !== 'queued' },
        { label: `Filling in ${template ? template.placeholders.filter((p) => p.known).length + ' merge fields' : 'the merge fields'} from this opportunity`, done: doc.status === 'ready' || doc.status === 'failed' },
        { label: 'Saved on the opportunity, under Documents', done: doc.status === 'ready' },
      ]
    : [];

  const isAdmin = canManageTemplates(session.tenant.role);
  const stageLine = stageDoc && stageDoc !== 'None' ? `This stage starts with a ${stageDoc}. ` : '';

  // The glass sheet (CD-558, Aleksandar's check: every dialog the opportunity page opens is in the new design).
  return (
    <GlassModal
      title={doc ? `Building ${doc.name}` : 'Generate a document'}
      desc={doc ? `From ${doc.templateName}.` : `${stageLine}Filled in with ${lead.company || lead.title}'s details.`}
      onClose={close}
      testId="generate-modal"
    >
      {/* The raw list: with a proposal the filtered one is undefined while it loads (CD-535). */}
      {!doc && s.templates === null && !s.templatesError && <p className="gs-sub op-gen-line">Loading templates…</p>}
      {!doc && s.templates === null && s.templatesError && (
        <span className="gs-error op-gen-line" role="alert">
          {s.templatesError}{' '}
          <button type="button" className="gs-btn small" onClick={() => void loadTemplates(true)}>
            Try again
          </button>
        </span>
      )}

      {!doc && templates && templates.length === 0 && (
        <div className="op-gen-empty" data-testid="generate-no-templates">
          <span className="op-doc-file add" aria-hidden="true">
            <Icon name="template" size={18} />
          </span>
          <span className="op-doc-text">
            <b>No document templates yet</b>
            <span className="cp-sub">{isAdmin ? 'Upload a Word template in Settings. A starter template is there to download.' : 'Ask an owner or admin to upload one in Settings.'}</span>
          </span>
        </div>
      )}

      {!doc && templates && templates.length > 0 && (
        <div className="gs-label">
          Template
          <Dropdown label="Template" testId="generate-template" width="100%" value={templateId ?? ''} options={templates.map((t) => ({ value: t.id, label: `${t.name} · ${t.docType}` }))} onChange={setPicked} />
        </div>
      )}

      {doc && (
        <div className="op-gen-steps" data-testid="generate-steps">
          {steps.map((step, i) => {
            const current = !step.done && (i === 0 || steps[i - 1]!.done) && docBusy(doc);
            return (
              <div key={step.label} className={'op-gen-step' + (step.done ? ' done' : current ? ' now' : '')}>
                <span className="op-gen-dot" aria-hidden="true">
                  {step.done && <Icon name="check" size={11} />}
                </span>
                {step.label}
              </div>
            );
          })}
          <DocProgress doc={doc} />
          {doc.status === 'failed' && <span className="gs-error">{doc.error || 'The document could not be generated.'}</span>}
          {doc.status === 'ready' && doc.missingFields.length > 0 && <span className="op-doc-warn">Left empty because the opportunity has no value yet: {doc.missingFields.map(opportunityCopy).join(', ')}.</span>}
        </div>
      )}

      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={close}>
          Close
        </button>
        {!doc && templates && templates.length === 0 && isAdmin && (
          <button
            type="button"
            className="gs-btn primary"
            onClick={() => {
              close();
              navigate(paths.settings('templates'));
            }}
          >
            Upload a template
          </button>
        )}
        {!doc && templateId && (
          <button
            type="button"
            className="gs-btn primary"
            data-testid="generate-start"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await generateInDialog(templateId);
              setBusy(false);
            }}
          >
            {busy ? 'Starting…' : 'Generate'}
          </button>
        )}
        {doc && (
          <button type="button" className="gs-btn primary" disabled={doc.status !== 'ready'} onClick={() => void downloadDoc(doc)}>
            {docBusy(doc) ? 'Generating…' : 'Download .docx'}
          </button>
        )}
      </div>
    </GlassModal>
  );
}

/**
 * Uploading or replacing a template (owners and admins): the file is checked and its merge fields
 * listed before it is saved, so a typo like {{deal.amoutn}} shows up as "not recognised" right away.
 * Edit (CD-487) prefills name and type and replaces the .docx in place.
 */
export function NewTemplateModal() {
  const { s, set, uploadTemplate, replaceTemplate, scanTemplate } = useStore();
  const editing = s.templateEditing;
  const [docType, setDocType] = useState<DocType>(editing?.docType ?? 'Proposal');
  const [name, setName] = useState(editing?.name ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState<'' | 'scan' | 'save'>('');
  const close = () => set({ templateOpen: false, templateEditing: null });

  const pick = async (f: File | undefined) => {
    setScan(null);
    setProblem('');
    setFile(f ?? null);
    if (!f) return;
    const bad = templateFileProblem(f);
    if (bad) return setProblem(bad);
    if (!name.trim()) setName(f.name.replace(/\.docx$/i, ''));
    setBusy('scan');
    try {
      setScan(await scanTemplate(f));
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy('');
    }
  };

  const save = async () => {
    if (!file || !scan) return;
    setBusy('save');
    try {
      if (editing) await replaceTemplate(editing.id, file, name.trim(), docType);
      else await uploadTemplate(file, name.trim(), docType);
      close();
    } catch (err) {
      setProblem((err as Error).message);
      setBusy('');
    }
  };

  const unknown = scan?.placeholders.filter((p) => !p.known) ?? [];
  const known = scan?.placeholders.filter((p) => p.known) ?? [];

  return (
    <Modal maxWidth={600} onClose={close}>
      <ModalHeader
        title={editing ? 'Edit template' : 'New template'}
        sub={
          editing
            ? 'Upload a new Word document to replace this template. Documents already generated from it are kept; new generations use the updated file.'
            : 'Upload the Word document you already use. Every {{parameter}} it contains becomes a merge field the CRM fills from the opportunity.'
        }
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
        <span className="caps">Document type</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {DOC_TYPES.map((d) => (
            <button key={d} type="button" className={docType === d ? 'choice-pill on' : 'choice-pill'} onClick={() => setDocType(d)}>
              {d}
            </button>
          ))}
        </div>
      </div>
      <label className="form-label">
        Template name
        <input className="form-input" placeholder="e.g. Proposal — brand programme v1" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
      </label>
      <label
        style={{ position: 'relative', cursor: 'pointer', textAlign: 'left', border: `1px dashed ${scan ? '#14503C' : '#CAD3CE'}`, background: scan ? '#E7F2EE' : '#F5F7F6', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 5 }}
      >
        <input
          type="file"
          aria-label="Template file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
          onChange={(e) => void pick(e.target.files?.[0])}
        />
        <span style={{ fontSize: 13.5, fontWeight: 600 }}>{file ? file.name : editing ? 'Upload a new .docx to replace the file' : 'Upload a .docx'}</span>
        <span style={{ fontSize: 12.5, color: 'var(--text-2)', lineHeight: 1.45 }}>
          {busy === 'scan'
            ? 'Checking the document…'
            : scan
              ? `Scanned · ${fileSize(scan.sizeBytes)} · ${known.length} merge field${known.length === 1 ? '' : 's'} recognised${unknown.length ? `, ${unknown.length} not` : ''}`
              : editing
                ? `Current file: ${editing.fileName}. Word (.docx), up to 5 MB.`
                : 'Word (.docx), up to 5 MB. Write merge fields in double braces, e.g. {{company.name}}; the reference below the templates lists them all.'}
        </span>
      </label>
      {problem && <div style={{ fontSize: 12.5, color: 'var(--danger)', lineHeight: 1.5 }}>{problem}</div>}
      {scan && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 9, background: 'var(--bg-soft)', borderRadius: 10, padding: 14 }}>
          <span className="caps">Parameters found</span>
          {scan.placeholders.length === 0 && <span style={{ fontSize: 12.5, color: 'var(--text-2)' }}>None. The document will be copied as it is.</span>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
            {scan.placeholders.map((p) => (
              <span key={p.tag} style={{ fontSize: 12, background: 'var(--white)', border: `1px solid ${p.known ? 'var(--border)' : 'var(--danger)'}`, borderRadius: 6, padding: '5px 9px', color: 'var(--ink)' }}>
                {p.tag === 'lines' ? '{{#lines}}' : `{{${p.tag}}}`} <span style={{ color: p.known ? 'var(--muted)' : 'var(--danger)' }}>→ {p.known ? opportunityCopy(p.label ?? '') : 'not recognised'}</span>
              </span>
            ))}
          </div>
          <span style={{ fontSize: 12.5, color: 'var(--text-2)', lineHeight: 1.5 }}>
            These fill automatically each time the template runs. {unknown.length ? 'Anything not recognised stays in the document as written; fix the spelling in Word and upload again.' : ''}
          </span>
        </div>
      )}
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={close}>
          Cancel
        </button>
        <button type="button" className={scan && name.trim() && !busy ? 'btn btn-primary' : 'btn btn-disabled'} disabled={!scan || !name.trim() || !!busy} onClick={() => void save()}>
          {busy === 'save' ? 'Saving…' : editing ? 'Save changes' : 'Save template'}
        </button>
      </div>
    </Modal>
  );
}
