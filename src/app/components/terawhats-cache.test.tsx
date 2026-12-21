import { describe, expect, it, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  cacheScope,
  getCachedConversations, setCachedConversations, updateCachedConversations,
  getCachedThread, setCachedThread, updateCachedThread, invalidateThread,
  getMiscCache, setMiscCache,
} from './terawhats-cache'

describe('Cache Terawhats (onglets WhatsApp / Telegram)', () => {
  beforeEach(() => {
    setCachedConversations('tg:1', 'whatsapp', [])
    setCachedConversations('tg:1', 'telegram', [])
  })

  it('isole le cache par utilisateur Telegram', () => {
    const init = new URLSearchParams({ user: JSON.stringify({ id: 4242 }) }).toString()
    expect(cacheScope(init)).toBe('tg:4242')
    expect(cacheScope('')).toBe('anon')
  })

  it('garde les conversations de chaque canal séparément (bascule sans recharger)', () => {
    setCachedConversations('tg:1', 'whatsapp', [{ remote_jid: '2410@s.whatsapp.net' }])
    setCachedConversations('tg:1', 'telegram', [{ remote_jid: '-100123' }])
    expect(getCachedConversations<{ remote_jid: string }>('tg:1', 'whatsapp')?.[0].remote_jid).toBe('2410@s.whatsapp.net')
    expect(getCachedConversations<{ remote_jid: string }>('tg:1', 'telegram')?.[0].remote_jid).toBe('-100123')
  })

  it('met à jour les conversations de façon optimiste (non-lus)', () => {
    setCachedConversations('tg:1', 'whatsapp', [{ remote_jid: 'a', unread: 3 }])
    updateCachedConversations<{ remote_jid: string; unread: number }>('tg:1', 'whatsapp', (current) => current.map((c) => ({ ...c, unread: 0 })))
    expect(getCachedConversations<{ unread: number }>('tg:1', 'whatsapp')?.[0].unread).toBe(0)
  })

  it('garde le fil de messages par conversation et l’invalide à la demande', () => {
    setCachedThread('tg:1', 'whatsapp', 'a', [{ id: 'm1' }])
    expect(getCachedThread<{ id: string }>('tg:1', 'whatsapp', 'a')?.[0].id).toBe('m1')
    updateCachedThread<{ id: string }>('tg:1', 'whatsapp', 'a', (current) => current.filter((m) => m.id !== 'm1'))
    expect(getCachedThread<{ id: string }>('tg:1', 'whatsapp', 'a')).toEqual([])
    invalidateThread('tg:1', 'whatsapp', 'a')
    expect(getCachedThread('tg:1', 'whatsapp', 'a')).toBeNull()
  })

  it('met en cache les autres données (aperçu, contacts)', () => {
    setMiscCache('tg:1', 'overview', { sessions: 1 })
    expect(getMiscCache<{ sessions: number }>('tg:1', 'overview')?.sessions).toBe(1)
  })

  it('l’espace Terawhats lit et écrit le cache pour conversations, fils, aperçu, contacts', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/app/components/TerawhatsWorkspace.tsx'), 'utf8')
    expect(source).toContain('getCachedConversations')
    expect(source).toContain('setCachedConversations')
    expect(source).toContain('getCachedThread')
    expect(source).toContain('setCachedThread')
    expect(source).toContain("getMiscCache<Contact[]>(scope, `contacts:${sessionId}`")
    expect(source).toContain("getMiscCache<{ sessions: Session[]; bots: Bot[] }>(scope, 'overview'")
    // La bascule d'onglet ne doit plus vider la conversation ni forcer un rechargement.
    const switchEffect = source.slice(source.indexOf('// Bascule d\'onglet'), source.indexOf('const targetOf'))
    expect(switchEffect).toContain('getCachedConversations<Conversation>(scope, channel)')
    expect(switchEffect).not.toContain('setActive(null)')
  })
})
