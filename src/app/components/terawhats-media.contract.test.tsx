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

  it('affiche l’heure seule aujourd’hui, « Hier / Avant-hier à HH:MM » puis la date en dur, avec séparateur de jour', () => {
    expect(workspace).toContain("import { formatDayLabel, formatDayOnly, formatListDay } from '../../lib/day-label'")
    expect(workspace).toContain('<time>{formatDayLabel(item.created_at)}')
    expect(workspace).toContain('<time>{formatListDay(item.last_at)}</time>')
    expect(workspace).toContain('className="tw-conversation-top"')
    expect(workspace).toContain('className="tw-conversation-bottom"')
    expect(workspace).toContain('className="tw-day"')
    expect(workspace).toContain('const showDay = Boolean(dayLabel) && dayLabel !== previousLabel')
    const dayLabel = read('src/lib/day-label.ts')
    expect(dayLabel).toContain('if (delta === 0) return time')
    expect(dayLabel).not.toMatch(/return `Aujourd/)
    expect(dayLabel).toContain("return `Hier à ${time}`")
    expect(dayLabel).toContain("return `Avant-hier à ${time}`")
    expect(dayLabel).toContain('return `${pad(current.day)}/${pad(current.month)}/${current.year} à ${time}`')
    expect(css).toContain('.tw-day { display:flex; justify-content:center;')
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

  it('bouton telecharger telecharge vraiment et le bouton fermer est colle a droite', () => {
    expect(media).toContain('onClick={download}')
    expect(media).toContain("link.download = filename")
    expect(media).toContain('URL.createObjectURL(blob)')
    expect(media).not.toContain('className="tw-viewer-btn tw-viewer-download" href={url}')
    expect(css).toContain('.tw-viewer-top { position:absolute; top:calc(12px + var(--telegram-top-inset) + 44px); right:12px;')
    expect(css).toContain('.tw-viewer-close { display:grid; place-items:center; width:40px; height:40px;')
  })

  it('sous-menus WhatsApp et apercus de conversation en 15,5 px', () => {
    expect(css).toContain('.tw-subtabs button { flex:0 0 auto; padding:6px 12px; font-size:15.5px;')
    expect(css).toContain('.tw-conversation-copy small { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--muted); font-size:15.5px; }')
    expect(css).toContain('font-size:15.5px; font-weight:600')
  })

  it('barres de recherche en 15,5 px et bouton retour 44 px / icone 22', () => {
    expect(css).toContain('.tw-search input { flex:1; min-width:0; height:38px; border:0; background:transparent; color:#f7f8fa; font:inherit; font-size:15.5px;')
    expect(css).toContain('.tw-chat-back { display:none; width:44px; height:44px; min-width:44px;')
    expect(workspace).toContain('<ArrowLeft size={22} />')
  })

  it('toutes les conversations (au-delà de 100) sont chargees, y compris celles du 20 décembre', () => {
    // service : limites elargies pour ne plus masquer les anciennes conversations
    expect(domain).toContain('const capped = Math.min(Math.max(Number(limit) || 200, 1), 500)')
    expect(store).toContain('const capped = Math.min(Math.max(Number(limit) || 200, 1), 500)')
    const repository = read('src/modules/terawhats/server/repository.ts')
    expect(repository).toContain('params.limit || 500')
  })

  it('les statuts WhatsApp (status@broadcast) ne sont jamais listes comme conversation', () => {
    expect(workspace).toContain("const realConversations = conversations.filter((item) => item.remote_jid !== 'status@broadcast')")
    expect(workspace).toContain('realConversations.filter((item) => searchMatch(')
    // cote service : le chat technique est exclu de la liste des conversations
    const domain = read('../terawhats/src/domain.js')
    expect(domain).toContain("const withoutStatuses = rows.filter((row) => String(row.remote_jid || '') !== STATUS_CHAT)")
  })

  it('position de lecture par ancre de message (scroll-anchor) appliquee au retour', () => {
    expect(workspace).toContain("import { applyAnchorToElement, readAnchorFromElement")
    expect(workspace).toContain('data-message-id={item.id}')
    expect(workspace).toContain('readAnchorFromElement(node)')
    expect(workspace).toContain('applyAnchorToElement(node, saved)')
    expect(workspace).toContain('rememberScrollPosition(messagesRef.current, active)')
  })

  it('position de lecture memorisee a la sortie (bouton retour et bouton Telegram)', () => {
    expect(workspace).toContain('const leaveActive = React.useCallback')
    expect(workspace).toContain('const pendingScroll = React.useRef')
    expect(workspace).toContain('if (active) { leaveActive(); return true }')
    expect(workspace).toContain('onClick={leaveActive}')
    expect(workspace).toContain('pendingScroll.current = hasSaved')
    expect(workspace).toContain(': { key: savedKey, top: 0, atBottom: true }')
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

  it('la visionneuse affiche les coordonnées du contact (nom + numéro) comme WhatsApp', () => {
    const media = read('src/app/components/terawhats-media.tsx')
    expect(media).toContain('contactName')
    expect(media).toContain('contactPhone')
    expect(media).toContain('className="tw-viewer-contact"')
    expect(workspace).toContain('contactName={displayName(active)} contactPhone={activePhoneLabel(active)}')
    expect(workspace).toContain('function activePhoneLabel(')
    expect(css).toContain('.tw-viewer-contact')
  })

  it('clic sur la photo de profil ou le numéro → aperçu agrandi du destinataire (photo/initiale + nom + numéro)', () => {
    const media = read('src/app/components/terawhats-media.tsx')
    const avatar = read('src/app/components/terawhats-avatar.tsx')
    expect(avatar).toContain('onOpen?: () => void')
    expect(avatar).toContain('tw-avatar')
    expect(avatar).toContain('title={`Voir la photo de ${label}`}')
    expect(css).toContain('.tw-avatar.clickable')
    expect(media).toContain('useOpenContactPreview')
    expect(media).toContain('tw-profile-card')
    expect(media).toContain('tw-profile-name')
    expect(media).toContain('tw-profile-phone')
    expect(workspace).toContain('onOpen={openContactPreview}')
    expect(workspace).toContain('className="tw-chat-id" onClick={openContactPreview}')
    expect(workspace).toContain('onOpen={() => openContactPreviewFor(item)}')
    expect(css).toContain('.tw-profile-view')
  })
})
