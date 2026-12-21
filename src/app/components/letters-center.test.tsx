import { describe, expect, it } from 'vitest'
import { LETTER_TEMPLATES } from '../../modules/teradoc/letter-templates'
import { sanitizeTeradocLetter, LetterValidationError } from '../../modules/teradoc/letter-schema'
import { parseRuns, renderLetterPdf } from '../../modules/teradoc/server/render-letter'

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
      expect(pdf.byteLength).toBeGreaterThan(50_000)
      expect(pdf.toString('latin1')).toContain('/BaseFont /Tinos-regular')
    }
  })

  it('interprète la mise en forme du modèle (**gras**, *italique*) et pose le texte hors balises', () => {
    const runs = parseRuns('Une *demande* et du **gras** et ***les deux***.')
    expect(runs).toEqual([
      { text: 'Une ', bold: false, italic: false },
      { text: 'demande', bold: false, italic: true },
      { text: ' et du ', bold: false, italic: false },
      { text: 'gras', bold: true, italic: false },
      { text: ' et ', bold: false, italic: false },
      { text: 'les deux', bold: true, italic: true },
      { text: '.', bold: false, italic: false },
    ])
    const letter = sanitizeTeradocLetter({ templateId: 'motivation', subject: 'Candidature', body: '*Bonjour*, ceci est une **lettre** de test suffisamment longue.', city: 'Libreville', sender: 'Aline Mba\naline@exemple.com', signatureName: 'ALINE MBA' })
    const pdf = renderLetterPdf(letter)
    // Le flux de contenu (non compressé) ne doit contenir aucune balise de mise en forme.
    const contentStart = pdf.indexOf(Buffer.from('stream\n', 'latin1'))
    const contentEnd = pdf.indexOf(Buffer.from('\nendstream', 'latin1'), contentStart)
    const streamText = pdf.subarray(contentStart, contentEnd).toString('latin1')
    expect(streamText).not.toContain('*')
    expect(streamText).toContain('Objet : Candidature')
    expect(streamText).toContain('ALINE MBA')
  })
})
