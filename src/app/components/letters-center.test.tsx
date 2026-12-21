import { describe, expect, it } from 'vitest'
import { LETTER_TEMPLATES } from '../../modules/teradoc/letter-templates'
import { sanitizeTeradocLetter, LetterValidationError } from '../../modules/teradoc/letter-schema'
import { renderLetterPdf } from '../../modules/teradoc/server/render-letter'

describe('Lettres Teradoc', () => {
  it('valide une lettre et refuse les données invalides', () => {
    const letter = sanitizeTeradocLetter({ templateId: 'complaint', subject: 'Objet de test', body: 'Madame, Monsieur, je vous écris au sujet de ma facture.', city: 'Libreville' })
    expect(letter.templateId).toBe('complaint')
    expect(letter.title).toBe('Lettre de plainte')
    expect(() => sanitizeTeradocLetter({ templateId: 'inconnu', body: 'x'.repeat(30) })).toThrow(LetterValidationError)
    expect(() => sanitizeTeradocLetter({ templateId: 'motivation', body: 'trop court' })).toThrow(LetterValidationError)
  })

  it('génère un PDF A4 valide pour chaque modèle de lettre', () => {
    for (const template of LETTER_TEMPLATES) {
      const letter = sanitizeTeradocLetter({ templateId: template.id, title: template.name, sender: 'Aline Mba\nLibreville', recipient: 'Direction\nEntreprise', city: 'Libreville', subject: template.subject, body: template.body })
      const pdf = renderLetterPdf(letter)
      expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
      expect(pdf.toString('latin1')).toContain('%%EOF')
      expect(pdf.byteLength).toBeGreaterThan(1200)
    }
  })
})
