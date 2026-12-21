'use client'

import { useEffect, useRef, useState } from 'react'
import { createActionGate } from '../../lib/action-gate'
import { LONG_PRESS_MS } from '../../lib/gestures'
import PdfViewer from './PdfViewer'
import './invoice-bulk-selection.css'
import { archiveScope, getArchive, setArchive, updateArchive, invalidateArchive } from './document-archive-cache'
import { canPerform, type StaffRole } from '../../modules/administration/permissions'
import { Archive, FilePlus2, FileText, Pencil, Search, Trash2, X } from 'lucide-react'

type DocumentKind = 'devis' | 'facture' | 'avoir'
type EditableDocumentKind = Exclude<DocumentKind, 'avoir'>
type DocumentRecord = { id: number; type_document: string; numero: string; statut: string; montant: number; notes?: string; service_type?: string; created_at?: string; publisher_name?: string; owner_telegram_id?: string; cancellation_reason?: string }

const LIBREVILLE_TIME_ZONE = 'Africa/Libreville'
const formatLibrevilleDateTime = (value?: string) => { if (!value) return 'Date indisponible'; const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) ? `${value.replace(' ', 'T')}Z` : value; const date = new Date(normalized); return Number.isNaN(date.getTime()) ? 'Date indisponible' : new Intl.DateTimeFormat('fr-FR', { timeZone: LIBREVILLE_TIME_ZONE, dateStyle: 'medium', timeStyle: 'short' }).format(date) }

const formatPublishedAt = (value?: string) => formatLibrevilleDateTime(value)

const publishedBy = (document: DocumentRecord, initData: string) => {
  if (document.publisher_name?.trim()) return document.publisher_name.trim()
  try {
    const user = JSON.parse(new URLSearchParams(initData).get('user') || '{}') as { first_name?: string; last_name?: string; username?: string }
    const name = [user.first_name, user.last_name].filter(Boolean).join(' ').trim()
    return name || (user.username ? `@${user.username}` : 'Vous')
  } catch { return 'Vous' }
}

