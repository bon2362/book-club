'use client'

import { useRef, useState } from 'react'
import { track } from '@/lib/analytics'
import { useBookDetail } from './BookDetailProvider'
import CoverImage from './CoverImage'
import MatchingBookCard, { type MatchingBookCommandAction } from './MatchingBookCard'
import MatchingBookAdminControls, { type MatchingBookAdminAction, type MatchingBookAdminCommand } from './MatchingBookAdminControls'
import MatchingInstructions from './MatchingInstructions'
import type { MatchingBookDetail } from './MatchingBookDetailModal'
import {
  matchingBookDetail,
  isTailBook,
  type MatchingBookModeState,
} from './matching-book-types'
import { DEFAULT_MATCHING_INSTRUCTIONS, type MatchingInstructions as MatchingInstructionsData } from '@/lib/matching/instructions-content'

interface Props {
  sessionId: string
  stateVersion: number
  sessionStatus: string
  viewerRef: string
  bookMode: MatchingBookModeState
  booksById: Record<string, MatchingBookDetail>
  isAdmin: boolean
  mutationUserId?: string
  onState: (state: unknown) => void
  onRefresh: () => Promise<void>
  instructions?: MatchingInstructionsData
}

type PendingCommand = { bookId: string; action: MatchingBookCommandAction | MatchingBookAdminAction | 'returnToMatching' } | null

