'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Download, FileText, Save } from 'lucide-react'
import PdfViewer from './PdfViewer'
import { pickPdfFile, savePdf } from '../../lib/document-download'
import { TERADOC_TEMPLATES, type TeradocTemplateId } from '../../modules/teradoc/templates'
import { validateExperienceDates, validateTeradocForm, type TeradocFormErrors } from '../../lib/teradoc-form-validation'
import { isValidTeradocPhone } from '../../modules/teradoc/cv-schema'
import { NOTIFICATION_DISMISS_MS } from '../../lib/notification-constants'
import type { TelegramWindow } from '../../lib/telegram-window'
import { readTeradocSession, saveTeradocSession } from '../../lib/teradoc-session'

type Props = { initData: string; onClose: () => void; documentId?: string; onDocumentSaved?: (id: string) => void }

type CvDraft = {
  templateId: TeradocTemplateId; fullName: string; headline: string; email: string; phone: string; location: string; dateOfBirth: string; summary: string
  experience: { role: string; company: string; startDate: string; endDate: string; description: string }[]
  education: { degree: string; institution: string }[]; skills: string[]; languages: { language: string; level: string }[]; interests: string[]; certifications: string[]
  separatorColor: string; hideVerticalSeparator: boolean; displaySettings: { sectionStyles: Record<string, CvSectionStyle>; nameStyle?: CvSectionStyle; headlineStyle?: CvSectionStyle; sectionTitleStyle?: CvSectionStyle; leftSectionTitleStyle?: CvSectionStyle; rightSectionTitleStyle?: CvSectionStyle; rightSubtitleStyle?: CvSectionStyle; sidebarBackground?: string; leftColumnBorderColor?: string; rightColumnBorderColor?: string }
}

type FormSession = { documentId?: string; draft: unknown; skillsText: string; interestsText?: string; step: number }
type MessageKind = 'error' | 'success'
const emptyDraft: CvDraft = { templateId: 'essential', fullName: '', headline: '', email: '', phone: '', location: '', dateOfBirth: '', summary: '', experience: [{ role: '', company: '', startDate: '', endDate: '', description: '' }], education: [{ degree: '', institution: '' }], skills: [], languages: [], interests: [], certifications: [], separatorColor: '#dfe3e8', hideVerticalSeparator: false, displaySettings: { sectionStyles: {} } }
const blankExperience = () => ({ role: '', company: '', startDate: '', endDate: '', description: '' })
const blankEducation = () => ({ degree: '', institution: '' })
const textValue = (value: unknown, max: number) => typeof value === 'string' ? value.slice(0, max) : ''
function restoreDraft(value: unknown): CvDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyDraft
  const source = value as Record<string, unknown>
  const experiences = Array.isArray(source.experience) ? source.experience.slice(0, 12).filter(item => item && typeof item === 'object' && !Array.isArray(item)).map(item => {
    const row = item as Record<string, unknown>
    return { role: textValue(row.role, 180), company: textValue(row.company, 180), startDate: textValue(row.startDate, 7), endDate: textValue(row.endDate, 7), description: textValue(row.description, 2400) }
  }) : []
  const education = Array.isArray(source.education) ? source.education.slice(0, 12).filter(item => item && typeof item === 'object' && !Array.isArray(item)).map(item => {
    const row = item as Record<string, unknown>
    return { degree: textValue(row.degree, 180), institution: textValue(row.institution, 180) }
  }) : []
  const templateId = TERADOC_TEMPLATES.some(item => item.id === source.templateId) ? source.templateId as TeradocTemplateId : emptyDraft.templateId
  return {
    templateId, fullName: textValue(source.fullName, 120), headline: textValue(source.headline, 180), email: textValue(source.email, 180), phone: textValue(source.phone, 180), location: textValue(source.location, 180), dateOfBirth: textValue(source.dateOfBirth, 10), summary: textValue(source.summary, 2400),
    experience: experiences.length ? experiences : [blankExperience()], education: education.length ? education : [blankEducation()],
    skills: Array.isArray(source.skills) ? source.skills.slice(0, 30).map(item => textValue(item, 180)) : [],
    languages: Array.isArray(source.languages) ? source.languages.slice(0, 12).filter(item => item && typeof item === 'object' && !Array.isArray(item)).map(item => { const row = item as Record<string, unknown>; return { language: textValue(row.language, 180), level: textValue(row.level, 180) } }) : [],
    interests: Array.isArray(source.interests) ? source.interests.slice(0, 12).map(item => textValue(item, 180)) : [],
    certifications: Array.isArray(source.certifications) ? source.certifications.slice(0, 12).map(item => textValue(item, 180)) : [],
    separatorColor: typeof source.separatorColor === 'string' && /^#[0-9a-f]{6}$/i.test(source.separatorColor) ? source.separatorColor : emptyDraft.separatorColor,
    hideVerticalSeparator: source.hideVerticalSeparator === true,
    displaySettings: source.displaySettings && typeof source.displaySettings === 'object' && !Array.isArray(source.displaySettings) ? source.displaySettings as CvDraft['displaySettings'] : emptyDraft.displaySettings,
  }
}

