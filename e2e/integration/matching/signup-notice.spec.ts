import type { APIRequestContext } from '@playwright/test'
import { test, expect } from '../../api-fixtures'

/** Кому и о какой книге бот сообщил в этой сессии: `userId:bookId`. */
async function notified(admin: APIRequestContext, sessionId: string): Promise<string[]> {
  const response = await admin.get(`/api/admin/matching/preference-events?sessionId=${sessionId}&eventType=signup_open_notified`)
  expect(response.ok(), await response.text()).toBe(true)
  const { events } = await response.json() as { events: Array<{ subjectUserId: string; bookId: string }> }
  return events.map(event => `${event.subjectUserId}:${event.bookId}`).sort()
}

test('the third reader opens sign-up: the other two are told once, even if the book closes and opens again', async ({
  matchingApiFixture,
  dbExec,
}) => {
  test.setTimeout(120_000)
  const { session, books, participantA, participantB, admin, addParticipant } = matchingApiFixture
  const [book] = books

  // Таких номеров в Telegram не бывает: сообщение не дойдёт до случайного человека.
  const stamp = Date.now()
  const link = async (userId: string, telegramId: string) => {
    await dbExec(
      `insert into user_identities (id, user_id, provider, provider_account_id) values ($1, $2, 'telegram', $3)`,
      [`__e2e_tg_notice_${telegramId}__`, userId, telegramId],
    )
    dbExec.registerCleanup(`delete from user_identities where provider = 'telegram' and provider_account_id = $1`, [telegramId])
  }
  await link(participantA.userId, `9991${stamp}`)
  await link(participantB.userId, `9992${stamp}`)
  expect(await notified(admin.request, session.id)).toEqual([])

  const participantC = await addParticipant('Вера Notice E2E', [book])
  await link(participantC.userId, `9993${stamp}`)
  const told = [`${participantA.userId}:${book.id}`, `${participantB.userId}:${book.id}`].sort()
  expect(await notified(admin.request, session.id)).toEqual(told)

  const removed = await participantC.request.delete(`/api/matching/books/${book.id}`)
  expect(removed.ok(), await removed.text()).toBe(true)
  const added = await participantC.request.post('/api/matching/books', { data: { bookId: book.id } })
  expect(added.ok(), await added.text()).toBe(true)
  expect(await notified(admin.request, session.id)).toEqual(told)
})
