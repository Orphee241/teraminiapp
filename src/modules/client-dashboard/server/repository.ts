import * as client from './infrastructure'
import { ensureClientOrganizationRecord } from './infrastructure'

export const ensureClientOrganization = ensureClientOrganizationRecord
export function ensureClientDashboardSchema() { return client.ensureClientDashboardSchema() }
export function ownedOrganization(owner: string) { return client.ownedOrganization(owner) }
export function memberOrganization(telegramId: string) { return client.memberOrganization(telegramId) }
export function organizationRole(telegramId: string) { return client.organizationRole(telegramId) }
export function organizationPermission(telegramId: string, action: Parameters<typeof client.organizationPermission>[1]) { return client.organizationPermission(telegramId, action) }
export function orgHasPassword(owner: string) { return client.orgHasPassword(owner) }
export function setClientPassword(owner: string, password: string) { return client.setClientPassword(owner, password) }
export function verifyClientPasswordForOwner(owner: string, password: string) { return client.verifyClientPasswordForOwner(owner, password) }
export function touchClientLogin(owner: string) { return client.touchClientLogin(owner) }
export function listOrganizationMembers(organizationId: string) { return client.listOrganizationMembers(organizationId) }
export function listOrganizationProfiles(organizationId: string) { return client.listOrganizationProfiles(organizationId) }
export function inviteOrganizationMember(owner: string, actor: string, actorRole: Parameters<typeof client.inviteOrganizationMember>[2], member: string, role: Parameters<typeof client.inviteOrganizationMember>[4]) { return client.inviteOrganizationMember(owner, actor, actorRole, member, role) }
export function changeOrganizationMemberRole(owner: string, actor: string, actorRole: Parameters<typeof client.changeOrganizationMemberRole>[2], member: string, role: Parameters<typeof client.changeOrganizationMemberRole>[4]) { return client.changeOrganizationMemberRole(owner, actor, actorRole, member, role) }
export function revokeOrganizationMember(owner: string, actor: string, actorRole: Parameters<typeof client.revokeOrganizationMember>[2], member: string) { return client.revokeOrganizationMember(owner, actor, actorRole, member) }
export function listOrganizationConversations(organizationId: string, memberIds: string[]) { return client.listOrganizationConversations(organizationId, memberIds) }
export function listOrganizationMessages(organizationId: string, conversationId: string) { return client.listOrganizationMessages(organizationId, conversationId) }
export function organizationStats(organizationId: string, memberIds: string[]) { return client.organizationStats(organizationId, memberIds) }
export function recordOrganizationAudit(event: Parameters<typeof client.recordOrganizationAudit>[0]) { return client.recordOrganizationAudit(event) }
export function organizationAuditLog(organizationId: string, limit?: number) { return client.organizationAuditLog(organizationId, limit) }
export function resolveMemberIdentifier(input: string) { return client.resolveMemberIdentifier(input) }
