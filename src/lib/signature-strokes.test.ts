import { describe, expect, it } from 'vitest'
import {
  cleanSignature, cleanStroke, decimateStroke, isSignatureEmpty, sanitizeSignature,
  signatureBounds, signatureToPdfPath, smoothStroke, strokeToSvgPath,
} from './signature-strokes'

const line = (n: number) => Array.from({ length: n }, (_, i) => ({ x: i / (n - 1), y: 0.5 + Math.sin(i) * 0.01 }))

describe('Signature manuscrite — tracé vectoriel sans IA', () => {
  it('décime les points trop rapprochés sans changer les extrémités', () => {
    const stroke = [{ x: 0.2, y: 0.2 }, { x: 0.2001, y: 0.2001 }, { x: 0.205, y: 0.2 }, { x: 0.4, y: 0.3 }]
    const result = decimateStroke(stroke)
    expect(result[0]).toEqual({ x: 0.2, y: 0.2 })
    expect(result[result.length - 1]).toEqual({ x: 0.4, y: 0.3 })
    expect(result.length).toBeLessThanOrEqual(3)
  })

  it('lisse le tremblement sans déplacer les extrémités', () => {
    const stroke = [{ x: 0, y: 0 }, { x: 0.1, y: 0.2 }, { x: 0.2, y: 0 }, { x: 0.3, y: 0.2 }, { x: 0.4, y: 0 }]
    const smoothed = smoothStroke(stroke)
    expect(smoothed[0]).toEqual(stroke[0])
    expect(smoothed[smoothed.length - 1]).toEqual(stroke[stroke.length - 1])
    expect(smoothed[1].y).toBeGreaterThan(0.11)
    expect(smoothed[1].y).toBeLessThan(0.19)
  })

  it('nettoie une signature complète en gardant chaque trait', () => {
    const signature = { aspect: 3, strokes: [line(80), line(40)] }
    const cleaned = cleanSignature(signature)
    expect(cleaned.aspect).toBe(3)
    expect(cleaned.strokes.length).toBe(2)
    const jitter = Array.from({ length: 60 }, (_, i) => ({ x: 0.2 + i * 0.0001, y: 0.5 }))
    expect(cleanStroke(jitter).length).toBeLessThan(60)
    expect(isSignatureEmpty(cleaned)).toBe(false)
    expect(isSignatureEmpty({ aspect: 3, strokes: [] })).toBe(true)
    expect(isSignatureEmpty(null)).toBe(true)
  })

  it('assainit une signature reçue du client (bornes 0..1, formats invalides rejetés)', () => {
    const result = sanitizeSignature({ aspect: 99, strokes: [[{ x: -1, y: 2 }, { x: 0.1, y: 0.4 }, { x: 0.5, y: 0.5 }, { x: 0.8, y: 0.3 }, { x: 1.5, y: 0.2 }]] })
    expect(result).not.toBeNull()
    expect(result!.aspect).toBe(4)
    expect(result!.strokes[0].every(point => point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)).toBe(true)
    expect(sanitizeSignature({ strokes: 'nope' })).toBeNull()
    expect(sanitizeSignature({ strokes: [[{ x: 'a', y: 1 }]] })).toBeNull()
    expect(sanitizeSignature({ strokes: [[{ x: 0.1, y: 0.1 }]] })).toBeNull()
  })

  it('convertit le tracé en chemin SVG continu', () => {
    const path = strokeToSvgPath([{ x: 0, y: 0 }, { x: 0.5, y: 1 }, { x: 1, y: 0 }], 300, 100)
    expect(path.startsWith('M 0.00 0.00')).toBe(true)
    expect(path).toContain(' Q ')
    expect(path.endsWith('L 300.00 0.00')).toBe(true)
  })

  it('produit des courbes PDF dans la boîte demandée (y inversé), recadrées sur le tracé', () => {
    const signature = cleanSignature({ aspect: 3, strokes: [[{ x: 0.1, y: 0.8 }, { x: 0.5, y: 0.2 }, { x: 0.9, y: 0.8 }]] })
    const commands = signatureToPdfPath(signature, { x: 346, y: 60, width: 178, height: 62 })
    expect(commands.length).toBeGreaterThan(1)
    expect(commands.some(command => command.endsWith(' c'))).toBe(true)
    const bounds = signatureBounds(signature)
    expect(bounds.minX).toBeCloseTo(0.1, 3)
    expect(bounds.maxY).toBeCloseTo(0.8, 3)
  })

  it('ne sort jamais du cadre : échelle unique bornée par largeur et hauteur, tracé centré', () => {
    // Tracé très haut : il doit être réduit pour tenir dans la hauteur du cadre, sans déformer.
    const tall = sanitizeSignature({ aspect: 3, strokes: [[{ x: 0.5, y: 0.05 }, { x: 0.52, y: 0.95 }, { x: 0.6, y: 0.9 }, { x: 0.62, y: 0.1 }, { x: 0.7, y: 0.5 }]] })!
    const box = { x: 304, y: 187, width: 220, height: 86 }
    const commands = signatureToPdfPath(tall, box)
    const points = commands.flatMap(command => { const nums = command.match(/-?\d+(?:\.\d+)?/g)?.map(Number) || []; const out: number[][] = []; for (let i = 0; i + 1 < nums.length; i += 2) out.push([nums[i], nums[i + 1]]); return out })
    for (const [x, y] of points) {
      expect(x).toBeGreaterThanOrEqual(box.x - 0.01); expect(x).toBeLessThanOrEqual(box.x + box.width + 0.01)
      expect(y).toBeGreaterThanOrEqual(box.y - 0.01); expect(y).toBeLessThanOrEqual(box.y + box.height + 0.01)
    }
  })
})
