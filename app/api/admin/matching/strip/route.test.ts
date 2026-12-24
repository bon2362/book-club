/** @jest-environment node */
import { auth } from '@/lib/auth'
import { getSiteSetting, setSiteSetting } from '@/lib/site-settings'
import { withAuditContext } from '@/lib/audit/with-audit-context'
import { GET, PATCH } from './route'

jest.mock('@/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/lib/site-settings', () => ({ getSiteSetting: jest.fn(), setSiteSetting: jest.fn() }))
jest.mock('@/lib/audit/with-audit-context', () => ({
  withAuditContext: jest.fn((_ctx, fn) => fn({})),
}))

function request(body: unknown) {
  return new Request('http://localhost/api/admin/matching/strip', { method: 'PATCH', body: JSON.stringify(body) })
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(auth as jest.Mock).mockResolvedValue({ user: { id: 'admin', isAdmin: true } })
})

it('не даёт обычному участнику читать и менять настройку', async () => {
  ;(auth as jest.Mock).mockResolvedValue({ user: { isAdmin: false } })
  expect((await GET()).status).toBe(403)
  expect((await PATCH(request({ enabled: false }))).status).toBe(403)
  expect(getSiteSetting).not.toHaveBeenCalled()
  expect(setSiteSetting).not.toHaveBeenCalled()
})

it('отклоняет некорректные значения', async () => {
  for (const body of [null, {}, { enabled: 'false' }]) {
    expect((await PATCH(request(body))).status).toBe(400)
  }
  expect(setSiteSetting).not.toHaveBeenCalled()
})

it('читает и сохраняет настройку с указанием администратора', async () => {
  ;(getSiteSetting as jest.Mock).mockResolvedValue(true)
  await expect((await GET()).json()).resolves.toEqual({ enabled: true })
  expect(getSiteSetting).toHaveBeenCalledWith('matching_strip_enabled')
  await expect((await PATCH(request({ enabled: false }))).json()).resolves.toEqual({ enabled: false })
  expect(withAuditContext).toHaveBeenCalledWith(expect.objectContaining({ actorUserId: 'admin', source: 'admin' }), expect.any(Function))
  expect(setSiteSetting).toHaveBeenCalledWith({}, 'matching_strip_enabled', false)
})
