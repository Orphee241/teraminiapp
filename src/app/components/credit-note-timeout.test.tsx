import { describe, expect, it } from 'vitest'
import { CREDIT_NOTE_REQUEST_TIMEOUT_MS } from '../../lib/external-service'

describe('credit note request timeout', () => {
  it('allows a complete credit-note issuance instead of aborting at the short document timeout', () => {
    expect(CREDIT_NOTE_REQUEST_TIMEOUT_MS).toBe(45_000)
  })
})
