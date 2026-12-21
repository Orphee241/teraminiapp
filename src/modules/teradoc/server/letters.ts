import crypto from 'node:crypto'
import { query } from '../../shared/server/database'
import { sanitizeTeradocLetter, letterValidationPayload, type TeradocLetter } from '../letter-schema'
import { renderLetterPdf } from './render-letter'

export { sanitizeTeradocLetter, letterValidationPayload }
export { renderLetterPdf }

let schemaReady: Promise<void> | null = null

async function ensureSchema() {
  if (schemaReady) return schemaReady
  schemaReady = (async () => {
    await query(`CREATE TABLE IF NOT EXISTS teradoc_documents (
      id TEXT PRIMARY KEY,
      owner_telegram_id TEXT NOT NULL,
      document_type TEXT NOT NULL,
      template_id TEXT NOT NULL,
      title TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','GENERATED')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`)
    await query('CREATE INDEX IF NOT EXISTS idx_teradoc_documents_owner_updated ON teradoc_documents(owner_telegram_id, updated_at)')
  })().catch(error => { schemaReady = null; throw error })
  return schemaReady
}

export async function createLetterDraft(ownerId: string, input: unknown) {
  const letter = sanitizeTeradocLetter(input)
  await ensureSchema()
  const id = crypto.randomUUID(); const now = new Date().toISOString()
  await query('INSERT INTO teradoc_documents (id,owner_telegram_id,document_type,template_id,title,payload_json,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
    [id, ownerId, 'letter', letter.templateId, letter.title, JSON.stringify(letter), 'GENERATED', now, now])
  return { id, owner_telegram_id: ownerId, document_type: 'letter', template_id: letter.templateId, title: letter.title, status: 'GENERATED', created_at: now, updated_at: now }
}

export async function updateLetterDraft(ownerId: string, id: string, input: unknown) {
  const letter = sanitizeTeradocLetter(input)
  await ensureSchema()
  const now = new Date().toISOString()
  const rows = await query("UPDATE teradoc_documents SET template_id=?,title=?,payload_json=?,status='GENERATED',updated_at=? WHERE id=? AND owner_telegram_id=? AND document_type=? RETURNING id",
    [letter.templateId, letter.title, JSON.stringify(letter), now, id, ownerId, 'letter'])
  if (!rows[0]) return null
  return getLetterDocument(ownerId, id)
}

export async function getLetterDocument(ownerId: string, id: string) {
  await ensureSchema()
  const rows = await query('SELECT id,owner_telegram_id,document_type,template_id,title,payload_json,status,created_at,updated_at FROM teradoc_documents WHERE id=? AND owner_telegram_id=? AND document_type=? LIMIT 1', [id, ownerId, 'letter'])
  const row = rows[0] as Record<string, unknown> | undefined
  if (!row) return null
  return { ...row, payload: JSON.parse(String(row.payload_json)) as TeradocLetter }
}

export async function listLetterDocuments(ownerId: string) {
  await ensureSchema()
  return query("SELECT id,document_type,template_id,title,status,created_at,updated_at FROM teradoc_documents WHERE owner_telegram_id=? AND document_type='letter' ORDER BY updated_at DESC LIMIT 100", [ownerId])
}

export async function deleteLetterDocuments(ownerId: string, ids: string[]) {
  await ensureSchema()
  if (!ids.length) return []
  const placeholders = ids.map(() => '?').join(',')
  const rows = await query(`DELETE FROM teradoc_documents WHERE owner_telegram_id=? AND document_type='letter' AND id IN (${placeholders}) RETURNING id`, [ownerId, ...ids])
  return rows.map((row: Record<string, unknown>) => String(row.id))
}

export async function markLetterGenerated(ownerId: string, id: string) {
  await ensureSchema()
  const now = new Date().toISOString()
  const rows = await query("UPDATE teradoc_documents SET status='GENERATED',updated_at=? WHERE id=? AND owner_telegram_id=? AND document_type='letter' RETURNING id", [now, id, ownerId])
  return Boolean(rows[0])
}

/** Tous les documents Teradoc (CV et lettres) pour « Mes documents ». */
export async function listAllTeradocDocuments(ownerId: string) {
  await ensureSchema()
  return query('SELECT id,document_type,template_id,title,status,created_at,updated_at FROM teradoc_documents WHERE owner_telegram_id=? AND document_type IN (\'cv\',\'letter\') ORDER BY updated_at DESC LIMIT 200', [ownerId])
}

/** Suppression groupée (CV et lettres) pour l'archive « Mes documents ». */
export async function deleteTeradocDocuments(ownerId: string, ids: string[]) {
  await ensureSchema()
  if (!ids.length) return []
  const placeholders = ids.map(() => '?').join(',')
  const rows = await query(`DELETE FROM teradoc_documents WHERE owner_telegram_id=? AND document_type IN ('cv','letter') AND id IN (${placeholders}) RETURNING id`, [ownerId, ...ids])
  return rows.map((row: Record<string, unknown>) => String(row.id))
}
