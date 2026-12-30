import { eq } from 'drizzle-orm'
import { telegramNoticeOptouts } from '@/lib/db/schema'
import { withAuditContext } from '@/lib/audit/with-audit-context'
import { resolveTelegramBotCalendarActor, TelegramCalendarActorError } from '@/lib/calendar/calendar-actor'
import { NOT_LINKED_TEXT, type TelegramCallbackQuery } from '@/lib/calendar/telegram-topic-webhook'
import { answerTelegramCallback, editTelegramReplyMarkup } from '@/lib/telegram-bot'
import { NOTICE_CALLBACK_PREFIX, signupNoticeKeyboard } from '@/lib/telegram-notice-keyboard'

/**
 * Кнопка «Больше не присылать» / «Снова присылать» под сообщением об открытой
 * записи. `false` — кнопка не наша, пусть её разбирает следующий обработчик.
 */
export async function handleNoticeCallback(callback: TelegramCallbackQuery): Promise<boolean> {
  if (!callback.id || !callback.data?.startsWith(NOTICE_CALLBACK_PREFIX)) return false
  const choice = callback.data.slice(NOTICE_CALLBACK_PREFIX.length)
  if (!callback.from?.id || (choice !== 'off' && choice !== 'on')) {
    await answerTelegramCallback(callback.id, 'Кнопка устарела.')
    return true
  }

  let actor
  try {
    actor = await resolveTelegramBotCalendarActor(String(callback.from.id))
  } catch (error) {
    if (!(error instanceof TelegramCalendarActorError)) throw error
    await answerTelegramCallback(callback.id, NOT_LINKED_TEXT, { showAlert: true })
    return true
  }

  const { userId, name } = actor
  const optedOut = choice === 'off'
  await withAuditContext({ actorUserId: userId, actorLabel: name, source: 'telegram-bot' }, async (tx) => {
    if (optedOut) await tx.insert(telegramNoticeOptouts).values({ userId }).onConflictDoNothing()
    else await tx.delete(telegramNoticeOptouts).where(eq(telegramNoticeOptouts.userId, userId))
  })
  await answerTelegramCallback(callback.id, optedOut
    ? 'Больше не буду писать об открытой записи.'
    : 'Снова буду писать, когда на книгу откроется запись.')

  const chatId = callback.message?.chat?.id
  const messageId = callback.message?.message_id
  if (chatId && messageId) {
    await editTelegramReplyMarkup({ chatId: String(chatId), messageId, replyMarkup: signupNoticeKeyboard(optedOut) })
  }
  return true
}
