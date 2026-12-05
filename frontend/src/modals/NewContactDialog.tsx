import { useRef, useState, type ReactNode } from 'react';
import { CustomFieldInputs, customFieldsForCreate } from '../components/CustomFields';
import { Icon } from '../components/icons';
import { Popover } from '../components/Popover';
import { Chevron } from '../components/ui';
import type { CustomFieldPatch } from '../lib/api';
import { checkEmail, checkPhone } from '../lib/validate';
import { Confirm, Dropdown, Modal, useEscape } from '../screens/settings/parts';
import { canCreate, type ContactDraft, createdToast, type RequiredField, requiredHint } from '../store/contactList';
import { sponsorCreatedToast } from '../store/opportunityTabs';
import { BUYER_ROLES } from '../store/seed';
import { companyLabels, companyRecords, customFieldsOf, leadById } from '../store/selectors';
import { fold, foldIncludes } from '../store/search';
import { useStore } from '../store/store';

/**
 * New contact (CD-537, board C-Contacts): from Contacts, the create menu, the command palette and an
 * opportunity's page. Full name, Company, Job title and Role in the decision carry a red asterisk, as
 * on New company (Aleksandar, CD-538 local check): together they make the contact complete, which helps
 * the company become an opportunity. Only the name and the company are needed to create it; after a
 * refused try every empty marked field says
 * so, and the toast says whether the contact is complete. Opened from an opportunity, its company is
 * fixed and the contact joins that opportunity. From New opportunity it opens over that dialog, with
 * its company fixed, and the new contact comes back there selected (CD-556). The owner starts as the company's owner and can be
 * changed (Aleksandar, 29 Nov); custom fields are as before.
 */
