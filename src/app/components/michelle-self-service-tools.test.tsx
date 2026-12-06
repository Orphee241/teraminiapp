import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  listPayments: vi.fn(),
  getPayment: vi.fn(),
  availableDocumentCredits: vi.fn(),
  cancelMichelleDocument: vi.fn(),
}))

vi.mock('../../modules/billing/server/repository', () => ({
  listPayments: mocks.listPayments,
  getPayment: mocks.getPayment,
  availableDocumentCredits: mocks.availableDocumentCredits,
}))
vi.mock('../../modules/documents/server/repository', () => ({
  cancelMichelleDocument: mocks.cancelMichelleDocument,
}))

import { MICHELLE_TOOL_CATALOG } from '../../modules/michelle-tools/server/contracts'
import { executeMichelleTool } from '../../modules/michelle-tools/server/executor'

describe('Michelle self-service tools', () => {
  beforeEach(() => vi.clearAllMocks())

  it('publishes read-only payment history, payment status and credits tools', () => {
    expect(MICHELLE_TOOL_CATALOG).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'billing.payments.list', mutating: false }),
      expect.objectContaining({ name: 'billing.payment.get', mutating: false }),
      expect.objectContaining({ name: 'billing.credits.get', mutating: false }),
    ]))
  })

  it('uses the signed owner separately from tool arguments for billing reads', async () => {
    mocks.listPayments.mockResolvedValue([{ deposit_id: 'dep-1', status: 'COMPLETED' }])
    const result = await executeMichelleTool({ requestId: 'r1', tool: 'billing.payments.list', arguments: { owner: '999', extra: true }, userContext: 'unused' }, '123')
    expect(result).toEqual({ requestId: 'r1', ok: true, result: [{ deposit_id: 'dep-1', status: 'COMPLETED' }] })
    expect(mocks.listPayments).toHaveBeenCalledWith('123')
  })

  it('rejects payment status lookup with an invalid deposit identifier', async () => {
    const result = await executeMichelleTool({ requestId: 'r2', tool: 'billing.payment.get', arguments: { depositId: '../other-owner' }, userContext: 'unused' }, '123')
    expect(result).toMatchObject({ requestId: 'r2', ok: false, code: 'INVALID_ARGUMENTS' })
    expect(mocks.getPayment).not.toHaveBeenCalled()
  })

  it('requires explicit confirmation and keeps cancellation owner-scoped', async () => {
    mocks.cancelMichelleDocument.mockResolvedValue({ ok: true, result: { id: '42', status: 'CANCELLED' } })
    const result = await executeMichelleTool({ requestId: 'r3', tool: 'documents.cancel', arguments: { id: '42', reason: 'Erreur de saisie', confirmed: true, owner: '999' }, userContext: 'unused' }, '123')
    expect(result).toEqual({ requestId: 'r3', ok: true, result: { id: '42', status: 'CANCELLED' } })
    expect(mocks.cancelMichelleDocument).toHaveBeenCalledWith('123', '42', 'Erreur de saisie', true)
  })

  it('does not cancel without confirmation', async () => {
    const result = await executeMichelleTool({ requestId: 'r4', tool: 'documents.cancel', arguments: { id: '42', reason: 'Erreur de saisie', confirmed: false }, userContext: 'unused' }, '123')
    expect(result).toMatchObject({ requestId: 'r4', ok: false, code: 'CONFIRMATION_REQUIRED' })
    expect(mocks.cancelMichelleDocument).not.toHaveBeenCalled()
  })
})
