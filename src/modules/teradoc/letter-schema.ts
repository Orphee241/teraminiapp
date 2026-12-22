import { findLetterTemplate, type LetterTemplateId } from './letter-templates'
import { sanitizeSignature, type SignatureData } from '../../lib/signature-strokes'

export type TeradocLetter = {
  templateId: LetterTemplateId
  /** Titre affiché dans la liste des documents */
  title: string
  /** En-tête expéditeur (nom, adresse, téléphone, email — texte libre) */
  sender: string
  /** Destinataire (nom, fonction, organisme, adresse) */
  recipient: string
  /** Ville de rédaction */
  city: string
  /** Ligne « lieu et date » modifiable telle qu'affichée en haut à droite (ex. « Libreville, le 16/12/2026 ») */
  placeDate: string
  /** Objet de la lettre */
  subject: string
  /** Corps de la lettre */
  body: string
  /** Nom inscrit au-dessus de la signature (en bas à droite) */
  signatureName: string
  /** Signature manuscrite (tracé vectoriel) affichée sous le nom, en bas à droite — facultative */
  signature?: SignatureData | null
}

const MAX = { title: 120, sender: 400, recipient: 400, city: 80, placeDate: 160, subject: 200, body: 12_000, signatureName: 80 }

export class LetterValidationError extends Error {
  field: keyof TeradocLetter
  constructor(field: keyof TeradocLetter, message: string) { super(message); this.field = field }
}

// Chaque espace et chaque saut de ligne saisi est un caractère du document :
// on retire uniquement les caractères de contrôle, sans supprimer aucun espace,
// saut de ligne ou ligne vide voulu par l'utilisateur.
const clean = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max) : ''

export function sanitizeTeradocLetter(input: unknown): TeradocLetter {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new LetterValidationError('body', 'Données de la lettre invalides.')
  const source = input as Record<string, unknown>
  const template = findLetterTemplate(typeof source.templateId === 'string' ? source.templateId : '')
  if (!template) throw new LetterValidationError('title', 'Modèle de lettre invalide.')
  const body = clean(source.body, MAX.body)
  if (body.length < 20) throw new LetterValidationError('body', 'Le corps de la lettre est trop court.')
  const subject = clean(source.subject, MAX.subject) || template.subject
  if (subject.length < 3) throw new LetterValidationError('subject', 'Indiquez l’objet de la lettre.')
  const signatureName = clean(source.signatureName, MAX.signatureName) || clean(source.title, MAX.title)
  const letter: TeradocLetter = {
    templateId: template.id,
    title: clean(source.title, MAX.title) || template.name,
    sender: clean(source.sender, MAX.sender),
    recipient: clean(source.recipient, MAX.recipient),
    city: clean(source.city, MAX.city),
    placeDate: clean(source.placeDate, MAX.placeDate),
    subject,
    body,
    signatureName,
  }
  const signature = sanitizeSignature(source.signature)
  if (signature) letter.signature = signature
  return letter
}

export function letterValidationPayload(error: unknown): { error: string; field?: string } {
  if (error instanceof LetterValidationError) return { error: error.message, field: error.field }
  return { error: 'Données de la lettre invalides.' }
}
