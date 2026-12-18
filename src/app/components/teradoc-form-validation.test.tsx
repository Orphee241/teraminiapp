import { describe, expect, it } from 'vitest'
import { validateTeradocForm } from '../../lib/teradoc-form-validation'

describe('Teradoc form validation', () => {
  it('reports each required field with a French message', () => {
    const errors = validateTeradocForm({ fullName: '', headline: '', email: 'bad', phone: '', location: '', summary: '', role: '', company: '', startDate: '', description: '', degree: '', institution: '', skills: '' })
    expect(errors.fullName).toBe('Renseignez votre nom complet.')
    expect(errors.email).toBe('Renseignez une adresse email valide.')
    expect(errors.skills).toBe('Ajoutez au moins une compétence.')
    expect(Object.keys(errors).length).toBeGreaterThan(8)
  })

  it('accepts a complete form and ignores optional values', () => {
    expect(validateTeradocForm({ fullName: 'Aline Mba', headline: 'Responsable', email: 'aline@example.com', phone: '+241 06000000', location: 'Libreville', summary: 'Profil', role: 'Responsable', company: 'Entreprise', startDate: '2021-01', description: 'Coordination', degree: 'Licence', institution: 'Université', skills: 'Organisation, Excel' })).toEqual({})
  })

  it('keeps the end date optional but rejects malformed or earlier dates', () => {
    const complete = { fullName: 'Aline Mba', headline: 'Responsable', email: 'aline@example.com', phone: '+241 06000000', location: 'Libreville', summary: 'Profil', role: 'Responsable', company: 'Entreprise', startDate: '2021-01', description: 'Coordination', degree: 'Licence', institution: 'Université', skills: 'Organisation' }
    expect(validateTeradocForm({ ...complete, endDate: '' })).toEqual({})
    expect(validateTeradocForm({ ...complete, endDate: '2021-13' }).endDate).toBe('Indiquez une date de fin valide.')
    expect(validateTeradocForm({ ...complete, endDate: '2020-12' }).endDate).toBe('La date de fin ne peut pas précéder la date de début.')
  })
})