export default function InvoiceCenter({ initData, staffRole = null, onClose, onCreate, onEdit, onCreateFromQuote, onBackReady = () => undefined, archiveRefresh = null }: { initData: string; staffRole?: StaffRole | null; onClose: () => void; onCreate: (kind?: EditableDocumentKind) => void; onEdit: (kind?: EditableDocumentKind, document?: DocumentRecord) => void; onCreateFromQuote?: (document: DocumentRecord) => void; onBackReady?: (handler: () => void) => void; archiveRefresh?: { kind: DocumentKind; key: number } | null }) {
  const [screen, setScreen] = useState<'hub' | 'list'>('hub')
  const [archiveKind, setArchiveKind] = useState<DocumentKind>('devis')
  const [documents, setDocuments] = useState<DocumentRecord[]>([])
  const [archivePage, setArchivePage] = useState(1)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<DocumentRecord | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set())
  const [selectionMode, setSelectionMode] = useState(false)
  const [cancelTarget, setCancelTarget] = useState<DocumentRecord | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelBusy, setCancelBusy] = useState(false)
  const [bulkDeleteConfirmation, setBulkDeleteConfirmation] = useState(false)
  const [menu, setMenu] = useState<DocumentRecord | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<DocumentRecord | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [editBusy, setEditBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [noticeKind, setNoticeKind] = useState<'error' | 'success'>('error')
  const errorTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showNotice = (message: string, kind: 'error' | 'success' = 'error') => {
    if (errorTimer.current) clearTimeout(errorTimer.current)
    setNoticeKind(kind)
    setError(message)
    errorTimer.current = setTimeout(() => { setError(''); errorTimer.current = null }, 8000)
  }
  useEffect(() => () => { if (errorTimer.current) clearTimeout(errorTimer.current) }, [])
  const loaded = useRef(false)
  const loadRequestId = useRef(0)
  const currentSearch = useRef('')
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const removeGate = useRef(createActionGate())
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const suppressClick = useRef(false)
  const handleBack = useRef<() => void>(() => undefined)
  // Cache mémoire partagé (survit au démontage du composant) : l'archive s'affiche
  // instantanément au retour, sans relire la base.
  const scope = archiveScope(initData)
  const inflight = useRef(new Map<string, Promise<DocumentRecord[] | null>>())
  // Petit drain : après un affichage depuis le cache, on vérifie la fraîcheur en arrière-plan.
  const revalidate = async (nextSearch: string, nextKind: DocumentKind) => {
    const normalizedSearch = nextSearch.trim()
    const key = `${scope}:${nextKind}:${normalizedSearch}`
    if (inflight.current.has(key)) return inflight.current.get(key)!
    const promise = (async () => {
      try {
        const query = new URLSearchParams({ search: normalizedSearch, status: '', document_type: nextKind })
        const response = await fetch(`/api/documents?${query}`, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
        const data = await response.json().catch(() => ({}))
        if (!response.ok) return null
        const nextDocuments = Array.isArray(data.documents) ? data.documents.map((document: DocumentRecord) => {
          if (document.service_type) return document
          try {
            const notes = typeof document.notes === 'string' ? JSON.parse(document.notes || '{}') : document.notes || {}
            return { ...document, service_type: (notes as { service_type?: string }).service_type }
          } catch { return document }
        }) : []
        setArchive(scope, nextKind, normalizedSearch, nextDocuments)
        return nextDocuments
      } catch { return null }
      finally { inflight.current.delete(key) }
    })()
    inflight.current.set(key, promise)
    return promise
  }

  const kindLabel = (kind: DocumentKind) => kind === 'devis' ? 'devis' : kind === 'facture' ? 'facture' : 'avoir'
  const editableKind = (kind: DocumentKind): EditableDocumentKind => kind === 'devis' ? 'devis' : 'facture'
  const kindTitle = (kind: DocumentKind) => kind === 'devis' ? 'Devis' : kind === 'facture' ? 'Facture' : 'Avoir'
  const matchesKind = (document: DocumentRecord, kind: DocumentKind) => {
    const value = String(document.type_document || '').toLowerCase()
    return value === kind || value === `document_${kind}` || value.includes(kind)
  }
  const visibleDocuments = documents.filter(document => matchesKind(document, archiveKind))
  const pageSize = 4
  const pageCount = Math.max(1, Math.ceil(visibleDocuments.length / pageSize))
  const currentPage = Math.min(archivePage, pageCount)
  const pageDocuments = visibleDocuments.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  const onBack = () => handleBack.current()
  const documentKind = (document: DocumentRecord) => String(document.type_document || '').toLowerCase().replace(/^document_/, '')
  const isCreditNote = (document: DocumentRecord) => documentKind(document) === 'avoir'
  const isInvoiceDocument = (document: DocumentRecord) => documentKind(document) === 'facture'
  const isIssuedInvoice = (document: DocumentRecord) => isInvoiceDocument(document) && ['genere', 'facture_envoyee', 'envoye', 'payee', 'paye'].includes(document.statut.toLowerCase())
  const hasCreditNote = (invoice: DocumentRecord) => documents.some((document: DocumentRecord) => isCreditNote(document) && Number((() => { try { return JSON.parse(document.notes || '{}').invoice_id } catch { return 0 } })()) === invoice.id)
  const openCancelInvoice = (document: DocumentRecord) => { setMenu(null); setCancelTarget(document); setCancelReason(''); setError('') }
  useEffect(() => {
    handleBack.current = () => {
      if (bulkDeleteConfirmation) { setBulkDeleteConfirmation(false); return }
      if (confirmDelete) { setConfirmDelete(null); return }
      if (menu) { setMenu(null); return }
      if (selected) { setSelected(null); return }
      if (screen === 'list') { setSelectedIds(new Set()); setSelectionMode(false); setScreen('hub'); setSearch(''); return }
      onClose()
    }
    onBackReady(onBack)
  }, [bulkDeleteConfirmation, confirmDelete, menu, onBackReady, onClose, screen, selected, selectionMode])

  const load = async (nextSearch = search, nextKind = archiveKind, { force = false } = {}) => {
    const requestId = ++loadRequestId.current
    const normalizedSearch = nextSearch.trim()
    currentSearch.current = normalizedSearch
    const cached = !force ? getArchive(scope, nextKind, normalizedSearch) : null
    if (cached) {
      // Affichage instantané depuis le cache mémoire : aucun spinner, aucune requête bloquante.
      setDocuments(cached.documents as DocumentRecord[])
      setLoading(false)
      setError('')
      if (cached.fresh) return
      // Liste périmée (> 60 s) : on la rafraîchit en arrière-plan et on remplace en douceur.
      void revalidate(nextSearch, nextKind).then(nextDocuments => {
        if (nextDocuments && requestId === loadRequestId.current) setDocuments(nextDocuments)
      })
      return
    }
    setLoading(true)
    setError('')
    try {
      const query = new URLSearchParams({ search: normalizedSearch, status: '', document_type: nextKind })
      const response = await fetch(`/api/documents?${query}`, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || data.detail || `Impossible de charger vos ${kindLabel(nextKind)}.`)
      if (requestId === loadRequestId.current) {
        const nextDocuments = Array.isArray(data.documents) ? data.documents.map((document: DocumentRecord) => {
          if (document.service_type) return document
          try {
            const notes = typeof document.notes === 'string' ? JSON.parse(document.notes || '{}') : document.notes || {}
            return { ...document, service_type: (notes as { service_type?: string }).service_type }
          } catch { return document }
        }) : []
        setArchive(scope, nextKind, normalizedSearch, nextDocuments)
        setDocuments(nextDocuments)
      }
    } catch (reason) {
      if (requestId === loadRequestId.current) setError(reason instanceof Error ? reason.message : `Impossible de charger vos ${kindLabel(nextKind)}.`)
    } finally {
      if (requestId === loadRequestId.current) setLoading(false)
    }
  }

  // Préchargement discret pendant l'écran d'accueil (hub) : quand on clique sur
  // « Voir mes devis et factures », la liste est déjà en mémoire.
  useEffect(() => {
    if (screen !== 'hub') return
    const timer = window.setTimeout(() => {
      for (const kind of ['devis', 'facture', 'avoir'] as DocumentKind[]) {
        const cached = getArchive(scope, kind, '')
        if (!cached || !cached.fresh) void revalidate('', kind)
      }
    }, 120)
    return () => window.clearTimeout(timer)
  }, [screen, scope]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (screen === 'list' && !loaded.current) {
      loaded.current = true
      setArchivePage(1)
      void load()
    }
  }, [screen, archiveKind])

  useEffect(() => {
    if (!archiveRefresh) return
    setArchiveKind(archiveRefresh.kind)
    setArchivePage(1)
    setScreen('list')
    setSearch('')
    setSelected(null)
    setSelectedIds(new Set())
    setSelectionMode(false)
    setBulkDeleteConfirmation(false)
    setMenu(null)
    loaded.current = true
    invalidateArchive(scope, archiveRefresh.kind)
    void load('', archiveRefresh.kind, { force: true })
  }, [archiveRefresh?.key])

  useEffect(() => {
    if (screen !== 'list' || !loaded.current) return
    const nextSearch = search.trim()
    if (nextSearch === currentSearch.current) return
    if (searchTimer.current) clearTimeout(searchTimer.current)
    setArchivePage(1)
    searchTimer.current = setTimeout(() => { void load(nextSearch, archiveKind) }, 250)
    return () => { if (searchTimer.current) clearTimeout(searchTimer.current) }
  }, [search, archiveKind, screen])

  const openArchive = (kind: DocumentKind) => {
    setArchiveKind(kind)
    setScreen('list')
    loaded.current = false
    setArchivePage(1)
    setError('')
  }

  const changeArchiveKind = (kind: DocumentKind) => {
    // Les listes de chaque onglet restent en cache : basculer Devis <-> Factures <-> Avoirs
    // réaffiche instantanément la liste déjà chargée (puis se rafraîchit en douceur si périmée).
    setArchiveKind(kind)
    setArchivePage(1)
    setSearch('')
    setSelected(null)
    setSelectedIds(new Set())
    setSelectionMode(false)
    loaded.current = false
  }

  const title = (document: DocumentRecord) => {
    try {
      return JSON.parse(document.notes || '{}').items?.[0]?.designation || kindTitle(archiveKind)
    } catch {
      return kindTitle(archiveKind)
    }
  }

  const beginLongPress = (document: DocumentRecord) => {
    suppressClick.current = false
    pressTimer.current = setTimeout(() => {
      suppressClick.current = true
      setMenu(document)
    }, LONG_PRESS_MS)
  }
  const editDocument = async (document: DocumentRecord) => {
    setEditBusy(true)
    try {
      const response = await fetch(`/api/documents/${document.id}`, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
      const data = await response.json().catch(() => ({}))
      if (response.ok) {
        const complete = (data.document || data) as DocumentRecord
        onEdit(editableKind(archiveKind), { ...document, ...complete })
      } else {
        onEdit(editableKind(archiveKind), document)
      }
    } catch {
      onEdit(editableKind(archiveKind), document)
    } finally {
      setEditBusy(false)
      setMenu(null)
    }
  }
  const cancelLongPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current)
    pressTimer.current = null
  }

  const toggleDocumentSelection = (documentId: number) => {
    setSelectionMode(true)
    setSelectedIds(previous => {
      const next = new Set(previous)
      if (next.has(documentId)) next.delete(documentId)
      else next.add(documentId)
      return next
    })
  }
  const cancelSelection = () => { setSelectionMode(false); setSelectedIds(new Set()); setBulkDeleteConfirmation(false) }
  const toggleSelectAll = () => {
    const selectableDocuments = visibleDocuments
    const selectableIds = selectableDocuments.map(document => document.id)
    const allSelected = selectableIds.length > 0 && selectableIds.every(id => selectedIds.has(id))
    setSelectedIds(previous => {
      const next = new Set(previous)
      for (const id of selectableIds) {
        if (allSelected) next.delete(id)
        else next.add(id)
      }
      return next
    })
    setSelectionMode(true)
  }
  const issueCreditNote = async () => {
    const target = cancelTarget
    if (!target || !cancelReason.trim() || cancelBusy) { showNotice('Saisis un motif pour annuler.'); return }
    setCancelBusy(true); setError('')
    try {
      const response = await fetch(`/api/documents/${target.id}/credit-note`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ invoice_id: target.id, reason: cancelReason.trim() }) })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Création de l’avoir impossible.')
      setCancelTarget(null); setCancelReason(''); setSelected(null); invalidateArchive(scope); setArchiveKind('avoir'); setScreen('list'); loaded.current = true; await load('', 'avoir', { force: true })
      showNotice(`Facture annulée. L’avoir ${payload.credit_note?.number || ''} a été créé.`, 'success')
    } catch (caught) { showNotice(caught instanceof Error ? caught.message : 'Création de l’avoir impossible.') }
    finally { setCancelBusy(false) }
  }

  const reverseCreditNote = async () => {
    const target = cancelTarget
    const reason = cancelReason.trim()
    if (!target || !reason || cancelBusy) { showNotice('Saisis un motif pour annuler.'); return }
    setCancelBusy(true); setError('')
    try {
      const response = await fetch(`/api/documents/${target.id}/credit-note-reversal`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ credit_note_id: target.id, reason }) })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Création de la facture d’annulation impossible.')
      setCancelTarget(null); setCancelReason(''); setSelected(null); invalidateArchive(scope); setArchiveKind('facture'); setScreen('list'); loaded.current = true; await load('', 'facture', { force: true })
      showNotice(`Avoir annulé. La facture ${payload.invoice?.number || ''} a été créée.`, 'success')
    } catch (caught) { showNotice(caught instanceof Error ? caught.message : 'Création de la facture d’annulation impossible.') }
    finally { setCancelBusy(false) }
  }

  const cancelDocument = async () => {
  const target = cancelTarget
  const reason = cancelReason.trim()
  if (!target || !reason || cancelBusy || !canPerform(staffRole || 'supervisor', 'cancel')) return
  setCancelBusy(true)
  try {
    const response = await fetch(`/api/documents/${target.id}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ reason, owner_telegram_id: target.owner_telegram_id }) })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(payload.error || 'Annulation impossible.')
    const markCancelled = (list: DocumentRecord[]) => list.map(item => item.id === target.id ? { ...item, statut: 'annule', cancellation_reason: reason } : item)
    setDocuments(markCancelled)
    updateArchive(scope, archiveKind, currentSearch.current, (current) => markCancelled(current as DocumentRecord[]))
    setCancelTarget(null); setCancelReason(''); setMenu(null); setError('')
  } catch (cause) { setError(cause instanceof Error ? cause.message : 'Annulation impossible.') }
  finally { setCancelBusy(false) }
  }

  const removeSelected = async () => {
    const targets = visibleDocuments.filter(document => selectedIds.has(document.id))
    if (!targets.length || removeGate.current.busy) return
    return removeGate.current.run(async () => {
      setDeleteBusy(true)
      const previousDocuments = documents
      const dropSelected = (list: DocumentRecord[]) => list.filter(document => !selectedIds.has(document.id))
      setDocuments(dropSelected)
      updateArchive(scope, archiveKind, currentSearch.current, (current) => dropSelected(current as DocumentRecord[]))
      try {
        const results = await Promise.all(targets.map(async target => {
          const response = await fetch(`/api/documents/${target.id}`, { method: 'DELETE', headers: { 'x-telegram-init-data': initData } })
          return { target, response }
        }))
        const failedIds = new Set(results.filter(result => !result.response.ok).map(result => result.target.id))
        if (failedIds.size) {
          setDocuments(previousDocuments.filter(document => !selectedIds.has(document.id) || failedIds.has(document.id)))
          setError(`${failedIds.size} suppression${failedIds.size > 1 ? 's ont' : ' a'} échoué${failedIds.size > 1 ? 's' : ''}. Les documents concernés restent dans la liste.`)
          setSelectedIds(failedIds)
          setSelectionMode(failedIds.size > 0)
        } else {
          setError('')
          setSelectedIds(new Set())
          setSelectionMode(false)
        }
        setBulkDeleteConfirmation(false)
      } catch {
        setDocuments(previousDocuments)
        setError('Impossible de supprimer les documents sélectionnés. Ils sont conservés dans la liste.')
        setSelectedIds(new Set(targets.map(document => document.id)))
        setSelectionMode(true)
      } finally {
        setDeleteBusy(false)
      }
    })
  }
  const remove = async () => {
    const target = confirmDelete
    if (!target || removeGate.current.busy) return
    return removeGate.current.run(async () => {
    setDeleteBusy(true)
    const previousDocuments = documents
    // Optimistic UI: hide the row immediately after confirmation. If the
    // authoritative request fails, restore the exact previous list.
    const dropTarget = (list: DocumentRecord[]) => list.filter(document => document.id !== target.id)
    setDocuments(dropTarget)
    updateArchive(scope, archiveKind, currentSearch.current, (current) => dropTarget(current as DocumentRecord[]))
    try {
      const response = await fetch(`/api/documents/${target.id}`, { method: 'DELETE', headers: { 'x-telegram-init-data': initData } })
      if (!response.ok) {
        setDocuments(previousDocuments)
        invalidateArchive(scope)
        setError(`Impossible de supprimer cette ${kindLabel(archiveKind)}.`)
        return
      }
      setConfirmDelete(null)
      setError('')
      // The authoritative DELETE already completed. Do not immediately fetch the
      // whole archive again: that caused a second visible loading phase after
      // every successful deletion. The local list is now synchronized.
    } catch {
      setDocuments(previousDocuments)
      setError(`Impossible de supprimer cette ${kindLabel(archiveKind)}.`)
    } finally {
      setDeleteBusy(false)
    }
    })
  }

  return <section className="invoice-page" aria-label="Devis et factures">
    {screen === 'hub' ? <>
      <div className="sheet-heading"><div><h2>Devis et Facture</h2></div></div>
      <div className="invoice-hub">
        <button className="action-card" onClick={() => onCreate('devis')}><span className="action-icon"><FilePlus2 size={20} /></span><span className="action-type">Document</span><strong>Créer un devis</strong></button>
        <button className="action-card" onClick={() => onCreate('facture')}><span className="action-icon"><FilePlus2 size={20} /></span><span className="action-type">Document</span><strong>Créer une facture</strong></button>
        <button className="action-card archive-action" onClick={() => openArchive('devis')}><span className="action-icon"><Archive size={20} /></span><span className="action-type">Archives</span><strong>Voir mes devis et factures</strong></button>
      </div>
    </> : <>
      <div className="sheet-heading"><div><h2>Mes {archiveKind === 'devis' ? 'devis' : archiveKind === 'facture' ? 'factures' : 'avoirs'}</h2></div></div>
      <div className="archive-switcher"><button className={archiveKind === 'devis' ? 'active' : ''} onClick={() => changeArchiveKind('devis')}>Mes devis</button><button className={archiveKind === 'facture' ? 'active' : ''} onClick={() => changeArchiveKind('facture')}>Mes factures</button><button className={archiveKind === 'avoir' ? 'active' : ''} onClick={() => changeArchiveKind('avoir')}>Mes avoirs</button></div>
      <div className="invoice-toolbar"><div className="invoice-search"><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Rechercher..." aria-label="Rechercher dans les devis et factures" /></div><div className="archive-bulk-controls">{selectionMode ? <><span>{selectedIds.size} sélectionné{selectedIds.size > 1 ? 's' : ''}</span><button type="button" onClick={toggleSelectAll}>{visibleDocuments.length > 0 && visibleDocuments.every(document => selectedIds.has(document.id)) ? 'Tout désélectionner' : 'Tout sélectionner'}</button><button type="button" onClick={cancelSelection}>Annuler</button><button type="button" className="danger-button" disabled={!selectedIds.size || deleteBusy} aria-label={`Annuler les ${selectedIds.size} sélectionnés`} onClick={() => { if (staffRole === 'admin') { setCancelTarget(visibleDocuments.find(item => selectedIds.has(item.id)) || null); setCancelReason('') } }}>{staffRole === 'admin' ? 'Annuler sélection' : 'Action non autorisée'}</button></> : <button type="button" onClick={() => setSelectionMode(true)}>Sélectionner des documents</button>}</div></div>
      <div className="invoice-list">{loading && !visibleDocuments.length ? <p className="empty-state" role="status"><span className="inline-spinner" aria-hidden="true" /> Chargement de vos {kindLabel(archiveKind)}…</p> : error && !visibleDocuments.length ? <p className="empty-state">Aucun document à afficher pour le moment.</p> : visibleDocuments.length ? <>{pageDocuments.map((document, rowIndex) => selectionMode ? <div className={`invoice-row invoice-row-selectable ${selectedIds.has(document.id) ? 'selected' : ''}`} key={document.id} onPointerDown={() => beginLongPress(document)} onPointerUp={cancelLongPress} onPointerCancel={cancelLongPress} onPointerLeave={cancelLongPress} onClick={event => { if (suppressClick.current) { suppressClick.current = false; return } if ((event.target as HTMLElement).closest('input[type="checkbox"]')) return; toggleDocumentSelection(document.id) }} onContextMenu={event => { event.preventDefault(); cancelLongPress() }}><input type="checkbox" aria-label={`Sélectionner ${document.numero}`} checked={selectedIds.has(document.id)} onChange={() => toggleDocumentSelection(document.id)} /><span className="invoice-row-number">{((currentPage - 1) * pageSize) + rowIndex + 1}</span><span className="invoice-row-icon"><FileText size={18} /></span><span className="invoice-row-text"><strong>{document.numero}</strong><small>{title(document)} · {document.montant.toLocaleString('fr-FR')} FCFA · {formatPublishedAt(document.created_at)}</small></span></div> : <button className={`invoice-row ${document.statut === 'annule' ? 'invoice-row-cancelled' : ''}`} key={document.id} onPointerDown={() => beginLongPress(document)} onPointerUp={cancelLongPress} onPointerCancel={cancelLongPress} onPointerLeave={cancelLongPress} onClick={() => { if (suppressClick.current) { suppressClick.current = false; return } setSelected(document) }} onContextMenu={event => { event.preventDefault(); cancelLongPress(); setMenu(document) }}><span className="invoice-row-number">{((currentPage - 1) * pageSize) + rowIndex + 1}</span><span className="invoice-row-icon"><FileText size={18} /></span><span className="invoice-row-text"><strong>{document.numero}</strong><small>{title(document)} · {document.montant.toLocaleString('fr-FR')} FCFA · {formatPublishedAt(document.created_at)}</small></span></button>)}</> : <p className="empty-state">{archiveKind === 'facture' ? 'Aucune facture générée.' : archiveKind === 'avoir' ? 'Aucun avoir généré.' : 'Aucun devis généré.'}</p>}</div>{pageCount > 1 && <nav className="invoice-pagination" aria-label={`Pagination des ${kindLabel(archiveKind)}`}><button type="button" disabled={currentPage === 1} onClick={() => setArchivePage(page => Math.max(1, page - 1))}>Précédent</button><span>Page {currentPage} / {pageCount}</span><button type="button" disabled={currentPage === pageCount} onClick={() => setArchivePage(page => Math.min(pageCount, page + 1))}>Suivant</button></nav>}
    </>}

    {selected && <div className="detail-backdrop" onMouseDown={() => setSelected(null)}><section className="detail-sheet" onMouseDown={event => event.stopPropagation()}><div className="sheet-heading"><div><h2>{selected.numero}</h2></div><button className="close-button" onClick={() => setSelected(null)} aria-label="Fermer"><X size={20} /></button></div><PdfViewer src={`/api/documents/${selected.id}/pdf`} title={selected.numero} initData={initData} downloadDisabled={selected.statut === 'annule'} watermarkText={selected.statut === 'annule' ? (selected.type_document === 'facture' || archiveKind === 'facture' ? 'ANNULÉE' : 'ANNULÉ') : undefined} /><div className="publication-meta" aria-label="Informations de publication"><span>Publié par : <strong>{publishedBy(selected, initData)}</strong></span><span>Le : <strong>{formatPublishedAt(selected.created_at)}</strong></span></div>{archiveKind === 'devis' && onCreateFromQuote && selected.statut !== 'annule' && <button className="primary-button invoice-from-quote" type="button" onClick={() => { onCreateFromQuote(selected); setSelected(null) }}>Générer la facture</button>}</section></div>}
    {menu && <div className="context-backdrop" onMouseDown={() => setMenu(null)}><section className="context-menu" onMouseDown={event => event.stopPropagation()}><p className="action-sheet-title">{menu.numero}</p>{menu.statut !== 'annule' && menu.type_document !== 'avoir' && <button disabled={editBusy} onClick={() => void editDocument(menu)}>{editBusy ? <><span className="inline-spinner" aria-hidden="true" /> Chargement…</> : <><Pencil size={17} /> Modifier</>}</button>}{menu.statut !== 'annule' && <button className="danger-action" disabled={staffRole !== 'admin'} onClick={() => { if (staffRole === 'admin') { setCancelTarget(menu); setCancelReason(''); setMenu(null) } }}>{menu.type_document === 'avoir' ? 'Annuler l’avoir' : 'Annuler le document'}</button>}</section></div>}

   {cancelTarget && <div className="detail-backdrop confirm-backdrop" onMouseDown={() => !cancelBusy && setCancelTarget(null)}><section className="confirm-sheet confirm-sheet-compact cancel-confirm-sheet" onMouseDown={event => event.stopPropagation()}><h2>{cancelTarget.type_document === 'avoir' ? 'Annuler l’avoir ?' : 'Annuler le document ?'}</h2><p><strong>{cancelTarget.numero}</strong></p><label className="cancel-reason-label" htmlFor="document-cancel-reason">Motif</label><textarea className="cancel-reason-input" id="document-cancel-reason" aria-label="Motif d’annulation" maxLength={250} value={cancelReason} onChange={event => setCancelReason(event.target.value)} /><div className="confirm-actions"><button type="button" className="secondary-button" disabled={cancelBusy} onClick={() => setCancelTarget(null)}>Retour</button><button type="button" className="danger-button" disabled={cancelBusy || !cancelReason.trim()} onClick={() => void (isInvoiceDocument(cancelTarget) ? issueCreditNote() : cancelTarget.type_document === 'avoir' ? reverseCreditNote() : cancelDocument())}>{cancelBusy ? 'Annulation…' : 'Valider l’annulation'}</button></div></section></div>}
    {error && <div className={`toast notification-surface invoice-floating-notice ${noticeKind}`} role={noticeKind === 'error' ? 'alert' : 'status'} aria-live={noticeKind === 'error' ? 'assertive' : 'polite'}>{error}</div>}
   </section>
}
