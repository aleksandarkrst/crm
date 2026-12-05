import { useState, type ReactNode } from 'react';
import type { ApiOwnership } from '../lib/api';
import { paths } from '../lib/paths';
import { checkActivityCode, checkPostalCode, mbProblem, pibProblem } from '../lib/serbianIds';
import { checkEmail, checkPhone } from '../lib/validate';
import { Confirm, Dropdown, Modal } from '../screens/settings/parts';
import { countsInDecision, NOT_INVOLVED } from '../store/companyBoard';
import { BUYER_ROLES, INDUSTRIES } from '../store/seed';
import { allPeople, memberLabels } from '../store/selectors';
import { useStore } from '../store/store';

/** Contact dropdown values: "+ New contact" opens the sheet; the contact added there is picked as NEW_CONTACT. */
const ADD_CONTACT = '__add';
const NEW_CONTACT = '__new';

/**
 * New company (CD-533, board C-Companies). The name, PIB, Matični broj and Šifra delatnosti are
 * required; industry, ownership and a contact are optional. The contact is one already in the
 * workspace (it moves to the new company) or a new one, added in a sheet over this dialog. The company starts as a lead with
 * you as its owner, and its page opens (from New opportunity it goes back there, selected, CD-556). The IDs are checked as they are typed; a PIB the workspace
 * already has names that company, with a link to it, here and again from the API (a 409) if
 * someone added it meanwhile.
 *
 * From New opportunity (Aleksandar, 5 Dec) it asks for all seven checks of the lead → opportunity
 * rule (backend company-status.ts): also the address (street, city, postal code), the company owner
 * and a contact with a role in the decision. So it is an opportunity once created and goes back to
 * New opportunity selected and ready, and Create works there without leaving.
 */
