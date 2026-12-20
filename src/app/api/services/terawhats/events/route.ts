import { NextRequest } from 'next/server'
import { authenticate, userStaffRole } from '../../../_auth'
import { memberOrganization } from '../../../../../modules/client-dashboard/server/repository'
import { signTerawhatsContext, TerawhatsUnavailable, type TerawhatsContext } from '../../../../../modules/terawhats/server/repository'
import { configuredServiceUrl } from '../../../../../lib/external-service'

/** Flux SSE temps réel de Terawhats (messages, accusés, présence) relayé du micro-service.
 *  Le tenant est résolu côté serveur depuis l'identité Telegram signée puis signé dans le contexte. */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function serviceContext(request: NextRequest): Promise<TerawhatsContext | null> {
  const auth = await authenticate(request)
  if (auth.response) return null
  const userId = String(auth.user?.id || '')
  const staffRole = await userStaffRole(userId).catch(() => null)
  const organization = staffRole ? null : await memberOrganization(userId).catch(() => null)
  const tenant = staffRole ? 'terainterface' : organization?.id ? String(organization.id) : `client:${userId}`
  return { tenant, user: userId }
}

export async function GET(request: NextRequest) {
  const ctx = await serviceContext(request)
  if (!ctx) return new Response(JSON.stringify({ error: 'Authentification requise.' }), { status: 401, headers: { 'content-type': 'application/json' } })
  const base = configuredServiceUrl(process.env.TERAWHATS_URL)
  const key = String(process.env.TERAWHATS_SHARED_SECRET || '').trim()
  const contextSecret = String(process.env.TERAWHATS_CONTEXT_SECRET || '').trim()
  if (!base || !key || !contextSecret) return new Response(JSON.stringify({ error: 'Service Terawhats non configuré.' }), { status: 503, headers: { 'content-type': 'application/json' } })

  let upstream: Response
  try {
    upstream = await fetch(`${base}/api/events`, {
      headers: {
        authorization: `Bearer ${key}`,
        'x-terawhats-context': signTerawhatsContext(ctx, contextSecret),
        accept: 'text/event-stream',
        ...(request.headers.get('last-event-id') ? { 'last-event-id': String(request.headers.get('last-event-id')) } : {}),
      },
      cache: 'no-store',
      signal: request.signal,
    })
  } catch (error) {
    if (error instanceof TerawhatsUnavailable) return new Response(JSON.stringify({ error: 'Service Terawhats momentanément indisponible.' }), { status: 503, headers: { 'content-type': 'application/json' } })
    return new Response(JSON.stringify({ error: 'Service Terawhats momentanément indisponible.' }), { status: 503, headers: { 'content-type': 'application/json' } })
  }
  if (!upstream.ok || !upstream.body) return new Response(JSON.stringify({ error: 'Flux temps réel indisponible.' }), { status: upstream.status || 503, headers: { 'content-type': 'application/json' } })

  return new Response(upstream.body, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    },
  })
}
