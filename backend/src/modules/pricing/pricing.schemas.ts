import { z } from 'zod';
import { isWholeBasisPoints, percentToBasisPoints } from './pricing.js';

const NOT_A_PERCENTAGE = 'Enter a percentage between 0 and 100';

// A strict number: the strings "12" or "abc" are rejected instead of being converted.
export const updateFeeSchema = z
  .object({
    feePercent: z
      .number({ error: NOT_A_PERCENTAGE })
      .min(0, NOT_A_PERCENTAGE)
      .max(100, NOT_A_PERCENTAGE)
      .refine(isWholeBasisPoints, 'Use at most two decimal places'),
  })
  .transform(({ feePercent }) => ({ feeBasisPoints: percentToBasisPoints(feePercent) }));

export type UpdateFeeInput = z.infer<typeof updateFeeSchema>;
