import crypto from 'node:crypto'
import { query } from '../../shared/server/database'

let conversationSchemaReady: Promise<void> | null = null

export async function ensureConversationSchema() {
  if (conversationSchemaReady) return conversationSchemaReady
  conversationSchemaReady = (async () => {
    await query(`CREATE TABLE IF NOT EXISTS miniapp_conversations (id TEXT PRIMARY KEY, application TEXT NOT NULL, tenant TEXT NOT NULL, external_user_id TEXT NOT NULL, title TEXT NOT NULL DEFAULT 'Michelle', status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(application, external_user_id, status))`)
    await query("CREATE TABLE IF NOT EXISTS miniapp_messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES miniapp_conversations(id), role TEXT NOT NULL CHECK(role IN ('user','assistant')), text TEXT NOT NULL, sent_at TEXT NOT NULL, edited_at TEXT, deleted_at TEXT, attachment_json TEXT)")
    await query('CREATE INDEX IF NOT EXISTS idx_miniapp_messages_conversation ON miniapp_messages(conversation_id, sent_at)')
  })().catch(error => { conversationSchemaReady = null; throw error })
  return conversationSchemaReady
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

export async function listMessages(userId: string) {
  const conversation = await getConversation(userId)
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

export async function updateConversation(userId: string, id: string, title: string) {
  await ensureConversationSchema()
  return query("UPDATE miniapp_conversations SET title=?1, updated_at=?2 WHERE id=?3 AND application='terainterface-miniapp' AND tenant='terainterface' AND external_user_id=?4", [String(title).trim().slice(0, 80) || 'Nouvelle conversation', new Date().toISOString(), id, userId])
}

export async function deleteConversation(userId: string, id: string) {
  await ensureConversationSchema()
  await query("DELETE FROM miniapp_messages WHERE conversation_id IN (SELECT id FROM miniapp_conversations WHERE id=?1 AND external_user_id=?2)", [id, userId])
  return query("DELETE FROM miniapp_conversations WHERE id=?1 AND external_user_id=?2 AND application='terainterface-miniapp' AND tenant='terainterface'", [id, userId])
}

export async function saveMessage(userId: string, role: 'user' | 'assistant', text: string, attachment?: Record<string, unknown>) {
  const clean = String(text || '').trim()
  if (!clean) throw new Error('message_required')
  const conversation = await getConversation(userId)
  const sentAt = new Date().toISOString()
  const id = crypto.randomUUID()
  await query('INSERT INTO miniapp_messages (id,conversation_id,role,text,sent_at,attachment_json) VALUES (?1,?2,?3,?4,?5,?6)', [id, String(conversation.id), role, clean, sentAt, attachment ? JSON.stringify(attachment) : null])
  await query('UPDATE miniapp_conversations SET updated_at=?1 WHERE id=?2', [sentAt, String(conversation.id)])
  return { id, role, text: clean, sent_at: sentAt, attachment_json: attachment ? JSON.stringify(attachment) : null }
}

export async function editMessage(userId: string, id: string, text: string) {
  const conversation = await getConversation(userId)
  return query("UPDATE miniapp_messages SET text=?1, edited_at=?2 WHERE id=?3 AND conversation_id=?4 AND role='user' AND deleted_at IS NULL", [String(text).trim(), new Date().toISOString(), id, String(conversation.id)])
}

export async function deleteMessage(userId: string, id: string) {
  const conversation = await getConversation(userId)
  return query("UPDATE miniapp_messages SET text='[Message supprimé]', deleted_at=?1 WHERE id=?2 AND conversation_id=?3 AND role='user' AND deleted_at IS NULL", [new Date().toISOString(), id, String(conversation.id)])
}
