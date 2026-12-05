import { describe, expect, it } from 'vitest'
import { prepareMichelleDocument, createMichelleDocument } from '../../modules/documents/server/repository'

describe('Michelle confirmed document creation', () => {
  const payload = { document_type: 'devis', items: [{ designation: 'Audit', quantity: 1, unit_price: 25000 }], idempotency_key: 'michelle-create-001' }

  it('refuses creation without explicit confirmation', async () => {
    const result = await createMichelleDocument('123', payload, false)
    expect(result).toEqual({ ok: false, code: 'CONFIRMATION_REQUIRED', error: 'Confirmation explicite requise.' })
  })

  it('refuses creation without an idempotency key', async () => {
    const result = await createMichelleDocument('123', { document_type: 'devis', items: [{ designation: 'Audit', quantity: 1, unit_price: 25000 }] }, true)
    expect(result).toEqual({ ok: false, code: 'IDEMPOTENCY_REQUIRED', error: 'Clé d’idempotence requise.' })
  })

  it('keeps preparation read-only and requires confirmation', () => {
    const result = prepareMichelleDocument(payload)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.confirmationRequired).toBe(true)
  })
})
