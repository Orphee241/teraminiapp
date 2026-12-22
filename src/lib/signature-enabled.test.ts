import { describe, expect, it } from 'vitest'
import { sanitizeTeradocLetter } from '../modules/teradoc/letter-schema'
import { renderLetterPdf } from '../modules/teradoc/server/render-letter'
import { findLetterTemplate } from '../modules/teradoc/letter-templates'

describe('Signature manuscrite désactivée', () => {
  it('aucun tracé de signature dans le PDF même si la lettre en contient une enregistrée', () => {
    const t = findLetterTemplate('motivation')!
    const signature = { aspect: 3, strokes: [[{ x: 0.1, y: 0.8 }, { x: 0.3, y: 0.2 }, { x: 0.6, y: 0.7 }, { x: 0.9, y: 0.3 }]] }
    const letter = sanitizeTeradocLetter({ templateId: t.id, title: t.name, sender: t.sender, recipient: t.recipient, city: '', placeDate: t.placeDate, subject: t.subject, body: t.body, signatureName: t.signatureName, signature })
    const stream = renderLetterPdf(letter).toString('latin1')
    expect(stream).not.toContain('1.5 w 1 J 1 j')
    expect(stream).not.toContain(' re W n')
    // Le nom de signature reste imprimé.
    expect(stream).toContain('Jean Luc DIPANDA')
  })
})
