import { NextRequest, NextResponse } from 'next/server'
import { authenticate, requireSameOrigin } from '../../_auth'
import { readBoundedJson, RequestBodyLimitError } from '../../../../lib/request-body'
import { enforcePersistentRateLimit } from '../../../../lib/request-security'
import { createLetterDraft, deleteLetterDocuments, letterValidationPayload, listLetterDocuments } from '../../../../modules/teradoc/server/letters'

export async function GET(request: NextRequest) {
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const owner = String(auth.user?.id || '')
  const limit = await enforcePersistentRateLimit(owner, 'teradoc-letter-list', 60, 1200, 60_000)
  if (!limit.available) return NextResponse.json({ error: 'Teradoc est momentanément indisponible.' }, { status: 503 })
  if (!limit.allowed) return NextResponse.json({ error: 'Trop de consultations rapprochées.' }, { status: 429 })
  try { return NextResponse.json({ documents: await listLetterDocuments(owner) }, { headers: { 'cache-control': 'no-store' } }) }
  catch { return NextResponse.json({ error: 'Impossible de charger vos lettres.' }, { status: 503 }) }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const auth = await authenticate(request); if (auth.response) return auth.response
  const owner = String(auth.user?.id || '')
  const limit = await enforcePersistentRateLimit(owner, 'teradoc-letter-write', 30, 900, 60 * 60_000)
  if (!limit.available) return NextResponse.json({ error: 'Teradoc est momentanément indisponible.' }, { status: 503 })
  if (!limit.allowed) return NextResponse.json({ error: 'Trop de sauvegardes rapprochées.' }, { status: 429 })
  let body: unknown
  try { body = await readBoundedJson(request, 32 * 1024) }
  catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Lettre trop volumineuse.' : 'Données de la lettre invalides.' }, { status: tooLarge ? 413 : 400 }) }
  try {
    const document = await createLetterDraft(owner, body)
    return NextResponse.json({ document }, { status: 201, headers: { 'cache-control': 'no-store' } })
  } catch (error) { return NextResponse.json(letterValidationPayload(error), { status: 400 }) }
}

export async function DELETE(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const auth = await authenticate(request); if (auth.response) return auth.response
  const owner = String(auth.user?.id || '')
  const limit = await enforcePersistentRateLimit(owner, 'teradoc-letter-delete', 10, 300, 60 * 60_000)
  if (!limit.available) return NextResponse.json({ error: 'Teradoc est momentanément indisponible.' }, { status: 503 })
  if (!limit.allowed) return NextResponse.json({ error: 'Trop de suppressions rapprochées.' }, { status: 429 })
  let body: unknown
  try { body = await readBoundedJson(request, 16 * 1024) }
  catch (error) { return NextResponse.json({ error: error instanceof RequestBodyLimitError ? 'Sélection trop volumineuse.' : 'Données de suppression invalides.' }, { status: error instanceof RequestBodyLimitError ? 413 : 400 }) }
  const ids = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>).ids : undefined
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 || ids.some(id => typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id))) {
    return NextResponse.json({ error: 'Sélection de lettres invalide.' }, { status: 400 })
  }
  try {
    const uniqueIds = Array.from(new Set(ids as string[]))
    const deletedIds = await deleteLetterDocuments(owner, uniqueIds)
    return NextResponse.json({ deletedIds }, { headers: { 'cache-control': 'no-store' } })
  } catch { return NextResponse.json({ error: 'Impossible de supprimer les lettres sélectionnées.' }, { status: 503 }) }
}
