import crypto from 'node:crypto'
import type { NextRequest } from 'next/server'

/** Cookie de session mot de passe du tableau de bord client (distinct de la session d'administration Terainterface). */
export const DASHBOARD_SESSION_COOKIE = 'teramini_dashboard_session'
export const DASHBOARD_SESSION_TTL_MS = 30 * 60 * 1000

function secret() { return process.env.TERAMINI_ADMIN_SESSION_SECRET || '' }
export function isDashboardSessionConfigured() { return Buffer.byteLength(secret(), 'utf8') >= 32 }

export function dashboardSessionValue(userId: string, expiresAt: number) {
  const payload = `${userId}.${expiresAt}`
  return `${payload}.${crypto.createHmac('sha256', secret()).update(payload).digest('hex')}`
}

export function hasDashboardSession(request: NextRequest, userId: string) {
  if (!isDashboardSessionConfigured()) return false
  const raw = request.cookies.get(DASHBOARD_SESSION_COOKIE)?.value || ''
  const [sessionUser, expiry, signature] = raw.split('.')
  if (!sessionUser || sessionUser !== userId || !expiry || !signature || !/^\d+$/.test(expiry) || Number(expiry) < Date.now()) return false
  const expected = dashboardSessionValue(sessionUser, Number(expiry)).split('.').pop() || ''
  const actualBytes = Uint8Array.from(Buffer.from(signature))
  const expectedBytes = Uint8Array.from(Buffer.from(expected))
  return actualBytes.length === expectedBytes.length && crypto.timingSafeEqual(actualBytes, expectedBytes)
}

export function dashboardSessionCookie(userId: string) {
  const value = dashboardSessionValue(userId, Date.now() + DASHBOARD_SESSION_TTL_MS)
  return { value, options: { httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', maxAge: DASHBOARD_SESSION_TTL_MS / 1000, path: '/' } }
}

export function clearDashboardSessionCookie() {
  return { value: '', options: { httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', maxAge: 0, expires: new Date(0), path: '/' } }
}
