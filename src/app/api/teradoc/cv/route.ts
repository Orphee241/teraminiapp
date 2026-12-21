import { NextRequest, NextResponse } from 'next/server'
import { authenticate, requireSameOrigin } from '../../_auth'
import { readBoundedJson, RequestBodyLimitError } from '../../../../lib/request-body'
import { enforcePersistentRateLimit } from '../../../../lib/request-security'
import { createCvDraft } from '../../../../modules/teradoc/server/repository'
import { deleteTeradocDocuments, listAllTeradocDocuments } from '../../../../modules/teradoc/server/letters'
import { teraDocCvValidationError } from '../../../../modules/teradoc/cv-schema'

export async function GET(request: NextRequest) {
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const owner = String(auth.user?.id || '')
  const limit = await enforcePersistentRateLimit(owner, 'teradoc-cv-list', 60, 1200, 60_000)
  if (!limit.available) return NextResponse.json({ error: 'Teradoc est momentanément indisponible.' }, { status: 503 })
  if (!limit.allowed) return NextResponse.json({ error: 'Trop de consultations rapprochées.' }, { status: 429 })
  try { return NextResponse.json({ documents: await listAllTeradocDocuments(owner) }, { headers: { 'cache-control': 'no-store' } }) }
  catch { return NextResponse.json({ error: 'Impossible de charger vos CV.' }, { status: 503 }) }
}

export async function DELETE(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const owner = String(auth.user?.id || '')
  const limit = await enforcePersistentRateLimit(owner, 'teradoc-cv-delete', 10, 300, 60 * 60_000)
  if (!limit.available) return NextResponse.json({ error: 'Teradoc est momentanément indisponible.' }, { status: 503 })
  if (!limit.allowed) return NextResponse.json({ error: 'Trop de suppressions rapprochées.' }, { status: 429 })
  let body: unknown
  try { body = await readBoundedJson(request, 16 * 1024) }
  catch (error) { return NextResponse.json({ error: error instanceof RequestBodyLimitError ? 'Sélection trop volumineuse.' : 'Données de suppression invalides.' }, { status: error instanceof RequestBodyLimitError ? 413 : 400 }) }
  const ids = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>).ids : undefined
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 || ids.some(id => typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id))) {
    return NextResponse.json({ error: 'Sélection de CV invalide.' }, { status: 400 })
  }
  const uniqueIds = Array.from(new Set(ids as string[]))
  try {
    const deletedIds = await deleteTeradocDocuments(owner, uniqueIds)
    if (deletedIds.length !== uniqueIds.length) return NextResponse.json({ error: 'Un ou plusieurs CV sont introuvables. Aucun autre propriétaire n’a été touché.', deletedIds }, { status: 404 })
    return NextResponse.json({ success: true, deletedIds })
  } catch { return NextResponse.json({ error: 'Impossible de supprimer les documents sélectionnés.' }, { status: 503 }) }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const owner = String(auth.user?.id || '')
  const limit = await enforcePersistentRateLimit(owner, 'teradoc-cv-write', 20, 600, 60 * 60_000)
  if (!limit.available) return NextResponse.json({ error: 'Teradoc est momentanément indisponible.' }, { status: 503 })
  if (!limit.allowed) return NextResponse.json({ error: 'Trop de sauvegardes rapprochées.' }, { status: 429 })
  let body: unknown
  try { body = await readBoundedJson(request, 128 * 1024) }
  catch (error) { return NextResponse.json({ error: error instanceof RequestBodyLimitError ? 'CV trop volumineux.' : 'Données du CV invalides.' }, { status: error instanceof RequestBodyLimitError ? 413 : 400 }) }
  try { return NextResponse.json({ document: await createCvDraft(owner, body) }, { status: 201 }) }
  catch (error) { return NextResponse.json(teraDocCvValidationError(error), { status: 400, headers: { 'cache-control': 'no-store' } }) }
}
