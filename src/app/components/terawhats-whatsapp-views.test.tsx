import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Contrat UI : Groupes, Statuts et Canaux vivent DANS l'onglet WhatsApp (sous-navigation),
// jamais au même niveau que les onglets de canal WhatsApp / Telegram.
describe('Terawhats — sous-vues WhatsApp', () => {
  const workspace = readFileSync(resolve(__dirname, 'TerawhatsWorkspace.tsx'), 'utf8')
  const views = readFileSync(resolve(__dirname, 'TerawhatsWhatsAppViews.tsx'), 'utf8')

  it('les onglets de canal restent WhatsApp et Telegram uniquement', () => {
    const block = workspace.slice(workspace.indexOf('const CHANNELS'), workspace.indexOf('const WHATSAPP_SECTIONS'))
    expect(block).toContain("id: 'whatsapp'")
    expect(block).toContain("id: 'telegram'")
    expect(block).not.toMatch(/groups|statuses|channels/)
  })

  it('la sous-navigation WhatsApp expose Conversations, Groupes, Statuts, Canaux', () => {
    expect(workspace).toContain("label: 'Conversations'")
    expect(workspace).toContain("label: 'Groupes'")
    expect(workspace).toContain("label: 'Statuts'")
    expect(workspace).toContain("label: 'Canaux'")
    expect(workspace).toContain("label: 'Campagne'")
    expect(workspace).toContain('className="tw-subtabs"')
  })

  it('la sous-navigation ne s’affiche que dans l’onglet WhatsApp', () => {
    expect(workspace).toContain("{channel === 'whatsapp' && (")
  })

  it('les trois sous-vues réutilisent la coque liste + détail existante', () => {
    for (const name of ['WhatsAppGroups', 'WhatsAppStatuses', 'WhatsAppChannels', 'WhatsAppCampaigns']) {
      expect(views).toContain(`export function ${name}`)
    }
    expect((views.match(/className="tw-layout"/g) || []).length).toBeGreaterThanOrEqual(3)
    expect(views).toContain('tw-sidebar')
    expect(views).toContain('tw-chat')
  })

  it('aucun dialogue natif du navigateur dans les nouvelles vues', () => {
    expect(views).not.toMatch(/window\.(confirm|alert|prompt)\(/)
  })

  it('les actions passent par les actions serveur dédiées', () => {
    for (const action of ['group.create', 'group.subject', 'group.leave', 'status.post', 'channel.publish', 'broadcast', 'broadcast.retry', 'broadcast.delete']) {
      expect(views).toContain(`action: '${action}'`)
    }
  })

  it('groupes : nombre de membres sain (jamais [object Object]) et boutons de panneau conformes a l identite', () => {
    expect(views).toContain('function memberCount(')
    expect(views).toContain('membersLabel(memberCount(info?.participants ?? selected.participants))')
    expect(views).not.toContain('${item.participants} membre')
    const css = readFileSync(resolve(__dirname, '../globals.css'), 'utf8')
    expect(css).toContain('.tw-panel-actions .primary-button')
    expect(css).toContain('.tw-panel-actions .secondary-button')
    expect(css).toContain('.tw-panel-actions .danger-button')
  })

  it('Automatisations : sous-onglet dans WhatsApp, assistant IA, connaissances, commandes et relances', () => {
    expect(workspace).toContain("{ id: 'automations', label: 'Automatisations' }")
    expect(workspace).toContain('whatsOption === \'automations\'')
    expect(workspace).toContain('<WhatsAppAutomations')
    const automations = readFileSync(resolve(__dirname, 'TerawhatsAutomations.tsx'), 'utf8')
    expect(automations).toContain("action: 'ai.save'")
    expect(automations).toContain("action: 'ai.test'")
    expect(automations).toContain("action: 'ai.knowledge.add'")
    expect(automations).toContain("action: 'ai.record.create'")
    expect(automations).toContain("action: 'ai.schedule.create'")
    expect(automations).toContain('Importer un PDF')
    expect(automations).toContain('tw-ai-tabs')
    const css = readFileSync(resolve(__dirname, '../globals.css'), 'utf8')
    expect(css).toContain('.tw-automations')
    expect(css).toContain('.tw-ai-panel')
  })

  it('Automatisations : saisie non écrasée, coins arrondis 6 px, sans étoile ni mention DeepSeek, upload PDF sans faux 503', () => {
    const automations = readFileSync(resolve(__dirname, 'TerawhatsAutomations.tsx'), 'utf8')
    expect(automations).toContain('loadedOnce')
    expect(automations).not.toContain('DeepSeek-Flash</')
    expect(automations).not.toContain('tw-ai-badge')
    expect(automations).toContain('tw-ai-test-input')
    expect(automations).not.toContain('Sparkles')
    expect(automations).not.toContain('<Sparkles')
    const css = readFileSync(resolve(__dirname, '../globals.css'), 'utf8')
    expect(css).toContain('.tw-subtabs button { flex:0 0 auto; padding:6px 12px; font-size:15.5px; color:#aeb6c4; background:#10131b; border:1px solid var(--line); border-radius:6px;')
    expect(css).toContain('.tw-ai-test .tw-ai-test-form { display:flex; flex-direction:column')
    const route = readFileSync(resolve(__dirname, '../api/services/terawhats/route.ts'), 'utf8')
    expect(route).toContain('request_json_invalid')
    expect(route).toContain('4_000_000')
    expect(workspace).toContain('const subApi = React.useMemo(() => ({ get: api, post }), [api, post])')
  })

  it('sous-onglets : spinner rouge centré pendant le chargement (jamais de texte Chargement) et cache par section', () => {
    expect(views).toContain("import { TwLoading } from './TerawhatsLoading'")
    expect(views).toContain('<TwLoading label=')
    expect(views).not.toContain("'Chargement…'")
    expect(views).not.toContain('>Chargement<')
    expect(views).toContain('getCachedSection<Group[]>')
    expect(views).toContain('setCachedSection(scope, cacheKey, list)')
    expect(views).toContain("force: true")
    const automations = readFileSync(resolve(__dirname, 'TerawhatsAutomations.tsx'), 'utf8')
    expect(automations).toContain('<TwLoading')
    expect(automations).not.toContain('Chargement…')
    const loading = readFileSync(resolve(__dirname, 'TerawhatsLoading.tsx'), 'utf8')
    expect(loading).toContain('secure-loading-spinner')
    expect(loading).toContain('#d42e5b')
    expect(loading).not.toContain('Chargement…')
    const css = readFileSync(resolve(__dirname, '../globals.css'), 'utf8')
    expect(css).toContain('.tw-section-loading { flex:1; display:flex; align-items:center; justify-content:center')
    expect(css).toContain('.tw-section-loading .secure-loading-spinner { --spinner-color:#d42e5b; }')
  })
})
