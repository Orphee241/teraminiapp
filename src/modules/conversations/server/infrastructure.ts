import crypto from 'node:crypto'
import { query } from '../../shared/server/database'

let conversationSchemaReady: Promise<void> | null = null
const DEFAULT_TITLES = new Set(['', 'michelle', 'nouvelle conversation'])

export async function ensureConversationSchema() {
  if (conversationSchemaReady) return conversationSchemaReady
  conversationSchemaReady = (async () => {
    await query(`CREATE TABLE IF NOT EXISTS miniapp_conversations (id TEXT PRIMARY KEY, application TEXT NOT NULL, tenant TEXT NOT NULL, external_user_id TEXT NOT NULL, title TEXT NOT NULL DEFAULT 'Michelle', status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(application, external_user_id, status))`)
    await query("CREATE TABLE IF NOT EXISTS miniapp_messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES miniapp_conversations(id), role TEXT NOT NULL CHECK(role IN ('user','assistant')), text TEXT NOT NULL, sent_at TEXT NOT NULL, edited_at TEXT, deleted_at TEXT, attachment_json TEXT)")
    await query('CREATE INDEX IF NOT EXISTS idx_miniapp_messages_conversation ON miniapp_messages(conversation_id, sent_at)')
  })().catch(error => { conversationSchemaReady = null; throw error })
  return conversationSchemaReady
}

/** Titre court et lisible dérivé du premier message du client (sans IA, déterministe). */
export function conversationTitleFromMessage(text: string): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return 'Nouvelle conversation'
  const words = clean.split(' ')
  const short = words.slice(0, 6).join(' ')
  const title = short.length > 48 ? `${short.slice(0, 47).trimEnd()}…` : short
  const normalized = title.charAt(0).toUpperCase() + title.slice(1)
  const DEFAULT_QUESTION = /^(bonjour|salut|bonsoir|hello|coucou|hey)\b/i
  if (normalized.length <= 4 || DEFAULT_QUESTION.test(clean)) {
    if (words.length <= 1) return 'Conversation avec Michelle'
  }
  return normalized
}

function isDefaultTitle(title: unknown) {
  return DEFAULT_TITLES.has(String(title || '').trim().toLowerCase())
}

export async function getActiveConversation(userId: string) {
  await ensureConversationSchema()
  const rows = await query("SELECT * FROM miniapp_conversations WHERE application='terainterface-miniapp' AND tenant='terainterface' AND external_user_id=?1 AND status='active' LIMIT 1", [userId])
  return rows[0] || null
}

export async function getConversation(userId: string) {
  await ensureConversationSchema()
  const rows = await query("SELECT * FROM miniapp_conversations WHERE application='terainterface-miniapp' AND tenant='terainterface' AND external_user_id=?1 AND status='active' LIMIT 1", [userId])
  if (rows[0]) return rows[0]
  const now = new Date().toISOString()
  const id = crypto.randomUUID()
  try {
    await query("INSERT INTO miniapp_conversations (id,application,tenant,external_user_id,created_at,updated_at) VALUES (?1,'terainterface-miniapp','terainterface',?2,?3,?3)", [id, userId, now])
  } catch (error) {
    const existing = await query("SELECT * FROM miniapp_conversations WHERE application='terainterface-miniapp' AND tenant='terainterface' AND external_user_id=?1 AND status='active' LIMIT 1", [userId])
    if (existing[0]) return existing[0]
    throw error
  }
  return { id, application: 'terainterface-miniapp', tenant: 'terainterface', external_user_id: userId, title: 'Michelle', status: 'active', created_at: now, updated_at: now }
}

export async function getOwnedConversation(userId: string, conversationId: string) {
  await ensureConversationSchema()
  const rows = await query("SELECT * FROM miniapp_conversations WHERE id=?1 AND application='terainterface-miniapp' AND tenant='terainterface' AND external_user_id=?2 LIMIT 1", [conversationId, userId])
  return rows[0] || null
}

export async function listMessages(userId: string) {
  const conversation = await getConversation(userId)
  return { conversation, messages: await query('SELECT id,role,text,sent_at,edited_at,deleted_at,attachment_json FROM miniapp_messages WHERE conversation_id=?1 ORDER BY sent_at ASC LIMIT 500', [String(conversation.id)]) }
}

/** Messages de la conversation active, sans en créer une vide si aucune n'existe. */
export async function activeMessages(userId: string) {
  const conversation = await getActiveConversation(userId)
  if (!conversation) return { conversation: null, messages: [] }
  return { conversation, messages: await query('SELECT id,role,text,sent_at,edited_at,deleted_at,attachment_json FROM miniapp_messages WHERE conversation_id=?1 ORDER BY sent_at ASC LIMIT 500', [String(conversation.id)]) }
}

export async function listConversations(userId: string) {
  await ensureConversationSchema()
  return query("SELECT id,title,status,created_at,updated_at FROM miniapp_conversations WHERE application='terainterface-miniapp' AND tenant='terainterface' AND external_user_id=?1 ORDER BY updated_at DESC LIMIT 100", [userId])
}

export async function getConversationMessages(userId: string, conversationId: string) {
  await ensureConversationSchema()
  const conversations = await query("SELECT * FROM miniapp_conversations WHERE id=?1 AND application='terainterface-miniapp' AND tenant='terainterface' AND external_user_id=?2 LIMIT 1", [conversationId, userId])
  if (!conversations[0]) throw new Error('conversation_not_found')
  return { conversation: conversations[0], messages: await query('SELECT id,role,text,sent_at,edited_at,deleted_at,attachment_json FROM miniapp_messages WHERE conversation_id=?1 ORDER BY sent_at ASC LIMIT 500', [conversationId]) }
}

