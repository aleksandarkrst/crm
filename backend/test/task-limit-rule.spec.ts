/** The hour limits on a task can't add up to more than its estimate (CD-566, Aleksandar's local check). */
import { describe, expect, it } from 'vitest';
import { estimateProblem, limitsProblem, limitsTotal } from '../src/modules/projects/hour-limits';

describe('hour limits against the estimate', () => {
  it('adds up the limits, leaving out people without one', () => {
    expect(limitsTotal([2, null, 1.5])).toBe(3.5);
  });
  it('refuses a limit that takes the total past the estimate (his case: 2 h on a 1.75 h estimate)', () => {
    expect(limitsProblem(1.75, [], [2])).toBe('Limits add up to 2 h, more than the 1.75 h estimate.');
    expect(limitsProblem(1.75, [1], [1, 0.75])).toBeNull();
    expect(limitsProblem(1.75, [1], [1, 1])).toBe('Limits add up to 2 h, more than the 1.75 h estimate.');
  });
  it('lets limits be set freely without an estimate, and a task over the rule come down', () => {
    expect(limitsProblem(null, [], [40])).toBeNull();
    expect(limitsProblem(3, [4, 1], [3.5, 1])).toBeNull();
    expect(limitsProblem(3, [4, 1], [4, 1.5])).toBe('Limits add up to 5.5 h, more than the 3 h estimate.');
  });
  it('refuses an estimate below the limits set, but not raising or clearing it', () => {
    expect(estimateProblem(1.5, 4, [1, 0.75])).toBe('The limits on this task add up to 1.75 h. Lower them first, or keep the estimate at 1.75 h or more.');
    expect(estimateProblem(1.5, null, [1, 0.75])).toBe('The limits on this task add up to 1.75 h. Lower them first, or keep the estimate at 1.75 h or more.');
    expect(estimateProblem(1.75, 4, [1, 0.75])).toBeNull();
    expect(estimateProblem(null, 4, [1, 0.75])).toBeNull();
    expect(estimateProblem(3, 2, [4])).toBeNull();
  });
  it("says the workspace's word for a task, as the Task page does (CD-566 QA)", () => {
    expect(estimateProblem(1.5, 4, [1, 0.75], 'job')).toBe('The limits on this job add up to 1.75 h. Lower them first, or keep the estimate at 1.75 h or more.');
    expect(estimateProblem(1.5, 4, [1, 0.75], 'RFQ')).toBe('The limits on this RFQ add up to 1.75 h. Lower them first, or keep the estimate at 1.75 h or more.');
  });
});
