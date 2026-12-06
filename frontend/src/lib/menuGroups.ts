import type { GlassMenuItem } from '../components/GlassMenu';

/** An entry of a menu group: an item, or `false` / `null` / `undefined` when the person may not do it. */
export type MenuEntry = GlassMenuItem | false | null | undefined;

/**
 * A ⋯ menu's groups as one list for `GlassMenu` (CD-565): the items each person may use, the empty groups dropped
 * and a divider above the first item of every group after the first ("Cancel project", a divider, "Delete
 * project"). An empty list means no ⋯ at all.
 */
export function menuItems(groups: readonly (readonly MenuEntry[])[]): GlassMenuItem[] {
  const kept = groups.map((g) => g.filter((it): it is GlassMenuItem => !!it)).filter((g) => g.length > 0);
  return kept.flatMap((g, i) => g.map((it, j) => (i > 0 && j === 0 ? { ...it, divider: true } : { ...it, divider: false })));
}
