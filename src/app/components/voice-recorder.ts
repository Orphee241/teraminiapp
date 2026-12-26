'use client'

import { useEffect, useRef, useState } from 'react'

export type VoiceDraft = { blob: Blob; duration: number; mime: string; url: string }

/** Durée maximale d'une note vocale (secondes), alignée sur le bridge Telegram. */
export const MAX_VOICE_SECONDS = 90

const FORMATS: Array<{ mime: string; ext: string }> = [
  { mime: 'audio/webm;codecs=opus', ext: 'webm' },
  { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
  { mime: 'audio/mp4', ext: 'm4a' },
  { mime: 'audio/webm', ext: 'webm' },
]

export function pickAudioFormat(): { mime: string; ext: string } | null {
  if (typeof MediaRecorder === 'undefined') return null
  return FORMATS.find(format => MediaRecorder.isTypeSupported(format.mime)) || null
}

export function formatVoiceTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

/**
 * Enregistrement type Telegram : démarre au clic, compte le temps.
 * Si `onDone` est fourni à `stopAndSend`, l'enregistrement est envoyé directement
 * (un seul appui sur « Envoyer », comme WhatsApp/Telegram) ; sinon on reçoit un aperçu.
 */
export function useVoiceRecorder(onRecorded: (draft: VoiceDraft) => void, onError: (message: string) => void) {
  const [recording, setRecording] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const startedAtRef = useRef(0)
  const cancelledRef = useRef(false)
  const onDoneRef = useRef<((draft: VoiceDraft) => void) | null>(null)
  const timerRef = useRef<number | null>(null)

  const cleanup = () => {
    if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = null }
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
    recorderRef.current = null
    chunksRef.current = []
  }

  useEffect(() => () => cleanup(), [])

  const stopRecorder = (cancel: boolean) => {
    cancelledRef.current = cancel
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') recorder.stop()
  }

  const start = async () => {
    const format = pickAudioFormat()
    if (!format) { onError('L’enregistrement audio n’est pas disponible sur cet appareil.'); return }
    if (!navigator.mediaDevices?.getUserMedia) { onError('Le micro n’est pas accessible.'); return }
    let stream: MediaStream
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }) }
    catch { onError('Autorisez le micro pour enregistrer une note vocale.'); return }
    streamRef.current = stream
    chunksRef.current = []
    cancelledRef.current = false
    let recorder: MediaRecorder
    try { recorder = new MediaRecorder(stream, { mimeType: format.mime }) }
    catch { stream.getTracks().forEach(track => track.stop()); onError('L’enregistrement audio n’est pas disponible sur cet appareil.'); return }
    recorder.ondataavailable = event => { if (event.data.size > 0) chunksRef.current.push(event.data) }
    recorder.onstop = () => {
      const duration = Math.max(0.1, (Date.now() - startedAtRef.current) / 1000)
      const cancel = cancelledRef.current
      const chunks = chunksRef.current
      const type = format.mime.split(';')[0]
      cleanup()
      setRecording(false)
      setElapsed(0)
      const done = onDoneRef.current; onDoneRef.current = null
      if (cancel || !chunks.length) return
      const blob = new Blob(chunks, { type })
      const file = new File([blob], `note-vocale.${format.ext}`, { type })
      const draft: VoiceDraft = { blob: file, duration, mime: type, url: URL.createObjectURL(file) }
      if (done) done(draft); else onRecorded(draft)
    }
    recorderRef.current = recorder
    startedAtRef.current = Date.now()
    setElapsed(0)
    setRecording(true)
    recorder.start()
    timerRef.current = window.setInterval(() => {
      const value = (Date.now() - startedAtRef.current) / 1000
      setElapsed(value)
      if (value >= MAX_VOICE_SECONDS) stopRecorder(false)
    }, 200)
  }

  /** Arrête l'enregistrement et appelle `onDone(draft)` pour envoyer directement (sinon aperçu). */
  const send = (onDone?: (draft: VoiceDraft) => void) => { onDoneRef.current = onDone || null; stopRecorder(false) }
  return { recording, elapsed, start, send, cancel: () => { onDoneRef.current = null; stopRecorder(true) }, maxSeconds: MAX_VOICE_SECONDS }
}
