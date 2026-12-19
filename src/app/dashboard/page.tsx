'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, ArrowLeft, ChevronRight, Clock3, Eye, EyeOff, LockKeyhole, MessageCircle, RefreshCw, Search, ShieldCheck, UserPlus, Users, X } from 'lucide-react'
import { canAssignRole, type StaffRole } from '../../modules/administration/permissions'
import { ConfirmDialog } from '../components/AppDialogs'
import { configureTelegramBackButton } from '../../lib/telegram-window'
import TerawhatsPanel from '../adm/TerawhatsPanel'

type Member = { telegram_id: string; role: string; username?: string; first_name?: string; last_name?: string; assigned_by?: string; created_at?: string; updated_at?: string; phone?: string; photo_url?: string; language_code?: string; last_app_visit_at?: string; is_online?: boolean }
type Conversation = { id: string; external_user_id: string; title: string; status: string; created_at: string; updated_at: string; username?: string; first_name?: string; last_name?: string }
type Message = { id: string; role: string; text: string; sent_at: string; edited_at?: string; deleted_at?: string; attachment_json?: string }
type AuditEvent = { id: string; actor_telegram_id: string; actor_role: string; action: string; target_type: string; target_id: string; reason?: string; created_at: string; metadata_json?: string }

const ROLE_LABELS: Record<string, string> = { admin: 'Administrateur', manager: 'Manager', operator: 'Opérateur', supervisor: 'Superviseur' }
const roleLabel = (role?: string) => ROLE_LABELS[String(role || '')] || role || '—'
const displayName = (value: { telegram_id?: string; first_name?: string; last_name?: string; username?: string }) => [value.first_name, value.last_name].filter(Boolean).join(' ') || (value.username ? `@${value.username}` : `Utilisateur ${value.telegram_id || ''}`)
const date = (value?: string) => value ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Libreville', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—'
const actionLabel = (event: AuditEvent) => {
  const labels: Record<string, string> = { 'member.role.assign': 'Rôle attribué', 'member.role.change': 'Rôle modifié', 'member.revoke': 'Membre retiré', 'dashboard.password.set': 'Mot de passe défini', 'member.password.change': 'Mot de passe modifié' }
  if (labels[event.action]) return labels[event.action]
  if (event.action === 'dashboard.password.change') return 'Mot de passe modifié'
  return event.action
}

