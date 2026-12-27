'use client'

// Spinner rouge Terainterface déjà présent dans l'application, centré verticalement et
// horizontalement dans la zone qui charge. Aucun texte, uniquement le spinner.
import React from 'react'

export function TwLoading({ label = 'Chargement' }: { label?: string }) {
  return (
    <div className="tw-section-loading" role="status" aria-live="polite" aria-busy="true" aria-label={label}>
      <span className="secure-loading-spinner" style={{ '--spinner-color': '#d42e5b' } as React.CSSProperties} aria-hidden="true" />
    </div>
  )
}
