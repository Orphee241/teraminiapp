'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, Bell, ChevronRight, Clock3, Eye, EyeOff, MessageCircle, RefreshCw, Search, ShieldCheck, Users, X } from 'lucide-react'
import { createActionGate } from '../../lib/action-gate'
import { configureTelegramBackButton, openTelegramWindow, setTelegramVerticalSwipes } from '../../lib/telegram-window'
import { SecretPromptDialog } from '../components/AppDialogs'
import { canAssignRole, type StaffRole } from '../../modules/administration/permissions'
import CompanySettingsPanel from './CompanySettingsPanel'
import TerawhatsPanel from './TerawhatsPanel'

type Profile = { telegram_id: string; username?: string; first_name?: string; last_name?: string; language_code?: string; photo_url?: string; email?: string; phone?: string; address?: string; company_name?: string; nif?: string; rccm?: string; conversation_count?: number; last_app_visit_at?: string; is_online?: number; created_at?: string; role?: StaffRole | null }
type Admin = { telegram_id: string; username?: string; first_name?: string; last_name?: string; created_at?: string; role?: StaffRole }
type Conversation = { id: string; external_user_id: string; title: string; status: string; created_at: string; updated_at: string; username?: string; first_name?: string; last_name?: string }
type Message = { id: string; role: 'user' | 'assistant'; text: string; sent_at: string }
type AuditEvent = { id: string; actor_telegram_id: string; actor_role: string; action: string; target_type: string; target_id: string; reason?: string; created_at: string; actor_name?: string; actor_username?: string; actor_phone?: string; target_first_name?: string; target_last_name?: string; target_username?: string; metadata_json?: string }
type DashboardData = { profiles: Profile[]; conversations: Conversation[]; stats: { users?: number; conversations?: number; messages?: number } }

