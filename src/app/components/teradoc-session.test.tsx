import { afterEach, describe, expect, it } from 'vitest'
import { clearTeradocSession, readNavigationSession, readTeradocSession, saveNavigationSession, saveTeradocSession, teradocSessionKey, TERADOC_SESSION_TTL_MS } from '../../lib/teradoc-session'

const initData = `auth_date=123&user=${encodeURIComponent(JSON.stringify({ id: 246810 }))}&hash=signature-that-must-not-be-stored`

afterEach(() => window.sessionStorage.clear())

describe('Teradoc session recovery', () => {
  it('partitions session keys by Telegram user without embedding initData', () => {
    const key = teradocSessionKey(initData, 'workspace')
    expect(key).toContain('246810')
    expect(key).not.toContain('signature-that-must-not-be-stored')
    expect(teradocSessionKey(`user=${encodeURIComponent(JSON.stringify({ id: 246811 }))}`, 'workspace')).not.toBe(key)
    expect(teradocSessionKey('untrusted-init-data', 'workspace')).toBeNull()
  })

  it('restores an unexpired owner-scoped value and clears it explicitly', () => {
    expect(saveTeradocSession(initData, 'workspace', { view: 'documents' }, 10_000)).toBe(true)
    expect(readTeradocSession(initData, 'workspace', 10_001)).toEqual({ view: 'documents' })
    expect(clearTeradocSession(initData, 'workspace')).toBe(true)
    expect(readTeradocSession(initData, 'workspace', 10_002)).toBeNull()
  })

  it('discards expired, malformed, or oversized snapshots', () => {
    expect(saveTeradocSession(initData, 'workspace', { view: 'catalog' }, 10_000)).toBe(true)
    expect(readTeradocSession(initData, 'workspace', 10_000 + TERADOC_SESSION_TTL_MS + 1)).toBeNull()
    const key = teradocSessionKey(initData, 'workspace')!
    window.sessionStorage.setItem(key, '{bad-json')
    expect(readTeradocSession(initData, 'workspace')).toBeNull()
    expect(saveTeradocSession(initData, 'workspace', { content: 'x'.repeat(200_000) })).toBe(false)
  })
})

describe('Navigation persistante au rechargement Telegram', () => {
  it('restaure le service ouvert et le formulaire en cours', () => {
    expect(saveNavigationSession(initData, { tab: 'services', terawhatsOpen: true, accountPage: 'menu', formOpen: false }, 10_000)).toBe(true)
    expect(readNavigationSession(initData, 10_001)).toMatchObject({ tab: 'services', terawhatsOpen: true })
  })
})
