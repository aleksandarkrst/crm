// Small fixes (CD-76): members see the funnel builder's stage fields read-only.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, clickButton, email, newUserWithWorkspace, signIn, steps, useBrowser, finishOnboarding } from '../lib/harness.mjs';

describe('read-only funnels', () => {
  const browser = useBrowser();
  const step = steps(browser, 'small-fixes');
  let page;

  // The New contact dialog's notes (CD-76) left with the glass dialog (CD-537): notes are written on the contact page.
  step('sets up a workspace', async () => {
    page = await browser.person('sam');
    await newUserWithWorkspace(page, { label: 'fixes', name: 'Sam Owner', workspace: 'Fixes Co' });
  });

  step('a member has no funnel settings: the URL goes home and Pipeline has no Edit funnel (CD-523)', async () => {
    const { token } = await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email('fixes-member'), role: 'member' }) });
    const member = await browser.person('max');
    await member.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(member, email('fixes-member'), 'Max Member');
    await clickButton(member, 'Accept and join');
    await finishOnboarding(member);
    await member.goto(BASE_URL + '/settings/crm', { waitUntil: 'networkidle0' });
    // Home (CD-288), then the Pipeline itself.
    await member.waitForSelector('[data-testid=home-modules]');
    await member.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await member.waitForSelector('[data-testid=filter-chip-pipeline]');
    assert.equal(await member.$('[data-testid=funnels-read-only]'), null, 'no funnel settings');
    assert.equal(await member.$('[data-testid=pipeline-edit-funnel]'), null, 'no Edit funnel pencil');
  });
});
