import { describe, expect, it } from 'vitest'
import { prepareMichelleDocument } from '../../modules/documents/server/michelle-tools'

describe('Michelle document preparation', () => {
  it('normalizes a valid quote and requires explicit confirmation', () => {
    const result = prepareMichelleDocument({ document_type: 'devis', items: [{ designation: 'Audit', quantity: 1, unit_price: 25000 }], client: { name: 'Client test' } })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.confirmationRequired).toBe(true)
      expect(result.payload.document_type).toBe('devis')
      expect(result.payload.items).toEqual([{ designation: 'Audit', quantity: 1, unit_price: 25000 }])
    }
  })

  it('rejects unknown fields and invalid amounts', () => {
    expect(prepareMichelleDocument({ document_type: 'facture', items: [{ designation: 'X', quantity: 1, unit_price: 0 }], unexpected: true }).ok).toBe(false)
  })
})
