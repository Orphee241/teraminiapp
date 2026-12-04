import { describe, expect, it } from 'vitest'
import { sanitizeTeraDocCv, teraDocCvValidationError } from '../../modules/teradoc/cv-schema'
import { findTeraDocTemplate, TERADOC_TEMPLATES } from '../../modules/teradoc/templates'

const validCv = {
  templateId: 'essential', fullName: 'Aline Mba', headline: 'Responsable administrative', email: 'aline@example.com', phone: '+241 06000000', location: 'Libreville',
  summary: 'Professionnelle organisée avec huit années d’expérience en gestion administrative.',
  experience: [{ role: 'Responsable administrative', company: 'Entreprise Test', startDate: '2021-01', description: 'Coordination des opérations et suivi des dossiers.' }],
  education: [{ degree: 'Licence en gestion', institution: 'Université Test' }],
  skills: ['Organisation', 'Excel'], languages: [{ language: 'Français', level: 'Courant' }], certifications: [],
}

describe('TeraDoc CV schema', () => {
  it('exposes restrained professional templates', () => {
    expect(TERADOC_TEMPLATES).toHaveLength(3)
    expect(findTeraDocTemplate('essential')?.atsLevel).toBe('high')
    expect(findTeraDocTemplate('unknown')).toBeNull()
  })
  it('sanitizes a valid CV while keeping optional fields optional', () => {
    const result = sanitizeTeraDocCv(validCv)
    expect(result.fullName).toBe('Aline Mba')
    expect(result.experience[0].location).toBe('')
    expect(result.education[0].startDate).toBeUndefined()
    expect(result.dateOfBirth).toBeUndefined()
    expect(result.interests).toEqual([])
    expect(result.separatorColor).toBeUndefined()
    expect(result.hideVerticalSeparator).toBeUndefined()
  })
  it('accepts optional birth date, interests, and design settings for every template', () => {
    for (const templateId of ['essential', 'editorial', 'executive'] as const) {
      const result = sanitizeTeraDocCv({
        ...validCv, templateId, dateOfBirth: '1992-04', interests: ['  Lecture  ', 'Randonnée'],
        separatorColor: '#4a6178', hideVerticalSeparator: true,
      })
      expect(result.dateOfBirth).toBe('1992-04')
      expect(result.interests).toEqual(['Lecture', 'Randonnée'])
      expect(result.separatorColor).toBe('#4A6178')
      expect(result.hideVerticalSeparator).toBe(true)
    }
  })
  it('validates optional birth-date precision, interest bounds, and display-setting values', () => {
    expect(sanitizeTeraDocCv({ ...validCv, dateOfBirth: '1992-04-17' }).dateOfBirth).toBe('1992-04-17')
    expect(() => sanitizeTeraDocCv({ ...validCv, dateOfBirth: '1992-02-30' })).toThrow('teradoc_cv_field_invalid:dateOfBirth')
    expect(() => sanitizeTeraDocCv({ ...validCv, dateOfBirth: '0000-04' })).toThrow('teradoc_cv_field_invalid:dateOfBirth')
    expect(() => sanitizeTeraDocCv({ ...validCv, interests: Array.from({ length: 13 }, () => 'Reading') })).toThrow('teradoc_cv_field_invalid:interests')
    expect(() => sanitizeTeraDocCv({ ...validCv, displaySettings: { sectionLineColor: 'red' } })).toThrow('teradoc_cv_field_invalid:sectionLineColor')
    expect(() => sanitizeTeraDocCv({ ...validCv, displaySettings: { verticalSeparator: 'false' } })).toThrow('teradoc_cv_field_invalid:verticalSeparator')
  })
  it('normalizes the editor separator controls into the renderer display-settings contract', () => {
    expect(sanitizeTeraDocCv({ ...validCv, displaySettings: { sectionLineColor: '#336699', verticalSeparator: false } }))
      .toMatchObject({ separatorColor: '#336699', hideVerticalSeparator: true })
  })
  it('accepts bounded typography and border settings per section', () => {
    const result = sanitizeTeraDocCv({ ...validCv, displaySettings: { sectionStyles: { contact: { textColor: '#112233', fontFamily: 'courier', fontSize: 12, borderColor: '#445566' } } } })
    expect(result.displaySettings?.sectionStyles?.contact).toEqual({ textColor: '#112233', fontFamily: 'courier', fontSize: 12, borderColor: '#445566' })
    expect(() => sanitizeTeraDocCv({ ...validCv, displaySettings: { sectionStyles: { summary: { fontSize: 8 } } } })).toThrow('teradoc_cv_field_invalid:fontSize')
    expect(() => sanitizeTeraDocCv({ ...validCv, displaySettings: { sectionStyles: { summary: { fontFamily: 'comic-sans' } } } })).toThrow('teradoc_cv_field_invalid:fontFamily')
  })
  it('accepts typography for identity and section titles plus sidebar background', () => {
    expect(sanitizeTeraDocCv({ ...validCv, displaySettings: { nameStyle: { textColor: '#112233', fontFamily: 'courier', fontSize: 18 }, headlineStyle: { fontSize: 16 }, sectionTitleStyle: { fontFamily: 'times', fontSize: 15 }, sidebarBackground: '#ddeeff' } }).displaySettings).toMatchObject({ sidebarBackground: '#DDEEFF', nameStyle: { fontSize: 18 }, headlineStyle: { fontSize: 16 }, sectionTitleStyle: { fontFamily: 'times' } })
    expect(() => sanitizeTeraDocCv({ ...validCv, displaySettings: { sidebarBackground: 'beige' } })).toThrow('teradoc_cv_field_invalid:sidebarBackground')
  })
  it('keeps left and right column border colors independent', () => {
    expect(sanitizeTeraDocCv({ ...validCv, displaySettings: { leftColumnBorderColor: '#ffffff', rightColumnBorderColor: '#112233' } }).displaySettings).toMatchObject({ leftColumnBorderColor: '#FFFFFF', rightColumnBorderColor: '#112233' })
  })
  it('accepts bold flags for title styles without changing content defaults', () => {
    const result = sanitizeTeraDocCv({ ...validCv, displaySettings: { leftSectionTitleStyle: { bold: true, textColor: '#ffffff' }, rightSectionTitleStyle: { bold: false }, rightSubtitleStyle: { bold: true }, sectionStyles: { experience: { bold: false } } } })
    expect(result.displaySettings).toMatchObject({ leftSectionTitleStyle: { bold: true }, rightSectionTitleStyle: { bold: false }, rightSubtitleStyle: { bold: true }, sectionStyles: { experience: { bold: false } } })
  })

  it('rejects unknown templates, malformed dates and unsafe URLs', () => {
    expect(() => sanitizeTeraDocCv({ ...validCv, templateId: 'rainbow' })).toThrow('teradoc_template_invalid')
    expect(() => sanitizeTeraDocCv({ ...validCv, experience: [{ ...validCv.experience[0], startDate: '2024' }] })).toThrow('teradoc_cv_field_invalid:startDate')
    expect(() => sanitizeTeraDocCv({ ...validCv, website: 'javascript:alert(1)' })).toThrow('teradoc_cv_field_invalid:website')
  })
  it('preserves a valid end date and rejects one before the start', () => {
    const withEnd = sanitizeTeraDocCv({ ...validCv, experience: [{ ...validCv.experience[0], endDate: '2024-06' }] })
    expect(withEnd.experience[0].endDate).toBe('2024-06')
    expect(() => sanitizeTeraDocCv({ ...validCv, experience: [{ ...validCv.experience[0], endDate: '2020-12' }] })).toThrow('teradoc_cv_field_invalid:endDate')
  })
  it('rejects unbounded content and prototype keys', () => {
    expect(() => sanitizeTeraDocCv({ ...validCv, skills: Array.from({ length: 31 }, () => 'skill') })).toThrow('teradoc_cv_field_invalid:skills')
    const polluted = JSON.parse(JSON.stringify(validCv)) as Record<string, unknown>
    polluted.__proto__ = { polluted: true }
    expect(() => sanitizeTeraDocCv(polluted)).toThrow('teradoc_cv_invalid')
  })
  it('validates contact formats on the server, not only in the browser', () => {
    expect(() => sanitizeTeraDocCv({ ...validCv, email: 'not-an-email' })).toThrow('teradoc_cv_email_invalid')
    expect(() => sanitizeTeraDocCv({ ...validCv, phone: 'contact inconnu' })).toThrow('teradoc_cv_phone_invalid')
    expect(sanitizeTeraDocCv({ ...validCv, phone: '+241 06 00 00 00' }).phone).toBe('+241 06 00 00 00')
  })
  it('maps invalid user data to field-level business errors without exposing internals', () => {
    expect(teraDocCvValidationError(new Error('teradoc_cv_phone_invalid'))).toEqual({ error: 'Le numéro de téléphone est invalide. Utilisez uniquement des chiffres et un indicatif facultatif (ex. +241 06000000).', fieldErrors: { phone: 'Saisissez un numéro de téléphone valide.' } })
    expect(teraDocCvValidationError(new Error('teradoc_cv_field_invalid:degree'))).toEqual({ error: 'Le champ « Diplôme / formation » contient une valeur invalide.', fieldErrors: { degree: 'Vérifiez le champ Diplôme / formation.' } })
    expect(teraDocCvValidationError(new Error('SQLITE constraint failed: private_table'))).toEqual({ error: 'Données du CV invalides. Vérifiez les champs et leur format.' })
  })

  it('allows missing/empty optional institution and retains markup-like text literally', () => {
    expect(sanitizeTeraDocCv({ ...validCv, education: [{ degree: 'Licence' }] }).education[0].institution).toBe('')
    expect(sanitizeTeraDocCv({ ...validCv, education: [{ degree: 'Licence', institution: '' }] }).education[0].institution).toBe('')
    expect(sanitizeTeraDocCv({ ...validCv, education: [{ degree: 'Licence', institution: '<script>alert(1)</script>' }] }).education[0].institution).toBe('<script>alert(1)</script>')
  })
})
