'use client'

import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, X } from 'lucide-react'

export type ConfirmDialogProps = {
  open: boolean
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/** Modale de confirmation native Terainterface (remplace window.confirm). */
export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirmer', cancelLabel = 'Annuler', danger = false, busy = false, onConfirm, onCancel }: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onCancel() }
    window.addEventListener('keydown', onKey)
    cancelRef.current?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, onCancel])
  if (!open) return null
  return (
    <div className="app-dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onCancel() }}>
      <section className="app-dialog" role="alertdialog" aria-modal="true" aria-labelledby="app-dialog-title" aria-describedby={message ? 'app-dialog-message' : undefined}>
        <div className="app-dialog-heading">
          <h2 id="app-dialog-title">{title}</h2>
          <button type="button" className="close-button" aria-label="Fermer" onClick={onCancel} disabled={busy}><X size={18} /></button>
        </div>
        {message && <p id="app-dialog-message" className="app-dialog-message">{message}</p>}
        <div className="app-dialog-actions">
          <button ref={cancelRef} type="button" className="app-dialog-cancel" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
          <button type="button" className={`app-dialog-confirm ${danger ? 'is-danger' : ''}`} onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
        </div>
      </section>
    </div>
  )
}

/** Boîte de saisie native Terainterface (remplace window.prompt). */
export function TextPromptDialog({ open, title, initialValue = '', placeholder = '', confirmLabel = 'Enregistrer', cancelLabel = 'Annuler', busy = false, onConfirm, onCancel }: { open: boolean; title: string; initialValue?: string; placeholder?: string; confirmLabel?: string; cancelLabel?: string; busy?: boolean; onConfirm: (value: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initialValue)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (open) { setValue(initialValue); setTimeout(() => inputRef.current?.select(), 0) } }, [open, initialValue])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, onCancel])
  if (!open) return null
  const trimmed = value.trim()
  return (
    <div className="app-dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onCancel() }}>
      <section className="app-dialog" role="dialog" aria-modal="true" aria-labelledby="app-prompt-title">
        <div className="app-dialog-heading">
          <h2 id="app-prompt-title">{title}</h2>
          <button type="button" className="close-button" aria-label="Fermer" onClick={onCancel} disabled={busy}><X size={18} /></button>
        </div>
        <form onSubmit={event => { event.preventDefault(); if (trimmed && !busy) onConfirm(trimmed) }}>
          <input ref={inputRef} className="app-dialog-input" value={value} onChange={event => setValue(event.target.value)} placeholder={placeholder} aria-label={title} maxLength={80} />
          <div className="app-dialog-actions">
            <button type="button" className="app-dialog-cancel" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
            <button type="submit" className="app-dialog-confirm" disabled={busy || !trimmed}>{confirmLabel}</button>
          </div>
        </form>
      </section>
    </div>
  )
}

export function SecretPromptDialog({ open, title, placeholder = 'Nouveau mot de passe', confirmLabel = 'Enregistrer', cancelLabel = 'Annuler', busy = false, error = '', onConfirm, onCancel }: { open: boolean; title: string; placeholder?: string; confirmLabel?: string; cancelLabel?: string; busy?: boolean; error?: string; onConfirm: (value: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState('')
  const [visible, setVisible] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (open) { setValue(''); setVisible(false); setTimeout(() => inputRef.current?.focus(), 0) } }, [open])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, onCancel])
  if (!open) return null
  return (
    <div className="app-dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onCancel() }}>
      <section className="app-dialog" role="dialog" aria-modal="true" aria-labelledby="app-secret-title">
        <div className="app-dialog-heading">
          <h2 id="app-secret-title">{title}</h2>
          <button type="button" className="close-button" aria-label="Fermer" onClick={onCancel} disabled={busy}><X size={18} /></button>
        </div>
        <form onSubmit={event => { event.preventDefault(); if (!busy && value.length >= 6) onConfirm(value) }}>
          <div className="app-dialog-input-wrap">
            <input ref={inputRef} type={visible ? 'text' : 'password'} autoComplete="new-password" className="app-dialog-input" value={value} onChange={event => setValue(event.target.value)} placeholder={placeholder} aria-label={title} maxLength={128} />
            <button type="button" className="app-dialog-eye" onClick={() => setVisible(current => !current)} aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button>
          </div>
          {error && <p className="form-message error" role="status">{error}</p>}
          <div className="app-dialog-actions">
            <button type="button" className="app-dialog-cancel" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
            <button type="submit" className="app-dialog-confirm" disabled={busy || value.length < 6}>{confirmLabel}</button>
          </div>
        </form>
      </section>
    </div>
  )
}
