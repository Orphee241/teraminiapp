import crypto from 'node:crypto'
import { query } from '../../shared/server/database'
import { ensureProfileSchema } from '../../profiles/server/repository'
import { ensureClientOrganization as ensureTeamOrganization, ensureTeamSchema } from '../../teams/server/team-repository'
import { ensureConversationSchema } from '../../conversations/server/repository'
import { canAssignRole, canPerform, isStaffRole, type StaffAction, type StaffRole } from '../../administration/permissions'

let clientDashboardSchemaReady: Promise<void> | null = null
const ORG_ID_PREFIX = 'client:'

/** Tables du tableau de bord client : sessions mot de passe et journal de l'organisation. */
export async function ensureClientDashboardSchema() {
  if (clientDashboardSchemaReady) return clientDashboardSchemaReady
  clientDashboardSchemaReady = (async () => {
    await ensureProfileSchema()
    await ensureConversationSchema()
    // Le schéma des organisations vient du module équipe : on l'initialise sans le réimplémenter.
    await ensureTeamSchema()
    await query("CREATE TABLE IF NOT EXISTS miniapp_client_sessions (owner_telegram_id TEXT PRIMARY KEY, password_hash TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_login_at TEXT NOT NULL DEFAULT '')")
    await query("CREATE TABLE IF NOT EXISTS miniapp_dashboard_credentials (telegram_id TEXT PRIMARY KEY, password_hash TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_login_at TEXT NOT NULL DEFAULT '')")
    await query("CREATE TABLE IF NOT EXISTS miniapp_organization_audit_log (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL, actor_telegram_id TEXT NOT NULL, actor_role TEXT NOT NULL, action TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', metadata_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL)")
    await query('CREATE INDEX IF NOT EXISTS idx_miniapp_org_audit_org_created ON miniapp_organization_audit_log(organization_id, created_at)')
  })().catch(error => { clientDashboardSchemaReady = null; throw error })
  return clientDashboardSchemaReady
}

/** L'organisation cliente d'un propriétaire (le premier utilisateur qui se connecte est le propriétaire). */
export async function ensureClientOrganizationRecord(ownerTelegramId: string, name = '') {
  if (!/^\d{1,20}$/.test(ownerTelegramId)) throw new Error('invalid_owner')
  await ensureClientDashboardSchema()
  const now = new Date().toISOString()
  const organizationId = `${ORG_ID_PREFIX}${ownerTelegramId}`
  await ensureTeamOrganization(ownerTelegramId, name)
  return organizationId
}

/** L'organisation dont l'utilisateur est propriétaire (ou null). */
export async function ownedOrganization(ownerTelegramId: string) {
  await ensureClientDashboardSchema()
  const rows = await query('SELECT id,owner_telegram_id,name,created_at,updated_at FROM miniapp_organizations WHERE owner_telegram_id=?1 AND scope=\'client\' LIMIT 1', [ownerTelegramId])
  return rows[0] || null
}

/** L'organisation à laquelle appartient un membre actif (null s'il n'y en a pas). */
export async function memberOrganization(telegramId: string) {
  await ensureClientDashboardSchema()
  const rows = await query(`SELECT o.id,o.owner_telegram_id,o.name,m.role,m.status FROM miniapp_organization_memberships m JOIN miniapp_organizations o ON o.id=m.organization_id
    WHERE m.telegram_id=?1 AND m.status='active' AND o.scope='client' LIMIT 1`, [telegramId])
  return rows[0] || null
}

/** Rôle de l'utilisateur dans l'organisation cliente (admin du propriétaire, ou rôle attribué). */
export async function organizationRole(telegramId: string): Promise<StaffRole | null> {
  await ensureClientDashboardSchema()
  const membership = await memberOrganization(telegramId)
  if (!membership) return null
  if (String(membership.owner_telegram_id) === telegramId) return 'admin'
  return isStaffRole(membership.role) ? membership.role : null
}

