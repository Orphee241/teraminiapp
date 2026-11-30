// All Teraminiapp server modules share Michelle's identity database. Never fall
// back to generic TURSO_* settings: they can point to a tenant business database
// and make data ownership non-deterministic.
const tursoUrl = () => process.env.MICHELLE_TURSO_DATABASE_URL || ''
const tursoToken = () => process.env.MICHELLE_TURSO_AUTH_TOKEN || ''
function endpoint(raw: string) { return `${String(raw).replace(/^libsql:\/\//, 'https://').replace(/\/$/, '')}/v2/pipeline` }
function value(cell: any) { return cell?.type === 'null' ? null : cell?.value ?? cell }

type CacheEntry = { value: Record<string, unknown>[]; expiresAt: number; touchedAt: number }
const queryCache = new Map<string, CacheEntry>()
const pendingReads = new Map<string, Promise<Record<string, unknown>[]>>()
const cacheTtl = () => Math.max(1_000, Number(process.env.TURSO_QUERY_CACHE_TTL_MS || 30_000))
const cacheLimit = () => Math.max(50, Number(process.env.TURSO_QUERY_CACHE_MAX_ENTRIES || 500))
function cacheKey(sql: string, args: unknown[]) { return `${sql}\u0000${JSON.stringify(args)}` }
function evictCache() {
  while (queryCache.size > cacheLimit()) {
    const oldest = Array.from(queryCache.entries()).sort((a, b) => a[1].touchedAt - b[1].touchedAt)[0]
    if (!oldest) break
    queryCache.delete(oldest[0])
  }
}
function invalidateQueryCache(match?: (key: string) => boolean) {
  if (!match) { queryCache.clear(); return }
  for (const key of Array.from(queryCache.keys())) if (match(key)) queryCache.delete(key)
}
export async function query(sql: string, args: unknown[] = []) {
  const normalized = sql.trim().toUpperCase()
  const cacheable = normalized.startsWith('SELECT')
  const key = cacheKey(sql, args)
  if (cacheable) {
    const cached = queryCache.get(key)
    if (cached && cached.expiresAt > Date.now()) { cached.touchedAt = Date.now(); return cached.value }
    const pending = pendingReads.get(key)
    if (pending) return pending
  }
  const run = (async () => {
    const url = tursoUrl(), token = tursoToken()
    if (!url || !token) throw new Error('storage_unconfigured_michelle_database')
    const response = await fetch(endpoint(url), { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ requests: [{ type: 'execute', stmt: { sql, args: args.map(v => ({ type: typeof v === 'number' ? 'integer' : v == null ? 'null' : 'text', value: v == null ? undefined : String(v) })) } }] }), cache: 'no-store' })
    if (!response.ok) throw new Error(`storage_http_${response.status}`)
    const payload = await response.json() as any
    const failed = payload.results?.find((item: any) => item.type === 'error' || item.response?.type === 'error')
    if (failed) throw new Error(`storage_query_failed:${failed.error?.message || failed.response?.error?.message || 'unknown'}`)
    const result = payload.results?.[0]?.response?.result || {}
    const rows = (result.rows || []).map((row: any[]) => Object.fromEntries((result.cols || []).map((col: any, i: number) => [col.name, value(row[i])])))
    if (cacheable) { const now = Date.now(); queryCache.set(key, { value: rows, expiresAt: now + cacheTtl(), touchedAt: now }); evictCache() }
    else invalidateQueryCache()
    return rows
  })()
  if (!cacheable) return run
  pendingReads.set(key, run)
  try { return await run } finally { pendingReads.delete(key) }
}
