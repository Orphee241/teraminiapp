import { isValidTeraDocPhone } from '../modules/teradoc/cv-schema'

export type TeraDocFormValues = { fullName: string; headline: string; email: string; phone: string; location: string; summary: string; role: string; company: string; startDate: string; endDate?: string; description: string; degree: string; institution: string; skills: string }
export type TeraDocFormErrors = Partial<Record<keyof TeraDocFormValues, string>>

const required = (value: string, message: string, errors: TeraDocFormErrors, key: keyof TeraDocFormValues) => { if (!value.trim()) errors[key] = message }

export function validateExperienceDates(startDate: string, endDate = ''): Pick<TeraDocFormErrors, 'startDate' | 'endDate'> {
  const errors: Pick<TeraDocFormErrors, 'startDate' | 'endDate'> = {}
  const datePattern = /^\d{4}-(0[1-9]|1[0-2])$/
  if (!startDate.trim()) errors.startDate = 'Indiquez la date de début.'
  else if (!datePattern.test(startDate)) errors.startDate = 'Indiquez une date de début valide.'
  if (endDate) {
    if (!datePattern.test(endDate)) errors.endDate = 'Indiquez une date de fin valide.'
    else if (datePattern.test(startDate) && endDate < startDate) errors.endDate = 'La date de fin ne peut pas précéder la date de début.'
  }
  return errors
}

export function validateTeraDocForm(values: TeraDocFormValues): TeraDocFormErrors {
  const errors: TeraDocFormErrors = {}
  required(values.fullName, 'Renseignez votre nom complet.', errors, 'fullName')
  required(values.headline, 'Renseignez votre titre professionnel.', errors, 'headline')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) errors.email = 'Renseignez une adresse email valide.'
  required(values.phone, 'Renseignez votre numéro de téléphone.', errors, 'phone')
  if (values.phone.trim() && !isValidTeraDocPhone(values.phone.trim())) errors.phone = 'Saisissez un numéro de téléphone valide, avec chiffres et indicatif facultatif.'
  required(values.location, 'Renseignez votre ville ou votre pays.', errors, 'location')
  required(values.summary, 'Présentez votre profil en quelques lignes.', errors, 'summary')
  required(values.role, 'Renseignez le poste occupé.', errors, 'role')
  required(values.company, 'Renseignez l’entreprise.', errors, 'company')
  Object.assign(errors, validateExperienceDates(values.startDate, values.endDate))
  required(values.description, 'Décrivez vos principales responsabilités.', errors, 'description')
  required(values.degree, 'Renseignez votre formation.', errors, 'degree')
  if (!values.skills.split(',').map(value => value.trim()).filter(Boolean).length) errors.skills = 'Ajoutez au moins une compétence.'
  return errors
}
