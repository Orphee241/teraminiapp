export const TERADOC_SESSION_TTL_MS = 4 * 60 * 60 * 1000
const MAX_SNAPSHOT_CHARS = 120_000
const VERSION = 1

type TeraDocSessionEnvelope = { version: number; savedAt: number; value: unknown }

export function telegramOwnerId(initData: string): string | null {
  try {
    const rawUser = new URLSearchParams(initData).get('user')
    if (!rawUser) return null
    const user = JSON.parse(rawUser) as { id?: unknown }
    const id = String(user.id ?? '')
    return /^\d{1,20}$/.test(id) ? id : null
  } catch {
    return null
  }
}

export function teradocSessionKey(initData: string, scope: string): string | null {
  const ownerId = telegramOwnerId(initData)
  const safeScope = String(scope || '').trim()
  if (!ownerId || !/^[a-z0-9:-]{1,80}$/i.test(safeScope)) return null
  return `teradoc:v${VERSION}:${ownerId}:${safeScope}`
}

export function readTeraDocSession<T>(initData: string, scope: string, now = Date.now()): T | null {
  if (typeof window === 'undefined') return null
  const key = teradocSessionKey(initData, scope)
  if (!key) return null
  try {
    const raw = window.sessionStorage.getItem(key)
    if (!raw || raw.length > MAX_SNAPSHOT_CHARS) {
      if (raw) window.sessionStorage.removeItem(key)
      return null
    }
    const entry = JSON.parse(raw) as TeraDocSessionEnvelope
    if (entry.version !== VERSION || !Number.isFinite(entry.savedAt) || entry.savedAt > now + 60_000 || now - entry.savedAt > TERADOC_SESSION_TTL_MS) {
      window.sessionStorage.removeItem(key)
      return null
    }
    return entry.value as T
  } catch {
    try { window.sessionStorage.removeItem(key) } catch { /* Storage may be disabled. */ }
    return null
  }
}

export function saveTeraDocSession(initData: string, scope: string, value: unknown, now = Date.now()): boolean {
  if (typeof window === 'undefined') return false
  const key = teradocSessionKey(initData, scope)
  if (!key) return false
  try {
    const serialized = JSON.stringify({ version: VERSION, savedAt: now, value })
    if (serialized.length > MAX_SNAPSHOT_CHARS) return false
    window.sessionStorage.setItem(key, serialized)
    return true
  } catch {
    return false
  }
}

export function clearTeraDocSession(initData: string, scope: string): boolean {
  if (typeof window === 'undefined') return false
  const key = teradocSessionKey(initData, scope)
  if (!key) return false
  try { window.sessionStorage.removeItem(key); return true } catch { return false }
}
