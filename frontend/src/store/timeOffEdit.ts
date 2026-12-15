/**
 * The Person page's Time off Edit dialog (CD-589): what it saves, apart from React so `npm test` can
 * check it. The dialog keeps the values it opened with (`editValues`), and Save sends only what the
 * user changed against those (`planEdit`). The card's profile re-reads on live events while the
 * dialog is open, so comparing against it would write another Admin's change back. `saveEdit` makes
 * the calls in order and reports what saved before one failed, so the card can show it.
 */
import type { ApiTimeOffProfile } from '../lib/timeOffApi';

/** One year's individual days as typed. */
export interface YearValues {
  days: string;
  reason: string;
}

/** The dialog's fields, as typed. */
export interface EditValues {
  policyId: string;
  priorYears: string;
  priorMonths: string;
  /** By year ("2026"): this year's and, from October, next year's entitlement. */
  years: Record<string, YearValues>;
}

type ProfileLike = Pick<ApiTimeOffProfile, 'policy' | 'priorExperienceMonths' | 'currentYear'> & {
  entitlements: Pick<ApiTimeOffProfile['entitlements'][number], 'year' | 'individualDays' | 'individualReason'>[];
};

/** The values the dialog opens with. */
export function editValues(profile: ProfileLike): EditValues {
  return {
    policyId: profile.policy.id,
    priorYears: String(Math.floor(profile.priorExperienceMonths / 12)),
    priorMonths: String(profile.priorExperienceMonths % 12),
    years: Object.fromEntries(
      profile.entitlements.filter((e) => e.year >= profile.currentYear).map((e) => [String(e.year), { days: String(e.individualDays), reason: e.individualReason ?? '' }]),
    ),
  };
}

/** What Save sends: the profile fields and the years that changed. */
export interface EditPlan {
  profile: { policyId?: string; priorExperienceMonths?: number };
  years: { year: number; individualDays: number; individualReason: string | null }[];
}

const whole = (s: string): number | null => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : null);

/**
 * Save's plan from the values the dialog opened with and the ones now typed, or the problem to show
 * (with the year to switch to when it is about a year). A field or year left as it opened is neither
 * checked nor sent: an older entitlement may have days without a reason, and another Admin may have
 * changed it meanwhile.
 */
export function planEdit(opened: EditValues, now: EditValues): EditPlan | { problem: string; year?: string } {
  const plan: EditPlan = { profile: {}, years: [] };
  if (now.priorYears !== opened.priorYears || now.priorMonths !== opened.priorMonths) {
    const y = whole(now.priorYears);
    const m = whole(now.priorMonths);
    if (y === null || m === null || m > 11 || y * 12 + m > 600) return { problem: 'Prior experience is years and months (0 to 11), up to 50 years' };
    plan.profile.priorExperienceMonths = y * 12 + m;
  }
  if (now.policyId !== opened.policyId) plan.profile.policyId = now.policyId;
  for (const [year, v] of Object.entries(now.years)) {
    const was = opened.years[year];
    if (!was || (v.days === was.days && v.reason === was.reason)) continue;
    const n = whole(v.days);
    if (n === null || n > 60) return { problem: `Individual days ${year} are 0 to 60`, year };
    if (n > 0 && !v.reason.trim()) return { problem: `A reason is needed for the individual days of ${year}`, year };
    plan.years.push({ year: Number(year), individualDays: n, individualReason: n ? v.reason.trim() : null });
  }
  return plan;
}

export const isEmptyPlan = (p: EditPlan): boolean => !Object.keys(p.profile).length && !p.years.length;

/** The calls Save makes, so a test can stand in for the API. */
export interface EditApi<P> {
  updateProfile: (employeeId: string, patch: EditPlan['profile']) => Promise<P>;
  updateEntitlement: (employeeId: string, year: number, body: { individualDays: number; individualReason: string | null }) => Promise<P>;
}

/**
 * Sends the plan: the profile first, then each year. `saved` is the latest profile the API returned
 * (also when a later call failed), `error` the failure, if any.
 */
export async function saveEdit<P>(api: EditApi<P>, employeeId: string, plan: EditPlan): Promise<{ saved?: P; error?: unknown }> {
  let saved: P | undefined;
  try {
    if (Object.keys(plan.profile).length) saved = await api.updateProfile(employeeId, plan.profile);
    for (const y of plan.years) saved = await api.updateEntitlement(employeeId, y.year, { individualDays: y.individualDays, individualReason: y.individualReason });
    return { saved };
  } catch (error) {
    return { saved, error };
  }
}
