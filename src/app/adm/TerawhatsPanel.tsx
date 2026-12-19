'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, QrCode, RefreshCw, Send, Trash2, Plus, Bot, Phone, LogOut } from 'lucide-react'

type Session = { id: string; name: string; phone_number: string; push_name?: string; status: string; is_logged_in: boolean }
type BotRow = { id: string; name: string; username: string; bot_id: string; enabled: boolean }
type ChatRow = { id: string; bot_id: string; chat_id: string; title: string; type: string; username?: string }
type MessageRow = { id: string; channel: string; direction: string; remote_jid: string; body: string; sender_name?: string; created_at: string; kind?: string; status?: string }

const statusLabel: Record<string, string> = { logged_in: 'Connecté', connected: 'Connecté', waiting_for_qr: 'En attente du QR', connecting: 'Connexion…', disconnected: 'Déconnecté', waiting_for_pair_code: 'Code de jumelage' }
const STATUS_LABEL = (value: string) => statusLabel[value] || value || 'Inconnu'

export default function TerawhatsPanel({ initData }: { initData: string }) {
  const [tab, setTab] = useState<'whatsapp' | 'telegram' | 'messages'>('whatsapp')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [sessions, setSessions] = useState<Session[]>([])
  const [bots, setBots] = useState<BotRow[]>([])
  const [chats, setChats] = useState<Record<string, ChatRow[]>>({})
  const [messages, setMessages] = useState<MessageRow[]>([])
  const [newSessionId, setNewSessionId] = useState('')
  const [newSessionName, setNewSessionName] = useState('')
  const [newToken, setNewToken] = useState('')
  const [newBotName, setNewBotName] = useState('')
  const [waSend, setWaSend] = useState<{ session: string; to: string; text: string; url: string; filename: string; caption: string }>({ session: '', to: '', text: '', url: '', filename: '', caption: '' })
  const [tgSend, setTgSend] = useState<{ bot: string; chatId: string; text: string }>({ bot: '', chatId: '', text: '' })
  const [newChat, setNewChat] = useState<{ bot: string; chatId: string }>({ bot: '', chatId: '' })
  const [qrImage, setQrImage] = useState<{ session: string; src: string; status: string } | null>(null)

  const headers = { 'content-type': 'application/json', 'x-telegram-init-data': initData }

  const request = useCallback(async (path: string, init?: RequestInit) => {
    const response = await fetch(path, { ...init, headers: { ...headers, ...(init?.headers || {}) }, cache: 'no-store' })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(payload.error || 'Service Terawhats indisponible.')
    return payload
  }, [initData])

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const [overview, list] = await Promise.all([
        request('/api/admin/terawhats'),
        request('/api/admin/terawhats?view=messages&limit=50'),
      ])
      setSessions(overview.sessions || []); setBots(overview.bots || []); setMessages(list.messages || [])
      const chatMap: Record<string, ChatRow[]> = {}
      for (const bot of overview.bots || []) {
        const data = await request(`/api/admin/terawhats?view=chats&bot=${encodeURIComponent(bot.id)}`).catch(() => ({ chats: [] }))
        chatMap[bot.id] = data.chats || []
      }
      setChats(chatMap)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Service Terawhats indisponible.') }
    finally { setLoading(false) }
  }, [request])

  useEffect(() => { if (initData) void load() }, [initData, load])

  async function act(label: string, body: Record<string, unknown>, success: string) {
    setBusy(label); setError(''); setNotice('')
    try {
      await request('/api/admin/terawhats', { method: 'POST', body: JSON.stringify(body) })
      setNotice(success); await load()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Opération impossible.') }
    finally { setBusy('') }
  }

  async function showQr(sessionId: string) {
    setBusy(`qr:${sessionId}`); setError('')
    try {
      const svgResponse = await fetch(`/api/admin/terawhats?view=qr-svg&session=${encodeURIComponent(sessionId)}`, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
      const qr = await request(`/api/admin/terawhats?view=qr&session=${encodeURIComponent(sessionId)}`)
      if (svgResponse.ok) {
        const svg = await svgResponse.text()
        setQrImage({ session: sessionId, src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, status: String(qr.status || '') })
      } else if (Array.isArray(qr.qr_codes) && qr.qr_codes[0]) {
        setQrImage({ session: sessionId, src: `https://api.qrserver.com/v1/create-qr-code/?size=260x260&data=${encodeURIComponent(qr.qr_codes[0])}`, status: String(qr.status || '') })
      } else { setError('Aucun QR code disponible pour le moment. Réessayez dans quelques secondes.') }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'QR code indisponible.') }
    finally { setBusy('') }
  }

  if (loading) return <section className="admin-panel"><div className="panel-heading"><h3>Terawhats</h3></div><p className="terawhats-loading"><Loader2 size={18} className="spin" /> Chargement…</p></section>

  return <section className="admin-panel terawhats-panel">
    <div className="panel-heading"><div><p className="eyebrow accent">INTÉGRATIONS</p><h3>Terawhats — WhatsApp &amp; Telegram</h3></div><button type="button" className="secondary-button" onClick={() => void load()}><RefreshCw size={15} /> Rafraîchir</button></div>
    {error && <p className="form-message error" role="alert">{error}</p>}
    {notice && <p className="form-message success" role="status">{notice}</p>}
    <div className="settings-carousel-nav" role="tablist">
      <button type="button" role="tab" aria-selected={tab === 'whatsapp'} onClick={() => setTab('whatsapp')}>WhatsApp</button>
      <button type="button" role="tab" aria-selected={tab === 'telegram'} onClick={() => setTab('telegram')}>Telegram</button>
      <button type="button" role="tab" aria-selected={tab === 'messages'} onClick={() => setTab('messages')}>Messages</button>
    </div>

    {tab === 'whatsapp' && <>
      <div className="terawhats-block">
        <h4><Phone size={16} /> Sessions WhatsApp</h4>
        {sessions.length === 0 && <p className="terawhats-empty">Aucune session. Créez-en une pour afficher un QR code à scanner depuis WhatsApp → Appareils liés.</p>}
        <div className="terawhats-list">{sessions.map(session => <article className="terawhats-card" key={session.id}>
          <div><strong>{session.name || session.id}</strong><small>{session.phone_number || 'Numéro non lié'} · {STATUS_LABEL(session.status)}</small></div>
          <div className="terawhats-actions">
            <button type="button" className="secondary-button" disabled={busy !== ''} onClick={() => void showQr(session.id)}><QrCode size={15} /> QR code</button>
            <button type="button" className="secondary-button" disabled={busy !== ''} onClick={() => void act(`reconnect:${session.id}`, { action: 'session.reconnect', id: session.id }, 'Reconnexion demandée.')}><RefreshCw size={15} /></button>
            <button type="button" className="secondary-button" disabled={busy !== ''} onClick={() => void act(`webhook:${session.id}`, { action: 'session.webhook', id: session.id }, 'Webhook actif sur cette session.')}>Webhook</button>
            {session.is_logged_in && <button type="button" className="secondary-button" disabled={busy !== ''} onClick={() => void act(`logout:${session.id}`, { action: 'session.logout', id: session.id }, 'Session déconnectée.')}><LogOut size={15} /></button>}
            <button type="button" className="secondary-button danger" disabled={busy !== ''} onClick={() => { if (window.confirm(`Supprimer la session ${session.id} ?`)) void act(`delete:${session.id}`, { action: 'session.delete', id: session.id }, 'Session supprimée.') }}><Trash2 size={15} /></button>
          </div>
        </article>)}</div>
        <div className="terawhats-form-row">
          <input value={newSessionId} onChange={event => setNewSessionId(event.target.value.replace(/[^A-Za-z0-9_-]/g, ''))} placeholder="Identifiant (ex. principal)" aria-label="Identifiant de session" />
          <input value={newSessionName} onChange={event => setNewSessionName(event.target.value)} placeholder="Nom du numéro" aria-label="Nom du numéro" />
          <button type="button" className="primary-button" disabled={busy !== '' || !newSessionId} onClick={() => void act('create', { action: 'session.create', id: newSessionId, name: newSessionName }, 'Session créée. Affichez le QR code.')}><Plus size={15} /> Ajouter</button>
        </div>
      </div>

      {qrImage && <div className="terawhats-qr">
        <div><h4>Lier le numéro — {qrImage.session}</h4><p className="terawhats-empty">Dans WhatsApp : Réglages → Appareils liés → Lier un appareil, puis scannez ce code. Statut : {STATUS_LABEL(qrImage.status)}.</p>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={qrImage.src} alt="QR code WhatsApp" width={260} height={260} /></div>
        <button type="button" className="secondary-button" onClick={() => { setQrImage(null); void load() }}>Fermer</button>
      </div>}

      <div className="terawhats-block">
        <h4><Send size={16} /> Envoyer un message WhatsApp</h4>
        <div className="terawhats-form-row">
          <select value={waSend.session} onChange={event => setWaSend({ ...waSend, session: event.target.value })} aria-label="Session"><option value="">Choisir une session</option>{sessions.map(session => <option key={session.id} value={session.id}>{session.name || session.id}</option>)}</select>
          <input value={waSend.to} onChange={event => setWaSend({ ...waSend, to: event.target.value })} placeholder="Destinataire (numéro ou JID)" aria-label="Destinataire" />
        </div>
        <textarea value={waSend.text} onChange={event => setWaSend({ ...waSend, text: event.target.value })} placeholder="Message" rows={3} aria-label="Message" />
        <div className="terawhats-form-row">
          <input value={waSend.url} onChange={event => setWaSend({ ...waSend, url: event.target.value })} placeholder="Lien fichier PDF (https://…)" aria-label="URL du document" />
          <input value={waSend.filename} onChange={event => setWaSend({ ...waSend, filename: event.target.value })} placeholder="Nom du fichier (devis.pdf)" aria-label="Nom du fichier" />
          <button type="button" className="primary-button" disabled={busy !== '' || !waSend.session || !waSend.to || (!waSend.text && !waSend.url)} onClick={() => void act('wa-send', { action: 'session.send', id: waSend.session, to: waSend.to, text: waSend.text, url: waSend.url || undefined, kind: 'document', filename: waSend.filename || 'document.pdf', caption: waSend.caption || waSend.text }, 'Message WhatsApp envoyé.')}><Send size={15} /> Envoyer</button>
        </div>
      </div>
    </>}

    {tab === 'telegram' && <>
      <div className="terawhats-block">
        <h4><Bot size={16} /> Bots Telegram</h4>
        {bots.length === 0 && <p className="terawhats-empty">Aucun bot enregistré. Ajoutez le jeton d’un bot créé avec @BotFather.</p>}
        <div className="terawhats-list">{bots.map(bot => <article className="terawhats-card" key={bot.id}>
          <div><strong>{bot.name} {bot.username ? <span className="terawhats-muted">@{bot.username}</span> : null}</strong><small>{bot.enabled ? 'Actif' : 'Désactivé'} · {(chats[bot.id] || []).length} chat(s) suivi(s)</small></div>
          <div className="terawhats-actions">
            <button type="button" className="secondary-button" disabled={busy !== ''} onClick={() => void act(`sync:${bot.id}`, { action: 'bot.sync', id: bot.id }, 'Chats synchronisés.')}><RefreshCw size={15} /> Synchroniser</button>
            <button type="button" className="secondary-button" disabled={busy !== ''} onClick={() => void act(`toggle:${bot.id}`, { action: 'bot.update', id: bot.id, enabled: !bot.enabled }, bot.enabled ? 'Bot désactivé.' : 'Bot activé.')}>{bot.enabled ? 'Désactiver' : 'Activer'}</button>
            <button type="button" className="secondary-button danger" disabled={busy !== ''} onClick={() => { if (window.confirm(`Supprimer le bot ${bot.name} ?`)) void act(`botdelete:${bot.id}`, { action: 'bot.delete', id: bot.id }, 'Bot supprimé.') }}><Trash2 size={15} /></button>
          </div>
        </article>)}</div>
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
  </section>
}
