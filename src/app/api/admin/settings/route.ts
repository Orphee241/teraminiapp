import { NextRequest, NextResponse } from 'next/server'
import { authenticate, hasAdminSession, userStaffRole } from '../../_auth'
import { listCompanySettings, updateCompanySetting, recordAuditEvent, canPerform } from '../../../../modules/administration/server/repository'

export async function GET(request: NextRequest) {
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const actor = String(auth.user?.id || '')
  const role = await userStaffRole(actor)
  if (!role || !hasAdminSession(request, actor)) return NextResponse.json({ error: 'Accès administration requis.' }, { status: 403 })
  try { return NextResponse.json({ settings: await listCompanySettings(), actor_role: role }) }
  catch { return NextResponse.json({ error: 'Paramètres momentanément indisponibles.' }, { status: 503 }) }
}

export async function PATCH(request: NextRequest) {
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const actor = String(auth.user?.id || '')
  const role = await userStaffRole(actor)
  if (!role || !hasAdminSession(request, actor)) return NextResponse.json({ error: 'Accès administration requis.' }, { status: 403 })
  let body: { key?: string; value?: string }
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 }) }
  const key = String(body.key || '')
  if (!key) return NextResponse.json({ error: 'Clé manquante.' }, { status: 400 })
  if (!canPerform(role, 'update')) return NextResponse.json({ error: 'Modification non autorisée pour votre rôle.' }, { status: 403 })
  try {
    await updateCompanySetting(key, String(body.value ?? ''))
    await recordAuditEvent({ actorId: actor, actorRole: role, action: 'company_settings.update', targetType: 'parametres', targetId: key })
    return NextResponse.json({ ok: true, settings: await listCompanySettings() })
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    if (code === 'SETTING_NOT_ALLOWED' || code === 'SETTING_NOT_FOUND') return NextResponse.json({ error: 'Paramètre non modifiable.' }, { status: 400 })
    return NextResponse.json({ error: 'Enregistrement impossible.' }, { status: 503 })
  }
}
