// The Task page (CD-566): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { taskTabOf } from '../src/store/taskPage.ts';

describe('the task tabs', () => {
  it('opens a known tab from the URL and Overview otherwise', () => {
    assert.equal(taskTabOf('people'), 'people');
    assert.equal(taskTabOf('comments'), 'comments');
    // Files is hidden (round 3): an old link opens Overview.
    assert.equal(taskTabOf('files'), 'overview');
    assert.equal(taskTabOf('dependencies'), 'overview');
    assert.equal(taskTabOf(null), 'overview');
  });
});

describe('hour limits against the estimate (CD-566)', () => {
  it('refuses 2 h on a 1.75 h estimate and says the room left', async () => {
    const { estimateProblem, limitsProblem, roomLeft } = await import('../src/store/taskPage.ts');
    assert.equal(limitsProblem(1.75, [], [2]), 'Limits add up to 2 h, more than the 1.75 h estimate.');
    assert.equal(limitsProblem(1.75, [1], [1, 0.75]), null);
    assert.equal(limitsProblem(null, [], [40]), null);
    assert.equal(limitsProblem(3, [4, 1], [3.5, 1]), null);
    assert.equal(roomLeft(1.75, [1, 0.5, null]), '0.25 h left to share');
    assert.equal(roomLeft(null, [1]), null);
    assert.equal(roomLeft(2, [1, 1]), '0 h left to share');
    // Over already (a task from before the rule): said, not "0 h left".
    assert.equal(roomLeft(1, [1, 0.5]), 'Limits add up to 1.5 h, more than the 1 h estimate.');
    assert.equal(estimateProblem(1.5, 4, [1, 0.75]), 'The limits on this task add up to 1.75 h. Lower them first, or keep the estimate at 1.75 h or more.');
    assert.equal(estimateProblem(5, 4, [1]), null);
    // The workspace's word for a task, the API's words exactly (backend task-limit-rule.spec.ts; CD-566 QA).
    assert.equal(estimateProblem(1.5, 4, [1, 0.75], 'job'), 'The limits on this job add up to 1.75 h. Lower them first, or keep the estimate at 1.75 h or more.');
  });
});

describe('the task ⋯ menu (CD-566)', () => {
  it('lists Move to another project, then Delete task under a divider', async () => {
    const { menuItems } = await import('../src/lib/menuGroups.ts');
    const noop = () => {};
    const items = menuItems([[{ label: 'Move to another project', onClick: noop }], [{ label: 'Delete task', danger: true, onClick: noop }]]);
    assert.deepEqual(
      items.map((it) => [it.label, !!it.divider, !!it.danger]),
      [
        ['Move to another project', false, false],
        ['Delete task', true, true],
      ],
    );
  });
});
