import type { Pool, PoolClient } from 'pg';
import { pool } from '../../db/pool.js';
import { calculateQuote } from './pricing.js';
import type { Quote } from './pricing.js';

// Pass the transaction's client to read the rate on the same connection as the caller.
type Db = Pick<Pool | PoolClient, 'query'>;

/** The only place the stored rate is read. Other modules call quote or quoteMany instead. */
export async function getFeeBasisPoints(db: Db = pool) {
  const { rows } = await db.query<{ fee_basis_points: number }>(
    'SELECT fee_basis_points FROM platform_fee_setting WHERE id',
  );
  if (!rows[0]) throw new Error('The platform fee setting is missing');
  return rows[0].fee_basis_points;
}

/** The only place the stored rate is written. */
export async function setFeeBasisPoints(feeBasisPoints: number, adminId: string) {
  const { rows } = await pool.query<{ fee_basis_points: number }>(
    `UPDATE platform_fee_setting
        SET fee_basis_points = $1, updated_at = now(), updated_by = $2
      WHERE id RETURNING fee_basis_points`,
    [feeBasisPoints, adminId],
  );
  if (!rows[0]) throw new Error('The platform fee setting is missing');
  return rows[0].fee_basis_points;
}

/** Service price, platform fee and total at the current rate. */
export async function quote(servicePriceCents: number, db: Db = pool): Promise<Quote> {
  return calculateQuote(servicePriceCents, await getFeeBasisPoints(db));
}

/** Like quote for several prices, reading the rate once so they all use the same one. */
export async function quoteMany(servicePricesCents: number[], db: Db = pool): Promise<Quote[]> {
  const feeBasisPoints = await getFeeBasisPoints(db);
  return servicePricesCents.map((price) => calculateQuote(price, feeBasisPoints));
}
