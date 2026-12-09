import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const page = readFileSync(resolve(process.cwd(), 'src/app/page.tsx'), 'utf8')
const route = readFileSync(resolve(process.cwd(), 'src/app/api/conversations/route.ts'), 'utf8')
const repository = readFileSync(resolve(process.cwd(), 'src/modules/conversations/server/infrastructure.ts'), 'utf8')

describe('Michelle conversation drawer', () => {
  it('renders the toggle, new conversation action and conversation list', () => {
    expect(page).toContain('conversation-toggle')
    expect(page).toContain('Nouvelle conversation')
    expect(page).toContain('conversations.map')
    expect(page).toContain('openConversation(item.id)')
  })

  it('provides rename and complete deletion actions', () => {
    expect(page).toContain("conversationAction('rename', item)")
    expect(page).toContain("conversationAction('delete', item)")
    expect(route).toContain('conversation_id')
    expect(repository).toContain('deleteConversation')
    expect(repository).toContain('updateConversation')
  })
})
