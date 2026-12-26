import { NextRequest, NextResponse } from 'next/server'
import { authenticate } from '../../_auth'
import { openOwnedMedia } from '../../../../modules/media/server/repository'

/** Renvoie un média de l'utilisateur directement (proxy même-origine).
 *  B2 ne renvoie pas d'en-têtes CORS : une redirection vers l'URL signée échoue en fetch navigateur.
 *  Support HTTP Range (206) : requis par les WebView iOS/Android pour lire et se déplacer dans un audio. */
export async function GET(request: NextRequest) {
  const auth = await authenticate(request); if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  const key = (new URL(request.url).searchParams.get('key') || '').trim()
  if (!userId || !key.startsWith(`teraminiapp/${userId}/`)) return NextResponse.json({ error: 'Média introuvable.' }, { status: 404 })
  try {
    const media = await openOwnedMedia(userId, key)
    const total = media.length
    const baseHeaders = { 'content-type': media.contentType, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=60' }
    const range = request.headers.get('range')
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
      if (match) {
        let start = match[1] ? Number(match[1]) : 0
        let end = match[2] ? Number(match[2]) : total - 1
        if (!match[1] && match[2]) { start = Math.max(0, total - Number(match[2])); end = total - 1 }
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
          return new NextResponse(null, { status: 416, headers: { ...baseHeaders, 'content-range': `bytes */${total}` } })
        }
        end = Math.min(end, total - 1)
        const chunk = media.bytes.subarray(start, end + 1)
        return new NextResponse(new Uint8Array(chunk), {
          status: 206,
          headers: { ...baseHeaders, 'content-range': `bytes ${start}-${end}/${total}`, 'content-length': String(chunk.length) },
        })
      }
    }
    return new NextResponse(new Uint8Array(media.bytes), {
      status: 200,
      headers: { ...baseHeaders, 'content-length': String(total) },
    })
  } catch {
    return NextResponse.json({ error: 'Média introuvable.' }, { status: 404 })
  }
}
