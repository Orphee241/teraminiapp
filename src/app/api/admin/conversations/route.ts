import { NextRequest, NextResponse } from 'next/server'
import { authenticate, userStaffRole, isTelegramAdmin, hasAdminSession, requireSameOrigin } from '../../_auth'
import { adminConversations, adminMessages, adminProfiles, adminConversationStats, listAdmins, lookupTelegramUser, upsertAdmin, assignUserRole, markProfileOfflineBefore, recordAuditEvent, deleteAdminRole, canAssignRole, isStaffRole } from '../../../../modules/administration/server/repository'
import type { StaffRole } from '../../../../modules/administration/permissions'
import { validTelegramId } from '../../../../lib/input-security'
import { readBoundedJson, RequestBodyLimitError } from '../../../../lib/request-body'
import { takeRateLimit } from '../../../../lib/rate-limit'
import { enforcePersistentRateLimit } from '../../../../lib/request-security'
import { enqueueTelegramNotification } from '../../../../modules/notifications/server/repository'
import { setUserPassword, userHasPassword } from '../../../../modules/client-dashboard/server/repository'
export async function GET(request: NextRequest) {
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  const role = await userStaffRole(userId)
  if (!role) return NextResponse.json({ error: 'Accès administrateur requis.' }, { status: 403 })
  if (!hasAdminSession(request, userId)) return NextResponse.json({ error: 'Authentification Administration requise.' }, { status: 403 })
  if (!takeRateLimit(`admin-read:user:${userId}`, 120, 60_000) || !takeRateLimit('admin-read:global', 3000, 60_000)) return NextResponse.json({ error: 'Trop de consultations rapprochées.' }, { status: 429 })
  const persistedLimit = await enforcePersistentRateLimit(userId, 'admin-read', 120, 3000, 60_000)
  if (!persistedLimit.available) return NextResponse.json({ error: 'Espace administrateur momentanément indisponible.' }, { status: 503 })
  if (!persistedLimit.allowed) return NextResponse.json({ error: 'Trop de consultations rapprochées.' }, { status: 429 })
  try {
    const url = new URL(request.url)
    const id = url.searchParams.get('conversation_id')
    const view = url.searchParams.get('view')
    if (view === 'admins') return NextResponse.json({ admins: await listAdmins() })
    await markProfileOfflineBefore(new Date(Date.now() - 5 * 60 * 1000).toISOString())
    return NextResponse.json(id
      ? { messages: role === 'supervisor' ? [] : await adminMessages(id), actor_role: role }
      : { conversations: await adminConversations(), profiles: await adminProfiles(), stats: await adminConversationStats(), admins: await listAdmins(), actor_role: role })
  } catch { return NextResponse.json({ error: 'Espace administrateur indisponible.' }, { status: 503 }) }
}

