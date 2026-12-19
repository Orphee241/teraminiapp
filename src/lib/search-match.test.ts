import { describe, expect, it } from 'vitest'
import { searchMatch } from './search-match'

describe('searchMatch (recherche temps réel)', () => {
  const contacts = [
    { name: 'GONA Orphée', phone: '24107551234' },
    { name: 'ALENE BEKALE', phone: '24106434032' },
  ]

  it('filtre par nom à la frappe, sans validation', () => {
    expect(contacts.filter((contact) => searchMatch('GO', contact.name, contact.phone))).toHaveLength(1)
    expect(contacts.filter((contact) => searchMatch('go', contact.name, contact.phone))[0].name).toBe('GONA Orphée')
  })

  it('filtre par numéro avec espaces ou préfixe', () => {
    expect(contacts.filter((contact) => searchMatch('07 55', contact.name, contact.phone))[0].name).toBe('GONA Orphée')
    expect(contacts.filter((contact) => searchMatch('+241 06 43', contact.name, contact.phone))[0].name).toBe('ALENE BEKALE')
  })

  it('ignore accents et casse', () => {
    expect(searchMatch('orphee', 'GONA Orphée', '24107551234')).toBe(true)
    expect(searchMatch('', 'ALENE', '24106434032')).toBe(true)
    expect(searchMatch('zzz', 'ALENE', '24106434032')).toBe(false)
  })
})
