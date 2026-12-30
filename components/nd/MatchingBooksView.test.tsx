import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import MatchingBooksView from './MatchingBooksView'

jest.mock('./SummaryMarkdown', () => ({
  __esModule: true,
  default: ({ markdown }: { markdown: string }) => <div>{markdown}</div>,
}))
import type { MatchingBookModeState } from './matching-book-types'

const mode: MatchingBookModeState = {
  initializedAt: '2026-07-13T10:00:00.000Z',
  viewerAssignmentBookIds: [],
  books: [{
    bookId: 'b1', title: 'Первая', author: 'Автор', coverUrl: null,
    intersectionCount: 1, formedAt: null, currentViability: 'unformed', viewerStatus: 'interest',
    participants: [
      { ref: 'viewer', displayName: 'Я', status: 'interest', rank: 1 },
      { ref: 'first-peer', displayName: 'Первый другой', status: 'interest', rank: 1 },
      { ref: 'second-peer', displayName: 'Второй другой', status: 'interest', rank: 2 },
    ], circles: [], unplacedParticipantRefs: [],
    allowedActions: { conditional: true, hard: true, cancelHard: false },
  }],
}

const props = {
  sessionId: 's1', stateVersion: 3, sessionStatus: 'open', viewerRef: 'viewer',
  bookMode: mode, booksById: {}, isAdmin: false, onState: jest.fn(), onRefresh: jest.fn(),
}

