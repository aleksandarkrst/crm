import { useRef, useState } from 'react';
import { CustomFieldInputs, customFieldsForCreate } from '../components/CustomFields';
import { Popover } from '../components/Popover';
import { Chevron, Modal, ModalHeader, ModalTitle } from '../components/ui';
import { type CustomFieldPatch, type CustomFieldType, LOST_REASONS, type LostReason } from '../lib/api';
import { paths } from '../lib/paths';
import { checkActivityCode, checkMb } from '../lib/serbianIds';
import { deviceTimeZone } from '../lib/timeZones';
import { DateRangePicker } from '../components/DateRangePicker';
import { Icon } from '../components/icons';
import { Confirm, Dropdown, Modal as GlassModal, useEscape } from '../screens/settings/parts';
import { STATUS_TAG_TONE } from '../store/companyPage';
import { countsInDecision, NOT_INVOLVED } from '../store/companyBoard';
import { BUYER_ROLES, CHANNEL_LABELS, FIELD_TYPES, SALE_TYPES } from '../store/seed';
import { allPeople, COMPANY_STATUS_LABELS, companyContacts, companyLabels, companyReadiness, companyRecords, customFieldsOf, EMPTY, memberLabels, opportunityName, pipelineBlocked, leadById, stageOf, stagesFor, todayIso, valueTotal } from '../store/selectors';
import { companyContactsToPick, contactLine, dealTitle, funnelCard, leadReason } from '../store/newDeal';
import { fold, foldIncludes } from '../store/search';
import { useStore } from '../store/store';
import type { ChannelCode, CompanyStatus, Lead, SaleType } from '../store/types';
import { GenerationModal, NewTemplateModal } from './DocumentModals';
import { DealProductsDialog } from './DealProductsDialog';
import { MeetingDialog } from './MeetingDialog';
import { NewCompanyDialog } from './NewCompanyDialog';
import { NewContactDialog } from './NewContactDialog';
import { NewProjectDialog } from './NewProjectDialog';
import { NewTaskDialog } from './NewTaskDialog';
import { NewWorkOrderDialog } from './NewWorkOrderDialog';
import { ProductModal } from './ProductModal';
import { InviteDialog } from '../screens/employees/InviteDialog';

/** Every overlay in the app; open/closed state lives in the store. */
export function Modals() {
  const { s } = useStore();
  return (
    <>
      {s.genOpen && <GenerationModal />}
      {s.newLeadOpen && <NewDealModal />}
      {s.newCompanyOpen && <NewCompanyDialog />}
      {s.taskOpen && <NewTaskModal />}
      {s.contactOpen && <NewContactDialog />}
      {s.personaOpen && <NewPersonaModal />}
      {s.templateOpen && <NewTemplateModal />}
      {s.fieldOpen && <NewFieldModal />}
      {s.drill && <DrillModal />}
      {s.productOpen && <ProductModal />}
      {s.inviteOpen && <InviteDialog />}
      {s.dealProductsId && <DealProductsDialog />}
      {s.lostLeadId && <MarkLostModal />}
      {s.meetingDialog && <MeetingDialog />}
      {s.newProject && <NewProjectDialog />}
      {s.newTask && <NewTaskDialog />}
      {s.newWorkOrder && <NewWorkOrderDialog />}
    </>
  );
}

/** A required field's label: its name and the red asterisk. */
const Req = ({ children }: { children: React.ReactNode }) => (
  <span>
    {children}
    <span className="gs-req" aria-hidden="true">
      *
    </span>
  </span>
);

/**
 * New opportunity (CD-360; the redesign, CD-556, board C-Pipeline): only for a company that is an
 * opportunity or a client. Leads are listed but can't be picked, each with what it misses. One passed
 * in (from its page) says why it can't take one, with a link to complete it; only from the meeting
 * form is it completed right here. "New company" opens the New company dialog over this one and comes
 * back with the new company selected. The name (else the company's) is optional. There is no value:
 * it comes from the opportunity's products (Aleksandar, CD-556 local check). The primary contact is
 * one of the company's contacts, picked from a list; New contact there opens the New contact dialog
 * over this one and comes back with the new contact selected. The selected company carries no status
 * tag (the list does). The funnel is a card with its stage bar; the sale type has no default and is required.
 */
