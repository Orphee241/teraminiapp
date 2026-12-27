import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import TerawhatsWorkspace from './TerawhatsWorkspace'
import { resetTerawhatsMediaCache } from './terawhats-media'

const conversation = { remote_jid: '24100000001@s.whatsapp.net', channel: 'whatsapp', title: 'Client test', last_message: 'bonjour', last_kind: 'text', last_direction: 'in', last_at: '2026-12-27 10:00:00', message_count: 3, unread: 0 }

const messages = Array.from({ length: 30 }, (_, index) => ({
  id: `m${index + 1}`,
  message_id: `m${index + 1}`,
  channel: 'whatsapp', direction: index % 2 ? 'out' : 'in', remote_jid: conversation.remote_jid,
  kind: 'text', body: `Message ${index + 1}`, media_name: '', media_mime: '', has_media: false,
  sender_name: 'Client', status: 'received', edited: false, created_at: '2026-12-27 10:00:00',
}))

/** jsdom ne calcule pas la mise en page : on simule des bulles de 100 px dans une zone de 600 px
 *  via des getters sur les prototypes (les bulles recréées au retour ont donc aussi leurs offsets). */
const ROW_HEIGHT = 100
const VIEW_HEIGHT = 600
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', { configurable: true, get(this: HTMLElement) {
    if (this.classList.contains('tw-row')) {
      const rows = Array.from(this.parentElement?.querySelectorAll('.tw-row') || [])
      return rows.indexOf(this) * ROW_HEIGHT
    }
    return 0
  } })
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) {
    return this.classList.contains('tw-row') ? ROW_HEIGHT : 0
  } })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get(this: HTMLElement) {
    return this.classList.contains('tw-messages') ? VIEW_HEIGHT : 0
  } })
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get(this: HTMLElement) {
    if (this.classList.contains('tw-messages')) return this.querySelectorAll('.tw-row').length * ROW_HEIGHT
    return 0
  } })
  // Le navigateur borne scrollTop à [0, scrollHeight - clientHeight] : jsdom ne le fait pas.
  const storage = new WeakMap<HTMLElement, number>()
  Object.defineProperty(HTMLElement.prototype, 'scrollTop', { configurable: true,
    get(this: HTMLElement) { return storage.get(this) ?? 0 },
    set(this: HTMLElement, value: number) {
      if (this.classList.contains('tw-messages')) {
        const max = Math.max(0, this.scrollHeight - this.clientHeight)
        storage.set(this, Math.min(max, Math.max(0, value)))
      } else storage.set(this, value)
    },
  })
})

function layoutMessages() {
  return document.querySelector('.tw-messages') as HTMLDivElement | null
}

describe('Terawhats — retour dans une conversation au même endroit', () => {
  beforeEach(() => {
    resetTerawhatsMediaCache()
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('view=overview')) return { ok: true, json: async () => ({ sessions: [{ id: 'terainterface', status: 'logged_in', is_logged_in: true }], bots: [] }) }
      if (url.includes('view=conversations')) return { ok: true, json: async () => ({ conversations: [conversation] }) }
      if (url.includes('view=thread')) return { ok: true, json: async () => ({ messages }) }
      if (url.includes('view=unread')) return { ok: true, json: async () => ({ total: 0 }) }
      return { ok: true, json: async () => ({ ok: true }) }
    }))
  })

  afterEach(() => { vi.unstubAllGlobals() })

  it('restaure la position exacte après retour (bouton retour de la conversation)', async () => {
    render(<TerawhatsWorkspace initData="init-data" onClose={() => undefined} />)
    const button = await screen.findByRole('button', { name: /Client test/ })
    fireEvent.click(button)
    await screen.findByText('Message 30')

    let node = layoutMessages() as HTMLDivElement
    expect(node).toBeTruthy()
    // L'utilisateur descend au message 15 (scrollTop = 1400 px).
    act(() => { node.scrollTop = 1400; fireEvent.scroll(node) })

    // Retour : bouton retour de l'en-tête de conversation.
    const back = document.querySelector('.tw-chat-back') as HTMLElement
    expect(back).toBeTruthy()
    fireEvent.click(back)
    expect(document.querySelector('.tw-messages')).toBeNull()

    // Réouverture de la même conversation.
    fireEvent.click(await screen.findByRole('button', { name: /Client test/ }))
    await waitFor(() => expect(document.querySelector('.tw-messages')).toBeTruthy())
    node = layoutMessages() as HTMLDivElement
    expect(node.scrollTop).toBe(1400)
  })

  it('restaure la position aussi via le bouton Retour natif (onBackHandlerChange)', async () => {
    let handler: (() => boolean) | null = null
    render(<TerawhatsWorkspace initData="init-data" onClose={() => undefined} onBackHandlerChange={(fn) => { handler = fn }} />)
    fireEvent.click(await screen.findByRole('button', { name: /Client test/ }))
    await screen.findByText('Message 30')
    const node = layoutMessages() as HTMLDivElement
    act(() => { node.scrollTop = 2300; fireEvent.scroll(node) })
    act(() => { handler?.() })
    expect(document.querySelector('.tw-messages')).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: /Client test/ }))
    await waitFor(() => expect(document.querySelector('.tw-messages')).toBeTruthy())
    expect((document.querySelector('.tw-messages') as HTMLDivElement).scrollTop).toBe(2300)
  })

  it('reste collé en bas quand l’utilisateur lisait le dernier message', async () => {
    render(<TerawhatsWorkspace initData="init-data" onClose={() => undefined} />)
    fireEvent.click(await screen.findByRole('button', { name: /Client test/ }))
    await screen.findByText('Message 30')
    const node = layoutMessages() as HTMLDivElement
    act(() => { node.scrollTop = 2400; fireEvent.scroll(node) }) // tout en bas (3000 - 600)
    fireEvent.click(document.querySelector('.tw-chat-back') as HTMLElement)
    fireEvent.click(await screen.findByRole('button', { name: /Client test/ }))
    await waitFor(() => expect(document.querySelector('.tw-messages')).toBeTruthy())
    expect((document.querySelector('.tw-messages') as HTMLDivElement).scrollTop).toBe(2400)
  })

  it('première ouverture d’une conversation : arrive directement sur le dernier message (en bas)', async () => {
    render(<TerawhatsWorkspace initData="init-data" onClose={() => undefined} />)
    fireEvent.click(await screen.findByRole('button', { name: /Client test/ }))
    await screen.findByText('Message 30')
    const node = layoutMessages() as HTMLDivElement
    waitFor(() => expect(node.scrollTop).toBe(2400)) // 30 bulles × 100 - 600 = bas du fil
    expect(node.scrollTop).toBe(2400)
  })
})
