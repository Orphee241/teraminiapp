import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import TeradocCenter from './TeradocCenter'

vi.mock('./PdfViewer', () => ({ default: () => <div data-testid="pdf-viewer" /> }))

const payload = {
  templateId: 'essential', fullName: 'Aline Mba', headline: 'Responsable administrative', email: 'aline@example.com', phone: '+241 06000000', location: 'Libreville', summary: 'Profil professionnel.',
  experience: [{ role: 'Responsable', company: 'Entreprise Test', startDate: '2021-01', description: 'Coordination.' }],
  education: [{ degree: 'Licence', institution: 'Université Test' }], skills: ['Excel'], languages: [], certifications: [],
}

describe('Teradoc CV required stars', () => {
  it('garde l’étoile rouge sur la même ligne que le libellé (un seul élément flex dans le label)', () => {
    vi.stubGlobal('fetch', vi.fn())
    const { container } = render(<TeradocCenter initData="init-data" onClose={() => undefined} />)
    const stars = container.querySelectorAll('.teradoc-form-card .required-mark')
    expect(stars.length).toBeGreaterThanOrEqual(8)
    for (const star of Array.from(stars)) {
      const wrapper = star.parentElement
      expect(wrapper?.classList.contains('teradoc-label-text')).toBe(true)
      const label = wrapper?.closest('label')
      // Le label (flex colonne) ne contient que le libellé (span) et le champ : l'étoile n'est pas un élément flex séparé.
      const directChildren = Array.from(label?.children || [])
      expect(directChildren.filter(child => child.classList.contains('required-mark'))).toHaveLength(0)
      expect(directChildren[0]).toBe(wrapper)
    }
  })
})

