import { describe, expect, it } from 'vitest'
import { applyAnchorToElement, computeAnchor, readAnchorFromElement, resolveScrollTop, type AnchorRow, type ScrollAnchor } from './scroll-anchor'

// Simulation d'une zone de messages : chaque bulle a une hauteur et un offsetTop.
const SCROLL_VIEW = 600

function makeConversation(heightPerRow: number[]) {
  const rows: AnchorRow[] = []
  const elements: { id: string; offsetTop: number; offsetHeight: number; dataset: { messageId: string } }[] = []
  let top = 0
  heightPerRow.forEach((height, index) => {
    const id = `m${index + 1}`
    rows.push({ id, top, height })
    elements.push({ id, offsetTop: top, offsetHeight: height, dataset: { messageId: id } })
    top += height
  })
  return { rows, elements, scrollHeight: top }
}

/** Conteneur DOM factice compatible avec readAnchorFromElement/applyAnchorToElement. */
type ElementLike = { offsetTop: number; offsetHeight: number; dataset: { messageId: string } }

function makeContainer(elements: ElementLike[], scrollHeight: number, scrollTop: number) {
  const container = {
    scrollTop, scrollHeight, clientHeight: SCROLL_VIEW,
    querySelectorAll: () => elements as unknown as HTMLElement[],
    querySelector: (selector: string) => {
      const match = /\[data-message-id="(.+)"\]/.exec(selector)
      if (!match) return null
      return (elements.find((entry) => entry.dataset.messageId === match[1].replace(/\\"/g, '"')) || null) as unknown as HTMLElement | null
    },
  }
  return container
}

describe('scroll-anchor — retour dans une conversation au même endroit', () => {
  it('mémorise le premier message visible et le restaure au retour, même si la hauteur change', () => {
    const before = makeConversation([80, 80, 80, 80, 80, 80, 80, 80, 80, 80, 80, 80, 80, 80, 80]) // 15 messages, 1200 px
    const container = makeContainer(before.elements, before.scrollHeight, 400)
    const anchor = readAnchorFromElement(container)
    expect(anchor).toEqual({ messageId: 'm6', offset: 400 - 400, atBottom: false })
    expect(anchor?.messageId).toBe('m6')

    // Au retour : les images/vidéos des messages 1..3 ont chargé (hauteurs augmentées),
    // donc les pixels ne correspondent plus mais le message 6 doit être au même endroit.
    const after = makeConversation([200, 200, 200, 80, 80, 80, 80, 80, 80, 80, 80, 80, 80, 80, 80])
    const container2 = makeContainer(after.elements, after.scrollHeight, 0)
    expect(applyAnchorToElement(container2, anchor as ScrollAnchor)).toBe(true)
    const row6 = after.rows.find((row) => row.id === 'm6') as AnchorRow
    expect(container2.scrollTop).toBe(row6.top) // m6 exactement en haut, comme avant
  })

  it('conserve le décalage quand l’utilisateur est au milieu d’un message', () => {
    const page = makeConversation(Array.from({ length: 30 }, () => 50)) // 1500 px, plus haut que l'écran
    // scrollTop 165 → m5 commence à 200, donc m4 (150..200) est encore partiellement visible.
    const anchor = computeAnchor(page.rows, 165, page.scrollHeight, SCROLL_VIEW)
    expect(anchor).toEqual({ messageId: 'm4', offset: 150 - 165, atBottom: false })
    expect(resolveScrollTop(anchor as ScrollAnchor, page.rows, page.scrollHeight, SCROLL_VIEW)).toBe(165)
  })

  it('reste en bas si l’utilisateur était déjà en bas', () => {
    const page = makeConversation(Array.from({ length: 20 }, () => 80)) // 1600 px
    const scrollTop = page.scrollHeight - SCROLL_VIEW // tout en bas
    const anchor = computeAnchor(page.rows, scrollTop, page.scrollHeight, SCROLL_VIEW)
    expect(anchor?.atBottom).toBe(true)
    // Des messages arrivent (nouveau message en bas) : on doit rester collé au bas.
    const more = makeConversation(Array.from({ length: 21 }, () => 80))
    expect(resolveScrollTop(anchor as ScrollAnchor, more.rows, more.scrollHeight, SCROLL_VIEW)).toBe(more.scrollHeight - SCROLL_VIEW)
  })

  it('retombe sur l’offset si le message d’ancrage a été supprimé entre-temps', () => {
    const page = makeConversation([80, 80, 80])
    const anchor: ScrollAnchor = { messageId: 'm2', offset: 0, atBottom: false }
    expect(resolveScrollTop(anchor, page.rows, page.scrollHeight, SCROLL_VIEW)).toBe(80)
    expect(resolveScrollTop({ ...anchor, messageId: 'disparu' }, page.rows, page.scrollHeight, SCROLL_VIEW)).toBeNull()
  })

  it('échappe les identifiants complexes (ex. terainterface:whatsapp:terainterface:ABC) dans le sélecteur', () => {
    const id = 'terainterface:whatsapp:terainterface:ACCCDC576B03FF9AE16ED4ECBF0727F3'
    const page = makeConversation(Array.from({ length: 20 }, () => 100)) // 2000 px
    page.elements[4].dataset.messageId = id
    page.rows[4].id = id
    const container = makeContainer(page.elements, page.scrollHeight, 400)
    const anchor = readAnchorFromElement(container)
    expect(anchor?.messageId).toBe(id)
    // appliquer l'ancre retrouve ce message
    const container2 = makeContainer(page.elements, page.scrollHeight, 0)
    expect(applyAnchorToElement(container2, anchor as ScrollAnchor)).toBe(true)
    expect(container2.scrollTop).toBe(400)
  })
})
