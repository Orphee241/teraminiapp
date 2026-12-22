import { NextRequest, NextResponse } from 'next/server'
import { authenticate, requireSameOrigin, userStaffRole } from '../../_auth'
import { hasDashboardSession } from '../../../../lib/dashboard-session'
import { memberOrganization, organizationRole } from '../../../../modules/client-dashboard/server/repository'
import { terawhats, TerawhatsRequestError, TerawhatsUnavailable, type TerawhatsContext } from '../../../../modules/terawhats/server/repository'
import { takeRateLimit } from '../../../../lib/rate-limit'
import { readBoundedJson, RequestBodyLimitError } from '../../../../lib/request-body'

/** Mes intégrations : chaque structure cliente connecte son numéro WhatsApp (Waxum) et ses bots Telegram.
 *  Le tenant Terawhats est TOUJOURS l'identifiant de l'organisation de l'utilisateur authentifié. */
async function dashboardContext(request: NextRequest) {
  const auth = await authenticate(request)
  if (auth.response) return { response: auth.response }
  const userId = String(auth.user?.id || '')
  if (await userStaffRole(userId).catch(() => null)) return { response: NextResponse.json({ error: 'Ce tableau de bord est réservé aux structures clientes.' }, { status: 403 }) }
  const membership = await memberOrganization(userId).catch(() => null)
  if (!membership) return { response: NextResponse.json({ error: 'Accès au tableau de bord refusé.' }, { status: 403 }) }
  if (!hasDashboardSession(request, userId)) return { response: NextResponse.json({ error: 'Mot de passe du tableau de bord requis.' }, { status: 403 }) }
  const role = await organizationRole(userId)
  if (!role) return { response: NextResponse.json({ error: 'Accès au tableau de bord refusé.' }, { status: 403 }) }
  if (!takeRateLimit(`dashboard-integrations:${userId}`, 120, 60_000)) return { response: NextResponse.json({ error: 'Trop d’opérations rapprochées.' }, { status: 429 }) }
  if (!terawhats.isConfigured()) return { response: NextResponse.json({ error: 'Service d’intégrations non configuré.' }, { status: 503 }) }
  const ctx: TerawhatsContext = { tenant: String(membership.id), user: userId }
  return { userId, role, ctx }
}

const failure = (error: unknown) => {
  if (error instanceof TerawhatsRequestError) {
    const status = error.status === 404 ? 404 : error.status >= 400 && error.status < 500 ? error.status : 503
    const safe = error.status >= 400 && error.status < 500 ? error.message : 'Service d’intégrations momentanément indisponible.'
    return NextResponse.json({ error: safe }, { status })
  }
  if (error instanceof TerawhatsUnavailable) return NextResponse.json({ error: 'Service d’intégrations momentanément indisponible.' }, { status: 503 })
  return NextResponse.json({ error: 'Service d’intégrations momentanément indisponible.' }, { status: 503 })
}

function bodyFailure(error: unknown) {
  const tooLarge = error instanceof RequestBodyLimitError
  return NextResponse.json({ error: tooLarge ? 'Requête trop volumineuse.' : 'Requête invalide.' }, { status: tooLarge ? 413 : 400 })
}

