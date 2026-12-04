import { findTeraDocTemplate, type TeraDocTemplateId } from './templates'

export type TeraDocSection = 'contact' | 'summary' | 'experience' | 'education' | 'skills' | 'interests' | 'languages' | 'certifications'
export type TeraDocFontFamily = 'helvetica' | 'times' | 'courier'
export type TeraDocSectionStyle = { textColor?: string; fontFamily?: TeraDocFontFamily; fontSize?: number; borderColor?: string; bold?: boolean }
export type TeraDocDisplaySettings = { sectionLineColor?: string; verticalSeparator?: boolean; sectionStyles?: Partial<Record<TeraDocSection, TeraDocSectionStyle>>; nameStyle?: TeraDocSectionStyle; headlineStyle?: TeraDocSectionStyle; sectionTitleStyle?: TeraDocSectionStyle; leftSectionTitleStyle?: TeraDocSectionStyle; rightSectionTitleStyle?: TeraDocSectionStyle; rightSubtitleStyle?: TeraDocSectionStyle; sidebarBackground?: string; leftColumnBorderColor?: string; rightColumnBorderColor?: string }
export type TeraDocExperience = { role: string; company: string; location?: string; startDate: string; endDate?: string; description: string }
export type TeraDocEducation = { degree: string; institution: string; location?: string; startDate?: string; endDate?: string; description?: string }
export type TeraDocLanguage = { language: string; level: string }
export type TeraDocCv = {
  templateId: TeraDocTemplateId
  fullName: string
  headline: string
  email: string
  phone: string
  location: string
  dateOfBirth?: string
  website?: string
  linkedin?: string
  summary: string
  experience: TeraDocExperience[]
  education: TeraDocEducation[]
  skills: string[]
  languages: TeraDocLanguage[]
  interests?: string[]
  certifications: string[]
  separatorColor?: string
  hideVerticalSeparator?: boolean
  displaySettings?: TeraDocDisplaySettings
  photoUrl?: string
}

const MAX = { name: 120, short: 180, long: 2400, url: 300, items: 12, skills: 30 }
const URL_PROTOCOL = /^https:\/\/[^\s]+$/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const PHONE = /^[+]?[0-9][0-9 ()-]{6,24}$/
export function isValidTeraDocPhone(value: string) {
  const digits = value.replace(/[^0-9]/g, '').length
  return PHONE.test(value) && digits >= 7 && digits <= 15
}
const DATE = /^\d{4}-(0[1-9]|1[0-2])$/
const ALLOWED_KEYS = ['templateId', 'fullName', 'headline', 'email', 'phone', 'location', 'dateOfBirth', 'website', 'linkedin', 'summary', 'experience', 'education', 'skills', 'languages', 'interests', 'certifications', 'displaySettings', 'separatorColor', 'hideVerticalSeparator', 'photoUrl'] as const
const FIELD_LABELS: Record<string, string> = {
  fullName: 'Nom complet', headline: 'Titre professionnel', email: 'E-mail', phone: 'Téléphone', location: 'Ville / pays', dateOfBirth: 'Date de naissance', summary: 'Résumé professionnel',
  role: 'Poste', company: 'Entreprise', startDate: 'Date de début', endDate: 'Date de fin', description: 'Description', degree: 'Diplôme / formation',
  institution: 'Établissement', skills: 'Compétences', website: 'Site web', linkedin: 'Profil LinkedIn', experience: 'Expérience', education: 'Formation',
  educationStartDate: 'Date de début de formation', educationEndDate: 'Date de fin de formation', educationDescription: 'Description de formation',
  language: 'Langue', languageLevel: 'Niveau de langue', languages: 'Langues', interests: 'Centres d’intérêt', sectionLineColor: 'Couleur des séparateurs', separatorColor: 'Couleur des séparateurs', verticalSeparator: 'Séparateur vertical', hideVerticalSeparator: 'Séparateur vertical', certifications: 'Certifications', photoUrl: 'Photo',
}