const LIBREVILLE_TIME_ZONE = 'Africa/Libreville'
const formatDate = (value?: string) => value ? new Intl.DateTimeFormat('fr-FR', { timeZone: LIBREVILLE_TIME_ZONE, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—'
const date = formatDate
const relativeDate = (value?: string) => { if (!value) return '—'; const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000)); if (seconds < 60) return `Il y a ${seconds || 1} minute${seconds > 1 ? 's' : ''}`; const minutes = Math.floor(seconds / 60); if (minutes < 60) return `Il y a ${minutes} minute${minutes > 1 ? 's' : ''}`; const hours = Math.floor(minutes / 60); if (hours < 24) return `Il y a ${hours} heure${hours > 1 ? 's' : ''}`; const days = Math.floor(hours / 24); if (days <= 7) return `Il y a ${days} jour${days > 1 ? 's' : ''}`; return formatDate(value) }
function normalizeSearch(value: string) { return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr') }
const matchesSearch = (value: string, query: string) => normalizeSearch(value).includes(normalizeSearch(query))
const displayName = (profile: Pick<Profile, 'telegram_id' | 'first_name' | 'last_name' | 'username'>) => [profile.first_name, profile.last_name].filter(Boolean).join(' ') || (profile.username ? `@${profile.username}` : `Utilisateur ${profile.telegram_id}`)
const conversationName = (conversation: Conversation) => displayName({ telegram_id: conversation.external_user_id, username: conversation.username, first_name: conversation.first_name, last_name: conversation.last_name })
const auditMetadata = (event: AuditEvent): Record<string, unknown> => { try { const parsed = JSON.parse(event.metadata_json || '{}'); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {} } catch { return {} } }
const documentKindLabel = (type?: unknown) => { const value = String(type || '').toLowerCase(); return value === 'facture' ? 'facture' : value === 'avoir' ? 'avoir' : value === 'devis' ? 'devis' : 'document' }
const documentKindFromActivity = (event: AuditEvent) => { const meta = auditMetadata(event); return documentKindLabel(meta.document_type || meta.document_kind || (event.action === 'credit_note.reversal.issue' ? 'avoir' : /credit_note|facture|invoice/.test(event.action) ? 'facture' : '')) }
const documentNoun = (event: AuditEvent) => { const kind = documentKindFromActivity(event); return kind === 'document' ? 'Document' : `${kind.charAt(0).toUpperCase()}${kind.slice(1)}` }
const actionLabel = (event: AuditEvent) => {
  const meta = auditMetadata(event)
  if (event.action === 'document.cancel') return documentKindFromActivity(event) === 'facture' ? 'Facture annulée' : `${documentNoun(event)} annulé`
  if (event.action === 'invoice.credit_note.issue') return 'Facture annulée'
  if (event.action === 'credit_note.reversal.issue') return 'Avoir annulé'
  if (event.action === 'document.update') return documentKindFromActivity(event) === 'facture' ? 'Facture modifiée' : `${documentNoun(event)} modifié`
  const labels: Record<string, string> = {
    'document.create': 'Document créé',
    'credit_note.create': 'Avoir créé',
    'company_settings.update': 'Paramètre entreprise modifié',
  }
  if (labels[event.action]) return labels[event.action]; if (event.action === 'staff.role.assign') { try { const role = JSON.parse(event.metadata_json || '{}').role; return role === 'admin' ? 'Accès Admin attribué' : `Rôle ${role === 'manager' ? 'Manager' : role === 'operator' ? 'Opérateur' : 'Superviseur'} attribué` } catch { return 'Rôle attribué' } } if (event.action === 'staff.role_remove') return 'Rôle retiré'; return event.action }
const actorLabel = (event: AuditEvent) => event.actor_name || event.actor_username && `@${event.actor_username}` || 'Utilisateur non identifié'
const documentReference = (event: AuditEvent) => { const meta = auditMetadata(event); return String(meta.document_number || meta.numero || (documentKindFromActivity(event) !== 'document' && event.target_id ? `#${event.target_id}` : '') || '') }
const targetLabel = (event: AuditEvent) => event.target_first_name || event.target_last_name || event.target_username ? [event.target_first_name, event.target_last_name].filter(Boolean).join(' ') || `@${event.target_username}` : `ID ${event.target_id}`

export default function AdminPage() {
  const [initData, setInitData] = useState('')
  const [data, setData] = useState<DashboardData>({ profiles: [], conversations: [], stats: {} })
  const [admins, setAdmins] = useState<Admin[]>([])
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([])
  const [adminForm, setAdminForm] = useState<{ telegram_id: string; password: string; role: StaffRole }>({ telegram_id: '', password: '', role: 'manager' })
  const [passwordTarget, setPasswordTarget] = useState<Profile | null>(null)
  const [newUserPassword, setNewUserPassword] = useState('')
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [passwordNotice, setPasswordNotice] = useState('')
  const [adminPage, setAdminPage] = useState(1)
  const [profilePage, setProfilePage] = useState(1)
  const [conversationPage, setConversationPage] = useState(1)
  const [selectedProfile, setSelectedProfile] = useState<Profile | null>(null)
  const [selected, setSelected] = useState<Conversation | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [adminQuery, setAdminQuery] = useState('')
  const [profileQuery, setProfileQuery] = useState('')
  const [conversationQuery, setConversationQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [unlocked, setUnlocked] = useState(false)
  const [actorRole, setActorRole] = useState<StaffRole | null>(null)
  const [roleBusy, setRoleBusy] = useState(false)
  const [noticeKind, setNoticeKind] = useState<'error' | 'success'>('error')
  const [now, setNow] = useState(() => Date.now())
  const [adminLogoutOpen, setAdminLogoutOpen] = useState(false)
  const [adminSection, setAdminSection] = useState<'overview' | 'settings' | 'journal' | 'terawhats'>('overview')
  const [notificationOpen, setNotificationOpen] = useState(false)
  const [readAuditIds, setReadAuditIds] = useState<string[]>([])
  const [highlightedAuditId, setHighlightedAuditId] = useState<string | null>(null)
  const refreshGate = useRef(createActionGate())
  const mutationGate = useRef(createActionGate())
  const initialLoadComplete = useRef(false)

  useEffect(() => {
    const webApp = window.Telegram?.WebApp
    webApp?.ready()
    const telegramInitData = webApp?.initData || ''
    setInitData(telegramInitData)
    if (webApp) openTelegramWindow(webApp)
    if (webApp) setTelegramVerticalSwipes(webApp, false)
    const syncSafeAreas = () => {
      const safe = webApp?.safeAreaInset || {}
      const content = webApp?.contentSafeAreaInset || {}
      for (const [name, value] of Object.entries(safe)) document.documentElement.style.setProperty(`--tg-safe-area-inset-${name}`, `${Number(value) || 0}px`)
      for (const [name, value] of Object.entries(content)) document.documentElement.style.setProperty(`--tg-content-safe-area-inset-${name}`, `${Number(value) || 0}px`)
    }
    syncSafeAreas()
    webApp?.onEvent?.('safeAreaChanged', syncSafeAreas)
    webApp?.onEvent?.('contentSafeAreaChanged', syncSafeAreas)
    if (telegramInitData) void fetch('/api/admin/access', { headers: { 'x-telegram-init-data': telegramInitData }, cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(payload => { if (payload?.unlocked) setUnlocked(true); if (payload?.role) setActorRole(payload.role); else if (payload && !payload.allowed) setError('Accès administrateur requis.') }).catch(() => undefined)
    return () => {
      webApp?.offEvent?.('safeAreaChanged', syncSafeAreas)
      webApp?.offEvent?.('contentSafeAreaChanged', syncSafeAreas)
      if (webApp) setTelegramVerticalSwipes(webApp, true)
    }
  }, [])
  useEffect(() => {
    const webApp = window.Telegram?.WebApp
    if (!webApp) return
    const onBack = () => { if (selectedProfile) setSelectedProfile(null); else if (selected) setSelected(null); else void closeAdminSession() }
    return configureTelegramBackButton(webApp, true, onBack)
  }, [selectedProfile, selected])
  useEffect(() => {
    const handleExit = () => { void fetch('/api/admin/access', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ action: 'logout' }), keepalive: true }); setUnlocked(false); setPassword(''); setSelected(null); setSelectedProfile(null) }
    window.addEventListener('pagehide', handleExit)
    return () => window.removeEventListener('pagehide', handleExit)
  }, [initData])
  useEffect(() => {
    if (!initData) return
    let pending = false
    const heartbeatAndRefresh = async () => {
      if (pending || document.visibilityState === 'hidden') return
      pending = true
      try {
        try { await fetch('/api/profile/presence', { method: 'POST', headers: { 'x-telegram-init-data': initData }, cache: 'no-store', keepalive: true }) } catch { /* Keep retrying while the admin session remains active. */ }
        setNow(Date.now())
        await refresh(initialLoadComplete.current)
      } finally { pending = false }

    }
    void heartbeatAndRefresh()
    const clock = window.setInterval(() => setNow(Date.now()), 15_000)
    const timer = window.setInterval(heartbeatAndRefresh, 30_000)
    const onVisibilityChange = () => { if (document.visibilityState === 'visible') void heartbeatAndRefresh() }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => { window.clearInterval(clock); window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisibilityChange) }
  }, [unlocked, initData])
  useEffect(() => { setAdminPage(1) }, [adminQuery])
  useEffect(() => { setProfilePage(1) }, [profileQuery])
  useEffect(() => { setConversationPage(1) }, [conversationQuery])
  useEffect(() => {
    if (!error) return
    const timer = window.setTimeout(() => setError(''), 8000)
    return () => window.clearTimeout(timer)
  }, [error])

  async function closeAdminSession() {
    try { await fetch('/api/admin/access', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ action: 'logout' }), keepalive: true }) } catch { /* Navigation still clears local admin state. */ }
    setUnlocked(false); setPassword(''); setSelected(null); setSelectedProfile(null); setAdminLogoutOpen(false)
    window.location.href = '/'
  }

  async function unlock(event: React.FormEvent) {
    event.preventDefault()
    if (!password.trim()) { setNoticeKind('error'); setError('Veuillez renseigner le mot de passe.'); return }
    const response = await fetch('/api/admin/access', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ password }) })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) { setNoticeKind('error'); setError(payload.error || 'Mot de passe incorrect.'); return }
    const access = await fetch('/api/admin/access', { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' }).then(result => result.ok ? result.json() : null).catch(() => null)
    if (access?.role) setActorRole(access.role)
    setPassword(''); setShowPassword(false); setNoticeKind('success'); setError('Mot de passe accepté. Accès administrateur ouvert.'); setUnlocked(true)
  }

  async function refresh(silent = false) {
    if (refreshGate.current.busy) return
    return refreshGate.current.run(async () => {
      if (!silent) { setLoading(true); setError('') }
      try {
        const response = await fetch('/api/admin/conversations', { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
        const payload = await response.json()
        if (!response.ok) throw new Error(payload.error || 'Accès refusé.')
        setData({ profiles: payload.profiles || [], conversations: payload.conversations || [], stats: payload.stats || {} }); setAdmins(payload.admins || []); if (payload.actor_role) setActorRole(payload.actor_role)
        const auditResponse = await fetch('/api/admin/audit?limit=200', { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
        if (auditResponse.ok) { const auditPayload = await auditResponse.json(); setAuditEvents(Array.isArray(auditPayload.events) ? auditPayload.events : []) }
      } catch (cause) { setError(cause instanceof Error ? cause.message : 'Tableau de bord indisponible.') } finally { if (!silent) { initialLoadComplete.current = true; setLoading(false) } }
    })
  }

  async function saveAdmin(event: React.FormEvent) { event.preventDefault(); if (mutationGate.current.busy) return; return mutationGate.current.run(async () => { const response = await fetch('/api/admin/conversations', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify(adminForm) }); const payload = await response.json().catch(() => ({})); if (!response.ok) return setError(payload.error || 'Administrateur impossible à enregistrer.'); setAdminForm({ telegram_id: '', password: '', role: adminForm.role }); setNoticeKind('success'); setError('Utilisateur ajouté avec succès.'); await refresh() }) }

  async function savePassword(passwordValue: string) {
    if (!passwordTarget || passwordBusy) return
    setPasswordBusy(true); setPasswordNotice('')
    try {
      const response = await fetch('/api/admin/conversations', { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ telegram_id: passwordTarget.telegram_id, password: passwordValue }) })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) { setPasswordNotice(payload.error || 'Mot de passe impossible à enregistrer.'); return }
      setNewUserPassword(''); setPasswordTarget(null); setNoticeKind('success'); setError('Mot de passe modifié avec succès.'); await refresh()
    } catch { setPasswordNotice('Mot de passe impossible à enregistrer.') } finally { setPasswordBusy(false) }
  }

  async function assignRole(profile: Profile, role: StaffRole) {
    if (!actorRole || !canAssignRole(actorRole, role) || roleBusy) return
    setRoleBusy(true)
    try {
      const response = await fetch('/api/admin/conversations', { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ telegram_id: profile.telegram_id, role }) })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Impossible d’enregistrer ce rôle.')
      setSelectedProfile(current => current?.telegram_id === profile.telegram_id ? { ...current, role } : current)
      setData(current => ({ ...current, profiles: current.profiles.map(item => item.telegram_id === profile.telegram_id ? { ...item, role } : item) }))
      setAdmins(current => current.some(item => item.telegram_id === profile.telegram_id) ? current.map(item => item.telegram_id === profile.telegram_id ? { ...item, role } : item) : [...current, { telegram_id: profile.telegram_id, username: profile.username, first_name: profile.first_name, last_name: profile.last_name, role }]); setNoticeKind('success'); setError('Rôle mis à jour avec succès.')
    } catch (cause) { setNoticeKind('error'); setError(cause instanceof Error ? cause.message : 'Impossible d’enregistrer ce rôle.') }
    finally { setRoleBusy(false) }
  }

  async function removeRole(profile: Profile) {
    if (actorRole !== 'admin' || roleBusy) return
    setRoleBusy(true)
    try {
      const response = await fetch(`/api/admin/conversations?telegram_id=${encodeURIComponent(profile.telegram_id)}`, { method: 'DELETE', headers: { 'x-telegram-init-data': initData } })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Impossible de retirer ce rôle.')
      setSelectedProfile(current => current?.telegram_id === profile.telegram_id ? { ...current, role: null } : current)
      setData(current => ({ ...current, profiles: current.profiles.map(item => item.telegram_id === profile.telegram_id ? { ...item, role: null } : item) }))
      setAdmins(current => current.filter(item => item.telegram_id !== profile.telegram_id))
      setNoticeKind('success'); setError('Rôle retiré avec succès.')
    } catch (cause) { setNoticeKind('error'); setError(cause instanceof Error ? cause.message : 'Impossible de retirer ce rôle.') }
    finally { setRoleBusy(false) }
  }

  async function openConversation(conversation: Conversation) {
    setSelected(conversation); setMessages([])
    const response = await fetch(`/api/admin/conversations?conversation_id=${encodeURIComponent(conversation.id)}`, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
    const payload = await response.json(); if (response.ok) setMessages(payload.messages || []); else setError(payload.error || 'Conversation indisponible.')
  }

  const filteredAdmins = useMemo(() => admins.filter(admin => matchesSearch(`${admin.telegram_id} ${admin.username || ''} ${admin.first_name || ''} ${admin.last_name || ''}`, adminQuery)), [admins, adminQuery])
  const profiles = useMemo(() => data.profiles.filter(profile => matchesSearch(`${displayName(profile)} ${profile.username || ''} ${profile.telegram_id}`, profileQuery)), [data.profiles, profileQuery])
  const conversations = useMemo(() => data.conversations.filter(item => matchesSearch(`${item.external_user_id} ${item.title} ${item.username || ''} ${item.first_name || ''} ${item.last_name || ''}`, conversationQuery)), [data.conversations, conversationQuery])
  const pagedAdmins = filteredAdmins.slice((adminPage - 1) * 4, adminPage * 4)
  const pagedProfiles = profiles.slice((profilePage - 1) * 3, profilePage * 3)
  const pagedConversations = conversations.slice((conversationPage - 1) * 6, conversationPage * 6)

  const unreadAuditEvents = auditEvents.filter(event => !readAuditIds.includes(event.id))
  useEffect(() => {
    try { const saved = JSON.parse(window.localStorage.getItem('teraminiapp-admin-read-audit') || '[]'); if (Array.isArray(saved)) setReadAuditIds(saved.filter(value => typeof value === 'string').slice(-500)) } catch { /* Notifications remain unread when storage is unavailable. */ }
  }, [])
  useEffect(() => {
    try { window.localStorage.setItem('teraminiapp-admin-read-audit', JSON.stringify(readAuditIds.slice(-500))) } catch { /* Continue without local notification persistence. */ }
  }, [readAuditIds])
  const markAuditRead = (id: string) => { setReadAuditIds(current => current.includes(id) ? current : [...current, id]); setAdminSection('journal'); setNotificationOpen(false); setHighlightedAuditId(id); window.setTimeout(() => setHighlightedAuditId(current => current === id ? null : current), 3000) }
  useEffect(() => { if (adminSection !== 'journal' || !highlightedAuditId) return; window.requestAnimationFrame(() => document.getElementById(`audit-event-${highlightedAuditId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })) }, [adminSection, highlightedAuditId])

  const isProfileOnline = (profile: Profile) => { const age = now - new Date(profile.last_app_visit_at || 0).getTime(); return Boolean(profile.is_online) && Boolean(profile.last_app_visit_at) && Number.isFinite(age) && age >= 0 && age < 180 * 1000 }

  if (!unlocked) return <main className="admin-shell"><header className="admin-header"><div className="brand-mark brand-logo"><img src="/terainterface-logo.png" alt="Terainterface" /></div><div><h1>Administration</h1></div></header><div className="admin-content"><section className="settings-section admin-lock"><ShieldCheck size={24} /><h2>Accès sécurisé</h2><p>Entrez le mot de passe Administration pour continuer.</p><form noValidate onSubmit={unlock}><div className="admin-password-wrap"><input className="admin-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} placeholder="Mot de passe" /><button className="admin-password-toggle" type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div><button className="primary-button" type="submit">Ouvrir Administration</button></form>{error && <p className={`form-message ${noticeKind}`} role="alert">{error}</p>}</section></div></main>

  return <main className="admin-shell">
    <header className="admin-header"><div className="brand-mark brand-logo"><img src="/terainterface-logo.png" alt="Terainterface" /></div><div><h1>Administration</h1></div><div className="admin-header-actions"><div className="admin-notification-wrap"><button className={`admin-notification-button${unreadAuditEvents.length ? ' has-unread' : ''}`} type="button" onClick={() => setNotificationOpen(value => !value)} aria-label={`Notifications${unreadAuditEvents.length ? ` : ${unreadAuditEvents.length} non lues` : ''}`} aria-expanded={notificationOpen}><Bell size={19} />{unreadAuditEvents.length > 0 && <span className="admin-notification-badge">{unreadAuditEvents.length > 99 ? '99+' : unreadAuditEvents.length}</span>}</button>{notificationOpen && <div className="admin-notification-menu" role="dialog" aria-label="Notifications"><div className="admin-notification-menu-heading"><strong>Notifications</strong><button type="button" className="admin-notification-close" aria-label="Fermer les notifications" onClick={() => setNotificationOpen(false)}><X size={15} /></button></div>{unreadAuditEvents.length === 0 ? <p>Aucune nouvelle notification.</p> : unreadAuditEvents.map(event => <button type="button" role="menuitem" key={event.id} onClick={() => markAuditRead(event.id)}><b>{actionLabel(event)}</b><span>{actorLabel(event)} · {targetLabel(event)}</span><span>{event.reason || 'Ouvrir le détail dans le Journal'} · {date(event.created_at)}</span></button>)}</div>}</div><button className="admin-refresh" onClick={() => { void refresh() }} disabled={loading} aria-label="Actualiser"><RefreshCw size={18} className={loading ? 'spin' : ''} /></button><button className="admin-logout" type="button" onClick={() => setAdminLogoutOpen(true)}>Déconnexion</button></div></header>
    <div className="admin-content">
      {error && <div className={`toast notification-surface ${noticeKind}`} role={noticeKind === 'error' ? 'alert' : 'status'} aria-live={noticeKind === 'error' ? 'assertive' : 'polite'}><span>{error}</span><button onClick={() => setError('')} aria-label="Fermer"><X size={16} /></button></div>}
      <section className="admin-intro"><div><h2>Vue d’ensemble</h2>{adminSection === 'overview' && <p>Suivez les utilisateurs et les échanges avec Michelle.</p>}</div></section>
      <nav className="admin-section-tabs" role="tablist" aria-label="Onglets administration"><button type="button" role="tab" aria-selected={adminSection === 'overview'} className={adminSection === 'overview' ? 'active' : ''} onClick={() => setAdminSection('overview')}>Administration</button><button type="button" role="tab" aria-selected={adminSection === 'journal'} className={adminSection === 'journal' ? 'active' : ''} onClick={() => setAdminSection('journal')}>Journal</button><button type="button" role="tab" aria-selected={adminSection === 'settings'} className={adminSection === 'settings' ? 'active' : ''} onClick={() => setAdminSection('settings')}>Entreprise</button><button type="button" role="tab" aria-selected={adminSection === 'terawhats'} className={adminSection === 'terawhats' ? 'active' : ''} onClick={() => setAdminSection('terawhats')}>Terawhats</button></nav>
      {adminSection === 'overview' ? <><section className="stat-grid"><Stat icon={Users} label="Utilisateurs" value={data.stats.users} /><Stat icon={MessageCircle} label="Conversations" value={data.stats.conversations} /><Stat icon={Activity} label="Messages" value={data.stats.messages} /></section><section className="admin-panel admin-overview-panel"><div className="admin-mobile-carousel">
        <section className="admin-panel"><div className="panel-heading"><div><h3>Accès Administration</h3></div><span>{filteredAdmins.length}</span></div><div className="admin-search"><Search size={16} /><input aria-label="Rechercher un administrateur" value={adminQuery} onChange={event => setAdminQuery(event.target.value)} placeholder="Rechercher un administrateur…" /></div><form noValidate className="admin-admin-form admin-member-form" onSubmit={saveAdmin}><input value={adminForm.telegram_id} onChange={event => setAdminForm({ ...adminForm, telegram_id: event.target.value })} placeholder="ID utilisateur *" inputMode="numeric" required /><select className="dashboard-select" aria-label="Rôle" value={adminForm.role} onChange={event => setAdminForm({ ...adminForm, role: event.target.value as StaffRole })}>{(actorRole === 'admin' ? ['admin', 'manager', 'operator', 'supervisor'] as const : ['manager', 'operator'] as const).map(value => <option key={value} value={value}>{value === 'admin' ? 'Admin' : value === 'manager' ? 'Manager' : value === 'operator' ? 'Opérateur' : 'Superviseur'}</option>)}</select><input type="password" autoComplete="new-password" value={adminForm.password} onChange={event => setAdminForm({ ...adminForm, password: event.target.value })} placeholder="Mot de passe *" required /><button className="primary-button" type="submit">Ajouter</button></form>{filteredAdmins.length === 0 ? <Empty text={adminQuery ? 'Aucun administrateur ne correspond à cette recherche.' : 'Aucun administrateur enregistré en base.'} /> : <div className="admin-table"><div className="admin-table-head admin-members-head"><span>Utilisateur</span><span>Identifiant</span><span>Rôle</span><span>Action</span></div>{pagedAdmins.map(admin => { const profile = data.profiles.find(item => item.telegram_id === admin.telegram_id); return <div className="admin-table-row" key={admin.telegram_id}><span className="member-cell">{profile && <span className="profile-avatar member-avatar">{profile.photo_url ? <img src={profile.photo_url} alt="" /> : ([admin.first_name, admin.last_name].filter(Boolean).join(' ') || admin.username || 'A').slice(0, 1).toUpperCase()}</span>}<span className="member-main"><strong>{[admin.first_name, admin.last_name].filter(Boolean).join(' ') || (admin.username ? `@${admin.username}` : `Utilisateur ${admin.telegram_id}`)}</strong><small>{admin.username ? `@${admin.username}` : 'Sans nom d’utilisateur'}</small></span></span><span>{admin.telegram_id}</span><span>{admin.role === 'admin' ? 'Admin' : admin.role === 'manager' ? 'Manager' : admin.role === 'operator' ? 'Opérateur' : 'Superviseur'}</span><span>{profile && <button type="button" className="secondary-button" onClick={() => setSelectedProfile(profile)}>Modifier</button>}</span></div> })}</div>}{filteredAdmins.length > 4 && <Pager page={adminPage} pages={Math.ceil(filteredAdmins.length / 4)} onChange={setAdminPage} label="4 par page" />} </section>
        <section className="admin-panel"><div className="panel-heading"><div><h3>Utilisateurs récents</h3></div><span>{profiles.length}</span></div><div className="admin-search"><Search size={16} /><input aria-label="Rechercher un utilisateur" value={profileQuery} onChange={event => setProfileQuery(event.target.value)} placeholder="Rechercher un utilisateur…" /></div>{loading ? <Loading /> : profiles.length === 0 ? <Empty text={profileQuery ? 'Aucun utilisateur ne correspond à cette recherche.' : 'Aucun profil enregistré pour le moment.'} /> : <div className="profile-table"><div className="profile-table-head"><span>Utilisateur</span><span>Statut / dernière connexion</span></div>{pagedProfiles.map(profile => <div className="profile-card" key={profile.telegram_id} role="button" tabIndex={0} onClick={() => setSelectedProfile(profile)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') setSelectedProfile(profile) }}><div className="profile-avatar">{profile.photo_url ? <img src={profile.photo_url} alt="" /> : (profile.first_name || 'T').slice(0, 1).toUpperCase()}</div><div className="profile-main"><strong>{displayName(profile)}</strong><small>{profile.username ? `@${profile.username}` : `ID ${profile.telegram_id}`}</small></div><div className="profile-date" aria-label={`Statut de ${displayName(profile)}`}><small>{isProfileOnline(profile) ? <>En ligne <i className="online-dot" aria-label="En ligne" /></> : 'Hors ligne'}</small><span>{isProfileOnline(profile) ? 'Activité : maintenant' : `Dernière activité : ${relativeDate(profile.last_app_visit_at || profile.created_at)}`}</span></div></div>)}</div>}{profiles.length > 3 && <Pager page={profilePage} pages={Math.ceil(profiles.length / 3)} onChange={setProfilePage} label="3 par page" />} </section>
         <section className="admin-panel"><div className="panel-heading"><div><h3>Conversations</h3></div><span>{conversations.length}</span></div><div className="admin-search"><Search size={16} /><input aria-label="Rechercher une conversation" value={conversationQuery} onChange={event => setConversationQuery(event.target.value)} placeholder="Rechercher une conversation…" /></div>{loading ? <Loading /> : conversations.length === 0 ? <Empty text={conversationQuery ? 'Aucune conversation ne correspond à cette recherche.' : 'Aucune conversation enregistrée.'} /> : <div className="conversation-list">{pagedConversations.map(conversation => <button className="conversation-card" key={conversation.id} onClick={() => openConversation(conversation)}><span className="conversation-icon"><MessageCircle size={18} /></span><span className="conversation-main"><strong>{conversationName(conversation)}</strong><small>{conversation.username ? `@${conversation.username} · ` : ''}Identifiant : {conversation.external_user_id}</small></span><span className="conversation-date"><Clock3 size={14} />{date(conversation.updated_at)}</span><ChevronRight size={18} /></button>)}</div>}{conversations.length > 6 && <Pager page={conversationPage} pages={Math.ceil(conversations.length / 6)} onChange={setConversationPage} label="6 par page" />} </section>
        </div></section></> : adminSection === 'settings' ? <CompanySettingsPanel initData={initData} /> : adminSection === 'terawhats' ? <TerawhatsPanel initData={initData} /> : <section className="admin-panel admin-audit-panel"><div className="panel-heading"><h3>Journal des opérations</h3><span>{auditEvents.length}</span></div>{auditEvents.length === 0 ? <Empty text="Aucune opération enregistrée." /> : <div className="audit-list">{auditEvents.map(event => <div className={`audit-item${highlightedAuditId === event.id ? ' audit-item-highlighted' : ''}`} id={`audit-event-${event.id}`} key={event.id}><strong>{actionLabel(event)}</strong><div className="audit-grid"><span><b>Opérateur</b>{actorLabel(event)} · rôle {event.actor_role}</span><span><b>Identifiant</b>{event.actor_telegram_id}</span><span><b>Téléphone</b>{event.actor_phone || 'Non renseigné'}</span><span><b>Cible</b>{targetLabel(event)} · {event.target_type}</span><span><b>Date</b>{date(event.created_at)}</span><span><b>Modification</b>{event.reason || actionLabel(event)}</span>{documentReference(event) && <span><b>Document</b>{documentReference(event)}</span>}</div></div>)}</div>}</section>}
    </div>
    {selectedProfile && <div className="admin-overlay" onMouseDown={() => setSelectedProfile(null)}><section className="profile-detail-sheet" onMouseDown={event => event.stopPropagation()}><div className="sheet-heading"><div><h2>{displayName(selectedProfile)}</h2><small>Identifiant : {selectedProfile.telegram_id}</small></div><button className="close-button" onClick={() => setSelectedProfile(null)} aria-label="Fermer"><X size={20} /></button></div><div className="profile-detail-identity">{selectedProfile.photo_url ? <img src={selectedProfile.photo_url} alt="" /> : <div className="profile-detail-avatar">{(selectedProfile.first_name || 'T').slice(0, 1).toUpperCase()}</div>}<div className="profile-detail-status"><strong>{selectedProfile.username ? `@${selectedProfile.username}` : 'Sans nom d’utilisateur'}</strong><span className="profile-online-label">{isProfileOnline(selectedProfile) ? <>En ligne <i className="online-dot" aria-label="En ligne" /></> : 'Hors ligne'}</span></div><div className="profile-role-actions">{actorRole && canAssignRole(actorRole, 'manager') && <label className="profile-detail-role"><span>Rôle</span><select aria-label="Rôle utilisateur" value={selectedProfile.role || ''} disabled={roleBusy} onChange={event => { if (event.target.value) void assignRole(selectedProfile, event.target.value as StaffRole) }}><option value="" disabled>Choisir un rôle</option>{(actorRole === 'admin' ? ['admin', 'manager', 'operator', 'supervisor'] as const : ['manager', 'operator'] as const).map(role => <option key={role} value={role}>{role === 'admin' ? 'Admin' : role === 'manager' ? 'Manager' : role === 'operator' ? 'Opérateur' : 'Superviseur'}</option>)}</select></label>}{actorRole === 'admin' && selectedProfile.role && <button type="button" className="secondary-button profile-remove-role" disabled={roleBusy} onClick={() => void removeRole(selectedProfile)}>Retirer le rôle</button>}{actorRole === 'admin' && <button type="button" className="profile-remove-role profile-password-button" onClick={() => { setPasswordTarget(selectedProfile); setPasswordNotice(''); setNewUserPassword('') }}>Mot de passe</button>}</div></div><div className="profile-detail-grid"><Detail label="Prénom" value={selectedProfile.first_name} /><Detail label="Nom" value={selectedProfile.last_name} /><Detail label="Nom d’utilisateur" value={selectedProfile.username ? `@${selectedProfile.username}` : undefined} /><Detail label="Langue" value={selectedProfile.language_code} /><Detail label="E-mail" value={selectedProfile.email} /><Detail label="Téléphone" value={selectedProfile.phone} /><Detail label="Adresse" value={selectedProfile.address} /><Detail label="Entreprise" value={selectedProfile.company_name} /><Detail label="NIF" value={selectedProfile.nif} /><Detail label="RCCM" value={selectedProfile.rccm} /><Detail label="Dernière activité" value={relativeDate(selectedProfile.last_app_visit_at || selectedProfile.created_at)} /><Detail label="Conversations" value={String(selectedProfile.conversation_count || 0)} /></div></section></div>}
    {selected && <div className="admin-overlay" onMouseDown={() => setSelected(null)}><section className="conversation-sheet" onMouseDown={event => event.stopPropagation()}><div className="sheet-heading"><div><h2>{selected.title || 'Michelle'}</h2><small>Utilisateur Telegram : {selected.external_user_id}</small></div><button className="close-button" onClick={() => setSelected(null)} aria-label="Fermer"><X size={20} /></button></div><div className="admin-messages">{messages.length === 0 ? <Empty text="Aucun message dans cette conversation." /> : messages.map(message => <div className={`admin-message ${message.role}`} key={message.id}><span>{message.text}</span><time>{date(message.sent_at)}</time></div>)}</div></section></div>}
    <SecretPromptDialog open={Boolean(passwordTarget)} title={passwordTarget ? `Mot de passe de ${displayName(passwordTarget)}` : 'Mot de passe'} busy={passwordBusy} error={passwordNotice} onConfirm={value => void savePassword(value)} onCancel={() => { if (!passwordBusy) { setPasswordTarget(null); setPasswordNotice('') } }} />
    {adminLogoutOpen && <div className="admin-overlay" onMouseDown={() => setAdminLogoutOpen(false)}><section className="confirm-sheet confirm-sheet-compact" onMouseDown={event => event.stopPropagation()}><h2>Se déconnecter ?</h2><p>Voulez-vous vraiment fermer votre session d’administration ?</p><div className="confirm-actions"><button type="button" className="secondary-button" onClick={() => setAdminLogoutOpen(false)}>Non</button><button type="button" className="danger-button" onClick={() => void closeAdminSession()}>Oui, me déconnecter</button></div></section></div>}
  </main>
}

function Stat({ icon: Icon, label, value }: { icon: typeof Users; label: string; value?: number }) { return <div className="stat-card"><span><Icon size={19} /></span><div><strong>{value ?? 0}</strong><small>{label}</small></div></div> }
function Loading() { return <div className="admin-loading"><span /><span /><span /></div> }
function Empty({ text }: { text: string }) { return <div className="admin-empty">{text}</div> }
function Detail({ label, value }: { label: string; value?: string }) { return <div className="profile-detail-item"><small>{label}</small><strong>{value || '—'}</strong></div> }
function Pager({ page, pages, onChange, label }: { page: number; pages: number; onChange: (page: number) => void; label: string }) { return <div className="admin-pagination"><button type="button" onClick={() => onChange(page - 1)} disabled={page <= 1}>Précédent</button><span>{label} · {page}/{pages}</span><button type="button" onClick={() => onChange(page + 1)} disabled={page >= pages}>Suivant</button></div> }
