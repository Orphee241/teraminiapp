import crypto from 'node:crypto'
import { invoiceActorHeaders, invoiceOwnerHeaders } from '../../../lib/invoice-owner-signature'
import { sanitizeDocumentRequest } from '../../../lib/document-request'
import { getProfile } from '../../profiles/server/repository'
import { availableDocumentCredits, reserveDocumentCredit, refundDocumentCredit } from '../../billing/server/repository'
import { DAILY_FREE_DOCUMENT_LIMITS } from '../billing-policy'
import { getUserRole, recordAuditEvent } from '../../administration/server/repository'
import { notificationRecipientsForOwner } from '../../teams/server/repository'
import { enqueueTelegramNotificationForRecipients } from '../../notifications/server/repository'
import { configuredServiceUrl, requestTimeout } from '../../../lib/external-service'
import { query } from '../../shared/server/database'

const librevilleDay = (value: Date | string) => { const date = typeof value === 'string' ? new Date(value) : value; const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Libreville', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date); return `${parts.find(part => part.type === 'year')?.value}-${parts.find(part => part.type === 'month')?.value}-${parts.find(part => part.type === 'day')?.value}` }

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

export async function cancelMichelleDocument(owner: string, id: string, reason: string, confirmed: boolean) {
  if (!confirmed) return { ok: false as const, code: 'CONFIRMATION_REQUIRED' as const, error: 'Confirmation explicite requise.' }
  if (!/^\d{1,18}$/.test(id) || !reason.trim() || reason.length > 1000) return { ok: false as const, code: 'INVALID_ARGUMENTS' as const, error: 'Identifiant ou motif d’annulation invalide.' }
  const service = base()
  if (!service || !key()) return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const, error: 'Service de documents momentanément indisponible.' }
  const path = `/v1/documents/${id}/cancel?owner_telegram_id=${encodeURIComponent(owner)}`
  const bodyText = JSON.stringify({ reason: reason.trim() })
  const response = await fetch(`${service}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key(), ...invoiceOwnerHeaders(owner, 'POST', path, bodyText), ...invoiceActorHeaders(owner, owner, 'POST', path, bodyText) }, body: bodyText, cache: 'no-store', signal: requestTimeout(10_000) })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) return { ok: false as const, code: response.status === 404 ? 'NOT_FOUND' as const : 'CANCEL_REJECTED' as const, error: `Annulation impossible (${response.status}).` }
  const cancelled = await fetch(`${service}/v1/documents/${id}?owner_telegram_id=${encodeURIComponent(owner)}`, { headers: { 'x-api-key': key(), ...invoiceOwnerHeaders(owner, 'GET', `/v1/documents/${id}?owner_telegram_id=${encodeURIComponent(owner)}`) }, cache: 'no-store', signal: requestTimeout(5_000) }).then(value => value.ok ? value.json() : null).catch(() => null)
  await recordAuditEvent({ actorId: owner, actorRole: 'staff', action: 'document.cancel', targetType: 'document', targetId: id, reason: reason.trim(), metadata: { source: 'michelle', document_type: String(cancelled?.type_document || ''), document_number: String(cancelled?.numero || '') } }).catch(() => undefined)
  return { ok: true as const, result: payload }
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

export async function createMichelleDocument(owner: string, input: unknown, confirmed: boolean) {
  if (!confirmed) return { ok: false as const, code: 'CONFIRMATION_REQUIRED' as const, error: 'Confirmation explicite requise.' }
  const prepared = prepareMichelleDocument(input)
  if (!prepared.ok) return prepared
  if (typeof prepared.payload.idempotency_key !== 'string' || !prepared.payload.idempotency_key) prepared.payload.idempotency_key = `michelle-${owner}-${crypto.randomUUID()}`
  if (!prepared.payload.issuer) {
    const profile = await getProfile(owner).catch(() => null)
    const profileCompany = String(profile?.company_name || '').trim()
    const fallbackName = [profile?.first_name, profile?.last_name].map(value => String(value || '').trim()).filter(Boolean).join(' ').trim()
    if (profileCompany || fallbackName) {
      prepared.payload.issuer = {
        name: profileCompany || fallbackName,
        company: profileCompany,
        address: String(profile?.address || ''),
        phone: String(profile?.phone || ''),
        tax_id: String(profile?.nif || ''),
        rccm: String(profile?.rccm || ''),
      }
    }
  }
  if (!prepared.payload.issuer || !String((prepared.payload.issuer as Record<string, unknown>).name || '').trim()) {
    return { ok: false as const, code: 'ISSUER_REQUIRED' as const, error: 'Complétez le nom de votre entreprise dans Mon compte pour générer un document.' }
  }
  const service = base()
  if (!service || !key()) return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const, error: 'Service de documents momentanément indisponible.' }
  const type = String(prepared.payload.document_type) as 'devis' | 'facture'
  const role = await getUserRole(owner).catch(() => null)
  const internalIds = (process.env.TERAMINI_ADMIN_TELEGRAM_IDS || '').split(',').map(value => value.trim()).filter(Boolean)
  const internal = internalIds.includes(owner) || ['admin', 'manager', 'operator', 'supervisor'].includes(String(role))
  let reserved = false
  if (!internal) {
    const existing = await listDocumentsForMichelle(owner, { type }) as { documents?: Array<{ created_at?: string }> }
    const today = librevilleDay(new Date())
    const used = Array.isArray(existing.documents) ? existing.documents.filter(item => librevilleDay(String(item.created_at || '')) === today).length : 0
    if (used >= DAILY_FREE_DOCUMENT_LIMITS[type]) {
      if (await availableDocumentCredits(owner) < 1 || !(reserved = await reserveDocumentCredit(owner))) return { ok: false as const, code: 'DOCUMENT_PACK_REQUIRED' as const, error: `Votre génération gratuite de ${type} est déjà utilisée aujourd’hui.` }
    }
  }
  const bodyText = JSON.stringify({ ...prepared.payload, idempotency_key: prepared.payload.idempotency_key || `michelle-${owner}-${crypto.randomUUID()}`, owner_telegram_id: owner })
  const path = '/v1/documents'
  const headers = invoiceOwnerHeaders(owner, 'POST', path, bodyText)
  const response = await fetch(`${service}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key(), ...headers }, body: bodyText, cache: 'no-store', signal: requestTimeout(30_000) })
  const payload = await response.json().catch(() => ({}))
  if (response.ok) {
    const generated = payload as { id?: number | string; numero?: string }
    if (generated.id != null) {
      await recordAuditEvent({ actorId: owner, actorRole: internal ? 'staff' : 'client', action: 'document.create', targetType: 'document', targetId: String(generated.id), metadata: { document_type: type, source: 'michelle' } }).catch(() => undefined)
      void notificationRecipientsForOwner(owner).then(recipients => enqueueTelegramNotificationForRecipients({ eventType: 'document.generated', entityType: 'document', entityId: String(generated.id), idempotencyKey: `document.generated:${String(generated.id)}`, title: `${type === 'devis' ? 'Devis' : 'Facture'} généré`, body: `${type === 'devis' ? 'Un devis' : 'Une facture'}${generated.numero ? ` ${generated.numero}` : ''} a été généré dans Terainterface.`, appUrl: process.env.MINIAPP_PUBLIC_URL || 'https://t.me/Terainterface_bot?startapp' }, recipients)).catch(() => undefined)
    }
    return { ok: true as const, result: payload }
  }
  return reserved ? await refundDocumentCredit(owner).then(() => ({ ok: false as const, code: response.status >= 500 ? 'SERVICE_UNAVAILABLE' as const : 'DOCUMENT_REJECTED' as const, error: 'Création du document impossible.' })) : { ok: false as const, code: response.status >= 500 ? 'SERVICE_UNAVAILABLE' as const : 'DOCUMENT_REJECTED' as const, error: 'Création du document impossible.' }
}