export default function MatchingBooksView({
  sessionId,
  stateVersion,
  sessionStatus,
  viewerRef,
  bookMode,
  booksById,
  isAdmin,
  mutationUserId,
  onState,
  onRefresh,
  instructions = DEFAULT_MATCHING_INSTRUCTIONS,
}: Props) {
  const { openBook } = useBookDetail()
  const [pending, setPending] = useState<PendingCommand>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [otherExpanded, setOtherExpanded] = useState(false)
  const [confirmReturn, setConfirmReturn] = useState(false)
  const [confirmedBookIds, setConfirmedBookIds] = useState<string[]>([])
  const [returning, setReturning] = useState(false)
  const focusRef = useRef<{ bookId: string; element: HTMLButtonElement } | null>(null)
  const viewerHasHard = bookMode.books.some((book) => book.viewerStatus === 'hard')
  const selectedBooks = bookMode.viewerAssignmentBookIds
    .map((bookId) => booksById[bookId] ?? bookMode.books.find((book) => book.bookId === bookId))
    .filter((book): book is NonNullable<typeof book> => Boolean(book))
  const mutationsAvailable = bookMode.mutationsAvailable !== false
  const viewerCompleted = bookMode.viewerCompleted === true
  const readOnly = sessionStatus === 'closed' || !mutationsAvailable || viewerCompleted
  // Добавлять книги есть смысл, только пока участник может на них записаться.
  const canAddBooks = !isAdmin && !readOnly
  // The read model owns canonical sorting (including catalog-order tie breaking).
  const books = bookMode.books
  const tailBooks = !isAdmin && !viewerCompleted
    ? books.filter((book) => isTailBook(book, viewerRef, bookMode.viewerAssignmentBookIds))
    : []
  const activeBooks = tailBooks.length > 0
    ? books.filter((book) => !isTailBook(book, viewerRef, bookMode.viewerAssignmentBookIds))
    : books
  const [tailExpanded, setTailExpanded] = useState(false)
  const currentBooks = viewerCompleted && !isAdmin ? books.filter(book => book.viewerPersonalStatus === 'reading' && bookMode.viewerAssignmentBookIds.includes(book.bookId)) : []
  const otherBooks = viewerCompleted && !isAdmin ? books.filter(book => !currentBooks.includes(book)) : []
  const oldBookings = viewerCompleted ? books.filter(book => book.viewerStatus === 'hard' && !bookMode.viewerAssignmentBookIds.includes(book.bookId)) : []

  async function returnParticipant() {
    if (returning) return
    setReturning(true)
    setMessage(null)
    try {
      const query = mutationUserId ? `?as=${encodeURIComponent(mutationUserId)}` : ''
      const response = await fetch(`/api/matching/sessions/${sessionId}/book-actions${query}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'returnParticipant', confirmedBookIds, expectedStateVersion: stateVersion }),
      })
      const body = await response.json().catch(() => ({})) as { error?: string; state?: unknown }
      if (response.status === 409 && body.state) {
        onState(body.state)
        setConfirmReturn(false)
        setConfirmedBookIds([])
        setMessage('Сессия изменилась. Данные обновлены — проверьте записи и повторите действие.')
        return
      }
      if (!response.ok) throw new Error(bookActionErrorMessage(body.error))
      if (body.state) onState(body.state)
      else await onRefresh()
      setConfirmReturn(false)
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Не удалось вернуться в подбор')
    } finally { setReturning(false) }
  }

  async function performCommand(action: MatchingBookCommandAction, bookId: string, control: HTMLButtonElement) {
    if (pending) return
    focusRef.current = { bookId, element: control }
    setPending({ action, bookId })
    setMessage(null)
    try {
      const impersonationQuery = mutationUserId ? `?as=${encodeURIComponent(mutationUserId)}` : ''
      const response = await fetch(`/api/matching/sessions/${sessionId}/book-actions${impersonationQuery}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, bookId, expectedStateVersion: stateVersion }),
      })
      const body = await response.json().catch(() => ({})) as { error?: string; state?: unknown }
      if (response.status === 409 && body.state) {
        onState(body.state)
        setMessage('Сессия изменилась. Данные обновлены — повторите действие.')
        return
      }
      if (!response.ok) throw new Error(bookActionErrorMessage(body.error))
      if (body.state) onState(body.state)
      else await onRefresh()
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Не удалось изменить выбор')
    } finally {
      setPending(null)
      requestAnimationFrame(() => {
        const previous = focusRef.current
        if (!previous) return
        if (previous.element.isConnected) previous.element.focus()
        else document.querySelector<HTMLElement>(`[data-testid="matching-book-card-${CSS.escape(previous.bookId)}"] button`)?.focus()
      })
    }
  }

  function command(action: MatchingBookCommandAction, bookId: string, control: HTMLButtonElement) {
    void performCommand(action, bookId, control)
  }

  async function returnToMatching(bookId: string, control: HTMLButtonElement) {
    if (pending) return
    focusRef.current = { bookId, element: control }
    setPending({ action: 'returnToMatching', bookId })
    setMessage(null)
    try {
      const response = await fetch(`/api/signup-books/${bookId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: null }),
      })
      const body = await response.json().catch(() => ({})) as { error?: string }
      if (!response.ok) throw new Error(body.error ?? 'Не удалось вернуть книгу в подбор')
      await onRefresh()
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Не удалось вернуть книгу в подбор')
    } finally {
      setPending(null)
      requestAnimationFrame(() => {
        const previous = focusRef.current
        if (!previous) return
        if (previous.element.isConnected) previous.element.focus()
        else document.querySelector<HTMLElement>(`[data-testid="matching-book-card-${CSS.escape(previous.bookId)}"] button`)?.focus()
      })
    }
  }

  async function adminCommand(bookId: string, command: MatchingBookAdminCommand) {
    if (pending) return
    setPending({ action: command.action, bookId })
    setMessage(null)
    try {
      const response = await fetch(`/api/admin/matching/sessions/${sessionId}/book-admin-actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...command,
          bookId,
          userId: command.participant?.adminUserId,
          participantRef: command.participant?.ref,
          participant: undefined,
          expectedStateVersion: stateVersion,
        }),
      })
      const body = await response.json().catch(() => ({})) as { error?: string; state?: unknown }
      if (response.status === 409 && body.state) {
        onState(body.state)
        setMessage('Сессия изменилась. Данные обновлены — повторите действие.')
        return
      }
      if (!response.ok) throw new Error(body.error ?? 'Не удалось изменить состав')
      if (body.state) onState(body.state)
      else await onRefresh()
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Не удалось изменить состав')
    } finally {
      setPending(null)
    }
  }

  if (books.length === 0 && !viewerCompleted) {
    return (
      <div className="nd-mb-empty" data-testid="matching-books-empty">
        <p>В вашем списке пока нет книг для матчинга.</p>
        {canAddBooks && <a href="/" className="nd-mb-btn is-hard nd-mb-add">Добавить книги</a>}
      </div>
    )
  }

  function renderBook(book: MatchingBookModeState['books'][number], isTail = false) {
    return <div className="nd-mb-list-item" key={book.bookId}>
      <MatchingBookCard
        book={book}
        viewerRef={viewerRef}
        viewerHasHard={viewerHasHard}
        readOnly={readOnly}
        readOnlyNote={viewerCompleted ? 'Ваш подбор завершён — книга доступна только для просмотра' : undefined}
        adminMode={isAdmin}
        controlsDisabled={pending !== null}
        pendingAction={pending?.bookId === book.bookId && ['setConditional', 'unsetConditional', 'setHard', 'cancelHard'].includes(pending.action) ? pending.action as MatchingBookCommandAction : null}
        returnPending={pending?.bookId === book.bookId && pending.action === 'returnToMatching'}
        className={isTail ? 'is-tail' : undefined}
        onCommand={command}
        onReturnToMatching={returnToMatching}
        onOpenBook={(selected, control) => {
          focusRef.current = { bookId: selected.bookId, element: control }
          openBook(matchingBookDetail(selected, booksById[selected.bookId]), [], selected.participants)
        }}
        adminControls={isAdmin && mutationsAvailable ? (
          <MatchingBookAdminControls
            book={book}
            adminParticipants={bookMode.adminParticipants ?? []}
            pending={pending !== null}
            onAction={(command) => adminCommand(book.bookId, command)}
          />
        ) : undefined}
      />
    </div>
  }

  return (
    <div className="nd-mb-view" data-testid="matching-books-view" aria-busy={pending !== null}>
      <header className="nd-mb-intro">
        {isAdmin ? <h2>Книги сессии</h2> : (
          <div className="nd-mb-intro-row">
            <div className="nd-mb-intro-text"><MatchingInstructions instructions={instructions} /></div>
            {canAddBooks && <a href="/" className="nd-mb-btn is-outline nd-mb-add">Добавить книги</a>}
          </div>
        )}
        {isAdmin ? (
          <p>Здесь можно увидеть и скорректировать актуальные договорённости участников.</p>
        ) : null}
        {readOnly && (!isAdmin || !mutationsAvailable) && (
          <div className="nd-mb-slot" data-testid="matching-books-readonly">
            {viewerCompleted
              ? <div className="nd-mb-return-status">
                  <strong>Сейчас вы не участвуете в подборе</strong>
                  <p>Вы можете выбрать ещё одну книгу. Ваш текущий круг и книга сохранятся, а ваш список снова будет учитываться в подборе.</p>
                  {sessionStatus === 'open' && mutationsAvailable ? <>
                    {!confirmReturn ? <button type="button" className="nd-mb-btn is-hard" onClick={() => oldBookings.length ? setConfirmReturn(true) : void returnParticipant()} disabled={returning}>{returning ? 'Возвращаем…' : 'Вернуться в подбор'}</button> : <div className="nd-mb-return-confirm">
                      <p>Выберите прежние записи, которые хотите сохранить. Остальные записи будут отменены.</p>
                      {oldBookings.map(book => <label key={book.bookId}><input type="checkbox" checked={confirmedBookIds.includes(book.bookId)} onChange={event => setConfirmedBookIds(ids => event.target.checked ? [...ids, book.bookId] : ids.filter(id => id !== book.bookId))} /> {book.title}</label>)}
                      <div><button type="button" className="nd-mb-btn is-hard" disabled={returning} onClick={() => void returnParticipant()}>Подтвердить и вернуться</button> <button type="button" className="nd-mb-btn is-ghost" disabled={returning} onClick={() => setConfirmReturn(false)}>Отмена</button></div>
                    </div>}
                  </> : <p>{sessionStatus === 'closed' ? 'Сессия закрыта, вернуться в подбор сейчас нельзя.' : 'Подбор временно недоступен.'}</p>}
                </div>
              : !mutationsAvailable
              ? 'Матчинг временно недоступен — обновление базы данных ещё не завершено'
              : 'Сессия закрыта — выбор доступен только для просмотра'}
          </div>
        )}
      </header>
      {selectedBooks.length > 0 && !isAdmin && (
        <div className="nd-mb-selection" data-testid="matching-books-selection">
          <span>{viewerCompleted ? 'Вы читаете ' : 'Вы записаны на '}<strong>{selectedBooks.map((book) => book.title).join(', ')}</strong></span>
        </div>
      )}
      {message && <div className="nd-mb-message" data-testid="matching-books-message" aria-live="polite">{message}</div>}
      <div className="nd-mb-list">
        {(viewerCompleted && !isAdmin ? currentBooks : activeBooks).map((book) => renderBook(book))}
        {viewerCompleted && !isAdmin && otherBooks.length > 0 && <section className="nd-mb-tail">
          <button type="button" className="nd-mb-tail-toggle" aria-expanded={otherExpanded} aria-controls="matching-other-books" onClick={() => setOtherExpanded(value => !value)}>
            <span className="nd-mb-tail-copy"><strong>Другие книги из вашего списка</strong><span>Пока доступны только для просмотра</span></span><span className="nd-mb-tail-chev" aria-hidden="true">▾</span>
          </button>
          <div className="nd-mb-tail-panel" id="matching-other-books" hidden={!otherExpanded}>{otherExpanded && otherBooks.map(book => renderBook(book))}</div>
        </section>}
        {tailBooks.length > 0 && (
          <section className="nd-mb-tail" data-testid="matching-tail-group">
            <button
              type="button"
              className="nd-mb-tail-toggle"
              aria-expanded={tailExpanded}
              aria-controls="matching-tail-panel"
              data-testid="matching-tail-toggle"
              onClick={() => { track(tailExpanded ? 'matching_unavailable_books_collapsed' : 'matching_unavailable_books_expanded', { count: tailBooks.length }); setTailExpanded((expanded) => !expanded) }}
            >
              <span className="nd-mb-tail-spines" aria-hidden="true">
                {tailBooks.slice(0, 3).map((book) => (
                  <span className="nd-mb-tail-spine" data-testid="matching-tail-spine" key={book.bookId}>
                    <CoverImage coverUrl={book.coverUrl} title={book.title} author={book.author} />
                  </span>
                ))}
              </span>
              <span className="nd-mb-tail-copy">
                <strong>На эти книги пока записаться нельзя</strong>
                <span>Ждём, пока их добавят другие участники</span>
              </span>
              <span className="nd-mb-tail-chev" aria-hidden="true">▾</span>
            </button>
            <div className="nd-mb-tail-panel" id="matching-tail-panel" hidden={!tailExpanded}>
              {tailExpanded && <>
                <p className="nd-mb-tail-note">Книги остаются в вашем списке. Как только они появятся минимум у трёх участников, здесь можно будет записаться.</p>
                {tailBooks.map((book) => renderBook(book, true))}
              </>}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

function bookActionErrorMessage(code?: string) {
  switch (code) {
    case 'participant_locked':
      return 'Вы уже назначены в сформированный круг. Изменить выбор может только организатор.'
    case 'book_not_in_shortlist':
      return 'Этой книги больше нет в вашем списке. Обновите страницу и выберите другую.'
    case 'session_closed':
    case 'book_action_forbidden':
      return 'Сейчас изменить выбор нельзя. Обновите страницу, чтобы увидеть актуальное состояние.'
    case 'participant_missing':
      return 'Вы больше не участвуете в этой сессии.'
    case 'matching_migration_required':
      return 'Матчинг временно недоступен — обновление базы данных ещё не завершено.'
    default:
      return 'Не удалось изменить выбор. Обновите страницу и попробуйте снова.'
  }
}
