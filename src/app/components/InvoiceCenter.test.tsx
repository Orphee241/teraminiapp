import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, afterEach, beforeEach, it, vi } from 'vitest'
import InvoiceCenter from './InvoiceCenter'
import { resetArchiveCache } from './document-archive-cache'

vi.mock('./PdfViewer', () => ({ default: () => <div data-testid="pdf-viewer" /> }))

type DocumentRecord = { id: number; type_document: string; numero: string; statut: string; montant: number; notes: string }

const documentRow: DocumentRecord = {
  id: 42,
  type_document: 'devis',
  numero: 'DEV-TEST-42',
  statut: 'genere',
  montant: 15000,
  notes: JSON.stringify({ items: [{ designation: 'Prestation de test' }] }),
}

function renderArchive(fetchMock: typeof fetch, staffRole: 'admin' | 'operator' | null = null) {
  vi.stubGlobal('fetch', fetchMock)
  return render(<InvoiceCenter initData="telegram-init-data" staffRole={staffRole} onClose={vi.fn()} onCreate={vi.fn()} onEdit={vi.fn()} />)
}

async function openArchive(fetchMock: typeof fetch, options: { staffRole?: 'admin' | 'operator' | null } = {}) {
  const user = userEvent.setup()
  renderArchive(fetchMock, options.staffRole || null)
  await user.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
  await screen.findByText('DEV-TEST-42')
  return user
}