export async function updateMichelleDocument(owner: string, reference: string, input: unknown, confirmed: boolean) {
  if (!confirmed) return { ok: false as const, code: 'CONFIRMATION_REQUIRED' as const, error: 'Confirmation explicite requise.' }
  const id = await resolveMichelleDocumentId(owner, String(reference || '')).catch(() => '')
  if (!id) return { ok: false as const, code: 'NOT_FOUND' as const, error: 'Document introuvable.' }
  const prepared = prepareMichelleDocument(input)
  if (!prepared.ok) return prepared
  const service = base()
  if (!service || !key()) return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const, error: 'Service de documents momentanément indisponible.' }
  const current = await call(owner, `/v1/documents/${id}?owner_telegram_id=${encodeURIComponent(owner)}`).catch(() => null) as Record<string, unknown> | null
  if (!current) return { ok: false as const, code: 'NOT_FOUND' as const, error: 'Document introuvable.' }
  if (String(current.statut || '') === 'annule' || String(current.type_document || '') === 'avoir') return { ok: false as const, code: 'DOCUMENT_REJECTED' as const, error: 'Ce document ne peut pas être modifié.' }
  let snapshot: Record<string, unknown> = {}
  try { snapshot = JSON.parse(String(current.notes || '{}')) as Record<string, unknown> } catch { snapshot = {} }
  if (!prepared.payload.issuer) {
    if (snapshot.issuer && typeof snapshot.issuer === 'object') prepared.payload.issuer = snapshot.issuer
    else {
      const profile = await getProfile(owner).catch(() => null)
      const profileCompany = String(profile?.company_name || '').trim()
      const fallbackName = [profile?.first_name, profile?.last_name].map(value => String(value || '').trim()).filter(Boolean).join(' ').trim()
      if (profileCompany || fallbackName) prepared.payload.issuer = { name: profileCompany || fallbackName, company: profileCompany, address: String(profile?.address || ''), phone: String(profile?.phone || ''), tax_id: String(profile?.nif || ''), rccm: String(profile?.rccm || '') }
    }
  }
  if (!prepared.payload.issuer || !String((prepared.payload.issuer as Record<string, unknown>).name || '').trim()) {
    return { ok: false as const, code: 'ISSUER_REQUIRED' as const, error: 'Complétez le nom de votre entreprise dans Mon compte pour générer un document.' }
  }
  if (!prepared.payload.client) {
    if (snapshot.client && typeof snapshot.client === 'object') prepared.payload.client = snapshot.client
    else prepared.payload.client = { name: String(current.client_name || 'Client'), address: String(current.client_address || ''), phone: String(current.client_phone || '') }
  }
  for (const key of ['service_title', 'service_type', 'reference', 'tax_enabled', 'tax_rate', 'template_profile', 'brand_color', 'currency', 'issue_date'] as const) {
    if (prepared.payload[key] === undefined && snapshot[key] !== undefined && snapshot[key] !== null) prepared.payload[key] = snapshot[key]
  }
  if (snapshot.brand_color && prepared.payload.brand_color === undefined) prepared.payload.brand_color = snapshot.brand_color
  const bodyText = JSON.stringify({ ...prepared.payload, document_type: String(current.type_document || prepared.payload.document_type), number: String(current.numero || ''), owner_telegram_id: owner, persist_crm: false, idempotency_key: `update-${id}-${crypto.randomUUID()}` })
  const path = `/v1/documents/${id}?owner_telegram_id=${encodeURIComponent(owner)}`
  const headers = invoiceOwnerHeaders(owner, 'PUT', path, bodyText)
  const response = await fetch(`${service}${path}`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-api-key': key(), ...headers }, body: bodyText, cache: 'no-store', signal: requestTimeout(30_000) })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) return { ok: false as const, code: response.status >= 500 ? 'SERVICE_UNAVAILABLE' as const : 'DOCUMENT_REJECTED' as const, error: 'Modification du document impossible.' }
  await recordAuditEvent({ actorId: owner, actorRole: 'staff', action: 'document.update', targetType: 'document', targetId: id, metadata: { document_type: String(current.type_document || ''), source: 'michelle' } }).catch(() => undefined)
  return { ok: true as const, result: { ...(payload as Record<string, unknown>), document_id: Number(id) } }
}

