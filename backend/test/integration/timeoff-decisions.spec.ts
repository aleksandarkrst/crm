/**
 * Vacation decisions (CD-167, spec 10 to 12): the country turns them on; approving a vacation
 * queues one, the worker generates the PDF with the next number and emails it to the employee and
 * the decision recipients; missing company details fail it with a reason and tell the Admins;
 * Admins regenerate (same number, new version); the employee downloads and confirms receipt,
 * managers and other workspaces can't see it; cancelling marks it cancelled. CD-584 (CD-580): a
 * shortened vacation or sick leave over its days makes a new version by itself, emailed as the
 * first; replaced and outdated versions read Archived; the email no longer asks to confirm receipt.
 */
import { Client } from 'pg';
import { beforeAll, describe, expect, inject, it } from 'vitest';
import { DEFAULT_MIGRATION_DATABASE_URL } from './env';
import { call, createTenant, eventually, mailTo, ok, type Session, signIn } from './helpers';
import { joinAsEmployee, START } from './people-helpers';

let owner: Session;
let mgr: Session;
let emp: Session;
let other: Session;
let tenant: string;
let otherTenant: string;
const id = {} as Record<'owner' | 'mgr' | 'emp', string>;
const as = (s: Session) => ({ token: s.token, tenant });
const NEXT = new Date().getUTCFullYear() + 1;
const d = (md: string) => `${NEXT}-${md}`;
/**
 * Day `i` (0 = Monday) counted from the first Monday on or after `md` next year, so a short request
 * always has working days whatever the year's calendar (CD-600). Kept out of the Easter weeks and May.
 */