export function NewContactDialog() {
  const { s, set, session, createContact, patchLead } = useStore();
  const deal = leadById(s, s.contactDealId);
  // Opened from a sponsor picker (CD-557): the new contact becomes that sponsor of the opportunity.
  const sponsorKey = deal ? s.contactSponsor : undefined;
  const fixedCompanyId = s.contactCompanyId ?? deal?.companyId ?? null;
  const records = companyRecords(s);
  const labels = companyLabels(records);
  const companies = records.map((c) => ({ id: c.id, label: labels.get(c.id) ?? c.name, pib: c.pib, ownerId: c.companyOwnerId })).sort((a, b) => a.label.localeCompare(b.label));
  const members = s.team.filter((m) => m.status === 'Active');

  const [name, setName] = useState('');
  const [companyId, setCompanyId] = useState(fixedCompanyId ?? '');
  const [jobTitle, setJobTitle] = useState('');
  const [buyerRole, setBuyerRole] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  // The owner follows the company's owner until someone picks one here.
  const [ownerPick, setOwnerPick] = useState<string | null>(null);
  const [custom, setCustom] = useState<CustomFieldPatch>({});
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);

  const company = companies.find((c) => c.id === companyId);
  const companyOwner = company?.ownerId && members.some((m) => m.id === company.ownerId) ? company.ownerId : null;
  const ownerId = ownerPick ?? companyOwner ?? session.userId;
  const draft: ContactDraft = { name, company: companyId, jobTitle, buyerRole };
  const emailCheck = checkEmail(email);
  const phoneCheck = checkPhone(phone);
  const hint = (k: RequiredField) => (tried && !draft[k].trim() ? requiredHint(k) : null);

  // The searchable company list (as New opportunity's).
  const [pickOpen, setPickOpen] = useState(false);
  const [q, setQ] = useState('');
  const pickRef = useRef<HTMLButtonElement>(null);
  const query = fold(q.trim());
  const shown = query ? companies.filter((c) => foldIncludes(c.label, query) || c.pib.replace(/\s/g, '').includes(query.replace(/\s/g, ''))) : companies;
  const closePick = () => {
    setPickOpen(false);
    setQ('');
  };
  // While the list is open it is the top of the glass Escape stack: Escape closes it, not the dialog.
  useEscape(pickOpen, () => {
    closePick();
    pickRef.current?.focus();
  });

  const close = () => set({ contactOpen: false, contactCompanyId: null, contactDealId: '', contactSponsor: undefined });
  // Escape, the backdrop and × ask before dropping what was typed (CD-490); Cancel doesn't.
  const dismiss = () => {
    const typed = [name, jobTitle, buyerRole, email, phone, ownerPick ?? ''].some((v) => v.trim()) || (!fixedCompanyId && !!companyId) || Object.keys(custom).length > 0;
    if (typed) setDiscarding(true);
    else close();
  };

  const create = async () => {
    if (busy) return;
    const fields = customFieldsForCreate(customFieldsOf(s, 'contact'), custom);
    setFormError('missing' in fields ? `Fill in ${fields.missing}.` : null);
    if (!canCreate(draft) || !emailCheck.ok || !phoneCheck.ok || 'missing' in fields) {
      setTried(true);
      return;
    }
    setBusy(true);
    const id = await createContact(
      { name: name.trim(), role: jobTitle.trim(), email: emailCheck.value, phone: phoneCheck.value, linkedin: '', buyerRole, notes: '', ownerId },
      // From an opportunity the contact joins it; otherwise it is only at the company.
      deal && deal.companyId === companyId ? deal.id : undefined,
      customFieldsOf(s, 'contact').length ? fields.values : undefined,
      deal && deal.companyId === companyId ? undefined : companyId,
      sponsorKey ? sponsorCreatedToast(sponsorKey, createdToast(draft)) : createdToast(draft),
    );
    // Its own toast already says so; the sponsor save stays quiet unless it fails.
    if (id && deal && sponsorKey) patchLead(deal.id, { [sponsorKey]: id }, { quiet: true });
    // From New opportunity (CD-556) the new contact goes back there, selected as the primary contact.
    if (id && s.newLeadOpen) set({ newLeadContactId: id });
    setBusy(false);
  };
  const onEnter = (e: React.KeyboardEvent) => e.key === 'Enter' && void create();

  const companyLabel = company ? company.label : fixedCompanyId ? (deal?.company ?? '') : companies.length ? 'Pick a company' : 'No companies yet';
  return (
    <Modal
      title="New contact"
      desc={
        <>
          {/* Read aloud here (not aria-hidden), so the sentence makes sense to a screen reader. */}
          A name and a company are enough to create it. The fields marked
          <span className="gs-req">*</span> make the contact complete, which helps the company become an opportunity.
        </>
      }
      onClose={dismiss}
      wide
      // From New opportunity (CD-556) it opens over that dialog and goes back to it.
      stacked={s.newLeadOpen}
      testId="new-contact-dialog"
    >
      <div className="td-dialog-row kn-row">
        <Field label="Full name" required error={hint('name')}>
          <input className="gs-input" data-testid="new-contact-name" aria-required="true" autoFocus placeholder="Name and surname" value={name} maxLength={200} aria-invalid={!!hint('name')} onChange={(e) => setName(e.target.value)} onKeyDown={onEnter} />
        </Field>
        <Field label="Company" required error={hint('company')} div>
          <div className="gs-dd" style={{ width: '100%' }}>
            <button
              ref={pickRef}
              type="button"
              className="gs-ddb"
              style={{ width: '100%' }}
              data-testid="new-contact-company"
              value={companyId}
              disabled={!!fixedCompanyId}
              aria-haspopup="dialog"
              aria-expanded={pickOpen}
              aria-invalid={!!hint('company')}
              aria-label={`Company: ${company ? companyLabel : 'not set'}`}
              onClick={() => (pickOpen ? closePick() : setPickOpen(true))}
            >
              <span className={'v' + (company || fixedCompanyId ? '' : ' gs-placeholder')}>{companyLabel}</span>
              {!fixedCompanyId && <Chevron />}
            </button>
          </div>
          {pickOpen && (
            <Popover anchor={pickRef} onClose={closePick} className="gs-tokens nd-pop" label="Pick the company" testId="new-contact-company-pop">
              <input className="gs-input s" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or company ID" aria-label="Search companies" data-testid="new-contact-company-search" autoFocus />
              <div className="nd-list">
                {shown.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={'gs-opt' + (o.id === companyId ? ' on' : '')}
                    value={o.id}
                    data-testid="new-contact-company-option"
                    aria-current={o.id === companyId}
                    onClick={() => {
                      setCompanyId(o.id);
                      closePick();
                    }}
                  >
                    <span>{o.label}</span>
                    <span className="ok">
                      <Icon name="check" size={12} />
                    </span>
                  </button>
                ))}
                {!shown.length && <span className="nd-none">{query ? `No company matches “${q.trim()}”.` : 'No companies yet.'}</span>}
              </div>
            </Popover>
          )}
        </Field>
      </div>
      <div className="td-dialog-row kn-row">
        <Field label="Job title" required error={hint('jobTitle')}>
          <input className="gs-input" data-testid="new-contact-job-title" placeholder="For example: CFO" value={jobTitle} maxLength={120} aria-invalid={!!hint('jobTitle')} onChange={(e) => setJobTitle(e.target.value)} onKeyDown={onEnter} />
        </Field>
        <Field label="Role in the decision" required error={hint('buyerRole')} div>
          <Dropdown label="Role in the decision" value={buyerRole} placeholder="Pick a role" options={BUYER_ROLES.map((r) => ({ value: r, label: r }))} onChange={setBuyerRole} width="100%" testId="new-contact-buyer-role" />
        </Field>
      </div>
      <div className="td-dialog-row kn-row">
        <Field label="Email" error={email.trim() && tried && !emailCheck.ok ? emailCheck.error : null}>
          <input className="gs-input" data-testid="new-contact-email" type="email" placeholder="name@company.com" value={email} aria-invalid={tried && !emailCheck.ok} onChange={(e) => setEmail(e.target.value)} onKeyDown={onEnter} />
        </Field>
        <Field label="Phone" error={phone.trim() && tried && !phoneCheck.ok ? phoneCheck.error : null}>
          <input className="gs-input" data-testid="new-contact-phone" type="tel" placeholder="+381" value={phone} aria-invalid={tried && !phoneCheck.ok} onChange={(e) => setPhone(e.target.value)} onKeyDown={onEnter} />
        </Field>
      </div>
      <div className="td-dialog-row kn-row">
        <Field label="Owner" div>
          <Dropdown
            label="Owner"
            value={ownerId}
            options={[
              ...(members.some((m) => m.id === ownerId) ? [] : [{ value: ownerId, label: 'You' }]),
              ...members.map((m) => ({ value: m.id, label: m.id === session.userId ? `${m.name} (you)` : m.name })),
            ]}
            onChange={setOwnerPick}
            width="100%"
            testId="new-contact-owner"
          />
        </Field>
        <span aria-hidden="true" />
      </div>
      <CustomFieldInputs entity="contact" values={custom} onChange={setCustom} glass />
      {formError && (
        <span className="gs-error" role="alert" data-testid="new-contact-error">
          {formError}
        </span>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={close}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" data-testid="new-contact-create" disabled={busy} onClick={() => void create()}>
          {busy ? 'Creating…' : 'Create contact'}
        </button>
      </div>
      {discarding && <Confirm title="Discard this contact?" text="What you entered here is not saved." confirmLabel="Discard" onConfirm={close} onCancel={() => setDiscarding(false)} testId="new-contact-discard" />}
    </Modal>
  );
}

/** A labelled field with a red asterisk when it makes the contact complete (as New company's), and its hint under it. `div` for a dropdown, which is a button of its own. */
function Field({ label, required, error, div, children }: { label: string; required?: boolean; error?: string | null; div?: boolean; children: ReactNode }) {
  const body = (
    <>
      <span>
        {label}
        {required && (
          <span className="gs-req" aria-hidden="true">
            *
          </span>
        )}
      </span>
      {children}
      {error && (
        <span className="gs-error" role="alert" data-testid="field-error">
          {error}
        </span>
      )}
    </>
  );
  return div ? <div className={'gs-label' + (error ? ' kn-bad' : '')}>{body}</div> : <label className="gs-label">{body}</label>;
}
