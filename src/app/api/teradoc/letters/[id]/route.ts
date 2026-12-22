import { NextRequest, NextResponse } from 'next/server'
import { authenticate, requireSameOrigin } from '../../../_auth'
import { readBoundedJson, RequestBodyLimitError } from '../../../../../lib/request-body'
import { enforcePersistentRateLimit } from '../../../../../lib/request-security'
import { deleteLetterDocuments, getLetterDocument, letterValidationPayload, markLetterGenerated, updateLetterDraft } from '../../../../../modules/teradoc/server/letters'

const validId = (value: string) => /^[0-9a-f-]{36}$/i.test(value)

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(request); if (auth.response) return auth.response
  const owner = String(auth.user?.id || '')
  const limit = await enforcePersistentRateLimit(owner, 'teradoc-letter-detail-read', 120, 1200, 60_000)
  if (!limit.available) return NextResponse.json({ error: 'Teradoc est momentanément indisponible.' }, { status: 503 })
  if (!limit.allowed) return NextResponse.json({ error: 'Trop de consultations rapprochées.' }, { status: 429 })
  const { id } = await params
  if (!validId(id)) return NextResponse.json({ error: 'Identifiant de lettre invalide.' }, { status: 400 })
  const document = await getLetterDocument(owner, id)
  return document ? NextResponse.json({ document }, { headers: { 'cache-control': 'no-store' } }) : NextResponse.json({ error: 'Lettre introuvable.' }, { status: 404 })
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const auth = await authenticate(request); if (auth.response) return auth.response
  const owner = String(auth.user?.id || '')
  const { id } = await params
  if (!validId(id)) return NextResponse.json({ error: 'Identifiant de lettre invalide.' }, { status: 400 })
  const limit = await enforcePersistentRateLimit(owner, 'teradoc-letter-write', 30, 900, 60 * 60_000)
  if (!limit.available) return NextResponse.json({ error: 'Teradoc est momentanément indisponible.' }, { status: 503 })
  if (!limit.allowed) return NextResponse.json({ error: 'Trop de sauvegardes rapprochées.' }, { status: 429 })
  let body: unknown
  try { body = await readBoundedJson(request, 96 * 1024) }
  catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Lettre trop volumineuse.' : 'Données de la lettre invalides.' }, { status: tooLarge ? 413 : 400 }) }
  try {
    const document = await updateLetterDraft(owner, id, body)
    return document ? NextResponse.json({ document }) : NextResponse.json({ error: 'Lettre introuvable.' }, { status: 404 })
  } catch (error) { return NextResponse.json(letterValidationPayload(error), { status: 400, headers: { 'cache-control': 'no-store' } }) }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const auth = await authenticate(request); if (auth.response) return auth.response
  const owner = String(auth.user?.id || '')
  const { id } = await params
  if (!validId(id)) return NextResponse.json({ error: 'Identifiant de lettre invalide.' }, { status: 400 })
  const limit = await enforcePersistentRateLimit(owner, 'teradoc-letter-generate', 10, 300, 60 * 60_000)
  if (!limit.available) return NextResponse.json({ error: 'Teradoc est momentanément indisponible.' }, { status: 503 })
  if (!limit.allowed) return NextResponse.json({ error: 'Trop de générations rapprochées.' }, { status: 429 })
  const generated = await markLetterGenerated(owner, id)
  return generated ? NextResponse.json({ success: true, status: 'GENERATED' }) : NextResponse.json({ error: 'Lettre introuvable.' }, { status: 404 })
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const originError = requireSameOrigin(request); if (originError) return originError
  const auth = await authenticate(request); if (auth.response) return auth.response
  const owner = String(auth.user?.id || '')
  const { id } = await params
  if (!validId(id)) return NextResponse.json({ error: 'Identifiant de lettre invalide.' }, { status: 400 })
  const limit = await enforcePersistentRateLimit(owner, 'teradoc-letter-delete', 10, 300, 60 * 60_000)
  if (!limit.available) return NextResponse.json({ error: 'Teradoc est momentanément indisponible.' }, { status: 503 })
  if (!limit.allowed) return NextResponse.json({ error: 'Trop de suppressions rapprochées.' }, { status: 429 })
  const deleted = await deleteLetterDocuments(owner, [id])
  return deleted.length ? NextResponse.json({ deletedIds: deleted }) : NextResponse.json({ error: 'Lettre introuvable.' }, { status: 404 })
}
