'use client'

import React from 'react'
import { ArrowLeft, Check, Download, FileText, Save } from 'lucide-react'
import PdfViewer from './PdfViewer'
import { LETTER_TEMPLATES, findLetterTemplate, type LetterTemplate, type LetterTemplateId } from '../../modules/teradoc/letter-templates'
import { NOTIFICATION_DISMISS_MS } from '../../lib/notification-constants'
import { pickPdfFile, savePdf } from '../../lib/document-download'
import type { TelegramWindow } from '../../lib/telegram-window'
import { readTeradocSession, saveTeradocSession } from '../../lib/teradoc-session'
import SignaturePad from './SignaturePad'
import type { SignatureData } from '../../lib/signature-strokes'

type Props = { initData: string; letterId?: string; onClose: () => void; onLetterSaved?: (id: string) => void; onBackHandlerChange?: (handler: (() => boolean) | null) => void }

type LetterForm = { templateId: LetterTemplateId; title: string; sender: string; recipient: string; city: string; placeDate: string; subject: string; body: string; signatureName: string; signature?: SignatureData | null }

const emptyFor = (template: LetterTemplate): LetterForm => ({ templateId: template.id, title: template.name, sender: template.sender, recipient: template.recipient, city: '', placeDate: template.placeDate, subject: template.subject, body: template.body, signatureName: template.signatureName })

const senderPlaceholder = 'NOM Prénom\nAdresse\nTéléphone\nemail@exemple.com'
const recipientPlaceholder = 'A Monsieur le Directeur Général\nNom de l’organisme\nAdresse'

