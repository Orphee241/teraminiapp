export type TeradocDocumentType =
  | 'cv'
  | 'letter'
  | 'debt-acknowledgment'
  | 'lease'

export type TeradocTemplateOption = {
  id: string
  documentType: TeradocDocumentType
  name: string
  description: string
  available: boolean
  legalNotice: boolean
}

export const TERADOC_DOCUMENT_TYPES: readonly TeradocTemplateOption[] = [
  { id: 'cv-professional', documentType: 'cv', name: 'CV professionnel', description: 'CV A4 avec modèle avec ou sans photo.', available: true, legalNotice: false },
  { id: 'letters', documentType: 'letter', name: 'Lettres', description: 'Lettres de motivation, plaintes et demandes.', available: true, legalNotice: false },
  { id: 'debt-acknowledgment-standard', documentType: 'debt-acknowledgment', name: 'Reconnaissance de dette', description: 'Modèle à compléter et à faire relire.', available: false, legalNotice: true },
  { id: 'lease-standard', documentType: 'lease', name: 'Contrat de bail', description: 'Modèle de bail à relire et adapter.', available: false, legalNotice: true },
]

export function getTeradocOption(id: string) {
  return TERADOC_DOCUMENT_TYPES.find(option => option.id === id) || null
}
