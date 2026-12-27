// Module Terawhats : client serveur du micro-service integrations WhatsApp (Waxum) / Telegram.
// Multi-entreprises : chaque appel porte l'identite signee de l'entreprise (contexte tenant),
// jamais un tenant venant du client. Les routes API passent toujours par ce module.

import crypto from 'node:crypto'
import { configuredServiceUrl, requestTimeout } from '../../../lib/external-service'

type FetchLike = typeof fetch

export type TerawhatsContext = { tenant: string; user: string }

function baseUrl() {
  const base = configuredServiceUrl(process.env.TERAWHATS_URL)
  const key = String(process.env.TERAWHATS_SHARED_SECRET || '').trim()
  const contextSecret = String(process.env.TERAWHATS_CONTEXT_SECRET || '').trim()
  if (!base || !key || !contextSecret) return null
  return { base, key, contextSecret }
}

export function signTerawhatsContext({ tenant, user }: TerawhatsContext, secret = String(process.env.TERAWHATS_CONTEXT_SECRET || '').trim()): string {
  if (!secret) throw new TerawhatsUnavailable()
  const payload = JSON.stringify({ tenant, user, ts: Date.now(), nonce: crypto.randomUUID() })
  const encoded = Buffer.from(payload, 'utf8').toString('base64url')
  const signature = crypto.createHmac('sha256', secret).update(encoded).digest('hex')
  return `${encoded}.${signature}`
}

export class TerawhatsUnavailable extends Error {
  constructor() { super('TERAWHATS_UNAVAILABLE') }
}

export class TerawhatsRequestError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

