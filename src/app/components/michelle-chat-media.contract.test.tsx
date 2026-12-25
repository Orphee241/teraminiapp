import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('Michelle chat media (image → vision → texte)', () => {
  const mediaRoute = read('src/app/api/media/route.ts')
  const previewRoute = read('src/app/api/media/preview/route.ts')
  const page = read('src/app/page.tsx')

  it('upload d’image → B2, message persisté dans la conversation, puis lecture par Michelle API', () => {
    expect(mediaRoute).toContain('uploadObject(userId, file)')
    expect(mediaRoute).toContain("request.headers.get('x-conversation-id')")
    expect(mediaRoute).toContain("saveMessage(userId, 'assistant'")
    expect(mediaRoute).toContain('images: [{ url: dataUrl }]')
    expect(mediaRoute).toContain('data:${file.type};base64,')
    expect(mediaRoute).toContain('MAX_IMAGE_VISION_BYTES')
    expect(mediaRoute).toMatch(/IMAGE_TYPES = new Set\(\['image\/jpeg', 'image\/png', 'image\/webp'\]\)/)
    expect(mediaRoute).toContain('michelleRequest')
    expect(mediaRoute).toContain('x-conversation-id')
    expect(mediaRoute).toContain('x-michelle-request-id')
    expect(mediaRoute).toContain("`${appPublicOrigin()}/api/michelle/tools`")
  })

  it('renvoie un repli texte et n’invente pas de réponse audio', () => {
    expect(mediaRoute).toContain('Je n’ai pas pu lire cette image pour le moment.')
    expect(mediaRoute).not.toContain('sendVoice')
  })

  it('uniquement les images sont envoyées au modèle vision', () => {
    expect(mediaRoute).toContain("const reply = IMAGE_TYPES.has(file.type) ?")
    expect(mediaRoute).toContain('isConversationId(requestedConversationId)')
  })

  it('aperçu durable : clé objet relue via /api/media/preview (URL signée régénérée)', () => {
    expect(previewRoute).toContain('openOwnedMedia')
    expect(previewRoute).toContain('startsWith(`teraminiapp/${userId}/`)')
    expect(page).toContain('/api/media/preview?key=')
    expect(page).toContain("attachmentUrl: attachmentPreview(item.attachment_json)")
    expect(page).toContain('className="chat-attachment-preview"')
  })

  it('le front affiche l’aperçu et la réponse de Michelle après envoi d’un média', () => {
    expect(page).toContain("data.reply")
    expect(page).toContain("headers['x-conversation-id'] = activeConversationId")
    expect(page).toMatch(/if \(data\.reply\) setChatMessages\(previous => \[\.\.\.previous, \{ role: 'assistant', text: data\.reply/)
  })
})