export function NewCompanyDialog() {
  const { s, set, session, navigate, createCompany } = useStore();
  const [name, setName] = useState('');
  const [pib, setPib] = useState('');
  const [mb, setMb] = useState('');
  const [activityCode, setActivityCode] = useState('');
  const [industry, setIndustry] = useState('');
  const [ownership, setOwnership] = useState<ApiOwnership | ''>('');
  const [contact, setContact] = useState('');
  // Only from New opportunity: the rest of the seven checks.
  const forOpportunity = s.newLeadOpen;
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [ownerId, setOwnerId] = useState(session.userId);
  const [role, setRole] = useState('');
  const [draft, setDraft] = useState<NewContactDraft | null>(null);
  const [addingContact, setAddingContact] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ error: string; existingId?: string } | null>(null);

  const cleanPib = pib.replace(/\s/g, '');
  const cleanMb = mb.replace(/\s/g, '');
  const code = activityCode.trim();
  const required = (v: string, what: string) => (touched && !v ? `${what} is required.` : null);
  // Each ID is checked once it is long enough, and all of them on Create.
  const nameError = required(name.trim(), 'The company name');
  const pibError = required(cleanPib, 'The PIB') ?? (cleanPib && (touched || cleanPib.length >= 9) ? pibProblem(cleanPib) : null);
  const mbError = required(cleanMb, 'The Matični broj') ?? (cleanMb && (touched || cleanMb.length >= 8) ? mbProblem(cleanMb) : null);
  const codeCheck = checkActivityCode(code);
  const codeError = required(code, 'The Šifra delatnosti') ?? (code && (touched || code.length >= 4) && !codeCheck.ok ? codeCheck.error : null);
  const taken = cleanPib && !pibProblem(cleanPib) ? s.extraCompanies.find((c) => c.id && c.pib === cleanPib) : undefined;
  const existing = taken ? { id: taken.id!, name: taken.name } : failed?.existingId ? { id: failed.existingId, name: s.extraCompanies.find((c) => c.id === failed.existingId)?.name ?? 'another company' } : null;

  const people = allPeople(s).filter((p) => p.contactId);
  const pickedPerson = contact && contact !== NEW_CONTACT ? people.find((p) => p.contactId === contact) : undefined;
  const movesFrom = pickedPerson?.company;
  const streetError = forOpportunity ? required(street.trim(), 'The street') : null;
  const cityError = forOpportunity ? required(city.trim(), 'The city') : null;
  // Five digits, as the server wants (CD-478); checked once five characters are in, and on Create.
  const cleanPostal = postalCode.replace(/\s/g, '');
  const postal = checkPostalCode(postalCode);
  const postalError = forOpportunity ? (required(cleanPostal, 'The postal code') ?? (cleanPostal && (touched || cleanPostal.length >= 5) && !postal.ok ? postal.error : null)) : null;
  const ownerError = forOpportunity && touched && !ownerId ? 'Pick the company owner.' : null;
  // A contact already in the workspace without a role in the decision gets one here.
  const needsRole = forOpportunity && !!pickedPerson && !countsInDecision(pickedPerson.buyerRole);
  const contactError = forOpportunity && touched && !contact ? 'Add a contact with a role in the decision.' : null;
  const roleError = needsRole && touched && !role ? 'Pick their role in the decision.' : null;
  const members = [...memberLabels(s)].map(([value, label]) => ({ value, label: value === session.userId ? `${label} (me)` : label }));
  const roles = BUYER_ROLES.filter((r) => r !== NOT_INVOLVED).map((r) => ({ value: r, label: r }));
  const contacts = [...people]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => ({ value: p.contactId!, label: p.company ? `${p.name}, ${p.company}` : p.name }));

  const close = () => set({ newCompanyOpen: false });
  // Escape, the backdrop and × ask before dropping what was typed (CD-490), with the glass confirm
  // over the dialog; Cancel doesn't ask. Escape on the confirm closes only the confirm.
  const [discarding, setDiscarding] = useState(false);
  const dismiss = () => {
    if (![name, pib, mb, activityCode, industry, ownership, contact, street, city, postalCode, role].some(Boolean) && !draft) close();
    else setDiscarding(true);
  };
  // From New opportunity (CD-556) the company with this PIB goes back there, selected, like a new one.
  const open = (id: string) => {
    if (s.newLeadOpen) return set({ newCompanyOpen: false, newLeadCompanyId: id, newLeadContactId: null });
    close();
    navigate(paths.company(id));
  };

  const create = async () => {
    setTouched(true);
    setFailed(null);
    const invalid = !name.trim() || !cleanPib || pibProblem(cleanPib) || !cleanMb || mbProblem(cleanMb) || !code || !codeCheck.ok;
    const incomplete = forOpportunity && (!street.trim() || !city.trim() || !cleanPostal || !postal.ok || !ownerId || !contact || (needsRole && !role));
    if (busy || invalid || incomplete || taken) return;
    setBusy(true);
    const picked = contact === NEW_CONTACT ? (draft ?? undefined) : contact ? { id: contact, ...(needsRole ? { buyerRole: role } : {}) } : undefined;
    const address = forOpportunity ? { address: street.trim(), city: city.trim(), postalCode: cleanPostal } : {};
    const result = await createCompany(
      { name: name.trim(), pib: cleanPib, mb: cleanMb, activityCode: code, industry: industry || null, ownershipType: ownership || null, ownerUserId: forOpportunity ? ownerId : session.userId, ...address },
      picked,
    );
    setBusy(false);
    if (!result.ok) setFailed(result);
  };
  const onEnter = (e: React.KeyboardEvent) => e.key === 'Enter' && name.trim() && void create();

  return (
    <Modal
      title="New company"
      desc={
        forOpportunity
          ? 'An opportunity needs all seven checks, so they are all asked for here: name, PIB, MB, address, activity code, owner and a contact with a role in the decision.'
          : 'It starts as a lead. Pultly makes it an opportunity by itself once all seven checks are done: name, PIB, MB, address, activity code, owner and a contact with a role in the decision.'
      }
      onClose={dismiss}
      // From New opportunity (CD-556) it opens over that dialog and goes back to it.
      stacked={s.newLeadOpen}
      testId="new-company-dialog"
    >
      <Field label="Name" required error={nameError}>
        <input className="gs-input" data-testid="new-company-name" aria-required="true" autoFocus placeholder="Company name" value={name} maxLength={200} aria-invalid={!!nameError} onChange={(e) => setName(e.target.value)} onKeyDown={onEnter} />
      </Field>
      <div className="td-dialog-row">
        <Field label="Company ID (PIB)" required error={pibError}>
          <input className="gs-input" data-testid="new-company-pib" aria-required="true" inputMode="numeric" placeholder="9 digits" value={pib} aria-invalid={!!pibError || !!existing} onChange={(e) => setPib(e.target.value)} onKeyDown={onEnter} />
        </Field>
        <Field label="Matični broj" required error={mbError}>
          <input className="gs-input" data-testid="new-company-mb" aria-required="true" inputMode="numeric" placeholder="8 digits" value={mb} aria-invalid={!!mbError} onChange={(e) => setMb(e.target.value)} onKeyDown={onEnter} />
        </Field>
      </div>
      {existing && (
        <span className="gs-error" role="alert" data-testid="new-company-pib-taken">
          {/* No second full stop after a name that ends with one ("d.o.o.", QA on CD-533). */}
          This PIB belongs to {existing.name}
          {existing.name.endsWith('.') ? '' : '.'}{' '}
          <button type="button" className="cl-link" onClick={() => open(existing.id)}>
            Open it
          </button>
        </span>
      )}
      <div className="td-dialog-row">
        <Field label="Šifra delatnosti" required error={codeError}>
          <input className="gs-input" data-testid="new-company-activity-code" aria-required="true" inputMode="numeric" placeholder="4 digits, e.g. 6201" value={activityCode} aria-invalid={!!codeError} onChange={(e) => setActivityCode(e.target.value)} onKeyDown={onEnter} />
        </Field>
        <Field label="Ownership" div>
          <Dropdown
            label="Ownership"
            value={ownership}
            placeholder="Not set"
            options={[
              { value: '', label: 'Not set' },
              { value: 'private', label: 'Private' },
              { value: 'state', label: 'State' },
            ]}
            onChange={setOwnership}
            width="100%"
            testId="new-company-ownership"
          />
        </Field>
      </div>
      {forOpportunity && (
        <>
          <Field label="Street" required error={streetError}>
            <input className="gs-input" data-testid="new-company-street" aria-required="true" placeholder="Street and number" value={street} maxLength={200} aria-invalid={!!streetError} onChange={(e) => setStreet(e.target.value)} onKeyDown={onEnter} />
          </Field>
          <div className="td-dialog-row">
            <Field label="City" required error={cityError}>
              <input className="gs-input" data-testid="new-company-city" aria-required="true" placeholder="City" value={city} maxLength={100} aria-invalid={!!cityError} onChange={(e) => setCity(e.target.value)} onKeyDown={onEnter} />
            </Field>
            <Field label="Postal code" required error={postalError}>
              <input className="gs-input" data-testid="new-company-postal-code" aria-required="true" inputMode="numeric" placeholder="e.g. 21000" value={postalCode} maxLength={12} aria-invalid={!!postalError} onChange={(e) => setPostalCode(e.target.value)} onKeyDown={onEnter} />
            </Field>
          </div>
        </>
      )}
      <div className="td-dialog-row">
        <Field label="Industry" div>
          <Dropdown label="Industry" value={industry} placeholder="Pick an industry" options={[{ value: '', label: 'Not set' }, ...INDUSTRIES.map((i) => ({ value: i, label: i }))]} onChange={setIndustry} width="100%" testId="new-company-industry" />
        </Field>
        <Field label="Contact" required={forOpportunity} error={contactError} div>
          <Dropdown
            label="Contact"
            value={contact}
            placeholder="No contact"
            options={[{ value: '', label: 'No contact' }, { value: ADD_CONTACT, label: draft ? 'Edit the new contact' : '+ New contact' }, ...(draft ? [{ value: NEW_CONTACT, label: `${draft.name} (new)` }] : []), ...contacts]}
            onChange={(v) => (v === ADD_CONTACT ? setAddingContact(true) : setContact(v))}
            width="100%"
            testId="new-company-contact"
          />
        </Field>
      </div>
      {forOpportunity && (
        <div className="td-dialog-row">
          <Field label="Company owner" required error={ownerError} div>
            <Dropdown label="Company owner" value={ownerId} placeholder="Pick one" options={members} onChange={setOwnerId} width="100%" testId="new-company-owner" />
          </Field>
          {needsRole ? (
            <Field label={`${pickedPerson!.name}'s role in the decision`} required error={roleError} div>
              <Dropdown label="Role in the decision" value={role} placeholder="Pick one" options={roles} onChange={setRole} width="100%" testId="new-company-contact-role" />
            </Field>
          ) : (
            <span />
          )}
        </div>
      )}
      {movesFrom && <span className="gs-sub">{`This contact moves from ${movesFrom} to the new company.`}</span>}
      {failed && !failed.existingId && (
        <span className="gs-error" role="alert" data-testid="new-company-error">
          {failed.error}
        </span>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={close}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" data-testid="new-company-create" disabled={busy || !name.trim()} onClick={() => void create()}>
          {busy ? 'Creating…' : 'Create company'}
        </button>
      </div>
      {addingContact && (
        <NewContactSheet
          initial={draft}
          needsRole={forOpportunity}
          onClose={() => setAddingContact(false)}
          onSave={(d) => {
            setDraft(d);
            setContact(NEW_CONTACT);
            setAddingContact(false);
          }}
        />
      )}
      {discarding && <Confirm title="Discard this company?" text="What you entered here is not saved." confirmLabel="Discard" onConfirm={close} onCancel={() => setDiscarding(false)} testId="new-company-discard" />}
    </Modal>
  );
}

/** A labelled field, a red asterisk when it is required, and its error under it. `div` for a dropdown, which is a button of its own. */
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
        <span className="gs-error" role="alert">
          {error}
        </span>
      )}
    </>
  );
  return div ? <div className="gs-label">{body}</div> : <label className="gs-label">{body}</label>;
}