export async function organizationPermission(telegramId: string, action: StaffAction): Promise<boolean | null> {
  const role = await organizationRole(telegramId)
  return role ? canPerform(role, action) : null
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16)
  const n = 16_384, r = 8, p = 1
  const digest = crypto.scryptSync(password, salt, 32, { N: n, r, p, maxmem: 64 * 1024 * 1024 })
  return `scrypt$${n}$${r}$${p}$${salt.toString('hex')}$${digest.toString('hex')}`
}

export function verifyClientPassword(password: string, encoded: string): boolean {
  const [, nText, rText, pText, saltText, digestText] = String(encoded || '').split('$')
  const n = Number(nText), r = Number(rText), p = Number(pText)
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p) || !saltText || !digestText || !/^[a-f0-9]+$/i.test(digestText)) return false
  try {
    const salt = Uint8Array.from(Buffer.from(saltText, 'hex')); const expected = Uint8Array.from(Buffer.from(digestText, 'hex'))
    const actual = Uint8Array.from(crypto.scryptSync(password, salt, expected.length, { N: n, r, p, maxmem: Math.max(32 * 1024 * 1024, 128 * n * r + 1024) }))
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
  } catch { return false }
}

/** Mot de passe personnel d'un membre du tableau de bord (chaque utilisateur a le sien). */
export async function userHasPassword(telegramId: string) {
  await ensureClientDashboardSchema()
  const rows = await query('SELECT password_hash FROM miniapp_dashboard_credentials WHERE telegram_id=?1 LIMIT 1', [telegramId])
  return Boolean(rows[0]?.password_hash)
}

export async function setUserPassword(telegramId: string, password: string) {
  if (password.length < 6 || password.length > 128) throw new Error('password_invalid')
  await ensureClientDashboardSchema()
  const now = new Date().toISOString()
  await query(`INSERT INTO miniapp_dashboard_credentials (telegram_id,password_hash,created_at,updated_at) VALUES (?1,?2,?3,?3)
    ON CONFLICT(telegram_id) DO UPDATE SET password_hash=excluded.password_hash,updated_at=excluded.updated_at`, [telegramId, hashPassword(password), now])
}

export async function verifyUserPassword(telegramId: string, password: string) {
  await ensureClientDashboardSchema()
  const rows = await query('SELECT password_hash FROM miniapp_dashboard_credentials WHERE telegram_id=?1 LIMIT 1', [telegramId])
  if (!rows[0]?.password_hash) return false
  return verifyClientPassword(password, String(rows[0].password_hash))
}

export async function touchClientLogin(telegramId: string) {
  await ensureClientDashboardSchema()
  await query('UPDATE miniapp_dashboard_credentials SET last_login_at=?1 WHERE telegram_id=?2', [new Date().toISOString(), telegramId])
}

export async function listOrganizationMembers(organizationId: string) {
  await ensureClientDashboardSchema()
  return query(`SELECT m.telegram_id,m.role,m.status,m.assigned_by,m.created_at,m.updated_at,p.username,p.first_name,p.last_name,p.phone,p.photo_url,p.language_code,p.last_app_visit_at,p.is_online,p.created_at AS profile_created_at
    FROM miniapp_organization_memberships m LEFT JOIN miniapp_profiles p ON p.telegram_id=m.telegram_id
    WHERE m.organization_id=?1 AND m.status='active' ORDER BY m.created_at ASC`, [organizationId])
}

export async function listOrganizationProfiles(organizationId: string) {
  await ensureClientDashboardSchema()
  return query(`SELECT p.telegram_id,p.username,p.first_name,p.last_name,p.phone,p.photo_url,p.last_app_visit_at,p.is_online,m.role,m.created_at AS member_since
    FROM miniapp_organization_memberships m JOIN miniapp_profiles p ON p.telegram_id=m.telegram_id
    WHERE m.organization_id=?1 AND m.status='active' ORDER BY p.last_app_visit_at DESC`, [organizationId])
}

