import { runMatchingTransition } from '@/lib/matching/session-transition-db'
import { executeMatchingTransition } from '@/lib/matching/session-transition'
import { findSignupOpenings, loadBookHolders, notifySignupOpened } from '@/lib/matching/signup-notice-db'
import { withAuditContext } from '@/lib/audit/with-audit-context'

jest.mock('@/lib/db', () => ({ db: {} }))
jest.mock('@/lib/matching-analytics', () => ({ reportMatchingEvents: jest.fn() }))
jest.mock('@/lib/audit/with-audit-context', () => ({ withAuditContext: jest.fn() }))
jest.mock('@/lib/matching/signup-notice-db', () => ({
  loadBookHolders: jest.fn(),
  findSignupOpenings: jest.fn(),
  notifySignupOpened: jest.fn(),
}))
jest.mock('@/lib/matching/session-transition', () => ({
  ...jest.requireActual('@/lib/matching/session-transition'),
  executeMatchingTransition: jest.fn(),
}))

const withAuditMock = withAuditContext as jest.Mock
const executeMock = executeMatchingTransition as jest.Mock
const loadMock = loadBookHolders as jest.Mock
const findMock = findSignupOpenings as jest.Mock
const notifyMock = notifySignupOpened as jest.Mock

const openings = [{ bookId: 'b1', userIds: ['anna', 'boris'] }]
const addBook = { type: 'change_book', userId: 'vera', bookId: 'b1', operation: 'add' } as const
let order: string[]

const vera = { userId: 'vera', label: 'Вера', source: 'matching' }
const admin = { userId: 'admin', label: 'Админ', source: 'admin' }

function run(action: Parameters<typeof runMatchingTransition>[0]['action'] = addBook, actor = vera) {
  return runMatchingTransition({ sessionId: 's1', actor, action })
}

function sessionStatus(status: string) {
  const tx = { execute: jest.fn(async () => { order.push('lock'); return { rows: [{ status, stateVersion: 4, multibookReady: true }] } }) }
  withAuditMock.mockImplementation(async (_ctx: unknown, fn: (tx: unknown) => Promise<unknown>) => {
    const result = await fn(tx)
    order.push('commit')
    return result
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  order = []
  sessionStatus('open')
  loadMock.mockImplementation(async () => { order.push('load'); return `holders-${loadMock.mock.calls.length}` })
  executeMock.mockImplementation(async () => { order.push('change'); return { changed: true, stateVersion: 5 } })
  findMock.mockReturnValue(openings)
  notifyMock.mockImplementation(async () => { order.push('notify') })
})

describe('runMatchingTransition: сообщение об открытой записи', () => {
  it('сравнивает участников до и после изменения под блокировкой и сообщает после сохранения', async () => {
    await expect(run()).resolves.toEqual({ changed: true, stateVersion: 5 })

    expect(order).toEqual(['lock', 'load', 'change', 'load', 'commit', 'notify'])
    expect(findMock).toHaveBeenCalledWith('holders-1', 'holders-2', 'vera')
    expect(notifyMock).toHaveBeenCalledWith({ sessionId: 's1', stateVersion: 5, openings })
  })

  it('когда участника добавил администратор, пропускает администратора, а не участника', async () => {
    await run({ type: 'admin_add', userId: 'vera' }, admin)
    expect(findMock).toHaveBeenCalledWith('holders-1', 'holders-2', 'admin')
  })

  it('молчит, если транзакция откатилась', async () => {
    withAuditMock.mockRejectedValue(new Error('rollback'))
    await expect(run()).rejects.toThrow('rollback')
    expect(notifyMock).not.toHaveBeenCalled()
  })

  it('молчит, если ничего не изменилось', async () => {
    executeMock.mockResolvedValue({ changed: false, stateVersion: 4 })
    await run()
    expect(findMock).not.toHaveBeenCalled()
    expect(notifyMock).not.toHaveBeenCalled()
  })

  it('молчит, когда сессия закрыта', async () => {
    sessionStatus('closed')
    await run()
    expect(loadMock).not.toHaveBeenCalled()
    expect(notifyMock).not.toHaveBeenCalled()
  })

  it('не делает лишних запросов для действий, которые не добавляют участников', async () => {
    await run({ type: 'change_rank', userId: 'vera', bookId: 'b1', rank: 1 })
    expect(order).toEqual(['change', 'commit'])
  })
})
