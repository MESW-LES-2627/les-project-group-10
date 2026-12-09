import { describe, expect, it } from 'vitest';
import { formatFeePercent, parseFeePercent } from '@/lib/platformFee';

describe('parseFeePercent', () => {
  it.each([
    ['12', 12],
    ['0', 0],
    ['100', 100],
    ['12.5', 12.5],
    ['12,5', 12.5],
    ['  7 ', 7],
    ['0.01', 0.01],
  ])('accepts %j', (text, feePercent) => {
    expect(parseFeePercent(text)).toEqual({ ok: true, feePercent });
  });

  it.each([
    ['an empty field', ''],
    ['spaces only', '   '],
    ['text', 'abc'],
    ['text after a number', '12abc'],
    ['a negative value', '-1'],
    ['a value over 100', '100.5'],
    ['a much larger value', '1000'],
    ['a percent sign', '12%'],
    ['scientific notation', '1e1'],
  ])('rejects %s', (_name, text) => {
    expect(parseFeePercent(text)).toEqual({
      ok: false,
      error: 'Enter a percentage between 0 and 100',
    });
  });

  it('rejects more than two decimals', () => {
    expect(parseFeePercent('12.345')).toEqual({
      ok: false,
      error: 'Use at most two decimal places',
    });
  });
});

describe('formatFeePercent', () => {
  it('writes the percentage', () => {
    expect(formatFeePercent(12)).toBe('12%');
    expect(formatFeePercent(12.5)).toBe('12.5%');
  });
});
