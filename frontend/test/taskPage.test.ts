// The Task page (CD-566): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { taskTabOf } from '../src/store/taskPage.ts';

describe('the task tabs', () => {
  it('opens a known tab from the URL and Overview otherwise', () => {
    assert.equal(taskTabOf('files'), 'files');
    assert.equal(taskTabOf('people'), 'people');
    assert.equal(taskTabOf('dependencies'), 'overview');
    assert.equal(taskTabOf(null), 'overview');
  });
});
