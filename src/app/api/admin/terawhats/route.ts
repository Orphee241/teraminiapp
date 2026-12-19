import { NextRequest, NextResponse } from 'next/server'
import { authenticate, hasAdminSession, userStaffRole, requireSameOrigin } from '../../_auth'
import { takeRateLimit } from '../../../../lib/rate-limit'
import { readBoundedJson, RequestBodyLimitError } from '../../../../lib/request-body'
import { recordAuditEvent } from '../../../../modules/administration/server/repository'
import { terawhats, TerawhatsRequestError, TerawhatsUnavailable } from '../../../../modules/terawhats/server/repository'

/** Terawhats : outillage d'intégration WhatsApp/Telegram réservé aux administrateurs Terainterface. */
async function guard(request: NextRequest) {
  const auth = await authenticate(request)
  if (auth.response) return { error: auth.response }
  const userId = String(auth.user?.id || '')
  const role = await userStaffRole(userId)
  if (!role || !hasAdminSession(request, userId)) return { error: NextResponse.json({ error: 'Accès administration requis.' }, { status: 403 }) }
  if (!takeRateLimit(`terawhats:user:${userId}`, 120, 60_000)) return { error: NextResponse.json({ error: 'Trop d’opérations rapprochées.' }, { status: 429 }) }
  if (!terawhats.isConfigured()) return { error: NextResponse.json({ error: 'Service Terawhats non configuré.' }, { status: 503 }) }
  return { userId, role }
}

const failure = (error: unknown) => {
  if (error instanceof TerawhatsRequestError) {
    const status = error.status === 404 ? 404 : error.status >= 400 && error.status < 500 ? error.status : 503
    const safe = error.status >= 400 && error.status < 500 ? error.message : 'Service Terawhats momentanément indisponible.'
    return NextResponse.json({ error: safe }, { status })
  }
  if (error instanceof TerawhatsUnavailable) return NextResponse.json({ error: 'Service Terawhats momentanément indisponible.' }, { status: 503 })
  return NextResponse.json({ error: 'Service Terawhats momentanément indisponible.' }, { status: 503 })
}

function bodyFailure(error: unknown) {
  const tooLarge = error instanceof RequestBodyLimitError
  return NextResponse.json({ error: tooLarge ? 'Requête trop volumineuse.' : 'Requête invalide.' }, { status: tooLarge ? 413 : 400 })
}

export async function GET(request: NextRequest) {
  const guarded = await guard(request)
  if ('error' in guarded) return guarded.error
  const view = request.nextUrl.searchParams.get('view') || 'overview'
  try {
    if (view === 'messages') {
      const data = await terawhats.messages({ channel: request.nextUrl.searchParams.get('channel') || undefined, remote_jid: request.nextUrl.searchParams.get('remote_jid') || undefined, limit: Number(request.nextUrl.searchParams.get('limit') || 50) })
      return NextResponse.json(data)
    }
    if (view === 'qr') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.sessionQr(id))
    }
    if (view === 'qr-svg') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const { svg } = await terawhats.sessionQrSvg(id)
      return new NextResponse(svg, { status: 200, headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-store' } })
    }
    if (view === 'chats') {
      const botId = String(request.nextUrl.searchParams.get('bot') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(botId)) return NextResponse.json({ error: 'Bot invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.botChats(botId))
    }
    if (view === 'groups') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.sessionGroups(id))
    }
    const [sessions, bots, stats] = await Promise.all([terawhats.sessions(), terawhats.bots(), terawhats.stats()])
    return NextResponse.json({ sessions: sessions.sessions || [], bots: bots.bots || [], stats: stats.stats || {} })
  } catch (error) { return failure(error) }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const guarded = await guard(request)
  if ('error' in guarded) return guarded.error
  let body: Record<string, any>
  try { body = await readBoundedJson(request, 64 * 1024) as Record<string, any> } catch (error) { return bodyFailure(error) }
  const action = String(body.action || '')
  try {
    if (action === 'session.create') {
      const id = String(body.id || '').trim(); const name = String(body.name || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Identifiant de session invalide.' }, { status: 400 })
      const result = await terawhats.createSession({ id, name: name || id })
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: 'terawhats.session.create', targetType: 'terawhats', targetId: id })
      return NextResponse.json(result)
    }
    if (action === 'session.delete') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      await terawhats.deleteSession(id)
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: 'terawhats.session.delete', targetType: 'terawhats', targetId: id })
      return NextResponse.json({ ok: true })
    }
    if (action === 'session.webhook') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const result = await terawhats.provisionWebhook(id)
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: 'terawhats.session.webhook', targetType: 'terawhats', targetId: id })
      return NextResponse.json(result)
    }
    if (action === 'session.reconnect' || action === 'session.logout') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const result = action === 'session.reconnect' ? await terawhats.reconnectSession(id) : await terawhats.logoutSession(id)
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: `terawhats.${action}`, targetType: 'terawhats', targetId: id })
      return NextResponse.json(result)
    }
    if (action === 'session.send') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const payload: Record<string, unknown> = { to: String(body.to || '').trim(), text: String(body.text || '') }
      if (body.url) { payload.url = String(body.url); payload.kind = String(body.kind || 'document'); payload.filename = String(body.filename || 'document.pdf'); payload.caption = String(body.caption || '') }
      const result = await terawhats.sendWhatsApp(id, payload)
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: 'terawhats.whatsapp.send', targetType: 'terawhats', targetId: id, metadata: { to: payload.to, kind: body.url ? String(body.kind || 'document') : 'text' } })
      return NextResponse.json(result)
    }
    if (action === 'bot.add') {
      const token = String(body.token || '').trim(); const name = String(body.name || '').trim()
      if (!token) return NextResponse.json({ error: 'Jeton du bot manquant.' }, { status: 400 })
      const result = await terawhats.addBot({ token, name }) as any
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: 'terawhats.bot.add', targetType: 'terawhats', targetId: String(result?.bot?.id || '') })
      return NextResponse.json(result)
    }
    if (action === 'bot.update' || action === 'bot.delete') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Bot invalide.' }, { status: 400 })
      const result = action === 'bot.update' ? await terawhats.updateBot(id, { name: typeof body.name === 'string' ? body.name : undefined, enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined }) : await terawhats.deleteBot(id)
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: `terawhats.${action}`, targetType: 'terawhats', targetId: id })
      return NextResponse.json(result)
    }
    if (action === 'bot.chat.add' || action === 'bot.chat.remove' || action === 'bot.sync' || action === 'bot.send') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Bot invalide.' }, { status: 400 })
      let result: unknown
      if (action === 'bot.chat.add') result = await terawhats.addBotChat(id, String(body.chatId || '').trim())
      else if (action === 'bot.chat.remove') result = await terawhats.removeChat(id)
      else if (action === 'bot.sync') result = await terawhats.syncBot(id)
      else result = await terawhats.sendTelegram(id, { chatId: String(body.chatId || '').trim(), text: String(body.text || '') })
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: `terawhats.${action}`, targetType: 'terawhats', targetId: id })
      return NextResponse.json(result)
    }
    return NextResponse.json({ error: 'Action inconnue.' }, { status: 400 })
  } catch (error) { return failure(error) }
}
