export type DocumentCategory = 'prestation' | 'vente' | 'prestation_vente'

type DocumentSource = {
  service_type?: unknown
  notes?: unknown
} | null

function normalizeCategory(value: unknown): DocumentCategory | null {
  const normalized = String(value || '').trim().toLowerCase()
  const compact = normalized.replace(/[\s+_-]+/g, '')
  if (compact === 'prestationvente') return 'prestation_vente'
  if (compact === 'vente') return 'vente'
  if (compact === 'prestation') return 'prestation'
  if (compact.includes('prestation') && compact.includes('vente')) return 'prestation_vente'
  if (compact.includes('vente')) return 'vente'
  if (compact.includes('prestation')) return 'prestation'
  return null
}

export function categoryFromDocument(document: DocumentSource): DocumentCategory {
  const stored = normalizeCategory(document?.service_type)
  if (stored) return stored
  try {
    const notes = document?.notes
    const parsed = typeof notes === 'string' ? JSON.parse(notes) : notes
    return normalizeCategory((parsed as { service_type?: unknown } | null)?.service_type) || 'prestation'
  } catch {
    return 'prestation'
  }
}
