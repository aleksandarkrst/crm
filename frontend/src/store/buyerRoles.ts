// A contact's role in the decision (CD-534) and the roles the Contacts filter offers. Pure (no React,
// no store imports), so it is unit-tested with Node's runner (test/buyerRoles.test.ts).

/** Roles in the decision (CD-534); "Not involved" doesn't count towards Opportunity (companyBoard.ts). */
export const BUYER_ROLES = ['Decision maker', 'Signs off budget', 'Influencer', 'User', 'Not involved'];
/** Roles contacts may still carry from before CD-534; kept until someone picks a new one, and they still count. */
export const LEGACY_BUYER_ROLES = ['Economic buyer', 'Champion', 'Gatekeeper', 'End user'];

/**
 * The roles the Buyer role filter offers: the five current ones always, then each older role while at
 * least one contact in the workspace still carries it (Aleksandar, 26 Nov: older roles stay on contacts
 * until someone changes them, so they must stay findable).
 */
export function buyerRoleFilterRoles(inUse: Iterable<string | null | undefined>): string[] {
  const used = new Set(inUse);
  return [...BUYER_ROLES, ...LEGACY_BUYER_ROLES.filter((r) => used.has(r))];
}
