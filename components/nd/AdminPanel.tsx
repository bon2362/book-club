'use client'

import { useState, useEffect, Fragment, useLayoutEffect, useRef, useMemo, useCallback } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import type { UserSignup } from '@/lib/signup-books'
import type { BookWithCover } from '@/lib/books-with-covers'
import type { AdminFeedbackItem, AdminUserDetails, AdminUserSummary } from '@/lib/admin-users'
import type { PersonalBookStatus } from '@/lib/signup-books'
import { getUserActivityDisplay } from '@/lib/user-activity-display'
import { formatTelegramDisplay } from '@/lib/telegram-display'
import Header from './Header'
import IntroEditor from './IntroEditor'
import AdminUserDrawer from './AdminUserDrawer'
import AdminBooksCatalog, { type CatalogParticipant } from './AdminBooksCatalog'
import AdminMatchingSession from './AdminMatchingSession'
import AdminAuditLog from './AdminAuditLog'
import AdminTimelinePanel from './timeline/admin/AdminTimelinePanel'
import AdminCollectionsPanel from './AdminCollectionsPanel'

interface Submission {
  id: string
  userId: string
  userEmail: string | null
  userName: string | null
  userContacts: string | null
  title: string
  author: string
  topic: string | null
  pages: number | null
  publishedDate: string | null
  textUrl: string | null
  description: string | null
  coverUrl: string | null
  recommendationLink: string | null
  whyRead: string
  status: string
  rejectionReason: string | null
  createdAt: string
  updatedAt: string
}

interface AdminSummary {
  id: string
  kind?: 'summary' | 'revision'
  summaryId?: string
  bookId: string
  bookSlug: string | null
  bookTitle: string
  bookAuthor: string
  authorUserId: string
  authorName: string | null
  authorEmail: string | null
  displayName: string
  title: string
  tldr: string
  bodyMarkdown: string
  status: 'draft' | 'pending' | 'published' | 'rejected'
  rejectionReason: string | null
  createdAt: string
  updatedAt: string
  submittedAt: string | null
  publishedAt: string | null
  rejectedAt: string | null
  publishedDisplayName?: string | null
  publishedTitle?: string | null
  publishedTldr?: string | null
  publishedBodyMarkdown?: string | null
}

interface BookEntry {
  book: BookWithCover
  users: UserSignup[]
}

interface Props {
  users: UserSignup[]
  byBook: BookEntry[]
  allTags: string[]
  tagDescriptions: Record<string, string>
  userLanguages?: Record<string, string[]>
  bookPrioritiesMap: Record<string, { bookId: string; bookName: string; rank: number }[]>
  prioritiesSetMap: Record<string, boolean>
  catalogCount: number
}

type View = 'users' | 'catalog' | 'tags' | 'submissions' | 'summaries' | 'collections' | 'feedback' | 'intro' | 'matching' | 'timeline' | 'audit'
type SubmissionFilter = 'all' | 'pending' | 'approved' | 'rejected'
type SummaryFilter = 'all' | 'draft' | 'pending' | 'published' | 'rejected'
type FeedbackFilter = 'all' | 'registered' | 'anonymous'
type UserSortKey = 'name' | 'telegram' | 'books' | 'languages' | 'lastActivityAt' | 'createdAt'

const ADMIN_VIEWS: View[] = ['users', 'catalog', 'tags', 'submissions', 'summaries', 'collections', 'feedback', 'intro', 'matching', 'timeline', 'audit']
const READ_SUBMISSIONS_STORAGE_KEY = 'admin_read_submission_ids'
const READ_FEEDBACK_STORAGE_KEY = 'admin_read_feedback_ids'

function isAdminView(value: string | null): value is View {
  return value !== null && ADMIN_VIEWS.includes(value as View)
}

function parseAdminView(value: string | null): View {
  return isAdminView(value) ? value : 'users'
}

function readStoredIdSet(key: string) {
  if (typeof window === 'undefined') return new Set<string>()
  try {
    const raw = window.localStorage.getItem(key)
    const ids = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [])
  } catch {
    return new Set<string>()
  }
}

function writeStoredIdSet(key: string, ids: Set<string>) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(Array.from(ids)))
  } catch {
    // Ignore storage failures: notification badges still work for the current session.
  }
}

const cell: React.CSSProperties = {
  fontFamily: 'var(--nd-sans), system-ui, sans-serif',
  fontSize: '0.8rem',
  color: 'var(--text)',
  padding: '0.5rem 0.75rem',
  borderBottom: '1px solid var(--border)',
  verticalAlign: 'top',
}

const headCell: React.CSSProperties = {
  ...cell,
  fontWeight: 700,
  fontSize: '0.65rem',
  textTransform: 'uppercase',
  letterSpacing: '0.08em',
  color: 'var(--text-secondary)',
  borderBottom: '2px solid var(--border-strong)',
}

const adminBadge: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  padding: '0.08rem 0.38rem',
  borderRadius: 2,
  background: 'var(--text)',
  color: 'var(--bg)',
  fontFamily: 'var(--nd-sans), system-ui, sans-serif',
  fontSize: '0.62rem',
  fontWeight: 700,
  lineHeight: 1.35,
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
}

const newUserBadge: React.CSSProperties = {
  ...adminBadge,
  background: 'var(--accent)',
}

const readingBadge: React.CSSProperties = {
  ...adminBadge,
  border: '1px solid var(--success)',
  background: 'var(--bg-tag-green)',
  color: 'var(--success)',
}

const fieldLabel: React.CSSProperties = {
  fontFamily: 'var(--nd-sans), system-ui, sans-serif',
  fontSize: '0.65rem',
  textTransform: 'uppercase',
  letterSpacing: '0.08em',
  color: 'var(--text-secondary)',
  marginBottom: '0.25rem',
}

const fieldInput: React.CSSProperties = {
  display: 'block',
  width: '100%',
  fontFamily: 'var(--nd-sans), system-ui, sans-serif',
  fontSize: '0.8rem',
  color: 'var(--text)',
  borderTop: '1px solid var(--border)',
  borderRight: '1px solid var(--border)',
  borderLeft: '1px solid var(--border)',
  borderBottom: '2px solid var(--border-strong)',
  padding: '0.35rem 0.5rem',
  outline: 'none',
  background: 'var(--bg-input)',
  boxSizing: 'border-box',
}

function AutoHeightTextarea({
  value,
  onChange,
  minRows = 1,
  style,
  ...props
}: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
  value: string
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void
  minRows?: number
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null)

  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    node.style.height = 'auto'
    node.style.height = `${node.scrollHeight}px`
  }, [value])

  return (
    <textarea
      {...props}
      ref={ref}
      value={value}
      onChange={onChange}
      rows={minRows}
      style={{
        resize: 'none',
        overflow: 'hidden',
        ...style,
      }}
    />
  )
}

function formatAdminDate(value: string | null): string {
  if (!value) return '—'
  return new Date(value).toLocaleDateString('ru-RU')
}

function formatAdminDateTime(value: string | null): string {
  if (!value) return ''
  return new Date(value).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function LastActivityCell({ type, value }: { type: string | null; value: string | null }) {
  if (!value) return <span>—</span>
  const display = getUserActivityDisplay(type)
  const date = formatAdminDate(value)
  const tooltip = `${display.label} · ${formatAdminDateTime(value)}`
  return (
    <span title={tooltip} aria-label={tooltip} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
      <span aria-hidden="true">{display.emoji}</span>
      <span>{date}</span>
    </span>
  )
}

function dateValue(value: string | null): number {
  return value ? new Date(value).getTime() : 0
}

function isNewUser(createdAt: string | null): boolean {
  if (!createdAt) return false
  const created = dateValue(createdAt)
  if (!Number.isFinite(created)) return false
  const threeDaysMs = 3 * 24 * 60 * 60 * 1000
  const age = Date.now() - created
  return age >= 0 && age <= threeDaysMs
}

function SortHeader({ label, active, dir }: { label: string; active: boolean; dir: 'asc' | 'desc' }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', whiteSpace: 'nowrap' }}>
      <span>{label}</span>
      {active && <span aria-hidden="true">{dir === 'asc' ? '↑' : '↓'}</span>}
    </span>
  )
}

function CountBadge({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <span
      aria-label={`${count} новых`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: '1rem',
        height: '1rem',
        padding: '0 0.28rem',
        marginLeft: '0.35rem',
        borderRadius: 999,
        background: 'var(--accent)',
        color: 'var(--bg)',
        fontSize: '0.6rem',
        lineHeight: 1,
        letterSpacing: 0,
      }}
    >
      {count}
    </span>
  )
}

