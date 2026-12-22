import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import LettersCenter from './LettersCenter'

describe('Lettres — page modèles et signature manuscrite', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => new Response('%PDF-1.4', { status: 200, headers: { 'content-type': 'application/pdf' } }))) })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('la page Lettres affiche « Sélectionnez le modèle ci-dessous » et plus la note sous le bouton', () => {
    render(<LettersCenter initData="init-data" onClose={() => undefined} />)
    expect(screen.getByText('Sélectionnez le modèle ci-dessous')).toBeInTheDocument()
    expect(screen.queryByText('Choisissez un modèle de lettre pour créer votre document.')).not.toBeInTheDocument()
    expect(screen.queryByText(/Les modèles sont à relire/i)).not.toBeInTheDocument()
  })

  it('la signature manuscrite est désactivée : aucun cadre de signature dans l’éditeur', () => {
    render(<LettersCenter initData="init-data" onClose={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /Lettre de motivation/i }))
    expect(screen.queryByRole('img', { name: 'Zone de signature manuscrite' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Nettoyer la signature/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Importer une image/i })).not.toBeInTheDocument()
    // Le nom de signature reste modifiable.
    expect(screen.getByLabelText('Nom de signature')).toBeInTheDocument()
  })
})
