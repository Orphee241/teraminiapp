import * as profiles from './infrastructure'

/** Profile persistence boundary for identity, presence, and branding. */
export function getProfile(telegramId: string) { return profiles.getProfile(telegramId) }
export function updateProfile(telegramId: string, profile: Record<string, string>) { return profiles.updateProfile(telegramId, profile) }
export function updateProfileFields(telegramId: string, fields: Record<string, string>) { return profiles.updateProfileFields(telegramId, fields) }
export function upsertProfile(profile: Record<string, string>) { return profiles.upsertProfile(profile) }
export function ensureProfileSchema() { return profiles.ensureProfileSchema() }
export function uploadLogo(userId: string, file: File) { return profiles.uploadLogo(userId, file) }
export function freshLogoUrl(telegramId: string) { return profiles.freshLogoUrl(telegramId) }
