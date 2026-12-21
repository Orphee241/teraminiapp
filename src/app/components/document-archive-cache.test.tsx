import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { archiveScope, archiveKey, getArchive, setArchive, updateArchive, invalidateArchive } from './document-archive-cache'

describe('Cache mémoire de l’archive Devis / Factures / Avoirs', () => {
  it('isole le cache par utilisateur Telegram et par type de document', () => {
    const init = new URLSearchParams({ user: JSON.stringify({ id: 77 }) }).toString()
    expect(archiveScope(init)).toBe('tg:77')
    expect(archiveScope('')).toBe('anon')
    expect(archiveKey('tg:77', 'devis', ' Mba ')).toBe('tg:77:devis:mba')
  })

  it('affiche la liste depuis le cache, par onglet, sans la relire du serveur', () => {
    setArchive('tg:99', 'devis', '', [{ id: 1, numero: 'D-1' }])
    setArchive('tg:99', 'facture', '', [{ id: 2, numero: 'F-2' }])
    expect(getArchive('tg:99', 'devis', '')?.documents).toEqual([{ id: 1, numero: 'D-1' }])
    expect(getArchive('tg:99', 'facture', '')?.documents).toEqual([{ id: 2, numero: 'F-2' }])
    expect(getArchive('tg:99', 'avoir', '')).toBeNull()
    expect(getArchive('tg:99', 'devis', '')).toMatchObject({ fresh: true })
  })

  it('met à jour une liste en cache (optimiste) puis l’invalide', () => {
    setArchive('tg:99', 'devis', '', [{ id: 1 }, { id: 2 }])
    updateArchive('tg:99', 'devis', '', (current) => (current as { id: number }[]).filter((d) => d.id !== 1))
    expect(getArchive('tg:99', 'devis', '')?.documents).toEqual([{ id: 2 }])
    invalidateArchive('tg:99', 'devis')
    expect(getArchive('tg:99', 'devis', '')).toBeNull()
  })

  it('le centre facture utilise le cache module (conservé entre les onglets) et ne le vide plus en changeant d’onglet', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/app/components/InvoiceCenter.tsx'), 'utf8')
    expect(source).toContain('getArchive(scope, nextKind, normalizedSearch)')
    expect(source).toContain('setArchive(scope, nextKind, normalizedSearch, nextDocuments)')
    expect(source).toContain('invalidateArchive(scope')
    // Plus de cache local limité au ref (perdu au démontage).
    expect(source).not.toContain('archiveCache.current')
    // La bascule devis <-> facture <-> avoirs ne vide plus le cache.
    const switchFn = source.slice(source.indexOf('const changeArchiveKind'), source.indexOf('const title = ('))
    expect(switchFn).not.toContain('invalidateArchive')
    expect(switchFn).not.toContain('clear()')
  })
})
