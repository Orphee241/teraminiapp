'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Play, Pause, Download, X, Volume2, VolumeX } from 'lucide-react'
import { fetchAvatar } from './terawhats-avatar'

/* ── Cache des médias WhatsApp ───────────────────────────────────────────────────────────────
 * Un média est téléchargé une seule fois puis réutilisé partout :
 *  - mémoire (Map de blob URL) pour la session en cours : zéro latence ;
 *  - Cache Storage (Cache API) pour survivre aux changements de page et au rechargement :
 *    un média déjà vu s'affiche immédiatement, sans redemander au serveur. */

const MEDIA_CACHE_NAME = 'terawhats-media-v1'
const mediaBlobCache = new Map<string, string>()
export function resetTerawhatsMediaCache() { mediaBlobCache.clear() }

function mediaCacheKey(messageId: string) { return `/terawhats-media-cache/${encodeURIComponent(messageId)}` }

async function openMediaCache(): Promise<Cache | null> {
  try {
    if (typeof caches === 'undefined') return null
    return await caches.open(MEDIA_CACHE_NAME)
  } catch { return null }
}

/** Met le blob en cache mémoire et renvoie la blob URL correspondante. */
function attachBlobToMemory(messageId: string, blob: Blob) {
  const existing = mediaBlobCache.get(messageId)
  if (existing) return existing
  const blobUrl = URL.createObjectURL(blob)
  mediaBlobCache.set(messageId, blobUrl)
  return blobUrl
}

/** Télécharge un média une seule fois : cache mémoire → Cache Storage → réseau (puis stockage). */
async function loadMediaBlob(messageId: string, initData: string, signal?: AbortSignal): Promise<Blob> {
  const cachedUrl = mediaBlobCache.get(messageId)
  if (cachedUrl) {
    try { return await (await fetch(cachedUrl, { signal })).blob() } catch { /* blob révoqué : recharger */ }
  }
  const cache = await openMediaCache()
  const key = mediaCacheKey(messageId)
  if (cache) {
    const hit = await cache.match(key).catch(() => undefined)
    if (hit) { const blob = await hit.blob(); attachBlobToMemory(messageId, blob); return blob }
  }
  const response = await fetch(`/api/services/terawhats/media?id=${encodeURIComponent(messageId)}`, {
    headers: initData ? { 'x-telegram-init-data': initData } : {},
    cache: 'no-store', signal,
  })
  if (!response.ok) throw new Error('media')
  const blob = await response.blob()
  attachBlobToMemory(messageId, blob)
  if (cache) await cache.put(key, new Response(blob, { headers: { 'content-type': blob.type || 'application/octet-stream' } })).catch(() => undefined)
  return blob
}

/** Précharge en arrière-plan les médias d'une conversation (3 à la fois) : chacun est téléchargé
 *  une seule fois puis servi instantanément depuis le cache, même après avoir quitté l'écran. */
export async function preloadTerawhatsMedia(messageIds: string[], initData: string, concurrency = 3) {
  const pending = Array.from(new Set(messageIds.filter((id) => id && !mediaBlobCache.has(id))))
  if (pending.length === 0) return
  const cache = await openMediaCache()
  let index = 0
  const worker = async () => {
    while (index < pending.length) {
      const id = pending[index++]
      if (mediaBlobCache.has(id)) continue
      try {
        if (cache) {
          const hit = await cache.match(mediaCacheKey(id)).catch(() => undefined)
          if (hit) { attachBlobToMemory(id, await hit.blob()); continue }
        }
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 60_000)
        try { await loadMediaBlob(id, initData, controller.signal) } finally { clearTimeout(timer) }
      } catch { /* média indisponible : nouvelle tentative à l'ouverture */ }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, pending.length) }, () => worker()))
}

/** Charge un média depuis le cache et renvoie une blob URL stable. */
function useTerawhatsMedia(messageId: string, initData: string) {
  const [url, setUrl] = useState(() => mediaBlobCache.get(messageId) || '')
  const [mime, setMime] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const cached = mediaBlobCache.get(messageId)
    if (cached) { setUrl(cached); setFailed(false); return }
    let cancelled = false
    const controller = new AbortController()
    loadMediaBlob(messageId, initData, controller.signal)
      .then(blob => { if (!cancelled) { setMime(blob.type || ''); setUrl(attachBlobToMemory(messageId, blob)); setFailed(false) } })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true; controller.abort() }
  }, [messageId, initData])
  return { url, mime, failed }
}

