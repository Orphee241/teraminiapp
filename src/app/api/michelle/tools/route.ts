import { NextRequest, NextResponse } from 'next/server'
import { consumeRequestId } from '../../../../modules/michelle-tools/server/infrastructure'
import { getMichelleTool, MICHELLE_TOOL_CATALOG, type MichelleToolRequest, verifyMichelleUserContext } from '../../../../modules/michelle-tools/server/contracts'
import { executeMichelleTool, verifyMichelleToolSignature } from '../../../../modules/michelle-tools/server/executor'

export async function GET() {
  return NextResponse.json({ version: 1, tools: MICHELLE_TOOL_CATALOG })
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text()
  if (rawBody.length > 128 * 1024) return NextResponse.json({ error: 'Requête outil trop volumineuse.' }, { status: 413 })
  const timestamp = request.headers.get('x-michelle-timestamp') || ''
  const signature = request.headers.get('x-michelle-signature') || ''
  if (!verifyMichelleToolSignature(rawBody, timestamp, signature, process.env.MICHELLE_TOOLS_SHARED_SECRET || '')) return NextResponse.json({ error: 'Signature Michelle invalide.' }, { status: 401 })
  let body: MichelleToolRequest
  try { body = JSON.parse(rawBody) as MichelleToolRequest } catch { return NextResponse.json({ error: 'Requête outil invalide.' }, { status: 400 }) }
  if (!body || typeof body !== 'object' || !body.tool || !getMichelleTool(String(body.tool)) || typeof body.userContext !== 'string') return NextResponse.json({ requestId: body?.requestId || '', ok: false, code: 'INVALID_REQUEST', error: 'Requête outil invalide.' }, { status: 400 })
  if (!body.requestId || typeof body.requestId !== 'string' || body.requestId.length > 100 || !/^[A-Za-z0-9._:-]+$/.test(body.requestId)) return NextResponse.json({ error: 'Identifiant de requête invalide.' }, { status: 400 })
  try { if (!(await consumeRequestId(body.requestId))) return NextResponse.json({ requestId: body.requestId, ok: false, code: 'REPLAYED_REQUEST', error: 'Requête déjà traitée.' }, { status: 409 }) } catch { return NextResponse.json({ error: 'Passerelle Michelle momentanément indisponible.' }, { status: 503 }) }
  const userId = verifyMichelleUserContext(body.userContext, process.env.MICHELLE_TOOLS_SHARED_SECRET || '')
  if (!userId) return NextResponse.json({ requestId: body.requestId, ok: false, code: 'INVALID_USER_CONTEXT', error: 'Contexte utilisateur invalide.' }, { status: 401 })
  const result = await executeMichelleTool(body, userId)
  return NextResponse.json(result, { status: result.ok ? 200 : result.code === 'CONFIRMATION_REQUIRED' ? 409 : result.code === 'NOT_FOUND' ? 404 : 400 })
}
