import { query } from '../../shared/server/database'

let schemaReady: Promise<void> | null = null

async function ensureSchema() {
  if (schemaReady) return schemaReady
  schemaReady = query(`CREATE TABLE IF NOT EXISTS michelle_tool_requests (
    request_id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL
  )`).then(() => undefined).catch(error => { schemaReady = null; throw error })
  return schemaReady
}

export async function consumeRequestId(requestId: string, now = new Date()) {
  await ensureSchema()
  const cutoff = new Date(now.getTime() - 10 * 60_000).toISOString()
  await query('DELETE FROM michelle_tool_requests WHERE created_at < ?1', [cutoff])
  const rows = await query('INSERT INTO michelle_tool_requests (request_id,created_at) VALUES (?1,?2) ON CONFLICT(request_id) DO NOTHING RETURNING request_id', [requestId, now.toISOString()])
  return Boolean(rows[0])
}
