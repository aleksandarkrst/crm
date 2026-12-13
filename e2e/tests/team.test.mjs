// Two people, two browser contexts: the owner invites a colleague into a team, who signs in
// through the link and joins; roles change from the row's ⋯; a wrong account can't use a link;
// invitations are withdrawn and members removed, and people who left show as Inactive (CD-590).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, BASE_URL, click, clickButton, confirmGlass, createReadyCompany, email, eventually, inviteOnTeamPage, signIn, steps, teamRowMenu, teamRowText, text, useBrowser, sidewaysOverflow, createWorkspace, finishOnboarding } from '../lib/harness.mjs';

describe('team and invitations', () => {
  const browser = useBrowser();
  const step = steps(browser, 'team');
  let owner;
  let bob;
  const bobEmail = email('bob');
  const carolEmail = email('carol');

  /**
   * Invites `address` by name (CD-318: the invitation greets them, and the member starts with that
   * name) into the Sales team (CD-590: a team is required; the first invitation adds it inline).
   */
  const createInvite = (page, address, [first, last]) => inviteOnTeamPage(page, { first, last, address, team: 'Sales', newTeam: 'Sales' });

  step('the owner sets up a workspace with an opportunity', async () => {
    owner = await browser.person('olivia');
    await owner.goto(BASE_URL, { waitUntil: 'networkidle0' });
    await signIn(owner, email('olivia'), 'Olivia Owner');
    await createWorkspace(owner, 'Shared Co');
    const funnels = await api(owner, '/crm/funnels');
    await api(owner, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Acme rebrand', funnelId: funnels[0].id, companyId: await createReadyCompany(owner, 'Acme') }) });
  });

  step('Team shows the owner as (you), Active, in the Employees sidebar', async () => {
    await owner.goto(BASE_URL + '/team', { waitUntil: 'networkidle0' });
    await owner.waitForSelector('[data-testid=employees-sidebar]');
    await owner.waitForFunction(() => document.querySelector('[data-testid=team-table]')?.innerText.includes('Olivia Owner'));
    const row = await teamRowText(owner, 'Olivia Owner');
    assert.ok(row.includes('(you)'), '(you) marker');
    assert.ok(row.includes('Owner') && row.includes('Active'), row);
  });

  let bobLink;
  step('the owner creates an invite link and sees it pending', async () => {
    bobLink = await createInvite(owner, bobEmail, ['Bob', 'Builder']);
    assert.ok(bobLink.startsWith(BASE_URL + '/invite/'), bobLink);
    // The invitation carries the invitee's name since CD-318; its row says Pending, in its team, until they join.
    // The team comes with the directory, read again after the invitation.
    await owner.waitForFunction((address) => {
      const row = document.querySelector(`[data-testid=team-table] [data-testid=team-row][data-invite-email="${address}"]`);
      return row?.innerText.includes('Pending') && row.innerText.includes('Sales');
    }, {}, bobEmail);
    assert.ok((await teamRowText(owner, 'Bob Builder')).includes('Member'), 'invited as a Member');
    // The invited record is in the team, with no lead yet there, so no manager (CD-590).
    const record = (await api(owner, '/people/employees')).employees.find((e) => e.fullName === 'Bob Builder');
    assert.ok(record?.unitId, 'the record is in the team');
  });

  step('the invitee is asked to sign in, then sees who invited them and joins', async () => {
    bob = await browser.person('bob');
    await bob.goto(bobLink, { waitUntil: 'networkidle0' });
    assert.match(await text(bob), /Sign in with the email address the invitation was sent to/);
    await signIn(bob, bobEmail, 'Bob Builder');
    await bob.waitForSelector('button::-p-text(Accept and join)');
    const body = await text(bob);
    // Greets them by the first name on the invitation (CD-318).
    assert.ok(body.includes('Hi Bob, join Shared Co') && body.includes('Olivia Owner invited'), 'names workspace and inviter');
    await clickButton(bob, 'Accept and join');
    await finishOnboarding(bob);
  });

  step("the invitee lands in the shared workspace, not one of their own", async () => {
    const deals = await eventually(async () => {
      const list = await api(bob, '/crm/deals?limit=50');
      return list.length === 1 && list;
    });
    assert.ok(deals, 'sees the one shared opportunity');
    assert.equal(deals[0].deal.title, 'Acme rebrand');
    // The pipeline shows your own opportunities by default (CD-366), and every opportunity has a
    // company (CD-360): with the filters cleared, Olivia's Acme rebrand is on the board. The
    // invitee lands on Home (CD-288), so open the pipeline first.
    await bob.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await bob.waitForSelector('button::-p-text(Clear filters)');
    await clickButton(bob, 'Clear filters');
    await bob.waitForFunction(() => document.body.innerText.includes('Acme rebrand'));
    assert.equal((await api(bob, '/me')).tenants.length, 1);
  });

  step('the owner sees the new member and makes them an admin', async () => {
    await owner.goto(BASE_URL + '/team', { waitUntil: 'networkidle0' });
    await owner.waitForFunction(() => document.body.innerText.includes('Bob Builder'));
    // Change role offers Admin and Member only, and saves at once (CD-590).
    await owner.evaluate(() => [...document.querySelectorAll('[data-testid=team-row]')].find((r) => r.textContent.includes('Bob Builder'))?.querySelector('[data-testid=team-row-menu]')?.click());
    await click(owner, '[data-testid=team-row-menu-list] [data-testid=team-change-role]');
    const roles = await owner.$$eval('[data-testid=team-row-menu-list] .glm-item:not(.glm-back) .glm-label', (els) => els.map((e) => e.textContent.trim()));
    assert.deepEqual(roles, ['Admin', 'Member']);
    await click(owner, '[data-testid=team-row-menu-list] [data-testid=team-role-admin]');
    await owner.waitForFunction(() => document.body.innerText.includes('Bob Builder is now an Admin'));
    const saved = await eventually(async () => (await api(owner, '/team')).members.find((m) => m.displayName === 'Bob Builder')?.role === 'admin');
    assert.ok(saved, 'role saved as admin');
  });

  let carolLink;
  step("someone else can't accept an invitation that isn't theirs", async () => {
    carolLink = await createInvite(owner, carolEmail, ['Carol', 'Clark']);
    const eve = await browser.person('eve');
    await eve.goto(carolLink, { waitUntil: 'networkidle0' });
    await signIn(eve, email('eve'), 'Eve Other');
    await eve.waitForSelector('::-p-text(Hi Carol, join Shared Co)');
    assert.ok((await text(eve)).includes(`Sign out and sign in as ${carolEmail}`), 'told to switch accounts');
    const disabled = await eve.$eval('button::-p-text(Accept and join)', (b) => b.disabled);
    assert.equal(disabled, true);
    assert.equal((await api(eve, '/me')).tenants.length, 0);
  });

  step('the owner withdraws the invitation', async () => {
    await owner.goto(BASE_URL + '/team', { waitUntil: 'networkidle0' });
    await owner.waitForFunction(() => document.querySelector('[data-testid=team-table]')?.innerText.includes('Carol Clark'));
    await teamRowMenu(owner, 'Carol Clark', 'Withdraw invitation');
    assert.match(await confirmGlass(owner), /Withdraw the invitation to Carol Clark/);
    const withdrawn = await eventually(async () => (await api(owner, '/team')).invitations.length === 0);
    assert.ok(withdrawn, 'no pending invitations left');
  });

  step('the owner removes the member, who loses access', async () => {
    await owner.waitForFunction(() => document.body.innerText.includes('Bob Builder'));
    await teamRowMenu(owner, 'Bob Builder', 'Remove from workspace');
    // The dialog asks whether they also left the company (CD-140); here they only lose access.
    await owner.waitForSelector('[data-testid=team-remove-dialog] input[name=alsoLeft]');
    await click(owner, '[data-testid=team-remove-go]');
    const removed = await eventually(async () => (await api(owner, '/team')).members.length === 1);
    assert.ok(removed, 'only the owner is left');
    assert.equal((await api(bob, '/me')).tenants.length, 0);
  });

  let bobRecordId;
  step('inviting the removed member again keeps their place on the Org chart, and says so', async () => {
    // Their record still sits in Sales (removed from the workspace, not from the company): it stays there (CD-590 review).
    await inviteOnTeamPage(owner, { first: 'Bob', last: 'Builder', address: bobEmail, team: 'Sales', keepOpen: true });
    const note = await owner.$eval('[data-testid=invite-team-note]', (el) => el.textContent);
    assert.ok(note.includes('Bob already has a place on the Org chart (Sales)'), note);
    await click(owner, '[data-testid=invite-done]');
    const pending = (await api(owner, '/team')).invitations.find((i) => i.email === bobEmail);
    bobRecordId = pending.employeeId;
    await api(owner, '/team/invitations/' + pending.id, { method: 'DELETE' });
  });

  step('someone who left is Inactive: hidden by default, shown when the Status filter asks for it', async () => {
    // Removed, Bob keeps an employee record without an account (not listed until he leaves); the re-invitation named it.
    assert.ok(bobRecordId, "Bob's record stays after the removal");
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await api(owner, `/people/employees/${bobRecordId}/deactivate`, { method: 'POST', body: JSON.stringify({ lastWorkingDay: yesterday, reportsManagerId: null }) });
    await owner.goto(BASE_URL + '/team', { waitUntil: 'networkidle0' });
    await owner.waitForFunction(() => document.querySelector('[data-testid=team-table]')?.innerText.includes('Olivia Owner'));
    assert.ok(!(await owner.$eval('[data-testid=team-table]', (el) => el.innerText)).includes('Bob Builder'), 'Inactive people are hidden by default');
    await click(owner, '[data-testid=filter-chip-status]');
    await click(owner, '[data-testid=filter-pop-status] [data-testid=filter-option][data-value=inactive]');
    await owner.waitForSelector('[data-testid=team-table] [data-testid=team-row][data-status=inactive]');
    const row = await teamRowText(owner, 'Bob Builder');
    assert.ok(row.includes('Inactive'), row);
    await owner.keyboard.press('Escape');
  });

  step('on a phone each person is one block that fits the card, with no sideways scroll', async () => {
    await owner.setViewport({ width: 375, height: 812 });
    try {
      await owner.goto(BASE_URL + '/team', { waitUntil: 'networkidle0' });
      await owner.waitForSelector('[data-testid=team-list] [data-testid=team-block]');
      const fit = await owner.evaluate(() => {
        const list = document.querySelector('[data-testid=team-list]');
        const card = list.getBoundingClientRect();
        const over = [];
        for (const el of list.querySelectorAll('.emt-prow, .emt-prow .tsg-tag, .emt-prow .emg-dots')) {
          const r = el.getBoundingClientRect();
          if (r.right > card.right + 0.5 || r.left < card.left - 0.5) over.push(el.className + ' ' + el.textContent.trim().slice(0, 30));
        }
        return { over, cardRight: card.right, viewport: document.documentElement.clientWidth, table: getComputedStyle(document.querySelector('.emt-scroll')).display };
      });
      assert.deepEqual(fit.over, [], 'blocks, tags and ⋯ stay inside the card');
      assert.ok(fit.cardRight <= fit.viewport, `the card fits the screen (${fit.cardRight} > ${fit.viewport})`);
      assert.equal(fit.table, 'none', 'the table is replaced by the blocks');
      assert.deepEqual(await sidewaysOverflow(owner), [], 'nothing runs off the screen');
    } finally {
      await owner.setViewport({ width: 1400, height: 1100 });
    }
  });

  it('throws no uncaught errors in the pages', () => {
    assert.deepEqual(browser.errors, []);
  });
});
