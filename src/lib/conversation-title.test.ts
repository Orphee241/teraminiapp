import { describe, expect, it } from 'vitest'
import { conversationTitleFromMessage } from '../modules/conversations/server/infrastructure'

describe('conversationTitleFromMessage', () => {
  it('dérive un titre court et lisible du premier message', () => {
    expect(conversationTitleFromMessage('Je veux un devis pour un mariage à Libreville le 20 décembre')).toBe('Je veux un devis pour un')
    expect(conversationTitleFromMessage('Bonjour')).toBe('Conversation avec Michelle')
    expect(conversationTitleFromMessage('   ')).toBe('Nouvelle conversation')
    expect(conversationTitleFromMessage('a'.repeat(100)).length).toBeLessThanOrEqual(48)
  })
})
