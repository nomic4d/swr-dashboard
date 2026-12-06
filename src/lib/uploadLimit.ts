export const USER_QUOTA_BYTES = 5 * 1024 * 1024;
export const ASIF_QUOTA_BYTES = Number.POSITIVE_INFINITY;
export const QUOTA_MESSAGE = "Contact system admin to upgrade your space.";

const QUOTA_BY_EMAIL: Record<string, number> = {
  "asif@adb.org": ASIF_QUOTA_BYTES,
};

export function quotaForEmail(email?: string | null, role?: string | null) {
  const normalized = email?.toLowerCase() || "";
  const normalizedRole = role?.toLowerCase() || "";
  if (normalizedRole === "manager" || normalizedRole === "admin") return ASIF_QUOTA_BYTES;
  if (normalized.includes("asif")) return ASIF_QUOTA_BYTES;
  if (!normalized) return USER_QUOTA_BYTES;
  return QUOTA_BY_EMAIL[normalized] ?? USER_QUOTA_BYTES;
}

export function exceedsQuota(usedBytes: number, incomingBytes: number, replaceBytes = 0, quota = USER_QUOTA_BYTES) {
  return usedBytes - replaceBytes + incomingBytes > quota;
}
