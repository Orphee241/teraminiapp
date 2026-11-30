import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TeraDocCenter from './TeraDocCenter'
import { pickPdfFile, savePdf } from '../../lib/document-download'

vi.mock('./PdfViewer', () => ({ default: ({ title, pdfData, hideDownload, mobileAction }: { title: string; pdfData?: Uint8Array; hideDownload?: boolean; mobileAction?: React.ReactNode }) => <div aria-label={title} data-testid="pdf-preview" data-byte-count={pdfData?.byteLength || 0}>{mobileAction}{!hideDownload && <button type="button" aria-label="Télécharger le document">Télécharger le document</button>}</div> }))
vi.mock('../../lib/document-download', () => ({ pickPdfFile: vi.fn(async () => null), savePdf: vi.fn(async () => 'download') }))

const pdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])
afterEach(() => { delete (window as Window & { Telegram?: unknown }).Telegram; vi.unstubAllGlobals(); vi.clearAllMocks() })

describe('TeraDoc A4 live preview and download', () => {
  it('labels the editor back action as returning to the TeraDoc catalogue', () => {
    render(<TeraDocCenter initData="telegram-init-data" onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Retour à TeraDoc' })).toBeInTheDocument()
  })

  it('downloads the exact server-rendered PDF from the preview, not a separate form action', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(pdfBytes, { status: 200, headers: { 'content-type': 'application/pdf' } })))
    render(<TeraDocCenter initData="telegram-init-data" onClose={vi.fn()} />)
    const preview = screen.getByLabelText('Prévisualisation du CV')
    const download = screen.getByRole('button', { name: 'Télécharger le CV' })
    expect(preview).toContainElement(download)
    expect(download).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Télécharger le PDF' })).not.toBeInTheDocument()

    const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(new RegExp(label === 'Poste' ? '^Poste$' : label, 'i')), { target: { value } })
    fireEvent.change(screen.getByPlaceholderText('Ex. Aline Mba'), { target: { value: 'Aline Mba' } })
    fill('Titre professionnel', 'Responsable administrative')
    fill('Email', 'aline@example.com')
    fill('Téléphone', '+241 06000000')
    fill('Ville / pays', 'Libreville')
    fill('Résumé professionnel', 'Professionnelle expérimentée.')
    fill('Poste', 'Responsable')
    fill('Entreprise', 'Entreprise Test')
    fill('Date de début', '2021-01')
    fill('Description', 'Coordination des opérations.')
    fill('Diplôme / formation', 'Licence')
    fill('Établissement', 'Université Test')
    fill('Compétences', 'Organisation, Excel')

    await waitFor(() => expect(screen.getByTestId('pdf-preview')).toHaveAttribute('data-byte-count', String(pdfBytes.byteLength)), { timeout: 3000 })
    const readyDownload = screen.getByRole('button', { name: 'Télécharger le CV' })
    expect(readyDownload).toBeEnabled()
    fireEvent.click(readyDownload)
    await waitFor(() => expect(savePdf).toHaveBeenCalledTimes(1))
    expect(savePdf).toHaveBeenCalledWith(expect.any(ArrayBuffer), 'teradoc-cv.pdf', null)
  })

  it('uses Telegram native download after saving the exact current CV and obtaining a signed URL', async () => {
    const downloadFile = vi.fn()
    Object.defineProperty(window, 'Telegram', { configurable: true, value: { WebApp: { downloadFile } } })
    const documentId = '11111111-1111-4111-8111-111111111111'
    const fetchMock = vi.fn((input: RequestInfo | URL, options?: RequestInit) => {
      if (String(input) === '/api/teradoc/cv/preview') return Promise.resolve(new Response(pdfBytes, { status: 200, headers: { 'content-type': 'application/pdf' } }))
      if (String(input) === '/api/teradoc/cv' && options?.method === 'POST') return Promise.resolve(new Response(JSON.stringify({ document: { id: documentId } }), { status: 201 }))
      if (String(input) === `/api/teradoc/cv/${documentId}/pdf` && options?.method === 'POST') return Promise.resolve(new Response(JSON.stringify({ url: `${window.location.origin}/api/teradoc/cv/${documentId}/pdf?owner_telegram_id=123456789&download_ticket=1234567890.${'a'.repeat(64)}` }), { status: 200 }))
      throw new Error(`unexpected request: ${String(input)}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<TeraDocCenter initData="telegram-init-data" onClose={vi.fn()} />)

    const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(new RegExp(label === 'Poste' ? '^Poste$' : label, 'i')), { target: { value } })
    fireEvent.change(screen.getByPlaceholderText('Ex. Aline Mba'), { target: { value: 'Aline Mba' } })
    fill('Titre professionnel', 'Responsable administrative'); fill('Email', 'aline@example.com'); fill('Téléphone', '+241 06000000'); fill('Ville / pays', 'Libreville'); fill('Résumé professionnel', 'Professionnelle expérimentée.')
    fill('Poste', 'Responsable'); fill('Entreprise', 'Entreprise Test'); fill('Date de début', '2021-01'); fill('Description', 'Coordination des opérations.'); fill('Diplôme / formation', 'Licence'); fill('Établissement', 'Université Test'); fill('Compétences', 'Organisation, Excel')
    await waitFor(() => expect(screen.getByTestId('pdf-preview')).toHaveAttribute('data-byte-count', String(pdfBytes.byteLength)), { timeout: 3000 })
    expect(screen.queryByRole('button', { name: 'Télécharger le document' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Télécharger le CV' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    await waitFor(() => expect(downloadFile).toHaveBeenCalledOnce())
    expect(fetchMock).toHaveBeenCalledWith('/api/teradoc/cv', expect.objectContaining({ method: 'POST' }))
    expect(fetchMock).toHaveBeenCalledWith(`/api/teradoc/cv/${documentId}/pdf`, expect.objectContaining({ method: 'POST' }))
    expect(downloadFile.mock.calls[0][0].url).toContain(`/api/teradoc/cv/${documentId}/pdf?`)
    expect(downloadFile.mock.calls[0][0].file_name).toBe('CV-Aline-Mba.pdf')
    expect(savePdf).not.toHaveBeenCalled()
  })

  it('keeps one download action attached to the live PDF preview', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(pdfBytes, { status: 200, headers: { 'content-type': 'application/pdf' } })))
    render(<TeraDocCenter initData="telegram-init-data" onClose={vi.fn()} />)

    const preview = screen.getByLabelText('Prévisualisation du CV')
    const stage = preview.querySelector('.teradoc-preview-stage')
    const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(new RegExp(label === 'Poste' ? '^Poste$' : label, 'i')), { target: { value } })
    fireEvent.change(screen.getByPlaceholderText('Ex. Aline Mba'), { target: { value: 'Aline Mba' } })
    fill('Titre professionnel', 'Responsable administrative'); fill('Email', 'aline@example.com'); fill('Téléphone', '+241 06000000'); fill('Ville / pays', 'Libreville'); fill('Résumé professionnel', 'Professionnelle expérimentée.')
    fill('Poste', 'Responsable'); fill('Entreprise', 'Entreprise Test'); fill('Date de début', '2021-01'); fill('Description', 'Coordination des opérations.'); fill('Diplôme / formation', 'Licence'); fill('Établissement', 'Université Test'); fill('Compétences', 'Organisation, Excel')
    const previewPdf = await screen.findByTestId('pdf-preview', {}, { timeout: 3000 })
    const telegramDownload = screen.getByRole('button', { name: 'Télécharger le CV' })
    expect(stage).toBeInTheDocument()
    expect(previewPdf).toContainElement(telegramDownload)
    expect(screen.queryByRole('button', { name: 'Télécharger le document' })).not.toBeInTheDocument()
  })

  it('regenerates the preview when an edited optional experience changes the payload', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, options?: RequestInit) => Promise.resolve(new Response(pdfBytes, { status: 200, headers: { 'content-type': 'application/pdf' } })))
    vi.stubGlobal('fetch', fetchMock)
    render(<TeraDocCenter initData="telegram-init-data" onClose={vi.fn()} />)

    const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(new RegExp(label === 'Poste' ? '^Poste$' : label, 'i')), { target: { value } })
    fireEvent.change(screen.getByPlaceholderText('Ex. Aline Mba'), { target: { value: 'Aline Mba' } })
    fill('Titre professionnel', 'Responsable administrative'); fill('Email', 'aline@example.com'); fill('Téléphone', '+241 06000000'); fill('Ville / pays', 'Libreville'); fill('Résumé professionnel', 'Professionnelle expérimentée.')
    fill('Poste', 'Responsable'); fill('Entreprise', 'Entreprise Test'); fill('Date de début', '2021-01'); fill('Description', 'Coordination des opérations.')
    fill('Diplôme / formation', 'Licence'); fill('Établissement', 'Université Test'); fill('Compétences', 'Organisation, Excel')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), { timeout: 3000 })

    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    fireEvent.click(screen.getByRole('button', { name: /\+ ajouter une expérience/i }))
    fireEvent.change(screen.getAllByLabelText(/^Poste$/)[1], { target: { value: 'Consultante' } })
    fireEvent.change(screen.getAllByLabelText(/^Entreprise$/)[1], { target: { value: 'Nouvelle société' } })
    fireEvent.change(screen.getAllByLabelText(/Date de début/)[1], { target: { value: '2022-02' } })
    fireEvent.change(screen.getAllByLabelText(/^Description$/)[1], { target: { value: 'Nouvelle expérience.' } })

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2), { timeout: 3000 })
    const secondRequest = fetchMock.mock.calls[1]?.[0]
    expect(secondRequest).toBe('/api/teradoc/cv/preview')
    const options = fetchMock.mock.calls[1]?.[1] as RequestInit
    const previewPayload = JSON.parse(String(options.body))
    expect(previewPayload.experience).toHaveLength(2)
    expect(previewPayload.experience[0].endDate).toBeUndefined()
    expect(previewPayload.experience[1].endDate).toBeUndefined()
    expect(await screen.findByTestId('pdf-preview')).toHaveAttribute('data-byte-count', String(pdfBytes.byteLength))
  })

  it('keeps the blank end date as optional in preview and draft payloads', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, options?: RequestInit) => {
      if (String(input) === '/api/teradoc/cv/preview') return Promise.resolve(new Response(pdfBytes, { status: 200, headers: { 'content-type': 'application/pdf' } }))
      return Promise.resolve(new Response(JSON.stringify({ document: { id: 'cv-new' } }), { status: 201 }))
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<TeraDocCenter initData="telegram-init-data" onClose={vi.fn()} />)
    const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(new RegExp(label === 'Poste' ? '^Poste$' : label, 'i')), { target: { value } })
    fireEvent.change(screen.getByPlaceholderText('Ex. Aline Mba'), { target: { value: 'Aline Mba' } })
    fill('Titre professionnel', 'Responsable administrative'); fill('Email', 'aline@example.com'); fill('Téléphone', '+241 06000000'); fill('Ville / pays', 'Libreville'); fill('Résumé professionnel', 'Professionnelle expérimentée.')
    fill('Poste', 'Responsable'); fill('Entreprise', 'Entreprise Test'); fill('Date de début', '2021-01'); fill('Description', 'Coordination des opérations.')
    fill('Diplôme / formation', 'Licence'); fill('Établissement', 'Université Test'); fill('Compétences', 'Organisation, Excel')
    await waitFor(() => expect(screen.getByTestId('pdf-preview')).toBeInTheDocument(), { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer le brouillon/i }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teradoc/cv', expect.objectContaining({ method: 'POST' })))
    const saveCall = fetchMock.mock.calls.find(([url]) => String(url) === '/api/teradoc/cv' && fetchMock.mock.calls.some(([, init]) => init?.method === 'POST'))
    const saveOptions = saveCall?.[1] as RequestInit
    expect(JSON.parse(String(saveOptions.body)).experience[0].endDate).toBeUndefined()
  })

  it('sends the cleaned skills list the client validator approved', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, options?: RequestInit) => Promise.resolve(new Response(pdfBytes, { status: 200, headers: { 'content-type': 'application/pdf' } })))
    vi.stubGlobal('fetch', fetchMock)
    render(<TeraDocCenter initData="telegram-init-data" onClose={vi.fn()} />)
    const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(new RegExp(label === 'Poste' ? '^Poste$' : label, 'i')), { target: { value } })
    fireEvent.change(screen.getByPlaceholderText('Ex. Aline Mba'), { target: { value: 'Aline Mba' } })
    fill('Titre professionnel', 'Responsable administrative'); fill('Email', 'aline@example.com'); fill('Téléphone', '+241 06000000'); fill('Ville / pays', 'Libreville'); fill('Résumé professionnel', 'Professionnelle expérimentée.')
    fill('Poste', 'Responsable'); fill('Entreprise', 'Entreprise Test'); fill('Date de début', '2021-01'); fill('Description', 'Coordination des opérations.')
    fill('Diplôme / formation', 'Licence'); fill('Établissement', 'Université Test'); fill('Compétences', 'Excel, , ')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), { timeout: 3000 })
    const call = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect(JSON.parse(String(call.body)).skills).toEqual(['Excel'])
  })
})
