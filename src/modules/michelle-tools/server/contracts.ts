export const MICHELLE_TOOL_CATALOG = [
  { name: 'teradoc.list_cv', description: 'Lister les CV de l’utilisateur.', mutating: false },
  { name: 'teradoc.get_cv', description: 'Lire un CV de l’utilisateur.', mutating: false },
  { name: 'teradoc.create_cv_draft', description: 'Créer un brouillon de CV validé.', mutating: true },
  { name: 'teradoc.update_cv_draft', description: 'Mettre à jour un brouillon de CV validé.', mutating: true },
] as const

export type MichelleToolName = typeof MICHELLE_TOOL_CATALOG[number]['name']
export type MichelleToolRequest = { requestId: string; userId: string; tool: MichelleToolName; arguments: Record<string, unknown>; confirmation?: { confirmed: boolean; token: string } }
export type MichelleToolResponse = { requestId: string; ok: true; result: unknown } | { requestId: string; ok: false; error: string; code: string; confirmationRequired?: boolean }

export function getMichelleTool(name: string) {
  return MICHELLE_TOOL_CATALOG.find(tool => tool.name === name) || null
}
