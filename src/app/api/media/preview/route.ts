import { NextRequest, NextResponse } from 'next/server'
import { authenticate } from '../../_auth'
import { openOwnedMedia } from '../../../../modules/media/server/repository'

/** Redirige vers une URL signée fraîche pour un média de l'utilisateur (la clé objet seule est persistée). */
export async function GET(request: NextRequest) {
  const auth = await authenticate(request); if (auth.response) return auth.response
  const userId = String(auth.user?.id || '')
  const key = (new URL(request.url).searchParams.get('key') || '').trim()
  if (!userId || !key.startsWith(`teraminiapp/${userId}/`)) return NextResponse.json({ error: 'Média introuvable.' }, { status: 404 })
  try {
    const url = await openOwnedMedia(userId, key)
    return NextResponse.redirect(url, 302)
  } catch {
    return NextResponse.json({ error: 'Média introuvable.' }, { status: 404 })
  }
}
