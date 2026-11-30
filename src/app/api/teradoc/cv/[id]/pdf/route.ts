import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { authenticate, requireSameOrigin } from '../../../../_auth'
import { enforcePersistentRateLimit } from '../../../../../../lib/request-security'
import { getCvDocument, markCvGenerated, renderCvPdf } from '../../../../../../modules/teradoc/server/repository'

const validId = (value: string) => /^[0-9a-f-]{36}$/i.test(value)
const downloadSecret = () => process.env.TERAMINI_ADMIN_SESSION_SECRET || ''
const issueDownloadTicket = (id: string, owner: string) => {
  const expiry = Math.floor(Date.now() / 1000) + 300
  const secret = downloadSecret()
  if (Buffer.byteLength(secret, 'utf8') < 32) throw new Error('download ticket signing is not configured')
  const signature = crypto.createHmac('sha256', secret).update(`${id}.${owner}.${expiry}`).digest('hex')
  return `${expiry}.${signature}`
}
const verifyDownloadTicket = (id: string, owner: string, ticket: string) => {
  const [expiryText, signature] = ticket.split('.')
  if (!/^\d{10}$/.test(expiryText || '') || !/^[a-f0-9]{64}$/.test(signature || '') || Buffer.byteLength(downloadSecret(), 'utf8') < 32) return false
  const expiry = Number(expiryText)
  const now = Math.floor(Date.now() / 1000)
  if (expiry < now || expiry > now + 300) return false
  const expected = new Uint8Array(crypto.createHmac('sha256', downloadSecret()).update(`${id}.${owner}.${expiry}`).digest())
  const actual = new Uint8Array(Buffer.from(signature, 'hex'))
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const { id } = await params
  if (!validId(id)) return NextResponse.json({ error: 'Identifiant de CV invalide.' }, { status: 400 })
  const owner = String(auth.user?.id || '')
  const limit = await enforcePersistentRateLimit(owner, 'teradoc-cv-download-ticket', 20, 600, 60_000)
  if (!limit.available) return NextResponse.json({ error: 'TeraDoc est momentanément indisponible.' }, { status: 503 })
  if (!limit.allowed) return NextResponse.json({ error: 'Trop de téléchargements rapprochés.' }, { status: 429 })
  try {
    if (!await getCvDocument(owner, id)) return NextResponse.json({ error: 'CV introuvable.' }, { status: 404 })
    const origin = new URL(process.env.PUBLIC_APP_ORIGIN || request.nextUrl.origin)
    if (origin.protocol !== 'https:' && process.env.NODE_ENV === 'production') return NextResponse.json({ error: 'Lien de téléchargement indisponible.' }, { status: 503 })
    const url = new URL(`/api/teradoc/cv/${encodeURIComponent(id)}/pdf`, origin)
    url.searchParams.set('owner_telegram_id', owner)
    url.searchParams.set('download_ticket', issueDownloadTicket(id, owner))
    return NextResponse.json({ url: url.toString() }, { headers: { 'cache-control': 'no-store' } })
  } catch { return NextResponse.json({ error: 'Lien de téléchargement indisponible.' }, { status: 503 }) }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!validId(id)) return NextResponse.json({ error: 'Identifiant de CV invalide.' }, { status: 400 })
  const ticket = request.nextUrl.searchParams.get('download_ticket') || ''
  const ticketOwner = String(request.nextUrl.searchParams.get('owner_telegram_id') || '')
  const hasTicket = Boolean(ticket)
  const validTicket = /^\d{1,20}$/.test(ticketOwner) && verifyDownloadTicket(id, ticketOwner, ticket)
  if (hasTicket && !validTicket) return NextResponse.json({ error: 'Lien de téléchargement expiré ou invalide.' }, { status: 401 })
  let owner = ticketOwner
  if (!validTicket) {
    const auth = await authenticate(request)
    if (auth.response) return auth.response
    owner = String(auth.user?.id || '')
  }
  const limit = await enforcePersistentRateLimit(owner, 'teradoc-cv-pdf', 20, 600, 60_000)
  if (!limit.available) return NextResponse.json({ error: 'TeraDoc est momentanément indisponible.' }, { status: 503 })
  if (!limit.allowed) return NextResponse.json({ error: 'Trop de téléchargements rapprochés.' }, { status: 429 })
  try {
    const document = await getCvDocument(owner, id)
    if (!document) return NextResponse.json({ error: 'CV introuvable.' }, { status: 404 })
    const pdf = renderCvPdf(document.payload)
    await markCvGenerated(owner, id)
    const headers = new Headers({ 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="teradoc-${id}.pdf"`, 'content-length': String(pdf.byteLength), 'cache-control': 'private, no-store' })
    if (validTicket) {
      headers.set('access-control-allow-origin', 'https://web.telegram.org')
      headers.set('access-control-expose-headers', 'Content-Disposition')
    }
    return new NextResponse(new Uint8Array(pdf), { status: 200, headers })
  } catch { return NextResponse.json({ error: 'Impossible de générer le CV.' }, { status: 503 }) }
}
