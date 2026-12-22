'use client'

import React from 'react'
import { ArrowLeft, CheckSquare, ChevronRight, FileText, Square, Trash2, X } from 'lucide-react'
import { TERADOC_DOCUMENT_TYPES, type TeradocTemplateOption } from '../../modules/teradoc/document-catalog'
import TeradocCenter from './TeradocCenter'
import LettersCenter from './LettersCenter'
import { NOTIFICATION_DISMISS_MS } from '../../lib/notification-constants'
import { LONG_PRESS_MS } from '../../lib/gestures'
import { readTeradocSession, saveTeradocSession } from '../../lib/teradoc-session'

type Props = { initData: string; onClose: () => void; onBackHandlerChange?: (handler: (() => boolean) | null) => void }
type View = 'catalog' | 'documents' | 'cv' | 'letters'
type CvDocument = { id: string; title: string; status: string; updated_at: string; document_type?: string; template_id?: string }
type DocumentCache = { documents: CvDocument[] }
type WorkspaceSession = { view: View; selectedDocumentId?: string; documentsPage: number; catalogPage: number; previousView?: View }

export default function TeradocWorkspace({ initData, onClose, onBackHandlerChange }: Props) {
  const [view, setView] = React.useState<View>('catalog')
  const [notice, setNotice] = React.useState('')
  const [documents, setDocuments] = React.useState<CvDocument[]>([])
  const [documentsBusy, setDocumentsBusy] = React.useState(false)
  const [selectedDocumentIds, setSelectedDocumentIds] = React.useState<Set<string>>(() => new Set())
  const [selectionMode, setSelectionMode] = React.useState(false)
  const [deleteConfirmationIds, setDeleteConfirmationIds] = React.useState<string[]>([])
  const [deleteBusy, setDeleteBusy] = React.useState(false)
  const [selectedDocumentId, setSelectedDocumentId] = React.useState<string>()
  const [previousView, setPreviousView] = React.useState<View>('catalog')
  const childBackHandlerRef = React.useRef<(() => boolean) | null>(null)
  const registerChildBackHandler = React.useCallback((handler: (() => boolean) | null) => { childBackHandlerRef.current = handler }, [])
  const [documentsPage, setDocumentsPage] = React.useState(1)
  const [catalogPage, setCatalogPage] = React.useState(1)
  const [documentRefreshKey, setDocumentRefreshKey] = React.useState(0)
  const [navigationReady, setNavigationReady] = React.useState(false)
  const [navigationOwner, setNavigationOwner] = React.useState('')
  const documentCache = React.useRef(new Map<string, DocumentCache>())
  const documentRequests = React.useRef(new Map<string, Promise<CvDocument[]>>())
  const pressTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const suppressDocumentClick = React.useRef(false)
  React.useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), NOTIFICATION_DISMISS_MS); return () => window.clearTimeout(timer) }, [notice])
  const documentsPerPage = 4
  const catalogItemsPerPage = 4

  React.useEffect(() => {
    setNavigationReady(false)
    const saved = readTeradocSession<WorkspaceSession>(initData, 'workspace')
    if (saved && ['catalog', 'documents', 'cv', 'letters'].includes(saved.view)) {
      setView(saved.view)
      setSelectedDocumentId(typeof saved.selectedDocumentId === 'string' ? saved.selectedDocumentId : undefined)
      setDocumentsPage(Number.isInteger(saved.documentsPage) && saved.documentsPage > 0 ? saved.documentsPage : 1)
      setCatalogPage(Number.isInteger(saved.catalogPage) && saved.catalogPage > 0 ? saved.catalogPage : 1)
      setPreviousView(saved.view === 'catalog' && saved.previousView && ['catalog', 'documents', 'cv', 'letters'].includes(saved.previousView) ? saved.previousView : 'catalog')
    } else {
      setView('catalog')
      setPreviousView('catalog')
      setSelectedDocumentId(undefined)
      setDocumentsPage(1)
      setCatalogPage(1)
    }
    setNavigationOwner(initData)
    setNavigationReady(true)
  }, [initData])

  React.useEffect(() => () => { if (pressTimer.current) clearTimeout(pressTimer.current) }, [])

  const returnToCatalog = React.useCallback(() => {
    setView('catalog')
    setSelectionMode(false)
    setSelectedDocumentIds(new Set())
    setDeleteConfirmationIds([])
  }, [])
  // Retour : une seule étape à la fois, dans l'ordre inverse du parcours réel.
  //   1. Si l'écran enfant (lettres) a une étape à remonter (éditeur → modèles), c'est lui qui agit.
  //   2. Sinon on revient à la page d'où l'on vient :
  //      « Mes documents » → catalogue Teradoc ; CV/lettres ouverts depuis « Mes documents » → « Mes documents » ;
  //      CV/lettres ouverts depuis le catalogue → catalogue.
  //   3. Sur le catalogue, on laisse le parent fermer Teradoc vers Services.
  const goBack = React.useCallback(() => {
    if (childBackHandlerRef.current?.()) return true
    if (view === 'catalog') return false
    if (view === 'documents') { returnToCatalog(); return true }
    if (previousView === 'documents') {
      setView('documents')
      setSelectedDocumentId(undefined)
      setDocumentRefreshKey(value => value + 1)
      return true
    }
    returnToCatalog()
    return true
  }, [view, previousView, returnToCatalog])
  React.useEffect(() => {
    onBackHandlerChange?.(goBack)
    return () => onBackHandlerChange?.(null)
  }, [goBack, onBackHandlerChange])

  const goTo = (next: View) => {
    if (next === view) return
    setPreviousView(view)
    setView(next)
  }

  React.useEffect(() => {
    if (!navigationReady || navigationOwner !== initData) return
    saveTeradocSession(initData, 'workspace', { view, selectedDocumentId, documentsPage, catalogPage, previousView })
  }, [navigationReady, navigationOwner, initData, view, selectedDocumentId, documentsPage, catalogPage, previousView])

  const open = (option: TeradocTemplateOption) => {
    if (!option.available) {
      setNotice('Ce modèle sera bientôt disponible dans Teradoc.')
      return
    }
    if (option.documentType === 'cv') { documentCache.current.delete(initData); setSelectedDocumentId(undefined); goTo('cv') }
    if (option.documentType === 'letter') { documentCache.current.delete(initData); setSelectedDocumentId(undefined); goTo('letters') }
  }

  const showDocuments = () => {
    goTo('documents')
    setDocumentsPage(1)
    setSelectionMode(false)
    setSelectedDocumentIds(new Set())
    setDeleteConfirmationIds([])
    setDocumentRefreshKey(value => value + 1)
  }

  React.useEffect(() => {
    if (!navigationReady || view !== 'documents') return
    let active = true
    const cached = documentCache.current.get(initData)
    if (cached) { setDocuments(cached.documents); setDocumentsBusy(false); return }
    setDocumentsBusy(true)
    const existingRequest = documentRequests.current.get(initData)
    const request = existingRequest || fetch('/api/teradoc/cv', { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Impossible de charger vos CV.')))
      .then(data => {
        const nextDocuments = Array.isArray(data.documents) ? data.documents as CvDocument[] : []
        documentCache.current.set(initData, { documents: nextDocuments })
        return nextDocuments
      })
    if (!existingRequest) documentRequests.current.set(initData, request)
    void request
      .then(nextDocuments => { if (active) setDocuments(nextDocuments) })
      .catch(error => { if (active) setNotice(error instanceof Error ? error.message : 'Impossible de charger vos CV.') })
      .finally(() => { if (documentRequests.current.get(initData) === request) documentRequests.current.delete(initData); if (active) setDocumentsBusy(false) })
    return () => { active = false }
  }, [navigationReady, view, initData, documentRefreshKey])

  if (!navigationReady) return <section className="teradoc-workspace teradoc-session-restoring teradoc-loading-screen" aria-label="Teradoc" role="status" aria-live="polite" aria-busy="true"><span className="secure-loading-spinner" aria-label="Restauration de Teradoc" /></section>
  // Sortie d'un éditeur (bouton interne) : une seule étape, vers la page d'où l'utilisateur vient.
  const leaveEditor = (refreshDocuments: boolean) => {
    if (refreshDocuments) documentCache.current.delete(initData)
    setSelectedDocumentId(undefined)
    if (previousView === 'documents') { setView('documents'); setDocumentRefreshKey(value => value + 1) }
    else returnToCatalog()
  }
  if (view === 'cv') return <TeradocCenter initData={initData} documentId={selectedDocumentId} onDocumentSaved={id => setSelectedDocumentId(id)} onClose={() => leaveEditor(false)} />
  if (view === 'letters') return <LettersCenter initData={initData} letterId={selectedDocumentId} onLetterSaved={id => setSelectedDocumentId(id)} onBackHandlerChange={registerChildBackHandler} onClose={() => leaveEditor(true)} />

  const pageCount = Math.max(1, Math.ceil(documents.length / documentsPerPage))
  const currentDocumentsPage = Math.min(documentsPage, pageCount)
  const pageStart = (currentDocumentsPage - 1) * documentsPerPage
  const pageDocuments = documents.slice(pageStart, pageStart + documentsPerPage)
  const allDocumentsSelected = documents.length > 0 && documents.every(document => selectedDocumentIds.has(document.id))
  const confirmedDocuments = deleteConfirmationIds.map(id => documents.find(document => document.id === id)).filter((document): document is CvDocument => Boolean(document))

  const toggleDocumentSelection = (id: string) => {
    setSelectedDocumentIds(previous => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const beginDocumentLongPress = (document: CvDocument) => {
    suppressDocumentClick.current = false
    if (pressTimer.current) clearTimeout(pressTimer.current)
    pressTimer.current = setTimeout(() => {
      pressTimer.current = null
      suppressDocumentClick.current = true
      setDeleteConfirmationIds([document.id])
    }, LONG_PRESS_MS)
  }
  const cancelDocumentLongPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current)
    pressTimer.current = null
  }
  const cancelDeleteConfirmation = () => {
    if (deleteBusy) return
    suppressDocumentClick.current = false
    setDeleteConfirmationIds([])
  }
  const deleteConfirmedDocuments = async () => {
    const ids = deleteConfirmationIds
    if (!ids.length || deleteBusy) return
    setDeleteBusy(true)
    try {
      const response = await fetch('/api/teradoc/cv', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData },
        body: JSON.stringify({ ids }),
      })
      const payload = await response.json().catch(() => ({})) as { deletedIds?: unknown; error?: string }
      const deletedIds = Array.isArray(payload.deletedIds) ? payload.deletedIds.filter((id): id is string => typeof id === 'string' && ids.includes(id)) : response.ok ? ids : []
      if (deletedIds.length) {
        const deleted = new Set(deletedIds)
        setDocuments(previous => previous.filter(document => !deleted.has(document.id)))
        setSelectedDocumentIds(previous => {
          const next = new Set(previous)
          deletedIds.forEach(id => next.delete(id))
          return next
        })
        documentCache.current.delete(initData)
      }
      const failedIds = ids.filter(id => !deletedIds.includes(id))
      if (!response.ok || failedIds.length) {
        setNotice(payload.error || 'Certains documents n’ont pas pu être supprimés.')
        setSelectedDocumentIds(new Set(failedIds))
        setSelectionMode(failedIds.length > 0)
      } else {
        setNotice(deletedIds.length === 1 ? 'Document supprimé.' : `${deletedIds.length} documents supprimés.`)
        setSelectedDocumentIds(new Set())
        setSelectionMode(false)
      }
      setDeleteConfirmationIds([])
    } catch {
      setNotice('Impossible de supprimer les documents sélectionnés. Ils sont conservés dans la liste.')
      setSelectedDocumentIds(new Set(ids))
      setSelectionMode(ids.length > 1)
      setDeleteConfirmationIds([])
    } finally { setDeleteBusy(false) }
  }
  const catalogPageCount = Math.max(1, Math.ceil(TERADOC_DOCUMENT_TYPES.length / catalogItemsPerPage))
  const catalogStart = (catalogPage - 1) * catalogItemsPerPage
  const catalogOptions = TERADOC_DOCUMENT_TYPES.slice(catalogStart, catalogStart + catalogItemsPerPage)

  return <section className="teradoc-workspace" aria-label="Teradoc">
    <button type="button" className="back-link" onClick={() => { if (!goBack()) onClose() }}><ArrowLeft size={17} /> {view === 'documents' ? 'Retour à Teradoc' : 'Retour aux services'}</button>
    <div className="teradoc-heading">
      <div><h2 className="section-title">Teradoc</h2></div>
      <span className="teradoc-mark"><FileText size={22} /></span>
    </div>
    {view === 'catalog' && <div className="teradoc-workspace-actions" aria-label="Actions Teradoc">
      <button type="button" className="teradoc-workspace-action" onClick={showDocuments}><FileText size={18} /><span><strong>Mes documents</strong><small>Vos documents enregistrés</small></span><ChevronRight size={17} /></button>
    </div>}
    {view === 'documents' ? <div className="teradoc-document-archive" aria-label="Mes documents">
      {documentsBusy ? <div className="teradoc-document-archive-loading teradoc-loading-screen" role="status" aria-live="polite" aria-busy="true"><span className="secure-loading-spinner" aria-label="Chargement des documents" /></div> : documents.length === 0 ? <p className="teradoc-document-archive-empty" role="status">Aucun document enregistré.</p> : <>
        <div className="teradoc-archive-toolbar" aria-label="Sélection des documents">
          {selectionMode ? <>
            <span aria-live="polite">{selectedDocumentIds.size} sélectionné{selectedDocumentIds.size === 1 ? '' : 's'}</span>
            <button type="button" onClick={() => setSelectedDocumentIds(allDocumentsSelected ? new Set() : new Set(documents.map(document => document.id)))}>{allDocumentsSelected ? 'Tout désélectionner' : 'Tout sélectionner'}</button>
            <button type="button" onClick={() => { setSelectionMode(false); setSelectedDocumentIds(new Set()) }}>Annuler</button>
            <button type="button" className="teradoc-delete-button" aria-label={`Supprimer les ${selectedDocumentIds.size} sélectionnés`} disabled={!selectedDocumentIds.size} onClick={() => setDeleteConfirmationIds(Array.from(selectedDocumentIds))}><Trash2 size={15} /> Supprimer</button>
          </> : <button type="button" onClick={() => { setSelectionMode(true); setSelectedDocumentIds(new Set()) }}><CheckSquare size={15} /> Sélectionner des documents</button>}
        </div>
        <div className="teradoc-document-group" role="group" aria-label={`Documents ${pageStart + 1} à ${Math.min(pageStart + documentsPerPage, documents.length)}`}>
          {pageDocuments.map(document => selectionMode ? <label key={document.id} className={`teradoc-document-row teradoc-document-row-selectable ${selectedDocumentIds.has(document.id) ? 'selected' : ''}`}>
            <input type="checkbox" aria-label={`Sélectionner ${document.title || 'CV sans nom'}`} checked={selectedDocumentIds.has(document.id)} onChange={() => toggleDocumentSelection(document.id)} />
            <span className="teradoc-document-icon"><FileText size={19} /></span><span className="teradoc-document-copy"><strong>{document.title || (document.document_type === 'letter' ? 'Lettre sans titre' : 'CV sans nom')}</strong><small>Généré · {new Date(document.updated_at).toLocaleDateString('fr-FR')}</small></span>
          </label> : <button type="button" key={document.id} className="teradoc-document-row" onPointerDown={() => beginDocumentLongPress(document)} onPointerUp={cancelDocumentLongPress} onPointerCancel={cancelDocumentLongPress} onPointerLeave={cancelDocumentLongPress} onContextMenu={event => { event.preventDefault(); cancelDocumentLongPress(); suppressDocumentClick.current = true; setDeleteConfirmationIds([document.id]) }} onClick={() => {
            if (suppressDocumentClick.current) { suppressDocumentClick.current = false; return }
            documentCache.current.delete(initData); setSelectedDocumentId(document.id); goTo(document.document_type === 'letter' ? 'letters' : 'cv')
          }}>
            <span className="teradoc-document-icon"><FileText size={19} /></span><span className="teradoc-document-copy"><strong>{document.title || (document.document_type === 'letter' ? 'Lettre sans titre' : 'CV sans nom')}</strong><small>Généré · {new Date(document.updated_at).toLocaleDateString('fr-FR')}</small></span>{!selectionMode && <ChevronRight size={19} />}
          </button>)}
        </div>
        {pageCount > 1 && <nav className="teradoc-pagination" aria-label="Pagination des documents"><button type="button" aria-label="Page précédente" onClick={() => setDocumentsPage(page => Math.max(1, page - 1))} disabled={currentDocumentsPage === 1}>Précédente</button><span aria-live="polite">Page {currentDocumentsPage} sur {pageCount}</span><button type="button" aria-label="Page suivante" onClick={() => setDocumentsPage(page => Math.min(pageCount, page + 1))} disabled={currentDocumentsPage === pageCount}>Suivante</button></nav>}
      </>}
    </div> : <><div className="teradoc-catalog-heading"><div><strong>Choisissez un document</strong></div></div>
    <div className="teradoc-document-grid" role="group" aria-label={`Modèles ${catalogStart + 1} à ${Math.min(catalogStart + catalogItemsPerPage, TERADOC_DOCUMENT_TYPES.length)}`}>
      {catalogOptions.map(option => <button type="button" key={option.id} className={`teradoc-document-card ${option.available ? '' : 'is-disabled'}`} onClick={() => open(option)} aria-disabled={!option.available}>
        <span className="teradoc-document-icon"><FileText size={19} /></span>
        <span className="teradoc-document-copy"><strong>{option.name}</strong><small>{option.description}</small>{option.legalNotice && <em>Modèle à relire</em>}</span>
        <span className="teradoc-document-status">{option.available ? <ChevronRight size={19} /> : <small>Bientôt</small>}</span>
      </button>)}
    </div>
    {catalogPageCount > 1 && <nav className="teradoc-pagination" aria-label="Pagination des modèles"><button type="button" aria-label="Page précédente" onClick={() => setCatalogPage(page => Math.max(1, page - 1))} disabled={catalogPage === 1}>Précédente</button><span aria-live="polite">Page {catalogPage} sur {catalogPageCount}</span><button type="button" aria-label="Page suivante" onClick={() => setCatalogPage(page => Math.min(catalogPageCount, page + 1))} disabled={catalogPage === catalogPageCount}>Suivante</button></nav>}
    </>}
    {deleteConfirmationIds.length > 0 && <div className="detail-backdrop confirm-backdrop" onMouseDown={cancelDeleteConfirmation}><section className="confirm-sheet confirm-sheet-compact" role="dialog" aria-modal="true" aria-labelledby="teradoc-delete-title" aria-label={deleteConfirmationIds.length === 1 ? 'Supprimer ce document' : `Supprimer ${deleteConfirmationIds.length} documents`} onMouseDown={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') cancelDeleteConfirmation() }} tabIndex={-1}><button type="button" className="teradoc-delete-close" aria-label="Fermer" disabled={deleteBusy} onClick={cancelDeleteConfirmation}><X size={18} /></button><h2 id="teradoc-delete-title">{deleteConfirmationIds.length === 1 ? (confirmedDocuments[0]?.document_type === 'letter' ? 'Supprimer cette lettre ?' : 'Supprimer ce CV ?') : `Supprimer ${deleteConfirmationIds.length} document${deleteConfirmationIds.length > 1 ? 's' : ''} ?`}</h2><p>{deleteConfirmationIds.length === 1 ? <>Cette suppression est définitive : <strong>{confirmedDocuments[0]?.title || 'Document sans nom'}</strong> sera retiré de vos documents.</> : <>Cette suppression est définitive pour les {deleteConfirmationIds.length} documents sélectionnés.</>}</p>{deleteConfirmationIds.length > 1 && <ul className="teradoc-delete-preview">{confirmedDocuments.slice(0, 4).map(document => <li key={document.id}>{document.title || 'CV sans nom'}</li>)}{confirmedDocuments.length > 4 && <li>et {confirmedDocuments.length - 4} autres…</li>}</ul>}<div className="confirm-actions"><button type="button" className="secondary-button" disabled={deleteBusy} onClick={cancelDeleteConfirmation}>Garder</button><button type="button" className="danger-button" disabled={deleteBusy} onClick={() => void deleteConfirmedDocuments()}>{deleteBusy ? 'Suppression…' : 'Confirmer la suppression'}</button></div></section></div>}
    {notice && <div className="toast notification-surface" role="status" aria-live="polite">{notice}</div>}
  </section>
}
