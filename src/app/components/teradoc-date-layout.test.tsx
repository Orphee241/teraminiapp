import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8')

describe('TeraDoc responsive date controls', () => {
  it('allows month fields and their grid cells to shrink inside the form', () => {
    expect(css).toMatch(/\.teradoc-form-grid\s*>\s*label\s*\{[^}]*min-width\s*:\s*0/)
    expect(css).toMatch(/\.teradoc-form-card\s+input\[type=["']month["']\]\s*\{[^}]*width\s*:\s*100%[^}]*max-width\s*:\s*100%[^}]*min-width\s*:\s*0[^}]*box-sizing\s*:\s*border-box/)
    expect(css).toMatch(/\.teradoc-repeatable\s*\{[^}]*min-width\s*:\s*0[^}]*box-sizing\s*:\s*border-box/)
    expect(css).toMatch(/\.teradoc-date-fields\s*\{[^}]*grid-template-columns\s*:\s*repeat\(2,minmax\(0,1fr\)\)/)
    expect(css).toMatch(/\.teradoc-date-fields\s+input\[type=["']month["']\]\s*\{[^}]*inline-size\s*:\s*100%[^}]*min-inline-size\s*:\s*0/)
    expect(css).toMatch(/\.teradoc-date-fields\s+input\[type=["']month["']\]\s*\{[^}]*appearance\s*:\s*none/)
    expect(css).toMatch(/\.teradoc-date-fields\s+input\[type=["']month["']\]\s*\{[^}]*height\s*:\s*42px[^}]*min-height\s*:\s*42px/)
    expect(css).toContain('.teradoc-date-fields { grid-template-columns:minmax(0,1fr); }')
  })
})
