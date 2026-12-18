import crypto from 'node:crypto'
import { query } from '../../shared/server/database'
import { ensureProfileSchema, upsertProfile } from '../../profiles/server/repository'
import { ensureConversationSchema } from '../../conversations/server/repository'
import { requestTimeout } from '../../../lib/external-service'

let administrationSchemaReady: Promise<void> | null = null

async function ensureAdministrationSchema() {
  if (administrationSchemaReady) return administrationSchemaReady
  administrationSchemaReady = (async () => {
    await ensureProfileSchema()
    await ensureConversationSchema()
    await query("CREATE TABLE IF NOT EXISTS miniapp_admins (telegram_id TEXT PRIMARY KEY, username TEXT NOT NULL DEFAULT '', first_name TEXT NOT NULL DEFAULT '', last_name TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'admin', role_assigned_by TEXT NOT NULL DEFAULT '', role_updated_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)")
    await query("CREATE TABLE IF NOT EXISTS miniapp_audit_log (id TEXT PRIMARY KEY, actor_telegram_id TEXT NOT NULL, actor_role TEXT NOT NULL, action TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', metadata_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL)")
    await query('CREATE INDEX IF NOT EXISTS idx_miniapp_audit_created ON miniapp_audit_log(created_at)')
    for (const column of ["role TEXT NOT NULL DEFAULT 'admin'", "role_assigned_by TEXT NOT NULL DEFAULT ''", "role_updated_at TEXT NOT NULL DEFAULT ''"]) {
      try { await query(`ALTER TABLE miniapp_admins ADD COLUMN ${column}`) } catch { /* Existing deployments already have this role column. */ }
    }
  })().catch(error => { administrationSchemaReady = null; throw error })
  return administrationSchemaReady
}

