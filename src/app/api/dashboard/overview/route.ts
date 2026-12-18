import { NextRequest, NextResponse } from 'next/server'
import { authenticate, requireSameOrigin, userStaffRole } from '../../_auth'
import { hasDashboardSession } from '../../../../lib/dashboard-session'
import {
  ownedOrganization, memberOrganization, organizationRole, organizationPermission,
  listOrganizationMembers, listOrganizationProfiles, listOrganizationConversations, listOrganizationMessages,
  organizationStats, organizationAuditLog, recordOrganizationAudit,
  inviteOrganizationMember, changeOrganizationMemberRole, revokeOrganizationMember, resolveMemberIdentifier, setUserPassword,
} from '../../../../modules/client-dashboard/server/repository'
import { isStaffRole } from '../../../../modules/administration/permissions'
import { validTelegramId } from '../../../../lib/input-security'
import { readBoundedJson, RequestBodyLimitError } from '../../../../lib/request-body'
import { takeRateLimit } from '../../../../lib/rate-limit'

/** Accès au tableau de bord de la structure cliente : propriétaire ou membre actif avec session déverrouillée. */
async function dashboardContext(request: NextRequest) {
  const auth = await authenticate(request)
  if (auth.response) return { response: auth.response, userId: '', organization: null as null | { id: string; owner_telegram_id: string; name: string }, role: null as null | ReturnType<typeof organizationRole> extends Promise<infer T> ? T : never }
  const userId = String(auth.user?.id || '')
  if (await userStaffRole(userId).catch(() => null)) return { response: NextResponse.json({ error: 'Ce tableau de bord est réservé aux structures clientes.' }, { status: 403 }), userId, organization: null, role: null }
  const membership = await memberOrganization(userId).catch(() => null)
  if (!membership) return { response: NextResponse.json({ error: 'Accès au tableau de bord refusé.' }, { status: 403 }), userId, organization: null, role: null }
  const session = hasDashboardSession(request, userId)
  if (!session) return { response: NextResponse.json({ error: 'Mot de passe du tableau de bord requis.' }, { status: 403 }), userId, organization: null, role: null }
  const role = await organizationRole(userId)
  return { response: null, userId, organization: { id: String(membership.id), owner_telegram_id: String(membership.owner_telegram_id), name: String(membership.name || '') }, role }
}

function conversationOwnerGuard(role: string | null) { return role !== 'supervisor' }

