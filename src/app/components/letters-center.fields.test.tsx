import fs from 'node:fs'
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

describe('Lettres Teradoc — bouton pleine largeur et notifications en bas à droite', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('place le bouton d’enregistrement sur toute la largeur en bas du formulaire', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: /Demande de stage/i }))
    const button = screen.getByRole('button', { name: /Enregistrer la lettre/i })
    const actions = button.closest('.teradoc-actions')
    expect(actions?.classList.contains('teradoc-actions--full')).toBe(true)
    const css = fs.readFileSync('/opt/data/workspace/teraminiapp-b2/src/app/globals.css', 'utf8')
    expect(css).toMatch(/\.teradoc-actions--full\s*\{\s*grid-template-columns:\s*minmax\(0,1fr\)/)
    expect(css).toMatch(/\.teradoc-actions \.primary-button[^}]*width:100%/)
  })

  it('affiche le succès et l’erreur comme un toast (position fixe en bas à droite), pas dans le formulaire', async () => {
    const { fetchMock } = setup()
    fireEvent.click(screen.getByRole('button', { name: /Demande de stage/i }))
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer la lettre/i }))
    await waitFor(() => expect(fetchMock.mock.calls.some(call => String(call[0]) === '/api/teradoc/letters')).toBe(true))
    const toast = await screen.findByText('Lettre enregistrée.')
    expect(toast.classList.contains('toast')).toBe(true)
    expect(toast.classList.contains('notification-surface')).toBe(true)
    expect(toast.closest('.teradoc-form-card')).toBeNull()
    expect(toast.closest('.teradoc-actions')).toBeNull()

    // Erreur serveur : même surface toast.
    fetchMock.mockImplementationOnce(() => Promise.resolve(new Response(JSON.stringify({ error: 'Lettre refusée.' }), { status: 400, headers: { 'content-type': 'application/json' } })))
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer la lettre/i }))
    const error = await screen.findByText('Lettre refusée.')
    expect(error.classList.contains('toast')).toBe(true)
    expect(error.getAttribute('role')).toBe('alert')

    const css = fs.readFileSync('/opt/data/workspace/teraminiapp-b2/src/app/globals.css', 'utf8')
    expect(css).toMatch(/\.toast\s*\{[^}]*position:\s*fixed[^}]*right:\s*16px[^}]*bottom:\s*\d+px[^}]*left:\s*auto/)
  })
})

describe('Formulaire de lettre — ligne lieu et date', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('propose un champ « Lieu et date » modifiable (au lieu d’une simple ville) et transmet sa valeur', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { previews } = setup()
    fireEvent.click(screen.getByRole('button', { name: /Demande de stage/i }))
    const placeDate = screen.getByLabelText('Lieu et date') as HTMLInputElement
    // Prérempli avec la ligne du modèle officiel (lieu + date), modifiable en entier.
    expect(placeDate.value).toMatch(/^(.* )?le \d{2}\/\d{2}\/\d{4}$/)
    fireEvent.change(placeDate, { target: { value: 'Libreville, le 03 janvier 2027' } })
    await vi.advanceTimersByTimeAsync(600)
    await waitFor(() => expect(previews.length).toBeGreaterThan(0))
    expect(previews[previews.length - 1].placeDate).toBe('Libreville, le 03 janvier 2027')
  })
})

describe('Modèles de lettres officiels préremplis', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it.each([
    ['Lettre de motivation', 'Jean Luc\nDIPANDA ', 'A Monsieur le Ministre de la Digitalisation, de l’innovation'],
    ['Demande d’emploi', 'NZIENGUI AKOUMBOU \nGlen Orphée ', 'A Monsieur le Directeur Général de la Fonction Publique'],
    ['Demande de stage', 'Jean Luc DIPANDA \nEssassa', 'A Monsieur le Directeur Général de IBM Group'],
    ['Lettre de plainte', 'DIPANDA \nJean Luc', 'A Monsieur le Commandant de la brigade de Ntoum'],
  ])('« %s » reprend la lettre enregistrée telle qu’elle (expéditeur, destinataire, lieu et date, corps, signature)', (name, senderPrefix, recipient) => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }))
    expect((screen.getByLabelText('Expéditeur') as HTMLTextAreaElement).value).toContain(senderPrefix.split('\n')[0])
    expect((screen.getByLabelText('Destinataire') as HTMLTextAreaElement).value.trim()).toContain(recipient)
    expect((screen.getByLabelText('Lieu et date') as HTMLInputElement).value).toBe('Ntoum le 22/12/2026')
    expect((screen.getByLabelText('Nom de signature') as HTMLTextAreaElement).value.trim().length).toBeGreaterThan(3)
    expect((screen.getByLabelText('Corps de la lettre') as HTMLTextAreaElement).value.length).toBeGreaterThan(400)
  })
})
