import { NextRequest, NextResponse } from 'next/server'
import { authenticate, userStaffRole } from '../../_auth'
import { memberOrganization } from '../../../../modules/client-dashboard/server/repository'
import { terawhats, TerawhatsRequestError, TerawhatsUnavailable, type TerawhatsContext } from '../../../../modules/terawhats/server/repository'
import { takeRateLimit } from '../../../../lib/rate-limit'
import { readBoundedJson, RequestBodyLimitError } from '../../../../lib/request-body'

/** Espace de messagerie Terawhats (WhatsApp + Telegram) pour l'utilisateur connecté.
 *  Le tenant Terawhats est TOUJOURS résolu côté serveur depuis l'identité Telegram signée. */
async function serviceContext(request: NextRequest, scope: 'read' | 'write' = 'read') {
  const auth = await authenticate(request)
  if (auth.response) return { response: auth.response }
  const userId = String(auth.user?.id || '')
  // Deux compteurs distincts : les lectures (polling, rafraîchissements après envoi) ne doivent
  // jamais bloquer un envoi, et vice versa.
  const allowed = scope === 'write'
    ? takeRateLimit(`terawhats-send:${userId}`, 200, 60_000)
    : takeRateLimit(`terawhats-read:${userId}`, 1000, 60_000)
  if (!allowed) {
    return { response: NextResponse.json({ error: scope === 'write' ? 'Trop d’envois rapprochés. Réessayez dans quelques secondes.' : 'Trop de consultations rapprochées.' }, { status: 429, headers: { 'retry-after': '5' } }) }
  }
  // Le personnel Terainterface administre le tenant 'terainterface' (ou il a configuré les sessions).
  // Un client, lui, reste strictement dans le tenant de sa propre organisation.
  const staffRole = await userStaffRole(userId).catch(() => null)
  const organization = staffRole ? null : await memberOrganization(userId).catch(() => null)
  const tenant = staffRole ? 'terainterface' : organization?.id ? String(organization.id) : `client:${userId}`
  const ctx: TerawhatsContext = { tenant, user: userId }
  return { userId, ctx }
}

const failure = (error: unknown) => {
  if (error instanceof TerawhatsRequestError) {
    const status = error.status === 404 ? 404 : error.status >= 400 && error.status < 500 ? error.status : 503
    const raw = String(error.message || '').trim()
    const readable = raw && raw !== 'error' && !/^\[object/i.test(raw)
    const safe = error.status >= 400 && error.status < 500
      ? error.message
      : readable ? raw.slice(0, 180) : 'Service Terawhats momentanément indisponible.'
    return NextResponse.json({ error: safe }, { status })
  }
  if (error instanceof TerawhatsUnavailable) return NextResponse.json({ error: 'Service Terawhats momentanément indisponible.' }, { status: 503 })
  const raw = String((error as Error)?.message || '').trim()
  if (raw === 'request_json_invalid' || raw === 'request_body_invalid_or_too_large') {
    return NextResponse.json({ error: 'Requête invalide ou trop volumineuse.' }, { status: 413 })
  }
  console.error('[terawhats] erreur serveur:', raw || error)
  return NextResponse.json({ error: 'Service Terawhats momentanément indisponible.' }, { status: 503 })
}

function bodyFailure(error: unknown) {
  const tooLarge = error instanceof RequestBodyLimitError
  return NextResponse.json({ error: tooLarge ? 'Requête trop volumineuse.' : 'Requête invalide.' }, { status: tooLarge ? 413 : 400 })
}

export async function GET(request: NextRequest) {
  const guarded = await serviceContext(request)
  if ('response' in guarded) return guarded.response
  if (!terawhats.isConfigured()) return NextResponse.json({ error: 'Service Terawhats non configuré.' }, { status: 503 })
  const view = request.nextUrl.searchParams.get('view') || 'overview'
  try {
    if (view === 'conversations') {
      const channel = request.nextUrl.searchParams.get('channel') || ''
      return NextResponse.json(await terawhats.conversations(guarded.ctx, { channel: channel || undefined }))
    }
    if (view === 'thread') {
      const channel = request.nextUrl.searchParams.get('channel') || ''
      const remoteJid = request.nextUrl.searchParams.get('remote_jid') || ''
      if (!channel || !remoteJid) return NextResponse.json({ error: 'Conversation invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.conversationMessages(guarded.ctx, { channel, remoteJid }))
    }
    if (view === 'broadcasts') {
      const limit = Number(request.nextUrl.searchParams.get('limit') || 5)
      return NextResponse.json(await terawhats.listBroadcasts(guarded.ctx, Number.isFinite(limit) ? limit : 5))
    }
    if (view === 'broadcastRecipients') {
      const bid = String(request.nextUrl.searchParams.get('broadcast') || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(bid)) return NextResponse.json({ error: 'Campagne invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.broadcastRecipients(guarded.ctx, bid, request.nextUrl.searchParams.get('status') || ''))
    }
    if (view === 'pacing') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.pacingSettings(guarded.ctx, id))
    }
    if (view === 'presence') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      const jid = String(request.nextUrl.searchParams.get('jid') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !jid) return NextResponse.json({ error: 'Contact invalide.' }, { status: 400 })
      try { return NextResponse.json(await terawhats.getPresence(guarded.ctx, { session: id, jid })) }
      catch { return NextResponse.json({ online: false, typing: false, lastSeen: '' }) }
    }
    if (view === 'avatar') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      const jid = String(request.nextUrl.searchParams.get('jid') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !jid) return NextResponse.json({ error: 'Contact invalide.' }, { status: 400 })
      try {
        const result = await terawhats.contactAvatar(guarded.ctx, id, jid)
        return NextResponse.json({ url: result?.url || null }, { headers: { 'cache-control': 'private, max-age=300' } })
      } catch { return NextResponse.json({ url: null }) }
    }
    if (view === 'unread') {
      return NextResponse.json(await terawhats.unreadCount(guarded.ctx))
    }
    if (view === 'contacts') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.sessionContacts(guarded.ctx, id))
    }
    if (view === 'groups') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.sessionGroups(guarded.ctx, id))
    }
    if (view === 'groupInfo') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      const gid = String(request.nextUrl.searchParams.get('group') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !gid) return NextResponse.json({ error: 'Groupe invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.groupInfo(guarded.ctx, id, gid))
    }
    if (view === 'statuses') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.listStatuses(guarded.ctx, id))
    }
    if (view === 'ai') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const section = String(request.nextUrl.searchParams.get('section') || '')
      if (section === 'knowledge') return NextResponse.json(await terawhats.aiKnowledge(guarded.ctx, id))
      if (section === 'records') return NextResponse.json(await terawhats.aiRecords(guarded.ctx, id, String(request.nextUrl.searchParams.get('kind') || '')))
      if (section === 'schedules') return NextResponse.json(await terawhats.aiSchedules(guarded.ctx, id))
      return NextResponse.json(await terawhats.aiAutomation(guarded.ctx, id))
    }
    if (view === 'channels') {
      const id = String(request.nextUrl.searchParams.get('session') || '')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.listChannels(guarded.ctx, id))
    }
    const [sessions, bots] = await Promise.all([terawhats.sessions(guarded.ctx), terawhats.bots(guarded.ctx)])
    return NextResponse.json({ sessions: sessions.sessions || [], bots: bots.bots || [] })
  } catch (error) { return failure(error) }
}

