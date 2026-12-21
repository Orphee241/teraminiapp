import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LettersCenter from './LettersCenter'

vi.mock('./PdfViewer', () => ({ default: () => <div data-testid="pdf-viewer" /> }))

type PreviewCall = Record<string, unknown>

function setup() {
  const previews: PreviewCall[] = []
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === '/api/teradoc/letters/preview') {
      previews.push(JSON.parse(String(init?.body)) as PreviewCall)
      return Promise.resolve(new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]), { status: 200, headers: { 'content-type': 'application/pdf' } }))
    }
    if (url === '/api/teradoc/letters') {
      return Promise.resolve(new Response(JSON.stringify({ document: { id: '11111111-1111-4111-8111-111111111111' } }), { status: 201, headers: { 'content-type': 'application/json' } }))
    }
    return Promise.resolve(new Response('{}', { status: 404 }))
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<LettersCenter initData="" onClose={() => undefined} />)
  return { previews, fetchMock }
}

const lastPreview = async (previews: PreviewCall[]) => {
  await waitFor(() => expect(previews.length).toBeGreaterThan(0), { timeout: 4000 })
  return previews[previews.length - 1]
}

describe('Formulaire de lettre — espaces et retours à la ligne', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('recalcul l’aperçu à chaque espace et à chaque retour à la ligne saisis', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { previews } = setup()
    fireEvent.click(screen.getByRole('button', { name: /Demande de stage/i }))
    const body = screen.getByLabelText('Corps de la lettre') as HTMLTextAreaElement
    fireEvent.change(body, { target: { value: 'Ligne décalée' } })
    await vi.advanceTimersByTimeAsync(600)
    await waitFor(() => expect(previews.length).toBeGreaterThan(0))
    const before = (previews[previews.length - 1].body as string)
    expect(before).toBe('Ligne décalée')

    // Trois espaces saisis : le texte doit être transmis tel quel (espaces = caractères).
    fireEvent.change(body, { target: { value: 'Ligne décalée   ' } })
    await vi.advanceTimersByTimeAsync(600)
    await waitFor(() => expect(previews[previews.length - 1].body).toBe('Ligne décalée   '))

    // Deux retours à la ligne : deux lignes vides créées dans le texte transmis.
    fireEvent.change(body, { target: { value: 'Ligne décalée\n\n\nSuivante' } })
    await vi.advanceTimersByTimeAsync(600)
    await waitFor(() => expect(previews[previews.length - 1].body).toBe('Ligne décalée\n\n\nSuivante'))
  })

  it('transmet les espaces et lignes vides de l’expéditeur et du destinataire sans les rogner', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { previews } = setup()
    fireEvent.click(screen.getByRole('button', { name: /Demande de stage/i }))
    const sender = screen.getByLabelText('Expéditeur') as HTMLTextAreaElement
    const recipient = screen.getByLabelText('Destinataire') as HTMLTextAreaElement
    fireEvent.change(sender, { target: { value: 'NOM Prénom\n\n\nAdresse\n\n  Email@x.com' } })
    fireEvent.change(recipient, { target: { value: 'A\n\n  Monsieur le Directeur\n\nSociété' } })
    await vi.advanceTimersByTimeAsync(600)
    await waitFor(() => expect(previews.length).toBeGreaterThan(0))
    const payload = previews[previews.length - 1]
    expect(payload.sender).toBe('NOM Prénom\n\n\nAdresse\n\n  Email@x.com')
    expect(payload.recipient).toBe('A\n\n  Monsieur le Directeur\n\nSociété')
  })

  it('conserve le texte exact lors de l’enregistrement (POST /api/teradoc/letters)', async () => {
    const { fetchMock } = setup()
    fireEvent.click(screen.getByRole('button', { name: /Demande de stage/i }))
    const subject = screen.getByLabelText('Objet de la lettre') as HTMLTextAreaElement
    fireEvent.change(subject, { target: { value: '  Stage   de\n\nfin d’année ' } })
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer la lettre/i }))
    await waitFor(() => expect(fetchMock.mock.calls.some(call => String(call[0]) === '/api/teradoc/letters')).toBe(true))
    const call = fetchMock.mock.calls.find(call => String(call[0]) === '/api/teradoc/letters')!
    const sent = JSON.parse(String(call[1]?.body)) as { subject: string }
    expect(sent.subject).toBe('  Stage   de\n\nfin d’année ')
  })
})