describe('Teradoc CV draft lifecycle', () => {
  it('renders the phone field as a numeric telephone input with an explicit validation pattern', () => {
    vi.stubGlobal('fetch', vi.fn())
    render(<TeradocCenter initData="init-data" onClose={() => undefined} />)
    const phone = screen.getByLabelText(/Téléphone \*/)
    expect(phone).toHaveAttribute('type', 'tel')
    expect(phone).toHaveAttribute('inputMode', 'tel')
    expect(phone).toHaveAttribute('pattern', '[+]?[0-9][0-9 ()-]{6,24}')
  })

  it('shows server validation failures as red notices and highlights the invalid email', async () => {
    const error = { error: 'L’adresse e-mail est invalide.', fieldErrors: { email: 'Renseignez une adresse e-mail valide.' } }
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/teradoc/cv/preview' && String(init?.body).includes('"email":"a@b.c"')) return Promise.resolve(new Response(JSON.stringify(error), { status: 400 }))
      return Promise.resolve(new Response('{}', { status: 200, headers: { 'content-type': 'application/pdf' } }))
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<TeradocCenter initData="init-data" onClose={() => undefined} />)
    for (const [label, value] of [['Nom complet', 'Aline Mba'], ['Titre professionnel', 'Responsable'], ['Email', 'a@b.c'], ['Téléphone', '+241 06000000'], ['Ville / pays', 'Libreville'], ['Résumé', 'Profil'], ['Poste', 'Responsable'], ['Entreprise', 'Entreprise'], ['Description', 'Coordination'], ['Diplôme / formation', 'Licence'], ['Compétences', 'Excel']]) {
      fireEvent.change(screen.getByLabelText(new RegExp(label === 'Poste' ? '^Poste$' : label)), { target: { value } })
    }
    fireEvent.change(screen.getByLabelText(/Date de début/), { target: { value: '2021-01' } })
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    expect(await screen.findByText(error.error)).toHaveClass('error')
    expect(screen.getByLabelText(/Email \*/)).toHaveAttribute('aria-invalid', 'true')
  })

  it('uses a compact native template select that updates the selected model', () => {
    vi.stubGlobal('fetch', vi.fn())
    render(<TeradocCenter initData="init-data" onClose={() => undefined} />)
    const select = screen.getByLabelText(/modèle de CV/i)
    expect(select).toHaveValue('essential')
    expect(select).toHaveAttribute('data-compact', 'true')
    expect(select).toHaveClass('teradoc-model-select')
    expect(Array.from(select.querySelectorAll('option')).map(option => option.textContent)).toEqual(['Modèle 1', 'Modèle 2', 'Modèle 3'])
    fireEvent.change(select, { target: { value: 'editorial' } })
    expect(select).toHaveValue('editorial')
    expect(screen.getAllByText(/Modèle\s*2/).length).toBeGreaterThan(0)
  })

  it('restores the current form step and unfinished entries after a Mini App refresh', async () => {
    window.sessionStorage.clear()
    const initData = `auth_date=123&user=${encodeURIComponent(JSON.stringify({ id: 993311 }))}&hash=form-session`
    vi.stubGlobal('fetch', vi.fn())
    const first = render(<TeradocCenter initData={initData} onClose={() => undefined} />)
    await waitFor(() => expect(window.sessionStorage.length).toBeGreaterThan(0))
    for (const [label, value] of [['Nom complet', 'Aline Mba'], ['Titre professionnel', 'Responsable'], ['Email', 'aline@example.com'], ['Téléphone', '+241 06000000'], ['Ville / pays', 'Libreville'], ['Résumé', 'Profil professionnel.']]) {
      fireEvent.change(screen.getByLabelText(new RegExp(label)), { target: { value } })
    }
    fireEvent.change(screen.getByLabelText(/^Date de naissance/), { target: { value: '1990-04-12' } })
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    expect(screen.getByRole('heading', { name: /expériences professionnelles/i })).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('Lecture, randonnée, bénévolat'), { target: { value: 'Lecture, Randonnée' } })
    fireEvent.click(screen.getByRole('button', { name: /Ajouter une langue/i }))
    fireEvent.change(screen.getByLabelText(/^Langue 1$/), { target: { value: 'Français' } })
    fireEvent.change(screen.getByLabelText(/^Niveau 1$/), { target: { value: 'Courant' } })

    first.unmount()
    const restored = render(<TeradocCenter initData={initData} onClose={() => undefined} />)
    expect(await screen.findByRole('heading', { name: /expériences professionnelles/i })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Lecture, randonnée, bénévolat')).toHaveValue('Lecture, Randonnée')
    expect(screen.getByLabelText(/^Langue 1$/)).toHaveValue('Français')
    expect(screen.getByLabelText(/^Niveau 1$/)).toHaveValue('Courant')
    expect(restored.container.querySelector('[data-teradoc-step="0"] input[type="date"]')).toHaveValue('1990-04-12')
    const initial = screen.getByLabelText(/^Poste$/)
    expect(initial).toHaveValue('')
    fireEvent.change(initial, { target: { value: 'Chef de projet' } })
    fireEvent.change(screen.getByLabelText(/^Entreprise$/), { target: { value: 'Société Exemple' } })

    restored.unmount()
    const second = render(<TeradocCenter initData={initData} onClose={() => undefined} />)
    await waitFor(() => expect(second.container.querySelector('[data-teradoc-step="1"] input')).toHaveValue('Chef de projet'))
    expect(second.container.querySelector('[aria-current="step"]')).toHaveTextContent('Expériences professionnelles')
    expect(second.container.querySelectorAll('[data-teradoc-step="1"] input')[1]).toHaveValue('Société Exemple')
    expect(second.container.querySelectorAll('input[placeholder="Ex. Aline Mba"]')).toHaveLength(1)
    expect(second.container.querySelector('input[placeholder="Ex. Aline Mba"]')).toHaveValue('Aline Mba')
  })

  it('offers an optional month-based end date and labels an ongoing role', () => {
    vi.stubGlobal('fetch', vi.fn())
    render(<TeradocCenter initData="init-data" onClose={() => undefined} />)
    for (const [label, value] of [['Nom complet', 'Aline Mba'], ['Titre professionnel', 'Responsable'], ['Email', 'aline@example.com'], ['Téléphone', '+241 06000000'], ['Ville / pays', 'Libreville'], ['Résumé', 'Profil professionnel.']]) {
      fireEvent.change(screen.getByLabelText(new RegExp(label)), { target: { value } })
    }
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    const endDate = screen.getByLabelText(/Date de fin/i)
    expect(endDate).toHaveAttribute('type', 'month')
    expect(endDate).not.toBeRequired()
    expect(screen.getByText(/laissez vide si vous occupez encore ce poste/i)).toBeInTheDocument()
    const dateFields = endDate.closest('.teradoc-date-fields')
    expect(dateFields).toBeInTheDocument()
    expect(screen.getByLabelText(/Date de début/i).closest('.teradoc-date-fields')).toBe(dateFields)
  })

  it('adds and removes repeatable experience and education entries', () => {
    vi.stubGlobal('fetch', vi.fn())
    render(<TeradocCenter initData="init-data" onClose={() => undefined} />)
    for (const [label, value] of [['Nom complet', 'Aline Mba'], ['Titre professionnel', 'Responsable'], ['Email', 'aline@example.com'], ['Téléphone', '+241 06000000'], ['Ville / pays', 'Libreville'], ['Résumé', 'Profil']]) {
      fireEvent.change(screen.getByLabelText(new RegExp(label)), { target: { value } })
    }
    fireEvent.click(screen.getByRole('button', { name: /Étape suivante/ }))
    fireEvent.click(screen.getByRole('button', { name: /Ajouter une expérience/ }))
    expect(screen.getByRole('button', { name: /Supprimer expérience 2/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Supprimer expérience 2/i }))
    expect(screen.queryByRole('button', { name: /Supprimer expérience 2/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /3 Formation et compétences/ }))
    const addEducation = screen.getByText('+ Ajouter une formation')
    expect(addEducation).toBeInTheDocument()
    fireEvent.click(addEducation)
    expect(screen.getByText('Formation 2')).toBeInTheDocument()
  })
  it('loads an existing payload and updates it with PUT', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ document: { id: 'cv-1', payload } }) })
      .mockResolvedValue({ ok: true, headers: new Headers({ 'content-type': 'application/pdf' }), arrayBuffer: async () => new TextEncoder().encode('%PDF-1.7').buffer, json: async () => ({ document: { id: 'cv-1' } }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<TeradocCenter initData="init-data" onClose={() => undefined} documentId="cv-1" />)
    expect(await screen.findByDisplayValue('Aline Mba')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer le brouillon/i }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teradoc/cv/cv-1', expect.objectContaining({ method: 'PUT' })))
  })

  it('guides the user through accessible steps and blocks advancement on invalid fields', async () => {
    vi.stubGlobal('fetch', vi.fn())
    render(<TeradocCenter initData="init-data" onClose={() => undefined} />)

    expect(screen.getByRole('navigation', { name: /étapes du CV/i })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /informations personnelles/i })).toBeInTheDocument()
    expect(screen.getByLabelText(/Nom complet/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /Poste/ })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    await waitFor(() => expect(screen.getByLabelText(/Nom complet/)).toHaveFocus())
    expect(screen.getByText(/Renseignez votre nom complet/i)).toBeInTheDocument()

    for (const [label, value] of [['Nom complet', 'Aline Mba'], ['Titre professionnel', 'Responsable'], ['Email', 'aline@example.com'], ['Téléphone', '+241 06000000'], ['Ville / pays', 'Libreville'], ['Résumé', 'Profil professionnel.']]) {
      fireEvent.change(screen.getByLabelText(new RegExp(label)), { target: { value } })
    }
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    expect(screen.getByRole('heading', { name: /expériences professionnelles/i })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /Nom complet/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /étape précédente/i }))
    expect(screen.getByDisplayValue('Aline Mba')).toBeInTheDocument()
  })

  it('keeps navigation controls as equal-width siblings for mobile and desktop layouts', () => {
    vi.stubGlobal('fetch', vi.fn())
    render(<TeradocCenter initData="init-data" onClose={() => undefined} />)
    const actions = document.querySelector('.teradoc-actions')
    expect(actions).toBeInTheDocument()
    const previous = screen.getByRole('button', { name: /étape précédente/i })
    const next = screen.getByRole('button', { name: /étape suivante/i })
    expect(previous.parentElement).toBe(actions)
    expect(next.parentElement).toBe(actions)
    expect(previous).toHaveClass('teradoc-previous')
    expect(next).toHaveClass('primary-button')
  })
  it('creates a new draft with POST when no document id exists', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ document: { id: 'cv-new' } }) })
    const onDocumentSaved = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<TeradocCenter initData="init-data" onClose={() => undefined} onDocumentSaved={onDocumentSaved} />)
    for (const [label, value] of [['Nom complet', 'Aline Mba'], ['Titre professionnel', 'Responsable'], ['Email', 'aline@example.com'], ['Téléphone', '+241 06000000'], ['Ville / pays', 'Libreville'], ['Résumé', 'Profil professionnel.'], ['Poste', 'Responsable'], ['Entreprise', 'Entreprise Test'], ['Description', 'Coordination.'], ['Diplôme / formation', 'Licence'], ['Établissement', 'Université Test'], ['Compétences', 'Excel']]) {
      fireEvent.change(screen.getByLabelText(new RegExp(label)), { target: { value } })
    }
    fireEvent.change(screen.getByLabelText(/Date de début/), { target: { value: '2021-01' } })
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer le brouillon/i }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teradoc/cv', expect.objectContaining({ method: 'POST' })))
    await waitFor(() => expect(onDocumentSaved).toHaveBeenCalledWith('cv-new'))
  })

  it('does not reject a draft when an optional experience has no end date', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ document: { id: 'cv-new' } }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<TeradocCenter initData="init-data" onClose={() => undefined} />)
    for (const [label, value] of [['Nom complet', 'Aline Mba'], ['Titre professionnel', 'Responsable'], ['Email', 'aline@example.com'], ['Téléphone', '+241 06000000'], ['Ville / pays', 'Libreville'], ['Résumé', 'Profil'], ['Poste', 'Responsable'], ['Entreprise', 'Entreprise Test'], ['Description', 'Coordination'], ['Diplôme / formation', 'Licence'], ['Établissement', 'Université Test'], ['Compétences', 'Excel']]) {
      fireEvent.change(screen.getByLabelText(new RegExp(label)), { target: { value } })
    }
    fireEvent.change(screen.getByLabelText(/Date de début/), { target: { value: '2021-01' } })
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer le brouillon/i }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teradoc/cv', expect.objectContaining({ method: 'POST' })))
    expect(await screen.findByText('Brouillon enregistré.')).toBeInTheDocument()
  })

  it('does not require an education institution when saving a draft', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ document: { id: 'cv-new' } }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<TeradocCenter initData="init-data" onClose={() => undefined} />)
    for (const [label, value] of [['Nom complet', 'Aline Mba'], ['Titre professionnel', 'Responsable'], ['Email', 'aline@example.com'], ['Téléphone', '+241 06000000'], ['Ville / pays', 'Libreville'], ['Résumé', 'Profil'], ['Poste', 'Responsable'], ['Entreprise', 'Entreprise Test'], ['Description', 'Coordination'], ['Diplôme / formation', 'Licence'], ['Compétences', 'Excel']]) {
      fireEvent.change(screen.getByLabelText(new RegExp(label === 'Poste' ? '^Poste$' : label)), { target: { value } })
    }
    fireEvent.change(screen.getByLabelText(/Date de début/), { target: { value: '2021-01' } })
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer le brouillon/i }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teradoc/cv', expect.objectContaining({ method: 'POST' })))
    expect(await screen.findByText('Brouillon enregistré.')).toBeInTheDocument()
  })

  it('names the exact fields that must be completed when draft validation fails', async () => {
    vi.stubGlobal('fetch', vi.fn())
    render(<TeradocCenter initData="init-data" onClose={() => undefined} />)

    for (const [label, value] of [['Nom complet', 'Aline Mba'], ['Titre professionnel', 'Responsable'], ['Email', 'aline@example.com'], ['Téléphone', '+241 06000000'], ['Ville / pays', 'Libreville'], ['Résumé professionnel', 'Profil']]) fireEvent.change(screen.getByLabelText(new RegExp(label)), { target: { value } })
    fireEvent.click(screen.getByRole('button', { name: /Étape suivante/i }))
    for (const [label, value] of [['Poste', 'Responsable'], ['Entreprise', 'Entreprise Test'], ['Date de début', '2021-01'], ['Description', 'Coordination']]) fireEvent.change(screen.getByLabelText(new RegExp(label === 'Poste' ? '^Poste$' : label)), { target: { value } })
    fireEvent.click(screen.getByRole('button', { name: /Étape suivante/i }))
    fireEvent.change(screen.getByLabelText(/Diplôme \/ formation/), { target: { value: 'Licence' } })
    fireEvent.change(screen.getByLabelText(/Établissement/), { target: { value: 'Université Test' } })
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer le brouillon/i }))

    expect(await screen.findByText(/Vérifiez ces champs/)).toHaveClass('error')
    expect(screen.getByPlaceholderText('Organisation, Excel, Gestion de projet')).toHaveAttribute('aria-invalid', 'true')
  })

  it('shows a server save failure in the red error style rather than green success style', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => String(input) === '/api/teradoc/cv'
      ? Promise.resolve(new Response(JSON.stringify({ error: 'Données du CV invalides.' }), { status: 400 }))
      : Promise.resolve(new Response('{}', { status: 400 })))
    vi.stubGlobal('fetch', fetchMock)
    render(<TeradocCenter initData="init-data" onClose={() => undefined} />)
    for (const [label, value] of [['Nom complet', 'Aline Mba'], ['Titre professionnel', 'Responsable'], ['Email', 'aline@example.com'], ['Téléphone', '+241 06000000'], ['Ville / pays', 'Libreville'], ['Résumé', 'Profil'], ['Poste', 'Responsable'], ['Entreprise', 'Entreprise'], ['Description', 'Coordination'], ['Diplôme / formation', 'Licence'], ['Compétences', 'Excel']]) {
      fireEvent.change(screen.getByLabelText(new RegExp(label === 'Poste' ? '^Poste$' : label)), { target: { value } })
    }
    fireEvent.change(screen.getByLabelText(/Date de début/), { target: { value: '2021-01' } })
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer le brouillon/i }))

    const errorNotice = await screen.findByText('Données du CV invalides.')
    expect(errorNotice).toHaveClass('error')
    expect(errorNotice).not.toHaveClass('success')
  })

  it('edits optional CV details and separator display options and sends them in the saved payload', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, _options?: RequestInit) => String(input) === '/api/teradoc/cv'
      ? Promise.resolve(new Response(JSON.stringify({ document: { id: 'cv-options' } }), { status: 201 }))
      : Promise.resolve(new Response('{}', { status: 200, headers: { 'content-type': 'application/pdf' } })))
    vi.stubGlobal('fetch', fetchMock)
    window.sessionStorage.clear()
    const initData = `auth_date=123&user=${encodeURIComponent(JSON.stringify({ id: 993312 }))}&hash=form-options-session`
    const first = render(<TeradocCenter initData={initData} onClose={() => undefined} />)

    const fill = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
    fill(/^Nom complet/, 'Aline Mba')
    fill(/^Titre professionnel/, 'Responsable administrative')
    fill(/^Email/, 'aline@example.com')
    fill(/^Téléphone/, '+241 06000000')
    fill(/^Ville \/ pays/, 'Libreville')
    fill(/^Date de naissance/, '1990-04-12')
    fill(/^Résumé professionnel/, 'Profil professionnel.')
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))

    expect(screen.getByRole('heading', { name: 'Expériences professionnelles' })).toBeInTheDocument()
    fill(/^Poste/, 'Responsable')
    fill(/^Entreprise/, 'Entreprise Test')
    fill(/^Date de début/, '2021-01')
    fill(/^Description/, 'Coordination.')
    fireEvent.change(screen.getByPlaceholderText('Lecture, randonnée, bénévolat'), { target: { value: 'Lecture, Randonnée' } })
    fireEvent.click(screen.getByRole('button', { name: /Ajouter une langue/i }))
    fill(/^Langue 1/, 'Français')
    fill(/^Niveau 1/, 'Courant')
    fireEvent.click(screen.getByRole('button', { name: /étape suivante/i }))

    fill(/^Diplôme \/ formation/, 'Licence')
    fill(/^Compétences/, 'Excel')
    const separatorColor = screen.getByLabelText('Couleur des lignes de séparation')
    expect(separatorColor).toHaveAttribute('type', 'color')
    fireEvent.change(separatorColor, { target: { value: '#336699' } })
    const hideVerticalSeparator = screen.getByLabelText('Masquer le séparateur vertical')
    fireEvent.click(hideVerticalSeparator)
    await waitFor(() => expect(window.sessionStorage.getItem('teradoc:v1:993312:form')).toContain('#336699'))
    first.unmount()
    render(<TeradocCenter initData={initData} onClose={() => undefined} />)
    expect(screen.getByLabelText('Couleur des lignes de séparation')).toHaveValue('#336699')
    expect(screen.getByLabelText('Masquer le séparateur vertical')).toBeChecked()
    expect(document.querySelector('[data-teradoc-step="0"] input[type="date"]')).toHaveValue('1990-04-12')
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer le brouillon/i }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/teradoc/cv', expect.objectContaining({ method: 'POST' })))
    const saveOptions = fetchMock.mock.calls.find(([url]) => String(url) === '/api/teradoc/cv')?.[1]
    expect(saveOptions).toBeDefined()
    const savedPayload = JSON.parse(String(saveOptions?.body))
    expect(savedPayload).toMatchObject({
      dateOfBirth: '1990-04-12',
      interests: ['Lecture', 'Randonnée'],
      languages: [{ language: 'Français', level: 'Courant' }],
      separatorColor: '#336699',
      hideVerticalSeparator: true,
    })
  })
})