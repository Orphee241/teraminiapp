import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import LettersCenter from './LettersCenter'
import { LETTER_TEMPLATES } from '../../modules/teradoc/letter-templates'

vi.mock('./PdfViewer', () => ({ default: () => <div data-testid="pdf-viewer" /> }))

describe('Lettres Teradoc — ouvrir une lettre enregistrée n’affiche jamais le modèle à sa place', () => {
  it('affiche une erreur avec Réessayer si la lettre ne peut pas être relue', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/api/teradoc/letters/')) return new Response(JSON.stringify({ error: 'Indisponible.' }), { status: 503, headers: { 'content-type': 'application/json' } })
      return new Response('{}', { status: 404 })
    }))
    render(<LettersCenter initData="" letterId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" onClose={() => undefined} />)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Impossible de charger la lettre.')
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
    // Le corps du modèle de motivation ne doit jamais apparaître à la place de la lettre enregistrée.
    expect(screen.queryByLabelText('Corps de la lettre')).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue(LETTER_TEMPLATES[0].body)).not.toBeInTheDocument()
  })

  it('réessaye et affiche le contenu enregistré quand la lecture réussit', async () => {
    let attempts = 0
    const payload = { templateId: 'job-application', title: 'Ma lettre', sender: 'Aline Mba', recipient: '', city: 'Libreville', subject: 'Demande d’emploi', body: 'Contenu enregistré par l’utilisateur, unique et vérifié ici.', signatureName: 'Aline Mba' }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/api/teradoc/letters/') && url !== '/api/teradoc/letters/preview') {
        attempts += 1
        if (attempts === 1) return new Response(JSON.stringify({ error: 'Indisponible.' }), { status: 503 })
        return new Response(JSON.stringify({ document: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', template_id: 'job-application', title: 'Ma lettre', payload } }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (url === '/api/teradoc/letters/preview') return new Response(new TextEncoder().encode('%PDF-1.4'), { status: 200 })
      return new Response('{}', { status: 404 })
    }))
    render(<LettersCenter initData="" letterId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" onClose={() => undefined} />)
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
    const body = await waitFor(() => screen.getByLabelText('Corps de la lettre') as HTMLTextAreaElement)
    await waitFor(() => expect(body.value).toBe(payload.body))
    expect(attempts).toBe(2)
  })
})
