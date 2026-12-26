/**
 * @jest-environment node
 */
jest.mock('@/lib/db', () => ({ db: {} }))
jest.mock('drizzle-orm', () => jest.requireActual('@/lib/matching/test-support/fake-drizzle-tx').fakeDrizzleOrm())
jest.mock('@/lib/db/schema', () => jest.requireActual('@/lib/matching/test-support/fake-drizzle-tx').fakeSchema())
jest.mock('@/lib/audit/with-audit-context', () => ({ withAuditContext: jest.fn() }))
jest.mock('@/lib/calendar/telegram-topic-webhook', () => ({ NOT_LINKED_TEXT: 'Сначала привяжите Telegram' }))
jest.mock('@/lib/calendar/calendar-actor', () => {
  class TelegramCalendarActorError extends Error {}
  return { resolveTelegramBotCalendarActor: jest.fn(), TelegramCalendarActorError }
})
jest.mock('@/lib/telegram-bot', () => ({ answerTelegramCallback: jest.fn(), editTelegramReplyMarkup: jest.fn() }))

import { withAuditContext } from '@/lib/audit/with-audit-context'
import { resolveTelegramBotCalendarActor, TelegramCalendarActorError } from '@/lib/calendar/calendar-actor'
import { createFakeTx } from '@/lib/matching/test-support/fake-drizzle-tx'
import { answerTelegramCallback, editTelegramReplyMarkup } from '@/lib/telegram-bot'
import { handleNoticeCallback } from './telegram-notice-optout'

const auditMock = withAuditContext as jest.Mock
const actorMock = resolveTelegramBotCalendarActor as jest.Mock
const answerMock = answerTelegramCallback as jest.Mock
const editMock = editTelegramReplyMarkup as jest.Mock
let tx: ReturnType<typeof createFakeTx>

const press = (data: string) => ({ id: 'cb-1', data, from: { id: 101 }, message: { message_id: 9, chat: { id: 101 } } })

beforeEach(() => {
  jest.clearAllMocks()
  tx = createFakeTx()
  auditMock.mockImplementation(async (_ctx: unknown, fn: (tx: unknown) => Promise<unknown>) => fn(tx))
  actorMock.mockResolvedValue({ userId: 'anna', name: 'Анна', isAdmin: false, source: 'telegram-bot' })
})

describe('handleNoticeCallback', () => {
  it('«Больше не присылать» сохраняет отказ нажавшего и меняет кнопку на «Снова присылать»', async () => {
    await expect(handleNoticeCallback(press('signup-notices:off'))).resolves.toBe(true)

    expect(actorMock).toHaveBeenCalledWith('101')
    expect(auditMock.mock.calls[0][0]).toEqual({ actorUserId: 'anna', actorLabel: 'Анна', source: 'telegram-bot' })
    expect(tx.writes).toEqual([{ op: 'insert', table: 'telegramNoticeOptouts', values: { userId: 'anna' } }])
    expect(answerMock).toHaveBeenCalledWith('cb-1', expect.stringContaining('Больше не буду'))
    expect(editMock).toHaveBeenCalledWith({
      chatId: '101',
      messageId: 9,
      replyMarkup: { inline_keyboard: [
        [{ text: 'Перейти к записи', url: 'https://www.slowreading.club/matching' }],
        [{ text: 'Снова присылать', callback_data: 'signup-notices:on' }],
      ] },
    })
  })

  it('«Снова присылать» удаляет отказ и возвращает прежнюю кнопку', async () => {
    await handleNoticeCallback(press('signup-notices:on'))

    expect(tx.writes).toEqual([{ op: 'delete', table: 'telegramNoticeOptouts' }])
    expect(editMock.mock.calls[0][0].replyMarkup.inline_keyboard[1]).toEqual([
      { text: 'Больше не присылать', callback_data: 'signup-notices:off' },
    ])
  })

  it('непривязанному Telegram объясняет, что делать, и ничего не сохраняет', async () => {
    actorMock.mockRejectedValue(new TelegramCalendarActorError('telegram_identity_not_linked'))
    await expect(handleNoticeCallback(press('signup-notices:off'))).resolves.toBe(true)

    expect(answerMock).toHaveBeenCalledWith('cb-1', 'Сначала привяжите Telegram', { showAlert: true })
    expect(tx.writes).toEqual([])
    expect(editMock).not.toHaveBeenCalled()
  })

  it('на испорченную кнопку отвечает, но ничего не сохраняет', async () => {
    await expect(handleNoticeCallback(press('signup-notices:maybe'))).resolves.toBe(true)
    expect(answerMock).toHaveBeenCalledWith('cb-1', 'Кнопка устарела.')
    expect(tx.writes).toEqual([])
  })

  it('чужие кнопки не трогает', async () => {
    await expect(handleNoticeCallback(press('calendar:b1:1790000000'))).resolves.toBe(false)
    expect(answerMock).not.toHaveBeenCalled()
  })
})
