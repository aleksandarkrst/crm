import { useEffect, useRef } from 'react';
import { qualifiedMeta } from '../../store/opportunityTabs';
import { QUALIFICATION_STEPS } from '../../store/seed';
import { allPeople, EMPTY, isoInZone, memberName } from '../../store/selectors';
import { useStore } from '../../store/store';
import type { Lead } from '../../store/types';
import { Dropdown, Switch } from '../settings/parts';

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

  // The company's contacts; a sponsor from elsewhere (the deal moved company) stays pickable.
  const byContact = new Map<string, string>();
  for (const p of allPeople(s)) {
    const id = p.contactId ?? p.id;
    if (p.name && !byContact.has(id) && (p.companyId === lead.companyId || !lead.companyId || id === lead.sponsorContactId || id === lead.powerSponsorContactId)) byContact.set(id, p.name);
  }
  // A sponsor whose contact was deleted since (or isn't loaded) reads as such, not as its id.
  for (const id of [lead.sponsorContactId, lead.powerSponsorContactId]) if (id && !byContact.has(id)) byContact.set(id, 'Former contact');
  const contacts = [...byContact].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  // Picked, a sponsor can be cleared ("-"); not picked, the field says "Pick a contact".
  const optionsFor = (value: string) => (value ? [{ value: '', label: EMPTY }, ...contacts] : contacts);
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
        <Dropdown label="Sponsor" value={lead.sponsorContactId} options={optionsFor(lead.sponsorContactId)} placeholder="Pick a contact" onChange={(v) => store.patchLead(lead.id, { sponsorContactId: v })} width="100%" testId="qualification-sponsor" />
      </QualRow>
      <QualRow label="Power sponsor" hint="Can push it through" narrow>
        <Dropdown label="Power sponsor" value={lead.powerSponsorContactId} options={optionsFor(lead.powerSponsorContactId)} placeholder="Pick a contact" onChange={(v) => store.patchLead(lead.id, { powerSponsorContactId: v })} width="100%" testId="qualification-power-sponsor" />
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

/** "2 Oct 2026" for an ISO date (the day the deal was marked Qualified, in the workspace time zone). */
const dayLabel = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
