import crypto from 'node:crypto'
import { Agent } from 'undici'
import { NextRequest, NextResponse } from 'next/server'
import { authenticate, authHeaders, requireSameOrigin } from '../../_auth'
import { activeMessages, getConversationMessages, saveMessage } from '../../../../modules/conversations/server/repository'
import { uploadObject } from '../../../../modules/media/server/repository'
import { createMichelleUserContext } from '../../../../modules/michelle-tools/server/repository'
import { getProfile } from '../../../../modules/profiles/server/repository'
import { readBoundedFormData, RequestBodyLimitError } from '../../../../lib/request-body'
import { takeRateLimit } from '../../../../lib/rate-limit'
import { enforcePersistentRateLimit } from '../../../../lib/request-security'
import { configuredServiceUrl, requestTimeout } from '../../../../lib/external-service'

const michelleUrl = () => configuredServiceUrl(process.env.MICHELLE_API_URL) || 'https://164.68.101.107'
const appPublicOrigin = () => configuredServiceUrl(process.env.APP_PUBLIC_URL) || 'https://app.terainterface.com'
const michelleRequest = (url: string, init: RequestInit) => { const directOrigin = new URL(url).hostname === '164.68.101.107'; return fetch(url, directOrigin ? { ...init, headers: { ...(init.headers as Record<string, string>), host: 'michelle-api.terainterface.com' }, dispatcher: new Agent({ connect: { rejectUnauthorized: false, servername: 'michelle-api.terainterface.com' } }) } as RequestInit & { dispatcher: Agent } : init) }
const VOICE_TYPES = new Set(['audio/ogg', 'audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav'])
const MAX_VOICE_BYTES = 15 * 1024 * 1024
const isConversationId = (value: string) => /^[a-f0-9-]{36}$/i.test(value)
const VOICE_UNAVAILABLE = 'Je n’ai pas pu écouter cette note vocale pour le moment. Pouvez-vous réessayer ou m’écrire votre demande ?'

/** Note vocale : 1) stockage B2 + message utilisateur, 2) transcription chez Michelle API, 3) Michelle répond en texte. */
export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  // Mode JSON : Michelle répond à une transcription déjà enregistrée (après l'affichage de « Michelle écrit… »).
  if (String(request.headers.get('content-type') || '').includes('application/json')) {
    let body: { transcript?: string; conversation_id?: string; duration?: number } = {}
    try { body = await request.json() } catch { return NextResponse.json({ reply: VOICE_UNAVAILABLE }) }
    const transcript = String(body.transcript || '').trim().slice(0, 4000)
    if (!transcript) return NextResponse.json({ reply: VOICE_UNAVAILABLE })
    const reply = await michelleReply(userId, request, transcript, String(body.conversation_id || ''), Number(body.duration || 0))
    return NextResponse.json({ reply })
  }
  if (!takeRateLimit(`voice:user:${userId}`, 8, 60_000) || !takeRateLimit('voice:global', 240, 60_000)) return NextResponse.json({ error: 'Trop d’envois rapprochés. Réessayez dans un instant.' }, { status: 429 })
  const persistedLimit = await enforcePersistentRateLimit(userId, 'voice', 8, 240, 60_000)
  if (!persistedLimit.available) return NextResponse.json({ error: 'Stockage des notes vocales momentanément indisponible.' }, { status: 503 })
  if (!persistedLimit.allowed) return NextResponse.json({ error: 'Trop d’envois rapprochés. Réessayez dans un instant.' }, { status: 429 })
  let form: FormData
  try { form = await readBoundedFormData(request, MAX_VOICE_BYTES + 1024 * 1024) } catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Note vocale trop longue.' : 'Note vocale invalide.' }, { status: tooLarge ? 413 : 400 }) }
  const file = form.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Note vocale requise.' }, { status: 400 })
  const mime = String(file.type || '').toLowerCase()
  if (!VOICE_TYPES.has(mime)) return NextResponse.json({ error: 'Format audio non pris en charge.' }, { status: 400 })
  if (file.size > MAX_VOICE_BYTES) return NextResponse.json({ error: 'Note vocale trop longue.' }, { status: 413 })

  const duration = Math.max(0, Math.min(300, Number(form.get('duration') || 0) || 0))
  // 1) Stockage durable (B2) + message utilisateur immédiatement visible dans la conversation.
  let media: { key: string; name: string; type: string; size: number; url: string }
  try {
    media = await uploadObject(userId, file)
  } catch {
    return NextResponse.json({ error: 'Envoi de la note vocale impossible.' }, { status: 503 })
  }
  const requestedConversationId = (request.headers.get('x-conversation-id') || '').trim()
  const userConversationId = isConversationId(requestedConversationId) ? requestedConversationId : undefined

  // 2) Transcription (Michelle API /v1/transcribe — faster-whisper, français).
  let transcript = ''
  try {
    const audio = await file.arrayBuffer()
    const transcribeUrl = `${michelleUrl()}/v1/transcribe`
    const response = await michelleRequest(transcribeUrl, {
      method: 'POST',
      headers: { ...authHeaders(request), 'content-type': 'application/octet-stream', 'x-audio-type': mime },
      body: Buffer.from(audio),
      cache: 'no-store',
      signal: requestTimeout(90_000),
    } as RequestInit)
    const payload = await response.json().catch(() => ({}))
    transcript = typeof payload?.transcript === 'string' ? payload.transcript.trim().slice(0, 4000) : ''
  } catch { transcript = '' }

  // La bulle reste une note vocale (lecteur audio) : la transcription n'est jamais affichée comme texte,
  // elle est conservée dans la pièce jointe pour le contexte et la réponse de Michelle.
  const voiceAttachment = { ...media, kind: 'voice', duration_seconds: Math.round(duration), transcript: transcript || undefined }
  let message: Awaited<ReturnType<typeof saveMessage>>
  try {
    message = await saveMessage(userId, 'user', 'Note vocale', voiceAttachment, userConversationId)
  } catch {
    return NextResponse.json({ error: 'Envoi de la note vocale impossible.' }, { status: 503 })
  }
  if (!transcript) return NextResponse.json({ media, message, transcript: '', reply: VOICE_UNAVAILABLE })

  // Le client affiche « Michelle écrit… » seulement après chargement + transcription :
  // avec reply=deferred, la réponse de Michelle est demandée par un second appel /api/media/voice/reply.
  if (String(form.get('defer') || '') === '1') return NextResponse.json({ media, message, transcript, reply: '' })

  // 3) Michelle répond au contenu transcrit (texte uniquement, même conversation).
  const reply = await michelleReply(userId, request, transcript, String(message.conversation_id || ''), duration)
  return NextResponse.json({ media, message, transcript, reply })
}

