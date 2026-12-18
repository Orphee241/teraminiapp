import { NextRequest, NextResponse } from 'next/server'
import { authenticate, requireSameOrigin, effectivePermission, userStaffRole } from '../../../_auth'
import { takeRateLimit } from '../../../../../lib/rate-limit'
import { invoiceActorHeaders, invoiceOwnerHeaders } from '../../../../../lib/invoice-owner-signature'
import { invalidateDocumentLists } from '../../../../../lib/document-cache'
import { configuredServiceUrl, CREDIT_NOTE_REQUEST_TIMEOUT_MS, requestTimeout } from '../../../../../lib/external-service'
import { recordAuditEvent } from '../../../../../modules/administration/server/repository'


export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const actor = String(auth.user?.id || '')
  const actorRole = await userStaffRole(actor)
  if (await effectivePermission(actor, 'cancel') !== true) return NextResponse.json({ error: 'Seul un Admin peut créer un avoir.' }, { status: 403 })
  if (!takeRateLimit(`document-credit-note:user:${actor}`, 5, 60_000)) return NextResponse.json({ error: 'Trop de demandes rapprochées.' }, { status: 429 })
  const { id } = await params
  if (!/^\d{1,18}$/.test(id)) return NextResponse.json({ error: 'Facture introuvable.' }, { status: 404 })
  let record: Record<string, unknown>
  try {
    const body = await request.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid_body')
    record = body as Record<string, unknown>
  } catch { return NextResponse.json({ error: 'Motif invalide.' }, { status: 400 }) }
  const reason = String(record.reason || '').trim()
  if (Number(record.invoice_id) !== Number(id) || !reason || reason.length > 250) return NextResponse.json({ error: 'Saisis un motif valide (250 caractères maximum).' }, { status: 400 })
  const base = configuredServiceUrl(process.env.INVOICE_API_URL)
  const key = process.env.INVOICE_API_KEY || ''
  if (!base || !key) return NextResponse.json({ error: 'Service de documents non configuré.' }, { status: 503 })
  const path = `/v1/documents/${id}/credit-note?owner_telegram_id=${encodeURIComponent(actor)}`
  const bodyText = JSON.stringify({ invoice_id: Number(id), reason })
  try {
    const ownerProof = invoiceOwnerHeaders(actor, 'POST', path, bodyText)
    const actorProof = invoiceActorHeaders(actor, actor, 'POST', path, bodyText)
    const response = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, ...ownerProof, ...actorProof }, body: bodyText, cache: 'no-store', signal: requestTimeout(CREDIT_NOTE_REQUEST_TIMEOUT_MS) })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) return NextResponse.json({ error: response.status === 409 ? 'Cette facture a déjà été annulée ou ne peut plus l’être.' : payload.detail || 'Création de l’avoir impossible.' }, { status: response.status })
    invalidateDocumentLists(actor)
    let auditRecorded = true
    try { await recordAuditEvent({ actorId: actor, actorRole: actorRole || 'admin', action: 'invoice.credit_note.issue', targetType: 'document', targetId: id, reason, metadata: { document_type: 'facture', document_number: String(payload?.invoice?.number || '') } }) } catch { auditRecorded = false }
    return NextResponse.json({ ...payload, audit_recorded: auditRecorded })
  } catch { return NextResponse.json({ error: 'Service de documents momentanément indisponible.' }, { status: 503 }) }
}
