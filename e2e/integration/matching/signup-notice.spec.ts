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

test('a reader who turned messages off is skipped, the other one is still told', async ({ matchingApiFixture, dbExec }) => {
  test.setTimeout(120_000)
  const { session, books, participantA, participantB, admin, addParticipant } = matchingApiFixture
  const [book] = books
  const stamp = Date.now()
  for (const [userId, telegramId] of [[participantA.userId, `9994${stamp}`], [participantB.userId, `9995${stamp}`]]) {
    await dbExec(
      `insert into user_identities (id, user_id, provider, provider_account_id) values ($1, $2, 'telegram', $3)`,
      [`__e2e_tg_notice_${telegramId}__`, userId, telegramId],
    )
    dbExec.registerCleanup(`delete from user_identities where provider = 'telegram' and provider_account_id = $1`, [telegramId])
  }
  await dbExec('insert into telegram_notice_optouts (user_id) values ($1)', [participantA.userId])

  await addParticipant('Вера Optout E2E', [book])
  expect(await notified(admin.request, session.id)).toEqual([`${participantB.userId}:${book.id}`])
})

test('merging accounts keeps messages turned off and remembers what was already told', async ({ matchingApiFixture, dbExec }, testInfo) => {
  const { admin, session, books } = matchingApiFixture
  const seed = testInfo.testId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)
  const [sourceId, targetId] = [`__e2e_optout_source_${seed}__`, `__e2e_optout_target_${seed}__`]
  dbExec.registerCleanup('delete from "user" where id = any($1::text[])', [[sourceId, targetId]])
  dbExec.registerCleanup('delete from user_merge_events where source_user_id = $1', [sourceId])
  await dbExec('insert into "user" (id, name) values ($1, $1), ($2, $2)', [sourceId, targetId])
  await dbExec('insert into telegram_notice_optouts (user_id) values ($1)', [sourceId])
  await dbExec(
    `insert into matching_events (id, session_id, event_type, subject_user_id, source, book_id, state_version)
     values ($1, $2, 'signup_open_notified', $3, 'system', $4, 1)`,
    [`__e2e_told_${seed}__`, session.id, sourceId, books[0].id],
  )

  const merged = await admin.request.post('/api/admin/users/merge', {
    data: { sourceUserId: sourceId, targetUserId: targetId, reason: 'E2E optout' },
  })
  expect(merged.ok(), await merged.text()).toBe(true)
  const rows = await dbExec('select user_id from telegram_notice_optouts where user_id = any($1::text[])', [[sourceId, targetId]])
  expect(rows).toEqual([{ user_id: targetId }])
  expect(await notified(admin.request, session.id)).toEqual([`${targetId}:${books[0].id}`])
})
