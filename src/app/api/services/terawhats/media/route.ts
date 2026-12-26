import { NextRequest, NextResponse } from 'next/server'
import { authenticate, userStaffRole } from '../../../_auth'
import { memberOrganization } from '../../../../../modules/client-dashboard/server/repository'
import { terawhats, TerawhatsRequestError, TerawhatsUnavailable, type TerawhatsContext } from '../../../../../modules/terawhats/server/repository'

/** Média WhatsApp (image, vidéo, audio) d'un message, relayé depuis Terawhats avec support Range.
 *  Le tenant est résolu côté serveur depuis l'identité Telegram signée. */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function serviceContext(request: NextRequest): Promise<{ ctx: TerawhatsContext; userId: string } | NextResponse> {
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  const staffRole = await userStaffRole(userId).catch(() => null)
  const organization = staffRole ? null : await memberOrganization(userId).catch(() => null)
  const tenant = staffRole ? 'terainterface' : organization?.id ? String(organization.id) : `client:${userId}`
  return { ctx: { tenant, user: userId }, userId }
}

export async function GET(request: NextRequest) {
  const guarded = await serviceContext(request)
  if (guarded instanceof NextResponse) return guarded
  if (!terawhats.isConfigured()) return NextResponse.json({ error: 'Service Terawhats non configuré.' }, { status: 503 })
  const id = request.nextUrl.searchParams.get('id') || ''
  if (!id) return NextResponse.json({ error: 'Message invalide.' }, { status: 400 })
  const range = request.headers.get('range') || undefined
  try {
    const upstream = await terawhats.messageMedia(guarded.ctx, id, range)
    const headers = new Headers()
    for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control', 'content-disposition']) {
      const value = upstream.headers.get(name)
      if (value) headers.set(name, value)
    }
    if (!headers.has('accept-ranges')) headers.set('accept-ranges', 'bytes')
    if (!headers.has('cache-control')) headers.set('cache-control', 'private, max-age=600')
    return new Response(upstream.body, { status: upstream.status, headers })
  } catch (error) {
    if (error instanceof TerawhatsRequestError) {
      const status = error.status === 404 ? 404 : error.status >= 400 && error.status < 500 ? error.status : 502
      return NextResponse.json({ error: error.status === 404 ? 'Média indisponible pour ce message.' : String(error.message || 'Média indisponible.').slice(0, 160) }, { status })
    }
    if (error instanceof TerawhatsUnavailable) return NextResponse.json({ error: 'Service Terawhats momentanément indisponible.' }, { status: 503 })
    return NextResponse.json({ error: 'Média momentanément indisponible.' }, { status: 503 })
  }
}
