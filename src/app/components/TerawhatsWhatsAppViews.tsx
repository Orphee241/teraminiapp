'use client'

// Sous-vues de l'onglet WhatsApp de Terawhats : Groupes, Statuts, Canaux.
// Elles vivent DANS l'onglet WhatsApp (pas au même niveau que WhatsApp/Telegram) et
// réutilisent la coque existante : même grille liste + détail (.tw-layout), mêmes
// avatars, même barre de recherche, mêmes dialogues (.tw-dialog) et toasts.

import React from 'react'
import {
  ArrowLeft, Plus, Search, Users, X, Trash2, Image as ImageIcon, Video, MessageCircle, Radio, Send,
} from 'lucide-react'
import { searchMatch } from '../../lib/search-match'
import { ContactAvatar } from './terawhats-avatar'
import { TwLoading } from './TerawhatsLoading'
import { cacheScope, getCachedSection, setCachedSection } from './terawhats-cache'

export type TwApi = {
  get: (view: string, params?: Record<string, string>) => Promise<any>
  post: (body: Record<string, unknown>) => Promise<any>
}

export type TwSubProps = {
  initData: string
  sessionId: string
  api: TwApi
  post: TwApi['post']
  busy: boolean
  showToast: (message: string, kind?: 'success' | 'error') => void
  onBackHandlerChange?: (handler: (() => boolean) | null) => void
  onOpenChat?: (remoteJid: string) => void
}

type Contact = { jid: string; phone: string; name: string }
type RecipientRow = { jid: string; phone: string; status: string; error: string; message_id: string; updated_at: string }
type Group = { jid?: string; id?: string; subject?: string; name?: string; participants?: number | unknown[]; desc?: string }
type StatusItem = { id: string; kind: string; body: string; created_at: string; direction: string }
type StatusAuthor = {
  id: string; author_jid: string; author_name: string; kind: string; body: string;
  created_at: string; direction: string; count: number; latest_at: string; items: StatusItem[]
}
type Channel = { id: string; name: string; description: string; subscribers: number }

function formatTime(value: string) {
  if (!value) return ''
  const parsed = Date.parse(String(value).replace(' ', 'T'))
  if (Number.isNaN(parsed)) return ''
  const date = new Date(parsed)
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  return sameDay
    ? date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })
}

function groupIdOf(item: Group) { return String(item.jid || item.id || '') }
function groupNameOf(item: Group) { return String(item.subject || item.name || 'Groupe') }
/** Nombre de membres : Waxum renvoie parfois un tableau de participants (jamais affiché brut). */
function memberCount(value: number | unknown[] | null | undefined) {
  if (Array.isArray(value)) return value.length
  const count = Number(value ?? 0)
  return Number.isFinite(count) ? count : 0
}
function membersLabel(count: number) { return `${count} membre${count > 1 ? 's' : ''}` }

function StatusKindIcon({ kind }: { kind: string }) {
  if (kind === 'image') return <ImageIcon size={14} />
  if (kind === 'video') return <Video size={14} />
  return <MessageCircle size={14} />
}