type CvSectionStyle = { textColor: string; fontFamily: 'helvetica' | 'times' | 'courier'; fontSize: number; borderColor: string; bold: boolean }
const STYLE_SECTIONS = ['contact', 'summary', 'experience', 'education', 'skills', 'interests', 'languages', 'certifications'] as const
const STYLE_LABELS: Record<typeof STYLE_SECTIONS[number], string> = { contact: 'Coordonnées', summary: 'Profil', experience: 'Expérience', education: 'Formation', skills: 'Compétences', interests: 'Centres d’intérêt', languages: 'Langues', certifications: 'Certifications' }
const defaultSectionStyle = (borderColor: string): CvSectionStyle => ({ textColor: '#1f232b', fontFamily: 'helvetica', fontSize: 13, borderColor, bold: false })
function StyleControlRow({ section, label, style, updateStyle, showBold = true }: { section: string; label: string; style: CvSectionStyle; updateStyle: (patch: Partial<CvSectionStyle>) => void; showBold?: boolean }) {
  const [sizeText, setSizeText] = useState(String(style.fontSize))
  useEffect(() => { setSizeText(String(style.fontSize)) }, [style.fontSize])
  return <div className="teradoc-style-row"><strong>{label}</strong><label>Texte<input aria-label={`Couleur du texte — ${section}`} type="color" value={style.textColor} onChange={event => updateStyle({ textColor: event.target.value })} /></label><label>Police<select aria-label={`Police — ${section}`} value={style.fontFamily} onChange={event => updateStyle({ fontFamily: event.target.value as CvSectionStyle['fontFamily'] })}><option value="helvetica">Helvetica</option><option value="times">Times</option><option value="courier">Courier</option></select></label><label>Taille<input aria-label={`Taille — ${section}`} type="text" inputMode="numeric" pattern="[0-9]*" value={sizeText} onChange={event => { const next = event.target.value.replace(/[^0-9]/g, ''); setSizeText(next); if (next) updateStyle({ fontSize: Math.max(9, Math.min(30, Number(next))) }) }} onBlur={() => { const next = Math.max(9, Math.min(30, Number(sizeText) || 13)); setSizeText(String(next)); updateStyle({ fontSize: next }) }} /></label>{showBold && <label className="teradoc-bold-toggle"><input aria-label={`Gras — ${section}`} type="checkbox" checked={style.bold} onChange={event => updateStyle({ bold: event.target.checked })} />Gras</label>}</div>
}
function SectionStyleControls({ draft, setDraft }: { draft: CvDraft; setDraft: React.Dispatch<React.SetStateAction<CvDraft>> }) {
  const isSpecial = (section: string): section is 'nameStyle' | 'headlineStyle' | 'sectionTitleStyle' | 'leftSectionTitleStyle' | 'rightSectionTitleStyle' | 'rightSubtitleStyle' => ['nameStyle', 'headlineStyle', 'sectionTitleStyle', 'leftSectionTitleStyle', 'rightSectionTitleStyle', 'rightSubtitleStyle'].includes(section)
  const updateStyle = (section: typeof STYLE_SECTIONS[number] | 'nameStyle' | 'headlineStyle' | 'sectionTitleStyle' | 'leftSectionTitleStyle' | 'rightSectionTitleStyle' | 'rightSubtitleStyle', patch: Partial<CvSectionStyle>) => setDraft(previous => ({ ...previous, displaySettings: { ...previous.displaySettings, sectionStyles: { ...previous.displaySettings.sectionStyles, ...(!isSpecial(section) ? { [section]: { ...defaultSectionStyle(previous.separatorColor), ...previous.displaySettings.sectionStyles[section], ...patch } } : {}) }, ...(isSpecial(section) ? { [section]: { ...defaultSectionStyle(previous.separatorColor), ...previous.displaySettings[section], ...patch } } : {}) } }))
  const row = (section: typeof STYLE_SECTIONS[number] | 'nameStyle' | 'headlineStyle' | 'sectionTitleStyle' | 'leftSectionTitleStyle' | 'rightSectionTitleStyle' | 'rightSubtitleStyle', label: string) => { const style = { ...defaultSectionStyle(draft.separatorColor), ...(isSpecial(section) ? draft.displaySettings[section] : draft.displaySettings.sectionStyles[section]) }; return <StyleControlRow key={section} section={isSpecial(section) ? section : section} label={label} style={style} showBold={isSpecial(section)} updateStyle={patch => updateStyle(section, patch)} /> }
  return <fieldset className="teradoc-section-style-controls"><legend>Styles par colonne</legend><fieldset><legend>Colonne de gauche</legend>{row('nameStyle', 'Nom du CV')}{row('headlineStyle', 'Titre professionnel')}{row('leftSectionTitleStyle', 'Titres des sections gauche')}{row('contact', 'Coordonnées')}{row('education', 'Formation')}{row('skills', 'Compétences')}{row('languages', 'Langues')}<label>Couleur de fond<input aria-label="Couleur de fond de la colonne gauche" type="color" value={draft.displaySettings.sidebarBackground || '#f6f3f1'} onChange={event => setDraft(previous => ({ ...previous, displaySettings: { ...previous.displaySettings, sectionStyles: previous.displaySettings.sectionStyles, sidebarBackground: event.target.value } }))} /></label><label>Couleur des bordures<input aria-label="Colonne gauche — couleur des bordures" type="color" value={draft.displaySettings.leftColumnBorderColor || draft.separatorColor} onChange={event => setDraft(previous => ({ ...previous, displaySettings: { ...previous.displaySettings, sectionStyles: previous.displaySettings.sectionStyles, leftColumnBorderColor: event.target.value } }))} /></label></fieldset><fieldset><legend>Colonne de droite</legend>{row('rightSectionTitleStyle', 'Titres des sections droite')}{row('rightSubtitleStyle', 'Sous-titres')}{row('summary', 'Profil')}{row('experience', 'Expérience')}{row('interests', 'Centres d’intérêt')}{row('certifications', 'Certifications')}<label>Couleur des bordures<input aria-label="Colonne droite — couleur des bordures" type="color" value={draft.displaySettings.rightColumnBorderColor || draft.separatorColor} onChange={event => setDraft(previous => ({ ...previous, displaySettings: { ...previous.displaySettings, sectionStyles: previous.displaySettings.sectionStyles, rightColumnBorderColor: event.target.value } }))} /></label></fieldset></fieldset>
}

