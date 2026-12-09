import * as conversation from './infrastructure'

/** Conversation persistence boundary. Routes depend on this module, not the storage kernel. */
export function listMessages(userId: string) { return conversation.listMessages(userId) }
export function listConversations(userId: string) { return conversation.listConversations(userId) }
export function getConversationMessages(userId: string, id: string) { return conversation.getConversationMessages(userId, id) }
export function createConversation(userId: string, title?: string) { return conversation.createConversation(userId, title) }
export function updateConversation(userId: string, id: string, title: string) { return conversation.updateConversation(userId, id, title) }
export function deleteConversation(userId: string, id: string) { return conversation.deleteConversation(userId, id) }
export function saveMessage(userId: string, role: 'user' | 'assistant', text: string, attachment?: Record<string, unknown>) { return conversation.saveMessage(userId, role, text, attachment) }
export function editMessage(userId: string, id: string, text: string) { return conversation.editMessage(userId, id, text) }
export function deleteMessage(userId: string, id: string) { return conversation.deleteMessage(userId, id) }
export function ensureConversationSchema() { return conversation.ensureConversationSchema() }
