import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LettersCenter from './LettersCenter'

type PreviewCall = Record<string, unknown>
let lastPreview: PreviewCall | null = null
let lastPdfKey: string | null = null

vi.mock('./PdfViewer', () => ({
  default: (props: { src: string; pdfData?: Uint8Array }) => {
    lastPdfKey = props.src
    const text = props.pdfData ? new TextDecoder().decode(props.pdfData) : ''
    return <div data-testid="pdf-viewer" data-src={props.src}>{text}</div>
  },
}))

const payload = {
  templateId: 'job-application', title: 'Demande d’emploi', sender: 'NZIENGUI AKOUMBOU \nGlen Orphée \nEssassa',
  recipient: 'A Monsieur le Directeur Général de la Fonction Publique ', city: 'Ntoum ',
  placeDate: 'le 22/12/2026', subject: "Demande d'emploi",
  body: '      Monsieur,\nJe me permets de vous soumettre ma candidature au poste proposé au sein du ministère du Budget en tant que Développeur de solutions numériques.',
  signatureName: 'Glen Orphée NZIENGUI AKOUMBOU ',
}

describe('Lettres — ouvrir une lettre enregistrée affiche son contenu, jamais le modèle', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); lastPreview = null; lastPdfKey = null })

  it('même quand la lecture de la lettre est plus lente que le premier aperçu', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/teradoc/letters/55d4c134-ef9b-4b03-9da2-3699825c2900') {
        await new Promise(resolve => setTimeout(resolve, 900))
        return new Response(JSON.stringify({ document: { id: '55d4c134-ef9b-4b03-9da2-3699825c2900', template_id: 'job-application', title: 'Demande d’emploi', payload } }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (url === '/api/teradoc/letters/preview') {
        const body = JSON.parse(String(init?.body)) as PreviewCall
        lastPreview = body
        const tag = `PDF:${String(body.body).slice(0, 160)}`
        return new Response(new TextEncoder().encode(`%PDF-1.4 ${tag}`), { status: 200, headers: { 'content-type': 'application/pdf' } })
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<LettersCenter initData="" letterId="55d4c134-ef9b-4b03-9da2-3699825c2900" onClose={() => undefined} />)

    await waitFor(() => expect(screen.getByLabelText('Corps de la lettre')).toHaveValue(payload.body), { timeout: 6000 })
    await vi.advanceTimersByTimeAsync(1500)
    await waitFor(() => expect(lastPreview?.body).toBe(payload.body), { timeout: 6000 })
    await waitFor(() => expect(screen.getByTestId('pdf-viewer').textContent).toContain('PDF:      Monsieur,'))
    expect(screen.getByTestId('pdf-viewer').textContent).toContain('Je me permets de vous soumettre ma candidature au poste proposé au sein du ministère')
    expect(screen.getByTestId('pdf-viewer').textContent).not.toContain('au sein de votre équipe')
    // Aucun aperçu du modèle par défaut n'a été affiché à la place.
    expect(screen.getByLabelText('Corps de la lettre')).toHaveValue(payload.body)
  })

  it('un retour vers une autre lettre remplace bien l’aperçu (pas de PDF de la lettre précédente)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const other = { ...payload, templateId: 'complaint', title: 'Plainte', body: '      Madame,\nContenu d’une autre lettre entièrement différent et suffisamment long.' }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/55d4c134-ef9b-4b03-9da2-3699825c2900')) return new Response(JSON.stringify({ document: { id: '55d4c134-ef9b-4b03-9da2-3699825c2900', template_id: 'job-application', title: 'Demande', payload } }), { status: 200 })
      if (url.endsWith('/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')) return new Response(JSON.stringify({ document: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', template_id: 'complaint', title: 'Plainte', payload: other } }), { status: 200 })
      if (url === '/api/teradoc/letters/preview') {
        const body = JSON.parse(String(init?.body)) as PreviewCall
        lastPreview = body
        return new Response(new TextEncoder().encode(`%PDF-1.4 PDF:${String(body.body).slice(0, 30)}`), { status: 200, headers: { 'content-type': 'application/pdf' } })
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const first = render(<LettersCenter initData="" letterId="55d4c134-ef9b-4b03-9da2-3699825c2900" onClose={() => undefined} />)
    await waitFor(() => expect(screen.getByLabelText('Corps de la lettre')).toHaveValue(payload.body), { timeout: 6000 })
    await vi.advanceTimersByTimeAsync(800)
    await waitFor(() => expect(screen.getByTestId('pdf-viewer').textContent).toContain('PDF:      Monsieur,'))
    first.unmount()
    render(<LettersCenter initData="" letterId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" onClose={() => undefined} />)
    await waitFor(() => expect(screen.getByLabelText('Corps de la lettre')).toHaveValue(other.body), { timeout: 6000 })
    await vi.advanceTimersByTimeAsync(800)
    await waitFor(() => expect(screen.getByTestId('pdf-viewer').textContent).toContain('PDF:      Madame,'))
  })
})
