import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8')
const page = readFileSync(resolve(process.cwd(), 'src/app/page.tsx'), 'utf8')

function desktopBlock(source: string): string {
  const start = source.indexOf('@media (min-width:900px) {')
  const end = source.indexOf('@media (min-width:900px) and (max-height:700px)', start)
  return source.slice(start, end)
}

describe('desktop shell sidebar rail', () => {
  const desktop = desktopBlock(css)

  it('structurally pins the desktop app-header to the first grid row and full-width', () => {
    expect(desktop).toMatch(/\.app-header\s*\{[^}]*grid-column\s*:\s*1\s*\/\s*-1[^}]*\}/)
    expect(desktop).toMatch(/\.app-header\s*\{[^}]*grid-row\s*:\s*1[^}]*\}/)
  })

  it('gives the shell a full-height grid with an auto header row and a bounded content row', () => {
    expect(desktop).toMatch(/\.app-shell\s*\{[^}]*grid-template-rows\s*:\s*auto\s+minmax\(0,\s*1fr\)[^}]*\}/)
    expect(desktop).toMatch(/\.app-shell\s*\{[^}]*height\s*:\s*100dvh[^}]*\}/)
    expect(desktop).toMatch(/\.app-shell\s*\{[^}]*overflow\s*:\s*hidden[^}]*\}/)
  })

  it('keeps the desktop sidebar as a single full-height rail in column 1 below the header', () => {
    const rules = desktop.match(/\.bottom-nav\s*\{[^}]*\}/g) ?? []
    expect(rules).toHaveLength(1)
    expect(rules[0]).toMatch(/grid-column\s*:\s*1\b/)
    expect(rules[0]).toMatch(/grid-row\s*:\s*2\b/)
    expect(rules[0]).toMatch(/height\s*:\s*100%/)
    expect(rules[0]).toMatch(/overflow-y\s*:\s*auto/)
    expect(rules[0]).toMatch(/flex-direction\s*:\s*column/)
  })

  it('keeps the content in column 2 of the second row', () => {
    expect(desktop).toMatch(/\.content\s*\{[^}]*grid-column\s*:\s*2[^}]*grid-row\s*:\s*2[^}]*\}/)
  })

  it('renders header, content and nav in this DOM order with the header inside the shell', () => {
    const shellStart = page.indexOf('<main className="app-shell">')
    const headerAt = page.indexOf('<header className="app-header">', shellStart)
    const contentAt = page.indexOf('<div className="content">', shellStart)
    const navAt = page.indexOf('<nav className="bottom-nav">', shellStart)
    expect(shellStart).toBeGreaterThan(-1)
    expect(headerAt).toBeGreaterThan(shellStart)
    expect(contentAt).toBeGreaterThan(headerAt)
    expect(navAt).toBeGreaterThan(contentAt)
  })
})
