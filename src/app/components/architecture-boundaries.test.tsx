import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, relative as relativePath, resolve, sep } from 'node:path'

const root = resolve(__dirname, '../..')
const modulesRoot = resolve(root, 'modules')
function read(relativePath: string) {
  return readFileSync(resolve(root, relativePath), 'utf8')
}
function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = resolve(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

const apiSourceFiles = sourceFiles(resolve(root, 'app/api'))
const moduleNames = readdirSync(modulesRoot, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name)

describe('modular monolith boundaries', () => {
  it('keeps every API handler behind module adapters', () => {
    const routeFiles = apiSourceFiles
    expect(routeFiles.length).toBeGreaterThan(0)
    for (const file of routeFiles) {
      const source = readFileSync(file, 'utf8')
      expect(source).not.toMatch(/from ['"][^'"]*(?:lib\/storage|modules\/shared\/server\/(?:database|object-storage))['"]/)
      const moduleServerImports = Array.from(source.matchAll(/from\s+['"]([^'"]*modules\/[^'"]*\/server\/[^'"]+)['"]/g), match => match[1])
      for (const specifier of moduleServerImports) expect(specifier.split('/').at(-1)).toMatch(/(?:^|-)repository$/)
    }
  })

  it('keeps server-side repositories out of the UI bundle', () => {
    const appFiles = sourceFiles(resolve(root, 'app')).filter(file => !relativePath(resolve(root, 'app'), file).split(sep).includes('api') && !/\.test\.tsx?$/.test(file))
    for (const file of appFiles) {
      const source = readFileSync(file, 'utf8')
      expect(source).not.toMatch(/from ['"][^'"]*modules\/[^'"]+\/server\//)
    }
  })

  it('provides explicit persistence repositories for business modules', () => {
    expect(read('modules/conversations/server/repository.ts')).toContain('listMessages')
    expect(read('modules/profiles/server/repository.ts')).toContain('updateProfileFields')
    expect(read('modules/administration/server/repository.ts')).toContain('adminProfiles')
    expect(read('modules/media/server/repository.ts')).toContain('uploadObject')
    expect(read('modules/billing/server/billing-repository.ts')).toContain('createPendingPayment')
    expect(read('modules/teams/server/team-repository.ts')).toContain('upsertOrganizationMember')
    expect(read('modules/teradoc/server/repository.ts')).toContain('createCvDraft')
    expect(read('modules/notifications/server/repository.ts')).toContain('enqueueTelegramNotification')
    expect(read('modules/documents/server/repository.ts')).toContain('resolveDocumentOwner')
  })

  it('keeps shared database and object-store adapters generic', () => {
    const database = read('modules/shared/server/database.ts')
    const objectStorage = read('modules/shared/server/object-storage.ts')
    expect(existsSync(resolve(root, 'lib/storage.ts'))).toBe(false)
    expect(database).toMatch(/export async function query\(/)
    expect(database).not.toMatch(/CREATE TABLE|ALTER TABLE|ensureSchema|miniapp_(profiles|conversations|messages|admins|rate_limits|audit_log)/)
    expect(objectStorage).toMatch(/export const (s3|bucket)/)
    expect(objectStorage).not.toMatch(/uploadLogo|ownedLogoKey|signedLogoUrl|logoNamespace/)
  })

  it('keeps profile identity persistence inside the profile module', () => {
    expect(read('modules/profiles/server/infrastructure.ts')).toMatch(/export async function upsertProfile/)
    expect(read('modules/profiles/server/repository.ts')).toContain('profiles.upsertProfile')
    expect(read('modules/shared/server/database.ts')).not.toMatch(/export async function upsertProfile/)
    expect(read('modules/administration/server/infrastructure.ts')).toContain("from '../../profiles/server/repository'")
  })

  it('keeps core and feature schemas with their owning modules', () => {
    expect(read('modules/profiles/server/infrastructure.ts')).toContain('CREATE TABLE IF NOT EXISTS miniapp_profiles')
    expect(read('modules/profiles/server/infrastructure.ts')).toContain('ensureProfileSchema')
    expect(read('modules/conversations/server/infrastructure.ts')).toContain('CREATE TABLE IF NOT EXISTS miniapp_conversations')
    expect(read('modules/conversations/server/infrastructure.ts')).toContain('CREATE TABLE IF NOT EXISTS miniapp_messages')
    expect(read('modules/conversations/server/infrastructure.ts')).toContain('ensureConversationSchema')
    expect(read('modules/administration/server/infrastructure.ts')).toContain('CREATE TABLE IF NOT EXISTS miniapp_admins')
    expect(read('modules/administration/server/infrastructure.ts')).toContain('CREATE TABLE IF NOT EXISTS miniapp_audit_log')
    expect(read('modules/administration/server/infrastructure.ts')).toContain('ensureAdministrationSchema')
    expect(read('modules/shared/server/rate-limit-infrastructure.ts')).toContain('CREATE TABLE IF NOT EXISTS miniapp_rate_limits')
    expect(read('modules/shared/server/rate-limit-infrastructure.ts')).toContain('ensureRateLimitSchema')
    const teams = read('modules/teams/server/team-repository.ts')
    expect(teams).toContain('CREATE TABLE IF NOT EXISTS miniapp_organizations')
    expect(teams).toContain('CREATE TABLE IF NOT EXISTS miniapp_organization_memberships')
    const billing = read('modules/billing/server/billing-repository.ts')
    expect(billing).toContain('async function ensureBillingSchema')
    expect(billing).toContain('CREATE TABLE IF NOT EXISTS miniapp_billing_accounts')
    expect(billing).toContain('CREATE TABLE IF NOT EXISTS miniapp_billing_payments')
    expect(billing).toContain('CREATE TABLE IF NOT EXISTS miniapp_billing_credit_events')
    expect(read('modules/teradoc/server/repository.ts')).toContain('CREATE TABLE IF NOT EXISTS teradoc_documents')
    expect(read('modules/teradoc/server/repository.ts')).toContain('ensureTeraDocSchema')
    expect(read('modules/notifications/server/notifications.ts')).toContain('CREATE TABLE IF NOT EXISTS miniapp_notification_events')
    expect(read('modules/notifications/server/notifications.ts')).toContain('CREATE TABLE IF NOT EXISTS miniapp_notification_deliveries')
    expect(read('modules/notifications/server/notifications.ts')).toContain('ensureNotificationSchema')
  })

  it('keeps logo ownership and upload policy inside the profile module', () => {
    const profiles = read('modules/profiles/server/infrastructure.ts')
    expect(profiles).toMatch(/export async function uploadLogo/)
    expect(read('modules/profiles/logo-reference.ts')).toContain('logoObjectKeyFromReference')
  })

  it('allows cross-module calls only through another module repository', () => {
    for (const moduleName of moduleNames) {
      const moduleRoot = resolve(modulesRoot, moduleName)
      for (const file of sourceFiles(moduleRoot)) {
        const source = readFileSync(file, 'utf8')
        const imports = Array.from(source.matchAll(/(?:from\s+|import\s*\()(['"])([^'"]+)\1/g), match => match[2])
        for (const specifier of imports) {
          if (!specifier.startsWith('.')) continue
          const target = relativePath(modulesRoot, resolve(dirname(file), specifier))
          const targetParts = target.split(sep)
          if (targetParts[0] === '..' || targetParts[0] === moduleName || targetParts[0] === 'shared') continue
          if (targetParts.length === 2 && targetParts[1] === 'permissions') continue
          expect(targetParts[targetParts.length - 1]).toBe('repository')
        }
      }
    }
  })
})