export default function TeradocCenter({ initData, onClose, documentId: initialDocumentId, onDocumentSaved }: Props) {
  const [documentId, setDocumentId] = useState(initialDocumentId || '')
  const [draft, setDraft] = useState<CvDraft>(emptyDraft)
  const [skillsText, setSkillsText] = useState('')
  const [interestsText, setInterestsText] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [serverFieldErrors, setServerFieldErrors] = useState<Partial<Record<keyof TeradocFormErrors, string>>>({})
  const [messageKind, setMessageKind] = useState<MessageKind>('success')
  const [errors, setErrors] = useState<TeradocFormErrors>({})
  const [previewBytes, setPreviewBytes] = useState<Uint8Array | null>(null)
  const [previewStatus, setPreviewStatus] = useState<'incomplete' | 'loading' | 'ready' | 'error'>('incomplete')
  const [previewMessage, setPreviewMessage] = useState('')
  const [previewVersion, setPreviewVersion] = useState(0)
  const [previewFingerprint, setPreviewFingerprint] = useState('')
  const [downloadBusy, setDownloadBusy] = useState(false)
  const [step, setStep] = useState(0)
  const [sessionReady, setSessionReady] = useState(false)
  const [sessionOwner, setSessionOwner] = useState('')
  const sessionStateRef = useRef({ documentId, owner: sessionOwner })
  sessionStateRef.current = { documentId, owner: sessionOwner }
  useEffect(() => { if (!message) return; const timer = window.setTimeout(() => setMessage(''), NOTIFICATION_DISMISS_MS); return () => window.clearTimeout(timer) }, [message])
  const steps = ['Informations personnelles', 'Expériences professionnelles', 'Formation et compétences']
  const selected = useMemo(() => TERADOC_TEMPLATES.find(item => item.id === draft.templateId) || TERADOC_TEMPLATES[0], [draft.templateId])
  const payload = useMemo(() => ({
    ...draft,
    skills: skillsText.split(',').map(value => value.trim()).filter(Boolean),
    interests: interestsText.split(',').map(value => value.trim()).filter(Boolean),
    languages: draft.languages.filter(item => item.language.trim() && item.level.trim()),
  }), [draft, skillsText, interestsText])
  const previewPayloadKey = useMemo(() => JSON.stringify(payload), [payload])
  const previewReady = previewStatus === 'ready' && Boolean(previewBytes) && previewFingerprint === previewPayloadKey
  const experienceDateErrors = useMemo(() => draft.experience.map(item => validateExperienceDates(item.startDate, item.endDate)), [draft.experience])
  const validation = useMemo(() => {
    const result = validateTeradocForm({ fullName: draft.fullName, headline: draft.headline, email: draft.email, phone: draft.phone, location: draft.location, summary: draft.summary, role: draft.experience[0].role, company: draft.experience[0].company, startDate: draft.experience[0].startDate, endDate: draft.experience[0].endDate, description: draft.experience[0].description, degree: draft.education[0].degree, institution: draft.education[0].institution, skills: payload.skills.join(', ') })
    for (const errors of experienceDateErrors) {
      if (errors.startDate) result.startDate ||= errors.startDate
      if (errors.endDate) result.endDate ||= errors.endDate
    }
    return result
  }, [draft, experienceDateErrors, payload.skills])
  const stepKeys: (keyof TeradocFormErrors)[][] = [['fullName', 'headline', 'email', 'phone', 'location', 'summary'], ['role', 'company', 'startDate', 'endDate', 'description'], ['degree', 'institution', 'skills']]
  const clearError = (key: keyof TeradocFormErrors) => {
    setErrors(previous => { if (!previous[key]) return previous; const next = { ...previous }; delete next[key]; return next })
    setServerFieldErrors(previous => { if (!previous[key]) return previous; const next = { ...previous }; delete next[key]; return next })
  }
  const update = (key: 'fullName' | 'headline' | 'email' | 'phone' | 'location' | 'dateOfBirth' | 'summary', value: string) => { setDraft(previous => ({ ...previous, [key]: value })); clearError(key as keyof TeradocFormErrors) }
  const updateExperience = (index: number, key: string, value: string) => { setDraft(previous => ({ ...previous, experience: previous.experience.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item) })); clearError(key as keyof TeradocFormErrors) }
  const updateEducation = (index: number, key: string, value: string) => { setDraft(previous => ({ ...previous, education: previous.education.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item) })); clearError(key as keyof TeradocFormErrors) }
  const updateLanguage = (index: number, key: 'language' | 'level', value: string) => setDraft(previous => ({ ...previous, languages: previous.languages.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item) }))
  const addLanguage = () => setDraft(previous => ({ ...previous, languages: [...previous.languages, { language: '', level: '' }] }))
  const removeLanguage = (index: number) => setDraft(previous => ({ ...previous, languages: previous.languages.filter((_, itemIndex) => itemIndex !== index) }))
  const addExperience = () => setDraft(previous => ({ ...previous, experience: [...previous.experience, blankExperience()] }))
  const removeExperience = (index: number) => setDraft(previous => ({ ...previous, experience: previous.experience.length > 1 ? previous.experience.filter((_, itemIndex) => itemIndex !== index) : previous.experience }))
  const addEducation = () => setDraft(previous => ({ ...previous, education: [...previous.education, blankEducation()] }))
  const removeEducation = (index: number) => setDraft(previous => ({ ...previous, education: previous.education.length > 1 ? previous.education.filter((_, itemIndex) => itemIndex !== index) : previous.education }))
  const goToFirstInvalidStep = (nextErrors: TeradocFormErrors) => {
    const firstInvalidStep = stepKeys.findIndex(keys => keys.some(key => nextErrors[key]))
    if (firstInvalidStep >= 0) {
      setStep(firstInvalidStep)
      window.setTimeout(() => document.querySelector<HTMLElement>(`[data-teradoc-step="${firstInvalidStep}"] [aria-invalid="true"]`)?.focus(), 0)
    }
  }
  const goNext = () => {
    const currentErrors = Object.fromEntries(stepKeys[step].filter(key => validation[key]).map(key => [key, validation[key]])) as TeradocFormErrors
    setErrors(previous => ({ ...previous, ...currentErrors }))
    if (Object.keys(currentErrors).length) {
      window.setTimeout(() => document.querySelector<HTMLElement>(`[data-teradoc-step="${step}"] [aria-invalid="true"]`)?.focus(), 0)
      return
    }
    setStep(value => Math.min(value + 1, steps.length - 1))
  }
  useEffect(() => {
    if (initialDocumentId && sessionStateRef.current.documentId === initialDocumentId && sessionStateRef.current.owner === initData) return
    setSessionReady(false)
    const saved = readTeradocSession<FormSession>(initData, 'form')
    const matchesDocument = saved && (initialDocumentId ? saved.documentId === initialDocumentId : !saved.documentId)
    if (matchesDocument && saved) {
      setDocumentId(saved.documentId || '')
      const restoredDraft = restoreDraft(saved.draft)
      setDraft(restoredDraft)
      setSkillsText(typeof saved.skillsText === 'string' ? saved.skillsText.slice(0, 5400) : '')
      setInterestsText(typeof saved.interestsText === 'string' ? saved.interestsText.slice(0, 2160) : restoredDraft.interests.join(', '))
      setStep(Number.isInteger(saved.step) && saved.step >= 0 && saved.step <= 2 ? saved.step : 0)
      setSessionOwner(initData)
      setSessionReady(true)
      return
    }
    setDocumentId(initialDocumentId || '')
    setDraft(emptyDraft)
    setSkillsText('')
    setInterestsText('')
    setStep(0)
    if (!initialDocumentId) { setSessionOwner(initData); setSessionReady(true); return }
    const controller = new AbortController()
    void fetch(`/api/teradoc/cv/${encodeURIComponent(initialDocumentId)}`, { headers: { 'x-telegram-init-data': initData }, cache: 'no-store', signal: controller.signal })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Impossible de charger le CV.')))
      .then(data => {
        const value = data.document?.payload
        if (!value) throw new Error('Impossible de charger le CV.')
        const restoredDraft = restoreDraft(value)
        setDraft(restoredDraft)
        setSkillsText(Array.isArray(value.skills) ? value.skills.join(', ') : '')
        setInterestsText(restoredDraft.interests.join(', '))
      })
      .catch(error => { if (!(error instanceof DOMException && error.name === 'AbortError')) { setMessageKind('error'); setMessage(error instanceof Error ? error.message : 'Impossible de charger le CV.') } })
      .finally(() => { if (!controller.signal.aborted) { setSessionOwner(initData); setSessionReady(true) } })
    return () => controller.abort()
  }, [initialDocumentId, initData])
  useEffect(() => {
    if (!sessionReady || sessionOwner !== initData) return
    saveTeradocSession(initData, 'form', { documentId: documentId || undefined, draft, skillsText, interestsText, step })
  }, [sessionReady, sessionOwner, initData, documentId, draft, skillsText, interestsText, step])
  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false
    setPreviewBytes(null)
    setPreviewFingerprint('')
    setPreviewMessage('')
    if (Object.keys(validation).length) {
      setPreviewStatus('incomplete')
      return () => { cancelled = true; controller.abort() }
    }
    setPreviewStatus('loading')
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch('/api/teradoc/cv/preview', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ ...payload, experience: payload.experience.map(item => ({ ...item, endDate: item.endDate || undefined })) }), cache: 'no-store', signal: controller.signal })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        if (cancelled) return
        setServerFieldErrors(data.fieldErrors || {})
        const fieldErrors = data.fieldErrors as Partial<Record<keyof TeradocFormErrors, string>> | undefined
        if (fieldErrors) setErrors(previous => ({ ...previous, ...fieldErrors }))
        setPreviewMessage(data.error === 'Données du CV invalides.' ? 'Le CV contient des données invalides. Vérifiez les champs obligatoires et leur format.' : String(data.error || 'Impossible de générer l’aperçu.'))
        setPreviewStatus('error')
        return
      }
      if (cancelled) return
      setServerFieldErrors({})
        if (!response.headers.get('content-type')?.includes('application/pdf')) throw new Error('Le document reçu n’est pas un PDF valide.')
        const bytes = new Uint8Array(await response.arrayBuffer())
        if (bytes.byteLength < 5 || bytes[0] !== 0x25 || bytes[1] !== 0x50 || bytes[2] !== 0x44 || bytes[3] !== 0x46 || bytes[4] !== 0x2d) throw new Error('Le PDF reçu est vide ou invalide.')
        if (cancelled) return
        setPreviewBytes(bytes)
        setPreviewFingerprint(previewPayloadKey)
        setPreviewVersion(value => value + 1)
        setPreviewStatus('ready')
      } catch (error) {
        if (cancelled || (error instanceof DOMException && error.name === 'AbortError')) return
        setPreviewMessage(error instanceof Error ? error.message : 'Impossible de générer l’aperçu.')
        setPreviewStatus('error')
      }
    }, 550)
    return () => { cancelled = true; window.clearTimeout(timer); controller.abort() }
  }, [payload, previewPayloadKey, validation, initData])

  async function saveDraft() {
    setErrors(validation)
    if (Object.keys(validation).length) {
      setErrors(validation)
      const fieldLabels: Record<keyof TeradocFormErrors, string> = { fullName: 'Nom complet', headline: 'Titre professionnel', email: 'Email', phone: 'Téléphone', location: 'Ville / pays', summary: 'Résumé professionnel', role: 'Poste', company: 'Entreprise', startDate: 'Date de début', endDate: 'Date de fin', description: 'Description', degree: 'Diplôme / formation', institution: 'Établissement', skills: 'Compétences' }
      const invalidFields = (Object.keys(validation) as (keyof TeradocFormErrors)[]).map(key => fieldLabels[key])
      setMessageKind('error')
      setMessage(`Vérifiez ces champs : ${invalidFields.join(', ')}.`)
      goToFirstInvalidStep(validation)
      return
    }
    setBusy(true); setMessage('')
    try {
      const response = await fetch(documentId ? `/api/teradoc/cv/${encodeURIComponent(documentId)}` : '/api/teradoc/cv', { method: documentId ? 'PUT' : 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ ...payload, experience: payload.experience.map(item => ({ ...item, endDate: item.endDate || undefined })) }) })
      const data = await response.json().catch(() => ({})) as { error?: string; fieldErrors?: Partial<Record<keyof TeradocFormErrors, string>>; document?: { id?: string } }
      if (!response.ok) {
        setServerFieldErrors(data.fieldErrors || {})
        if (data.fieldErrors) {
          setErrors(current => ({ ...current, ...data.fieldErrors }))
          goToFirstInvalidStep(data.fieldErrors)
        }
        setMessageKind('error')
        setMessage(data.error || 'Impossible de sauvegarder le CV.')
        return
      }
      setServerFieldErrors({})
      if (data.document?.id) { const savedId = String(data.document.id); setDocumentId(savedId); onDocumentSaved?.(savedId) }
      setMessageKind('success')
      setMessage('Brouillon enregistré.')
    } catch (error) { setMessageKind('error'); setMessage(error instanceof Error ? error.message : 'Impossible de sauvegarder le CV.') } finally { setBusy(false) }
  }

  async function saveDraftForDownload() {
    const response = await fetch(documentId ? `/api/teradoc/cv/${encodeURIComponent(documentId)}` : '/api/teradoc/cv', {
      method: documentId ? 'PUT' : 'POST',
      headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData },
      body: JSON.stringify({ ...payload, experience: payload.experience.map(item => ({ ...item, endDate: item.endDate || undefined })) }),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(String(data.error || 'Impossible de préparer le téléchargement du CV.'))
    const savedId = String(data.document?.id || documentId || '')
    if (!savedId) throw new Error('Impossible de préparer le téléchargement du CV.')
    if (savedId !== documentId) { setDocumentId(savedId); onDocumentSaved?.(savedId) }
    return savedId
  }

  async function downloadPdf() {
    if (!previewReady || !previewBytes) return
    setDownloadBusy(true)
    try {
      const webApp = (window as Window & { Telegram?: { WebApp?: Pick<TelegramWindow, 'downloadFile'> } }).Telegram?.WebApp
      if (webApp?.downloadFile) {
        const savedId = await saveDraftForDownload()
        const response = await fetch(`/api/teradoc/cv/${encodeURIComponent(savedId)}/pdf`, { method: 'POST', headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
        const data = await response.json().catch(() => ({})) as { url?: string; error?: string }
        if (!response.ok || !data.url) throw new Error(data.error || 'Lien de téléchargement indisponible.')
        const target = new URL(data.url, window.location.origin)
        const sameOrigin = target.origin === window.location.origin
        const localDevelopment = process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(target.hostname)
        if (!sameOrigin || (target.protocol !== 'https:' && !localDevelopment)) throw new Error('Lien de téléchargement sécurisé indisponible.')
        try {
          webApp.downloadFile({ url: target.toString(), file_name: `CV-${draft.fullName.replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '') || 'Teradoc'}.pdf` }, accepted => {
            if (accepted) { setMessageKind('success'); setMessage('Téléchargement du CV lancé.') }
          })
          return
        } catch { /* Older Telegram clients keep the browser-save fallback below. */ }
      }
      const handle = await pickPdfFile('teradoc-cv.pdf')
      await savePdf(previewBytes.slice().buffer as ArrayBuffer, 'teradoc-cv.pdf', handle)
      setMessageKind('success')
      setMessage('Téléchargement du CV terminé.')
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) { const message = error instanceof Error ? error.message : 'Impossible de télécharger le CV.'; setMessageKind('error'); setMessage(message); setPreviewMessage(message) }
    } finally { setDownloadBusy(false) }
  }
  return <section className="teradoc-center" aria-label="Teradoc">
    <button type="button" className="back-link" onClick={onClose}><ArrowLeft size={17} /> Retour à Teradoc</button>
    <div className="teradoc-heading"><div><h2 className="section-title">{documentId ? 'Modifier votre CV' : 'Créer un CV'}</h2><p className="lead compact">Un CV propre, lisible et adapté à votre parcours.</p></div><span className="teradoc-mark"><FileText size={22} /></span></div>
    <label className="teradoc-template-select">Modèle de CV<select className="teradoc-model-select" data-compact="true" value={draft.templateId} onChange={event => setDraft(previous => ({ ...previous, templateId: event.target.value as TeradocTemplateId }))}>{TERADOC_TEMPLATES.map((template, index) => <option key={template.id} value={template.id}>Modèle {index + 1}</option>)}</select></label>
    <div className="teradoc-live-preview" aria-label="Prévisualisation du CV"><div className="teradoc-live-preview-head"><span>PRÉVISUALISATION A4</span><small>Le PDF affiché est exactement celui qui sera téléchargé.</small></div><div className="teradoc-preview-stage" aria-busy={previewStatus === 'loading'}>{previewReady && previewBytes ? <PdfViewer key={previewVersion} src={`teradoc-live:${previewVersion}`} title="Aperçu réel du CV au format A4" initData={initData} pdfData={previewBytes} hideDownload pageBleed mobileAction={<button className="teradoc-preview-download" type="button" onClick={() => void downloadPdf()} disabled={!previewReady || downloadBusy} aria-label="Télécharger le CV"><Download size={16} />{downloadBusy ? 'Préparation…' : 'Télécharger le CV'}</button>} /> : <><div className={`teradoc-preview-placeholder ${previewStatus === 'error' ? 'error' : ''}`.trim()} role="status">{previewStatus === 'loading' ? <span className="secure-loading-spinner" aria-label="Génération de votre aperçu A4" /> : previewStatus === 'error' ? previewMessage : 'Complétez les champs indispensables pour afficher votre CV au format A4.'}</div><button className="teradoc-preview-download" type="button" onClick={() => void downloadPdf()} disabled={!previewReady || downloadBusy} aria-label="Télécharger le CV"><Download size={16} />{downloadBusy ? 'Préparation…' : 'Télécharger le CV'}</button></> }</div></div>
    <nav className="teradoc-stepper" aria-label="Étapes du CV">{steps.map((label, index) => <button key={label} type="button" className={index === step ? 'is-current' : index < step ? 'is-complete' : ''} aria-current={index === step ? 'step' : undefined} onClick={() => index <= step && setStep(index)} disabled={index > step}><span>{index < step ? <Check size={15} aria-hidden="true" /> : index + 1}</span><strong>{label}</strong></button>)}</nav>
    <div className="teradoc-form-card" data-teradoc-step="0" hidden={step !== 0}><div className="teradoc-section-title"><h3>Informations personnelles</h3><small>Les champs avec * sont indispensables.</small></div><div className="teradoc-form-grid"><label className={errors.fullName ? 'has-error' : ''}><span className="teradoc-label-text">Nom complet <span className="required-mark" aria-hidden="true">*</span></span><input required aria-invalid={Boolean(errors.fullName)} aria-describedby={errors.fullName ? 'teradoc-error-fullName' : undefined} value={draft.fullName} onChange={event => update('fullName', event.target.value)} placeholder="Ex. Aline Mba" />{errors.fullName && <small id="teradoc-error-fullName" className="teradoc-field-error">{errors.fullName}</small>}</label><label className={errors.headline ? 'has-error' : ''}><span className="teradoc-label-text">Titre professionnel <span className="required-mark" aria-hidden="true">*</span></span><input required aria-invalid={Boolean(errors.headline)} aria-describedby={errors.headline ? 'teradoc-error-headline' : undefined} value={draft.headline} onChange={event => update('headline', event.target.value)} placeholder="Ex. Responsable administrative" />{errors.headline && <small id="teradoc-error-headline" className="teradoc-field-error">{errors.headline}</small>}</label></div><div className="teradoc-contact-section"><h4>Coordonnées</h4><div className="teradoc-form-grid"><label className={errors.email ? 'has-error' : ''}><span className="teradoc-label-text">Email <span className="required-mark" aria-hidden="true">*</span></span><input required type="email" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'teradoc-error-email' : undefined} value={draft.email} onChange={event => update('email', event.target.value)} />{errors.email && <small id="teradoc-error-email" className="teradoc-field-error">{errors.email}</small>}</label><label className={errors.phone ? 'has-error' : ''}><span className="teradoc-label-text">Téléphone <span className="required-mark" aria-hidden="true">*</span></span><input required type="tel" inputMode="tel" autoComplete="tel" pattern="[+]?[0-9][0-9 ()-]{6,24}" maxLength={26} aria-invalid={Boolean(errors.phone || serverFieldErrors.phone)} aria-describedby={errors.phone || serverFieldErrors.phone ? 'teradoc-error-phone' : undefined} value={draft.phone} onChange={event => update('phone', event.target.value)} />{(serverFieldErrors.phone || errors.phone) && <small id="teradoc-error-phone" className="teradoc-field-error">{serverFieldErrors.phone || errors.phone}</small>}</label><label className={errors.location ? 'has-error' : ''}><span className="teradoc-label-text">Ville / pays <span className="required-mark" aria-hidden="true">*</span></span><input required aria-invalid={Boolean(errors.location)} aria-describedby={errors.location ? 'teradoc-error-location' : undefined} value={draft.location} onChange={event => update('location', event.target.value)} />{errors.location && <small id="teradoc-error-location" className="teradoc-field-error">{errors.location}</small>}</label><label>Date de naissance (facultative) <input type="date" value={draft.dateOfBirth} onChange={event => update('dateOfBirth', event.target.value)} /></label></div></div><label className={errors.summary ? 'has-error' : ''}><span className="teradoc-label-text">Résumé professionnel <span className="required-mark" aria-hidden="true">*</span></span><textarea required aria-label="Résumé professionnel" aria-invalid={Boolean(errors.summary)} aria-describedby={errors.summary ? 'teradoc-error-summary' : undefined} value={draft.summary} onChange={event => update('summary', event.target.value)} placeholder="Présentez votre profil en quelques lignes." rows={4} />{errors.summary && <small id="teradoc-error-summary" className="teradoc-field-error">{errors.summary}</small>}</label></div>
    <div className="teradoc-form-card" data-teradoc-step="1" hidden={step !== 1}><div className="teradoc-section-title"><h3>Expériences professionnelles</h3><small>Ajoutez autant d’expériences que nécessaire.</small></div>{draft.experience.map((item, index) => { const periodErrors = experienceDateErrors[index]; const showStartError = Boolean(errors.startDate && periodErrors?.startDate); const showEndError = Boolean(errors.endDate && periodErrors?.endDate); return <div className="teradoc-repeatable" key={index}><div className="teradoc-repeatable-heading"><h4>Expérience {index + 1}</h4>{index > 0 && <button type="button" className="teradoc-remove" aria-label={`Supprimer expérience ${index + 1}`} onClick={() => removeExperience(index)}>Supprimer</button>}</div><div className="teradoc-form-grid"><label>Poste <input required value={item.role} onChange={event => updateExperience(index, 'role', event.target.value)} /></label><label>Entreprise <input required value={item.company} onChange={event => updateExperience(index, 'company', event.target.value)} /></label><div className="teradoc-date-fields"><label className={showStartError ? 'has-error' : ''}><span className="teradoc-label-text">Date de début <span className="required-mark" aria-hidden="true">*</span></span><input required type="month" value={item.startDate} aria-invalid={showStartError} aria-describedby={showStartError ? `teradoc-error-startDate-${index}` : undefined} onChange={event => updateExperience(index, 'startDate', event.target.value)} />{showStartError && <small id={`teradoc-error-startDate-${index}`} className="teradoc-field-error">{periodErrors.startDate}</small>}</label><label className={showEndError ? 'has-error' : ''}>Date de fin (facultative)<input type="month" value={item.endDate} aria-invalid={showEndError} aria-describedby={showEndError ? `teradoc-error-endDate-${index}` : undefined} onChange={event => updateExperience(index, 'endDate', event.target.value)} />{showEndError && <small id={`teradoc-error-endDate-${index}`} className="teradoc-field-error">{periodErrors.endDate}</small>}<small>Laissez vide si vous occupez encore ce poste.</small></label></div></div><label>Description <textarea required value={item.description} onChange={event => updateExperience(index, 'description', event.target.value)} rows={4} /></label></div>})}<button type="button" className="teradoc-add" onClick={addExperience}>+ Ajouter une expérience</button><section className="teradoc-extra-section" aria-labelledby="teradoc-interests-title"><h4 id="teradoc-interests-title">Centres d’intérêt</h4><label>Centres d’intérêt<textarea value={interestsText} onChange={event => setInterestsText(event.target.value)} placeholder="Lecture, randonnée, bénévolat" rows={2} /></label></section><section className="teradoc-extra-section" aria-labelledby="teradoc-languages-title"><h4 id="teradoc-languages-title">Langue(s)</h4>{draft.languages.map((item, index) => <div className="teradoc-form-grid teradoc-language-row" key={index}><label>Langue {index + 1}<input value={item.language} onChange={event => updateLanguage(index, 'language', event.target.value)} /></label><label>Niveau {index + 1}<input value={item.level} onChange={event => updateLanguage(index, 'level', event.target.value)} /></label><button type="button" className="teradoc-remove" aria-label={`Supprimer langue ${index + 1}`} onClick={() => removeLanguage(index)}>Supprimer</button></div>)}<button type="button" className="teradoc-add" onClick={addLanguage}>+ Ajouter une langue</button></section></div>
    <div className="teradoc-form-card" data-teradoc-step="2" hidden={step !== 2}><div className="teradoc-section-title"><h3>Formation et compétences</h3><small>Ajoutez vos formations puis séparez les compétences par des virgules.</small></div>{draft.education.map((item, index) => <div className="teradoc-repeatable" key={index}><div className="teradoc-repeatable-heading"><h4>Formation {index + 1}</h4>{index > 0 && <button type="button" className="teradoc-remove" aria-label={`Supprimer formation ${index + 1}`} onClick={() => removeEducation(index)}>Supprimer</button>}</div><div className="teradoc-form-grid"><label>Diplôme / formation <input required value={item.degree} onChange={event => updateEducation(index, 'degree', event.target.value)} /></label><label>Établissement <input value={item.institution} onChange={event => updateEducation(index, 'institution', event.target.value)} /></label></div></div>)}<button type="button" className="teradoc-add" onClick={addEducation}>+ Ajouter une formation</button><label className={errors.skills ? 'has-error' : ''}><span className="teradoc-label-text">Compétences <span className="required-mark" aria-hidden="true">*</span></span><input required aria-invalid={Boolean(errors.skills)} value={skillsText} onChange={event => { setSkillsText(event.target.value); clearError('skills') }} placeholder="Organisation, Excel, Gestion de projet" />{errors.skills && <small className="teradoc-field-error">{errors.skills}</small>}</label><section className="teradoc-extra-section teradoc-display-options" aria-labelledby="teradoc-display-options-title"><h4 id="teradoc-display-options-title">Options d’affichage</h4><label>Couleur des lignes de séparation<input aria-label="Couleur des lignes de séparation" type="color" value={draft.separatorColor} onChange={event => setDraft(previous => ({ ...previous, separatorColor: event.target.value }))} /></label><label className="teradoc-checkbox-label"><input type="checkbox" checked={draft.hideVerticalSeparator} onChange={event => setDraft(previous => ({ ...previous, hideVerticalSeparator: event.target.checked }))} />Masquer le séparateur vertical</label><SectionStyleControls draft={draft} setDraft={setDraft} /></section></div>
    <div className="teradoc-actions"><button type="button" className="teradoc-previous" onClick={() => setStep(value => Math.max(0, value - 1))} disabled={step === 0}><ArrowLeft size={17} />Étape précédente</button>{step < steps.length - 1 ? <button className="primary-button" type="button" onClick={goNext}><ArrowRight size={17} />Étape suivante</button> : <button className="primary-button" type="button" disabled={busy} onClick={saveDraft}><Save size={17} />{busy ? 'Enregistrement…' : 'Enregistrer le brouillon'}</button>}</div>{message && <div className={`toast notification-surface ${busy ? '' : messageKind}`.trim()} role="status" aria-live="polite">{message}</div>}<p className="teradoc-note">Modèle sélectionné : <strong>Model {TERADOC_TEMPLATES.findIndex(item => item.id === draft.templateId) + 1}</strong>. Teradoc privilégie une mise en page sobre, des textes sélectionnables et une lecture claire.</p>
  </section>
}