export default function AdminPanel({
  users,
  byBook,
  allTags,
  tagDescriptions: initialTagDescriptions,
  bookPrioritiesMap,
  catalogCount,
}: Props) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const tabParam = searchParams.get('tab')
  const searchParamsString = searchParams.toString()
  const [adminUsers, setAdminUsers] = useState<AdminUserSummary[]>([])
  const [adminUsersLoaded, setAdminUsersLoaded] = useState(false)
  const [userSearch, setUserSearch] = useState('')
  const [userSort, setUserSort] = useState<{ key: UserSortKey; dir: 'asc' | 'desc' }>({ key: 'lastActivityAt', dir: 'desc' })
  const [hoveredReadingUserId, setHoveredReadingUserId] = useState<string | null>(null)
  const [selectedAdminUserId, setSelectedAdminUserId] = useState<string | null>(null)
  const [selectedAdminUser, setSelectedAdminUser] = useState<AdminUserDetails | null>(null)
  const [userDrawerLoading, setUserDrawerLoading] = useState(false)
  const [userMergeLoading, setUserMergeLoading] = useState(false)
  const [userActionError, setUserActionError] = useState('')
  const selectedAdminUserIdRef = useRef<string | null>(null)
  const drawerRequestIdRef = useRef(0)
  const statusRequestIdRef = useRef(0)
  const statusAbortRef = useRef<AbortController | null>(null)
  const [view, setView] = useState<View>(() => parseAdminView(tabParam))
  const [collectionsCount, setCollectionsCount] = useState(0)
  const initialCollectionId = searchParams.get('collection')
  // Generic transient status message used by various admin actions (e.g. delete-user errors).
  const [syncMsg, setSyncMsg] = useState('')
  const [tagDescEdits, setTagDescEdits] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {}
    for (const tag of allTags) initial[tag] = initialTagDescriptions[tag] ?? ''
    return initial
  })
  const [tagSaving, setTagSaving] = useState<string | null>(null)
  const [tagSavedSet, setTagSavedSet] = useState<Set<string>>(new Set())

  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [submissionsLoaded, setSubmissionsLoaded] = useState(false)
  const [submissionFilter, setSubmissionFilter] = useState<SubmissionFilter>('pending')
  const [selectedSubmissionId, setSelectedSubmissionId] = useState<string | null>(null)
  const [submissionEdits, setSubmissionEdits] = useState<Record<string, Partial<Submission>>>({})
  const [submissionActionLoading, setSubmissionActionLoading] = useState<string | null>(null)
  const [submissionDeleteConfirm, setSubmissionDeleteConfirm] = useState<string | null>(null)
  const [readSubmissionIds, setReadSubmissionIds] = useState<Set<string>>(() => readStoredIdSet(READ_SUBMISSIONS_STORAGE_KEY))
  const [summaries, setSummaries] = useState<AdminSummary[]>([])
  const [summariesLoaded, setSummariesLoaded] = useState(false)
  const [summaryFilter, setSummaryFilter] = useState<SummaryFilter>('pending')
  const [selectedSummaryId, setSelectedSummaryId] = useState<string | null>(null)
  const [summaryEdits, setSummaryEdits] = useState<Record<string, Partial<AdminSummary>>>({})
  const [summaryActionLoading, setSummaryActionLoading] = useState<string | null>(null)
  const [summaryActionErrors, setSummaryActionErrors] = useState<Record<string, string>>({})
  const [feedbackItems, setFeedbackItems] = useState<AdminFeedbackItem[]>([])
  const [feedbackLoaded, setFeedbackLoaded] = useState(false)
  const [feedbackFilter, setFeedbackFilter] = useState<FeedbackFilter>('all')
  const [feedbackSearch, setFeedbackSearch] = useState('')
  const [readFeedbackIds, setReadFeedbackIds] = useState<Set<string>>(() => readStoredIdSet(READ_FEEDBACK_STORAGE_KEY))

  useEffect(() => {
    const nextView = parseAdminView(tabParam)
    setView(nextView)

    if (tabParam !== null && !isAdminView(tabParam)) {
      const params = new URLSearchParams(searchParamsString)
      params.set('tab', 'users')
      router.replace(`${pathname}?${params.toString()}`, { scroll: false })
    }
  }, [pathname, router, searchParamsString, tabParam])

  useEffect(() => {
    Promise.resolve().then(() => fetch('/api/admin/collections')).then(async response => {
      if (!response.ok) return
      const { queue } = await response.json()
      setCollectionsCount(queue.pending.length + queue.changed.length)
    }).catch(() => {})
  }, [])

  useEffect(() => {
    fetch('/api/admin/submissions')
      .then(r => r.json())
      .then(d => {
        if (!d.success || !Array.isArray(d.data)) return
        setSubmissions(d.data)
        setSubmissionFilter(d.data.some((s: Submission) => s.status === 'pending') ? 'pending' : 'all')
      })
      .catch(() => {})
      .finally(() => setSubmissionsLoaded(true))
  }, [])

  useEffect(() => {
    fetch('/api/admin/summaries')
      .then(r => r.json())
      .then(d => {
        if (!Array.isArray(d.summaries)) return
        setSummaries(d.summaries)
        setSummaryFilter(d.summaries.some((summary: AdminSummary) => summary.status === 'pending') ? 'pending' : 'all')
      })
      .catch(() => {})
      .finally(() => setSummariesLoaded(true))
  }, [])

  const loadAdminUsers = useCallback(async () => {
    setAdminUsersLoaded(false)
    fetch('/api/admin/users')
      .then(r => r.json())
      .then(d => { if (d.success && Array.isArray(d.data)) setAdminUsers(d.data) })
      .catch(() => {})
      .finally(() => setAdminUsersLoaded(true))
  }, [])

  useEffect(() => {
    void loadAdminUsers()
  }, [loadAdminUsers])

  useEffect(() => {
    fetch('/api/admin/feedback')
      .then(r => r.json())
      .then(d => { if (d.success && Array.isArray(d.data)) setFeedbackItems(d.data) })
      .catch(() => {})
      .finally(() => setFeedbackLoaded(true))
  }, [])

  useEffect(() => {
    if (view !== 'feedback' || !feedbackLoaded || feedbackItems.length === 0) return
    setReadFeedbackIds(prev => {
      const next = new Set(prev)
      let changed = false
      for (const item of feedbackItems) {
        if (!next.has(item.id)) {
          next.add(item.id)
          changed = true
        }
      }
      if (changed) writeStoredIdSet(READ_FEEDBACK_STORAGE_KEY, next)
      return changed ? next : prev
    })
  }, [feedbackItems, feedbackLoaded, view])

  function markSubmissionRead(id: string) {
    setReadSubmissionIds(prev => {
      if (prev.has(id)) return prev
      const next = new Set(prev)
      next.add(id)
      writeStoredIdSet(READ_SUBMISSIONS_STORAGE_KEY, next)
      return next
    })
  }

  async function loadUserDrawer(userId: string, clearCurrent: boolean) {
    const requestId = ++drawerRequestIdRef.current
    setSelectedAdminUserId(userId)
    selectedAdminUserIdRef.current = userId
    if (clearCurrent) setSelectedAdminUser(null)
    setUserDrawerLoading(true)
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`)
      if (!res.ok) throw new Error('Не удалось перечитать карточку пользователя.')
      const d = await res.json()
      if (!d.success) throw new Error('Не удалось перечитать карточку пользователя.')
      if (requestId !== drawerRequestIdRef.current || selectedAdminUserIdRef.current !== userId) return false
      setSelectedAdminUser(d.data)
      return true
    } finally {
      if (requestId === drawerRequestIdRef.current) setUserDrawerLoading(false)
    }
  }

  async function openUserDrawer(userId: string) {
    setUserActionError('')
    await loadUserDrawer(userId, true).catch(() => {})
  }

  function closeUserDrawer() {
    drawerRequestIdRef.current += 1
    statusRequestIdRef.current += 1
    statusAbortRef.current?.abort()
    statusAbortRef.current = null
    selectedAdminUserIdRef.current = null
    setSelectedAdminUserId(null)
    setSelectedAdminUser(null)
    setUserActionError('')
  }

  async function handleDeleteUser(userId: string, userName: string) {
    if (!window.confirm(`Удалить пользователя ${userName}? Это действие необратимо.`)) return
    try {
      const res = await fetch('/api/admin/delete-user', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null) as { error?: string } | null
        setSyncMsg(`Не удалось удалить пользователя: ${data?.error || res.statusText}`)
        return
      }
      setAdminUsers(prev => prev.filter(u => u.id !== userId))
      if (selectedAdminUserId === userId) closeUserDrawer()
    } catch {
      setSyncMsg('Не удалось удалить пользователя: ошибка сети')
    }
  }

  async function handleMergeUser(sourceUserId: string, targetUserId: string, reason: string) {
    const source = selectedAdminUser?.user
    const sourceLabel = source?.name || source?.contactEmail || source?.telegramDisplay || sourceUserId
    const trimmedTargetUserId = targetUserId.trim()
    const trimmedReason = reason.trim()
    if (!window.confirm(`Слить пользователя ${sourceLabel} в ${trimmedTargetUserId}? Source-аккаунт будет удалён после переноса данных.`)) return

    setUserMergeLoading(true)
    try {
      const res = await fetch('/api/admin/users/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceUserId, targetUserId: trimmedTargetUserId, reason: trimmedReason }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null) as { error?: string } | null
        const message = `Не удалось слить пользователей: ${data?.error || res.statusText}`
        setSyncMsg(message)
        throw new Error(message)
      }
      await loadAdminUsers()
      closeUserDrawer()
      setSyncMsg('Пользователи слиты')
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Не удалось слить пользователей:')) {
        throw error
      }
      const message = 'Не удалось слить пользователей: ошибка сети'
      setSyncMsg(message)
      throw new Error(message)
    } finally {
      setUserMergeLoading(false)
    }
  }

  async function handleChangeStatus(userId: string, bookId: string, status: PersonalBookStatus) {
    const requestId = ++statusRequestIdRef.current
    statusAbortRef.current?.abort()
    const controller = new AbortController()
    statusAbortRef.current = controller
    setUserActionError('')
    let patchSucceeded = false
    try {
      const res = await fetch(`/api/signup-books/${encodeURIComponent(bookId)}/status?as=${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
        signal: controller.signal,
      })
      if (requestId !== statusRequestIdRef.current || selectedAdminUserIdRef.current !== userId) return
      if (!res.ok) {
        const data = await res.json().catch(() => null) as { error?: string } | null
        const messages: Record<string, string> = {
          participant_locked: 'Книга закреплена за участником в текущем матчинге.',
          book_action_forbidden: 'Сначала отмените твёрдый выбор книги в текущем матчинге.',
          session_closed: 'Текущая matching-сессия не принимает изменения.',
          stale_state: 'Состояние матчинга изменилось. Повторите действие.',
        }
        setUserActionError(messages[data?.error ?? ''] ?? `Не удалось изменить статус книги (код ${res.status}).`)
        return
      }
      patchSucceeded = true
      const refreshed = await loadUserDrawer(userId, false)
      if (!refreshed && selectedAdminUserIdRef.current === userId && requestId === statusRequestIdRef.current) {
        setUserActionError('Статус сохранён, но не удалось обновить карточку. Закройте и откройте её снова.')
        return
      }
      await loadAdminUsers()
    } catch (error) {
      if (requestId !== statusRequestIdRef.current || selectedAdminUserIdRef.current !== userId) return
      if (error instanceof DOMException && error.name === 'AbortError') return
      setUserActionError(patchSucceeded
        ? 'Статус сохранён, но не удалось обновить карточку. Закройте и откройте её снова.'
        : 'Не удалось изменить статус книги: ошибка сети.')
    } finally {
      if (requestId === statusRequestIdRef.current) statusAbortRef.current = null
    }
  }

  async function handleRemoveBook(userId: string, bookId: string, bookName: string, userName: string) {
    if (!window.confirm(`Снять ${userName} с книги «${bookName}»?`)) return
    try {
      const res = await fetch('/api/admin/signup-books', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, bookId }),
      })
      if (!res.ok) return
      setAdminUsers(prev => prev.map(u => u.id === userId ? { ...u, booksCount: Math.max(0, u.booksCount - 1) } : u))
      setSelectedAdminUser(prev => {
        if (!prev || prev.user.id !== userId) return prev
        return {
          ...prev,
          user: { ...prev.user, booksCount: Math.max(0, prev.user.booksCount - 1) },
          signupBooks: prev.signupBooks.filter(b => b.bookId !== bookId),
          priorities: prev.priorities.filter(p => p.bookId !== bookId),
        }
      })
    } catch {
      // silently ignore
    }
  }

  async function saveTagDescription(tag: string) {
    setTagSaving(tag)
    try {
      await fetch('/api/admin/tag-description', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag, description: tagDescEdits[tag] ?? '' }),
      })
      setTagSavedSet(prev => new Set(prev).add(tag))
      setTimeout(() => setTagSavedSet(prev => { const next = new Set(prev); next.delete(tag); return next }), 2000)
    } finally {
      setTagSaving(null)
    }
  }

  function updateSubmissionEdit(id: string, field: keyof Submission, value: unknown) {
    setSubmissionEdits(prev => ({ ...prev, [id]: { ...prev[id], [field]: value } }))
  }

  async function handleSaveSubmissionEdits(id: string) {
    const edits = submissionEdits[id]
    if (!edits || Object.keys(edits).length === 0) return
    setSubmissionActionLoading(id)
    try {
      const res = await fetch(`/api/admin/submissions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(edits),
      })
      if (res.ok) {
        const d = await res.json()
        setSubmissions(prev => prev.map(s => s.id === id ? { ...d.data, userEmail: s.userEmail, userName: s.userName, userContacts: s.userContacts } : s))
        setSubmissionEdits(prev => { const next = { ...prev }; delete next[id]; return next })
      }
    } catch { /* silently ignore */ }
    finally { setSubmissionActionLoading(null) }
  }

  async function handleDeleteSubmission(id: string) {
    setSubmissionActionLoading(id)
    try {
      const res = await fetch(`/api/admin/submissions/${id}`, { method: 'DELETE' })
      if (res.ok) {
        setSubmissions(prev => {
          const next = prev.filter(s => s.id !== id)
          if (!next.some(s => s.status === 'pending')) setSubmissionFilter('all')
          return next
        })
        setSelectedSubmissionId(null)
        setSubmissionDeleteConfirm(null)
        markSubmissionRead(id)
        setSubmissionEdits(prev => { const next = { ...prev }; delete next[id]; return next })
      }
    } catch { /* silently ignore */ }
    finally { setSubmissionActionLoading(null) }
  }

  async function handleSubmissionAction(id: string, status: 'approved' | 'rejected') {
    setSubmissionActionLoading(id)
    try {
      const edits = submissionEdits[id] ?? {}
      const res = await fetch(`/api/admin/submissions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...edits, status }),
      })
      if (res.ok) {
        const d = await res.json()
        markSubmissionRead(id)
        setSubmissions(prev => {
          const next = prev.map(s => s.id === id ? { ...d.data, userEmail: s.userEmail, userName: s.userName, userContacts: s.userContacts } : s)
          if (!next.some(s => s.status === 'pending')) setSubmissionFilter('all')
          return next
        })
        setSelectedSubmissionId(null)
        setSubmissionEdits(prev => { const next = { ...prev }; delete next[id]; return next })
      }
    } catch { /* silently ignore */ }
    finally { setSubmissionActionLoading(null) }
  }

  function updateSummaryEdit(id: string, field: keyof AdminSummary, value: unknown) {
    setSummaryEdits(prev => ({ ...prev, [id]: { ...prev[id], [field]: value } }))
    setSummaryActionErrors(prev => { const next = { ...prev }; delete next[id]; return next })
  }

  function updateSummaryInList(summary: AdminSummary) {
    setSummaries(prev => prev.map(item => item.id === summary.id ? summary : item))
  }

  async function persistSummaryEdits(summary: AdminSummary, edits: Partial<AdminSummary>): Promise<boolean> {
    if (Object.keys(edits).length === 0) return true
    const endpoint = summary.kind === 'revision'
      ? `/api/admin/summary-revisions/${summary.id}`
      : `/api/admin/summaries/${summary.id}`
    try {
      const res = await fetch(endpoint, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(edits),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) {
        setSummaryActionErrors(prev => ({ ...prev, [summary.id]: d.error ?? 'Не удалось сохранить изменения' }))
        return false
      }
      const updated = d.revision ?? d.summary
      if (updated) updateSummaryInList({ ...summary, ...updated })
      setSummaryEdits(prev => { const next = { ...prev }; delete next[summary.id]; return next })
      setSummaryActionErrors(prev => { const next = { ...prev }; delete next[summary.id]; return next })
      return true
    } catch {
      setSummaryActionErrors(prev => ({ ...prev, [summary.id]: 'Не удалось сохранить изменения' }))
      return false
    }
  }

  async function handleSaveSummaryEdits(id: string) {
    const summary = summaries.find(item => item.id === id)
    if (!summary) return
    const edits = summaryEdits[id]
    if (!edits || Object.keys(edits).length === 0) return
    setSummaryActionLoading(id)
    await persistSummaryEdits(summary, edits)
    setSummaryActionLoading(null)
  }

  async function handlePublishSummary(id: string) {
    const summary = summaries.find(item => item.id === id)
    if (!summary) return
    const isRevision = summary.kind === 'revision'
    const bookSlug = String(summaryEdits[id]?.bookSlug ?? summary.bookSlug ?? '').trim()
    if (!bookSlug) {
      setSummaryActionErrors(prev => ({ ...prev, [id]: 'Красивый URL обязателен' }))
      return
    }
    setSummaryActionLoading(id)
    try {
      const edits = summaryEdits[id]
      if (edits && Object.keys(edits).length > 0) {
        const saved = await persistSummaryEdits(summary, edits)
        if (!saved) return
      }
      const res = await fetch(
        isRevision
          ? `/api/admin/summary-revisions/${id}/publish`
          : `/api/admin/summaries/${id}/publish`,
        { method: 'POST' },
      )
      const d = await res.json().catch(() => ({}))
      if (res.ok) {
        if (isRevision) {
          setSummaries(prev => prev
            .filter(item => item.id !== id)
            .map(item => item.id === d.summary?.id ? { ...item, ...d.summary } : item))
        } else if (d.summary) {
          updateSummaryInList(d.summary)
          if (!summaries.some(summary => summary.id !== id && summary.status === 'pending')) setSummaryFilter('all')
        }
        setSummaryEdits(prev => { const next = { ...prev }; delete next[id]; return next })
        setSelectedSummaryId(null)
      } else {
        setSummaryActionErrors(prev => ({ ...prev, [id]: d.error ?? 'Не удалось опубликовать саммари' }))
      }
    } catch {
      setSummaryActionErrors(prev => ({ ...prev, [id]: 'Не удалось опубликовать саммари' }))
    }
    finally { setSummaryActionLoading(null) }
  }

  async function handleRejectSummary(id: string) {
    const summary = summaries.find(item => item.id === id)
    if (!summary) return
    const isRevision = summary.kind === 'revision'
    const edits = summaryEdits[id] ?? {}
    const bookSlug = String(edits.bookSlug ?? summary.bookSlug ?? '').trim()
    if (!bookSlug) {
      setSummaryActionErrors(prev => ({ ...prev, [id]: 'Красивый URL обязателен' }))
      return
    }
    setSummaryActionLoading(id)
    try {
      if (Object.keys(edits).length > 0) {
        const saved = await persistSummaryEdits(summary, edits)
        if (!saved) return
      }
      const res = await fetch(isRevision
        ? `/api/admin/summary-revisions/${id}/reject`
        : `/api/admin/summaries/${id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rejectionReason: edits.rejectionReason ?? summary?.rejectionReason ?? '',
        }),
      })
      const d = await res.json().catch(() => ({}))
      if (res.ok) {
        const updated = d.revision ?? d.summary
        if (updated) {
          updateSummaryInList({ ...summary, ...updated })
          if (!summaries.some(item => item.id !== id && item.status === 'pending')) setSummaryFilter('all')
        }
        setSummaryEdits(prev => { const next = { ...prev }; delete next[id]; return next })
        setSelectedSummaryId(null)
      } else {
        setSummaryActionErrors(prev => ({ ...prev, [id]: d.error ?? 'Не удалось отклонить саммари' }))
      }
    } catch {
      setSummaryActionErrors(prev => ({ ...prev, [id]: 'Не удалось отклонить саммари' }))
    }
    finally { setSummaryActionLoading(null) }
  }

  const tabStyle = (active: boolean): React.CSSProperties => ({
    fontFamily: 'var(--nd-sans), system-ui, sans-serif',
    fontSize: '0.7rem',
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    padding: '0.4rem 0',
    background: 'none',
    border: 'none',
    borderBottom: active ? '2px solid var(--text)' : '2px solid transparent',
    color: active ? 'var(--text)' : 'var(--text-muted)',
    cursor: 'pointer',
    marginRight: '1.5rem',
  })

  const actionBtnStyle = (color: string, disabled: boolean): React.CSSProperties => ({
    fontFamily: 'var(--nd-sans), system-ui, sans-serif',
    fontSize: '0.65rem',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    padding: '0.3rem 0.75rem',
    border: `1px solid ${disabled ? 'var(--border)' : color}`,
    background: 'transparent',
    color: disabled ? 'var(--text-muted)' : color,
    cursor: disabled ? 'default' : 'pointer',
  })

  const filterBtnStyle = (active: boolean): React.CSSProperties => ({
    fontFamily: 'var(--nd-sans), system-ui, sans-serif',
    fontSize: '0.65rem',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    padding: '0.2rem 0.5rem',
    border: '1px solid var(--border-strong)',
    background: active ? 'var(--text)' : 'transparent',
    color: active ? 'var(--bg)' : 'var(--text-secondary)',
    cursor: 'pointer',
  })

  const filteredSubmissions = submissionFilter === 'all'
    ? submissions
    : submissions.filter(s => s.status === submissionFilter)

  const summaryCounts: Record<SummaryFilter, number> = {
    all: summaries.length,
    draft: summaries.filter(summary => summary.status === 'draft').length,
    pending: summaries.filter(summary => summary.status === 'pending').length,
    published: summaries.filter(summary => summary.status === 'published').length,
    rejected: summaries.filter(summary => summary.status === 'rejected').length,
  }
  const filteredSummaries = summaryFilter === 'all'
    ? summaries
    : summaries.filter(summary => summary.status === summaryFilter)

  const filteredAdminUsers = adminUsers
    .filter(u => {
      const q = userSearch.trim().toLowerCase()
      if (!q) return true
      return `${u.name} ${u.telegramDisplay} ${u.contacts ?? ''}`.toLowerCase().includes(q)
    })
    .sort((a, b) => {
      const dir = userSort.dir === 'asc' ? 1 : -1
      const value = (u: AdminUserSummary) => {
        if (userSort.key === 'books') return u.booksCount
        if (userSort.key === 'languages') return u.languages.join(', ')
        if (userSort.key === 'telegram') return u.telegramDisplay
        if (userSort.key === 'lastActivityAt') return dateValue(u.lastActivityAt)
        if (userSort.key === 'createdAt') return dateValue(u.createdAt)
        return u[userSort.key] ?? ''
      }
      const av = value(a)
      const bv = value(b)
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir
      return String(av).localeCompare(String(bv), 'ru') * dir
    })

  const feedbackCounts = {
    all: feedbackItems.length,
    registered: feedbackItems.filter(f => f.userId).length,
    anonymous: feedbackItems.filter(f => !f.userId).length,
  }
  const unreadSubmissionsCount = submissions.filter(s => s.status === 'pending' && !readSubmissionIds.has(s.id)).length
  const feedbackNotificationCount = feedbackItems.filter(item => !readFeedbackIds.has(item.id)).length
  const filteredFeedback = feedbackItems.filter(item => {
    if (feedbackFilter === 'registered' && !item.userId) return false
    if (feedbackFilter === 'anonymous' && item.userId) return false
    const q = feedbackSearch.trim().toLowerCase()
    if (!q) return true
    return `${item.message} ${item.userName ?? item.name ?? ''} ${item.userContactEmail ?? item.userEmail ?? item.email ?? ''}`.toLowerCase().includes(q)
  })

  function setSort(key: UserSortKey) {
    setUserSort(prev => {
      if (prev.key === key) return { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
      return { key, dir: key === 'books' || key === 'lastActivityAt' || key === 'createdAt' ? 'desc' : 'asc' }
    })
  }

  function selectView(nextView: View) {
    setView(nextView)
    const params = new URLSearchParams(searchParamsString)
    params.set('tab', nextView)
    // `sub` — подвкладка матчинга; на других вкладках она ничего не значит.
    if (nextView !== 'matching') params.delete('sub')
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }

  const participantsByBookId = useMemo<Record<string, CatalogParticipant[]>>(() => {
    const map: Record<string, CatalogParticipant[]> = {}
    for (const { book, users: bookUsers } of byBook) {
      const list: CatalogParticipant[] = bookUsers.map(u => {
        const userPriorities = bookPrioritiesMap[u.userId] ?? []
        const entry = userPriorities.find(p => p.bookId === book.id)
        return { userId: u.userId, name: u.name, rank: entry?.rank ?? null }
      })
      list.sort((a, b) => {
        if (a.rank !== null && b.rank !== null) return a.rank - b.rank
        if (a.rank !== null) return -1
        if (b.rank !== null) return 1
        return 0
      })
      map[book.id] = list
    }
    return map
  }, [byBook, bookPrioritiesMap])

  const userSortLabel: Record<UserSortKey, string> = {
    name: 'Имя',
    telegram: 'Telegram',
    books: 'Книг',
    languages: 'Языки',
    lastActivityAt: 'Последняя активность',
    createdAt: 'Дата создания',
  }

  const submissionStatusLabel: Record<string, string> = { pending: 'На рассмотрении', approved: 'Одобрена', rejected: 'Отклонена' }
  const submissionStatusColor: Record<string, string> = { pending: 'var(--accent)', approved: 'var(--success)', rejected: 'var(--text-muted)' }
  const summaryStatusLabel: Record<AdminSummary['status'], string> = {
    draft: 'Черновик',
    pending: 'На проверке',
    published: 'Опубликовано',
    rejected: 'Отклонено',
  }
  const summaryStatusColor: Record<AdminSummary['status'], string> = {
    draft: 'var(--text-muted)',
    pending: 'var(--accent)',
    published: 'var(--success)',
    rejected: 'var(--text-muted)',
  }

  return (
    <>
      <Header />
      <main style={{ maxWidth: '1200px', margin: '0 auto', padding: '1.5rem' }}>
        {/* Title row */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.5rem' }}>
          <h1 style={{ fontFamily: 'var(--nd-serif), Georgia, serif', fontWeight: 700, fontSize: '1.5rem', color: 'var(--text)', margin: 0 }}>
            Панель администратора
          </h1>
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
            {syncMsg && (
              <span style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                {syncMsg}
              </span>
            )}
          </div>
        </div>

        {/* Tabs */}
        <div style={{ borderBottom: '1px solid var(--border)', marginBottom: '1.5rem' }}>
          <button style={tabStyle(view === 'users')} onClick={() => selectView('users')}>
            Участники ({adminUsersLoaded ? adminUsers.length : users.length})
          </button>
          <button style={tabStyle(view === 'catalog')} onClick={() => selectView('catalog')} data-testid="admin-tab-catalog">
            Каталог ({catalogCount})
          </button>
          <button style={tabStyle(view === 'tags')} onClick={() => selectView('tags')}>
            Теги ({allTags.length})
          </button>
          <button style={tabStyle(view === 'submissions')} onClick={() => selectView('submissions')}>
            Заявки ({submissions.length})
            <CountBadge count={unreadSubmissionsCount} />
          </button>
          <button style={tabStyle(view === 'summaries')} onClick={() => selectView('summaries')}>
            Саммари ({summaries.length})
          </button>
          <button style={tabStyle(view === 'collections')} onClick={() => selectView('collections')} data-testid="admin-tab-collections">
            Подборки <CountBadge count={collectionsCount} />
          </button>
          <button style={tabStyle(view === 'feedback')} onClick={() => selectView('feedback')}>
            Фидбеки ({feedbackItems.length})
            <CountBadge count={feedbackNotificationCount} />
          </button>
          <button style={tabStyle(view === 'intro')} onClick={() => selectView('intro')}>
            Интро
          </button>
          <button style={tabStyle(view === 'matching')} onClick={() => selectView('matching')} data-testid="admin-tab-matching">
            Матчинг
          </button>
          <button style={tabStyle(view === 'timeline')} onClick={() => selectView('timeline')} data-testid="admin-tab-timeline">
            Ленты времени
          </button>
          <button style={tabStyle(view === 'audit')} onClick={() => selectView('audit')} data-testid="admin-tab-audit">
            История изменений
          </button>
        </div>

        {view === 'intro' && <IntroEditor />}

        {view === 'matching' && <AdminMatchingSession />}

        {view === 'timeline' && <AdminTimelinePanel />}

        {view === 'audit' && <AdminAuditLog />}

        {view === 'collections' && <AdminCollectionsPanel initialSelectedId={initialCollectionId} onCountChange={setCollectionsCount} />}

        {view === 'catalog' && <AdminBooksCatalog participantsByBookId={participantsByBookId} />}

        {/* Users table */}
        {view === 'users' && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.9rem' }}>
              <input
                value={userSearch}
                onChange={e => setUserSearch(e.target.value)}
                placeholder="Поиск по имени или Telegram"
                aria-label="Поиск пользователей"
                style={{ ...fieldInput, maxWidth: 420, borderBottomColor: 'var(--border-strong)' }}
              />
              <span style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {adminUsersLoaded ? `${filteredAdminUsers.length} из ${adminUsers.length}` : 'Загрузка…'}
              </span>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', background: 'var(--bg-input)', border: '1px solid var(--border)' }}>
              <thead>
                <tr>
                  <th style={{ ...headCell, cursor: 'pointer', textAlign: 'right' }} onClick={() => setSort('books')}>
                    <SortHeader label={userSortLabel.books} active={userSort.key === 'books'} dir={userSort.dir} />
                  </th>
                  <th style={{ ...headCell, cursor: 'pointer' }} onClick={() => setSort('name')}>
                    <SortHeader label={userSortLabel.name} active={userSort.key === 'name'} dir={userSort.dir} />
                  </th>
                  <th style={{ ...headCell, cursor: 'pointer' }} onClick={() => setSort('telegram')}>
                    <SortHeader label={userSortLabel.telegram} active={userSort.key === 'telegram'} dir={userSort.dir} />
                  </th>
                  <th style={{ ...headCell, cursor: 'pointer' }} onClick={() => setSort('lastActivityAt')}>
                    <SortHeader label={userSortLabel.lastActivityAt} active={userSort.key === 'lastActivityAt'} dir={userSort.dir} />
                  </th>
                  <th style={{ ...headCell, cursor: 'pointer' }} onClick={() => setSort('createdAt')}>
                    <SortHeader label={userSortLabel.createdAt} active={userSort.key === 'createdAt'} dir={userSort.dir} />
                  </th>
                  <th style={{ ...headCell, cursor: 'pointer' }} onClick={() => setSort('languages')}>
                    <SortHeader label={userSortLabel.languages} active={userSort.key === 'languages'} dir={userSort.dir} />
                  </th>
                </tr>
              </thead>
              <tbody>
                {!adminUsersLoaded && (
                  <tr><td colSpan={6} style={{ ...cell, color: 'var(--text-muted)' }}>Загрузка пользователей…</td></tr>
                )}
                {adminUsersLoaded && filteredAdminUsers.length === 0 && (
                  <tr><td colSpan={6} style={{ ...cell, color: 'var(--text-muted)' }}>Никого не найдено</td></tr>
                )}
                {filteredAdminUsers.map(u => {
                  const telegram = u.telegramDisplay || '—'
                  const isReading = u.readingBooks.length > 0
                  const showReadingBadge = hoveredReadingUserId === u.id
                  const rowBackground = isReading ? 'var(--bg-tag-green)' : 'transparent'
                  return (
                    <tr
                      key={u.id}
                      data-reading-state={isReading ? 'reading' : 'idle'}
                      onClick={() => openUserDrawer(u.id)}
                      style={{ cursor: 'pointer', transition: 'background 0.1s', background: rowBackground }}
                      onMouseEnter={e => {
                        if (isReading) setHoveredReadingUserId(u.id)
                        e.currentTarget.style.background = isReading ? 'var(--bg-tag-green)' : 'var(--bg-elevated)'
                      }}
                      onMouseLeave={e => {
                        if (isReading) setHoveredReadingUserId(current => current === u.id ? null : current)
                        e.currentTarget.style.background = rowBackground
                      }}
                    >
                      <td style={{ ...cell, textAlign: 'right', fontWeight: u.booksCount > 0 ? 700 : 400, color: u.booksCount > 0 ? 'var(--text)' : 'var(--text-muted)' }}>{u.booksCount}</td>
                      <td style={{ ...cell, fontWeight: 700 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                          {u.name || <span style={{ color: 'var(--text-muted)' }}>—</span>}
                          {showReadingBadge && <span style={readingBadge}>Читает</span>}
                          {u.isAdmin && <span style={adminBadge}>Admin</span>}
                          {isNewUser(u.createdAt) && <span style={newUserBadge}>New</span>}
                        </span>
                      </td>
                      <td style={cell}>{telegram}</td>
                      <td style={{ ...cell, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                        <LastActivityCell type={u.lastActivityType} value={u.lastActivityAt} />
                      </td>
                      <td style={{ ...cell, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{formatAdminDate(u.createdAt)}</td>
                      <td style={{ ...cell, color: 'var(--text-secondary)' }}>
                        {u.languages.length === 0 ? <span style={{ color: 'var(--border)' }}>—</span> : u.languages.map(lang => (
                          <span key={lang} style={{ display: 'inline-block', padding: '0.08rem 0.38rem', marginRight: '0.25rem', background: 'var(--bg-elevated)', color: 'var(--text-secondary)', fontSize: '0.68rem', borderRadius: 2, textTransform: 'uppercase' }}>
                            {lang}
                          </span>
                        ))}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Tags editor */}
        {view === 'tags' && (
          <div style={{ maxWidth: '640px' }}>
            {allTags.map(tag => {
              const isSaving = tagSaving === tag
              const isSaved = tagSavedSet.has(tag)
              return (
                <div key={tag} data-testid={`tag-block-${tag}`} style={{ marginBottom: '1.5rem' }}>
                  <div
                    style={{
                      fontFamily: 'var(--nd-sans), system-ui, sans-serif',
                      fontSize: '0.65rem',
                      textTransform: 'uppercase',
                      letterSpacing: '0.1em',
                      color: 'var(--text-secondary)',
                      marginBottom: '0.4rem',
                    }}
                  >
                    {tag}
                  </div>
                  <AutoHeightTextarea
                    value={tagDescEdits[tag] ?? ''}
                    onChange={e => setTagDescEdits(prev => ({ ...prev, [tag]: e.target.value }))}
                    minRows={1}
                    placeholder="Описание не задано"
                    style={{
                      display: 'block',
                      width: '100%',
                      fontFamily: 'var(--nd-sans), system-ui, sans-serif',
                      fontSize: '0.8rem',
                      lineHeight: 1.55,
                      color: 'var(--text)',
                      border: '1px solid var(--border)',
                      borderBottom: '2px solid var(--border-strong)',
                      padding: '0.5rem 0.75rem',
                      outline: 'none',
                      background: 'var(--bg-input)',
                      boxSizing: 'border-box',
                    }}
                  />
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.4rem' }}>
                    <button
                      onClick={() => saveTagDescription(tag)}
                      disabled={isSaving}
                      style={{
                        fontFamily: 'var(--nd-sans), system-ui, sans-serif',
                        fontSize: '0.65rem',
                        textTransform: 'uppercase',
                        letterSpacing: '0.08em',
                        padding: '0.3rem 0.75rem',
                        border: '1px solid var(--border-strong)',
                        background: isSaving ? 'var(--border)' : 'transparent',
                        color: isSaving ? 'var(--text-muted)' : 'var(--text)',
                        cursor: isSaving ? 'default' : 'pointer',
                      }}
                    >
                      {isSaving ? 'Сохранение…' : 'Сохранить'}
                    </button>
                    {isSaved && (
                      <span style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                        Сохранено
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {/* Submissions */}
        {view === 'submissions' && (
          <div>
            {/* Filter */}
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
              {(['all', 'pending', 'approved', 'rejected'] as const).map(f => {
                const count = f === 'all' ? submissions.length : submissions.filter(s => s.status === f).length
                const labels = { all: 'Все', pending: 'Ожидают', approved: 'Одобренные', rejected: 'Отклонённые' }
                return (
                  <button key={f} onClick={() => setSubmissionFilter(f)} style={filterBtnStyle(submissionFilter === f)}>
                    {labels[f]} ({count})
                  </button>
                )
              })}
            </div>

            {!submissionsLoaded && <p style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Загрузка…</p>}

            {submissionsLoaded && filteredSubmissions.length === 0 && (
              <p style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Нет заявок</p>
            )}

            {submissionsLoaded && filteredSubmissions.length > 0 && (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={headCell}>Книга</th>
                    <th style={headCell}>Автор</th>
                    <th style={headCell}>Участник</th>
                    <th style={headCell}>Статус</th>
                    <th style={headCell}>Дата</th>
                    <th style={headCell}></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSubmissions.map(sub => {
                    const isSelected = selectedSubmissionId === sub.id
                    const edits = submissionEdits[sub.id] ?? {}
                    const isActing = submissionActionLoading === sub.id
                    const hasEdits = Object.keys(edits).length > 0
                    const statusColor = submissionStatusColor[sub.status] ?? 'var(--text)'
                    const statusLabel = submissionStatusLabel[sub.status] ?? sub.status
                    const topicValue = ('topic' in edits ? edits.topic : sub.topic) ?? ''
                    const topicOptions = topicValue && !allTags.includes(topicValue)
                      ? [topicValue, ...allTags]
                      : allTags

                    return (
                      <Fragment key={sub.id}>
                        <tr
                          onClick={() => setSelectedSubmissionId(isSelected ? null : sub.id)}
                          style={{ cursor: 'pointer', background: isSelected ? 'var(--bg-elevated)' : 'transparent' }}
                        >
                          <td style={cell}>{sub.title}</td>
                          <td style={{ ...cell, fontStyle: 'italic', color: 'var(--text-secondary)' }}>{sub.author}</td>
                          <td style={{ ...cell, color: 'var(--text-secondary)' }}>
                            <div>{sub.userName ?? '—'}</div>
                            {formatTelegramDisplay({ contacts: sub.userContacts }) && (
                              <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                                {formatTelegramDisplay({ contacts: sub.userContacts })}
                              </div>
                            )}
                          </td>
                          <td style={cell}>
                            <span style={{ color: statusColor, fontWeight: sub.status === 'pending' ? 700 : 400 }}>
                              {statusLabel}
                            </span>
                          </td>
                          <td style={{ ...cell, color: 'var(--text-muted)' }}>
                            {new Date(sub.createdAt).toLocaleDateString('ru-RU')}
                          </td>
                          <td style={{ ...cell, textAlign: 'right', color: 'var(--text-muted)' }}>
                            {isSelected ? '▲' : '▼'}
                          </td>
                        </tr>
                        {isSelected && (
                          <tr>
                            <td colSpan={6} style={{ padding: '1rem 0.75rem 1.25rem', background: 'var(--bg-elevated)', borderBottom: '2px solid var(--border-strong)' }}>
                              <div style={{ display: 'grid', gap: '0.75rem', maxWidth: '720px' }}>
                                <div>
                                  <div style={fieldLabel}>Участник</div>
                                  <div style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                    {sub.userName ?? '—'}
                                    {formatTelegramDisplay({ contacts: sub.userContacts }) && (
                                      <> · {formatTelegramDisplay({ contacts: sub.userContacts })}</>
                                    )}
                                    {sub.userEmail && <> · {sub.userEmail}</>}
                                  </div>
                                </div>
                                <div>
                                  <div style={fieldLabel}>Название</div>
                                  <input
                                    value={edits.title ?? sub.title}
                                    onChange={e => updateSubmissionEdit(sub.id, 'title', e.target.value)}
                                    style={fieldInput}
                                  />
                                </div>
                                <div>
                                  <div style={fieldLabel}>Автор</div>
                                  <input
                                    value={edits.author ?? sub.author}
                                    onChange={e => updateSubmissionEdit(sub.id, 'author', e.target.value)}
                                    style={fieldInput}
                                  />
                                </div>
                                <div>
                                  <div style={fieldLabel}>Почему предлагаю прочитать?</div>
                                  <textarea
                                    value={edits.whyRead ?? sub.whyRead}
                                    onChange={e => updateSubmissionEdit(sub.id, 'whyRead', e.target.value)}
                                    rows={3}
                                    style={{ ...fieldInput, resize: 'vertical' }}
                                  />
                                </div>
                                <div>
                                  <div style={fieldLabel}>Тема</div>
                                  <select
                                    aria-label="Тема"
                                    value={topicValue}
                                    onChange={e => updateSubmissionEdit(sub.id, 'topic', e.target.value || null)}
                                    style={fieldInput}
                                  >
                                    <option value="">Не выбрана</option>
                                    {topicOptions.map(topic => (
                                      <option key={topic} value={topic}>{topic}</option>
                                    ))}
                                  </select>
                                </div>
                                <div>
                                  <div style={fieldLabel}>Описание</div>
                                  <textarea
                                    value={edits.description ?? sub.description ?? ''}
                                    onChange={e => updateSubmissionEdit(sub.id, 'description', e.target.value)}
                                    rows={3}
                                    style={{ ...fieldInput, resize: 'vertical' }}
                                  />
                                </div>
                                <div>
                                  <div style={fieldLabel}>Ссылка на текст</div>
                                  <input
                                    value={edits.textUrl ?? sub.textUrl ?? ''}
                                    onChange={e => updateSubmissionEdit(sub.id, 'textUrl', e.target.value)}
                                    style={fieldInput}
                                  />
                                </div>
                                <label>
                                  <div style={fieldLabel}>Ссылка на рекомендацию</div>
                                  <textarea
                                    value={edits.recommendationLink ?? sub.recommendationLink ?? ''}
                                    onChange={e => updateSubmissionEdit(sub.id, 'recommendationLink', e.target.value)}
                                    rows={3}
                                    placeholder="Текст рекомендации и ссылка или только ссылка"
                                    style={{ ...fieldInput, resize: 'vertical' }}
                                  />
                                </label>
                                <div>
                                  <div style={fieldLabel}>Ссылка на обложку</div>
                                  <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                                    <input
                                      value={edits.coverUrl ?? sub.coverUrl ?? ''}
                                      onChange={e => updateSubmissionEdit(sub.id, 'coverUrl', e.target.value || null)}
                                      placeholder="https://…"
                                      style={{ ...fieldInput, flex: 1 }}
                                    />
                                    {(() => {
                                      const url = (edits.coverUrl ?? sub.coverUrl ?? '').trim()
                                      if (!url) return null
                                      return (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                          src={url}
                                          alt="Превью обложки"
                                          style={{ width: '48px', height: '72px', objectFit: 'cover', border: '1px solid var(--border)', background: 'var(--bg-elevated)' }}
                                          onError={e => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden' }}
                                        />
                                      )
                                    })()}
                                  </div>
                                </div>
                                <div>
                                  <div style={fieldLabel}>Причина отказа (отправится пользователю в письме)</div>
                                  <textarea
                                    value={edits.rejectionReason ?? sub.rejectionReason ?? ''}
                                    onChange={e => updateSubmissionEdit(sub.id, 'rejectionReason', e.target.value || null)}
                                    rows={2}
                                    placeholder="Необязательно"
                                    style={{ ...fieldInput, resize: 'vertical' }}
                                  />
                                </div>
                                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.25rem', alignItems: 'center' }}>
                                  {hasEdits && (
                                    <button
                                      onClick={() => handleSaveSubmissionEdits(sub.id)}
                                      disabled={isActing}
                                      style={actionBtnStyle('var(--text)', isActing)}
                                    >
                                      {isActing ? 'Сохранение…' : 'Сохранить'}
                                    </button>
                                  )}
                                  <button
                                    onClick={() => handleSubmissionAction(sub.id, 'approved')}
                                    disabled={isActing || sub.status === 'approved'}
                                    style={actionBtnStyle('var(--success)', isActing || sub.status === 'approved')}
                                  >
                                    Одобрить
                                  </button>
                                  <button
                                    onClick={() => handleSubmissionAction(sub.id, 'rejected')}
                                    disabled={isActing || sub.status === 'rejected'}
                                    style={actionBtnStyle('var(--accent)', isActing || sub.status === 'rejected')}
                                  >
                                    Отклонить
                                  </button>
                                  <span style={{ flex: 1 }} />
                                  {submissionDeleteConfirm === sub.id ? (
                                    <>
                                      <span style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.75rem', color: 'var(--accent)' }}>
                                        Удалить навсегда?
                                      </span>
                                      <button
                                        onClick={() => handleDeleteSubmission(sub.id)}
                                        disabled={isActing}
                                        style={actionBtnStyle('var(--accent)', isActing)}
                                      >
                                        {isActing ? 'Удаление…' : 'Да, удалить'}
                                      </button>
                                      <button
                                        onClick={() => setSubmissionDeleteConfirm(null)}
                                        disabled={isActing}
                                        style={actionBtnStyle('var(--text-muted)', isActing)}
                                      >
                                        Отмена
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      onClick={e => { e.stopPropagation(); setSubmissionDeleteConfirm(sub.id) }}
                                      disabled={isActing}
                                      style={actionBtnStyle('var(--text-muted)', isActing)}
                                    >
                                      Удалить
                                    </button>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {view === 'summaries' && (
          <div>
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
              {(['all', 'draft', 'pending', 'published', 'rejected'] as const).map(f => {
                const labels = { all: 'Все', draft: 'Черновики', pending: 'На проверке', published: 'Опубликованные', rejected: 'Отклонённые' }
                return (
                  <button key={f} onClick={() => setSummaryFilter(f)} style={filterBtnStyle(summaryFilter === f)}>
                    {labels[f]} ({summaryCounts[f]})
                  </button>
                )
              })}
            </div>

            {!summariesLoaded && <p style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Загрузка…</p>}

            {summariesLoaded && filteredSummaries.length === 0 && (
              <p style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Нет саммари</p>
            )}

            {summariesLoaded && filteredSummaries.length > 0 && (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={headCell}>Саммари</th>
                    <th style={headCell}>Книга</th>
                    <th style={headCell}>Автор</th>
                    <th style={headCell}>Статус</th>
                    <th style={headCell}>Дата</th>
                    <th style={headCell}></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSummaries.map(summary => {
                    const isRevision = summary.kind === 'revision'
                    const isSelected = selectedSummaryId === summary.id
                    const edits = summaryEdits[summary.id] ?? {}
                    const isActing = summaryActionLoading === summary.id
                    const hasEdits = Object.keys(edits).length > 0
                    const title = edits.title ?? summary.title
                    const tldr = edits.tldr ?? summary.tldr
                    const displayName = edits.displayName ?? summary.displayName
                    const bodyMarkdown = edits.bodyMarkdown ?? summary.bodyMarkdown
                    const rejectionReason = edits.rejectionReason ?? summary.rejectionReason ?? ''
                    const bookSlug = edits.bookSlug ?? summary.bookSlug ?? ''
                    const actionError = summaryActionErrors[summary.id]

                    return (
                      <Fragment key={summary.id}>
                        <tr
                          onClick={() => setSelectedSummaryId(isSelected ? null : summary.id)}
                          style={{ cursor: 'pointer', background: isSelected ? 'var(--bg-elevated)' : 'transparent' }}
                        >
                          <td style={cell}>
                            {isRevision && (
                              <div style={{ ...fieldLabel, color: 'var(--accent)', marginBottom: '0.25rem' }}>
                                Правки к опубликованному
                              </div>
                            )}
                            <div style={{ fontWeight: 700 }}>{summary.title}</div>
                            <div style={{ color: 'var(--text-secondary)', fontSize: '0.74rem', marginTop: '0.2rem' }}>
                              {summary.tldr}
                            </div>
                          </td>
                          <td style={cell}>
                            <div>{summary.bookTitle}</div>
                            <div style={{ color: 'var(--text-secondary)', fontStyle: 'italic', marginTop: '0.15rem' }}>{summary.bookAuthor}</div>
                          </td>
                          <td style={cell}>
                            <div>{summary.displayName}</div>
                            <div style={{ color: 'var(--text-muted)', fontSize: '0.74rem', marginTop: '0.15rem' }}>
                              {summary.authorEmail ?? summary.authorName ?? '—'}
                            </div>
                          </td>
                          <td style={cell}>
                            <span style={{ color: summaryStatusColor[summary.status], fontWeight: summary.status === 'pending' ? 700 : 400 }}>
                              {summaryStatusLabel[summary.status]}
                            </span>
                          </td>
                          <td style={{ ...cell, color: 'var(--text-muted)' }}>
                            {new Date(summary.updatedAt).toLocaleDateString('ru-RU')}
                          </td>
                          <td style={{ ...cell, textAlign: 'right', color: 'var(--text-muted)' }}>
                            {isSelected ? '▲' : '▼'}
                          </td>
                        </tr>
                        {isSelected && (
                          <tr>
                            <td colSpan={6} style={{ padding: '1rem 0.75rem 1.25rem', background: 'var(--bg-elevated)', borderBottom: '2px solid var(--border-strong)' }}>
                              <div style={{ display: 'grid', gap: '0.75rem', maxWidth: '820px' }}>
                                {isRevision && (
                                  <section style={{ borderLeft: '2px solid var(--border-strong)', paddingLeft: '0.75rem' }}>
                                    <div style={{ ...fieldLabel, marginBottom: '0.35rem' }}>Текущая публикация</div>
                                    <div style={{ fontFamily: 'var(--nd-serif)', fontWeight: 700 }}>{summary.publishedTitle}</div>
                                    <div style={{ marginTop: '0.25rem', color: 'var(--text-secondary)', fontSize: '0.78rem' }}>{summary.publishedTldr}</div>
                                    <div style={{ marginTop: '0.4rem', color: 'var(--text-muted)', fontSize: '0.74rem', whiteSpace: 'pre-wrap' }}>
                                      {summary.publishedBodyMarkdown}
                                    </div>
                                  </section>
                                )}
                                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '0.75rem' }}>
                                  <div>
                                    <div style={fieldLabel}>Книга</div>
                                    <div style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                      {summary.bookTitle} · {summary.bookAuthor}
                                    </div>
                                  </div>
                                  <div>
                                    <div style={fieldLabel}>Участник</div>
                                    <div style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                      {summary.authorName ?? summary.displayName}
                                      {summary.authorEmail ? ` · ${summary.authorEmail}` : ''}
                                    </div>
                                  </div>
                                </div>
                                <div data-testid="summary-moderation-url">
                                  <div style={fieldLabel}>Красивый URL</div>
                                  <input
                                    aria-label="Красивый URL книги"
                                    value={bookSlug}
                                    onChange={e => updateSummaryEdit(summary.id, 'bookSlug', e.target.value)}
                                    required
                                    maxLength={100}
                                    pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                                    placeholder="dolgoe-otstuplenie"
                                    style={fieldInput}
                                  />
                                  <div style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.3rem' }}>
                                    /books/{bookSlug || '…'}/summaries
                                  </div>
                                </div>
                                <div data-testid="summary-moderation-ids" style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap' }}>
                                  <div>
                                    <div style={fieldLabel}>ID саммари</div>
                                    <code style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{summary.summaryId ?? summary.id}</code>
                                  </div>
                                  {isRevision && (
                                    <div>
                                      <div style={fieldLabel}>ID ревизии</div>
                                      <code style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{summary.id}</code>
                                    </div>
                                  )}
                                </div>
                                <div>
                                  <div style={fieldLabel}>Имя в публикации</div>
                                  <input
                                    aria-label="Имя для публикации саммари"
                                    value={displayName}
                                    onChange={e => updateSummaryEdit(summary.id, 'displayName', e.target.value)}
                                    style={fieldInput}
                                  />
                                </div>
                                <div>
                                  <div style={fieldLabel}>Заголовок</div>
                                  <input
                                    aria-label="Заголовок саммари в админке"
                                    value={title}
                                    onChange={e => updateSummaryEdit(summary.id, 'title', e.target.value)}
                                    style={fieldInput}
                                  />
                                </div>
                                <div>
                                  <div style={fieldLabel}>Коротко</div>
                                  <textarea
                                    aria-label="Коротко о саммари"
                                    value={tldr}
                                    onChange={e => updateSummaryEdit(summary.id, 'tldr', e.target.value)}
                                    rows={2}
                                    style={{ ...fieldInput, resize: 'vertical' }}
                                  />
                                </div>
                                <div>
                                  <div style={fieldLabel}>Markdown</div>
                                  <textarea
                                    aria-label="Markdown саммари"
                                    value={bodyMarkdown}
                                    onChange={e => updateSummaryEdit(summary.id, 'bodyMarkdown', e.target.value)}
                                    rows={12}
                                    style={{ ...fieldInput, resize: 'vertical', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace', lineHeight: 1.55 }}
                                  />
                                </div>
                                <div>
                                  <div style={fieldLabel}>Причина отказа</div>
                                  <textarea
                                    aria-label="Причина отказа саммари"
                                    value={rejectionReason}
                                    onChange={e => updateSummaryEdit(summary.id, 'rejectionReason', e.target.value || null)}
                                    rows={2}
                                    placeholder="Нужно для отклонения"
                                    style={{ ...fieldInput, resize: 'vertical' }}
                                  />
                                </div>
                                {actionError && (
                                  <div role="alert" style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.78rem', color: 'var(--accent)', borderLeft: '2px solid var(--accent)', paddingLeft: '0.65rem' }}>
                                    {actionError}
                                  </div>
                                )}
                                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.25rem', alignItems: 'center' }}>
                                  {hasEdits && (
                                    <button
                                      onClick={() => handleSaveSummaryEdits(summary.id)}
                                      disabled={isActing}
                                      style={actionBtnStyle('var(--text)', isActing)}
                                    >
                                      {isActing ? 'Сохранение…' : 'Сохранить'}
                                    </button>
                                  )}
                                  <button
                                    onClick={() => handlePublishSummary(summary.id)}
                                    disabled={isActing || summary.status === 'published'}
                                    style={actionBtnStyle('var(--success)', isActing || summary.status === 'published')}
                                  >
                                    {isRevision ? 'Опубликовать правки' : 'Опубликовать'}
                                  </button>
                                  <button
                                    onClick={() => handleRejectSummary(summary.id)}
                                    disabled={isActing || summary.status === 'rejected'}
                                    style={actionBtnStyle('var(--accent)', isActing || summary.status === 'rejected')}
                                  >
                                    {isRevision ? 'Отклонить правки' : 'Отклонить'}
                                  </button>
                                  <Link
                                    href={`/books/${summary.bookSlug ?? summary.bookId}/summaries`}
                                    style={{ ...actionBtnStyle('var(--text-muted)', false), textDecoration: 'none' }}
                                  >
                                    Страница книги
                                  </Link>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {view === 'feedback' && (
          <div>
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '1rem' }}>
              <input
                value={feedbackSearch}
                onChange={e => setFeedbackSearch(e.target.value)}
                placeholder="Поиск по тексту, имени или email"
                aria-label="Поиск фидбеков"
                style={{ ...fieldInput, maxWidth: 420 }}
              />
              {(['all', 'registered', 'anonymous'] as const).map(f => {
                const labels = { all: 'Все', registered: 'Зарегистрированные', anonymous: 'Анонимные' }
                return (
                  <button key={f} onClick={() => setFeedbackFilter(f)} style={filterBtnStyle(feedbackFilter === f)}>
                    {labels[f]} ({feedbackCounts[f]})
                  </button>
                )
              })}
            </div>
            {!feedbackLoaded && <p style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', color: 'var(--text-secondary)' }}>Загрузка…</p>}
            {feedbackLoaded && filteredFeedback.length === 0 && <p style={{ fontFamily: 'var(--nd-sans), system-ui, sans-serif', color: 'var(--text-muted)' }}>Нет фидбеков</p>}
            {feedbackLoaded && filteredFeedback.length > 0 && (
              <div style={{ display: 'grid', gap: '0.6rem' }}>
                {filteredFeedback.map(item => {
                  const displayName = item.userName ?? item.name ?? 'Аноним'
                  const displayEmail = item.userContactEmail ?? item.userEmail ?? item.email
                  return (
                    <article key={item.id} style={{ border: '1px solid var(--border)', background: 'var(--bg-input)', padding: '0.8rem 0.9rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', marginBottom: '0.45rem', alignItems: 'baseline' }}>
                        <div>
                          {item.userId ? (
                            <button onClick={() => openUserDrawer(item.userId!)} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text)', fontWeight: 700, cursor: 'pointer', fontFamily: 'var(--nd-sans), system-ui, sans-serif' }}>
                              {displayName}
                            </button>
                          ) : (
                            <span style={{ fontWeight: 700 }}>{displayName}</span>
                          )}
                          {displayEmail && <span style={{ color: 'var(--text-muted)', marginLeft: '0.5rem', fontSize: '0.78rem' }}>{displayEmail}</span>}
                          {!item.userId && <span style={{ marginLeft: '0.5rem', background: 'var(--bg-elevated)', color: 'var(--text-secondary)', borderRadius: 2, padding: '0.08rem 0.4rem', fontSize: '0.68rem' }}>Аноним</span>}
                        </div>
                        <time style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>{new Date(item.createdAt).toLocaleString('ru-RU')}</time>
                      </div>
                      <div style={{ whiteSpace: 'pre-wrap', color: 'var(--text-body)', fontFamily: 'var(--nd-sans), system-ui, sans-serif', fontSize: '0.86rem', lineHeight: 1.55 }}>
                        {item.message}
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </div>
        )}
        <footer
          style={{
            maxWidth: '1200px',
            margin: '3rem auto 0',
            paddingTop: '1rem',
            borderTop: '1px solid var(--border)',
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <Link
            href="/admin/sitemap"
            data-testid="admin-sitemap-link"
            style={{
              fontFamily: 'var(--nd-sans), system-ui, sans-serif',
              fontSize: '0.62rem',
              textTransform: 'uppercase',
              letterSpacing: '0.12em',
              color: 'var(--text-muted)',
              textDecoration: 'none',
            }}
          >
            🗺 Карта сайта
          </Link>
        </footer>
      </main>
      <AdminUserDrawer
        isOpen={selectedAdminUserId !== null}
        data={selectedAdminUser}
        loading={userDrawerLoading}
        onClose={closeUserDrawer}
        onRemoveSignup={(bookId, bookName) => {
          if (!selectedAdminUser) return
          handleRemoveBook(selectedAdminUser.user.id, bookId, bookName, selectedAdminUser.user.name || selectedAdminUser.user.contactEmail || selectedAdminUser.user.telegramDisplay)
        }}
        onDeleteUser={() => {
          if (!selectedAdminUser) return
          handleDeleteUser(selectedAdminUser.user.id, selectedAdminUser.user.name || selectedAdminUser.user.contactEmail || selectedAdminUser.user.telegramDisplay)
        }}
        onMergeUser={async (targetUserId, reason) => {
          if (!selectedAdminUser) return
          await handleMergeUser(selectedAdminUser.user.id, targetUserId, reason)
        }}
        mergeLoading={userMergeLoading}
        actionError={userActionError}
        onOpenSubmission={(submissionId) => {
          closeUserDrawer()
          setView('submissions')
          setSubmissionFilter('all')
          setSelectedSubmissionId(submissionId)
        }}
        onChangeStatus={(bookId, status) => {
          if (!selectedAdminUser) return
          handleChangeStatus(selectedAdminUser.user.id, bookId, status)
        }}
      />
    </>
  )
}
