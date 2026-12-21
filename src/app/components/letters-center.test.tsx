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

describe('Lettres Teradoc — retours à la ligne et position du « A »', () => {
  const contentStream = (pdf: Buffer) => {
    const start = pdf.indexOf(Buffer.from('stream\n', 'latin1'))
    const end = pdf.indexOf(Buffer.from('\nendstream', 'latin1'), start)
    return pdf.subarray(start, end).toString('latin1')
  }
  /** Extrait le texte lisible du flux de contenu (décodage WinAnsi/octal). */
  const streamText = (pdf: Buffer) => {
    const raw = contentStream(pdf)
    const decoded = raw.replace(/\\([0-7]{3})/g, (_, oct) => {
      const code = parseInt(oct, 8)
      const map: Record<number, string> = { 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x80: '€', 0x85: '…' }
      return map[code] ?? String.fromCharCode(code)
    })
    return decoded.replace(/\\([()])/g, '$1')
  }
  const base = {
    templateId: 'internship-application' as const, title: 'Demande de stage', city: 'Ntoum',
    subject: 'Demande de stage', body: 'Madame, Monsieur,\n\nJe vous écris pour un stage.', signatureName: 'NOM PRÉNOM',
  }

  it('conserve une ligne vide saisie dans l’expéditeur (espace vertical dans le PDF)', () => {
    const compact = renderLetterPdf(sanitizeTeradocLetter({ ...base, sender: 'NZIENGUI AKOUMBOU\nGlen Orphée\nEssassa\nn@exemple.com', recipient: 'A\nMonsieur le Directeur' }))
    const spaced = renderLetterPdf(sanitizeTeradocLetter({ ...base, sender: 'NZIENGUI AKOUMBOU\nGlen Orphée\n\nEssassa\n\n\nn@exemple.com', recipient: 'A\nMonsieur le Directeur' }))
    const baselineOf = (pdf: Buffer, text: string) => {
      const match = streamText(pdf).match(new RegExp(`1 0 0 1 [\\d.]+ ([\\d.]+) Tm \\(${text}\\) Tj`))
      return match ? Number(match[1]) : null
    }
    // 3 lignes vides insérées décalent l'email de 3 interlignes (16,1 pt) vers le bas.
    const compactY = baselineOf(compact, 'n@exemple.com')!
    const spacedY = baselineOf(spaced, 'n@exemple.com')!
    expect(compactY - spacedY).toBeCloseTo(3 * 16.1, 0)
    expect(streamText(spaced)).toContain('n@exemple.com')
  })

  it('conserve les lignes vides du destinataire, de l’objet et du corps', () => {
    const letter = sanitizeTeradocLetter({ ...base, sender: 'Nom', recipient: 'A\n\nMonsieur le Directeur', subject: 'Stage\n\nSans préavis', body: 'Madame, Monsieur,\n\n\nJe vous écris pour un stage.' })
    const stream = streamText(renderLetterPdf(letter))
    expect(stream).toContain('Sans préavis')
    expect(stream).toContain('Monsieur le Directeur')
  })

  it('place le premier « A » du destinataire à x = 456,82 pt et les lignes suivantes à x = 327,6 pt comme le modèle', () => {
    const pdf = renderLetterPdf(sanitizeTeradocLetter({ ...base, sender: 'Nom\nAdresse', recipient: 'A\nMonsieur le Directeur générale de la\nSociété que j’aime' }))
    const stream = streamText(pdf)
    expect(stream).toMatch(/1 0 0 1 456\.82 [\d.]+ Tm \(A\) Tj/)
    expect(stream).toContain('(Monsieur le Directeur générale de la) Tj')
    expect(stream).toContain('(Société que j’aime) Tj')
    expect(stream).toMatch(/1 0 0 1 327\.60 [\d.]+ Tm \(Société que j’aime\) Tj/)
  })

  it('n’applique la position spéciale du modèle qu’à la ligne « A » isolée (pas à « Monsieur… »)', () => {
    const pdf = renderLetterPdf(sanitizeTeradocLetter({ ...base, sender: 'Nom', recipient: 'Monsieur le Directeur\nSociété' }))
    const stream = contentStream(pdf)
    expect(stream).not.toMatch(/1 0 0 1 456\.82 [\d.]+ Tm \(Monsieur/)
  })
})
