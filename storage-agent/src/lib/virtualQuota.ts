export const QUOTA_UNITS = ["B", "KB", "MB", "GB", "TB"] as const
export type QuotaUnit = (typeof QUOTA_UNITS)[number]

export const QUOTA_UNIT_BYTES: Record<QuotaUnit, number> = {
  B: 1,
  KB: 1024,
  MB: 1024 ** 2,
  GB: 1024 ** 3,
  TB: 1024 ** 4,
}

export const OBJECTS_PER_GIB = 2048
const BYTES_PER_SUGGESTED_OBJECT = 512 * 1024

function trimDecimals(value: number, maxDigits: number): string {
  const fixed = value.toFixed(maxDigits)
  return fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed
}

export function formatQuotaBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B"
  const units = ["B", "KB", "MB", "GB", "TB", "PB"]
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  if (index === 0) return `${Math.round(bytes)} B`
  const scaled = bytes / 1024 ** index
  const digits = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2
  return `${trimDecimals(scaled, digits)} ${units[index]}`
}

export function formatObjectCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "0"
  return Math.round(count).toLocaleString("zh-CN")
}

export function suggestQuotaObjects(bytes: number): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0
  return Math.max(1, Math.ceil(bytes / BYTES_PER_SUGGESTED_OBJECT))
}

export function decomposeBytes(
  bytes: number,
  defaultUnit: QuotaUnit = "GB",
): { amount: string; unit: QuotaUnit } {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return { amount: "0", unit: defaultUnit }
  }
  for (const unit of ["TB", "GB", "MB"] as const) {
    const base = QUOTA_UNIT_BYTES[unit]
    if (bytes >= base && bytes % base === 0) {
      return { amount: String(bytes / base), unit }
    }
  }
  if (bytes >= QUOTA_UNIT_BYTES.TB) {
    return { amount: trimDecimals(bytes / QUOTA_UNIT_BYTES.TB, 3), unit: "TB" }
  }
  if (bytes >= QUOTA_UNIT_BYTES.GB) {
    return { amount: trimDecimals(bytes / QUOTA_UNIT_BYTES.GB, 3), unit: "GB" }
  }
  if (bytes >= QUOTA_UNIT_BYTES.MB) {
    return { amount: trimDecimals(bytes / QUOTA_UNIT_BYTES.MB, 3), unit: "MB" }
  }
  if (bytes >= QUOTA_UNIT_BYTES.KB && bytes % QUOTA_UNIT_BYTES.KB === 0) {
    return { amount: String(bytes / QUOTA_UNIT_BYTES.KB), unit: "KB" }
  }
  return { amount: String(Math.round(bytes)), unit: "B" }
}

export function composeBytes(amountText: string, unit: QuotaUnit): number | null {
  const trimmed = amountText.trim()
  if (!trimmed) return null
  const num = Number(trimmed)
  if (!Number.isFinite(num) || num < 0) return null
  const bytes = Math.round(num * QUOTA_UNIT_BYTES[unit])
  if (!Number.isSafeInteger(bytes) || bytes < 0) return null
  return bytes
}

export function parseQuotaObjects(value: string): number | null {
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const num = Number(trimmed)
  if (!Number.isSafeInteger(num) || num < 0) return null
  return num
}

export function quotaPercent(used: number, total: number): number {
  if (!Number.isFinite(used) || !Number.isFinite(total) || used <= 0 || total <= 0) return 0
  const raw = (used / total) * 100
  return Math.min(100, Math.max(raw, 4))
}

export function accountOccupiedObjects(account: {
  occupied_objects?: number
  quota_objects_used: number
  quota_objects_reserved: number
  quota_objects_trashed: number
}): number {
  return account.occupied_objects
    ?? (account.quota_objects_used + account.quota_objects_reserved + account.quota_objects_trashed)
}
