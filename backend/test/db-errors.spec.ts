import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { mapDbError } from '../src/shared/database/errors';

const check = (constraint: string) => ({ code: '23514', constraint, message: `violates check constraint "${constraint}"` });

describe('mapDbError: meetings without their opportunity (CD-213, CD-540)', () => {
  it('turns meetings_deal_with_company into a 400 "Pick an opportunity"', () => {
    // A meeting saved without a deal before CD-213 still has its company: a status change on it trips the check.
    expect(() => mapDbError(check('meetings_deal_with_company'))).toThrow(BadRequestException);
    expect(() => mapDbError(check('meetings_deal_with_company'))).toThrow('Pick an opportunity');
  });
  it('still maps the replaced meetings_deal_required (a database before 0134)', () => {
    expect(() => mapDbError({ cause: check('meetings_deal_required') })).toThrow('Pick an opportunity');
  });
  it('rethrows another check', () => {
    const err = check('some_other_check');
    expect(() => mapDbError(err)).toThrow(err as unknown as Error);
  });
});
