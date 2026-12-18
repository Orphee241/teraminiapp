import { NextRequest, NextResponse } from 'next/server'
import { authenticate, effectivePermission, requireSameOrigin } from '../_auth'
import { documentOperationError } from '../../../lib/document-errors'
import { readBoundedJson, RequestBodyLimitError } from '../../../lib/request-body'
import { takeRateLimit } from '../../../lib/rate-limit'
import { invoiceOwnerHeaders } from '../../../lib/invoice-owner-signature'
import { cachedDocumentList, cacheDocumentList, invalidateDocumentLists } from '../../../lib/document-cache'
import { DAILY_FREE_DOCUMENT_LIMITS, DOCUMENT_PACKS, resolveDocumentOwner } from '../../../modules/documents/server/repository'
import { availableDocumentCredits, refundDocumentCredit, reserveDocumentCredit } from '../../../modules/billing/server/billing-repository'
import { userStaffRole } from '../_auth'
import { enqueueTelegramNotificationForRecipients } from '../../../modules/notifications/server/repository'
import { notificationRecipientsForOwner } from '../../../modules/teams/server/team-repository'
import { sanitizeDocumentRequest } from '../../../lib/document-request'
import { configuredServiceUrl, requestTimeout } from '../../../lib/external-service'

const apiBase = () => configuredServiceUrl(process.env.INVOICE_API_URL)
const apiKey = () => process.env.INVOICE_API_KEY || ''

async function proxy(request: NextRequest, path: string, owner: string, body?: unknown) {
  const base = apiBase()
  if (!base || !apiKey()) return NextResponse.json({ error: 'Service de documents non configuré.' }, { status: 503 })
  try {
    const bodyText = body === undefined ? '' : JSON.stringify(body)
    const canRetry = request.method === 'POST' && path === '/v1/documents'
    let response: Response | null = null
    for (let attempt = 0; attempt < (canRetry ? 2 : 1); attempt += 1) {
      const proof = invoiceOwnerHeaders(owner, request.method, path, bodyText)
      try {
        response = await fetch(`${base}${path}`, {
          method: request.method,
          headers: { 'content-type': 'application/json', 'x-api-key': apiKey(), ...proof },
          body: body === undefined ? undefined : bodyText,
          cache: 'no-store',
          signal: requestTimeout(10_000),
        })
      } catch (error) {
        if (canRetry && attempt === 0) {
          await new Promise(resolve => setTimeout(resolve, 200))
          continue
        }
        console.error('document_generation_upstream_connection_failed', { errorType: error instanceof Error ? error.name : 'unknown' })
        return NextResponse.json({ error: 'Service de documents momentanément indisponible.' }, { status: 503 })
      }
      if (canRetry && attempt === 0 && [502, 503, 504].includes(response.status)) {
        await response.body?.cancel().catch(() => undefined)
        await new Promise(resolve => setTimeout(resolve, 200))
        continue
      }
      break
    }
    if (!response) return NextResponse.json({ error: 'Service de documents momentanément indisponible.' }, { status: 503 })
    if (!response.ok) {
      if (response.status >= 500 && request.method === 'POST') console.error('document_generation_upstream_rejected', { status: response.status })
      const message = request.method === 'POST'
        ? documentOperationError(response.status)
        : 'Impossible de charger vos documents. Réessayez dans quelques instants.'
      return NextResponse.json({ error: message }, { status: response.status })
    }
    const text = await response.text()
    let payload: unknown
    try { payload = text ? JSON.parse(text) : {} } catch { payload = { error: 'Service de documents momentanément indisponible.' } }
    return NextResponse.json(payload, { status: response.status })
  } catch (error) {
    console.error('document_proxy_failed', { method: request.method, errorType: error instanceof Error ? error.name : 'unknown' })
    return NextResponse.json({ error: 'Service de documents momentanément indisponible.' }, { status: 503 })
  }
}

async function dailyDocumentUsage(owner: string, documentType: 'devis' | 'facture'): Promise<number | null> {
  const base = apiBase()
  if (!base || !apiKey()) return null
  const path = `/v1/documents?owner_telegram_id=${encodeURIComponent(owner)}&status_filter=&document_type=${documentType}`
  try {
    const proof = invoiceOwnerHeaders(owner, 'GET', path)
    const response = await fetch(`${base}${path}`, { headers: { 'x-api-key': apiKey(), ...proof }, cache: 'no-store', signal: requestTimeout(10_000) })
    if (!response.ok) return null
    const payload = await response.json().catch(() => ({})) as { documents?: Array<{ created_at?: string }> }
    const dateForTimeZone = (value: Date | string, timeZone = 'Africa/Libreville') => { const date = typeof value === 'string' ? new Date(value) : value; return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date) }
    const today = dateForTimeZone(new Date())
    return Array.isArray(payload.documents) ? payload.documents.filter(document => dateForTimeZone(String(document.created_at || '')) === today).length : 0
  } catch { return null }
}

async function auth(request: NextRequest) {
  const result = await authenticate(request)
  return result.response ? { response: result.response, owner: '' } : { response: null, owner: String(result.user?.id || '') }
}

