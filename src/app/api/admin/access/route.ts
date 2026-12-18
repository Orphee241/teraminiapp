import { NextRequest, NextResponse } from 'next/server'
import { authenticate, isAdmin, userStaffRole, adminSessionValue, ADMIN_SESSION_COOKIE, telegramProfile, requireSameOrigin, isAdminSessionConfigured } from '../../_auth'
import { listAdmins, upsertAdmin } from '../../../../modules/administration/server/repository'
import { upsertProfile } from '../../../../modules/profiles/server/repository'
import { verifyUserPassword, userHasPassword } from '../../../../modules/client-dashboard/server/repository'
import { readBoundedJson, RequestBodyLimitError } from '../../../../lib/request-body'
import { resetRateLimit, takeRateLimit } from '../../../../lib/rate-limit'
import { verifyAdminPassword, isAdminPasswordConfigured } from '../../../../lib/admin-password'
import { enforcePersistentRateLimit, resetPersistentRateLimitForUser } from '../../../../lib/request-security'

export async function GET(request: NextRequest) {
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  if (!takeRateLimit(`admin-access:user:${userId}`, 120, 60_000) || !takeRateLimit('admin-access:global', 3000, 60_000)) return NextResponse.json({ error: 'Trop de consultations rapprochées.' }, { status: 429 })
  const persistedLimit = await enforcePersistentRateLimit(userId, 'admin-access', 120, 3000, 60_000)
  if (!persistedLimit.available) return NextResponse.json({ error: 'Service administrateur momentanément indisponible.' }, { status: 503 })
  if (!persistedLimit.allowed) return NextResponse.json({ error: 'Trop de consultations rapprochées.' }, { status: 429 })
  const allowed = await isAdmin(userId)
  if (allowed) { try { await upsertProfile(telegramProfile(auth.user!)); await upsertAdmin(telegramProfile(auth.user!)) } catch { /* Access remains governed by the existing allow-list. */ } }
  const unlocked = false
  const response = NextResponse.json({ allowed, unlocked, role: allowed ? await userStaffRole(userId) : null })
  return response
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  if (!isAdminSessionConfigured() || !isAdminPasswordConfigured()) return NextResponse.json({ error: 'Service administrateur momentanément indisponible.' }, { status: 503 })
  const auth = await authenticate(request); if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  let body: unknown
  try { body = await readBoundedJson(request, 4096) } catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Demande trop volumineuse.' : 'Demande invalide.' }, { status: tooLarge ? 413 : 400 }) }
  if (body && typeof body === 'object' && (body as Record<string, unknown>).action === 'logout') {
    const response = new NextResponse(null, { status: 204 })
    response.cookies.set(ADMIN_SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 0, expires: new Date(0), path: '/' })
    return response
  }
  const userBucket = `admin-login:user:${userId}`
  if (!takeRateLimit(userBucket, 5, 15 * 60_000) || !takeRateLimit('admin-login:global', 80, 15 * 60_000)) return NextResponse.json({ error: 'Accès administrateur momentanément limité. Réessayez plus tard.' }, { status: 429 })
  const persistedLimit = await enforcePersistentRateLimit(userId, 'admin-login', 5, 80, 15 * 60_000)
  if (!persistedLimit.available) return NextResponse.json({ error: 'Service administrateur momentanément indisponible.' }, { status: 503 })
  if (!persistedLimit.allowed) return NextResponse.json({ error: 'Accès administrateur momentanément limité. Réessayez plus tard.' }, { status: 429 })
  const supplied = body && typeof body === 'object' && 'password' in body && typeof body.password === 'string' ? body.password : ''
  const allowed = await isAdmin(userId)
  const configuredIds = String(process.env.TERAMINI_ADMIN_TELEGRAM_IDS || '').split(',').map(value => value.trim()).filter(Boolean)
  let bootstrapAllowed = false
  if (!allowed) {
    const existingAdmins = await listAdmins()
    // Secure first-admin bootstrap: only the holder of the server-side admin
    // password can claim an empty administrator table. Existing admin setups
    // remain closed to unknown Telegram accounts.
    bootstrapAllowed = !configuredIds.length && existingAdmins.length === 0
  }
  // Chaque utilisateur a son propre mot de passe, attribué par le titulaire principal.
  // Repli sur le mot de passe serveur unique uniquement pour le titulaire principal (liste serveur).
  const ownedPassword = await userHasPassword(userId).catch(() => false)
  const isPrimaryHolder = configuredIds.includes(userId)
  const passwordMatches = ownedPassword ? await verifyUserPassword(userId, supplied).catch(() => false) : (isPrimaryHolder && verifyAdminPassword(supplied))

  if (!passwordMatches || (!allowed && !bootstrapAllowed)) return NextResponse.json({ error: 'Identifiants administrateur invalides.' }, { status: 401 })
  if (!allowed) await upsertAdmin({ telegram_id: userId, username: auth.user?.username || '', first_name: auth.user?.first_name || '', last_name: auth.user?.last_name || '' })
  resetRateLimit(userBucket)
  await resetPersistentRateLimitForUser(userId, 'admin-login').catch(() => undefined)
  const response = NextResponse.json({ ok: true }); response.cookies.set(ADMIN_SESSION_COOKIE, adminSessionValue(userId, Date.now() + 30 * 60 * 1000), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 1800, path: '/' }); return response
}