async function michelleReply(userId: string, request: NextRequest, transcript: string, conversationId: string, duration: number) {
  const requestId = crypto.randomUUID()
  try {
    const conversation = (isConversationId(conversationId) ? await getConversationMessages(userId, conversationId).catch(() => null) : null) || await activeMessages(userId).catch(() => ({ conversation: null, messages: [] as any[] }))
    const previousMessages = conversation.messages.slice(-12).map((item: any) => ({ role: item.role, content: item.text }))
    const response = await michelleRequest(`${michelleUrl()}/v1/assist`, {
      method: 'POST',
      headers: { ...authHeaders(request), 'x-michelle-request-id': requestId },
      body: JSON.stringify({
        application: 'terainterface-miniapp',
        tenant_id: `telegram:${userId}`,
        user_id: userId,
        message: `Le client vient d’envoyer une note vocale. Transcription : « ${transcript} »`,
        conversation_id: conversation.conversation?.id,
        previous_messages: previousMessages,
        context: { screen: 'miniapp_michelle', channel: 'telegram', company_profile: await getProfile(userId).catch(() => null), attachments: [{ kind: 'voice', duration_seconds: duration, transcript }] },
        scopes: ['company:public', 'services:read', 'documents:self', 'orders:self'],
        tool_gateway: { url: `${appPublicOrigin()}/api/michelle/tools`, protocol: 'hmac-sha256', version: 1, user_context: createMichelleUserContext(userId, process.env.MICHELLE_TOOLS_SHARED_SECRET || ''), shared_secret: process.env.MICHELLE_TOOLS_SHARED_SECRET || '' },
      }),
      cache: 'no-store',
      signal: requestTimeout(60_000),
    })
    const rawPayload = await response.text(); let payload: any = {}
    try { payload = JSON.parse(rawPayload) } catch { payload = { error: rawPayload.slice(0, 300) } }
    const reply = response.ok && typeof payload.reply === 'string' ? payload.reply.slice(0, 6000) : ''
    if (!reply) return VOICE_UNAVAILABLE
    try { await saveMessage(userId, 'assistant', reply, undefined, conversationId || undefined) } catch (error) { console.error('[teraminiapp] voice_reply_persistence_failed', error instanceof Error ? error.message : 'unknown') }
    return reply
  } catch { return VOICE_UNAVAILABLE }
}
