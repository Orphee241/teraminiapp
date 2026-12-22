import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import TeradocWorkspace from './TeradocWorkspace'

vi.mock('./TeradocCenter', () => ({ default: ({ onClose, documentId }: { onClose: () => void; documentId?: string }) => <div><span>CV form</span><span>{documentId || 'new'}</span><button onClick={onClose}>Retour à Teradoc</button></div> }))

describe('Teradoc workspace catalogue', () => {
  it('shows the document catalogue without displaying invoice services', () => {
    render(<TeradocWorkspace initData="init-data" onClose={() => undefined} />)
    expect(screen.getByRole('heading', { name: 'Teradoc' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /CV professionnel/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Lettres/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Demande de stage/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Lettre de plainte/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/facture/i)).not.toBeInTheDocument()
  })

  it('ouvre le choix des modèles de lettres puis l’éditeur', () => {
    render(<TeradocWorkspace initData="init-data" onClose={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /^Lettres/i }))
    expect(screen.getByRole('heading', { name: 'Lettres' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Lettre de motivation/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Lettre de motivation/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Demande de stage|Lettre de plainte|Demande d’emploi/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Lettre de motivation/i }))
    expect(screen.getByRole('heading', { name: 'Nouvelle lettre' })).toBeInTheDocument()
  })

  it('opens the CV flow and returns to the catalogue', () => {
    render(<TeradocWorkspace initData="init-data" onClose={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /CV professionnel/i }))
    expect(screen.getByText('CV form')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retour à Teradoc' }))
    expect(screen.getByRole('heading', { name: 'Teradoc' })).toBeInTheDocument()
  })

  it('returns from the saved-documents archive to the Teradoc catalogue before closing to Services', async () => {
    const onClose = vi.fn()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ documents: [] }) }))
    render(<TeradocWorkspace initData="init-data" onClose={onClose} />)

    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))
    expect(await screen.findByText('Aucun document enregistré.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retour à Teradoc' }))

    expect(screen.getByRole('group', { name: /modèles 1 à 4/i })).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Retour aux services' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('keeps unavailable models inside the workspace with a clear status', () => {
    render(<TeradocWorkspace initData="init-data" onClose={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /Contrat de bail/i }))
    expect(screen.getByRole('status')).toHaveTextContent('bientôt disponible')
  })

  it('shows the compact catalogue on a single page (CV, Lettres et modèles juridiques)', () => {
    render(<TeradocWorkspace initData="init-data" onClose={() => undefined} />)
    expect(screen.getByRole('group', { name: /modèles 1 à 4/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /CV professionnel/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Lettres/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Reconnaissance de dette/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Contrat de bail/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /page suivante/i })).not.toBeInTheDocument()
  })

  it('parcours de retour : document ouvert → Mes documents → catalogue → services', async () => {
    const onClose = vi.fn()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ documents: [{ id: 'cv-1', title: 'Aline Mba', status: 'GENERATED', updated_at: '2026-01-01T00:00:00.000Z' }] }) }))
    render(<TeradocWorkspace initData="init-data" onClose={onClose} />)

    // 1. Le service Teradoc s'ouvre sur les boutons de création, avec « Mes documents » en tête.
    expect(screen.getByRole('button', { name: /Mes documents/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /CV professionnel/i })).toBeInTheDocument()

    // 2. « Mes documents » affiche la liste des documents générés.
    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))
    expect(await screen.findByText('Aline Mba')).toBeInTheDocument()

    // 3. Ouvrir un document.
    fireEvent.click(screen.getByRole('button', { name: /Aline Mba/i }))
    expect(screen.getByText('cv-1')).toBeInTheDocument()

    // 4. Retour → « Mes documents ».
    fireEvent.click(screen.getByRole('button', { name: 'Retour à Teradoc' }))
    expect(await screen.findByText('Aline Mba')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /CV professionnel/i })).not.toBeInTheDocument()

    // 5. Retour → page des boutons de création.
    fireEvent.click(screen.getByRole('button', { name: 'Retour à Teradoc' }))
    expect(screen.getByRole('group', { name: /modèles 1 à 4/i })).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    // 6. Retour → sortie vers les services.
    fireEvent.click(screen.getByRole('button', { name: 'Retour aux services' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('loads owner CVs in Mes documents and opens the selected draft', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ documents: [{ id: 'cv-1', title: 'Aline Mba', status: 'DRAFT', updated_at: '2026-01-01T00:00:00.000Z' }] }) }))
    render(<TeradocWorkspace initData="init-data" onClose={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))
    expect(await screen.findByText('Aline Mba')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Aline Mba/i }))
    expect(screen.getByText('cv-1')).toBeInTheDocument()
  })

  it('restores the archive/editor screen and selected CV after a Mini App refresh', async () => {
    window.sessionStorage.clear()
    const initData = `auth_date=123&user=${encodeURIComponent(JSON.stringify({ id: 771122 }))}&hash=session-test`
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ documents: [{ id: 'cv-1', title: 'Aline Mba', status: 'DRAFT', updated_at: '2026-01-01T00:00:00.000Z' }] }) }))
    const first = render(<TeradocWorkspace initData={initData} onClose={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))
    expect(await screen.findByRole('button', { name: /Aline Mba/i })).toBeInTheDocument()

    first.unmount()
    const archive = render(<TeradocWorkspace initData={initData} onClose={() => undefined} />)
    expect(await screen.findByRole('button', { name: /Aline Mba/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Aline Mba/i }))
    expect(screen.getByText('CV form')).toBeInTheDocument()
    expect(screen.getByText('cv-1')).toBeInTheDocument()

    archive.unmount()
    render(<TeradocWorkspace initData={initData} onClose={() => undefined} />)
    expect(await screen.findByText('CV form')).toBeInTheDocument()
    expect(screen.getByText('cv-1')).toBeInTheDocument()
  })

  it('removes the create action and groups four documents per archive page', async () => {
    const documents = Array.from({ length: 5 }, (_, index) => ({ id: `cv-${index + 1}`, title: `CV ${index + 1}`, status: 'DRAFT', updated_at: '2026-01-01T00:00:00.000Z' }))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ documents }) }))
    render(<TeradocWorkspace initData="init-data" onClose={() => undefined} />)

    expect(screen.queryByRole('button', { name: /Créer un document/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))
    expect(await screen.findByRole('group', { name: /documents 1 à 4/i })).toBeInTheDocument()
    expect(screen.getByText('CV 1')).toBeInTheDocument()
    expect(screen.getByText('CV 4')).toBeInTheDocument()
    expect(screen.queryByText('CV 5')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /CV [1-4]/i })).toHaveLength(4)

    fireEvent.click(screen.getByRole('button', { name: /page suivante/i }))
    expect(screen.getByRole('group', { name: /documents 5 à 5/i })).toBeInTheDocument()
    expect(screen.getByText('CV 5')).toBeInTheDocument()
    expect(screen.queryByText('CV 1')).not.toBeInTheDocument()
  })

  it('centers the archive spinner and exposes the exact loading label accessibly', async () => {
    let resolveRequest!: (value: unknown) => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise(resolve => { resolveRequest = resolve })))
    render(<TeradocWorkspace initData="init-data" onClose={() => undefined} />)

    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))

    const status = screen.getByRole('status')
    expect(status).toHaveClass('teradoc-document-archive-loading')
    expect(status).toHaveClass('teradoc-loading-screen')
    expect(status).toHaveAttribute('aria-live', 'polite')
    expect(status).toHaveAttribute('aria-busy', 'true')
    // Spirale rouge centrée, sans texte de chargement visible.
    const spinner = status.querySelector('.secure-loading-spinner')
    expect(spinner).toBeInTheDocument()
    expect(spinner).toHaveAttribute('aria-label', 'Chargement des documents')
    expect(status).not.toHaveTextContent('Chargement')
    resolveRequest({ ok: true, json: async () => ({ documents: [] }) })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Aucun document enregistré.'))
    const emptyStatus = screen.getByRole('status')
    expect(emptyStatus).toHaveClass('teradoc-document-archive-empty')
  })

  it('defines the archive loading and empty states as vertically and horizontally centered flex containers', async () => {
    const fs = await import('node:fs/promises')
    const css = await fs.readFile('src/app/globals.css', 'utf8')
    expect(css).toMatch(/\.teradoc-loading-screen\s*\{[\s\S]*?display:\s*flex[\s\S]*?align-items:\s*center[\s\S]*?justify-content:\s*center[\s\S]*?min-height:\s*calc\(100dvh - 190px\)/)
    expect(css).toMatch(/\.teradoc-loading-screen \.secure-loading-spinner\s*\{[^}]*--spinner-color:\s*#d42e5b/)
    expect(css).toMatch(/\.teradoc-document-archive-loading\s*\{[\s\S]*?min-height:\s*[^;]+/)
    expect(css).toMatch(/\.teradoc-document-archive-empty\s*\{[^}]*display:\s*flex[^}]*align-items:\s*center[^}]*justify-content:\s*center[^}]*width:\s*100%[^}]*min-height:\s*[^;}]+[^}]*text-align:\s*center/)
  })

  it('caches documents for this mounted owner and shares one in-flight request', async () => {
    let resolveRequest!: (value: unknown) => void
    const fetchMock = vi.fn(() => new Promise(resolve => { resolveRequest = resolve }))
    vi.stubGlobal('fetch', fetchMock)
    render(<TeradocWorkspace initData="owner-a" onClose={() => undefined} />)

    const openArchive = screen.getByRole('button', { name: /Mes documents/i })
    fireEvent.click(openArchive)
    fireEvent.click(openArchive)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    resolveRequest({ ok: true, json: async () => ({ documents: [{ id: 'cv-1', title: 'CV cache', status: 'DRAFT', updated_at: '2026-01-01T00:00:00.000Z' }] }) })
    expect(await screen.findByText('CV cache')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retour à Teradoc' }))
    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))

    expect(screen.getByText('CV cache')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('opens a delete confirmation after holding one saved CV for 0.5 second', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (String(input).startsWith('/api/teradoc/cv?') || String(input) === '/api/teradoc/cv') return Promise.resolve({ ok: true, json: async () => ({ documents: [{ id: '11111111-1111-4111-8111-111111111111', title: 'CV à supprimer', status: 'DRAFT', updated_at: '2026-01-01T00:00:00.000Z' }] }) } as Response)
      throw new Error(`unexpected request: ${String(input)}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<TeradocWorkspace initData="owner-long-press" onClose={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))
    const row = await screen.findByRole('button', { name: /CV à supprimer/i })

    fireEvent.pointerDown(row)
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)) })
    fireEvent.pointerUp(row)

    expect(await screen.findByRole('dialog', { name: /supprimer ce CV/i })).toBeInTheDocument()
    expect(screen.getAllByText('CV à supprimer')).toHaveLength(2)
    expect(fetchMock.mock.calls).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Garder' }))
    fireEvent.click(row)
    expect(await screen.findByText('CV form')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens the delete confirmation on right click in desktop version', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ documents: [{ id: '11111111-1111-4111-8111-111111111111', title: 'CV clic droit', status: 'DRAFT', updated_at: '2026-01-01T00:00:00.000Z' }] }) }))
    render(<TeradocWorkspace initData="owner-right-click" onClose={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))
    const row = await screen.findByRole('button', { name: /CV clic droit/i })
    fireEvent.contextMenu(row)
    expect(await screen.findByRole('dialog', { name: /supprimer ce CV/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Garder' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps a normal short tap opening the CV instead of showing deletion', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ documents: [{ id: '11111111-1111-4111-8111-111111111111', title: 'CV conservé', status: 'DRAFT', updated_at: '2026-01-01T00:00:00.000Z' }] }) }))
    render(<TeradocWorkspace initData="owner-short-tap" onClose={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))
    const row = await screen.findByRole('button', { name: /CV conservé/i })
    fireEvent.pointerDown(row)
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 150)) })
    fireEvent.pointerUp(row)
    fireEvent.click(row)

    expect(await screen.findByText('CV form')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('selects all saved CVs across archive pages and deletes only after confirmation', async () => {
    const documents = Array.from({ length: 5 }, (_, index) => ({ id: `11111111-1111-4111-8111-${String(index + 1).padStart(12, '0')}`, title: `CV ${index + 1}`, status: 'DRAFT', updated_at: '2026-01-01T00:00:00.000Z' }))
    let deletedIds: string[] = []
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/teradoc/cv' && init?.method === 'DELETE') {
        deletedIds = (JSON.parse(String(init.body)) as { ids: string[] }).ids
        return Promise.resolve({ ok: true, json: async () => ({ success: true, deletedIds }) } as Response)
      }
      return Promise.resolve({ ok: true, json: async () => ({ documents: documents.filter(document => !deletedIds.includes(document.id)) }) } as Response)
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<TeradocWorkspace initData="owner-bulk-delete" onClose={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))
    expect(await screen.findByText('CV 1')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /sélectionner des documents/i }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sélectionner CV 1' }))
    expect(screen.getByText('1 sélectionné')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sélectionner CV 1' }))
    fireEvent.click(screen.getByRole('button', { name: /tout sélectionner/i }))
    expect(screen.getByText('5 sélectionnés')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /page suivante/i }))
    expect(screen.getByRole('checkbox', { name: /sélectionner CV 5/i })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: /page précédente/i }))
    fireEvent.click(screen.getByRole('button', { name: /supprimer les 5 sélectionnés/i }))
    const confirmation = screen.getByRole('dialog', { name: /supprimer 5 documents/i })
    expect(confirmation).toBeInTheDocument()
    expect(fetchMock.mock.calls).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Garder' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('5 sélectionnés')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /supprimer les 5 sélectionnés/i }))

    fireEvent.click(screen.getByRole('button', { name: 'Confirmer la suppression' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(true))
    await waitFor(() => expect(screen.getByText('Aucun document enregistré.')).toBeInTheDocument())
    expect(fetchMock.mock.calls.find(([, init]) => init?.method === 'DELETE')?.[1]?.body).toBe(JSON.stringify({ ids: documents.map(document => document.id) }))
  })

  it('keeps the cache owner-scoped when the mounted owner changes', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ documents: [{ id: 'cv-owner', title: 'Owner document', status: 'DRAFT', updated_at: '2026-01-01T00:00:00.000Z' }] }) })
    vi.stubGlobal('fetch', fetchMock)
    const { rerender } = render(<TeradocWorkspace initData="owner-a" onClose={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))
    expect(await screen.findByText('Owner document')).toBeInTheDocument()

    rerender(<TeradocWorkspace initData="owner-b" onClose={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  })

  it('does not cache a failed archive request', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ documents: [] }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<TeradocWorkspace initData="owner-a" onClose={() => undefined} />)
    const openArchive = screen.getByRole('button', { name: /Mes documents/i })

    fireEvent.click(openArchive)
    await waitFor(() => expect(screen.getByText(/Impossible de charger vos CV/i)).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Retour à Teradoc' }))
    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByText('Aucun document enregistré.')).toBeInTheDocument())
  })
})

describe('Retour Teradoc — une seule étape par retour (parcours réel)', () => {
  it('modèles de lettres → éditeur → Retour : revient aux modèles, pas au catalogue Teradoc', () => {
    let back: (() => boolean) | null = null
    render(<TeradocWorkspace initData="init-data" onClose={() => undefined} onBackHandlerChange={handler => { back = handler }} />)
    fireEvent.click(screen.getByRole('button', { name: /^Lettres/i }))
    fireEvent.click(screen.getByRole('button', { name: /Lettre de motivation/i }))
    expect(screen.getByRole('heading', { name: 'Nouvelle lettre' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retour aux modèles' }))
    expect(screen.getByRole('heading', { name: 'Lettres' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Teradoc' })).not.toBeInTheDocument()
  })

  it('le bouton Retour Telegram suit le même parcours : éditeur → modèles → Teradoc → parent', () => {
    let back: (() => boolean) | null = null
    const onClose = vi.fn()
    render(<TeradocWorkspace initData="init-data" onClose={onClose} onBackHandlerChange={handler => { back = handler }} />)
    fireEvent.click(screen.getByRole('button', { name: /^Lettres/i }))
    fireEvent.click(screen.getByRole('button', { name: /Lettre de motivation/i }))
    expect(screen.getByRole('heading', { name: 'Nouvelle lettre' })).toBeInTheDocument()
    act(() => { expect(back?.()).toBe(true) })
    expect(screen.getByRole('heading', { name: 'Lettres' })).toBeInTheDocument()
    act(() => { expect(back?.()).toBe(true) })
    expect(screen.getByRole('heading', { name: 'Teradoc' })).toBeInTheDocument()
    act(() => { expect(back?.()).toBe(false) })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('lettre enregistrée ouverte depuis Mes documents → Retour : revient à Mes documents, puis au catalogue', async () => {
    let back: (() => boolean) | null = null
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/api/teradoc/cv')) return new Response(JSON.stringify({ documents: [{ id: 'letter-1', title: 'Demande d’emploi', status: 'GENERATED', document_type: 'letter', updated_at: '2026-12-22T00:00:00.000Z' }] }), { status: 200 })
      if (url === '/api/teradoc/letters/letter-1') return new Response(JSON.stringify({ document: { id: 'letter-1', template_id: 'job-application', title: 'Demande d’emploi', payload: { templateId: 'job-application', title: 'Demande d’emploi', sender: 'Nom', recipient: 'A Monsieur', city: '', placeDate: 'Ntoum le 22/12/2026', subject: 'Demande d’emploi', body: '      Monsieur,\n' + 'Contenu de la lettre. '.repeat(20), signatureName: 'Nom' } } }), { status: 200 })
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/pdf' } })
    }))
    render(<TeradocWorkspace initData="init-data" onClose={() => undefined} onBackHandlerChange={handler => { back = handler }} />)
    fireEvent.click(screen.getByRole('button', { name: /Mes documents/i }))
    fireEvent.click(await screen.findByRole('button', { name: /Demande d’emploi/i }))
    expect(await screen.findByRole('heading', { name: 'Modifier votre lettre' }, { timeout: 3000 })).toBeInTheDocument()
    act(() => { expect(back?.()).toBe(true) })
    expect(await screen.findByRole('group', { name: /Documents 1 à 1/ })).toBeInTheDocument()
    act(() => { expect(back?.()).toBe(true) })
    expect(screen.getByRole('heading', { name: 'Teradoc' })).toBeInTheDocument()
  })
})
