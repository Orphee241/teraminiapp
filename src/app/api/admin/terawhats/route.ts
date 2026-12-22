import { NextRequest, NextResponse } from 'next/server'
import { authenticate, hasAdminSession, userStaffRole, requireSameOrigin } from '../../_auth'
import { takeRateLimit } from '../../../../lib/rate-limit'
import { readBoundedJson, RequestBodyLimitError } from '../../../../lib/request-body'
import { recordAuditEvent } from '../../../../modules/administration/server/repository'
import { memberOrganization } from '../../../../modules/client-dashboard/server/repository'
import { terawhats, TerawhatsRequestError, TerawhatsUnavailable, type TerawhatsContext } from '../../../../modules/terawhats/server/repository'

/** Espace Terawhats de l'utilisateur : l'adhésion staff de Terainterface gère l'espace `terainterface` ; sinon l'entreprise cliente de l'utilisateur. */
async function resolveTerawhatsSpace(userId: string, role: string): Promise<TerawhatsContext> {
  if (role) return { tenant: 'terainterface', user: userId }
  const organization = await memberOrganization(userId)
  const tenant = organization?.id ? String(organization.id) : `client:${userId}`
  return { tenant, user: userId }
}

/** Terawhats : outillage d'intégration WhatsApp/Telegram réservé aux administrateurs Terainterface. */
async function guard(request: NextRequest) {
  const auth = await authenticate(request)
  if (auth.response) return { error: auth.response }
  const userId = String(auth.user?.id || '')
  const role = await userStaffRole(userId)
  if (!role || !hasAdminSession(request, userId)) return { error: NextResponse.json({ error: 'Accès administration requis.' }, { status: 403 }) }
  if (!takeRateLimit(`terawhats:user:${userId}`, 120, 60_000)) return { error: NextResponse.json({ error: 'Trop d’opérations rapprochées.' }, { status: 429 }) }
  if (!terawhats.isConfigured()) return { error: NextResponse.json({ error: 'Service Terawhats non configuré.' }, { status: 503 }) }
  const space = await resolveTerawhatsSpace(userId, role)
  return { userId, role, ctx: space }
}

