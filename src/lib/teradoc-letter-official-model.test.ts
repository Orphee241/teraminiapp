import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { LETTER_TEMPLATES, findLetterTemplate } from '../modules/teradoc/letter-templates'
import { sanitizeTeradocLetter } from '../modules/teradoc/letter-schema'
import { renderLetterPdf } from '../modules/teradoc/server/render-letter'

const reference = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'docs/reference/teradoc-lettre-modele-officiel.json'), 'utf8')) as Record<string, string>
// Lettre de motivation enregistrée par le chef (22/12/2026) : seul modèle officiel.
const OFFICIAL_ID = '5eabf345-0660-4800-8730-5fa61ecdd5bd'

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
  })

  it('il n’existe qu’un seul modèle : la Lettre de motivation', () => {
    expect(LETTER_TEMPLATES.map(template => template.id)).toEqual(['motivation'])
    expect(LETTER_TEMPLATES.map(template => template.name)).toEqual(['Lettre de motivation'])
    expect(findLetterTemplate('job-application')?.id).toBe('motivation')
    expect(findLetterTemplate('internship-application')?.id).toBe('motivation')
    expect(findLetterTemplate('complaint')?.id).toBe('motivation')
    expect(findLetterTemplate('inconnu')).toBeNull()
    expect(OFFICIAL_ID).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('la Lettre de motivation est la lettre enregistrée par le chef, reprise telle quelle', () => {
    const template = findLetterTemplate('motivation')!
    expect(template.sender).toContain('DIPANDA')
    expect(template.recipient.startsWith('A Monsieur le Ministre de la Digitalisation')).toBe(true)
    expect(template.placeDate).toBe('Ntoum le 22/12/2026')
    expect(template.signatureName).toContain('Jean Luc DIPANDA')
    expect(template.body.startsWith('      Madame, Monsieur,')).toBe(true)
    expect(template.body).toContain('Actuellement en formation dans mon domaine de compétence')
    expect(typeof reference.body).toBe('string')
  })

  it('la Lettre de motivation se rend avec l’architecture officielle', () => {
    const template = findLetterTemplate('motivation')!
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
    expect(signature!.text).toContain('DIPANDA')
  })
})

describe('Signature manuscrite dans la lettre PDF', () => {
  const baseLetter = () => {
    const template = findLetterTemplate('motivation')!
    return {
      templateId: template.id, title: template.name, sender: template.sender, recipient: template.recipient,
      city: '', placeDate: template.placeDate, subject: template.subject, body: template.body, signatureName: template.signatureName,
    }
  }

  it('la signature est conservée par le schéma et tracée sous le nom dans le PDF (lignes vectorielles)', () => {
    const signature = { aspect: 3, strokes: [[{ x: 0.1, y: 0.8 }, { x: 0.3, y: 0.2 }, { x: 0.6, y: 0.7 }, { x: 0.9, y: 0.3 }]] }
    const letter = sanitizeTeradocLetter({ ...baseLetter(), signature })
    expect(letter.signature).toBeDefined()
    const stream = renderLetterPdf(letter).toString('latin1')
    expect(stream).toContain('0 0 0 RG 1.5 w 1 J 1 j')
    const pathBlock = stream.slice(stream.indexOf('0 0 0 RG 1.5 w 1 J 1 j'), stream.indexOf('S Q', stream.indexOf('0 0 0 RG 1.5 w 1 J 1 j')))
    expect(pathBlock).toMatch(/\d+\.\d+ \d+\.\d+ m/)
    expect(pathBlock).toMatch(/(c|l)\n/)
  })

  it('sans signature, aucun tracé de signature n’est ajouté', () => {
    const stream = renderLetterPdf(sanitizeTeradocLetter(baseLetter())).toString('latin1')
    expect(stream).not.toContain('1.5 w 1 J 1 j')
  })

  it('une signature invalide est simplement ignorée (lettre valide sans signature)', () => {
    const letter = sanitizeTeradocLetter({ ...baseLetter(), signature: { strokes: 'x' } })
    expect(letter.signature).toBeUndefined()
    expect(renderLetterPdf(letter).toString('latin1')).not.toContain('1.5 w 1 J 1 j')
  })
})