export async function adminProfiles() { await ensureAdministrationSchema(); return query("SELECT p.telegram_id,p.username,p.first_name,p.last_name,p.language_code,p.photo_url,p.email,p.phone,p.address,p.company_name,p.nif,p.rccm,p.created_at,p.updated_at,p.last_app_visit_at,a.role,CASE WHEN p.last_app_visit_at != '' AND (strftime('%s','now') - strftime('%s',p.last_app_visit_at)) >= 0 AND (strftime('%s','now') - strftime('%s',p.last_app_visit_at)) < 180 THEN 1 ELSE 0 END AS is_online, COUNT(DISTINCT c.id) AS conversation_count FROM miniapp_profiles p LEFT JOIN miniapp_conversations c ON c.external_user_id=p.telegram_id AND c.application='terainterface-miniapp' AND c.tenant='terainterface' LEFT JOIN miniapp_admins a ON a.telegram_id=p.telegram_id GROUP BY p.telegram_id ORDER BY COALESCE(p.last_app_visit_at,p.updated_at) DESC LIMIT 500") }
export async function adminAuditLog(limit = 200) {
  await ensureAdministrationSchema()
  const rows = await query("SELECT l.id,l.actor_telegram_id,l.actor_role,l.action,l.target_type,l.target_id,l.reason,l.metadata_json,l.created_at, COALESCE(NULLIF(actor.first_name || ' ' || actor.last_name, ' '), actor.username, '') AS actor_name, actor.username AS actor_username, actor.phone AS actor_phone, target.first_name AS target_first_name, target.last_name AS target_last_name, target.username AS target_username, d.type_document AS document_type, d.numero AS document_number FROM miniapp_audit_log l LEFT JOIN miniapp_profiles actor ON actor.telegram_id=l.actor_telegram_id LEFT JOIN miniapp_profiles target ON target.telegram_id=l.target_id LEFT JOIN documents d ON l.target_type='document' AND CAST(d.id AS TEXT)=l.target_id ORDER BY l.created_at DESC LIMIT ?1", [Math.min(Math.max(limit, 1), 500)])
  return rows.map((row: Record<string, unknown>) => { try { const meta = JSON.parse(String(row.metadata_json || '{}')); if (meta && typeof meta === 'object' && !Array.isArray(meta)) { if (!meta.document_type && row.document_type) meta.document_type = row.document_type; if (!meta.document_number && row.document_number) meta.document_number = row.document_number } row.metadata_json = JSON.stringify(meta) } catch { /* ignore malformed legacy metadata */ } return row })
}
export async function recordAuditEvent(event: { actorId: string; actorRole: string; action: string; targetType: string; targetId: string; reason?: string; metadata?: Record<string, unknown> }) { await ensureAdministrationSchema(); const id = crypto.randomUUID(); await query('INSERT INTO miniapp_audit_log (id,actor_telegram_id,actor_role,action,target_type,target_id,reason,metadata_json,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)', [id, event.actorId, event.actorRole, event.action, event.targetType, event.targetId, event.reason || '', JSON.stringify(event.metadata || {}), new Date().toISOString()]); return id }
export async function markProfileOfflineBefore(cutoffIso: string) { await ensureAdministrationSchema(); return query("UPDATE miniapp_profiles SET is_online=0 WHERE last_app_visit_at = '' OR last_app_visit_at < ?1", [cutoffIso]) }
export async function lookupTelegramUser(telegramId: string) { await ensureAdministrationSchema(); const rows = await query('SELECT telegram_id,username,first_name,last_name FROM miniapp_profiles WHERE telegram_id=?1 LIMIT 1', [telegramId]); if (rows[0] && (rows[0].username || rows[0].first_name || rows[0].last_name)) return rows[0]; const token = process.env.TELEGRAM_BOT_TOKEN || process.env.TERAINTERFACE_TELEGRAM_BOT_TOKEN || ''; if (token) { try { const response = await fetch(`https://api.telegram.org/bot${token}/getChat?chat_id=${encodeURIComponent(telegramId)}`, { cache: 'no-store', signal: requestTimeout(5_000) }); const payload = await response.json() as { ok?: boolean; result?: { username?: string; first_name?: string; last_name?: string } }; if (payload.ok && payload.result) { const profile = { telegram_id: telegramId, username: payload.result.username || '', first_name: payload.result.first_name || '', last_name: payload.result.last_name || '', language_code: '', photo_url: '' }; await upsertProfile(profile); return profile } } catch { /* Keep the ID usable when Telegram cannot resolve the chat. */ } } return rows[0] || { telegram_id: telegramId, username: '', first_name: '', last_name: '' } }
export async function adminConversationStats() { await ensureAdministrationSchema(); const rows = await query("SELECT COUNT(*) AS conversations, COUNT(DISTINCT external_user_id) AS users FROM miniapp_conversations WHERE application='terainterface-miniapp' AND tenant='terainterface'"); const messages = await query("SELECT COUNT(*) AS messages FROM miniapp_messages m JOIN miniapp_conversations c ON c.id=m.conversation_id WHERE c.application='terainterface-miniapp' AND c.tenant='terainterface'"); return { ...(rows[0] || {}), ...(messages[0] || {}) } }
export async function adminConversations() { await ensureAdministrationSchema(); return query("SELECT c.id,c.external_user_id,c.title,c.status,c.created_at,c.updated_at,p.username AS username,p.first_name AS first_name,p.last_name AS last_name FROM miniapp_conversations c LEFT JOIN miniapp_profiles p ON p.telegram_id=c.external_user_id WHERE c.application='terainterface-miniapp' AND c.tenant='terainterface' ORDER BY c.updated_at DESC LIMIT 500") }
export async function adminMessages(id: string) { await ensureAdministrationSchema(); return query(`SELECT m.id,m.role,m.text,m.sent_at,m.edited_at,m.deleted_at,m.attachment_json FROM miniapp_messages m JOIN miniapp_conversations c ON c.id=m.conversation_id WHERE c.id=?1 AND c.application='terainterface-miniapp' AND c.tenant='terainterface' ORDER BY m.sent_at ASC LIMIT 1000`, [id]) }
export async function listAdmins() { await ensureAdministrationSchema(); return query('SELECT telegram_id,username,first_name,last_name,role,role_assigned_by,role_updated_at,created_at,updated_at FROM miniapp_admins ORDER BY created_at ASC LIMIT 500') }
export async function isStoredAdmin(telegramId: string) { await ensureAdministrationSchema(); const rows = await query('SELECT telegram_id FROM miniapp_admins WHERE telegram_id=?1 LIMIT 1', [telegramId]); return Boolean(rows[0]) }
export async function getUserRole(telegramId: string) { await ensureAdministrationSchema(); const rows = await query('SELECT role FROM miniapp_admins WHERE telegram_id=?1 LIMIT 1', [telegramId]); return rows[0]?.role || null }
export async function upsertAdmin(admin: Record<string, string>) { await ensureAdministrationSchema(); const now = new Date().toISOString(); await query("INSERT INTO miniapp_admins (telegram_id,username,first_name,last_name,role,role_assigned_by,role_updated_at,created_at,updated_at) VALUES (?1,?2,?3,?4,'admin','bootstrap',?5,?5,?5) ON CONFLICT(telegram_id) DO UPDATE SET username=excluded.username,first_name=excluded.first_name,last_name=excluded.last_name,updated_at=excluded.updated_at", [admin.telegram_id, admin.username || '', admin.first_name || '', admin.last_name || '', now]); const admins = await listAdmins(); return admins.find((item: Record<string, unknown>) => item.telegram_id === admin.telegram_id) }
export async function assignUserRole(telegramId: string, role: string, assignedBy: string) { await ensureAdministrationSchema(); const now = new Date().toISOString(); await query("INSERT INTO miniapp_admins (telegram_id,username,first_name,last_name,role,role_assigned_by,role_updated_at,created_at,updated_at) SELECT telegram_id,username,first_name,last_name,?2,?3,?4,?4,?4 FROM miniapp_profiles WHERE telegram_id=?1 ON CONFLICT(telegram_id) DO UPDATE SET role=excluded.role,role_assigned_by=excluded.role_assigned_by,role_updated_at=excluded.role_updated_at,updated_at=excluded.updated_at", [telegramId, role, assignedBy, now]); const rows = await query('SELECT telegram_id,username,first_name,last_name,role,role_assigned_by,role_updated_at,created_at,updated_at FROM miniapp_admins WHERE telegram_id=?1 LIMIT 1', [telegramId]); if (!rows[0]) throw new Error('profile_not_found'); return rows[0] }
export async function deleteAdminRole(telegramId: string) { await ensureAdministrationSchema(); const result = await query('DELETE FROM miniapp_admins WHERE telegram_id=?1', [telegramId]); if (!result) throw new Error('role_remove_failed'); return { ok: true } }
export async function deleteAdmin(telegramId: string) { return deleteAdminRole(telegramId) }