describe('InvoiceCenter archive performance contract', () => {
  beforeEach(() => { resetArchiveCache() })
  afterEach(() => { vi.unstubAllGlobals() })

  it.each(['devis', 'facture'] as const)('opens and reloads the %s archive after a successful edit', async kind => {
    const refreshedRow = { ...documentRow, type_document: kind, numero: kind === 'devis' ? 'DEV-UPDATED-42' : 'FAC-UPDATED-42' }
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const query = new URL(String(input), 'https://local').searchParams
      if (String(input).startsWith('/api/documents?')) {
        return Promise.resolve(new Response(JSON.stringify({ documents: [refreshedRow] }), { status: 200 }))
      }
      throw new Error(`unexpected request: ${String(input)} ${query}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const view = render(<InvoiceCenter initData="telegram-init-data" onClose={vi.fn()} onCreate={vi.fn()} onEdit={vi.fn()} />)

    view.rerender(<InvoiceCenter initData="telegram-init-data" onClose={vi.fn()} onCreate={vi.fn()} onEdit={vi.fn()} archiveRefresh={{ kind, key: 1 }} />)

    expect(await screen.findByText(refreshedRow.numero)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: kind === 'devis' ? 'Mes devis' : 'Mes factures' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toContain(`document_type=${kind}`)
  })

  it('treats database UTC timestamps as UTC before displaying Libreville time', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ documents: [{ ...documentRow, created_at: '2026-12-12 14:08:00' }] }), { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    const { findByRole } = render(<InvoiceCenter initData="telegram-init-data" onClose={vi.fn()} onCreate={vi.fn()} onEdit={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
    expect(await findByRole('button', { name: /DEV-TEST-42.*15 000 FCFA.*12 déc\. 2026, 15:08/i })).toBeInTheDocument()
  })

  it('uses the archive service_type field when creating an invoice from a quote', async () => {
    const quote = { ...documentRow, service_type: 'Prestation + vente', notes: JSON.stringify({ items: [{ designation: 'Vente test', quantity: 1, unit_price: 25000 }] }) }
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ documents: [quote] }), { status: 200 })))
    const onCreateFromQuote = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<InvoiceCenter initData="telegram-init-data" onClose={vi.fn()} onCreate={vi.fn()} onEdit={vi.fn()} onCreateFromQuote={onCreateFromQuote} />)
    await user.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
    await user.click(await screen.findByRole('button', { name: /DEV-TEST-42/i }))
    await user.click(await screen.findByRole('button', { name: 'Générer la facture' }))
    expect(onCreateFromQuote).toHaveBeenCalledWith(expect.objectContaining({ service_type: 'Prestation + vente' }))
  })

  it('falls back to service_type persisted in notes when archive rows omit the direct field', async () => {
    const quote = { ...documentRow, notes: JSON.stringify({ items: [{ designation: 'Service', quantity: 1, unit_price: 1000 }], service_type: 'Prestation + vente' }) }
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ documents: [quote] }), { status: 200 })))
    const onCreateFromQuote = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<InvoiceCenter initData="telegram-init-data" onClose={vi.fn()} onCreate={vi.fn()} onEdit={vi.fn()} onCreateFromQuote={onCreateFromQuote} />)
    await user.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
    await user.click(await screen.findByRole('button', { name: /DEV-TEST-42/i }))
    await user.click(await screen.findByRole('button', { name: 'Générer la facture' }))
    expect(onCreateFromQuote).toHaveBeenCalledWith(expect.objectContaining({ service_type: 'Prestation + vente' }))
  })

  it('uses the host back action to return from archive to hub, then to services', async () => {
    const onClose = vi.fn()
    let back: () => void = () => undefined
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ documents: [] }), { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<InvoiceCenter initData="telegram-init-data" onClose={onClose} onCreate={vi.fn()} onEdit={vi.fn()} onBackReady={handler => { back = handler }} />)

    await user.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
    await screen.findByRole('heading', { name: 'Mes devis' })
    act(() => back())
    expect(await screen.findByRole('heading', { name: 'Devis et Facture' })).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    act(() => back())
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('shows four archive rows per page and reveals the fifth on the next page', async () => {
    const quoteRows = Array.from({ length: 5 }, (_, index) => ({ ...documentRow, id: index + 1, numero: `DEV-PAGE-${index + 1}` }))
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ documents: quoteRows }), { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<InvoiceCenter initData="telegram-init-data" onClose={vi.fn()} onCreate={vi.fn()} onEdit={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
    for (let i = 1; i <= 4; i++) expect(await screen.findByRole('button', { name: new RegExp(`DEV-PAGE-${i}`) })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /DEV-PAGE-5/ })).not.toBeInTheDocument()
    expect(screen.getByText('Page 1 / 2')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Suivant' }))
    expect(await screen.findByRole('button', { name: /DEV-PAGE-5/ })).toBeInTheDocument()
    expect(screen.getByText('Page 2 / 2')).toBeInTheDocument()
  })

  it('reloads and displays invoices when switching from quotes to invoices', async () => {
    const invoice = { ...documentRow, id: 88, type_document: 'facture', numero: 'FAC-ARCHIVE-88' }
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const kind = new URL(String(input), 'https://local').searchParams.get('document_type')
      return Promise.resolve(new Response(JSON.stringify({ documents: kind === 'facture' ? [invoice] : [documentRow] }), { status: 200 }))
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<InvoiceCenter initData="telegram-init-data" onClose={vi.fn()} onCreate={vi.fn()} onEdit={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
    await screen.findByRole('button', { name: /DEV-TEST-42/i })
    await user.click(screen.getByRole('button', { name: 'Mes factures' }))
    expect(await screen.findByRole('button', { name: /FAC-ARCHIVE-88/i })).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([input]) => new URL(String(input), 'https://local').searchParams.get('document_type') === 'facture')).toBe(true)
  })
  it.each(['devis', 'facture'] as const)('restores the full %s archive when the search is cleared', async kind => {
    const prefix = kind === 'devis' ? 'DEV' : 'FAC'
    const first = { ...documentRow, id: kind === 'devis' ? 101 : 201, type_document: kind, numero: `${prefix}-SEARCH-1` }
    const second = { ...documentRow, id: kind === 'devis' ? 102 : 202, type_document: kind, numero: `${prefix}-SEARCH-2` }
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const query = new URL(String(input), 'https://local').searchParams
      const records = [first, second].filter(row => row.type_document === query.get('document_type') && row.numero.includes(query.get('search') || ''))
      return Promise.resolve(new Response(JSON.stringify({ documents: records }), { status: 200 }))
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<InvoiceCenter initData="telegram-init-data" onClose={vi.fn()} onCreate={vi.fn()} onEdit={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
    if (kind === 'facture') {
      await screen.findByRole('heading', { name: 'Mes devis' })
      await user.click(screen.getByRole('button', { name: 'Mes factures' }))
    }
    const firstRowNumber = `${prefix}-SEARCH-1`
    const secondRowNumber = `${prefix}-SEARCH-2`
    await screen.findByRole('button', { name: new RegExp(firstRowNumber) })
    const input = screen.getByRole('textbox', { name: 'Rechercher dans les devis et factures' })
    await user.type(input, firstRowNumber)
    await screen.findByRole('button', { name: new RegExp(firstRowNumber) })
    await waitFor(() => expect(screen.queryByRole('button', { name: new RegExp(secondRowNumber) })).not.toBeInTheDocument())
    await user.clear(input)
    expect(await screen.findByRole('button', { name: new RegExp(secondRowNumber) })).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => {
      const query = new URL(String(url), 'https://local').searchParams
      return query.get('document_type') === kind && query.get('search') === ''
    })).toBe(true)
  })
  it('omits the in-app back button and keeps the close action', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ documents: [documentRow] }), { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<InvoiceCenter initData="telegram-init-data" onClose={vi.fn()} onCreate={vi.fn()} onEdit={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
    await user.click(await screen.findByRole('button', { name: /DEV-TEST-42/i }))
    expect(screen.queryByRole('button', { name: 'Retour aux archives' })).not.toBeInTheDocument()
    expect(screen.getByTestId('pdf-viewer')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Fermer' }))
    expect(await screen.findByRole('heading', { name: 'Mes devis' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /DEV-TEST-42/i })).toBeInTheDocument()
  })

  it('returns from the PDF detail to the archive using the native host back handler', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ documents: [documentRow] }), { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    let back: () => void = () => undefined
    const user = userEvent.setup()
    render(<InvoiceCenter initData="telegram-init-data" onClose={vi.fn()} onCreate={vi.fn()} onEdit={vi.fn()} onBackReady={handler => { back = handler }} />)
    await user.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
    await user.click(await screen.findByRole('button', { name: /DEV-TEST-42/i }))
    expect(screen.getByTestId('pdf-viewer')).toBeInTheDocument()
    act(() => back())
    expect(screen.queryByTestId('pdf-viewer')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retour aux archives' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /DEV-TEST-42/i })).toBeInTheDocument()
  })

  it('shows the invoice action from a quote preview and passes the selected quote', async () => {
    const onCreateFromQuote = vi.fn()
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ documents: [documentRow] }), { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<InvoiceCenter initData="telegram-init-data" onClose={vi.fn()} onCreate={vi.fn()} onEdit={vi.fn()} onCreateFromQuote={onCreateFromQuote} />)
    await user.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
    await user.click(await screen.findByRole('button', { name: /DEV-TEST-42/i }))
    await user.click(await screen.findByRole('button', { name: /générer la facture/i }))
    expect(onCreateFromQuote).toHaveBeenCalledWith(expect.objectContaining(documentRow))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('cancels a document with an Admin reason and keeps the row visible', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith('/api/documents?')) return Promise.resolve(new Response(JSON.stringify({ documents: [documentRow] }), { status: 200 }))
      if (String(input) === '/api/documents/42' && init?.method === 'POST') return Promise.resolve(new Response(JSON.stringify({ status: 'annule' }), { status: 200 }))
      throw new Error(`unexpected request: ${String(input)}`)
    }) as unknown as typeof fetch
    const user = await openArchive(fetchMock, { staffRole: 'admin' })
    fireEvent.contextMenu(screen.getByRole('button', { name: /DEV-TEST-42/i }))
    await user.click(await screen.findByRole('button', { name: /annuler le document/i }))
    const cancelReason = screen.getByRole('textbox', { name: /motif d’annulation/i })
    const cancelLabel = screen.getByText('Motif', { selector: 'label' })
    expect(cancelLabel).toHaveAttribute('for', 'document-cancel-reason')
    expect(cancelLabel.nextElementSibling).toBe(cancelReason)
    expect(cancelReason).toHaveClass('cancel-reason-input')
    expect(screen.getByRole('heading', { name: /annuler le document/i }).closest('section')).toHaveClass('cancel-confirm-sheet')
    await user.type(cancelReason, 'Erreur de saisie')
    await user.click(screen.getByRole('button', { name: /valider l’annulation/i }))
    expect(fetchMock).toHaveBeenCalledWith('/api/documents/42', expect.objectContaining({ method: 'POST' }))
    expect(await screen.findByRole('button', { name: /DEV-TEST-42/i })).toHaveClass('invoice-row-cancelled')
  })

  it('cancels an invoice using its typed reason and shows a floating success notice', async () => {
    const invoice = { ...documentRow, type_document: 'document_facture', numero: 'FAC-TEST-42' }
    const creditNote = { ...documentRow, id: 99, type_document: 'avoir', numero: 'AVO-TEST-99', notes: JSON.stringify({ invoice_id: 42, items: [{ designation: 'Avoir FAC-TEST-42' }] }) }
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith('/api/documents?')) {
        const kind = new URL(url, 'https://local').searchParams.get('document_type')
        return Promise.resolve(new Response(JSON.stringify({ documents: kind === 'facture' ? [invoice] : kind === 'avoir' ? [creditNote] : [documentRow] }), { status: 200 }))
      }
      if (url === '/api/documents/42/credit-note' && init?.method === 'POST') return Promise.resolve(new Response(JSON.stringify({ credit_note: { number: 'AVO-TEST-99' } }), { status: 200 }))
      throw new Error(`unexpected request: ${url}`)
    }) as unknown as typeof fetch
    const user = userEvent.setup()
    renderArchive(fetchMock, 'admin')
    await user.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
    await user.click(screen.getByRole('button', { name: 'Mes factures' }))
    fireEvent.contextMenu(await screen.findByRole('button', { name: /FAC-TEST-42/i }))
    await user.click(await screen.findByRole('button', { name: /annuler le document/i }))
    await user.type(screen.getByRole('textbox', { name: /motif d’annulation/i }), 'Stop')
    await user.click(screen.getByRole('button', { name: /valider l’annulation/i }))

    expect(fetchMock).toHaveBeenCalledWith('/api/documents/42/credit-note', expect.objectContaining({ method: 'POST', body: JSON.stringify({ invoice_id: 42, reason: 'Stop' }) }))
    expect(screen.queryByRole('heading', { name: /annuler le document/i })).not.toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Mes avoirs' })).toBeInTheDocument()
    expect(await screen.findByRole('status')).toHaveTextContent(/Facture annulée.*AVO-TEST-99/)
    expect(screen.getByRole('status')).toHaveClass('invoice-floating-notice')
  })

  it('reverses an issued credit note with a positive invoice', async () => {
    const note = { ...documentRow, id: 55, type_document: 'avoir', numero: 'AV-TEST-55', statut: 'emis', montant: -50000 }
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith('/api/documents?')) {
        const kind = new URL(url, 'https://local').searchParams.get('document_type')
        return Promise.resolve(new Response(JSON.stringify({ documents: kind === 'avoir' ? [note] : [] }), { status: 200 }))
      }
      if (url === '/api/documents/55/credit-note-reversal' && init?.method === 'POST') return Promise.resolve(new Response(JSON.stringify({ invoice: { number: 'FAC-TEST-56' } }), { status: 200 }))
      throw new Error(`unexpected request: ${url}`)
    }) as unknown as typeof fetch
    const user = userEvent.setup()
    renderArchive(fetchMock, 'admin')
    await user.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
    await user.click(screen.getByRole('button', { name: 'Mes avoirs' }))
    fireEvent.contextMenu(await screen.findByRole('button', { name: /AV-TEST-55/i }))
    await user.click(await screen.findByRole('button', { name: /annuler l’avoir/i }))
    await user.type(screen.getByRole('textbox', { name: /motif d’annulation/i }), 'Erreur corrigée')
    await user.click(screen.getByRole('button', { name: /valider l’annulation/i }))
    expect(fetchMock).toHaveBeenCalledWith('/api/documents/55/credit-note-reversal', expect.objectContaining({ method: 'POST', body: JSON.stringify({ credit_note_id: 55, reason: 'Erreur corrigée' }) }))
    expect(await screen.findByRole('status')).toHaveTextContent(/facture FAC-TEST-56 a été créée/i)
  })


  it('shows a failed credit-note response as a floating notice without claiming success', async () => {
    const invoice = { ...documentRow, type_document: 'document_facture', numero: 'FAC-TEST-42' }
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith('/api/documents?')) return Promise.resolve(new Response(JSON.stringify({ documents: [invoice] }), { status: 200 }))
      if (url === '/api/documents/42/credit-note' && init?.method === 'POST') return Promise.resolve(new Response(JSON.stringify({ error: 'Saisis un motif valide (250 caractères maximum).' }), { status: 400 }))
      throw new Error(`unexpected request: ${url}`)
    }) as unknown as typeof fetch
    const user = userEvent.setup()
    renderArchive(fetchMock, 'admin')
    await user.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
    await user.click(screen.getByRole('button', { name: 'Mes factures' }))
    fireEvent.contextMenu(await screen.findByRole('button', { name: /FAC-TEST-42/i }))
    await user.click(await screen.findByRole('button', { name: /annuler le document/i }))
    await user.type(screen.getByRole('textbox', { name: /motif d’annulation/i }), 'Stop')
    await user.click(screen.getByRole('button', { name: /valider l’annulation/i }))

    expect(await screen.findByRole('alert')).toHaveClass('invoice-floating-notice')
    expect(screen.getByRole('alert')).toHaveTextContent('Saisis un motif valide')
    expect(screen.getByRole('heading', { name: /annuler le document/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /valider l’annulation/i })).toBeEnabled()
    expect(screen.queryByText(/Facture annulée/)).not.toBeInTheDocument()
  })
  it.each([['Mes devis', 'Aucun devis généré.'], ['Mes factures', 'Aucune facture générée.'], ['Mes avoirs', 'Aucun avoir généré.']])('uses the correct empty-state grammar for %s', async (tab, message) => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ documents: [] }), { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<InvoiceCenter initData="telegram-init-data" onClose={vi.fn()} onCreate={vi.fn()} onEdit={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /voir mes devis et factures/i }))
    await user.click(screen.getByRole('button', { name: tab }))
    expect(await screen.findByText(message)).toBeInTheDocument()
  })

  it('does not offer cancellation to an operator', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ documents: [documentRow] }), { status: 200 }))) as unknown as typeof fetch
    const user = await openArchive(fetchMock, { staffRole: 'operator' })
    fireEvent.contextMenu(screen.getByRole('button', { name: /DEV-TEST-42/i }))
    const action = await screen.findByRole('button', { name: /annuler le document/i })
    expect(action).toBeDisabled()
    expect(user).toBeTruthy()
  })
})
