'use client'

import React from 'react'
import {
  ArrowLeft, Image as ImageIcon, MapPin, Mic, Paperclip, Plus, Search, Send,
  Trash2, Users, X, MessageCircle, FileText, Video, BarChart3, Trash, CheckSquare,
} from 'lucide-react'
import { NOTIFICATION_DISMISS_MS } from '../../lib/notification-constants'
import { LONG_PRESS_MS } from '../../lib/gestures'
import { searchMatch } from '../../lib/search-match'
import { readTeradocSession, saveTeradocSession } from '../../lib/teradoc-session'
import { WhatsAppGroups, WhatsAppStatuses, WhatsAppChannels, WhatsAppCampaigns } from './TerawhatsWhatsAppViews'
import { WhatsAppAutomations } from './TerawhatsAutomations'
import { ContactAvatar } from './terawhats-avatar'
import { applyAnchorToElement, readAnchorFromElement, type ScrollAnchor } from '../../lib/scroll-anchor'
import { formatDayLabel, formatDayOnly, formatListDay } from '../../lib/day-label'
import { TerawhatsImage, TerawhatsVideo, TerawhatsAudio, TerawhatsDocument, TerawhatsMediaViewerHost, useOpenContactPreview, preloadTerawhatsMedia } from './terawhats-media'
import {
  cacheScope, getCachedConversations, setCachedConversations, updateCachedConversations,
  getCachedThread, setCachedThread, updateCachedThread, invalidateThread,
  getMiscCache, setMiscCache,
} from './terawhats-cache'

type Props = { initData: string; onClose: () => void; openSection?: string; onBackHandlerChange?: (handler: (() => boolean) | null) => void }

type Session = { id: string; name?: string; phone_number?: string; status?: string; is_logged_in?: boolean }
type Bot = { id: string; name?: string; username?: string; bot_id?: string; enabled?: boolean }
type Conversation = { remote_jid: string; channel: string; title: string; last_message: string; last_kind: string; last_direction: string; last_at: string; message_count: number; unread?: number }
type Message = { id: string; message_id?: string; channel: string; direction: string; remote_jid: string; kind: string; body: string; media_name: string; media_mime: string; has_media?: boolean; media_seconds?: number; sender_name: string; status: string; edited?: boolean; created_at: string }
type Contact = { jid: string; phone: string; name: string }
type Group = { jid?: string; id?: string; subject?: string; name?: string }
type Toast = { message: string; kind: 'success' | 'error' }

const CHANNELS = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'telegram', label: 'Telegram' },
] as const

/** Sous-vues internes à l'onglet WhatsApp (hiérarchie inférieure, pas des onglets de canal). */
const WHATSAPP_SECTIONS = [
  { id: 'conversations', label: 'Conversations' },
  { id: 'groups', label: 'Groupes' },
  { id: 'statuses', label: 'Statuts' },
  { id: 'channels', label: 'Canaux' },
  { id: 'campaigns', label: 'Campagne' },
  { id: 'automations', label: 'Automatisations' },
] as const
type WhatsAppSection = typeof WHATSAPP_SECTIONS[number]['id']

const KIND_ICON: Record<string, typeof MessageCircle> = {
  image: ImageIcon, audio: Mic, document: FileText, video: Video, poll: BarChart3, location: MapPin,
}

/** Aperçu lisible du dernier message quand il n'a pas de texte (média, template, événement). */
function mediaPreviewLabel(kind: string) {
  switch (String(kind || '').toLowerCase()) {
    case 'image': return '📷 Photo'
    case 'video': return '🎥 Vidéo'
    case 'audio': return '🎤 Message vocal'
    case 'document': return '📄 Document'
    case 'sticker': return 'Sticker'
    case 'location': return '📍 Position'
    case 'template': return 'Message automatisé'
    case 'text': return 'Message vide'
    case 'revoke': return 'Message supprimé'
    case 'reaction': return 'Réaction'
    case 'poll': return 'Sondage'
    default: return 'Message'
  }
}

/** Libellé lisible d'une conversation : nom du contact, sinon numéro sans suffixe technique. */
function displayName(item: Pick<Conversation, 'title' | 'remote_jid'>) {
  const title = (item.title || '').trim()
  const raw = title || item.remote_jid || ''
  const jid = item.remote_jid || ''
  const isGroup = jid.includes('@g.us')
  const isTechnical = !raw || raw === jid || /@(s\.whatsapp\.net|lid|g\.us|c\.us)$/i.test(raw)
  if (isGroup) return `Groupe${raw && !isTechnical ? ` · ${raw}` : ''}`
  if (!isTechnical) return raw
  const digits = jid.split('@')[0].replace(/\D/g, '') || raw.replace(/@.*/, '').replace(/\D/g, '')
  return digits ? `+${digits}` : 'Numéro inconnu'
}

/** Numéro lisible d'un contact (+241…) ; vide pour un groupe. */
function activePhoneLabel(item: Pick<Conversation, 'remote_jid'>) {
  if (item.remote_jid.includes('@g.us')) return ''
  const digits = item.remote_jid.split('@')[0].replace(/\D/g, '')
  return digits ? `+${digits}` : ''
}

/** Dernière connexion : "il y a X min" puis "1 jour", "3 jours", "une semaine", et date au-delà. */
function lastSeenLabel(raw: string): string {
  if (!raw) return ''
  const stamp = /Z$|[+-]\d\d:?\d\d$/.test(raw) ? raw : `${raw.replace(' ', 'T')}Z`
  const date = new Date(stamp)
  const time = date.getTime()
  if (!Number.isFinite(time)) return ''
  const diffMs = Date.now() - time
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 1) return 'en ligne à l’instant'
  if (minutes < 60) return `il y a ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `il y a ${hours} h`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'il y a 1 jour'
  if (days < 7) return `il y a ${days} jours`
  const day = date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Africa/Libreville' })
  return `Dernière connexion le ${day}`
}

/** Accusés WhatsApp : un crochet (envoyé), deux gris (reçu), deux bleus (lu). */
function MessageTicks({ status }: { status: string }) {
  const state = String(status || '').toLowerCase()
  if (state === 'read') return <span className="tw-ticks read" aria-label="Lu">✓✓</span>
  if (state === 'delivered') return <span className="tw-ticks" aria-label="Reçu">✓✓</span>
  return <span className="tw-ticks" aria-label="Envoyé">✓</span>
}

/** Localisation : "lat,lng" ou "lat,lng|lieu" → URL de carte ouverte au clic. */
function parseLocation(body: string): { lat: number; lng: number; place: string } | null {
  const [coords, ...rest] = String(body || '').split('|')
  const [latText, lngText] = coords.split(',')
  const latRaw = String(latText || '').trim()
  const lngRaw = String(lngText || '').trim()
  // Coordonnées réelles uniquement : un body vide ou un texte "Localisation" ne doit jamais
  // devenir 0.00000, 0.00000 (Number('') === 0).
  if (!latRaw || !lngRaw) return null
  const lat = Number(latRaw)
  const lng = Number(lngRaw)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  if (lat === 0 && lng === 0) return null
  return { lat, lng, place: rest.join('|').trim() }
}
function mapUrl(body: string): string | null {
  const parsed = parseLocation(body)
  return parsed ? `https://www.google.com/maps/search/?api=1&query=${parsed.lat},${parsed.lng}` : null
}
function locationLabel(body: string): string {
  const parsed = parseLocation(body)
  if (!parsed) return 'Localisation'
  return parsed.place || `${parsed.lat.toFixed(5)}, ${parsed.lng.toFixed(5)}`
}
function locationHint(body: string): string {
  return mapUrl(body) ? 'Ouvrir la position' : 'Position non fournie'
}

export default function TerawhatsWorkspace(props: Props) {
  return <TerawhatsMediaViewerHost><TerawhatsWorkspaceInner {...props} /></TerawhatsMediaViewerHost>
}

