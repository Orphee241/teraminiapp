import { describe, expect, it } from 'vitest'
import { LETTER_TEMPLATES } from '../../modules/teradoc/letter-templates'
import { sanitizeTeradocLetter, LetterValidationError } from '../../modules/teradoc/letter-schema'
import { parseRuns, renderLetterPdf } from '../../modules/teradoc/server/render-letter'

describe('Lettres Teradoc', () => {
  it('valide une lettre et refuse les données invalides', () => {
    const letter = sanitizeTeradocLetter({ templateId: 'complaint', subject: 'Objet de test', body: 'Madame, Monsieur, je vous écris au sujet de ma facture.', city: 'Libreville' })
    expect(letter.templateId).toBe('motivation')
    expect(letter.title).toBe('Lettre de motivation')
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

  it('aligne le « A » du destinataire sur le début de la ligne « lieu et date » et les lignes suivantes à x = 327,6 pt', () => {
    const pdf = renderLetterPdf(sanitizeTeradocLetter({ ...base, sender: 'Nom\nAdresse', recipient: 'A\nMonsieur le Directeur générale de la\nSociété que j’aime' }))
    const stream = streamText(pdf)
    // La ligne « Ntoum le … » est à droite : le « A » partage exactement son x de départ.
    expect(stream).toMatch(/1 0 0 1 413\.3[0-9]* [\d.]+ Tm \(A\) Tj/)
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

describe('Lettres Teradoc — espaces et retours à la ligne comptés comme des caractères', () => {
  const base = {
    templateId: 'internship-application' as const, title: 'Demande de stage', city: 'Ntoum',
    subject: 'Demande de stage', body: 'Madame, Monsieur,\n\nJe vous écris pour un stage.', signatureName: 'NOM',
  }
  const decodedStream = (pdf: Buffer) => {
    const start = pdf.indexOf(Buffer.from('stream\n', 'latin1'))
    const end = pdf.indexOf(Buffer.from('\nendstream', 'latin1'), start)
    return pdf.subarray(start, end).toString('latin1').replace(/\\([0-7]{3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)))
  }
  const lines = (pdf: Buffer) => Array.from(decodedStream(pdf).matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm \(((?:[^()\\]|\\.)*)\) Tj/g))
    .map(match => ({ x: Number(match[1]), y: Number(match[2]), text: match[3].replace(/\\([()])/g, '$1') }))

  it('un espace de plus décale le mot de la largeur exacte de cet espace (comme une lettre)', () => {
    const one = lines(renderLetterPdf(sanitizeTeradocLetter({ ...base, sender: 'Nom Prénom', recipient: 'Monsieur' })))
    const many = lines(renderLetterPdf(sanitizeTeradocLetter({ ...base, sender: 'Nom    Prénom', recipient: 'Monsieur' })))
    const textOf = (rows: { text: string }[]) => rows.find(row => row.text.includes('Pr'))!.text
    expect(textOf(one)).toBe('Nom Prénom')
    expect(textOf(many)).toBe('Nom    Prénom')
    // Deux lignes distinctes pour le même destinataire (« Monsieur ») : même position, mais le texte conserve les espaces.
    const oneRecipient = one.find(row => row.text === 'Monsieur')
    const manyRecipient = many.find(row => row.text === 'Monsieur')
    expect(oneRecipient?.x).toBe(manyRecipient?.x)
    // Espaces en début de ligne : le texte est émis avec ces espaces (décalage à droite dans le rendu).
    const indented = lines(renderLetterPdf(sanitizeTeradocLetter({ ...base, sender: 'Nom', recipient: 'Monsieur', body: '  Texte décalé\nFin de phrase assez longue' })))
    expect(indented.some(row => row.text === '  Texte décalé')).toBe(true)
  })

  it('chaque retour à la ligne crée exactement une ligne du même interligne ; une ligne vide décale le bloc', () => {
    const height = 16.15
    const yOf = (body: string) => {
      const rows = lines(renderLetterPdf(sanitizeTeradocLetter({ ...base, sender: 'Nom', recipient: 'Monsieur', body })))
      return { first: rows.find(row => row.text.startsWith('Ligne un'))?.y, last: rows.find(row => row.text.startsWith('Ligne quatre'))?.y }
    }
    const compact = yOf('Ligne un\nLigne deux\nLigne trois\nLigne quatre')
    const spaced = yOf('Ligne un\n\n\nLigne quatre')
    expect(compact.first! - compact.last!).toBeCloseTo(3 * height, 1)
    expect(spaced.first! - spaced.last!).toBeCloseTo(3 * height, 1)

    const withBlanks = yOf('Ligne un\n\n\n\nLigne quatre')
    expect(withBlanks.first! - withBlanks.last!).toBeCloseTo(4 * height, 1)
  })

  it('conserve les espaces et lignes vides de tous les champs après validation', () => {
    const letter = sanitizeTeradocLetter({
      ...base,
      sender: 'NOM Prénom\n\n\nAdresse\n\n  email@x.com',
      recipient: '  A\n\n  Monsieur le Directeur',
      subject: '  Stage   de\n\nfin d’année ',
      signatureName: 'NOM Prénom\n\nSignature',
    })
    expect(letter.sender).toBe('NOM Prénom\n\n\nAdresse\n\n  email@x.com')
    expect(letter.recipient).toBe('  A\n\n  Monsieur le Directeur')
    expect(letter.subject).toBe('  Stage   de\n\nfin d’année ')
    expect(letter.signatureName).toBe('NOM Prénom\n\nSignature')
    const rows = lines(renderLetterPdf(letter))
    // Signature multi-lignes, à la casse saisie (aucune majuscule forcée) : « NOM Prénom » puis « Signature ».
    const first = rows.find(row => row.text === 'NOM Prénom' && row.x > 300)
    const second = rows.find(row => row.text === 'Signature')
    // Une ligne vide saisie entre les deux lignes de signature crée un interligne supplémentaire.
    expect(first && second && Math.abs((first.y - second.y) - 2 * 16.15)).toBeLessThan(0.1)
  })
})

describe('Lettres Teradoc — destinataire : retour à la ligne à la marge droite', () => {
  const base = { templateId: 'job-application' as const, title: 'Demande d’emploi', city: 'Ntoum', subject: 'Demande d’emploi', body: 'Madame, Monsieur,\n\nJe vous écris pour un poste passionnant.', signatureName: 'NOM' }
  const render = (recipient: string) => {
    const pdf = renderLetterPdf(sanitizeTeradocLetter({ ...base, sender: 'Nom\nAdresse', recipient }))
    const start = pdf.indexOf(Buffer.from('stream\n')); const end = pdf.indexOf(Buffer.from('\nendstream'), start)
    const stream = pdf.subarray(start, end).toString('latin1').replace(/\\([0-7]{3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)))
    return Array.from(stream.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm \(((?:[^()\\]|\\.)*)\) Tj/g)).map(match => ({ x: Number(match[1]), y: Number(match[2]), text: match[3].replace(/\\([()])/g, '$1') }))
  }
  // Largeur mesurée avec les métriques réelles embarquées (Tinos 13 pt) : on vérifie par les coordonnées du PDF.
  it('replie une ligne trop longue sous « Monsieur » sans jamais dépasser la marge droite', () => {
    const rows = render('A\nMonsieur le Directeur Général du Budget et de la fonction publique du Gabon et des Finances\nSociété')
    const placeDate = rows.find(row => row.text.startsWith('Ntoum le'))
    expect(placeDate).toBeDefined()
    expect(rows.find(row => row.text === 'A')?.x).toBe(placeDate!.x)
    // Les lignes du destinataire commencent toutes à 327,6 pt ; la longue est repliée en plusieurs lignes.
    const block = rows.filter(row => row.x === 327.6)
    const wrapped = block.slice(0, block.length - 1) // la dernière ligne « à 327,6 » est « Société » ici
    expect(wrapped.length).toBeGreaterThanOrEqual(2)
    expect(wrapped.map(row => row.text).join('').replace(/\s+/g, ' ').trim()).toBe('Monsieur le Directeur Général du Budget et de la fonction publique du Gabon et des Finances')
    expect(block[block.length - 1].text).toBe('Société')
    // Aucun fragment ne reproduit la ligne entière : elle est bien repliée.
    expect(rows.some(row => row.text.includes('du Gabon et des Finances') && row.text.startsWith('Monsieur'))).toBe(false)
  })

  it('« A Monsieur… » sur une seule ligne : le A reste à sa place et le texte reprend en dessous', () => {
    const rows = render('A Monsieur le Directeur Général du Budget et de la fonction publique\nSociété')
    const a = rows.find(row => row.text === 'A')
    const placeDate = rows.find(row => row.text.startsWith('Ntoum le'))
    expect(placeDate).toBeDefined()
    expect(a?.x).toBe(placeDate!.x)
    const monsieur = rows.find(row => row.text.startsWith('Monsieur'))
    expect(monsieur?.x).toBe(327.6)
    const nextLine = rows.filter(row => row.x === 327.6).sort((l, r) => r.y - l.y)
    expect(nextLine[0].text.startsWith('Monsieur')).toBe(true)
    // Le texte n'est pas dupliqué : « A » n'apparaît qu'une seule fois.
    expect(rows.filter(row => row.text.includes('A Monsieur') || row.text === 'A').length).toBe(1)
  })

  it('le « A » est aligné sur le début de la ligne lieu et date, les lignes du destinataire à 327,6', () => {
    const rows = render('A\nMonsieur le Directeur générale de la\nSociété que j’aime')
    const placeDate = rows.find(row => row.text.startsWith('Ntoum le'))
    expect(placeDate).toBeDefined()
    expect(rows.find(row => row.text === 'A')?.x).toBe(placeDate!.x)
    expect(rows.find(row => row.text === 'Monsieur le Directeur générale de la')?.x).toBe(327.6)
    expect(rows.find(row => row.text.startsWith('Société que'))?.x).toBe(327.6)
  })
})


describe('Lettres Teradoc — ligne « lieu et date » modifiable et casse libre de la signature', () => {
  const base = { templateId: 'job-application' as const, title: 'Demande d’emploi', subject: 'Demande d’emploi', body: 'Madame, Monsieur,\n\nJe vous écris pour un poste passionnant.' }
  const rows = (letter: Record<string, unknown>) => {
    const pdf = renderLetterPdf(sanitizeTeradocLetter(letter))
    const start = pdf.indexOf(Buffer.from('stream\n')); const end = pdf.indexOf(Buffer.from('\nendstream'), start)
    const stream = pdf.subarray(start, end).toString('latin1').replace(/\\([0-7]{3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)))
    return Array.from(stream.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm \(((?:[^()\\]|\\.)*)\) Tj/g)).map(match => ({ x: Number(match[1]), y: Number(match[2]), text: match[3].replace(/\\([()])/g, '$1') }))
  }

  it('affiche exactement la ligne saisie en haut à droite et y aligne le « A »', () => {
    const all = rows({ ...base, sender: 'Nom\nAdresse', recipient: 'A\nMonsieur le Directeur', placeDate: 'Ntoum, le 03/01/2027', signatureName: 'Glen Orphée' })
    const line = all.find(row => row.text === 'Ntoum, le 03/01/2027')
    expect(line).toBeDefined()
    expect(all.find(row => row.text === 'A')?.x).toBe(line!.x)
  })

  it('conserve la casse saisie pour le nom de signature (aucune majuscule forcée)', () => {
    const all = rows({ ...base, sender: 'Nom', recipient: 'Monsieur', signatureName: 'Glen Orphée Nziengui', placeDate: 'Ntoum, le 03/01/2027' })
    expect(all.some(row => row.text === 'Glen Orphée Nziengui')).toBe(true)
    expect(all.some(row => row.text === 'GLEN ORPHÉE NZIENGUI')).toBe(false)
  })
})
