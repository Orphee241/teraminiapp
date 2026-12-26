'use client'

import dynamic from 'next/dynamic'
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, BriefcaseBusiness, ChevronRight, Clipboard, ClipboardList, CreditCard, Edit3, FilePlus2, FileText, Headphones, Home, Languages, Maximize2, Menu, Pause, Play, MessageCircle, Mic, Minimize2, MoreVertical, Paperclip, Plus, Settings, ShieldCheck, ShoppingBag, Trash2, User, WalletCards, X } from 'lucide-react'
import InvoiceCenter from './components/InvoiceCenter'
import PdfViewer from './components/PdfViewer'
import { useVoiceRecorder, formatVoiceTime, MAX_VOICE_SECONDS, type VoiceDraft } from './components/voice-recorder'
import BrandColorPicker from './components/BrandColorPicker'
import SettingsCarousel from './components/SettingsCarousel'
import DocumentColorSimulator from './components/DocumentColorSimulator'
import TeamMembers from './components/TeamMembers'
import CountryOnboarding from './components/CountryOnboarding'
import { ConfirmDialog, TextPromptDialog } from './components/AppDialogs'
import TeradocWorkspace from './components/TeradocWorkspace'
import TerawhatsWorkspace from './components/TerawhatsWorkspace'
import { configureTelegramBackButton, openTelegramWindow, setTelegramVerticalSwipes, toggleTelegramFullscreen, type TelegramWindow } from '../lib/telegram-window'
import { installAutomaticTranslation, type AppLanguage } from '../lib/i18n'
import { createActionGate } from '../lib/action-gate'
import { documentOperationError } from '../lib/document-errors'
import { validateDocumentLines } from '../lib/document-form-validation'
import { buildDocumentPayload } from '../lib/document-payload'
import { categoryFromDocument as getCategoryFromDocument, type DocumentCategory } from '../lib/document-category'
import { COUNTRY_OPTIONS } from '../modules/profiles/country-catalog'
import { DOCUMENT_PACKS, type DocumentPack } from '../modules/documents/billing-policy'
import { type StaffRole } from '../modules/administration/permissions'
import { NOTIFICATION_DISMISS_MS } from '../lib/notification-constants'
import { LONG_PRESS_MS } from '../lib/gestures'
import { readNavigationSession, readTeradocSession, saveNavigationSession, saveTeradocSession } from '../lib/teradoc-session'

type Tab = 'accueil' | 'services' | 'facture' | 'profil' | 'tarifs'
type AccountPage = 'menu' | 'dashboard' | 'settings' | 'profile' | 'subscriptions' | 'transaction' | 'assistance'
type NoticeKind = 'error' | 'success'
type ProfileStatus = 'idle' | 'loading' | 'ready' | 'error'
type ConversationSummary = { id: string; title: string; status: string; created_at: string; updated_at: string }
type ConversationMessage = { id?: string; localId?: string; role: 'user' | 'assistant'; text: string; sentAt?: string; attachmentUrl?: string; attachmentKind?: 'voice'; voiceDuration?: number; sending?: boolean; failed?: boolean }
type StoredMessage = { id: string; role: 'user' | 'assistant'; text: string; sent_at: string; attachment_json?: string | null }
/** Aperçu durable : la clé objet persistée est relue via /api/media/preview (URL signée régénérée à chaque usage). */
function attachmentPreview(attachmentJson?: string | null) {
  try { const parsed = attachmentJson ? JSON.parse(attachmentJson) : null; return parsed && typeof parsed.key === 'string' && parsed.key ? `/api/media/preview?key=${encodeURIComponent(parsed.key)}` : undefined } catch { return undefined }
}
function attachmentMeta(attachmentJson?: string | null): { kind?: 'voice'; duration?: number } {
  try { const parsed = attachmentJson ? JSON.parse(attachmentJson) : null; return { kind: parsed?.kind === 'voice' ? 'voice' : undefined, duration: Number(parsed?.duration_seconds || 0) || undefined } } catch { return {} }
}
function toConversationMessage(item: StoredMessage): ConversationMessage { const meta = attachmentMeta(item.attachment_json); return { id: item.id, role: item.role, text: item.text, sentAt: item.sent_at, attachmentUrl: attachmentPreview(item.attachment_json), attachmentKind: meta.kind, voiceDuration: meta.duration } }
type EditableDocument = { id: number; type_document: string; numero: string; montant: number; notes?: string | Record<string, unknown>; [key: string]: unknown }
type DocumentKind = 'devis' | 'facture'
type DocumentLine = { designation: string; quantity: string; unit_price: string }
type DocumentFormValues = { client_name: string; client_phone: string; client_address: string; client_nif: string; client_rccm: string; items: DocumentLine[] }
const PAYMENT_DEADLINE_MS = 30_000
const LIBREVILLE_TIME_ZONE = 'Africa/Libreville'
const paymentStatusLabel = (status: string) => { const value = status.toUpperCase(); if (value === 'COMPLETED' || value === 'SUCCESS') return 'Succès'; if (['FAILED', 'FAILURE', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(value)) return 'Échec'; if (['PENDING', 'PROCESSING', 'ACCEPTED'].includes(value)) return 'En cours'; return status }
/** Aperçu d'image du chat : la route /api/media/preview exige l'en-tête Telegram, qu'une balise img ne peut pas envoyer.
 *  On récupère l'image en blob via fetch (même origine), puis on l'affiche via une URL objet.
 *  Le fetch est mis en cache par clé pour ne pas recommencer à chaque rendu / ouverture de Michelle. */
const chatPreviewCache = new Map<string, string>()
function ChatAttachment({ src, alt, initData, onOpen }: { src: string; alt: string; initData: string; onOpen?: (url: string) => void }) {
  const [resolved, setResolved] = useState(() => src.startsWith('/api/media/preview') ? chatPreviewCache.get(src) || '' : src)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!src.startsWith('/api/media/preview')) { setResolved(src); setFailed(false); return }
    const cached = chatPreviewCache.get(src)
    if (cached) { setResolved(cached); setFailed(false); return }
    let cancelled = false
    const controller = new AbortController()
    setFailed(false)
    fetch(src, { headers: initData ? { 'x-telegram-init-data': initData } : {}, cache: 'no-store', signal: controller.signal })
      .then(response => { if (!response.ok) throw new Error('preview'); return response.blob() })
      .then(blob => { const url = URL.createObjectURL(blob); chatPreviewCache.set(src, url); if (!cancelled) setResolved(url) })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true; controller.abort() }
  }, [src, initData])
  if (failed) return <span className="chat-attachment-failed" role="status">Aperçu indisponible</span>
  if (!resolved) return <span className="chat-attachment-loading" aria-label="Chargement de l’aperçu" role="status" />
  return <button type="button" className="chat-attachment-button" onClick={() => onOpen?.(resolved)} aria-label="Agrandir l’image"><img className="chat-attachment-preview" src={resolved} alt={alt} /></button>
}
function ImageViewer({ url, alt, onClose }: { url: string; alt: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow; document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = previous }
  }, [onClose])
  return <div className="image-viewer" role="dialog" aria-modal="true" aria-label={alt || 'Aperçu de l’image'} onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}><img src={url} alt={alt} /><button type="button" className="image-viewer-close" onClick={onClose} aria-label="Fermer l’aperçu"><X size={22} /></button></div>
}
/** Lecteur de note vocale type WhatsApp/Telegram : lecture/pause, ondes animées, barre de progression. */
function VoicePlayer({ src, initData, duration, label }: { src: string; initData: string; duration?: number; label?: string }) {
  const [resolved, setResolved] = useState(() => src.startsWith('/api/media/preview') ? chatPreviewCache.get(src) || '' : src)
  const [failed, setFailed] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [total, setTotal] = useState(duration || 0)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  useEffect(() => {
    if (!src.startsWith('/api/media/preview')) { setResolved(src); return }
    const cached = chatPreviewCache.get(src); if (cached) { setResolved(cached); return }
    let cancelled = false; const controller = new AbortController()
    fetch(src, { headers: initData ? { 'x-telegram-init-data': initData } : {}, cache: 'no-store', signal: controller.signal })
      .then(response => { if (!response.ok) throw new Error('preview'); return response.blob() })
      .then(blob => { const url = URL.createObjectURL(blob); chatPreviewCache.set(src, url); if (!cancelled) setResolved(url) })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true; controller.abort() }
  }, [src, initData])
  const toggle = () => {
    const audio = audioRef.current; if (!audio) return
    if (audio.paused) { void audio.play().catch(error => { console.error('[michelle] audio_play_failed', error?.name || error) }) } else { audio.pause() }
  }
  /** Webm enregistré par MediaRecorder : duration = Infinity tant que le fichier n'est pas indexé.
   *  On utilise alors la durée connue (métadonnée) pour la barre et la recherche. */
  const effectiveDuration = () => {
    const audio = audioRef.current
    const value = audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : total
    return value && Number.isFinite(value) ? value : 0
  }
  const seek = (event: React.MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current; const limit = effectiveDuration(); if (!audio || !limit) return
    const rect = event.currentTarget.getBoundingClientRect()
    audio.currentTime = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * limit
  }
  /** Débloque le badge de durée quand le navigateur met du temps à indexer le webm. */
  useEffect(() => { const audio = audioRef.current; if (!audio) return; const sync = () => { if (Number.isFinite(audio.duration) && audio.duration > 0) setTotal(audio.duration) }; audio.addEventListener('durationchange', sync); return () => audio.removeEventListener('durationchange', sync) }, [resolved])
  if (failed) return <span className="voice-player-failed" role="status">Note vocale indisponible</span>
  if (!resolved) return <span className="voice-player-loading" aria-label="Chargement de la note vocale" role="status" />
  const shownTotal = total || duration || 0
  const progress = shownTotal ? Math.min(100, (current / shownTotal) * 100) : 0
  return <div className="voice-player"><audio ref={audioRef} src={resolved} preload="metadata" onLoadedMetadata={event => { if (event.currentTarget.duration && Number.isFinite(event.currentTarget.duration)) setTotal(event.currentTarget.duration) }} onTimeUpdate={event => setCurrent(event.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setCurrent(0) }} onError={() => { console.error('[michelle] audio_element_error', audioRef.current?.error?.code) }} /><button type="button" className="voice-play" onClick={toggle} aria-label={playing ? 'Mettre en pause' : 'Lire la note vocale'}>{playing ? <Pause size={18} /> : <Play size={18} />}</button><div className="voice-track" onClick={seek} role="slider" aria-label={label || 'Note vocale'} aria-valuemin={0} aria-valuemax={Math.round(total || 0)} aria-valuenow={Math.round(current)}><span className="voice-wave" aria-hidden="true" style={{ '--voice-progress': `${progress}%` } as React.CSSProperties} /><span className="voice-progress" style={{ width: `${progress}%` }} /></div><span className="voice-duration">{formatVoiceTime(playing || current > 0 ? Math.max(0, shownTotal - current) : shownTotal)}</span></div>
}
function cleanMichelleText(text: string) { return text.replace(/\*\*/g, '').replace(/\*/g, '') }
const formatLibreville = (value: Date | string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { ...options, timeZone: LIBREVILLE_TIME_ZONE }).format(typeof value === 'string' ? new Date(value) : value)
const calendarDay = (value: string | Date) => { const date = typeof value === 'string' ? new Date(value) : value; const parts = new Intl.DateTimeFormat('en-CA', { timeZone: LIBREVILLE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date); return Date.UTC(Number(parts.find(part => part.type === 'year')?.value), Number(parts.find(part => part.type === 'month')?.value) - 1, Number(parts.find(part => part.type === 'day')?.value)) }
const messageDateLabel = (value?: string) => {
  if (!value) return ''
  const date = new Date(value); if (Number.isNaN(date.getTime())) return ''
  const today = calendarDay(new Date()); const day = calendarDay(date); const difference = Math.round((today - day) / 86_400_000)
  if (difference === 0) return "Aujourd’hui"
  if (difference === 1) return 'Hier'
  if (difference === 2) return 'Avant-hier'
  return formatLibreville(date, { day: '2-digit', month: 'long' })
}
const paymentBusinessMessage = (status: string, fallback?: string) => {
  const value = status.toUpperCase()
  if (value.includes('INSUFFICIENT')) return 'Fonds insuffisants pour effectuer ce paiement.'
  if (value.includes('PIN') || value.includes('PASSWORD') || value.includes('AUTH')) return 'Le mot de passe Airtel Money est incorrect.'
  if (value.includes('TIMEOUT') || value.includes('EXPIRED')) return 'Le délai de paiement est expiré. Recommencez avec le bon numéro.'
  if (value.includes('AMOUNT')) return 'Le montant du paiement est incorrect.'
  return fallback || 'Le paiement n’a pas été confirmé par l’opérateur.'
}

const normalizeTaxes = (value: TelegramProfile['custom_taxes']): TaxRule[] => {
  try {
    const parsed = Array.isArray(value) ? value : JSON.parse(value || '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((tax): tax is Record<string, unknown> => Boolean(tax) && typeof tax === 'object').map(tax => {
      const appliesTo: Array<'devis' | 'facture'> = Array.isArray(tax.applies_to) && tax.applies_to.includes('facture') && !tax.applies_to.includes('devis') ? ['facture'] : ['devis', 'facture']
      return { name: String(tax.name || '').trim(), percentage: String(tax.percentage || ''), active: tax.active !== false, applies_to: appliesTo }
    }).filter(tax => tax.name && Number.isFinite(Number(tax.percentage)))
  } catch { return [] }
}

