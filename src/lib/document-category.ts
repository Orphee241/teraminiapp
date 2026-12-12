export type DocumentCategory = 'prestation' | 'vente' | 'prestation_vente'

type DocumentSource = {
  service_type?: unknown
  notes?: unknown
} | null

function normalizeCategory(value: unknown): DocumentCategory | null {
  const normalized = String(value || '').trim().toLowerCase()
  if (normalized === 'prestation' || normalized === 'vente' || normalized === 'prestation_vente') return normalized
  if (normalized.includes('vente') && normalized.includes('prestation')) return 'prestation_vente'
  if (normalized.includes('vente')) return 'vente'
  if (normalized.includes('prestation')) return 'prestation'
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