export async function createConversation(userId: string, title = 'Nouvelle conversation') {
  await ensureConversationSchema()
  const now = new Date().toISOString(); const id = crypto.randomUUID(); const cleanTitle = String(title).trim().slice(0, 80) || 'Nouvelle conversation'
  await query("UPDATE miniapp_conversations SET status='archived', updated_at=?1 WHERE application='terainterface-miniapp' AND tenant='terainterface' AND external_user_id=?2 AND status='active'", [now, userId])
  await query("INSERT INTO miniapp_conversations (id,application,tenant,external_user_id,title,status,created_at,updated_at) VALUES (?1,'terainterface-miniapp','terainterface',?2,?3,?4,'active',?3)", [id, userId, now, cleanTitle])
  return { id, title: cleanTitle, status: 'active', created_at: now, updated_at: now }
}

/** Rend la conversation ciblée courante (relance d'une ancienne conversation). */
export async function activateConversation(userId: string, conversationId: string) {
  await ensureConversationSchema()
  const target = await getOwnedConversation(userId, conversationId)
  if (!target) throw new Error('conversation_not_found')
  const now = new Date().toISOString()
  await query("UPDATE miniapp_conversations SET status='archived', updated_at=?1 WHERE application='terainterface-miniapp' AND tenant='terainterface' AND external_user_id=?2 AND status='active' AND id<>?3", [now, userId, conversationId])
  await query("UPDATE miniapp_conversations SET status='active', updated_at=?1 WHERE id=?2 AND external_user_id=?3", [now, conversationId, userId])
  return { ...target, status: 'active', updated_at: now }
}

export async function updateConversation(userId: string, id: string, title: string) {
  await ensureConversationSchema()
  return query("UPDATE miniapp_conversations SET title=?1, updated_at=?2 WHERE id=?3 AND application='terainterface-miniapp' AND tenant='terainterface' AND external_user_id=?4", [String(title).trim().slice(0, 80) || 'Nouvelle conversation', new Date().toISOString(), id, userId])
}

export async function deleteConversation(userId: string, id: string) {
  await ensureConversationSchema()
  await query("DELETE FROM miniapp_messages WHERE conversation_id IN (SELECT id FROM miniapp_conversations WHERE id=?1 AND external_user_id=?2)", [id, userId])
  return query("DELETE FROM miniapp_conversations WHERE id=?1 AND external_user_id=?2 AND application='terainterface-miniapp' AND tenant='terainterface'", [id, userId])
}

export async function saveMessage(userId: string, role: 'user' | 'assistant', text: string, attachment?: Record<string, unknown>, conversationId?: string) {
  const clean = String(text || '').trim()
  if (!clean) throw new Error('message_required')
  let conversation: any
  if (conversationId) {
    const owned = await getOwnedConversation(userId, conversationId)
    if (!owned) throw new Error('conversation_not_found')
    conversation = owned
    if (owned.status !== 'active') { await query("UPDATE miniapp_conversations SET status='archived', updated_at=?1 WHERE application='terainterface-miniapp' AND tenant='terainterface' AND external_user_id=?2 AND status='active' AND id<>?3", [new Date().toISOString(), userId, conversationId]); await query("UPDATE miniapp_conversations SET status='active' WHERE id=?1 AND external_user_id=?2", [conversationId, userId]); conversation = { ...owned, status: 'active' } }
  } else {
    conversation = await getConversation(userId)
  }
  const sentAt = new Date().toISOString()
  const id = crypto.randomUUID()
  await query('INSERT INTO miniapp_messages (id,conversation_id,role,text,sent_at,attachment_json) VALUES (?1,?2,?3,?4,?5,?6)', [id, String(conversation.id), role, clean, sentAt, attachment ? JSON.stringify(attachment) : null])
  let title = String(conversation.title || '')
  if (role === 'user' && isDefaultTitle(title)) {
    title = conversationTitleFromMessage(clean)
    await query('UPDATE miniapp_conversations SET title=?1, updated_at=?2 WHERE id=?3', [title, sentAt, String(conversation.id)])
  } else {
    await query('UPDATE miniapp_conversations SET updated_at=?1 WHERE id=?2', [sentAt, String(conversation.id)])
  }
  return { id, role, text: clean, sent_at: sentAt, attachment_json: attachment ? JSON.stringify(attachment) : null, conversation_id: String(conversation.id), conversation_title: title }
}

export async function editMessage(userId: string, id: string, text: string) {
  await ensureConversationSchema()
  return query("UPDATE miniapp_messages SET text=?1, edited_at=?2 WHERE id=?3 AND role='user' AND deleted_at IS NULL AND conversation_id IN (SELECT id FROM miniapp_conversations WHERE external_user_id=?4 AND application='terainterface-miniapp' AND tenant='terainterface')", [String(text).trim(), new Date().toISOString(), id, userId])
}

export async function deleteMessage(userId: string, id: string) {
  await ensureConversationSchema()
  return query("UPDATE miniapp_messages SET text='[Message supprimé]', attachment_json=NULL, deleted_at=?1 WHERE id=?2 AND deleted_at IS NULL AND conversation_id IN (SELECT id FROM miniapp_conversations WHERE external_user_id=?3 AND application='terainterface-miniapp' AND tenant='terainterface')", [new Date().toISOString(), id, userId])
}
