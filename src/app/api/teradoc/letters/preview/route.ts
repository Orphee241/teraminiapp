import { NextRequest, NextResponse } from 'next/server'
import { authenticate, requireSameOrigin } from '../../../_auth'
import { readBoundedJson, RequestBodyLimitError } from '../../../../../lib/request-body'
import { enforcePersistentRateLimit } from '../../../../../lib/request-security'
import { letterValidationPayload, renderLetterPdf, sanitizeTeradocLetter } from '../../../../../modules/teradoc/server/letters'

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const auth = await authenticate(request)
  if (auth.response) return auth.response
  const owner = String(auth.user?.id || '')
  const limit = await enforcePersistentRateLimit(owner, 'teradoc-letter-preview', 120, 2400, 10 * 60_000)
  if (!limit.available) return NextResponse.json({ error: 'Teradoc est momentanément indisponible.' }, { status: 503 })
  if (!limit.allowed) return NextResponse.json({ error: 'Trop de prévisualisations rapprochées.' }, { status: 429 })
  let body: unknown
  try { body = await readBoundedJson(request, 128 * 1024) }
  catch (error) { const tooLarge = error instanceof RequestBodyLimitError; return NextResponse.json({ error: tooLarge ? 'Lettre trop volumineuse.' : 'Données de la lettre invalides.' }, { status: tooLarge ? 413 : 400 }) }
  try {
    const letter = sanitizeTeradocLetter(body)
    const pdf = renderLetterPdf(letter)
    return new NextResponse(new Uint8Array(pdf), { status: 200, headers: {
      'content-type': 'application/pdf',
      'content-disposition': 'inline; filename="teradoc-lettre-preview.pdf"',
      'cache-control': 'private, no-store, max-age=0',
    } })
  } catch (error) { return NextResponse.json(letterValidationPayload(error), { status: 400 }) }
}
