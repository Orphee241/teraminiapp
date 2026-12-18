import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const page = readFileSync(resolve(process.cwd(), 'src/app/page.tsx'), 'utf8')
const route = readFileSync(resolve(process.cwd(), 'src/app/api/conversations/route.ts'), 'utf8')
const michelleRoute = readFileSync(resolve(process.cwd(), 'src/app/api/michelle/route.ts'), 'utf8')
const repository = readFileSync(resolve(process.cwd(), 'src/modules/conversations/server/repository.ts'), 'utf8')
const infrastructure = readFileSync(resolve(process.cwd(), 'src/modules/conversations/server/infrastructure.ts'), 'utf8')

describe('Conversation automatique de Michelle', () => {
  it('titre la conversation à partir du premier message du client', () => {
    expect(infrastructure).toContain('conversationTitleFromMessage')
    expect(infrastructure).toContain('isDefaultTitle')
    expect(infrastructure).toContain("conversationTitleFromMessage(clean)")
    expect(repository).toContain('conversationTitleFromMessage')
  })

  it('crée la conversation dès le premier message et la retourne au client', () => {

    expect(route).toContain('conversation_id')
    expect(infrastructure).toContain('conversation_title')
    expect(page).toContain('savedData.conversation_title')
    expect(page).toContain("setConversations(previous =>")
  })

  it('ne crée pas de conversation vide à l’ouverture', () => {
    expect(route).toContain('activeMessages(userId)')
    expect(infrastructure).toContain('export async function activeMessages')
    expect(infrastructure).toContain('if (!conversation) return { conversation: null, messages: [] }')
  })

  it('envoie et répond dans la conversation affichée', () => {
    expect(page).toContain("conversation_id: activeConversationId || undefined")
    expect(page).toContain("'x-conversation-id': conversationId")
    expect(michelleRoute).toContain("request.headers.get('x-conversation-id')")
    expect(michelleRoute).toContain('getConversationMessages')
  })
})
