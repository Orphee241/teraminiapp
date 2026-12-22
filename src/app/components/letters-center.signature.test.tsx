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

  it('l’éditeur propose un cadre de signature avec « Nettoyer la signature », « Effacer » et « Importer une image »', () => {
    render(<LettersCenter initData="init-data" onClose={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: /Lettre de motivation/i }))
    expect(screen.getByRole('img', { name: 'Zone de signature manuscrite' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Nettoyer la signature/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Effacer/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Importer une image/i })).toBeInTheDocument()
    expect(screen.getByLabelText('Importer une image de signature')).toHaveAttribute('accept', 'image/png,image/jpeg,image/webp')
  })
})
