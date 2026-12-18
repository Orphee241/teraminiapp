import { NextRequest, NextResponse } from 'next/server'
import { authenticate, requireSameOrigin, telegramProfile, userStaffRole } from '../../_auth'
import { upsertProfile } from '../../../../modules/profiles/server/repository'
import {
  ensureClientOrganization, userHasPassword, setUserPassword, verifyUserPassword, touchClientLogin,
  ownedOrganization, organizationRole, recordOrganizationAudit,
} from '../../../../modules/client-dashboard/server/repository'
import { readBoundedJson, RequestBodyLimitError } from '../../../../lib/request-body'
import { takeRateLimit } from '../../../../lib/rate-limit'
import { enforcePersistentRateLimit } from '../../../../lib/request-security'
import { clearDashboardSessionCookie, dashboardSessionCookie } from '../../../../lib/dashboard-session'

export async function GET(request: NextRequest) {
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  if (!takeRateLimit(`dashboard-access:${userId}`, 120, 60_000)) return NextResponse.json({ error: 'Trop de consultations rapprochées.' }, { status: 429 })
  try { await upsertProfile(telegramProfile(auth.user!)) } catch { /* profile bootstrap is best effort */ }
  // Terainterface a son propre espace d'administration : son personnel n'entre pas dans le tableau de bord client.
  if (await userStaffRole(userId).catch(() => null)) return NextResponse.json({ allowed: false, owner: false, has_password: false, unlocked: false, role: null }, { headers: { 'cache-control': 'no-store' } })
  // Le premier utilisateur qui se connecte devient propriétaire (admin) de sa propre structure.
  await ensureClientOrganization(userId).catch(() => undefined)
  const organization = await ownedOrganization(userId).catch(() => null)
  const role = await organizationRole(userId).catch(() => null)
  // Chaque utilisateur a son propre mot de passe (créé lui-même à l'ouverture, ou attribué par l'administrateur principal).
  const hasPassword = await userHasPassword(userId).catch(() => false)
  // Le mot de passe est exigé à chaque accès : aucune session n'ouvre l'administration au chargement.
  const unlocked = false
  return NextResponse.json({ allowed: Boolean(role), owner: Boolean(organization), has_password: hasPassword, unlocked, role }, { headers: { 'cache-control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const auth = await authenticate(request); if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  let body: unknown
  try { body = await readBoundedJson(request, 4096) } catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Demande trop volumineuse.' : 'Demande invalide.' }, { status: tooLarge ? 413 : 400 }) }
  const payload = body && typeof body === 'object' ? body as Record<string, unknown> : {}
  if (payload.action === 'logout') {
    const response = new NextResponse(null, { status: 204 })
    const cleared = clearDashboardSessionCookie(); response.cookies.set('teramini_dashboard_session', cleared.value, cleared.options)
    return response
  }
  if (!takeRateLimit(`dashboard-login:${userId}`, 5, 15 * 60_000)) return NextResponse.json({ error: 'Accès momentanément limité. Réessayez plus tard.' }, { status: 429 })
  const persisted = await enforcePersistentRateLimit(userId, 'dashboard-login', 5, 80, 15 * 60_000)
  if (!persisted.available) return NextResponse.json({ error: 'Service momentanément indisponible.' }, { status: 503 })
  if (!persisted.allowed) return NextResponse.json({ error: 'Accès momentanément limité. Réessayez plus tard.' }, { status: 429 })
  const role = await organizationRole(userId).catch(() => null)
  if (!role) return NextResponse.json({ error: 'Accès au tableau de bord refusé.' }, { status: 403 })
  const organization = await ownedOrganization(userId).catch(() => null)
  const password = typeof payload.password === 'string' ? payload.password : ''
  if (payload.action === 'setup') {
    // Seul le propriétaire crée son propre mot de passe sur la page de premier accès ; un membre reçoit le sien de l'administrateur principal.
    if (!organization) return NextResponse.json({ error: 'Le mot de passe est attribué par l’administrateur principal.' }, { status: 403 })
    if (await userHasPassword(userId)) return NextResponse.json({ error: 'Un mot de passe est déjà défini.' }, { status: 409 })
    if (password.length < 8 || password.length > 128) return NextResponse.json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' }, { status: 400 })
    await setUserPassword(userId, password)
    await recordOrganizationAudit({ organizationId: String(organization.id), actorTelegramId: userId, actorRole: 'admin', action: 'dashboard.password.set', targetType: 'user', targetId: userId }).catch(() => undefined)
    await touchClientLogin(userId).catch(() => undefined)
  } else if (payload.action === 'change') {
    const current = typeof payload.currentPassword === 'string' ? payload.currentPassword : ''
    if (!current) return NextResponse.json({ error: 'Saisissez votre mot de passe actuel.' }, { status: 400 })
    if (password.length < 8 || password.length > 128) return NextResponse.json({ error: 'Le nouveau mot de passe doit contenir au moins 8 caractères.' }, { status: 400 })
    if (password === current) return NextResponse.json({ error: 'Le nouveau mot de passe doit être différent de l’actuel.' }, { status: 400 })
    if (!await verifyUserPassword(userId, current)) return NextResponse.json({ error: 'Mot de passe actuel incorrect.' }, { status: 401 })
    await setUserPassword(userId, password)
    await recordOrganizationAudit({ organizationId: String(organization?.id || ''), actorTelegramId: userId, actorRole: role, action: 'dashboard.password.change', targetType: 'user', targetId: userId }).catch(() => undefined)
  } else {
    if (!await userHasPassword(userId)) return NextResponse.json({ error: 'Aucun mot de passe n’est défini. Demandez à l’administrateur principal de vous en attribuer un.' }, { status: 403 })
    if (!await verifyUserPassword(userId, password)) return NextResponse.json({ error: 'Mot de passe incorrect.' }, { status: 401 })
    await touchClientLogin(userId).catch(() => undefined)
  }
  const response = NextResponse.json({ ok: true })
  const cookie = dashboardSessionCookie(userId); response.cookies.set('teramini_dashboard_session', cookie.value, cookie.options)
  return response
}
