/** Mention du jour + heure, comme WhatsApp/Telegram.
 *
 *  - aujourd'hui  → « 14:32 » (heure seule)
 *  - hier         → « Hier à 14:32 »
 *  - avant-hier   → « Avant-hier à 14:32 »
 *  - sinon        → « 19/12/2026 à 19:05 »
 *
 *  Jour calculé en heure de Libreville (Africa/Libreville, UTC+1) pour que « aujourd'hui » reste
 *  juste pour l'utilisateur même si l'appareil est dans un autre fuseau.
 */

export const DISPLAY_TIME_ZONE = 'Africa/Libreville'

const pad = (value: number) => String(value).padStart(2, '0')

/** Parties calendaires (année, mois 1-12, jour) d'une date dans un fuseau donné. */
function partsInZone(date: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const parts = formatter.formatToParts(date)
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0)
  return { year: pick('year'), month: pick('month'), day: pick('day'), hour: pick('hour'), minute: pick('minute') }
}

/** Numéro de jour absolu (jours écoulés depuis le 1er janvier 1970, fuseau fourni). */
function dayNumber(parts: { year: number; month: number; day: number }) {
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / 86_400_000)
}

/** Date ISO (avec ou sans fuseau) ; les horodatages de la base sont en UTC sans suffixe. */
export function parseTimestamp(value: string): Date | null {
  if (!value) return null
  const normalized = /[zZ]$|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.includes('T') ? value : value.replace(' ', 'T')}Z`
  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? null : date
}

/** Libellé complet : « 14:32 » pour aujourd'hui, « Hier à 14:32 », « Avant-hier à 14:32 »,
 *  « 19/12/2026 à 19:05 ». */
export function formatDayLabel(value: string, now: Date = new Date(), timeZone: string = DISPLAY_TIME_ZONE): string {
  const date = parseTimestamp(value)
  if (!date) return ''
  const current = partsInZone(date, timeZone)
  const reference = partsInZone(now, timeZone)
  const delta = dayNumber(reference) - dayNumber(current)
  const time = `${pad(current.hour)}:${pad(current.minute)}`
  if (delta === 0) return time
  if (delta === 1) return `Hier à ${time}`
  if (delta === 2) return `Avant-hier à ${time}`
  if (delta < 0) return time
  return `${pad(current.day)}/${pad(current.month)}/${current.year} à ${time}`
}

/** Heure seule (« 14:32 ») pour les listes compactes. */
export function formatClockTime(value: string, timeZone: string = DISPLAY_TIME_ZONE): string {
  const date = parseTimestamp(value)
  if (!date) return ''
  const parts = partsInZone(date, timeZone)
  return `${pad(parts.hour)}:${pad(parts.minute)}`
}

/** Libellé du jour seul (« Hier », « Avant-hier », « 19/12/2026 » ; vide aujourd'hui),
 *  pour un séparateur de date dans le fil de messages. */
export function formatDayOnly(value: string, now: Date = new Date(), timeZone: string = DISPLAY_TIME_ZONE): string {
  const date = parseTimestamp(value)
  if (!date) return ''
  const current = partsInZone(date, timeZone)
  const reference = partsInZone(now, timeZone)
  const delta = dayNumber(reference) - dayNumber(current)
  // Jour courant : le message n'affiche que l'heure, donc aucun séparateur.
  if (delta <= 0) return ''
  if (delta === 1) return 'Hier'
  if (delta === 2) return 'Avant-hier'
  return `${pad(current.day)}/${pad(current.month)}/${current.year}`
}

/** Libellé compact pour la LISTE des conversations : heure seule aujourd'hui (« 14:32 »),
 *  « Hier », « Avant-hier », puis la date en dur « 19/12/2026 » (sans heure). */
export function formatListDay(value: string, now: Date = new Date(), timeZone: string = DISPLAY_TIME_ZONE): string {
  const date = parseTimestamp(value)
  if (!date) return ''
  const current = partsInZone(date, timeZone)
  const reference = partsInZone(now, timeZone)
  const delta = dayNumber(reference) - dayNumber(current)
  if (delta <= 0) return `${pad(current.hour)}:${pad(current.minute)}`
  if (delta === 1) return 'Hier'
  if (delta === 2) return 'Avant-hier'
  return `${pad(current.day)}/${pad(current.month)}/${current.year}`
}
