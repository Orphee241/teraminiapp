import crypto from 'node:crypto'

const contextTtlSeconds = 600

export function createMichelleUserContext(userId: string, secret: string, now = Date.now()) {
  const payload = `${userId}.${Math.floor(now / 1000)}`
  return `${payload}.${crypto.createHmac('sha256', secret).update(payload).digest('hex')}`
}

export function verifyMichelleUserContext(token: string, secret: string, now = Date.now()) {
  if (!secret) return null
  const [userId, timestamp, signature] = token.split('.')
  if (!/^\d+$/.test(userId || '') || !/^\d+$/.test(timestamp || '') || !/^[a-f0-9]{64}$/.test(signature || '')) return null
  if (Math.abs(now / 1000 - Number(timestamp)) > contextTtlSeconds) return null
  const payload = `${userId}.${timestamp}`
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex')
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) return null
  return userId
}

export const MICHELLE_TOOL_CATALOG = [
  { name: 'documents.create', description: 'Créer un devis ou une facture après confirmation explicite.', mutating: true },
  { name: 'documents.prepare', description: 'Préparer un devis ou une facture avant confirmation.', mutating: false },
  { name: 'documents.list', description: 'Lister les devis et factures de l’utilisateur.', mutating: false },
  { name: 'documents.get', description: 'Lire un devis ou une facture de l’utilisateur.', mutating: false },
  { name: 'documents.cancel', description: 'Annuler un document appartenant à l’utilisateur après confirmation explicite.', mutating: true },
  { name: 'billing.payments.list', description: 'Lire l’historique des paiements de l’utilisateur.', mutating: false },
  { name: 'billing.payment.get', description: 'Lire le statut d’un paiement de l’utilisateur.', mutating: false },
  { name: 'billing.credits.get', description: 'Lire le nombre de crédits de documents disponibles.', mutating: false },
  { name: 'profile.get', description: 'Lire le profil de l’utilisateur.', mutating: false },
  { name: 'profile.update', description: 'Mettre à jour les informations du profil de l’utilisateur.', mutating: true },
  { name: 'teradoc.list_cv', description: 'Lister les CV de l’utilisateur.', mutating: false },
  { name: 'teradoc.get_cv', description: 'Lire un CV de l’utilisateur.', mutating: false },
  { name: 'teradoc.create_cv_draft', description: 'Créer un brouillon de CV validé.', mutating: true },
  { name: 'teradoc.update_cv_draft', description: 'Mettre à jour un brouillon de CV validé.', mutating: true },
] as const

export type MichelleToolName = typeof MICHELLE_TOOL_CATALOG[number]['name']
export type MichelleToolRequest = { requestId: string; tool: MichelleToolName; arguments: Record<string, unknown>; userContext: string }
export type MichelleToolResponse = { requestId: string; ok: true; result: unknown } | { requestId: string; ok: false; error: string; code: string }

export function getMichelleTool(name: string) {
  return MICHELLE_TOOL_CATALOG.find(tool => tool.name === name) || null
}
