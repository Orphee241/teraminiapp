import { NextRequest, NextResponse } from 'next/server'
import { authenticate } from '../../_auth'
import { openOwnedMedia } from '../../../../modules/media/server/repository'

/** Renvoie l'image d'un média de l'utilisateur directement (proxy même-origine).
 *  B2 ne renvoie pas d'en-têtes CORS : une redirection vers l'URL signée échoue en fetch navigateur. */
export async function GET(request: NextRequest) {
  const auth = await authenticate(request); if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  const key = (new URL(request.url).searchParams.get('key') || '').trim()
  if (!userId || !key.startsWith(`teraminiapp/${userId}/`)) return NextResponse.json({ error: 'Média introuvable.' }, { status: 404 })
  try {
    const media = await openOwnedMedia(userId, key)
    return new NextResponse(new Uint8Array(media.bytes), {
      status: 200,
      headers: { 'content-type': media.contentType, 'content-length': String(media.length), 'cache-control': 'private, max-age=60' },
    })
  } catch {
    return NextResponse.json({ error: 'Média introuvable.' }, { status: 404 })
  }
}
