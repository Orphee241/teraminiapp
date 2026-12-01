import { describe, expect, it } from 'vitest'
import { sanitizeTeraDocCv } from '../../modules/teradoc/cv-schema'
import { validateTeraDocForm } from '../../lib/teradoc-form-validation'

describe('TeraDoc editor payload contract', () => {
  it('accepts and sanitizes the editor payload with optional sections empty', () => {
    const editorPayload = {
      templateId: 'essential', fullName: 'Aline Mba', headline: 'Responsable administrative', email: 'aline@example.com', phone: '+241 06000000', location: 'Libreville', summary: 'Profil professionnel.',
      experience: [{ role: 'Responsable', company: 'Entreprise Test', startDate: '2021-01', endDate: '', description: 'Coordination.' }],
      education: [{ degree: 'Licence', institution: 'Université Test' }], skills: ['Excel'], languages: [], certifications: [],
    }
    expect(sanitizeTeraDocCv(editorPayload)).toMatchObject({
      fullName: 'Aline Mba', summary: 'Profil professionnel.', skills: ['Excel'], languages: [],
      experience: [{ role: 'Responsable', company: 'Entreprise Test', startDate: '2021-01', description: 'Coordination.' }],
    })
  })

  it('accepts an education without an institution because that field is optional', () => {
    const payload = {
      templateId: 'essential', fullName: 'Aline Mba', headline: 'Responsable', email: 'aline@example.com', phone: '+241 06000000', location: 'Libreville', summary: 'Profil',
      experience: [{ role: 'Responsable', company: 'Entreprise', startDate: '2021-01', description: 'Coordination' }],
      education: [{ degree: 'Licence' }], skills: ['Excel'], languages: [], certifications: [],
    }
    expect(validateTeraDocForm({ fullName: 'Aline Mba', headline: 'Responsable', email: 'aline@example.com', phone: '+241 06000000', location: 'Libreville', summary: 'Profil', role: 'Responsable', company: 'Entreprise', startDate: '2021-01', description: 'Coordination', degree: 'Licence', institution: '', skills: 'Excel' })).toEqual({})
    expect(sanitizeTeraDocCv(payload).education).toEqual([{ degree: 'Licence', institution: '', location: '', startDate: undefined, endDate: undefined, description: undefined }])
  })

  it('rejects text in phone field in client-side validation', () => {
    const values = { fullName: 'Aline Mba', headline: 'Responsable', email: 'aline@example.com', phone: 'texte', location: 'Libreville', summary: 'Profil', role: 'Responsable', company: 'Entreprise', startDate: '2021-01', endDate: '', description: 'Coordination', degree: 'Licence', institution: '', skills: 'Excel' }
    expect(validateTeraDocForm(values).phone).toMatch(/numéro de téléphone valide/i)
    expect(() => sanitizeTeraDocCv({ templateId: 'essential', fullName: values.fullName, headline: values.headline, email: values.email, phone: values.phone, location: values.location, summary: values.summary, experience: [{ role: values.role, company: values.company, startDate: values.startDate, description: values.description }], education: [{ degree: values.degree }], skills: ['Excel'], languages: [], certifications: [] })).toThrow('teradoc_cv_phone_invalid')
  })

  it('keeps form validation and the sanitized CV payload aligned for filled required fields', () => {
    const formValues = { fullName: 'Aline Mba', headline: 'Responsable', email: 'aline@example.com', phone: '+241 06000000', location: 'Libreville', summary: 'Profil', role: 'Responsable', company: 'Entreprise', startDate: '2021-01', endDate: '', description: 'Coordination', degree: 'Licence', institution: 'Université', skills: ' Organisation, Excel ' }
    expect(validateTeraDocForm(formValues)).toEqual({})
    expect(sanitizeTeraDocCv({
      templateId: 'essential', fullName: formValues.fullName, headline: formValues.headline, email: formValues.email,
      phone: formValues.phone, location: formValues.location, summary: formValues.summary,
      experience: [{ role: formValues.role, company: formValues.company, startDate: formValues.startDate, endDate: formValues.endDate, description: formValues.description }],
      education: [{ degree: formValues.degree, institution: formValues.institution }],
      skills: formValues.skills.split(',').map(skill => skill.trim()).filter(Boolean), languages: [], certifications: [],
    }).skills).toEqual(['Organisation', 'Excel'])
  })

  it('ignores blank split items when normalizing a non-empty skills field', () => {
    const values = { fullName: 'Aline Mba', headline: 'Responsable', email: 'aline@example.com', phone: '+241 06000000', location: 'Libreville', summary: 'Profil', role: 'Responsable', company: 'Entreprise', startDate: '2021-01', endDate: '', description: 'Coordination', degree: 'Licence', institution: 'Université', skills: 'Excel, ,' }
    expect(validateTeraDocForm(values)).toEqual({})
    expect(sanitizeTeraDocCv({
      templateId: 'essential', fullName: values.fullName, headline: values.headline, email: values.email,
      phone: values.phone, location: values.location, summary: values.summary,
      experience: [{ role: values.role, company: values.company, startDate: values.startDate, endDate: values.endDate, description: values.description }],
      education: [{ degree: values.degree, institution: values.institution }],
      skills: values.skills.split(',').map(skill => skill.trim()), languages: [], certifications: [],
    }).skills).toEqual(['Excel'])
  })
})