type LocalLetterDraft = { letterId?: string; form: LetterForm }
export default function LettersCenter({ initData, letterId: initialLetterId, onClose, onLetterSaved, onBackHandlerChange }: Props) {
  const [screen, setScreen] = React.useState<'templates' | 'editor'>(initialLetterId ? 'editor' : 'templates')
  const [letterId, setLetterId] = React.useState(initialLetterId || '')
  const [form, setForm] = React.useState<LetterForm>(() => emptyFor(LETTER_TEMPLATES[0]))
  const [restoring, setRestoring] = React.useState(false)
  const [restoreError, setRestoreError] = React.useState('')
  const [restoreAttempt, setRestoreAttempt] = React.useState(0)
  const [busy, setBusy] = React.useState(false)
  const savedLetterRef = React.useRef('')
  const [message, setMessage] = React.useState('')
  const [messageKind, setMessageKind] = React.useState<'success' | 'error'>('success')
  const [previewBytes, setPreviewBytes] = React.useState<Uint8Array | null>(null)
  const [previewStatus, setPreviewStatus] = React.useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [previewMessage, setPreviewMessage] = React.useState('')
  const [previewVersion, setPreviewVersion] = React.useState(0)
  const [downloadBusy, setDownloadBusy] = React.useState(false)
  const payloadKey = React.useMemo(() => JSON.stringify(form), [form])

  React.useEffect(() => { if (!message) return; const timer = window.setTimeout(() => setMessage(''), NOTIFICATION_DISMISS_MS); return () => window.clearTimeout(timer) }, [message])

  // Reprise : brouillon local (même utilisateur) ou lettre existante du serveur.
  // Une lettre que ce formulaire vient d'enregistrer lui-même ne doit pas être rechargée :
  // ce rechargement écrasait la saisie en cours (les espaces tapés juste après l'enregistrement
  // disparaissaient) et affichait un écran de chargement inutile.
  React.useEffect(() => {
    if (initialLetterId && savedLetterRef.current === initialLetterId) return
    if (!initialLetterId) {
      const saved = readTeradocSession<LocalLetterDraft>(initData, 'letter-form')
      const savedForm = saved?.form
      if (savedForm && findLetterTemplate(savedForm.templateId)) {
        const template = findLetterTemplate(savedForm.templateId)!
        setForm({ ...emptyFor(template), ...savedForm })
        if (savedForm.title || savedForm.body) { setLetterId(''); setScreen('editor') }
      }
      return
    }
    let cancelled = false
    setRestoring(true)
    setRestoreError('')
    setScreen('editor')
    fetch(`/api/teradoc/letters/${encodeURIComponent(initialLetterId)}`, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Impossible de charger la lettre.')))
      .then(data => {
        if (cancelled) return
        const document = data?.document
        const template = findLetterTemplate(document?.template_id) || LETTER_TEMPLATES[0]
        const payload = document?.payload || {}
        if (!document?.id || !payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Impossible de charger la lettre.')
        setLetterId(String(document.id || initialLetterId))
        setForm({ ...emptyFor(template), ...payload, title: payload.title || document?.title || template.name })
      })
      // Si la lettre enregistrée ne peut pas être relue, on n'affiche jamais le modèle à la place :
      // l'utilisateur risquerait de réenregistrer le modèle par-dessus son propre contenu.
      .catch(error => { if (!cancelled) { setRestoreError(error instanceof Error ? error.message : 'Impossible de charger la lettre.') } })
      .finally(() => { if (!cancelled) setRestoring(false) })
    return () => { cancelled = true }
  }, [initialLetterId, initData, restoreAttempt])

  React.useEffect(() => {
    if (screen !== 'editor' || restoring) return
    saveTeradocSession(initData, 'letter-form', { letterId: savedLetterRef.current || letterId, form } as LocalLetterDraft)
  }, [screen, restoring, initData, form, letterId])

  // Aperçu PDF réel (même rendu que le téléchargement), avec un léger debounce.
  React.useEffect(() => {
    if (screen !== 'editor' || restoring) return
    const controller = new AbortController()
    let cancelled = false
    setPreviewStatus('loading')
    setPreviewMessage('')
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch('/api/teradoc/letters/preview', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify(form), cache: 'no-store', signal: controller.signal })
        if (!response.ok) {
          const data = await response.json().catch(() => ({}))
          if (cancelled) return
          setPreviewMessage(String(data.error || 'Impossible de générer l’aperçu.'))
          setPreviewStatus('error')
          return
        }
        const bytes = new Uint8Array(await response.arrayBuffer())
        if (bytes.byteLength < 5 || bytes[0] !== 0x25 || bytes[1] !== 0x50 || bytes[2] !== 0x44 || bytes[3] !== 0x46 || bytes[4] !== 0x2d) throw new Error('Le PDF reçu est vide ou invalide.')
        if (cancelled) return
        setPreviewBytes(bytes)
        setPreviewVersion(value => value + 1)
        setPreviewStatus('ready')
      } catch (error) {
        if (cancelled || (error instanceof DOMException && error.name === 'AbortError')) return
        setPreviewMessage(error instanceof Error ? error.message : 'Impossible de générer l’aperçu.')
        setPreviewStatus('error')
      }
    }, 450)
    return () => { cancelled = true; window.clearTimeout(timer); controller.abort() }
  }, [payloadKey, screen, restoring, initData]) // eslint-disable-line react-hooks/exhaustive-deps

  const chooseTemplate = (template: LetterTemplate) => {
    // Le modèle est repris tel quel, avec son expéditeur, son destinataire, sa ligne lieu et date,
    // son objet, son corps et sa signature : seules les informations propres à la nouvelle lettre
    // sont modifiées par l'utilisateur.
    savedLetterRef.current = ''
    setLetterId('')
    setForm(emptyFor(template))
    setScreen('editor')
  }

  // Retour d'une seule étape dans le parcours des lettres :
  //   éditeur d'une nouvelle lettre → modèles de lettres → catalogue Teradoc (géré par le parent)
  //   lettre enregistrée ouverte depuis « Mes documents » → « Mes documents » (géré par le parent)
  // Le bouton interne et le bouton Retour Telegram appellent la même fonction.
  // Une lettre ouverte depuis « Mes documents » (identifiant initial fourni par le parent) remonte
  // d'un cran vers « Mes documents » ; une nouvelle lettre (du modèle jusqu'à l'enregistrement)
  // remonte vers la liste des modèles, même après son enregistrement.
  // On fige dès le montage : un nom d'identifiant qui apparaît après l'enregistrement (propagé par
  // le parent via onLetterSaved) ne transforme pas une nouvelle lettre en lettre ouverte.
  const [openedSavedLetter] = React.useState(() => Boolean(initialLetterId))
  const goBack = React.useCallback(() => {
    if (screen === 'templates') return false
    if (openedSavedLetter) return false
    setLetterId('')
    setScreen('templates')
    return true
  }, [screen, openedSavedLetter])
  React.useEffect(() => {
    if (!onBackHandlerChange) return
    onBackHandlerChange(goBack)
    return () => onBackHandlerChange(null)
  }, [goBack, onBackHandlerChange])

  const update = (key: keyof LetterForm, value: string) => setForm(previous => ({ ...previous, [key]: value }))

  const save = async () => {
    if (busy) return
    if (form.body.trim().length < 20) { setMessageKind('error'); setMessage('Le corps de la lettre est trop court.'); return }
    setBusy(true); setMessage('')
    try {
      const response = await fetch(letterId ? `/api/teradoc/letters/${encodeURIComponent(letterId)}` : '/api/teradoc/letters', {
        method: letterId ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData },
        body: JSON.stringify(form),
      })
      const data = await response.json().catch(() => ({})) as { error?: string; document?: { id?: string } }
      if (!response.ok) { setMessageKind('error'); setMessage(data.error || 'Impossible de sauvegarder la lettre.'); return }
      const savedId = String(data.document?.id || letterId || '')
      if (savedId) { savedLetterRef.current = savedId; setLetterId(savedId); onLetterSaved?.(savedId) }
      setMessageKind('success'); setMessage('Lettre enregistrée.')
    } catch { setMessageKind('error'); setMessage('Impossible de sauvegarder la lettre.') }
    finally { setBusy(false) }
  }

  const downloadPdf = async () => {
    if (!previewBytes || downloadBusy) return
    setDownloadBusy(true)
    try {
      // Enregistre d'abord pour garantir une lettre identifiée côté serveur.
      const saveResponse = await fetch(letterId ? `/api/teradoc/letters/${encodeURIComponent(letterId)}` : '/api/teradoc/letters', {
        method: letterId ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData },
        body: JSON.stringify(form),
      })
      const saveData = await saveResponse.json().catch(() => ({})) as { error?: string; document?: { id?: string } }
      if (!saveResponse.ok || !saveData.document?.id) throw new Error(saveData.error || 'Impossible de préparer le téléchargement de la lettre.')
      const savedId = String(saveData.document.id)
      if (savedId !== letterId) { savedLetterRef.current = savedId; setLetterId(savedId); onLetterSaved?.(savedId) }
      const webApp = (window as Window & { Telegram?: { WebApp?: Pick<TelegramWindow, 'downloadFile'> } }).Telegram?.WebApp
      if (webApp?.downloadFile) {
        const response = await fetch(`/api/teradoc/letters/${encodeURIComponent(savedId)}/pdf`, { method: 'POST', headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
        const data = await response.json().catch(() => ({})) as { url?: string; error?: string }
        if (!response.ok || !data.url) throw new Error(data.error || 'Lien de téléchargement indisponible.')
        const target = new URL(data.url, window.location.origin)
        const sameOrigin = target.origin === window.location.origin
        const localDevelopment = process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(target.hostname)
        if (!sameOrigin || (target.protocol !== 'https:' && !localDevelopment)) throw new Error('Lien de téléchargement sécurisé indisponible.')
        try {
          webApp.downloadFile({ url: target.toString(), file_name: `Lettre-${(form.title || 'Teradoc').replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '')}.pdf` }, accepted => {
            if (accepted) { setMessageKind('success'); setMessage('Téléchargement de la lettre lancé.') }
          })
          return
        } catch { /* repli navigateur ci-dessous */ }
      }
      const handle = await pickPdfFile('teradoc-lettre.pdf')
      await savePdf(previewBytes.slice().buffer as ArrayBuffer, 'teradoc-lettre.pdf', handle)
      setMessageKind('success'); setMessage('Téléchargement de la lettre terminé.')
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) { setMessageKind('error'); setMessage(error instanceof Error ? error.message : 'Impossible de télécharger la lettre.') }
    } finally { setDownloadBusy(false) }
  }

  if (screen === 'templates') {
    return <section className="teradoc-center teradoc-letters" aria-label="Lettres">
      <button type="button" className="back-link" onClick={onClose}><ArrowLeft size={17} /> Retour à Teradoc</button>
      <div className="teradoc-heading"><div><h2 className="section-title">Lettres</h2><p className="lead compact">Sélectionnez le modèle ci-dessous</p></div><span className="teradoc-mark"><FileText size={22} /></span></div>
      <div className="teradoc-document-grid" role="group" aria-label="Modèles de lettres">
        {LETTER_TEMPLATES.map(template => <button type="button" key={template.id} className="teradoc-document-card" onClick={() => chooseTemplate(template)}>
          <span className="teradoc-document-icon"><FileText size={19} /></span>
          <span className="teradoc-document-copy"><strong>{template.name}</strong><small>{template.description}</small></span>
          <span className="teradoc-document-status"><Check size={19} style={{ opacity: 0 }} /><span aria-hidden="true">Créer</span></span>
        </button>)}
      </div>
    </section>
  }

  const template = findLetterTemplate(form.templateId) || LETTER_TEMPLATES[0]
  return <section className="teradoc-center teradoc-letters" aria-label="Nouvelle lettre">
    <button type="button" className="back-link" onClick={() => { if (!goBack()) onClose() }}><ArrowLeft size={17} /> {openedSavedLetter ? 'Retour à Teradoc' : 'Retour aux modèles'}</button>
    <div className="teradoc-heading"><div><h2 className="section-title">{letterId ? 'Modifier votre lettre' : 'Nouvelle lettre'}</h2><p className="lead compact">Lettre de motivation</p></div><span className="teradoc-mark"><FileText size={22} /></span></div>
    {restoring ? <div className="teradoc-loading-screen" role="status" aria-live="polite" aria-busy="true"><span className="secure-loading-spinner" aria-label="Chargement de la lettre" /></div> : restoreError ? <div className="teradoc-restore-error" role="alert">{restoreError} <button type="button" className="primary-button" onClick={() => setRestoreAttempt(value => value + 1)}>Réessayer</button></div> : <>
      <div className="teradoc-live-preview" aria-label="Prévisualisation de la lettre"><div className="teradoc-live-preview-head"><span>PRÉVISUALISATION A4</span><small>Le PDF affiché est exactement celui qui sera téléchargé.</small></div><div className="teradoc-preview-stage" aria-busy={previewStatus === 'loading'}>{previewBytes && previewStatus === 'ready' ? <PdfViewer key={previewVersion} src={`teradoc-letter:${previewVersion}`} title="Aperçu réel de la lettre au format A4" initData={initData} pdfData={previewBytes} hideDownload pageBleed mobileAction={<button className="teradoc-preview-download" type="button" onClick={() => void downloadPdf()} disabled={previewStatus !== 'ready' || downloadBusy}><Download size={16} />{downloadBusy ? 'Préparation…' : 'Télécharger la lettre'}</button>} /> : previewStatus === 'error' ? <div className="teradoc-preview-placeholder error" role="status">{previewMessage}</div> : <div className="teradoc-preview-placeholder" role="status" aria-busy="true"><span className="secure-loading-spinner" aria-label="Génération de votre lettre" /></div>}</div></div>
      <div className="teradoc-form-card">
        <div className="teradoc-section-title"><h3>Contenu de la lettre</h3><small>Personnalisez chaque section avant l’enregistrement.</small></div>
        <div className="teradoc-form-grid">
          <label>Titre du document<input value={form.title} onChange={event => update('title', event.target.value)} maxLength={120} placeholder={template.name} /></label>
          <label>Lieu et date<input value={form.placeDate} onChange={event => update('placeDate', event.target.value)} maxLength={160} placeholder="Libreville, le 16/12/2026" aria-label="Lieu et date" /><small className="teradoc-field-hint">Ligne affichée en haut à droite du document (même ligne que l’expéditeur) : ville, date ou autre texte.</small></label>
        </div>
        <label>Expéditeur (vous)<textarea aria-label="Expéditeur" rows={5} value={form.sender} onChange={event => update('sender', event.target.value)} placeholder={senderPlaceholder} /><small className="teradoc-field-hint">Chaque retour à la ligne s’applique dans le document ; laissez des lignes vides pour aérer.</small></label>
        <label>Destinataire<textarea aria-label="Destinataire" rows={5} value={form.recipient} onChange={event => update('recipient', event.target.value)} placeholder={recipientPlaceholder} /><small className="teradoc-field-hint">La première ligne « A » se place à l’emplacement du modèle de référence ; les suivantes s’alignent dessous.</small></label>
        <label>Objet<textarea rows={2} aria-label="Objet de la lettre" value={form.subject} onChange={event => update('subject', event.target.value)} maxLength={200} /></label>
        <label>Nom de signature (en bas à droite)<textarea rows={2} aria-label="Nom de signature" value={form.signatureName} onChange={event => update('signatureName', event.target.value)} maxLength={80} placeholder="Prénom Nom" /></label>
        <SignaturePad value={form.signature ?? null} onChange={value => setForm(previous => ({ ...previous, signature: value }))} onError={message => { setMessageKind('error'); setMessage(message) }} />
        <label>Corps de la lettre<textarea rows={14} value={form.body} onChange={event => update('body', event.target.value)} aria-label="Corps de la lettre" /></label>
        <p className="teradoc-note">Mise en forme : **gras**, *italique*, ***gras italique***. Une ligne vide crée un nouvel espace ; les lignes simples s’enchaînent automatiquement.</p>
      </div>
      <div className="teradoc-actions teradoc-actions--full"><button className="primary-button" type="button" disabled={busy} onClick={() => void save()}><Save size={17} />{busy ? 'Enregistrement…' : 'Enregistrer la lettre'}</button></div>
      {message && <div className={`toast notification-surface ${messageKind}`.trim()} role={messageKind === 'error' ? 'alert' : 'status'} aria-live={messageKind === 'error' ? 'assertive' : 'polite'}>{message}</div>}
    </>}
  </section>
}
