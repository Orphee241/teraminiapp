import crypto from 'node:crypto'
import { createCvDraft, getCvDocument, listCvDocuments, updateCvDraft } from '../../teradoc/server/repository'
import { getMichelleTool, type MichelleToolRequest, type MichelleToolResponse } from './contracts'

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

export async function executeMichelleTool(request: MichelleToolRequest): Promise<MichelleToolResponse> {
  const definition = getMichelleTool(request.tool)
  if (!definition) return { requestId: request.requestId, ok: false, code: 'UNKNOWN_TOOL', error: 'Outil Michelle inconnu.' }
  if (!request.requestId || request.requestId.length > 100 || !/^\d+$/.test(request.userId)) return { requestId: request.requestId || '', ok: false, code: 'INVALID_REQUEST', error: 'Requête outil invalide.' }
  if ('confirmationRequired' in definition && definition.confirmationRequired && (!request.confirmation?.confirmed || !request.confirmation.token)) return { requestId: request.requestId, ok: false, code: 'CONFIRMATION_REQUIRED', confirmationRequired: true, error: 'Confirmation explicite requise.' }
  try {
    if (request.tool === 'teradoc.list_cv') return { requestId: request.requestId, ok: true, result: await listCvDocuments(request.userId) }
    if (request.tool === 'teradoc.get_cv') {
      const id = stringArgument(request.arguments, 'id')
      if (!id) return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Identifiant de CV invalide.' }
      const result = await getCvDocument(request.userId, id)
      return result ? { requestId: request.requestId, ok: true, result } : { requestId: request.requestId, ok: false, code: 'NOT_FOUND', error: 'CV introuvable.' }
    }
    if (request.tool === 'teradoc.create_cv_draft') return { requestId: request.requestId, ok: true, result: await createCvDraft(request.userId, request.arguments.payload) }
    if (request.tool === 'teradoc.update_cv_draft') {
      const id = stringArgument(request.arguments, 'id'); if (!id) return { requestId: request.requestId, ok: false, code: 'INVALID_ARGUMENTS', error: 'Identifiant de CV invalide.' }
      const result = await updateCvDraft(request.userId, id, request.arguments.payload)
      return result ? { requestId: request.requestId, ok: true, result } : { requestId: request.requestId, ok: false, code: 'NOT_FOUND', error: 'CV introuvable.' }
    }
    return { requestId: request.requestId, ok: false, code: 'UNIMPLEMENTED_TOOL', error: 'Outil non disponible.' }
  } catch (error) {
    console.error('michelle_tool_execution_failed', { tool: request.tool, errorType: error instanceof Error ? error.name : 'unknown' })
    return { requestId: request.requestId, ok: false, code: 'TOOL_FAILED', error: 'Action momentanément indisponible.' }
  }
}
