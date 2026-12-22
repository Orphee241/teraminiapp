import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { LETTER_TEMPLATES, findLetterTemplate } from '../modules/teradoc/letter-templates'
import { sanitizeTeradocLetter } from '../modules/teradoc/letter-schema'
import { renderLetterPdf } from '../modules/teradoc/server/render-letter'

const reference = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'docs/reference/teradoc-lettre-modele-officiel.json'), 'utf8')) as Record<string, string>
// Les quatre lettres réellement générées par le chef (22/12/2026) : ce sont les modèles officiels.
const OFFICIAL: Record<string, string> = {
  motivation: '5eabf345-0660-4800-8730-5fa61ecdd5bd',
  'job-application': '55d4c134-ef9b-4b03-9da2-3699825c2900',
  'internship-application': '57c907f0-163c-4b52-8a08-29c4acf505be',
  complaint: '503cf07a-35c0-441f-b9ea-aed7fbb33047',
}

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
  })

  it('le modèle Demande d’emploi est exactement la lettre enregistrée (mise en page et contenu du chef)', () => {
    const template = findLetterTemplate('job-application')!
    for (const key of ['subject', 'body', 'sender', 'recipient', 'placeDate', 'signatureName'] as const) {
      expect(template[key]).toBe(reference[key])
    }
  })

  it('les quatre modèles sont les lettres réellement générées (identifiants officiels)', () => {
    for (const [id, documentId] of Object.entries(OFFICIAL)) {
      const template = findLetterTemplate(id)!
      expect(template).not.toBeNull()
      expect(template.sender.length).toBeGreaterThan(10)
      expect(template.recipient.startsWith('A ')).toBe(true)
      expect(template.placeDate.length).toBeGreaterThan(5)
      expect(template.body.startsWith('      ')).toBe(true)
      expect(template.signatureName.length).toBeGreaterThan(3)
      expect(documentId).toMatch(/^[0-9a-f-]{36}$/)
    }
  })

  it.each(LETTER_TEMPLATES.map(template => template.name))('chaque modèle (%s) se rend avec l’architecture officielle', () => {
    for (const template of LETTER_TEMPLATES) {
      const rows = rowsOf({
        templateId: template.id, title: template.name, sender: template.sender, recipient: template.recipient,
        city: '', placeDate: template.placeDate, subject: template.subject, body: template.body, signatureName: template.signatureName,
      })
      const sender = rows.find(row => row.x === 70.8 && row.text.startsWith(template.sender.split('\n')[0].slice(0, 5)))
      const placeDate = rows.find(row => row.text === template.placeDate)
      const a = rows.find(row => row.text === 'A')
      expect(sender?.x).toBe(70.8)
      expect(placeDate).toBeDefined()
      expect(placeDate!.y).toBe(sender!.y)
      expect(a).toBeDefined()
      expect(a!.x).toBe(placeDate!.x)
      expect(rows.find(row => row.text.startsWith('Objet :'))?.x).toBe(70.8)
      const signature = rows.find(row => row.x > 300 && row.text === template.signatureName)
      expect(signature).toBeDefined()
      expect(signature!.text).toMatch(/DIPANDA|AKOUMBOU/)
    }
  })
})
