import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { LETTER_OFFICIAL_MODEL, LETTER_TEMPLATES } from '../modules/teradoc/letter-templates'
import { sanitizeTeradocLetter } from '../modules/teradoc/letter-schema'
import { renderLetterPdf } from '../modules/teradoc/server/render-letter'

const reference = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'docs/reference/teradoc-lettre-modele-officiel.json'), 'utf8')) as Record<string, string>

const rowsOf = (letter: unknown) => {
  const pdf = renderLetterPdf(sanitizeTeradocLetter(letter))
  const start = pdf.indexOf(Buffer.from('stream\n'))
  const end = pdf.indexOf(Buffer.from('\nendstream'), start)
  const stream = pdf.subarray(start, end).toString('latin1').replace(/\\([0-7]{3})/g, (_, oct: string) => String.fromCharCode(parseInt(oct, 8)))
  return Array.from(stream.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm \(((?:[^()\\]|\\.)*)\) Tj/g))
    .map(match => ({ x: Number(match[1]), y: Number(match[2]), text: match[3].replace(/\\([()])/g, '$1') }))
}

describe('Modèle officiel de lettre Teradoc', () => {
  it('la référence officielle est enregistrée (payload + PDF validé)', () => {
    expect(fs.existsSync(path.join(process.cwd(), 'docs/reference/teradoc-lettre-modele-officiel.json'))).toBe(true)
    expect(fs.existsSync(path.join(process.cwd(), 'docs/reference/teradoc-lettre-modele-officiel.pdf'))).toBe(true)
    expect(reference.templateId).toBe('job-application')
    expect(reference.placeDate).toBe('le 22/12/2026')
    expect(LETTER_OFFICIAL_MODEL.reference).toBe('docs/reference/teradoc-lettre-modele-officiel.json')
  })

  it('le rendu de la référence contient l’architecture officielle (expéditeur, date, A aligné, objet, paragraphes en retrait, signature)', () => {
    const rows = rowsOf(reference)
    const sender = rows.find(row => row.text.includes('NZIENGUI AKOUMBOU'))
    const placeDate = rows.find(row => row.text === 'le 22/12/2026')
    const a = rows.find(row => row.text === 'A')
    const subject = rows.find(row => row.text.startsWith('Objet :'))
    const signature = rows.find(row => row.text.trim() === 'Glen Orphée NZIENGUI AKOUMBOU')
    expect(sender?.x).toBe(70.8)
    expect(placeDate).toBeDefined()
    expect(placeDate!.y).toBe(sender!.y)
    expect(a?.x).toBe(placeDate!.x)
    expect(subject?.x).toBe(70.8)
    expect(signature?.x).toBeGreaterThan(300)
    // Premier paragraphe : « Monsieur, » commence par le retrait officiel (6 espaces), comme le modèle.
    const firstParagraph = rows.find(row => row.text.trim() === 'Monsieur,')
    expect(firstParagraph).toBeDefined()
    expect(firstParagraph!.text.startsWith('      ')).toBe(true)
  })

  it.each(LETTER_TEMPLATES.map(template => template.name))('chaque modèle (%s) suit la même architecture', () => {
    for (const template of LETTER_TEMPLATES) {
      // Le corps commence par un paragraphe en retrait, comme le modèle officiel.
      expect(template.body.startsWith('      ')).toBe(true)
      expect(template.body.split('\n').filter(Boolean).every(line => line.startsWith('      ') || !line.match(/^(Madame|Monsieur)/))).toBe(true)
      const rows = rowsOf({
        templateId: template.id, title: template.name, sender: 'Nom Prénom\nAdresse\nTéléphone\nemail@exemple.com',
        recipient: 'A Monsieur le Directeur Général\nFonction Publique', city: 'Ntoum', placeDate: 'le 22/12/2026',
        subject: template.subject, body: template.body, signatureName: 'Prénom Nom',
      })
      const sender = rows.find(row => row.text.includes('Nom Prénom'))
      const placeDate = rows.find(row => row.text === 'le 22/12/2026')
      const a = rows.find(row => row.text === 'A')
      const firstParagraph = rows.find(row => row.text.trim().startsWith('Madame, Monsieur') || row.text.trim() === 'Monsieur,')
      expect(sender?.x).toBe(70.8)
      expect(placeDate!.y).toBe(sender!.y)
      expect(a?.x).toBe(placeDate!.x)
      expect(firstParagraph!.text.startsWith('      ')).toBe(true)
      expect(rows.find(row => row.text.startsWith('Objet :'))?.x).toBe(70.8)
    }
  })
})
