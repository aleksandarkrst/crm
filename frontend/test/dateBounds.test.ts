// Unit tests of the date field's bounds (CD-577: Shorten leave offered days after the current last day, Set end date
// days before the first sick day). `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { outOfBounds } from '../src/store/dateField.ts';

describe('outOfBounds', () => {
  it('allows every day without bounds', () => {
    assert.equal(outOfBounds('2026-12-07'), false);
  });
  it('keeps both ends inside (inclusive)', () => {
    assert.equal(outOfBounds('2026-12-01', '2026-12-01', '2026-12-10'), false);
    assert.equal(outOfBounds('2026-12-10', '2026-12-01', '2026-12-10'), false);
  });
  it('refuses a day before min or after max', () => {
    assert.equal(outOfBounds('2026-11-30', '2026-12-01', '2026-12-10'), true);
    assert.equal(outOfBounds('2026-12-11', '2026-12-01', '2026-12-10'), true);
    assert.equal(outOfBounds('2026-11-30', '2026-12-01'), true);
    assert.equal(outOfBounds('2027-01-01', undefined, '2026-12-31'), true);
  });
});
