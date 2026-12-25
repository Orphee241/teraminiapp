import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('Michelle chat media (image → vision → texte)', () => {
  const mediaRoute = read('src/app/api/media/route.ts')
  const previewRoute = read('src/app/api/media/preview/route.ts')
  const page = read('src/app/page.tsx')
  const css = read('src/app/globals.css')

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
    expect(mediaRoute).toContain('const reply = IMAGE_TYPES.has(file.type) ?')
    expect(mediaRoute).toContain('isConversationId(requestedConversationId)')
  })

  it('aperçu durable : clé objet relue via /api/media/preview (URL signée régénérée)', () => {
    expect(previewRoute).toContain('openOwnedMedia')
    expect(previewRoute).toContain('startsWith(`teraminiapp/${userId}/`)')
    expect(page).toContain('/api/media/preview?key=')
    expect(page).toContain('attachmentUrl: attachmentPreview(item.attachment_json)')
    expect(page).toContain('className="chat-attachment-preview"')
  })

  it('l’aperçu est chargé avec l’en-tête Telegram (une balise img ne peut pas l’envoyer)', () => {
    expect(page).toContain('function ChatAttachment')
    expect(page).toContain("fetch(src, { headers: initData ? { 'x-telegram-init-data': initData } : {}, cache: 'no-store' })")
    expect(page).toContain('<ChatAttachment src={item.attachmentUrl} alt={item.text} initData={initData} />')
    expect(css).toContain('.chat-attachment-loading')
    expect(css).toContain('.chat-attachment-failed')
  })

  it('le front affiche l’aperçu et la réponse de Michelle après envoi d’un média', () => {
    expect(page).toContain("data.reply")
    expect(page).toContain("headers['x-conversation-id'] = activeConversationId")
    expect(page).toMatch(/updateMessage\(localId, \{ id: data\.message\.id/)
    expect(page).toContain("if (data.reply) {")
  })
})

describe('Michelle chat UX (envoi immédiat, appui long, Michelle écrit)', () => {
  const page = read('src/app/page.tsx')
  const css = read('src/app/globals.css')

  it('le message client s’affiche immédiatement avec un état d’envoi', () => {
    expect(page).toContain("setChatMessages(previous => [...previous, { localId, role: 'user', text, sentAt: now, sending: true }])")
    expect(page).toContain("setChatMessages(previous => [...previous, { localId, role: 'user', text: file.name, sentAt: now, attachmentUrl: localPreview || undefined, sending: true }])")
    expect(page).toContain('item.sending')
    expect(page).toContain('chat-sending-indicator')
    expect(css).toContain('.chat-sending-indicator')
  })

  it('« Michelle écrit… » n’apparaît que pendant l’attente réelle de la réponse', () => {
    expect(page).toContain('function startTyping()')
    expect(page).toContain('function stopTyping()')
    expect(page).toContain('startTyping()')
    expect(page).toContain('stopTyping()')
    expect(page).toContain('if (!response.ok) throw new Error(data.error')
    expect(page).not.toContain('selectedMessage')
  })

  it('appui long 500 ms (ou clic droit) ouvre la modale native d’actions', () => {
    expect(page).toContain("import { LONG_PRESS_MS } from '../lib/gestures'")
    expect(page).toContain('longPressTimer.current = window.setTimeout(() => { longPressTimer.current = null; longPressFired.current = true; setMessageActions(item) }, LONG_PRESS_MS)')
    expect(page).toContain('onContextMenu')
    expect(page).toContain('message-action-sheet')
    expect(page).toContain('startEditMessage')
    expect(page).toContain('startDeleteMessage')
    expect(page).toContain('<TextPromptDialog open={Boolean(editMessageTarget)}')
    expect(page).toContain('<ConfirmDialog open={Boolean(deleteMessageTarget)}')
    expect(page).not.toContain('message-actions')
  })
})
