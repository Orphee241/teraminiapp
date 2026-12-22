'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Download, Maximize2, Minimize2 } from 'lucide-react'
import { pickPdfFile, savePdf } from '../../lib/document-download'
import type { TelegramWindow } from '../../lib/telegram-window'

let workerConfigured = false
const pdfPromiseCache = new Map<string, Promise<any>>()
const PDF_CACHE_LIMIT = 8

export default function PdfViewer({ src, title, initData, downloadSrc = src, downloadDisabled = false, watermarkText, pdfData, hideDownload = false, mobileAction, pageBleed = false }: { src: string; title: string; initData: string; downloadSrc?: string; downloadDisabled?: boolean; watermarkText?: string; pdfData?: Uint8Array; hideDownload?: boolean; mobileAction?: ReactNode; pageBleed?: boolean }) {
  const mountCacheRef = useRef<Map<string, Promise<any>>>(new Map())
  const viewerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [page, setPage] = useState(1)
  const [pageCount, setPageCount] = useState(1)
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState('')
  const webApp = typeof window !== 'undefined' ? (window as Window & { Telegram?: { WebApp?: Pick<TelegramWindow, 'downloadFile' | 'isVersionAtLeast'> } }).Telegram?.WebApp : undefined

  const downloadPdf = async () => {
    setDownloading(true)
    setDownloadError('')
    try {
      if (webApp?.downloadFile && downloadSrc.startsWith('/api/documents/')) {
        const target = new URL(downloadSrc, window.location.origin)
        const tokenResponse = await fetch(`/api/documents/${encodeURIComponent(target.pathname.split('/').at(-2) || '')}/pdf`, {
          method: 'POST',
          headers: { 'x-telegram-init-data': initData },
          cache: 'no-store',
        })
        if (!tokenResponse.ok) throw new Error(`Téléchargement indisponible (${tokenResponse.status})`)
        const { url } = await tokenResponse.json()
        const signed = new URL(url)
        if (signed.protocol !== 'https:') throw new Error('Le lien de téléchargement sécurisé est indisponible.')
        webApp.downloadFile({ url: signed.toString(), file_name: `${title.replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '') || 'document'}.pdf` })
        return
      }
      const filename = `${title.replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '') || 'document'}.pdf`
      const handle = await pickPdfFile(filename)
      const response = await fetch(downloadSrc, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
      if (!response.ok) throw new Error(`Téléchargement indisponible (${response.status})`)
      const bytes = await response.arrayBuffer()
      if (!bytes.byteLength) throw new Error('Le PDF reçu est vide.')
      await savePdf(bytes, filename, handle)
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === 'AbortError') return
      setDownloadError(reason instanceof Error ? reason.message : 'Impossible de télécharger ce document.')
    } finally {
      setDownloading(false)
    }
  }

  useEffect(() => {
    let cancelled = false

    const render = async () => {
      const canvas = canvasRef.current
      const container = viewerRef.current
      if (!canvas || !container) return
      const context = canvas.getContext('2d')
      if (!context) return
      setState('loading')
      setError('')
      context.clearRect(0, 0, canvas.width, canvas.height)
      const cacheKey = `${src}\u0000${initData}`
      // Les documents réels peuvent changer d'état (annulation, modification) :
      // ils restent en cache seulement pour la durée de vie de ce montage.
      // Les aperçus fournis directement (pdfData : lettres et CV TeraDoc) ne sont jamais mis
      // en cache par clé : leur clé est un compteur local qui recommence à 0 à chaque montage,
      // et un cache global servirait alors le PDF d'un autre document (ancien modèle).
      const cacheable = !src.startsWith('/api/documents/') && !pdfData
      try {
        let pdfPromise = cacheable ? (pdfPromiseCache.get(cacheKey) || null) : (mountCacheRef.current.get(cacheKey) || null)
        if (!pdfPromise) {
          pdfPromise = (async () => {
            const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs')
            if (!workerConfigured) {
              pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
              workerConfigured = true
            }
            const bytes = pdfData ? new Uint8Array(pdfData) : await (async () => {
              const response = await fetch(src, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
              if (!response.ok) throw new Error(`PDF indisponible (${response.status})`)
              const received = await response.arrayBuffer()
              if (!received.byteLength) throw new Error('Le PDF reçu est vide.')
              return new Uint8Array(received)
            })()
            return pdfjsLib.getDocument({ data: bytes }).promise
          })()
          if (cacheable) pdfPromiseCache.set(cacheKey, pdfPromise)
          else mountCacheRef.current.set(cacheKey, pdfPromise)
          while (pdfPromiseCache.size > PDF_CACHE_LIMIT) {
            const oldestKey = pdfPromiseCache.keys().next().value
            if (oldestKey) pdfPromiseCache.delete(oldestKey)
            else break
          }
        }
        const pdf = await pdfPromise
        if (cancelled) return
        const totalPages = Math.max(1, Number(pdf.numPages) || 1)
        setPageCount(totalPages)
        const safePage = Math.min(page, totalPages)
        if (safePage !== page) {
          setPage(safePage)
          return
        }
        const pageData = await pdf.getPage(safePage)
        const baseViewport = pageData.getViewport({ scale: 1 })
        const availableWidth = Math.max(280, container.clientWidth - (pageBleed ? 0 : 24))
        const cssScale = availableWidth / baseViewport.width
        // Keep the PDF sharp on Retina/high-density screens. The canvas backing
        // store is larger than its CSS size, so text does not look pixelated.
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 3)
        const renderViewport = pageData.getViewport({ scale: cssScale * pixelRatio })
        const cssViewport = pageData.getViewport({ scale: cssScale })
        canvas.width = Math.ceil(renderViewport.width)
        canvas.height = Math.ceil(renderViewport.height)
        canvas.style.width = `${Math.ceil(cssViewport.width)}px`
        canvas.style.height = `${Math.ceil(cssViewport.height)}px`
        await pageData.render({ canvasContext: context, viewport: renderViewport }).promise
        if (!cancelled) setState('ready')
      } catch (reason) {
        if (cacheable) pdfPromiseCache.delete(cacheKey)
        else mountCacheRef.current.delete(cacheKey)
        if (!cancelled) {
          setState('error')
          setError(reason instanceof Error ? reason.message : 'Impossible de prévisualiser ce document.')
        }
      }
    }

    void render()
    return () => { cancelled = true }
  }, [src, initData, expanded, page, pdfData, pageBleed])

  const goToPage = (nextPage: number) => {
    setPage(Math.max(1, Math.min(pageCount, nextPage)))
  }

  return <div className={`pdf-viewer-shell${expanded ? ' pdf-viewer-shell-expanded' : ''}`}>
    <div ref={viewerRef} className={`pdf-viewer${pageBleed ? ' pdf-viewer-bleed' : ''}${expanded ? ' pdf-viewer-expanded' : ''}`} aria-label={title} aria-busy={state === 'loading'}>
      <div className="pdf-toolbar" role="navigation" aria-label="Navigation des pages PDF">
        <button type="button" onClick={() => goToPage(page - 1)} disabled={page <= 1 || state === 'loading'} aria-label="Page précédente">‹</button>
        <span aria-live="polite">Page {page} / {pageCount}</span>
        <button type="button" onClick={() => goToPage(page + 1)} disabled={page >= pageCount || state === 'loading'} aria-label="Page suivante">›</button>
      </div>
      {watermarkText && <span className="cancelled-watermark pdf-cancelled-watermark" aria-label="Document annulé">{watermarkText}</span>}
      {state === 'loading' && <div className="pdf-loading" role="status" aria-live="polite"><span className="pdf-spinner" aria-hidden="true" /><span className="pdf-loading-label">Chargement de l’aperçu…</span></div>}
      {state === 'error' && <p className="pdf-status pdf-error">{error}</p>}
      {downloadError && <p className="pdf-status pdf-error" role="status">{downloadError}</p>}
      <canvas ref={canvasRef} />
    </div>
    {mobileAction && <div className="pdf-mobile-action">{mobileAction}</div>}
    <div className={`pdf-actions${expanded ? ' pdf-actions-expanded' : ''}`}>
      {!hideDownload && <button className="pdf-download" type="button" onClick={() => void downloadPdf()} disabled={downloadDisabled || downloading || state === 'loading'} aria-label={downloadDisabled ? 'Téléchargement désactivé pour ce document annulé' : downloading ? 'Téléchargement en cours' : 'Télécharger le document'} title={downloadDisabled ? 'Document annulé' : downloading ? 'Téléchargement…' : 'Télécharger'}>
        <Download size={18} />
      </button>}
      <button className="pdf-fullscreen" type="button" onClick={() => setExpanded(value => !value)} aria-label={expanded ? 'Réduire l’aperçu' : 'Afficher le PDF en plein écran'} title={expanded ? 'Réduire' : 'Plein écran'}>
        {expanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
      </button>
    </div>
  </div>
}