/** Résout un membre par identifiant, pseudo ou nom (insensible à la casse). */
export async function resolveMemberIdentifier(input: string) {
  const value = String(input || '').trim()
  if (/^\d{1,20}$/.test(value)) return { telegram_id: value, multiple: false }
  if (!value) throw new Error('invalid_member')
  const needle = value.replace(/^@/, '').toLowerCase()
  const rows = await query(`SELECT telegram_id,username,first_name,last_name FROM miniapp_profiles
    WHERE lower(COALESCE(username,''))=?1 OR lower(trim(COALESCE(first_name,'') || ' ' || COALESCE(last_name,''))) LIKE ?2 OR lower(COALESCE(first_name,''))=?1 OR lower(COALESCE(last_name,''))=?1
    LIMIT 10`, [needle, `%${needle}%`])
  if (!rows.length) throw new Error('member_not_found')
  const exact = rows.find((row: Record<string, unknown>) => String(row.username || '').toLowerCase() === needle || `${row.first_name || ''} ${row.last_name || ''}`.trim().toLowerCase() === needle)
  const chosen = exact || (rows.length === 1 ? rows[0] : null)
  if (!chosen) throw new Error('member_ambiguous')
  return { telegram_id: String(chosen.telegram_id), multiple: false }
}

export async function inviteOrganizationMember(ownerTelegramId: string, actorTelegramId: string, actorRole: StaffRole, memberTelegramId: string, role: StaffRole, password?: string) {
  if (!/^\d{1,20}$/.test(memberTelegramId)) throw new Error('invalid_member')
  if (!isStaffRole(role) || !canAssignRole(actorRole, role)) throw new Error('role_not_allowed')
  if (String(actorTelegramId) !== String(ownerTelegramId)) throw new Error('owner_required')
  const organizationId = await ensureClientOrganizationRecord(ownerTelegramId)
  const existingProfile = await query('SELECT telegram_id,username,first_name,last_name FROM miniapp_profiles WHERE telegram_id=?1 LIMIT 1', [memberTelegramId])
  if (!existingProfile[0]) throw new Error('member_not_found')
  const now = new Date().toISOString()
  await query(`INSERT INTO miniapp_organization_memberships (id,organization_id,telegram_id,role,status,assigned_by,created_at,updated_at)
    VALUES (?1,?2,?3,?4,'active',?5,?6,?6) ON CONFLICT(organization_id,telegram_id) DO UPDATE SET role=excluded.role,status='active',assigned_by=excluded.assigned_by,updated_at=excluded.updated_at`, [crypto.randomUUID(), organizationId, memberTelegramId, role, actorTelegramId, now])
  if (typeof password === 'string' && password.length) { await setUserPassword(memberTelegramId, password) }
  return { telegram_id: memberTelegramId, role, organization_id: organizationId }
}

export async function changeOrganizationMemberRole(ownerTelegramId: string, actorTelegramId: string, actorRole: StaffRole, memberTelegramId: string, role: StaffRole) {
  if (memberTelegramId === ownerTelegramId) throw new Error('owner_role_locked')
  if (!isStaffRole(role) || !canAssignRole(actorRole, role)) throw new Error('role_not_allowed')
  if (String(actorTelegramId) !== String(ownerTelegramId)) throw new Error('owner_required')
  const organizationId = await ensureClientOrganizationRecord(ownerTelegramId)
  await query(`UPDATE miniapp_organization_memberships SET role=?1,updated_at=?2 WHERE organization_id=?3 AND telegram_id=?4 AND status='active'`, [role, new Date().toISOString(), organizationId, memberTelegramId])
  return { telegram_id: memberTelegramId, role }
}

export async function revokeOrganizationMember(ownerTelegramId: string, actorTelegramId: string, actorRole: StaffRole, memberTelegramId: string) {
  if (memberTelegramId === ownerTelegramId) throw new Error('owner_role_locked')
  if (!canPerform(actorRole, 'assign-role')) throw new Error('role_not_allowed')
  if (String(actorTelegramId) !== String(ownerTelegramId)) throw new Error('owner_required')
  const organizationId = await ensureClientOrganizationRecord(ownerTelegramId)
  await query("UPDATE miniapp_organization_memberships SET status='revoked',updated_at=?1 WHERE organization_id=?2 AND telegram_id=?3", [new Date().toISOString(), organizationId, memberTelegramId])
}

