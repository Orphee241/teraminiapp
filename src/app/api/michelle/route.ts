import crypto from 'node:crypto'
import { Agent } from 'undici'
import { NextRequest, NextResponse } from 'next/server'
import { authenticate, authHeaders, requireSameOrigin } from '../_auth'
import { validMessage } from '../../../lib/input-security'
import { saveMessage, activeMessages, getConversationMessages } from '../../../modules/conversations/server/repository'
import { createMichelleUserContext } from '../../../modules/michelle-tools/server/repository'
import { getProfile } from '../../../modules/profiles/server/repository'
import { readBoundedJson, RequestBodyLimitError } from '../../../lib/request-body'
import { takeRateLimit } from '../../../lib/rate-limit'
import { enforcePersistentRateLimit } from '../../../lib/request-security'
import { configuredServiceUrl, requestTimeout } from '../../../lib/external-service'
const michelleUrl = () => configuredServiceUrl(process.env.MICHELLE_API_URL) || 'https://164.68.101.107'
const appPublicOrigin = () => configuredServiceUrl(process.env.APP_PUBLIC_URL) || 'https://app.terainterface.com'
const michelleRequest = (url: string, init: RequestInit) => { const directOrigin = new URL(url).hostname === '164.68.101.107'; return fetch(url, directOrigin ? { ...init, headers: { ...(init.headers as Record<string, string>), host: 'michelle-api.terainterface.com' }, dispatcher: new Agent({ connect: { rejectUnauthorized: false, servername: 'michelle-api.terainterface.com' } }) } as RequestInit & { dispatcher: Agent } : init) }
export async function POST(request: NextRequest) {
  const requestId = crypto.randomUUID()
  const originError = requireSameOrigin(request); if (originError) return originError
  const auth = await authenticate(request); if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  if (!takeRateLimit(`michelle:user:${userId}`, 20, 60_000) || !takeRateLimit('michelle:global', 600, 60_000)) return NextResponse.json({ error: 'Trop de messages rapprochés. Réessayez dans un instant.' }, { status: 429 })
  const persistedLimit = await enforcePersistentRateLimit(userId, 'michelle', 20, 600, 60_000)
  if (!persistedLimit.available) return NextResponse.json({ error: 'Michelle est momentanément indisponible.' }, { status: 503 })
  if (!persistedLimit.allowed) return NextResponse.json({ error: 'Trop de messages rapprochés. Réessayez dans un instant.' }, { status: 429 })
  let body: any
  try { body = await readBoundedJson(request, 16 * 1024) } catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Message trop volumineux.' : 'Message invalide.' }, { status: tooLarge ? 413 : 400 }) }
  let message = ''; try { message = validMessage(body?.message) } catch { return NextResponse.json({ error: 'Message requis ou trop long.' }, { status: 400 }) }
  const url = michelleUrl(); const key = process.env.MICHELLE_API_KEY || ''; if (!url || !key) return NextResponse.json({ error: 'Service Michelle non configuré.' }, { status: 503 })
  const telegramId = userId
  const requestedConversationId = (request.headers.get('x-conversation-id') || '').trim(); const conversation = (requestedConversationId && /^[a-f0-9-]{36}$/i.test(requestedConversationId) ? await getConversationMessages(telegramId, requestedConversationId).catch(() => null) : null) || await activeMessages(telegramId).catch(() => ({ conversation: null, messages: [] }))
  const previousMessages = conversation.messages.slice(-12).map((item: any) => ({ role: item.role, content: item.text }))
  try { const response = await michelleRequest(`${url}/v1/assist`, { method: 'POST', headers: { ...authHeaders(request), 'x-michelle-request-id': requestId }, body: JSON.stringify({ application: 'terainterface-miniapp', tenant_id: `telegram:${telegramId}`, user_id: telegramId, message, conversation_id: conversation.conversation?.id, previous_messages: previousMessages, context: { screen: 'miniapp_michelle', channel: 'telegram', company_profile: await getProfile(telegramId).catch(() => null) }, scopes: ['company:public', 'services:read', 'documents:self', 'orders:self'], tool_gateway: { url: `${appPublicOrigin()}/api/michelle/tools`, protocol: 'hmac-sha256', version: 1, user_context: createMichelleUserContext(telegramId, process.env.MICHELLE_TOOLS_SHARED_SECRET || ''), shared_secret: process.env.MICHELLE_TOOLS_SHARED_SECRET || '' } }), cache: 'no-store', signal: requestTimeout(60_000) }); const rawPayload = await response.text(); let payload: any = {}; try { payload = JSON.parse(rawPayload) } catch { payload = { error: rawPayload.slice(0, 300) } } const reply = response.ok && typeof payload.reply === 'string' ? payload.reply.slice(0, 6000) : ''; if (reply) { try { await saveMessage(telegramId, 'assistant', reply, undefined, conversation.conversation?.id ? String(conversation.conversation.id) : undefined) } catch (error) { console.error('[teraminiapp] michelle_reply_persistence_failed', error instanceof Error ? error.message : 'unknown') } }  if (!response.ok || !reply) { const safeError = typeof payload.error === 'string' ? payload.error.replace(/[\\r\\n]+/g, ' ').slice(0, 240) : 'unknown'; console.error(`[teraminiapp] michelle_upstream_failed request_id=${requestId} status=${response.status} response_error=${safeError}`) } return response.ok && reply ? NextResponse.json({ reply, request_id: requestId }, { status: 200 }) : NextResponse.json({ error: 'Michelle est momentanément indisponible.', request_id: requestId }, { status: 503 }) } catch { return NextResponse.json({ error: 'Michelle est momentanément indisponible.' }, { status: 503 }) }
}
