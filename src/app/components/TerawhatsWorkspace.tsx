'use client'

import React from 'react'
import {
  ArrowLeft, Image as ImageIcon, MapPin, Mic, Paperclip, Plus, Search, Send,
  Trash2, Users, X, MessageCircle, FileText, Video, BarChart3, Contact as ContactIcon,
} from 'lucide-react'
import { NOTIFICATION_DISMISS_MS } from '../../lib/notification-constants'

type Props = { initData: string; onClose: () => void; onBackHandlerChange?: (handler: (() => boolean) | null) => void }

type Session = { id: string; name?: string; phone_number?: string; status?: string; is_logged_in?: boolean }
type Bot = { id: string; name?: string; username?: string; bot_id?: string; enabled?: boolean }
type Conversation = { remote_jid: string; channel: string; title: string; last_message: string; last_kind: string; last_direction: string; last_at: string; message_count: number }
type Message = { id: string; channel: string; direction: string; remote_jid: string; kind: string; body: string; media_name: string; media_mime: string; sender_name: string; status: string; created_at: string }
type Contact = { jid: string; phone: string; name: string }
type Group = { jid?: string; id?: string; subject?: string; name?: string }
type Toast = { message: string; kind: 'success' | 'error' }

const CHANNELS = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'telegram', label: 'Telegram' },
] as const

const KIND_ICON: Record<string, typeof MessageCircle> = {
  image: ImageIcon, audio: Mic, document: FileText, video: Video, poll: BarChart3, location: MapPin, contact: ContactIcon,
}

function formatTime(value: string) {
  if (!value) return ''
  const date = new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z')
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Libreville', hour: '2-digit', minute: '2-digit' }).format(date)
}

