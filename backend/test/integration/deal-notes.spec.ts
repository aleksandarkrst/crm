/**
 * Notes on an opportunity (CD-558, the Notes tab): who wrote a note, owners and admins change or
 * delete it; another member can't; other timeline entries can't be changed or deleted this way;
 * another workspace's notes are not found.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { addMember, call, createTenant, type Funnel, ok, readyCompany, type Session, signIn } from './helpers';
import { asTenantSql } from './people-helpers';

let owner: Session;
let writer: Session;
let colleague: Session;
let admin: Session;
let funnelId: string;
let companyId: string;
let outsider: Session;
let tenant: string;
let otherTenant: string;
let dealId: string;
const as = (s: Session) => ({ token: s.token, tenant });

type Activity = { id: string; channel: string | null; title: string; detail: string | null; actor: { userId: string | null; name: string } | null };
const note = (by: Session, detail: string) => ok<Activity>('POST', `/crm/deals/${dealId}/activities`, { ...as(by), body: { channel: 'NT', title: 'Note', detail } });
const timeline = () => ok<Activity[]>('GET', `/crm/deals/${dealId}/activities`, as(owner));
/** The audit rows for one note: someone else's note changed or deleted leaves one, the writer's own edits don't. */
const audits = async (action: string, activityId: string) => (await asTenantSql<{ n: number }>(tenant, `select count(*)::int as n from audit_logs where action = $1 and data->>'activityId' = $2`, [action, activityId]))[0]!.n;

beforeAll(async () => {
  [owner, writer, colleague, admin, outsider] = await Promise.all([signIn('notes-owner'), signIn('notes-writer'), signIn('notes-colleague'), signIn('notes-admin'), signIn('notes-outsider')]);
  [tenant, otherTenant] = await Promise.all([createTenant(owner, 'Notes'), createTenant(outsider, 'Notes other')]);
  await addMember(owner, tenant, writer, 'member');
  await addMember(owner, tenant, colleague, 'member');
  await addMember(owner, tenant, admin, 'admin');
  funnelId = (await ok<Funnel[]>('GET', '/crm/funnels', as(owner)))[0]!.id;
  companyId = (await readyCompany(owner, tenant)).id;
  dealId = (await ok<{ id: string }>('POST', '/crm/deals', { ...as(owner), body: { title: 'Noted', funnelId, companyId } })).id;
});

describe('editing a note', () => {
  it('its writer changes the text; the timeline shows the new text, still by the writer', async () => {
    const n = await note(writer, 'Call back on Monday');
    const changed = await ok<Activity>('PATCH', `/crm/deals/${dealId}/activities/${n.id}`, { ...as(writer), body: { detail: '  Call back on Tuesday  ' } });
    expect(changed).toMatchObject({ id: n.id, channel: 'NT', title: 'Note', detail: 'Call back on Tuesday' });
    expect((await timeline()).find((a) => a.id === n.id)).toMatchObject({ detail: 'Call back on Tuesday', actor: { userId: writer.userId } });
    expect(await audits('deal_note.updated', n.id)).toBe(0);
  });

  it('an owner can change anyone’s note; another member can’t (403)', async () => {
    const n = await note(writer, 'Budget is approved');
    expect((await call('PATCH', `/crm/deals/${dealId}/activities/${n.id}`, { ...as(colleague), body: { detail: 'Mine now' } })).status).toBe(403);
    await ok('PATCH', `/crm/deals/${dealId}/activities/${n.id}`, { ...as(owner), body: { detail: 'Budget is approved for Q1' } });
    expect((await timeline()).find((a) => a.id === n.id)?.detail).toBe('Budget is approved for Q1');
    expect(await audits('deal_note.updated', n.id)).toBe(1);
  });

  it('empty text is refused (400)', async () => {
    const n = await note(writer, 'Keep me');
    expect((await call('PATCH', `/crm/deals/${dealId}/activities/${n.id}`, { ...as(writer), body: { detail: '   ' } })).status).toBe(400);
  });

  it('another kind of entry is refused (400), and a missing one is not found (404)', async () => {
    const call1 = await ok<Activity>('POST', `/crm/deals/${dealId}/activities`, { ...as(writer), body: { channel: 'PH', title: 'Call', detail: 'Talked to the CFO' } });
    expect((await call('PATCH', `/crm/deals/${dealId}/activities/${call1.id}`, { ...as(writer), body: { detail: 'Rewritten' } })).status).toBe(400);
    expect((await call('DELETE', `/crm/deals/${dealId}/activities/${call1.id}`, as(owner))).status).toBe(400);
    expect((await call('PATCH', `/crm/deals/${dealId}/activities/00000000-0000-4000-8000-000000000000`, { ...as(owner), body: { detail: 'x' } })).status).toBe(404);
  });
});

describe('deleting a note', () => {
  it('its writer deletes it, and it leaves the timeline', async () => {
    const n = await note(writer, 'Delete me');
    await ok('DELETE', `/crm/deals/${dealId}/activities/${n.id}`, as(writer));
    expect((await timeline()).some((a) => a.id === n.id)).toBe(false);
  });

  it('another member can’t delete it (403); an admin can', async () => {
    const n = await note(writer, 'Not yours');
    expect((await call('DELETE', `/crm/deals/${dealId}/activities/${n.id}`, as(colleague))).status).toBe(403);
    expect((await timeline()).some((a) => a.id === n.id)).toBe(true);
    await ok('DELETE', `/crm/deals/${dealId}/activities/${n.id}`, as(admin));
    expect((await timeline()).some((a) => a.id === n.id)).toBe(false);
    expect(await audits('deal_note.deleted', n.id)).toBe(1);
  });

  it('a system entry on the note channel (Marked as lost) is a record, not a note (400)', async () => {
    const lostId = (await ok<{ id: string }>('POST', '/crm/deals', { ...as(owner), body: { title: 'Lost one', funnelId, companyId } })).id;
    await ok('POST', `/crm/deals/${lostId}/lost`, { ...as(owner), body: { reason: 'Price' } }, 200);
    const entries = await ok<Activity[]>('GET', `/crm/deals/${lostId}/activities`, as(owner));
    const lost = entries.find((a) => a.channel === 'NT' && a.title.startsWith('Marked as lost'));
    expect(lost, JSON.stringify(entries.map((a) => [a.channel, a.title]))).toBeTruthy();
    expect((await call('PATCH', `/crm/deals/${lostId}/activities/${lost!.id}`, { ...as(owner), body: { detail: 'Rewritten' } })).status).toBe(400);
    expect((await call('DELETE', `/crm/deals/${lostId}/activities/${lost!.id}`, as(owner))).status).toBe(400);
  });
});

describe('tenant isolation', () => {
  it('another workspace can neither change nor delete the note (404)', async () => {
    const n = await note(writer, 'Private');
    const other = { token: outsider.token, tenant: otherTenant };
    expect((await call('PATCH', `/crm/deals/${dealId}/activities/${n.id}`, { ...other, body: { detail: 'Hacked' } })).status).toBe(404);
    expect((await call('DELETE', `/crm/deals/${dealId}/activities/${n.id}`, other)).status).toBe(404);
    expect((await timeline()).find((a) => a.id === n.id)?.detail).toBe('Private');
  });
});
