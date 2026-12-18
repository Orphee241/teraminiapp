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

const partySchema = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Nom ou raison sociale.' },
    company: { type: 'string' },
    address: { type: 'string' },
    phone: { type: 'string' },
    tax_id: { type: 'string', description: 'NIF.' },
    rccm: { type: 'string' },
  },
  additionalProperties: false,
}

const documentPayloadSchema = {
  type: 'object',
  properties: {
    document_type: { type: 'string', enum: ['devis', 'facture'] },
    issue_date: { type: 'string' },
    number: { type: 'string' },
    service_title: { type: 'string' },
    service_type: { type: 'string', enum: ['Prestation', 'Vente', 'Prestation + Vente'], description: 'Type d’objet : Prestation, Vente ou Prestation + Vente. Obligatoire pour tout document.' },
    reference: { type: 'string' },
    issuer: partySchema,
    client: partySchema,
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          designation: { type: 'string' },
          quantity: { type: 'integer', minimum: 1 },
          unit_price: { type: 'integer', minimum: 1 },
        },
        required: ['designation', 'quantity', 'unit_price'],
        additionalProperties: false,
      },
    },
    tax_enabled: { type: 'boolean' },
    tax_rate: { type: 'number' },
    logo_enabled: { type: 'boolean' },
    idempotency_key: { type: 'string' },
    currency: { type: 'string' },
  },
  required: ['document_type', 'items'],
  additionalProperties: false,
}

const documentCreateParameters = {
  type: 'object',
  properties: {
    payload: documentPayloadSchema,
    confirmed: { type: 'boolean', description: 'Doit être true uniquement après confirmation explicite du client.' },
  },
  required: ['payload', 'confirmed'],
  additionalProperties: false,
}

export const MICHELLE_TOOL_CATALOG = [
  {
    name: 'documents.create',
    description: 'Créer un devis ou une facture après confirmation explicite. Le payload doit respecter exactement le schéma (document_type, client, items avec designation/quantity/unit_price).',
    mutating: true,
    parameters: documentCreateParameters,
  },
  {
    name: 'documents.prepare',
    description: 'Préparer un devis ou une facture avant confirmation, avec le même payload que documents.create.',
    mutating: false,
    parameters: {
      type: 'object',
      properties: { payload: documentPayloadSchema },
      required: ['payload'],
      additionalProperties: false,
    },
  },
  {
    name: 'documents.update',
    description: 'Modifier un devis ou une facture existant (même numéro, ligne ajoutée ou modifiée) après confirmation explicite. Fournir id (identifiant ou numéro) et payload avec au moins document_type et items ; le reste du document est conservé.',
    mutating: true,
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Identifiant ou numéro du document (ex. DEV-20261218-0005).' }, payload: documentPayloadSchema, confirmed: { type: 'boolean', description: 'Doit être true uniquement après confirmation explicite du client.' } },
      required: ['id', 'payload', 'confirmed'],
      additionalProperties: false,
    },
  },
  { name: 'documents.list', description: 'Lister les devis et factures de l’utilisateur.', mutating: false, parameters: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'documents.get', description: 'Lire un devis ou une facture de l’utilisateur. id = identifiant ou numéro du document.', mutating: false, parameters: { type: 'object', properties: { id: { type: 'string', description: 'Identifiant ou numéro (ex. DEV-20261217-7B6D4C).' } }, required: ['id'], additionalProperties: false } },
  { name: 'documents.send', description: 'Envoyer un devis ou une facture dans la conversation : retourne un lien vers le PDF. Ne mentionne jamais de durée de validité du lien. id = identifiant ou numéro du document.', mutating: false, parameters: { type: 'object', properties: { id: { type: 'string', description: 'Identifiant ou numéro (ex. DEV-20261217-7B6D4C).' } }, required: ['id'], additionalProperties: false } },
  { name: 'documents.cancel', description: 'Annuler un document appartenant à l’utilisateur après confirmation explicite. id = identifiant ou numéro du document (ex. DEV-20261217-7B6D4C).', mutating: true, parameters: { type: 'object', properties: { id: { type: 'string', description: 'Identifiant ou numéro (ex. DEV-20261217-7B6D4C).' }, reason: { type: 'string' }, confirmed: { type: 'boolean' } }, required: ['id', 'reason', 'confirmed'], additionalProperties: false } },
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