function NewDealModal() {
  const { s, set, flash, createDeal, openCompany } = useStore();
  const [busy, setBusy] = useState(false);
  const records = companyRecords(s);
  const labels = companyLabels(records);
  // Unknown (not loaded here) shows no status label, as pipelineBlocked leaves it to the API.
  const statusOf = (id: string): CompanyStatus | undefined => s.extraCompanies.find((c) => c.id === id)?.status;
  const companies = records
    .map((c) => {
      const blocked = pipelineBlocked(s, c.id);
      return { value: c.id, label: labels.get(c.id) ?? c.name, pib: c.pib, status: statusOf(c.id), blocked, reason: blocked ? leadReason(companyReadiness(s, c.id).blockers) : '' };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
  // The company passed in (even a lead: the dialog says why it can't take one); else none yet.
  const [company, setCompany] = useState(() => (s.newLeadCompanyId && companies.some((c) => c.value === s.newLeadCompanyId) ? s.newLeadCompanyId : ''));
  const [contactPick, setContactPick] = useState<string | null>(s.newLeadContactId);
  const [name, setName] = useState('');
  const [saleType, setSaleType] = useState<SaleType | null>(null);
  const [saleTypeMissing, setSaleTypeMissing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  // The company New company made (it opens over this dialog) comes back selected.
  const [madeSeen, setMadeSeen] = useState(s.newLeadCompanyId);
  if (s.newLeadCompanyId !== madeSeen) {
    setMadeSeen(s.newLeadCompanyId);
    if (s.newLeadCompanyId && companies.some((c) => c.value === s.newLeadCompanyId)) {
      setCompany(s.newLeadCompanyId);
      setContactPick(null);
    }
  }
  // The contact New contact made (it opens over this dialog) comes back selected.
  const [contactSeen, setContactSeen] = useState(s.newLeadContactId);
  if (s.newLeadContactId !== contactSeen) {
    setContactSeen(s.newLeadContactId);
    if (s.newLeadContactId) setContactPick(s.newLeadContactId);
  }
  const type = s.funnels[s.newLeadType] ? s.newLeadType : Object.keys(s.funnels)[0]!;
  // The company list (CD-360 QA): searchable by name or PIB; a lead is listed, dimmed, with what it misses.
  const [pickOpen, setPickOpen] = useState(false);
  const [q, setQ] = useState('');
  const pickRef = useRef<HTMLButtonElement>(null);
  const query = fold(q.trim());
  const shown = query ? companies.filter((c) => foldIncludes(c.label, query) || c.pib.replace(/\s/g, '').includes(query.replace(/\s/g, ''))) : companies;
  const closePick = () => {
    setPickOpen(false);
    setQ('');
  };
  // While the list is open it is the top of the glass Escape stack: Escape closes it, not the sheet.
  useEscape(pickOpen, () => {
    closePick();
    pickRef.current?.focus();
  });

  const companyRec = records.find((c) => c.id === company);
  const companyStatus = companyRec ? statusOf(companyRec.id) : undefined;
  // A lead, or a Not interested company that isn't complete: listed, not eligible.
  const isLead = !!companyRec && pipelineBlocked(s, companyRec.id);
  const missing = isLead ? companyReadiness(s, companyRec.id).blockers : [];
  const people = companyRec ? companyContactsToPick(allPeople(s), companyRec.id) : [];
  // The one picked (or passed in), else the company's first contact; none when it has none.
  const contact = people.find((p) => p.contactId === contactPick) ?? people[0];
  // The contact list: searchable (when it is long) by name, job title or e-mail, New contact at its foot.
  const [ctOpen, setCtOpen] = useState(false);
  const [ctQ, setCtQ] = useState('');
  const ctRef = useRef<HTMLButtonElement>(null);
  const ctQuery = fold(ctQ.trim());
  const ctShown = ctQuery ? people.filter((p) => foldIncludes(p.name, ctQuery) || foldIncludes(p.role, ctQuery) || foldIncludes(p.email, ctQuery)) : people;
  const closeCt = () => {
    setCtOpen(false);
    setCtQ('');
  };
  useEscape(ctOpen, () => {
    closeCt();
    ctRef.current?.focus();
  });
  const [custom, setCustom] = useState<CustomFieldPatch>({});
  // From the meeting form (CD-213): the meeting's company (as passed in when it opened) stays, and the
  // dialog shows above the meeting's.
  const [meetingCompany] = useState(() => (s.newLeadForMeeting ? s.newLeadCompanyId : null));
  const forMeeting = !!meetingCompany && company === meetingCompany;
  // Only there is a lead completed in the dialog (leaving would drop the meeting); the form has no PIB field.
  const fillHere = forMeeting && missing.length > 0 && !missing.includes('Company ID (PIB)');
  const close = () => set({ newLeadOpen: false, newLeadCompanyId: null, newLeadContactId: null, newLeadForMeeting: false });
  // Escape, the backdrop and × ask before dropping what was typed; Cancel doesn't.
  const dismiss = () => (name.trim() || Object.keys(custom).length ? setDiscarding(true) : close());

  const create = async () => {
    if (!companyRec || isLead) return;
    if (!saleType) return setSaleTypeMissing(true);
    const fields = customFieldsForCreate(customFieldsOf(s, 'deal'), custom);
    if ('missing' in fields) return flash(`Fill in ${fields.missing} first`);
    setBusy(true);
    await createDeal({
      company: { id: companyRec.id, name: companyRec.name },
      contact: contact ? { contactId: contact.contactId, name: contact.name } : null,
      segment: type,
      saleType,
      title: dealTitle(name, companyRec.name),
      ...(customFieldsOf(s, 'deal').length ? { customFields: fields.values } : {}),
    });
    setBusy(false);
  };

  const companyLabel = companyRec ? (labels.get(companyRec.id) ?? companyRec.name) : companies.length ? 'Select a company' : 'No companies yet';
  return (
    <GlassModal title="New opportunity" onClose={dismiss} wide stacked={s.newLeadForMeeting} testId="new-deal-dialog">
      <div className="gs-label">
        <Req>Company</Req>
        <div className="gs-dd" style={{ width: '100%' }}>
          <button
            ref={pickRef}
            type="button"
            className="gs-ddb"
            style={{ width: '100%' }}
            data-testid="new-deal-company"
            value={company}
            disabled={forMeeting}
            aria-haspopup="dialog"
            aria-expanded={pickOpen}
            aria-label={`Company: ${companyRec ? companyLabel : 'not set'}`}
            onClick={() => (pickOpen ? closePick() : setPickOpen(true))}
          >
            {/* No status tag on the selected company (Aleksandar, CD-556): only the list shows it. */}
            <span className={'v' + (companyRec ? '' : ' gs-placeholder')}>{companyLabel}</span>
            {!forMeeting && <Chevron />}
          </button>
        </div>
        {pickOpen && (
          <Popover anchor={pickRef} onClose={closePick} className="gs-tokens nd-pop" label="Pick the company" testId="new-deal-company-pop">
            <input className="gs-input s" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or company ID" aria-label="Search companies" data-testid="new-deal-company-search" autoFocus />
            <div className="nd-list">
              {shown.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  className={'gs-opt with-hint' + (o.value === company ? ' on' : '') + (o.blocked ? ' nd-off' : '')}
                  value={o.value}
                  data-testid="new-deal-company-option"
                  aria-current={o.value === company}
                  // A lead can't be picked: it stays in the list, dimmed, saying what it misses.
                  aria-disabled={o.blocked || undefined}
                  title={o.blocked ? 'Only an opportunity or a client can enter the Pipeline' : undefined}
                  onClick={() => {
                    if (o.blocked) return;
                    setCompany(o.value);
                    setContactPick(null);
                    closePick();
                  }}
                >
                  <span className="gs-opt-text">
                    <span>{o.label}</span>
                    <span className="gs-sub">{o.blocked ? o.reason : o.pib ? 'Company ID ' + o.pib : EMPTY}</span>
                  </span>
                  {o.status && <span className={'gs-badge ' + STATUS_TAG_TONE[o.status]}>{COMPANY_STATUS_LABELS[o.status]}</span>}
                </button>
              ))}
              {!shown.length && <span className="nd-none">{query ? `No company matches “${q.trim()}”.` : 'No companies yet.'}</span>}
            </div>
            {!s.newLeadForMeeting && (
              // A new company is a lead: New company opens over this dialog and comes back with it selected.
              // Not from a meeting form: the meeting's company is the one it needs.
              <button
                type="button"
                className="gs-opt nd-new"
                data-testid="new-deal-add-company"
                onClick={() => {
                  closePick();
                  // The Company field is what New company gives the focus back to.
                  pickRef.current?.focus();
                  set({ newCompanyOpen: true });
                }}
              >
                <Icon name="plus" size={13} />
                New company
              </button>
            )}
          </Popover>
        )}
      </div>
      {isLead && companyRec && (
        <div className="nd-warn" data-testid="new-deal-lead" role="alert">
          <Icon name="warn" size={18} />
          <span>
            <b>{companyRec.name} {companyStatus === 'lead' ? 'is still a lead.' : "is Not interested and isn't complete."}</b> {leadReason(missing)}. Only an opportunity or a client can enter the Pipeline.{' '}
            {fillHere ? (
              'Fill in what is missing here, and it can take the opportunity.'
            ) : s.newLeadForMeeting ? (
              // Leaving would drop the meeting, and the form here has no PIB (or nothing to fill in).
              missing.length ? (
                'Save the meeting without it, then complete the company on its page.'
              ) : (
                'Save the meeting without it, then change the company’s status on its page.'
              )
            ) : (
              <button
                type="button"
                className="cl-link"
                data-testid="new-deal-complete-company"
                onClick={() => {
                  close();
                  openCompany(companyRec.id);
                }}
              >
                {/* Set back to Lead by hand, there is nothing to complete: its status is changed on its page. */}
                {missing.length ? 'Complete the company' : 'Open the company to change its status'}
              </button>
            )}
          </span>
        </div>
      )}
      {fillHere && companyRec && <CompleteCompany companyId={companyRec.id} />}
      {!companies.length && <span className="gs-sub">Add one with New company: once it is complete it can take an opportunity.</span>}
      <label className="gs-label">
        <span>Opportunity name</span>
        <input className="gs-input" value={name} maxLength={200} placeholder={companyRec?.name ?? 'Opportunity name'} onChange={(e) => setName(e.target.value)} data-testid="new-deal-name" />
      </label>
      <div className="gs-label">
        <span>Primary contact</span>
        <div className="gs-dd" style={{ width: '100%' }}>
          <button
            ref={ctRef}
            type="button"
            className="gs-ddb"
            style={{ width: '100%' }}
            data-testid="new-deal-contact"
            value={contact?.contactId ?? ''}
            disabled={!companyRec}
            aria-haspopup="dialog"
            aria-expanded={ctOpen}
            aria-label={`Primary contact: ${contact?.name ?? 'not set'}`}
            onClick={() => (ctOpen ? closeCt() : setCtOpen(true))}
          >
            <span className={'v' + (contact ? '' : ' gs-placeholder')}>{!companyRec ? 'Select a company first' : contact ? contact.name : 'Pick or add a contact'}</span>
            <Chevron />
          </button>
        </div>
        {ctOpen && companyRec && (
          <Popover anchor={ctRef} onClose={closeCt} className="gs-tokens nd-pop" label="Pick the primary contact" testId="new-deal-contact-pop">
            {people.length > 5 && <input className="gs-input s" value={ctQ} onChange={(e) => setCtQ(e.target.value)} placeholder="Search contacts" aria-label="Search contacts" data-testid="new-deal-contact-search" autoFocus />}
            <div className="nd-list">
              {ctShown.map((p) => (
                <button
                  key={p.contactId}
                  type="button"
                  className={'gs-opt with-hint' + (p.contactId === contact?.contactId ? ' on' : '')}
                  value={p.contactId}
                  data-testid="new-deal-contact-option"
                  aria-current={p.contactId === contact?.contactId}
                  onClick={() => {
                    setContactPick(p.contactId!);
                    closeCt();
                    ctRef.current?.focus();
                  }}
                >
                  <span className="gs-opt-text">
                    <span>{p.name}</span>
                    <span className="gs-sub">{contactLine(p.role, p.buyerRole)}</span>
                  </span>
                </button>
              ))}
              {!ctShown.length && <span className="nd-none">{ctQuery ? `No contact matches “${ctQ.trim()}”.` : `${companyRec.name} has no contacts yet.`}</span>}
            </div>
            {/* A new contact goes into Contacts, at this company, and comes back selected. */}
            <button
              type="button"
              className="gs-opt nd-new"
              data-testid="new-deal-add-contact"
              onClick={() => {
                closeCt();
                ctRef.current?.focus();
                set({ contactOpen: true, contactCompanyId: companyRec.id, contactDealId: '' });
              }}
            >
              <Icon name="plus" size={13} />
              New contact
            </button>
          </Popover>
        )}
      </div>
      <div className="gs-label">
        <Req>Funnel</Req>
        <div className="nd-choices" role="radiogroup" aria-label="Funnel">
          {Object.values(s.funnels).map((f) => {
            const card = funnelCard(f, f.id === type);
            return (
              <button key={f.id} type="button" role="radio" aria-checked={f.id === type} data-testid="new-deal-funnel" className={'nd-choice nd-funnel' + (f.id === type ? ' on' : '')} onClick={() => set({ newLeadType: f.id })}>
                <span className="nd-fhead">
                  <b>{f.label}</b>
                  <span>
                    {card.count} {card.count === 1 ? 'stage' : 'stages'}
                  </span>
                </span>
                {f.note && <span>{f.note}</span>}
                <span className="nd-fbar" aria-hidden="true">
                  {card.bar.map((b, i) => (
                    <i key={i} title={b.name} style={{ background: b.tone }} />
                  ))}
                </span>
                <span className="nd-fend">
                  {card.first} to {card.last}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="gs-label">
        <Req>Sale type</Req>
        <span className="gs-seg nd-seg" role="radiogroup" aria-label="Sale type" aria-required="true">
          {SALE_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={saleType === t.id}
              data-testid={'new-deal-sale-' + t.id}
              className={saleType === t.id ? 'on' : ''}
              onClick={() => {
                setSaleType(t.id);
                setSaleTypeMissing(false);
              }}
            >
              {t.name}
            </button>
          ))}
        </span>
        <span className="gs-sub">{SALE_TYPES.map((t) => `${t.name}: ${t.note.charAt(0).toLowerCase()}${t.note.slice(1)}`).join(' ')}</span>
        {saleTypeMissing && (
          <span className="gs-error" role="alert">
            Pick the sale type.
          </span>
        )}
      </div>
      <CustomFieldInputs entity="deal" values={custom} onChange={setCustom} glass />
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={close}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" data-testid="new-deal-create" disabled={busy || !companyRec || isLead} title={isLead ? "A lead can't enter the Pipeline yet" : !companyRec ? 'Select a company first' : undefined} onClick={() => void create()}>
          {busy ? 'Creating…' : 'Create opportunity'}
        </button>
      </div>
      {discarding && <Confirm title="Discard this opportunity?" text="What you entered here is not saved." confirmLabel="Discard" onConfirm={close} onCancel={() => setDiscarding(false)} testId="new-deal-discard" />}
    </GlassModal>
  );
}

/**
 * What a lead misses, filled in right in the New opportunity dialog (CD-360): only the missing
 * identity fields, and the missing details of the contact closest to qualifying (or a new contact
 * when it has none). Saving makes it an opportunity, so the dialog can go on.
 */
function CompleteCompany({ companyId }: { companyId: string }) {
  const { s, session, completeCompany } = useStore();
  const extra = s.extraCompanies.find((c) => c.id === companyId);
  const blank = (v: string | undefined) => !v || !v.trim();
  const fields = ([['mb', 'Matični broj', '8 digits'], ['address', 'Street', 'Street and number'], ['city', 'City', 'City'], ['postalCode', 'Postal code', '21000'], ['activityCode', 'Šifra delatnosti', '4 digits, e.g. 6201']] as const).filter(([k]) => blank(extra?.[k]));
  // The company's owner is one of the checks (CD-533); without one the form asks for it, you first.
  const needsOwner = !extra?.ownerId;
  const people = companyContacts(s, companyId);
  // A contact counts by its role in the decision alone (CD-534): the one without any role is the
  // smallest step, else whoever is not involved; a company without contacts gets a new one.
  const ready = people.some((p) => countsInDecision(p.buyerRole));
  const person = ready ? undefined : (people.find((p) => blank(p.buyerRole)) ?? people[0]);
  const [values, setValues] = useState<Record<string, string>>({ ownerId: session.userId });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));
  const members = [...memberLabels(s)].map(([value, label]) => ({ value, label: value === session.userId ? `${label} (me)` : label }));

  const save = async () => {
    const errs: Record<string, string> = {};
    const company: Record<string, string> = {};
    for (const [k, label] of fields) {
      const v = (values[k] ?? '').trim();
      if (!v) errs[k] = `Fill in the ${label.toLowerCase()}`;
      const checked = k === 'mb' ? checkMb(v) : k === 'activityCode' ? checkActivityCode(v) : null;
      if (v && checked && !checked.ok) errs[k] = checked.error;
      company[k] = checked?.ok ? checked.value : v;
    }
    if (needsOwner) {
      if (!values.ownerId) errs.ownerId = 'Pick the company owner';
      else company.ownerUserId = values.ownerId;
    }
    if (!ready && !person && !(values.fullName ?? '').trim()) errs.fullName = 'Name the contact';
    if (!ready && !values.buyerRole) errs.buyerRole = 'Pick the role in the decision';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const details = ready ? {} : { buyerRole: values.buyerRole! };
    setBusy(true);
    await completeCompany(companyId, company, ready ? null : person?.contactId ? { id: person.contactId, patch: details } : { create: { fullName: values.fullName!.trim(), ownerUserId: session.userId, ...details } });
    setBusy(false);
  };

  // The role and the owner are glass dropdowns (CD-556: nothing native in the redesigned dialog).
  const pick = (k: string) => (v: string) => setValues((x) => ({ ...x, [k]: v }));
  const field = (k: string, label: string, input: React.ReactNode, div?: boolean) => {
    const Tag = div ? 'div' : 'label';
    return (
      <Tag key={k} className="gs-label">
        <span>{label}</span>
        {input}
        {errors[k] && (
          <span role="alert" className="gs-error">
            {errors[k]}
          </span>
        )}
      </Tag>
    );
  };
  return (
    <div data-testid="new-deal-complete-form" className="nd-complete">
      {(fields.length > 0 || needsOwner) && (
        <div className="td-dialog-row">
          {fields.map(([k, label, ph]) => field(k, label, <input className="gs-input s" aria-label={label} placeholder={ph} value={values[k] ?? ''} aria-invalid={!!errors[k]} onChange={set(k)} />))}
          {needsOwner &&
            field(
              'ownerId',
              'Company owner',
              <Dropdown label="Company owner" value={values.ownerId ?? ''} options={members} onChange={pick('ownerId')} width="100%" testId="new-deal-complete-owner" />,
              true,
            )}
        </div>
      )}
      {!ready && (
        <>
          <b className="nd-person">{person ? person.name : 'A contact'}</b>
          <div className="td-dialog-row">
            {!person && field('fullName', 'Full name', <input className="gs-input s" aria-label="Contact name" value={values.fullName ?? ''} aria-invalid={!!errors.fullName} onChange={set('fullName')} />)}
            {field(
              'buyerRole',
              'Role in the decision',
              // Not involved wouldn't count: it isn't offered here.
              <Dropdown
                label="Role in the decision"
                value={values.buyerRole ?? ''}
                placeholder="Pick one"
                options={BUYER_ROLES.filter((r) => r !== NOT_INVOLVED).map((r) => ({ value: r, label: r }))}
                onChange={pick('buyerRole')}
                width="100%"
                testId="new-deal-complete-role"
              />,
              true,
            )}
          </div>
        </>
      )}
      <span>
        <button type="button" className="gs-btn small" data-testid="new-deal-complete-save" disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save and continue'}
        </button>
      </span>
    </div>
  );
}

/**
 * "New task", or the same dialog editing a task (CD-27: `taskEditId`). An edited task keeps its deal
 * and stage; its title, owner, due date, channel and note can change.
 */
function NewTaskModal() {
  const { s } = useStore();
  return s.taskQuick && !s.taskEditId ? <QuickTodoModal /> : <TaskModal />;
}

/**
 * Today's "+ To-do" (CD-532): the opportunity first, with nothing preselected, then the title, the
 * due date and the owner (you). The to-do goes on the opportunity's current stage, with its channel.
 */
function QuickTodoModal() {
  const { s, set, flash, addLeadTask, session } = useStore();
  const members = s.team.filter((m) => m.status === 'Active');
  const [leadId, setLeadId] = useState('');
  const [title, setTitle] = useState('');
  // Today is your own day (CD-532): this device's time zone, else the workspace's.
  const [due, setDue] = useState(todayIso(deviceTimeZone() ?? s.workspace.timezone));
  const [ownerId, setOwnerId] = useState(members.some((m) => m.id === session.userId) ? session.userId : (members[0]?.id ?? ''));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const close = () => set({ taskOpen: false, taskQuick: false });
  // Lost opportunities have no work left; the rest by name.
  const options = s.leads
    .filter((l) => l.outcome !== 'lost')
    .map((l) => ({ id: l.id, name: l.title?.trim() ? `${opportunityName(l)}, ${l.company}` : l.company }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const submit = async () => {
    const lead = leadById(s, leadId);
    if (!lead) return setError('Pick the opportunity this to-do belongs to.');
    if (!title.trim()) return setError('Give the to-do a title.');
    setError('');
    setBusy(true);
    const stage = stageOf(s, lead);
    const ok = await addLeadTask({ leadId: lead.id, stageId: stage.id, title, channel: stage.channel, due, ownerId, note: '' });
    setBusy(false);
    if (ok) {
      set({ taskOpen: false, taskQuick: false, taskLeadId: lead.id });
      flash('To-do added');
    }
  };

  // The glass sheet of the redesign (CD-530): the Settings modal, glass dropdowns and a dd.mm.yyyy date field.
  return (
    <GlassModal title="New to-do" desc="It shows on Today and on the opportunity's timeline." onClose={close} testId="todo-dialog">
      <div className="gs-label">
        Opportunity
        <Dropdown label="Opportunity" value={leadId} placeholder={options.length ? 'Pick an opportunity' : 'No opportunities yet'} options={options.map((o) => ({ value: o.id, label: o.name }))} onChange={(v) => setLeadId(v)} width="100%" testId="todo-opportunity" />
      </div>
      <label className="gs-label">
        Title
        <input className="gs-input" data-testid="todo-title" placeholder="e.g. Send the revised offer" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
      </label>
      <div className="td-dialog-row">
        <div className="gs-label">
          Due date
          <DateRangePicker glass single label="Due date" value={due ? { from: due, to: due } : null} month={due.slice(0, 7)} placeholder="dd.mm.yyyy" onChange={(r) => setDue(r.from)} testId="todo-due" />
        </div>
        <div className="gs-label">
          Owner
          <Dropdown label="Owner" value={ownerId} options={members.map((m) => ({ value: m.id, label: m.name }))} onChange={(v) => setOwnerId(v)} width="100%" testId="todo-owner" />
        </div>
      </div>
      {error && (
        <span className="gs-error" role="alert">
          {error}
        </span>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={close}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" data-testid="todo-add" disabled={busy} onClick={() => void submit()}>
          {busy ? 'Adding…' : 'Add to-do'}
        </button>
      </div>
    </GlassModal>
  );
}

/**
 * New task and Edit task (CD-28; the glass design since CD-536, Aleksandar's rule of 4 Dec: every
 * dialog on a redesigned page is glass too). A task outside the playbook still belongs to an
 * opportunity and one of its funnel's stages; its channel, due date (the glass calendar), owner and
 * notes. The title and the opportunity carry the red asterisk.
 */
function TaskModal() {
  const { s, set, flash, addLeadTask, updateLeadTask, session } = useStore();
  const editing = s.leadTasks.find((t) => t.id === s.taskEditId);
  const initialLead = leadById(s, editing?.leadId) || s.leads.find((l) => l.id === s.taskLeadId) || s.leads[0];
  const [leadId, setLeadId] = useState(initialLead?.id ?? '');
  const lead = leadById(s, leadId);
  const [stageId, setStageId] = useState(editing?.stageId ?? (initialLead ? stageOf(s, initialLead).id : ''));
  const [title, setTitle] = useState(editing?.title ?? '');
  const [channel, setChannel] = useState<ChannelCode>(editing?.channel ?? (initialLead ? stageOf(s, initialLead).channel : 'RS'));
  const [due, setDue] = useState(editing ? editing.due : todayIso(s.workspace.timezone));
  const members = s.team.filter((m) => m.status === 'Active');
  const [ownerId, setOwnerId] = useState(editing ? editing.ownerId : members.some((m) => m.id === session.userId) ? session.userId : (members[0]?.id ?? ''));
  const [note, setNote] = useState(editing?.note ?? '');
  const close = () => set({ taskOpen: false, taskEditId: null });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const pickLead = (id: string) => {
    setLeadId(id);
    const l = leadById(s, id);
    if (l) {
      setStageId(stageOf(s, l).id);
      setChannel(stageOf(s, l).channel);
    }
  };
  const submit = async () => {
    if (!title.trim()) return setError('Give the task a title.');
    if (!lead) return setError('Pick the company and opportunity this task belongs to.');
    setError('');
    if (editing) {
      updateLeadTask(editing.id, { title, channel, due, ownerId, note });
      close();
      return;
    }
    setBusy(true);
    const ok = await addLeadTask({ leadId: lead.id, stageId, title, channel, due, ownerId, note });
    setBusy(false);
    if (ok) {
      set({ taskOpen: false, taskLeadId: lead.id });
      flash('Task added to ' + lead.company + ' · shows in Today');
    }
  };
  // A former member who still owns the task stays listed, marked as such.
  const owners = [
    ...(members.some((m) => m.id === ownerId) ? [] : [{ value: ownerId, label: ownerId ? (editing?.ownerName ?? 'Former member') + ' (former member)' : 'No owner' }]),
    ...members.map((m) => ({ value: m.id, label: m.name })),
  ];
  const req = (
    <span className="gs-req" aria-hidden="true">
      *
    </span>
  );

  return (
    <GlassModal title={editing ? 'Edit task' : 'New task'} desc="It shows in Today and on the opportunity's timeline, and doesn't block moving the stage on." onClose={close} wide testId="task-dialog">
      <label className="gs-label">
        <span>Task title{req}</span>
        <input className="gs-input" placeholder="e.g. Send revised scope to procurement" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} data-testid="task-title" />
      </label>
      <div className="td-dialog-row">
        <div className="gs-label">
          <span>Opportunity{req}</span>
          <Dropdown
            label="Opportunity"
            value={leadId}
            placeholder="No opportunities yet"
            options={s.leads.map((l) => ({ value: l.id, label: `${l.company} · ${stageOf(s, l).name}` }))}
            onChange={pickLead}
            disabled={!!editing}
            width="100%"
            testId="task-opportunity"
          />
        </div>
        <div className="gs-label">
          <span>Funnel stage</span>
          <Dropdown label="Funnel stage" value={stageId} options={(lead ? stagesFor(s, lead.segment) : []).map((x) => ({ value: x.id, label: x.name }))} onChange={setStageId} disabled={!!editing} width="100%" testId="task-stage" />
        </div>
        <div className="gs-label">
          <span>Channel</span>
          <Dropdown label="Channel" value={channel} options={TASK_CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABELS[c] }))} onChange={setChannel} width="100%" testId="task-channel" />
        </div>
        <div className="gs-label">
          <span>Due date</span>
          <DateRangePicker glass single label="Due date" value={due ? { from: due, to: due } : null} month={(due || todayIso(s.workspace.timezone)).slice(0, 7)} placeholder="dd.mm.yyyy" onChange={(r) => setDue(r.from)} onClear={() => setDue('')} testId="task-due" />
        </div>
      </div>
      <div className="gs-label">
        <span>Owner</span>
        <Dropdown label="Owner" value={ownerId} options={owners} onChange={setOwnerId} width="100%" testId="task-owner" />
      </div>
      <label className="gs-label">
        <span>Notes</span>
        <textarea className="gs-input op-task-note" rows={3} placeholder="Context the next person needs" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && (
        <span className="gs-error" role="alert">
          {error}
        </span>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={close}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" disabled={busy} onClick={() => void submit()} data-testid="task-save">
          {editing ? 'Save task' : busy ? 'Adding…' : 'Add task'}
        </button>
      </div>
    </GlassModal>
  );
}

/** Every channel a task can have (CD-28), labelled as on the timeline. */
const TASK_CHANNELS = Object.keys(CHANNEL_LABELS) as ChannelCode[];

/** New funnel (CD-10): a target persona's playbook, copied from another funnel or a small default set. */
function NewPersonaModal() {
  const { s, set, createFunnel } = useStore();
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const bases = [
    ...Object.values(s.funnels).map((f) => ({ k: f.id, name: f.label, desc: `Copy its ${f.stages.length} stages, with their activities and to-dos. Opportunities stay where they are.` })),
    { k: 'blank', name: 'Default stages', desc: 'Start from New opportunity, Discovery, Proposal and Won, and build it yourself.' },
  ];
  const create = async () => {
    if (!label.trim() || busy) return;
    setBusy(true);
    await createFunnel({ label, note, copyFrom: s.funnels[s.personaBase] || s.personaBase === 'blank' ? s.personaBase : 'blank' });
    setBusy(false);
  };
  return (
    <Modal maxWidth={560} onClose={() => set({ personaOpen: false })}>
      <ModalHeader title="New funnel" sub="A funnel is the playbook for one target persona. Name who buys, then edit the stages, activities and documents." />
      <label className="form-label">
        Funnel name
        <input className="form-input" placeholder="e.g. Mid-market — marketing lead decides" value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <label className="form-label">
        How they buy
        <textarea className="form-input" rows={3} placeholder="Who decides, how long it takes, what slows it down" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
        <span className="caps">Start from</span>
        {bases.map((b) => (
          <button key={b.k} type="button" className={s.personaBase === b.k ? 'choice on' : 'choice'} onClick={() => set({ personaBase: b.k })}>
            <span style={{ fontSize: 13.5, fontWeight: 600 }}>{b.name}</span>
            <span style={{ fontSize: 12.5, color: 'var(--text-2)', lineHeight: 1.45 }}>{b.desc}</span>
          </button>
        ))}
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={() => set({ personaOpen: false })}>
          Cancel
        </button>
        <button type="button" className={label.trim() && !busy ? 'btn btn-primary' : 'btn btn-disabled'} disabled={!label.trim() || busy} onClick={() => void create()}>
          {busy ? 'Creating…' : 'Create funnel'}
        </button>
      </div>
    </Modal>
  );
}

/** New custom field (CD-15) for deals, companies or contacts; owners and admins only. */
function NewFieldModal() {
  const { s, set, flash, createCustomField } = useStore();
  const nf = s.newField;
  const [busy, setBusy] = useState(false);
  const reset = { label: '', type: 'text' as CustomFieldType, entity: nf.entity, required: false, options: '' };
  const patch = (p: Partial<typeof nf>) => set((x) => ({ newField: { ...x.newField, ...p } }));
  const options = nf.options.split('\n').map((o) => o.trim()).filter(Boolean);
  const entityLabel = { deal: 'opportunities', company: 'companies', contact: 'contacts' }[nf.entity];
  const add = async () => {
    if (!nf.label.trim() || busy) return;
    if (nf.type === 'select' && options.length === 0) return flash('Add at least one option, one per line');
    setBusy(true);
    const ok = await createCustomField({ entity: nf.entity, label: nf.label, type: nf.type, required: nf.required, options });
    setBusy(false);
    if (!ok) return;
    flash(nf.label.trim() + ' added to ' + entityLabel);
    set({ fieldOpen: false, newField: reset });
  };
  return (
    <Modal maxWidth={520} onClose={() => set({ fieldOpen: false, newField: reset })}>
      <ModalHeader title="New field" sub="Custom fields show on the record and in its create form, and are included in CSV exports." />
      <label className="form-label">
        Field name
        <input className="form-input" placeholder="e.g. Contract end date" value={nf.label} onChange={(e) => patch({ label: e.target.value })} />
      </label>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
        <span className="caps">Applies to</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {(['deal', 'company', 'contact'] as const).map((en) => (
            <button key={en} type="button" className={nf.entity === en ? 'choice-pill on' : 'choice-pill'} onClick={() => patch({ entity: en })}>
              {{ deal: 'Opportunities', company: 'Companies', contact: 'Contacts' }[en]}
            </button>
          ))}
        </div>
      </div>
      <label className="form-label">
        Type
        <select className="form-input" value={nf.type} onChange={(e) => patch({ type: e.target.value as CustomFieldType })}>
          {FIELD_TYPES.map((ft) => (
            <option key={ft.value} value={ft.value}>
              {ft.label}
            </option>
          ))}
        </select>
      </label>
      {nf.type === 'select' && (
        <label className="form-label">
          Options, one per line
          <textarea className="form-input" rows={4} placeholder={'e.g.\nGold\nSilver\nBronze'} value={nf.options} onChange={(e) => patch({ options: e.target.value })} />
        </label>
      )}
      <button type="button" onClick={() => patch({ required: !nf.required })} style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', textAlign: 'left', border: 0, background: 'transparent', padding: 0 }}>
        <span style={{ width: 18, height: 18, borderRadius: 5, border: `1px solid ${nf.required ? '#14503C' : '#CAD3CE'}`, background: nf.required ? '#14503C' : '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF', fontSize: 11 }}>{nf.required ? '✓' : ''}</span>
        <span style={{ fontSize: 13, color: 'var(--ink)' }}>Required: must be filled in when the record is created in its form, and can't be cleared</span>
      </button>
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={() => set({ fieldOpen: false, newField: reset })}>
          Cancel
        </button>
        <button type="button" className={nf.label.trim() && !busy ? 'btn btn-primary' : 'btn btn-disabled'} style={{ cursor: 'pointer' }} disabled={busy} onClick={() => void add()}>
          {busy ? 'Adding…' : 'Add field'}
        </button>
      </div>
    </Modal>
  );
}

function DrillModal() {
  const { s, set, navigate } = useStore();
  const d = s.drill!;
  const rows = d.leadIds.map((id) => leadById(s, id)).filter((l): l is Lead => !!l);
  const total = valueTotal(s, rows);
  const close = () => set({ drill: null });
  return (
    <Modal maxWidth={560} z={46} onBackdrop={close}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="caps-muted">{d.kicker}</span>
          <ModalTitle className="" style={{ fontSize: 18, fontWeight: 600, letterSpacing: '-0.01em', margin: 0 }}>
            {d.title}
          </ModalTitle>
          <span style={{ fontSize: 12.5, color: 'var(--text-2)' }}>
            {rows.length}
            {rows.length === 1 ? ' opportunity · ' : ' opportunities · '}
            {d.summary ?? `${total} open`}
          </span>
        </div>
        <button type="button" aria-label="Close" onClick={close} style={{ border: 0, background: 'transparent', cursor: 'pointer', color: 'var(--muted)', fontSize: 18, lineHeight: 1, padding: '2px 4px' }}>
          ×
        </button>
      </div>
      {rows.length === 0 && <span style={{ fontSize: 13, color: 'var(--text-2)' }}>No opportunities here right now.</span>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {rows.map((l) => (
          <button
            key={l.id}
            type="button"
            className="drill-row"
            onClick={() => {
              close();
              navigate(paths.lead(l.id));
            }}
          >
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span style={{ fontSize: 13.5, fontWeight: 600 }}>{l.company}</span>
              <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
                {l.contact} · {l.role}
              </span>
            </span>
            <span style={{ fontSize: 12.5, color: 'var(--brand)', whiteSpace: 'nowrap' }}>{d.amounts?.[l.id] ?? l.value}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/**
 * "Mark as lost" (CD-60, glass in CD-536): a reason from the pick list, required, and an optional note.
 * The toast offers Undo, which reopens it where it was.
 */
function MarkLostModal() {
  const { s, set, flash, markLost, reopenLead } = useStore();
  const lead = leadById(s, s.lostLeadId);
  const [reason, setReason] = useState<LostReason | ''>('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const close = () => set({ lostLeadId: null });
  if (!lead) return null;
  const submit = async () => {
    if (!reason) return setError('Pick the reason the opportunity was lost.');
    setError('');
    setBusy(true);
    const ok = await markLost(lead.id, reason, note);
    setBusy(false);
    if (!ok) return;
    close();
    flash('Marked as lost.', 4000, false, { label: 'Undo', run: () => reopenLead(lead.id) });
  };
  return (
    <GlassModal title={`Mark ${opportunityName(lead)} as lost?`} desc="It leaves the Pipeline board and stops counting towards open pipeline. You can reopen it later." onClose={close} testId="mark-lost-dialog">
      <div className="gs-label">
        <span>
          Reason
          <span className="gs-req" aria-hidden="true">
            *
          </span>
        </span>
        <Dropdown
          label="Reason"
          value={reason}
          placeholder="Pick a reason"
          options={LOST_REASONS.map((r) => ({ value: r, label: r }))}
          onChange={(r) => {
            setReason(r as LostReason);
            setError('');
          }}
          width="100%"
          testId="lost-reason"
        />
        {error && (
          <span className="gs-error" role="alert">
            {error}
          </span>
        )}
      </div>
      <label className="gs-label">
        <span>Note</span>
        <textarea className="gs-input" rows={3} maxLength={1000} placeholder="For example: went with a cheaper studio, revisit in Q3" value={note} onChange={(e) => setNote(e.target.value)} data-testid="lost-note" />
      </label>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={close}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" disabled={busy} data-testid="lost-save" onClick={() => void submit()}>
          {busy ? 'Saving' : 'Mark as lost'}
        </button>
      </div>
    </GlassModal>
  );
}