async function call(ctx: TerawhatsContext, method: string, path: string, options: { body?: unknown; raw?: boolean; timeoutMs?: number } = {}, fetcher: FetchLike = fetch): Promise<unknown> {
  const config = baseUrl()
  if (!config) throw new TerawhatsUnavailable()
  let response: Response
  try {
    response = await fetcher(`${config.base}/api${path}`, {
      method,
      headers: {
        authorization: `Bearer ${config.key}`,
        'x-terawhats-context': signTerawhatsContext(ctx, config.contextSecret),
        accept: 'application/json',
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: 'no-store',
      signal: requestTimeout(options.timeoutMs ?? 20_000),
    })
  } catch { throw new TerawhatsUnavailable() }
  const text = await response.text()
  let payload: any = null
  try { payload = text ? JSON.parse(text) : null } catch { payload = null }
  if (!response.ok) {
    const message = typeof payload?.error === 'string' && payload.error ? payload.error : 'Service d’intégrations momentanément indisponible.'
    throw new TerawhatsRequestError(response.status, message)
  }
  return payload ?? {}
}

export const terawhats = {
  isConfigured: () => Boolean(baseUrl()),
  sessions: (ctx: TerawhatsContext) => call(ctx, 'GET', '/sessions') as Promise<{ sessions: any[] }>,
  createSession: (ctx: TerawhatsContext, body: { id: string; name: string }) => call(ctx, 'POST', '/sessions', { body }),
  deleteSession: (ctx: TerawhatsContext, id: string) => call(ctx, 'DELETE', `/sessions/${encodeURIComponent(id)}`),
  sessionQr: (ctx: TerawhatsContext, id: string) => call(ctx, 'GET', `/sessions/${encodeURIComponent(id)}/qr`),
  sessionQrSvg: async (ctx: TerawhatsContext, id: string): Promise<{ svg: string }> => {
    const config = baseUrl()
    if (!config) throw new TerawhatsUnavailable()
    let response: Response
    try {
      response = await fetch(`${config.base}/api/sessions/${encodeURIComponent(id)}/qr-svg`, {
        headers: { authorization: `Bearer ${config.key}`, 'x-terawhats-context': signTerawhatsContext(ctx, config.contextSecret) },
        cache: 'no-store', signal: requestTimeout(15_000),
      })
    } catch { throw new TerawhatsUnavailable() }
    if (!response.ok) throw new TerawhatsRequestError(response.status, response.status === 404 ? 'Session introuvable.' : 'QR code indisponible.')
    return { svg: await response.text() }
  },
  reconnectSession: (ctx: TerawhatsContext, id: string) => call(ctx, 'POST', `/sessions/${encodeURIComponent(id)}/reconnect`),
  provisionWebhook: (ctx: TerawhatsContext, id: string) => call(ctx, 'POST', `/sessions/${encodeURIComponent(id)}/webhook`),
  logoutSession: (ctx: TerawhatsContext, id: string) => call(ctx, 'POST', `/sessions/${encodeURIComponent(id)}/logout`),
  sessionGroups: (ctx: TerawhatsContext, id: string) => call(ctx, 'GET', `/sessions/${encodeURIComponent(id)}/groups`),
  groupInfo: (ctx: TerawhatsContext, id: string, gid: string) => call(ctx, 'GET', `/sessions/${encodeURIComponent(id)}/groups/${encodeURIComponent(gid)}/info`) as Promise<{ group: { id: string; subject: string; participants: number; desc: string } }>,
  createGroup: (ctx: TerawhatsContext, id: string, body: { subject: string; participants: string[] }) => call(ctx, 'POST', `/sessions/${encodeURIComponent(id)}/groups`, { body }) as Promise<{ group: { id: string; subject: string; participants: number } }>,
  setGroupSubject: (ctx: TerawhatsContext, id: string, gid: string, subject: string) => call(ctx, 'PUT', `/sessions/${encodeURIComponent(id)}/groups/${encodeURIComponent(gid)}/subject`, { body: { subject } }),
  leaveGroup: (ctx: TerawhatsContext, id: string, gid: string) => call(ctx, 'POST', `/sessions/${encodeURIComponent(id)}/groups/${encodeURIComponent(gid)}/leave`, { body: {} }),
  listStatuses: (ctx: TerawhatsContext, id: string) => call(ctx, 'GET', `/sessions/${encodeURIComponent(id)}/statuses`) as Promise<{ statuses: Array<{ id: string; author_jid: string; author_name: string; kind: string; body: string; created_at: string; direction: string; count: number; latest_at: string; items: Array<{ id: string; kind: string; body: string; created_at: string; direction: string }> }> }>,
  postStatus: (ctx: TerawhatsContext, id: string, body: Record<string, unknown>) => call(ctx, 'POST', `/sessions/${encodeURIComponent(id)}/statuses`, { body }),
  listChannels: (ctx: TerawhatsContext, id: string) => call(ctx, 'GET', `/sessions/${encodeURIComponent(id)}/channels`) as Promise<{ supported: boolean; channels: Array<{ id: string; name: string; description: string; subscribers: number }> }>,
  publishChannelMessage: (ctx: TerawhatsContext, id: string, body: { channelId: string; text: string }) => call(ctx, 'POST', `/sessions/${encodeURIComponent(id)}/channels`, { body }),
  getPresence: (ctx: TerawhatsContext, params: { session: string; jid: string }) => call(ctx, 'GET', `/presence?session=${encodeURIComponent(params.session)}&jid=${encodeURIComponent(params.jid)}`) as Promise<{ online: boolean; typing: boolean; lastSeen: string }>,
  contactAvatar: (ctx: TerawhatsContext, id: string, jid: string) => call(ctx, 'GET', `/sessions/${encodeURIComponent(id)}/contact-avatar?jid=${encodeURIComponent(jid)}`) as Promise<{ url: string | null }>,
  sessionContacts: (ctx: TerawhatsContext, id: string, limit = 500) => call(ctx, 'GET', `/sessions/${encodeURIComponent(id)}/contacts?limit=${limit}&offset=0&all=1`, { timeoutMs: 45_000 }) as Promise<{ contacts: Array<{ jid: string; phone: string; name: string }>; total: number }>,
  conversations: (ctx: TerawhatsContext, params: { channel?: string; limit?: number } = {}) => call(ctx, 'GET', `/conversations?channel=${encodeURIComponent(params.channel || '')}&limit=${params.limit || 500}`) as Promise<{ conversations: Array<{ remote_jid: string; channel: string; title: string; last_message: string; last_kind: string; last_direction: string; last_at: string; message_count: number }> }>,
  conversationMessages: (ctx: TerawhatsContext, params: { channel: string; remoteJid: string; limit?: number }) => call(ctx, 'GET', `/conversations/messages?channel=${encodeURIComponent(params.channel)}&remote_jid=${encodeURIComponent(params.remoteJid)}&limit=${params.limit || 200}`) as Promise<{ messages: Array<{ id: string; channel: string; direction: string; remote_jid: string; kind: string; body: string; media_name: string; media_mime: string; sender_name: string; status: string; edited?: boolean; created_at: string }> }>,
  deleteConversation: (ctx: TerawhatsContext, params: { channel: string; remoteJid: string }) => call(ctx, 'DELETE', `/conversations?channel=${encodeURIComponent(params.channel)}&remote_jid=${encodeURIComponent(params.remoteJid)}`),
  deleteMessage: (ctx: TerawhatsContext, id: string) => call(ctx, 'DELETE', `/messages?id=${encodeURIComponent(id)}`),
  markConversationRead: (ctx: TerawhatsContext, params: { channel: string; remoteJid: string }) => call(ctx, 'POST', '/conversations/read', { body: { channel: params.channel, remote_jid: params.remoteJid } }),
  unreadCount: (ctx: TerawhatsContext) => call(ctx, 'GET', '/unread') as Promise<{ total: number }>,
  editMessage: (ctx: TerawhatsContext, id: string, text: string) => call(ctx, 'POST', '/messages/edit', { body: { id, text } }),
  deleteMessageFor: (ctx: TerawhatsContext, id: string, scope: 'everyone' | 'me') => call(ctx, 'POST', '/messages/delete', { body: { id, scope } }),
  // ---- Assistant IA (automatisations) ----
  aiAutomation: (ctx: TerawhatsContext, id: string) => call(ctx, 'GET', `/sessions/${encodeURIComponent(id)}/ai`) as Promise<{ configured: boolean; settings: Record<string, unknown> }>,
  saveAiAutomation: (ctx: TerawhatsContext, id: string, body: Record<string, unknown>) => call(ctx, 'PUT', `/sessions/${encodeURIComponent(id)}/ai`, { body }) as Promise<{ configured: boolean; settings: Record<string, unknown> }>,
  testAiAssistant: (ctx: TerawhatsContext, id: string, message: string) => call(ctx, 'POST', `/sessions/${encodeURIComponent(id)}/ai/test`, { body: { message }, timeoutMs: 60_000 }) as Promise<{ ok: boolean; answer: string }>,
  aiKnowledge: (ctx: TerawhatsContext, id: string) => call(ctx, 'GET', `/sessions/${encodeURIComponent(id)}/ai/knowledge`) as Promise<{ documents: Array<{ id: string; title: string; source: string; chunks: number; created_at: string }> }>,
  addAiKnowledge: (ctx: TerawhatsContext, id: string, body: Record<string, unknown>) => call(ctx, 'POST', `/sessions/${encodeURIComponent(id)}/ai/knowledge`, { body, timeoutMs: 45_000 }),
  deleteAiKnowledge: (ctx: TerawhatsContext, id: string, docId: string) => call(ctx, 'DELETE', `/sessions/${encodeURIComponent(id)}/ai/knowledge/${encodeURIComponent(docId)}`),
  aiRecords: (ctx: TerawhatsContext, id: string, kind = '') => call(ctx, 'GET', `/sessions/${encodeURIComponent(id)}/ai/records?kind=${encodeURIComponent(kind)}`) as Promise<{ records: Array<{ id: string; kind: string; title: string; details: string; amount: string; due_at: string; customer_name: string; remote_jid: string; status: string; created_at: string }> }>,
  createAiRecord: (ctx: TerawhatsContext, id: string, body: Record<string, unknown>) => call(ctx, 'POST', `/sessions/${encodeURIComponent(id)}/ai/records`, { body }),
  aiSchedules: (ctx: TerawhatsContext, id: string) => call(ctx, 'GET', `/sessions/${encodeURIComponent(id)}/ai/schedules`) as Promise<{ schedules: Array<{ id: string; jid: string; text: string; kind: string; send_at: string; status: string; error: string }> }>,
  scheduleAiSend: (ctx: TerawhatsContext, id: string, body: Record<string, unknown>) => call(ctx, 'POST', `/sessions/${encodeURIComponent(id)}/ai/schedules`, { body }),
  cancelAiSchedule: (ctx: TerawhatsContext, id: string, scheduleId: string) => call(ctx, 'DELETE', `/sessions/${encodeURIComponent(id)}/ai/schedules/${encodeURIComponent(scheduleId)}`),
  broadcastWhatsApp: (ctx: TerawhatsContext, id: string, body: { to: string[]; text: string }) => call(ctx, 'POST', `/sessions/${encodeURIComponent(id)}/broadcast`, { body, timeoutMs: 60_000 }) as Promise<{ results: Array<{ to: string; ok: boolean; message_id?: string; error?: string }> }>,
  listBroadcasts: (ctx: TerawhatsContext, limit = 5) => call(ctx, 'GET', `/broadcasts?limit=${limit}`) as Promise<{ broadcasts: Array<{ id: string; session_id: string; job_id: string; total: number; sent: number; failed: number; status: string; message?: string; created_at: string; updated_at: string }> }>,
  deleteBroadcast: (ctx: TerawhatsContext, id: string) => call(ctx, 'DELETE', `/broadcasts/${encodeURIComponent(id)}`) as Promise<{ ok: boolean; id: string }>,
  retryBroadcast: (ctx: TerawhatsContext, id: string) => call(ctx, 'POST', `/broadcasts/${encodeURIComponent(id)}/retry`, { body: {} }) as Promise<{ ok: boolean; id: string; status: string }>,
  broadcastRecipients: (ctx: TerawhatsContext, id: string, status = '') => call(ctx, 'GET', `/broadcasts/${encodeURIComponent(id)}/recipients?status=${encodeURIComponent(status)}`) as Promise<{ broadcast_id: string; message: string; counts: { sent: number; failed: number; pending: number }; recipients: Array<{ jid: string; phone: string; status: string; error: string; message_id: string; updated_at: string }> }>,
  pacingSettings: (ctx: TerawhatsContext, id: string) => call(ctx, 'GET', `/sessions/${encodeURIComponent(id)}/pacing`) as Promise<{ delayMs: number; dailyQuota: number; sentToday: number; remainingToday: number }>,
  setPacingSettings: (ctx: TerawhatsContext, id: string, body: { delayMs?: number; dailyQuota?: number }) => call(ctx, 'POST', `/sessions/${encodeURIComponent(id)}/pacing`, { body }) as Promise<{ delayMs: number; dailyQuota: number; sentToday: number; remainingToday: number }>,
  sendWhatsApp: (ctx: TerawhatsContext, id: string, body: Record<string, unknown>) => call(ctx, 'POST', `/sessions/${encodeURIComponent(id)}/messages`, { body, timeoutMs: 30_000 }),
  bots: (ctx: TerawhatsContext) => call(ctx, 'GET', '/telegram/bots') as Promise<{ bots: any[] }>,
  managedBotStatus: (ctx: TerawhatsContext) => call(ctx, 'GET', '/telegram/managed') as Promise<{ configured: boolean; ready: boolean; manager?: string; name?: string }>,
  createManagedBotLink: (ctx: TerawhatsContext, body: { name: string; username?: string }) => call(ctx, 'POST', '/telegram/managed/link', { body }) as Promise<{ url: string; username: string; manager: string; name: string }>,
  addBot: (ctx: TerawhatsContext, body: { token: string; name: string }) => call(ctx, 'POST', '/telegram/bots', { body }),
  updateBot: (ctx: TerawhatsContext, id: string, body: { name?: string; enabled?: boolean }) => call(ctx, 'PATCH', `/telegram/bots/${encodeURIComponent(id)}`, { body }),
  deleteBot: (ctx: TerawhatsContext, id: string) => call(ctx, 'DELETE', `/telegram/bots/${encodeURIComponent(id)}`),
  botChats: (ctx: TerawhatsContext, id: string) => call(ctx, 'GET', `/telegram/bots/${encodeURIComponent(id)}/chats`) as Promise<{ chats: any[] }>,
  addBotChat: (ctx: TerawhatsContext, id: string, chatId: string) => call(ctx, 'POST', `/telegram/bots/${encodeURIComponent(id)}/chats`, { body: { chatId } }),
  syncBot: (ctx: TerawhatsContext, id: string) => call(ctx, 'POST', `/telegram/bots/${encodeURIComponent(id)}/sync`),
  sendTelegram: (ctx: TerawhatsContext, id: string, body: { chatId: string; text: string }) => call(ctx, 'POST', `/telegram/bots/${encodeURIComponent(id)}/messages`, { body }),
  removeChat: (ctx: TerawhatsContext, id: string) => call(ctx, 'DELETE', `/telegram/chats/${encodeURIComponent(id)}`),
  messages: (ctx: TerawhatsContext, query: { channel?: string; remote_jid?: string; limit?: number } = {}) => {
    const params = new URLSearchParams()
    if (query.channel) params.set('channel', query.channel)
    if (query.remote_jid) params.set('remote_jid', query.remote_jid)
    if (query.limit) params.set('limit', String(query.limit))
    const suffix = params.toString()
    return call(ctx, 'GET', `/messages${suffix ? `?${suffix}` : ''}`) as Promise<{ messages: any[] }>
  },
  messageMedia: async (ctx: TerawhatsContext, id: string, range?: string): Promise<{ status: number; headers: Headers; body: ReadableStream<Uint8Array> | null }> => {
    const config = baseUrl()
    if (!config) throw new TerawhatsUnavailable()
    let response: Response
    try {
      response = await fetch(`${config.base}/api/messages/media?id=${encodeURIComponent(id)}`, {
        headers: {
          authorization: `Bearer ${config.key}`,
          'x-terawhats-context': signTerawhatsContext(ctx, config.contextSecret),
          ...(range ? { range } : {}),
        },
        cache: 'no-store', signal: requestTimeout(90_000),
      })
    } catch { throw new TerawhatsUnavailable() }
    if (!response.ok) {
      let message = 'Média indisponible.'
      try { const payload = await response.json(); if (typeof payload?.error === 'string') message = payload.error } catch { /* corps non JSON */ }
      throw new TerawhatsRequestError(response.status, message)
    }
    return { status: response.status, headers: response.headers, body: response.body }
  },
  stats: (ctx: TerawhatsContext) => call(ctx, 'GET', '/stats') as Promise<{ stats: Record<string, number> }>,
}
