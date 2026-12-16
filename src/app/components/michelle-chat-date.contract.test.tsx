import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const page = readFileSync(resolve(process.cwd(), 'src/app/page.tsx'), 'utf8')
const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8')

describe('Michelle floating chat dates', () => {
  it('renders one floating date overlay during scroll and tracks each message day', () => {
    expect(page).toContain('onScroll={handleChatScroll}')
    expect(page).toContain('className="chat-floating-date"')
    expect(page).toContain('data-message-date={dateLabel}')
    expect(page).toContain('updateFloatingDate(container)')
    expect(page).toContain("window.setTimeout(() => { visibleFloatingDate.current = ''; setFloatingDate('') }, 800)")
    expect(page).toContain("if (nextDate !== visibleFloatingDate.current)")
  })

  it('uses the requested labels for today, yesterday, day before yesterday and older dates', () => {
    expect(page).toContain('Aujourd’hui')
    expect(page).toContain('Hier')
    expect(page).toContain('Avant-hier')
    expect(page).toContain("day: '2-digit', month: 'long'")
  })

  it('keeps the overlay fixed above the scrolling message flow without changing bubble alignment', () => {
    expect(css).toContain('.chat-floating-date { position:fixed; top:calc(var(--telegram-top-inset) + 92px); left:50%;')
    expect(css).toContain('.chat-message-row.user { justify-content:flex-end; }')
    expect(css).toContain('.chat-message-row.assistant { justify-content:flex-start; }')
  })
})
