import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(__dirname, '../../..')
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8')

describe('Terawhats — dates et médias WhatsApp', () => {
  const workspace = read('src/app/components/TerawhatsWorkspace.tsx')
  const media = read('src/app/components/terawhats-media.tsx')
  const mediaRoute = read('src/app/api/services/terawhats/media/route.ts')
  const domain = read('../terawhats/src/domain.js')
  const server = read('../terawhats/src/server.js')
  const store = read('../terawhats/src/store.js')
  const schema = read('../terawhats/src/schema.sql')
  const css = read('src/app/globals.css')

  it('affiche la date avec l’heure des messages et des conversations', () => {
    expect(workspace).toContain('function formatDateTime(')
    expect(workspace).toContain("year: 'numeric', hour: '2-digit', minute: '2-digit'")
    expect(workspace).toContain('<time>{formatDateTime(item.created_at)}')
    expect(workspace).toContain('<time>{formatDateTime(item.last_at)}</time>')
  })

  it('rend les images, vidéos et audios avec de vrais lecteurs (pas de badge « image »)', () => {
    expect(workspace).toContain("item.has_media && item.kind === 'image' && <TerawhatsImage")
    expect(workspace).toContain("item.has_media && item.kind === 'video' && <TerawhatsVideo")
    expect(workspace).toContain("item.has_media && item.kind === 'audio' && <TerawhatsAudio")
    expect(media).toContain('className="tw-video-thumb"')
    expect(media).toContain('className="tw-video-play"')
    expect(media).toContain('className="tw-audio-player"')
    expect(media).toContain('src={url}')
  })

  it('image et vidéo s’ouvrent directement en plein écran (fermeture, lecture auto, mute)', () => {
    expect(media).toContain('function MediaViewer(')
    expect(media).toContain('className="tw-viewer"')
    expect(media).toContain('aria-modal="true"')
    expect(media).toContain("openViewer({ kind: 'image'")
    expect(media).toContain("openViewer({ kind: 'video'")
    expect(media).toContain('void video.play()')
    expect(media).toContain('aria-label="Fermer"')
    expect(media).toContain('event.key === \'Escape\'')
    expect(workspace).toContain('<TerawhatsMediaViewerHost>')
    expect(media).toContain('className="tw-viewer-close"')
    expect(css).toContain('.tw-viewer-close')
  })

  it('police des messages 15,5 px comme WhatsApp et position de lecture restauree au retour', () => {
    expect(css).toContain('font-size:15.5px; line-height:1.4')
    expect(workspace).toContain('const scrollState = React.useRef')
    expect(workspace).toContain('onMessagesScroll')
    expect(workspace).toContain('onScroll={onMessagesScroll}')
    expect(workspace).toContain('scrollState.current.top')
  })

  it('cache des medias : memoire + Cache API + prechargement de la conversation', () => {
    expect(media).toContain("const MEDIA_CACHE_NAME = 'terawhats-media-v1'")
    expect(media).toContain('caches.open(MEDIA_CACHE_NAME)')
    expect(media).toContain('export async function preloadTerawhatsMedia')
    expect(media).toContain('cache.match(key)')
    expect(workspace).toContain('preloadTerawhatsMedia')
  })

  it('l’aperçu des conversations ne montre plus [image] / [template] / [text]', () => {
    expect(workspace).toContain('function mediaPreviewLabel(')
    expect(workspace).toContain('{item.last_message || mediaPreviewLabel(item.last_kind)}')
    expect(workspace).not.toContain('`[${item.last_kind}]`')
    expect(workspace).toContain("case 'image': return '📷 Photo'")
    expect(workspace).toContain("case 'template': return 'Message automatisé'")
  })

  it('stocke les métadonnées média à la réception et les complète sur l’écho d’envoi', () => {
    expect(schema).toContain('media_json TEXT NOT NULL DEFAULT')
    expect(domain).toContain('mediaJson: mediaMeta ? JSON.stringify(mediaMeta) : \'\'')
    expect(domain).toContain('async function findWaxumMediaMeta(')
    expect(store).toContain('SET media_json = ?, media_mime = CASE WHEN media_mime = \'\'')
    expect(store).toContain('async getMessageById(')
  })

  it('sert le média déchiffré via Waxum avec support Range', () => {
    expect(domain).toContain('downloadMedia')
    expect(domain).toContain('async function messageMedia(')
    expect(server).toContain("path === '/api/messages/media'")
    expect(server).toContain('accept-ranges')
    expect(server).toContain('206')
    expect(mediaRoute).toContain('terawhats.messageMedia(guarded.ctx, id, range)')
    expect(mediaRoute).toContain("'content-range'")
  })
})
