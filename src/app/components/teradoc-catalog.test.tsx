import { describe, expect, it } from 'vitest'
import { getTeradocOption, TERADOC_DOCUMENT_TYPES } from '../../modules/teradoc/document-catalog'
import { LETTER_TEMPLATES, findLetterTemplate } from '../../modules/teradoc/letter-templates'

describe('Teradoc document catalog', () => {
  it('expose un catalogue compact avec une seule entrée « Lettres »', () => {
    expect(TERADOC_DOCUMENT_TYPES.map(item => item.documentType)).toEqual([
      'cv', 'letter', 'debt-acknowledgment', 'lease',
    ])
    expect(TERADOC_DOCUMENT_TYPES.map(item => item.name)).toContain('Lettres')
    expect(TERADOC_DOCUMENT_TYPES.some(item => /motivation|stage|emploi/i.test(item.name))).toBe(false)
    expect(TERADOC_DOCUMENT_TYPES.some(item => String(item.documentType) === 'facture')).toBe(false)
  })

  it('rend disponibles le CV et les lettres, et signale les modèles juridiques à relire', () => {
    expect(getTeradocOption('cv-professional')?.available).toBe(true)
    expect(getTeradocOption('letters')?.available).toBe(true)
    expect(getTeradocOption('lease-standard')?.available).toBe(false)
    expect(getTeradocOption('lease-standard')?.legalNotice).toBe(true)
  })

  it('propose les modèles de lettres : motivation, demande d’emploi, stage, plainte', () => {
    expect(LETTER_TEMPLATES.map(item => item.id)).toEqual(['motivation', 'job-application', 'internship-application', 'complaint'])
    expect(LETTER_TEMPLATES.map(item => item.name)).toEqual(['Lettre de motivation', 'Demande d’emploi', 'Demande de stage', 'Lettre de plainte'])
    for (const template of LETTER_TEMPLATES) {
      expect(template.subject.length).toBeGreaterThan(3)
      expect(template.body.length).toBeGreaterThan(40)
    }
    expect(findLetterTemplate('complaint')?.name).toBe('Lettre de plainte')
    expect(findLetterTemplate('unknown')).toBeNull()
  })

  it('returns null for unknown or unsafe template identifiers', () => {
    expect(getTeradocOption('')).toBeNull()
    expect(getTeradocOption('../cv-professional')).toBeNull()
    expect(getTeradocOption('<script>')).toBeNull()
  })
})
