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
    expect(media).toContain('<video className="tw-media-video"')
    expect(media).toContain('className="tw-audio-player"')
    expect(media).toContain('src={url}')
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
