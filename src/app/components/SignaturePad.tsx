'use client'

import React from 'react'
import { Eraser, Eraser as CleanIcon, Upload } from 'lucide-react'
import {
  cleanSignature, isSignatureEmpty, sanitizeSignature, strokeToSvgPath,
  type SignatureData, type SignaturePoint,
} from '../../lib/signature-strokes'

type Props = {
  /** Signature courante (tracé normalisé), null si aucune. */
  value: SignatureData | null
  onChange: (value: SignatureData | null) => void
  /** Affiche les messages d'erreur de téléversement. */
  onError?: (message: string) => void
  disabled?: boolean
}

/** Cadre de signature : rapport largeur/hauteur (3:1) partagé avec le PDF. */
const PAD_ASPECT = 3
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024

/**
 * Convertit une image importée (PNG/JPEG/WebP) en tracé vectoriel : on échantillonne les pixels
 * opaques/sombres de l'image et on les regroupe en lignes horizontales (un trait par ligne).
 * Aucune IA : simple seuillage du canal alpha/luminosité, puis tracé des zones encrées.
 */
async function imageToSignature(file: File): Promise<SignatureData> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Choisissez une image PNG, JPEG ou WebP.')
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('Image trop volumineuse (2 Mo maximum).')
  const bitmap = await createImageBitmap(file)
  const width = 600
  const height = Math.max(1, Math.round(bitmap.height * (width / bitmap.width)))
  const canvas = document.createElement('canvas')
  canvas.width = width; canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Impossible de lire cette image.')
  context.drawImage(bitmap, 0, 0, width, height)
  const { data } = context.getImageData(0, 0, width, height)
  const inked = (x: number, y: number) => {
    const index = (y * width + x) * 4
    const alpha = data[index + 3]
    const luminance = 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2]
    return alpha > 40 && luminance < 200
  }
  const strokes: SignaturePoint[][] = []
  const step = 3
  // Un trait par bande horizontale : suffisant pour un rendu net (le PDF trace des segments par bande).
  for (let y = 0; y < height; y += step) {
    let current: SignaturePoint[] = []
    for (let x = 0; x < width; x += 1) {
      if (inked(x, y)) current.push({ x: x / width, y: y / height })
      else if (current.length) { if (current.length >= 4) strokes.push(current); current = [] }
    }
    if (current.length >= 4) strokes.push(current)
  }
  if (!strokes.length) throw new Error('Aucune signature détectée dans cette image.')
  // Réduit le nombre de traits : garde au plus 60 bandes réparties régulièrement.
  const limited = strokes.length > 60 ? strokes.filter((_, index) => index % Math.ceil(strokes.length / 60) === 0) : strokes
  return { aspect: width / height, strokes: limited }
}

export default function SignaturePad({ value, onChange, onError, disabled }: Props) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const fileRef = React.useRef<HTMLInputElement | null>(null)
  const drawingRef = React.useRef(false)
  const currentStrokeRef = React.useRef<SignaturePoint[]>([])
  const [hasDraft, setHasDraft] = React.useState(false)

  const draw = React.useCallback((signature: SignatureData | null) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ratio = window.devicePixelRatio || 1
    const { clientWidth: widthPx, clientHeight: heightPx } = canvas
    if (widthPx <= 0 || heightPx <= 0) return
    canvas.width = Math.round(widthPx * ratio)
    canvas.height = Math.round(heightPx * ratio)
    const context = canvas.getContext('2d')
    if (!context) return
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, widthPx, heightPx)
    if (isSignatureEmpty(signature)) return
    const saved = signature!
    const scaleX = widthPx
    const scaleY = heightPx
    // Le tracé normalisé est dans le cadre du canevas (x 0..1, y 0..1) : rendu direct.
    context.strokeStyle = '#ffffff'
    context.lineWidth = 2
    context.lineCap = 'round'
    context.lineJoin = 'round'
    for (const stroke of saved.strokes) {
      if (!stroke.length) continue
      if (stroke.length === 1) {
        context.beginPath()
        context.arc(stroke[0].x * scaleX, stroke[0].y * scaleY, 1, 0, Math.PI * 2)
        context.fillStyle = '#ffffff'; context.fill()
        continue
      }
      const path = new Path2D(strokeToSvgPath(stroke, scaleX, scaleY))
      context.stroke(path)
    }
  }, [])

  // Redessine quand la signature change (et au redimensionnement).
  React.useEffect(() => { draw(value) }, [value, draw])
  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => draw(value))
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [draw, value])

  const pointFromEvent = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }
  }

  const draftRef = React.useRef<SignatureData | null>(null)

  const startStroke = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return
    const point = pointFromEvent(event)
    if (!point) return
    event.preventDefault()
    drawingRef.current = true
    const strokes = value && !isSignatureEmpty(value) ? value.strokes.map(stroke => stroke.map(p => ({ ...p }))) : []
    strokes.push([point])
    draftRef.current = { aspect: PAD_ASPECT, strokes }
    currentStrokeRef.current = draftRef.current.strokes[draftRef.current.strokes.length - 1]
    setHasDraft(true)
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* pointeur déjà relâché */ }
    draw(draftRef.current)
  }

  const moveStroke = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !draftRef.current) return
    const point = pointFromEvent(event)
    if (!point) return
    event.preventDefault()
    const stroke = currentStrokeRef.current
    const last = stroke[stroke.length - 1]
    if (!last || Math.hypot(point.x - last.x, point.y - last.y) < 0.002) return
    stroke.push(point)
    draw(draftRef.current)
  }

  const finishStroke = () => {
    if (!drawingRef.current) return
    drawingRef.current = false
    const draft = draftRef.current
    draftRef.current = null
    currentStrokeRef.current = []
    if (!draft) return
    onChange(sanitizeSignature(draft))
  }

  const clear = () => { setHasDraft(false); onChange(null) }
  const clean = () => { if (value && !isSignatureEmpty(value)) onChange(cleanSignature(value)) }

  const upload = async (file: File | undefined) => {
    if (!file) return
    try { onChange(await imageToSignature(file)) }
    catch (error) { onError?.(error instanceof Error ? error.message : 'Impossible de lire cette image.') }
    finally { if (fileRef.current) fileRef.current.value = '' }
  }

  const empty = isSignatureEmpty(value)
  return <div className="teradoc-signature-field">
    <span className="teradoc-label-text">Signature (facultative)</span>
    <small className="teradoc-field-hint">Signez au doigt dans le cadre ou importez une image : la signature s’affiche sous le nom, en bas à droite.</small>
    <div className={`teradoc-signature-pad${disabled ? ' is-disabled' : ''}`}>
      <canvas
        ref={canvasRef}
        className="teradoc-signature-canvas"
        aria-label="Zone de signature manuscrite"
        role="img"
        onPointerDown={startStroke}
        onPointerMove={moveStroke}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        onPointerLeave={finishStroke}
      />
      {empty && !hasDraft && <span className="teradoc-signature-placeholder" aria-hidden="true">Signez ici</span>}
    </div>
    <div className="teradoc-signature-actions">
      <button type="button" className="teradoc-signature-button" onClick={clean} disabled={disabled || empty}><CleanIcon size={15} /> Nettoyer la signature</button>
      <button type="button" className="teradoc-signature-button" onClick={clear} disabled={disabled || (empty && !hasDraft)}><Eraser size={15} /> Effacer</button>
      <button type="button" className="teradoc-signature-button" onClick={() => fileRef.current?.click()} disabled={disabled}><Upload size={15} /> Importer une image</button>
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Importer une image de signature" onChange={event => void upload(event.target.files?.[0])} />
    </div>
  </div>
}