const SETTINGS_EDITABLE_KEYS = new Set([
  'entreprise_nom','entreprise_quartier','entreprise_commune','entreprise_province','entreprise_pays','entreprise_telephone','entreprise_email','entreprise_site','entreprise_nif','entreprise_capital','entreprise_gerant','entreprise_associe','entreprise_annee_creation','entreprise_monnaie','entreprise_services',
  'terainterface_offres_services_whatsapp','tarifs_terainterface_officiels','portrait_formats_tarifs','portrait_tarif_format_choisi_seulement',
  'contact_direct_whatsapp','autorisation_contact_direct',
])

export async function listCompanySettings() {
  await ensureAdministrationSchema()
  const keys = Array.from(SETTINGS_EDITABLE_KEYS)
  const placeholders = keys.map((_, i) => `?${i + 1}`).join(',')
  const rows = await query(`SELECT cle, valeur, description FROM parametres WHERE cle IN (${placeholders})`, keys) as Array<{ cle: string; valeur: string; description: string }>
  return rows.map(row => ({ key: row.cle, value: row.valeur || '', description: row.description || '' }))
}

export async function updateCompanySetting(key: string, value: string) {
  if (!SETTINGS_EDITABLE_KEYS.has(key)) throw new Error('SETTING_NOT_ALLOWED')
  await ensureAdministrationSchema()
  const existing = await query('SELECT cle FROM parametres WHERE cle = ?1 LIMIT 1', [key]) as Array<{ cle: string }>
  if (existing.length === 0) throw new Error('SETTING_NOT_FOUND')
  await query('UPDATE parametres SET valeur = ?1 WHERE cle = ?2', [String(value ?? '').slice(0, 8000), key])
}