/** Groupes WhatsApp : liste, création, détail, sujet, sortie, fil de discussion. */
export function WhatsAppGroups({ initData, sessionId, api, post, busy, showToast, onBackHandlerChange, onOpenChat }: TwSubProps) {
  const scope = React.useMemo(() => cacheScope(initData), [initData])
  const cacheKey = `groups:${sessionId}`
  const [groups, setGroups] = React.useState<Group[]>(() => getCachedSection<Group[]>(scope, cacheKey, 5 * 60_000) || [])
  const [loaded, setLoaded] = React.useState<boolean>(() => Boolean(getCachedSection(scope, cacheKey, 5 * 60_000)))
  const [search, setSearch] = React.useState('')
  const [selected, setSelected] = React.useState<Group | null>(null)
  const [info, setInfo] = React.useState<Group | null>(null)
  const [loadingInfo, setLoadingInfo] = React.useState(false)
  const [creating, setCreating] = React.useState(false)
  const [newName, setNewName] = React.useState('')
  const [contacts, setContacts] = React.useState<Contact[]>([])
  const [picked, setPicked] = React.useState<string[]>([])
  const [contactQuery, setContactQuery] = React.useState('')
  const [subjects, setSubjects] = React.useState('')
  const [editingSubject, setEditingSubject] = React.useState(false)
  const [confirmLeave, setConfirmLeave] = React.useState(false)

  const loadGroups = React.useCallback(async ({ force = false } = {}) => {
    if (!sessionId) return
    // Cache valide : on affiche sans recharger (evite les appels a chaque changement d'onglet).
    if (!force && getCachedSection<Group[]>(scope, cacheKey, 5 * 60_000)) { setLoaded(true); return }
    try {
      const data = await api.get('groups', { session: sessionId })
      const list = Array.isArray(data?.groups) ? data.groups : []
      setGroups(list); setCachedSection(scope, cacheKey, list)
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Groupes indisponibles.', 'error') }
    finally { setLoaded(true) }
  }, [api, cacheKey, scope, sessionId, showToast])

  React.useEffect(() => { void loadGroups() }, [loadGroups])

  React.useEffect(() => {
    onBackHandlerChange?.(() => {
      if (confirmLeave) { setConfirmLeave(false); return true }
      if (creating) { setCreating(false); return true }
      if (editingSubject) { setEditingSubject(false); return true }
      if (selected) { setSelected(null); setInfo(null); return true }
      return false
    })
    return () => onBackHandlerChange?.(null)
  }, [confirmLeave, creating, editingSubject, onBackHandlerChange, selected])

  const openGroup = React.useCallback(async (group: Group) => {
    setSelected(group); setInfo(null); setEditingSubject(false); setSubjects(groupNameOf(group))
    setLoadingInfo(true)
    try {
      const data = await api.get('groupInfo', { session: sessionId, group: groupIdOf(group) })
      setInfo(data?.group || null)
      if (data?.group?.subject) setSubjects(String(data.group.subject))
    } catch { /* liste déjà affichée : le détail reste optionnel */ }
    finally { setLoadingInfo(false) }
  }, [api, sessionId])

  const openCreate = React.useCallback(async () => {
    setCreating(true); setNewName(''); setPicked([]); setContactQuery('')
    if (contacts.length) return
    try {
      const data = await api.get('contacts', { session: sessionId })
      setContacts(Array.isArray(data?.contacts) ? data.contacts : [])
    } catch { /* contacts optionnels */ }
  }, [api, contacts.length, sessionId])

  const submitCreate = React.useCallback(async () => {
    if (busy) return
    try {
      const data = await post({ action: 'group.create', id: sessionId, subject: newName, participants: picked })
      showToast('Groupe créé.')
      setCreating(false)
      await loadGroups({ force: true })
      if (data?.group) await openGroup(data.group)
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Création impossible.', 'error') }
  }, [busy, loadGroups, newName, openGroup, picked, post, sessionId, showToast])

  const saveSubject = React.useCallback(async () => {
    if (!selected || busy) return
    try {
      await post({ action: 'group.subject', id: sessionId, group: groupIdOf(selected), subject: subjects })
      showToast('Nom du groupe modifié.')
      setEditingSubject(false)
      setGroups((current) => {
        const next = current.map((item) => groupIdOf(item) === groupIdOf(selected) ? { ...item, subject: subjects, name: subjects } : item)
        setCachedSection(scope, cacheKey, next)
        return next
      })
      setSelected((current) => current ? { ...current, subject: subjects, name: subjects } : current)
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Modification impossible.', 'error') }
  }, [busy, cacheKey, post, scope, selected, sessionId, showToast, subjects])

  const leave = React.useCallback(async () => {
    if (!selected || busy) return
    try {
      await post({ action: 'group.leave', id: sessionId, group: groupIdOf(selected) })
      showToast('Vous avez quitté le groupe.')
      setConfirmLeave(false)
      const gid = groupIdOf(selected)
      setSelected(null); setInfo(null)
      setGroups((current) => {
        const next = current.filter((item) => groupIdOf(item) !== gid)
        setCachedSection(scope, cacheKey, next)
        return next
      })
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Sortie impossible.', 'error') }
  }, [busy, cacheKey, post, scope, selected, sessionId, showToast])

  const filtered = groups.filter((item) => searchMatch(search, groupNameOf(item), groupIdOf(item)))
  const visibleContacts = contacts.filter((item) => !contactQuery.trim() || searchMatch(contactQuery, item.name, item.phone, item.jid))
  const togglePicked = (phone: string) => setPicked((current) => current.includes(phone) ? current.filter((entry) => entry !== phone) : [...current, phone])

  return (
    <div className="tw-layout">
      <aside className={`tw-sidebar${selected ? ' hidden-mobile' : ''}`}>
        <div className="tw-toolbar">
          <div className="tw-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher un groupe" aria-label="Rechercher un groupe" /></div>
          <button type="button" className="primary-button tw-new" onClick={() => void openCreate()} aria-label="Créer un groupe"><Plus size={16} /></button>
        </div>
        <div className="tw-conversations">
          {!loaded && <TwLoading label="Chargement des groupes" />}
          {loaded && filtered.length === 0 && <p className="terawhats-empty">Aucun groupe.</p>}
          {filtered.map((item) => {
            const name = groupNameOf(item)
            return (
              <div key={groupIdOf(item)} className={`tw-conversation${selected && groupIdOf(selected) === groupIdOf(item) ? ' active' : ''}`}>
                <button type="button" className="tw-conversation-main" onClick={() => void openGroup(item)}>
                  <span className="tw-avatar">{name.slice(0, 1).toUpperCase()}</span>
                  <span className="tw-conversation-copy">
                    <strong>{name}</strong>
                    <small>{memberCount(item.participants) ? membersLabel(memberCount(item.participants)) : 'Groupe'}</small>
                  </span>
                </button>
              </div>
            )
          })}
        </div>
      </aside>

      <section className={`tw-chat${selected ? '' : ' hide-mobile'}`}>
        {selected ? (
          <>
            <header className="tw-chat-header">
              <button type="button" className="secondary-button tw-chat-back" onClick={() => { setSelected(null); setInfo(null) }}><ArrowLeft size={22} /></button>
              <span className="tw-avatar small">{groupNameOf(selected).slice(0, 1).toUpperCase()}</span>
              <div className="tw-chat-id">
                <strong>{groupNameOf(selected)}</strong>
                <small>{loadingInfo ? <span className="tw-inline-spinner"><span className="secure-loading-spinner" aria-hidden="true" /></span> : membersLabel(memberCount(info?.participants ?? selected.participants))}</small>
              </div>
            </header>
            <div className="tw-messages">
              {info?.desc ? <p className="terawhats-empty">{info.desc}</p> : null}
              {editingSubject ? (
                <div className="tw-panel">
                  <div className="tw-panel-head"><strong>Nom du groupe</strong><button type="button" className="close-button" aria-label="Fermer" onClick={() => setEditingSubject(false)}><X size={15} /></button></div>
                  <input className="tw-input" value={subjects} onChange={(event) => setSubjects(event.target.value)} placeholder="Nom du groupe" aria-label="Nom du groupe" />
                  <div className="tw-panel-actions">
                    <button type="button" className="secondary-button" onClick={() => setEditingSubject(false)}>Annuler</button>
                    <button type="button" className="primary-button" onClick={() => void saveSubject()} disabled={busy}><Send size={15} /> Enregistrer</button>
                  </div>
                </div>
              ) : (
                <div className="tw-panel">
                  <div className="tw-panel-head"><strong>Actions du groupe</strong></div>
                  <div className="tw-panel-actions" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
                    {onOpenChat && <button type="button" className="secondary-button" onClick={() => onOpenChat(groupIdOf(selected))}><MessageCircle size={15} /> Ouvrir la conversation</button>}
                    <button type="button" className="secondary-button" onClick={() => setEditingSubject(true)} disabled={busy}>Modifier le nom</button>
                    <button type="button" className="danger-button" onClick={() => setConfirmLeave(true)} disabled={busy}><Trash2 size={14} /> Quitter</button>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="tw-empty">
            <Users size={28} />
            <p>Sélectionnez un groupe ou créez-en un nouveau.</p>
          </div>
        )}
      </section>

      {creating && (
        <div className="tw-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Créer un groupe">
          <div className="tw-dialog" style={{ width: 'min(100%, 460px)' }}>
            <h3>Créer un groupe</h3>
            <input className="tw-input" value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Nom du groupe" aria-label="Nom du groupe" />
            <div className="tw-search"><Search size={15} /><input value={contactQuery} onChange={(event) => setContactQuery(event.target.value)} placeholder="Rechercher un contact" aria-label="Rechercher un contact" /></div>
            <p className="tw-picker-count" role="status">{picked.length} sélectionné{picked.length > 1 ? 's' : ''} · {visibleContacts.length} contact{visibleContacts.length > 1 ? 's' : ''}</p>
            <div className="tw-picker-list" style={{ maxHeight: 240, overflowY: 'auto' }}>
              {visibleContacts.map((item) => (
                <button type="button" key={item.phone} className={`tw-picker-item${picked.includes(item.phone) ? ' active' : ''}`} onClick={() => togglePicked(item.phone)}>
                  <span className="tw-avatar small">{(item.name || item.phone).slice(0, 1).toUpperCase()}</span>
                  <span><strong>{item.name || `+${item.phone}`}</strong><small>+{item.phone}</small></span>
                  {picked.includes(item.phone) && <span className="tw-check">✓</span>}
                </button>
              ))}
              {visibleContacts.length === 0 && <p className="terawhats-empty">Aucun contact disponible.</p>}
            </div>
            <div className="tw-dialog-actions">
              <button type="button" className="secondary-button" onClick={() => setCreating(false)}>Annuler</button>
              <button type="button" className="primary-button" onClick={() => void submitCreate()} disabled={busy || !newName.trim() || picked.length === 0}>Créer</button>
            </div>
          </div>
        </div>
      )}

      {confirmLeave && selected && (
        <div className="tw-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Quitter le groupe">
          <div className="tw-dialog">
            <h3>Quitter le groupe</h3>
            <p>Vous quitterez « {groupNameOf(selected)} ». Les autres membres ne sont pas affectés.</p>
            <div className="tw-dialog-actions">
              <button type="button" className="secondary-button" onClick={() => setConfirmLeave(false)}>Annuler</button>
              <button type="button" className="danger-button" onClick={() => void leave()} disabled={busy}>Quitter</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** Statuts WhatsApp : statuts reçus groupés par auteur + publication d'un nouveau statut. */
export function WhatsAppStatuses({ initData, sessionId, api, post, busy, showToast, onBackHandlerChange }: TwSubProps) {
  const scope = React.useMemo(() => cacheScope(initData), [initData])
  const cacheKey = `statuses:${sessionId}`
  const [authors, setAuthors] = React.useState<StatusAuthor[]>(() => getCachedSection<StatusAuthor[]>(scope, cacheKey, 60_000) || [])
  const [loaded, setLoaded] = React.useState<boolean>(() => Boolean(getCachedSection(scope, cacheKey, 60_000)))
  const [selected, setSelected] = React.useState<StatusAuthor | null>(null)
  const [composing, setComposing] = React.useState(false)
  const [text, setText] = React.useState('')
  const [upload, setUpload] = React.useState<{ data: string; mimetype: string; filename: string; preview: string; kind: 'image' | 'video' } | null>(null)
  const fileRef = React.useRef<HTMLInputElement | null>(null)

  const load = React.useCallback(async ({ force = false } = {}) => {
    if (!sessionId) return
    if (!force && getCachedSection<StatusAuthor[]>(scope, cacheKey, 60_000)) { setLoaded(true); return }
    try {
      const data = await api.get('statuses', { session: sessionId })
      const list = Array.isArray(data?.statuses) ? data.statuses : []
      setAuthors(list); setCachedSection(scope, cacheKey, list)
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Statuts indisponibles.', 'error') }
    finally { setLoaded(true) }
  }, [api, cacheKey, scope, sessionId, showToast])

  React.useEffect(() => { void load() }, [load])

  React.useEffect(() => {
    onBackHandlerChange?.(() => {
      if (composing) { setComposing(false); return true }
      if (selected) { setSelected(null); return true }
      return false
    })
    return () => onBackHandlerChange?.(null)
  }, [composing, onBackHandlerChange, selected])

  const pickFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const isImage = file.type.startsWith('image/')
    const isVideo = file.type.startsWith('video/')
    if (!isImage && !isVideo) { showToast('Choisissez une image ou une vidéo.', 'error'); return }
    if (file.size > 4 * 1024 * 1024) { showToast('Média trop volumineux (4 Mo maximum).', 'error'); return }
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const comma = result.indexOf(',')
      if (comma < 0) return
      setUpload({ data: result.slice(comma + 1), mimetype: file.type, filename: file.name || 'statut', preview: result, kind: isImage ? 'image' : 'video' })
    }
    reader.readAsDataURL(file)
  }

  const publish = React.useCallback(async () => {
    if (busy) return
    if (!text.trim() && !upload) { showToast('Écrivez un texte ou choisissez un média.', 'error'); return }
    try {
      await post(upload
        ? { action: 'status.post', id: sessionId, kind: upload.kind, caption: text, data: upload.data, mimetype: upload.mimetype, filename: upload.filename }
        : { action: 'status.post', id: sessionId, kind: 'text', text })
      showToast('Statut publié.')
      setComposing(false); setText(''); setUpload(null)
      await load({ force: true })
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Publication impossible.', 'error') }
  }, [busy, load, post, sessionId, showToast, text, upload])

  return (
    <div className="tw-layout">
      <aside className={`tw-sidebar${selected || composing ? ' hidden-mobile' : ''}`}>
        <div className="tw-toolbar">
          <div className="tw-search"><Search size={15} /><input placeholder="Statuts récents" aria-label="Statuts récents" disabled /></div>
          <button type="button" className="primary-button tw-new" onClick={() => { setSelected(null); setComposing(true); setText(''); setUpload(null) }} aria-label="Publier un statut"><Plus size={16} /></button>
        </div>
        <div className="tw-conversations">
          {!loaded && <TwLoading label="Chargement des statuts" />}
          {loaded && authors.length === 0 && <p className="terawhats-empty">Aucun statut récent.</p>}
          {authors.map((item) => (
            <div key={item.author_jid} className={`tw-conversation${selected?.author_jid === item.author_jid ? ' active' : ''}`}>
              <button type="button" className="tw-conversation-main" onClick={() => { setComposing(false); setSelected(item) }}>
                <span className="tw-avatar">{(item.author_name || '?').slice(0, 1).toUpperCase()}</span>
                <span className="tw-conversation-copy">
                  <strong>{item.author_name || 'Contact'}</strong>
                  <small>{item.count} statut{item.count > 1 ? 's' : ''}</small>
                </span>
                <time>{formatTime(item.latest_at)}</time>
              </button>
            </div>
          ))}
        </div>
      </aside>

      <section className={`tw-chat${selected || composing ? '' : ' hide-mobile'}`}>
        {composing ? (
          <>
            <header className="tw-chat-header">
              <button type="button" className="secondary-button tw-chat-back" onClick={() => setComposing(false)}><ArrowLeft size={22} /></button>
              <div className="tw-chat-id"><strong>Nouveau statut</strong><small>Visible pendant 24 h</small></div>
            </header>
            <div className="tw-messages">
              <div className="tw-panel">
                <textarea className="tw-input" value={text} onChange={(event) => setText(event.target.value)} placeholder="Ajouter une légende…" aria-label="Légende du statut" style={{ minHeight: 90 }} />
                {upload && (
                  <div className="tw-status-preview">
                    {upload.kind === 'image'
                      ? <img src={upload.preview} alt="Aperçu du statut" />
                      : <video src={upload.preview} controls playsInline />}
                    <button type="button" className="secondary-button" onClick={() => setUpload(null)}>Retirer le média</button>
                  </div>
                )}
                <div className="tw-panel-actions" style={{ justifyContent: 'space-between' }}>
                  <button type="button" className="secondary-button" onClick={() => fileRef.current?.click()} disabled={busy}><ImageIcon size={15} /> Image ou vidéo</button>
                  <input ref={fileRef} type="file" accept="image/*,video/*" hidden onChange={pickFile} />
                  <button type="button" className="primary-button" onClick={() => void publish()} disabled={busy}><Send size={15} /> Publier</button>
                </div>
              </div>
            </div>
          </>
        ) : selected ? (
          <>
            <header className="tw-chat-header">
              <button type="button" className="secondary-button tw-chat-back" onClick={() => setSelected(null)}><ArrowLeft size={22} /></button>
              <span className="tw-avatar small">{(selected.author_name || '?').slice(0, 1).toUpperCase()}</span>
              <div className="tw-chat-id"><strong>{selected.author_name || 'Contact'}</strong><small>{selected.count} statut{selected.count > 1 ? 's' : ''}</small></div>
            </header>
            <div className="tw-messages">
              {selected.items.slice().reverse().map((item) => (
                <div key={item.id} className="tw-row in">
                  <div className="tw-bubble in">
                    <span className="tw-bubble-kind"><StatusKindIcon kind={item.kind} /> {item.kind}</span>
                    {item.body && <span className="tw-bubble-text">{item.body}</span>}
                    <footer><time>{formatTime(item.created_at)}</time></footer>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="tw-empty">
            <Radio size={28} />
            <p>Sélectionnez un statut ou publiez le vôtre.</p>
          </div>
        )}
      </section>
    </div>
  )
}

/** Canaux (newsletters) WhatsApp : liste si Waxum l'expose, sinon édition vers un canal connu. */
export function WhatsAppChannels({ initData, sessionId, api, post, busy, showToast }: TwSubProps) {
  const scope = React.useMemo(() => cacheScope(initData), [initData])
  const cacheKey = `channels:${sessionId}`
  const cachedChannels = getCachedSection<{ supported: boolean; channels: Channel[] }>(scope, cacheKey, 5 * 60_000)
  const [supported, setSupported] = React.useState(cachedChannels?.supported !== false)
  const [channels, setChannels] = React.useState<Channel[]>(cachedChannels?.channels || [])
  const [loaded, setLoaded] = React.useState<boolean>(() => Boolean(cachedChannels))
  const [channelId, setChannelId] = React.useState('')
  const [text, setText] = React.useState('')

  React.useEffect(() => {
    if (!sessionId) return
    let cancelled = false
    void (async () => {
      try {
        const data = await api.get('channels', { session: sessionId })
        if (cancelled) return
        const next = { supported: data?.supported !== false, channels: Array.isArray(data?.channels) ? data.channels : [] }
        setSupported(next.supported); setChannels(next.channels); setCachedSection(scope, cacheKey, next)
      } catch { /* signalé par le message de la section */ }
      finally { if (!cancelled) setLoaded(true) }
    })()
    return () => { cancelled = true }
  }, [api, cacheKey, scope, sessionId])

  const publish = React.useCallback(async () => {
    if (busy) return
    if (!channelId.trim() || !text.trim()) { showToast('Indiquez le canal et le message.', 'error'); return }
    try {
      await post({ action: 'channel.publish', id: sessionId, channelId, text })
      showToast('Message publié sur le canal.')
      setText('')
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Publication impossible.', 'error') }
  }, [busy, channelId, post, sessionId, showToast, text])

  return (
    <div className="tw-layout">
      <aside className="tw-sidebar hidden-mobile">
        <div className="tw-toolbar">
          <div className="tw-search"><Search size={15} /><input placeholder="Canaux" aria-label="Canaux" disabled /></div>
        </div>
        <div className="tw-conversations">
          {!loaded && <TwLoading label="Chargement des canaux" />}
          {loaded && channels.length === 0 && (
            <p className="terawhats-empty">{supported ? 'Aucun canal.' : 'La liste des canaux n’est pas encore exposée.'}</p>
          )}
          {channels.map((item) => (
            <div key={item.id} className="tw-conversation">
              <button type="button" className={`tw-conversation-main${channelId === item.id ? ' active' : ''}`} onClick={() => setChannelId(item.id)}>
                <span className="tw-avatar"><Radio size={15} /></span>
                <span className="tw-conversation-copy">
                  <strong>{item.name}</strong>
                  <small>{item.subscribers} abonné{item.subscribers > 1 ? 's' : ''}</small>
                </span>
              </button>
            </div>
          ))}
        </div>
      </aside>
      <section className="tw-chat">
        <header className="tw-chat-header"><div className="tw-chat-id"><strong>Publier sur un canal</strong><small>Message diffusé aux abonnés</small></div></header>
        <div className="tw-messages">
          <div className="tw-panel">
            <input className="tw-input" value={channelId} onChange={(event) => setChannelId(event.target.value)} placeholder="Identifiant du canal (ex. 120363…@newsletter)" aria-label="Identifiant du canal" />
            <textarea className="tw-input" value={text} onChange={(event) => setText(event.target.value)} placeholder="Message à publier…" aria-label="Message du canal" style={{ minHeight: 100 }} />
            <div className="tw-panel-actions">
              <button type="button" className="primary-button" onClick={() => void publish()} disabled={busy}><Send size={15} /> Publier</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

/** Ligne de destinataire d'une campagne : photo, nom, date, message envoye, et erreur si echec. */
function RecipientRowItem({ recipient, initData, sessionId, name, message }: { recipient: RecipientRow; initData: string; sessionId: string; name: string; message: string }) {
  const label = name || (recipient.phone ? `+${recipient.phone}` : recipient.jid)
  const isSent = recipient.status === 'sent'
  return (
    <div className={`tw-campaign-recipient${isSent ? ' sent' : ' failed'}`}>
      <ContactAvatar initData={initData} sessionId={sessionId} jid={recipient.jid} label={label} small />
      <div className="tw-campaign-recipient-copy">
        <strong>{label}</strong>
        <small>{recipient.phone ? `+${recipient.phone}` : recipient.jid} · {formatTime(recipient.updated_at)}</small>
        {message ? <p className="tw-campaign-recipient-msg">{message.length > 90 ? `${message.slice(0, 90)}…` : message}</p> : null}
        {!isSent && recipient.error ? <em className="tw-campaign-recipient-error">{recipient.error}</em> : null}
      </div>
      <span className={`tw-campaign-chip ${isSent ? 'ok' : 'warn'}`}>{isSent ? '✓' : '✗'}</span>
    </div>
  )
}

/** Campagnes WhatsApp : lancer un message promotionnel à tous contacts ou à une sélection,
 *  suivre les réussites/échecs, relancer les échecs, supprimer une campagne. */
type Campaign = {
  id: string; session_id: string; job_id: string; total: number; sent: number; failed: number;
  status: string; message?: string; created_at: string; updated_at: string
}

function campaignLabel(status: string) {
  if (status === 'completed') return 'Terminée'
  if (status === 'completed_with_failures') return 'Échecs'
  if (status === 'paused') return 'En pause'
  if (status === 'running' || status === 'pending') return 'En cours'
  if (status === 'cancelled') return 'Annulée'
  if (status === 'failed') return 'Échouée'
  return status || 'Inconnue'
}

function campaignTone(status: string) {
  if (status === 'completed') return 'ok'
  if (status === 'completed_with_failures') return 'warn'
  if (status === 'running' || status === 'pending') return 'run'
  return 'bad'
}

export function WhatsAppCampaigns({ initData, sessionId, api, post, busy, showToast, onBackHandlerChange }: TwSubProps) {
  const scope = React.useMemo(() => cacheScope(initData), [initData])
  const cacheKey = `broadcasts:${sessionId}`
  const cachedCampaigns = getCachedSection<Campaign[]>(scope, cacheKey, 30_000)
  const [campaigns, setCampaigns] = React.useState<Campaign[]>(cachedCampaigns || [])
  const [loaded, setLoaded] = React.useState<boolean>(() => Boolean(cachedCampaigns))
  const [composing, setComposing] = React.useState(false)
  const [selected, setSelected] = React.useState<Campaign | null>(null)
  const [text, setText] = React.useState('')
  const [mode, setMode] = React.useState<'all' | 'pick'>('all')
  const [contacts, setContacts] = React.useState<Contact[]>([])
  const [picked, setPicked] = React.useState<string[]>([])
  const [contactQuery, setContactQuery] = React.useState('')
  const [loadingContacts, setLoadingContacts] = React.useState(false)
  const [confirmDelete, setConfirmDelete] = React.useState<Campaign | null>(null)
  const [recipients, setRecipients] = React.useState<RecipientRow[]>([])
  const [recipientFilter, setRecipientFilter] = React.useState<'' | 'sent' | 'failed'>('')
  const [loadingRecipients, setLoadingRecipients] = React.useState(false)
  const [recipientCounts, setRecipientCounts] = React.useState<{ sent: number; failed: number; pending: number } | null>(null)
  const [contactNames, setContactNames] = React.useState<Map<string, string>>(new Map())

  const load = React.useCallback(async ({ force = false } = {}) => {
    if (!sessionId) return
    if (!force && getCachedSection<Campaign[]>(scope, cacheKey, 30_000)) { setLoaded(true); return }
    try {
      const data = await api.get('broadcasts', { limit: '20' })
      const list = Array.isArray(data?.broadcasts) ? data.broadcasts : []
      setCampaigns(list); setCachedSection(scope, cacheKey, list)
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Campagnes indisponibles.', 'error') }
    finally { setLoaded(true) }
  }, [api, cacheKey, scope, sessionId, showToast])

  React.useEffect(() => { void load() }, [load])

  // Rafraîchit pendant qu'une campagne tourne (sans clignotement).
  React.useEffect(() => {
    if (!campaigns.some((item) => ['pending', 'running'].includes(item.status))) return
    const timer = window.setInterval(() => { void load({ force: true }) }, 5000)
    return () => window.clearInterval(timer)
  }, [campaigns, load])

  React.useEffect(() => {
    onBackHandlerChange?.(() => {
      if (confirmDelete) { setConfirmDelete(null); return true }
      if (composing) { setComposing(false); return true }
      if (recipientFilter) { setRecipientFilter(''); return true }
      if (selected) { setSelected(null); return true }
      return false
    })
    return () => onBackHandlerChange?.(null)
  }, [composing, confirmDelete, onBackHandlerChange, recipientFilter, selected])

  const loadRecipients = React.useCallback(async (item: Campaign, status: '' | 'sent' | 'failed') => {
    setLoadingRecipients(true)
    try {
      const data = await api.get('broadcastRecipients', { broadcast: item.id, status })
      setRecipients(Array.isArray(data?.recipients) ? data.recipients : [])
      setRecipientCounts(data?.counts ? { sent: Number(data.counts.sent || 0), failed: Number(data.counts.failed || 0), pending: Number(data.counts.pending || 0) } : null)
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Destinataires indisponibles.', 'error') }
    finally { setLoadingRecipients(false) }
  }, [api, showToast])

  React.useEffect(() => {
    if (!contacts.length) return
    setContactNames(new Map(contacts.map((c) => [c.jid, c.name || `+${c.phone}`])))
  }, [contacts])

  const openRecipients = React.useCallback(async (item: Campaign, status: '' | 'sent' | 'failed') => {
    setRecipientFilter(status)
    setRecipients([])
    setRecipientCounts(null)
    await loadRecipients(item, status)
  }, [loadRecipients])

  const openCompose = React.useCallback(async () => {
    setComposing(true); setText(''); setMode('all'); setPicked([]); setContactQuery('')
    if (contacts.length) return
    setLoadingContacts(true)
    try {
      const data = await api.get('contacts', { session: sessionId })
      setContacts(Array.isArray(data?.contacts) ? data.contacts : [])
    } catch { /* contacts optionnels */ }
    finally { setLoadingContacts(false) }
  }, [api, contacts.length, sessionId])

  const launch = React.useCallback(async () => {
    if (busy) return
    if (!text.trim()) { showToast('Écrivez le message de la campagne.', 'error'); return }
    if (mode === 'pick' && picked.length === 0) { showToast('Sélectionnez au moins un contact.', 'error'); return }
    try {
      const to = mode === 'pick' ? picked : contacts.map((item) => item.phone).filter(Boolean)
      if (to.length === 0) { showToast('Aucun contact WhatsApp disponible.', 'error'); return }
      const result = await post({ action: 'broadcast', id: sessionId, to, text: text.trim() })
      const failed = Number(result?.failed || 0)
      const sent = Number(result?.sent || 0)
      showToast(failed > 0 ? `Campagne lancée (${sent} envoyé(s), ${failed} échec(s) signalé(s)).` : 'Campagne lancée.', 'success')
      setComposing(false)
      await load({ force: true })
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Lancement impossible.', 'error') }
  }, [busy, contacts, load, mode, picked, post, sessionId, showToast, text])

  const retry = React.useCallback(async (item: Campaign) => {
    if (busy) return
    try {
      await post({ action: 'broadcast.retry', broadcastId: item.id })
      showToast('Relance des destinataires en échec lancée.', 'success')
      await load({ force: true })
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Relance impossible.', 'error') }
  }, [busy, load, post, showToast])

  const remove = React.useCallback(async (item: Campaign) => {
    if (busy) return
    try {
      await post({ action: 'broadcast.delete', broadcastId: item.id })
      showToast('Campagne supprimée.')
      setConfirmDelete(null)
      setSelected((current) => current?.id === item.id ? null : current)
      setCampaigns((current) => {
        const next = current.filter((entry) => entry.id !== item.id)
        setCachedSection(scope, cacheKey, next)
        return next
      })
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Suppression impossible.', 'error') }
  }, [busy, cacheKey, post, scope, showToast])

  const visibleContacts = contacts.filter((item) => !contactQuery.trim() || searchMatch(contactQuery, item.name, item.phone, item.jid))
  const togglePicked = (phone: string) => setPicked((current) => current.includes(phone) ? current.filter((entry) => entry !== phone) : [...current, phone])
  const targetCount = mode === 'pick' ? picked.length : contacts.length

  return (
    <div className="tw-layout">
      <aside className={`tw-sidebar${selected || composing ? ' hidden-mobile' : ''}`}>
        <div className="tw-toolbar">
          <div className="tw-search"><Search size={15} /><input placeholder="Campagnes" aria-label="Campagnes" disabled /></div>
          <button type="button" className="primary-button tw-new" onClick={() => void openCompose()} aria-label="Nouvelle campagne"><Plus size={16} /></button>
        </div>
        <div className="tw-conversations">
          {!loaded && <TwLoading label="Chargement des campagnes" />}
          {loaded && campaigns.length === 0 && <p className="terawhats-empty">Aucune campagne.</p>}
          {campaigns.map((item) => (
            <div key={item.id} className={`tw-conversation${selected?.id === item.id ? ' active' : ''}`}>
              <button type="button" className="tw-conversation-main" onClick={() => setSelected(item)}>
                <span className="tw-avatar"><Radio size={15} /></span>
                <span className="tw-conversation-copy">
                  <strong>{item.message ? item.message.slice(0, 40) : 'Campagne'}</strong>
                  <small>{item.sent}/{item.total} envoyés · {item.failed} échec(s)</small>
                </span>
                <span className={`tw-campaign-chip ${campaignTone(item.status)}`}>{campaignLabel(item.status)}</span>
                <time>{formatTime(item.created_at)}</time>
              </button>
            </div>
          ))}
        </div>
      </aside>

      <section className={`tw-chat${selected || composing ? '' : ' hide-mobile'}`}>
        {composing ? (
          <>
            <header className="tw-chat-header">
              <button type="button" className="secondary-button tw-chat-back" onClick={() => setComposing(false)}><ArrowLeft size={22} /></button>
              <div className="tw-chat-id"><strong>Nouvelle campagne</strong><small>{targetCount} destinataire{targetCount > 1 ? 's' : ''}</small></div>
            </header>
            <div className="tw-messages">
              <div className="tw-panel">
                <textarea className="tw-input" value={text} onChange={(event) => setText(event.target.value)} placeholder="Message promotionnel…" aria-label="Message de la campagne" style={{ minHeight: 100 }} />
                <div className="tw-campaign-target" role="group" aria-label="Destinataires">
                  <button type="button" className={mode === 'all' ? 'active' : ''} aria-pressed={mode === 'all'} onClick={() => setMode('all')}>Tous les contacts ({contacts.length})</button>
                  <button type="button" className={mode === 'pick' ? 'active' : ''} aria-pressed={mode === 'pick'} onClick={() => setMode('pick')}>Choisir des contacts</button>
                </div>
                {mode === 'pick' && (
                  <>
                    <div className="tw-search tw-campaign-search"><Search size={14} /><input value={contactQuery} onChange={(event) => setContactQuery(event.target.value)} placeholder="Rechercher un contact" aria-label="Rechercher un contact" /></div>
                    <p className="tw-picker-count" role="status">{picked.length} sélectionné{picked.length > 1 ? 's' : ''}</p>
                    <div className="tw-picker-list" style={{ maxHeight: 220, overflowY: 'auto' }}>
                      {loadingContacts && <TwLoading label="Chargement des contacts" />}
                      {visibleContacts.map((item) => (
                        <button type="button" key={item.phone} className={`tw-picker-item${picked.includes(item.phone) ? ' active' : ''}`} onClick={() => togglePicked(item.phone)}>
                          <span className="tw-avatar small">{(item.name || item.phone).slice(0, 1).toUpperCase()}</span>
                          <span><strong>{item.name || `+${item.phone}`}</strong><small>+{item.phone}</small></span>
                          {picked.includes(item.phone) && <span className="tw-check">✓</span>}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <div className="tw-panel-actions tw-campaign-actions">
                  <button type="button" className="secondary-button" onClick={() => setComposing(false)}>Annuler</button>
                  <button type="button" className="primary-button" onClick={() => void launch()} disabled={busy}><Send size={15} /> Lancer la campagne</button>
                </div>
              </div>
            </div>
          </>
        ) : selected ? (
          <>
            <header className="tw-chat-header">
              <button type="button" className="secondary-button tw-chat-back" onClick={() => setSelected(null)}><ArrowLeft size={22} /></button>
              <div className="tw-chat-id">
                <strong>Campagne</strong>
                <small>{campaignLabel(selected.status)}</small>
              </div>
            </header>
            <div className="tw-messages">
              <div className="tw-panel">
                <p className="tw-campaign-message">{selected.message || '(message non conserve)'}</p>
                <div className="tw-campaign-stats">
                  <button type="button" className={`tw-campaign-stat${recipientFilter === 'sent' ? ' active' : ''}`} onClick={() => void openRecipients(selected, recipientFilter === 'sent' ? '' : 'sent')}>✓ {selected.sent} réussi{selected.sent > 1 ? 's' : ''}</button>
                  <button type="button" className={`tw-campaign-stat${recipientFilter === 'failed' ? ' active' : ''}`} onClick={() => void openRecipients(selected, recipientFilter === 'failed' ? '' : 'failed')}>✗ {selected.failed} échec{selected.failed > 1 ? 's' : ''}</button>
                  <span className="tw-campaign-stat-static">Total {selected.total}</span>
                </div>
                <div className="tw-panel-actions tw-campaign-actions">
                  {selected.failed > 0 && (
                    <button type="button" className="secondary-button" onClick={() => void retry(selected)} disabled={busy || ['pending', 'running'].includes(selected.status)}>Relancer les échecs</button>
                  )}
                  <button type="button" className="danger-button" onClick={() => setConfirmDelete(selected)} disabled={busy}><Trash2 size={14} /> Supprimer</button>
                </div>
                {recipientFilter && (
                  <div className="tw-campaign-recipients" role="region" aria-label={recipientFilter === 'sent' ? 'Destinataires servis' : 'Destinataires en échec'}>
                    <div className="tw-campaign-recipients-head">
                      <strong>{recipientFilter === 'sent' ? 'Messages reçus' : 'Échecs'} · {recipients.length}{recipientCounts ? ` (${recipientFilter === 'sent' ? recipientCounts.sent : recipientCounts.failed})` : ''}</strong>
                      <button type="button" className="close-button" aria-label="Fermer la liste" onClick={() => setRecipientFilter('')}><X size={15} /></button>
                    </div>
                    {loadingRecipients && <TwLoading label="Chargement des destinataires" />}
                    {!loadingRecipients && recipients.length === 0 && (
                      <p className="terawhats-empty">Aucun détail disponible pour cette campagne.</p>
                    )}
                    <div className="tw-campaign-recipients-list">
                      {recipients.map((r) => (
                        <RecipientRowItem key={r.jid} recipient={r} initData={initData} sessionId={sessionId} name={contactNames.get(r.jid) || ''} message={selected.message || ''} />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="tw-empty">
            <Radio size={28} />
            <p>Sélectionnez une campagne ou lancez-en une nouvelle.</p>
          </div>
        )}
      </section>

      {confirmDelete && (
        <div className="tw-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Supprimer la campagne">
          <div className="tw-dialog">
            <h3>Supprimer la campagne</h3>
            <p>Cette campagne et son suivi seront retirés de la liste.</p>
            <div className="tw-dialog-actions">
              <button type="button" className="secondary-button" onClick={() => setConfirmDelete(null)}>Annuler</button>
              <button type="button" className="danger-button" onClick={() => void remove(confirmDelete)} disabled={busy}>Supprimer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
