import { describe, expect, it } from 'vitest'
import { buildDocumentPayload } from '../../lib/document-payload'

describe('buildDocumentPayload', () => {
  it('includes all validated line items in the API request', () => {
    const payload = buildDocumentPayload({ document_type: 'devis' }, [
      { designation: 'Installation', quantity: 2, unit_price: 15000 },
      { designation: 'Transport', quantity: 1, unit_price: 5000 },
    ])

    expect(payload).toEqual({
      document_type: 'devis',
      items: [
        { designation: 'Installation', quantity: 2, unit_price: 15000 },
        { designation: 'Transport', quantity: 1, unit_price: 5000 },
      ],
    })
  })

  it('maps an active custom tax total to the Invoice API tax contract', () => {
    const payload = buildDocumentPayload({ document_type: 'devis', tax_enabled: true, tax_rate: 18, vat_applied: true }, [
      { designation: 'Installation', quantity: 1, unit_price: 15000 },
    ])

    expect(payload).toEqual({
      document_type: 'devis',
      tax_enabled: true,
      tax_rate: 18,
      vat_applied: true,
      items: [{ designation: 'Installation', quantity: 1, unit_price: 15000 }],
    })
  })

  it('rejects the obsolete taxes array that the Invoice API does not accept', () => {
    expect(() => buildDocumentPayload({ document_type: 'devis', taxes: [{ name: 'TVA', percentage: 18 }] }, [
      { designation: 'Installation', quantity: 1, unit_price: 15000 },
    ])).toThrow('document_schema_invalid')
  })
})
