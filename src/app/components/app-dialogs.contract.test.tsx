import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const page = readFileSync(resolve(process.cwd(), 'src/app/page.tsx'), 'utf8')
const dialogs = readFileSync(resolve(process.cwd(), 'src/app/components/AppDialogs.tsx'), 'utf8')
const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8')

describe('Dialogues natifs Terainterface', () => {
  it('n’utilise plus les modales navigateur pour renommer ou supprimer une conversation', () => {
    expect(page).not.toContain('window.confirm')
    expect(page).not.toContain('window.prompt')
    expect(page).toContain('<ConfirmDialog')
    expect(page).toContain('<TextPromptDialog')
  })

  it('aucune modale Telegram/navigateur en dehors des dialogues Terainterface', () => {
    const panel = readFileSync(resolve(process.cwd(), 'src/app/adm/TerawhatsPanel.tsx'), 'utf8')
    expect(panel).not.toContain('window.confirm')
    expect(panel).not.toContain('window.alert')
    expect(panel).toContain('<ConfirmDialog')
    expect(panel).toContain('confirmLabel="Supprimer"')
  })

  it('les actions de session Terawhats exposent une bulle d’aide', () => {
    const panel = readFileSync(resolve(process.cwd(), 'src/app/adm/TerawhatsPanel.tsx'), 'utf8')
    expect(panel).toContain('data-tooltip="QR code')
    expect(panel).toContain('data-tooltip="Reconnecter la session"')
    expect(panel).toContain('data-tooltip="Webhook')
    expect(panel).toContain('data-tooltip="Déconnecter le numéro')
    expect(panel).toContain('data-tooltip="Supprimer la session"')
  })

  it('les dialogues sont sémantiques et accessibles', () => {
    expect(dialogs).toContain('role="alertdialog"')
    expect(dialogs).toContain('aria-modal="true"')
    expect(page).toContain('confirmLabel="Supprimer"')
    expect(dialogs).toContain('Annuler')
  })

  it('les dialogues utilisent l’identité visuelle Terainterface', () => {
    expect(css).toContain('.app-dialog-backdrop')
    expect(css).toContain('background:var(--surface)')
    expect(css).toContain('background:var(--pink)')
  })

  it('ne mentionne plus Telegram dans les textes visibles du profil et de l’administration', () => {
    expect(page).not.toContain('Identifiant Telegram')
    expect(page).not.toContain('Utilisateur Telegram')
    expect(page).not.toContain('Photo Telegram')
    expect(page).toContain('title="Identifiant"')
  })
})