describe('MatchingBooksView commands', () => {
  beforeEach(() => {
    props.onState.mockClear()
    props.onRefresh.mockReset()
  })

  it('reveals and collapses the participant instructions', () => {
    render(<MatchingBooksView {...props} />)
    expect(screen.getByRole('heading', { name: 'Совпадения по вашим книгам' })).toBeInTheDocument()
    expect(screen.getByText('Выбирайте все книги, которые будете читать')).toBeInTheDocument()
    expect(screen.queryByText('Книги отсортированы по степени интереса участни:ц, добавивших их в свои списки')).not.toBeInTheDocument()

    const expand = screen.getByRole('button', { name: 'Подробнее' })
    expect(expand).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(expand)

    expect(screen.getByRole('button', { name: 'Короче' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('Как выбрать книгу')).toHaveTextContent(
      'книга сформируется при 2 окончательных записях и 3 участниках всего; круги — по 3–5 человек',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Короче' }))
    expect(screen.queryByRole('list', { name: 'Как выбрать книгу' })).not.toBeInTheDocument()
  })

  it('shows the current circle and hides other books when matching is completed', () => {
    const reading = { ...mode.books[0], bookId: 'reading', title: 'Читаемая', viewerPersonalStatus: 'reading' as const, viewerStatus: 'assigned' as const }
    const other = { ...mode.books[0], title: 'Другая' }
    render(<MatchingBooksView {...props} bookMode={{ ...mode, viewerCompleted: true, viewerAssignmentBookIds: ['reading'], books: [reading, other] }} />)
    expect(screen.getByText('Сейчас вы не участвуете в подборе')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Читаемая' })).toBeInTheDocument()
    expect(screen.queryByText('Другая')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Другие книги из вашего списка/ }))
    expect(screen.getByText('Другая')).toBeInTheDocument()
  })

  it('requires an individual confirmation for each old booking before return', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ changed: true }) }) as jest.Mock
    props.onRefresh.mockResolvedValue(undefined)
    const hard = { ...mode.books[0], viewerStatus: 'hard' as const }
    render(<MatchingBooksView {...props} bookMode={{ ...mode, viewerCompleted: true, books: [hard] }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Вернуться в подбор' }))
    const checkbox = screen.getByRole('checkbox', { name: /Первая/ })
    expect(checkbox).not.toBeChecked()
    fireEvent.click(checkbox)
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить и вернуться' }))
    await waitFor(() => expect(global.fetch).toHaveBeenCalled())
    expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body)).toEqual({ action: 'returnParticipant', confirmedBookIds: ['b1'], expectedStateVersion: 3 })
  })

  it('sends a versioned hard command', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ changed: true }) }) as jest.Mock
    props.onRefresh.mockResolvedValue(undefined)
    render(<MatchingBooksView {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Записаться' }))
    await waitFor(() => expect(global.fetch).toHaveBeenCalled())
    expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body)).toEqual({
      action: 'setHard', bookId: 'b1', expectedStateVersion: 3,
    })
    expect(props.onRefresh).toHaveBeenCalled()
  })

  it('targets the impersonated participant in a book command', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ changed: true }) }) as jest.Mock
    props.onRefresh.mockResolvedValue(undefined)
    render(<MatchingBooksView {...props} mutationUserId="user 2" />)
    fireEvent.click(screen.getByRole('button', { name: 'Записаться' }))

    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
      '/api/matching/sessions/s1/book-actions?as=user%202',
      expect.any(Object),
    ))
  })

  it('blocks conflicting board controls globally and restores focus after completion', async () => {
    let resolveResponse!: (value: unknown) => void
    global.fetch = jest.fn().mockReturnValue(new Promise((resolve) => { resolveResponse = resolve })) as jest.Mock
    props.onRefresh.mockResolvedValue(undefined)
    const second = { ...mode.books[0], bookId: 'b2', title: 'Вторая' }
    render(<MatchingBooksView {...props} bookMode={{ ...mode, books: [mode.books[0], second] }} />)
    const firstAction = screen.getAllByRole('button', { name: 'Записаться' })[0]
    const secondAction = screen.getAllByRole('button', { name: 'Записаться' })[1]
    firstAction.focus()
    fireEvent.click(firstAction)
    expect(screen.getByRole('button', { name: 'Записываем…' })).toBeDisabled()
    expect(secondAction).toBeDisabled()
    expect(screen.getByTestId('matching-books-view')).toHaveAttribute('aria-busy', 'true')
    resolveResponse({ ok: true, json: async () => ({ changed: true }) })
    await waitFor(() => expect(firstAction).toHaveFocus())
  })

  it('never exposes participant CTAs in admin mode', () => {
    render(<MatchingBooksView {...props} isAdmin bookMode={{ ...mode, adminParticipants: [] }} />)
    expect(screen.queryByRole('button', { name: 'Записаться' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Готов:а читать' })).not.toBeInTheDocument()
    expect(screen.queryByText('Административный режим — выбор участника недоступен')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Управлять составом' })).toBeInTheDocument()
  })

  it('marks a closed participant board as read-only', () => {
    render(<MatchingBooksView {...props} sessionStatus="closed" />)
    expect(screen.getByTestId('matching-books-readonly')).toHaveTextContent('только для просмотра')
    expect(screen.queryByRole('button', { name: 'Записаться' })).not.toBeInTheDocument()
  })

  it('makes participant and admin controls read-only during the migration window', () => {
    const maintenanceMode = { ...mode, mutationsAvailable: false }
    const { rerender } = render(<MatchingBooksView {...props} bookMode={maintenanceMode} />)
    expect(screen.getByTestId('matching-books-readonly')).toHaveTextContent('обновление базы данных ещё не завершено')
    expect(screen.queryByRole('button', { name: 'Записаться' })).not.toBeInTheDocument()

    rerender(<MatchingBooksView {...props} isAdmin bookMode={{ ...maintenanceMode, adminParticipants: [] }} />)
    expect(screen.getByTestId('matching-books-readonly')).toHaveTextContent('обновление базы данных ещё не завершено')
    expect(screen.queryByRole('button', { name: 'Управлять составом' })).not.toBeInTheDocument()
  })

  it('reconciles a stale command and gives a recoverable message', async () => {
    const canonical = { session: { stateVersion: 4 }, bookMode: mode }
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 409, json: async () => ({ state: canonical }) }) as jest.Mock
    render(<MatchingBooksView {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Записаться' }))
    await waitFor(() => expect(props.onState).toHaveBeenCalledWith(canonical))
    expect(screen.getByTestId('matching-books-message')).toHaveTextContent('Данные обновлены')
  })

  it('translates a locked participant error into product language', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ error: 'participant_locked' }),
    }) as jest.Mock
    render(<MatchingBooksView {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Записаться' }))

    await waitFor(() => expect(screen.getByTestId('matching-books-message')).toHaveTextContent(
      'Вы уже назначены в сформированный круг',
    ))
    expect(screen.queryByText('participant_locked')).not.toBeInTheDocument()
  })

  it('preserves backend book order', () => {
    const second = { ...mode.books[0], bookId: 'b2', title: 'Вторая', intersectionCount: 99 }
    render(<MatchingBooksView {...props} bookMode={{ ...mode, books: [mode.books[0], second] }} />)
    expect(screen.getAllByTestId(/matching-book-card-/).map((card) => card.textContent)).toEqual([
      expect.stringContaining('Первая'), expect.stringContaining('Вторая'),
    ])
  })

  it('records a second hard choice without replacing the first', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ changed: true }) }) as jest.Mock
    props.onRefresh.mockResolvedValue(undefined)
    const hard = { ...mode.books[0], viewerStatus: 'hard' as const, allowedActions: { conditional: false, hard: false, cancelHard: true } }
    const target = { ...mode.books[0], bookId: 'b2', title: 'Вторая', viewerStatus: 'interest' as const, allowedActions: { conditional: false, hard: true, cancelHard: false } }
    render(<MatchingBooksView {...props} bookMode={{ ...mode, books: [hard, target] }} />)

    fireEvent.click(screen.getByTestId('matching-book-card-b2').querySelector('.nd-mb-btn.is-hard')!)

    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1))
    expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body)).toEqual({
      action: 'setHard', bookId: 'b2', expectedStateVersion: 3,
    })
  })

  it('keeps hard-choice feedback and cancellation on the selected card', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ changed: true }) }) as jest.Mock
    props.onRefresh.mockResolvedValue(undefined)
    const hard = { ...mode.books[0], viewerStatus: 'hard' as const, allowedActions: { conditional: false, hard: false, cancelHard: true } }
    render(<MatchingBooksView {...props} bookMode={{ ...mode, books: [hard] }} />)

    expect(screen.queryByTestId('matching-books-selection')).not.toBeInTheDocument()
    expect(screen.getByText('✓ Вы записаны')).toBeInTheDocument()
    expect(screen.getByText('Ждём, пока наберётся три человека')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Отменить' }))

    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1))
    expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body)).toEqual({
      action: 'cancelHard', bookId: 'b1', expectedStateVersion: 3,
    })
  })

  it('does not offer hard cancellation after the session closes', () => {
    const hard = { ...mode.books[0], viewerStatus: 'hard' as const, allowedActions: { conditional: false, hard: false, cancelHard: false } }
    render(<MatchingBooksView {...props} sessionStatus="closed" bookMode={{ ...mode, books: [hard] }} />)

    expect(screen.getByText('✓ Вы записаны')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Отменить' })).not.toBeInTheDocument()
  })

  it('keeps a formed assignment without offering participant cancellation', () => {
    global.fetch = jest.fn() as jest.Mock
    const assigned = { ...mode.books[0], formedAt: '2026-07-14T10:00:00Z', viewerStatus: 'assigned' as const, allowedActions: { conditional: false, hard: false, cancelHard: false } }
    render(<MatchingBooksView {...props} bookMode={{ ...mode, viewerAssignmentBookIds: ['b1'], books: [assigned] }} />)

    expect(global.fetch).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Отменить' })).not.toBeInTheDocument()
  })

  it('summarises every formed book assigned to the viewer', () => {
    const first = { ...mode.books[0], viewerStatus: 'assigned' as const, formedAt: '2026-07-14T10:00:00Z' }
    const second = { ...first, bookId: 'b2', title: 'Вторая' }
    render(<MatchingBooksView {...props} bookMode={{ ...mode, viewerAssignmentBookIds: ['b1', 'b2'], books: [first, second] }} />)

    expect(screen.getByTestId('matching-books-selection')).toHaveTextContent('Вы записаны на Первая, Вторая')
  })

  it('keeps the unavailable books collapsed until the participant opens the section', () => {
    const personalA = { ...mode.books[0], bookId: 'b2', title: 'Личная A', intersectionCount: 0, participants: [] }
    const personalB = { ...mode.books[0], bookId: 'b3', title: 'Личная B', intersectionCount: 0, participants: [] }
    const personalC = { ...mode.books[0], bookId: 'b4', title: 'Личная C', intersectionCount: 0, participants: [] }
    const personalD = { ...mode.books[0], bookId: 'b5', title: 'Личная D', intersectionCount: 0, participants: [] }
    render(<MatchingBooksView {...props} bookMode={{ ...mode, books: [mode.books[0], personalA, personalB, personalC, personalD] }} />)

    const group = screen.getByTestId('matching-tail-group')
    expect(group).toHaveTextContent('На эти книги пока записаться нельзя')
    expect(group).toHaveTextContent('Ждём, пока их добавят другие участники')
    expect(group).not.toHaveTextContent('2 книги')
    expect(screen.getAllByTestId('matching-tail-spine')).toHaveLength(3)
    const toggle = screen.getByTestId('matching-tail-toggle')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('matching-book-card-b2')).not.toBeInTheDocument()
    expect(screen.queryByText('Книги остаются в вашем списке. Как только они появятся минимум у трёх участников, здесь можно будет записаться.')).not.toBeInTheDocument()

    fireEvent.click(toggle)

    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Книги остаются в вашем списке. Как только они появятся минимум у трёх участников, здесь можно будет записаться.')).toBeVisible()
    const firstPersonalCard = screen.getByTestId('matching-book-card-b2')
    expect(firstPersonalCard).toBeVisible()
    expect(group.compareDocumentPosition(firstPersonalCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('matching-book-card-b2')).not.toBeInTheDocument()
  })

  it('drops the tail dividers for a completed viewer and states the real reason on cards', () => {
    // The banner already says the подбор is over; per-run dividers only repeated it, and
    // the card footer claimed a closed session while the session is still open.
    const personalA = { ...mode.books[0], bookId: 'b2', title: 'Личная A', intersectionCount: 0, participants: [] }
    const reading = {
      ...mode.books[0],
      bookId: 'b3',
      title: 'Читаю сейчас',
      viewerPersonalStatus: 'reading' as const,
      allowedActions: { conditional: false, hard: false, cancelHard: false },
    }
    render(<MatchingBooksView {...props} bookMode={{
      ...mode,
      viewerCompleted: true,
      books: [mode.books[0], personalA, reading],
    }} />)

    expect(screen.queryAllByTestId('matching-tail-group')).toHaveLength(0)
    expect(screen.queryByText('На эти книги пока записаться нельзя')).not.toBeInTheDocument()
    expect(screen.getByTestId('matching-books-readonly'))
      .toHaveTextContent('Сейчас вы не участвуете в подборе')
    fireEvent.click(screen.getByRole('button', { name: /Другие книги из вашего списка/ }))
    expect(screen.getByTestId('matching-book-card-b1'))
      .toHaveTextContent('Ваш подбор завершён — книга доступна только для просмотра')
    expect(screen.queryByText('Сессия закрыта — выбор доступен только для просмотра')).not.toBeInTheDocument()
  })

  it('sends a reading book to the tail with a reading-reason label, even with peers', () => {
    const reading = {
      ...mode.books[0],
      bookId: 'b2',
      title: 'Читаю сейчас',
      viewerPersonalStatus: 'reading' as const,
      allowedActions: { conditional: false, hard: false, cancelHard: false },
    }
    render(<MatchingBooksView {...props} bookMode={{ ...mode, books: [mode.books[0], reading] }} />)

    expect(screen.getAllByTestId('matching-tail-group')).toHaveLength(1)
    fireEvent.click(screen.getByTestId('matching-tail-toggle'))
    const card = screen.getByTestId('matching-book-card-b2')
    const label = card.querySelector('[data-testid="matching-book-tail-reason"]')
    expect(label).toHaveAttribute('data-reason', 'reading')
    expect(label).toHaveTextContent('ЧИТАЮ СЕЙЧАС')
  })

  it('labels a no-overlap book waiting for others', () => {
    const personal = { ...mode.books[0], bookId: 'b2', title: 'Личная', intersectionCount: 0, participants: [] }
    render(<MatchingBooksView {...props} bookMode={{ ...mode, books: [personal] }} />)

    fireEvent.click(screen.getByTestId('matching-tail-toggle'))
    const label = screen.getByTestId('matching-book-tail-reason')
    expect(label).toHaveAttribute('data-reason', 'waiting')
    expect(label).toHaveTextContent('ЖДЁМ ДРУГИХ')
  })

  it('returns a reading book to matching via a status PATCH', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) }) as jest.Mock
    props.onRefresh.mockResolvedValue(undefined)
    const reading = {
      ...mode.books[0],
      bookId: 'b2',
      title: 'Читаю сейчас',
      viewerPersonalStatus: 'reading' as const,
      allowedActions: { conditional: false, hard: false, cancelHard: false },
    }
    render(<MatchingBooksView {...props} bookMode={{ ...mode, books: [reading] }} />)

    fireEvent.click(screen.getByTestId('matching-tail-toggle'))
    fireEvent.click(screen.getByTestId('matching-return-to-matching'))

    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
      '/api/signup-books/b2/status',
      expect.objectContaining({
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: null }),
      }),
    ))
    expect(props.onRefresh).toHaveBeenCalled()
  })
})