export function documentDownloadLinkForMichelle(owner: string, id: string) {
  if (!/^\d{1,18}$/.test(id)) throw new Error('document_id_invalid')
  const secret = process.env.TERAMINI_ADMIN_SESSION_SECRET || ''
  if (Buffer.byteLength(secret, 'utf8') < 32) throw new Error('download_ticket_unavailable')
  const expiry = Math.floor(Date.now() / 1000) + 315360000
  const signature = crypto.createHmac('sha256', secret).update(`${id}.${owner}.${expiry}`).digest('hex')
  const origin = configuredServiceUrl(process.env.APP_PUBLIC_URL) || 'https://app.terainterface.com'
  return { id, url: `${origin}/api/documents/${id}/pdf?owner_telegram_id=${encodeURIComponent(owner)}&download_ticket=${expiry}.${signature}` }
}

export async function resolveMichelleDocumentId(owner: string, reference: string) {
  const ref = reference.trim()
  if (/^\d{1,18}$/.test(ref)) return ref
  if (!/^[A-Za-z0-9-]{4,40}$/.test(ref)) return ''
  const rows = (await query('SELECT id FROM documents WHERE owner_telegram_id = ?1 AND UPPER(numero) = UPPER(?2) AND statut != ?3 ORDER BY id DESC LIMIT 1', [owner, ref, 'supprime']).catch(() => [])) as Array<{ id: number }>
  return rows[0]?.id ? String(rows[0].id) : ''
}
