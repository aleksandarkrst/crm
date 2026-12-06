import { type MenuEntry, menuItems } from '../lib/menuGroups';
import { RowMenu } from '../screens/settings/parts';

/**
 * A record page's ⋯ (CD-565, board PR-Menu): the 36 px glass button of the page header and the CRM's glass dropdown
 * (the same `RowMenu` sheet as the Company, Contact and Opportunity ⋯ and the filter menus: rounded glass, the pop
 * shadow, 13.5 px rows, the module's hover tint), with its items in groups split by a divider; a destructive item is
 * red and goes last. Entries the person may not use are `false`; with none left there is no ⋯ at all.
 * Shared by the Project, Task and Work order pages.
 *
 *   <GlassMenu testId="project-menu" groups={[[canCancel && { label: 'Cancel project', ... }], [isAdmin && { label: 'Delete project', danger: true, ... }]]} />
 */
export function GlassMenu({ groups, testId, label = 'More actions', buttonClass = 'gs-btn cl-more' }: { groups: readonly (readonly MenuEntry[])[]; testId?: string; label?: string; buttonClass?: string }) {
  const items = menuItems(groups);
  if (!items.length) return null;
  return <RowMenu label={label} buttonClass={buttonClass} testId={testId} items={items} />;
}
