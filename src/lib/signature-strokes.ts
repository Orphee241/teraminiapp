/**
 * Signature manuscrite d'une lettre Teradoc : tracé vectoriel (aucune IA, aucun pixel).
 *
 * Un tracé est une suite de « traits » (un trait = un lever de doigt). Chaque point est exprimé
 * dans l'espace normalisé du cadre de signature : x dans [0, 1] (gauche → droite), y dans [0, 1]
 * (haut → bas, comme sur l'écran). Le PDF le place sous le nom, en bas à droite de la lettre.
 *
 * Nettoyage (bouton « Nettoyer la signature ») :
 *   1. Filtre des points trop rapprochés (bruit du doigt).
 *   2. Lissage par moyenne pondérée (3 passes légères) qui gomme les tremblements sans inventer de forme.
 *   3. Courbes de Bézier quadratiques passant par les milieux des segments : trait continu et net.
 * Le tracé reste celui de l'utilisateur : aucun redessin génératif.
 */

export type SignaturePoint = { x: number; y: number }
export type SignatureStroke = SignaturePoint[]
export type SignatureData = {
  /** Largeur / hauteur du cadre de signature (ratio) pour restituer les proportions. */
  aspect: number
  strokes: SignatureStroke[]
}

export const SIGNATURE_MAX_STROKES = 60
export const SIGNATURE_MAX_POINTS_PER_STROKE = 2000
export const SIGNATURE_MAX_POINTS = 8000

/** Distance minimale entre deux points conservés (en unité normalisée du cadre). */
const MIN_DISTANCE = 0.004
/** Amplitude du lissage (0 = aucun, 1 = très fort). Valeur douce choisie pour rester fidèle. */
const SMOOTH_PASSES = 2
const SMOOTH_WEIGHT = 0.25

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))
const round4 = (value: number) => Math.round(value * 10000) / 10000

function distance(a: SignaturePoint, b: SignaturePoint) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** Supprime les points redondants (doigt immobile, doublons) sans changer la forme. */
export function decimateStroke(stroke: SignatureStroke, minDistance = MIN_DISTANCE): SignatureStroke {
  if (stroke.length <= 1) return stroke.map(point => ({ x: clamp01(point.x), y: clamp01(point.y) }))
  const result: SignatureStroke = [{ x: clamp01(stroke[0].x), y: clamp01(stroke[0].y) }]
  for (let i = 1; i < stroke.length; i++) {
    const point = { x: clamp01(stroke[i].x), y: clamp01(stroke[i].y) }
    if (distance(point, result[result.length - 1]) >= minDistance) result.push(point)
  }
  // Toujours conserver le dernier point réel du trait.
  const last = stroke[stroke.length - 1]
  const clampedLast = { x: clamp01(last.x), y: clamp01(last.y) }
  if (distance(clampedLast, result[result.length - 1]) > 1e-6) result.push(clampedLast)
  return result
}

/** Moyenne pondérée légère : les extrémités du trait ne bougent pas. */
export function smoothStroke(stroke: SignatureStroke, passes = SMOOTH_PASSES, weight = SMOOTH_WEIGHT): SignatureStroke {
  let current = stroke.map(point => ({ x: point.x, y: point.y }))
  for (let pass = 0; pass < passes; pass++) {
    if (current.length < 3) break
    const next: SignatureStroke = [current[0]]
    for (let i = 1; i < current.length - 1; i++) {
      const previous = current[i - 1]
      const point = current[i]
      const following = current[i + 1]
      next.push({
        x: point.x * (1 - weight) + (previous.x + following.x) / 2 * weight,
        y: point.y * (1 - weight) + (previous.y + following.y) / 2 * weight,
      })
    }
    next.push(current[current.length - 1])
    current = next
  }
  return current
}

/** Nettoyage complet d'un tracé (décimation + lissage). */
export function cleanStroke(stroke: SignatureStroke): SignatureStroke {
  return smoothStroke(decimateStroke(stroke))
}

/** Nettoyage de toute la signature (chaque trait garde son ordre et ses extrémités). */
export function cleanSignature(signature: SignatureData): SignatureData {
  return {
    aspect: clampAspect(signature.aspect),
    strokes: signature.strokes.map(cleanStroke).filter(stroke => stroke.length > 0),
  }
}

const clampAspect = (value: number) => Math.min(4, Math.max(0.25, Number.isFinite(value) ? value : 3))

export function isSignatureEmpty(signature: SignatureData | null | undefined) {
  return !signature || !Array.isArray(signature.strokes) || signature.strokes.every(stroke => !Array.isArray(stroke) || stroke.length === 0)
}

/** Points utiles : écarte les traits d'un seul point (un simple appui n'est pas une signature). */
export function signatureInkPoints(signature: SignatureData) {
  return signature.strokes.reduce((total, stroke) => total + (stroke.length >= 2 ? stroke.length : 0), 0)
}

/**
 * Validation défensive d'une signature reçue du client ou relue de la base.
 * Renvoie null si rien d'exploitable (la lettre reste valide, sans signature).
 */
