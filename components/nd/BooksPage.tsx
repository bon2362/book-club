'use client'

import { useState, useMemo, useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { useSession, signOut } from 'next-auth/react'
import type { BookWithCover } from '@/lib/books-with-covers'
import type { UserSignup, PersonalBookStatus } from '@/lib/signup-books'
import { searchBooks } from '@/lib/search'
import { bookMatchesAuthor, getUniqueAuthors } from '@/lib/authors'
import Header from './Header'
import MatchingStrip from './MatchingStrip'
import BookCard from './BookCard'
import BookRow from './BookRow'
import BookCardMobile from './BookCardMobile'
import AuthModal from './AuthModal'
import { track } from '@/lib/analytics'
import ContactsForm from './ContactsForm'
import ProfileDrawer from './ProfileDrawer'
import SubmitBookForm from './SubmitBookForm'
import SubmitBookCard from './SubmitBookCard'
import AboutBlock, { type AboutBlockHandle, type AboutBlockHeader, type AboutBlockSection } from './AboutBlock'
import Footer from './Footer'
import FeedbackForm from './FeedbackForm'
import { useScrollHide } from '@/lib/scroll-hide-context'
import { getUserContactEmail } from '@/lib/user-email'
import { useAutoDismiss } from './useAutoDismiss'
import { normalizeRememberedAuthProvider, writeRememberedAuthProvider } from './auth-provider-memory'
import type { CollectionListItem } from '@/lib/collections/types'
import { CATALOG_REF, consumeCreateIntent, consumeSignupIntent, saveCreateIntent, saveSignupIntent } from '@/lib/collections/intents'
import HomeCollectionsBlock from './HomeCollectionsBlock'
import { createSelectionSaveQueue } from '@/lib/selection-save-queue'

interface Props {
  books: BookWithCover[]
  currentUser: UserSignup | null
  tagDescriptions: Record<string, string>
  introHeader: AboutBlockHeader
  introSections: AboutBlockSection[]
  initialAboutVisible: boolean
  initialViewMode: 'grid' | 'list'
  initialShowRead: boolean
  matchingStripSessionId?: string | null
  /** null — блок выключен в админке. */
  homeCollections?: CollectionListItem[] | null
}

// Пишем UI-настройку в cookie (не localStorage), чтобы сервер видел её до
// отрисовки и первый кадр сразу был правильным — иначе вёрстка дёргается (CLS).
function setPrefCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`
}

async function saveSelection(name: string, contacts: string, bookIds: string[]) {
  const res = await fetch('/api/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, contacts, selectedBookIds: bookIds }),
  })
  if (!res.ok) throw new Error(`Signup failed: ${res.status}`)
}

async function saveProfile(name: string, contacts: string) {
  const res = await fetch('/api/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, contacts }),
  })
  if (!res.ok) throw new Error(`Profile save failed: ${res.status}`)
}

export default function BooksPage({ books, currentUser, tagDescriptions, introHeader, introSections, initialAboutVisible, initialViewMode, initialShowRead, matchingStripSessionId = null, homeCollections = null }: Props) {
  const { data: session } = useSession()
  const { isHidden } = useScrollHide()
  const isLoggedIn = !!session?.user?.id
  const isAdmin = !!session?.user?.isAdmin
  const contactEmail = getUserContactEmail(session?.user)

  const [aboutVisible, setAboutVisible] = useState(initialAboutVisible)
  const [dismissedStripId, setDismissedStripId] = useState<string | null>(null)
  const matchingStripVisible = matchingStripSessionId !== null && matchingStripSessionId !== dismissedStripId
  const aboutRef = useRef<AboutBlockHandle>(null)
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(initialViewMode)
  const [showScrollTop, setShowScrollTop] = useState(false)
  const lastScrollY = useRef(0)

  useEffect(() => {
    function handleScroll() {
      const y = window.scrollY
      const scrollingUp = y < lastScrollY.current
      const farEnough = y > window.innerHeight * 2
      setShowScrollTop(scrollingUp && farEnough)
      lastScrollY.current = y
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  function handleCloseAbout() {
    setPrefCookie('about_dismissed', 'true')
    setAboutVisible(false)
  }

  function handleCloseMatchingStrip() {
    setDismissedStripId(matchingStripSessionId)
    if (matchingStripSessionId) setPrefCookie('matching_strip_dismissed', matchingStripSessionId)
  }

  function handleWhatIsThis() {
    if (aboutVisible) {
      // Block already visible — just scroll to it, don't re-open accordion
      aboutRef.current?.scrollIntoView()
      return
    }
    setPrefCookie('about_dismissed', 'false')
    // flushSync ensures React commits the render before we call imperative methods
    flushSync(() => { setAboutVisible(true) })
    aboutRef.current?.openAccordion()
    aboutRef.current?.scrollIntoView()
  }

  function handleSetViewMode(mode: 'grid' | 'list') {
    setViewMode(mode)
    setPrefCookie('book_view_mode', mode)
    track('catalog_view_changed', { mode })
  }

  // Автозахват PostHog намеренно скрывает содержимое полей, поэтому по нему
  // видно только «кто-то что-то выбрал в фильтре». Отправляем выбранное значение
  // сами — и вместе с ним число найденных книг, чтобы видеть бесплодные фильтры.
  const pendingFilterRef = useRef<{ filter: string; value: string } | null>(null)
  const filteredCountRef = useRef(0)

  function trackFilterChange(filter: string, value: string) {
    pendingFilterRef.current = { filter, value }
  }

  const [query, setQuery] = useState('')
  const [filterTag, setFilterTag] = useState('')
  const [filterAuthor, setFilterAuthor] = useState('')
  const [showRead, setShowRead] = useState(initialShowRead)
  const [showMyBooks, setShowMyBooks] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [selectedBooks, setSelectedBooks] = useState<string[]>(
    currentUser?.selectedBookIds ?? books.filter(book => currentUser?.selectedBooks.includes(book.name)).map(book => book.id)
  )
  const selectedBooksRef = useRef(selectedBooks)
  const confirmedBooksRef = useRef(selectedBooks)
  const [selectionSaving, setSelectionSaving] = useState(false)
  const saveSelectionQueueRef = useRef<ReturnType<typeof createSelectionSaveQueue<{ name: string; contacts: string; books: string[] }>> | null>(null)
  if (!saveSelectionQueueRef.current) {
    saveSelectionQueueRef.current = createSelectionSaveQueue(async ({ name, contacts, books: ids }) => {
      await saveSelection(name, contacts, ids)
      confirmedBooksRef.current = ids
    }, setSelectionSaving)
  }

  useEffect(() => {
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      if (!saveSelectionQueueRef.current?.isPending()) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeLeaving)
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving)
  }, [])
  const [authModalOpen, setAuthModalOpen] = useState(false)
  const [authModalEntryPoint, setAuthModalEntryPoint] = useState<'header' | 'submit_book' | 'book_signup' | 'collection_create'>('header')
  const [showContactsForm, setShowContactsForm] = useState(false)
  const [profileDrawerOpen, setProfileDrawerOpen] = useState(false)
  const [showPriorityHint, setShowPriorityHint] = useState(false)
  const [priorityHintPaused, setPriorityHintPaused] = useState(false)
  const [submitFormOpen, setSubmitFormOpen] = useState(false)
  const [submitIntent, setSubmitIntent] = useState(false)
  const [feedbackFormOpen, setFeedbackFormOpen] = useState(false)
  // id-шники книг, чьи описания разворачивали в этой сессии страницы — нужно
  // для аналитики expanded_before на book_signup/book_unsignup (см. task).
  const [expandedBookIds, setExpandedBookIds] = useState<Set<string>>(new Set())

  function handleDescriptionExpand(bookId: string) {
    setExpandedBookIds(prev => (prev.has(bookId) ? prev : new Set(prev).add(bookId)))
  }

  function enqueueSaveSelection(name: string, contacts: string, booksList: string[]): Promise<void> {
    return saveSelectionQueueRef.current!.enqueue({ name, contacts, books: booksList })
  }

  // Авто-закрытие тоста-подсказки через 20s (пауза на hover). Логика таймера
  // вынесена в useAutoDismiss и покрыта unit-тестом с fake timers вместо
  // медленных Playwright-сценариев (см. components/nd/useAutoDismiss.test.tsx).
  useAutoDismiss(showPriorityHint, priorityHintPaused, () => setShowPriorityHint(false))

  useEffect(() => {
    selectedBooksRef.current = selectedBooks
  }, [selectedBooks])

  useEffect(() => {
    const stored = localStorage.getItem('submitIntent') === '1'
    if (stored) {
      localStorage.removeItem('submitIntent')
      setSubmitIntent(true)
    }
  }, [])

  useEffect(() => {
    if (isLoggedIn && submitIntent) {
      setSubmitFormOpen(true)
      setSubmitIntent(false)
    }
  }, [isLoggedIn, submitIntent])

  useEffect(() => {
    if (isLoggedIn && consumeCreateIntent()) window.location.assign('/collections/new')
  }, [isLoggedIn])

  function handleSubmitBookClick(entryPoint: 'header' | 'catalog_card' | 'catalog_table' = 'header') {
    track('submit_book_clicked', { entry_point: entryPoint, is_logged_in: isLoggedIn })
    if (isLoggedIn) {
      setSubmitFormOpen(true)
    } else {
      localStorage.setItem('submitIntent', '1')
      setSubmitIntent(true)
      track('auth_modal_opened', { trigger: 'submit_book' })
      setAuthModalEntryPoint('submit_book')
      setAuthModalOpen(true)
    }
  }

  function handleCreateCollection() {
    if (isLoggedIn) {
      window.location.assign('/collections/new')
      return
    }
    saveCreateIntent()
    track('auth_modal_opened', { trigger: 'collection_create' })
    setAuthModalEntryPoint('collection_create')
    setAuthModalOpen(true)
  }
  const [pendingBook, setPendingBook] = useState<BookWithCover | null>(null)
  const [savedUser, setSavedUser] = useState<{ name: string; contacts: string } | null>(null)
  const effectiveUser = currentUser ?? savedUser

  useEffect(() => {
    if (isLoggedIn && !currentUser && !savedUser && !isAdmin) {
      setShowContactsForm(true)
    }
  }, [isLoggedIn, currentUser, savedUser, isAdmin])

  useEffect(() => {
    if (!isLoggedIn) return

    const rememberedProvider = normalizeRememberedAuthProvider(session?.user?.provider)
    if (rememberedProvider) {
      writeRememberedAuthProvider(rememberedProvider)
    }
  }, [isLoggedIn, session?.user?.provider])

  const allTags = useMemo(() => {
    const s = new Set<string>()
    books.forEach(b => b.tags.forEach(t => s.add(t)))
    return Array.from(s).sort()
  }, [books])

  const allAuthors = useMemo(() => {
    return getUniqueAuthors(books)
  }, [books])

  const matchingBooks = useMemo(() => {
    let result = searchBooks(books, query)
    if (filterTag) result = result.filter(b => b.tags.includes(filterTag))
    if (filterAuthor) result = result.filter(b => bookMatchesAuthor(b, filterAuthor))
    if (showMyBooks) result = result.filter(b => selectedBooks.includes(b.id))
    if (showNew) result = result.filter(b => b.isNew)
    return result
  }, [books, query, filterTag, filterAuthor, showMyBooks, showNew, selectedBooks])

  const filteredBooks = useMemo(() => (
    matchingBooks.filter(book => (book.status === 'read') === showRead)
  ), [matchingBooks, showRead])
  const hiddenReadCount = !showRead && filteredBooks.length === 0 ? matchingBooks.length : 0

  filteredCountRef.current = filteredBooks.length

  // Событие о фильтре шлём после пересчёта списка: только тогда известно,
  // сколько книг осталось после выбора.
  useEffect(() => {
    const pending = pendingFilterRef.current
    if (!pending) return
    pendingFilterRef.current = null
    track('catalog_filter_changed', {
      filter: pending.filter,
      value: pending.value,
      results_count: filteredBooks.length,
    })
  }, [filteredBooks])

  // Поиск: одно событие после паузы, а не на каждую букву.
  useEffect(() => {
    const trimmed = query.trim()
    if (!trimmed) return
    const timer = setTimeout(() => {
      track('catalog_searched', {
        query: trimmed,
        query_length: trimmed.length,
        results_count: filteredCountRef.current,
      })
    }, 800)
    return () => clearTimeout(timer)
  }, [query])

  const hasReadBooks = useMemo(() => books.some(b => b.status === 'read'), [books])
  const hasNewBooks = useMemo(() => books.some(b => b.isNew), [books])

  // Порядковый номер (с 1) книги в текущем отображаемом списке — для аналитики.
  function getBookPosition(bookId: string): number | undefined {
    const idx = filteredBooks.findIndex(b => b.id === bookId)
    return idx === -1 ? undefined : idx + 1
  }

  // Per-book personal reading status from SSR (reflects state at page load).
  // reading/read → catalog shows a soft label instead of the signup toggle.
  const personalStatusMap = useMemo(() => {
    const map = new Map<string, PersonalBookStatus>()
    for (const s of (currentUser?.signups ?? [])) {
      if (s.personalStatus) map.set(s.bookId, s.personalStatus)
    }
    return map
  }, [currentUser?.signups])

  function handleToggle(book: BookWithCover) {
    if (!isLoggedIn) {
      // Вход перезагружает страницу, поэтому одного состояния мало.
      saveSignupIntent({ collectionRef: CATALOG_REF, bookId: book.id })
      setPendingBook(book)
      track('auth_modal_opened', { trigger: 'book_signup' })
      setAuthModalEntryPoint('book_signup')
      setAuthModalOpen(true)
      return
    }
    if (!effectiveUser) {
      setPendingBook(book)
      setShowContactsForm(true)
      return
    }

    const currentSelection = selectedBooksRef.current
    const isAdding = !currentSelection.includes(book.id)
    const next = isAdding
      ? [...currentSelection, book.id]
      : currentSelection.filter(id => id !== book.id)

    track(isAdding ? 'book_signup' : 'book_unsignup', {
      bookName: book.name,
      book_id: book.id,
      tags: book.tags,
      position: getBookPosition(book.id),
      expanded_before: expandedBookIds.has(book.id),
    })
    selectedBooksRef.current = next
    setSelectedBooks(next)

    if (isAdding && next.length === 2 && !localStorage.getItem('hint_priorities_seen')) {
      localStorage.setItem('hint_priorities_seen', '1')
      setShowPriorityHint(true)
    }

    enqueueSaveSelection(effectiveUser.name, effectiveUser.contacts, next).catch(error => {
      selectedBooksRef.current = confirmedBooksRef.current
      setSelectedBooks(confirmedBooksRef.current)
      console.error(error)
    })
  }

  const handleToggleRef = useRef(handleToggle)
  handleToggleRef.current = handleToggle

  // Гость нажимал «Хочу читать» до входа — после входа добавляем книгу один раз.
  // Пока профиль неизвестен, выбор не трогаем: новый пользователь ещё заполняет форму,
  // а старая вкладка, отрисованная для гостя, иначе забрала бы книгу и не добавила её.
  const hasProfile = effectiveUser !== null
  useEffect(() => {
    if (!isLoggedIn || !hasProfile) return
    const bookId = consumeSignupIntent(CATALOG_REF)
    const book = books.find(b => b.id === bookId)
    if (book && !selectedBooksRef.current.includes(book.id)) handleToggleRef.current(book)
  }, [isLoggedIn, hasProfile, books])

  async function handleSaveContacts(name: string, contacts: string) {
    if (currentUser && !pendingBook) {
      await saveProfile(name, contacts)
      setSavedUser({ name, contacts })
      return
    }

    const booksList = pendingBook
      ? [...selectedBooksRef.current, pendingBook.id]
      : selectedBooksRef.current
    await enqueueSaveSelection(name, contacts, booksList)
    setSavedUser({ name, contacts })
    if (pendingBook) {
      selectedBooksRef.current = booksList
      setSelectedBooks(booksList)
      setPendingBook(null)
    }
  }

  async function handleDeleteAccount() {
    await fetch('/api/user', { method: 'DELETE' })
    await signOut()
  }

  async function handleToggleById(bookId: string): Promise<void> {
    const original = selectedBooksRef.current
    const book = books.find(b => b.id === bookId)
    const isAdding = !original.includes(bookId)
    const next = isAdding
      ? [...original, bookId]
      : original.filter(id => id !== bookId)
    track(isAdding ? 'book_signup' : 'book_unsignup', {
      bookId,
      bookName: book?.name,
      book_id: bookId,
      tags: book?.tags,
      position: getBookPosition(bookId),
      expanded_before: expandedBookIds.has(bookId),
    })
    selectedBooksRef.current = next
    setSelectedBooks(next)
    try {
      await enqueueSaveSelection(effectiveUser!.name, effectiveUser!.contacts, next)
    } catch (err) {
      selectedBooksRef.current = confirmedBooksRef.current
      setSelectedBooks(confirmedBooksRef.current)
      throw err
    }
  }

  function changeReadFilter(next: boolean) {
    trackFilterChange('read', String(next))
    setShowRead(next)
    setPrefCookie('show_read', String(next))
  }

  function chipStyle(active: boolean): React.CSSProperties {
    return {
      fontFamily: 'var(--nd-sans), system-ui, sans-serif',
      fontSize: '0.75rem',
      color: active ? '#fff' : '#111',
      background: active ? '#111' : 'transparent',
      border: '1px solid var(--border-strong)',
      padding: '0.4rem 0.65rem',
      cursor: 'pointer',
      transition: 'background 0.15s, color 0.15s',
      whiteSpace: 'nowrap' as const,
    }
  }

  const selectStyle: React.CSSProperties = {
    fontFamily: 'var(--nd-sans), system-ui, sans-serif',
    fontSize: '0.75rem',
    color: 'var(--text)',
    background: 'var(--bg-input)',
    border: '1px solid var(--border)',
    borderBottom: '2px solid var(--border-strong)',
    padding: '0.4rem 0.6rem',
    cursor: 'pointer',
    outline: 'none',
  }

  return (
    <>
      <Header
        onEditProfile={isLoggedIn ? () => { track('profile_opened', { source: 'header' }); setProfileDrawerOpen(true) } : undefined}
        onSignIn={!isLoggedIn ? () => { setAuthModalEntryPoint('header'); setAuthModalOpen(true) } : undefined}
        onSubmitBook={() => handleSubmitBookClick('header')}
        onWhatIsThis={!aboutVisible ? handleWhatIsThis : undefined}
        isAdmin={isAdmin}
        displayName={effectiveUser?.name}
      />

      {matchingStripVisible && <MatchingStrip onClose={handleCloseMatchingStrip} />}

      {/* About */}
      {aboutVisible && (
        <AboutBlock ref={aboutRef} onClose={handleCloseAbout} header={introHeader} sections={introSections} />
      )}

      {homeCollections && <HomeCollectionsBlock collections={homeCollections} onCreate={handleCreateCollection} />}

      {/* Search + filters */}
      <div
        style={{
          borderBottom: '1px solid var(--border)',
          background: 'var(--bg-input)',
          position: 'sticky',
          top: 'var(--header-height, 57px)',
          transform: isHidden ? 'translateY(calc(-100% - var(--header-height, 57px)))' : 'translateY(0)',
          transition: 'transform 0.25s ease',
          zIndex: 90,
        }}
      >
        <div
          className="filters-bar"
          style={{
            maxWidth: '1200px',
            margin: '0 auto',
            padding: '0.6rem 1.5rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
          }}
        >
          {/* Row 1: поиск + переключатель вида */}
          <div className="filters-row1" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <input
              className="filters-search"
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Поиск по названию или автору…"
              style={{
                flex: 1,
                fontFamily: 'var(--nd-sans), system-ui, sans-serif',
                fontSize: 'var(--filters-search-font-size)',
                color: 'var(--text)',
                background: 'var(--bg-input)',
                border: '1px solid var(--border)',
                borderBottom: '2px solid var(--border-strong)',
                padding: '0.4rem 0.6rem',
                outline: 'none',
              }}
            />
            <button
              className="filters-view-toggle"
              onClick={() => handleSetViewMode(viewMode === 'grid' ? 'list' : 'grid')}
              title={viewMode === 'grid' ? 'Переключить в таблицу' : 'Переключить в сетку'}
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0.3rem', color: 'var(--text)', display: 'flex', flexShrink: 0 }}
            >
              {viewMode === 'grid' ? (
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                  <rect x="1" y="2" width="14" height="2" rx="0.5" />
                  <rect x="1" y="7" width="14" height="2" rx="0.5" />
                  <rect x="1" y="12" width="14" height="2" rx="0.5" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                  <rect x="1" y="1" width="6" height="6" rx="0.5" />
                  <rect x="9" y="1" width="6" height="6" rx="0.5" />
                  <rect x="1" y="9" width="6" height="6" rx="0.5" />
                  <rect x="9" y="9" width="6" height="6" rx="0.5" />
                </svg>
              )}
            </button>
          </div>

          {/* Row 2: два селекта + чипсы (на мобиле чипсы переносятся вниз) */}
          <div className="filters-row2" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <select className="filters-select-tag" value={filterTag} onChange={e => { setFilterTag(e.target.value); trackFilterChange('tag', e.target.value || 'все') }} style={{ ...selectStyle, flex: 1, minWidth: '130px' }}>
              <option value="">Тема: все</option>
              {allTags.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            <select className="filters-select-author" value={filterAuthor} onChange={e => { setFilterAuthor(e.target.value); trackFilterChange('author', e.target.value || 'все') }} style={{ ...selectStyle, flex: 1, minWidth: '130px' }}>
              <option value="">Автор: все</option>
              {allAuthors.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
            {(hasNewBooks || (isLoggedIn && selectedBooks.length > 0) || hasReadBooks) && (
              <>
                {hasNewBooks && (
                  <button onClick={() => { trackFilterChange('new', String(!showNew)); setShowNew(v => !v) }} style={chipStyle(showNew)}>
                    {showNew ? '✓ Новинки' : 'Новинки'}
                  </button>
                )}
                {isLoggedIn && selectedBooks.length > 0 && (
                  <div style={{ position: 'relative', display: 'inline-block' }} className="tooltip-wrap">
                    <button onClick={() => { trackFilterChange('my_books', String(!showMyBooks)); setShowMyBooks(v => !v) }} style={chipStyle(showMyBooks)}>
                      {showMyBooks ? '✓ Хочу читать' : 'Хочу читать'}
                    </button>
                    <span className="tooltip-text" style={{
                      position: 'absolute',
                      bottom: 'calc(100% + 6px)',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background: '#222',
                      color: 'var(--bg)',
                      fontSize: '0.75rem',
                      padding: '4px 10px',
                      borderRadius: '6px',
                      whiteSpace: 'nowrap',
                      pointerEvents: 'none',
                      opacity: 0,
                      transition: 'opacity 0.15s',
                    }}>
                      Книги из вашего списка
                    </span>
                  </div>
                )}
                {hasReadBooks && (
                  <button
                    onClick={() => changeReadFilter(!showRead)}
                    style={chipStyle(showRead)}
                  >
                    {showRead ? '✓ Прочитанные' : 'Прочитанные'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Tag description */}
      {filterTag && tagDescriptions[filterTag] && (
        <div style={{ borderBottom: '1px solid var(--border)' }}>
          <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '1rem 1.5rem' }}>
            <p
              style={{
                fontFamily: 'var(--nd-sans), system-ui, sans-serif',
                fontSize: '0.8rem',
                lineHeight: 1.65,
                color: 'var(--text-secondary)',
                margin: 0,
                borderLeft: '2px solid #111',
                paddingLeft: '1rem',
              }}
            >
              {tagDescriptions[filterTag]}
            </p>
          </div>
        </div>
      )}

      {/* Books */}
      <main style={{ maxWidth: '1200px', margin: '0 auto', padding: '1.5rem' }}>
        {filteredBooks.length === 0 ? (
          <div style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.875rem', color: 'var(--text-muted)', textAlign: 'center', padding: '3rem 0' }}>
            <p>{hiddenReadCount > 0 ? 'Совпадения есть в прочитанных' : 'Ничего не найдено'}</p>
            {hiddenReadCount > 0 && (
              <button type="button" style={{ ...chipStyle(false), marginTop: '0.75rem' }} onClick={() => changeReadFilter(true)}>
                Показать прочитанные ({hiddenReadCount})
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="catalog-desktop" data-testid="catalog-desktop">
              {viewMode === 'grid' ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '1.5rem' }}>
                  <SubmitBookCard onClick={() => handleSubmitBookClick('catalog_card')} />
                  {filteredBooks.map((book, index) => (
                    <BookCard
                      key={book.id}
                      book={book}
                      isSelected={selectedBooks.includes(book.id)}
                      onToggle={handleToggle}
                      personalStatus={personalStatusMap.get(book.id) ?? null}
                      position={index + 1}
                      onDescriptionExpand={handleDescriptionExpand}
                    />
                  ))}
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', borderTop: '2px solid var(--border-strong)' }}>
                  <tbody>
                    <tr style={{ borderBottom: '2px solid var(--border-strong)', background: 'var(--bg)' }}>
                      <td colSpan={6} style={{ padding: '0.75rem 0.75rem' }}>
                        <button
                          onClick={() => handleSubmitBookClick('catalog_table')}
                          style={{
                            background: 'var(--text)',
                            border: 'none',
                            borderRadius: '2px',
                            padding: '0.4rem 0.85rem',
                            fontFamily: 'var(--nd-sans), system-ui, sans-serif',
                            fontSize: '0.75rem',
                            color: 'var(--bg)',
                            cursor: 'pointer',
                            letterSpacing: '0.04em',
                          }}
                        >
                          + Предложить книгу
                        </button>
                      </td>
                    </tr>
                    {filteredBooks.map((book, index) => (
                      <BookRow key={book.id} book={book} isSelected={selectedBooks.includes(book.id)} onToggle={handleToggle} personalStatus={personalStatusMap.get(book.id) ?? null} position={index + 1} />
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="catalog-mobile" data-testid="catalog-mobile">
              <SubmitBookCard onClick={() => handleSubmitBookClick('catalog_card')} />
              {filteredBooks.map((book, index) => (
                <BookCardMobile
                  key={book.id}
                  book={book}
                  isSelected={selectedBooks.includes(book.id)}
                  onToggle={handleToggle}
                  personalStatus={personalStatusMap.get(book.id) ?? null}
                  position={index + 1}
                  onDescriptionExpand={handleDescriptionExpand}
                />
              ))}
            </div>
          </>
        )}
      </main>

      <Footer onFeedback={() => setFeedbackFormOpen(true)} />

      {showScrollTop && (
        <button
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Наверх"
          style={{
            display: 'none',
            position: 'fixed',
            bottom: '1.5rem',
            right: '1.5rem',
            width: '2.75rem',
            height: '2.75rem',
            borderRadius: '50%',
            background: 'var(--text)',
            color: 'var(--bg)',
            border: 'none',
            fontSize: '1.25rem',
            cursor: 'pointer',
            boxShadow: '0 2px 12px rgba(0,0,0,0.18)',
            zIndex: 999,
          }}
          // показываем только на мобильных через className
          className="scroll-top-btn"
        >
          ↑
        </button>
      )}
      <style>{`
        @media (max-width: 768px) {
          .scroll-top-btn { display: flex !important; align-items: center; justify-content: center; }
        }

        @media (min-width: 769px) {
          /* Десктоп: селекты компактные, чипсы inline на той же строке */
          .filters-row2 { flex-wrap: nowrap; }
          .filters-select-tag,
          .filters-select-author { flex: 0 0 auto; width: 180px; }
        }

        .catalog-mobile { display: none; }
        @media (max-width: 640px) {
          .catalog-desktop { display: none; }
          .catalog-mobile { display: flex; flex-direction: column; gap: 13px; }
          .filters-view-toggle { display: none !important; }
        }
      `}</style>

      {authModalOpen && (
        <AuthModal
          isOpen={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          entryPoint={authModalEntryPoint}
        />
      )}
      {submitFormOpen && (
        <SubmitBookForm
          isOpen={submitFormOpen}
          onClose={() => setSubmitFormOpen(false)}
          initialAuthor={filterAuthor || undefined}
        />
      )}
      {showContactsForm && (
        <ContactsForm
          defaultName={effectiveUser?.name}
          defaultContacts={effectiveUser?.contacts}
          onSave={handleSaveContacts}
          onClose={() => { setShowContactsForm(false); setPendingBook(null) }}
          onDelete={isLoggedIn ? handleDeleteAccount : undefined}
        />
      )}
      <ProfileDrawer
        isOpen={profileDrawerOpen}
        onClose={() => setProfileDrawerOpen(false)}
        selectedBooks={selectedBooks}
        initialSignups={currentUser?.signups ?? []}
        books={books}
        currentUser={currentUser}
        savedUser={savedUser}
        onSaveContacts={handleSaveContacts}
        onDeleteAccount={handleDeleteAccount}
        onToggleBook={handleToggleById}
        selectionSaving={selectionSaving}
      />
      {feedbackFormOpen && (
        <FeedbackForm
          isOpen={feedbackFormOpen}
          onClose={() => setFeedbackFormOpen(false)}
          currentUser={currentUser}
          userEmail={contactEmail ?? undefined}
        />
      )}

      {showPriorityHint && (
        <div
          role="status"
          data-testid="priority-hint-toast"
          onMouseEnter={() => setPriorityHintPaused(true)}
          onMouseLeave={() => setPriorityHintPaused(false)}
          style={{
            position: 'fixed',
            bottom: '1.5rem',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9999,
            background: 'var(--bg-input)',
            border: '1px solid var(--border-strong)',
            boxShadow: '0 4px 20px rgba(0,0,0,0.12)',
            padding: '0.85rem 1rem',
            display: 'flex',
            alignItems: 'center',
            gap: '1rem',
            maxWidth: 'calc(100vw - 2rem)',
            width: 'max-content',
            overflow: 'hidden',
          }}
        >
          <style>{`@keyframes priorityHintCountdown { from { transform: scaleX(1); } to { transform: scaleX(0); } }`}</style>
          <p
            style={{
              fontFamily: 'var(--nd-sans), system-ui, sans-serif',
              fontSize: '0.8rem',
              color: 'var(--text)',
              margin: 0,
              lineHeight: 1.4,
            }}
          >
            Кстати, в личном кабинете можно расставить книги по приоритету
          </p>
          <button
            onClick={() => { setShowPriorityHint(false); track('profile_opened', { source: 'priority_hint' }); setProfileDrawerOpen(true) }}
            style={{
              fontFamily: 'var(--nd-sans), system-ui, sans-serif',
              fontSize: '0.7rem',
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: 'var(--bg)',
              background: 'var(--text)',
              border: 'none',
              padding: '0.4rem 0.75rem',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            Открыть
          </button>
          <button
            onClick={() => setShowPriorityHint(false)}
            aria-label="Закрыть подсказку"
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              fontFamily: 'var(--nd-sans), system-ui, sans-serif',
              fontSize: '0.9rem',
              color: 'var(--text-muted)',
              padding: '0 0.15rem',
              lineHeight: 1,
              flexShrink: 0,
            }}
          >
            ✕
          </button>
          <span
            aria-hidden
            data-testid="priority-hint-progress"
            style={{
              position: 'absolute',
              left: 0,
              bottom: 0,
              height: '2px',
              width: '100%',
              background: 'rgba(17,17,17,0.18)',
              transformOrigin: 'left center',
              animation: 'priorityHintCountdown 20s linear forwards',
              animationPlayState: priorityHintPaused ? 'paused' : 'running',
            }}
          />
        </div>
      )}
    </>
  )
}