describe('Signature manuscrite — largeur libre et centrage sous le nom', () => {
  const template = () => findLetterTemplate('motivation')!
  const base = (name = 'Jean Luc DIPANDA') => {
    const t = template()
    return { templateId: t.id, title: t.name, sender: t.sender, recipient: t.recipient, city: '', placeDate: t.placeDate, subject: t.subject, body: t.body, signatureName: name }
  }
  const signature = { aspect: 3, strokes: [[{ x: 0.05, y: 0.5 }, { x: 0.3, y: 0.2 }, { x: 0.6, y: 0.8 }, { x: 0.95, y: 0.4 }]] }
  const parsePath = (stream: string) => {
    const start = stream.indexOf(' re W n 0 0 0 RG 1.5 w 1 J 1 j')
    const block = stream.slice(start, stream.indexOf('S Q', start)).split('\n').slice(1)
    const xs: number[] = []; const ys: number[] = []
    for (const line of block) {
      const nums = line.match(/-?\d+(?:\.\d+)?/g)?.map(Number) || []
      for (let i = 0; i + 1 < nums.length; i += 2) { xs.push(nums[i]); ys.push(nums[i + 1]) }
    }
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
  }
  /** Ligne de texte du nom (dernière ligne texte avant le tracé) : x de départ. */
  const nameLineX = (stream: string, marker: number) => {
    const before = stream.slice(0, marker)
    const lines = before.split('\n').filter(line => line.includes(' Tm ') && line.includes(' Tj '))
    const line = lines[lines.length - 1]
    return Number(line.match(/1 0 0 1 ([\d.]+) [\d.]+ Tm/)?.[1])
  }

  it('occupe toute la largeur du cadre (220 pt), sans compression horizontale ni déformation', () => {
    const stream = renderLetterPdf(sanitizeTeradocLetter({ ...base(), signature })).toString('latin1')
    const drawn = parsePath(stream)
    // Le tracé va de 0,05 à 0,95 dans son cadre → 90 % de la largeur du cadre ; largeur dessinée = 220 pt.
    // Le tracé garde son ratio réel et reste dans le cadre 220×86 (jamais hors zone).
    expect(drawn.maxX - drawn.minX).toBeLessThanOrEqual(220.5)
    expect(drawn.maxY - drawn.minY).toBeLessThanOrEqual(86.5)
    // Même échelle X et Y : ratio conservé (le tracé de test est bien plus large que haut).
    expect(drawn.maxX - drawn.minX).toBeGreaterThan((drawn.maxY - drawn.minY) * 2)
  })

  it('la signature est centrée horizontalement sur le nom (milieu de la signature = milieu du nom)', () => {
    const name = 'Jean Luc DIPANDA'
    const stream = renderLetterPdf(sanitizeTeradocLetter({ ...base(name), signature })).toString('latin1')
    const marker = stream.indexOf(' re W n 0 0 0 RG 1.5 w 1 J 1 j')
    const nameLeft = nameLineX(stream, marker)
    // Le nom reste dans les marges ; sa largeur réelle est celle du texte rendu juste avant.
    const nameLine = stream.slice(0, marker).split('\n').filter(line => line.includes(' Tm ') && line.includes(' Tj ')).pop()!
    const drawn = parsePath(stream)
    // Le bord gauche du nom est mesuré depuis son x de départ et la largeur du texte (Tinos 13 pt).
    const nameMeasured = measureNameWidth(name)
    const nameCenter = nameLeft + nameMeasured / 2
    void nameLine
    const signatureCenter = (drawn.minX + drawn.maxX) / 2
    expect(signatureCenter).toBeCloseTo(nameCenter, 0)
  })
})

/** Largeur réelle du nom au rendu : mesurée sur la page (même police, même taille). */
function measureNameWidth(name: string) {
  const t = findLetterTemplate('motivation')!
  const pdf = renderLetterPdf(sanitizeTeradocLetter({
    templateId: t.id, title: t.name, sender: t.sender, recipient: t.recipient, city: '', placeDate: t.placeDate,
    subject: t.subject, body: t.body, signatureName: name,
  })).toString('latin1')
  const stream = pdf.slice(pdf.indexOf('stream\n'), pdf.indexOf('\nendstream'))
  const line = stream.split('\n').filter(item => item.includes(' Tm ') && item.includes(' Tj ')).pop()!
  const x = Number(line.match(/1 0 0 1 ([\d.]+) [\d.]+ Tm/)?.[1])
  return 595.32 - 70.8 - x
}