const week = (md: string) => {
  let monday = d(md);
  while (new Date(`${monday}T00:00:00Z`).getUTCDay() !== 1) monday = new Date(Date.parse(`${monday}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return (i: number) => new Date(Date.parse(`${monday}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
};
const COMPANY = { legalName: 'Zapadni Balkan Mašine d.o.o.', address: 'Bulevar oslobođenja 12, 21000 Novi Sad', pib: '104052135', mb: '20084693', place: 'Novi Sad', signatoryName: 'Petar Jovanović', signatoryTitle: 'Direktor' };

interface Decision {
  id: string;
  number: string;
  version: number;
  status: string;
  error: string | null;
  state: string;
  emailedTo: string[] | null;
  acknowledgedAt: string | null;
}
type SentMail = { to: string; subject: string; text: string; attachments?: { filename: string; contentType: string; encoding?: string }[] };

const submit = (s: Session, body: Record<string, unknown>) => ok<{ id: string }>('POST', '/timeoff/requests', { ...as(s), body: { type: 'vacation', ...body } });
const approve = (requestId: string) => ok('POST', `/timeoff/requests/${requestId}/approve`, { ...as(mgr), body: {} }, 200);
/** The request's decision once the worker has finished with it. */
const decisionOf = (requestId: string, s: Session = emp) =>
  eventually(async () => {
    const r = await ok<{ decision: Decision | null }>('GET', `/timeoff/requests/${requestId}`, as(s));
    return r.decision && ['ready', 'failed'].includes(r.decision.status) && (r.decision.status === 'failed' || r.decision.emailedTo) ? r.decision : null;
  }, `the decision of ${requestId}`);
const mails = async (to: string, subject: string) => ((await mailTo(owner, to)) as unknown as SentMail[]).filter((m) => m.subject.startsWith(subject));

async function pdfOf(s: Session, decisionId: string, t = tenant) {
  const res = await fetch(`${inject('apiUrl')}/api/timeoff/decisions/${decisionId}/pdf`, { headers: { authorization: `Bearer ${s.token}`, 'x-tenant-id': t } });
  return { status: res.status, type: res.headers.get('content-type'), body: Buffer.from(await res.arrayBuffer()) };
}

beforeAll(async () => {
  [owner, mgr, emp, other] = (await Promise.all(['dec-owner', 'dec-mgr', 'dec-emp', 'dec-other'].map((l) => signIn(l)))) as [Session, Session, Session, Session];
  tenant = await createTenant(owner, 'Vacation decisions');
  otherTenant = await createTenant(other, 'Decisions elsewhere');
  id.owner = (await ok('GET', '/people/access', as(owner))).employeeId;
  id.mgr = await joinAsEmployee(owner, tenant, mgr);
  id.emp = await joinAsEmployee(owner, tenant, emp);
  await ok('PATCH', `/people/employees/${id.emp}`, { ...as(owner), body: { managerId: id.mgr, employmentStartDate: START, jobTitle: 'Serviser' } }, 200);
  for (const key of ['mgr', 'owner'] as const) await ok('PATCH', `/people/employees/${id[key]}`, { ...as(owner), body: { employmentStartDate: START } }, 200);
});

describe('settings (spec 10.1, 12)', () => {
  it('Admins set the country, the company details (PIB and MB checked) and the recipients; members can\'t', async () => {
    expect((await call('PATCH', '/workspace', { ...as(emp), body: { country: 'RS' } })).status).toBe(403);
    expect((await call('PATCH', '/workspace', { ...as(owner), body: { company: { pib: '104052136' } } })).status).toBe(400);
    expect((await call('PATCH', '/workspace', { ...as(owner), body: { company: { mb: '2008469' } } })).status).toBe(400);
    const ws = await ok('PATCH', '/workspace', { ...as(owner), body: { country: 'rs' } });
    expect(ws.country).toBe('RS');
    expect(ws.company).toMatchObject({ legalName: null, pib: null });
    expect(ws.company.legalBasis).toContain('člana 75. Zakona o radu');
    expect((await call('PATCH', '/timeoff/settings', { ...as(owner), body: { decisionCopyEmails: ['not-an-address'] } })).status).toBe(400);
    expect((await call('PATCH', '/timeoff/settings', { ...as(owner), body: { decisionCopyEmails: ['a@x.test', 'b@x.test', 'c@x.test', 'd@x.test', 'e@x.test', 'f@x.test'] } })).status).toBe(400);
    expect((await call('PATCH', '/timeoff/settings', { ...as(mgr), body: { decisionCopyAdmins: true } })).status).toBe(403);
  });
});

describe('generation, delivery and receipt (spec 11)', () => {
  let failedRequest: string;
  let decision: Decision;

  it('without company details the decision fails with the reason, the Admins are told, the approval stands', async () => {
    const r = await submit(emp, { startDate: d('03-02'), endDate: d('03-06') });
    failedRequest = r.id;
    await approve(r.id);
    const dec = await decisionOf(r.id, owner);
    expect(dec).toMatchObject({ status: 'failed', number: `GO-${NEXT}-0001`, version: 1 });
    expect(dec.error).toContain('Company details are missing: legal name, address, PIB, MB, place of issue, signatory name, signatory title');
    expect((await ok('GET', `/timeoff/requests/${r.id}`, as(emp))).status).toBe('approved');
    await eventually(async () => (await mails(owner.email, 'Vacation decision could not be generated'))[0] ?? null, 'the failure email');
    expect((await pdfOf(emp, dec.id)).status).toBe(409);
  });

  it('regenerated with the details: the same number, version 2, emailed to the employee with the PDF attached', async () => {
    await ok('PATCH', '/workspace', { ...as(owner), body: { company: COMPANY } });
    const failed = (await ok<{ decision: Decision }>('GET', `/timeoff/requests/${failedRequest}`, as(owner))).decision;
    expect((await call('POST', `/timeoff/decisions/${failed.id}/regenerate`, { ...as(mgr), body: { email: true } })).status).toBe(403);
    const v2 = await ok<Decision>('POST', `/timeoff/decisions/${failed.id}/regenerate`, { ...as(owner), body: { email: true } });
    expect(v2).toMatchObject({ number: `GO-${NEXT}-0001`, version: 2, status: 'queued' });
    decision = await decisionOf(failedRequest);
    expect(decision).toMatchObject({ id: v2.id, status: 'ready', state: 'valid', emailedTo: [emp.email] });
    const [mail] = await mails(emp.email, 'Vacation decision (Rešenje o korišćenju godišnjeg odmora)');
    expect(mail!.subject).toContain(`GO-${NEXT}-0001`);
    expect(mail!.attachments).toEqual([expect.objectContaining({ filename: `Resenje-GO-${NEXT}-0001-v2.pdf`, contentType: 'application/pdf', encoding: 'base64' })]);
    // Confirm receipt left the UI (CD-584, CD-576): the employee's email no longer asks for it.
    expect(mail!.text).toContain('The document is attached as a PDF');
    expect(mail!.text).not.toMatch(/confirm receipt/i);
    // The earlier version stays, archived (stored superseded; CD-584, CD-580).
    const all = await ok<Decision[]>('GET', '/timeoff/decisions', as(owner));
    expect(all.filter((x) => x.number === `GO-${NEXT}-0001`).map((x) => [x.version, x.state])).toEqual([[2, 'valid'], [1, 'archived']]);
  });

  it('the employee downloads it and confirms receipt; the manager and other workspaces see nothing', async () => {
    const pdf = await pdfOf(emp, decision.id);
    expect(pdf.status).toBe(200);
    expect(pdf.type).toBe('application/pdf');
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await pdfOf(owner, decision.id)).status).toBe(200);
    expect((await pdfOf(mgr, decision.id)).status).toBe(404);
    expect((await ok<{ decision: Decision | null }>('GET', `/timeoff/requests/${failedRequest}`, as(mgr))).decision).toBeNull();
    expect((await call('GET', '/timeoff/decisions', as(mgr))).status).toBe(403);
    expect((await pdfOf(other, decision.id, otherTenant)).status).toBe(404);
    expect((await call('POST', `/timeoff/decisions/${decision.id}/acknowledge`, { token: other.token, tenant: otherTenant })).status).toBe(404);
    expect((await call('POST', `/timeoff/decisions/${decision.id}/acknowledge`, as(owner))).status).toBe(403);
    const ack = await ok<Decision>('POST', `/timeoff/decisions/${decision.id}/acknowledge`, as(emp), 200);
    expect(ack.acknowledgedAt).not.toBeNull();
    expect(await ok('GET', '/timeoff/decisions', { token: other.token, tenant: otherTenant })).toEqual([]);
  });

  it('the recipients get a copy; two approvals at once get consecutive numbers; cancelling marks it cancelled', async () => {
    await ok('PATCH', '/timeoff/settings', { ...as(owner), body: { decisionCopyAdmins: true, decisionCopyEmails: [`HR.${emp.email}`] } });
    const a = await submit(emp, { startDate: week('06-15')(0), endDate: week('06-15')(1) });
    const b = await submit(emp, { startDate: week('06-22')(0), endDate: week('06-22')(1) });
    await Promise.all([approve(a.id), approve(b.id)]);
    const [da, db] = [await decisionOf(a.id), await decisionOf(b.id)];
    expect([da.number, db.number].sort()).toEqual([`GO-${NEXT}-0002`, `GO-${NEXT}-0003`]);
    expect([...da.emailedTo!].sort()).toEqual([emp.email, `hr.${emp.email}`.toLowerCase(), owner.email].sort());
    expect((await mails(`hr.${emp.email}`.toLowerCase(), 'Vacation decision')).length).toBe(2);
    await ok('POST', `/timeoff/requests/${a.id}/cancel`, { ...as(emp), body: {} }, 200);
    expect((await ok<{ decision: Decision }>('GET', `/timeoff/requests/${a.id}`, as(emp))).decision.state).toBe('cancelled');
    // Cancelling makes no new version (CD-584).
    expect((await ok<Decision[]>('GET', '/timeoff/decisions', as(owner))).filter((x) => x.number === da.number).map((x) => [x.version, x.state])).toEqual([[1, 'cancelled']]);
    expect((await call('POST', `/timeoff/decisions/${da.id}/regenerate`, { ...as(owner), body: {} })).status).toBe(409);
  });

  it('recorded vacation gets one too, unless "Generate decision" is off', async () => {
    const yes = await ok<{ id: string }>('POST', '/timeoff/requests', { ...as(owner), body: { employeeId: id.emp, type: 'vacation', startDate: week('07-06')(0), endDate: week('07-06')(0), record: { reason: 'Agreed on paper' } } });
    expect((await decisionOf(yes.id)).status).toBe('ready');
    const no = await ok<{ id: string }>('POST', '/timeoff/requests', { ...as(owner), body: { employeeId: id.emp, type: 'vacation', startDate: week('07-13')(0), endDate: week('07-13')(0), record: { reason: 'Agreed on paper', decision: false } } });
    expect((await ok<{ decision: Decision | null }>('GET', `/timeoff/requests/${no.id}`, as(emp))).decision).toBeNull();
  });

  it('shortening an approved vacation makes version 2 by itself, emailed like the first; version 1 reads Archived (CD-584)', async () => {
    const r = await submit(emp, { startDate: d('08-02'), endDate: d('08-06') });
    await approve(r.id);
    const v1 = await decisionOf(r.id);
    expect(v1).toMatchObject({ version: 1, state: 'valid' });
    await ok('POST', `/timeoff/requests/${r.id}/shorten`, { ...as(mgr), body: { endDate: d('08-04'), comment: 'Needed back at work' } }, 200);
    const v2 = await decisionOf(r.id);
    expect(v2).toMatchObject({ number: v1.number, version: 2, status: 'ready', state: 'valid' });
    expect(v2.emailedTo).toContain(emp.email);
    const rows = (await ok<(Decision & { startDate: string; endDate: string; workingDays: number })[]>('GET', '/timeoff/decisions', as(owner))).filter((x) => x.number === v1.number);
    expect(rows.map((x) => [x.version, x.state])).toEqual([[2, 'valid'], [1, 'archived']]);
    // Each version shows its own PDF's dates: version 1 keeps the original ones after the shorten.
    const workdays = (from: string, to: string) => {
      let n = 0;
      for (let x = from; x <= to; x = new Date(Date.parse(`${x}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) if (![0, 6].includes(new Date(`${x}T00:00:00Z`).getUTCDay())) n++;
      return n;
    };
    expect(rows.find((x) => x.version === 1)).toMatchObject({ startDate: d('08-02'), endDate: d('08-06'), workingDays: workdays(d('08-02'), d('08-06')) });
    expect(rows.find((x) => x.version === 2)).toMatchObject({ startDate: d('08-02'), endDate: d('08-04'), workingDays: workdays(d('08-02'), d('08-04')) });
    const mail = await eventually(async () => (await mails(emp.email, 'Vacation decision')).find((m) => m.attachments?.[0]?.filename === `Resenje-${v1.number}-v2.pdf`) ?? null, 'the version 2 email');
    expect(mail.text).not.toMatch(/confirm receipt/i);
    // Both versions stay downloadable.
    expect((await pdfOf(owner, v1.id)).status).toBe(200);
    expect((await pdfOf(emp, v2.id)).status).toBe(200);
  });

  it('sick leave over approved vacation days leaves the decision as it was issued (Aleksandar, 8 Dec)', async () => {
    const days = [d('09-06'), d('09-07'), d('09-08'), d('09-09'), d('09-10')];
    const r = await submit(emp, { startDate: days[0], endDate: days[4] });
    await approve(r.id);
    const v1 = await decisionOf(r.id);
    const sickDay = days.slice(1).find((x) => ![0, 6].includes(new Date(`${x}T00:00:00Z`).getUTCDay()))!;
    const sick = await ok<{ id: string; status: string }>('POST', '/timeoff/sick-leave', { ...as(owner), body: { employeeId: id.emp, startDate: sickDay, endDate: sickDay, confirm: true } });
    expect(sick.status).toBe('confirmed');
    // The interruption itself happens: the day goes back and the request has one working day fewer.
    const after = await ok<{ workingDays: number; days: { date: string; state: string }[]; decision: Decision }>('GET', `/timeoff/requests/${r.id}`, as(emp));
    expect(after.days.find((x) => x.date === sickDay)?.state).toBe('interrupted');
    // The decision doesn't move: no new version, the same state.
    expect(after.decision).toMatchObject({ id: v1.id, version: 1, state: 'valid' });
    const versions = () => ok<Decision[]>('GET', '/timeoff/decisions', as(owner)).then((all) => all.filter((x) => x.number === v1.number).map((x) => [x.version, x.state]));
    expect(await versions()).toEqual([[1, 'valid']]);
    // Nor when the sick leave is cancelled and the day comes back.
    await ok('POST', `/timeoff/sick-leave/${sick.id}/cancel`, { ...as(owner), body: { reason: 'Wrong day' } }, 200);
    expect((await ok<{ days: { date: string; state: string }[] }>('GET', `/timeoff/requests/${r.id}`, as(emp))).days.find((x) => x.date === sickDay)?.state).toBe('counted');
    expect(await versions()).toEqual([[1, 'valid']]);
    // A reported one rejected: the same.
    const rep = await ok<{ id: string }>('POST', '/timeoff/sick-leave', { ...as(emp), body: { startDate: sickDay, endDate: sickDay } });
    await ok('POST', `/timeoff/sick-leave/${rep.id}/reject`, { ...as(owner), body: { reason: 'No sick note' } }, 200);
    expect(await versions()).toEqual([[1, 'valid']]);
    // Its days back in the balance for the tests below.
    await ok('POST', `/timeoff/requests/${r.id}/cancel`, { ...as(emp), body: {} }, 200);
  });

  it('the state filter "archived" lists superseded and outdated versions; the stored values still filter (CD-584)', async () => {
    const valid = (await ok<Decision[]>('GET', '/timeoff/decisions?state=valid', as(owner)))[0]!;
    // A decision outdated before the release (no code sets it any more).
    const db = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL || DEFAULT_MIGRATION_DATABASE_URL });
    await db.connect();
    try {
      await db.query(`update hr_documents set state = 'outdated' where id = $1`, [valid.id]);
    } finally {
      await db.end();
    }
    const archived = await ok<Decision[]>('GET', '/timeoff/decisions?state=archived', as(owner));
    expect(archived.map((x) => x.id)).toContain(valid.id);
    expect(archived.filter((x) => x.version === 1 && x.number === `GO-${NEXT}-0001`)).toHaveLength(1);
    expect(new Set(archived.map((x) => x.state))).toEqual(new Set(['archived']));
    expect((await ok<Decision[]>('GET', '/timeoff/decisions?state=outdated', as(owner))).map((x) => x.id)).toEqual([valid.id]);
    expect((await ok<Decision[]>('GET', '/timeoff/decisions?state=superseded', as(owner))).every((x) => x.state === 'archived')).toBe(true);
    expect((await ok<Decision[]>('GET', '/timeoff/decisions?state=valid', as(owner))).map((x) => x.id)).not.toContain(valid.id);
  });

  it('a vacation approved over a sick report gets a decision for all its own days (Aleksandar, 8 Dec)', async () => {
    // A Monday in October next year: the sick report Mon to Wed, the vacation Tue to Fri.
    let mon = d('10-04');
    while (new Date(`${mon}T00:00:00Z`).getUTCDay() !== 1) mon = new Date(Date.parse(`${mon}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const at = (n: number) => new Date(Date.parse(`${mon}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const sick = await ok<{ id: string; status: string }>('POST', '/timeoff/sick-leave', { ...as(emp), body: { startDate: at(0), endDate: at(2) } });
    expect(sick.status).toBe('reported');
    const r = await submit(emp, { startDate: at(1), endDate: at(4) });
    await approve(r.id);
    // Tuesday and Wednesday are interrupted: the request counts 2 days, its decision all 4.
    expect((await ok<{ workingDays: number }>('GET', `/timeoff/requests/${r.id}`, as(emp))).workingDays).toBe(2);
    const dec = await decisionOf(r.id);
    expect(dec).toMatchObject({ version: 1, state: 'valid', status: 'ready' });
    const row = (await ok<(Decision & { startDate: string; endDate: string; workingDays: number })[]>('GET', '/timeoff/decisions', as(owner))).find((x) => x.id === dec.id)!;
    expect(row).toMatchObject({ startDate: at(1), endDate: at(4), workingDays: 4 });
    await ok('POST', `/timeoff/sick-leave/${sick.id}/reject`, { ...as(owner), body: { reason: 'Test' } }, 200);
  });

  it('a shortened decision counts only the days left, an interrupted day after the new end too; a cancel adds no version (CD-584)', async () => {
    // The first full week of December next year: the vacation Mon to Fri, a sick report on the Friday.
    let mon = d('12-01');
    while (new Date(`${mon}T00:00:00Z`).getUTCDay() !== 1) mon = new Date(Date.parse(`${mon}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const at = (n: number) => new Date(Date.parse(`${mon}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const r = await submit(emp, { startDate: at(0), endDate: at(4) });
    await approve(r.id);
    const v1 = await decisionOf(r.id);
    const sick = await ok<{ id: string }>('POST', '/timeoff/sick-leave', { ...as(emp), body: { startDate: at(4), endDate: at(4) } });
    await ok('POST', `/timeoff/requests/${r.id}/shorten`, { ...as(mgr), body: { endDate: at(1), comment: 'Needed back' } }, 200);
    expect((await ok<{ workingDays: number }>('GET', `/timeoff/requests/${r.id}`, as(emp))).workingDays).toBe(2);
    const v2 = await decisionOf(r.id);
    expect(v2).toMatchObject({ version: 2, state: 'valid' });
    type Row = Decision & { startDate: string; endDate: string; workingDays: number };
    const rows = async () => (await ok<Row[]>('GET', '/timeoff/decisions', as(owner))).filter((x) => x.number === v1.number);
    expect((await rows()).find((x) => x.version === 2)).toMatchObject({ startDate: at(0), endDate: at(1), workingDays: 2 });
    expect((await rows()).find((x) => x.version === 1)).toMatchObject({ startDate: at(0), endDate: at(4), workingDays: 5 });
    // Cancelled before it starts: the decision is Cancelled, no new version.
    await ok('POST', `/timeoff/requests/${r.id}/cancel`, { ...as(emp), body: {} }, 200);
    expect((await rows()).map((x) => [x.version, x.state])).toEqual([[2, 'cancelled'], [1, 'archived']]);
    await ok('POST', `/timeoff/sick-leave/${sick.id}/reject`, { ...as(owner), body: { reason: 'Test' } }, 200);
  });

  it('no decision outside Serbia, and none for other time off', async () => {
    const paid = await ok<{ id: string }>('POST', '/timeoff/requests', { ...as(emp), body: { type: 'unpaid_leave', startDate: week('06-01')(0), endDate: week('06-01')(0) } });
    await approve(paid.id);
    await ok('PATCH', '/workspace', { ...as(owner), body: { country: null } });
    const r = await submit(emp, { startDate: week('06-08')(0), endDate: week('06-08')(0) });
    await approve(r.id);
    expect((await ok<{ decision: Decision | null }>('GET', `/timeoff/requests/${r.id}`, as(emp))).decision).toBeNull();
    expect((await ok<{ decision: Decision | null }>('GET', `/timeoff/requests/${paid.id}`, as(emp))).decision).toBeNull();
  });
});
