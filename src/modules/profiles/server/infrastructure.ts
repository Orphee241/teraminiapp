import { query } from '../../shared/server/database'
import { bucket, s3 } from '../../shared/server/object-storage'
import { PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { matchesDeclaredMediaType } from '../../../lib/media-validation'
import { logoObjectKeyFromReference } from '../logo-reference'
import { findCountry } from '../country-catalog'

function internalTelegramIds() { return new Set(String(process.env.TERAMINI_INTERNAL_TELEGRAM_IDS || process.env.TERAINTERFACE_INTERNAL_TELEGRAM_IDS || '').split(',').map(value => value.trim()).filter(Boolean)) }
function logoNamespace(userId: string) { return internalTelegramIds().has(String(userId)) ? `terainterface/logos/${userId}` : `clients/${userId}/logos` }
function ownedLogoKey(userId: string, reference: string) {
  return logoObjectKeyFromReference(userId, reference, String(bucket() || ''), Array.from(internalTelegramIds()))
}
async function signedLogoUrl(userId: string, reference: string) {
  const key = ownedLogoKey(userId, reference)
  const client = s3()
  if (!key || !client) return ''
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket(), Key: key }), { expiresIn: 3600 })
}

let profileSchemaReady: Promise<void> | null = null

export async function ensureProfileSchema() {
  if (profileSchemaReady) return profileSchemaReady
  profileSchemaReady = (async () => {
    await query(`CREATE TABLE IF NOT EXISTS miniapp_profiles (telegram_id TEXT PRIMARY KEY, username TEXT NOT NULL DEFAULT '', first_name TEXT NOT NULL DEFAULT '', last_name TEXT NOT NULL DEFAULT '', language_code TEXT NOT NULL DEFAULT '', photo_url TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', company_name TEXT NOT NULL DEFAULT '', nif TEXT NOT NULL DEFAULT '', rccm TEXT NOT NULL DEFAULT '', logo_url TEXT NOT NULL DEFAULT '', brand_color TEXT NOT NULL DEFAULT '#D71920', country_code TEXT NOT NULL DEFAULT '', country_name TEXT NOT NULL DEFAULT '', phone_country_code TEXT NOT NULL DEFAULT '', currency_code TEXT NOT NULL DEFAULT '', custom_taxes TEXT NOT NULL DEFAULT '[]', last_app_visit_at TEXT NOT NULL DEFAULT '', is_online INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`)
    for (const column of ["company_name TEXT NOT NULL DEFAULT ''", "nif TEXT NOT NULL DEFAULT ''", "rccm TEXT NOT NULL DEFAULT ''", "logo_url TEXT NOT NULL DEFAULT ''", "brand_color TEXT NOT NULL DEFAULT '#D71920'", "country_code TEXT NOT NULL DEFAULT ''", "country_name TEXT NOT NULL DEFAULT ''", "phone_country_code TEXT NOT NULL DEFAULT ''", "custom_taxes TEXT NOT NULL DEFAULT '[]'", "last_app_visit_at TEXT NOT NULL DEFAULT ''", "is_online INTEGER NOT NULL DEFAULT 0"]) {
      try { await query(`ALTER TABLE miniapp_profiles ADD COLUMN ${column}`) } catch { /* Existing deployments already have this profile column. */ }
    }
  })().catch(error => { profileSchemaReady = null; throw error })
  return profileSchemaReady
}

export async function upsertProfile(profile: Record<string, string>) {
  await ensureProfileSchema()
  const now = new Date().toISOString()
  await query("INSERT INTO miniapp_profiles (telegram_id,username,first_name,last_name,language_code,photo_url,last_app_visit_at,is_online,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,1,?7,?7) ON CONFLICT(telegram_id) DO UPDATE SET username=excluded.username,first_name=excluded.first_name,last_name=excluded.last_name,language_code=excluded.language_code,photo_url=excluded.photo_url,last_app_visit_at=excluded.last_app_visit_at,is_online=1,updated_at=excluded.updated_at", [profile.telegram_id, profile.username, profile.first_name, profile.last_name, profile.language_code, profile.photo_url, now])
  return profile
}

