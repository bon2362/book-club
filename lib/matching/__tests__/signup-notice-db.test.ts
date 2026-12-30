/**
 * @jest-environment node
 */
jest.mock('@/lib/db', () => ({ db: {} }))
jest.mock('drizzle-orm', () => jest.requireActual('@/lib/matching/test-support/fake-drizzle-tx').fakeDrizzleOrm())
jest.mock('@/lib/db/schema', () => jest.requireActual('@/lib/matching/test-support/fake-drizzle-tx').fakeSchema())
jest.mock('@/lib/audit/with-audit-context', () => ({ withAuditContext: jest.fn() }))
jest.mock('@/lib/telegram-bot', () => ({ sendTelegramPrivateMessage: jest.fn() }))

import { withAuditContext } from '@/lib/audit/with-audit-context'
import { sendTelegramPrivateMessage } from '@/lib/telegram-bot'
import { findSignupOpenings, loadBookHolders, notifySignupOpened } from '../signup-notice-db'
import { createFakeTx, type FakeRows } from '../test-support/fake-drizzle-tx'

const withAuditMock = withAuditContext as jest.Mock
const sendMock = sendTelegramPrivateMessage as jest.Mock

beforeEach(() => {
  jest.clearAllMocks()
  sendMock.mockResolvedValue(true)
  jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { jest.restoreAllMocks() })

const sessionId = 'session-1'

describe('loadBookHolders', () => {
  it('считает участником книги каждого, у кого она в списке, есть запись или назначение', async () => {
    const tx = createFakeTx({ rows: {
      signupBooks: [[{ bookId: 'b1', userId: 'anna' }, { bookId: 'b1', userId: 'boris' }]],
      matchingBookIntents: [[{ bookId: 'b1', userId: 'boris', kind: 'hard' }, { bookId: 'b1', userId: 'gleb', kind: 'conditional' }]],
      matchingBookAssignments: [[{ bookId: 'b1', userId: 'vera' }]],
      matchingSessionBookStates: [[{ bookId: 'b2' }]],
    } })

    const state = await loadBookHolders(tx as never, sessionId)

    expect(Array.from(state.holders.get('b1') ?? []).sort()).toEqual(['anna', 'boris', 'gleb', 'vera'])
    expect(Array.from(state.hardUserIds.get('b1') ?? [])).toEqual(['boris'])
    expect(Array.from(state.assignedUserIds.get('b1') ?? [])).toEqual(['vera'])
    expect(Array.from(state.formedBookIds)).toEqual(['b2'])
  })
})

describe('findSignupOpenings', () => {
  it('для каждой открытой книги называет тех, кому о ней сообщить', () => {
    const empty = { hardUserIds: new Map(), assignedUserIds: new Map(), formedBookIds: new Set<string>() }
    const before = { ...empty, holders: new Map([['b1', new Set(['anna', 'boris'])], ['b2', new Set(['anna', 'gleb'])]]) }
    const after = {
      ...empty,
      holders: new Map([['b1', new Set(['anna', 'boris', 'vera'])], ['b2', new Set(['anna', 'gleb', 'vera'])]]),
      hardUserIds: new Map([['b2', new Set(['gleb'])]]),
    }

    expect(findSignupOpenings(before, after, 'vera')).toEqual([
      { bookId: 'b1', userIds: ['anna', 'boris'] },
      { bookId: 'b2', userIds: ['anna'] },
    ])
  })
})

describe('notifySignupOpened', () => {
  const people = {
    userIdentities: [[
      { userId: 'anna', chatId: '101', name: 'Анна' },
      { userId: 'boris', chatId: '102', name: 'Борис' },
    ]],
    books: [[{ id: 'b1', title: 'Капитал' }, { id: 'b2', title: 'Долг' }]],
  } satisfies FakeRows

  function useTx(rows: FakeRows) {
    const tx = createFakeTx({ rows })
    withAuditMock.mockImplementation(async (_ctx: unknown, fn: (tx: unknown) => Promise<unknown>) => fn(tx))
    return tx
  }
  const notify = (openings: Array<{ bookId: string; userIds: string[] }>) => (
    notifySignupOpened({ sessionId, stateVersion: 7, openings })
  )

  it('пишет каждому о книге и даёт ссылку на страницу подбора', async () => {
    useTx(people)
    await notify([{ bookId: 'b1', userIds: ['anna', 'boris'] }])

    expect(sendMock.mock.calls.map(([message]) => message.chatId)).toEqual(['101', '102'])
    expect(sendMock.mock.calls[0][0]).toEqual({
      chatId: '101',
      text: 'На книгу «Капитал» теперь можно записаться: она есть в списках минимум у трёх участников.',
      replyMarkup: { inline_keyboard: [
        [{ text: 'Перейти к записи', url: 'https://www.slowreading.club/matching' }],
        [{ text: 'Больше не присылать', callback_data: 'signup-notices:off' }],
      ] },
    })
  })

  it('о книгах, открытых одним действием, присылает каждому одно сообщение со списком его книг', async () => {
    const tx = useTx(people)
    await notify([{ bookId: 'b1', userIds: ['anna', 'boris'] }, { bookId: 'b2', userIds: ['anna'] }])

    expect(sendMock.mock.calls.map(([message]) => [message.chatId, message.text])).toEqual([
      ['101', 'Теперь можно записаться на книги из вашего списка:\n• «Капитал»\n• «Долг»\n\nКаждая есть в списках минимум у трёх участников.'],
      ['102', 'На книгу «Капитал» теперь можно записаться: она есть в списках минимум у трёх участников.'],
    ])
    // Отметка остаётся на каждую книгу: повтор считается по книгам, а не по сообщениям.
    expect((tx.writes[0].values as Array<{ subjectUserId: string; bookId: string }>).map(row => [row.subjectUserId, row.bookId]))
      .toEqual([['anna', 'b1'], ['boris', 'b1'], ['anna', 'b2']])
  })

  it('в списке нет книг, о которых человек уже знает', async () => {
    useTx({ ...people, matchingEvents: [[{ bookId: 'b1', userId: 'anna' }]] })
    await notify([{ bookId: 'b1', userIds: ['anna'] }, { bookId: 'b2', userIds: ['anna'] }])

    expect(sendMock.mock.calls.map(([message]) => message.text)).toEqual([
      'На книгу «Долг» теперь можно записаться: она есть в списках минимум у трёх участников.',
    ])
  })

  it('не пишет о книге тому, кому уже сообщил о ней в этой сессии', async () => {
    const tx = useTx({ ...people, matchingEvents: [[{ bookId: 'b1', userId: 'anna' }]] })
    await notify([{ bookId: 'b1', userIds: ['anna', 'boris'] }])

    expect(sendMock.mock.calls.map(([message]) => message.chatId)).toEqual(['102'])
    expect(tx.writes).toEqual([{ op: 'insert', table: 'matchingEvents', values: [
      expect.objectContaining({ eventType: 'signup_open_notified', subjectUserId: 'boris', bookId: 'b1' }),
    ] }])
  })

  it('сохраняет отметку о сообщении до отправки, от имени системы', async () => {
    const order: string[] = []
    const tx = createFakeTx({ rows: people })
    withAuditMock.mockImplementation(async (_ctx: unknown, fn: (tx: unknown) => Promise<unknown>) => {
      const result = await fn(tx)
      order.push('commit')
      return result
    })
    sendMock.mockImplementation(async () => { order.push('send'); return true })
    await notify([{ bookId: 'b1', userIds: ['anna'] }])

    expect(order).toEqual(['commit', 'send'])
    expect(withAuditMock.mock.calls[0][0]).toEqual({ actorUserId: null, source: 'system' })
    expect(tx.writes[0].values).toEqual([expect.objectContaining({
      sessionId, stateVersion: 7, source: 'system', actorUserId: null,
      subjectUserId: 'anna', subjectNameSnapshot: 'Анна', metadata: { bookTitle: 'Капитал' },
    })])
  })

  it('пропускает участника без Telegram и ничего о нём не записывает', async () => {
    const tx = useTx({ ...people, userIdentities: [[]] })
    await notify([{ bookId: 'b1', userIds: ['anna'] }])

    expect(sendMock).not.toHaveBeenCalled()
    expect(tx.writes).toEqual([])
  })

  it('не пишет тому, кто отключил сообщения, и ничего о нём не записывает', async () => {
    const tx = useTx({ ...people, telegramNoticeOptouts: [[{ userId: 'anna' }]] })
    await notify([{ bookId: 'b1', userIds: ['anna'] }])

    expect(sendMock).not.toHaveBeenCalled()
    expect(tx.writes).toEqual([])
  })

  it('молчит и подсказывает про миграцию, пока таблицы отказов нет', async () => {
    withAuditMock.mockRejectedValue(Object.assign(new Error('relation "telegram_notice_optouts" does not exist'), { code: '42P01' }))
    await expect(notify([{ bookId: 'b1', userIds: ['anna'] }])).resolves.toBeUndefined()

    expect(sendMock).not.toHaveBeenCalled()
    expect(JSON.stringify((console.error as jest.Mock).mock.calls)).toContain('0069_telegram_notice_optouts')
  })

  it('при двух привязанных Telegram пишет один раз, в последний использованный', async () => {
    useTx({ ...people, userIdentities: [[
      { userId: 'anna', chatId: '101', name: 'Анна' },
      { userId: 'anna', chatId: '909', name: 'Анна' },
    ]] })
    await notify([{ bookId: 'b1', userIds: ['anna'] }])

    expect(sendMock.mock.calls.map(([message]) => message.chatId)).toEqual(['909'])
  })

  it('один отказ Telegram не мешает остальным', async () => {
    useTx(people)
    sendMock.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(true)
    await expect(notify([{ bookId: 'b1', userIds: ['anna', 'boris'] }])).resolves.toBeUndefined()

    expect(sendMock.mock.calls.map(([message]) => message.chatId)).toEqual(['101', '102'])
  })

  it('если Telegram не подтвердил отправку, добавляет об этом запись в журнал', async () => {
    const tx = useTx(people)
    sendMock.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    await notify([{ bookId: 'b1', userIds: ['anna', 'boris'] }, { bookId: 'b2', userIds: ['anna'] }])

    expect(tx.writes).toHaveLength(2)
    expect(tx.writes[1].values).toEqual(['b1', 'b2'].map(bookId => expect.objectContaining({
      eventType: 'signup_open_unconfirmed', subjectUserId: 'anna', bookId, source: 'system', stateVersion: 7,
    })))
  })

  it('если всё отправлено, лишних записей в журнале нет', async () => {
    const tx = useTx(people)
    await notify([{ bookId: 'b1', userIds: ['anna', 'boris'] }])
    expect(tx.writes).toHaveLength(1)
  })

  it('не бросает ошибку, если база недоступна', async () => {
    withAuditMock.mockRejectedValue(new Error('db down'))
    await expect(notify([{ bookId: 'b1', userIds: ['anna'] }])).resolves.toBeUndefined()
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('не обращается к базе, если ничего не открылось', async () => {
    await notify([])
    expect(withAuditMock).not.toHaveBeenCalled()
  })
})
