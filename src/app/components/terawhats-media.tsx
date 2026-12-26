'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Play, Pause, Download } from 'lucide-react'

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

/** Image WhatsApp dans une bulle : clic pour agrandir. */
export function TerawhatsImage({ messageId, initData, onOpen }: { messageId: string; initData: string; onOpen?: (url: string) => void }) {
  const { url, failed } = useTerawhatsMedia(messageId, initData)
  if (failed) return <span className="tw-media-failed">Image indisponible</span>
  if (!url) return <span className="tw-media-loading" aria-label="Chargement de l’image" role="status" />
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="tw-media-image" src={url} alt="Image WhatsApp" loading="lazy" onClick={event => { event.stopPropagation(); onOpen?.(url) }} />
  )
}

/** Vidéo WhatsApp : lecteur natif avec contrôles. */
export function TerawhatsVideo({ messageId, initData }: { messageId: string; initData: string }) {
  const { url, failed } = useTerawhatsMedia(messageId, initData)
  if (failed) return <span className="tw-media-failed">Vidéo indisponible</span>
  if (!url) return <span className="tw-media-loading" aria-label="Chargement de la vidéo" role="status" />
  return <video className="tw-media-video" src={url} controls playsInline preload="metadata" />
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
