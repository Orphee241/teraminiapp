import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('Michelle chat media (image → vision → texte)', () => {
  const mediaRoute = read('src/app/api/media/route.ts')
  const visionRoute = read('src/app/api/media/vision/route.ts')
  const previewRoute = read('src/app/api/media/preview/route.ts')
  const page = read('src/app/page.tsx')
  const css = read('src/app/globals.css')

  it('upload → B2 + message persisté immédiatement (sans attendre la réponse de Michelle)', () => {
    expect(mediaRoute).toContain('uploadObject(userId, file)')
    expect(mediaRoute).toContain("request.headers.get('x-conversation-id')")
    expect(mediaRoute).toContain("saveMessage(userId, 'user'")
    expect(mediaRoute).toContain('return NextResponse.json({ media, message })')
    expect(mediaRoute).not.toContain('michelleRequest')
    expect(mediaRoute).toContain('isConversationId(requestedConversationId)')
  })

  it('lecture de l’image par Michelle dans une route dédiée (après l’envoi)', () => {
    expect(visionRoute).toContain('images: [{ url: image }]')
    expect(visionRoute).toContain('^data:(image'); expect(visionRoute).toContain('base64,([A-Za-z0-9+/=]+)$')
    expect(visionRoute).toContain('MAX_IMAGE_VISION_BYTES')
    expect(visionRoute).toContain("saveMessage(userId, 'assistant'")
    expect(visionRoute).toContain('michelleRequest')
    expect(visionRoute).toContain('x-michelle-request-id')
    expect(visionRoute).toContain("`${appPublicOrigin()}/api/michelle/tools`")
    expect(visionRoute).toContain('Je n’ai pas pu lire cette image pour le moment.')
    expect(visionRoute).not.toContain('sendVoice')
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
    expect(page).toContain("fetch(src, { headers: initData ? { 'x-telegram-init-data': initData } : {}, cache: 'no-store', signal: controller.signal })")
    expect(previewRoute).not.toContain('NextResponse.redirect')
    expect(previewRoute).toContain("'content-type': media.contentType")
    expect(previewRoute).toContain('media.bytes')
    expect(page).toContain('<ChatAttachment src={item.attachmentUrl} alt={item.text} initData={initData} onOpen={url => setImageViewer({ url, alt: item.text })} />')
    expect(css).toContain('.chat-attachment-loading')
    expect(css).toContain('.chat-attachment-failed')
  })

  it('le front affiche l’aperçu, puis la réponse de Michelle via /api/media/vision', () => {
    expect(page).toContain("headers['x-conversation-id'] = activeConversationId")
    expect(page).toMatch(/updateMessage\(localId, \{ id: data\.message\.id/)
    expect(page).toContain("fetch('/api/media/vision'")
    expect(page).toContain('if (visionData?.reply) setChatMessages')
    expect(page).toContain("attachmentUrl: localPreview || undefined, sending: false")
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

describe('Suppression définitive d’un message', () => {
  const page = read('src/app/page.tsx')
  const infra = read('src/modules/conversations/server/infrastructure.ts')

  it('supprime réellement la ligne (plus de « [Message supprimé] »)', () => {
    expect(infra).toContain('export async function deleteMessage')
    expect(infra).toContain('DELETE FROM miniapp_messages WHERE id=?1')
    expect(infra).not.toContain('SET text=\'[Message supprimé]\'')
    expect(page).not.toContain('[Message supprimé]')
  })

  it('retire la bulle immédiatement côté interface', () => {
    expect(page).toContain("removeMessage(target.id || ''); setDeleteMessageTarget(null)")
  })
})

describe('Aperçu plein écran et lisibilité du chat', () => {
  const page = read('src/app/page.tsx')
  const css = read('src/app/globals.css')

  it('un clic sur une image l’ouvre en plein écran, Échap ou clic extérieur ferme', () => {
    expect(page).toContain('function ImageViewer')
    expect(page).toContain('onOpen={url => setImageViewer({ url, alt: item.text })}')
    expect(page).toContain("if (event.key === 'Escape') onClose()")
    expect(page).toContain('image-viewer')
    expect(css).toContain('.image-viewer')
    expect(css).toContain('.image-viewer img')
  })

  it('tailles de lecture alignées sur WhatsApp/Telegram', () => {
    expect(css).toContain('.chat-bubble { font-size:15.5px;')
    expect(css).toContain('.chat-composer input { font-size:16px; }')
  })
})

describe('Bouton fermer de l’aperçu plein écran', () => {
  const css = read('src/app/globals.css')
  it('reste sous le bouton natif Telegram (marge supplémentaire)', () => {
    expect(css).toContain('.image-viewer-close { position:absolute; top:calc(12px + var(--telegram-top-inset) + 44px);')
  })
})

describe('Pied de bulle du chat', () => {
  const css = read('src/app/globals.css')
  it('heure et spinner en flux, séparés du texte de légende', () => {
    expect(css).toContain('.chat-bubble { display:flex; flex-direction:column; align-items:flex-start; }')
    expect(css).toContain('.chat-bubble time { position:static; display:inline-flex; align-items:center; gap:5px; margin:4px 0 0;')
    expect(css).toContain('.chat-bubble > span:first-child { width:100%; padding-bottom:2px; }')
  })
})

describe('Notes vocales', () => {
  const page = read('src/app/page.tsx')
  const route = read('src/app/api/media/voice/route.ts')
  const recorder = read('src/app/components/voice-recorder.ts')
  const css = read('src/app/globals.css')

  it('le micro démarre l’enregistrement (MediaRecorder, 90 s max)', () => {
    expect(recorder).toContain('new MediaRecorder(stream')
    expect(recorder).toContain('MAX_VOICE_SECONDS = 90')
    expect(page).toContain('aria-label="Enregistrer une note vocale"')
    expect(page).toContain('voice-recorder')
    expect(page).not.toContain('Note vocale bientôt disponible')
  })

  it('envoi : B2 + transcription d’abord, « Michelle écrit… » seulement après', () => {
    expect(route).toContain('uploadObject(userId, file)')
    expect(route).toContain('/v1/transcribe')
    expect(route).toContain("String(form.get('defer') || '') === '1'")
    expect(page).toContain("form.append('defer', '1')")
    const sendVoice = page.slice(page.indexOf('async function sendVoice'), page.indexOf('async function sendVoice') + 4000)
    expect(sendVoice.indexOf('startTyping()')).toBeGreaterThan(sendVoice.indexOf("/api/media/voice', { method: 'POST', headers, body: form"))
  })

  it('phrase inutile sous le champ supprimée', () => {
    expect(page).not.toContain('Les médias et notes vocales seront ajoutés')
  })
})

describe('Note vocale : bulle audio, pas de transcription dans le chat', () => {
  const page = read('src/app/page.tsx')
  const route = read('src/app/api/media/voice/route.ts')

  it('le message reste « Note vocale » et la transcription va dans la pièce jointe', () => {
    expect(route).toContain("saveMessage(userId, 'user', 'Note vocale', voiceAttachment, userConversationId)")
    expect(route).toContain("kind: 'voice'")
    expect(route).toContain('duration_seconds: Math.round(duration)')
    expect(page).not.toContain("text: data.transcript || data.message.text || 'Note vocale'")
  })

  it('lecteur audio avec lecture, ondes et barre de progression', () => {
    expect(page).toContain('function VoicePlayer(')
    expect(page).toContain('className="voice-play"')
    expect(page).toContain('className="voice-wave"')
    expect(page).toContain('className="voice-progress"')
    expect(page).toContain("item.attachmentKind === 'voice'")
    expect(page).toContain('onTimeUpdate=')
  })

  it('la correction de transcription passe par DeepSeek-Flash côté Michelle API', () => {
    const server = read('../michelle-api/src/server.js')
    expect(server).toContain('refineTranscript')
    expect(server).toContain('completeWithOpenAI({')
    expect(server).toContain('transcript: corrected || result.transcript')
  })
})

describe('Note vocale : envoi direct en un seul appui', () => {
  const page = read('src/app/page.tsx')
  const recorder = read('src/app/components/voice-recorder.ts')

  it('le bouton Envoyer pendant l’enregistrement lance l’envoi (pas un aperçu)', () => {
    expect(recorder).toContain('const send = (onDone?: (draft: VoiceDraft) => void) => { onDoneRef.current = onDone || null; stopRecorder(false) }')
    expect(recorder).toContain('if (done) done(draft); else onRecorded(draft)')
    expect(page).toContain('const sendRecordingDirectly = () => { if (voice.recording) voice.send(draft => { void sendVoice(draft) }) }')
    expect(page).toContain('onClick={sendRecordingDirectly}')
    expect(page).not.toContain('onClick={() => voice.send()}')
  })

  it('sendVoice accepte un brouillon direct', () => {
    expect(page).toContain('async function sendVoice(direct?: VoiceDraft)')
    expect(page).toContain('const draft = direct || voiceDraft')
  })
})

describe('Lecture audio des notes vocales', () => {
  const preview = read('src/app/api/media/preview/route.ts')
  const page = read('src/app/page.tsx')

  it('le proxy média répond aux requêtes Range (206) pour la lecture et la recherche', () => {
    expect(preview).toContain("request.headers.get('range')")
    expect(preview).toContain("'accept-ranges': 'bytes'")
    expect(preview).toContain('status: 206')
    expect(preview).toContain('content-range')
  })

  it('le lecteur gère un webm sans durée (Infinity) et signale les erreurs de lecture', () => {
    expect(page).toContain('durationchange')
    expect(page).toContain('Number.isFinite(audio.duration)')
    expect(page).toContain("'[michelle] audio_play_failed'")
    expect(page).toContain('const shownTotal = total || duration || 0')
  })
})
