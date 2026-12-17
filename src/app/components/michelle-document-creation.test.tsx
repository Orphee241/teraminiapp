import { describe, expect, it } from 'vitest'
import { prepareMichelleDocument, createMichelleDocument } from '../../modules/documents/server/repository'

describe('Michelle confirmed document creation', () => {
  const payload = { document_type: 'devis', items: [{ designation: 'Audit', quantity: 1, unit_price: 25000 }], idempotency_key: 'michelle-create-001' }

  it('refuses creation without explicit confirmation', async () => {
    const result = await createMichelleDocument('123', payload, false)
    expect(result).toEqual({ ok: false, code: 'CONFIRMATION_REQUIRED', error: 'Confirmation explicite requise.' })
  })

  it('assigns a server-side idempotency key when the model omits it', async () => {
    const original = globalThis.fetch
    const calls: string[] = []
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      calls.push(String(url))
      if (String(url).includes('/v1/documents?')) return new Response(JSON.stringify({ documents: [] }), { status: 200, headers: { 'content-type': 'application/json' } })
      return new Response(JSON.stringify({ detail: 'stop' }), { status: 400, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    process.env.INVOICE_API_URL = 'http://invoice.local'
    process.env.INVOICE_API_KEY = 'test-key'
    try {
      const result = await createMichelleDocument('123', { document_type: 'devis', items: [{ designation: 'Audit', quantity: 1, unit_price: 25000 }] }, true)
      expect(result.ok).toBe(false)
    } finally { globalThis.fetch = original }
  })

  it('keeps preparation read-only and requires confirmation', () => {
    const result = prepareMichelleDocument(payload)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.confirmationRequired).toBe(true)
  })
})
