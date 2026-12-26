/**
 * @jest-environment jsdom
 */
import { act, render, screen } from '@testing-library/react'
import { useSession } from 'next-auth/react'
import type { UserSignup } from '@/lib/signup-books'
import { reloadPage } from '@/lib/reload-page'
import BooksPage from './BooksPage'

jest.mock('next-auth/react', () => ({ useSession: jest.fn(), signOut: jest.fn() }))
jest.mock('@/lib/reload-page', () => ({ reloadPage: jest.fn() }))
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }))
jest.mock('@/lib/scroll-hide-context', () => ({ useScrollHide: () => ({ isHidden: false }) }))
jest.mock('./Header', () => ({ __esModule: true, default: () => null }))
jest.mock('./ProfileDrawer', () => ({ __esModule: true, default: () => null }))

const member: UserSignup = {
  timestamp: '', userId: 'u1', name: 'Аня', email: '', contacts: '@anya', selectedBooks: [], selectedBookIds: ['b1'], signups: [],
}
const form = () => screen.queryByText('Расскажите о себе')

/** Страница загружена для `loadedFor`, а потом браузер узнаёт, что вошёл `session`. */
async function openTab({ loadedFor, currentUser = null, session }: { loadedFor: string | null; currentUser?: UserSignup | null; session: string | null }) {
  const page = () => (
    <BooksPage
      books={[]} currentUser={currentUser} viewerUserId={loadedFor} tagDescriptions={{}} introHeader={{ title: '', body: '' }} introSections={[]}
      initialAboutVisible={false} initialViewMode="grid" initialShowRead={false}
    />
  )
  ;(useSession as jest.Mock).mockReturnValue({ data: null })
  const tab = render(page())
  ;(useSession as jest.Mock).mockReturnValue({ data: session ? { user: { id: session } } : null })
  await act(async () => { tab.rerender(page()) })
}

describe('BooksPage: вкладка, открытая до входа', () => {
  beforeEach(() => (reloadPage as jest.Mock).mockClear())

  it('перезагружается и не просит заполнить профиль заново', async () => {
    await openTab({ loadedFor: null, session: 'u1' })
    expect(reloadPage).toHaveBeenCalledTimes(1)
    expect(form()).not.toBeInTheDocument()
  })

  it('перезагружается, если в другой вкладке вошёл другой человек', async () => {
    await openTab({ loadedFor: 'u1', currentUser: member, session: 'u2' })
    expect(reloadPage).toHaveBeenCalledTimes(1)
  })

  it('не перезагружается, если страница загружена для вошедшего', async () => {
    await openTab({ loadedFor: 'u1', currentUser: member, session: 'u1' })
    expect(reloadPage).not.toHaveBeenCalled()
    expect(form()).not.toBeInTheDocument()
  })

  it('новому пользователю по-прежнему показывает форму', async () => {
    await openTab({ loadedFor: 'u2', session: 'u2' })
    expect(form()).toBeInTheDocument()
    expect(reloadPage).not.toHaveBeenCalled()
  })

  it('у гостя ничего не происходит', async () => {
    await openTab({ loadedFor: null, session: null })
    expect(reloadPage).not.toHaveBeenCalled()
    expect(form()).not.toBeInTheDocument()
  })
})
