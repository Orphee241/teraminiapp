/**
 * Cache mémoire de l'archive Devis / Factures / Avoirs.
 *
 * Objectif : ouvrir « Voir mes devis et factures » ou changer d'onglet
 * (devis, factures, avoirs) sans repasser par le serveur à chaque fois.
 *
 * - Stored au niveau du module : survit au démontage du composant
 *   (changement d'onglet principal, fermeture/réouverture du service).
 * - Clé : utilisateur Telegram + type de document + recherche.
 * - Fraîcheur : dès qu'une liste a été affichée, elle s'affiche instantanément
 *   au retour ; si elle dépasse le TTL, elle est rafraîchie en arrière-plan
 *   (sans spinner) et remplacée en douceur.
 * - Les écritures (création, modification, suppression, annulation, avoir)
 *   invalident le cache de l'utilisateur.
 */

type Archived = { documents: unknown[] }

const store = new Map<string, { at: number; documents: unknown[] }>()

/** Durée pendant laquelle une liste affichée n'est pas relue du serveur. */
export const ARCHIVE_CACHE_FRESH_MS = 60_000

/** Portée par utilisateur (id Telegram extrait de initData). */
export function archiveScope(initData: string): string {
  try {
    const user = new URLSearchParams(initData).get('user')
    if (user) {
      const parsed = JSON.parse(user) as { id?: number | string }
      if (parsed?.id !== undefined && parsed?.id !== null) return `tg:${parsed.id}`
    }
  } catch { /* hors Telegram */ }
  return 'anon'
}

export function archiveKey(scope: string, kind: string, search = ''): string {
  return `${scope}:${kind}:${search.trim().toLowerCase()}`
}

export function getArchive(scope: string, kind: string, search = ''): { documents: unknown[]; fresh: boolean } | null {
  const key = archiveKey(scope, kind, search)
  const hit = store.get(key)
  if (!hit) return null
  return { documents: hit.documents, fresh: Date.now() - hit.at < ARCHIVE_CACHE_FRESH_MS }
}

export function setArchive(scope: string, kind: string, search: string, documents: unknown[]) {
  store.set(archiveKey(scope, kind, search), { at: Date.now(), documents })
}

/** Met à jour une liste déjà en cache (même creuse) sans changer sa date. */
export function updateArchive(scope: string, kind: string, search: string, updater: (current: unknown[]) => unknown[]) {
  const key = archiveKey(scope, kind, search)
  const hit = store.get(key)
  if (hit) store.set(key, { at: hit.at, documents: updater(hit.documents) })
}

/** Invalide toutes les listes d'un utilisateur (ou d'un type précis). */
export function invalidateArchive(scope: string, kind?: string) {
  for (const key of Array.from(store.keys())) {
    if (!key.startsWith(`${scope}:`)) continue
    if (kind && !key.startsWith(`${scope}:${kind}:`)) continue
    store.delete(key)
  }
}

/** Vide tout le cache (tests, deconnexion). */
export function resetArchiveCache() {
  store.clear()
}

export type { Archived }
