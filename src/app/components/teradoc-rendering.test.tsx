import { describe, expect, it } from 'vitest'
import { renderCvPdf } from '../../modules/teradoc/server/repository'
import type { TeraDocCv } from '../../modules/teradoc/cv-schema'

const cv: TeraDocCv = {
  templateId: 'essential', fullName: 'Aline Mba', headline: 'Responsable administrative', email: 'aline@example.com', phone: '+241 06000000', location: 'Libreville', summary: 'Profil professionnel de test.',
  experience: [{ role: 'Responsable', company: 'Entreprise Test', location: '', startDate: '2021-01', endDate: undefined, description: 'Coordination des opérations.' }],
  education: [{ degree: 'Licence', institution: 'Université Test', location: '', startDate: undefined, endDate: undefined, description: undefined }],
  skills: ['Organisation', 'Excel'], languages: [], interests: [], certifications: [], website: undefined, linkedin: undefined, photoUrl: undefined,
}

describe('TeraDoc CV PDF renderer', () => {
  it('produces a valid A4 document with selectable text and French accents', () => {
    const pdf = renderCvPdf(cv).toString('latin1')
    expect(pdf.startsWith('%PDF-')).toBe(true)
    expect(pdf).toContain('/MediaBox [0 0 595.28 841.89]')
    expect(pdf).toContain('/WinAnsiEncoding')
    expect(pdf).toContain('BT')
    expect(pdf).toContain('ET')
    expect(pdf).toContain('Aline Mba')
    expect(pdf).toContain('Responsable')
    expect(pdf).toContain('administrative')
    expect(pdf).toContain('op\\351rations')
  })

  it('is readable by a PDF parser at real A4 dimensions', async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const document = await pdfjs.getDocument({ data: new Uint8Array(renderCvPdf(cv)), useSystemFonts: true }).promise
    expect(document.numPages).toBe(1)
    const page = await document.getPage(1)
    const viewport = page.getViewport({ scale: 1 })
    expect(viewport.width).toBeCloseTo(595.28, 1)
    expect(viewport.height).toBeCloseTo(841.89, 1)
    const content = await page.getTextContent()
    const extractedText = content.items.map(item => 'str' in item ? item.str : '').join(' ')
    expect(extractedText).toContain('Aline Mba')
    expect(extractedText).toContain('opérations')
    expect(extractedText).toContain('Université Test')
  })

  it('renders an empty end date as ongoing employment and preserves a supplied end date', async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    for (const templateId of ['essential', 'editorial'] as const) {
      const ongoing = await pdfjs.getDocument({ data: new Uint8Array(renderCvPdf({ ...cv, templateId, experience: [{ ...cv.experience[0], endDate: undefined }] })), useSystemFonts: true }).promise
      const ongoingText = (await (await ongoing.getPage(1)).getTextContent()).items.map(item => 'str' in item ? item.str : '').join(' ')
      expect(ongoingText).toContain('Jusqu’à présent')

      const ended = await pdfjs.getDocument({ data: new Uint8Array(renderCvPdf({ ...cv, templateId, experience: [{ ...cv.experience[0], endDate: '2023-06' }] })), useSystemFonts: true }).promise
      const endedText = (await (await ended.getPage(1)).getTextContent()).items.map(item => 'str' in item ? item.str : '').join(' ')
      expect(endedText).toContain('2023-06')
    }
  })

  it('prints contact details in the left sidebar before education', async () => {
    const contactCv: TeraDocCv = { ...cv, dateOfBirth: '1990-02' }
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const document = await pdfjs.getDocument({ data: new Uint8Array(renderCvPdf(contactCv)), useSystemFonts: true }).promise
    const content = await (await document.getPage(1)).getTextContent()
    const items = content.items.filter(item => 'str' in item) as import('pdfjs-dist/types/src/display/api').TextItem[]
    const labels = items.map(item => item.str)
    const email = items.find(item => item.str.includes('aline@example.com'))
    const phone = items.find(item => item.str.includes('+241 06000000'))
    const location = items.find(item => item.str.includes('Libreville'))
    const birthDate = items.find(item => item.str.includes('1990-02'))
    const education = labels.indexOf('FORMATION')

    expect(labels).toContain('COORDONNÉES')
    expect(email).toBeDefined()
    expect(phone).toBeDefined()
    expect(location).toBeDefined()
    expect(birthDate).toBeDefined()
    expect([email, phone, location, birthDate].every(item => Math.abs(item!.transform[4] - 14.17) < 0.01)).toBe(true)
    expect(Math.max(labels.indexOf(email!.str), labels.indexOf(phone!.str), labels.indexOf(location!.str), labels.indexOf(birthDate!.str))).toBeLessThan(education)
  })

  it('uses one bullet per contact even when an email wraps', async () => {
    const longEmailCv: TeraDocCv = { ...cv, email: 'alexandrine.marie-claire.nguema.ondo.essono.international@example.com' }
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const document = await pdfjs.getDocument({ data: new Uint8Array(renderCvPdf(longEmailCv)), useSystemFonts: true }).promise
    const items = (await (await document.getPage(1)).getTextContent()).items.filter(item => 'str' in item) as import('pdfjs-dist/types/src/display/api').TextItem[]
    const emailLines = items.filter(item => item.str.includes('alexandrine') || item.str.includes('marie-claire') || item.str.includes('essono@example.com'))
    expect(emailLines.length).toBeGreaterThanOrEqual(1)
    expect(emailLines.filter(item => item.str.startsWith('• '))).toHaveLength(1)
  })


  it('places interests and languages after experience in the full-width content column', async () => {
    const extendedCv: TeraDocCv = { ...cv, interests: ['Randonnée', 'Lecture'], languages: [{ language: 'Français', level: 'Courant' }] }
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const document = await pdfjs.getDocument({ data: new Uint8Array(renderCvPdf(extendedCv)), useSystemFonts: true }).promise
    const items = (await (await document.getPage(1)).getTextContent()).items.filter(item => 'str' in item) as import('pdfjs-dist/types/src/display/api').TextItem[]
    const labels = items.map(item => item.str)
    const experience = labels.indexOf('EXPÉRIENCE PROFESSIONNELLE')
    const interests = labels.indexOf('CENTRES D’INTÉRÊT')
    const languages = labels.indexOf('LANGUE')
    const interest = items.find(item => item.str.includes('Randonnée'))
    const language = items.find(item => item.str.includes('Français'))

    expect(interest).toBeDefined()
    expect(language).toBeDefined()
    expect(interests).toBeGreaterThan(experience)
    expect(languages).toBeGreaterThan(interests)
    expect(interest!.transform[4]).toBeCloseTo(232.17, 2)
    expect(language!.transform[4]).toBeCloseTo(232.17, 2)
    expect(interest!.transform[4] + interest!.width).toBeGreaterThan(204)
    expect(language!.transform[4] + language!.width).toBeGreaterThan(204)
  })

  it('wraps long profile and experience text to the printable right-column width', async () => {
    const wideText = 'M'.repeat(80)
    const wideCv: TeraDocCv = { ...cv, summary: wideText, experience: [{ ...cv.experience[0], description: wideText }] }
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const document = await pdfjs.getDocument({ data: new Uint8Array(renderCvPdf(wideCv)), useSystemFonts: true }).promise
    const items = (await (await document.getPage(1)).getTextContent()).items.filter(item => 'str' in item) as import('pdfjs-dist/types/src/display/api').TextItem[]
    const wrappedText = items.filter(item => /^M+$/.test(item.str))

    expect(wrappedText.length).toBeGreaterThan(2)
    expect(wrappedText.every(item => item.transform[4] >= 232.16 && item.transform[4] + item.width <= 581.12)).toBe(true)
    expect(wrappedText.some(item => item.width > 300)).toBe(true)
  })

  it('uses section color and separator visibility from professional display settings', () => {
    const configured: TeraDocCv = { ...cv, separatorColor: '#1267AB', hideVerticalSeparator: true }
    const configuredPdf = renderCvPdf(configured).toString('latin1')
    const accentSet = configuredPdf.indexOf('0.071 0.404 0.671 RG 0.7 w 14.17') >= 0
    expect(accentSet).toBe(true)
    expect(configuredPdf).not.toContain('0.478 0.141 0.235 rg 218 0 2 841.89 re f')
    expect(configuredPdf).not.toContain('0.071 0.404 0.671 rg 218 0 2 841.89 re f')
    expect(configuredPdf.split('/F2 14 Tf').length - 1).toBeGreaterThan(0)
    expect(configuredPdf).toContain('0.478 0.141 0.235 rg /F2 14 Tf')
  })

  it('applies section typography, border color, contact icons and separate interest/language lines', async () => {
    const styled: TeraDocCv = { ...cv, interests: ['Randonnée', 'Lecture'], languages: [{ language: 'Français', level: 'Courant' }, { language: 'Anglais', level: 'Intermédiaire' }], displaySettings: { sectionStyles: { contact: { textColor: '#112233', fontFamily: 'courier', fontSize: 11, borderColor: '#445566' }, summary: { textColor: '#123456', fontFamily: 'times', fontSize: 12, borderColor: '#654321' } } } }
    const pdf = renderCvPdf(styled).toString('latin1')
    expect(pdf).toContain('/Courier')
    expect(pdf).toContain('/Times-Roman')
    expect(pdf).toContain('0.067 0.133 0.200 rg /F4 11 Tf')
    expect(pdf).toContain('(Randonn\\351e)')
    expect(pdf).toContain('(Lecture)')
    expect(pdf).toContain('(Fran\\347ais \\227 Courant)')
    expect(pdf).toContain('(Anglais \\227 Interm\\351diaire)')
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const doc = await pdfjs.getDocument({ data: new Uint8Array(renderCvPdf(styled)), useSystemFonts: true }).promise
    const items = (await (await doc.getPage(1)).getTextContent()).items.filter(item => 'str' in item) as import('pdfjs-dist/types/src/display/api').TextItem[]
    const lang1 = items.find(item => item.str.includes('Français'))!
    const lang2 = items.find(item => item.str.includes('Anglais'))!
    expect(lang1.transform[5]).toBeGreaterThan(lang2.transform[5])
  })

  it('pluralizes repeatable section titles and applies title/sidebar styles', () => {
    const styled: TeraDocCv = { ...cv, experience: [cv.experience[0], { ...cv.experience[0], company: 'Deuxième entreprise' }], education: [cv.education[0], { ...cv.education[0], degree: 'Master' }], skills: ['Organisation'], languages: [{ language: 'Français', level: 'Courant' }], displaySettings: { nameStyle: { textColor: '#112233', fontFamily: 'courier', fontSize: 18 }, headlineStyle: { textColor: '#224466', fontSize: 16 }, sectionTitleStyle: { textColor: '#993355', fontFamily: 'times', fontSize: 15 }, sidebarBackground: '#DDEEFF' } }
    const pdf = renderCvPdf(styled).toString('latin1')
    expect(pdf).toContain('(EXP\\311RIENCES PROFESSIONNELLES)')
    expect(pdf).toContain('(FORMATIONS)')
    expect(pdf).toContain('(COMP\\311TENCE)')
    expect(pdf).toContain('(LANGUE)')
    expect(pdf).toContain('0.867 0.933 1.000 rg -1 0 219 841.89 re f')
    expect(pdf).toContain('0.067 0.133 0.200 rg /F6 18 Tf')
    expect(pdf).toContain('0.600 0.200 0.333 rg /F5 15 Tf')
  })

  it('does not apply professional display options to other templates', () => {
    const editorial: TeraDocCv = { ...cv, templateId: 'editorial', separatorColor: '#1267AB', hideVerticalSeparator: true }
    const pdf = renderCvPdf(editorial).toString('latin1')

    expect(pdf).toContain('0.251 0.329 0.400 rg 0 742 595.28 100 re f')
    expect(pdf).not.toContain('0.071 0.404 0.671')
  })

  it('reproduces the supplied professional model structure with a sidebar and right content column', () => {
    const pdf = renderCvPdf(cv).toString('latin1')
    expect(pdf).toContain('0.965 0.953 0.945 rg -1 0 219 841.89 re f')
    expect(pdf).toContain('0.478 0.141 0.235 rg 218 0 2 841.89 re f')
    expect(pdf).toContain('(FORMATION)')
    expect(pdf).toContain('(COMP\\311TENCES)')
    expect(pdf).toContain('(PROFIL)')
    expect(pdf).toContain('(EXP\\311RIENCE PROFESSIONNELLE)')
  })

  it('uses 13pt regular text, 15pt bold name, and 14pt bold section titles', () => {
    const pdf = renderCvPdf(cv).toString('latin1')
    expect(pdf).not.toContain('/F1 7.2 Tf')
    expect(pdf).not.toContain('/F1 7.4 Tf')
    expect(pdf).not.toContain('/F1 7.5 Tf')
    expect(pdf).not.toContain('/F1 7.6 Tf')
    expect(pdf).toContain('/F1 13 Tf')

    expect(pdf).toContain('/F2 15 Tf')
    expect(pdf).toContain('/F2 14 Tf')
    expect(pdf).toContain('/BaseFont /Helvetica-Bold')
  })

  it('keeps the professional model candidate name lines close together', () => {
    const longNameCv = { ...cv, fullName: 'Aline Marie Claire Mba Ondo' }
    const pdf = renderCvPdf(longNameCv).toString('latin1')
    expect(pdf).toContain('/F2 15 Tf 1 0 0 1 14.17 790.00 Tm')
    expect(pdf).toContain('/F2 15 Tf 1 0 0 1 14.17 777.00 Tm')
    expect(pdf).not.toContain('/F2 15 Tf 1 0 0 1 14.17 765.00 Tm')
  })

  it('wraps a large candidate name inside the sidebar before the profile column', async () => {
    const largeNameCv: TeraDocCv = { ...cv, fullName: 'Aline Marie Claire Mba Ondo Nguema', displaySettings: { nameStyle: { fontSize: 30 } } }
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const document = await pdfjs.getDocument({ data: new Uint8Array(renderCvPdf(largeNameCv)), useSystemFonts: true }).promise
    const items = (await (await document.getPage(1)).getTextContent()).items.filter(item => 'str' in item) as import('pdfjs-dist/types/src/display/api').TextItem[]
    const nameItems = items.filter(item => item.str.includes('Aline') || item.str.includes('Marie') || item.str.includes('Claire') || item.str.includes('Nguema'))
    expect(nameItems.length).toBeGreaterThan(1)
    expect(nameItems.every(item => item.transform[4] < 204)).toBe(true)
  })

  it('renders experience descriptions as plain text across the full content column', async () => {
    const descriptionCv = {
      ...cv,
      experience: [{
        ...cv.experience[0],
        description: 'Coordination des opérations et suivi des résultats.\nTransmission des rapports à la direction.',
      }],
    }
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const document = await pdfjs.getDocument({ data: new Uint8Array(renderCvPdf(descriptionCv)), useSystemFonts: true }).promise
    const items = (await (await document.getPage(1)).getTextContent()).items.filter(item => 'str' in item) as import('pdfjs-dist/types/src/display/api').TextItem[]
    const descriptionItems = items.filter(item => item.str.includes('Coordination') || item.str.includes('Transmission'))
    const descriptionText = descriptionItems.map(item => item.str).join(' ')

    expect(descriptionText).toContain('Coordination des opérations et suivi des résultats.')
    expect(descriptionText).toContain('Transmission des rapports à la direction.')
    expect(descriptionItems.every(item => Math.abs(item.transform[4] - 232.17) < 0.01)).toBe(true)
    expect(descriptionItems.every(item => !item.str.startsWith('•'))).toBe(true)
  })

  it('adds pages when long CV content no longer fits on one A4 sheet', () => {
    const longCv = { ...cv, experience: Array.from({ length: 12 }, (_, index) => ({ role: `Poste ${index + 1}`, company: 'Entreprise', startDate: '2010-01', description: `Responsabilités professionnelles ${index + 1}. `.repeat(12) })) }
    const pdf = renderCvPdf(longCv).toString('latin1')
    expect(Number(pdf.match(/\/Count (\d+)/)?.[1])).toBeGreaterThan(1)
    expect(pdf).toContain('Poste 12')
  })

  it('keeps long French fields inside the A4 printable area on every page', async () => {
    const longCv: TeraDocCv = {
      ...cv,
      fullName: 'Alexandrine Marie-Claire Nguema Ondo Essono',
      headline: 'Directrice générale chargée des opérations internationales et de la transformation numérique',
      email: 'alexandrine.marie-claire.nguema.ondo.essono@example.com',
      location: 'Libreville, Estuaire, République gabonaise',
      summary: 'Expérience confirmée en pilotage stratégique et accompagnement d’équipes pluridisciplinaires. '.repeat(8),
      education: [{ degree: 'Master spécialisé en management des organisations et stratégie internationale', institution: 'Université internationale des sciences administratives de Libreville', location: 'Libreville, République gabonaise', startDate: '2014-01', endDate: '2016-12', description: 'Formation approfondie.' }],
      experience: Array.from({ length: 4 }, (_, index) => ({
        role: `Responsable principale des opérations et de la coordination régionale ${index + 1}`,
        company: 'Entreprise internationale de conseil et de transformation numérique',
        location: 'Libreville, Estuaire, République gabonaise', startDate: '2010-01', endDate: '2013-12',
        description: 'Coordination de projets complexes, amélioration continue des processus et accompagnement des collaborateurs. '.repeat(10),
      })),
      skills: ['Gestion de projets internationaux', 'Communication institutionnelle', 'Transformation numérique', 'Analyse stratégique'],
      interests: Array.from({ length: 8 }, (_, index) => `Intérêt professionnel ${index + 1}, culture et photographie `.repeat(3)),
      languages: Array.from({ length: 4 }, (_, index) => ({ language: `Langue ${index + 1}`, level: 'Courant' })),
    }
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const document = await pdfjs.getDocument({ data: new Uint8Array(renderCvPdf(longCv)), useSystemFonts: true }).promise
expect(document.numPages).toBeGreaterThan(1)
    const allText: string[] = []
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const content = await (await document.getPage(pageNumber)).getTextContent()
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue
        allText.push(item.str)
        expect(item.transform[4]).toBeGreaterThanOrEqual(13.5)
        expect(item.transform[4] + item.width).toBeLessThanOrEqual(581.6)
        if (item.transform[5] < 40) continue
        expect(item.transform[5]).toBeGreaterThanOrEqual(47)
        expect(item.transform[5]).toBeLessThanOrEqual(817)
      }
    }
    const paginatedText = allText.join(' ')
    expect(paginatedText).toContain('CENTRES D’INTÉRÊT')
    expect(paginatedText).toContain('Langue 4 — Courant')
  })

  it('wraps sidebar education and skills to the real Helvetica text width', async () => {
    const sidebarCv: TeraDocCv = {
      ...cv,
      education: [{
        degree: 'Établissement de commerce', institution: 'Lycée d’État de Port-Gentil', location: '',
        startDate: undefined, endDate: undefined, description: undefined,
      }],
      skills: ['v'.repeat(27), 'M'.repeat(20)],
    }
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const document = await pdfjs.getDocument({ data: new Uint8Array(renderCvPdf(sidebarCv)), useSystemFonts: true }).promise
    const content = await (await document.getPage(1)).getTextContent()
    const textItems = content.items.filter(item => 'str' in item) as import('pdfjs-dist/types/src/display/api').TextItem[]
    const degree = textItems.find(item => item.str === 'Établissement de commerce')
    const institution = textItems.find(item => item.str === 'Lycée d’État de Port-Gentil')
    const longSkill = textItems.find(item => item.str === `• ${'v'.repeat(27)}`)
    const wideSkillLines = textItems.filter(item => /^(?:• )?M+$/.test(item.str))
    const sidebarText = textItems.filter(item => Math.abs(item.transform[4] - 14.17) < 0.01)

    expect(degree).toBeDefined()
    expect(institution).toBeDefined()
    expect(longSkill).toBeDefined()
    expect(longSkill!.transform[4] + longSkill!.width).toBeGreaterThan(190)
    expect(wideSkillLines.length).toBeGreaterThan(1)
    expect(wideSkillLines.every(item => item.transform[4] + item.width <= 204.1)).toBe(true)
    expect(sidebarText.every(item => item.transform[4] + item.width <= 204.1)).toBe(true)
  })
})
