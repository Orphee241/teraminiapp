import { invoiceOwnerHeaders } from '../../../lib/invoice-owner-signature'
import { sanitizeDocumentRequest } from '../../../lib/document-request'
import { configuredServiceUrl, requestTimeout } from '../../../lib/external-service'

function base() { return configuredServiceUrl(process.env.INVOICE_API_URL) }
function key() { return process.env.INVOICE_API_KEY || '' }

async function call(owner: string, path: string) {
  const service = base()
  if (!service || !key()) throw new Error('documents_service_unconfigured')
  const headers = invoiceOwnerHeaders(owner, 'GET', path)
  const response = await fetch(`${service}${path}`, { headers: { 'x-api-key': key(), ...headers }, cache: 'no-store', signal: requestTimeout(10_000) })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`documents_service_${response.status}`)
  return payload
}

export function listDocumentsForMichelle(owner: string, filters: { type?: string; status?: string; search?: string } = {}) {
  const params = new URLSearchParams({ owner_telegram_id: owner, document_type: filters.type || '', status_filter: filters.status || '', search: filters.search || '' })
  return call(owner, `/v1/documents?${params.toString()}`)
}

export function getDocumentForMichelle(owner: string, id: string) {
  if (!/^\d{1,18}$/.test(id)) throw new Error('document_id_invalid')
  return call(owner, `/v1/documents/${id}?owner_telegram_id=${encodeURIComponent(owner)}`)
}

export function prepareMichelleDocument(input: unknown): { ok: true; confirmationRequired: true; payload: Record<string, unknown>; summary: { type: string; itemCount: number; total: number } } | { ok: false; code: 'INVALID_ARGUMENTS'; error: string } {
  try {
    const payload = sanitizeDocumentRequest(input)
    const items = payload.items as Array<{ quantity: number; unit_price: number }>
    return { ok: true, confirmationRequired: true, payload, summary: { type: String(payload.document_type), itemCount: items.length, total: items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0) } }
  } catch {
    return { ok: false, code: 'INVALID_ARGUMENTS', error: 'Données du document invalides.' }
  }
}
