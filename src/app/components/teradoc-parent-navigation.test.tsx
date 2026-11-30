import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import HomePage from '../page'

vi.mock('./TeraDocWorkspace', () => ({
  default: ({ onClose }: { onClose: () => void }) => <div data-testid="teradoc-workspace"><span>Workspace TeraDoc</span><button type="button" onClick={onClose}>Quitter TeraDoc</button></div>,
}))

function telegramWebApp() {
  return {
    initData: `auth_date=123&user=${encodeURIComponent(JSON.stringify({ id: 246810 }))}&hash=signature`,
    ready: vi.fn(), expand: vi.fn(), onEvent: vi.fn(), offEvent: vi.fn(),
    BackButton: { hide: vi.fn(), show: vi.fn(), onClick: vi.fn(), offClick: vi.fn() },
  }
}

const profile = { telegram_id: '246810', username: '', first_name: 'Aline', last_name: 'Mba', language_code: 'fr', photo_url: '', email: '', phone: '', address: '', company_name: 'Entreprise', nif: '', rccm: '', logo_url: '', brand_color: '#D71920', country_code: 'GA', country_name: 'Gabon', phone_country_code: '+241', currency_code: 'XAF' }
function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)) },
    removeItem: (key: string) => { values.delete(key) },
    clear: () => values.clear(),
  }
}
const localStorage = memoryStorage()
const sessionStorage = memoryStorage()

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  Object.defineProperty(window, 'localStorage', { configurable: true, value: localStorage })
  Object.defineProperty(window, 'sessionStorage', { configurable: true, value: sessionStorage })
  delete window.Telegram
})

describe('TeraDoc parent navigation after Telegram refresh', () => {
  it('reopens TeraDoc instead of returning to the service catalogue after a page reload', async () => {
    Object.defineProperty(window, 'localStorage', { configurable: true, value: localStorage })
    Object.defineProperty(window, 'sessionStorage', { configurable: true, value: sessionStorage })
    window.Telegram = { WebApp: telegramWebApp() as unknown as NonNullable<typeof window.Telegram>['WebApp'] }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/profile' && init?.method === 'POST') return new Response(JSON.stringify({ profile }), { status: 200 })
      if (url === '/api/admin/access') return new Response(JSON.stringify({ allowed: false }), { status: 200 })
      return new Response('{}', { status: 200 })
    }))

    const first = render(<HomePage />)
    await screen.findByRole('heading', { name: 'Bienvenue' })
    const nav = document.querySelector('.bottom-nav') as HTMLElement
    fireEvent.click(within(nav).getByRole('button', { name: /services/i }))
    fireEvent.click(screen.getByRole('button', { name: /TeraDoc/i }))
    expect(screen.getByTestId('teradoc-workspace')).toBeInTheDocument()

    first.unmount()
    render(<HomePage />)
    expect(await screen.findByTestId('teradoc-workspace')).toBeInTheDocument()
  })
})
