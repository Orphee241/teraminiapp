// Module Terawhats : client serveur du micro-service integrations WhatsApp (Waxum) / Telegram.
// Les routes API ne parlent jamais directement au service : elles passent par ce module.

import { configuredServiceUrl, requestTimeout } from '../../../lib/external-service'

type FetchLike = typeof fetch

function baseUrl() {
  const base = configuredServiceUrl(process.env.TERAWHATS_URL)
  const key = String(process.env.TERAWHATS_SHARED_SECRET || '').trim()
  if (!base || !key) return null
  return { base, key }
}

export class TerawhatsUnavailable extends Error {
  constructor() { super('TERAWHATS_UNAVAILABLE') }
}

export class TerawhatsRequestError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

async function call(method: string, path: string, options: { body?: unknown; raw?: boolean; timeoutMs?: number } = {}, fetcher: FetchLike = fetch): Promise<unknown> {
  const config = baseUrl()
  if (!config) throw new TerawhatsUnavailable()
  let response: Response
  try {
    response = await fetcher(`${config.base}/api${path}`, {
      method,
      headers: { authorization: `Bearer ${config.key}`, accept: 'application/json', ...(options.body === undefined ? {} : { 'content-type': 'application/json' }) },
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
  sessions: () => call('GET', '/sessions') as Promise<{ sessions: any[] }>,
  createSession: (body: { id: string; name: string }) => call('POST', '/sessions', { body }),
  deleteSession: (id: string) => call('DELETE', `/sessions/${encodeURIComponent(id)}`),
  sessionQr: (id: string) => call('GET', `/sessions/${encodeURIComponent(id)}/qr`),
  sessionQrSvg: async (id: string): Promise<{ svg: string }> => {
    const config = baseUrl()
    if (!config) throw new TerawhatsUnavailable()
    let response: Response
    try { response = await fetch(`${config.base}/api/sessions/${encodeURIComponent(id)}/qr-svg`, { headers: { authorization: `Bearer ${config.key}` }, cache: 'no-store', signal: requestTimeout(15_000) }) }
    catch { throw new TerawhatsUnavailable() }
    if (!response.ok) throw new TerawhatsRequestError(response.status, 'QR code indisponible.')
    return { svg: await response.text() }
  },
  reconnectSession: (id: string) => call('POST', `/sessions/${encodeURIComponent(id)}/reconnect`),
  provisionWebhook: (id: string) => call('POST', `/sessions/${encodeURIComponent(id)}/webhook`),
  logoutSession: (id: string) => call('POST', `/sessions/${encodeURIComponent(id)}/logout`),
  sessionGroups: (id: string) => call('GET', `/sessions/${encodeURIComponent(id)}/groups`),
  sendWhatsApp: (id: string, body: Record<string, unknown>) => call('POST', `/sessions/${encodeURIComponent(id)}/messages`, { body, timeoutMs: 30_000 }),
  bots: () => call('GET', '/telegram/bots') as Promise<{ bots: any[] }>,
  addBot: (body: { token: string; name: string }) => call('POST', '/telegram/bots', { body }),
  updateBot: (id: string, body: { name?: string; enabled?: boolean }) => call('PATCH', `/telegram/bots/${encodeURIComponent(id)}`, { body }),
  deleteBot: (id: string) => call('DELETE', `/telegram/bots/${encodeURIComponent(id)}`),
  botChats: (id: string) => call('GET', `/telegram/bots/${encodeURIComponent(id)}/chats`) as Promise<{ chats: any[] }>,
  addBotChat: (id: string, chatId: string) => call('POST', `/telegram/bots/${encodeURIComponent(id)}/chats`, { body: { chatId } }),
  syncBot: (id: string) => call('POST', `/telegram/bots/${encodeURIComponent(id)}/sync`),
  sendTelegram: (id: string, body: { chatId: string; text: string }) => call('POST', `/telegram/bots/${encodeURIComponent(id)}/messages`, { body }),
  removeChat: (id: string) => call('DELETE', `/telegram/chats/${encodeURIComponent(id)}`),
  messages: (query: { channel?: string; remote_jid?: string; limit?: number } = {}) => {
    const params = new URLSearchParams()
    if (query.channel) params.set('channel', query.channel)
    if (query.remote_jid) params.set('remote_jid', query.remote_jid)
    if (query.limit) params.set('limit', String(query.limit))
    const suffix = params.toString()
    return call('GET', `/messages${suffix ? `?${suffix}` : ''}`) as Promise<{ messages: any[] }>
  },
  stats: () => call('GET', '/stats') as Promise<{ stats: Record<string, number> }>,
}
