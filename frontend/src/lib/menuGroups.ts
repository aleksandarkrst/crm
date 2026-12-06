import type { MenuItem } from '../screens/settings/parts';

/** An entry of a menu group: an item, or `false` / `null` / `undefined` when the person may not do it. */
export type MenuEntry = MenuItem | false | null | undefined;

/**
 * A ⋯ menu's groups as one list (CD-565, `GlassMenu`): the items each person may use, the empty groups dropped and a
 * divider above the first item of every group after the first ("Cancel project", a divider, "Delete project").
 */
export function menuItems(groups: readonly (readonly MenuEntry[])[]): MenuItem[] {
  const kept = groups.map((g) => g.filter((it): it is MenuItem => !!it)).filter((g) => g.length > 0);
  return kept.flatMap((g, i) => g.map((it, j) => (i > 0 && j === 0 ? { ...it, divider: true } : { ...it, divider: false })));
}