function documentFormValues(document: EditableDocument | null): DocumentFormValues {
  const empty = { client_name: '', client_phone: '', client_address: '', client_nif: '', client_rccm: '', items: [{ designation: '', quantity: '1', unit_price: '' }] }
  if (!document) return empty
  try {
    const parsed = typeof document.notes === 'string' ? JSON.parse(document.notes || '{}') : document.notes || document.data || document.payload || document

    const client = parsed.client || {}
    const items = Array.isArray(parsed.items) && parsed.items.length ? parsed.items : [{}]
    return {
      client_name: String(client.name || client.full_name || ''),
      client_phone: String(client.phone || ''),
      client_address: String(client.address || ''),
      client_nif: String(client.tax_id || client.nif || ''),
      client_rccm: String(client.rccm || ''),
      items: items.map((item: { designation?: string; description?: string; quantity?: number; unit_price?: number }) => ({
        designation: String(item.designation || item.description || ''),
        quantity: String(item.quantity ?? 1),
        unit_price: String(item.unit_price ?? ''),
      })),
    }
  } catch { return empty }
}
type TaxRule = { name: string; percentage: string; active: boolean; applies_to: Array<'devis' | 'facture'> }
type TelegramProfile = { telegram_id: string; username: string; first_name: string; last_name: string; language_code: string; photo_url: string; email: string; phone: string; address: string; company_name: string; nif: string; rccm: string; logo_url: string; brand_color: string; country_code: string; country_name: string; phone_country_code: string; currency_code: string; custom_taxes?: string | TaxRule[] }
type TelegramWebApp = TelegramWindow & { initData: string; isExpanded?: boolean; setHeaderColor?: (color: string) => void; setBackgroundColor?: (color: string) => void }
declare global { interface Window { Telegram?: { WebApp?: TelegramWebApp } } }

type ServiceItem = { label: string; description: string; icon: typeof FileText; documentKind?: DocumentKind }

const services: ServiceItem[] = [
  { label: 'Créer un devis', description: 'Demander un devis professionnel personnalisé.', icon: Plus, documentKind: 'devis' },
  { label: 'Créer une facture', description: 'Créer une facture professionnelle.', icon: FilePlus2, documentKind: 'facture' },
  { label: 'Terazon', description: 'Boutiques en ligne et solutions de vente digitale.', icon: ShoppingBag },
  { label: 'Teraform', description: 'Accompagnement et formations adaptées à vos besoins.', icon: ClipboardList },
  { label: 'Teradiv', description: 'Un espace de divertissement numérique à découvrir.', icon: Headphones },
  { label: 'Teradoc', description: 'Créer un CV et préparer vos documents professionnels.', icon: FileText },
  { label: 'Terawhats', description: 'Messagerie WhatsApp et Telegram centralisée.', icon: MessageCircle },
]

