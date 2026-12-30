/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server'
import * as authModule from '@/lib/auth'

jest.mock('@/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/lib/audit/with-audit-context', () => ({
  withAuditContext: (_ctx: unknown, fn: (tx: unknown) => unknown) => fn(jest.requireMock('@/lib/db').db),
}))

const execute = jest.fn()
jest.mock('@/lib/db', () => ({ db: { execute } }))

import { PUT } from './route'

const mockAuth = authModule.auth as jest.Mock

function makeReq(body: unknown) {
  return new NextRequest('http://localhost/api/admin/books/reorder', {
    method: 'PUT',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  execute.mockReset()
  mockAuth.mockReset()
})

describe('PUT /api/admin/books/reorder', () => {
  it('returns 403 without an admin session', async () => {
    mockAuth.mockResolvedValue({ user: { isAdmin: false } })
    const res = await PUT(makeReq({ ids: ['a'] }))
    expect(res.status).toBe(403)
    expect(execute).not.toHaveBeenCalled()
  })

  it('returns 403 without any session', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await PUT(makeReq({ ids: ['a'] }))
    expect(res.status).toBe(403)
  })

  it('returns 400 when body is not valid JSON', async () => {
    mockAuth.mockResolvedValue({ user: { isAdmin: true } })
    const req = new NextRequest('http://localhost/api/admin/books/reorder', {
      method: 'PUT',
      body: 'not json',
      headers: { 'Content-Type': 'application/json' },
    })
    const res = await PUT(req)
    expect(res.status).toBe(400)
  })

  it('returns 400 when ids is missing', async () => {
    mockAuth.mockResolvedValue({ user: { isAdmin: true } })
    const res = await PUT(makeReq({}))
    expect(res.status).toBe(400)
  })

  it('returns 400 when ids is empty', async () => {
    mockAuth.mockResolvedValue({ user: { isAdmin: true } })
    const res = await PUT(makeReq({ ids: [] }))
    expect(res.status).toBe(400)
  })

  it('returns 400 when ids contains a non-string', async () => {
    mockAuth.mockResolvedValue({ user: { isAdmin: true } })
    const res = await PUT(makeReq({ ids: ['ok', 7] }))
    expect(res.status).toBe(400)
  })

  it('rejects duplicate positions', async () => {
    mockAuth.mockResolvedValue({ user: { isAdmin: true } })
    expect((await PUT(makeReq({ ids: ['a', 'a'] }))).status).toBe(400)
    expect(execute).not.toHaveBeenCalled()
  })

  it('sends the ordered ids in one statement', async () => {
    mockAuth.mockResolvedValue({ user: { isAdmin: true } })
    const ids = ['c', 'a', 'b']
    expect((await PUT(makeReq({ ids }))).status).toBe(200)
    expect(execute).toHaveBeenCalledTimes(1)
    expect(execute.mock.calls[0][0].queryChunks).toContain(JSON.stringify(ids))
  })
})
