import crypto from 'node:crypto'
import { Agent } from 'undici'
import { NextRequest, NextResponse } from 'next/server'
import { authenticate, authHeaders, requireSameOrigin } from '../_auth'
import { uploadObject, saveMessage } from '../../../modules/media/server/repository'
import { activeMessages, getConversationMessages } from '../../../modules/conversations/server/repository'
import { createMichelleUserContext } from '../../../modules/michelle-tools/server/repository'
import { getProfile } from '../../../modules/profiles/server/repository'
import { readBoundedFormData, RequestBodyLimitError } from '../../../lib/request-body'
import { takeRateLimit } from '../../../lib/rate-limit'
import { enforcePersistentRateLimit } from '../../../lib/request-security'
import { configuredServiceUrl, requestTimeout } from '../../../lib/external-service'

const michelleUrl = () => configuredServiceUrl(process.env.MICHELLE_API_URL) || 'https://164.68.101.107'
const appPublicOrigin = () => configuredServiceUrl(process.env.APP_PUBLIC_URL) || 'https://app.terainterface.com'
const michelleRequest = (url: string, init: RequestInit) => { const directOrigin = new URL(url).hostname === '164.68.101.107'; return fetch(url, directOrigin ? { ...init, headers: { ...(init.headers as Record<string, string>), host: 'michelle-api.terainterface.com' }, dispatcher: new Agent({ connect: { rejectUnauthorized: false, servername: 'michelle-api.terainterface.com' } }) } as RequestInit & { dispatcher: Agent } : init) }
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const MAX_IMAGE_VISION_BYTES = 5 * 1024 * 1024
const VISION_UNAVAILABLE = 'Je n’ai pas pu lire cette image pour le moment. Pouvez-vous la renvoyer ou décrire votre demande en texte ?'
const isConversationId = (value: string) => /^[a-f0-9-]{36}$/i.test(value)

/** Lit une image envoyée dans le chat avec Michelle (DeepSeek-Flash vision). Réponse TOUJOURS en texte. */
async function readImageWithMichelle(request: NextRequest, userId: string, file: File, conversationId?: string): Promise<string> {
  if (file.size > MAX_IMAGE_VISION_BYTES || !process.env.MICHELLE_API_KEY) return VISION_UNAVAILABLE
  const requestId = crypto.randomUUID()
  try {
    const dataUrl = `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString('base64')}`
    const conversation = (conversationId ? await getConversationMessages(userId, conversationId).catch(() => null) : null) || await activeMessages(userId).catch(() => ({ conversation: null, messages: [] }))
    const previousMessages = conversation.messages.slice(-12).map((item: any) => ({ role: item.role, content: item.text }))
    const response = await michelleRequest(`${michelleUrl()}/v1/assist`, {
      method: 'POST',
      headers: { ...authHeaders(request), 'x-michelle-request-id': requestId },
      body: JSON.stringify({
        application: 'terainterface-miniapp',
        tenant_id: `telegram:${userId}`,
        user_id: userId,
        message: `Le client vient d’envoyer une image (${file.name}). Regarde-la et réponds brièvement sur ce que tu vois et comment l’aider sur les services Terainterface.`,
        images: [{ url: dataUrl }],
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
      return reply
    }
    const safeError = typeof payload.error === 'string' ? payload.error.replace(/[\\r\\n]+/g, ' ').slice(0, 240) : 'unknown'
    console.error(`[teraminiapp] media_vision_upstream_failed request_id=${requestId} status=${response.status} response_error=${safeError}`)
    return VISION_UNAVAILABLE
  } catch {
    return VISION_UNAVAILABLE
  }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  if (!takeRateLimit(`media:user:${userId}`, 8, 60_000) || !takeRateLimit('media:global', 240, 60_000)) return NextResponse.json({ error: 'Trop d’envois rapprochés. Réessayez dans un instant.' }, { status: 429 })
  const persistedLimit = await enforcePersistentRateLimit(userId, 'media', 8, 240, 60_000)
  if (!persistedLimit.available) return NextResponse.json({ error: 'Stockage des médias momentanément indisponible.' }, { status: 503 })
  if (!persistedLimit.allowed) return NextResponse.json({ error: 'Trop d’envois rapprochés. Réessayez dans un instant.' }, { status: 429 })
  let form: FormData
  try { form = await readBoundedFormData(request, 16 * 1024 * 1024) } catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Fichier trop volumineux.' : 'Fichier invalide.' }, { status: tooLarge ? 413 : 400 }) }
  const file = form.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Fichier requis.' }, { status: 400 })
  try {
    const media = await uploadObject(userId, file)
    const requestedConversationId = (request.headers.get('x-conversation-id') || '').trim()
    const userConversationId = isConversationId(requestedConversationId) ? requestedConversationId : undefined
    const message = await saveMessage(userId, 'user', String(form.get('text') || file.name).slice(0, 180), media, userConversationId)
    const reply = IMAGE_TYPES.has(file.type) ? await readImageWithMichelle(request, userId, file, userConversationId) : ''
    return NextResponse.json({ media, message, reply })
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    const invalid = ['media_type_forbidden', 'media_too_large', 'media_signature_invalid'].includes(code)
    return NextResponse.json({ error: invalid ? 'Format de fichier invalide ou non pris en charge.' : 'Envoi du média impossible.' }, { status: invalid ? 400 : 503 })
  }
}