export default function HomePage() {
  const [tab, setTab] = useState<Tab>('accueil')
  const [documentKind, setDocumentKind] = useState<DocumentKind>('facture')
  const [documentCategory, setDocumentCategory] = useState<DocumentCategory>('prestation')
  const [editingDocument, setEditingDocument] = useState<EditableDocument | null>(null)
  const [seededDocument, setSeededDocument] = useState<EditableDocument | null>(null)
  const [lineItems, setLineItems] = useState<DocumentLine[]>([{ designation: '', quantity: '1', unit_price: '' }])
  const [formOpen, setFormOpen] = useState(false)
  const [formDraft, setFormDraft] = useState<{ client_name: string; client_phone: string; client_address: string; client_nif: string; client_rccm: string } | null>(null)
  const [formDraftKey, setFormDraftKey] = useState('plain')
  const [teradocOpen, setTeradocOpen] = useState(false)
  const [terawhatsOpen, setTerawhatsOpen] = useState(false)
  const [campaignEntry, setCampaignEntry] = useState(false)
  const [terawhatsUnread, setTerawhatsUnread] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [messageKind, setMessageKind] = useState<NoticeKind>('error')
  const [packOffer, setPackOffer] = useState<{ usedToday: number; exhaustedType: DocumentKind; packs: readonly DocumentPack[] } | null>(null)
  const [paymentPack, setPaymentPack] = useState<DocumentPack | null>(null)
  const [paymentPhone, setPaymentPhone] = useState('')
  const [paymentBusy, setPaymentBusy] = useState(false)
  const [paymentStatus, setPaymentStatus] = useState('')
  const [archiveRefresh, setArchiveRefresh] = useState<{ kind: DocumentKind; key: number } | null>(null)
  const [initData, setInitData] = useState('')
  const [michelleOpen, setMichelleOpen] = useState(false)
  const [chatInput, setChatInput] = useState('')
  const [chatBusy, setChatBusy] = useState(false)
  const [voiceDraft, setVoiceDraft] = useState<VoiceDraft | null>(null)
  const [typingVisible, setTypingVisible] = useState(false)
  const typingTimer = useRef<number | null>(null)
  const [adminAvailable, setAdminAvailable] = useState(false)
  const [adminRole, setAdminRole] = useState<StaffRole | null>(null)
  const [desktopTelegram, setDesktopTelegram] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const invoiceBackRef = useRef<() => void>(() => undefined)
  const teradocBackHandlerRef = useRef<(() => boolean) | null>(null)
  const registerTeradocBackHandler = useCallback((handler: (() => boolean) | null) => { teradocBackHandlerRef.current = handler }, [])
  const terawhatsBackHandlerRef = useRef<(() => boolean) | null>(null)
  const registerTerawhatsBackHandler = useCallback((handler: (() => boolean) | null) => { terawhatsBackHandlerRef.current = handler }, [])
  const [telegramAvailable, setTelegramAvailable] = useState(false)
  const [runtimeResolved, setRuntimeResolved] = useState(false)
  const [profileStatus, setProfileStatus] = useState<ProfileStatus>('idle')
  const [profileError, setProfileError] = useState('')
  const [profile, setProfile] = useState<TelegramProfile>({ telegram_id: '', username: '', first_name: '', last_name: '', language_code: '', photo_url: '', email: '', phone: '', address: '', company_name: '', nif: '', rccm: '', logo_url: '', brand_color: '#D71920', country_code: '', country_name: '', phone_country_code: '', currency_code: '' })
  const [profileMessage, setProfileMessage] = useState('')
  const [accountPage, setAccountPage] = useState<AccountPage>('menu')
  const [language, setLanguage] = useState('fr')
  const [chatMessages, setChatMessages] = useState<ConversationMessage[]>([])
  const [michelleDocumentPreview, setMichelleDocumentPreview] = useState<{ id: string; title: string } | null>(null)
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [activeConversationId, setActiveConversationId] = useState('')
  const [conversationDrawerOpen, setConversationDrawerOpen] = useState(false)
  const [conversationMenuId, setConversationMenuId] = useState('')
  const [renameTarget, setRenameTarget] = useState<ConversationSummary | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ConversationSummary | null>(null)
  const [conversationBusy, setConversationBusy] = useState(false)
  const [messageActions, setMessageActions] = useState<ConversationMessage | null>(null)
  const [editMessageTarget, setEditMessageTarget] = useState<ConversationMessage | null>(null)
  const [deleteMessageTarget, setDeleteMessageTarget] = useState<ConversationMessage | null>(null)
  const [messageActionBusy, setMessageActionBusy] = useState(false)
  const [imageViewer, setImageViewer] = useState<{ url: string; alt: string } | null>(null)
  const longPressTimer = useRef<number | null>(null)
  const longPressStart = useRef<{ x: number; y: number } | null>(null)
  const longPressFired = useRef(false)
  const [floatingDate, setFloatingDate] = useState('')
  const floatingDateTimer = useRef<number | null>(null)
  const visibleFloatingDate = useRef('')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const chatMessagesRef = useRef<HTMLDivElement>(null)
  const createGate = useRef(createActionGate())
  const messageGate = useRef(createActionGate())
  const mediaGate = useRef(createActionGate())
  const deleteMessageGate = useRef(createActionGate())

  const notify = (text: string, kind: NoticeKind = 'error') => { setMessageKind(kind); setMessage(text) }
  const closeTeradoc = () => setTeradocOpen(false)

  const bootstrapProfile = (data: string) => {
    setProfileStatus('loading')
    setProfileError('')
    void fetch('/api/profile', { method: 'POST', headers: { 'x-telegram-init-data': data } })
      .then(async response => {
        if (!response.ok) throw new Error('profile bootstrap failed')
        const value = await response.json() as { profile?: TelegramProfile }
        if (!value.profile) throw new Error('profile bootstrap returned no profile')
        setProfile(value.profile)
        setProfileStatus('ready')
      })
      .catch(() => {
        setProfileStatus('error')
        setProfileError('Impossible de charger votre profil. Vérifiez votre connexion puis réessayez.')
      })
  }


  useEffect(() => {
    const webApp = window.Telegram?.WebApp
    const hasTelegram = Boolean(webApp?.initData)
    const data = webApp?.initData || ''
    setTelegramAvailable(hasTelegram)
    setLanguage(window.localStorage.getItem('terainterface-language') || 'fr')
    const savedTab = window.localStorage.getItem('terainterface-tab') as Tab | null
    const savedAccountPage = window.localStorage.getItem('terainterface-account-page') as AccountPage | null
    if (savedTab && ['accueil', 'services', 'facture', 'profil', 'tarifs'].includes(savedTab)) setTab(savedTab)
    const savedTeradocShell = readTeradocSession<{ opened?: boolean }>(data, 'shell')
    setTeradocOpen(savedTab === 'services' && savedTeradocShell?.opened === true)
    // Rechargement natif Telegram : on rouvre exactement le même écran.
    const savedNav = readNavigationSession<{ tab?: string; terawhatsOpen?: boolean; teradocOpen?: boolean; accountPage?: string; formOpen?: boolean }>(data)
    if (savedNav?.tab && ['accueil', 'services', 'facture', 'profil', 'tarifs'].includes(savedNav.tab)) setTab(savedNav.tab as Tab)
    if (savedNav?.tab === 'services' && savedNav.terawhatsOpen === true) setTerawhatsOpen(true)
    if (savedNav?.tab === 'services' && savedNav.teradocOpen === true) setTeradocOpen(true)
    if (savedNav?.accountPage && ['menu', 'dashboard', 'settings', 'profile', 'subscriptions', 'transaction', 'assistance'].includes(savedNav.accountPage)) setAccountPage(savedNav.accountPage as AccountPage)
    if (savedNav?.formOpen === true) {
      const draft = readTeradocSession<{ documentKind?: DocumentKind; documentCategory?: DocumentCategory; client_name?: string; client_phone?: string; client_address?: string; client_nif?: string; client_rccm?: string; designations?: string[]; quantities?: string[]; unit_prices?: string[]; lineItems?: DocumentLine[] }>(data, 'document-form')
      if (draft) {
        if (draft.documentKind) setDocumentKind(draft.documentKind)
        if (draft.documentCategory) setDocumentCategory(draft.documentCategory)
        const count = Math.max(draft.designations?.length || 0, 1)
        const items: DocumentLine[] = Array.from({ length: count }, (_, index) => ({ designation: String(draft.designations?.[index] ?? ''), quantity: String(draft.quantities?.[index] ?? '1'), unit_price: String(draft.unit_prices?.[index] ?? '') }))
        setLineItems(items)
        setFormDraft({ client_name: draft.client_name || '', client_phone: draft.client_phone || '', client_address: draft.client_address || '', client_nif: draft.client_nif || '', client_rccm: draft.client_rccm || '' })
        setFormDraftKey('draft-restored')
      }
      setFormOpen(true)
    }
    if (savedAccountPage && ['menu', 'dashboard', 'settings', 'profile', 'subscriptions', 'transaction', 'assistance'].includes(savedAccountPage)) setAccountPage(savedAccountPage)
    if (!savedTab || savedTab !== 'profil') setAccountPage('menu')
    setRuntimeResolved(true)
    if (!webApp || !hasTelegram) return
    const telegram = webApp
    setTelegramVerticalSwipes(telegram, false)
    setDesktopTelegram(openTelegramWindow(telegram))
    const syncSafeAreas = () => {
      const safe = telegram.safeAreaInset || {}
      const content = telegram.contentSafeAreaInset || {}
      for (const [name, value] of Object.entries(safe)) document.documentElement.style.setProperty(`--tg-safe-area-inset-${name}`, `${Number(value) || 0}px`)
      for (const [name, value] of Object.entries(content)) document.documentElement.style.setProperty(`--tg-content-safe-area-inset-${name}`, `${Number(value) || 0}px`)
    }
    syncSafeAreas()
    telegram.onEvent?.('safeAreaChanged', syncSafeAreas)
    telegram.onEvent?.('contentSafeAreaChanged', syncSafeAreas)
    telegram.BackButton?.hide()
    setFullscreen(Boolean(telegram.isFullscreen))
    const syncFullscreen = () => setFullscreen(Boolean(telegram.isFullscreen))
    telegram.onEvent?.('fullscreenChanged', syncFullscreen)
    telegram.onEvent?.('fullscreenFailed', syncFullscreen)
    const expandOnReady = () => { if (!telegram.isExpanded) telegram.expand() }
    window.addEventListener('load', expandOnReady, { once: true })
    setInitData(data)
    if (data) {
      bootstrapProfile(data)
      void fetch('/api/admin/access', { headers: { 'x-telegram-init-data': data }, cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(payload => { setAdminAvailable(Boolean(payload?.allowed)); if (payload?.role) setAdminRole(payload.role as StaffRole) }).catch(() => undefined)
    }
    return () => {
      window.removeEventListener('load', expandOnReady)
      telegram.offEvent?.('fullscreenChanged', syncFullscreen)
      telegram.offEvent?.('fullscreenFailed', syncFullscreen)
      telegram.offEvent?.('safeAreaChanged', syncSafeAreas)
      telegram.offEvent?.('contentSafeAreaChanged', syncSafeAreas)
      setTelegramVerticalSwipes(telegram, true)
    }
  }, [])

  useEffect(() => {
    if (!runtimeResolved || !initData) return
    saveTeradocSession(initData, 'shell', { opened: tab === 'services' && teradocOpen })
    saveNavigationSession(initData, {
      tab,
      teradocOpen: tab === 'services' && teradocOpen,
      terawhatsOpen: tab === 'services' && terawhatsOpen,
      accountPage,
      formOpen,
    })
  }, [runtimeResolved, initData, tab, teradocOpen, terawhatsOpen, accountPage, formOpen])

  // Badge global Terawhats : total des messages entrants non lus (rafraîchi toutes les 4 s,
  // même quand l'utilisateur est ailleurs dans l'application).
  useEffect(() => {
    if (!initData) return
    let cancelled = false
    const loadUnread = async () => {
      try {
        const response = await fetch('/api/services/terawhats?view=unread', { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
        if (!response.ok) return
        const payload = await response.json()
        if (!cancelled) setTerawhatsUnread(Number(payload?.total || 0))
      } catch { /* silencieux */ }
    }
    void loadUnread()
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') void loadUnread() }, 4000)
    document.addEventListener('visibilitychange', loadUnread)
    return () => { cancelled = true; window.clearInterval(interval); document.removeEventListener('visibilitychange', loadUnread) }
  }, [initData])

  // Suivi global des envois groupes Terawhats (bannière persistante + toast de fin),
  // visible partout dans l'application même hors de Terawhats.
  const [activeBroadcast, setActiveBroadcast] = useState<{ id: string; sent: number; total: number; failed: number; status: string; startedAt: number; finished?: boolean } | null>(null)
  const announcedBroadcasts = useRef<Set<string>>(new Set())
  // Chronomètre affiché dans le bandeau : simple minuterie locale d'une seconde,
  // aucun appel réseau supplémentaire et aucun effet sur l'envoi en cours.
  const [broadcastElapsed, setBroadcastElapsed] = useState(0)
  useEffect(() => {
    if (!activeBroadcast) { setBroadcastElapsed(0); return }
    const tick = () => setBroadcastElapsed(Math.max(0, Math.floor((Date.now() - activeBroadcast.startedAt) / 1000)))
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [activeBroadcast?.id, activeBroadcast?.startedAt])
  useEffect(() => {
    if (!initData) return
    let cancelled = false
    const check = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const response = await fetch('/api/services/terawhats?view=broadcasts&limit=3', { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
        if (!response.ok) return
        const payload = await response.json()
        const list = Array.isArray(payload?.broadcasts) ? payload.broadcasts : []
        if (cancelled) return
        const running = list.find((item: { status: string }) => ['pending', 'running', 'paused'].includes(String(item.status)))
        setActiveBroadcast(running ? { id: String(running.id), sent: Number(running.sent || 0), total: Number(running.total || 0), failed: Number(running.failed || 0), status: String(running.status), startedAt: Date.parse(String(running.created_at || '').replace(' ', 'T') + (String(running.created_at || '').includes('Z') ? '' : 'Z')) || Date.now() } : null)
        // Fin d'envoi : on ne notifie plus par un message d'échec persistant — le suivi,
        // la relance des échecs et la suppression vivent dans l'onglet Campagne de Terawhats.
        for (const item of list) {
          const id = String(item.id || '')
          const terminal = ['completed', 'completed_with_failures', 'cancelled', 'failed'].includes(String(item.status))
          if (id && terminal) announcedBroadcasts.current.add(id)
        }
      } catch { /* silencieux */ }
    }
    void check()
    const interval = window.setInterval(check, activeBroadcast ? 3000 : 8000)
    document.addEventListener('visibilitychange', check)
    return () => { cancelled = true; window.clearInterval(interval); document.removeEventListener('visibilitychange', check) }
  }, [initData, activeBroadcast])

  const openTerawhatsFromBadge = () => { setTab('services'); setTerawhatsOpen(true); window.localStorage.setItem('terainterface-tab', 'services') }
  const openCampaigns = () => { setCampaignEntry(true); openTerawhatsFromBadge() }

  useEffect(() => {
    if (!initData) return
    let pending = false
    const heartbeat = async () => {
      if (pending || document.visibilityState === 'hidden') return
      pending = true
      try { await fetch('/api/profile/presence', { method: 'POST', headers: { 'x-telegram-init-data': initData }, cache: 'no-store', keepalive: true }) } catch { /* A later heartbeat retries transient connection failures. */ } finally { pending = false }
    }
    void heartbeat()
    const interval = window.setInterval(heartbeat, 60_000)
    const onVisibilityChange = () => { if (document.visibilityState === 'visible') void heartbeat() }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange', onVisibilityChange) }
  }, [initData])

  useEffect(() => {
    const telegram = window.Telegram?.WebApp
    if (!telegram) return
    const visible = tab !== 'accueil' || accountPage !== 'menu' || formOpen || michelleOpen
    const onBack = () => {
      if (michelleOpen) return setMichelleOpen(false)
      if (formOpen) return closeForm()
      if (tab === 'services' && teradocOpen) {
        if (teradocBackHandlerRef.current?.()) return
        return closeTeradoc()
      }
      if (tab === 'services' && terawhatsOpen) {
        if (terawhatsBackHandlerRef.current?.()) return
        return setTerawhatsOpen(false)
      }
      if (tab === 'facture') return invoiceBackRef.current()
      if (tab === 'profil' && accountPage !== 'menu') return navigateAccount('menu')
      if (tab !== 'accueil') return navigate('accueil')
    }
    return configureTelegramBackButton(telegram, visible, onBack)
  }, [tab, accountPage, formOpen, michelleOpen, teradocOpen, terawhatsOpen])

  const toggleFullscreen = () => {
    const webApp = window.Telegram?.WebApp
    if (webApp) toggleTelegramFullscreen(webApp)
  }

  useEffect(() => { if (!michelleOpen || !initData) return; let cancelled = false; fetch('/api/conversations', { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(data => { if (!cancelled && data) { setConversations(data.conversations || []); setActiveConversationId(data.conversation?.id || ''); if (data.messages) setChatMessages(data.messages.map(toConversationMessage)) } }).catch(() => undefined); return () => { cancelled = true } }, [michelleOpen, initData])
  const updateFloatingDate = (container: HTMLDivElement) => {
    const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-message-date]'))
    const current = rows.filter(row => row.offsetTop <= container.scrollTop + 36).at(-1)
    const nextDate = current?.dataset.messageDate || messageDateLabel(chatMessages.at(-1)?.sentAt)
    if (nextDate !== visibleFloatingDate.current) { visibleFloatingDate.current = nextDate; setFloatingDate(nextDate) }
  }

  const handleChatScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const container = event.currentTarget
    updateFloatingDate(container)
    if (floatingDateTimer.current) window.clearTimeout(floatingDateTimer.current)
    floatingDateTimer.current = window.setTimeout(() => { visibleFloatingDate.current = ''; setFloatingDate('') }, 800)
  }

  useEffect(() => { if (!michelleOpen) return; const node = chatMessagesRef.current; if (node) node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' }) }, [michelleOpen, chatMessages, chatBusy])

  const categoryFromDocument = (document: EditableDocument | null): DocumentCategory => getCategoryFromDocument(document as (EditableDocument & { service_type?: string }) | null)
  const openCreate = (kind: DocumentKind, document: EditableDocument | null = null) => { const values = documentFormValues(document); setDocumentKind(kind); setDocumentCategory(categoryFromDocument(document)); setEditingDocument(document); setSeededDocument(null); setFormDraft(null); setLineItems(values.items); setMessage(''); setFormOpen(true) }
  const openInvoiceFromQuote = (document: { id: number; type_document: string; numero: string; montant: number; notes?: string; service_type?: string }) => { const seed: EditableDocument = { ...document }; const values = documentFormValues(seed); setDocumentKind('facture'); setDocumentCategory(categoryFromDocument(seed)); setEditingDocument(null); setSeededDocument(seed); setFormDraft(null); setLineItems(values.items); setMessage(''); setFormOpen(true) }
  const closeForm = () => { if (!busy) { setFormOpen(false); setSeededDocument(null) } }
  const openTeradoc = () => { setTab('services'); setTeradocOpen(true); window.localStorage.setItem('terainterface-tab', 'services'); saveTeradocSession(initData, 'shell', { opened: true }) }
  const onServiceClick = (service: ServiceItem) => service.documentKind ? openCreate(service.documentKind) : service.label === 'Teradoc' ? openTeradoc() : service.label === 'Terawhats' ? setTerawhatsOpen(true) : notify('Ce service sera bientôt disponible.')
  const openAccount = (page: AccountPage = 'menu') => { setAccountPage(page); setTab('profil'); window.localStorage.setItem('terainterface-account-page', page); window.localStorage.setItem('terainterface-tab', 'profil') }
  const navigate = (value: Tab) => { setTab(value); if (value !== 'services' || tab === 'services') { closeTeradoc(); setTerawhatsOpen(false) }; if (value !== 'profil') setAccountPage('menu'); window.localStorage.setItem('terainterface-tab', value); if (value !== 'profil') window.localStorage.setItem('terainterface-account-page', 'menu') }
  const navigateAccount = (value: AccountPage) => { setAccountPage(value); window.localStorage.setItem('terainterface-account-page', value) }
  const updateLanguage = (value: string) => { setLanguage(value); window.localStorage.setItem('terainterface-language', value); notify(value === 'fr' ? 'Langue française sélectionnée.' : 'English selected.', 'success') }

  async function createDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (createGate.current.busy) return
    return createGate.current.run(async () => {
    setBusy(true); setMessage('')
    const form = new FormData(event.currentTarget)
    const designations = form.getAll('designation')
    const quantities = form.getAll('quantity')
    const unitPrices = form.getAll('unit_price')
    const lineValidation = validateDocumentLines(designations.map((designation, index) => ({ designation: String(designation), quantity: String(quantities[index] ?? ''), unit_price: String(unitPrices[index] ?? '') })))
    if (lineValidation.error) { notify(lineValidation.error); setBusy(false); return }
    const items = lineValidation.items
    let existingClient: { name?: string; address?: string; phone?: string; tax_id?: string; rccm?: string } = {}
    const sourceDocument = editingDocument || seededDocument
    let documentBrandColor = sourceDocument ? '#D71920' : (profile.brand_color || '#D71920')
    if (sourceDocument?.notes) { try { const parsed = typeof sourceDocument.notes === 'string' ? JSON.parse(sourceDocument.notes) : sourceDocument.notes; existingClient = (parsed as { client?: typeof existingClient }).client || {}; const storedColor = String((parsed as { brand_color?: string }).brand_color || ''); if (/^#[0-9a-fA-F]{6}$/.test(storedColor)) documentBrandColor = storedColor.toUpperCase() } catch { existingClient = {} } }
    const issuerName = profile.company_name.trim()
    const issuerPhone = profile.phone.trim()
    const issuerAddress = profile.address.trim()
    if (!issuerName || !issuerPhone || !issuerAddress) {
      notify('Complétez les informations de votre entreprise dans Paramètres avant de créer le document.')
      setAccountPage('settings')
      setTab('profil')
      window.localStorage.setItem('terainterface-account-page', 'settings')
      window.localStorage.setItem('terainterface-tab', 'profil')
      setBusy(false)
      return
    }
    const formElement = event.currentTarget
    try {
      let logoUrl = ''
      let logoUnavailable = false
      if (profile.logo_url.trim()) {
        try {
          const logoResponse = await fetch('/api/profile/logo', { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
          const logoData = await logoResponse.json().catch(() => ({}))
          logoUrl = logoResponse.ok ? String(logoData.logo_url || '') : ''
          logoUnavailable = !logoUrl
        } catch { logoUnavailable = true }
      }
      const customTaxes = normalizeTaxes(profile.custom_taxes).filter(tax => tax.active && tax.applies_to.includes(documentKind))
      const taxRate = customTaxes.reduce((sum, tax) => sum + Number(tax.percentage), 0)
      const payload = buildDocumentPayload({ document_type: documentKind, number: editingDocument?.numero || '', issuer: { name: issuerName, company: issuerName, address: issuerAddress, phone: issuerPhone, tax_id: profile.nif.trim(), rccm: profile.rccm.trim() }, client: { name: String(form.get('client_name') || existingClient.name || ''), address: String(form.get('client_address') || existingClient.address || ''), phone: String(form.get('client_phone') || existingClient.phone || ''), tax_id: String(form.get('client_nif') || existingClient.tax_id || ''), rccm: String(form.get('client_rccm') || existingClient.rccm || '') }, service_type: documentCategory === 'prestation_vente' ? 'Prestation + vente' : documentCategory === 'vente' ? 'Vente' : 'Prestation', template_profile: 'client_zero', logo_enabled: Boolean(logoUrl), client_logo_path: logoUrl, brand_color: documentBrandColor, currency: profile.currency_code || 'XAF', vat_applied: customTaxes.some((tax: { name: string }) => tax.name.toLowerCase() === 'tva'), tax_enabled: taxRate > 0, tax_rate: taxRate, persist_crm: true, idempotency_key: `${editingDocument ? `edit-${editingDocument.id}` : `miniapp-${documentKind}`}-${Date.now()}-${Math.random().toString(36).slice(2)}` }, items)
      const response = await fetch(editingDocument ? `/api/documents/${editingDocument.id}` : '/api/documents', { method: editingDocument ? 'PUT' : 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify(payload) })
      const responseData = await response.json().catch(() => ({}))
      if (!response.ok) {
        if (!editingDocument && response.status === 402 && responseData.code === 'DOCUMENT_PACK_REQUIRED') {
          setPackOffer({ usedToday: Number(responseData.usedToday || 0), exhaustedType: responseData.exhaustedType === 'devis' ? 'devis' : 'facture', packs: Array.isArray(responseData.packs) ? responseData.packs : DOCUMENT_PACKS })
        }
        notify(responseData.error || documentOperationError(response.status, editingDocument ? 'modification' : 'generation'))
        return
      }
      const data = responseData
      const wasEditing = Boolean(editingDocument)
      const savedKind = documentKind
      notify(`${savedKind === 'devis' ? 'Devis' : 'Facture'} ${data.number ? `n° ${data.number} ` : ''}${wasEditing ? 'modifié' : 'créé'} avec succès.${logoUnavailable ? ' Le logo était indisponible; le document a été créé sans logo.' : ''}`, 'success')
      formElement.reset(); setLineItems([{ designation: '', quantity: '1', unit_price: '' }])
      setFormOpen(false)
      setEditingDocument(null)
      setSeededDocument(null)
      setArchiveRefresh(previous => ({ kind: savedKind, key: (previous?.key || 0) + 1 }))
    } catch { notify('La connexion au service de documents a échoué. Vérifiez votre connexion et réessayez.') } finally { setEditingDocument(null); setBusy(false) }
    })
  }

  async function beginPackPayment(event: FormEvent) {
    event.preventDefault()
    if (!paymentPack || paymentBusy) return
    setPaymentBusy(true); setPaymentStatus('Initialisation du paiement…')
    try {
      const response = await fetch('/api/billing/deposits', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ packCode: paymentPack.code, phoneNumber: paymentPhone, provider: 'AIRTEL_GAB' }) })
      const payload = await response.json().catch(() => ({})) as { depositId?: string; error?: string }
      if (!response.ok || !payload.depositId) throw new Error(payload.error || 'Le paiement n’a pas pu être initialisé.')
      const deadline = Date.now() + PAYMENT_DEADLINE_MS
      for (let attempt = 0; Date.now() < deadline; attempt += 1) {
        setPaymentStatus('Validez le paiement sur votre téléphone…')
        const wait = Math.min(5000, Math.max(0, deadline - Date.now()))
        await new Promise(resolve => window.setTimeout(resolve, wait))
        if (Date.now() >= deadline) break
        const statusResponse = await fetch(`/api/billing/deposits/${payload.depositId}`, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
        const status = await statusResponse.json().catch(() => ({})) as { status?: string; credited?: boolean; error?: string; message?: string }
        if (!statusResponse.ok) throw new Error(status.message || status.error || 'Impossible de vérifier le paiement.')
        const providerStatus = String(status.status || 'PENDING').toUpperCase()
        if (providerStatus === 'COMPLETED' && status.credited) { setPaymentPack(null); setPaymentPhone(''); setPaymentStatus(''); setPackOffer(null); notify('Paiement confirmé. Votre pack est disponible.', 'success'); openAccount('subscriptions'); return }
        if (!['PENDING', 'PROCESSING', 'ACCEPTED'].includes(providerStatus)) throw new Error(paymentBusinessMessage(providerStatus, status.message))
      }
      setPaymentPack(null); setPaymentPhone(''); setPackOffer(null)
      throw new Error('Le délai de paiement est expiré. Recommencez avec le bon numéro.')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Le paiement n’a pas pu être confirmé.'
      setPaymentPack(null); setPaymentPhone(''); setPackOffer(null); setPaymentStatus(''); setPaymentBusy(false)
      notify(message, 'error')
    } finally { setPaymentBusy(false) }
  }
  /** Indicateur « Michelle écrit… » : n'apparaît que pendant l'attente réelle de la réponse de Michelle. */
  function startTyping() {
    if (typingTimer.current) window.clearTimeout(typingTimer.current)
    setTypingVisible(false)
    typingTimer.current = window.setTimeout(() => setTypingVisible(true), 5000)
  }
  function stopTyping() {
    if (typingTimer.current) { window.clearTimeout(typingTimer.current); typingTimer.current = null }
    setTypingVisible(false)
  }
  const voice = useVoiceRecorder(draft => { setVoiceDraft(draft) }, error => notify(error))
  function discardVoiceDraft() { if (voiceDraft) URL.revokeObjectURL(voiceDraft.url); setVoiceDraft(null) }
  /** Envoi direct (un seul appui sur Envoyer pendant l'enregistrement) : pas d'aperçu intermédiaire. */
  const sendRecordingDirectly = () => { if (voice.recording) voice.send(draft => { void sendVoice(draft) }) }
  /** Envoi d'une note vocale : bulle immédiate + chargement → transcription → « Michelle écrit… » seulement ensuite. */
  async function sendVoice(direct?: VoiceDraft) {
    const draft = direct || voiceDraft; if (!draft || mediaGate.current.busy) return
    mediaGate.current.run(async () => {
      const localId = crypto.randomUUID()
      const now = new Date().toISOString()
      setVoiceDraft(null)
      setChatBusy(true)
      setChatMessages(previous => [...previous, { localId, role: 'user', text: 'Note vocale', sentAt: now, sending: true, attachmentUrl: draft.url, attachmentKind: 'voice' as const, voiceDuration: draft.duration }])
      try {
        const form = new FormData(); form.append('file', draft.blob, 'note-vocale.' + (draft.mime.includes('ogg') ? 'ogg' : draft.mime.includes('mp4') ? 'm4a' : 'webm')); form.append('duration', String(Math.round(draft.duration)))
        form.append('defer', '1')
        const headers: Record<string, string> = { 'x-telegram-init-data': initData }
        if (activeConversationId) headers['x-conversation-id'] = activeConversationId
        const response = await fetch('/api/media/voice', { method: 'POST', headers, body: form })
        const data = await response.json().catch(() => ({}))
        if (!response.ok) { removeMessage(localId); notify(data.error || 'Envoi de la note vocale impossible.'); return }
        const conversationId = data.message?.conversation_id || activeConversationId || ''
        touchConversation(conversationId, data.message?.conversation_title || 'Nouvelle conversation', data.message.sent_at)
        updateMessage(localId, { id: data.message.id, sentAt: data.message.sent_at, text: 'Note vocale', attachmentUrl: data.media?.key ? `/api/media/preview?key=${encodeURIComponent(data.media.key)}` : draft.url, attachmentKind: 'voice', voiceDuration: draft.duration, sending: false })
        if (!data.transcript) { if (data.reply) setChatMessages(previous => [...previous, { role: 'assistant', text: data.reply, sentAt: new Date().toISOString() }]); return }
        // Fichier envoyé ET transcrit : seule cette attente affiche « Michelle écrit… ».
        startTyping()
        const replyResponse = await fetch('/api/media/voice', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ transcript: data.transcript, conversation_id: conversationId, duration: draft.duration }) })
        const replyData = await replyResponse.json().catch(() => ({}))
        stopTyping()
        if (replyData?.reply) setChatMessages(previous => [...previous, { role: 'assistant', text: replyData.reply, sentAt: new Date().toISOString() }])
      } catch { removeMessage(localId); notify('Envoi de la note vocale impossible.') } finally { stopTyping(); setChatBusy(false) }
    })
  }
  function updateMessage(localId: string, patchValue: Partial<ConversationMessage>) { setChatMessages(previous => previous.map(item => item.localId === localId || item.id === localId ? { ...item, ...patchValue } : item)) }
  function removeMessage(localId: string) { setChatMessages(previous => previous.filter(item => item.localId !== localId && item.id !== localId)) }
  function touchConversation(conversationId: string, title: string, sentAt: string) {
    if (!conversationId) return
    setActiveConversationId(conversationId)
    setConversations(previous => {
      const existing = previous.some(value => value.id === conversationId)
      return existing
        ? previous.map(value => value.id === conversationId ? { ...value, title, updated_at: sentAt } : value)
        : [{ id: conversationId, title, status: 'active', created_at: sentAt, updated_at: sentAt }, ...previous]
    })
  }

  async function sendToMichelle(event: FormEvent) {
    event.preventDefault(); const text = chatInput.trim(); if (!text || chatBusy || messageGate.current.busy) return
    return messageGate.current.run(async () => {
      const localId = crypto.randomUUID()
      const now = new Date().toISOString()
      setChatInput(''); setChatBusy(true)
      // Le message du client s'affiche IMMÉDIATEMENT dans la conversation (comme WhatsApp), avec une petite attente.
      setChatMessages(previous => [...previous, { localId, role: 'user', text, sentAt: now, sending: true }])
      startTyping()
      try {
        const saved = await fetch('/api/conversations', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ text, conversation_id: activeConversationId || undefined }) })
        const savedData = await saved.json()
        if (!saved.ok) throw new Error(savedData.error || 'Le message n’a pas été enregistré.')
        const conversationId = savedData.conversation_id || activeConversationId || ''
        updateMessage(localId, { id: savedData.id, sentAt: savedData.sent_at, sending: false })
        touchConversation(conversationId, savedData.conversation_title || 'Nouvelle conversation', savedData.sent_at)
        const response = await fetch('/api/michelle', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData, ...(conversationId ? { 'x-conversation-id': conversationId } : {}) }, body: JSON.stringify({ message: text }) })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Michelle est momentanément indisponible.')
        stopTyping()
        setChatMessages(previous => [...previous, { role: 'assistant', text: data.reply || 'Je vous écoute.', sentAt: new Date().toISOString() }])
      } catch (error) {
        stopTyping()
        updateMessage(localId, { sending: false, failed: true })
        notify(error instanceof Error ? error.message : 'Une erreur est survenue.', 'error')
      } finally { stopTyping(); setChatBusy(false) }
    })
  }

  async function sendMedia(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; if (!file || mediaGate.current.busy) return
    const isImage = file.type.startsWith('image/')
    const localPreview = isImage ? URL.createObjectURL(file) : ''
    event.target.value = ''
    return mediaGate.current.run(async () => {
      const localId = crypto.randomUUID()
      const now = new Date().toISOString()
      setChatBusy(true)
      // Le média s'affiche IMMÉDIATEMENT dans la conversation, avec son aperçu local.
      setChatMessages(previous => [...previous, { localId, role: 'user', text: file.name, sentAt: now, attachmentUrl: localPreview || undefined, sending: true }])
      try {
        const form = new FormData(); form.append('file', file); form.append('text', file.name)
        const headers: Record<string, string> = { 'x-telegram-init-data': initData }
        if (activeConversationId) headers['x-conversation-id'] = activeConversationId
        const response = await fetch('/api/media', { method: 'POST', headers, body: form })
        const data = await response.json()
        if (!response.ok) { removeMessage(localId); notify(data.error || 'Envoi du média impossible.'); return }
        const conversationId = data.message?.conversation_id || activeConversationId || ''
        touchConversation(conversationId, data.message?.conversation_title || 'Nouvelle conversation', data.message.sent_at)
        // Envoyé : l'image reste affichée (aperçu local), l'attente d'envoi disparaît.
        updateMessage(localId, { id: data.message.id, sentAt: data.message.sent_at, text: data.message.text || file.name, attachmentUrl: localPreview || undefined, sending: false })
        if (!isImage) return
        // Image : Michelle lit l'image maintenant — « Michelle écrit… » n'apparaît que pendant cette attente.
        startTyping()
        const image = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || '')); reader.onerror = () => reject(new Error('lecture')); reader.readAsDataURL(file) })
        const vision = await fetch('/api/media/vision', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ image, name: file.name, conversation_id: conversationId, message_id: data.message.id }) })
        const visionData = await vision.json().catch(() => ({}))
        stopTyping()
        if (visionData?.reply) setChatMessages(previous => [...previous, { role: 'assistant', text: visionData.reply, sentAt: new Date().toISOString() }])
      } catch { stopTyping(); removeMessage(localId); notify('Envoi du média impossible.') } finally { stopTyping(); setChatBusy(false) }
    })
  }

  // Appui long (500 ms) ou clic droit : ouvre la modale native d'actions du message.
  const cancelLongPress = () => { if (longPressTimer.current) { window.clearTimeout(longPressTimer.current); longPressTimer.current = null }; longPressStart.current = null }
  const longPressHandlers = (item: ConversationMessage) => ({
    onTouchStart: (event: React.TouchEvent) => {
      const touch = event.touches[0]; if (!touch || !item.id || item.sending) return
      longPressFired.current = false
      cancelLongPress()
      longPressStart.current = { x: touch.clientX, y: touch.clientY }
      longPressTimer.current = window.setTimeout(() => { longPressTimer.current = null; longPressFired.current = true; setMessageActions(item) }, LONG_PRESS_MS)
    },
    onTouchMove: (event: React.TouchEvent) => {
      const touch = event.touches[0]; const start = longPressStart.current
      if (!touch || !start) return
      if (Math.abs(touch.clientX - start.x) > 10 || Math.abs(touch.clientY - start.y) > 10) cancelLongPress()
    },
    onTouchEnd: cancelLongPress,
    onTouchCancel: cancelLongPress,
    onClickCapture: (event: React.MouseEvent) => { if (longPressFired.current) { event.preventDefault(); event.stopPropagation(); longPressFired.current = false } },
    onContextMenu: (event: React.MouseEvent) => { event.preventDefault(); if (item.id && !item.sending) setMessageActions(item) },
  })

  const closeMessageActions = () => setMessageActions(null)
  function startEditMessage() { const target = messageActions; setMessageActions(null); if (target && target.id && target.role === 'user') setEditMessageTarget(target) }
  function startDeleteMessage() { const target = messageActions; setMessageActions(null); if (target && target.id) setDeleteMessageTarget(target) }
  async function submitEditMessage(value: string) {
    const target = editMessageTarget; if (!target?.id || messageActionBusy) return
    setMessageActionBusy(true)
    try {
      const response = await fetch('/api/conversations', { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ id: target.id, text: value }) })
      if (!response.ok) { const data = await response.json().catch(() => null); notify(data?.error || 'Modification impossible.'); return }
      updateMessage(target.id || '', { text: value.trim() }); setEditMessageTarget(null)
    } catch { notify('Modification impossible.') } finally { setMessageActionBusy(false) }
  }
  async function confirmDeleteMessage() {
    const target = deleteMessageTarget; if (!target?.id || messageActionBusy) return
    setMessageActionBusy(true)
    try {
      const response = await fetch(`/api/conversations?id=${encodeURIComponent(target.id)}`, { method: 'DELETE', headers: { 'x-telegram-init-data': initData } })
      if (!response.ok) { const data = await response.json().catch(() => null); notify(data?.error || 'Suppression impossible.'); return }
      removeMessage(target.id || ''); setDeleteMessageTarget(null)
    } catch { notify('Suppression impossible.') } finally { setMessageActionBusy(false) }
  }
  async function copyMessage(text: string) { await navigator.clipboard?.writeText(text); notify('Message copié.', 'success') }
  function closeConversationOverlays() { setConversationDrawerOpen(false); setConversationMenuId('') }
  async function openConversation(id: string) { const response = await fetch(`/api/conversations?conversation_id=${encodeURIComponent(id)}`, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' }); const data = await response.json(); if (response.ok) { setActiveConversationId(id); setChatMessages((data.messages || []).map(toConversationMessage)); setConversationDrawerOpen(false) } }
  async function newConversation() { const response = await fetch('/api/conversations', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ action: 'create', title: 'Nouvelle conversation' }) }); const data = await response.json(); if (!response.ok || !data?.id) { notify(data?.error || 'Impossible de créer la conversation.'); return } setConversations(previous => [data, ...previous]); setActiveConversationId(data.id); setChatMessages([]); setConversationDrawerOpen(false); setConversationMenuId('') }
  async function conversationAction(action: 'rename' | 'delete', item: ConversationSummary) { setConversationMenuId(''); if (action === 'rename') { setRenameTarget(item) } else { setDeleteTarget(item) } }
  async function submitRename(title: string) { const item = renameTarget; if (!item || conversationBusy) return; setConversationBusy(true); try { const response = await fetch('/api/conversations', { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ action: 'rename', id: item.id, title }) }); const data = await response.json(); if (!response.ok) { notify(data?.error || 'Renommage impossible.'); return } setConversations(previous => previous.map(value => value.id === item.id ? { ...value, title: data.title || title.trim() } : value)); setRenameTarget(null) } finally { setConversationBusy(false) } }
  async function confirmDeleteConversation() { const item = deleteTarget; if (!item || conversationBusy) return; setConversationBusy(true); try { const response = await fetch(`/api/conversations?conversation_id=${encodeURIComponent(item.id)}`, { method: 'DELETE', headers: { 'x-telegram-init-data': initData } }); if (!response.ok) { const data = await response.json().catch(() => null); notify(data?.error || 'Suppression impossible.'); return } setConversations(previous => previous.filter(value => value.id !== item.id)); if (activeConversationId === item.id) { setChatMessages([]); setActiveConversationId('') } setDeleteTarget(null) } finally { setConversationBusy(false) } }

  useEffect(() => { if (!message) return; const timer = window.setTimeout(() => setMessage(''), NOTIFICATION_DISMISS_MS); return () => window.clearTimeout(timer) }, [message])
  useEffect(() => { if (!paymentStatus) return; const timer = window.setTimeout(() => setPaymentStatus(''), NOTIFICATION_DISMISS_MS); return () => window.clearTimeout(timer) }, [paymentStatus])

  if (!runtimeResolved) return <main className="country-onboarding" aria-label="Chargement"><span className="secure-loading-spinner" style={{ '--spinner-color': profile.brand_color || '#D71920' } as React.CSSProperties} aria-label="Chargement" /></main>
  if (!telegramAvailable) return <main className="browser-landing"><section className="browser-landing-card"><div className="brand-mark brand-logo"><img src="/terainterface-logo.png" alt="Terainterface" /></div><h1>Votre espace</h1><p>Accède plus rapidement à nos services via notre Application</p><a className="primary-button browser-open-button" href="https://t.me/Terainterface_bot?startapp" rel="noopener noreferrer">Ouvrir l’App</a><small>L’application s’ouvrira dans une nouvelle page.</small></section></main>
  if (profileStatus === 'loading' || profileStatus === 'idle') return <main className="country-onboarding" aria-label="Chargement"><span className="secure-loading-spinner" style={{ '--spinner-color': profile.brand_color || '#D71920' } as React.CSSProperties} aria-label="Chargement" /></main>
  if (profileStatus === 'error') return <main className="country-onboarding" aria-label="Erreur de chargement"><section className="country-card"><h1>Profil indisponible</h1><p role="alert">{profileError}</p><button className="primary-button" type="button" onClick={() => bootstrapProfile(initData)}>Réessayer</button></section></main>
  if (!profile.country_code || !profile.currency_code || !profile.phone_country_code) return <CountryOnboarding initData={initData} onSaved={value => { setProfile(value as TelegramProfile); setProfileStatus('ready') }} />

  return <main className="app-shell">
    <header className="app-header"><div className="brand-mark brand-logo"><img src="/terainterface-logo.png" alt="Terainterface" /></div><div><h1>Terainterface</h1></div><div className="header-actions">{terawhatsUnread > 0 && <button className="window-action header-unread" type="button" title={`${terawhatsUnread} message${terawhatsUnread > 1 ? 's' : ''} non lu${terawhatsUnread > 1 ? 's' : ''} dans Terawhats`} aria-label="Messages non lus dans Terawhats" onClick={openTerawhatsFromBadge}><MessageCircle size={18} /><span className="unread-dot">{terawhatsUnread > 99 ? '99+' : terawhatsUnread}</span></button>}{desktopTelegram && <button className="window-action" type="button" title={fullscreen ? 'Quitter le plein écran' : 'Plein écran'} aria-label={fullscreen ? 'Quitter le plein écran' : 'Plein écran'} onClick={toggleFullscreen}>{fullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}</button>}</div></header>
    {activeBroadcast && <button type="button" className={`broadcast-banner${activeBroadcast?.status === 'paused' ? ' paused' : ''}`} onClick={() => openCampaigns()} aria-live="polite"><span className="broadcast-banner-dot" />{activeBroadcast.status === 'paused' ? 'Envoi en pause — session déconnectée, reprise automatique' : 'Envoi groupe en cours'} — {activeBroadcast.sent}/{activeBroadcast.total} envoyés{activeBroadcast.failed > 0 ? ` · ${activeBroadcast.failed} échec(s)` : ''} · {Math.floor(broadcastElapsed / 60)}min {String(broadcastElapsed % 60).padStart(2, '0')}s</button>}
    <div className="content">
      {tab === 'accueil' && <section className="screen"><h2 className="hero-title">Bienvenue</h2><p className="lead">Gérez vos services depuis un seul espace.</p><div className="home-grid"><HomeCard icon={ShoppingBag} title="Services" text="Découvrir nos solutions et accompagnements." onClick={() => navigate('services')} /><HomeCard icon={MessageCircle} title="Michelle" text="Discuter directement avec notre assistante." onClick={() => { setChatMessages(previous => previous.length ? previous : []); setMichelleOpen(true) }} /></div><div className="info-strip"><span className="strip-icon"><FileText size={18} /></span><span><strong>Des documents professionnels</strong><small>Créez vos devis et factures en quelques secondes.</small></span></div></section>}
      {tab === 'services' && (terawhatsOpen ? <section className="screen"><TerawhatsWorkspace initData={initData} onClose={() => { setTerawhatsOpen(false); setCampaignEntry(false) }} openSection={campaignEntry ? 'campaigns' : undefined} onBackHandlerChange={registerTerawhatsBackHandler} /></section> : teradocOpen ? <section className="screen"><TeradocWorkspace initData={initData} onClose={closeTeradoc} onBackHandlerChange={registerTeradocBackHandler} /></section> : <section className="screen"><h2 className="section-title">Services</h2><p className="lead compact">Découvrez tous les services de Terainterface.</p><div className="service-list">{services.filter(service => !service.documentKind).map(service => { const Icon = service.icon; return <button className="service-card" key={service.label} onClick={() => onServiceClick(service)}><span className="service-icon"><Icon size={20} />{service.label === 'Terawhats' && terawhatsUnread > 0 && <span className="unread-dot">{terawhatsUnread > 99 ? '99+' : terawhatsUnread}</span>}</span><span className="service-copy"><strong>{service.label}</strong><small>{service.description}</small></span><span className="chevron">›</span></button> })}<button className="service-card" onClick={() => navigate('facture')}><span className="service-icon"><FileText size={20} /></span><span className="service-copy"><strong>Teradef</strong><small>Créer et retrouver vos devis et factures générés.</small></span><span className="chevron">›</span></button></div></section>)}
      {tab === 'facture' && <section className="screen invoice-screen"><InvoiceCenter initData={initData} staffRole={adminRole} onClose={() => navigate('services')} onBackReady={handler => { invoiceBackRef.current = handler }} archiveRefresh={archiveRefresh} onCreate={(kind = 'facture') => { openCreate(kind) }} onEdit={(kind = 'facture', document) => { openCreate(kind, document || null) }} onCreateFromQuote={openInvoiceFromQuote} /></section>}
      {(tab === 'profil' || tab === 'tarifs') && <AccountScreen accountPage={tab === 'tarifs' ? 'subscriptions' : accountPage} navigateAccount={navigateAccount} profile={profile} setProfile={setProfile} profileMessage={profileMessage} setProfileMessage={setProfileMessage} language={language} updateLanguage={updateLanguage} adminAvailable={adminAvailable} openMichelle={() => { setChatMessages(previous => previous.length ? previous : []); setMichelleOpen(true) }} onSelectPack={pack => { setPaymentPack(pack); setPaymentPhone(profile.phone || ''); setPaymentStatus('') }} onAdmin={() => { const webApp = window.Telegram?.WebApp; if (webApp) openTelegramWindow(webApp); window.location.href = '/adm' }} />}
    </div>
    {message && <div className={`toast notification-surface ${messageKind}`} role="status" aria-live="polite">{message}</div>}
    {packOffer && <div className="pack-offer-backdrop" onMouseDown={() => setPackOffer(null)}><section className="pack-offer-sheet" onMouseDown={event => event.stopPropagation()}><div className="sheet-heading"><div><h2>Choisissez un pack</h2><p className="pack-offer-note">Votre génération gratuite de {packOffer.exhaustedType === 'devis' ? 'devis' : 'facture'} est déjà utilisée aujourd’hui. Choisissez un pack pour continuer à générer vos devis et factures.</p></div><button className="close-button" type="button" onClick={() => setPackOffer(null)} aria-label="Fermer"><X size={20} /></button></div><div className="pack-offer-grid">{packOffer.packs.map(pack => <article className="pack-offer-card" key={pack.code}><strong>{pack.documents}</strong><span>devis ou factures</span><b>{pack.amount.toLocaleString('fr-FR')} {pack.currency}</b><button type="button" onClick={() => { setPaymentPack(pack); setPaymentPhone(profile.phone || ''); setPaymentStatus('') }}>{pack.documents === 1 ? 'Choisir' : 'Acheter'}</button></article>)}</div></section></div>}
    {paymentPack && <div className="pack-offer-backdrop"><section className="pack-offer-sheet payment-sheet"><div className="sheet-heading"><div><h2>Pack de {paymentPack.documents} documents</h2><p className="pack-offer-note">Montant : {paymentPack.amount.toLocaleString('fr-FR')} {paymentPack.currency}. Le paiement sera confirmé avant tout crédit.</p></div><button className="close-button" type="button" disabled={paymentBusy} onClick={() => setPaymentPack(null)} aria-label="Fermer"><X size={20} /></button></div><form onSubmit={beginPackPayment} className="payment-form"><label htmlFor="payment-phone">Numéro Airtel Gabon</label><input id="payment-phone" type="tel" value={paymentPhone} onChange={event => setPaymentPhone(event.target.value)} placeholder="07 xx xx xx" required disabled={paymentBusy} /><button className="primary-button" type="submit" disabled={paymentBusy || !paymentPhone.trim()}>{paymentBusy ? 'Paiement en cours…' : `Payer ${paymentPack.amount.toLocaleString('fr-FR')} ${paymentPack.currency}`}</button>{paymentStatus && <p role="alert" className={`form-message notification-surface ${paymentBusy ? '' : 'error'}`.trim()}>{paymentStatus}</p>}</form></section></div>}
    {michelleOpen && <div className="chat-backdrop"><ConfirmDialog open={Boolean(deleteTarget)} title="Supprimer la conversation ?" message={deleteTarget ? `La conversation « ${deleteTarget.title} » et tous ses messages seront supprimés définitivement.` : undefined} confirmLabel="Supprimer" cancelLabel="Annuler" danger busy={conversationBusy} onConfirm={confirmDeleteConversation} onCancel={() => { if (!conversationBusy) setDeleteTarget(null) }} />
<ConfirmDialog open={Boolean(deleteMessageTarget)} title="Supprimer le message ?" message="Ce message sera supprimé définitivement de la conversation." confirmLabel="Supprimer" cancelLabel="Annuler" danger busy={messageActionBusy} onConfirm={confirmDeleteMessage} onCancel={() => { if (!messageActionBusy) setDeleteMessageTarget(null) }} />
<TextPromptDialog open={Boolean(editMessageTarget)} title="Modifier le message" initialValue={editMessageTarget?.text || ''} placeholder="Nouveau texte" confirmLabel="Enregistrer" cancelLabel="Annuler" busy={messageActionBusy} onConfirm={submitEditMessage} onCancel={() => { if (!messageActionBusy) setEditMessageTarget(null) }} />
{imageViewer && <ImageViewer url={imageViewer.url} alt={imageViewer.alt} onClose={() => setImageViewer(null)} />}
{messageActions && <div className="app-dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeMessageActions() }}><section className="app-dialog message-action-sheet" role="menu" aria-modal="true" aria-label="Actions du message"><div className="app-dialog-actions message-action-list"><button type="button" role="menuitem" className="app-dialog-cancel" onClick={() => { const target = messageActions; setMessageActions(null); void copyMessage(target.text) }}><Clipboard size={16} />Copier</button>{messageActions.role === 'user' && <button type="button" role="menuitem" className="app-dialog-cancel" onClick={startEditMessage}><Edit3 size={16} />Modifier</button>}<button type="button" role="menuitem" className="app-dialog-confirm is-danger" onClick={startDeleteMessage}><Trash2 size={16} />Supprimer</button></div><button type="button" className="app-dialog-cancel message-action-cancel" onClick={closeMessageActions}>Annuler</button></section></div>}<TextPromptDialog open={Boolean(renameTarget)} title="Renommer la conversation" initialValue={renameTarget?.title || ''} placeholder="Nouveau titre" confirmLabel="Enregistrer" busy={conversationBusy} onConfirm={submitRename} onCancel={() => { if (!conversationBusy) setRenameTarget(null) }} />{conversationDrawerOpen && <><button type="button" className="conversation-scrim" aria-label="Fermer le menu des conversations" onClick={closeConversationOverlays} /><aside className="conversation-drawer" onClick={event => event.stopPropagation()}><div className="conversation-drawer-header"><span>Conversations</span><button type="button" className="conversation-drawer-close" aria-label="Fermer les conversations" onClick={closeConversationOverlays}><X size={18} /></button></div><button type="button" className="drawer-new" onClick={newConversation}><Plus size={16} />Nouvelle conversation</button><div className="drawer-list">{conversations.map(item => <div className={`drawer-conversation ${item.id === activeConversationId ? 'active' : ''}`} key={item.id}><button type="button" className="drawer-conversation-main" onClick={() => openConversation(item.id)}><MessageCircle size={15} /><span>{item.title}</span></button><button type="button" className="drawer-menu-button" aria-label={`Options pour ${item.title}`} onClick={() => setConversationMenuId(conversationMenuId === item.id ? '' : item.id)}><MoreVertical size={16} /></button>{conversationMenuId === item.id && <div className="drawer-context-menu"><button type="button" onClick={() => conversationAction('rename', item)}><Edit3 size={14} />Renommer</button><button type="button" onClick={() => conversationAction('delete', item)}><Trash2 size={14} />Supprimer</button></div>}</div>)}</div></aside></>}<section className="chat-sheet"><div className="chat-header"><button type="button" className="conversation-toggle" aria-label="Afficher les conversations" onClick={() => setConversationDrawerOpen(value => !value)}><Menu size={20} /></button><div><h2>Michelle</h2></div></div><div ref={chatMessagesRef} className="chat-messages" aria-live="polite" onScroll={handleChatScroll}>{floatingDate && <div className="chat-floating-date" role="status"><span>{floatingDate}</span></div>}{chatMessages.map((item, index) => { const dateLabel = messageDateLabel(item.sentAt); return <div className={`chat-message-row ${item.role}`} key={item.localId || item.id || `${item.role}-${index}`} data-message-date={dateLabel}><div className={`chat-bubble ${item.role}${item.sending ? ' sending' : ''}${item.failed ? ' failed' : ''}`} {...longPressHandlers(item)}>{item.attachmentUrl && item.attachmentKind === 'voice' ? <VoicePlayer src={item.attachmentUrl} initData={initData} duration={item.voiceDuration} label={item.text} /> : item.attachmentUrl && <ChatAttachment src={item.attachmentUrl} alt={item.text} initData={initData} onOpen={url => setImageViewer({ url, alt: item.text })} />}{item.attachmentKind !== 'voice' && <span>{cleanMichelleText(item.text).split(/(\[[^\]]+\]\([^)]+\))/g).map((part, partIndex) => { const link = part.match(/^\[([^\]]+)\]\((?:https:\/\/app\.terainterface\.com)?\/api\/documents\/(\d+)\/pdf[^)]*\)$/); if (link) { const rawLabel = link[1].replace(/^\s*📄\s*/, '').trim().toLocaleLowerCase('fr'); const isFacture = /facture/.test(rawLabel); const cleanLabel = isFacture ? 'Voir la facture' : /avoir/.test(rawLabel) ? 'Voir l\'avoir' : /devis/.test(rawLabel) ? 'Voir le devis' : /reçu|recu/.test(rawLabel) ? 'Voir le reçu' : /livraison/.test(rawLabel) ? 'Voir le bon de livraison' : 'Voir le document'; return <button type="button" className="chat-document-link" key={partIndex} onClick={event => { event.stopPropagation(); setMichelleDocumentPreview({ id: link[2], title: cleanLabel }) }}>{cleanLabel}</button> } return <span key={partIndex}>{part}</span> })}</span>}<time>{item.sending ? <span className="chat-sending-indicator" aria-label="Envoi en cours" role="status"><svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="19 13" /></svg></span> : item.sentAt ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Libreville', hour: '2-digit', minute: '2-digit' }).format(new Date(item.sentAt)) : ''}</time>{item.failed && <span className="chat-failed-indicator" role="status">Non envoyé</span>}</div></div>})}{typingVisible && <div className="chat-bubble assistant"><span className="typing">Michelle écrit…</span></div>}</div>{voice.recording ? <div className="voice-recorder"><button type="button" className="voice-cancel" aria-label="Annuler l’enregistrement" onClick={() => voice.cancel()}><Trash2 size={18} /></button><span className="voice-dot" aria-hidden="true" /><span className="voice-timer">{formatVoiceTime(voice.elapsed)}</span><span className="voice-hint">Enregistrement…</span><button type="button" className="voice-send" aria-label="Envoyer la note vocale" onClick={sendRecordingDirectly}><ArrowLeft size={18} /></button></div> : voiceDraft ? <div className="voice-recorder voice-preview"><button type="button" className="voice-cancel" aria-label="Annuler la note vocale" onClick={discardVoiceDraft}><Trash2 size={18} /></button><audio className="voice-audio" src={voiceDraft.url} controls preload="metadata" /><span className="voice-timer">{formatVoiceTime(voiceDraft.duration)}</span><button type="button" className="voice-send" aria-label="Envoyer la note vocale" onClick={() => void sendVoice()}><ArrowLeft size={18} /></button></div> : <form noValidate className="chat-composer" onSubmit={sendToMichelle}><button type="button" className="composer-tool" title="Note vocale" aria-label="Enregistrer une note vocale" onClick={() => { if (!chatBusy) void voice.start() }}><Mic size={18} /></button><button type="button" className="composer-tool" title="Envoyer un média" aria-label="Envoyer un média" onClick={() => fileInputRef.current?.click()}><Paperclip size={18} /></button><input ref={fileInputRef} type="file" hidden accept="image/jpeg,image/png,image/webp,audio/ogg,audio/mpeg,audio/mp4,application/pdf" onChange={sendMedia} /><input value={chatInput} onChange={event => setChatInput(event.target.value)} placeholder="Écrire à Michelle…" aria-label="Message à Michelle" /><button type="submit" disabled={chatBusy || !chatInput.trim()} aria-label="Envoyer"><ArrowLeft size={18} /></button></form>}</section></div>}
    {formOpen && (() => { const baseValues = documentFormValues(editingDocument || seededDocument); const values = formDraft ? { ...baseValues, ...formDraft } : baseValues; return <div className="sheet-backdrop" onMouseDown={closeForm}><section className="form-sheet" onMouseDown={event => event.stopPropagation()} onInput={(event) => { const form = event.currentTarget.querySelector('form'); if (!form) return; const data = new FormData(form); saveTeradocSession(initData, 'document-form', { documentKind, documentCategory, editingDocument, seededDocument, lineItems, client_name: String(data.get('client_name') || ''), client_phone: String(data.get('client_phone') || ''), client_address: String(data.get('client_address') || ''), client_nif: String(data.get('client_nif') || ''), client_rccm: String(data.get('client_rccm') || ''), designations: data.getAll('designation'), quantities: data.getAll('quantity'), unit_prices: data.getAll('unit_price') }) }}><div className="sheet-heading"><div><h2>{editingDocument ? `Modifier ${documentKind === 'devis' ? 'le devis' : 'la facture'}` : documentKind === 'devis' ? 'Créer un devis' : 'Créer une facture'}</h2></div><button className="close-button" onClick={closeForm} aria-label="Fermer"><X size={20} /></button></div><form noValidate key={formDraftKey} onSubmit={createDocument}><div className="form-grid"><fieldset className="document-category-field"><legend>Type</legend><label><input type="radio" name="service_type" value="prestation" checked={documentCategory === 'prestation'} onChange={() => setDocumentCategory('prestation')} /> Prestation</label><label><input type="radio" name="service_type" value="vente" checked={documentCategory === 'vente'} onChange={() => setDocumentCategory('vente')} /> Vente</label><label><input type="radio" name="service_type" value="prestation_vente" checked={documentCategory === 'prestation_vente'} onChange={() => setDocumentCategory('prestation_vente')} /> Prestation + vente</label></fieldset><Field name="client_name" label="Nom du client" defaultValue={values.client_name} required /><Field name="client_phone" label="Téléphone" type="tel" defaultValue={values.client_phone} required /><Field name="client_address" label="Adresse" defaultValue={values.client_address} required /><Field className="client-tax-field" name="client_nif" label="NIF (facultatif)" defaultValue={values.client_nif} /><Field className="client-tax-field" name="client_rccm" label="RCCM (facultatif)" defaultValue={values.client_rccm} /><div className="document-lines"><div className="document-lines-heading"><strong>Articles et prestations</strong><small>{lineItems.length} ligne{lineItems.length > 1 ? 's' : ''}</small></div>{lineItems.map((item, index) => <div className="document-line" key={index}><div className="document-line-number">{index + 1}</div><Field className="line-designation" name="designation" label="Désignation" defaultValue={item.designation} required /><Field className="line-quantity" name="quantity" label="Quantité" type="number" min="1" defaultValue={item.quantity} required /><Field className="line-unit-price" name="unit_price" label="Prix unitaire (FCFA)" type="number" min="1" defaultValue={item.unit_price} required /><div className="line-actions">{index === lineItems.length - 1 && <button type="button" className="add-line-icon" aria-label="Ajouter une ligne" title="Ajouter une ligne" onClick={() => setLineItems(previous => [...previous, { designation: '', quantity: '1', unit_price: '' }])}><Plus size={18} /></button>}{lineItems.length > 1 && <button type="button" className="remove-line" aria-label={`Supprimer la ligne ${index + 1}`} title="Supprimer cette ligne" onClick={() => setLineItems(previous => previous.filter((_, lineIndex) => lineIndex !== index))}><Trash2 size={16} /></button>}</div></div>)}</div></div><button disabled={busy} className="primary-button" type="submit">{busy ? 'Enregistrement en cours…' : editingDocument ? 'Enregistrer les modifications' : `Créer ${documentKind === 'devis' ? 'le devis' : 'la facture'}`}</button>{message && <p className="form-message notification-surface" role="status">{message}</p>}</form></section></div> })()}
    <nav className="bottom-nav"><NavButton active={tab === 'accueil'} icon={Home} label="Accueil" onClick={() => navigate('accueil')} /><NavButton active={tab === 'services'} icon={ShoppingBag} label="Services" badge={terawhatsUnread} onClick={() => navigate('services')} /><NavButton active={tab === 'tarifs'} icon={WalletCards} label="Tarifs" onClick={() => { setTab('tarifs'); window.localStorage.setItem('terainterface-tab', 'tarifs') }} /><NavButton active={tab === 'profil'} icon={User} label="Mon compte" onClick={() => openAccount()} /></nav>
  {michelleDocumentPreview && <div className="detail-backdrop" onMouseDown={() => setMichelleDocumentPreview(null)}><section className="detail-sheet" onMouseDown={event => event.stopPropagation()}><div className="sheet-heading"><div><h2>{michelleDocumentPreview.title}</h2></div><button className="close-button" onClick={() => setMichelleDocumentPreview(null)} aria-label="Fermer"><X size={20} /></button></div><PdfViewer src={`/api/documents/${michelleDocumentPreview.id}/pdf`} title={michelleDocumentPreview.title} initData={initData} /></section></div>}
  </main>
}

function AccountScreen({ accountPage, navigateAccount, profile, setProfile, profileMessage, setProfileMessage, language, updateLanguage, adminAvailable, openMichelle, onSelectPack, onAdmin }: { accountPage: AccountPage; navigateAccount: (page: AccountPage) => void; profile: TelegramProfile; setProfile: (profile: TelegramProfile) => void; profileMessage: string; setProfileMessage: (message: string) => void; language: string; updateLanguage: (value: string) => void; adminAvailable: boolean; openMichelle: () => void; onSelectPack: (pack: DocumentPack) => void; onAdmin: () => void }) {
  const [taxes, setTaxes] = useState<TaxRule[]>(() => normalizeTaxes(profile.custom_taxes))
  const [taxName, setTaxName] = useState('')
  const [taxPercentage, setTaxPercentage] = useState('')
  const [taxAppliesTo, setTaxAppliesTo] = useState<Array<'devis' | 'facture'>>(['devis', 'facture'])
  const [editingTaxIndex, setEditingTaxIndex] = useState<number | null>(null)
  const addTax = () => { const name = taxName.trim(); const percentage = taxPercentage.trim(); const value = Number(percentage); if (!name || !Number.isFinite(value) || value <= 0 || value > 100 || !taxAppliesTo.length) { setProfileMessage('Saisissez un nom, un taux entre 0 et 100 et au moins un type de document.'); return } const next: TaxRule = { name, percentage: String(value), active: true, applies_to: taxAppliesTo }; setTaxes(previous => editingTaxIndex === null ? [...previous, next] : previous.map((tax, index) => index === editingTaxIndex ? { ...next, active: tax.active } : tax)); setTaxName(''); setTaxPercentage(''); setTaxAppliesTo(['devis', 'facture']); setEditingTaxIndex(null); setProfileMessage(editingTaxIndex === null ? 'Taxe ajoutée et activée. Vous pouvez la désactiver à tout moment.' : 'Taxe modifiée.') }
  const editTax = (index: number) => { const tax = taxes[index]; setEditingTaxIndex(index); setTaxName(tax.name); setTaxPercentage(tax.percentage); setTaxAppliesTo(tax.applies_to); setProfileMessage('') }
  const removeTax = (index: number) => { setTaxes(previous => previous.filter((_, currentIndex) => currentIndex !== index)); if (editingTaxIndex === index) { setEditingTaxIndex(null); setTaxName(''); setTaxPercentage(''); setTaxAppliesTo(['devis', 'facture']) } }
  const toggleTax = (index: number) => setTaxes(previous => previous.map((tax, currentIndex) => currentIndex === index ? { ...tax, active: !tax.active } : tax))
  const saveProfileGate = useRef(createActionGate())
  const [profileMessageKind, setProfileMessageKind] = useState<NoticeKind>('error')
  const [savingProfile, setSavingProfile] = useState(false)
  const [savingColor, setSavingColor] = useState(false)
  const [dashboardTab, setDashboardTab] = useState<'billing' | 'services' | 'orders'>('billing')
  const [payments, setPayments] = useState<Array<{ deposit_id: string; pack_code: string; documents: number; amount: number; currency: string; phone_number: string; provider: string; status: string; created_at: string; invoice_url?: string; invoice_id?: string }>>([])
  const [documentCredits, setDocumentCredits] = useState(0)
  const [billingPage, setBillingPage] = useState(1)
  const [selectedPayment, setSelectedPayment] = useState<{ deposit_id: string; pack_code: string; documents: number; amount: number; currency: string; phone_number: string; provider: string; status: string; created_at: string } | null>(null)
  const [invoicePreview, setInvoicePreview] = useState(false)
  const [serviceDetails, setServiceDetails] = useState(false)
  useEffect(() => { if (accountPage !== 'dashboard' && accountPage !== 'subscriptions') return; setBillingPage(1); fetch('/api/billing/deposits', { headers: { 'x-telegram-init-data': window.Telegram?.WebApp?.initData || '' }, cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(value => { setPayments(value?.payments || []); setDocumentCredits(Math.max(0, Number(value?.documentCredits || 0))) }).catch(() => { setPayments([]); setDocumentCredits(0) }) }, [accountPage])
  useEffect(() => { if (!profileMessage) return; const timer = window.setTimeout(() => setProfileMessage(''), NOTIFICATION_DISMISS_MS); return () => window.clearTimeout(timer) }, [profileMessage, setProfileMessage])
  const visiblePayments = payments.slice((billingPage - 1) * 5, billingPage * 5)
  const billingPageCount = Math.max(1, Math.ceil(payments.length / 5))
  const saveProfile = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (saveProfileGate.current.busy) return; setSavingProfile(true); return saveProfileGate.current.run(async () => { setProfileMessage(''); try { const taxesValue = taxes; const response = await fetch('/api/profile', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-telegram-init-data': window.Telegram?.WebApp?.initData || '' }, body: JSON.stringify({ ...profile, custom_taxes: taxes }) }); const value = await response.json().catch(() => ({})); if (response.ok) { setProfile(value.profile || profile); setProfileMessageKind('success'); setProfileMessage('Informations enregistrées.'); } else { setProfileMessageKind('error'); setProfileMessage(value.error || 'Enregistrement impossible.'); } } catch { setProfileMessageKind('error'); setProfileMessage('Enregistrement impossible. Vérifiez votre connexion et réessayez.') } finally { setSavingProfile(false) } }) }
  const saveBrandColor = async () => { if (saveProfileGate.current.busy) return; setSavingColor(true); try { await saveProfileGate.current.run(async () => { setProfileMessage(''); try { const taxesValue = taxes; const response = await fetch('/api/profile', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-telegram-init-data': window.Telegram?.WebApp?.initData || '' }, body: JSON.stringify({ ...profile, custom_taxes: taxes }) }); const value = await response.json().catch(() => ({})); if (response.ok) { setProfile(value.profile || profile); setProfileMessageKind('success'); setProfileMessage('La couleur est enregistrée.'); } else { setProfileMessageKind('error'); setProfileMessage(value.error || 'Enregistrement impossible.'); } } catch { setProfileMessageKind('error'); setProfileMessage('Enregistrement impossible. Vérifiez votre connexion et réessayez.') } }) } finally { setSavingColor(false) } }
  const [logoBusy, setLogoBusy] = useState(false)
  const logoInputRef = useRef<HTMLInputElement>(null)
  const uploadLogo = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setLogoBusy(true); setProfileMessage('')
    try {
      const form = new FormData(); form.append('file', file)
      const response = await fetch('/api/profile/logo', { method: 'POST', headers: { 'x-telegram-init-data': window.Telegram?.WebApp?.initData || '' }, body: form })
      const value = await response.json().catch(() => ({}))
      if (!response.ok) { setProfileMessageKind('error'); setProfileMessage(value.error || 'Import du logo impossible.'); return }
      setProfile(value.profile || { ...profile, logo_url: value.logo.url })
      setProfileMessageKind('success')
      setProfileMessage('Logo importé et enregistré. Il sera utilisé sur vos prochains devis et factures.')
    } catch { setProfileMessageKind('error'); setProfileMessage('Le logo ne peut pas être enregistré pour le moment. Vérifiez votre connexion et réessayez.') } finally { setLogoBusy(false) }
  }
  const companyForm = <form noValidate className="profile-settings" onSubmit={saveProfile}><p className="settings-note">Ces informations apparaissent comme émetteur de vos propres devis et factures.</p><label className="language-field">Pays<select value={profile.country_code} onChange={event => setProfile({ ...profile, country_code: event.target.value })}>{COUNTRY_OPTIONS.map(country => <option key={country.code} value={country.code}>{country.name}</option>)}</select></label><p className="settings-note">Indicatif : {profile.phone_country_code || '—'} · Devise : {profile.currency_code || '—'}</p><Field name="company_name" label="Nom de l’entreprise" value={profile.company_name} onChange={event => setProfile({ ...profile, company_name: event.target.value })} /><Field name="phone" label="Téléphone" value={profile.phone} onChange={event => setProfile({ ...profile, phone: event.target.value })} /><Field name="address" label="Adresse" value={profile.address} onChange={event => setProfile({ ...profile, address: event.target.value })} /><Field name="nif" label="NIF (facultatif)" value={profile.nif} onChange={event => setProfile({ ...profile, nif: event.target.value })} /><Field name="rccm" label="RCCM (facultatif)" value={profile.rccm} onChange={event => setProfile({ ...profile, rccm: event.target.value })} /><div className="tax-settings"><div className="tax-settings-heading"><div><strong>Taxes sur les documents</strong><small>Les nouvelles taxes sont activées par défaut. Désactivez-les individuellement avant de créer un devis ou une facture.</small></div><span className="tax-settings-badge">{taxes.filter(tax => tax.active).length} active{taxes.filter(tax => tax.active).length > 1 ? 's' : ''}</span></div><div className="tax-list">{taxes.map((tax, index) => <div className={`tax-card ${tax.active ? 'is-active' : 'is-inactive'}`} key={`${tax.name}-${index}`}><label className="tax-card-toggle"><input type="checkbox" checked={tax.active} onChange={() => toggleTax(index)} /><span><strong>{tax.name}</strong><small>{tax.percentage} % · {tax.applies_to.map(type => type === 'devis' ? 'Devis' : 'Factures').join(' + ')}</small></span></label><div className="tax-card-actions"><button type="button" onClick={() => editTax(index)}>Modifier</button><button type="button" onClick={() => removeTax(index)}>Supprimer</button></div></div>)}</div><div className="tax-editor"><strong>{editingTaxIndex === null ? 'Ajouter une taxe' : 'Modifier la taxe'}</strong><div className="tax-custom-row"><input aria-label="Nom de la taxe personnalisée" placeholder="Nom de la taxe" value={taxName} onChange={event => setTaxName(event.target.value)} /><input aria-label="Pourcentage de la taxe personnalisée" type="number" min="0.01" max="100" step="0.01" placeholder="Taux (%)" value={taxPercentage} onChange={event => setTaxPercentage(event.target.value)} /></div><div className="tax-document-scope"><span>Appliquer à :</span><label><input type="checkbox" checked={taxAppliesTo.includes('devis')} onChange={event => setTaxAppliesTo(previous => event.target.checked ? (previous.includes('devis') ? previous : [...previous, 'devis']) : previous.filter(type => type !== 'devis'))} /> Devis</label><label><input type="checkbox" checked={taxAppliesTo.includes('facture')} onChange={event => setTaxAppliesTo(previous => event.target.checked ? (previous.includes('facture') ? previous : [...previous, 'facture']) : previous.filter(type => type !== 'facture'))} /> Factures</label></div><div className="tax-editor-actions"><button type="button" className="primary-button" onClick={addTax}>{editingTaxIndex === null ? 'Ajouter la taxe' : 'Enregistrer la modification'}</button>{editingTaxIndex !== null && <button type="button" className="secondary-button" onClick={() => { setEditingTaxIndex(null); setTaxName(''); setTaxPercentage(''); setTaxAppliesTo(['devis', 'facture']) }}>Annuler</button>}</div></div></div><div className="logo-upload"><span className="logo-upload-label">Logo (facultatif)</span><input ref={logoInputRef} className="logo-upload-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadLogo} /><button className="logo-upload-button" type="button" disabled={logoBusy} onClick={() => logoInputRef.current?.click()}>{logoBusy ? 'Import en cours…' : profile.logo_url ? 'Changer le logo' : 'Importer le logo'}</button>{profile.logo_url && <img className="logo-upload-preview" src={profile.logo_url} alt="Logo de l’entreprise" />}</div><button className="primary-button" type="submit" disabled={savingProfile}>{savingProfile ? <><span className="inline-spinner" aria-hidden="true" /> Enregistrement…</> : 'Enregistrer'}</button>{profileMessage && <p className={`form-message notification-surface ${profileMessageKind}`} role="status">{profileMessage}</p>}</form>
  const page = accountPage
  return <section className="screen">
    {page === 'menu' && <><h2 className="section-title">Mon compte</h2><div className="account-list"><AccountRow icon={User} title="Profil" text="Consulter vos informations personnelles." onClick={() => navigateAccount('profile')} /><AccountRow icon={CreditCard} title="Tableau de bord" text="Suivre votre facturation et vos services." onClick={() => navigateAccount('dashboard')} /><AccountRow icon={Settings} title="Paramètres" text="Gérer votre entreprise et vos préférences." onClick={() => navigateAccount('settings')} /><AccountRow icon={Headphones} title="Assistance" text="Obtenir de l’aide sur un service ou une commande." onClick={() => navigateAccount('assistance')} />{adminAvailable && <AccountRow icon={ShieldCheck} title="Administration" text="Gérer les utilisateurs et les conversations." onClick={onAdmin} />}</div></>}
    
    
{page === 'transaction' && selectedPayment && <><button type="button" className="back-link" onClick={() => { setInvoicePreview(false); navigateAccount('dashboard') }}><ArrowLeft size={17} /> Retour au tableau de bord</button><h2 className="section-title">Détail de la transaction</h2><div className="transaction-detail"><div className="transaction-detail-header"><span className="row-icon"><CreditCard size={21} /></span><div><strong>Facture Terainterface</strong><small>{selectedPayment.status} · {formatLibreville(selectedPayment.created_at, { dateStyle: 'medium', timeStyle: 'short' })}</small></div></div><div className="transaction-detail-grid"><div><small>Libellé</small><strong>Pack {selectedPayment.pack_code}</strong></div><div><small>Quantité</small><strong>{selectedPayment.documents} document{selectedPayment.documents > 1 ? 's' : ''}</strong></div><div><small>Prix unitaire</small><strong>{selectedPayment.amount.toLocaleString('fr-FR')} {selectedPayment.currency}</strong></div><div><small>Total</small><strong>{selectedPayment.amount.toLocaleString('fr-FR')} {selectedPayment.currency}</strong></div><div><small>Opérateur</small><strong>{selectedPayment.provider}</strong><strong>{selectedPayment.phone_number}</strong></div><div><small>Publié par</small><strong>{[profile.first_name, profile.last_name].filter(Boolean).join(' ') || (profile.username ? `@${profile.username}` : 'Utilisateur')}</strong></div><div><small>Référence</small><strong>{selectedPayment.deposit_id}</strong></div></div>{selectedPayment.status === 'COMPLETED' ? <><button type="button" className="primary-button transaction-download" onClick={() => setInvoicePreview(true)}>Voir la facture</button>{invoicePreview && <div className="transaction-invoice-preview"><PdfViewer src={`/api/billing/deposits/${encodeURIComponent(selectedPayment.deposit_id)}/invoice`} downloadSrc={`/api/billing/deposits/${encodeURIComponent(selectedPayment.deposit_id)}/invoice`} title={`Facture ${selectedPayment.pack_code}`} initData={window.Telegram?.WebApp?.initData || ''} /><div className="publication-meta" aria-label="Informations de publication"><span>Publié par : <strong>{[profile.first_name, profile.last_name].filter(Boolean).join(' ') || (profile.username ? `@${profile.username}` : 'Utilisateur')}</strong></span><span>Le : <strong>{formatLibreville(selectedPayment.created_at, { dateStyle: 'medium', timeStyle: 'short' })}</strong></span></div></div>}</> : <p className="form-message notification-surface">La facture sera disponible après confirmation du paiement.</p>}</div></>}
    {page === 'dashboard' && <><h2 className="section-title">Tableau de bord</h2><div className="account-list" style={{ marginBottom: '14px' }}><AccountRow icon={ShieldCheck} title="ADMINISTRATION" text="Gérer vos membres, leurs rôles et vos échanges avec Michelle." onClick={() => { const webApp = window.Telegram?.WebApp; if (webApp) openTelegramWindow(webApp); window.location.href = '/dashboard' }} /></div><div className="dashboard-tabs" role="tablist" aria-label="Sections du tableau de bord"><button role="tab" aria-selected={dashboardTab === 'billing'} onClick={() => setDashboardTab('billing')}><CreditCard size={17} />Facturation</button><button type="button" role="tab" aria-selected={dashboardTab === 'services'} onClick={() => setDashboardTab('services')}><ShoppingBag size={17} />Services</button><button type="button" role="tab" aria-selected={dashboardTab === 'orders'} onClick={() => setDashboardTab('orders')}><ClipboardList size={17} />Commandes</button></div>{dashboardTab === 'billing' ? <div className="dashboard-panel" role="tabpanel"><div className="profile-list dashboard-list billing-list-block">{payments.length === 0 ? <ProfileRow icon={CreditCard} title="Aucune facturation" text="Vos paiements et packs achetés apparaîtront ici." /> : visiblePayments.map(payment => <div className="billing-transaction" role="button" tabIndex={0} onClick={() => { setSelectedPayment(payment); navigateAccount('transaction') }} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { setSelectedPayment(payment); navigateAccount('transaction') } }} key={payment.deposit_id}><ProfileRow icon={CreditCard} title={`Pack de ${payment.documents} document${payment.documents > 1 ? 's' : ''} · ${paymentStatusLabel(payment.status)}`} text={`${payment.amount.toLocaleString('fr-FR')} ${payment.currency} · ${formatLibreville(payment.created_at, { dateStyle: 'medium', timeStyle: 'short' })}`} />{payment.status === 'COMPLETED' && (payment.invoice_url || payment.invoice_id) && <button type="button" className="billing-invoice-link" onClick={event => { event.stopPropagation(); setSelectedPayment(payment); navigateAccount('transaction') }}>Voir la facture</button>}</div>)}</div>{billingPageCount > 1 && <div className="billing-pagination" aria-label="Pagination des transactions"><button type="button" disabled={billingPage === 1} onClick={() => setBillingPage(page => Math.max(1, page - 1))}>Précédent</button><span>Page {billingPage} sur {billingPageCount}</span><button type="button" disabled={billingPage === billingPageCount} onClick={() => setBillingPage(page => Math.min(billingPageCount, page + 1))}>Suivant</button></div>}</div> : dashboardTab === 'services' ? <div className="dashboard-panel" role="tabpanel">{serviceDetails ? <div className="service-detail"><button type="button" className="back-link" onClick={() => setServiceDetails(false)}><ArrowLeft size={17} /> Retour aux services</button><h3>Devis et Factures</h3><div className="service-detail-card"><span className={`service-status-dot ${documentCredits > 0 ? 'is-active' : 'is-inactive'}`} /><div><strong>{documentCredits > 0 ? 'Service actif' : 'Service inactif'}</strong><small>Service de création de devis et de factures</small></div></div><div className="service-detail-grid"><div><small>Crédits disponibles</small><strong>{documentCredits} document{documentCredits > 1 ? 's' : ''}</strong></div><div><small>Dernier pack</small><strong>{payments.find(payment => payment.status === 'COMPLETED')?.pack_code || 'Aucun'}</strong></div></div><p className="settings-note">Les crédits sont utilisables pour vos prochaines générations de devis et de factures.</p></div> : <div className="profile-list"><div className="service-card active-service" role="button" tabIndex={0} onClick={() => setServiceDetails(true)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') setServiceDetails(true) }}><span className="service-icon"><ShoppingBag size={20} /></span><span className="service-copy"><strong>Devis et Factures</strong><small>{documentCredits > 0 ? 'Service actif · crédits disponibles' : 'Aucun crédit disponible'}</small></span><span className={`service-status-dot ${documentCredits > 0 ? 'is-active' : 'is-inactive'}`} aria-label={documentCredits > 0 ? 'Service actif' : 'Service inactif'} /></div></div>}</div> : <div className="dashboard-panel" role="tabpanel"><div className="orders-empty"><span className="service-icon"><ClipboardList size={22} /></span><h3>Commandes</h3><p>Les commandes et demandes de service apparaîtront ici dès qu’elles seront enregistrées.</p><button type="button" className="primary-button" onClick={() => navigateAccount('assistance')}>Demander de l’aide</button></div></div>}</>}
    {page === 'settings' && <><h2 className="section-title">Paramètres</h2><SettingsCarousel company={<><div className="settings-section-title"><BriefcaseBusiness size={19} /><span><strong>Entreprise</strong><small>Informations utilisées sur vos devis et factures.</small></span></div>{companyForm}</>} preferences={<><TeamMembers /><BrandColorPicker value={profile.brand_color || '#D71920'} onChange={brand_color => setProfile({ ...profile, brand_color })} /><DocumentColorSimulator color={profile.brand_color || '#D71920'} /><button type="button" className="primary-button preferences-save" disabled={savingColor} onClick={saveBrandColor}>{savingColor ? 'Enregistrement…' : 'Enregistrer la couleur'}</button>{profileMessage && <p className={`form-message notification-surface ${profileMessageKind}`} role="status">{profileMessage}</p>}<label className="language-field">Langue<select value={language} onChange={event => updateLanguage(event.target.value)}><option value="fr">Français</option><option value="en">English</option></select></label></>} /></>}
    {page === 'profile' && <><h2 className="section-title">Profil</h2><div className="profile-list profile-info-block"><div className="profile-row profile-identity">{profile.photo_url ? <img src={profile.photo_url} alt="Photo de profil" /> : <span className="row-icon"><User size={19} /></span>}<span><strong>{[profile.first_name, profile.last_name].filter(Boolean).join(' ') || 'Utilisateur'}</strong><small>{profile.username ? `@${profile.username}` : 'Profil'}</small></span></div><ProfileRow icon={User} title="Identifiant" text={profile.telegram_id || 'Non disponible'} /><ProfileRow icon={MessageCircle} title="Langue" text={profile.language_code || 'Non renseignée'} /><ProfileRow icon={FileText} title="Téléphone" text={profile.phone || 'Non renseigné'} /><ProfileRow icon={FileText} title="Adresse" text={profile.address || 'Non renseignée'} /></div></>}
    {page === 'subscriptions' && <><h2 className="section-title">Tarifs</h2><p className="lead compact">Choisissez le pack adapté à vos besoins en devis et factures.</p><div className="tariff-grid">{DOCUMENT_PACKS.map(pack => <article className="tariff-card" key={pack.code}><span className="tariff-badge">PACK</span><strong>{pack.documents}</strong><span className="tariff-unit">document{pack.documents > 1 ? 's' : ''}</span><b>{pack.amount.toLocaleString('fr-FR')} {pack.currency}</b><small>Valable pour vos prochaines générations</small><button type="button" className="primary-button" onClick={() => onSelectPack(pack)}>Choisir ce pack</button></article>)}</div></>}
    {page === 'assistance' && <><h2 className="section-title">Assistance</h2><button className="profile-row account-action" onClick={openMichelle}><span className="row-icon"><MessageCircle size={19} /></span><span><strong>Contacter Michelle</strong><small>Parler à notre assistante.</small></span><ChevronRight size={18} /></button></>}
  </section>
}
function AccountRow({ icon: Icon, title, text, onClick }: { icon: typeof Settings; title: string; text: string; onClick: () => void }) { return <button className="profile-row account-row" onClick={onClick}><span className="row-icon"><Icon size={19} /></span><span><strong>{title}</strong><small>{text}</small></span><ChevronRight size={18} /></button> }
function Field({ name, label, type = 'text', required = false, min, defaultValue, value, placeholder, className = '', onChange }: { name: string; label: string; type?: string; required?: boolean; min?: string; defaultValue?: string; value?: string; placeholder?: string; className?: string; onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void }) { return <label className={`field ${className}`.trim()}>{label}{required && <span>*</span>}<input name={name} type={type} min={min} defaultValue={defaultValue} value={value} placeholder={placeholder} onChange={onChange} required={required} /></label> }
function HomeCard({ icon: Icon, title, text, onClick }: { icon: typeof Home; title: string; text: string; onClick: () => void }) { return <button className="home-card" onClick={onClick}><span className="card-icon"><Icon size={22} /></span><strong>{title}</strong><span>{text}</span></button> }
function ProfileRow({ icon: Icon, title, text }: { icon: typeof Settings; title: string; text: string }) { return <div className="profile-row"><span className="row-icon"><Icon size={19} /></span><span><strong>{title}</strong><small>{text}</small></span></div> }
function NavButton({ active, icon: Icon, label, badge = 0, onClick }: { active: boolean; icon: typeof Home; label: string; badge?: number; onClick: () => void }) { return <button className={`nav-button ${active ? 'active' : ''}`} onClick={onClick}><span className="nav-icon"><Icon size={20} />{badge > 0 && <span className="unread-dot">{badge > 99 ? '99+' : badge}</span>}</span><span>{label}</span></button> }