export async function getProfile(telegramId: string) {
  await ensureProfileSchema()
  const rows = await query('SELECT telegram_id,username,first_name,last_name,language_code,photo_url,email,phone,address,company_name,nif,rccm,logo_url,brand_color,country_code,country_name,phone_country_code,currency_code,custom_taxes FROM miniapp_profiles WHERE telegram_id=?1 LIMIT 1', [telegramId])
  const profile = rows[0] || { telegram_id: telegramId, username: '', first_name: '', last_name: '', language_code: '', photo_url: '', email: '', company_name: '', phone: '', address: '', nif: '', rccm: '', logo_url: '', brand_color: '#D71920', country_code: '', country_name: '', phone_country_code: '', currency_code: '' }
  const storedLogo = String(profile.logo_url || '')
  const key = ownedLogoKey(telegramId, storedLogo)
  if (!key) return { ...profile, logo_url: '' }
  if (storedLogo !== key) await query('UPDATE miniapp_profiles SET logo_url=?1 WHERE telegram_id=?2', [key, telegramId])
  return { ...profile, logo_url: await signedLogoUrl(telegramId, key) }
}
export async function updateProfile(telegramId: string, profile: Record<string, string>) {
  await ensureProfileSchema()
  const brandColor = String(profile.brand_color || '#D71920').trim()
  if (!/^#[0-9a-fA-F]{6}$/.test(brandColor)) throw new Error('brand_color_invalid')
  const logoReference = String(profile.logo_url || '').trim()
  const logoKey = logoReference ? ownedLogoKey(telegramId, logoReference) : ''
  if (logoReference && !logoKey) throw new Error('logo_reference_invalid')
  await query('UPDATE miniapp_profiles SET company_name=?1,phone=?2,address=?3,nif=?4,rccm=?5,logo_url=?6,brand_color=?7,updated_at=?8 WHERE telegram_id=?9', [profile.company_name || '', profile.phone || '', profile.address || '', profile.nif || '', profile.rccm || '', logoKey, brandColor.toUpperCase(), new Date().toISOString(), telegramId])
  return getProfile(telegramId)
}
export async function updateProfileFields(telegramId: string, fields: Record<string, string>) {
  await ensureProfileSchema()
  const allowed = ['company_name', 'phone', 'address', 'nif', 'rccm', 'logo_url', 'brand_color', 'custom_taxes', 'country_code']
  let entries = Object.entries(fields).filter(([key, value]) => allowed.includes(key) && typeof value === 'string')
  if (!entries.length) return getProfile(telegramId)
  const next = { ...fields }
  if (next.country_code !== undefined) {
    const country = findCountry(next.country_code)
    if (!country) throw new Error('country_invalid')
    next.country_code = country.code
    next.country_name = country.name
    next.phone_country_code = country.phoneCode
    next.currency_code = country.currency
    entries = [...entries, ['country_name', country.name], ['phone_country_code', country.phoneCode], ['currency_code', country.currency]]
  }
  if (next.brand_color !== undefined) {
    const color = String(next.brand_color).trim()
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error('brand_color_invalid')
    next.brand_color = color.toUpperCase()
  }
  if (next.logo_url !== undefined) {
    const reference = String(next.logo_url).trim()
    next.logo_url = reference ? ownedLogoKey(telegramId, reference) : ''
    if (reference && !next.logo_url) throw new Error('logo_reference_invalid')
  }
  const assignments: string[] = []
  const args: unknown[] = []
  for (const [key] of entries) { assignments.push(`${key}=?${args.length + 1}`); args.push(next[key]) }
  assignments.push(`updated_at=?${args.length + 1}`); args.push(new Date().toISOString()); args.push(telegramId)
  await query(`UPDATE miniapp_profiles SET ${assignments.join(',')} WHERE telegram_id=?${args.length}`, args)
  return getProfile(telegramId)
}
export async function freshLogoUrl(telegramId: string) {
  await ensureProfileSchema()
  const rows = await query('SELECT logo_url FROM miniapp_profiles WHERE telegram_id=?1 LIMIT 1', [telegramId])
  const reference = String(rows[0]?.logo_url || '')
  const key = ownedLogoKey(telegramId, reference)
  if (!key) return ''
  if (reference !== key) await query('UPDATE miniapp_profiles SET logo_url=?1 WHERE telegram_id=?2', [key, telegramId])
  return signedLogoUrl(telegramId, key)
}

export async function uploadLogo(userId: string, file: File) {
  const client = s3(), targetBucket = bucket()
  if (!client) throw new Error('media_storage_unconfigured')
  const allowed = new Set(['image/jpeg', 'image/png', 'image/webp'])
  if (!allowed.has(file.type)) throw new Error('logo_type_forbidden')
  if (file.size > 5 * 1024 * 1024) throw new Error('logo_too_large')
  const bytes = Buffer.from(await file.arrayBuffer())
  if (!matchesDeclaredMediaType(file.type, Uint8Array.from(bytes))) throw new Error('media_signature_invalid')
  const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
  const key = `${logoNamespace(userId)}/logo.${extension}`
  const internal = internalTelegramIds().has(String(userId))
  await client.send(new PutObjectCommand({ Bucket: targetBucket, Key: key, Body: bytes, ContentType: file.type, CacheControl: 'public, max-age=31536000, immutable', Metadata: { owner: userId, application: 'terainterface-miniapp', asset: 'company-logo', ownerScope: internal ? 'terainterface' : 'client' } }))
  const url = await getSignedUrl(client, new GetObjectCommand({ Bucket: targetBucket, Key: key }), { expiresIn: 86400 })
  return { key, url, type: file.type, size: file.size }
}
