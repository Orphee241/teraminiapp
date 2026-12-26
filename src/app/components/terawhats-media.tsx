'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Play, Pause, Download, X, Volume2, VolumeX } from 'lucide-react'

/** Cache module des médias WhatsApp déjà chargés (blob URL) — évite de re-télécharger à chaque rendu. */
const mediaBlobCache = new Map<string, string>()
export function resetTerawhatsMediaCache() { mediaBlobCache.clear() }

function formatSeconds(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds || 0))
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`
}

/** Charge un média via fetch authentifié (x-telegram-init-data) et renvoie une blob URL. */
function useTerawhatsMedia(messageId: string, initData: string) {
  const key = `${messageId}`
  const [url, setUrl] = useState(() => mediaBlobCache.get(key) || '')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const cached = mediaBlobCache.get(key)
    if (cached) { setUrl(cached); return }
    let cancelled = false
    const controller = new AbortController()
    fetch(`/api/services/terawhats/media?id=${encodeURIComponent(messageId)}`, {
      headers: initData ? { 'x-telegram-init-data': initData } : {},
      cache: 'no-store', signal: controller.signal,
    })
      .then(response => { if (!response.ok) throw new Error('media'); return response.blob() })
      .then(blob => {
        const blobUrl = URL.createObjectURL(blob)
        mediaBlobCache.set(key, blobUrl)
        if (!cancelled) setUrl(blobUrl)
      })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true; controller.abort() }
  }, [key, initData])
  return { url, failed }
}

/* ── Visionneuse plein écran (image ou vidéo), façon WhatsApp ─────────────────────────────── */

/** Plein écran média : fond noir, image centrée (tap pour masquer les contrôles), vidéo avec
 *  lecture automatique, barre de progression, muet, téléchargement et fermeture. */
function MediaViewer({ kind, url, name, onClose }: { kind: 'image' | 'video'; url: string; name?: string; onClose: () => void }) {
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

  return (
    <div className="tw-viewer" role="dialog" aria-modal="true" aria-label={kind === 'video' ? 'Vidéo' : 'Image'} onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className="tw-viewer-top">
        <button type="button" className="tw-viewer-btn" onClick={onClose} aria-label="Fermer"><X size={22} /></button>
      </div>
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
type ViewerState = { kind: 'image' | 'video'; url: string; name?: string } | null
const ViewerContext = React.createContext<(state: ViewerState) => void>(() => undefined)
export function TerawhatsMediaViewerHost({ children }: { children?: React.ReactNode }) {
  const [viewer, setViewer] = useState<ViewerState>(null)
  return (
    <ViewerContext.Provider value={setViewer}>
      {children}
      {viewer && <MediaViewer kind={viewer.kind} url={viewer.url} name={viewer.name} onClose={() => setViewer(null)} />}
    </ViewerContext.Provider>
  )
}

/** Les composants média doivent être rendus à l'intérieur de <TerawhatsMediaViewerHost> pour ouvrir la visionneuse. */
const useOpenViewer = () => React.useContext(ViewerContext)

/** Image WhatsApp dans une bulle : clic → plein écran directement. */
export function TerawhatsImage({ messageId, initData }: { messageId: string; initData: string }) {
  const { url, failed } = useTerawhatsMedia(messageId, initData)
  const openViewer = useOpenViewer()
  if (failed) return <span className="tw-media-failed">Image indisponible</span>
  if (!url) return <span className="tw-media-loading" aria-label="Chargement de l’image" role="status" />
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="tw-media-image" src={url} alt="Image WhatsApp" loading="lazy" onClick={event => { event.stopPropagation(); openViewer({ kind: 'image', url, name: 'Image WhatsApp' }) }} />
  )
}

/** Vidéo WhatsApp : grande vignette avec bouton lecture central ; le clic ouvre la vidéo en plein écran. */
export function TerawhatsVideo({ messageId, initData, seconds }: { messageId: string; initData: string; seconds?: number }) {
  const { url, failed } = useTerawhatsMedia(messageId, initData)
  const openViewer = useOpenViewer()
  if (failed) return <span className="tw-media-failed">Vidéo indisponible</span>
  if (!url) return <span className="tw-media-loading tw-media-loading-video" aria-label="Chargement de la vidéo" role="status" />
  return (
    <button type="button" className="tw-video-thumb" onClick={event => { event.stopPropagation(); openViewer({ kind: 'video', url, name: 'Vidéo' }) }} aria-label="Lire la vidéo en plein écran">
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