export async function GET(request: NextRequest) {
  const context = await dashboardContext(request)
  if (context.response) return context.response
  const { userId, organization, role } = context as Exclude<typeof context, { response: NextResponse }>
  if (!takeRateLimit(`dashboard-read:${userId}`, 120, 60_000)) return NextResponse.json({ error: 'Trop de consultations rapprochées.' }, { status: 429 })
  try {
    const url = new URL(request.url)
    const view = url.searchParams.get('view')
    const conversationId = url.searchParams.get('conversation_id')
    const members = await listOrganizationMembers(String(organization!.id))
    const memberIds = members.map((row: Record<string, unknown>) => String(row.telegram_id || '')).filter(Boolean)
    if (view === 'members' || view === 'admins') return NextResponse.json({ members: await listOrganizationMembers(String(organization!.id)), profiles: await listOrganizationProfiles(String(organization!.id)), actor_role: role })
    if (conversationId) {
      const conversations = await listOrganizationConversations(String(organization!.id), memberIds)
      if (!conversations.some((row: Record<string, unknown>) => String(row.id) === conversationId)) return NextResponse.json({ error: 'Conversation introuvable.' }, { status: 404 })
      return NextResponse.json({ messages: conversationOwnerGuard(role) ? await listOrganizationMessages(String(organization!.id), conversationId) : [], actor_role: role })
    }
    return NextResponse.json({
      conversations: await listOrganizationConversations(String(organization!.id), memberIds),
      members: await listOrganizationMembers(String(organization!.id)),
      profiles: await listOrganizationProfiles(String(organization!.id)),
      stats: await organizationStats(String(organization!.id), memberIds),
      audit: await organizationAuditLog(String(organization!.id), 200),
      actor_role: role,
      owner: String(organization!.owner_telegram_id) === userId,
      owner_telegram_id: String(organization!.owner_telegram_id),
    })
  } catch { return NextResponse.json({ error: 'Tableau de bord momentanément indisponible.' }, { status: 503 }) }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const context = await dashboardContext(request)
  if (context.response) return context.response
  const { userId, organization, role } = context as Exclude<typeof context, { response: NextResponse }>
  if (!await organizationPermission(userId, 'assign-role')) return NextResponse.json({ error: 'Vous ne pouvez pas gérer les membres.' }, { status: 403 })
  let body: unknown
  try { body = await readBoundedJson(request, 4096) } catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Demande trop volumineuse.' : 'Données invalides.' }, { status: tooLarge ? 413 : 400 }) }
  const payload = body && typeof body === 'object' ? body as Record<string, unknown> : {}
  let memberId = ''
  const rawMember = payload.telegram_id ?? payload.member ?? payload.query
  if (typeof rawMember === 'string' && rawMember.trim() && !/^\d{1,20}$/.test(rawMember.trim())) {
    try { memberId = (await resolveMemberIdentifier(rawMember)).telegram_id } catch (error) { const code = error instanceof Error ? error.message : ''; return NextResponse.json({ error: code === 'member_ambiguous' ? 'Plusieurs utilisateurs correspondent. Préférez l’identifiant.' : 'Aucun utilisateur trouvé avec cet identifiant, ce nom ou ce pseudo.' }, { status: code === 'member_ambiguous' ? 409 : 404 }) }
  } else {
    try { memberId = validTelegramId(rawMember) } catch { return NextResponse.json({ error: 'Identifiant, nom ou pseudo invalide.' }, { status: 400 }) }
  }
  if (!isStaffRole(payload.role)) return NextResponse.json({ error: 'Rôle invalide.' }, { status: 400 })
  if (memberId === userId) return NextResponse.json({ error: 'Vous ne pouvez pas modifier votre propre rôle.' }, { status: 403 })
  if (memberId === String(organization!.owner_telegram_id)) return NextResponse.json({ error: 'Le propriétaire de la structure reste Administrateur.' }, { status: 403 })
  try {
    if (payload.role === 'admin' && role !== 'admin') return NextResponse.json({ error: 'Seul un Administrateur peut attribuer ce rôle.' }, { status: 403 })
    const initialPassword = typeof payload.password === 'string' ? payload.password : ''
    if (initialPassword && (initialPassword.length < 6 || initialPassword.length > 128)) return NextResponse.json({ error: 'Le mot de passe doit contenir entre 6 et 128 caractères.' }, { status: 400 })
    if (!initialPassword && role !== 'admin') return NextResponse.json({ error: 'Attribuez un mot de passe au membre.' }, { status: 400 })
    const member = await inviteOrganizationMember(String(organization!.owner_telegram_id), userId, role!, memberId, payload.role, initialPassword || undefined)
    await recordOrganizationAudit({ organizationId: String(organization!.id), actorTelegramId: userId, actorRole: String(role), action: 'member.role.assign', targetType: 'user', targetId: memberId, metadata: { role: payload.role, password_set: Boolean(initialPassword) } }).catch(() => undefined)
    return NextResponse.json({ member })
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    if (code === 'member_not_found') return NextResponse.json({ error: 'Utilisateur introuvable. Il doit d’abord ouvrir l’application une fois.' }, { status: 404 })
    if (code === 'role_not_allowed' || code === 'owner_required') return NextResponse.json({ error: 'Vous ne pouvez pas attribuer ce rôle.' }, { status: 403 })
    return NextResponse.json({ error: 'Membre impossible à enregistrer.' }, { status: 503 })
  }
}