/** A contact added with "+ New contact": created with the company. */
interface NewContactDraft {
  name: string;
  jobTitle: string;
  email: string;
  phone: string;
  buyerRole: string;
}

/**
 * "+ New contact" in New company: a glass sheet over the dialog (which stays behind it). The full
 * name is required; a job title and a role in the decision make the contact count towards
 * Opportunity. Add keeps the contact in the dialog until the company is created; Escape, Cancel
 * and × close only this sheet.
 */
function NewContactSheet({ initial, needsRole, onSave, onClose }: { initial: NewContactDraft | null; needsRole?: boolean; onSave: (d: NewContactDraft) => void; onClose: () => void }) {
  const [d, setD] = useState<NewContactDraft>(initial ?? { name: '', jobTitle: '', email: '', phone: '', buyerRole: '' });
  const [touched, setTouched] = useState(false);
  const field = (k: keyof NewContactDraft) => (e: React.ChangeEvent<HTMLInputElement>) => setD((x) => ({ ...x, [k]: e.target.value }));
  const email = checkEmail(d.email);
  const phone = checkPhone(d.phone);
  const nameError = touched && !d.name.trim() ? "Enter the contact's full name." : null;
  const emailError = touched && !email.ok ? email.error : null;
  const phoneError = touched && !phone.ok ? phone.error : null;
  // From New opportunity the contact must count (CD-556): a role, and not "Not involved".
  const roleError = needsRole && touched && !countsInDecision(d.buyerRole) ? 'Pick their role in the decision.' : null;
  const save = () => {
    setTouched(true);
    if (!d.name.trim() || !email.ok || !phone.ok || (needsRole && !countsInDecision(d.buyerRole))) return;
    onSave({ name: d.name.trim(), jobTitle: d.jobTitle.trim(), email: email.value, phone: phone.value, buyerRole: d.buyerRole });
  };
  const onEnter = (e: React.KeyboardEvent) => e.key === 'Enter' && save();
  return (
    <Modal title="New contact" desc="They are added to the new company when you create it. A job title and a role in the decision complete the contact check." onClose={onClose} stacked testId="new-company-contact-sheet">
      <Field label="Full name" required error={nameError}>
        <input className="gs-input" data-testid="new-contact-name" aria-required="true" placeholder="e.g. Marko Petrović" value={d.name} maxLength={200} aria-invalid={!!nameError} onChange={field('name')} onKeyDown={onEnter} />
      </Field>
      <div className="td-dialog-row">
        <Field label="Job title">
          <input className="gs-input" data-testid="new-contact-job-title" placeholder="e.g. Marketing Director" value={d.jobTitle} maxLength={120} onChange={field('jobTitle')} onKeyDown={onEnter} />
        </Field>
        <Field label="Role in the decision" required={needsRole} error={roleError} div>
          <Dropdown
            label="Role in the decision"
            value={d.buyerRole}
            placeholder={needsRole ? 'Pick one' : 'Not set'}
            options={needsRole ? BUYER_ROLES.filter((r) => r !== NOT_INVOLVED).map((r) => ({ value: r, label: r })) : [{ value: '', label: 'Not set' }, ...BUYER_ROLES.map((r) => ({ value: r, label: r }))]}
            onChange={(buyerRole) => setD((x) => ({ ...x, buyerRole }))}
            width="100%"
            testId="new-contact-buyer-role"
          />
        </Field>
      </div>
      <div className="td-dialog-row">
        <Field label="Email" error={emailError}>
          <input className="gs-input" data-testid="new-contact-email" type="email" placeholder="name@company.com" value={d.email} aria-invalid={!!emailError} onChange={field('email')} onKeyDown={onEnter} />
        </Field>
        <Field label="Phone" error={phoneError}>
          <input className="gs-input" data-testid="new-contact-phone" type="tel" placeholder="+381 …" value={d.phone} aria-invalid={!!phoneError} onChange={field('phone')} onKeyDown={onEnter} />
        </Field>
      </div>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" data-testid="new-contact-add" onClick={save}>
          {initial ? 'Save contact' : 'Add contact'}
        </button>
      </div>
    </Modal>
  );
}