export default function TerawhatsWorkspace({ initData, onClose, onBackHandlerChange }: Props) {
  const [sessions, setSessions] = React.useState<Session[]>([])
  const [bots, setBots] = React.useState<Bot[]>([])
  const [channel, setChannel] = React.useState<'whatsapp' | 'telegram'>('whatsapp')
  const [conversations, setConversations] = React.useState<Conversation[]>([])
  const [active, setActive] = React.useState<Conversation | null>(null)
  const [messages, setMessages] = React.useState<Message[]>([])
  const [contacts, setContacts] = React.useState<Contact[]>([])
  const [groups, setGroups] = React.useState<Group[]>([])
  const [pickerOpen, setPickerOpen] = React.useState(false)
  const [pickerQuery, setPickerQuery] = React.useState('')
  const [selectedTargets, setSelectedTargets] = React.useState<string[]>([])
  const [sessionId, setSessionId] = React.useState('')
  const [botId, setBotId] = React.useState('')
  const [text, setText] = React.useState('')
  const [busy, setBusy] = React.useState('')
  const [loading, setLoading] = React.useState(true)
  const [toast, setToast] = React.useState<Toast | null>(null)
  const [menuId, setMenuId] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [composer, setComposer] = React.useState<'text' | 'location' | 'poll' | 'contact'>('text')
  const [location, setLocation] = React.useState({ latitude: '', longitude: '', name: '' })
  const [poll, setPoll] = React.useState({ name: '', options: '' })
  const [contact, setContact] = React.useState({ display_name: '', phone: '' })
  const toastTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const fileInput = React.useRef<HTMLInputElement | null>(null)
  const messagesRef = React.useRef<HTMLDivElement | null>(null)

  const connectedSessions = React.useMemo(() => sessions.filter((item) => item.is_logged_in || item.status === 'logged_in' || item.status === 'connected'), [sessions])
  const noWhatsApp = connectedSessions.length === 0
  const noTelegram = bots.length === 0

  const showToast = React.useCallback((message: string, kind: Toast['kind'] = 'success') => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast({ message, kind })
    toastTimer.current = setTimeout(() => { setToast(null); toastTimer.current = null }, NOTIFICATION_DISMISS_MS)
  }, [])

  React.useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current) }, [])

  const api = React.useCallback(async (view: string, params: Record<string, string> = {}) => {
    const query = new URLSearchParams({ view, ...params }).toString()
    const response = await fetch(`/api/services/terawhats?${query}`, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
    const payload = await response.json().catch(() => null)
    if (!response.ok) throw new Error(payload?.error || 'Service Terawhats momentanément indisponible.')
    return payload
  }, [initData])

  const post = React.useCallback(async (body: Record<string, unknown>) => {
    const response = await fetch('/api/services/terawhats', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData },
      body: JSON.stringify(body),
    })
    const payload = await response.json().catch(() => null)
    if (!response.ok) throw new Error(payload?.error || 'Opération impossible.')
    return payload
  }, [initData])

  const loadOverview = React.useCallback(async () => {
    try {
      const data = await api('overview')
      setSessions(Array.isArray(data?.sessions) ? data.sessions : [])
      setBots(Array.isArray(data?.bots) ? data.bots : [])
      if (!sessionId && data?.sessions?.length) setSessionId(String(data.sessions[0].id))
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Service Terawhats indisponible.', 'error') }
    finally { setLoading(false) }
  }, [api, sessionId, showToast])

  React.useEffect(() => { if (initData) void loadOverview() }, [initData, loadOverview])

  const loadConversations = React.useCallback(async (nextChannel: string) => {
    try {
      const data = await api('conversations', { channel: nextChannel })
      setConversations(Array.isArray(data?.conversations) ? data.conversations : [])
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Conversations indisponibles.', 'error') }
  }, [api, showToast])

  React.useEffect(() => { if (initData) { setActive(null); setMessages([]); void loadConversations(channel) } }, [channel, initData, loadConversations])

  const openConversation = React.useCallback(async (item: Conversation) => {
    setActive(item)
    setSelectedTargets([item.remote_jid.includes('@') && !item.remote_jid.includes('@g.us') ? item.remote_jid.split('@')[0].replace(/\D/g, '') : item.remote_jid])
    try {
      const data = await api('thread', { channel: item.channel, remote_jid: item.remote_jid })
      setMessages(Array.isArray(data?.messages) ? data.messages : [])
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Messages indisponibles.', 'error') }
  }, [api, showToast])

  React.useEffect(() => { const node = messagesRef.current; if (node) node.scrollTop = node.scrollHeight }, [messages, active])

  const openPicker = React.useCallback(async () => {
    setPickerOpen(true); setPickerQuery('')
    if (channel === 'whatsapp' && sessionId && contacts.length === 0) {
      try { const data = await api('contacts', { session: sessionId }); setContacts(Array.isArray(data?.contacts) ? data.contacts : []) }
      catch (cause) { showToast(cause instanceof Error ? cause.message : 'Contacts indisponibles.', 'error') }
    }
    if (channel === 'whatsapp' && sessionId && groups.length === 0) {
      try { const data = await api('groups', { session: sessionId }); setGroups(Array.isArray(data?.groups) ? data.groups : []) } catch { /* options */ }
    }
    if (channel === 'telegram' && !botId && bots.length) setBotId(String(bots[0].id))
  }, [api, bots, channel, contacts.length, groups.length, sessionId, showToast])

  const toggleTarget = (value: string) => setSelectedTargets((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value])

  const sendMessage = React.useCallback(async () => {
    if (channel === 'whatsapp' && noWhatsApp) { showToast('Configurez WhatsApp dans l’administration.', 'error'); return }
    if (channel === 'telegram' && noTelegram) { showToast('Configurez Telegram dans l’administration.', 'error'); return }
    if (selectedTargets.length === 0) {
      showToast('Sélectionnez un contact destinataire.', 'error')
      return
    }
    if (!text.trim() && composer === 'text') { showToast('Saisissez un message.', 'error'); return }
    setBusy('send')
    try {
      if (channel === 'telegram') {
        const target = selectedTargets[0]
        const id = botId || String(bots[0]?.id || '')
        await post({ action: 'message.send', id, kind: 'telegram', botId: id, chatId: target, text })
      } else if (selectedTargets.length > 1) {
        if (!sessionId) throw new Error('Sélectionnez une session WhatsApp.')
        const result = await post({ action: 'broadcast', id: sessionId, to: selectedTargets, text })
        const failed = (result?.results || []).filter((item: { ok: boolean }) => !item.ok).length
        showToast(failed ? `${failed} envoi(s) sur ${selectedTargets.length} ont échoué.` : `Message envoyé à ${selectedTargets.length} contacts.`, failed ? 'error' : 'success')
      } else {
        if (!sessionId) throw new Error('Sélectionnez une session WhatsApp.')
        let payload: Record<string, unknown>
        if (composer === 'location') { if (!location.latitude || !location.longitude) throw new Error('Coordonnées requises.'); payload = { kind: 'location', ...location } }
        else if (composer === 'poll') { const options = poll.options.split('\n').map((item) => item.trim()).filter(Boolean); if (options.length < 2) throw new Error('Deux choix minimum.'); payload = { kind: 'poll', name: poll.name, options } }
        else if (composer === 'contact') { if (!contact.display_name) throw new Error('Nom du contact requis.'); payload = { kind: 'contact', ...contact } }
        else payload = { kind: 'text', text }
        await post({ action: 'message.send', id: sessionId, to: selectedTargets[0], ...payload })
      }
      showToast('Message envoyé.', 'success')
      setText(''); setComposer('text'); setLocation({ latitude: '', longitude: '', name: '' }); setPoll({ name: '', options: '' }); setContact({ display_name: '', phone: '' })
      await loadConversations(channel)
      await loadOverview()
      if (active) await openConversation(active)
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Envoi impossible.', 'error') }
    finally { setBusy('') }
  }, [active, bots, botId, channel, composer, contact, loadConversations, loadOverview, location, noTelegram, noWhatsApp, openConversation, poll, post, selectedTargets, sessionId, showToast, text])

  const sendMedia = React.useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (selectedTargets.length === 0) { showToast('Sélectionnez un contact destinataire.', 'error'); return }
    setBusy('media')
    try {
      const reader = new FileReader()
      const dataUrl = await new Promise<string>((resolve, reject) => { reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('Lecture du fichier impossible.')); reader.readAsDataURL(file) })
      const base64 = dataUrl.split(',')[1] || ''
      const kind = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'document'
      if (!sessionId) throw new Error('Sélectionnez une session WhatsApp.')
      await post({ action: 'message.send', id: sessionId, to: selectedTargets[0], kind, data: base64, mimetype: file.type || 'application/octet-stream', filename: file.name, caption: text })
      showToast('Fichier envoyé.', 'success')
      setText('')
      await loadConversations(channel)
      if (active) await openConversation(active)
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Envoi impossible.', 'error') }
    finally { setBusy('') }
  }, [active, channel, loadConversations, openConversation, post, selectedTargets, sessionId, showToast, text])

  const deleteConversation = React.useCallback(async (item: Conversation) => {
    setBusy('delete')
    try {
      await post({ action: 'conversation.delete', channel: item.channel, remote_jid: item.remote_jid })
      if (active?.remote_jid === item.remote_jid) { setActive(null); setMessages([]) }
      await loadConversations(channel)
      showToast('Conversation supprimée.', 'success')
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Suppression impossible.', 'error') }
    finally { setBusy(''); setMenuId(null) }
  }, [active, channel, loadConversations, post, showToast])

  const deleteMessage = React.useCallback(async (item: Message) => {
    setBusy('delete-msg')
    try {
      await post({ action: 'message.delete', id: item.id })
      setMessages((current) => current.filter((entry) => entry.id !== item.id))
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Suppression impossible.', 'error') }
    finally { setBusy('') }
  }, [post, showToast])

  React.useEffect(() => {
    onBackHandlerChange?.(() => {
      if (pickerOpen) { setPickerOpen(false); return true }
      if (active) { setActive(null); return true }
      return false
    })
    return () => onBackHandlerChange?.(null)
  }, [active, onBackHandlerChange, pickerOpen])

  if (loading) return <div className="tw-shell"><p className="terawhats-empty">Chargement…</p></div>

  const filteredConversations = conversations.filter((item) => {
    const query = search.trim().toLowerCase()
    if (!query) return true
    return item.title.toLowerCase().includes(query) || item.remote_jid.toLowerCase().includes(query) || item.last_message.toLowerCase().includes(query)
  })
  const pickerItems = channel === 'whatsapp'
    ? [
        ...contacts.map((item) => ({ value: item.phone, label: item.name || `+${item.phone}`, sub: `+${item.phone}`, group: 'Contacts' })),
        ...groups.map((item) => ({ value: String(item.jid || item.id || ''), label: String(item.subject || item.name || 'Groupe'), sub: 'Groupe', group: 'Groupes' })),
      ]
    : bots.flatMap((bot) => [] as { value: string; label: string; sub: string; group: string }[])

  return (
    <div className="tw-shell">
      <div className="tw-header">
        <button type="button" className="secondary-button tw-back" onClick={onClose}><ArrowLeft size={16} /> Retour</button>
        <h2 className="tw-title">Terawhats</h2>
        <div className="settings-carousel-nav tw-channel-tabs" role="tablist">
          {CHANNELS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={channel === item.id} className={channel === item.id ? 'active' : ''} onClick={() => setChannel(item.id)}>{item.label}</button>
          ))}
        </div>
      </div>

      <div className="tw-layout">
        <aside className={`tw-sidebar${active ? ' hidden-mobile' : ''}`}>
          <div className="tw-toolbar">
            <div className="tw-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher" aria-label="Rechercher une conversation" /></div>
            <button type="button" className="primary-button tw-new" onClick={() => { setActive(null); void openPicker() }} aria-label="Nouvelle conversation"><Plus size={16} /></button>
          </div>
          {(channel === 'whatsapp' ? noWhatsApp : noTelegram) && (
            <p className="tw-warning">Configurez WhatsApp ou Telegram dans l’administration.</p>
          )}
          <div className="tw-conversations">
            {filteredConversations.length === 0 && <p className="terawhats-empty">Aucune conversation.</p>}
            {filteredConversations.map((item) => (
              <div key={`${item.channel}:${item.remote_jid}`} className={`tw-conversation${active?.remote_jid === item.remote_jid ? ' active' : ''}`}>
                <button type="button" className="tw-conversation-main" onClick={() => { setMenuId(null); void openConversation(item) }}>
                  <span className="tw-avatar">{(item.title || '?').slice(0, 1).toUpperCase()}</span>
                  <span className="tw-conversation-copy">
                    <strong>{item.title || item.remote_jid}</strong>
                    <small>{item.last_message || `[${item.last_kind}]`}</small>
                  </span>
                  <time>{formatTime(item.last_at)}</time>
                </button>
                <button type="button" className="tw-conversation-menu" aria-label="Options" onClick={() => setMenuId(menuId === `${item.channel}:${item.remote_jid}` ? null : `${item.channel}:${item.remote_jid}`)}>⋯</button>
                {menuId === `${item.channel}:${item.remote_jid}` && (
                  <div className="tw-conversation-actions">
                    <button type="button" onClick={() => void deleteConversation(item)} disabled={busy !== ''}><Trash2 size={14} /> Supprimer</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </aside>

        <section className={`tw-chat${active ? '' : ' hide-mobile'}`}>
          {active ? (
            <>
              <header className="tw-chat-header">
                <button type="button" className="secondary-button tw-chat-back" onClick={() => setActive(null)}><ArrowLeft size={16} /></button>
                <div><strong>{active.title || active.remote_jid}</strong><small>{active.remote_jid}</small></div>
              </header>
              <div className="tw-messages" ref={messagesRef}>
                {messages.map((item) => {
                  const Icon = KIND_ICON[item.kind] || MessageCircle
                  return (
                    <div key={item.id} className={`tw-bubble ${item.direction === 'out' ? 'out' : 'in'}`}>
                      {item.kind !== 'text' && <span className="tw-bubble-kind"><Icon size={13} /> {item.kind}{item.media_name ? ` · ${item.media_name}` : ''}</span>}
                      {item.body && <span>{item.body}</span>}
                      <footer><time>{formatTime(item.created_at)}</time><button type="button" aria-label="Supprimer le message" onClick={() => void deleteMessage(item)} disabled={busy !== ''}><X size={12} /></button></footer>
                    </div>
                  )
                })}
                {messages.length === 0 && <p className="terawhats-empty">Aucun message.</p>}
              </div>
            </>
          ) : (
            <div className="tw-empty">
              <MessageCircle size={28} />
              <p>Sélectionnez une conversation ou créez-en une nouvelle.</p>
            </div>
          )}

          <div className="tw-composer">
            {(selectedTargets.length > 0 || active) && (
              <div className="tw-targets">
                {selectedTargets.slice(0, 4).map((target) => (
                  <span className="tw-target" key={target}>{(contacts.find((entry) => entry.phone === target)?.name) || target}<button type="button" aria-label="Retirer" onClick={() => toggleTarget(target)}><X size={12} /></button></span>
                ))}
                {selectedTargets.length > 4 && <span className="tw-target">+{selectedTargets.length - 4}</span>}
                <button type="button" className="tw-target-add" onClick={() => void openPicker()}><Users size={13} /> Destinataires</button>
              </div>
            )}
            {composer === 'text' && (
              <div className="tw-composer-row">
                <button type="button" className="composer-tool" title="Média" aria-label="Envoyer un média" onClick={() => fileInput.current?.click()} disabled={busy !== ''}><Paperclip size={18} /></button>
                <input ref={fileInput} type="file" hidden onChange={sendMedia} />
                <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Écrire un message…" aria-label="Message" />
                <button type="button" className="composer-tool" title="Localisation" aria-label="Localisation" onClick={() => setComposer('location')}><MapPin size={18} /></button>
                <button type="button" className="composer-tool" title="Sondage" aria-label="Sondage" onClick={() => setComposer('poll')}><BarChart3 size={18} /></button>
                <button type="button" className="composer-tool" title="Contact" aria-label="Contact" onClick={() => setComposer('contact')}><ContactIcon size={18} /></button>
                <button type="button" className="primary-button tw-send" onClick={() => void sendMessage()} disabled={busy !== ''} aria-label="Envoyer"><Send size={16} /></button>
              </div>
            )}
            {composer === 'location' && (
              <div className="tw-extra">
                <input value={location.latitude} onChange={(event) => setLocation({ ...location, latitude: event.target.value })} placeholder="Latitude" aria-label="Latitude" />
                <input value={location.longitude} onChange={(event) => setLocation({ ...location, longitude: event.target.value })} placeholder="Longitude" aria-label="Longitude" />
                <input value={location.name} onChange={(event) => setLocation({ ...location, name: event.target.value })} placeholder="Lieu" aria-label="Lieu" />
                <button type="button" className="primary-button" onClick={() => void sendMessage()} disabled={busy !== ''}><Send size={15} /> Envoyer</button>
                <button type="button" className="secondary-button" onClick={() => setComposer('text')}>Annuler</button>
              </div>
            )}
            {composer === 'poll' && (
              <div className="tw-extra">
                <input value={poll.name} onChange={(event) => setPoll({ ...poll, name: event.target.value })} placeholder="Question" aria-label="Question" />
                <textarea value={poll.options} onChange={(event) => setPoll({ ...poll, options: event.target.value })} placeholder="Un choix par ligne" rows={3} aria-label="Choix" />
                <button type="button" className="primary-button" onClick={() => void sendMessage()} disabled={busy !== ''}><Send size={15} /> Envoyer</button>
                <button type="button" className="secondary-button" onClick={() => setComposer('text')}>Annuler</button>
              </div>
            )}
            {composer === 'contact' && (
              <div className="tw-extra">
                <input value={contact.display_name} onChange={(event) => setContact({ ...contact, display_name: event.target.value })} placeholder="Nom du contact" aria-label="Nom du contact" />
                <input value={contact.phone} onChange={(event) => setContact({ ...contact, phone: event.target.value })} placeholder="Téléphone" aria-label="Téléphone" />
                <button type="button" className="primary-button" onClick={() => void sendMessage()} disabled={busy !== ''}><Send size={15} /> Envoyer</button>
                <button type="button" className="secondary-button" onClick={() => setComposer('text')}>Annuler</button>
              </div>
            )}
          </div>
        </section>
      </div>

      {pickerOpen && (
        <div className="tw-picker-backdrop" role="dialog" aria-label="Choisir un destinataire">
          <div className="tw-picker">
            <header><strong>Destinataires</strong><button type="button" className="close-button" aria-label="Fermer" onClick={() => setPickerOpen(false)}><X size={16} /></button></header>
            {channel === 'whatsapp' && (
              <select value={sessionId} onChange={(event) => { setSessionId(event.target.value); setContacts([]); setGroups([]) }} aria-label="Session" disabled={noWhatsApp}>
                {sessions.length === 0 && <option value="">Aucune session</option>}
                {sessions.map((item) => <option key={item.id} value={item.id}>{item.name || item.id}</option>)}
              </select>
            )}
            <div className="tw-search"><Search size={15} /><input value={pickerQuery} onChange={(event) => setPickerQuery(event.target.value)} placeholder="Rechercher un contact" aria-label="Rechercher un contact" /></div>
            <div className="tw-picker-list">
              {pickerItems.filter((item) => {
                const query = pickerQuery.trim().toLowerCase()
                return !query || item.label.toLowerCase().includes(query) || item.sub.toLowerCase().includes(query) || item.value.includes(query.replace(/\D/g, ''))
              }).map((item) => (
                <button type="button" key={`${item.group}:${item.value}`} className={`tw-picker-item${selectedTargets.includes(item.value) ? ' active' : ''}`} onClick={() => toggleTarget(item.value)}>
                  <span className="tw-avatar small">{item.label.slice(0, 1).toUpperCase()}</span>
                  <span><strong>{item.label}</strong><small>{item.group} · {item.sub}</small></span>
                  {selectedTargets.includes(item.value) && <span className="tw-check">✓</span>}
                </button>
              ))}
              {pickerItems.length === 0 && <p className="terawhats-empty">Aucun contact disponible.</p>}
            </div>
            {channel === 'telegram' && bots.length > 0 && (
              <select value={botId} onChange={(event) => setBotId(event.target.value)} aria-label="Bot Telegram">
                {bots.map((bot) => <option key={bot.id} value={bot.id}>{bot.name || bot.username || bot.id}</option>)}
              </select>
            )}
            {channel === 'telegram' && (
              <p className="terawhats-empty">Pour Telegram, ouvrez directement une conversation existante depuis la liste.</p>
            )}
            <button type="button" className="primary-button" onClick={() => setPickerOpen(false)}>Terminé ({selectedTargets.length})</button>
          </div>
        </div>
      )}

      {toast && <div className={`toast notification-surface ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'} aria-live={toast.kind === 'error' ? 'assertive' : 'polite'}><span>{toast.message}</span><button onClick={() => setToast(null)} aria-label="Fermer"><X size={16} /></button></div>}
    </div>
  )
}
