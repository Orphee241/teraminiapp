import { afterEach, describe, expect, it } from 'vitest'
import { clearTeraDocSession, readTeraDocSession, saveTeraDocSession, teradocSessionKey, TERADOC_SESSION_TTL_MS } from '../../lib/teradoc-session'

const initData = `auth_date=123&user=${encodeURIComponent(JSON.stringify({ id: 246810 }))}&hash=signature-that-must-not-be-stored`

afterEach(() => window.sessionStorage.clear())

describe('TeraDoc session recovery', () => {
  it('partitions session keys by Telegram user without embedding initData', () => {
    const key = teradocSessionKey(initData, 'workspace')
    expect(key).toContain('246810')
    expect(key).not.toContain('signature-that-must-not-be-stored')
    expect(teradocSessionKey(`user=${encodeURIComponent(JSON.stringify({ id: 246811 }))}`, 'workspace')).not.toBe(key)
    expect(teradocSessionKey('untrusted-init-data', 'workspace')).toBeNull()
  })

  it('restores an unexpired owner-scoped value and clears it explicitly', () => {
    expect(saveTeraDocSession(initData, 'workspace', { view: 'documents' }, 10_000)).toBe(true)
    expect(readTeraDocSession(initData, 'workspace', 10_001)).toEqual({ view: 'documents' })
    expect(clearTeraDocSession(initData, 'workspace')).toBe(true)
    expect(readTeraDocSession(initData, 'workspace', 10_002)).toBeNull()
  })

  it('discards expired, malformed, or oversized snapshots', () => {
    expect(saveTeraDocSession(initData, 'workspace', { view: 'catalog' }, 10_000)).toBe(true)
    expect(readTeraDocSession(initData, 'workspace', 10_000 + TERADOC_SESSION_TTL_MS + 1)).toBeNull()
    const key = teradocSessionKey(initData, 'workspace')!
    window.sessionStorage.setItem(key, '{bad-json')
    expect(readTeraDocSession(initData, 'workspace')).toBeNull()
    expect(saveTeraDocSession(initData, 'workspace', { content: 'x'.repeat(200_000) })).toBe(false)
  })
})
