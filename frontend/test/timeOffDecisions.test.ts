// Unit tests of Time off → Decisions (CD-580): the shown states, the State chip, the years and the wording. `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decisionTitle, decisionView, decisionYears, filterDecisions, parseDecisionView, pdfLabel, pdfLine, sentLabel, sortDecisions, versionLabel } from '../src/store/timeOffDecisions.ts';

const row = (state: string, extra: Partial<{ number: string; version: number }> = {}) => ({ state, number: '2026-030', version: 1, ...extra });

describe('Decisions: states', () => {
  it('shows superseded, outdated and archived as Archived, and keeps Valid and Cancelled', () => {
    assert.equal(decisionView('valid'), 'valid');
    assert.equal(decisionView('cancelled'), 'cancelled');
    assert.equal(decisionView('superseded'), 'archived');
    assert.equal(decisionView('outdated'), 'archived');
    assert.equal(decisionView('archived'), 'archived');
  });

  it('puts the newest number first and, within a number, the newest version right above the older ones', () => {
    // As the API lists them: by creation, so 2026-012's version 2 (a later shortening) comes after 2026-030.
    const rows = [row('superseded', { number: '2026-012' }), row('valid', { number: '2026-030' }), row('valid', { number: '2026-012', version: 2 }), row('valid', { number: '2027-001' }), row('archived', { number: '2026-009' }), row('superseded', { number: '2026-012', version: 3 })];
    assert.deepEqual(
      sortDecisions(rows).map((r) => `${r.number} v${r.version}`),
      ['2027-001 v1', '2026-030 v1', '2026-012 v3', '2026-012 v2', '2026-012 v1', '2026-009 v1'],
    );
    assert.deepEqual(sortDecisions([row('valid', { number: 'GO-2026-0010' }), row('valid', { number: 'GO-2026-0009' })]).map((r) => r.number), ['GO-2026-0010', 'GO-2026-0009']);
    assert.equal(rows[0].number, '2026-012', 'the input is left as it was');
  });

  it('filters by the shown state in the table order, all of them without one', () => {
    const rows = [row('valid', { version: 2 }), row('superseded'), row('outdated', { number: '2026-012' }), row('cancelled', { number: '2026-009' }), row('archived', { number: '2026-004' })];
    assert.deepEqual(filterDecisions(rows, null), rows);
    assert.deepEqual(
      filterDecisions(rows, 'archived').map((r) => `${r.number}:${r.state}`),
      ['2026-030:superseded', '2026-012:outdated', '2026-004:archived'],
    );
    assert.deepEqual(filterDecisions(rows, 'valid'), [rows[0]]);
    assert.deepEqual(filterDecisions(rows, 'cancelled'), [rows[3]]);
  });

  it('reads the State chip from the address, All for anything else', () => {
    assert.equal(parseDecisionView('archived'), 'archived');
    assert.equal(parseDecisionView('valid'), 'valid');
    assert.equal(parseDecisionView('superseded'), null);
    assert.equal(parseDecisionView(null), null);
  });

  it('offers next year, this year and the two before', () => {
    assert.deepEqual(decisionYears(2026), [2027, 2026, 2025, 2024]);
  });
});

describe('Decisions: wording', () => {
  it('names a version from 2 on', () => {
    assert.equal(versionLabel({ version: 1 }), null);
    assert.equal(versionLabel({ version: 2 }), 'version 2');
    assert.equal(decisionTitle({ number: '2026-030', version: 1 }), '2026-030');
    assert.equal(decisionTitle({ number: '2026-030', version: 2 }), '2026-030, version 2');
  });

  it('says where the PDF is', () => {
    assert.equal(pdfLabel({ status: 'ready' }), 'Ready');
    assert.equal(pdfLabel({ status: 'queued' }), 'Generating');
    assert.equal(pdfLabel({ status: 'running' }), 'Generating');
    assert.equal(pdfLabel({ status: 'failed' }), 'Failed');
  });

  it('says whom it was emailed to, with no receipt text', () => {
    assert.equal(sentLabel({ status: 'ready', emailedTo: ['petra.lazic@adriatic.rs', 'hr@adriatic.rs'] }), 'Emailed to petra.lazic@adriatic.rs, hr@adriatic.rs');
    assert.equal(sentLabel({ status: 'ready', emailedTo: [] }), 'Not emailed');
    assert.equal(sentLabel({ status: 'ready', emailedTo: null }), 'Not emailed');
    assert.equal(sentLabel({ status: 'running', emailedTo: null }), '-');
    assert.equal(sentLabel({ status: 'failed', emailedTo: null }), '-');
  });

  it("writes the phone card's PDF line", () => {
    assert.equal(pdfLine({ status: 'ready', error: null, emailedTo: ['petra.lazic@adriatic.rs', 'hr@adriatic.rs'] }), 'PDF ready, emailed to petra.lazic@adriatic.rs, hr@adriatic.rs');
    assert.equal(pdfLine({ status: 'ready', error: null, emailedTo: null }), 'PDF ready, not emailed');
    assert.equal(pdfLine({ status: 'queued', error: null, emailedTo: null }), 'PDF generating');
    assert.equal(pdfLine({ status: 'failed', error: 'The company has no PIB', emailedTo: null }), 'PDF failed: The company has no PIB');
  });
});
