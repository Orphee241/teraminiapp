'use client'

// Photos de profil WhatsApp (annuaire) : cache module partagé par la conversation
// et les listes de destinataires de campagne.

import React from 'react'

const avatarCache = new Map<string, { url: string | null; at: number }>()
const AVATAR_TTL_MS = 10 * 60 * 1000

export async function fetchAvatar(initData: string, sessionId: string, jid: string): Promise<string | null> {
  const key = `${sessionId}:${jid}`
  const cached = avatarCache.get(key)
  if (cached && Date.now() - cached.at < (cached.url ? AVATAR_TTL_MS : 2 * 60 * 1000)) return cached.url
  try {
    const response = await fetch(`/api/services/terawhats?view=avatar&session=${encodeURIComponent(sessionId)}&jid=${encodeURIComponent(jid)}`, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
    if (!response.ok) { avatarCache.set(key, { url: null, at: Date.now() }); return null }
    const payload = await response.json()
    const url = typeof payload?.url === 'string' && payload.url ? payload.url : null
    avatarCache.set(key, { url, at: Date.now() })
    return url
  } catch { return null }
}

/** Avatar : photo WhatsApp si disponible, sinon initiale. */
export function ContactAvatar({ initData, sessionId, jid, label, small }: { initData: string; sessionId: string; jid: string; label: string; small?: boolean }) {
  const [url, setUrl] = React.useState<string | null>(() => avatarCache.get(`${sessionId}:${jid}`)?.url ?? null)
  React.useEffect(() => {
    if (!initData || !sessionId || !jid || jid.includes('@g.us')) { setUrl(null); return }
    let cancelled = false
    void fetchAvatar(initData, sessionId, jid).then((value) => { if (!cancelled) setUrl(value) })
    return () => { cancelled = true }
  }, [initData, sessionId, jid])
  return (
    <span className={`tw-avatar${small ? ' small' : ''}${url ? ' has-photo' : ''}`}>
      {url ? <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setUrl(null)} /> : (label || '?').slice(0, 1).toUpperCase()}
    </span>
  )
}
