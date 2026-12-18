import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const page = readFileSync(resolve(process.cwd(), 'src/app/page.tsx'), 'utf8')

describe('Indicateur de saisie de Michelle', () => {
  it('affiche la bulle « Michelle écrit… » trois secondes après le message client', () => {
    expect(page).toContain('typingVisible')
    expect(page).toContain('window.setTimeout(() => setTypingVisible(true), 3000)')
    expect(page).toContain('{typingVisible && <div className="chat-bubble assistant">')
    expect(page).not.toContain('{chatBusy && <div className="chat-bubble assistant">')
  })

  it('masque la bulle dès la réponse et nettoie le minuteur', () => {
    expect(page).toContain('window.clearTimeout(typingTimer.current)')
    expect(page).toContain('setTypingVisible(false)')
  })
})
