import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('Michelle production contract', () => {
  it('does not convert every upstream failure into a greeting', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/app/api/michelle/route.ts'), 'utf8')
    expect(source).toContain("Michelle est momentanément indisponible.")
    expect(source).toContain('response.ok && reply')
    expect(source).toContain("previous_messages")
    expect(source).toContain('michelleRequest')
    expect(source).toContain('x-michelle-request-id')
    expect(source).not.toContain("'teraminiapp:tools'")
  })

  it('persists and reloads the authoritative conversation', () => {
    const page = readFileSync(resolve(process.cwd(), 'src/app/page.tsx'), 'utf8')
    expect(page).toContain("fetch('/api/conversations'")
    expect(page).toContain("if (!michelleOpen || !initData) return")
    expect(page).not.toContain("Bonjour, je suis Michelle, assistante de Terainterface. Comment puis-je vous aider ?' }])")
  })
})