export function sanitizeSignature(input: unknown): SignatureData | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const source = input as Record<string, unknown>
  if (!Array.isArray(source.strokes)) return null
  const strokes: SignatureStroke[] = []
  let total = 0
  for (const rawStroke of source.strokes) {
    if (!Array.isArray(rawStroke) || strokes.length >= SIGNATURE_MAX_STROKES) break
    const stroke: SignatureStroke = []
    for (const rawPoint of rawStroke) {
      if (!rawPoint || typeof rawPoint !== 'object') continue
      const { x, y } = rawPoint as Record<string, unknown>
      if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) continue
      if (stroke.length >= SIGNATURE_MAX_POINTS_PER_STROKE || total >= SIGNATURE_MAX_POINTS) break
      stroke.push({ x: round4(clamp01(x)), y: round4(clamp01(y)) })
      total += 1
    }
    if (stroke.length) strokes.push(stroke)
  }
  if (!strokes.length || signatureInkPoints({ aspect: 1, strokes }) < 4) return null
  return { aspect: clampAspect(typeof source.aspect === 'number' ? source.aspect : 3), strokes }
}

/** Boîte englobante du tracé (pour le recadrage dans le PDF). */
export function signatureBounds(signature: SignatureData) {
  let minX = 1, minY = 1, maxX = 0, maxY = 0
  for (const stroke of signature.strokes) {
    for (const point of stroke) {
      minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x)
      minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y)
    }
  }
  if (minX > maxX) return { minX: 0, minY: 0, maxX: 1, maxY: 1 }
  return { minX, minY, maxX, maxY }
}

/**
 * Convertit le tracé normalisé en commandes de chemin SVG (déterministe, testable sans DOM).
 * Le chemin passe par les milieux des segments (courbes quadratiques) : rendu net et fluide.
 */
export function strokeToSvgPath(stroke: SignatureStroke, width: number, height: number): string {
  if (stroke.length === 0) return ''
  const px = (point: SignaturePoint) => `${(point.x * width).toFixed(2)} ${(point.y * height).toFixed(2)}`
  if (stroke.length === 1) return `M ${px(stroke[0])} l 0.01 0`
  if (stroke.length === 2) return `M ${px(stroke[0])} L ${px(stroke[1])}`
  let path = `M ${px(stroke[0])}`
  for (let i = 1; i < stroke.length - 1; i++) {
    const midX = (stroke[i].x + stroke[i + 1].x) / 2 * width
    const midY = (stroke[i].y + stroke[i + 1].y) / 2 * height
    path += ` Q ${px(stroke[i])} ${midX.toFixed(2)} ${midY.toFixed(2)}`
  }
  path += ` L ${px(stroke[stroke.length - 1])}`
  return path
}

/**
 * Convertit le tracé en opérateurs PDF (courbes de Bézier cubiques) dans un rectangle
 * [left, bottom, width, height] en points PDF (repère y vers le haut).
 * Le tracé est recadré sur sa boîte englobante pour occuper au mieux le rectangle.
 */
export function signatureToPdfPath(signature: SignatureData, box: { x: number; y: number; width: number; height: number }): string[] {
  const bounds = signatureBounds(signature)
  const spanX = Math.max(bounds.maxX - bounds.minX, 1e-3)
  const spanY = Math.max(bounds.maxY - bounds.minY, 1e-3)
  // Signature LIBRE : le tracé occupe toute la largeur du cadre (même échelle horizontale et verticale
  // pour ne pas déformer l'écriture) ; la hauteur suit le ratio réel du tracé, sans compression.
  // Le centre vertical du tracé coïncide avec le centre du cadre.
  // La signature reste STRICTEMENT dans le cadre : une seule échelle (ratio réel, pas de
  // déformation) limitée par la largeur ET par la hauteur, centrée dans le cadre.
  const scale = Math.min(box.width / spanX, box.height / spanY)
  const drawWidth = spanX * scale
  const drawHeight = spanY * scale
  const offsetX = box.x + (box.width - drawWidth) / 2
  const offsetY = box.y + (box.height - drawHeight) / 2
  const toPdf = (point: SignaturePoint) => ({
    x: offsetX + (point.x - bounds.minX) * scale,
    y: offsetY + (bounds.maxY - point.y) * scale, // y écran (bas) → y PDF (haut)
  })
  const fmt = (value: number) => value.toFixed(2)
  const commands: string[] = []
  for (const stroke of signature.strokes) {
    if (stroke.length === 0) continue
    const first = toPdf(stroke[0])
    if (stroke.length === 1) { commands.push(`${fmt(first.x)} ${fmt(first.y)} m ${fmt(first.x + 0.01)} ${fmt(first.y)} l`); continue }
    commands.push(`${fmt(first.x)} ${fmt(first.y)} m`)
    if (stroke.length === 2) {
      const last = toPdf(stroke[1])
      commands.push(`${fmt(last.x)} ${fmt(last.y)} l`)
      continue
    }
    // Courbe quadratique (Q) → cubique (C) en PDF : contrôle au point réel, arrivée au milieu.
    for (let i = 1; i < stroke.length - 1; i++) {
      const control = toPdf(stroke[i])
      const nextMid = toPdf({ x: (stroke[i].x + stroke[i + 1].x) / 2, y: (stroke[i].y + stroke[i + 1].y) / 2 })
      const start = i === 1 ? first : toPdf({ x: (stroke[i - 1].x + stroke[i].x) / 2, y: (stroke[i - 1].y + stroke[i].y) / 2 })
      const c1 = { x: start.x + 2 / 3 * (control.x - start.x), y: start.y + 2 / 3 * (control.y - start.y) }
      const c2 = { x: nextMid.x + 2 / 3 * (control.x - nextMid.x), y: nextMid.y + 2 / 3 * (control.y - nextMid.y) }
      commands.push(`${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(nextMid.x)} ${fmt(nextMid.y)} c`)
    }
    const last = toPdf(stroke[stroke.length - 1])
    commands.push(`${fmt(last.x)} ${fmt(last.y)} l`)
  }
  return commands
}
