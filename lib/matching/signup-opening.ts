import { MIN_CIRCLE_SIZE } from './book-partition'
import type { MatchingAction } from './session-transition'

/** Событие журнала «человеку сообщили, что на книгу открылась запись». */
export const SIGNUP_NOTICE_EVENT = 'signup_open_notified'

/** Кто претендует на книгу: `bookId` → идентификаторы участников подбора. */
export type BookHolders = ReadonlyMap<string, ReadonlySet<string>>

/** Действия, после которых у книги может стать больше участников. */
const SIGNUP_OPENING_ACTIONS: ReadonlySet<MatchingAction['type']> = new Set<MatchingAction['type']>([
  'self_join',
  'admin_add',
  'change_book',
  'change_status',
  'replace_signup',
  'admin_assign_book',
  'admin_return_circle',
  'admin_return_participant',
  'self_return_participant',
])

export function canOpenSignup(actionType: MatchingAction['type']): boolean {
  return SIGNUP_OPENING_ACTIONS.has(actionType)
}

/**
 * Книги, на которые изменение открыло запись: участников было меньше трёх, стало
 * три или больше. На книгу со сформированным кругом запись уже открыта.
 */
export function openedBookIds(
  before: BookHolders,
  after: BookHolders,
  formedBookIds: ReadonlySet<string>,
): string[] {
  return Array.from(after.entries())
    .filter(([bookId, userIds]) => (
      userIds.size >= MIN_CIRCLE_SIZE &&
      (before.get(bookId)?.size ?? 0) < MIN_CIRCLE_SIZE &&
      !formedBookIds.has(bookId)
    ))
    .map(([bookId]) => bookId)
}

/** Кому сообщить: всем, кто может записаться, кроме того, чьё действие открыло запись. */
export function signupOpenRecipients(input: {
  holders: ReadonlySet<string>
  actorUserId: string | null
  hardUserIds: ReadonlySet<string>
  assignedUserIds: ReadonlySet<string>
}): string[] {
  return Array.from(input.holders).filter((userId) => (
    userId !== input.actorUserId &&
    !input.hardUserIds.has(userId) &&
    !input.assignedUserIds.has(userId)
  ))
}
