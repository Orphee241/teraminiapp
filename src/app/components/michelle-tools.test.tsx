import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { getMichelleTool, MICHELLE_TOOL_CATALOG } from '../../modules/michelle-tools/server/contracts'
import { verifyMichelleToolSignature } from '../../modules/michelle-tools/server/executor'

describe('Michelle tool gateway contracts', () => {
  it('publishes only explicitly registered tools', () => {
    expect(MICHELLE_TOOL_CATALOG.map(tool => tool.name)).toEqual(['documents.create', 'documents.prepare', 'documents.update', 'documents.list', 'documents.get', 'documents.send', 'documents.cancel', 'billing.payments.list', 'billing.payment.get', 'billing.credits.get', 'profile.get', 'profile.update', 'teradoc.list_cv', 'teradoc.get_cv', 'teradoc.create_cv_draft', 'teradoc.update_cv_draft'])
    expect(getMichelleTool('billing.create_payment')).toBeNull()
  })

  it('verifies timestamped HMAC signatures and rejects replay windows', () => {
    const secret = 'test-shared-secret'
    const body = JSON.stringify({ requestId: 'req-1', userContext: '123.1.signature', tool: 'teradoc.list_cv', arguments: {} })
    const timestamp = String(Math.floor(Date.now() / 1000))
    const signature = `sha256=${crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`
    expect(verifyMichelleToolSignature(body, timestamp, signature, secret)).toBe(true)
    expect(verifyMichelleToolSignature(body, String(Number(timestamp) - 301), signature, secret)).toBe(false)
    expect(verifyMichelleToolSignature(body, timestamp, 'sha256=invalid', secret)).toBe(false)
  })
})
