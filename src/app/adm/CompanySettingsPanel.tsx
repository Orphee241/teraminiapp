'use client'

import { useEffect, useState } from 'react'
import { Loader2, Save } from 'lucide-react'

type Setting = { key: string; value: string; description: string }

const FIELDS: Array<{ key: string; label: string; group: string; multiline?: boolean }> = [
  { key: 'entreprise_nom', label: 'Nom de l\'entreprise', group: 'Identité' },
  { key: 'entreprise_gerant', label: 'Gérant', group: 'Identité' },
  { key: 'entreprise_associe', label: 'Associé', group: 'Identité' },
  { key: 'entreprise_annee_creation', label: 'Année de création', group: 'Identité' },
  { key: 'entreprise_capital', label: 'Capital', group: 'Identité' },
  { key: 'entreprise_nif', label: 'NIF', group: 'Identité' },
  { key: 'entreprise_monnaie', label: 'Monnaie', group: 'Identité' },
  { key: 'entreprise_quartier', label: 'Quartier', group: 'Localisation' },
  { key: 'entreprise_commune', label: 'Commune', group: 'Localisation' },
  { key: 'entreprise_province', label: 'Province', group: 'Localisation' },
  { key: 'entreprise_pays', label: 'Pays', group: 'Localisation' },
  { key: 'entreprise_telephone', label: 'Téléphone', group: 'Contact' },
  { key: 'entreprise_email', label: 'Email', group: 'Contact' },
  { key: 'entreprise_site', label: 'Site web', group: 'Contact' },
  { key: 'contact_direct_whatsapp', label: 'Lien WhatsApp direct', group: 'Contact' },
  { key: 'autorisation_contact_direct', label: 'Autoriser contact direct (oui/non)', group: 'Contact' },
  { key: 'entreprise_services', label: 'Services (liste courte)', group: 'Services & tarifs', multiline: true },
  { key: 'terainterface_offres_services_whatsapp', label: 'Offres détaillées présentées par Michelle', group: 'Services & tarifs', multiline: true },
  { key: 'tarifs_terainterface_officiels', label: 'Grille tarifaire officielle', group: 'Services & tarifs', multiline: true },
  { key: 'portrait_formats_tarifs', label: 'Tarifs portraits', group: 'Services & tarifs', multiline: true },
  { key: 'portrait_tarif_format_choisi_seulement', label: 'Règle affichage tarif portrait', group: 'Services & tarifs', multiline: true },
]

const GROUPS = ['Identité', 'Localisation', 'Contact', 'Services & tarifs']

export default function CompanySettingsPanel({ initData }: { initData: string }) {
  const [settings, setSettings] = useState<Setting[]>([])
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function load() {
    setLoading(true); setError('')
    try {
      const response = await fetch('/api/admin/settings', { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Paramètres indisponibles.')
      const list: Setting[] = payload.settings || []
      setSettings(list)
      setDraft(Object.fromEntries(list.map(item => [item.key, item.value])))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Paramètres indisponibles.') }
    finally { setLoading(false) }
  }

  useEffect(() => { if (initData) void load() }, [initData])

  async function save(key: string, quiet = false, explicitValue?: string) {
    if (savingKey) return
    setSavingKey(key); if (!quiet) setMessage(''); setError('')
    try {
      const response = await fetch('/api/admin/settings', { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData }, body: JSON.stringify({ key, value: explicitValue ?? draft[key] ?? settingValue(key) }) })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Enregistrement impossible.')
      const list: Setting[] = payload.settings || []
      if (list.length) { setSettings(list); setDraft(Object.fromEntries(list.map(item => [item.key, item.value]))) }
      if (!quiet) setMessage('Paramètre enregistré. Michelle l\'utilise immédiatement.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Enregistrement impossible.') }
    finally { setSavingKey(null) }
  }

  const settingValue = (key: string) => settings.find(item => item.key === key)?.value ?? ''
  const modifiedKeys = settings.filter(item => (draft[item.key] ?? item.value) !== item.value).map(item => item.key)
  async function saveAll() { const snapshot = { ...draft }; for (const key of modifiedKeys) { await save(key, true, snapshot[key]) } setMessage('Changements enregistrés. Michelle les utilise immédiatement.') }

  if (loading) return <section className="admin-panel"><p className="form-message">Chargement des paramètres…</p></section>

  return <section className="admin-panel company-settings-panel"><div className="panel-heading"><div><p className="eyebrow accent">ENTREPRISE TERAINTERFACE</p><h3>Informations utilisées par Michelle</h3></div><span>{settings.length}</span></div><p className="company-settings-hint">Ces données alimentent Michelle (services, tarifs, coordonnées) et les documents. Les modifications sont immédiates, sans redéploiement.</p>
    <button type="button" className="primary-button company-settings-save-all" disabled={savingKey !== null || !modifiedKeys.length} onClick={() => void saveAll()}>Enregistrer tous les changements{modifiedKeys.length ? ` (${modifiedKeys.length})` : ''}</button>
    {error && <p className="form-message error" role="alert">{error}</p>}
    {message && <p className="form-message success" role="status">{message}</p>}
    {GROUPS.map(group => <div className="company-settings-group" key={group}><h4>{group}</h4>
      {FIELDS.filter(field => field.group === group).map(field => { const setting = settings.find(item => item.key === field.key); const value = draft[field.key] ?? setting?.value ?? ''; const dirty = value !== (setting?.value ?? ''); return <div className="company-setting-row" key={field.key}><label htmlFor={`setting-${field.key}`}>{field.label}<small>{field.key}</small></label>{field.multiline ? <textarea id={`setting-${field.key}`} rows={Math.min(8, Math.max(3, Math.ceil(value.length / 90)))} value={value} onChange={event => setDraft(current => ({ ...current, [field.key]: event.target.value }))} /> : <input id={`setting-${field.key}`} value={value} onChange={event => setDraft(current => ({ ...current, [field.key]: event.target.value }))} />}<button type="button" className="primary-button company-setting-save" disabled={savingKey === field.key} onClick={() => void save(field.key)}>{savingKey === field.key ? <Loader2 size={16} className="spin" /> : <Save size={16} />}{savingKey === field.key ? 'Enregistrement…' : dirty ? 'Enregistrer' : 'Enregistrer (inchangé)'}</button></div> })}
    </div>)}
  </section>
}