export function teraDocCvValidationError(error: unknown): { error: string; fieldErrors?: Record<string, string> } {
  if (!(error instanceof Error)) return { error: 'Données du CV invalides. Vérifiez les champs et leur format.' }
  if (error.message === 'teradoc_template_invalid') return { error: 'Modèle de CV invalide.' }
  if (error.message === 'teradoc_cv_phone_invalid') return { error: 'Le numéro de téléphone est invalide. Utilisez uniquement des chiffres et un indicatif facultatif (ex. +241 06000000).', fieldErrors: { phone: 'Saisissez un numéro de téléphone valide.' } }
  if (error.message === 'teradoc_cv_email_invalid') return { error: 'L’adresse e-mail est invalide.', fieldErrors: { email: 'Renseignez une adresse e-mail valide.' } }
  const match = /^teradoc_cv_field_invalid:([a-zA-Z]+)$/.exec(error.message)
  const label = match && FIELD_LABELS[match[1]]
  if (match && label) return { error: `Le champ « ${label} » contient une valeur invalide.`, fieldErrors: { [match[1]]: `Vérifiez le champ ${label}.` } }
  return { error: 'Données du CV invalides. Vérifiez les champs et leur format.' }
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) throw new Error('teradoc_cv_invalid')
  return value as Record<string, unknown>
}
function text(value: unknown, max: number, required = false, field = 'field') {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new Error(`teradoc_cv_field_invalid:${field}`)
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) throw new Error(`teradoc_cv_field_invalid:${field}`)
  if (typeof value === 'string' && value.length > 0 && !value.trim()) throw new Error(`teradoc_cv_field_invalid:${field}`)
  return value.trim()
}
function date(value: unknown, optional = false, field = 'date') {
  if (optional && (value === undefined || value === '')) return ''
  const result = text(value, 7, true, field)
  if (!DATE.test(result)) throw new Error(`teradoc_cv_field_invalid:${field}`)
  return result
}
function birthDate(value: unknown) {
  if (value === undefined || value === '') return undefined
  const result = text(value, 10, true, 'dateOfBirth')
  const match = /^(\d{4})-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?$/.exec(result)
  if (!match) throw new Error('teradoc_cv_field_invalid:dateOfBirth')
  const year = Number(match[1])
  if (year < 1) throw new Error('teradoc_cv_field_invalid:dateOfBirth')
  if (match[3]) {
    const month = Number(match[2]); const day = Number(match[3])
    const daysInMonth = [31, year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
    if (day > daysInMonth) throw new Error('teradoc_cv_field_invalid:dateOfBirth')
  }
  return result
}
function optionalUrl(value: unknown, field: string) {
  if (value === undefined || value === '') return undefined
  const result = text(value, MAX.url, false, field)
  if (!URL_PROTOCOL.test(result)) throw new Error(`teradoc_cv_field_invalid:${field}`)
  return result
}
function list(value: unknown, limit: number, itemMax: number, required = false, field = 'list'): string[] {
  if (!Array.isArray(value) || value.length > limit || (required && value.length === 0)) throw new Error(`teradoc_cv_field_invalid:${field}`)
  return value.map(item => text(item, itemMax, true, field))
}

export function sanitizeTeraDocCv(input: unknown): TeraDocCv {
  const source = record(input)
  if (Object.keys(source).length > ALLOWED_KEYS.length || Object.keys(source).some(key => !ALLOWED_KEYS.includes(key as typeof ALLOWED_KEYS[number]))) throw new Error('teradoc_cv_invalid')
  const template = findTeraDocTemplate(source.templateId)
  if (!template) throw new Error('teradoc_template_invalid')
  const dateOfBirth = birthDate(source.dateOfBirth)
  const experience = Array.isArray(source.experience) && source.experience.length <= MAX.items ? source.experience.map(value => {
    const item = record(value)
    if (Object.keys(item).some(key => !['role', 'company', 'location', 'startDate', 'endDate', 'description'].includes(key))) throw new Error('teradoc_cv_invalid')
    const startDate = date(item.startDate, false, 'startDate')
    const endDate = date(item.endDate, true, 'endDate')
    if (endDate && endDate < startDate) throw new Error('teradoc_cv_field_invalid:endDate')
    return { role: text(item.role, MAX.short, true, 'role'), company: text(item.company, MAX.short, true, 'company'), location: text(item.location ?? '', MAX.short, false, 'location'), startDate, endDate: endDate || undefined, description: text(item.description, MAX.long, true, 'description') }
  }) : (() => { throw new Error('teradoc_cv_field_invalid:experience') })()
  const education = Array.isArray(source.education) && source.education.length <= MAX.items ? source.education.map(value => {
    const item = record(value)
    if (Object.keys(item).some(key => !['degree', 'institution', 'location', 'startDate', 'endDate', 'description'].includes(key))) throw new Error('teradoc_cv_invalid')
    return { degree: text(item.degree, MAX.short, true, 'degree'), institution: text(item.institution ?? '', MAX.short, false, 'institution'), location: text(item.location ?? '', MAX.short, false, 'location'), startDate: date(item.startDate, true, 'educationStartDate') || undefined, endDate: date(item.endDate, true, 'educationEndDate') || undefined, description: text(item.description ?? '', MAX.long, false, 'educationDescription') || undefined }
  }) : (() => { throw new Error('teradoc_cv_field_invalid:education') })()
  const languages = Array.isArray(source.languages) && source.languages.length <= MAX.items ? source.languages.map(value => { const item = record(value); if (Object.keys(item).some(key => !['language', 'level'].includes(key))) throw new Error('teradoc_cv_invalid'); return { language: text(item.language, MAX.short, true, 'language'), level: text(item.level, MAX.short, true, 'languageLevel') } }) : (() => { throw new Error('teradoc_cv_field_invalid:languages') })()
  const interests = source.interests === undefined ? [] : list(source.interests, MAX.items, MAX.short, false, 'interests')
  const rawSettings = source.displaySettings === undefined ? {} : record(source.displaySettings)
  if (Object.keys(rawSettings).some(key => !['sectionLineColor', 'verticalSeparator', 'sectionStyles', 'nameStyle', 'headlineStyle', 'sectionTitleStyle', 'leftSectionTitleStyle', 'rightSectionTitleStyle', 'rightSubtitleStyle', 'sidebarBackground', 'leftColumnBorderColor', 'rightColumnBorderColor'].includes(key))) throw new Error('teradoc_cv_invalid')
  if (source.hideVerticalSeparator !== undefined && typeof source.hideVerticalSeparator !== 'boolean') throw new Error('teradoc_cv_field_invalid:hideVerticalSeparator')
  const hasNestedLineColor = Object.hasOwn(rawSettings, 'sectionLineColor')
  const rawLineColor = hasNestedLineColor ? rawSettings.sectionLineColor : source.separatorColor
  let sectionLineColor: string | undefined
  if (rawLineColor !== undefined && rawLineColor !== '') {
    sectionLineColor = text(rawLineColor, 7, true, hasNestedLineColor ? 'sectionLineColor' : 'separatorColor')
    if (!/^#[0-9a-f]{6}$/i.test(sectionLineColor)) throw new Error(`teradoc_cv_field_invalid:${hasNestedLineColor ? 'sectionLineColor' : 'separatorColor'}`)
    sectionLineColor = sectionLineColor.toUpperCase()
  }
  const rawVerticalSeparator = Object.hasOwn(rawSettings, 'verticalSeparator')
    ? rawSettings.verticalSeparator
    : (source.hideVerticalSeparator === undefined ? undefined : !source.hideVerticalSeparator)
  if (rawVerticalSeparator !== undefined && typeof rawVerticalSeparator !== 'boolean') throw new Error('teradoc_cv_field_invalid:verticalSeparator')
  const separatorColor = sectionLineColor
  const hideVerticalSeparator = rawVerticalSeparator === undefined ? undefined : !rawVerticalSeparator
  const rawStyles = rawSettings.sectionStyles === undefined ? {} : record(rawSettings.sectionStyles)
  const sectionStyles: TeraDocDisplaySettings['sectionStyles'] = {}
  const sections: TeraDocSection[] = ['contact', 'summary', 'experience', 'education', 'skills', 'interests', 'languages', 'certifications']
  const fonts: TeraDocFontFamily[] = ['helvetica', 'times', 'courier']
  const parseStyle = (value: unknown, field: string): TeraDocSectionStyle => {
    const style = record(value)
    const isStyleKey = ['textColor', 'fontFamily', 'fontSize', 'borderColor', 'bold']
    if (Object.keys(style).some(key => !isStyleKey.includes(key))) throw new Error('teradoc_cv_invalid')
    const parsed: TeraDocSectionStyle = {}
    for (const key of ['textColor', 'borderColor'] as const) if (style[key] !== undefined) { const color = text(style[key], 7, true, key); if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error(`teradoc_cv_field_invalid:${key}`); parsed[key] = color.toUpperCase() }
    if (style.fontFamily !== undefined && (typeof style.fontFamily !== 'string' || !fonts.includes(style.fontFamily as TeraDocFontFamily))) throw new Error('teradoc_cv_field_invalid:fontFamily')
    if (style.fontFamily !== undefined) parsed.fontFamily = style.fontFamily as TeraDocFontFamily
    if (style.fontSize !== undefined && (typeof style.fontSize !== 'number' || !Number.isInteger(style.fontSize) || style.fontSize < 9 || style.fontSize > 30)) throw new Error('teradoc_cv_field_invalid:fontSize')
    if (style.fontSize !== undefined) parsed.fontSize = style.fontSize
    if (style.bold !== undefined && typeof style.bold !== 'boolean') throw new Error(`teradoc_cv_field_invalid:bold`)
    if (style.bold !== undefined) parsed.bold = style.bold
    return parsed
  }
  for (const section of sections) {
    if (rawStyles[section] === undefined) continue
    sectionStyles[section] = parseStyle(rawStyles[section], section)
  }
  const specialStyles: TeraDocDisplaySettings = {}
  for (const key of ['nameStyle', 'headlineStyle', 'sectionTitleStyle', 'leftSectionTitleStyle', 'rightSectionTitleStyle', 'rightSubtitleStyle'] as const) if (rawSettings[key] !== undefined) specialStyles[key] = parseStyle(rawSettings[key], key)
  if (rawSettings.sidebarBackground !== undefined) { const color = text(rawSettings.sidebarBackground, 7, true, 'sidebarBackground'); if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error('teradoc_cv_field_invalid:sidebarBackground'); specialStyles.sidebarBackground = color.toUpperCase() }
  for (const key of ['leftColumnBorderColor', 'rightColumnBorderColor'] as const) if (rawSettings[key] !== undefined) { const color = text(rawSettings[key], 7, true, key); if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error(`teradoc_cv_field_invalid:${key}`); specialStyles[key] = color.toUpperCase() }
  const rawSkills = Array.isArray(source.skills) && source.skills.length <= MAX.skills ? source.skills.filter(item => typeof item === 'string' && item.trim() !== '') : (() => { throw new Error('teradoc_cv_field_invalid:skills') })()
  const skills = rawSkills.map(item => text(item, MAX.short, true, 'skills'))
  if (!skills.length) throw new Error('teradoc_cv_field_invalid:skills')
  return {
    templateId: template.id, fullName: text(source.fullName, MAX.name, true, 'fullName'), headline: text(source.headline, MAX.short, true, 'headline'),
    email: (() => { const value = text(source.email, MAX.short, true, 'email'); if (!EMAIL.test(value)) throw new Error('teradoc_cv_email_invalid'); return value })(),
    phone: (() => { const value = text(source.phone, MAX.short, true, 'phone'); if (!isValidTeraDocPhone(value)) throw new Error('teradoc_cv_phone_invalid'); return value })(),
    location: text(source.location, MAX.short, true, 'location'), dateOfBirth, website: optionalUrl(source.website, 'website'), linkedin: optionalUrl(source.linkedin, 'linkedin'),
    summary: text(source.summary, MAX.long, true, 'summary'), experience, education, skills, languages, interests, separatorColor, hideVerticalSeparator,
    displaySettings: Object.keys(sectionStyles).length || sectionLineColor || rawVerticalSeparator !== undefined || Object.keys(specialStyles).length ? { sectionLineColor, verticalSeparator: rawVerticalSeparator, sectionStyles, ...specialStyles } : undefined,
    certifications: list(source.certifications, MAX.items, MAX.short, false, 'certifications'), photoUrl: optionalUrl(source.photoUrl, 'photoUrl'),
  }
}
