'use client'

// Sous-vue « Automatisations » de l'onglet WhatsApp de Terawhats.
// Connecte un assistant IA (DeepSeek-Flash) qui répond aux clients selon une personnalité,
// des instructions et une base de connaissances (texte/PDF), enregistre commandes et
// rendez-vous, planifie relances et envois programmés — contacts, groupes ou canaux.
// Même coque que les autres sous-vues : grille liste + détail (.tw-layout), dialogues (.tw-dialog),
// boutons d'identité (primary/secondary/danger), police 15,5 px et rayon 5 px.

import React from 'react'
import { Plus, Search, X, Trash2, Send, FileText, Upload, Clock, ShoppingBag, CalendarClock, BookOpen } from 'lucide-react'
import type { TwSubProps } from './TerawhatsWhatsAppViews'
import { TwLoading } from './TerawhatsLoading'
import { cacheScope, getCachedSection, setCachedSection } from './terawhats-cache'

type AiSettings = { enabled: number | boolean; personality: string; instructions: string; business: string; scope_jids: string }
type KnowledgeDoc = { id: string; title: string; source: string; chunks: number; created_at: string }
type AiRecord = { id: string; kind: string; title: string; details: string; amount: string; due_at: string; customer_name: string; remote_jid: string; status: string; created_at: string }
type AiSchedule = { id: string; jid: string; text: string; kind: string; send_at: string; status: string; error: string }

const TABS = [
  { id: 'assistant', label: 'Assistant', icon: null },
  { id: 'knowledge', label: 'Connaissances', icon: BookOpen },
  { id: 'orders', label: 'Commandes & RDV', icon: ShoppingBag },
  { id: 'scheduled', label: 'Relances & envois', icon: Clock },
] as const
type TabId = typeof TABS[number]['id']

const RECORD_KINDS = [
  { id: 'order', label: 'Commande' },
  { id: 'appointment', label: 'Rendez-vous' },
  { id: 'reminder', label: 'Relance' },
] as const

function memberLabel(kind: string) {
  return RECORD_KINDS.find((item) => item.id === kind)?.label || 'Élément'
}