export async function PATCH(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const auth = await authenticate(request); if (auth.response) return auth.response
  const actorId = String(auth.user?.id || '')
  const actorRole = await userStaffRole(actorId)
  if (!actorRole || !hasAdminSession(request, actorId)) return NextResponse.json({ error: 'Authentification Administration requise.' }, { status: 403 })
  if (!takeRateLimit(`admin-role:user:${actorId}`, 20, 60_000)) return NextResponse.json({ error: 'Trop de changements de rôle rapprochés.' }, { status: 429 })
  let body: unknown
  try { body = await readBoundedJson(request, 4096) } catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Demande trop volumineuse.' : 'Données invalides.' }, { status: tooLarge ? 413 : 400 }) }
  const payload = body && typeof body === 'object' ? body as Record<string, unknown> : {}
  let telegramId = ''
  try { telegramId = validTelegramId(payload.telegram_id) } catch { return NextResponse.json({ error: 'Identifiant invalide.' }, { status: 400 }) }
  const newPassword = typeof payload.password === 'string' ? payload.password : ''
  if (newPassword && (newPassword.length < 6 || newPassword.length > 128)) return NextResponse.json({ error: 'Le mot de passe doit contenir entre 6 et 128 caractères.' }, { status: 400 })
  if (isTelegramAdmin(telegramId) && !newPassword) return NextResponse.json({ error: 'Le rôle du titulaire principal ne peut pas être modifié ici.' }, { status: 403 })
  if (isTelegramAdmin(telegramId) && payload.role) return NextResponse.json({ error: 'Le rôle du titulaire principal ne peut pas être modifié ici.' }, { status: 403 })
  // Modification du mot de passe d'un utilisateur (sans changer son rôle).
  if (newPassword && !payload.role) {
    if (actorRole !== 'admin') return NextResponse.json({ error: 'Seul un Admin peut modifier un mot de passe.' }, { status: 403 })
    try { await setUserPassword(telegramId, newPassword); await recordAuditEvent({ actorId, actorRole, action: 'staff.password.change', targetType: 'user', targetId: telegramId, metadata: {} }); return NextResponse.json({ ok: true, telegram_id: telegramId, password_changed: true }) }
    catch { return NextResponse.json({ error: 'Mot de passe impossible à enregistrer.' }, { status: 503 }) }
  }
  if (telegramId === actorId) return NextResponse.json({ error: 'Vous ne pouvez pas modifier votre propre rôle.' }, { status: 403 })
  if (!isStaffRole(payload.role) || !canAssignRole(actorRole, payload.role)) return NextResponse.json({ error: 'Vous ne pouvez pas attribuer ce rôle.' }, { status: 403 })
  try { const result = await assignUserRole(telegramId, payload.role, actorId); if (newPassword) { await setUserPassword(telegramId, newPassword) } await recordAuditEvent({ actorId, actorRole, action: 'staff.role.assign', targetType: 'user', targetId: telegramId, metadata: { role: payload.role, password_set: Boolean(newPassword) } }); void enqueueTelegramNotification({ recipientId: telegramId, eventType: 'role.changed', entityType: 'user', entityId: telegramId, idempotencyKey: `role.changed:${telegramId}:${String((result as { role_updated_at?: string })?.role_updated_at || payload.role)}`, title: 'Rôle mis à jour', body: `Votre rôle Terainterface est maintenant : ${payload.role}.`, appUrl: process.env.MINIAPP_PUBLIC_URL || 'https://t.me/Terainterface_bot?startapp' }); return NextResponse.json({ user: result }) }
  catch { return NextResponse.json({ error: 'Utilisateur introuvable ou rôle impossible à enregistrer.' }, { status: 404 }) }
}
export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const auth = await authenticate(request); if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  if (await userStaffRole(userId) !== 'admin' || !hasAdminSession(request, userId)) return NextResponse.json({ error: 'Seul un Admin peut créer un accès Admin.' }, { status: 403 })
  if (!takeRateLimit(`admin-change:user:${userId}`, 20, 60_000)) return NextResponse.json({ error: 'Trop de modifications rapprochées.' }, { status: 429 })
  const persistedLimit = await enforcePersistentRateLimit(userId, 'admin-change', 20, 600, 60_000)
  if (!persistedLimit.available) return NextResponse.json({ error: 'Espace administrateur momentanément indisponible.' }, { status: 503 })
  if (!persistedLimit.allowed) return NextResponse.json({ error: 'Trop de modifications rapprochées.' }, { status: 429 })
  let body: unknown
  try { body = await readBoundedJson(request, 4096) } catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Demande trop volumineuse.' : 'Données invalides.' }, { status: tooLarge ? 413 : 400 }) }
  let telegramId = ''; try { telegramId = validTelegramId(body && typeof body === 'object' && 'telegram_id' in body ? body.telegram_id : undefined) } catch { return NextResponse.json({ error: 'Identifiant invalide.' }, { status: 400 }) }
  const initialPassword = body && typeof body === 'object' && typeof (body as Record<string, unknown>).password === 'string' ? String((body as Record<string, unknown>).password) : ''
  if (!initialPassword) return NextResponse.json({ error: 'Attribuez un mot de passe à cet utilisateur.' }, { status: 400 })
  if (initialPassword.length < 6 || initialPassword.length > 128) return NextResponse.json({ error: 'Le mot de passe doit contenir entre 6 et 128 caractères.' }, { status: 400 })
  const requestedRole = (body && typeof body === "object" && isStaffRole((body as Record<string, unknown>).role) ? String((body as Record<string, unknown>).role) : "admin") as StaffRole
  if (!canAssignRole('admin', requestedRole)) return NextResponse.json({ error: 'Rôle invalide.' }, { status: 400 })
  try { const profile = await lookupTelegramUser(telegramId); const admin = requestedRole === 'admin' ? await upsertAdmin(profile) : await assignUserRole(telegramId, requestedRole, userId); await setUserPassword(telegramId, initialPassword); const auditId = await recordAuditEvent({ actorId: userId, actorRole: 'admin', action: 'staff.role.assign', targetType: 'user', targetId: telegramId, metadata: { role: requestedRole, source: 'admin_access', password_set: true } }); void enqueueTelegramNotification({ recipientId: telegramId, eventType: 'role.changed', entityType: 'user', entityId: telegramId, idempotencyKey: `role.changed:${telegramId}:${auditId}`, title: 'Accès Administration accordé', body: 'Votre accès Admin Terainterface a été activé.', appUrl: process.env.MINIAPP_PUBLIC_URL || 'https://t.me/Terainterface_bot?startapp' }); return NextResponse.json({ admin }) } catch { return NextResponse.json({ error: 'Administrateur impossible à enregistrer.' }, { status: 503 }) }
}
export async function DELETE(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const auth = await authenticate(request); if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  const actorRole = await userStaffRole(userId)
  if (!actorRole || !hasAdminSession(request, userId)) return NextResponse.json({ error: 'Authentification Administration requise.' }, { status: 403 })
  if (actorRole !== 'admin') return NextResponse.json({ error: 'Seul un Admin peut modifier les accès Admin.' }, { status: 403 })
  if (!takeRateLimit(`admin-change:user:${userId}`, 20, 60_000)) return NextResponse.json({ error: 'Trop de suppressions rapprochées.' }, { status: 429 })
  const persistedLimit = await enforcePersistentRateLimit(userId, 'admin-change', 20, 600, 60_000)
  if (!persistedLimit.available) return NextResponse.json({ error: 'Espace administrateur momentanément indisponible.' }, { status: 503 })
  if (!persistedLimit.allowed) return NextResponse.json({ error: 'Trop de suppressions rapprochées.' }, { status: 429 })
  let telegramId = ''
  try { telegramId = validTelegramId(new URL(request.url).searchParams.get('telegram_id')) } catch { return NextResponse.json({ error: 'Identifiant invalide.' }, { status: 400 }) }
  if (telegramId === userId) return NextResponse.json({ error: 'Vous ne pouvez pas retirer votre propre rôle.' }, { status: 400 })
  if (isTelegramAdmin(telegramId)) return NextResponse.json({ error: 'Le rôle du titulaire principal ne peut pas être retiré ici.' }, { status: 403 })
  try { await deleteAdminRole(telegramId); const auditId = await recordAuditEvent({ actorId: userId, actorRole, action: 'staff.role_remove', targetType: 'user', targetId: telegramId }); void enqueueTelegramNotification({ recipientId: telegramId, eventType: 'role.changed', entityType: 'user', entityId: telegramId, idempotencyKey: `role.changed:${telegramId}:${auditId}`, title: 'Rôle retiré', body: 'Votre rôle d’administration Terainterface a été retiré. Vous êtes redevenu un utilisateur normal.', appUrl: process.env.MINIAPP_PUBLIC_URL || 'https://t.me/Terainterface_bot?startapp' }); return NextResponse.json({ ok: true, telegram_id: telegramId, role: null }) }
  catch { return NextResponse.json({ error: 'Rôle impossible à retirer.' }, { status: 404 }) }
}
