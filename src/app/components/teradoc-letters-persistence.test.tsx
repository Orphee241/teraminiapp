import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import TeradocWorkspace from './TeradocWorkspace'

vi.mock('./PdfViewer', () => ({ default: () => <div data-testid="pdf-viewer" /> }))

type StoredDoc = { id: string; document_type: 'letter'; template_id: string; title: string; status: string; created_at: string; updated_at: string; payload_json: string }

/**
 * Reproduit le parcours réel : enregistrer une lettre depuis un modèle, la retrouver
 * dans « Mes documents » avec le statut « Généré », puis la rouvrir depuis la liste
 * et vérifier que c'est bien le contenu écrit qui est affiché (pas le modèle).
 */
describe('Teradoc — une lettre enregistrée se retrouve et s’ouvre avec son contenu', () => {
  let docs: StoredDoc[]
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    docs = []
    const now = new Date().toISOString()
    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method || 'GET').toUpperCase()
      if (url === '/api/teradoc/cv' && method === 'GET') {
        return new Response(JSON.stringify({ documents: docs.map(({ payload_json: _payload, ...rest }) => rest) }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (url === '/api/teradoc/letters' && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, string>
        const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        docs.push({ id, document_type: 'letter', template_id: body.templateId, title: body.title, status: 'GENERATED', created_at: now, updated_at: now, payload_json: JSON.stringify(body) })
        return new Response(JSON.stringify({ document: { id, status: 'GENERATED' } }), { status: 201, headers: { 'content-type': 'application/json' } })
      }
      if (url.startsWith('/api/teradoc/letters/') && method === 'PUT') {
        const id = url.split('/').pop() as string
        const body = JSON.parse(String(init?.body)) as Record<string, string>
        const doc = docs.find(d => d.id === id)
        if (doc) { doc.payload_json = JSON.stringify(body); doc.title = body.title; doc.status = 'GENERATED'; doc.updated_at = new Date().toISOString() }
        return new Response(JSON.stringify({ document: doc ? { id } : null }), { status: doc ? 200 : 404, headers: { 'content-type': 'application/json' } })
      }
      if (url.startsWith('/api/teradoc/letters/') && method === 'GET') {
        const id = url.split('/').pop() as string
        const doc = docs.find(d => d.id === id)
        if (!doc) return new Response(JSON.stringify({ error: 'Lettre introuvable.' }), { status: 404 })
        return new Response(JSON.stringify({ document: { ...doc, payload: JSON.parse(doc.payload_json) } }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (url === '/api/teradoc/letters/preview') {
        return new Response(new TextEncoder().encode('%PDF-1.4'), { status: 200, headers: { 'content-type': 'application/pdf' } })
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('persiste dans la base, marque Généré, et rouvre le contenu saisi', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const onClose = vi.fn()
    render(<TeradocWorkspace initData="init-data" onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: /^Lettres/i }))
    fireEvent.click(screen.getByRole('button', { name: /Lettre de motivation/i }))

    fireEvent.change(screen.getByLabelText('Expéditeur'), { target: { value: 'Aline Mba\nLibreville' } })
    fireEvent.change(screen.getByLabelText('Destinataire'), { target: { value: 'Monsieur le Directeur\nSociété Test' } })
    fireEvent.change(screen.getByLabelText('Corps de la lettre'), { target: { value: 'MESSAGE PERSONNALISÉ : ma phrase unique écrite par moimême pour ce test.' } })
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer la lettre/i }))
    await waitFor(() => expect(docs.length).toBe(1))
    expect(docs[0].status).toBe('GENERATED')
    expect(JSON.parse(docs[0].payload_json).body).toContain('MESSAGE PERSONNALISÉ')

    // Retour depuis une nouvelle lettre : on revient aux modèles, puis à Teradoc, puis à « Mes documents ».
    fireEvent.click(screen.getByRole('button', { name: /Retour aux modèles/i }))
    expect(screen.getByRole('heading', { name: 'Lettres' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retour à Teradoc' }))
    expect(screen.getByRole('heading', { name: 'Teradoc' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))
    const row = await screen.findByRole('button', { name: /Lettre de motivation/i })
    expect(row).toHaveTextContent('Généré')
    expect(row).not.toHaveTextContent('Brouillon')

    // Réouverture depuis la liste : le contenu saisi doit s'afficher, pas le modèle.
    fireEvent.click(row)
    const body = await waitFor(() => screen.getByLabelText('Corps de la lettre') as HTMLTextAreaElement)
    await waitFor(() => expect(body.value).toContain('MESSAGE PERSONNALISÉ'))
    expect((screen.getByLabelText('Expéditeur') as HTMLTextAreaElement).value).toContain('Aline Mba')
    expect(body.value).not.toContain('Actuellement en formation dans mon domaine de compétence')
  })
})