export async function GET(request: NextRequest) {
  const guarded = await dashboardContext(request)
  if ('response' in guarded && guarded.response) return guarded.response
  const { ctx } = guarded as { ctx: TerawhatsContext }
  const view = request.nextUrl.searchParams.get('view') || 'overview'
  try {
    if (view === 'messages') {
      const data = await terawhats.messages(ctx, { channel: request.nextUrl.searchParams.get('channel') || undefined, remote_jid: request.nextUrl.searchParams.get('remote_jid') || undefined, limit: Number(request.nextUrl.searchParams.get('limit') || 50) })
      return NextResponse.json(data)
    }
    if (view === 'qr') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.sessionQr(ctx, id))
    }
    if (view === 'qr-svg') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const { svg } = await terawhats.sessionQrSvg(ctx, id)
      return new NextResponse(svg, { status: 200, headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-store' } })
    }
    if (view === 'chats') {
      const botId = String(request.nextUrl.searchParams.get('bot') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(botId)) return NextResponse.json({ error: 'Bot invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.botChats(ctx, botId))
    }
    if (view === 'groups') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.sessionGroups(ctx, id))
    }
    if (view === 'contacts') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.sessionContacts(ctx, id))
    }
    const [sessions, bots, stats] = await Promise.all([terawhats.sessions(ctx), terawhats.bots(ctx), terawhats.stats(ctx)])
    return NextResponse.json({ sessions: sessions.sessions || [], bots: bots.bots || [], stats: stats.stats || {} })
  } catch (error) { return failure(error) }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const guarded = await dashboardContext(request)
  if ('response' in guarded && guarded.response) return guarded.response
  const { ctx, role } = guarded as { ctx: TerawhatsContext; role: string }
  if (role !== 'admin') return NextResponse.json({ error: 'Seul le propriétaire de la structure peut modifier les intégrations.' }, { status: 403 })
  let body: Record<string, any>
  try { body = await readBoundedJson(request, 64 * 1024) as Record<string, any> } catch (error) { return bodyFailure(error) }
  const action = String(body.action || '')
  try {
    if (action === 'session.create') {
      const id = String(body.id || '').trim(); const name = String(body.name || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Identifiant de session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.createSession(ctx, { id, name: name || id }))
    }
    if (action === 'session.delete') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      await terawhats.deleteSession(ctx, id)
      return NextResponse.json({ ok: true })
    }
    if (action === 'session.webhook') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.provisionWebhook(ctx, id))
    }
    if (action === 'session.reconnect' || action === 'session.logout') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(action === 'session.reconnect' ? await terawhats.reconnectSession(ctx, id) : await terawhats.logoutSession(ctx, id))
    }
    if (action === 'session.send') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const payload: Record<string, unknown> = { to: String(body.to || '').trim(), text: String(body.text || '') }
      if (body.url) { payload.url = String(body.url); payload.kind = String(body.kind || 'document'); payload.filename = String(body.filename || 'document.pdf'); payload.caption = String(body.caption || '') }
      return NextResponse.json(await terawhats.sendWhatsApp(ctx, id, payload))
    }
    if (action === 'bot.add') {
      const token = String(body.token || '').trim(); const name = String(body.name || '').trim()
      if (!token) return NextResponse.json({ error: 'Jeton du bot manquant.' }, { status: 400 })
      const result = await terawhats.addBot(ctx, { token, name }) as any
      return NextResponse.json(result)
    }
    if (action === 'bot.managed.link') {
      const name = String(body.name || '').trim(); const username = String(body.username || '').trim()
      if (!name && !username) return NextResponse.json({ error: 'Nom du bot obligatoire.' }, { status: 400 })
      return NextResponse.json(await terawhats.createManagedBotLink(ctx, { name, username }))
    }
    if (action === 'bot.update') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Bot invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.updateBot(ctx, id, { name: typeof body.name === 'string' ? body.name : undefined, enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined }))
    }
    if (action === 'bot.delete') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Bot invalide.' }, { status: 400 })
      await terawhats.deleteBot(ctx, id)
      return NextResponse.json({ ok: true })
    }
    if (action === 'bot.chat.add') {
      const id = String(body.id || '').trim(); const chatId = String(body.chatId || body.chat_id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Bot invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.addBotChat(ctx, id, chatId))
    }
    if (action === 'bot.chat.remove') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Chat invalide.' }, { status: 400 })
      await terawhats.removeChat(ctx, id)
      return NextResponse.json({ ok: true })
    }
    if (action === 'bot.sync') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Bot invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.syncBot(ctx, id))
    }
    if (action === 'bot.send') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Bot invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.sendTelegram(ctx, id, { chatId: String(body.chatId || body.chat_id || ''), text: String(body.text || '') }))
    }
    return NextResponse.json({ error: 'Action inconnue.' }, { status: 400 })
  } catch (error) { return failure(error) }
}