export function WhatsAppAutomations({ initData, sessionId, api, post, busy, showToast, onBackHandlerChange }: TwSubProps) {
  const scope = React.useMemo(() => cacheScope(initData), [initData])
  const [tab, setTab] = React.useState<TabId>('assistant')
  const [configured, setConfigured] = React.useState(true)
  const [loading, setLoading] = React.useState<boolean>(() => !getCachedSection(scope, `ai:settings:${sessionId}`, 60_000))
  const [settings, setSettings] = React.useState<AiSettings>({ enabled: false, personality: '', instructions: '', business: '', scope_jids: '' })
  const [draft, setDraft] = React.useState<AiSettings>({ enabled: false, personality: '', instructions: '', business: '', scope_jids: '' })
  const [saving, setSaving] = React.useState(false)
  const [testing, setTesting] = React.useState(false)
  const [testMessage, setTestMessage] = React.useState('')
  const [testAnswer, setTestAnswer] = React.useState('')
  const [search, setSearch] = React.useState('')
  // Connaissances
  const [docs, setDocs] = React.useState<KnowledgeDoc[]>([])
  const [docText, setDocText] = React.useState('')
  const [docTitle, setDocTitle] = React.useState('')
  const [uploading, setUploading] = React.useState(false)
  const fileRef = React.useRef<HTMLInputElement | null>(null)
  // Commandes / rendez-vous
  const [records, setRecords] = React.useState<AiRecord[]>([])
  const [recordKind, setRecordKind] = React.useState<string>('')
  const [creatingRecord, setCreatingRecord] = React.useState(false)
  const [recordForm, setRecordForm] = React.useState({ kind: 'order', title: '', details: '', amount: '', dueAt: '', customer: '', jid: '' })
  // Relances / envois
  const [schedules, setSchedules] = React.useState<AiSchedule[]>([])
  const [creatingSchedule, setCreatingSchedule] = React.useState(false)
  const [scheduleForm, setScheduleForm] = React.useState({ jid: '', text: '', sendAt: '' })
  const [confirmDelete, setConfirmDelete] = React.useState<KnowledgeDoc | null>(null)
  const loadedOnce = React.useRef(false)

  React.useEffect(() => {
    onBackHandlerChange?.(() => {
      if (creatingRecord) { setCreatingRecord(false); return true }
      if (creatingSchedule) { setCreatingSchedule(false); return true }
      if (confirmDelete) { setConfirmDelete(null); return true }
      return false
    })
    return () => onBackHandlerChange?.(null)
  }, [onBackHandlerChange, creatingRecord, creatingSchedule, confirmDelete])

  const loadSettings = React.useCallback(async () => {
    if (!sessionId) return
    try {
      const cached = getCachedSection<{ configured: boolean; settings: AiSettings }>(scope, `ai:settings:${sessionId}`, 60_000)
      if (cached) {
        setConfigured(cached.configured !== false)
        setSettings(cached.settings)
        if (!loadedOnce.current) { loadedOnce.current = true; setDraft(cached.settings) }
        setLoading(false)
        return
      }
      const data = await api.get('ai', { session: sessionId })
      const next: AiSettings = {
        enabled: Number(data?.settings?.enabled || 0) === 1 || data?.settings?.enabled === true,
        personality: String(data?.settings?.personality || ''),
        instructions: String(data?.settings?.instructions || ''),
        business: String(data?.settings?.business || ''),
        scope_jids: String(data?.settings?.scope_jids || ''),
      }
      setConfigured(data?.configured !== false)
      setCachedSection(scope, `ai:settings:${sessionId}`, { configured: data?.configured !== false, settings: next })
      setSettings(next)
      // Ne jamais ecraser une saisie en cours : le brouillon n'est initialise qu'au premier chargement.
      if (!loadedOnce.current) { loadedOnce.current = true; setDraft(next) }
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Automatisations indisponibles.', 'error') }
    finally { setLoading(false) }
  }, [api, scope, sessionId, showToast])

  const loadKnowledge = React.useCallback(async () => {
    if (!sessionId) return
    const key = `ai:knowledge:${sessionId}`
    if (getCachedSection<KnowledgeDoc[]>(scope, key, 5 * 60_000)) return
    try {
      const data = await api.get('ai', { session: sessionId, section: 'knowledge' })
      const list = Array.isArray(data?.documents) ? data.documents : []
      setDocs(list); setCachedSection(scope, key, list)
    } catch { const cached = getCachedSection<KnowledgeDoc[]>(scope, key, 5 * 60_000); if (cached) setDocs(cached); /* silencieux : onglet secondaire */ }
  }, [api, scope, sessionId])

  const loadRecords = React.useCallback(async () => {
    if (!sessionId) return
    const key = `ai:records:${sessionId}:${recordKind}`
    if (getCachedSection<AiRecord[]>(scope, key, 60_000)) return
    try {
      const data = await api.get('ai', { session: sessionId, section: 'records', kind: recordKind })
      const list = Array.isArray(data?.records) ? data.records : []
      setRecords(list); setCachedSection(scope, key, list)
    } catch { const cached = getCachedSection<AiRecord[]>(scope, key, 60_000); if (cached) setRecords(cached) }
  }, [api, scope, sessionId, recordKind])

  const loadSchedules = React.useCallback(async () => {
    if (!sessionId) return
    const key = `ai:schedules:${sessionId}`
    if (getCachedSection<AiSchedule[]>(scope, key, 30_000)) return
    try {
      const data = await api.get('ai', { session: sessionId, section: 'schedules' })
      const list = Array.isArray(data?.schedules) ? data.schedules : []
      setSchedules(list); setCachedSection(scope, key, list)
    } catch { const cached = getCachedSection<AiSchedule[]>(scope, key, 30_000); if (cached) setSchedules(cached) }
  }, [api, scope, sessionId])

  React.useEffect(() => { void loadSettings() }, [loadSettings])
  React.useEffect(() => { if (tab === 'knowledge') void loadKnowledge() }, [tab, loadKnowledge])
  React.useEffect(() => { if (tab === 'orders') void loadRecords() }, [tab, loadRecords])
  React.useEffect(() => { if (tab === 'scheduled') void loadSchedules() }, [tab, loadSchedules])

  const dirty = JSON.stringify(draft) !== JSON.stringify(settings)

  const save = async (patch?: Partial<AiSettings>) => {
    if (saving || !sessionId) return
    setSaving(true)
    try {
      const next = { ...draft, ...(patch || {}) }
      const data = await post({ action: 'ai.save', id: sessionId, ...next })
      const saved: AiSettings = {
        enabled: Number(data?.settings?.enabled || 0) === 1 || data?.settings?.enabled === true,
        personality: String(data?.settings?.personality || ''),
        instructions: String(data?.settings?.instructions || ''),
        business: String(data?.settings?.business || ''),
        scope_jids: String(data?.settings?.scope_jids || ''),
      }
      setSettings(saved); setDraft(saved)
      showToast(saved.enabled ? 'Assistant IA activé.' : 'Modifications enregistrées.')
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Enregistrement impossible.', 'error') }
    finally { setSaving(false) }
  }

  const toggleEnabled = async () => {
    const next = !draft.enabled
    setDraft((current) => ({ ...current, enabled: next }))
    await save({ enabled: next })
  }

  const test = async () => {
    if (testing || !testMessage.trim()) return
    setTesting(true); setTestAnswer('')
    try {
      const data = await post({ action: 'ai.test', id: sessionId, message: testMessage.trim() })
      setTestAnswer(String(data?.answer || 'Aucune réponse.'))
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Test impossible.', 'error') }
    finally { setTesting(false) }
  }

  const addText = async () => {
    if (uploading || !docText.trim()) return
    setUploading(true)
    try {
      const data = await post({ action: 'ai.knowledge.add', id: sessionId, title: docTitle.trim() || 'Note', text: docText })
      showToast(`Connaissances ajoutées (${Number(data?.chunks || 1)} extrait${Number(data?.chunks || 1) > 1 ? 's' : ''}).`)
      setDocText(''); setDocTitle('')
      await loadKnowledge()
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Ajout impossible.', 'error') }
    finally { setUploading(false) }
  }

  const pickFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 3 * 1024 * 1024) { showToast('Document trop volumineux (3 Mo maximum).', 'error'); return }
    const reader = new FileReader()
    reader.onload = async () => {
      const result = String(reader.result || '')
      const comma = result.indexOf(',')
      if (comma < 0) return
      setUploading(true)
      try {
        const data = await post({ action: 'ai.knowledge.add', id: sessionId, title: file.name || 'Document', base64: result.slice(comma + 1), filename: file.name || 'document.pdf', mimetype: file.type || 'application/pdf' })
        showToast(`Document ajouté (${Number(data?.chunks || 1)} extrait${Number(data?.chunks || 1) > 1 ? 's' : ''}).`)
        await loadKnowledge()
      } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Import impossible.', 'error') }
      finally { setUploading(false) }
    }
    reader.readAsDataURL(file)
  }

  const deleteDoc = async () => {
    if (!confirmDelete) return
    try {
      await post({ action: 'ai.knowledge.delete', id: sessionId, docId: confirmDelete.id })
      showToast('Document supprimé.')
      setConfirmDelete(null)
      await loadKnowledge()
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Suppression impossible.', 'error') }
  }

  const submitRecord = async () => {
    if (busy || !recordForm.title.trim()) { showToast('Indiquez au moins un titre.', 'error'); return }
    try {
      await post({ action: 'ai.record.create', id: sessionId, kind: recordForm.kind, customer_name: recordForm.customer, remote_jid: recordForm.jid, data: { title: recordForm.title, details: recordForm.details, amount: recordForm.amount, due_at: recordForm.dueAt } })
      showToast(`${memberLabel(recordForm.kind)} enregistré${recordForm.kind === 'order' ? 'e' : ''}.`)
      setCreatingRecord(false); setRecordForm({ kind: 'order', title: '', details: '', amount: '', dueAt: '', customer: '', jid: '' })
      await loadRecords()
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Enregistrement impossible.', 'error') }
  }

  const submitSchedule = async () => {
    if (busy) return
    if (!scheduleForm.jid.trim() || !scheduleForm.text.trim()) { showToast('Destinataire et texte obligatoires.', 'error'); return }
    try {
      await post({ action: 'ai.schedule.create', id: sessionId, jid: scheduleForm.jid.trim(), text: scheduleForm.text, send_at: scheduleForm.sendAt ? scheduleForm.sendAt.replace('T', ' ').slice(0, 16) : '' })
      showToast('Envoi programmé.')
      setCreatingSchedule(false); setScheduleForm({ jid: '', text: '', sendAt: '' })
      await loadSchedules()
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Programmation impossible.', 'error') }
  }

  const cancelSchedule = async (item: AiSchedule) => {
    try {
      await post({ action: 'ai.schedule.cancel', id: sessionId, scheduleId: item.id })
      showToast('Envoi annulé.')
      await loadSchedules()
    } catch (cause) { showToast(cause instanceof Error ? cause.message : 'Annulation impossible.', 'error') }
  }

  const filteredDocs = docs.filter((doc) => !search.trim() || doc.title.toLowerCase().includes(search.trim().toLowerCase()))
  const filteredRecords = records.filter((rec) => !search.trim() || `${rec.title} ${rec.customer_name} ${rec.details}`.toLowerCase().includes(search.trim().toLowerCase()))

  return (
    <div className="tw-automations">
      <div className="tw-subtabs tw-ai-tabs" role="tablist" aria-label="Sections des automatisations">
        {TABS.map((item) => {
          const Icon = item.icon
          return (
            <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? 'active' : ''} onClick={() => { setTab(item.id); setSearch('') }}>
              {Icon ? <Icon size={15} /> : null} {item.label}
            </button>
          )
        })}
      </div>

      {loading ? <TwLoading label="Chargement des automatisations" /> : null}

      {!loading && tab === 'assistant' && (
        <div className="tw-ai-panel">
          <div className="tw-ai-status">
            <span className={`tw-ai-state${draft.enabled ? ' on' : ''}`}>{draft.enabled ? 'Assistant actif' : 'Assistant en pause'}</span>
            <button type="button" className={`primary-button tw-ai-toggle${draft.enabled ? ' danger' : ''}`} onClick={() => void toggleEnabled()} disabled={saving}>{draft.enabled ? 'Mettre en pause' : 'Activer l’assistant'}</button>
          </div>
          {!configured && <p className="tw-ai-warning">La clé de l’assistant n’est pas configurée : les réponses automatiques resteront désactivées.</p>}
          <label className="tw-ai-field">
            <span>Personnalité de l’assistant</span>
            <textarea className="tw-input tw-ai-textarea" rows={3} value={draft.personality} onChange={(event) => setDraft((c) => ({ ...c, personality: event.target.value }))} placeholder="Ex. : Tu es Awa, assistante de la boutique. Ton chaleureux et professionnel, réponses courtes adaptées à WhatsApp." aria-label="Personnalité de l’assistant" />
          </label>
          <label className="tw-ai-field">
            <span>Instructions</span>
            <textarea className="tw-input tw-ai-textarea" rows={4} value={draft.instructions} onChange={(event) => setDraft((c) => ({ ...c, instructions: event.target.value }))} placeholder="Ce que l’assistant doit faire, ne pas faire, comment répondre, enregistrer une commande ou un rendez-vous…" aria-label="Instructions" />
          </label>
          <label className="tw-ai-field">
            <span>Informations de l’entreprise</span>
            <textarea className="tw-input tw-ai-textarea" rows={3} value={draft.business} onChange={(event) => setDraft((c) => ({ ...c, business: event.target.value }))} placeholder="Horaires, adresse, téléphone, politique de livraison, modes de paiement…" aria-label="Informations de l’entreprise" />
          </label>
          <label className="tw-ai-field">
            <span>Périmètre (facultatif)</span>
            <input className="tw-input" value={draft.scope_jids} onChange={(event) => setDraft((c) => ({ ...c, scope_jids: event.target.value }))} placeholder="Vide = toutes les conversations. Sinon numéros/JID séparés par des virgules, ou « groupes »." aria-label="Périmètre" />
          </label>
          <div className="tw-panel-actions tw-ai-actions">
            {dirty && <button type="button" className="secondary-button" onClick={() => setDraft(settings)} disabled={saving}>Annuler</button>}
            <button type="button" className="primary-button" onClick={() => void save()} disabled={saving || !dirty}><Send size={15} /> Enregistrer</button>
          </div>
          <div className="tw-panel tw-ai-test">
            <div className="tw-panel-head"><strong>Essayer l’assistant</strong></div>
            <div className="tw-ai-test-form">
              <input className="tw-input tw-ai-test-input" value={testMessage} onChange={(event) => setTestMessage(event.target.value)} placeholder="Poser une question comme un client…" aria-label="Message de test" />
              <button type="button" className="primary-button tw-ai-test-send" onClick={() => void test()} disabled={testing || !testMessage.trim()}>{testing ? 'Réponse…' : 'Tester'}</button>
            </div>
            {testAnswer && <p className="tw-ai-answer">{testAnswer}</p>}
          </div>
        </div>
      )}

      {!loading && tab === 'knowledge' && (
        <div className="tw-ai-panel">
          <div className="tw-ai-panel-head">
            <strong>Base de connaissances</strong>
            <span className="tw-ai-hint">L’assistant ne répond qu’avec ces informations.</span>
          </div>
          <div className="tw-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher un document" aria-label="Rechercher un document" /></div>
          <div className="tw-panel">
            <div className="tw-panel-head"><strong>Ajouter un texte</strong></div>
            <input className="tw-input" value={docTitle} onChange={(event) => setDocTitle(event.target.value)} placeholder="Titre (ex. : Catalogue, FAQ, Grille tarifaire)" aria-label="Titre du document" />
            <textarea className="tw-input tw-ai-textarea" rows={4} value={docText} onChange={(event) => setDocText(event.target.value)} placeholder="Collez ici vos informations : produits, prix, horaires, conditions…" aria-label="Contenu du document" />
            <div className="tw-panel-actions">
              <button type="button" className="secondary-button" onClick={() => fileRef.current?.click()} disabled={uploading}><Upload size={15} /> Importer un PDF</button>
              <input ref={fileRef} type="file" accept=".pdf,.txt,.md,.csv,application/pdf,text/plain" hidden onChange={pickFile} />
              <button type="button" className="primary-button" onClick={() => void addText()} disabled={uploading || !docText.trim()}><Plus size={15} /> Ajouter</button>
            </div>
          </div>
          <div className="tw-ai-list">
            {filteredDocs.length === 0 && <p className="terawhats-empty">Aucun document. Ajoutez du texte ou importez un PDF.</p>}
            {filteredDocs.map((doc) => (
              <div key={doc.id} className="tw-ai-row">
                <span className="tw-ai-row-icon"><FileText size={16} /></span>
                <span className="tw-ai-row-copy"><strong>{doc.title}</strong><small>{doc.source === 'pdf' ? 'PDF' : 'Texte'} · {doc.chunks} extrait{doc.chunks > 1 ? 's' : ''}</small></span>
                <button type="button" className="tw-icon-button" onClick={() => setConfirmDelete(doc)} aria-label={`Supprimer ${doc.title}`}><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        </div>
      )}

      {!loading && tab === 'orders' && (
        <div className="tw-ai-panel">
          <div className="tw-ai-panel-head">
            <strong>Commandes & rendez-vous</strong>
            <button type="button" className="primary-button tw-ai-new" onClick={() => setCreatingRecord(true)}><Plus size={15} /> Nouveau</button>
          </div>
          <div className="tw-campaign-target tw-ai-target" role="tablist" aria-label="Type">
            <button type="button" className={recordKind === '' ? 'active' : ''} onClick={() => setRecordKind('')}>Tout</button>
            {RECORD_KINDS.map((item) => <button key={item.id} type="button" className={recordKind === item.id ? 'active' : ''} onClick={() => setRecordKind(item.id)}>{item.label}</button>)}
          </div>
          <div className="tw-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher" aria-label="Rechercher" /></div>
          <div className="tw-ai-list">
            {filteredRecords.length === 0 && <p className="terawhats-empty">Aucune commande ni rendez-vous enregistré.</p>}
            {filteredRecords.map((rec) => (
              <div key={rec.id} className="tw-ai-row">
                <span className="tw-ai-row-icon">{rec.kind === 'appointment' ? <CalendarClock size={16} /> : <ShoppingBag size={16} />}</span>
                <span className="tw-ai-row-copy">
                  <strong>{rec.title}</strong>
                  <small>{memberLabel(rec.kind)}{rec.customer_name ? ` · ${rec.customer_name}` : ''}{rec.amount ? ` · ${rec.amount}` : ''}{rec.due_at ? ` · ${rec.due_at}` : ''}</small>
                  {rec.details ? <small>{rec.details}</small> : null}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {!loading && tab === 'scheduled' && (
        <div className="tw-ai-panel">
          <div className="tw-ai-panel-head">
            <strong>Relances & envois programmés</strong>
            <button type="button" className="primary-button tw-ai-new" onClick={() => setCreatingSchedule(true)}><Plus size={15} /> Programmer</button>
          </div>
          <div className="tw-ai-list">
            {schedules.length === 0 && <p className="terawhats-empty">Aucun envoi programmé.</p>}
            {schedules.map((item) => (
              <div key={item.id} className="tw-ai-row">
                <span className="tw-ai-row-icon"><Clock size={16} /></span>
                <span className="tw-ai-row-copy">
                  <strong>{item.jid}</strong>
                  <small>{item.send_at} · {item.status === 'sent' ? 'Envoyé' : item.status === 'cancelled' ? 'Annulé' : item.status === 'failed' ? 'Échec' : 'En attente'}</small>
                  <small>{item.text}</small>
                </span>
                {item.status === 'pending' && <button type="button" className="secondary-button tw-ai-cancel" onClick={() => void cancelSchedule(item)}>Annuler</button>}
              </div>
            ))}
          </div>
        </div>
      )}

      {creatingRecord && (
        <div className="tw-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Nouveau">
          <div className="tw-dialog" style={{ width: 'min(100%, 460px)' }}>
            <div className="tw-panel-head"><h3>Nouveau</h3><button type="button" className="close-button" aria-label="Fermer" onClick={() => setCreatingRecord(false)}><X size={15} /></button></div>
            <div className="tw-campaign-target tw-ai-target" role="tablist" aria-label="Type">
              {RECORD_KINDS.map((item) => <button key={item.id} type="button" className={recordForm.kind === item.id ? 'active' : ''} onClick={() => setRecordForm((c) => ({ ...c, kind: item.id }))}>{item.label}</button>)}
            </div>
            <input className="tw-input" value={recordForm.title} onChange={(event) => setRecordForm((c) => ({ ...c, title: event.target.value }))} placeholder="Titre (ex. : Commande 2 sacs)" aria-label="Titre" />
            <input className="tw-input" value={recordForm.customer} onChange={(event) => setRecordForm((c) => ({ ...c, customer: event.target.value }))} placeholder="Nom du client" aria-label="Nom du client" />
            <input className="tw-input" value={recordForm.jid} onChange={(event) => setRecordForm((c) => ({ ...c, jid: event.target.value }))} placeholder="Numéro WhatsApp (facultatif)" aria-label="Numéro WhatsApp" />
            {recordForm.kind !== 'reminder' && <input className="tw-input" value={recordForm.amount} onChange={(event) => setRecordForm((c) => ({ ...c, amount: event.target.value }))} placeholder={recordForm.kind === 'order' ? 'Montant (facultatif)' : 'Lieu (facultatif)'} aria-label="Montant ou lieu" />}
            {recordForm.kind !== 'order' && <input className="tw-input" type="datetime-local" value={recordForm.dueAt} onChange={(event) => setRecordForm((c) => ({ ...c, dueAt: event.target.value }))} aria-label="Date et heure" />}
            <textarea className="tw-input tw-ai-textarea" rows={3} value={recordForm.details} onChange={(event) => setRecordForm((c) => ({ ...c, details: event.target.value }))} placeholder="Détails (produits, quantités, notes…)" aria-label="Détails" />
            <div className="tw-dialog-actions">
              <button type="button" className="secondary-button" onClick={() => setCreatingRecord(false)}>Annuler</button>
              <button type="button" className="primary-button" onClick={() => void submitRecord()} disabled={busy}>Enregistrer</button>
            </div>
          </div>
        </div>
      )}

      {creatingSchedule && (
        <div className="tw-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Programmer un envoi">
          <div className="tw-dialog" style={{ width: 'min(100%, 460px)' }}>
            <div className="tw-panel-head"><h3>Programmer un envoi</h3><button type="button" className="close-button" aria-label="Fermer" onClick={() => setCreatingSchedule(false)}><X size={15} /></button></div>
            <input className="tw-input" value={scheduleForm.jid} onChange={(event) => setScheduleForm((c) => ({ ...c, jid: event.target.value }))} placeholder="Numéro WhatsApp ou JID (ex. : 241****7324 ou …@g.us)" aria-label="Destinataire" />
            <textarea className="tw-input tw-ai-textarea" rows={4} value={scheduleForm.text} onChange={(event) => setScheduleForm((c) => ({ ...c, text: event.target.value }))} placeholder="Message à envoyer (relance, annonce, promotion…)" aria-label="Message" />
            <input className="tw-input" type="datetime-local" value={scheduleForm.sendAt} onChange={(event) => setScheduleForm((c) => ({ ...c, sendAt: event.target.value }))} aria-label="Date et heure d’envoi" />
            <p className="tw-ai-hint">Laissez la date vide pour un envoi immédiat.</p>
            <div className="tw-dialog-actions">
              <button type="button" className="secondary-button" onClick={() => setCreatingSchedule(false)}>Annuler</button>
              <button type="button" className="primary-button" onClick={() => void submitSchedule()} disabled={busy}>Programmer</button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="tw-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Supprimer le document">
          <div className="tw-dialog">
            <h3>Supprimer le document</h3>
            <p>« {confirmDelete.title} » sera retiré de la base de connaissances de l’assistant.</p>
            <div className="tw-dialog-actions">
              <button type="button" className="secondary-button" onClick={() => setConfirmDelete(null)}>Annuler</button>
              <button type="button" className="danger-button" onClick={() => void deleteDoc()} disabled={busy}>Supprimer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
