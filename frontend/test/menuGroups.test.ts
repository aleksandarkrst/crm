// A record page's ⋯ groups (CD-565, GlassMenu): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { menuItems } from '../src/lib/menuGroups.ts';

const item = (label: string, danger = false) => ({ label, danger, onClick: () => {} });
const shape = (groups: Parameters<typeof menuItems>[0]) => menuItems(groups).map((it) => [it.label, !!it.divider]);

describe('the ⋯ menu groups', () => {
  it('puts a divider above the first item of every group after the first', () => {
    assert.deepEqual(shape([[item('Cancel project')], [item('Delete project', true)]]), [
      ['Cancel project', false],
      ['Delete project', true],
    ]);
  });
  it('drops what the person may not do, and a group left empty takes no divider', () => {
    // A closed project, or the lead who is no admin: one group only, no divider.
    assert.deepEqual(shape([[false], [item('Delete project', true)]]), [['Delete project', false]]);
    assert.deepEqual(shape([[item('Cancel project')], [false]]), [['Cancel project', false]]);
    assert.deepEqual(shape([[null, item('A'), item('B')], [undefined], [item('C')]]), [
      ['A', false],
      ['B', false],
      ['C', true],
    ]);
  });
  it('is empty when the person may do nothing, so no ⋯ shows', () => {
    assert.deepEqual(menuItems([[false], [false]]), []);
    assert.deepEqual(menuItems([]), []);
  });
});
