import { describe, expect, it } from 'vitest';
import { updateFeeSchema } from '../../src/modules/pricing/pricing.schemas.js';

describe('updateFeeSchema', () => {
  it.each([
    [0, 0],
    [12, 1200],
    [12.5, 1250],
    [12.34, 1234],
    [100, 10_000],
  ])('accepts %s %% and stores it as %s basis points', (feePercent, feeBasisPoints) => {
    expect(updateFeeSchema.parse({ feePercent })).toEqual({ feeBasisPoints });
  });

  it.each([
    ['a negative value', { feePercent: -1 }],
    ['a value over 100', { feePercent: 100.01 }],
    ['a much larger value', { feePercent: 1e9 }],
    ['text', { feePercent: 'abc' }],
    ['a number sent as text', { feePercent: '12' }],
    ['an empty string', { feePercent: '' }],
    ['null', { feePercent: null }],
    ['a missing value', {}],
    ['a body that is not an object', 12],
    ['more than two decimals', { feePercent: 12.345 }],
    ['infinity', { feePercent: Number.POSITIVE_INFINITY }],
    ['not a number', { feePercent: Number.NaN }],
  ])('rejects %s', (_name, body) => {
    expect(updateFeeSchema.safeParse(body).success).toBe(false);
  });

  it('says what is wrong', () => {
    const message = (body: unknown) => {
      const result = updateFeeSchema.safeParse(body);
      return result.success ? null : result.error.issues[0].message;
    };
    expect(message({ feePercent: -5 })).toBe('Enter a percentage between 0 and 100');
    expect(message({ feePercent: 'abc' })).toBe('Enter a percentage between 0 and 100');
    expect(message({ feePercent: 12.345 })).toBe('Use at most two decimal places');
  });
});
