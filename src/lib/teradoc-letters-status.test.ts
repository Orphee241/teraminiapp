import { beforeEach, describe, expect, it, vi } from 'vitest'

const queryMock = vi.fn()
vi.mock('../modules/shared/server/database', () => ({ query: (...args: unknown[]) => queryMock(...args) }))

import { createLetterDraft, updateLetterDraft } from '../modules/teradoc/server/letters'

const letter = {
  templateId: 'job-application' as const,
  title: 'Demande d’emploi',
  sender: 'NOM Prénom\nAdresse',
  recipient: 'A\nMonsieur le Directeur',
  city: 'Ntoum',
  subject: 'Demande d’emploi',
  body: 'Madame, Monsieur,\n\nJe vous soumets ma candidature pour ce poste.',
  signatureName: 'NOM Prénom',
}

describe('Lettres Teradoc — statut après enregistrement', () => {
  beforeEach(() => { queryMock.mockReset() })

  it('enregistre une nouvelle lettre directement au statut GENERATED (jamais Brouillon)', async () => {
    queryMock.mockImplementation((sql: string) => {
      if (sql.startsWith('INSERT INTO teradoc_documents')) return Promise.resolve([])
      if (sql.startsWith('SELECT id')) return Promise.resolve([{ id: 'letter-1', owner_telegram_id: 'owner', document_type: 'letter', template_id: 'job-application', title: 'Demande d’emploi', payload_json: JSON.stringify(letter), status: 'GENERATED', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z' }])
      return Promise.resolve([])
    })
    const created = await createLetterDraft('owner', letter)
    expect(created.status).toBe('GENERATED')
    const insert = queryMock.mock.calls.find(call => String(call[0]).startsWith('INSERT INTO teradoc_documents'))
    expect(insert).toBeTruthy()
    expect(insert![1]).toContain('GENERATED')
    expect(insert![1]).not.toContain('DRAFT')
  })

  it('repasse une lettre existante en GENERATED à la mise à jour', async () => {
    queryMock.mockImplementation((sql: string) => {
      if (sql.startsWith('UPDATE teradoc_documents')) return Promise.resolve([{ id: 'letter-1' }])
      if (sql.startsWith('SELECT id')) return Promise.resolve([{ id: 'letter-1', owner_telegram_id: 'owner', document_type: 'letter', template_id: 'job-application', title: 'Demande d’emploi', payload_json: JSON.stringify(letter), status: 'GENERATED', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z' }])
      return Promise.resolve([])
    })
    const updated = await updateLetterDraft('owner', 'letter-1', letter)
    expect((updated as unknown as { status?: string } | null)?.status).toBe('GENERATED')
    const update = queryMock.mock.calls.find(call => String(call[0]).startsWith('UPDATE teradoc_documents'))
    expect(String(update![0])).toContain("status='GENERATED'")
  })
})
