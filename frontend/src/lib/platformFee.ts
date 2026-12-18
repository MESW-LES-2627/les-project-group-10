const INVALID = 'Enter a percentage between 0 and 100';

export type ParsedFee = { ok: true; feePercent: number } | { ok: false; error: string };

/**
 * Checks what an admin typed in the fee field before it is sent. The backend checks it again
 * and is the one that decides. This only saves a request and explains the problem sooner.
 */
export function parseFeePercent(text: string): ParsedFee {
  const value = text.trim().replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(value)) return { ok: false, error: INVALID };
  const feePercent = Number(value);
  if (feePercent < 0 || feePercent > 100) return { ok: false, error: INVALID };
  if (!/^\d+(\.\d{1,2})?$/.test(value))
    return { ok: false, error: 'Use at most two decimal places' };
  return { ok: true, feePercent };
}

/** 12 becomes "12", 12.5 becomes "12.5". */
export function formatFeePercent(feePercent: number) {
  return `${feePercent}%`;
}