describe('MatchingBooksView: ссылка «Добавить книги»', () => {
  const addBooks = () => screen.queryByRole('link', { name: 'Добавить книги' })

  it('ведёт из списка книг в каталог', () => {
    render(<MatchingBooksView {...props} />)
    expect(addBooks()).toHaveAttribute('href', '/')
  })

  it('есть и в пустом списке, где без неё непонятно, что делать дальше', () => {
    render(<MatchingBooksView {...props} bookMode={{ ...mode, books: [] }} />)
    expect(screen.getByText('В вашем списке пока нет книг для матчинга.')).toBeInTheDocument()
    expect(addBooks()).toHaveAttribute('href', '/')
  })

  it.each([
    ['сессия закрыта', { sessionStatus: 'closed' }],
    ['сессия закрыта, а список пуст', { sessionStatus: 'closed', bookMode: { ...mode, books: [] } }],
    ['участник уже читает и не участвует в подборе', { bookMode: { ...mode, viewerCompleted: true } }],
    ['матчинг временно недоступен', { bookMode: { ...mode, mutationsAvailable: false } }],
    ['страницу смотрит администратор', { isAdmin: true }],
  ])('не показывается, когда %s', (_label, overrides) => {
    render(<MatchingBooksView {...props} {...overrides} />)
    expect(addBooks()).not.toBeInTheDocument()
  })
})
