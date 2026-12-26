import crypto from 'node:crypto'
import { Agent } from 'undici'
import { NextRequest, NextResponse } from 'next/server'
import { authenticate, authHeaders, requireSameOrigin } from '../../_auth'
import { activeMessages, getConversationMessages, saveMessage } from '../../../../modules/conversations/server/repository'
import { createMichelleUserContext } from '../../../../modules/michelle-tools/server/repository'
import { getProfile } from '../../../../modules/profiles/server/repository'
import { readBoundedJson, RequestBodyLimitError } from '../../../../lib/request-body'
import { takeRateLimit } from '../../../../lib/rate-limit'
import { configuredServiceUrl, requestTimeout } from '../../../../lib/external-service'

const michelleUrl = () => configuredServiceUrl(process.env.MICHELLE_API_URL) || 'https://164.68.101.107'
const appPublicOrigin = () => configuredServiceUrl(process.env.APP_PUBLIC_URL) || 'https://app.terainterface.com'
const michelleRequest = (url: string, init: RequestInit) => { const directOrigin = new URL(url).hostname === '164.68.101.107'; return fetch(url, directOrigin ? { ...init, headers: { ...(init.headers as Record<string, string>), host: 'michelle-api.terainterface.com' }, dispatcher: new Agent({ connect: { rejectUnauthorized: false, servername: 'michelle-api.terainterface.com' } }) } as RequestInit & { dispatcher: Agent } : init) }
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const MAX_IMAGE_VISION_BYTES = 5 * 1024 * 1024
const VISION_UNAVAILABLE = 'Je n’ai pas pu lire cette image pour le moment. Pouvez-vous la renvoyer ou décrire votre demande en texte ?'
const isConversationId = (value: string) => /^[a-f0-9-]{36}$/i.test(value)

/** Le client envoie l'image (data URL) après l'upload : Michelle la lit (DeepSeek-Flash vision) et répond en TEXTE. */
export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  if (!takeRateLimit(`media-vision:user:${userId}`, 8, 60_000) || !takeRateLimit('media-vision:global', 240, 60_000)) return NextResponse.json({ error: 'Trop d’envois rapprochés. Réessayez dans un instant.' }, { status: 429 })
  let body: { image?: string; name?: string; conversation_id?: string; message_id?: string } = {}
  try { body = (await readBoundedJson(request, 8 * 1024 * 1024)) as typeof body } catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Image trop volumineuse.' : 'Requête invalide.' }, { status: tooLarge ? 413 : 400 }) }
  const image = typeof body.image === 'string' ? body.image : ''
  const match = image.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/)
  if (!match || !IMAGE_TYPES.has(match[1])) return NextResponse.json({ error: 'Image invalide.' }, { status: 400 })
  const bytes = Buffer.from(match[2], 'base64')
  if (!bytes.length || bytes.length > MAX_IMAGE_VISION_BYTES) return NextResponse.json({ error: 'Image trop volumineuse.' }, { status: 413 })
  const name = String(body.name || 'image').slice(0, 120)
  const requestedConversationId = String(body.conversation_id || '').trim()
  const conversationId = isConversationId(requestedConversationId) ? requestedConversationId : undefined
  const requestId = crypto.randomUUID()
  try {
    const conversation = (conversationId ? await getConversationMessages(userId, conversationId).catch(() => null) : null) || await activeMessages(userId).catch(() => ({ conversation: null, messages: [] as any[] }))
    const previousMessages = conversation.messages.slice(-12).map((item: any) => ({ role: item.role, content: item.text }))
    const response = await michelleRequest(`${michelleUrl()}/v1/assist`, {
      method: 'POST',
      headers: { ...authHeaders(request), 'x-michelle-request-id': requestId },
      body: JSON.stringify({
        application: 'terainterface-miniapp',
        tenant_id: `telegram:${userId}`,
        user_id: userId,
        message: `Le client vient d’envoyer une image (${name}). Regarde-la et réponds brièvement sur ce que tu vois et comment l’aider sur les services Terainterface.`,
        images: [{ url: image }],
        conversation_id: conversation.conversation?.id,
        previous_messages: previousMessages,
        context: { screen: 'miniapp_michelle', channel: 'telegram', company_profile: await getProfile(userId).catch(() => null) },
        scopes: ['company:public', 'services:read', 'documents:self', 'orders:self'],
        tool_gateway: { url: `${appPublicOrigin()}/api/michelle/tools`, protocol: 'hmac-sha256', version: 1, user_context: createMichelleUserContext(userId, process.env.MICHELLE_TOOLS_SHARED_SECRET || ''), shared_secret: process.env.MICHELLE_TOOLS_SHARED_SECRET || '' },
      }),
      cache: 'no-store',
      signal: requestTimeout(60_000),
    })
    const rawPayload = await response.text(); let payload: any = {}
    try { payload = JSON.parse(rawPayload) } catch { payload = { error: rawPayload.slice(0, 300) } }
    const reply = response.ok && typeof payload.reply === 'string' ? payload.reply.slice(0, 6000) : ''
    if (reply) {
      try { await saveMessage(userId, 'assistant', reply, undefined, conversation.conversation?.id ? String(conversation.conversation.id) : undefined) } catch (error) { console.error('[teraminiapp] media_reply_persistence_failed', error instanceof Error ? error.message : 'unknown') }
      return NextResponse.json({ reply })
    }
    const safeError = typeof payload.error === 'string' ? payload.error.replace(/[\\r\\n]+/g, ' ').slice(0, 240) : 'unknown'
    console.error(`[teraminiapp] media_vision_upstream_failed request_id=${requestId} status=${response.status} response_error=${safeError}`)
    return NextResponse.json({ reply: VISION_UNAVAILABLE })
  } catch {
    return NextResponse.json({ reply: VISION_UNAVAILABLE })
  }
}
