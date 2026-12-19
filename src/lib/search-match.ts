
/** Normalise une saisie pour la recherche temps réel : minuscules, sans accents ni séparateurs téléphoniques. */
export function searchMatch(query: string, ...fields: string[]) {
  const raw = query.trim().toLowerCase()
  if (!raw) return true
  const text = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const digits = text.replace(/\D/g, '')
  return fields.some((field) => {
    const value = String(field || '')
    const flat = value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    if (flat.includes(text)) return true
    if (!digits) return false
    const flatDigits = flat.replace(/\D/g, '')
    return flatDigits.includes(digits)
  })
}
