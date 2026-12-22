import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import LettersCenter from './LettersCenter'

let viewerKey = 0
let viewerBytes: Uint8Array | null = null
vi.mock('./PdfViewer', () => ({
  default: (props: { pdfData?: Uint8Array; src?: string }) => {
    viewerKey += 1
    viewerBytes = props.pdfData || null
    const text = props.pdfData ? new TextDecoder().decode(props.pdfData) : ''
    return <div data-testid="pdf-viewer" data-key={String(viewerKey)}>{text}</div>
  },
}))

describe('Lettres Teradoc — le mot bouge à chaque espace, même après enregistrement', () => {
  it('met à jour l’aperçu après un enregistrement puis d’autres espaces ajoutés ou supprimés', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const previews: Record<string, unknown>[] = []
    let letterId = ''
    let postCount = 0
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/teradoc/letters/preview') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        previews.push(body)
        // Le PDF simulé contient le texte saisi : il change donc à chaque espace.
        const content = `%PDF-1.4 ${JSON.stringify(body.sender)} ${body.body}`
        return Promise.resolve(new Response(new TextEncoder().encode(content), { status: 200, headers: { 'content-type': 'application/pdf' } }))
      }
      if (url === '/api/teradoc/letters' && init?.method === 'POST') {
        postCount += 1
        letterId = '11111111-1111-4111-8111-111111111111'
        return Promise.resolve(new Response(JSON.stringify({ document: { id: letterId } }), { status: 201, headers: { 'content-type': 'application/json' } }))
      }
      if (url.startsWith('/api/teradoc/letters/') && init?.method === 'PUT') {
        return Promise.resolve(new Response(JSON.stringify({ document: { id: letterId } }), { status: 200, headers: { 'content-type': 'application/json' } }))
      }
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<LettersCenter initData="" onClose={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /Lettre de motivation/i }))

    const sender = screen.getByLabelText('Expéditeur') as HTMLTextAreaElement
    const body = screen.getByLabelText('Corps de la lettre') as HTMLTextAreaElement

    // 1) Saisie initiale avec espace en fin de mot.
    fireEvent.change(sender, { target: { value: 'Nom Prénom ' } })
    fireEvent.change(body, { target: { value: 'Madame, Monsieur, une lettre assez longue pour passer.' } })
    await vi.advanceTimersByTimeAsync(700)
    await waitFor(() => expect(previews.length).toBeGreaterThan(0))
    expect(previews[previews.length - 1].sender).toBe('Nom Prénom ')

    // 2) Enregistrement.
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer la lettre/i }))
    await waitFor(() => expect(postCount).toBe(1))
    await screen.findByText('Lettre enregistrée.')

    // 3) Encore un espace : le mot doit encore bouger (aperçu recalculé).
    const countAfterSave = previews.length
    fireEvent.change(sender, { target: { value: 'Nom Prénom   ' } })
    await vi.advanceTimersByTimeAsync(700)
    await waitFor(() => expect(previews.length).toBeGreaterThan(countAfterSave))
    expect(previews[previews.length - 1].sender).toBe('Nom Prénom   ')

    // 4) Suppression des espaces : le mot revient à l'état initial.
    const countBeforeRemove = previews.length
    fireEvent.change(sender, { target: { value: 'Nom Prénom' } })
    await vi.advanceTimersByTimeAsync(700)
    await waitFor(() => expect(previews.length).toBeGreaterThan(countBeforeRemove))
    expect(previews[previews.length - 1].sender).toBe('Nom Prénom')

    // 5) Le PdfViewer affiche bien le nouveau contenu après chaque changement.
    await waitFor(() => expect(screen.getByTestId('pdf-viewer').textContent).toContain('"Nom Prénom"'))
    expect(screen.getByTestId('pdf-viewer').textContent).not.toContain('"Nom Prénom   "')
    expect(viewerBytes).not.toBeNull()

    // 6) La clé du PdfViewer change à chaque aperçu : le rendu est bien rejoué.
    const keyAfter = screen.getByTestId('pdf-viewer').getAttribute('data-key')
    fireEvent.change(sender, { target: { value: 'Nom Prénom  ' } })
    await vi.advanceTimersByTimeAsync(700)
    await waitFor(() => expect(screen.getByTestId('pdf-viewer').getAttribute('data-key')).not.toBe(keyAfter))
    expect(screen.getByTestId('pdf-viewer').textContent).toContain('"Nom Prénom  "')
    expect(viewerKey).toBeGreaterThan(0)
  })
})
