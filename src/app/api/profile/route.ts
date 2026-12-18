import { NextRequest, NextResponse } from 'next/server'
import { authenticate, effectivePermission, telegramProfile, requireSameOrigin } from '../_auth'
import { getProfile, updateProfileFields, upsertProfile } from '../../../modules/profiles/server/repository'
import { boundedText } from '../../../lib/input-security'
import { readBoundedJson, RequestBodyLimitError } from '../../../lib/request-body'
import { takeRateLimit } from '../../../lib/rate-limit'
import { enforcePersistentRateLimit } from '../../../lib/request-security'

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const userId = String(auth.user!.id)
  if (!takeRateLimit(`profile-bootstrap:user:${userId}`, 12, 60 * 60_000) || !takeRateLimit('profile-bootstrap:global', 1200, 60 * 60_000)) return NextResponse.json({ error: 'Trop de requêtes rapprochées.' }, { status: 429 })
  const persistedLimit = await enforcePersistentRateLimit(userId, 'profile-bootstrap', 12, 1200, 60 * 60_000)
  if (!persistedLimit.available) return NextResponse.json({ error: 'Profil momentanément indisponible.' }, { status: 503 })
  if (!persistedLimit.allowed) return NextResponse.json({ error: 'Trop de requêtes rapprochées.' }, { status: 429 })
  try { await upsertProfile(telegramProfile(auth.user!)); return NextResponse.json({ profile: await getProfile(userId) }) } catch { return NextResponse.json({ error: 'Profil indisponible.' }, { status: 503 }) }
}

export async function PUT(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  try {
    const userId = String(auth.user!.id)
    if (await effectivePermission(userId, 'update') === false) return NextResponse.json({ error: 'Votre rôle ne permet pas de modifier le profil.' }, { status: 403 })
    if (!takeRateLimit(`profile-update:user:${userId}`, 10, 60 * 60_000) || !takeRateLimit('profile-update:global', 1200, 60 * 60_000)) return NextResponse.json({ error: 'Trop d’enregistrements rapprochés.' }, { status: 429 })
    let body: any
    try { body = await readBoundedJson(request, 16 * 1024) } catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Données du profil trop volumineuses.' : 'Données du profil invalides.' }, { status: tooLarge ? 413 : 400 }) }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Données du profil invalides.' }, { status: 400 })
    const profileFields: Record<string, string> = {}
    for (const key of ['company_name', 'phone', 'address', 'nif', 'rccm', 'logo_url', 'brand_color', 'country_code']) {
      if (Object.prototype.hasOwnProperty.call(body, key)) profileFields[key] = boundedText(body[key], key === 'company_name' ? 160 : key === 'phone' ? 40 : key === 'address' ? 240 : key === 'nif' ? 80 : key === 'rccm' ? 120 : key === 'country_code' ? 2 : key === 'logo_url' ? 500 : 7)
    }
    if (body.custom_taxes !== undefined) { if (!Array.isArray(body.custom_taxes) || body.custom_taxes.length > 20 || body.custom_taxes.some((tax: any) => !tax || typeof tax.name !== 'string' || !tax.name.trim() || !Number.isFinite(Number(tax.percentage)) || Number(tax.percentage) <= 0 || Number(tax.percentage) > 100 || tax.active === undefined || !Array.isArray(tax.applies_to) || !tax.applies_to.length || tax.applies_to.some((type: string) => !['devis', 'facture'].includes(type)))) return NextResponse.json({ error: 'Taxes invalides.' }, { status: 400 }); profileFields.custom_taxes = JSON.stringify(body.custom_taxes.map((tax: any) => ({ name: boundedText(tax.name, 80), percentage: String(Number(tax.percentage)), active: tax.active === true, applies_to: tax.applies_to.filter((type: string, index: number, list: string[]) => list.indexOf(type) === index).slice(0, 2) }))) }
    const profile = await updateProfileFields(userId, profileFields)
    return NextResponse.json({ profile })
  } catch (error) {
    if (error instanceof Error && error.message === 'logo_reference_invalid') return NextResponse.json({ error: 'Le logo enregistré est invalide. Importez-le à nouveau.' }, { status: 400 })
    if (error instanceof Error && error.message === 'country_invalid') return NextResponse.json({ error: 'Pays non pris en charge.' }, { status: 400 })
    if (error instanceof Error && error.message === 'brand_color_invalid') return NextResponse.json({ error: 'La couleur sélectionnée est invalide.' }, { status: 400 })
    return NextResponse.json({ error: 'Enregistrement du profil impossible.' }, { status: 503 })
  }
}
