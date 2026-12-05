import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/icons';
import { Popover } from '../../components/Popover';
import { Chevron } from '../../components/ui';
import { qualifiedMeta, type SponsorKey, sponsorContacts } from '../../store/opportunityTabs';
import { fold, foldIncludes } from '../../store/search';
import { QUALIFICATION_STEPS } from '../../store/seed';
import { allPeople, EMPTY, isoInZone, memberName } from '../../store/selectors';
import { useStore } from '../../store/store';
import type { Lead } from '../../store/types';
import { Switch, useEscape } from '../settings/parts';

/** How long after an outside change a click on the Qualified switch is held back (CD-518). */
const SETTLE_MS = 1500;

/** A row of the card: the name and its hint on the left, the control on the right (board C-Opportunity); `narrow` is a 250 px picker. */
function QualRow({ label, hint, top, narrow, children }: { label: string; hint: string; top?: boolean; narrow?: boolean; children: React.ReactNode }) {
  return (
    <div className={'cp-row op-qrow' + (top ? ' top' : '') + (narrow ? ' narrow' : '')} data-label={label}>
      <span className="op-qlabel">
        <b>{label}</b>
        <span className="cp-sub">{hint}</span>
      </span>
      <span className="op-qval">{children}</span>
    </div>
  );
}

/**
 * The Qualification tab (CD-362; the redesign, CD-557, board C-Opportunity): the Qualified switch
 * with who and when, who backs the opportunity at the customer, what hurts and how we fix it, what
 * still has to happen and other conditions. Everything saves as it is typed or picked, and says so.
 * The discovery notes (date, need, constraint, decision maker, proposal headline) are hidden here but
 * stay on the deal for the proposal.
 */
