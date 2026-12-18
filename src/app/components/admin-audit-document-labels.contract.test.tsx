import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const adm = readFileSync(resolve(process.cwd(), 'src/app/adm/page.tsx'), 'utf8')
const infra = readFileSync(resolve(process.cwd(), 'src/modules/administration/server/infrastructure.ts'), 'utf8')
const cancelRoute = readFileSync(resolve(process.cwd(), 'src/app/api/documents/[id]/route.ts'), 'utf8')
const michelleTools = readFileSync(resolve(process.cwd(), 'src/modules/documents/server/michelle-tools.ts'), 'utf8')

describe('Journal d’administration — libellés d’annulation précis', () => {
  it('nomme le type de document annulé (facture, devis, avoir)', () => {
    expect(adm).toContain("=== 'facture' ? 'Facture annulée'")
    expect(adm).toContain("document_kind")
    expect(adm).toContain("'Facture annulée'")
    expect(adm).toContain("'Avoir annulé'")
    expect(adm).not.toContain("'document.cancel': 'Document annulé'")
  })

  it('affiche le numéro du document dans les détails', () => {
    expect(adm).toContain('const documentReference = (event: AuditEvent)')
    expect(adm).toContain('meta.document_number')
    expect(adm).toContain('<b>Document</b>{documentReference(event)}')
  })

  it('enregistre le type et le numéro au moment de l’annulation', () => {
    expect(cancelRoute).toContain('document_type: String(cancelledDocument?.type_document')
    expect(cancelRoute).toContain('document_number: String(cancelledDocument?.numero')
    expect(michelleTools).toContain("action: 'document.cancel'")
    expect(michelleTools).toContain('document_number: String(cancelled?.numero')
  })

  it('complète les événements anciens à partir de la table documents', () => {
    expect(infra).toContain('LEFT JOIN documents d ON l.target_type=\'document\'')
    expect(infra).toContain('if (!meta.document_type && row.document_type) meta.document_type = row.document_type')
  })
})