/** Extension lisible a partir du type MIME (pour nommer le fichier telecharge). */
export function extensionFromMime(mime: string) {
  const map: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/3gpp': '3gp', 'video/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a' }
  return map[(mime || '').split(';')[0].trim().toLowerCase()] || ''
}

function formatSeconds(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds || 0))
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`
}

/* ── Visionneuse plein écran (image ou vidéo), façon WhatsApp ─────────────────────────────── */

/** Plein écran média : fond noir, image centrée, vidéo avec lecture automatique, barre de
 *  progression et son ; la croix en haut à droite indique clairement comment fermer. */
function MediaViewer({ kind, url, name, extension, contactName, contactPhone, contactInitial, onClose }: { kind: 'image' | 'video'; url: string; name?: string; extension?: string; contactName?: string; contactPhone?: string; contactInitial?: string; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [current, setCurrent] = useState(0)
  const [total, setTotal] = useState(0)
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = previous }
  }, [onClose])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    // Comme WhatsApp : la vidéo démarre dès l'ouverture de la visionneuse.
    void video.play().catch(() => setPlaying(false))
  }, [])

  const togglePlay = () => {
    const video = videoRef.current; if (!video) return
    if (video.paused) void video.play().catch(() => undefined); else video.pause()
  }
  const seek = (event: React.MouseEvent<HTMLDivElement>) => {
    const video = videoRef.current; if (!video) return
    const limit = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : total
    if (!limit) return
    const rect = event.currentTarget.getBoundingClientRect()
    video.currentTime = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * limit
  }
  const toggleMute = () => {
    const video = videoRef.current; if (!video) return
    video.muted = !video.muted; setMuted(video.muted)
  }
  // Telechargement reel du fichier (pas un nouvel onglet ni un plein ecran) : le blob est deja en cache.
  const download = async () => {
    const base = (name || (kind === 'video' ? 'video' : 'image')).replace(/\.[A-Za-z0-9]{1,5}$/, '')
    const filename = base + (extension ? `.${extension}` : '')
    try {
      const response = await fetch(url)
      const blob = await response.blob()
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
    } catch { window.open(url, '_blank') }
  }

  return (
    <div className="tw-viewer" role="dialog" aria-modal="true" aria-label={kind === 'video' ? 'Vidéo' : 'Image'} onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className="tw-viewer-top">
        <button type="button" className="tw-viewer-btn tw-viewer-download" onClick={download} aria-label="Télécharger"><Download size={19} /></button>
        <button type="button" className="tw-viewer-close" onClick={onClose} aria-label="Fermer"><X size={22} /></button>
      </div>
      {(contactName || contactPhone) && !contactInitial && (
        <div className="tw-viewer-contact">
          {contactName && <strong>{contactName}</strong>}
          {contactPhone && <small>{contactPhone}</small>}
        </div>
      )}
      {contactInitial !== undefined && (
        <div className="tw-profile-view" role="dialog" aria-modal="true" aria-label={`Photo de ${contactName || 'contact'}`} onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
          <div className="tw-profile-card">
            <div className="tw-profile-photo">
              {contactInitial ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt={contactName || 'Photo de profil'} />
              ) : (
                <span className="tw-profile-initial">{(contactName || '?').slice(0, 1).toUpperCase()}</span>
              )}
            </div>
            {contactName && <h3 className="tw-profile-name">{contactName}</h3>}
            {contactPhone && <p className="tw-profile-phone">{contactPhone}</p>}
          </div>
        </div>
      )}
      {kind === 'image' ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="tw-viewer-image" src={url} alt={name || 'Image WhatsApp'} />
      ) : (
        <>
          <video ref={videoRef} className="tw-viewer-video" src={url} playsInline preload="auto" onClick={togglePlay}
            onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
            onLoadedMetadata={event => { if (Number.isFinite(event.currentTarget.duration)) setTotal(event.currentTarget.duration) }}
            onTimeUpdate={event => { const v = event.currentTarget; setCurrent(v.currentTime); if (Number.isFinite(v.duration) && v.duration > 0) setProgress((v.currentTime / v.duration) * 100) }}
            onEnded={() => { setPlaying(false); setProgress(100) }} />
          <div className="tw-viewer-controls">
            <button type="button" className="tw-viewer-btn" onClick={togglePlay} aria-label={playing ? 'Mettre en pause' : 'Lire la vidéo'}>{playing ? <Pause size={20} /> : <Play size={20} />}</button>
            <div className="tw-viewer-track" onClick={seek} role="slider" aria-label="Progression de la vidéo" aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(current)}>
              <span className="tw-viewer-progress" style={{ width: `${progress}%` }} />
            </div>
            <span className="tw-viewer-time">{formatSeconds(current)} / {formatSeconds(total)}</span>
            <button type="button" className="tw-viewer-btn" onClick={toggleMute} aria-label={muted ? 'Activer le son' : 'Couper le son'}>{muted ? <VolumeX size={19} /> : <Volume2 size={19} />}</button>
          </div>
        </>
      )}
    </div>
  )
}

// Contexte partagé pour que la visionneuse soit montée une seule fois par l'espace Terawhats.
type ViewerState = { kind: 'image' | 'video'; url: string; name?: string; extension?: string; contactName?: string; contactPhone?: string; contactPhoto?: boolean } | null
// contactPhoto: true = url est la photo de profil du contact ; false = pas de photo (initiale affichée)
const ViewerContext = React.createContext<(state: ViewerState) => void>(() => undefined)
export function TerawhatsMediaViewerHost({ children }: { children?: React.ReactNode }) {
  const [viewer, setViewer] = useState<ViewerState>(null)
  const openContact = React.useCallback((info: { contactName?: string; contactPhone?: string; avatarUrl?: string | null; initData?: string; sessionId?: string; jid?: string }) => {
    // Aperçu du destinataire comme WhatsApp : photo (ou initiale) agrandie + nom + numéro.
    const show = (url: string | null) => setViewer({ kind: 'image', url: url || '', contactName: info.contactName, contactPhone: info.contactPhone, contactPhoto: Boolean(url) })
    if (info.avatarUrl) { show(info.avatarUrl); return }
    if (info.jid && info.initData && info.sessionId && !info.jid.includes('@g.us')) {
      void fetchAvatar(info.initData, info.sessionId, info.jid).then(show).catch(() => show(null))
      return
    }
    show(null)
  }, [])
  return (
    <ViewerContext.Provider value={setViewer}>
      <OpenContactContext.Provider value={openContact}>
        {children}
        {viewer && <MediaViewer kind={viewer.kind} url={viewer.url} name={viewer.name} extension={viewer.extension} contactName={viewer.contactName} contactPhone={viewer.contactPhone} contactInitial={viewer.contactPhoto !== undefined ? (viewer.contactPhoto ? 'photo' : '') : undefined} onClose={() => setViewer(null)} />}
      </OpenContactContext.Provider>
    </ViewerContext.Provider>
  )
}

// Contexte « aperçu du contact » (photo agrandie + nom + numéro), utilisable partout dans l'espace.
export type ContactPreviewInfo = { contactName?: string; contactPhone?: string; avatarUrl?: string | null; initData?: string; sessionId?: string; jid?: string }
const OpenContactContext = React.createContext<(info: ContactPreviewInfo) => void>(() => undefined)
export const useOpenContactPreview = () => React.useContext(OpenContactContext)

/** Les composants média doivent être rendus à l'intérieur de <TerawhatsMediaViewerHost> pour ouvrir la visionneuse. */
const useOpenViewer = () => React.useContext(ViewerContext)

/** Image WhatsApp dans une bulle : clic → plein écran directement. */
export function TerawhatsImage({ messageId, initData, contactName, contactPhone }: { messageId: string; initData: string; contactName?: string; contactPhone?: string }) {
  const { url, mime, failed } = useTerawhatsMedia(messageId, initData)
  const openViewer = useOpenViewer()
  if (failed) return <span className="tw-media-failed">Image indisponible</span>
  if (!url) return <span className="tw-media-loading" aria-label="Chargement de l’image" role="status" />
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="tw-media-image" src={url} alt="Image WhatsApp" onClick={event => { event.stopPropagation(); openViewer({ kind: 'image', url, name: 'Image WhatsApp', extension: extensionFromMime(mime), contactName, contactPhone }) }} />
  )
}

/** Vidéo WhatsApp : grande vignette avec bouton lecture central ; le clic ouvre la vidéo en plein écran. */
export function TerawhatsVideo({ messageId, initData, seconds, contactName, contactPhone }: { messageId: string; initData: string; seconds?: number; contactName?: string; contactPhone?: string }) {
  const { url, mime, failed } = useTerawhatsMedia(messageId, initData)
  const openViewer = useOpenViewer()
  if (failed) return <span className="tw-media-failed">Vidéo indisponible</span>
  if (!url) return <span className="tw-media-loading tw-media-loading-video" aria-label="Chargement de la vidéo" role="status" />
  return (
    <button type="button" className="tw-video-thumb" onClick={event => { event.stopPropagation(); openViewer({ kind: 'video', url, name: 'Vidéo', extension: extensionFromMime(mime), contactName, contactPhone }) }} aria-label="Lire la vidéo en plein écran">
      <video className="tw-video-preview" src={url} playsInline muted preload="metadata" />
      <span className="tw-video-play" aria-hidden="true"><Play size={26} /></span>
      {seconds ? <span className="tw-video-duration">{formatSeconds(seconds)}</span> : null}
    </button>
  )
}

/** Audio WhatsApp (note vocale ou fichier) : lecture/pause + barre de progression. */
export function TerawhatsAudio({ messageId, initData, seconds }: { messageId: string; initData: string; seconds?: number }) {
  const { url, failed } = useTerawhatsMedia(messageId, initData)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [total, setTotal] = useState(seconds || 0)
  if (failed) return <span className="tw-media-failed">Audio indisponible</span>
  if (!url) return <span className="tw-media-loading" aria-label="Chargement de l’audio" role="status" />
  const shownTotal = total || seconds || 0
  const progress = shownTotal ? Math.min(100, (current / shownTotal) * 100) : 0
  const toggle = () => {
    const audio = audioRef.current; if (!audio) return
    if (audio.paused) void audio.play().catch(() => undefined); else audio.pause()
  }
  const seek = (event: React.MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current; if (!audio) return
    const limit = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : shownTotal
    if (!limit) return
    const rect = event.currentTarget.getBoundingClientRect()
    audio.currentTime = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * limit
  }
  return (
    <div className="tw-audio-player">
      <audio ref={audioRef} src={url} preload="metadata"
        onLoadedMetadata={event => { if (Number.isFinite(event.currentTarget.duration)) setTotal(event.currentTarget.duration) }}
        onTimeUpdate={event => setCurrent(event.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setCurrent(0) }} />
      <button type="button" className="tw-audio-play" onClick={toggle} aria-label={playing ? 'Mettre en pause' : 'Lire l’audio'}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
      <div className="tw-audio-track" onClick={seek} role="slider" aria-label="Audio" aria-valuemin={0} aria-valuemax={Math.round(shownTotal)} aria-valuenow={Math.round(current)}>
        <span className="tw-audio-progress" style={{ width: `${progress}%` }} />
      </div>
      <span className="tw-audio-time">{formatSeconds(playing || current > 0 ? Math.max(0, shownTotal - current) : shownTotal)}</span>
    </div>
  )
}

/** Document WhatsApp : lien de téléchargement (le média passe par le proxy authentifié). */
export function TerawhatsDocument({ messageId, initData, name }: { messageId: string; initData: string; name?: string }) {
  const { url, failed } = useTerawhatsMedia(messageId, initData)
  if (failed) return <span className="tw-media-failed">Document indisponible</span>
  if (!url) return <span className="tw-media-loading" aria-label="Chargement du document" role="status" />
  return <a className="tw-media-document" href={url} download={name || 'document'} onClick={event => event.stopPropagation()}><Download size={14} /> {name || 'Télécharger le document'}</a>
}
