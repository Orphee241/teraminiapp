import { NextRequest, NextResponse } from 'next/server'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { authenticate, effectivePermission, userStaffRole } from '../../../_auth'
import { takeRateLimit } from '../../../../../lib/rate-limit'
import { invoiceOwnerHeaders } from '../../../../../lib/invoice-owner-signature'
import { configuredServiceUrl, isAllowedHttpsUrl, requestTimeout } from '../../../../../lib/external-service'

const downloadSecret = () => process.env.TERAMINI_ADMIN_SESSION_SECRET || ''
const issueDownloadTicket = (id: string, owner: string) => {
  const expiry = Math.floor(Date.now() / 1000) + 315360000
  const payload = `${id}.${owner}.${expiry}`
  const secret = downloadSecret()
  if (Buffer.byteLength(secret, 'utf8') < 32) throw new Error('download ticket signing is not configured')
  const signature = createHmac('sha256', secret).update(payload).digest('hex')
  return `${expiry}.${signature}`
}
const verifyDownloadTicket = (id: string, owner: string, ticket: string) => {
  const [expiryText, signature] = ticket.split('.')
  if (!/^\d{10}$/.test(expiryText || '') || !/^[a-f0-9]{64}$/.test(signature || '')) return false
  const expiry = Number(expiryText)
  if (expiry < Math.floor(Date.now() / 1000) || expiry > Math.floor(Date.now() / 1000) + 315360000) return false
  const expected = new Uint8Array(createHmac('sha256', downloadSecret()).update(`${id}.${owner}.${expiry}`).digest())
  const actual = new Uint8Array(Buffer.from(signature, 'hex'))
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const checked = await authenticate(request)
  if (checked.response) return checked.response
  const id = (await params).id
  if (!/^\d{1,18}$/.test(id)) return NextResponse.json({ error: 'Document indisponible.' }, { status: 404 })
  const actor = String(checked.user?.id || '')
  const owner = String(request.nextUrl.searchParams.get('owner_telegram_id') || actor)
  if (await effectivePermission(actor, 'read') === false) return NextResponse.json({ error: 'Votre rôle ne permet pas de consulter les documents.' }, { status: 403 })
  if (!/^\d{1,20}$/.test(owner) || (owner !== actor && !await userStaffRole(actor))) return NextResponse.json({ error: 'Accès refusé.' }, { status: 403 })
  if (!takeRateLimit(`document-download-ticket:user:${actor}`, 10, 60_000)) return NextResponse.json({ error: 'Trop de demandes rapprochées.' }, { status: 429 })
  const base = configuredServiceUrl(process.env.INVOICE_API_URL)
  const key = process.env.INVOICE_API_KEY || ''
  if (!base || !key) return NextResponse.json({ error: 'Service de documents non configuré.' }, { status: 503 })
  try {
    const path = `/v1/documents/${id}/download-url?owner_telegram_id=${encodeURIComponent(owner)}`
    const proof = invoiceOwnerHeaders(owner, 'GET', path)
    const response = await fetch(`${base}${path}`, { headers: { 'x-api-key': key, ...proof }, cache: 'no-store', signal: requestTimeout(10_000) })
    if (!response.ok) return NextResponse.json({ error: 'Téléchargement indisponible.' }, { status: response.status })
    const data = await response.json()
    const url = typeof data?.url === 'string' ? data.url : ''
    const allowedHosts = [new URL(base).hostname, ...String(process.env.DOCUMENT_DOWNLOAD_ALLOWED_HOSTS || '').split(',').map(value => value.trim()).filter(Boolean)]
    const storageEndpoint = process.env.OBJECT_STORAGE_PROVIDER?.toLowerCase().match(/^(b2|backblaze|backblaze-b2)$/) ? process.env.B2_ENDPOINT : process.env.GARAGE_ENDPOINT
    if (storageEndpoint) {
      try {
        const storageUrl = new URL(storageEndpoint)
        if (storageUrl.protocol === 'https:' && !storageUrl.username && !storageUrl.password && !storageUrl.search && !storageUrl.hash) allowedHosts.push(storageUrl.hostname)
      } catch { /* Ignore malformed optional endpoints; signed URL validation remains fail-closed. */ }
    }
    if (!isAllowedHttpsUrl(url, allowedHosts)) return NextResponse.json({ error: 'Téléchargement indisponible.' }, { status: 503 })
    return NextResponse.json({ url }, { headers: { 'cache-control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Téléchargement indisponible.' }, { status: 503 })
  }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id
  if (!/^\d{1,18}$/.test(id)) return NextResponse.json({ error: 'Document indisponible.' }, { status: 404 })
  const ticket = request.nextUrl.searchParams.get('download_ticket') || ''
  const ticketExpiry = Number(ticket.split('.')[0])
  const owner = String(request.nextUrl.searchParams.get('owner_telegram_id') || '')
  const validTicket = owner && verifyDownloadTicket(id, owner, ticket)
  if (validTicket) return streamPdf(request, id, owner, ticketExpiry)
  const checked = await authenticate(request)
  if (checked.response) return checked.response
  const authenticatedOwner = String(checked.user?.id || '')
  const requestedOwner = String(request.nextUrl.searchParams.get('owner_telegram_id') || authenticatedOwner)
  if (await effectivePermission(authenticatedOwner, 'read') === false) return NextResponse.json({ error: 'Votre rôle ne permet pas de consulter les documents.' }, { status: 403 })
  if (!/^\d{1,20}$/.test(requestedOwner) || (requestedOwner !== authenticatedOwner && !await userStaffRole(authenticatedOwner))) return NextResponse.json({ error: 'Accès refusé.' }, { status: 403 })
  return streamPdf(request, id, requestedOwner)
}

async function streamPdf(request: NextRequest, id: string, owner: string, ticketExpiry?: number) {
  if (!takeRateLimit(`document-pdf:user:${owner}`, 30, 60_000)) return NextResponse.json({ error: 'Trop de téléchargements rapprochés.' }, { status: 429 })

  const base = configuredServiceUrl(process.env.INVOICE_API_URL)
  const key = process.env.INVOICE_API_KEY || ''
  if (!base || !key) return NextResponse.json({ error: 'Service de documents non configuré.' }, { status: 503 })
  try {
    const path = `/v1/documents/${id}/pdf?owner_telegram_id=${encodeURIComponent(owner)}`
    const proof = invoiceOwnerHeaders(owner, 'GET', path)
    const response = await fetch(`${base}${path}`, { headers: { 'x-api-key': key, ...proof }, cache: 'no-store', signal: requestTimeout(10_000) })
    if (!response.ok) return NextResponse.json({ error: 'Document indisponible.' }, { status: response.status })
    const pdf = await response.arrayBuffer()
    const headers = new Headers({
      'content-type': 'application/pdf',
      'content-disposition': ticketExpiry ? `attachment; filename="document-${id}.pdf"` : (response.headers.get('content-disposition') || 'inline'),
      'cache-control': 'private, no-store',
      'content-length': String(pdf.byteLength),
    })
    if (ticketExpiry) {
      headers.set('access-control-allow-origin', 'https://web.telegram.org')
      headers.set('access-control-expose-headers', 'Content-Disposition')
      headers.set('content-disposition', `attachment; filename="document-${id}.pdf"`)
    }
    return new NextResponse(pdf, { status: 200, headers })
  } catch {
    return NextResponse.json({ error: 'Service de documents momentanément indisponible.' }, { status: 503 })
  }
}