function TerawhatsWorkspaceInner({ initData, onClose, openSection, onBackHandlerChange }: Props) {
  const [sessions, setSessions] = React.useState<Session[]>([])
  const [bots, setBots] = React.useState<Bot[]>([])
  const savedTw = React.useMemo(() => (typeof window === 'undefined' ? null : readTeradocSession<{ channel?: 'whatsapp' | 'telegram'; remoteJid?: string; section?: string }>(initData, 'terawhats')), [initData])
  const scope = React.useMemo(() => cacheScope(initData), [initData])
  const [channel, setChannel] = React.useState<'whatsapp' | 'telegram'>(savedTw?.channel === 'telegram' ? 'telegram' : 'whatsapp')
  const [whatsOption, setWhatsOption] = React.useState<WhatsAppSection>(() => (openSection && WHATSAPP_SECTIONS.some((item) => item.id === openSection) ? openSection as WhatsAppSection : WHATSAPP_SECTIONS.some((item) => item.id === savedTw?.section) ? savedTw?.section as WhatsAppSection : 'conversations'))
  React.useEffect(() => { if (openSection && WHATSAPP_SECTIONS.some((item) => item.id === openSection)) { setChannel('whatsapp'); setWhatsOption(openSection as WhatsAppSection) } }, [openSection])
  const [conversations, setConversations] = React.useState<Conversation[]>(() => getCachedConversations<Conversation>(scope, savedTw?.channel === 'telegram' ? 'telegram' : 'whatsapp') || [])
  // Miroir du cache par canal : on garde en memoire la liste WhatsApp et la liste Telegram
  // pour rebasculer instantanement entre les onglets sans relire la base.
  const conversationsByChannel = React.useRef<Partial<Record<'whatsapp' | 'telegram', Conversation[]>>>({})
  // Conversation active memorisee par canal : en revenant sur un onglet, elle se rouvre depuis le cache.
  const activeByChannel = React.useRef<Partial<Record<'whatsapp' | 'telegram', Conversation | null>>>({})
  const [active, setActive] = React.useState<Conversation | null>(null)
  const [messages, setMessages] = React.useState<Message[]>([])
  const [contacts, setContacts] = React.useState<Contact[]>([])
  const [groups, setGroups] = React.useState<Group[]>([])
  const [pickerOpen, setPickerOpen] = React.useState(false)
  const [pickerQuery, setPickerQuery] = React.useState('')
  const [selectedTargets, setSelectedTargets] = React.useState<string[]>([])
  const [pickerMenu, setPickerMenu] = React.useState<{ x: number; y: number; value: string; label: string } | null>(null)
  const [sessionId, setSessionId] = React.useState('')
  const [botId, setBotId] = React.useState('')
  const [text, setText] = React.useState('')
  const [busy, setBusy] = React.useState('')
  const [loading, setLoading] = React.useState(true)
  const [presence, setPresence] = React.useState<{ online: boolean; typing: boolean; lastSeen: string }>({ online: false, typing: false, lastSeen: '' })
  const [overviewLoaded, setOverviewLoaded] = React.useState(false)
  const [toast, setToast] = React.useState<Toast | null>(null)
  const [menuId, setMenuId] = React.useState<string | null>(null)
  const openContactPreviewForJid = useOpenContactPreview()
  const openContactPreview = React.useCallback(() => {
    if (!active) return
    const jid = active.remote_jid
    const group = jid.includes('@g.us')
    openContactPreviewForJid({
      contactName: displayName(active),
      contactPhone: group ? '' : activePhoneLabel(active),
      jid, initData, sessionId,
    })
  }, [active, initData, sessionId, openContactPreviewForJid])
  const openContactPreviewFor = React.useCallback((item: Conversation) => {
    const group = item.remote_jid.includes('@g.us')
    openContactPreviewForJid({
      contactName: displayName(item),
      contactPhone: group ? '' : activePhoneLabel(item),
      jid: item.remote_jid, initData, sessionId,
    })
  }, [initData, sessionId, openContactPreviewForJid])
  const [search, setSearch] = React.useState('')
  const [composer, setComposer] = React.useState<'text' | 'poll'>('text')
  const [locating, setLocating] = React.useState(false)
  const [location, setLocation] = React.useState({ latitude: '', longitude: '', name: '' })
  const [poll, setPoll] = React.useState({ name: '', options: ['', ''] as string[] })
  const [contextMenu, setContextMenu] = React.useState<{ x: number; y: number; kind: 'conversation' | 'message'; item: Conversation | Message } | null>(null)
  const [dialog, setDialog] = React.useState<{ kind: 'delete-conversation' | 'delete-message' | 'edit-message'; item: Conversation | Message } | null>(null)
  const [editText, setEditText] = React.useState('')
  const [selecting, setSelecting] = React.useState(false)
  const [selectedConversations, setSelectedConversations] = React.useState<string[]>([])
  const [messageSelecting, setMessageSelecting] = React.useState(false)
  const [selectedMessages, setSelectedMessages] = React.useState<string[]>([])
  const toastTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const fileInput = React.useRef<HTMLInputElement | null>(null)
  const messagesRef = React.useRef<HTMLDivElement | null>(null)
  // Défilement des messages : on revient exactement là où l'utilisateur était (position par
  // conversation), on ne saute vers le bas que s'il était déjà en bas comme WhatsApp.
  const scrollState = React.useRef<{ key: string; top: number; atBottom: boolean; saved: boolean }>({ key: '', top: 0, atBottom: true, saved: true })
  // Position de lecture par conversation (message d'ancrage + decalage) : resiste au rechargement du fil.
  const savedScrollByConversation = React.useRef<Map<string, { messageId: string; offset: number; atBottom: boolean }>>(new Map())
  const lastThreadKey = React.useRef('')
  // Position à restaurer (offset mesuré pendant le chargement d'une conversation) une fois les messages affichés.
  const pendingScroll = React.useRef<{ key: string; top: number; atBottom?: boolean } | null>(null)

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

  // Wrappers stables pour les sous-vues : identite constante tant que initData ne change pas.
  // Sans cela, un `api={{ get: api, post }}` recree a chaque rendu relance le chargement
  // (et ecrase le texte que l'utilisateur est en train de saisir).
  const automationApi = React.useMemo(() => ({ get: api, post }), [api, post])
  const automationPost = post

  const loadOverview = React.useCallback(async ({ force = false } = {}) => {
    const cached = !force ? getMiscCache<{ sessions: Session[]; bots: Bot[] }>(scope, 'overview', 60_000) : null
    if (cached) {
      setSessions(cached.sessions); setBots(cached.bots); setOverviewLoaded(true); setLoading(false)
      if (!sessionId && cached.sessions.length) setSessionId(String(cached.sessions[0].id))
      return
    }
    try {
      const data = await api('overview')
      const nextSessions = Array.isArray(data?.sessions) ? data.sessions : []
      const nextBots = Array.isArray(data?.bots) ? data.bots : []
      setMiscCache(scope, 'overview', { sessions: nextSessions, bots: nextBots })
      setSessions(nextSessions)
      setBots(nextBots)
      setOverviewLoaded(true)
      if (!sessionId && nextSessions.length) setSessionId(String(nextSessions[0].id))
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Service Terawhats indisponible.', 'error') }
    finally { setLoading(false) }
  }, [api, scope, sessionId, showToast])

  React.useEffect(() => { if (initData) void loadOverview() }, [initData, loadOverview])

  // Si la configuration a été faite dans l’administration (autre onglet), on recharge au retour sur l’écran.
  React.useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void loadOverview() }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => { document.removeEventListener('visibilitychange', refresh); window.removeEventListener('focus', refresh) }
  }, [loadOverview])

  // Applique une liste de conversations au canal donne (etat + miroir + cache memoire).
  const applyConversations = React.useCallback((nextChannel: 'whatsapp' | 'telegram', list: Conversation[]) => {
    conversationsByChannel.current[nextChannel] = list
    setCachedConversations(scope, nextChannel, list)
    if (nextChannel === channel) setConversations(list)
  }, [channel, scope])

  const loadConversations = React.useCallback(async (nextChannel: string, { silent = false, force = false } = {}) => {
    const target = nextChannel === 'telegram' ? 'telegram' : 'whatsapp'
    const cached = !force ? getCachedConversations<Conversation>(scope, target) : null
    if (cached) { conversationsByChannel.current[target] = cached; if (target === channel) setConversations(cached); return cached }
    try {
      const data = await api('conversations', { channel: target })
      const list = Array.isArray(data?.conversations) ? (data.conversations as Conversation[]) : []
      applyConversations(target, list)
      return list
    } catch (cause) { if (!silent) showToast(cause instanceof Error ? cause.message : 'Conversations indisponibles.', 'error'); return null }
  }, [api, applyConversations, channel, scope, showToast])

  // Bascule d'onglet en une seule etape :
  // 1) la liste deja en memoire (cache) s'affiche instantanement — aucun rechargement ;
  // 2) la conversation active de chaque canal est conservee (pas de vidage) ;
  // 3) un rafraichissement doux de secours (15 s) mettra a jour si besoin.
  React.useEffect(() => {
    if (!initData) return
    const cached = getCachedConversations<Conversation>(scope, channel)
    if (cached) { conversationsByChannel.current[channel] = cached; setConversations(cached) }
    const remembered = activeByChannel.current[channel] || null
    setActive(remembered)
    if (remembered) {
      setSelectedTargets(targetOf(remembered) ? [targetOf(remembered)] : [])
      const thread = getCachedThread<Message>(scope, remembered.channel, remembered.remote_jid)
      setMessages(thread || [])
      if (!thread) void refreshThreadRef.current?.()
    } else {
      setMessages([])
    }
    if (!cached) void loadConversations(channel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, initData])

  React.useEffect(() => {
    if (!initData) return
    saveTeradocSession(initData, 'terawhats', { channel, remoteJid: active?.remote_jid || '', section: whatsOption })
  }, [initData, channel, active, whatsOption])


  const targetOf = (item: Pick<Conversation, 'remote_jid'>) => {
    const jid = item.remote_jid || ''
    if (jid.includes('@g.us')) return jid
    return jid.split('@')[0].replace(/\D/g, '')
  }

  // Références aux rafraîchissements pour le flux temps réel (évite de recréer l'EventSource).
  const refreshThreadRef = React.useRef<(() => Promise<void>) | null>(null)
  const refreshConversationsRef = React.useRef<((silent: boolean) => Promise<void>) | null>(null)
  const refreshPresenceRef = React.useRef<(() => Promise<void>) | null>(null)

  const openConversation = React.useCallback(async (item: Conversation) => {
    // Mémorise la position de lecture de la conversation quittée (retour = même endroit exact).
    const leaving = messagesRef.current
    if (leaving && active && (active.channel !== item.channel || active.remote_jid !== item.remote_jid)) {
      const leavingKey = `${active.channel}:${active.remote_jid}`
      scrollState.current = { key: leavingKey, top: leaving.scrollTop, atBottom: leaving.scrollHeight - leaving.scrollTop - leaving.clientHeight < 60, saved: true }
    }
    setActive(item)
    activeByChannel.current[item.channel === 'telegram' ? 'telegram' : 'whatsapp'] = item
    const target = targetOf(item)
    setSelectedTargets(target ? [target] : [])
    // Cache memoire : la conversation deja chargee s'affiche immediatement, sans relire la base.
    // Position mémorisée pour cette conversation : appliquée dès que les messages arrivent.
    const savedKey = `${item.channel}:${item.remote_jid}`
    const hasSaved = savedScrollByConversation.current.has(savedKey) || (scrollState.current.key === savedKey && scrollState.current.saved)
    // Aucune position mémorisée (première ouverture) : on arrive directement en bas, sur le dernier
    // message, comme dans la conversation avec Michelle.
    pendingScroll.current = hasSaved
      ? { key: savedKey, top: scrollState.current.key === savedKey ? scrollState.current.top : 0, atBottom: false }
      : { key: savedKey, top: 0, atBottom: true }
    const cachedThread = getCachedThread<Message>(scope, item.channel, item.remote_jid)
    const preload = (list: Message[]) => {
      // Précharge en arrière-plan : les médias s'affichent instantanément et restent en cache.
      const mediaIds = list.filter((entry) => entry.has_media).map((entry) => entry.id)
      if (mediaIds.length) void preloadTerawhatsMedia(mediaIds, initData)
    }
    if (cachedThread) {
      setMessages(cachedThread)
      preload(cachedThread)
    } else {
      try {
        const data = await api('thread', { channel: item.channel, remote_jid: item.remote_jid })
        const list = Array.isArray(data?.messages) ? (data.messages as Message[]) : []
        setCachedThread(scope, item.channel, item.remote_jid, list)
        setMessages(list)
        preload(list)
      } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Messages indisponibles.', 'error') }
    }
    // Ouverture = lecture : le badge de non-lus disparaît (côté serveur aussi).
    const clearUnread = (current: Conversation[]) => current.map((entry) => (entry.channel === item.channel && entry.remote_jid === item.remote_jid ? { ...entry, unread: 0 } : entry))
    setConversations(clearUnread)
    updateCachedConversations<Conversation>(scope, item.channel === 'telegram' ? 'telegram' : 'whatsapp', clearUnread)
    if ((item.unread || 0) > 0) { try { await post({ action: 'conversation.read', channel: item.channel, remote_jid: item.remote_jid }) } catch { /* best effort */ } }
  }, [active, api, initData, post, scope, showToast])
  // Rechargement Telegram : on rouvre la conversation qui était ouverte.
  const restoreRef = React.useRef(false)
  React.useEffect(() => {
    if (restoreRef.current || !initData || conversations.length === 0) return
    const targetJid = savedTw?.remoteJid
    if (!targetJid) { restoreRef.current = true; return }
    const target = conversations.find((item) => item.remote_jid === targetJid && item.channel === (savedTw?.channel === 'telegram' ? 'telegram' : 'whatsapp'))
    if (target) { restoreRef.current = true; void openConversation(target) }
  }, [conversations, initData, openConversation, savedTw])

  // Temps réel : flux SSE (messages, accusés de lecture, présence) relayé de Terawhats.
  // Les événements arrivent instantanément ; un rafraîchissement doux de secours reste
  // déclenché à chaque événement et toutes les 30 s si le flux est coupé.
  const eventsRef = React.useRef<EventSource | null>(null)
  React.useEffect(() => {
    if (!initData) return
    let closed = false
    const applyMessage = (payload: { direction?: string; kind?: string; body?: string; remoteJid?: string; channel?: string }) => {
      if (!active) return
      if (payload.remoteJid && payload.remoteJid !== active.remote_jid) return
      if (payload.channel && payload.channel !== active.channel) return
      void refreshThreadRef.current?.()
    }
    const applyStatus = (payload: { messageIds?: string[]; status?: string; remoteJid?: string }) => {
      const ids = Array.isArray(payload.messageIds) ? payload.messageIds : []
      const status = String(payload.status || '')
      if (!ids.length || !status) return
      const rank: Record<string, number> = { sent: 0, delivered: 1, read: 2 }
      setMessages((current) => {
        let changed = false
        const next = current.map((entry) => {
          if (!ids.includes(entry.id) && !ids.includes(entry.message_id || '')) return entry
          if ((rank[status] ?? 0) > (rank[String(entry.status || '')] ?? -1)) { changed = true; return { ...entry, status } }
          return entry
        })
        return changed ? next : current
      })
    }
    const applyPresence = (payload: { jid?: string; online?: boolean; typing?: boolean; lastSeen?: string; channel?: string; sessionId?: string }) => {
      if (!active || !payload.jid) return
      if (payload.jid !== active.remote_jid) return
      if (payload.channel && payload.channel !== active.channel) return
      if (payload.sessionId && sessionId && String(payload.sessionId).toLowerCase() !== String(sessionId).toLowerCase()) return
      setPresence({ online: Boolean(payload.online), typing: Boolean(payload.typing), lastSeen: String(payload.lastSeen || '') })
    }
    const connect = () => {
      if (closed) return
      try {
        const source = new EventSource('/api/services/terawhats/events')
        eventsRef.current = source
        source.onmessage = (event) => {
          try {
            const parsed = JSON.parse(event.data) as { type?: string; data?: any }
            const data = parsed.data || {}
            if (parsed.type === 'presence') applyPresence(data)
            else if (parsed.type === 'status') applyStatus(data)
            else if (parsed.type === 'conversation') {
              // Suppression d'une conversation ou lecture (depuis un autre appareil) : synchro immediate.
              const ch = data.channel === 'telegram' ? 'telegram' : 'whatsapp'
              if (data.op === 'deleted') {
                const drop = (current: Conversation[]) => current.filter((entry) => !(entry.channel === data.channel && entry.remote_jid === data.remoteJid))
                setConversations(drop)
                updateCachedConversations<Conversation>(scope, ch, drop)
                invalidateThread(scope, String(data.channel || ''), String(data.remoteJid || ''))
                if (active && active.channel === data.channel && active.remote_jid === data.remoteJid) { setActive(null); setMessages([]); activeByChannel.current[ch] = null }
              } else if (data.op === 'read') {
                const clear = (current: Conversation[]) => current.map((entry) => (entry.channel === data.channel && entry.remote_jid === data.remoteJid ? { ...entry, unread: 0 } : entry))
                setConversations(clear)
                updateCachedConversations<Conversation>(scope, ch, clear)
              }
              void refreshConversationsRef.current?.(true)
            } else if (parsed.type === 'message') {
              if (data.op === 'deleted') {
                const rid = String(data.recordId || '')
                if (active && (!data.remoteJid || data.remoteJid === active.remote_jid)) {
                  const drop = (current: Message[]) => current.filter((entry) => entry.id !== rid && (data.messageId ? entry.message_id !== data.messageId : true))
                  setMessages(drop)
                  updateCachedThread<Message>(scope, active.channel, active.remote_jid, drop)
                }
              } else if (data.op === 'edited') {
                void refreshThreadRef.current?.()
              } else {
                applyMessage(data)
              }
              void refreshConversationsRef.current?.(true)
            }
          } catch { /* événement illisible */ }
        }
        source.onerror = () => { /* reconnexion automatique du navigateur */ }
      } catch { /* navigateur sans EventSource */ }
    }
    connect()
    return () => { closed = true; eventsRef.current?.close(); eventsRef.current = null }
  }, [active, initData, scope, sessionId])

  // Secours : rafraîchissement doux toutes les 30 s (et au retour d'onglet) si le flux arrive en retard.
  React.useEffect(() => {
    if (!initData) return
    const tick = () => {
      if (document.visibilityState !== 'visible') return
      void refreshConversationsRef.current?.(true)
      void refreshThreadRef.current?.()
      void refreshPresenceRef.current?.()
    }
    const interval = window.setInterval(tick, 15_000)
    document.addEventListener('visibilitychange', tick)
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange', tick) }
  }, [initData])

  // Fonctions de rafraîchissement exposées au flux SSE (sans polling agressif).
  React.useEffect(() => {
    refreshThreadRef.current = async () => {
      if (!active) return
      try {
        const data = await api('thread', { channel: active.channel, remote_jid: active.remote_jid })
        if (Array.isArray(data?.messages)) {
          const next = data.messages as Message[]
          setCachedThread(scope, active.channel, active.remote_jid, next)
          setMessages((current) => {
            const same = current.length === next.length && current.every((entry, index) => entry.id === next[index]?.id && entry.body === next[index]?.body && entry.status === next[index]?.status)
            return same ? current : next
          })
        }
      } catch { /* silencieux */ }
    }
    refreshConversationsRef.current = async (silent: boolean) => {
      try {
        const data = await api('conversations', { channel })
        if (Array.isArray(data?.conversations)) {
          const list = data.conversations as Conversation[]
          conversationsByChannel.current[channel] = list
          setCachedConversations(scope, channel, list)
          setConversations(list)
        }
      } catch (cause) { if (!silent) showToast(cause instanceof Error ? cause.message : 'Conversations indisponibles.', 'error') }
    }
    refreshPresenceRef.current = async () => {
      if (!active || !sessionId || active.remote_jid.includes('@g.us')) { setPresence({ online: false, typing: false, lastSeen: '' }); return }
      const presenceKey = `presence:${sessionId}:${active.remote_jid}`
      const cachedPresence = getMiscCache<{ online: boolean; typing: boolean; lastSeen: string }>(scope, presenceKey, 15_000)
      if (cachedPresence) setPresence(cachedPresence)
      try {
        const response = await fetch(`/api/services/terawhats?view=presence&session=${encodeURIComponent(sessionId)}&jid=${encodeURIComponent(active.remote_jid)}`, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
        if (!response.ok) return
        const payload = await response.json()
        const nextPresence = { online: Boolean(payload?.online), typing: Boolean(payload?.typing), lastSeen: String(payload?.lastSeen || '') }
        setMiscCache(scope, presenceKey, nextPresence)
        setPresence(nextPresence)
      } catch { /* silencieux */ }
    }
    // Au changement de conversation : charge tout de suite (pas d'attente du prochain tick).
    void refreshThreadRef.current?.()
    void refreshPresenceRef.current?.()
  }, [active, api, channel, initData, scope, sessionId, showToast])

  /** Fige l'endroit de lecture (message visible en haut + decalage) pour la conversation courante. */
  const rememberScrollPosition = React.useCallback((node: HTMLDivElement | null, conversation: Conversation | null) => {
    if (!node || !conversation) return
    const key = `${conversation.channel}:${conversation.remote_jid}`
    const anchor = readAnchorFromElement(node)
    if (!anchor) return
    const atBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 60
    savedScrollByConversation.current.set(key, { ...anchor, atBottom })
    scrollState.current = { key, top: node.scrollTop, atBottom, saved: true }
  }, [])

  /** Applique la position memoire d'une conversation (ancre si possible, sinon offset). */
  const restoreScrollPosition = React.useCallback((node: HTMLDivElement | null, conversation: Conversation | null) => {
    if (!node || !conversation) return false
    const key = `${conversation.channel}:${conversation.remote_jid}`
    const saved = savedScrollByConversation.current.get(key)
    if (!saved) return false
    if (applyAnchorToElement(node, saved)) { scrollState.current = { key, top: node.scrollTop, atBottom: saved.atBottom, saved: true }; return true }
    // L'ancre a disparu (message supprimé) : on retombe sur l'offset mémorisé si on connaît la conversation.
    if (scrollState.current.key === key && scrollState.current.saved) { node.scrollTop = Math.max(0, scrollState.current.top || 0); return true }
    return false
  }, [])

  // Position exacte restauree : a chaque rendu, l'endroit memorise de la conversation est re-applique
  // si le navigateur a deplace le conteneur (montage des bulles, images qui arrivent, etc.).
  React.useLayoutEffect(() => {
    const node = messagesRef.current
    if (!node || !active) return
    const key = `${active.channel}:${active.remote_jid}`
    // Une seule restauration par affichage de conversation : l'ancre est appliquee puis on rend la main.
    if (!pendingScroll.current || pendingScroll.current.key !== key) return
    if (pendingScroll.current.atBottom) {
      node.scrollTop = node.scrollHeight
      scrollState.current = { key, top: node.scrollTop, atBottom: true, saved: true }
    } else {
      restoreScrollPosition(node, active)
    }
    pendingScroll.current = null
  })

  React.useEffect(() => {
    const node = messagesRef.current
    if (!node) return
    const key = active ? `${active.channel}:${active.remote_jid}` : ''
    if (key !== lastThreadKey.current) {
      // Nouvelle conversation : la position memorisee est restauree si elle existe, sinon on arrive en bas.
      lastThreadKey.current = key
      const restored = active ? restoreScrollPosition(node, active) : false
      pendingScroll.current = null
      if (!restored) {
        node.scrollTop = node.scrollHeight
        rememberScrollPosition(node, active)
      } else if (active) {
        rememberScrollPosition(node, active)
      }
      return
    }
    // Messages d'une conversation qui vient d'être chargée : si elle n'a pas de position
    // memorisee (premiere ouverture), on se cale sur le dernier message.
    if (active && !scrollState.current.saved) {
      node.scrollTop = node.scrollHeight
      rememberScrollPosition(node, active)
      return
    }
    // Meme conversation : les messages ont change. Si l'utilisateur etait en bas, on suit le
    // flux ; s'il lisait en haut, on ne bouge pas d'un pixel (pas de remontee intempestive).
    if (scrollState.current.atBottom && !pendingScroll.current) {
      const stick = () => { node.scrollTop = node.scrollHeight; rememberScrollPosition(node, active) }
      stick()
      window.requestAnimationFrame(stick)
    }
  }, [messages, active, rememberScrollPosition, restoreScrollPosition])

  // Sauvegarde continue : si l'ecran est demonte (changement d'onglet, retour), on retrouve l'endroit.
  React.useEffect(() => () => { rememberScrollPosition(messagesRef.current, active) }, [active, rememberScrollPosition])

  // Retour (bouton Telegram / bouton retour de l'ecran) : on memorise la position ou l'on etait.
  const leaveActive = React.useCallback(() => {
    rememberScrollPosition(messagesRef.current, active)
    setActive(null)
  }, [active, rememberScrollPosition])

  const onMessagesScroll = React.useCallback(() => {
    if (!active) return
    rememberScrollPosition(messagesRef.current, active)
  }, [active, rememberScrollPosition])

  const loadContacts = React.useCallback(async () => {
    if (channel !== 'whatsapp' || !sessionId) return
    if (contacts.length === 0) {
      const cachedContacts = getMiscCache<Contact[]>(scope, `contacts:${sessionId}`, 5 * 60 * 1000)
      if (cachedContacts) { setContacts(cachedContacts) } else {
        try { const data = await api('contacts', { session: sessionId }); const list = Array.isArray(data?.contacts) ? data.contacts : []; setMiscCache(scope, `contacts:${sessionId}`, list); setContacts(list) }
        catch (cause) { showToast(cause instanceof Error ? cause.message : 'Contacts indisponibles.', 'error') }
      }
    }
    if (groups.length === 0) {
      const cachedGroups = getMiscCache<Group[]>(scope, `groups:${sessionId}`, 5 * 60 * 1000)
      if (cachedGroups) { setGroups(cachedGroups) } else {
        try { const data = await api('groups', { session: sessionId }); const list = Array.isArray(data?.groups) ? data.groups : []; setMiscCache(scope, `groups:${sessionId}`, list); setGroups(list) } catch { /* optionnel */ }
      }
    }
  }, [api, channel, contacts.length, groups.length, scope, sessionId, showToast])

  const openPicker = React.useCallback(async () => {
    setPickerOpen(true); setPickerQuery('')
    await loadContacts()
    if (channel === 'telegram' && !botId && bots.length) setBotId(String(bots[0].id))
  }, [bots, botId, channel, loadContacts])

  const toggleTarget = (value: string) => setSelectedTargets((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value])
  // Menu d'appui long (mobile) / clic droit (ordinateur) sur un contact : tout sélectionner, désélectionner ou supprimer la sélection.
  const pickerPressTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const pickerPressStart = React.useRef<{ x: number; y: number } | null>(null)
  const pickerPressTriggered = React.useRef(false)
  const cancelPickerPress = React.useCallback(() => { if (pickerPressTimer.current) { clearTimeout(pickerPressTimer.current); pickerPressTimer.current = null } pickerPressStart.current = null }, [])
  const openPickerMenu = (x: number, y: number, item: { value: string; label: string }) => {
    const maxX = typeof window !== 'undefined' ? window.innerWidth - 240 : x
    const maxY = typeof window !== 'undefined' ? window.innerHeight - 190 : y
    setPickerMenu({ x: Math.max(8, Math.min(x, maxX)), y: Math.max(8, Math.min(y, maxY)), value: item.value, label: item.label })
  }
  const pickerMenuHandlers = (item: { value: string; label: string }) => ({
    onTouchStart: (event: React.TouchEvent) => {
      const touch = event.touches[0]; if (!touch) return
      pickerPressTriggered.current = false; cancelPickerPress()
      pickerPressStart.current = { x: touch.clientX, y: touch.clientY }
      pickerPressTimer.current = setTimeout(() => { pickerPressTimer.current = null; pickerPressTriggered.current = true; openPickerMenu(touch.clientX, touch.clientY, item) }, LONG_PRESS_MS)
    },
    onTouchMove: (event: React.TouchEvent) => {
      const touch = event.touches[0]; const start = pickerPressStart.current
      if (!touch || !start) return
      if (Math.abs(touch.clientX - start.x) > 10 || Math.abs(touch.clientY - start.y) > 10) cancelPickerPress()
    },
    onTouchEnd: cancelPickerPress,
    onTouchCancel: cancelPickerPress,
    onContextMenu: (event: React.MouseEvent) => { event.preventDefault(); cancelPickerPress(); openPickerMenu(event.clientX, event.clientY, item) },
    onClickCapture: (event: React.MouseEvent) => { if (pickerPressTriggered.current) { event.preventDefault(); event.stopPropagation(); pickerPressTriggered.current = false } },
  })
  React.useEffect(() => { if (!pickerMenu) return; const close = () => setPickerMenu(null); window.addEventListener('pointerdown', close); window.addEventListener('scroll', close, true); return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('scroll', close, true) } }, [pickerMenu])
  React.useEffect(() => { if (!pickerOpen) setPickerMenu(null) }, [pickerOpen])

  const conversationKey = (item: Pick<Conversation, 'channel' | 'remote_jid'>) => `${item.channel}:${item.remote_jid}`
  const toggleConversation = (item: Conversation) => {
    const key = conversationKey(item)
    setSelectedConversations((current) => current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key])
  }
  const exitSelection = () => { setSelecting(false); setSelectedConversations([]) }
  const exitMessageSelection = () => { setMessageSelecting(false); setSelectedMessages([]) }
  const toggleMessage = (id: string) => setSelectedMessages((current) => current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id])
  const deleteSelectedMessages = async () => {
    if (!selectedMessages.length) return
    setBusy('delete-msg-bulk')
    try {
      for (const id of selectedMessages) await post({ action: 'message.delete', id, scope: 'me' })
      const dropBulk = (current: Message[]) => current.filter((entry) => !selectedMessages.includes(entry.id))
      setMessages(dropBulk)
      if (active) updateCachedThread<Message>(scope, active.channel, active.remote_jid, dropBulk)
      exitMessageSelection()
      showToast(selectedMessages.length > 1 ? `${selectedMessages.length} messages supprimés.` : 'Message supprimé.', 'success')
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Suppression impossible.', 'error') }
    finally { setBusy('') }
  }
  /** Sélection intelligente : un tap ouvre normalement, l'appui long (mobile) ou le clic droit (ordinateur) entre en sélection. */
  const handleConversationClick = (item: Conversation) => {
    if (selecting) { toggleConversation(item); return }
    setMenuId(null); void openConversation(item)
  }
  const deleteSelectedConversations = async () => {
    const targets = conversations.filter((item) => selectedConversations.includes(conversationKey(item)))
    if (!targets.length) return
    setBusy('delete-bulk')
    try {
      for (const item of targets) await post({ action: 'conversation.delete', channel: item.channel, remote_jid: item.remote_jid })
      for (const item of targets) invalidateThread(scope, item.channel, item.remote_jid)
      if (active && selectedConversations.includes(conversationKey(active))) { setActive(null); setMessages([]); setSelectedTargets([]); activeByChannel.current[active.channel === 'telegram' ? 'telegram' : 'whatsapp'] = null }
      setSelectedConversations([]); setSelecting(false)
      await loadConversations(channel, { force: true })
      showToast(targets.length > 1 ? `${targets.length} conversations supprimées.` : 'Conversation supprimée.', 'success')
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Suppression impossible.', 'error') }
    finally { setBusy('') }
  }

  /** Géolocalisation : l'utilisateur autorise, la position est remplie (comme WhatsApp). */
  const sendMessage = React.useCallback(async () => {
    if (channel === 'whatsapp' && noWhatsApp) { showToast('Configurez WhatsApp dans l’administration.', 'error'); return }
    if (channel === 'telegram' && noTelegram) { showToast('Configurez Telegram dans l’administration.', 'error'); return }
    if (selectedTargets.length === 0) { showToast('Sélectionnez un destinataire.', 'error'); return }
    if (composer === 'text' && !text.trim()) { showToast('Écrivez un message.', 'error'); return }
    setBusy('send')
    try {
      if (channel === 'telegram') {
        const id = botId || String(bots[0]?.id || '')
        await post({ action: 'message.send', id, kind: 'telegram', botId: id, chatId: selectedTargets[0], text })
      } else if (selectedTargets.length > 1) {
        if (!sessionId) throw new Error('Sélectionnez une session WhatsApp.')
        // Envoi groupé : file native Waxum (un destinataire à la fois, pause + pause aléatoire,
        // essais automatiques). L'interface n'attend pas la fin de la file : le serveur la lance
        // et répond vite ; la progression continue côté Waxum même si on ferme l'écran.
        showToast(`Envoi groupé lancé vers ${selectedTargets.length} contacts — patientez…`, 'success')
        const result = await post({ action: 'broadcast', id: sessionId, to: selectedTargets, text })
        const stopped = String(result?.stopped || '')
        if (stopped) showToast(stopped, 'error')
        else showToast(`Envoi groupé en cours vers ${Number(result?.queued || selectedTargets.length)} contacts — la file continue en arrière-plan.`, 'success')
      } else {
        if (!sessionId) throw new Error('Sélectionnez une session WhatsApp.')
        let payload: Record<string, unknown>
        if (composer === 'poll') {
          const options = poll.options.map((option) => option.trim()).filter(Boolean)
          if (!poll.name.trim()) throw new Error('Posez une question pour le sondage.')
          if (options.length < 2) throw new Error('Ajoutez au moins deux choix.')
          payload = { kind: 'poll', name: poll.name.trim(), options }
        } else {
          payload = { kind: 'text', text }
        }
        await post({ action: 'message.send', id: sessionId, to: selectedTargets[0], ...payload })
      }
      showToast('Message envoyé.', 'success')
      setText(''); setComposer('text'); setLocation({ latitude: '', longitude: '', name: '' }); setPoll({ name: '', options: ['', ''] })
      if (active) invalidateThread(scope, active.channel, active.remote_jid)
      await loadConversations(channel, { force: true })
      await loadOverview({ force: true })
      if (active) await openConversation(active)
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Envoi impossible.', 'error') }
    finally { setBusy('') }
  }, [active, api, bots, botId, channel, composer, loadConversations, loadOverview, noTelegram, noWhatsApp, openConversation, poll, post, selectedTargets, sessionId, showToast, text])

  const sendMedia = React.useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (selectedTargets.length === 0) { showToast('Sélectionnez un destinataire.', 'error'); return }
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
      if (active) invalidateThread(scope, active.channel, active.remote_jid)
      await loadConversations(channel, { force: true })
      if (active) await openConversation(active)
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Envoi impossible.', 'error') }
    finally { setBusy('') }
  }, [active, channel, loadConversations, openConversation, post, scope, selectedTargets, sessionId, showToast, text])

  const deleteConversation = React.useCallback(async (item: Conversation) => {
    setBusy('delete')
    try {
      await post({ action: 'conversation.delete', channel: item.channel, remote_jid: item.remote_jid })
      if (active?.remote_jid === item.remote_jid) { setActive(null); setMessages([]); setSelectedTargets([]); activeByChannel.current[item.channel === 'telegram' ? 'telegram' : 'whatsapp'] = null }
      invalidateThread(scope, item.channel, item.remote_jid)
      await loadConversations(channel, { force: true })
      showToast('Conversation supprimée.', 'success')
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Suppression impossible.', 'error') }
    finally { setBusy(''); setMenuId(null) }
  }, [active, channel, loadConversations, post, scope, showToast])

  const deleteMessage = React.useCallback(async (item: Message) => {
    setBusy('delete-msg')
    try {
      await post({ action: 'message.delete', id: item.id })
      const dropOne = (current: Message[]) => current.filter((entry) => entry.id !== item.id)
      setMessages(dropOne)
      if (active) updateCachedThread<Message>(scope, active.channel, active.remote_jid, dropOne)
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Suppression impossible.', 'error') }
    finally { setBusy('') }
  }, [active, post, scope, showToast])

  const deleteMessageFor = React.useCallback(async (item: Message, targetScope: 'everyone' | 'me') => {
    setBusy('delete-msg')
    try {
      await post({ action: 'message.delete', id: item.id, scope: targetScope })
      const dropOne = (current: Message[]) => current.filter((entry) => entry.id !== item.id)
      setMessages(dropOne)
      if (active) updateCachedThread<Message>(scope, active.channel, active.remote_jid, dropOne)
      showToast(targetScope === 'everyone' ? 'Message supprimé pour tout le monde.' : 'Message supprimé pour vous.', 'success')
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Suppression impossible.', 'error') }
    finally { setBusy(''); setDialog(null) }
  }, [post, showToast])

  const editMessage = React.useCallback(async (item: Message, nextText: string) => {
    const clean = nextText.trim()
    if (!clean) { showToast('Le message ne peut pas être vide.', 'error'); return }
    setBusy('edit-msg')
    try {
      await post({ action: 'message.edit', id: item.id, text: clean })
      const rename = (current: Message[]) => current.map((entry) => entry.id === item.id ? { ...entry, body: clean, edited: true } : entry)
      setMessages(rename)
      if (active) updateCachedThread<Message>(scope, active.channel, active.remote_jid, rename)
      showToast('Message modifié.', 'success')
      setDialog(null)
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Modification impossible.', 'error') }
    finally { setBusy('') }
  }, [active, post, scope, showToast])

  React.useEffect(() => {
    if (!contextMenu) return
    const close = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('.tw-context')) return
      setContextMenu(null)
    }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setContextMenu(null) }
    // Un appui long déclenche parfois un clic fantôme juste après : on ignore les événements des 300 ms suivant l'ouverture.
    const openedAt = Date.now()
    const guardedClose = (event: Event) => { if (Date.now() - openedAt < 300) return; close(event) }
    window.addEventListener('pointerdown', guardedClose)
    window.addEventListener('click', guardedClose)
    window.addEventListener('scroll', close, true)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('pointerdown', guardedClose); window.removeEventListener('click', guardedClose); window.removeEventListener('scroll', close, true); window.removeEventListener('keydown', onKey) }
  }, [contextMenu])

  const openContextMenu = (event: React.MouseEvent, kind: 'conversation' | 'message', item: Conversation | Message) => {
    event.preventDefault(); event.stopPropagation()
    const x = Math.min(event.clientX, typeof window !== 'undefined' ? window.innerWidth - 220 : event.clientX)
    const y = Math.min(event.clientY, typeof window !== 'undefined' ? window.innerHeight - 150 : event.clientY)
    setContextMenu({ x, y, kind, item })
  }

  /** Appui long (2 s) sur mobile : ouvre le menu au doigt, comme le clic droit sur ordinateur. */
  const pressTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const pressStart = React.useRef<{ x: number; y: number } | null>(null)
  const cancelPress = React.useCallback(() => {
    if (pressTimer.current) { clearTimeout(pressTimer.current); pressTimer.current = null }
    pressStart.current = null
  }, [])
  const longPressTriggered = React.useRef(false)
  const longPressHandlers = (kind: 'conversation' | 'message', item: Conversation | Message) => ({
    onTouchStart: (event: React.TouchEvent) => {
      const touch = event.touches[0]
      if (!touch) return
      longPressTriggered.current = false
      cancelPress()
      pressStart.current = { x: touch.clientX, y: touch.clientY }
      pressTimer.current = setTimeout(() => {
        const start = pressStart.current
        pressTimer.current = null
        const x = Math.min(start ? start.x : 16, typeof window !== 'undefined' ? window.innerWidth - 220 : 16)
        const y = Math.min(start ? start.y : 16, typeof window !== 'undefined' ? window.innerHeight - 150 : 16)
        longPressTriggered.current = true
        if (kind === 'conversation') {
          const conversation = item as Conversation
          if (!selecting) { setSelecting(true); setSelectedConversations([conversationKey(conversation)]) } else { toggleConversation(conversation) }
        } else {
          setContextMenu({ x, y, kind, item })
        }
      }, LONG_PRESS_MS)
    },
    onTouchMove: (event: React.TouchEvent) => {
      const touch = event.touches[0]; const start = pressStart.current
      if (!touch || !start) return
      if (Math.abs(touch.clientX - start.x) > 10 || Math.abs(touch.clientY - start.y) > 10) cancelPress()
    },
    onTouchEnd: cancelPress,
    onTouchCancel: cancelPress,
    onClickCapture: (event: React.MouseEvent) => { if (longPressTriggered.current) { event.preventDefault(); event.stopPropagation(); longPressTriggered.current = false } },
  })

  React.useEffect(() => {
    onBackHandlerChange?.(() => {
      if (dialog) { setDialog(null); return true }
      if (pickerOpen) { setPickerOpen(false); return true }
      if (messageSelecting) { exitMessageSelection(); return true }
      if (selecting) { exitSelection(); return true }
      if (composer !== 'text') { setComposer('text'); return true }
      if (contextMenu) { setContextMenu(null); return true }
      if (active) { leaveActive(); return true }
      return false
    })
    return () => onBackHandlerChange?.(null)
  }, [active, composer, contextMenu, dialog, leaveActive, messageSelecting, onBackHandlerChange, pickerOpen, selecting])

  if (loading) return <div className="tw-shell tw-loading" role="status" aria-live="polite" aria-busy="true"><span className="secure-loading-spinner" style={{ '--spinner-color': '#d42e5b' } as React.CSSProperties} aria-hidden="true" /></div>

  // `status@broadcast` est le chat technique qui regroupe les statuts WhatsApp : ce n'est pas une
  // conversation, il a son propre ecran « Statuts » et ne doit jamais apparaitre ici.
  const realConversations = conversations.filter((item) => item.remote_jid !== 'status@broadcast')
  const filteredConversations = realConversations.filter((item) => searchMatch(search, displayName(item), item.remote_jid, item.last_message, item.title))
  const pickerItems = channel === 'whatsapp'
    ? [
        ...contacts.map((item) => ({ value: item.phone, label: item.name || `+${item.phone}`, sub: `+${item.phone}`, group: 'Contacts' })),
        ...groups.map((item) => ({ value: String(item.jid || item.id || ''), label: String(item.subject || item.name || 'Groupe'), sub: 'Groupe', group: 'Groupes' })),
      ]
    : [] as { value: string; label: string; sub: string; group: string }[]
  const visiblePickerItems = pickerItems.filter((item) => searchMatch(pickerQuery, item.label, item.sub, item.value))

  return (
    <div className="tw-shell">
      <div className="tw-header">
        <h2 className="tw-title">Terawhats</h2>
        <div className="settings-carousel-nav tw-channel-tabs" role="tablist">
          {CHANNELS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={channel === item.id} className={channel === item.id ? 'active' : ''} onClick={() => setChannel(item.id)}>{item.label}</button>
          ))}
        </div>
      </div>

      {channel === 'whatsapp' && (
        <nav className="tw-subtabs" aria-label="Sections WhatsApp">
          {WHATSAPP_SECTIONS.map((item) => (
            <button key={item.id} type="button" className={whatsOption === item.id ? 'active' : ''} aria-current={whatsOption === item.id ? 'page' : undefined} onClick={() => setWhatsOption(item.id)}>{item.label}</button>
          ))}
        </nav>
      )}

      {channel === 'whatsapp' && whatsOption === 'groups' && (
        <WhatsAppGroups initData={initData} sessionId={sessionId} api={{ get: api, post }} post={post} busy={busy !== ''} showToast={showToast} onBackHandlerChange={onBackHandlerChange} onOpenChat={(jid) => { setWhatsOption('conversations'); const target = conversations.find((item) => item.remote_jid === jid); if (target) void openConversation(target) }} />
      )}
      {channel === 'whatsapp' && whatsOption === 'statuses' && (
        <WhatsAppStatuses initData={initData} sessionId={sessionId} api={{ get: api, post }} post={post} busy={busy !== ''} showToast={showToast} onBackHandlerChange={onBackHandlerChange} />
      )}
      {channel === 'whatsapp' && whatsOption === 'channels' && (
        <WhatsAppChannels initData={initData} sessionId={sessionId} api={{ get: api, post }} post={post} busy={busy !== ''} showToast={showToast} />
      )}
      {channel === 'whatsapp' && whatsOption === 'campaigns' && (
        <WhatsAppCampaigns initData={initData} sessionId={sessionId} api={{ get: api, post }} post={post} busy={busy !== ''} showToast={showToast} onBackHandlerChange={onBackHandlerChange} />
      )}
      {channel === 'whatsapp' && whatsOption === 'automations' && (
        <WhatsAppAutomations initData={initData} sessionId={sessionId} api={automationApi} post={automationPost} busy={busy !== ''} showToast={showToast} onBackHandlerChange={onBackHandlerChange} />
      )}

      {!(channel === 'whatsapp' && whatsOption !== 'conversations') && (
      <div className="tw-layout">
        <aside className={`tw-sidebar${active ? ' hidden-mobile' : ''}`}>
          <div className="tw-toolbar">
            <div className="tw-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher" aria-label="Rechercher une conversation" /></div>
            {selecting ? (
              <button type="button" className="secondary-button tw-new" onClick={exitSelection} aria-label="Annuler la sélection"><X size={16} /></button>
            ) : (
              <>
                <button type="button" className="primary-button tw-new" onClick={() => { setActive(null); void openPicker() }} aria-label="Nouvelle conversation"><Plus size={16} /></button>
                {filteredConversations.length > 0 && (
                  <button type="button" className="secondary-button tw-new" onClick={() => setSelecting(true)} aria-label="Sélectionner des conversations"><CheckSquare size={16} /></button>
                )}
              </>
            )}
          </div>
          {selecting && (
            <div className="tw-selection-bar">
              <span>{selectedConversations.length} sélectionnée{selectedConversations.length > 1 ? 's' : ''}</span>
              <div className="tw-selection-actions">
                <button type="button" className="secondary-button" onClick={() => setSelectedConversations(filteredConversations.map(conversationKey))} disabled={filteredConversations.length === 0}>Tout sélectionner</button>
                <button type="button" className="danger-button" onClick={() => void deleteSelectedConversations()} disabled={busy !== '' || selectedConversations.length === 0}><Trash2 size={14} /> Supprimer</button>
              </div>
            </div>
          )}
          {overviewLoaded && (channel === 'whatsapp' ? noWhatsApp : noTelegram) && (
            <p className="tw-warning">Configurez WhatsApp ou Telegram dans l’administration.</p>
          )}
          <div className="tw-conversations">
            {filteredConversations.length === 0 && <p className="terawhats-empty">Aucune conversation.</p>}
            {filteredConversations.map((item) => {
              const name = displayName(item)
              return (
                <div key={`${item.channel}:${item.remote_jid}`} className={`tw-conversation${active?.remote_jid === item.remote_jid ? ' active' : ''}${selectedConversations.includes(conversationKey(item)) ? ' selected' : ''}`} onContextMenu={(event) => { if (selecting) { event.preventDefault(); event.stopPropagation(); toggleConversation(item); return } openContextMenu(event, 'conversation', item) }} {...longPressHandlers('conversation', item)}>
                  <button type="button" className="tw-conversation-main" onClick={() => handleConversationClick(item)}>
                    {selecting && <span className={`tw-checkbox${selectedConversations.includes(conversationKey(item)) ? ' checked' : ''}`} aria-hidden="true">{selectedConversations.includes(conversationKey(item)) ? '✓' : ''}</span>}
                    <ContactAvatar initData={initData} sessionId={sessionId} jid={item.remote_jid} label={name} onOpen={() => openContactPreviewFor(item)} />
                    <span className="tw-conversation-copy">
                      <span className="tw-conversation-top">
                        <strong>{name}</strong>
                        <time>{formatListDay(item.last_at)}</time>
                      </span>
                      <span className="tw-conversation-bottom">
                        <small>{item.last_message || mediaPreviewLabel(item.last_kind)}</small>
                        {(item.unread || 0) > 0 && active?.remote_jid !== item.remote_jid && <span className="tw-unread" aria-label={`${item.unread} message${(item.unread || 0) > 1 ? 's' : ''} non lu${(item.unread || 0) > 1 ? 's' : ''}`}>{item.unread}</span>}
                      </span>
                    </span>
                  </button>
                  <button type="button" className="tw-conversation-menu" aria-label="Options" onClick={() => setMenuId(menuId === `${item.channel}:${item.remote_jid}` ? null : `${item.channel}:${item.remote_jid}`)}>⋯</button>
                  {menuId === `${item.channel}:${item.remote_jid}` && (
                    <div className="tw-conversation-actions">
                      <button type="button" onClick={() => void deleteConversation(item)} disabled={busy !== ''}><Trash2 size={14} /> Supprimer</button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </aside>

        <section className={`tw-chat${active ? '' : ' hide-mobile'}`}>
          {active ? (
            <>
              <header className="tw-chat-header">
                <button type="button" className="secondary-button tw-chat-back" onClick={leaveActive}><ArrowLeft size={22} /></button>
                <ContactAvatar initData={initData} sessionId={sessionId} jid={active.remote_jid} label={displayName(active)} small onOpen={openContactPreview} />
                <button type="button" className="tw-chat-id" onClick={openContactPreview} aria-label={`Voir les coordonnées de ${displayName(active)}`}>
                  <strong>{displayName(active)}</strong>
                  {presence.typing ? (
                    <small className="tw-typing" aria-live="polite">en train d’écrire<span className="tw-typing-dots" aria-hidden="true"><i /><i /><i /></span></small>
                  ) : presence.online && !active.remote_jid.includes('@g.us') ? (
                    <small className="tw-online" aria-label="En ligne"><span className="tw-online-pill">en ligne</span><span className="tw-chat-number">+{active.remote_jid.split('@')[0].replace(/\D/g, '')}</span></small>
                  ) : (
                    <small>{active.remote_jid.includes('@g.us') ? 'Groupe' : (lastSeenLabel(presence.lastSeen) ? `${lastSeenLabel(presence.lastSeen)} · +${active.remote_jid.split('@')[0].replace(/\D/g, '')}` : `+${active.remote_jid.split('@')[0].replace(/\D/g, '')}`)}</small>
                  )}
                </button>
              </header>
              {messageSelecting && (
                <div className="tw-selection-bar">
                  <span>{selectedMessages.length} message{selectedMessages.length > 1 ? 's' : ''} sélectionné{selectedMessages.length > 1 ? 's' : ''}</span>
                  <div className="tw-selection-actions">
                    <button type="button" className="secondary-button" onClick={exitMessageSelection}>Annuler</button>
                    <button type="button" className="danger-button" onClick={() => void deleteSelectedMessages()} disabled={busy !== '' || selectedMessages.length === 0}><Trash2 size={14} /> Supprimer</button>
                  </div>
                </div>
              )}
              <div className="tw-messages" ref={messagesRef} onScroll={onMessagesScroll}>
                {messages.map((item, index) => {
                  const Icon = KIND_ICON[item.kind] || MessageCircle
                  // Séparateur de jour (comme WhatsApp) : affiché au premier message de chaque journée.
                  const dayLabel = formatDayOnly(item.created_at)
                  const previousLabel = index > 0 ? formatDayOnly(messages[index - 1].created_at) : ''
                  const showDay = Boolean(dayLabel) && dayLabel !== previousLabel
                  return (
                    <React.Fragment key={item.id}>
                    {showDay && <div className="tw-day"><span>{dayLabel}</span></div>}
                    <div data-message-id={item.id} className={`tw-row ${item.direction === 'out' ? 'out' : 'in'}`}>
                      <div className={`tw-bubble ${item.direction === 'out' ? 'out' : 'in'}${selectedMessages.includes(item.id) ? ' selected' : ''}`} onClick={() => { if (messageSelecting) toggleMessage(item.id) }} onContextMenu={(event) => { if (messageSelecting) { event.preventDefault(); event.stopPropagation(); toggleMessage(item.id); return } openContextMenu(event, 'message', item) }} {...longPressHandlers('message', item)}>
                        {item.kind === 'location' ? (
                          <button type="button" className="tw-location" onClick={() => { const url = mapUrl(item.body); if (url) window.open(url, '_blank', 'noopener,noreferrer'); else showToast('Position indisponible pour ce message.', 'error') }}>
                            <span className="tw-location-icon"><MapPin size={18} /></span>
                            <span className="tw-location-copy"><strong>{locationLabel(item.body)}</strong><small>{locationHint(item.body)}</small></span>
                          </button>
                        ) : (
                          <>
                            {item.has_media && item.kind === 'image' && <TerawhatsImage messageId={item.id} initData={initData} contactName={displayName(active)} contactPhone={activePhoneLabel(active)} />}
                            {item.has_media && item.kind === 'video' && <TerawhatsVideo messageId={item.id} initData={initData} seconds={item.media_seconds} contactName={displayName(active)} contactPhone={activePhoneLabel(active)} />}
                            {item.has_media && item.kind === 'audio' && <TerawhatsAudio messageId={item.id} initData={initData} seconds={item.media_seconds} />}
                            {item.has_media && item.kind === 'document' && <TerawhatsDocument messageId={item.id} initData={initData} name={item.media_name} />}
                            {item.kind !== 'text' && !item.has_media && <span className="tw-bubble-kind"><Icon size={13} /> {item.media_name ? `${mediaPreviewLabel(item.kind)} · ${item.media_name}` : `${mediaPreviewLabel(item.kind)} (non disponible)`}</span>}
                            {item.body && <span className="tw-bubble-text">{item.body}</span>}
                          </>
                        )}
                        <footer><time>{formatDayLabel(item.created_at)}{item.edited ? ' · modifié' : ''}</time>{item.direction === 'out' && <MessageTicks status={item.status} />}</footer>
                        <button type="button" className="tw-bubble-delete" aria-label="Supprimer le message" onClick={() => setDialog({ kind: 'delete-message', item })} disabled={busy !== ''}><X size={12} /></button>
                      </div>
                    </div>
                    </React.Fragment>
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
            <div className="tw-targets">
              {selectedTargets.slice(0, 4).map((target) => (
                <span className="tw-target" key={target}>{contacts.find((entry) => entry.phone === target)?.name || displayName({ title: '', remote_jid: target })}<button type="button" aria-label="Retirer" onClick={() => toggleTarget(target)}><X size={12} /></button></span>
              ))}
              {selectedTargets.length > 4 && <span className="tw-target">+{selectedTargets.length - 4}</span>}
              <button type="button" className="tw-target-add" onClick={() => void openPicker()}><Users size={13} /> Destinataires</button>
            </div>

            {composer === 'text' && (
              <div className="tw-composer-row">
                <button type="button" className="tw-tool" title="Média" aria-label="Envoyer un média" onClick={() => fileInput.current?.click()} disabled={busy !== ''}><Paperclip size={18} /></button>
                <input ref={fileInput} type="file" hidden onChange={sendMedia} />
                <button type="button" className="tw-tool" title="Sondage" aria-label="Créer un sondage" onClick={() => setComposer('poll')}><BarChart3 size={18} /></button>
                <input className="tw-input" value={text} onChange={(event) => setText(event.target.value)} placeholder="Écrire un message…" aria-label="Message" />
                <button type="button" className="primary-button tw-send" onClick={() => void sendMessage()} disabled={busy !== ''} aria-label="Envoyer"><Send size={16} /></button>
              </div>
            )}

            {composer === 'poll' && (
              <div className="tw-panel">
                <div className="tw-panel-head"><strong>Nouveau sondage</strong><button type="button" className="close-button" aria-label="Fermer" onClick={() => setComposer('text')}><X size={15} /></button></div>
                <input className="tw-input" value={poll.name} onChange={(event) => setPoll({ ...poll, name: event.target.value })} placeholder="Question" aria-label="Question" />
                <div className="tw-poll-options">
                  {poll.options.map((option, index) => (
                    <div className="tw-poll-option" key={index}>
                      <span>{String.fromCharCode(65 + index)}</span>
                      <input className="tw-input" value={option} onChange={(event) => setPoll({ ...poll, options: poll.options.map((entry, i) => i === index ? event.target.value : entry) })} placeholder={`Choix ${index + 1}`} aria-label={`Choix ${index + 1}`} />
                      {poll.options.length > 2 && <button type="button" className="tw-icon-button" aria-label="Retirer ce choix" onClick={() => setPoll({ ...poll, options: poll.options.filter((_, i) => i !== index) })}><Trash size={14} /></button>}
                    </div>
                  ))}
                </div>
                <button type="button" className="tw-add-option" onClick={() => setPoll({ ...poll, options: [...poll.options, ''] })}><Plus size={14} /> Ajouter un choix</button>
                <div className="tw-panel-actions">
                  <button type="button" className="secondary-button" onClick={() => setComposer('text')}>Annuler</button>
                  <button type="button" className="primary-button" onClick={() => void sendMessage()} disabled={busy !== ''}><Send size={15} /> Envoyer</button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
      )}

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
            <p className="tw-picker-count" role="status">
              {channel === 'whatsapp' ? `${contacts.length} contact${contacts.length > 1 ? 's' : ''}` : ''}
              {channel === 'whatsapp' && groups.length > 0 ? ` · ${groups.length} groupe${groups.length > 1 ? 's' : ''}` : ''}
              {pickerQuery.trim() && ` · ${pickerItems.filter((item) => searchMatch(pickerQuery, item.label, item.sub, item.value)).length} résultat${pickerItems.filter((item) => searchMatch(pickerQuery, item.label, item.sub, item.value)).length > 1 ? 's' : ''}`}
            </p>
            <div className="tw-picker-list">
              {visiblePickerItems.map((item) => (
                <button type="button" key={`${item.group}:${item.value}`} className={`tw-picker-item${selectedTargets.includes(item.value) ? ' active' : ''}`} onClick={() => toggleTarget(item.value)} {...pickerMenuHandlers(item)}>
                  <ContactAvatar initData={initData} sessionId={sessionId} jid={item.group === 'Contacts' ? (contacts.find((entry) => entry.phone === item.value)?.jid || '') : item.value} label={item.label} small />
                  <span><strong>{item.label}</strong><small>{item.group} · {item.sub}</small></span>
                  {selectedTargets.includes(item.value) && <span className="tw-check">✓</span>}
                </button>
              ))}
              {pickerItems.length === 0 && <p className="terawhats-empty">Aucun contact disponible.</p>}
            </div>
            {pickerMenu && (
              <div className="tw-context" style={{ left: pickerMenu.x, top: pickerMenu.y }} role="menu" onPointerDown={(event) => event.stopPropagation()}>
                <button type="button" onClick={() => { setSelectedTargets((current) => Array.from(new Set([...current, ...visiblePickerItems.map((entry) => entry.value)]))); setPickerMenu(null) }}>Tout sélectionner{visiblePickerItems.length ? ` (${visiblePickerItems.length})` : ''}</button>

                {selectedTargets.includes(pickerMenu.value) && <button type="button" className="danger" onClick={() => { setSelectedTargets((current) => current.filter((entry) => entry !== pickerMenu.value)); setPickerMenu(null) }}>Retirer « {pickerMenu.label} »</button>}
                {selectedTargets.length > 0 && <button type="button" className="danger" onClick={() => { setSelectedTargets([]); setPickerMenu(null) }}>Supprimer la sélection ({selectedTargets.length})</button>}
              </div>
            )}
            {channel === 'telegram' && bots.length > 0 && (
              <select value={botId} onChange={(event) => setBotId(event.target.value)} aria-label="Bot Telegram">
                {bots.map((bot) => <option key={bot.id} value={bot.id}>{bot.name || bot.username || bot.id}</option>)}
              </select>
            )}
            <button type="button" className="primary-button" onClick={() => setPickerOpen(false)}>Terminé ({selectedTargets.length})</button>
          </div>
        </div>
      )}

      {contextMenu && (
        <div className="tw-context" style={{ left: contextMenu.x, top: contextMenu.y }} role="menu">
          {contextMenu.kind === 'conversation' ? (
            <button type="button" className="danger" role="menuitem" onClick={() => { const item = contextMenu.item as Conversation; setContextMenu(null); setDialog({ kind: 'delete-conversation', item }) }}><Trash2 size={14} /> Supprimer la conversation</button>
          ) : (
            <>
              {(contextMenu.item as Message).direction === 'out' && (contextMenu.item as Message).kind === 'text' && (contextMenu.item as Message).channel === 'whatsapp' && (
                <button type="button" role="menuitem" onClick={() => { const item = contextMenu.item as Message; setEditText(item.body || ''); setContextMenu(null); setDialog({ kind: 'edit-message', item }) }}>Modifier</button>
              )}
              {(contextMenu.item as Message).direction === 'out' && (contextMenu.item as Message).channel === 'whatsapp' && (
                <button type="button" className="danger" role="menuitem" onClick={() => { const item = contextMenu.item as Message; setContextMenu(null); setDialog({ kind: 'delete-message', item }) }}><Trash2 size={14} /> Supprimer…</button>
              )}
              <button type="button" className="danger" role="menuitem" onClick={() => { const item = contextMenu.item as Message; setContextMenu(null); void deleteMessageFor(item, 'me') }}>Supprimer pour moi</button>
              <button type="button" role="menuitem" onClick={() => { const item = contextMenu.item as Message; setContextMenu(null); setMessageSelecting(true); setSelectedMessages([item.id]) }}>Sélectionner</button>
            </>
          )}
        </div>
      )}

      {dialog?.kind === 'delete-conversation' && (
        <div className="tw-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Supprimer la conversation">
          <div className="tw-dialog">
            <h3>Supprimer la conversation</h3>
            <p>La conversation sera retirée de Terawhats. Rien n’est supprimé sur le téléphone du contact ni dans votre application WhatsApp : c’est seulement l’historique affiché ici qui disparaît.</p>
            <div className="tw-dialog-actions">
              <button type="button" className="secondary-button" onClick={() => setDialog(null)}>Annuler</button>
              <button type="button" className="danger-button" disabled={busy !== ''} onClick={() => { const item = dialog.item as Conversation; setDialog(null); void deleteConversation(item) }}>Supprimer</button>
            </div>
          </div>
        </div>
      )}

      {dialog?.kind === 'delete-message' && (
        <div className="tw-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Supprimer le message">
          <div className="tw-dialog">
            <h3>Supprimer le message</h3>
            <p>Choisissez comment supprimer ce message.</p>
            <div className="tw-dialog-actions">
              <button type="button" className="secondary-button" onClick={() => setDialog(null)}>Annuler</button>
              {(dialog.item as Message).direction === 'out' && (dialog.item as Message).channel === 'whatsapp' && (dialog.item as Message).kind === 'text' && (
                <button type="button" className="secondary-button" disabled={busy !== ''} onClick={() => void deleteMessageFor(dialog.item as Message, 'everyone')}>Pour tout le monde</button>
              )}
              <button type="button" className="danger-button" disabled={busy !== ''} onClick={() => void deleteMessageFor(dialog.item as Message, 'me')}>Pour moi uniquement</button>
            </div>
          </div>
        </div>
      )}

      {dialog?.kind === 'edit-message' && (
        <div className="tw-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Modifier le message">
          <div className="tw-dialog">
            <h3>Modifier le message</h3>
            <textarea value={editText} onChange={(event) => setEditText(event.target.value)} aria-label="Nouveau texte" />
            <div className="tw-dialog-actions">
              <button type="button" className="secondary-button" onClick={() => setDialog(null)}>Annuler</button>
              <button type="button" className="primary-button" disabled={busy !== ''} onClick={() => void editMessage(dialog.item as Message, editText)}>Enregistrer</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className={`toast notification-surface ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'} aria-live={toast.kind === 'error' ? 'assertive' : 'polite'}><span>{toast.message}</span><button onClick={() => setToast(null)} aria-label="Fermer"><X size={16} /></button></div>}
    </div>
  )
}