export default function ClientDashboardPage() {
  const [initData, setInitData] = useState('')
  const [state, setState] = useState<'loading' | 'setup' | 'locked' | 'open' | 'denied'>('loading')
  const [role, setRole] = useState<StaffRole | null>(null)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [section, setSection] = useState<'overview' | 'members' | 'journal' | 'integrations'>('overview')
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [stats, setStats] = useState<{ members?: number; conversations?: number; messages?: number }>({})
  const [audit, setAudit] = useState<AuditEvent[]>([])
  const [owner, setOwner] = useState(false)
  const [memberOwnerId, setMemberOwnerId] = useState('')
  const [selected, setSelected] = useState<Conversation | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [query, setQuery] = useState('')
  const [memberId, setMemberId] = useState('')
  const [memberRole, setMemberRole] = useState<StaffRole>('operator')
  const [memberBusy, setMemberBusy] = useState(false)
  const [memberMessage, setMemberMessage] = useState('')
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' } | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [removeTarget, setRemoveTarget] = useState<Member | null>(null)
  const [conversationPage, setConversationPage] = useState(1)
  const [memberPage, setMemberPage] = useState(1)
  const [auditPage, setAuditPage] = useState(1)
  const [memberQuery, setMemberQuery] = useState('')
  const [memberPassword, setMemberPassword] = useState('')
  const [editTarget, setEditTarget] = useState<Member | null>(null)
  const [editRole, setEditRole] = useState<StaffRole>('operator')
  const [editPassword, setEditPassword] = useState('')
  const [editMessage, setEditMessage] = useState('')
  const [editBusy, setEditBusy] = useState(false)
  const [noPassword, setNoPassword] = useState(false)
  const [viewTarget, setViewTarget] = useState<Member | null>(null)
  const PAGE_SIZE = 4
  const showToast = (message: string, kind: 'success' | 'error' = 'success') => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast({ message, kind })
    toastTimer.current = setTimeout(() => { setToast(null); toastTimer.current = null }, 8000)
  }
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current) }, [])

  useEffect(() => {
    const webApp = window.Telegram?.WebApp
    webApp?.ready()
    const data = webApp?.initData || ''
    setInitData(data)
    if (!data) { setState('denied'); return }
    void fetch('/api/dashboard/access', { headers: { 'x-telegram-init-data': data }, cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then(payload => {
        if (!payload?.allowed) { setState('denied'); return }
        setRole(payload.role || null)
        if (payload.owner && !payload.has_password) setState('setup')
        else { if (!payload.has_password) setNoPassword(true); setState('locked') }
      })
      .catch(() => setState('denied'))
  }, [])

  useEffect(() => {
    const webApp = window.Telegram?.WebApp
    if (!webApp) return
    const onBack = () => { if (selected) setSelected(null); else window.location.href = '/' }
    return configureTelegramBackButton(webApp, true, onBack)
  }, [selected])

  function goBack() { if (selected) { setSelected(null); return } window.location.href = '/' }

  async function refresh() {
    const headers = { 'x-telegram-init-data': initData }
    const response = await fetch('/api/dashboard/overview', { headers, cache: 'no-store' })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(payload.error || 'Tableau de bord indisponible.')
    setConversations(payload.conversations || []); setMembers(payload.members || []); setStats(payload.stats || {}); setAudit(payload.audit || []); setOwner(Boolean(payload.owner)); if (payload.actor_role) setRole(payload.actor_role); if (payload.owner_telegram_id) setMemberOwnerId(String(payload.owner_telegram_id))
  }

  useEffect(() => { if (state === 'open' && initData) void refresh().catch(() => undefined) }, [state, initData])
  useEffect(() => { setConversationPage(1) }, [query])
  useEffect(() => { setMemberPage(1) }, [memberQuery])

  async function submitPassword(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    setError('')
    if (state === 'setup') {
      if (password.length < 8) { setError('Le mot de passe doit contenir au moins 8 caractères.'); return }
      if (password !== confirmPassword) { setError('Les deux mots de passe ne correspondent pas.'); return }
    }
    setBusy(true)
    try {
      const response = await fetch('/api/dashboard/access', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ action: state === 'setup' ? 'setup' : 'login', password }) })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) { setError(payload.error || 'Mot de passe incorrect.'); return }
      setPassword(''); setConfirmPassword(''); setState('open')
    } catch { setError('Tableau de bord momentanément indisponible.'); } finally { setBusy(false) }
  }

  async function logout() {
    await fetch('/api/dashboard/access', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ action: 'logout' }) }).catch(() => undefined)
    setState('locked'); setPassword('')
  }

  function startEdit(member: Member) {
    setEditTarget(member); setEditRole((member.role as StaffRole) || 'operator'); setEditPassword(''); setEditMessage('')
  }
  async function saveEdit(event: React.FormEvent) {
    event.preventDefault()
    if (!editTarget || editBusy) return
    setEditBusy(true); setEditMessage('')
    try {
      const body: Record<string, unknown> = { telegram_id: editTarget.telegram_id }
      if (editRole && editRole !== editTarget.role) body.role = editRole
      if (editPassword) body.password = editPassword
      if (!body.role && !body.password) { showToast('Modifiez le rôle ou le mot de passe.', 'error'); return }
      const response = await fetch('/api/dashboard/overview', { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify(body) })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) { showToast(payload.error || 'Compte impossible à modifier.', 'error'); return }
      setEditTarget(null); await refresh(); showToast(editPassword ? 'Mot de passe modifié avec succès.' : 'Compte modifié avec succès.')
    } catch { showToast('Compte impossible à modifier.', 'error') } finally { setEditBusy(false) }
  }

  async function openConversation(conversation: Conversation) {
    setSelected(conversation); setMessages([])
    const response = await fetch(`/api/dashboard/overview?conversation_id=${encodeURIComponent(conversation.id)}`, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
    const payload = await response.json().catch(() => ({}))
    if (response.ok) setMessages(payload.messages || [])
  }

  async function saveMember(event: React.FormEvent) {
    event.preventDefault()
    if (memberBusy || memberId.trim().length < 2) { showToast('Saisissez un identifiant, un nom ou un pseudo.', 'error'); return }
    setMemberBusy(true); setMemberMessage('')
    try {
      const response = await fetch('/api/dashboard/overview', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ telegram_id: memberId.trim(), role: memberRole, password: memberPassword }) })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) { showToast(payload.error || 'Ajout impossible.', 'error'); return }
      setMemberId(''); setMemberPassword(''); await refresh(); setMemberMessage(''); showToast('Utilisateur ajouté avec succès.')
    } catch { showToast('Ajout impossible.', 'error') } finally { setMemberBusy(false) }
  }

  async function changeMemberRole(member: Member, nextRole: StaffRole) {
    if (memberBusy) return
    setMemberBusy(true); setMemberMessage('')
    try {
      const response = await fetch('/api/dashboard/overview', { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ telegram_id: member.telegram_id, role: nextRole }) })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) { showToast(payload.error || 'Modification impossible.', 'error'); return }
      await refresh(); showToast('Rôle mis à jour.')
    } catch { showToast('Modification impossible.', 'error') } finally { setMemberBusy(false) }
  }

  async function confirmRemoveMember() {
    const target = removeTarget
    if (!target || memberBusy) return
    setMemberBusy(true)
    try {
      const response = await fetch(`/api/dashboard/overview?telegram_id=${encodeURIComponent(target.telegram_id)}`, { method: 'DELETE', headers: { 'x-telegram-init-data': initData } })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) { showToast(payload.error || 'Retrait impossible.', 'error'); return }
      setRemoveTarget(null); await refresh(); showToast('Membre retiré.')
    } catch { showToast('Retrait impossible.', 'error') } finally { setMemberBusy(false) }
  }

  const selectedOwnerId = memberOwnerId
  const assignableRoles = useMemo(() => (['admin', 'manager', 'operator', 'supervisor'] as StaffRole[]).filter(value => role && canAssignRole(role, value)), [role])
  const filteredConversations = conversations.filter(conversation => { const haystack = `${conversation.title} ${displayName(conversation)} ${conversation.username || ''}`.toLowerCase(); return haystack.includes(query.trim().toLowerCase()) })
  const filteredMembers = members.filter(member => { const haystack = `${displayName(member)} ${member.username || ''} ${member.telegram_id}`.toLowerCase(); return haystack.includes(memberQuery.trim().toLowerCase()) })
  const pageCount = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE))
  const paged = <T,>(items: T[], pageNo: number) => items.slice((pageNo - 1) * PAGE_SIZE, pageNo * PAGE_SIZE)
  const pagedConversations = paged(filteredConversations, conversationPage)
  const pagedMembers = paged(filteredMembers, memberPage)
  const pagedAudit = paged(audit, auditPage)

  if (state === 'loading') return <main className="admin-shell"><div className="dashboard-loading" role="status" aria-live="polite" aria-busy="true"><span className="secure-loading-spinner" aria-hidden="true" /><span className="sr-only">Chargement…</span></div></main>

  if (state === 'denied') return <main className="admin-shell">
    <header className="admin-header"><div className="brand-mark brand-logo"><img src="/terainterface-logo.png" alt="Terainterface" /></div><div><h1>Tableau de bord</h1></div></header>
    <div className="admin-content"><section className="settings-section admin-lock"><ShieldCheck size={24} /><h2>Accès refusé</h2><p>Ce tableau de bord est réservé aux membres de votre structure.</p><a className="primary-button" href="/">Retour à l’application</a></section></div>
  </main>

  if (state === 'setup' || state === 'locked') return <main className="admin-shell">
    <header className="admin-header"><div className="brand-mark brand-logo"><img src="/terainterface-logo.png" alt="Terainterface" /></div><div><h1>Tableau de bord</h1></div></header>
    <div className="admin-content"><section className="settings-section admin-lock"><LockKeyhole size={24} /><h2>{state === 'setup' ? 'Définir votre mot de passe' : noPassword ? 'Mot de passe requis' : 'Accès sécurisé'}</h2>
      <p>{state === 'setup' ? 'Vous êtes l’administrateur de votre structure. Choisissez un mot de passe pour accéder à votre tableau de bord.' : noPassword ? 'Aucun mot de passe n’est défini pour votre compte. Demandez à l’administrateur principal de vous en attribuer un.' : 'Entrez votre mot de passe pour ouvrir votre tableau de bord.'}</p>
      {!noPassword && <form noValidate onSubmit={submitPassword}>
        <div className="admin-password-wrap"><input className="admin-password" type={showPassword ? 'text' : 'password'} autoComplete={state === 'setup' ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)} placeholder="Mot de passe" /><button className="admin-password-toggle" type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
        {state === 'setup' && <div className="admin-password-wrap"><input className="admin-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} placeholder="Confirmer le mot de passe" /></div>}
        <button className="primary-button" type="submit" disabled={busy}>{state === 'setup' ? 'Créer mon accès' : 'Ouvrir le tableau de bord'}</button>
      </form>}
      {error && <p className="form-message error" role="alert">{error}</p>}
      {state === 'locked' && <a className="back-link" href="/"><ArrowLeft size={17} /> Retour à l’application</a>}
    </section></div>
  </main>

  return <main className="admin-shell">
    <header className="admin-header"><button className="admin-back" type="button" onClick={goBack} aria-label="Retour"><ArrowLeft size={19} /></button><div className="brand-mark brand-logo"><img src="/terainterface-logo.png" alt="Terainterface" /></div><div><h1>Tableau de bord</h1></div><div className="admin-header-actions"><button className="admin-refresh" onClick={() => { void refresh().catch(() => undefined) }} aria-label="Actualiser"><RefreshCw size={18} /></button><button className="admin-logout" type="button" onClick={() => void logout()}>Verrouiller</button></div></header>
    <div className="admin-content">
      <section className="admin-intro"><div><h2>Votre structure</h2><p>Gérez vos membres, rôles et échanges avec Michelle.</p></div></section>
      <nav className="admin-section-tabs" role="tablist" aria-label="Onglets du tableau de bord"><button type="button" role="tab" aria-selected={section === 'overview'} className={section === 'overview' ? 'active' : ''} onClick={() => setSection('overview')}>Vue d’ensemble</button><button type="button" role="tab" aria-selected={section === 'members'} className={section === 'members' ? 'active' : ''} onClick={() => setSection('members')}>Membres</button><button type="button" role="tab" aria-selected={section === 'journal'} className={section === 'journal' ? 'active' : ''} onClick={() => { setSection('journal') }}>Journal</button><button type="button" role="tab" aria-selected={section === 'integrations'} className={section === 'integrations' ? 'active' : ''} onClick={() => setSection('integrations')}>Mes intégrations</button></nav>
      {section === 'overview' && <><section className="stat-grid"><div className="stat-card"><span><Users size={19} /></span><div><strong>{stats.members ?? members.length}</strong><small>Membres</small></div></div><div className="stat-card"><span><MessageCircle size={19} /></span><div><strong>{stats.conversations ?? conversations.length}</strong><small>Conversations</small></div></div><div className="stat-card"><span><Activity size={19} /></span><div><strong>{stats.messages ?? 0}</strong><small>Messages</small></div></div></section>
        <section className="admin-panel"><div className="panel-heading"><div><p className="eyebrow">ÉCHANGES</p><h3>Conversations de la structure</h3></div><span>{conversations.length}</span></div><div className="admin-search"><Search size={16} /><input aria-label="Rechercher une conversation" value={query} onChange={event => setQuery(event.target.value)} placeholder="Rechercher une conversation…" /></div>{filteredConversations.length === 0 ? <div className="admin-empty">Aucune conversation enregistrée pour les membres de votre structure.</div> : <div className="conversation-list">{pagedConversations.map(conversation => <button className="conversation-card" key={conversation.id} onClick={() => void openConversation(conversation)}><span className="conversation-icon"><MessageCircle size={18} /></span><span className="conversation-main"><strong>{displayName(conversation)}</strong><small>{conversation.title} · Identifiant : {conversation.external_user_id}</small></span><span className="conversation-date"><Clock3 size={14} />{date(conversation.updated_at)}</span><ChevronRight size={18} /></button>)}</div>}{pageCount(filteredConversations.length) > 1 && <div className="billing-pagination" aria-label="Pagination des conversations"><button type="button" disabled={conversationPage === 1} onClick={() => setConversationPage(page => Math.max(1, page - 1))}>Précédent</button><span>Page {conversationPage} sur {pageCount(filteredConversations.length)}</span><button type="button" disabled={conversationPage === pageCount(filteredConversations.length)} onClick={() => setConversationPage(page => Math.min(pageCount(filteredConversations.length), page + 1))}>Suivant</button></div>}</section>
      </>}
      {section === 'members' && <section className="admin-panel"><div className="panel-heading"><div><p className="eyebrow accent">MEMBRES</p><h3>Membres et rôles</h3></div><span>{members.length}</span></div><div className="admin-search"><Search size={16} /><input aria-label="Rechercher un membre" value={memberQuery} onChange={event => setMemberQuery(event.target.value)} placeholder="Rechercher un membre…" /></div>
        {owner && <form noValidate className="admin-admin-form admin-member-form" onSubmit={saveMember}><input aria-label="Identifiant, nom ou pseudo" placeholder="ID, nom ou pseudo" value={memberId} onChange={event => setMemberId(event.target.value)} /><select className="dashboard-select" aria-label="Rôle du membre" value={memberRole} onChange={event => setMemberRole(event.target.value as StaffRole)}>{assignableRoles.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}</select><input aria-label="Mot de passe du membre" type="password" autoComplete="new-password" placeholder="Mot de passe du membre" value={memberPassword} onChange={event => setMemberPassword(event.target.value)} /><button className="primary-button" type="submit" disabled={memberBusy}><UserPlus size={17} /> Ajouter</button></form>}
        {members.length === 0 ? <div className="admin-empty">Aucun membre.</div> : <div className="admin-table"><div className="admin-table-head admin-members-head"><span>Membre</span><span>Rôle</span><span>Action</span></div>{pagedMembers.map(member => <div className="admin-table-row" key={member.telegram_id}><span className="member-cell" role="button" tabIndex={0} onClick={() => setViewTarget(member)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') setViewTarget(member) }}><span className="profile-avatar member-avatar">{member.photo_url ? <img src={member.photo_url} alt="" /> : (member.first_name || member.last_name || 'M').slice(0, 1).toUpperCase()}</span><span className="member-main"><strong>{displayName(member)}</strong><small>{member.username ? `@${member.username}` : `ID ${member.telegram_id}`}</small></span></span><span><b>{roleLabel(member.role)}</b></span><span className="admin-row-actions">{owner ? <button type="button" className="secondary-button" disabled={memberBusy} onClick={() => startEdit(member)}>Modifier</button> : null}{owner && member.role !== 'admin' ? <button type="button" className="secondary-button" disabled={memberBusy} onClick={() => setRemoveTarget(member)}>Retirer</button> : null}</span></div>)}</div>}{pageCount(filteredMembers.length) > 1 && <div className="billing-pagination" aria-label="Pagination des membres"><button type="button" disabled={memberPage === 1} onClick={() => setMemberPage(page => Math.max(1, page - 1))}>Précédent</button><span>Page {memberPage} sur {pageCount(filteredMembers.length)}</span><button type="button" disabled={memberPage === pageCount(filteredMembers.length)} onClick={() => setMemberPage(page => Math.min(pageCount(filteredMembers.length), page + 1))}>Suivant</button></div>}</section>}
      {section === 'journal' && <section className="admin-panel admin-audit-panel"><div className="panel-heading"><h3>Journal des opérations</h3><span>{audit.length}</span></div>{audit.length === 0 ? <div className="admin-empty">Aucune opération enregistrée.</div> : <div className="audit-list">{pagedAudit.map(event => <div className="audit-item" key={event.id}><strong>{actionLabel(event)}</strong><div className="audit-grid"><span><b>Opérateur</b>ID {event.actor_telegram_id} · rôle {roleLabel(event.actor_role)}</span><span><b>Cible</b>{event.target_id}</span><span><b>Date</b>{date(event.created_at)}</span><span><b>Modification</b>{event.reason || actionLabel(event)}</span></div></div>)}</div>}{pageCount(audit.length) > 1 && <div className="billing-pagination" aria-label="Pagination du journal"><button type="button" disabled={auditPage === 1} onClick={() => setAuditPage(page => Math.max(1, page - 1))}>Précédent</button><span>Page {auditPage} sur {pageCount(audit.length)}</span><button type="button" disabled={auditPage === pageCount(audit.length)} onClick={() => setAuditPage(page => Math.min(pageCount(audit.length), page + 1))}>Suivant</button></div>}</section>}
      {section === 'integrations' && <section className="admin-panel"><div className="panel-heading"><div><p className="eyebrow accent">INTÉGRATIONS</p><h3>Mes intégrations</h3></div></div><TerawhatsPanel initData={initData} apiBase="/api/dashboard/integrations" /></section>}
    </div>
    {selected && <div className="admin-overlay" onMouseDown={() => setSelected(null)}><section className="profile-detail-sheet" onMouseDown={event => event.stopPropagation()}><div className="sheet-heading"><div><p className="eyebrow accent">CONVERSATION</p><h2>{displayName(selected)}</h2><small>{selected.title}</small></div><button className="close-button" onClick={() => setSelected(null)} aria-label="Fermer"><X size={20} /></button></div>{messages.length === 0 ? <div className="admin-empty">Aucun message visible pour votre rôle.</div> : <div className="audit-list">{messages.map(message => <div className="audit-item" key={message.id}><strong>{message.role === 'user' ? displayName(selected) : 'Michelle'}</strong><p>{message.text}</p><small>{date(message.sent_at)}</small></div>)}</div>}</section></div>}
    {viewTarget && <div className="admin-overlay" onMouseDown={() => setViewTarget(null)}><section className="profile-detail-sheet" onMouseDown={event => event.stopPropagation()}><div className="sheet-heading"><div><h2>{displayName(viewTarget)}</h2><small>{viewTarget.username ? `@${viewTarget.username}` : 'Sans nom d’utilisateur'}</small></div><button className="close-button" onClick={() => setViewTarget(null)} aria-label="Fermer"><X size={20} /></button></div>
      <div className="profile-detail-identity"><div className="profile-detail-avatar">{viewTarget.photo_url ? <img src={viewTarget.photo_url} alt="" /> : (viewTarget.first_name || 'M').slice(0, 1).toUpperCase()}</div><div className="profile-detail-status"><strong>{displayName(viewTarget)}</strong><span className="profile-online-label">{roleLabel(viewTarget.role as StaffRole)}</span></div></div>
      <div className="profile-detail-grid">
        <div className="detail-item"><small>Rôle</small><span>{roleLabel(viewTarget.role as StaffRole)}</span></div>
        <div className="detail-item"><small>Nom complet</small><span>{displayName(viewTarget)}</span></div>
        <div className="detail-item"><small>Pseudo</small><span>{viewTarget.username ? `@${viewTarget.username}` : '—'}</span></div>
        <div className="detail-item"><small>Numéro</small><span>{viewTarget.telegram_id}</span></div>
        <div className="detail-item"><small>Date d’ajout</small><span>{viewTarget.created_at ? date(viewTarget.created_at) : '—'}</span></div>
        <div className="detail-item"><small>Téléphone</small><span>{viewTarget.phone || '—'}</span></div>
        <div className="detail-item"><small>Langue Telegram</small><span>{viewTarget.language_code || '—'}</span></div>
        <div className="detail-item"><small>Dernière activité</small><span>{viewTarget.last_app_visit_at ? date(viewTarget.last_app_visit_at) : '—'}</span></div>
      </div>
    </section></div>}
    {editTarget && <div className="admin-overlay" onMouseDown={() => { if (!editBusy) setEditTarget(null) }}><section className="profile-detail-sheet" onMouseDown={event => event.stopPropagation()}><div className="sheet-heading"><div><p className="eyebrow accent">MODIFIER LE COMPTE</p><h2>{displayName(editTarget)}</h2><small>ID {editTarget.telegram_id}</small></div><button className="close-button" onClick={() => { if (!editBusy) setEditTarget(null) }} aria-label="Fermer"><X size={20} /></button></div>
      <form noValidate className="edit-member-form" onSubmit={saveEdit}>
        <label className="edit-field">Rôle<select className="dashboard-select" aria-label="Rôle du membre" value={editRole} onChange={event => setEditRole(event.target.value as StaffRole)}>{assignableRoles.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}</select></label>
        <label className="edit-field">Nouveau mot de passe<input type="password" autoComplete="new-password" placeholder="Laisser vide pour ne pas changer" value={editPassword} onChange={event => setEditPassword(event.target.value)} /></label>
        <button className="primary-button" type="submit" disabled={editBusy}>Enregistrer</button>
      </form>
    </section></div>}
    <ConfirmDialog open={Boolean(removeTarget)} title="Retirer ce membre ?" message={removeTarget ? `${displayName(removeTarget)} n’aura plus accès à la structure.` : undefined} confirmLabel="Retirer" cancelLabel="Annuler" danger busy={memberBusy} onConfirm={() => void confirmRemoveMember()} onCancel={() => { if (!memberBusy) setRemoveTarget(null) }} />
    {toast && <div className={`toast notification-surface ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'} aria-live={toast.kind === 'error' ? 'assertive' : 'polite'}>{toast.message}</div>}
  </main>
}
