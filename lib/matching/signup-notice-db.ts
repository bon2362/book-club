import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { db } from '@/lib/db'
import {
  books,
  matchingBookAssignments,
  matchingBookIntents,
  matchingEvents,
  matchingSessionBookStates,
  matchingSessionParticipants,
  signupBooks,
  telegramNoticeOptouts,
  userIdentities,
  users,
} from '@/lib/db/schema'
import { isMissingRelationError } from '@/lib/db/errors'
import { withAuditContext } from '@/lib/audit/with-audit-context'
import { sendTelegramPrivateMessage } from '@/lib/telegram-bot'
import { signupNoticeKeyboard } from '@/lib/telegram-notice-keyboard'
import { buildMatchingEventRows } from './matching-events'
import { openedBookIds, SIGNUP_NOTICE_EVENT, signupOpenRecipients, type BookHolders } from './signup-opening'

type DbClient = typeof db

const UNCONFIRMED_EVENT = 'signup_open_unconfirmed'
const SYSTEM_ACTOR = { userId: null, label: null, source: 'system' }

export interface BookHoldersState {
  holders: BookHolders
  hardUserIds: BookHolders
  assignedUserIds: BookHolders
  formedBookIds: ReadonlySet<string>
}

/** Книга, на которую открылась запись, и те, кому об этом сообщить. */
export interface SignupOpening {
  bookId: string
  userIds: string[]
}

interface SignupNotice {
  userId: string
  userName: string
  chatId: string
  bookId: string
  bookTitle: string
}

function groupByBook(rows: Array<{ bookId: string; userId: string }>): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>()
  for (const { bookId, userId } of rows) {
    const userIds = result.get(bookId) ?? new Set<string>()
    userIds.add(userId)
    result.set(bookId, userIds)
  }
  return result
}

/**
 * Участники каждой книги сессии. Считаются так же, как на странице подбора
 * (`book-public-state.ts`): книга в списке, запись или назначение. Те, кого
 * отправили читать, в подборе не участвуют.
 */
export async function loadBookHolders(tx: DbClient, sessionId: string): Promise<BookHoldersState> {
  const activeParticipant = (userId: typeof signupBooks.userId | typeof matchingBookIntents.userId | typeof matchingBookAssignments.userId) => and(
    eq(matchingSessionParticipants.sessionId, sessionId),
    eq(matchingSessionParticipants.userId, userId),
    isNull(matchingSessionParticipants.completedAt),
  )
  const [interests, intents, assignments, formed] = await Promise.all([
    tx.select({ bookId: signupBooks.bookId, userId: signupBooks.userId })
      .from(signupBooks)
      .innerJoin(matchingSessionParticipants, activeParticipant(signupBooks.userId))
      .where(isNull(signupBooks.personalStatus)),
    tx.select({ bookId: matchingBookIntents.bookId, userId: matchingBookIntents.userId, kind: matchingBookIntents.kind })
      .from(matchingBookIntents)
      .innerJoin(matchingSessionParticipants, activeParticipant(matchingBookIntents.userId))
      .where(eq(matchingBookIntents.sessionId, sessionId)),
    tx.select({ bookId: matchingBookAssignments.bookId, userId: matchingBookAssignments.userId })
      .from(matchingBookAssignments)
      .innerJoin(matchingSessionParticipants, activeParticipant(matchingBookAssignments.userId))
      .where(eq(matchingBookAssignments.sessionId, sessionId)),
    tx.select({ bookId: matchingSessionBookStates.bookId })
      .from(matchingSessionBookStates)
      .where(eq(matchingSessionBookStates.sessionId, sessionId)),
  ])
  return {
    holders: groupByBook([...interests, ...intents, ...assignments]),
    hardUserIds: groupByBook(intents.filter((intent) => intent.kind === 'hard')),
    assignedUserIds: groupByBook(assignments),
    formedBookIds: new Set(formed.map((row) => row.bookId)),
  }
}

export function findSignupOpenings(
  before: BookHoldersState,
  after: BookHoldersState,
  actorUserId: string | null,
): SignupOpening[] {
  const nobody: ReadonlySet<string> = new Set()
  return openedBookIds(before.holders, after.holders, after.formedBookIds).map((bookId) => ({
    bookId,
    userIds: signupOpenRecipients({
      holders: after.holders.get(bookId) ?? nobody,
      actorUserId,
      hardUserIds: after.hardUserIds.get(bookId) ?? nobody,
      assignedUserIds: after.assignedUserIds.get(bookId) ?? nobody,
    }),
  }))
}

/**
 * Личные сообщения бота о том, что на книгу открылась запись.
 *
 * Отметка в `matching_events` сохраняется до отправки, поэтому о каждой книге
 * человек узнаёт не больше одного раза за сессию. Если Telegram не подтвердит
 * отправку, повторной попытки не будет, но в журнале появится запись об этом.
 *
 * Best-effort: сбой не должен влиять на уже сохранённое изменение списка.
 */
