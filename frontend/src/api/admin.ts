import { apiDelete, apiGet, apiPost, apiPut } from './client';

/** One row of the admin Students tab. `alsoMentor` is true when the account is a mentor too. */
export interface AdminStudent {
  id: string;
  username: string;
  email: string;
  isBanned: boolean;
  /** Reason of the active ban, or null when the account is not banned. */
  banReason: string | null;
  createdAt: string;
  alsoMentor: boolean;
}

/** One row of the admin Mentors tab. `alsoStudent` is true when the account is a student too. */
export interface AdminMentor {
  id: string;
  username: string;
  email: string;
  isBanned: boolean;
  /** Reason of the active ban, or null when the account is not banned. */
  banReason: string | null;
  createdAt: string;
  alsoStudent: boolean;
}

/** One page of a list. `total` counts every row, not just this page. */
export interface AdminUserPage<T> {
  users: T[];
  page: number;
  pageSize: number;
  total: number;
}

function pageQuery(page: number, pageSize: number) {
  return `?page=${page}&pageSize=${pageSize}`;
}

/** Rejects with a 401 or 403 `ApiError` when the caller is not a signed-in admin. */
export function getAdminStudents(page: number, pageSize: number) {
  return apiGet<AdminUserPage<AdminStudent>>(`/api/admin/students${pageQuery(page, pageSize)}`);
}

/** Rejects with a 401 or 403 `ApiError` when the caller is not a signed-in admin. */
export function getAdminMentors(page: number, pageSize: number) {
  return apiGet<AdminUserPage<AdminMentor>>(`/api/admin/mentors${pageQuery(page, pageSize)}`);
}

/** Longest ban reason the API accepts (after trimming). */
export const MAX_BAN_REASON_LENGTH = 500;

export interface Ban {
  userId: string;
  reason: string;
  bannedAt: string;
}

/**
 * Bans a student or mentor. Rejects with an `ApiError`: 400 (`fields.reason`, or
 * `cannot_ban_admin`), 404 `user_not_found`, 409 `already_banned`, 401/403 for non-admins.
 */
export function banUser(userId: string, reason: string) {
  return apiPost<{ ban: Ban }>(`/api/admin/users/${encodeURIComponent(userId)}/ban`, { reason });
}

/** Lifts the active ban. Rejects with an `ApiError`: 404 `user_not_found`, 409 `not_banned`. */
export function unbanUser(userId: string) {
  return apiDelete<void>(`/api/admin/users/${encodeURIComponent(userId)}/ban`);
}

/** The platform fee as a percentage of the session price, for example 12.5. */
export interface PlatformFee {
  feePercent: number;
}

/** Rejects with a 401 or 403 `ApiError` when the caller is not a signed-in admin. */
export function getPlatformFee() {
  return apiGet<PlatformFee>('/api/admin/settings/platform-fee');
}

/**
 * Rejects with a 400 `ApiError` (`fields.feePercent` says why) when the value is not a number
 * from 0 to 100, and the stored fee stays the same.
 */
export function updatePlatformFee(feePercent: number) {
  return apiPut<PlatformFee>('/api/admin/settings/platform-fee', { feePercent });
}
