/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useSession } from 'next-auth/react'
import type { BookWithCover } from '@/lib/books-with-covers'
import type { UserSignup } from '@/lib/signup-books'
import BooksPage from './BooksPage'

jest.mock('next-auth/react', () => ({ useSession: jest.fn(), signOut: jest.fn() }))
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }))
jest.mock('@/lib/scroll-hide-context', () => ({ useScrollHide: () => ({ isHidden: false }) }))
jest.mock('./Header', () => ({ __esModule: true, default: () => null }))
jest.mock('./ProfileDrawer', () => ({ __esModule: true, default: () => null }))
jest.mock('./AuthModal', () => ({ __esModule: true, default: () => <div data-testid="auth-modal" /> }))
jest.mock('./BookCardMobile', () => ({ __esModule: true, default: () => null }))
jest.mock('./BookCard', () => ({
  __esModule: true,
  default: ({ book, isSelected, onToggle }: { book: BookWithCover; isSelected: boolean; onToggle: (book: BookWithCover) => void }) => (
    <button aria-pressed={isSelected} onClick={() => onToggle(book)}>{book.name}</button>
  ),
}))

const book = (id: string, name: string): BookWithCover => ({
  id, name, author: 'Автор', tags: [], description: '', date: '', pages: '', link: '', type: 'Book',
  coverUrl: null, whyRead: null, recommendationLink: null, isNew: false, summaryCount: 0,
})
const books = [book('b1', 'Первая'), book('b2', 'Вторая')]
const member = (selectedBookIds: string[]): UserSignup => ({
  timestamp: '', userId: 'u1', name: 'Аня', email: '', contacts: '@anya', selectedBooks: [], selectedBookIds, signups: [],
})

const pageFor = (currentUser: UserSignup | null) => (
  <BooksPage
    books={books} currentUser={currentUser} tagDescriptions={{}} introHeader={{ title: '', body: '' }} introSections={[]}
    initialAboutVisible={false} initialViewMode="grid" initialShowRead={false}
  />
)

// Вход перезагружает страницу, поэтому каждый заход — это новый рендер.
function visit(currentUser: UserSignup | null, isLoggedIn: boolean) {
  ;(useSession as jest.Mock).mockReturnValue({ data: isLoggedIn ? { user: { id: 'u1' } } : null })
  return render(pageFor(currentUser))
}
function guestChooses(name: string) {
  const page = visit(null, false)
  fireEvent.click(screen.getByRole('button', { name }))
  expect(screen.getByTestId('auth-modal')).toBeInTheDocument()
  page.unmount()
}
const savedLists = () => (global.fetch as jest.Mock).mock.calls
  .filter(([url]) => url === '/api/signup')
  .map(([, init]) => JSON.parse(init.body).selectedBookIds)

describe('BooksPage: книга, выбранная до входа', () => {
  beforeEach(() => {
    localStorage.clear()
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) }) as jest.Mock
  })

  it('после входа попадает в список, а прежние книги остаются', async () => {
    guestChooses('Вторая')
    visit(member(['b1']), true)
    await waitFor(() => expect(savedLists()).toEqual([['b1', 'b2']]))
    expect(screen.getByRole('button', { name: 'Вторая' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('у нового пользователя сохраняется вместе с формой контактов', async () => {
    guestChooses('Вторая')
    visit(null, true)
    const form = screen.getByRole('dialog')
    fireEvent.change(form.querySelectorAll('input')[0], { target: { value: 'Аня' } })
    await act(async () => { fireEvent.submit(form.querySelector('form')!) })
    await waitFor(() => expect(savedLists().at(-1)).toEqual(['b2']))
    expect(screen.getByRole('button', { name: 'Вторая' })).toHaveAttribute('aria-pressed', 'true')
  })

  // Ссылка из письма открывает новую вкладку, а старая, отрисованная для гостя, тоже узнаёт о входе.
  it('не теряется, если первой о входе узнала старая вкладка', async () => {
    guestChooses('Вторая')
    const oldTab = visit(null, false)
    ;(useSession as jest.Mock).mockReturnValue({ data: { user: { id: 'u1' } } })
    await act(async () => { oldTab.rerender(pageFor(null)) })
    oldTab.unmount()
    visit(member(['b1']), true)
    await waitFor(() => expect(savedLists()).toEqual([['b1', 'b2']]))
  })

  it('не убирается, если уже была в списке', async () => {
    guestChooses('Вторая')
    await act(async () => { visit(member(['b1', 'b2']), true) })
    expect(screen.getByRole('button', { name: 'Вторая' })).toHaveAttribute('aria-pressed', 'true')
    expect(savedLists()).toEqual([])
  })

  it('добавляется только при первом заходе после входа', async () => {
    guestChooses('Вторая')
    const first = visit(member(['b1']), true)
    await waitFor(() => expect(savedLists()).toHaveLength(1))
    first.unmount()
    await act(async () => { visit(member(['b1']), true) })
    expect(savedLists()).toHaveLength(1)
  })

  it('без выбора до входа список не меняется', async () => {
    await act(async () => { visit(member(['b1']), true) })
    expect(savedLists()).toEqual([])
  })
})
