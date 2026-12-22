'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, QrCode, RefreshCw, Send, Trash2, Plus, Bot, Phone, LogOut, X } from 'lucide-react'
import { NOTIFICATION_DISMISS_MS } from '../../lib/notification-constants'
import { searchMatch } from '../../lib/search-match'
import { ConfirmDialog } from '../components/AppDialogs'

type Session = { id: string; name: string; phone_number: string; push_name?: string; status: string; is_logged_in: boolean }
type BotRow = { id: string; name: string; username: string; bot_id: string; enabled: boolean }
type ManagedState = { configured: boolean; ready: boolean; manager?: string; name?: string }
type ChatRow = { id: string; bot_id: string; chat_id: string; title: string; type: string; username?: string }
type MessageRow = { id: string; channel: string; direction: string; remote_jid: string; body: string; sender_name?: string; created_at: string; kind?: string; status?: string }

const statusLabel: Record<string, string> = { logged_in: 'Connecté', connected: 'Connecté', waiting_for_qr: 'En attente du QR', connecting: 'Connexion…', disconnected: 'Déconnecté', waiting_for_pair_code: 'Code de jumelage' }
const STATUS_LABEL = (value: string) => statusLabel[value] || value || 'Inconnu'

export default function TerawhatsPanel({ initData, apiBase = '/api/admin/terawhats' }: { initData: string; apiBase?: string }) {
  const [tab, setTab] = useState<'whatsapp' | 'telegram' | 'messages'>('whatsapp')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' } | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [sessions, setSessions] = useState<Session[]>([])
  const [bots, setBots] = useState<BotRow[]>([])
  const [chats, setChats] = useState<Record<string, ChatRow[]>>({})
  const [messages, setMessages] = useState<MessageRow[]>([])
  const [newSessionId, setNewSessionId] = useState('')
  const [newSessionName, setNewSessionName] = useState('')
  const [newToken, setNewToken] = useState('')
  const [newBotName, setNewBotName] = useState('')
  const [managed, setManaged] = useState<ManagedState>({ configured: false, ready: false })
  const [managedName, setManagedName] = useState('')
  const [managedLink, setManagedLink] = useState<{ url: string; username: string } | null>(null)
  const [waSend, setWaSend] = useState<{ session: string; to: string; text: string; url: string; filename: string; caption: string }>({ session: '', to: '', text: '', url: '', filename: '', caption: '' })
  const [contacts, setContacts] = useState<{ jid: string; phone: string; name: string }[]>([])
  const [contactsTotal, setContactsTotal] = useState(0)
  const [contactsFor, setContactsFor] = useState<string | null>(null)
  const [contactQuery, setContactQuery] = useState('')
  const [tgSend, setTgSend] = useState<{ bot: string; chatId: string; text: string }>({ bot: '', chatId: '', text: '' })
  const [newChat, setNewChat] = useState<{ bot: string; chatId: string }>({ bot: '', chatId: '' })
  const [qrImage, setQrImage] = useState<{ session: string; src: string; status: string } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'session'; id: string; label: string } | { kind: 'bot'; id: string; label: string } | null>(null)

  const headers = { 'content-type': 'application/json', 'x-telegram-init-data': initData }

  const request = useCallback(async (path: string, init?: RequestInit) => {
    const response = await fetch(path, { ...init, headers: { ...headers, ...(init?.headers || {}) }, cache: 'no-store' })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(payload.error || 'Service Terawhats indisponible.')
    return payload
  }, [initData, apiBase])

  const showToast = useCallback((message: string, kind: 'success' | 'error' = 'success') => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast({ message, kind })
    toastTimer.current = setTimeout(() => { setToast(null); toastTimer.current = null }, NOTIFICATION_DISMISS_MS)
  }, [])

  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current) }, [])

  const load = useCallback(async (initial = false) => {
    if (initial) setLoading(true)
    try {
      const [overview, list] = await Promise.all([
        request(apiBase),
        request(`${apiBase}?view=messages&limit=50`),
      ])
      setSessions(overview.sessions || []); setBots(overview.bots || []); setMessages(list.messages || [])
      setManaged(overview.managed || { configured: false, ready: false })
      const chatMap: Record<string, ChatRow[]> = {}
      for (const bot of overview.bots || []) {
        const data = await request(`${apiBase}?view=chats&bot=${encodeURIComponent(bot.id)}`).catch(() => ({ chats: [] }))
        chatMap[bot.id] = data.chats || []
      }
      setChats(chatMap)
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Service Terawhats indisponible.', 'error') }
    finally { if (initial) setLoading(false) }
  }, [request, showToast])

  useEffect(() => { if (initData) void load(true) }, [initData, load])

  async function loadContacts(sessionId: string) {
    if (!sessionId) { showToast('Choisissez une session.', 'error'); return }
    if (contactsFor === sessionId && contacts.length) { setContactsFor(null); return }
    setBusy(`contacts:${sessionId}`)
    try {
      const data = await request(`${apiBase}?view=contacts&session=${encodeURIComponent(sessionId)}`) as { contacts?: { jid: string; phone: string; name: string }[]; total?: number }
      setContacts(Array.isArray(data?.contacts) ? data.contacts : []); setContactsTotal(Number(data?.total || data?.contacts?.length || 0))
      setContactsFor(sessionId); setContactQuery('')
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Contacts indisponibles.', 'error') }
    finally { setBusy('') }
  }

  async function act(label: string, body: Record<string, unknown>, success: string, resultMessage?: (result: any) => { message: string; kind: 'success' | 'error' }) {
    setBusy(label); setToast(null)
    try {
      const result = await request(apiBase, { method: 'POST', body: JSON.stringify(body) })
      const outcome = resultMessage ? resultMessage(result) : { message: success, kind: 'success' as const }
      showToast(outcome.message, outcome.kind); await load()
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Opération impossible.', 'error') }
    finally { setBusy('') }
  }

  async function createManagedBot() {
    if (!managedName.trim()) { showToast('Indiquez le nom du bot.', 'error'); return }
    setBusy('botmanaged'); setToast(null)
    try {
      const result = await request(apiBase, { method: 'POST', body: JSON.stringify({ action: 'bot.managed.link', name: managedName.trim() }) }) as { url?: string; username?: string }
      if (result?.url) {
        setManagedLink({ url: result.url, username: String(result.username || '') })
        setManagedName('')
      }
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Création indisponible.', 'error') }
    finally { setBusy('') }
  }

  const qrTimer = useRef<ReturnType<typeof setInterval> | null>(null)

  const stopQrRefresh = useCallback(() => {
    if (qrTimer.current) { clearInterval(qrTimer.current); qrTimer.current = null }
  }, [])

  const renderQr = useCallback(async (sessionId: string) => {
    const qr = await request(`${apiBase}?view=qr&session=${encodeURIComponent(sessionId)}`)
    const code = Array.isArray(qr.qr_codes) ? qr.qr_codes[0] : ''
    const status = String(qr.status || '')
    if (!code || status === 'logged_in' || status === 'connected') {
      stopQrRefresh()
      if (status === 'logged_in' || status === 'connected') { setQrImage(null); void load() }
      return
    }
    const QR = (await import('qrcode')).default
    const svg = await QR.toString(code, { type: 'svg', margin: 1, width: 260, errorCorrectionLevel: 'L' })
    setQrImage({ session: sessionId, src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, status })
  }, [apiBase, load, request, stopQrRefresh])

  async function showQr(sessionId: string) {
    setBusy(`qr:${sessionId}`); setToast(null)
    stopQrRefresh()
    try {
      await renderQr(sessionId)
      // Le QR WhatsApp se renouvelle environ toutes les 60 s : on re-affiche le code courant.
      qrTimer.current = setInterval(() => { void renderQr(sessionId).catch(() => undefined) }, 5000)
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'QR code indisponible.', 'error') }
    finally { setBusy('') }
  }

  function closeQr() { stopQrRefresh(); setQrImage(null); void load() }

  useEffect(() => stopQrRefresh, [stopQrRefresh])

  if (loading) return <section className="admin-panel"><div className="panel-heading"><h3>Terawhats</h3></div><div className="admin-loading-center" role="status" aria-live="polite" aria-busy="true"><span className="secure-loading-spinner" style={{ '--spinner-color': '#d42e5b' } as React.CSSProperties} aria-hidden="true" /></div></section>

  return <section className="admin-panel terawhats-panel">
    <div className="terawhats-toolbar"><button type="button" className="secondary-button" onClick={() => void load()}><RefreshCw size={15} /> Rafraîchir</button></div>
    <div className="settings-carousel-nav" role="tablist">
      <button type="button" role="tab" aria-selected={tab === 'whatsapp'} onClick={() => setTab('whatsapp')}>WhatsApp</button>
      <button type="button" role="tab" aria-selected={tab === 'telegram'} onClick={() => setTab('telegram')}>Telegram</button>
      <button type="button" role="tab" aria-selected={tab === 'messages'} onClick={() => setTab('messages')}>Messages</button>
    </div>

    {tab === 'whatsapp' && <>
      <div className="terawhats-block">
        <h4><Phone size={16} /> Sessions WhatsApp</h4>
        {sessions.length === 0 && <p className="terawhats-empty">Aucune session.</p>}
        <div className="terawhats-list">{sessions.map(session => <article className="terawhats-card" key={session.id}>
          <div><strong>{session.name || session.id}</strong><small>{session.phone_number || 'Numéro non lié'} · {STATUS_LABEL(session.status)}</small></div>
          <div className="terawhats-actions">
            <button type="button" className="secondary-button has-tooltip" disabled={busy !== ''} onClick={() => void showQr(session.id)} aria-label="QR code" data-tooltip="QR code — lier ou relier le numéro"><QrCode size={15} /> QR code</button>
            <button type="button" className="secondary-button has-tooltip" disabled={busy !== ''} onClick={() => void act(`reconnect:${session.id}`, { action: 'session.reconnect', id: session.id }, 'Reconnexion demandée.')} aria-label="Reconnecter la session" data-tooltip="Reconnecter la session"><RefreshCw size={15} /></button>
            <button type="button" className="secondary-button has-tooltip" disabled={busy !== ''} onClick={() => void act(`webhook:${session.id}`, { action: 'session.webhook', id: session.id }, 'Webhook actif sur cette session.')} aria-label="Activer le webhook" data-tooltip="Webhook — recevoir les messages entrants (notifications WhatsApp)">Webhook</button>
            {session.is_logged_in && <button type="button" className="secondary-button has-tooltip" disabled={busy !== ''} onClick={() => void act(`logout:${session.id}`, { action: 'session.logout', id: session.id }, 'Session déconnectée.')} aria-label="Déconnecter" data-tooltip="Déconnecter le numéro (sans supprimer la session)"><LogOut size={15} /></button>}
            <button type="button" className="secondary-button danger has-tooltip" disabled={busy !== ''} onClick={() => setDeleteTarget({ kind: 'session', id: session.id, label: session.name || session.id })} aria-label="Supprimer la session" data-tooltip="Supprimer la session"><Trash2 size={15} /></button>
          </div>
        </article>)}</div>
        <div className="terawhats-form-row">
          <input value={newSessionId} onChange={event => setNewSessionId(event.target.value.replace(/[^A-Za-z0-9_-]/g, ''))} placeholder="Identifiant" aria-label="Identifiant de session" />
          <input value={newSessionName} onChange={event => setNewSessionName(event.target.value)} placeholder="Nom" aria-label="Nom du numéro" />
          <button type="button" className="primary-button" disabled={busy !== '' || !newSessionId} onClick={() => void act('create', { action: 'session.create', id: newSessionId, name: newSessionName }, 'Session créée. Affichez le QR code.', (result) => (result?.reused || result?.session?.reused)
            ? { message: 'Cet identifiant de session est déjà utilisé.', kind: 'error' }
            : { message: 'Session créée. Affichez le QR code.', kind: 'success' })}><Plus size={15} /> Ajouter</button>
        </div>
      </div>

      {qrImage && <div className="terawhats-qr">
        <div><h4>Lier le numéro — {qrImage.session}</h4><p className="terawhats-empty">Scannez dans WhatsApp → Appareils liés. {STATUS_LABEL(qrImage.status)}</p>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={qrImage.src} alt="QR code WhatsApp" width={260} height={260} /></div>
        <button type="button" className="secondary-button" onClick={closeQr}>Fermer</button>
      </div>}

      <div className="terawhats-block">
        <h4><Send size={16} /> Envoyer un message</h4>
        <div className="terawhats-form-row">
          <select value={waSend.session} onChange={event => setWaSend({ ...waSend, session: event.target.value })} aria-label="Session"><option value="">Session</option>{sessions.map(session => <option key={session.id} value={session.id}>{session.name || session.id}</option>)}</select>
          <input value={waSend.to} onChange={event => setWaSend({ ...waSend, to: event.target.value })} placeholder="Destinataire" aria-label="Destinataire" />
          <button type="button" className="secondary-button" disabled={busy !== '' || !waSend.session} onClick={() => void loadContacts(waSend.session)}>Contacts</button>
        </div>
        {contactsFor === waSend.session && contacts.length > 0 && (
          <div className="terawhats-contacts">
            <div className="terawhats-form-row">
              <input value={contactQuery} onChange={event => setContactQuery(event.target.value)} placeholder="Rechercher un contact" aria-label="Rechercher un contact" />
              <span className="terawhats-empty">{contactsTotal} contact{contactsTotal > 1 ? 's' : ''}</span>
            </div>
            <div className="terawhats-contact-list" role="listbox" aria-label="Contacts WhatsApp">
              {contacts
                .filter(contact => searchMatch(contactQuery, contact.name || '', contact.phone || ''))
                .map(contact => (
                  <button
                    key={contact.jid}
                    type="button"
                    role="option"
                    className={`terawhats-contact${waSend.to === contact.phone ? ' active' : ''}`}
                    onClick={() => { setWaSend({ ...waSend, to: contact.phone }); setContactsFor(null) }}
                  >
                    <span className="terawhats-contact-name">{contact.name || contact.phone}</span>
                    <span className="terawhats-contact-phone">+{contact.phone}</span>
                  </button>
                ))}
            </div>
          </div>
        )}
        <textarea value={waSend.text} onChange={event => setWaSend({ ...waSend, text: event.target.value })} placeholder="Message" rows={3} aria-label="Message" />
        <div className="terawhats-form-row">
          <input value={waSend.url} onChange={event => setWaSend({ ...waSend, url: event.target.value })} placeholder="Lien du PDF" aria-label="URL du document" />
          <input value={waSend.filename} onChange={event => setWaSend({ ...waSend, filename: event.target.value })} placeholder="Nom du fichier" aria-label="Nom du fichier" />
          <button type="button" className="primary-button" disabled={busy !== '' || !waSend.session || !waSend.to || (!waSend.text && !waSend.url)} onClick={() => void act('wa-send', { action: 'session.send', id: waSend.session, to: waSend.to, text: waSend.text, url: waSend.url || undefined, kind: 'document', filename: waSend.filename || 'document.pdf', caption: waSend.caption || waSend.text }, 'Message WhatsApp envoyé.')}><Send size={15} /> Envoyer</button>
        </div>
      </div>
    </>}

    {tab === 'telegram' && <>
      <div className="terawhats-block">
        <h4><Bot size={16} /> Bots Telegram</h4>
        {bots.length === 0 && <p className="terawhats-empty">Aucun bot enregistré.</p>}
        <div className="terawhats-list">{bots.map(bot => <article className="terawhats-card" key={bot.id}>
          <div><strong>{bot.name} {bot.username ? <span className="terawhats-muted">@{bot.username}</span> : null}</strong><small>{bot.enabled ? 'Actif' : 'Désactivé'} · {(chats[bot.id] || []).length} chat(s) suivi(s)</small></div>
          <div className="terawhats-actions">
            <button type="button" className="secondary-button" disabled={busy !== ''} onClick={() => void act(`sync:${bot.id}`, { action: 'bot.sync', id: bot.id }, 'Chats synchronisés.')}><RefreshCw size={15} /> Synchroniser</button>
            <button type="button" className="secondary-button" disabled={busy !== ''} onClick={() => void act(`toggle:${bot.id}`, { action: 'bot.update', id: bot.id, enabled: !bot.enabled }, bot.enabled ? 'Bot désactivé.' : 'Bot activé.')}>{bot.enabled ? 'Désactiver' : 'Activer'}</button>
            <button type="button" className="secondary-button danger" disabled={busy !== ''} onClick={() => setDeleteTarget({ kind: 'bot', id: bot.id, label: bot.name })}><Trash2 size={15} /></button>
          </div>
        </article>)}</div>
        {managed.configured && managed.ready && (
          <div className="terawhats-managed">
            <div className="terawhats-form-row">
              <input value={managedName} onChange={event => setManagedName(event.target.value)} placeholder="Nom du nouveau bot" aria-label="Nom du nouveau bot" />
              <button type="button" className="primary-button has-tooltip" disabled={busy !== '' || !managedName.trim()} onClick={() => void createManagedBot()} aria-label="Créer le bot" data-tooltip="Créer le bot dans Telegram — le jeton est récupéré automatiquement"><Plus size={15} /> Créer le bot</button>
            </div>
            {managedLink && (
              <div className="terawhats-managed-link">
                <p className="terawhats-empty">Confirmez la création dans Telegram, puis revenez ici : le bot sera ajouté automatiquement.</p>
                <div className="terawhats-form-row">
                  <a className="secondary-button" href={managedLink.url} target="_blank" rel="noreferrer">Ouvrir Telegram</a>
                  <span className="terawhats-muted">{managedLink.username ? `@${managedLink.username}` : ''}</span>
                  <button type="button" className="secondary-button" onClick={() => setManagedLink(null)}>Fermer</button>
                </div>
              </div>
            )}
          </div>
        )}
        <div className="terawhats-form-row">
          <input value={newToken} onChange={event => setNewToken(event.target.value)} placeholder="Jeton BotFather (123456:AA…)" aria-label="Jeton du bot" />
          <input value={newBotName} onChange={event => setNewBotName(event.target.value)} placeholder="Nom du bot" aria-label="Nom du bot" />
          <button type="button" className="primary-button" disabled={busy !== '' || !newToken} onClick={() => { void act('botadd', { action: 'bot.add', token: newToken, name: newBotName }, 'Bot ajouté.').then(() => { setNewToken(''); setNewBotName('') }) }}><Plus size={15} /> Ajouter un bot</button>
        </div>
      </div>

      {bots.map(bot => <div className="terawhats-block" key={`chats-${bot.id}`}>
        <h4>Chats de {bot.name}</h4>
        {(chats[bot.id] || []).length === 0 && <p className="terawhats-empty">Aucun chat suivi. Ajoutez un groupe ou canal par son identifiant numérique (ex. -1001234567890).</p>}
        <div className="terawhats-list">{(chats[bot.id] || []).map(chat => <article className="terawhats-card" key={chat.id}>
          <div><strong>{chat.title || chat.chat_id}</strong><small>{chat.type} · {chat.chat_id}</small></div>
          <button type="button" className="secondary-button danger" disabled={busy !== ''} onClick={() => void act(`chatrm:${chat.id}`, { action: 'bot.chat.remove', id: chat.id }, 'Chat retiré.')}><Trash2 size={15} /></button>
        </article>)}</div>
        <div className="terawhats-form-row">
          <input value={newChat.bot === bot.id ? newChat.chatId : ''} onChange={event => setNewChat({ bot: bot.id, chatId: event.target.value })} placeholder="Identifiant du groupe / canal" aria-label="Identifiant du chat" />
          <button type="button" className="secondary-button" disabled={busy !== '' || newChat.bot !== bot.id || !newChat.chatId} onClick={() => void act(`chatadd:${bot.id}`, { action: 'bot.chat.add', id: bot.id, chatId: newChat.chatId }, 'Chat ajouté.')}><Plus size={15} /> Ajouter</button>
        </div>
      </div>)}

      <div className="terawhats-block">
        <h4><Send size={16} /> Envoyer un message Telegram</h4>
        <div className="terawhats-form-row">
          <select value={tgSend.bot} onChange={event => setTgSend({ ...tgSend, bot: event.target.value })} aria-label="Bot"><option value="">Choisir un bot</option>{bots.filter(bot => bot.enabled).map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}</select>
          <input value={tgSend.chatId} onChange={event => setTgSend({ ...tgSend, chatId: event.target.value })} placeholder="Chat ID (groupe/canal)" aria-label="Chat ID" />
        </div>
        <textarea value={tgSend.text} onChange={event => setTgSend({ ...tgSend, text: event.target.value })} placeholder="Message" rows={3} aria-label="Message Telegram" />
        <button type="button" className="primary-button" disabled={busy !== '' || !tgSend.bot || !tgSend.chatId || !tgSend.text} onClick={() => void act('tg-send', { action: 'bot.send', id: tgSend.bot, chatId: tgSend.chatId, text: tgSend.text }, 'Message Telegram envoyé.')}><Send size={15} /> Envoyer</button>
      </div>
    </>}

    {tab === 'messages' && <div className="terawhats-block">
      <h4>Messages récents</h4>
      {messages.length === 0 && <p className="terawhats-empty">Aucun message enregistré pour le moment.</p>}
      <div className="terawhats-messages">{messages.map(message => <article className={`terawhats-message ${message.direction === 'in' ? 'in' : 'out'}`} key={message.id}>
        <div className="terawhats-message-meta">{message.channel === 'whatsapp' ? 'WhatsApp' : 'Telegram'} · {message.direction === 'in' ? 'Reçu' : 'Envoyé'} · {message.remote_jid}{message.sender_name ? ` · ${message.sender_name}` : ''}<span>{message.created_at}</span></div>
        <p>{message.body || `[${message.kind || 'média'}]`}</p>
      </article>)}</div>
    </div>}

    <ConfirmDialog
      open={Boolean(deleteTarget)}
      title={deleteTarget?.kind === 'bot' ? 'Supprimer ce bot ?' : 'Supprimer cette session ?'}
      message={deleteTarget ? (deleteTarget.kind === 'bot' ? `Le bot « ${deleteTarget.label} » sera retiré de Terawhats. Cette action est irréversible.` : `La session WhatsApp « ${deleteTarget.label} » sera supprimée. Le numéro ne sera plus relié et les envois en cours sur cette session s'arrêteront.`) : undefined}
      confirmLabel="Supprimer"
      cancelLabel="Annuler"
      danger
      busy={busy !== ''}
      onCancel={() => { if (busy === '') setDeleteTarget(null) }}
      onConfirm={() => { const target = deleteTarget; if (!target) return; if (target.kind === 'bot') void act(`botdelete:${target.id}`, { action: 'bot.delete', id: target.id }, 'Bot supprimé.').finally(() => setDeleteTarget(null)); else void act(`delete:${target.id}`, { action: 'session.delete', id: target.id }, 'Session supprimée.').finally(() => setDeleteTarget(null)) }}
    />
    {toast && <div className={`toast notification-surface ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'} aria-live={toast.kind === 'error' ? 'assertive' : 'polite'}><span>{toast.message}</span><button onClick={() => setToast(null)} aria-label="Fermer"><X size={16} /></button></div>}
  </section>
}