export async function notifySignupOpened(input: {
  sessionId: string
  stateVersion: number
  openings: SignupOpening[]
}): Promise<void> {
  if (input.openings.every((opening) => opening.userIds.length === 0)) return
  try {
    const noticesByChat = new Map<string, SignupNotice[]>()
    for (const notice of await claimNotices(input)) {
      noticesByChat.set(notice.chatId, [...(noticesByChat.get(notice.chatId) ?? []), notice])
    }
    const unconfirmed = (await Promise.all(Array.from(noticesByChat, async ([chatId, notices]) => {
      const sent = await sendTelegramPrivateMessage({
        chatId,
        text: noticeText(notices.map((notice) => notice.bookTitle)),
        replyMarkup: signupNoticeKeyboard(false),
      }).catch(() => false)
      return sent ? [] : notices
    }))).flat()
    if (unconfirmed.length > 0) {
      await withAuditContext({ actorUserId: null, source: 'system' }, async (tx) => {
        await tx.insert(matchingEvents).values(noticeEventRows(input, UNCONFIRMED_EVENT, unconfirmed))
      })
    }
  } catch (error) {
    if (isMissingRelationError(error)) {
      // Без таблицы отказов не узнать, кто просил не писать, поэтому молчим всем.
      console.error('[signup-notice] apply drizzle/0069_telegram_notice_optouts.sql to enable messages')
      return
    }
    console.error('[signup-notice] notifySignupOpened failed', { errorName: (error as Error)?.name })
  }
}

/** Одно действие может открыть сразу много книг: например, участник вступил с готовым списком. */
function noticeText(bookTitles: string[]): string {
  if (bookTitles.length === 1) {
    return `На книгу «${bookTitles[0]}» теперь можно записаться: она есть в списках минимум у трёх участников.`
  }
  return [
    'Теперь можно записаться на книги из вашего списка:',
    ...bookTitles.map((title) => `• «${title}»`),
    '',
    'Каждая есть в списках минимум у трёх участников.',
  ].join('\n')
}

function noticeEventRows(
  input: { sessionId: string; stateVersion: number },
  eventType: string,
  notices: SignupNotice[],
) {
  return buildMatchingEventRows({
    sessionId: input.sessionId,
    actor: SYSTEM_ACTOR,
    namesByUserId: new Map(notices.map((notice) => [notice.userId, notice.userName])),
    bookTitlesById: new Map(notices.map((notice) => [notice.bookId, notice.bookTitle])),
    events: notices.map(({ userId, bookId }) => ({
      eventType,
      stateVersion: input.stateVersion,
      subjectUserId: userId,
      bookId,
    })),
  })
}

/** Кому и о каких книгах сообщить. Отметки об этом уже сохранены, по одной на книгу. */
async function claimNotices(input: {
  sessionId: string
  stateVersion: number
  openings: SignupOpening[]
}): Promise<SignupNotice[]> {
  const bookIds = input.openings.map((opening) => opening.bookId)
  const userIds = Array.from(new Set(input.openings.flatMap((opening) => opening.userIds)))

  return withAuditContext({ actorUserId: null, source: 'system' }, async (tx) => {
    // Блокировка сессии не даёт двум одновременным изменениям сообщить об одной книге дважды.
    await tx.execute(sql`SELECT id FROM matching_sessions WHERE id = ${input.sessionId} FOR UPDATE`)
    const [optoutRows, identityRows, bookRows, notifiedRows] = await Promise.all([
      tx.select({ userId: telegramNoticeOptouts.userId })
        .from(telegramNoticeOptouts)
        .where(inArray(telegramNoticeOptouts.userId, userIds)),
      // Telegram может быть привязан не один: в Map остаётся последний использованный.
      tx.select({ userId: userIdentities.userId, chatId: userIdentities.providerAccountId, name: users.name })
        .from(userIdentities)
        .innerJoin(users, eq(users.id, userIdentities.userId))
        .where(and(eq(userIdentities.provider, 'telegram'), inArray(userIdentities.userId, userIds)))
        .orderBy(asc(userIdentities.lastSeenAt)),
      tx.select({ id: books.id, title: books.title }).from(books).where(inArray(books.id, bookIds)),
      tx.select({ bookId: matchingEvents.bookId, userId: matchingEvents.subjectUserId })
        .from(matchingEvents)
        .where(and(
          eq(matchingEvents.sessionId, input.sessionId),
          eq(matchingEvents.eventType, SIGNUP_NOTICE_EVENT),
          inArray(matchingEvents.bookId, bookIds),
          inArray(matchingEvents.subjectUserId, userIds),
        )),
    ])
    const optedOut = new Set(optoutRows.map((row) => row.userId))
    const recipients = new Map(identityRows.map((row) => [row.userId, row]))
    const titles = new Map(bookRows.map((row) => [row.id, row.title]))
    const notified = new Set(notifiedRows.map((row) => `${row.userId}:${row.bookId}`))

    const notices = input.openings.flatMap(({ bookId, userIds: openingUserIds }) => (
      openingUserIds.flatMap((userId) => {
        const recipient = recipients.get(userId)
        const bookTitle = titles.get(bookId)
        if (!recipient || !bookTitle || optedOut.has(userId) || notified.has(`${userId}:${bookId}`)) return []
        return [{ userId, userName: recipient.name?.trim() || 'Без имени', chatId: recipient.chatId, bookId, bookTitle }]
      })
    ))
    if (notices.length === 0) return []

    await tx.insert(matchingEvents).values(noticeEventRows(input, SIGNUP_NOTICE_EVENT, notices))
    return notices
  })
}