export function Discovery({ lead }: { lead: Lead }) {
  const store = useStore();
  const { s } = store;
  const text = (key: 'pain' | 'painSolution' | 'qualificationOther') => (e: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => store.patchLead(lead.id, { [key]: e.target.value });

  // The company's contacts (every contact while it has no company); a sponsor from elsewhere stays listed.
  const contacts = sponsorContacts(allPeople(s), lead);
  const qualified = !!lead.qualifiedAt;

  // A click right after the switch was flipped from elsewhere (another tab or person, shown by a
  // refresh) was meant for the value the screen showed a moment ago, and would undo that change.
  // So it is ignored and the screen says why (CD-518). Changes this tab makes don't count, from the
  // click until the save settles (a failed save's rollback included), nor does opening another opportunity.
  const flip = useRef({ lead: lead.id, value: qualified, at: 0, saving: 0 });
  useEffect(() => {
    const f = flip.current;
    // Another opportunity in the same component: start over (a save still running for the old one stays its own).
    if (f.lead !== lead.id) flip.current = { lead: lead.id, value: qualified, at: 0, saving: 0 };
    else if (f.value !== qualified) Object.assign(f, { value: qualified, at: f.saving ? 0 : Date.now() });
  }, [lead.id, qualified]);
  const toggleQualified = () => {
    const f = flip.current;
    if (Date.now() - f.at < SETTLE_MS) {
      store.flash(`Qualified was just turned ${qualified ? 'on' : 'off'} elsewhere. Nothing was changed.`);
      return;
    }
    f.saving++;
    void store.setQualified(lead.id, !qualified).finally(() => f.saving--);
  };
  const toggleStep = (step: string) => store.patchLead(lead.id, { qualificationSteps: QUALIFICATION_STEPS.filter((x) => (x === step ? !lead.qualificationSteps.includes(x) : lead.qualificationSteps.includes(x))) });
  const day = qualified ? dayLabel(isoInZone(new Date(lead.qualifiedAt!), s.workspace.timezone)) : null;

  return (
    <div className="gs-glass cp-card op-qual" data-testid="qualification">
      <div className={'cp-row op-qrow' + (qualified ? ' on' : '')}>
        <span className="op-qlabel">
          <b>Qualified</b>
          <span className="cp-sub" data-testid={qualified ? 'qualified-by' : undefined}>
            {qualifiedMeta(qualified && lead.qualifiedBy ? memberName(s, lead.qualifiedBy) : null, day)}
          </span>
        </span>
        <Switch on={qualified} label="Qualified" onChange={toggleQualified} />
      </div>
      <QualRow label="Sponsor" hint="Backs the opportunity on their side" narrow>
        <ContactPick lead={lead} field="sponsorContactId" label="Sponsor" contacts={contacts} testId="qualification-sponsor" />
      </QualRow>
      <QualRow label="Power sponsor" hint="Can push it through" narrow>
        <ContactPick lead={lead} field="powerSponsorContactId" label="Power sponsor" contacts={contacts} testId="qualification-power-sponsor" />
      </QualRow>
      <QualRow label="Pain" hint="What hurts them" top>
        <textarea className="gs-input op-qtext" aria-label="Pain" rows={2} maxLength={2000} value={lead.pain} onChange={text('pain')} placeholder="Write it in their words" />
      </QualRow>
      <QualRow label="Solution" hint="How we fix that pain" top>
        <textarea className="gs-input op-qtext" aria-label="Solution" rows={2} maxLength={2000} value={lead.painSolution} onChange={text('painSolution')} placeholder="Write it in their words" />
      </QualRow>
      <QualRow label="To be qualified" hint="What still has to happen" top>
        <span className="op-outcomes" role="group" aria-label="To be qualified" data-testid="qualification-steps">
          {QUALIFICATION_STEPS.map((step) => {
            const on = lead.qualificationSteps.includes(step);
            return (
              <button key={step} type="button" className={'op-pill' + (on ? ' on' : '')} aria-pressed={on} onClick={() => toggleStep(step)}>
                {step}
              </button>
            );
          })}
        </span>
      </QualRow>
      <QualRow label="Other" hint="Conditions for this opportunity">
        <input className="gs-input s" aria-label="Other" maxLength={1000} value={lead.qualificationOther} onChange={text('qualificationOther')} placeholder="For example: IT security review by their bank" />
      </QualRow>
    </div>
  );
}

/**
 * Sponsor or Power sponsor (Aleksandar, 4 Dec): a glass picker of the company's contacts, searchable,
 * with "-" to clear a picked one and New contact at the bottom. The new contact (at this opportunity's
 * company) joins the opportunity and becomes this sponsor. With no contacts yet the list says so
 * instead of opening empty.
 */
function ContactPick({ lead, field, label, contacts, testId }: { lead: Lead; field: SponsorKey; label: string; contacts: { value: string; label: string }[]; testId: string }) {
  const store = useStore();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLButtonElement>(null);
  const value = lead[field];
  const current = contacts.find((c) => c.value === value);
  const query = fold(q.trim());
  const shown = query ? contacts.filter((c) => foldIncludes(c.label, query)) : contacts;
  // What the list offers, in order, for the arrow keys and Enter ("-" first while one is picked).
  const choices = [...(value && !query ? [''] : []), ...shown.map((c) => c.value)];
  const [active, setActive] = useState(0);
  const close = () => {
    setOpen(false);
    setQ('');
    setActive(0);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') setActive((i) => Math.min(i + 1, choices.length - 1));
    else if (e.key === 'ArrowUp') setActive((i) => Math.max(i - 1, 0));
    else if (e.key === 'Enter' && choices[active] !== undefined) pick(choices[active]);
    else return;
    e.preventDefault();
  };
  // While open it is the top of the glass Escape stack: Escape closes the list and focus goes back.
  useEscape(open, () => {
    close();
    ref.current?.focus();
  });
  const pick = (v: string) => {
    close();
    ref.current?.focus();
    if (v !== value) store.patchLead(lead.id, { [field]: v });
  };
  const option = (v: string, text: string) => (
    <button
      key={v || 'none'}
      type="button"
      role="option"
      aria-selected={v === value}
      className={'gs-opt' + (v === value ? ' on' : '') + (choices[active] === v ? ' active' : '')}
      data-testid="sponsor-option"
      onMouseEnter={() => setActive(choices.indexOf(v))}
      onClick={() => pick(v)}
    >
      <span>{text}</span>
      <span className="ok">
        <Icon name="check" size={12} />
      </span>
    </button>
  );
  return (
    <div className="gs-dd" style={{ width: '100%' }}>
      <button
        ref={ref}
        type="button"
        className="gs-ddb"
        style={{ width: '100%' }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${current?.label ?? 'not set'}`}
        data-testid={testId}
        data-value={value}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className={'v' + (current ? '' : ' gs-placeholder')}>{current?.label ?? 'Pick a contact'}</span>
        <Chevron />
      </button>
      {open && (
        <Popover anchor={ref} onClose={close} className="gs-tokens nd-pop" label={label} testId={testId + '-pop'}>
          {contacts.length > 0 && (
            <input
              className="gs-input s"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKey}
              placeholder="Search contacts"
              aria-label={`Search contacts for ${label}`}
              autoFocus
            />
          )}
          <div className="nd-list" role="listbox" aria-label={label}>
            {value && !query && option('', EMPTY)}
            {contacts.length === 0 ? (
              <div className="cp-empty" data-testid="sponsor-empty">
                {lead.companyId ? `No contacts at ${lead.company} yet.` : 'No contacts yet.'}
              </div>
            ) : (
              shown.length === 0 && <div className="cp-empty">No contact matches.</div>
            )}
            {shown.map((c) => option(c.value, c.label))}
          </div>
          {/* Someone not in the CRM yet: New contact, at this opportunity's company; it becomes this sponsor. */}
          <button
            type="button"
            className="gs-opt op-new-contact"
            data-testid={testId + '-new-contact'}
            autoFocus={contacts.length === 0}
            onClick={() => {
              close();
              ref.current?.focus();
              store.set({ contactOpen: true, contactDealId: lead.id, contactCompanyId: null, contactSponsor: field });
            }}
          >
            <Icon name="plus" size={13} />
            New contact
          </button>
        </Popover>
      )}
    </div>
  );
}

/** "2 Oct 2026" for an ISO date (the day the deal was marked Qualified, in the workspace time zone). */
const dayLabel = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