const failure = (error: unknown) => {
  if (error instanceof TerawhatsRequestError) {
    const status = error.status === 404 ? 404 : error.status >= 400 && error.status < 500 ? error.status : 503
    // On remonte le motif lisible (ex. numero inconnu de WhatsApp) au lieu d'un message generique.
    const raw = String(error.message || '').trim()
    const readable = raw && raw !== 'error' && !/^\[object/i.test(raw)
    const safe = error.status >= 400 && error.status < 500
      ? error.message
      : readable ? raw.slice(0, 180) : 'Service Terawhats momentanément indisponible.'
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
      const data = await terawhats.messages(guarded.ctx, { channel: request.nextUrl.searchParams.get('channel') || undefined, remote_jid: request.nextUrl.searchParams.get('remote_jid') || undefined, limit: Number(request.nextUrl.searchParams.get('limit') || 50) })
      return NextResponse.json(data)
    }
    if (view === 'qr') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.sessionQr(guarded.ctx, id))
    }
    if (view === 'qr-svg') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const { svg } = await terawhats.sessionQrSvg(guarded.ctx, id)
      return new NextResponse(svg, { status: 200, headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-store' } })
    }
    if (view === 'chats') {
      const botId = String(request.nextUrl.searchParams.get('bot') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(botId)) return NextResponse.json({ error: 'Bot invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.botChats(guarded.ctx, botId))
    }
    if (view === 'groups') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.sessionGroups(guarded.ctx, id))
    }
    if (view === 'contacts') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.sessionContacts(guarded.ctx, id))
    }
    const [sessions, bots, stats, managed] = await Promise.all([terawhats.sessions(guarded.ctx), terawhats.bots(guarded.ctx), terawhats.stats(guarded.ctx), terawhats.managedBotStatus(guarded.ctx).catch(() => ({ configured: false, ready: false }))])
    return NextResponse.json({ sessions: sessions.sessions || [], bots: bots.bots || [], stats: stats.stats || {}, managed })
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
      const result = await terawhats.createSession(guarded.ctx, { id, name: name || id })
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: 'terawhats.session.create', targetType: 'terawhats', targetId: id })
      return NextResponse.json(result)
    }
    if (action === 'session.delete') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      await terawhats.deleteSession(guarded.ctx, id)
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: 'terawhats.session.delete', targetType: 'terawhats', targetId: id })
      return NextResponse.json({ ok: true })
    }
    if (action === 'session.webhook') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const result = await terawhats.provisionWebhook(guarded.ctx, id)
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: 'terawhats.session.webhook', targetType: 'terawhats', targetId: id })
      return NextResponse.json(result)
    }
    if (action === 'session.reconnect' || action === 'session.logout') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const result = action === 'session.reconnect' ? await terawhats.reconnectSession(guarded.ctx, id) : await terawhats.logoutSession(guarded.ctx, id)
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: `terawhats.${action}`, targetType: 'terawhats', targetId: id })
      return NextResponse.json(result)
    }
    if (action === 'session.send') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const payload: Record<string, unknown> = { to: String(body.to || '').trim(), text: String(body.text || '') }
      if (body.url) { payload.url = String(body.url); payload.kind = String(body.kind || 'document'); payload.filename = String(body.filename || 'document.pdf'); payload.caption = String(body.caption || '') }
      const result = await terawhats.sendWhatsApp(guarded.ctx, id, payload)
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: 'terawhats.whatsapp.send', targetType: 'terawhats', targetId: id, metadata: { to: payload.to, kind: body.url ? String(body.kind || 'document') : 'text' } })
      return NextResponse.json(result)
    }
    if (action === 'bot.add') {
      const token = String(body.token || '').trim(); const name = String(body.name || '').trim()
      if (!token) return NextResponse.json({ error: 'Jeton du bot manquant.' }, { status: 400 })
      const result = await terawhats.addBot(guarded.ctx, { token, name }) as any
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: 'terawhats.bot.add', targetType: 'terawhats', targetId: String(result?.bot?.id || '') })
      return NextResponse.json(result)
    }
    if (action === 'bot.managed.link') {
      const name = String(body.name || '').trim(); const username = String(body.username || '').trim()
      if (!name && !username) return NextResponse.json({ error: 'Nom du bot obligatoire.' }, { status: 400 })
      const result = await terawhats.createManagedBotLink(guarded.ctx, { name, username }) as any
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: 'terawhats.bot.managed.link', targetType: 'terawhats', targetId: String(result?.username || '') })
      return NextResponse.json(result)
    }
    if (action === 'bot.update' || action === 'bot.delete') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Bot invalide.' }, { status: 400 })
      const result = action === 'bot.update' ? await terawhats.updateBot(guarded.ctx, id, { name: typeof body.name === 'string' ? body.name : undefined, enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined }) : await terawhats.deleteBot(guarded.ctx, id)
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: `terawhats.${action}`, targetType: 'terawhats', targetId: id })
      return NextResponse.json(result)
    }
    if (action === 'bot.chat.add' || action === 'bot.chat.remove' || action === 'bot.sync' || action === 'bot.send') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Bot invalide.' }, { status: 400 })
      let result: unknown
      if (action === 'bot.chat.add') result = await terawhats.addBotChat(guarded.ctx, id, String(body.chatId || '').trim())
      else if (action === 'bot.chat.remove') result = await terawhats.removeChat(guarded.ctx, id)
      else if (action === 'bot.sync') result = await terawhats.syncBot(guarded.ctx, id)
      else result = await terawhats.sendTelegram(guarded.ctx, id, { chatId: String(body.chatId || '').trim(), text: String(body.text || '') })
      await recordAuditEvent({ actorId: guarded.userId, actorRole: guarded.role, action: `terawhats.${action}`, targetType: 'terawhats', targetId: id })
      return NextResponse.json(result)
    }
    return NextResponse.json({ error: 'Action inconnue.' }, { status: 400 })
  } catch (error) { return failure(error) }
}
