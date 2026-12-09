import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
const page = readFileSync(resolve(process.cwd(), 'src/app/page.tsx'), 'utf8')
const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8')
describe('professional Michelle conversation overlay', () => {
  it('uses a dedicated outside-click scrim and manual close control', () => {
    expect(page).toContain('conversation-scrim')
    expect(page).toContain('conversation-drawer-close')
    expect(page).toContain('onClick={closeConversationOverlays}')
  })
  it('keeps the drawer and scrim above the chat composer', () => {
    expect(css).toContain('isolation:isolate')
    expect(css).toContain('conversation-scrim { position:fixed')
    expect(css).toContain('z-index:40')
    expect(css).toContain('conversation-drawer { position:fixed')
    expect(css).toContain('z-index:41')
  })
})