export async function GET(request: NextRequest) {
  const checked = await auth(request)
  if (checked.response) return checked.response
  if (await effectivePermission(checked.owner, 'read') === false) return NextResponse.json({ error: 'Votre rôle ne permet pas de consulter les documents.' }, { status: 403 })
  if (!takeRateLimit(`documents-read:user:${checked.owner}`, 90, 60_000) || !takeRateLimit('documents-read:global', 3000, 60_000)) return NextResponse.json({ error: 'Trop de consultations rapprochées. Réessayez dans un instant.' }, { status: 429 })
  const params = request.nextUrl.searchParams
  const access = resolveDocumentOwner(checked.owner, params.get('owner_telegram_id'), await userStaffRole(checked.owner), 'read')
  if (!access.allowed) return NextResponse.json({ error: 'Votre rôle ou le propriétaire demandé ne permet pas cette consultation.' }, { status: 403 })
  const target = access.owner
  const query = new URLSearchParams({ owner_telegram_id: target, search: params.get('search') || '', status_filter: params.get('status') || '', document_type: params.get('document_type') || '' })
  const key = `${target}:${params.get('document_type') || ''}:${params.get('status') || ''}:${params.get('search') || ''}`
  const cached = cachedDocumentList(key)
  if (cached) return NextResponse.json(cached)
  const result = await proxy(request, `/v1/documents?${query.toString()}`, target)
  if (result.status === 200) {
    const body = await result.clone().json().catch(() => null)
    if (body) cacheDocumentList(key, body)
  }
  return result
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const checked = await auth(request)
  if (checked.response) return checked.response
  if (await effectivePermission(checked.owner, 'create') === false) return NextResponse.json({ error: 'Votre rôle ne permet pas de créer des documents.' }, { status: 403 })
  if (!takeRateLimit(`documents-create:user:${checked.owner}`, 8, 60 * 60_000) || !takeRateLimit('documents-create:global', 600, 60 * 60_000)) return NextResponse.json({ error: 'Trop de créations rapprochées. Réessayez plus tard.' }, { status: 429 })
  let body: any
  try { body = await readBoundedJson(request, 64 * 1024) } catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Document trop volumineux.' : 'Données du document invalides.' }, { status: tooLarge ? 413 : 400 }) }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Données du document invalides.' }, { status: 400 })
  const requestedOwner = body.owner_telegram_id
  const documentFields = { ...body }; delete documentFields.owner_telegram_id
  let sanitized: Record<string, unknown>
  try { sanitized = sanitizeDocumentRequest(documentFields) } catch { return NextResponse.json({ error: 'Données du document invalides.' }, { status: 400 }) }
  const documentType = sanitized.document_type as 'devis' | 'facture'
  const access = resolveDocumentOwner(checked.owner, requestedOwner, await userStaffRole(checked.owner), 'create')
  if (!access.allowed) return NextResponse.json({ error: 'Votre rôle ou le propriétaire demandé ne permet pas cette création.' }, { status: 403 })
  const target = access.owner
  const actorRole = await userStaffRole(checked.owner)
  const isInternalTerainterfaceMember = Boolean(actorRole && target === checked.owner)
  const usedToday = isInternalTerainterfaceMember ? 0 : await dailyDocumentUsage(target, documentType)
  if (usedToday === null) return NextResponse.json({ error: 'Impossible de vérifier votre quota de génération. Réessayez.' }, { status: 503 })
  const freeLimit = DAILY_FREE_DOCUMENT_LIMITS[documentType]
  let paidCreditReserved = false
  if (!isInternalTerainterfaceMember && usedToday >= freeLimit) {
    const credits = await availableDocumentCredits(target)
    if (credits < 1 || !(paidCreditReserved = await reserveDocumentCredit(target))) {
      const label = documentType === 'devis' ? 'devis' : 'facture'
      return NextResponse.json({ error: `Votre génération gratuite de ${label} est déjà utilisée aujourd’hui.`, code: 'DOCUMENT_PACK_REQUIRED', documentType, exhaustedType: documentType, freeLimit, usedToday, credits, packs: DOCUMENT_PACKS }, { status: 402 })
    }
  }
  sanitized.owner_telegram_id = target
  invalidateDocumentLists(target)
  const result = await proxy(request, '/v1/documents', target, sanitized)
  if (paidCreditReserved && result.status >= 400) await refundDocumentCredit(target)
  if (result.status >= 200 && result.status < 300) {
    const generated = await result.clone().json().catch(() => ({})) as { id?: number | string; numero?: string; type_document?: string }
    if (generated.id != null) void notificationRecipientsForOwner(target).then(recipients => enqueueTelegramNotificationForRecipients({ eventType: 'document.generated', entityType: 'document', entityId: String(generated.id), idempotencyKey: `document.generated:${String(generated.id)}`, title: `${documentType === 'devis' ? 'Devis' : 'Facture'} généré`, body: `${documentType === 'devis' ? 'Un devis' : 'Une facture'}${generated.numero ? ` ${generated.numero}` : ''} a été généré dans Terainterface.`, appUrl: process.env.MINIAPP_PUBLIC_URL || 'https://t.me/Terainterface_bot?startapp' }, recipients)).catch(() => undefined)
  }
  return result
}
