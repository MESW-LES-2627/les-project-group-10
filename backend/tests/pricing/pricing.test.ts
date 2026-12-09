import { describe, expect, it } from 'vitest';
import {
  basisPointsToPercent,
  calculateQuote,
  isWholeBasisPoints,
  payoutFor,
  percentToBasisPoints,
} from '../../src/modules/pricing/pricing.js';

describe('calculateQuote', () => {
  it('adds the fee on top of the service price', () => {
    expect(calculateQuote(3000, 1000)).toEqual({
      servicePriceCents: 3000,
      feeCents: 300,
      totalCents: 3300,
    });
  });

  it('keeps the total equal to the price plus the fee', () => {
    for (const price of [50, 999, 1500, 3333, 100_000]) {
      for (const rate of [0, 1, 250, 1234, 5000, 10_000]) {
        const quote = calculateQuote(price, rate);
        expect(quote.totalCents).toBe(quote.servicePriceCents + quote.feeCents);
      }
    }
  });

  it('charges nothing at 0 % and the full price at 100 %', () => {
    expect(calculateQuote(2500, 0)).toMatchObject({ feeCents: 0, totalCents: 2500 });
    expect(calculateQuote(2500, 10_000)).toMatchObject({ feeCents: 2500, totalCents: 5000 });
  });

  it('works out a free session as a free total', () => {
    expect(calculateQuote(0, 1200)).toEqual({ servicePriceCents: 0, feeCents: 0, totalCents: 0 });
  });

  it('rounds to the nearest cent, with halves rounding up', () => {
    // 12 % of EUR 12.34 is 148.08 cents
    expect(calculateQuote(1234, 1200).feeCents).toBe(148);
    // 12 % of EUR 12.37 is 148.44 cents
    expect(calculateQuote(1237, 1200).feeCents).toBe(148);
    // 12 % of EUR 12.38 is 148.56 cents
    expect(calculateQuote(1238, 1200).feeCents).toBe(149);
    // exactly 0.5 cent: 5 % of 10 cents
    expect(calculateQuote(10, 500).feeCents).toBe(1);
    // exactly 1.5 cents: 5 % of 30 cents
    expect(calculateQuote(30, 500).feeCents).toBe(2);
    // just under half a cent: 4.99 % of 10 cents
    expect(calculateQuote(10, 499).feeCents).toBe(0);
  });

  it('is not affected by floating point error', () => {
    // 0.07 * 100 style products are inexact in floating point; whole numbers are exact
    expect(calculateQuote(1450, 700).feeCents).toBe(102); // 101.5 rounds up
    expect(calculateQuote(1, 5000).feeCents).toBe(1); // 0.5 rounds up
  });

  it('gives the old flat fee for a EUR 30 service at 5 %', () => {
    expect(calculateQuote(3000, 500)).toMatchObject({ feeCents: 150, totalCents: 3150 });
  });

  it.each([
    ['a negative price', -1, 1000],
    ['a decimal price', 10.5, 1000],
    ['a non-finite price', Number.NaN, 1000],
    ['a negative rate', 1000, -1],
    ['a rate above 100 %', 1000, 10_001],
    ['a decimal rate', 1000, 12.5],
  ])('rejects %s', (_name, price, rate) => {
    expect(() => calculateQuote(price, rate)).toThrow(RangeError);
  });
});

describe('payoutFor', () => {
  it('is the service price agreed at booking, without the platform fee', () => {
    const { servicePriceCents, totalCents } = calculateQuote(3000, 1200);
    expect(payoutFor({ servicePriceCents })).toBe(3000);
    expect(payoutFor({ servicePriceCents })).toBeLessThan(totalCents);
  });

  it('does not depend on the rate', () => {
    for (const rate of [0, 500, 10_000]) {
      const { servicePriceCents } = calculateQuote(4200, rate);
      expect(payoutFor({ servicePriceCents })).toBe(4200);
    }
  });
});

describe('percentages and basis points', () => {
  it('converts both ways', () => {
    expect(percentToBasisPoints(12)).toBe(1200);
    expect(percentToBasisPoints(12.5)).toBe(1250);
    expect(percentToBasisPoints(0.01)).toBe(1);
    expect(percentToBasisPoints(100)).toBe(10_000);
    expect(basisPointsToPercent(1250)).toBe(12.5);
    expect(basisPointsToPercent(0)).toBe(0);
  });

  it('accepts at most two decimals', () => {
    expect(isWholeBasisPoints(12)).toBe(true);
    expect(isWholeBasisPoints(12.34)).toBe(true);
    expect(isWholeBasisPoints(0.07)).toBe(true);
    expect(isWholeBasisPoints(12.345)).toBe(false);
    expect(isWholeBasisPoints(0.001)).toBe(false);
  });
});
