import crypto from 'node:crypto'
import { createCvDraft, getCvDocument, listCvDocuments, updateCvDraft } from '../../teradoc/server/repository'
import { listDocumentsForMichelle, getDocumentForMichelle, prepareMichelleDocument, createMichelleDocument, updateMichelleDocument, cancelMichelleDocument, documentDownloadLinkForMichelle, resolveMichelleDocumentId } from '../../documents/server/repository'
import { availableDocumentCredits, getPayment, listPayments } from '../../billing/server/repository'
import { getProfile, updateProfileFields } from '../../profiles/server/repository'
import { getMichelleTool, type MichelleToolRequest, type MichelleToolResponse, verifyMichelleUserContext } from './contracts'

const maxSkewSeconds = 300

export function verifyMichelleToolSignature(rawBody: string, timestamp: string, signature: string, secret: string, now = Date.now()) {
  if (!secret || !/^\d+$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > maxSkewSeconds || !/^sha256=[a-f0-9]{64}$/.test(signature)) return false
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')}`
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))
}

function stringArgument(args: Record<string, unknown>, key: string) {
  const value = args[key]
  return typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : null
}

export async function executeMichelleTool(request: MichelleToolRequest, userId: string): Promise<MichelleToolResponse> {
  const definition = getMichelleTool(request.tool)
  if (!definition) return { requestId: request.requestId, ok: false, code: 'UNKNOWN_TOOL', error: 'Outil Michelle inconnu.' }
  if (!request.requestId || request.requestId.length > 100 || !/^\d+$/.test(userId)) return { requestId: request.requestId || '', ok: false, code: 'INVALID_REQUEST', error: 'Requête outil invalide.' }
  try {
    if (request.tool === 'documents.create') {
      const confirmed = request.arguments.confirmed === true
      const payload = request.arguments.payload !== undefined ? request.arguments.payload : request.arguments
      const created = await createMichelleDocument(userId, payload, confirmed)
      return created.ok ? { requestId: request.requestId, ok: true, result: created.result } : { requestId: request.requestId, ok: false, code: created.code, error: created.error }
    }
    if (request.tool === 'documents.update') {
      const rawId = stringArgument(request.arguments, 'id')
      if (!rawId) return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Identifiant de document invalide.' }
      const confirmed = request.arguments.confirmed === true
      const payload = request.arguments.payload !== undefined ? request.arguments.payload : request.arguments
      const updated = await updateMichelleDocument(userId, rawId, payload, confirmed)
      return updated.ok ? { requestId: request.requestId, ok: true, result: updated.result } : { requestId: request.requestId, ok: false, code: updated.code, error: updated.error }
    }
    if (request.tool === 'documents.prepare') {
      const payload = request.arguments.payload !== undefined ? request.arguments.payload : request.arguments
      const prepared = prepareMichelleDocument(payload)
      return prepared.ok ? { requestId: request.requestId, ok: true, result: prepared } : { requestId: request.requestId, ok: false, code: prepared.code, error: prepared.error }
    }
    if (request.tool === 'documents.list') {
      const filters = request.arguments.filters
      if (filters !== undefined && (!filters || typeof filters !== 'object' || Array.isArray(filters))) return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Filtres de documents invalides.' }
      const value = (filters || {}) as Record<string, unknown>
      const valid = ['type', 'status', 'search']
      if (Object.keys(value).some(key => !valid.includes(key) || typeof value[key] !== 'string' || String(value[key]).length > 100)) return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Filtres de documents invalides.' }
      return { requestId: request.requestId, ok: true, result: await listDocumentsForMichelle(userId, { type: String(value.type || ''), status: String(value.status || ''), search: String(value.search || '') }) }
    }
    if (request.tool === 'documents.get') {
      const rawId = stringArgument(request.arguments, 'id')
      const id = rawId ? await resolveMichelleDocumentId(userId, rawId).catch(() => '') : ''
      if (!id) return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Identifiant de document invalide.' }
      try { return { requestId: request.requestId, ok: true, result: await getDocumentForMichelle(userId, id) } } catch (error) { if (error instanceof Error && error.message === 'document_id_invalid') return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Identifiant de document invalide.' }; throw error }
    }
    if (request.tool === 'documents.send') {
      const rawId = stringArgument(request.arguments, 'id')
      const id = rawId ? await resolveMichelleDocumentId(userId, rawId).catch(() => '') : ''
      if (!id) return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Identifiant de document invalide.' }
      try { return { requestId: request.requestId, ok: true, result: documentDownloadLinkForMichelle(userId, id) } } catch (error) { if (error instanceof Error && error.message === 'document_id_invalid') return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Identifiant de document invalide.' }; throw error }
    }
    if (request.tool === 'documents.cancel') {
      const rawId = stringArgument(request.arguments, 'id')
      const id = rawId ? await resolveMichelleDocumentId(userId, rawId).catch(() => '') : ''
      const reason = stringArgument(request.arguments, 'reason')
      if (!id || !reason || reason.length > 1000) return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Identifiant ou motif d’annulation invalide.' }
      if (request.arguments.confirmed !== true) return { requestId: request.requestId, ok: false, code: 'CONFIRMATION_REQUIRED', error: 'Confirmation explicite requise.' }
      const cancelled = await cancelMichelleDocument(userId, id, reason, true)
      return cancelled.ok ? { requestId: request.requestId, ok: true, result: cancelled.result } : { requestId: request.requestId, ok: false, code: cancelled.code, error: cancelled.error }
    }
    if (request.tool === 'billing.payments.list') return { requestId: request.requestId, ok: true, result: await listPayments(userId) }
    if (request.tool === 'billing.credits.get') return { requestId: request.requestId, ok: true, result: { document_credits: await availableDocumentCredits(userId) } }
    if (request.tool === 'billing.payment.get') {
      const depositId = stringArgument(request.arguments, 'depositId')
      if (!depositId || !/^[A-Za-z0-9_-]{1,100}$/.test(depositId)) return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Identifiant de paiement invalide.' }
      const payment = await getPayment(userId, depositId)
      return payment ? { requestId: request.requestId, ok: true, result: payment } : { requestId: request.requestId, ok: false, code: 'NOT_FOUND', error: 'Paiement introuvable.' }
    }
    if (request.tool === 'profile.get') return { requestId: request.requestId, ok: true, result: await getProfile(userId) }
    if (request.tool === 'profile.update') {
      const fields = request.arguments.fields as Record<string, unknown>
      if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Champs de profil invalides.' }
      const allowed = ['company_name', 'phone', 'address', 'nif', 'rccm', 'brand_color']
      const keys = Object.keys(fields)
      if (keys.some(key => !allowed.includes(key)) || keys.some(key => typeof fields[key] !== 'string' || String(fields[key]).length > 500)) return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Champs de profil invalides.' }
      const sanitized = Object.fromEntries(keys.map(key => [key, String(fields[key])]))
      return { requestId: request.requestId, ok: true, result: await updateProfileFields(userId, sanitized) }
    }
    if (request.tool === 'teradoc.list_cv') return { requestId: request.requestId, ok: true, result: await listCvDocuments(userId) }
    if (request.tool === 'teradoc.get_cv') {
      const id = stringArgument(request.arguments, 'id')
      if (!id) return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Identifiant de CV invalide.' }
      const result = await getCvDocument(userId, id)
      return result ? { requestId: request.requestId, ok: true, result } : { requestId: request.requestId, ok: false, code: 'NOT_FOUND', error: 'CV introuvable.' }
    }
    if (request.tool === 'teradoc.create_cv_draft') return { requestId: request.requestId, ok: true, result: await createCvDraft(userId, request.arguments.payload) }
    if (request.tool === 'teradoc.update_cv_draft') {
      const id = stringArgument(request.arguments, 'id'); if (!id) return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Identifiant de CV invalide.' }
      const result = await updateCvDraft(userId, id, request.arguments.payload)
      return result ? { requestId: request.requestId, ok: true, result } : { requestId: request.requestId, ok: false, code: 'NOT_FOUND', error: 'CV introuvable.' }
    }
    return { requestId: request.requestId, ok: false, code: 'UNIMPLEMENTED_TOOL', error: 'Outil non disponible.' }
  } catch (error) {
    console.error('michelle_tool_execution_failed', { tool: request.tool, errorType: error instanceof Error ? error.name : 'unknown' })
    return { requestId: request.requestId, ok: false, code: 'TOOL_FAILED', error: 'Action momentanément indisponible.' }
  }
}
