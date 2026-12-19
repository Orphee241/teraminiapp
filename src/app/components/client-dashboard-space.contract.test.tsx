import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const auth = readFileSync(resolve(process.cwd(), 'src/app/api/_auth.ts'), 'utf8')
const access = readFileSync(resolve(process.cwd(), 'src/app/api/dashboard/access/route.ts'), 'utf8')
const overview = readFileSync(resolve(process.cwd(), 'src/app/api/dashboard/overview/route.ts'), 'utf8')
const page = readFileSync(resolve(process.cwd(), 'src/app/dashboard/page.tsx'), 'utf8')
const clientRepo = readFileSync(resolve(process.cwd(), 'src/modules/client-dashboard/server/infrastructure.ts'), 'utf8')
const home = readFileSync(resolve(process.cwd(), 'src/app/page.tsx'), 'utf8')

describe('Espace tableau de bord client (séparé de l’administration Terainterface)', () => {
  it('le propriétaire de la structure est administrateur de sa structure, jamais staff Terainterface', () => {
    expect(auth).toContain("export async function userStaffRole")
    expect(auth).toContain("if (isTelegramAdmin(id)) return 'admin'")
    expect(auth).toContain("if (await memberOrganization(id)) return null")
    expect(auth).toContain('export async function effectiveRole')
    expect(auth).toContain('organizationRole(id)')
  })

  it('le premier accès crée l’organisation et propose de définir un mot de passe', () => {
    expect(access).toContain("if (payload.action === 'setup')")
    expect(access).toContain('has_password')
    expect(clientRepo).toContain("if (String(membership.owner_telegram_id) === telegramId) return 'admin'")
    expect(page).toContain("Définir votre mot de passe")
  })

  it('gère les rôles admin/manager/operator/supervisor et les conversations de la structure uniquement', () => {
    expect(overview).toContain('listOrganizationConversations')
    expect(overview).toContain('organizationPermission(userId, \'assign-role\')')
    expect(overview).toContain('changeOrganizationMemberRole')
    expect(overview).toContain('revokeOrganizationMember')
    expect(page).toContain("const ROLE_LABELS: Record<string, string> = { admin: 'Administrateur', manager: 'Manager', operator: 'Opérateur', supervisor: 'Superviseur' }")
    expect(home).toContain('title="ADMINISTRATION"')
    expect(home).toContain("window.location.href = '/dashboard'")
  })

  it('la session dashboard est distincte de la session administration', () => {
    expect(clientRepo).toContain('miniapp_client_sessions')
    expect(access).toContain('dashboardSessionCookie')
    expect(access).toContain('const unlocked = false')
    expect(access).not.toContain('ADMIN_SESSION_COOKIE')
  })

  it('pagine les listes tous les 4 éléments et accepte id, nom ou pseudo pour ajouter un membre', () => {
    const dashboard = readFileSync(resolve(process.cwd(), 'src/app/dashboard/page.tsx'), 'utf8')
    expect(dashboard).toContain('const PAGE_SIZE = 4')
    expect(dashboard).toContain('pageCount(filteredConversations.length) > 1')
    expect(dashboard).toContain('pageCount(filteredMembers.length) > 1')
    expect(dashboard).toContain('pageCount(audit.length) > 1')
    expect(dashboard).toContain('placeholder="ID, nom ou pseudo"')
    expect(dashboard).toContain('className="dashboard-select"')
  })

  it('chaque utilisateur a son propre mot de passe : attribué par l’admin, modifiable par membre via le bouton Modifier', () => {
    const dashboard = readFileSync(resolve(process.cwd(), 'src/app/dashboard/page.tsx'), 'utf8')
    expect(clientRepo).toContain('miniapp_dashboard_credentials')
    expect(clientRepo).toContain('export async function setUserPassword')
    expect(clientRepo).toContain('export async function verifyUserPassword')
    expect(access).toContain('verifyUserPassword(userId, password)')
    expect(access).not.toContain('verifyClientPasswordForOwner')
    expect(overview).toContain('setUserPassword(memberId, newPassword)')
    expect(dashboard).toContain('placeholder="Mot de passe du membre"')
    expect(dashboard).toContain('>Modifier</button>')
    expect(dashboard).not.toContain('MODIFIER LE COMPTE')
    expect(dashboard).not.toContain('dashboard-password-block')
  })

  it('membres : photo et compte Telegram, fiche de détail au clic ; administration Terainterface : mot de passe par utilisateur', () => {
    const dashboard = readFileSync(resolve(process.cwd(), 'src/app/dashboard/page.tsx'), 'utf8')
    expect(dashboard).toContain('member-avatar')
    expect(dashboard).toContain('setViewTarget(member)')
    expect(dashboard).not.toContain('eyebrow accent\">MEMBRE</p>')
    expect(dashboard).toContain('Date d’ajout')
    expect(dashboard).toContain('Langue Telegram')
    const adm = readFileSync(resolve(process.cwd(), 'src/app/adm/page.tsx'), 'utf8')
    expect(adm).toContain('placeholder="Mot de passe *"')
    expect(adm).toContain('SecretPromptDialog')
    expect(adm).toContain('profile-password-button')
    expect(adm).toContain('member-avatar')
    const adminAccess = readFileSync(resolve(process.cwd(), 'src/app/api/admin/access/route.ts'), 'utf8')
    expect(adminAccess).toContain('verifyUserPassword(userId, supplied)')
    const adminRoute = readFileSync(resolve(process.cwd(), 'src/app/api/admin/conversations/route.ts'), 'utf8')
    expect(adminRoute).toContain('setUserPassword(telegramId, initialPassword)')
    expect(adminRoute).toContain('staff.password.change')
  })
})
