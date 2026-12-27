/** Mémorisation de la position de lecture d'une conversation (façon WhatsApp).
 *
 *  Problème : au retour dans une conversation, les bulles sont re-rendues (et les médias arrivent
 *  après coup) : la hauteur du contenu change, un simple `scrollTop` en pixels se décale et
 *  l'utilisateur retombe ailleurs que là où il lisait.
 *
 *  Solution : on mémorise le premier message visible (ancre) et son décalage par rapport au haut
 *  de la zone de messages. Au retour, on remet ce message au même endroit, quelle que soit la
 *  hauteur des messages apparus entre-temps. Si l'utilisateur était en bas, on reste en bas.
 */

export type ScrollAnchor = { messageId: string; offset: number; atBottom: boolean }

/** Conteneur minimal (compatible HTMLDivElement) pour pouvoir tester sans DOM complexe. */
export type ScrollContainer = {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
  offsetTop: number
}

export type AnchorRow = { id: string; top: number; height: number }

/** Détermine l'ancre à partir de la liste des messages (top = offsetTop dans le conteneur). */
export function computeAnchor(rows: AnchorRow[], scrollTop: number, scrollHeight: number, clientHeight: number): ScrollAnchor | null {
  const atBottom = scrollHeight - scrollTop - clientHeight < 60
  if (atBottom) {
    const last = rows[rows.length - 1]
    return last ? { messageId: last.id, offset: 0, atBottom: true } : null
  }
  // Premier message dont le bas dépasse le haut de la zone visible.
  for (const row of rows) {
    if (row.top + row.height > scrollTop) {
      return { messageId: row.id, offset: row.top - scrollTop, atBottom: false }
    }
  }
  return rows.length ? { messageId: rows[rows.length - 1].id, offset: 0, atBottom: false } : null
}

/** Calcule le scrollTop à appliquer pour retrouver l'ancre ; null si l'ancre a disparu. */
export function resolveScrollTop(anchor: ScrollAnchor, rows: AnchorRow[], scrollHeight: number, clientHeight: number): number | null {
  if (anchor.atBottom) return Math.max(0, scrollHeight - clientHeight)
  const row = rows.find((entry) => entry.id === anchor.messageId)
  if (!row) return null
  return Math.max(0, row.top - anchor.offset)
}

/** Ancre lisible dans le conteneur DOM : premier message visible. */
export function readAnchorFromElement(container: Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight'> & { querySelectorAll: (selector: string) => ArrayLike<HTMLElement> }): ScrollAnchor | null {
  const rows: AnchorRow[] = []
  const nodes = container.querySelectorAll('[data-message-id]')
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index]
    const id = node.dataset.messageId || ''
    if (!id) continue
    rows.push({ id, top: node.offsetTop, height: node.offsetHeight })
  }
  return computeAnchor(rows, container.scrollTop, container.scrollHeight, container.clientHeight)
}

/** Applique une ancre dans le conteneur DOM ; false si le message d'ancrage n'est plus affiché. */
export function applyAnchorToElement(container: Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight'> & { querySelector: (selector: string) => HTMLElement | null }, anchor: ScrollAnchor): boolean {
  if (anchor.atBottom) { container.scrollTop = Math.max(0, container.scrollHeight - container.clientHeight); return true }
  const node = container.querySelector(`[data-message-id="${anchor.messageId.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`)
  if (!node) return false
  container.scrollTop = Math.max(0, node.offsetTop - anchor.offset)
  return true
}
