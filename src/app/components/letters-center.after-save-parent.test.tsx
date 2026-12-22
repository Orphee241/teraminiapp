import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import LettersCenter from './LettersCenter'

vi.mock('./PdfViewer', () => ({
  default: (props: { pdfData?: Uint8Array }) => <div data-testid="pdf-viewer">{props.pdfData ? new TextDecoder().decode(props.pdfData) : ''}</div>,
}))

function Harness() {
  const [letterId, setLetterId] = React.useState<string | undefined>()
  return <LettersCenter initData="" letterId={letterId} onLetterSaved={id => setLetterId(id)} onClose={() => undefined} />
}

describe('Lettres Teradoc — après enregistrement, les espaces continuent de déplacer le mot', () => {
  it('continue à recalculer l’aperçu quand le parent reçoit l’identifiant enregistré', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const previews: Record<string, unknown>[] = []
    let stored: Record<string, string> = {}
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/teradoc/letters/preview') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        previews.push(body)
        return Promise.resolve(new Response(new TextEncoder().encode(`%PDF-1.4 ${JSON.stringify(body.sender)} ${body.body}`), { status: 200, headers: { 'content-type': 'application/pdf' } }))
      }
      if (url === '/api/teradoc/letters' && init?.method === 'POST') {
        stored = JSON.parse(String(init?.body)) as Record<string, string>
        return Promise.resolve(new Response(JSON.stringify({ document: { id: '11111111-1111-4111-8111-111111111111' } }), { status: 201, headers: { 'content-type': 'application/json' } }))
      }
      if (url.startsWith('/api/teradoc/letters/') && init?.method === 'PUT') {
        stored = JSON.parse(String(init?.body)) as Record<string, string>
        return Promise.resolve(new Response(JSON.stringify({ document: { id: '11111111-1111-4111-8111-111111111111' } }), { status: 200, headers: { 'content-type': 'application/json' } }))
      }
      if (url.startsWith('/api/teradoc/letters/')) {
        return Promise.resolve(new Response(JSON.stringify({ document: { id: '11111111-1111-4111-8111-111111111111', template_id: 'job-application', title: stored.title, payload: stored } }), { status: 200, headers: { 'content-type': 'application/json' } }))
      }
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: /Lettre de motivation/i }))
    const sender = screen.getByLabelText('Expéditeur') as HTMLTextAreaElement
    fireEvent.change(sender, { target: { value: 'Nom Prénom ' } })
    fireEvent.change(screen.getByLabelText('Corps de la lettre'), { target: { value: 'Madame, Monsieur, une lettre assez longue pour passer.' } })
    await vi.advanceTimersByTimeAsync(700)
    await waitFor(() => expect(previews.length).toBeGreaterThan(0))

    fireEvent.click(screen.getByRole('button', { name: /Enregistrer la lettre/i }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => (String(c[0]) === '/api/teradoc/letters' && c[1]?.method === 'POST') || c[1]?.method === 'PUT')).toBe(true))
    await vi.advanceTimersByTimeAsync(700)
    // Après l'enregistrement, pas de rechargement du formulaire depuis le serveur :
    // la saisie en cours n'est pas écrasée et l'aperçu continue de se mettre à jour.
    expect(fetchMock.mock.calls.some(c => String(c[0]).startsWith('/api/teradoc/letters/') && (c[1]?.method || 'GET') === 'GET')).toBe(false)
    expect(screen.getByLabelText('Expéditeur')).toBeInTheDocument()

    const afterSave = previews.length
    const senderAfter = screen.getByLabelText('Expéditeur') as HTMLTextAreaElement
    fireEvent.change(senderAfter, { target: { value: 'Nom Prénom    ' } })
    await vi.advanceTimersByTimeAsync(900)
    await waitFor(() => expect(previews.length).toBeGreaterThan(afterSave))
    expect(previews[previews.length - 1].sender).toBe('Nom Prénom    ')
    // Et le contenu du champ n'a pas été remplacé par l'ancienne version enregistrée.
    expect((screen.getByLabelText('Expéditeur') as HTMLTextAreaElement).value).toBe('Nom Prénom    ')
    fireEvent.change(screen.getByLabelText('Expéditeur'), { target: { value: 'Nom Prénom' } })
    await vi.advanceTimersByTimeAsync(900)
    await waitFor(() => expect(previews[previews.length - 1].sender).toBe('Nom Prénom'))
  })

  it('conserve les espaces tapés juste après l’enregistrement (aucun écrasement par le serveur)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const previews: Record<string, unknown>[] = []
    let stored: Record<string, string> = {}
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/teradoc/letters/preview') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        previews.push(body)
        return Promise.resolve(new Response(new TextEncoder().encode(`%PDF-1.4 ${JSON.stringify(body.sender)}`), { status: 200, headers: { 'content-type': 'application/pdf' } }))
      }
      if (url === '/api/teradoc/letters' && init?.method === 'POST') {
        stored = JSON.parse(String(init?.body)) as Record<string, string>
        return Promise.resolve(new Response(JSON.stringify({ document: { id: '22222222-2222-4222-8222-222222222222' } }), { status: 201, headers: { 'content-type': 'application/json' } }))
      }
      if (url.startsWith('/api/teradoc/letters/')) {
        // Réponse serveur (ancienne version enregistrée) volontairement sans les espaces tapés après.
        return Promise.resolve(new Response(JSON.stringify({ document: { id: '22222222-2222-4222-8222-222222222222', template_id: 'job-application', title: stored.title, payload: stored } }), { status: 200, headers: { 'content-type': 'application/json' } }))
      }
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: /Lettre de motivation/i }))
    fireEvent.change(screen.getByLabelText('Expéditeur'), { target: { value: 'Nom Prénom' } })
    fireEvent.change(screen.getByLabelText('Corps de la lettre'), { target: { value: 'Madame, Monsieur, une lettre assez longue pour passer.' } })
    await vi.advanceTimersByTimeAsync(700)
    await waitFor(() => expect(previews.length).toBeGreaterThan(0))

    fireEvent.click(screen.getByRole('button', { name: /Enregistrer la lettre/i }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'POST')).toBe(true))
    fireEvent.change(screen.getByLabelText('Expéditeur'), { target: { value: 'Nom Prénom   ' } })
    await vi.advanceTimersByTimeAsync(900)
    expect((screen.getByLabelText('Expéditeur') as HTMLTextAreaElement).value).toBe('Nom Prénom   ')
    await waitFor(() => expect(previews[previews.length - 1].sender).toBe('Nom Prénom   '))
    fireEvent.change(screen.getByLabelText('Expéditeur'), { target: { value: 'Nom Prénom' } })
    await vi.advanceTimersByTimeAsync(900)
    await waitFor(() => expect(previews[previews.length - 1].sender).toBe('Nom Prénom'))
  })
})
