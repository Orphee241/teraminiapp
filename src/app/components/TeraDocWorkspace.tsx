'use client'

import React from 'react'
import { ArrowLeft, ChevronRight, FileText } from 'lucide-react'
import { TERADOC_DOCUMENT_TYPES, type TeraDocTemplateOption } from '../../modules/teradoc/document-catalog'
import TeraDocCenter from './TeraDocCenter'
import { NOTIFICATION_DISMISS_MS } from '../../lib/notification-constants'
import { readTeraDocSession, saveTeraDocSession } from '../../lib/teradoc-session'

type Props = { initData: string; onClose: () => void }
type View = 'catalog' | 'documents' | 'cv'
type CvDocument = { id: string; title: string; status: string; updated_at: string }
type DocumentCache = { documents: CvDocument[] }
type WorkspaceSession = { view: View; selectedDocumentId?: string; documentsPage: number; catalogPage: number }

export default function TeraDocWorkspace({ initData, onClose }: Props) {
  const [view, setView] = React.useState<View>('catalog')
  const [notice, setNotice] = React.useState('')
  const [documents, setDocuments] = React.useState<CvDocument[]>([])
  const [documentsBusy, setDocumentsBusy] = React.useState(false)
  const [selectedDocumentId, setSelectedDocumentId] = React.useState<string>()
  const [documentsPage, setDocumentsPage] = React.useState(1)
  const [catalogPage, setCatalogPage] = React.useState(1)
  const [documentRefreshKey, setDocumentRefreshKey] = React.useState(0)
  const [navigationReady, setNavigationReady] = React.useState(false)
  const [navigationOwner, setNavigationOwner] = React.useState('')
  const documentCache = React.useRef(new Map<string, DocumentCache>())
  const documentRequests = React.useRef(new Map<string, Promise<CvDocument[]>>())
  React.useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), NOTIFICATION_DISMISS_MS); return () => window.clearTimeout(timer) }, [notice])
  const documentsPerPage = 4
  const catalogItemsPerPage = 4

  React.useEffect(() => {
    setNavigationReady(false)
    const saved = readTeraDocSession<WorkspaceSession>(initData, 'workspace')
    if (saved && ['catalog', 'documents', 'cv'].includes(saved.view)) {
      setView(saved.view)
      setSelectedDocumentId(typeof saved.selectedDocumentId === 'string' ? saved.selectedDocumentId : undefined)
      setDocumentsPage(Number.isInteger(saved.documentsPage) && saved.documentsPage > 0 ? saved.documentsPage : 1)
      setCatalogPage(Number.isInteger(saved.catalogPage) && saved.catalogPage > 0 ? saved.catalogPage : 1)
    } else {
      setView('catalog')
      setSelectedDocumentId(undefined)
      setDocumentsPage(1)
      setCatalogPage(1)
    }
    setNavigationOwner(initData)
    setNavigationReady(true)
  }, [initData])

  React.useEffect(() => {
    if (!navigationReady || navigationOwner !== initData) return
    saveTeraDocSession(initData, 'workspace', { view, selectedDocumentId, documentsPage, catalogPage })
  }, [navigationReady, navigationOwner, initData, view, selectedDocumentId, documentsPage, catalogPage])

  const open = (option: TeraDocTemplateOption) => {
    if (!option.available) {
      setNotice('Ce modèle sera bientôt disponible dans TeraDoc.')
      return
    }
    if (option.documentType === 'cv') { documentCache.current.delete(initData); setSelectedDocumentId(undefined); setView('cv') }
  }

  const showDocuments = () => {
    setView('documents')
    setDocumentsPage(1)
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

  if (!navigationReady) return <section className="teradoc-workspace teradoc-session-restoring" aria-label="TeraDoc" aria-busy="true"><span className="secure-loading-spinner" aria-label="Restauration de TeraDoc" /></section>
  if (view === 'cv') return <TeraDocCenter initData={initData} documentId={selectedDocumentId} onDocumentSaved={id => setSelectedDocumentId(id)} onClose={() => setView('catalog')} />

  const pageCount = Math.max(1, Math.ceil(documents.length / documentsPerPage))
  const pageStart = (documentsPage - 1) * documentsPerPage
  const pageDocuments = documents.slice(pageStart, pageStart + documentsPerPage)
  const catalogPageCount = Math.max(1, Math.ceil(TERADOC_DOCUMENT_TYPES.length / catalogItemsPerPage))
  const catalogStart = (catalogPage - 1) * catalogItemsPerPage
  const catalogOptions = TERADOC_DOCUMENT_TYPES.slice(catalogStart, catalogStart + catalogItemsPerPage)

  return <section className="teradoc-workspace" aria-label="TeraDoc">
    <button type="button" className="back-link" onClick={onClose}><ArrowLeft size={17} /> Retour aux services</button>
    <div className="teradoc-heading">
      <div><p className="eyebrow accent">TERADOC</p><h2 className="section-title">Mes Documents</h2><p className="lead compact">Créez un document professionnel en quelques étapes, directement dans Telegram.</p></div>
      <span className="teradoc-mark"><FileText size={22} /></span>
    </div>
    <div className="teradoc-workspace-actions" aria-label="Actions TeraDoc">
      <button type="button" className={`teradoc-workspace-action ${view === 'documents' ? 'is-active' : ''}`} onClick={showDocuments}><FileText size={18} /><span><strong>Mes documents</strong><small>Vos brouillons et versions enregistrées</small></span><ChevronRight size={17} /></button>
    </div>
    {view === 'documents' ? <div className="teradoc-document-archive" aria-label="Mes documents">
      {documentsBusy ? <p className="teradoc-document-archive-loading teradoc-loading-center" role="status" aria-live="polite" aria-busy="true"><span className="inline-spinner" aria-hidden="true" /><span>Chargement des documents</span></p> : documents.length === 0 ? <p role="status">Aucun CV enregistré.</p> : <>
        <div className="teradoc-document-group" role="group" aria-label={`Documents ${pageStart + 1} à ${Math.min(pageStart + documentsPerPage, documents.length)}`}>
          {pageDocuments.map(document => <button type="button" key={document.id} className="teradoc-document-row" onClick={() => { documentCache.current.delete(initData); setSelectedDocumentId(document.id); setView('cv') }}>
            <span className="teradoc-document-icon"><FileText size={19} /></span><span className="teradoc-document-copy"><strong>{document.title || 'CV sans nom'}</strong><small>{document.status === 'GENERATED' ? 'Généré' : 'Brouillon'} · {new Date(document.updated_at).toLocaleDateString('fr-FR')}</small></span><ChevronRight size={19} />
          </button>)}
        </div>
        {pageCount > 1 && <nav className="teradoc-pagination" aria-label="Pagination des documents"><button type="button" aria-label="Page précédente" onClick={() => setDocumentsPage(page => Math.max(1, page - 1))} disabled={documentsPage === 1}>Précédente</button><span aria-live="polite">Page {documentsPage} sur {pageCount}</span><button type="button" aria-label="Page suivante" onClick={() => setDocumentsPage(page => Math.min(pageCount, page + 1))} disabled={documentsPage === pageCount}>Suivante</button></nav>}
      </>}
    </div> : <><div className="teradoc-catalog-heading"><div><strong>Choisissez un document</strong><small>Les modèles juridiques sont à relire et à adapter.</small></div></div>
    <div className="teradoc-document-grid" role="group" aria-label={`Modèles ${catalogStart + 1} à ${Math.min(catalogStart + catalogItemsPerPage, TERADOC_DOCUMENT_TYPES.length)}`}>
      {catalogOptions.map(option => <button type="button" key={option.id} className={`teradoc-document-card ${option.available ? '' : 'is-disabled'}`} onClick={() => open(option)} aria-disabled={!option.available}>
        <span className="teradoc-document-icon"><FileText size={19} /></span>
        <span className="teradoc-document-copy"><strong>{option.name}</strong><small>{option.description}</small>{option.legalNotice && <em>Modèle à relire</em>}</span>
        <span className="teradoc-document-status">{option.available ? <ChevronRight size={19} /> : <small>Bientôt</small>}</span>
      </button>)}
    </div>
    {catalogPageCount > 1 && <nav className="teradoc-pagination" aria-label="Pagination des modèles"><button type="button" aria-label="Page précédente" onClick={() => setCatalogPage(page => Math.max(1, page - 1))} disabled={catalogPage === 1}>Précédente</button><span aria-live="polite">Page {catalogPage} sur {catalogPageCount}</span><button type="button" aria-label="Page suivante" onClick={() => setCatalogPage(page => Math.min(catalogPageCount, page + 1))} disabled={catalogPage === catalogPageCount}>Suivante</button></nav>}
    </>}
    {notice && <p className="teradoc-inline-notice notification-surface" role="status">{notice}</p>}
  </section>
}