export async function listOrganizationConversations(organizationId: string, memberIds: string[]) {
  await ensureClientDashboardSchema()
  if (!memberIds.length) return []
  const placeholders = memberIds.map((_, index) => `?${index + 2}`).join(',')
  return query(`SELECT c.id,c.external_user_id,c.title,c.status,c.created_at,c.updated_at,p.username AS username,p.first_name AS first_name,p.last_name AS last_name
    FROM miniapp_conversations c LEFT JOIN miniapp_profiles p ON p.telegram_id=c.external_user_id
    WHERE c.application='terainterface-miniapp' AND c.tenant='terainterface' AND c.external_user_id IN (${placeholders})
    ORDER BY c.updated_at DESC LIMIT 100`, [organizationId, ...memberIds])
}

export async function listOrganizationMessages(organizationId: string, conversationId: string) {
  await ensureClientDashboardSchema()
  return query(`SELECT m.id,m.role,m.text,m.sent_at,m.edited_at,m.deleted_at,m.attachment_json FROM miniapp_messages m
    JOIN miniapp_conversations c ON c.id=m.conversation_id
    WHERE c.id=?1 AND c.application='terainterface-miniapp' AND c.tenant='terainterface' LIMIT 500`, [conversationId])
}

export async function organizationStats(organizationId: string, memberIds: string[]) {
  await ensureClientDashboardSchema()
  const members = memberIds.length
  let conversations = 0, messages = 0
  if (members) {
    const placeholders = memberIds.map((_, index) => `?${index + 1}`).join(',')
    const convRows = await query(`SELECT COUNT(*) AS conversations FROM miniapp_conversations WHERE application='terainterface-miniapp' AND tenant='terainterface' AND external_user_id IN (${placeholders})`, memberIds)
    conversations = Number(convRows[0]?.conversations || 0)
    const msgRows = await query(`SELECT COUNT(*) AS messages FROM miniapp_messages m JOIN miniapp_conversations c ON c.id=m.conversation_id WHERE c.application='terainterface-miniapp' AND c.tenant='terainterface' AND c.external_user_id IN (${placeholders})`, memberIds)
    messages = Number(msgRows[0]?.messages || 0)
  }
  return { members, conversations, messages }
}

export async function recordOrganizationAudit(event: { organizationId: string; actorTelegramId: string; actorRole: string; action: string; targetType: string; targetId: string; reason?: string; metadata?: Record<string, unknown> }) {
  await ensureClientDashboardSchema()
  const id = crypto.randomUUID()
  await query('INSERT INTO miniapp_organization_audit_log (id,organization_id,actor_telegram_id,actor_role,action,target_type,target_id,reason,metadata_json,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)', [id, event.organizationId, event.actorTelegramId, event.actorRole, event.action, event.targetType, event.targetId, event.reason || '', JSON.stringify(event.metadata || {}), new Date().toISOString()])
  return id
}

export async function organizationAuditLog(organizationId: string, limit = 200) {
  await ensureClientDashboardSchema()
  const rows = await query(`SELECT l.id,l.actor_telegram_id,l.actor_role,l.action,l.target_type,l.target_id,l.reason,l.metadata_json,l.created_at,
    COALESCE(NULLIF(actor.first_name || ' ' || actor.last_name, ' '), actor.username, '') AS actor_name, actor.username AS actor_username, actor.phone AS actor_phone,
    target.first_name AS target_first_name, target.last_name AS target_last_name, target.username AS target_username
    FROM miniapp_organization_audit_log l LEFT JOIN miniapp_profiles actor ON actor.telegram_id=l.actor_telegram_id LEFT JOIN miniapp_profiles target ON target.telegram_id=l.target_id
    WHERE l.organization_id=?1 ORDER BY l.created_at DESC LIMIT ?2`, [organizationId, Math.min(Math.max(limit, 1), 500)])
  return rows
}