export async function POST(request: NextRequest) {
  const guarded = await serviceContext(request, 'write')
  if ('response' in guarded) return guarded.response
  if (!terawhats.isConfigured()) return NextResponse.json({ error: 'Service Terawhats non configuré.' }, { status: 503 })
  try {
    // Les imports de PDF de l'assistant IA peuvent peser quelques Mo (base64) : limite adaptee.
    // Les autres actions gardent la limite serree.
    const body = await readBoundedJson(request, 4_000_000) as Record<string, unknown>
    const action = String(body.action || '')
    if (action === 'message.send') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const kind = String(body.kind || 'text')
      if (kind === 'telegram') {
        const botId = String(body.botId || '').trim()
        const chatId = String(body.chatId || '').trim()
        const text = String(body.text || '')
        return NextResponse.json(await terawhats.sendTelegram(guarded.ctx, botId, { chatId, text }))
      }
      const payload: Record<string, unknown> = { to: String(body.to || '').trim(), kind }
      if (kind === 'location') { payload.latitude = body.latitude; payload.longitude = body.longitude; payload.name = body.name; payload.address = body.address }
      if (kind === 'poll') { payload.name = body.name; payload.options = body.options; payload.selectable_count = body.selectable_count }
      if (kind === 'contact') { payload.display_name = body.display_name; payload.phone = body.phone }
      if (body.url) { payload.url = String(body.url); payload.filename = String(body.filename || 'document.pdf'); payload.caption = String(body.caption || '') }
      if (body.data) { payload.data = String(body.data); payload.mimetype = String(body.mimetype || 'application/octet-stream'); payload.filename = String(body.filename || 'fichier'); payload.caption = String(body.caption || '') }
      if (kind === 'text') payload.text = String(body.text || '')
      return NextResponse.json(await terawhats.sendWhatsApp(guarded.ctx, id, payload))
    }
    if (action === 'group.create') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const participants = Array.isArray(body.participants) ? body.participants.map(String) : []
      return NextResponse.json(await terawhats.createGroup(guarded.ctx, id, { subject: String(body.subject || ''), participants }))
    }
    if (action === 'group.subject') {
      const id = String(body.id || '').trim()
      const gid = String(body.group || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !gid) return NextResponse.json({ error: 'Groupe invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.setGroupSubject(guarded.ctx, id, gid, String(body.subject || '')))
    }
    if (action === 'group.leave') {
      const id = String(body.id || '').trim()
      const gid = String(body.group || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !gid) return NextResponse.json({ error: 'Groupe invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.leaveGroup(guarded.ctx, id, gid))
    }
    if (action === 'status.post') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const payload: Record<string, unknown> = { kind: String(body.kind || 'text'), text: String(body.text || ''), caption: String(body.caption || '') }
      if (body.data) payload.data = String(body.data)
      if (body.url) payload.url = String(body.url)
      if (body.mimetype) payload.mimetype = String(body.mimetype)
      if (body.filename) payload.filename = String(body.filename)
      return NextResponse.json(await terawhats.postStatus(guarded.ctx, id, payload))
    }
    if (action === 'channel.publish') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.publishChannelMessage(guarded.ctx, id, { channelId: String(body.channelId || ''), text: String(body.text || '') }))
    }
    if (action === 'ai.save') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.saveAiAutomation(guarded.ctx, id, {
        enabled: body.enabled === undefined ? undefined : Boolean(body.enabled),
        personality: body.personality === undefined ? undefined : String(body.personality || ''),
        instructions: body.instructions === undefined ? undefined : String(body.instructions || ''),
        business: body.business === undefined ? undefined : String(body.business || ''),
        scope_jids: body.scope_jids === undefined ? undefined : String(body.scope_jids || ''),
      }))
    }
    if (action === 'ai.test') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.testAiAssistant(guarded.ctx, id, String(body.message || '')))
    }
    if (action === 'ai.knowledge.add') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const payload: Record<string, unknown> = { title: String(body.title || ''), text: String(body.text || '') }
      if (body.base64) { payload.base64 = String(body.base64); payload.filename = String(body.filename || 'document.pdf'); payload.mimetype = String(body.mimetype || 'application/pdf') }
      return NextResponse.json(await terawhats.addAiKnowledge(guarded.ctx, id, payload))
    }
    if (action === 'ai.knowledge.delete') {
      const id = String(body.id || '').trim()
      const docId = String(body.docId || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !docId) return NextResponse.json({ error: 'Document invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.deleteAiKnowledge(guarded.ctx, id, docId))
    }
    if (action === 'ai.record.create') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.createAiRecord(guarded.ctx, id, { kind: String(body.kind || 'order'), data: body.data || {}, customer_name: String(body.customer_name || ''), remote_jid: String(body.remote_jid || '') }))
    }
    if (action === 'ai.schedule.create') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.scheduleAiSend(guarded.ctx, id, { jid: String(body.jid || ''), text: String(body.text || ''), send_at: String(body.send_at || ''), kind: String(body.kind || 'scheduled') }))
    }
    if (action === 'ai.schedule.cancel') {
      const id = String(body.id || '').trim()
      const scheduleId = String(body.scheduleId || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !scheduleId) return NextResponse.json({ error: 'Planification invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.cancelAiSchedule(guarded.ctx, id, scheduleId))
    }
    if (action === 'pacing') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.setPacingSettings(guarded.ctx, id, { delayMs: body.delayMs === undefined ? undefined : Number(body.delayMs), dailyQuota: body.dailyQuota === undefined ? undefined : Number(body.dailyQuota) }))
    }
    if (action === 'broadcast') {
      const id = String(body.id || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Session invalide.' }, { status: 400 })
      const to = Array.isArray(body.to) ? body.to.map(String) : []
      return NextResponse.json(await terawhats.broadcastWhatsApp(guarded.ctx, id, { to, text: String(body.text || '') }))
    }
    if (action === 'broadcast.delete') {
      const bid = String(body.broadcastId || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(bid)) return NextResponse.json({ error: 'Campagne invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.deleteBroadcast(guarded.ctx, bid))
    }
    if (action === 'broadcast.retry') {
      const bid = String(body.broadcastId || '').trim()
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(bid)) return NextResponse.json({ error: 'Campagne invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.retryBroadcast(guarded.ctx, bid))
    }
    if (action === 'conversation.read') {
      const channel = String(body.channel || '')
      const remoteJid = String(body.remote_jid || body.remoteJid || '')
      if (!channel || !remoteJid) return NextResponse.json({ error: 'Conversation invalide.' }, { status: 400 })
      return NextResponse.json(await terawhats.markConversationRead(guarded.ctx, { channel, remoteJid }))
    }
    if (action === 'conversation.delete') {
      const channel = String(body.channel || '')
      const remoteJid = String(body.remote_jid || '')
      return NextResponse.json(await terawhats.deleteConversation(guarded.ctx, { channel, remoteJid }))
    }
    if (action === 'message.delete') {
      const scope = String(body.scope || 'local')
      if (scope === 'everyone' || scope === 'me') return NextResponse.json(await terawhats.deleteMessageFor(guarded.ctx, String(body.id || ''), scope))
      return NextResponse.json(await terawhats.deleteMessage(guarded.ctx, String(body.id || '')))
    }
    if (action === 'message.edit') {
      const text = String(body.text || '').trim()
      if (!text) return NextResponse.json({ error: 'Le message ne peut pas être vide.' }, { status: 400 })
      return NextResponse.json(await terawhats.editMessage(guarded.ctx, String(body.id || ''), text))
    }
    return NextResponse.json({ error: 'Action inconnue.' }, { status: 400 })
  } catch (error) {
    if (error instanceof RequestBodyLimitError) return bodyFailure(error)
    return failure(error)
  }
}
