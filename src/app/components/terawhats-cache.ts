/**
 * Cache mémoire Terawhats : evite de relire la base a chaque changement d'onglet
 * (WhatsApp <-> Telegram) ou d'ouverture d'une conversation deja chargee.
 *
 * - Le cache vit au niveau du module : il survit au demontage du composant
 *   (fermeture de l'ecran Terawhats puis retour) mais pas au rechargement de page.
 * - Chaque entree est datee (TTL) ; les ecritures (envoi, suppression, edition,
 *   lecture, evenements temps reel) mettent a jour ou invalident le cache.
 * - La cle inclut l'utilisateur (id Telegram) pour ne jamais melanger deux comptes
 *   partageant le meme navigateur.
 */

type Entry<T> = { at: number; data: T }

const DEFAULT_TTL_MS = 60_000

const conversationsCache = new Map<string, Entry<unknown>>()
const threadCache = new Map<string, Entry<unknown>>()
const miscCache = new Map<string, Entry<unknown>>()

/** Identifiant stable de l'utilisateur courant (extrait de initData Telegram). */
export function cacheScope(initData: string): string {
  try {
    const params = new URLSearchParams(initData)
    const user = params.get('user')
    if (user) {
      const parsed = JSON.parse(user) as { id?: number | string }
      if (parsed?.id !== undefined && parsed?.id !== null) return `tg:${parsed.id}`
    }
  } catch { /* initData hors Telegram : portee globale */ }
  return 'anon'
}

function read<T>(store: Map<string, Entry<unknown>>, key: string, ttlMs = DEFAULT_TTL_MS): T | null {
  const hit = store.get(key)
  if (!hit) return null
  if (Date.now() - hit.at > ttlMs) { store.delete(key); return null }
  return hit.data as T
}

function write<T>(store: Map<string, Entry<unknown>>, key: string, data: T) {
  store.set(key, { at: Date.now(), data })
}

// ---- Conversations par canal ----
export const getCachedConversations = <T>(scope: string, channel: string) =>
  read<T[]>(conversationsCache, `${scope}:${channel}`)
export const setCachedConversations = <T>(scope: string, channel: string, data: T[]) =>
  write(conversationsCache, `${scope}:${channel}`, data)
/** Met a jour le cache d'un canal de facon optimiste (meme type que setState). */
export const updateCachedConversations = <T>(scope: string, channel: string, updater: (current: T[]) => T[]) => {
  const key = `${scope}:${channel}`
  const current = read<T[]>(conversationsCache, key) || []
  write(conversationsCache, key, updater(current))
}
export const invalidateConversations = (scope: string, channel?: string) => {
  if (channel) { conversationsCache.delete(`${scope}:${channel}`); return }
  for (const key of Array.from(conversationsCache.keys())) if (key.startsWith(`${scope}:`)) conversationsCache.delete(key)
}

// ---- Fil de messages par conversation ----
export const getCachedThread = <T>(scope: string, channel: string, remoteJid: string) =>
  read<T[]>(threadCache, `${scope}:${channel}:${remoteJid}`)
export const setCachedThread = <T>(scope: string, channel: string, remoteJid: string, data: T[]) =>
  write(threadCache, `${scope}:${channel}:${remoteJid}`, data)
export const updateCachedThread = <T>(scope: string, channel: string, remoteJid: string, updater: (current: T[]) => T[]) => {
  const key = `${scope}:${channel}:${remoteJid}`
  const current = read<T[]>(threadCache, key)
  if (current) write(threadCache, key, updater(current))
}
export const invalidateThread = (scope: string, channel: string, remoteJid: string) => {
  threadCache.delete(`${scope}:${channel}:${remoteJid}`)
}

// ---- Autres donnees (overview, contacts, groupes, presence) ----
export const getMiscCache = <T>(scope: string, name: string, ttlMs = DEFAULT_TTL_MS) =>
  read<T>(miscCache, `${scope}:${name}`, ttlMs)
export const setMiscCache = <T>(scope: string, name: string, data: T) =>
  write(miscCache, `${scope}:${name}`, data)
export const invalidateMisc = (scope: string, name: string) =>
  miscCache.delete(`${scope}:${name}`)

// ---- Cache des sous-onglets WhatsApp (groupes, statuts, canaux, campagnes, automatisations) ----
// Memees regles que le reste : cles par utilisateur + session, TTL par nature, invalidation a l'ecriture.
export const getCachedSection = <T>(scope: string, name: string, ttlMs = DEFAULT_TTL_MS) =>
  read<T>(miscCache, `${scope}:section:${name}`, ttlMs)
export const setCachedSection = <T>(scope: string, name: string, data: T) =>
  write(miscCache, `${scope}:section:${name}`, data)
export const invalidateSection = (scope: string, name: string) =>
  miscCache.delete(`${scope}:section:${name}`)