export async function PATCH(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const context = await dashboardContext(request)
  if (context.response) return context.response
  const { userId, organization, role } = context as Exclude<typeof context, { response: NextResponse }>
  if (!await organizationPermission(userId, 'assign-role')) return NextResponse.json({ error: 'Vous ne pouvez pas modifier les rôles.' }, { status: 403 })
  let body: unknown
  try { body = await readBoundedJson(request, 4096) } catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Demande trop volumineuse.' : 'Données invalides.' }, { status: tooLarge ? 413 : 400 }) }
  const payload = body && typeof body === 'object' ? body as Record<string, unknown> : {}
  let memberId = ''
  try { memberId = validTelegramId(payload.telegram_id) } catch { return NextResponse.json({ error: 'Identifiant invalide.' }, { status: 400 }) }
  if (memberId === userId && isStaffRole(payload.role)) return NextResponse.json({ error: 'Vous ne pouvez pas modifier votre propre rôle.' }, { status: 403 })
  const newPassword = typeof payload.password === 'string' ? payload.password : ''
  if (newPassword && (newPassword.length < 6 || newPassword.length > 128)) return NextResponse.json({ error: 'Le mot de passe doit contenir entre 6 et 128 caractères.' }, { status: 400 })
  if (!isStaffRole(payload.role) && !newPassword) return NextResponse.json({ error: 'Indiquez un rôle ou un mot de passe.' }, { status: 400 })
  try {
    let member: Record<string, unknown> | null = null
    if (isStaffRole(payload.role) && memberId !== String(organization!.owner_telegram_id) && memberId !== userId) {
      member = await changeOrganizationMemberRole(String(organization!.owner_telegram_id), userId, role!, memberId, payload.role)
    } else if (isStaffRole(payload.role) && memberId === String(organization!.owner_telegram_id)) {
      return NextResponse.json({ error: 'Le propriétaire de la structure reste Administrateur.' }, { status: 403 })
    }
    if (newPassword) await setUserPassword(memberId, newPassword)
    await recordOrganizationAudit({ organizationId: String(organization!.id), actorTelegramId: userId, actorRole: String(role), action: newPassword ? 'member.password.change' : 'member.role.change', targetType: 'user', targetId: memberId, metadata: { role: isStaffRole(payload.role) ? payload.role : undefined, password_changed: Boolean(newPassword) } }).catch(() => undefined)
    return NextResponse.json({ member: member || { telegram_id: memberId } })
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    if (code === 'owner_role_locked') return NextResponse.json({ error: 'Le propriétaire de la structure reste Administrateur.' }, { status: 403 })
    if (code === 'role_not_allowed' || code === 'owner_required') return NextResponse.json({ error: 'Vous ne pouvez pas modifier ce membre.' }, { status: 403 })
    return NextResponse.json({ error: 'Compte impossible à modifier.' }, { status: 503 })
  }
}

export async function DELETE(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const context = await dashboardContext(request)
  if (context.response) return context.response
  const { userId, organization, role } = context as Exclude<typeof context, { response: NextResponse }>
  if (!await organizationPermission(userId, 'assign-role')) return NextResponse.json({ error: 'Vous ne pouvez pas retirer des membres.' }, { status: 403 })
  let memberId = ''
  try { memberId = validTelegramId(new URL(request.url).searchParams.get('telegram_id')) } catch { return NextResponse.json({ error: 'Identifiant invalide.' }, { status: 400 }) }
  try {
    await revokeOrganizationMember(String(organization!.owner_telegram_id), userId, role!, memberId)
    await recordOrganizationAudit({ organizationId: String(organization!.id), actorTelegramId: userId, actorRole: String(role), action: 'member.revoke', targetType: 'user', targetId: memberId }).catch(() => undefined)
    return NextResponse.json({ ok: true })
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    if (code === 'owner_role_locked') return NextResponse.json({ error: 'Le propriétaire de la structure ne peut pas être retiré.' }, { status: 403 })
    return NextResponse.json({ error: 'Membre impossible à retirer.' }, { status: 403 })
  }
}
