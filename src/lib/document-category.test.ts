import { describe, expect, it } from 'vitest'
import { categoryFromDocument } from './document-category'

describe('categoryFromDocument', () => {
  it('preserves prestation_vente from the archived quote record', () => {
    expect(categoryFromDocument({ service_type: 'prestation_vente' })).toBe('prestation_vente')
  })

  it('normalizes the displayed prestation and sale label from API', () => {
    expect(categoryFromDocument({ service_type: 'Prestation + vente' })).toBe('prestation_vente')
  })

  it('falls back to the legacy notes value when the record has no service type', () => {
    expect(categoryFromDocument({ notes: JSON.stringify({ service_type: 'vente' }) })).toBe('vente')
  })

  it('uses prestation when no valid archived category exists', () => {
    expect(categoryFromDocument({ service_type: 'unknown' })).toBe('prestation')
  })
})
