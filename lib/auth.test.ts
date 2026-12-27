/**
 * @jest-environment node
 *
 * Tests for lib/auth.ts:
 * - jwt callback (isAdmin, provider, deleted user)
 * - session callback (user.id, isAdmin, provider)
 * - existing-account login and email delivery
 */

// ── Mocks (must be before imports) ───────────────────────────────────────────

jest.mock('@auth/drizzle-adapter', () => ({
  DrizzleAdapter: jest.fn(() => ({})),
}))

jest.mock('@/lib/db', () => ({
  db: { select: jest.fn(), insert: jest.fn(), update: jest.fn(), delete: jest.fn() },
}))

jest.mock('@/lib/telegram-auth', () => ({}))

jest.mock('@/lib/user-activity', () => ({
  bestEffortRecordUserActivity: jest.fn(),
}))

jest.mock('@/lib/user-identities', () => ({
  loadLoginPersonProperties: jest.fn(),
}))

jest.mock('@/lib/auth-analytics', () => ({
  trackAuthFailed: jest.fn(),
  trackAuthSucceeded: jest.fn(),
  applyLoginPersonProperties: jest.fn(),
}))

jest.mock('next-auth/providers/google', () => ({
  __esModule: true,
  default: jest.fn(() => ({ id: 'google', type: 'oauth' })),
}))

jest.mock('next-auth/providers/resend', () => ({
  __esModule: true,
  default: jest.fn(config => ({ id: 'resend', type: 'email', ...config })),
}))

jest.mock('@/lib/audit/with-audit-context', () => ({
  withAuditContext: jest.fn((_ctx, callback) => callback(jest.requireMock('@/lib/db').db)),
}))
jest.mock('@/lib/posthog-server', () => ({ captureServerEvent: jest.fn() }))

const mockSend = jest.fn()
jest.mock('resend', () => ({
  Resend: jest.fn(() => ({
    emails: { send: mockSend },
  })),
}))

type NextAuthMock = jest.Mock & { __config?: unknown }

jest.mock('next-auth', () => ({
  __esModule: true,
  default: jest.fn((config: unknown) => {
    // Store config on the mock function for retrieval in tests
    ;(jest.requireMock('next-auth').default as NextAuthMock).__config = config
    return {
      handlers: { GET: jest.fn(), POST: jest.fn() },
      signIn: jest.fn(),
      signOut: jest.fn(),
      auth: jest.fn(),
    }
  }),
}))

// ── Import auth.ts to trigger NextAuth() call ────────────────────────────────

import NextAuth from 'next-auth'
import { captureServerEvent } from '@/lib/posthog-server'
import { db } from '@/lib/db'
import { bestEffortRecordUserActivity } from '@/lib/user-activity'
import { loadLoginPersonProperties } from '@/lib/user-identities'
import { applyLoginPersonProperties, trackAuthSucceeded } from '@/lib/auth-analytics'

// eslint-disable-next-line @typescript-eslint/no-require-imports
require('@/lib/auth')

// ── Helpers ───────────────────────────────────────────────────────────────────

function getConfig() {
  return (NextAuth as NextAuthMock).__config as {
    callbacks: {
      signIn: (args: Record<string, unknown>) => Promise<boolean | string>
      jwt: (args: Record<string, unknown>) => Promise<unknown>
      session: (args: Record<string, unknown>) => Promise<unknown>
    }
    events: {
      signIn: (args: Record<string, unknown>) => Promise<void>
    }
    providers: Array<{ id: string; sendVerificationRequest?: (data: { identifier: string; url: string }) => Promise<void> }>
  }
}

// Mock db chain for select queries
function mockDbSelect(rows: unknown[]) {
  const chain = {
    select: jest.fn().mockReturnThis(),
    from: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    limit: jest.fn().mockResolvedValue(rows),
  }
  ;(db.select as jest.Mock).mockReturnValue(chain)
  return chain
}

function mockDbUpdate() {
  const chain = {
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    returning: jest.fn().mockResolvedValue([]),
  }
  ;(db.update as jest.Mock).mockReturnValue(chain)
  return chain
}

// ── Setup ─────────────────────────────────────────────────────────────────────

const SECRET = 'test-auth-secret'
const BOT_TOKEN = 'test-telegram-bot-token'
const ADMIN_EMAIL = 'admin@slowreading.club'

beforeAll(() => {
  process.env.NEXTAUTH_SECRET = SECRET
  process.env.AUTH_SECRET = SECRET
  process.env.ADMIN_EMAIL = ADMIN_EMAIL
  process.env.TELEGRAM_BOT_TOKEN = BOT_TOKEN
})

beforeEach(() => {
  jest.clearAllMocks()
})

// ── аналитика входа через адаптер NextAuth ───────────────────────────────────
describe('events.signIn: аналитика входа через Google и почту', () => {
  const signInEvent = () => getConfig().events.signIn
  const signInCallback = () => getConfig().callbacks.signIn
  const person = {
    name: 'Google User',
    telegramUsername: null,
    providers: ['google'],
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    isAdmin: false,
  }

  beforeEach(() => {
    mockDbUpdate();
    (loadLoginPersonProperties as jest.Mock).mockResolvedValue(person)
  })

  it('отправляет auth_succeeded и свойства персоны при входе через Google', async () => {
    await signInEvent()({
      user: { id: 'google-user-uuid', email: 'g@test.com', name: 'Google User' },
      account: { provider: 'google', providerAccountId: 'google-123' },
      isNewUser: false,
    })

    expect(trackAuthSucceeded).toHaveBeenCalledWith('google-user-uuid', 'google', false, 'adapter')
    expect(applyLoginPersonProperties).toHaveBeenCalledWith('google-user-uuid', person)
  })

  it('отправляет auth_succeeded при входе по ссылке из письма', async () => {
    await signInEvent()({
      user: { id: 'user-uuid', email: 'magic@test.com', name: 'Magic User' },
      account: { provider: 'resend' },
      isNewUser: false,
    })

    expect(bestEffortRecordUserActivity).toHaveBeenCalledWith('user-uuid', 'sign_in', expect.objectContaining({ sourceId: 'email' }))
    expect(trackAuthSucceeded).toHaveBeenCalledWith('user-uuid', 'email', false, 'adapter')
    expect(applyLoginPersonProperties).toHaveBeenCalledWith('user-uuid', person)
  })

  it('вход через Google даже для свежего профиля не считается регистрацией', async () => {
    (loadLoginPersonProperties as jest.Mock).mockResolvedValue({ ...person, createdAt: new Date() })

    await signInEvent()({
      user: { id: 'fresh-uuid', email: 'fresh@test.com', name: 'Fresh' },
      account: { provider: 'google', providerAccountId: 'google-fresh' },
    })

    expect(trackAuthSucceeded).toHaveBeenCalledWith('fresh-uuid', 'google', false, 'adapter')
  })

  it('не отправляет ничего для входов через Credentials — они отчитываются сами', async () => {
    await signInEvent()({ user: { id: 'tg-user' }, account: { provider: 'telegram-preauth' } })
    await signInEvent()({ user: { id: 'one-tap-user' }, account: { provider: 'google-one-tap' } })

    expect(trackAuthSucceeded).not.toHaveBeenCalled()
  })

  it('не ломает вход, если отправка аналитики упала', async () => {
    (trackAuthSucceeded as jest.Mock).mockRejectedValueOnce(new Error('posthog down'))

    await expect(signInEvent()({
      user: { id: 'google-user-uuid', email: 'g@test.com', name: 'Google User' },
      account: { provider: 'google', providerAccountId: 'google-123' },
    })).resolves.toBeUndefined()
  })

  it('колбэк signIn сам ничего не отправляет — у новичка там ещё временный id', async () => {
    mockDbSelect([])
    await signInCallback()({
      user: { id: 'temporary-uuid', email: 'new@test.com', name: 'New' },
      account: { provider: 'google', providerAccountId: 'google-new' },
    })
    await signInCallback()({
      user: { email: 'not-yet@test.com' },
      account: { provider: 'resend' },
      email: { verificationRequest: true },
    })

    expect(trackAuthSucceeded).not.toHaveBeenCalled()
    expect(applyLoginPersonProperties).not.toHaveBeenCalled()
  })
})

// ── signIn callback ──────────────────────────────────────────────────────────

describe('доставка ссылки', () => {
  const send = () => getConfig().providers.find(p => p.id === 'resend')!.sendVerificationRequest!({
    identifier: 'reader@test.invalid', url: 'https://example.org/login',
  })

  it('отправляет письмо только привязанному адресу и отмечает принятие сервисом', async () => {
    mockDbSelect([])
    await send()
    expect(mockSend).not.toHaveBeenCalled()
    expect(captureServerEvent).not.toHaveBeenCalled()
    mockDbSelect([{ userId: 'reader' }])
    mockSend.mockResolvedValueOnce({ error: null })
    await send()
    expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({ to: 'reader@test.invalid' }))
    expect(captureServerEvent).toHaveBeenCalledWith('reader', 'auth_email_link_sent', {})
  })

  it('не считает отказ сервиса успешной отправкой', async () => {
    mockDbSelect([{ userId: 'reader' }])
    mockSend.mockResolvedValueOnce({ error: { message: 'failed' } })
    await expect(send()).rejects.toThrow('Could not send')
    expect(captureServerEvent).not.toHaveBeenCalled()
  })
})

describe('signIn callback', () => {
  const signInCallback = () => getConfig().callbacks.signIn

  beforeEach(() => {
    mockDbSelect([{ userId: 'user-uuid' }])
  })

  it('отключает запасную регистрацию Google One Tap', () => {
    expect(getConfig().providers.map(p => p.id)).not.toContain('google-one-tap')
  })

  it('для неизвестной почты завершает запрос до отправки с тем же экраном подтверждения', async () => {
    mockDbSelect([])
    expect(await signInCallback()({
      user: { id: 'temporary', email: 'new@test.com' },
      account: { provider: 'resend', providerAccountId: 'new@test.com' },
      email: { verificationRequest: true },
    })).toBe('/api/auth/verify-request?provider=resend&type=email')
    expect(bestEffortRecordUserActivity).not.toHaveBeenCalled()
  })

  it.each(['google', 'resend'])('запрещает вход %s без своей привязки до любых записей', async provider => {
    for (const rows of [[], [{ userId: 'another-user' }]]) {
      mockDbSelect(rows)
      expect(await signInCallback()({
        user: { id: 'temporary', email: 'new@test.com' },
        account: { provider, providerAccountId: 'new@test.com' },
      })).toBe('/?auth=telegram-required')
      expect(db.insert).not.toHaveBeenCalled()
      expect(bestEffortRecordUserActivity).not.toHaveBeenCalled()
    }
  })

  it.each(['google', 'resend'])('разрешает %s с привязкой без изменения профиля', async provider => {
    expect(await signInCallback()({
      user: { id: 'user-uuid', email: 'user@test.com' },
      account: { provider, providerAccountId: 'google-sub' },
    })).toBe(true)
    expect(db.insert).not.toHaveBeenCalled()
    expect(db.update).not.toHaveBeenCalled()
    expect(bestEffortRecordUserActivity).not.toHaveBeenCalled()
  })

  it('не создаёт профиль для ссылки без пользователя', async () => {
    expect(await signInCallback()({
      user: { email: 'magic@test.com' },
      account: { provider: 'resend' },
    })).toBe('/?auth=telegram-required')
    expect(db.insert).not.toHaveBeenCalled()
  })

  it('не разрешает Google без идентификатора', async () => {
    expect(await signInCallback()({
      user: { id: 'user-uuid', email: 'user@test.com' },
      account: { provider: 'google' },
    })).toBe('/?auth=telegram-required')
  })
})

describe('jwt callback', () => {
  const jwtCallback = () => getConfig().callbacks.jwt

  it('читает isAdmin=true из DB', async () => {
    mockDbSelect([{ id: 'admin-id', isAdmin: true }])

    const token = await jwtCallback()({
      token: { sub: 'admin-id', email: ADMIN_EMAIL },
      user: { id: 'admin-id', email: ADMIN_EMAIL },
      account: { provider: 'google' },
    })
    expect((token as Record<string, unknown>).isAdmin).toBe(true)
  })

  it('читает isAdmin=false из DB даже для обычного email', async () => {
    mockDbSelect([{ id: 'user-id', isAdmin: false }])

    const token = await jwtCallback()({
      token: { sub: 'user-id', email: 'user@test.com' },
      user: { id: 'user-id', email: 'user@test.com' },
      account: { provider: 'google' },
    })
    expect((token as Record<string, unknown>).isAdmin).toBe(false)
  })

  it('bootstrap-ит ADMIN_EMAIL в isAdmin если в DB ещё нет админов', async () => {
    const userSelect = {
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      limit: jest.fn().mockResolvedValue([{ id: 'admin-id', isAdmin: false }]),
    }
    const adminSelect = {
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      limit: jest.fn().mockResolvedValue([]),
    }
    ;(db.select as jest.Mock)
      .mockReturnValueOnce(userSelect)
      .mockReturnValueOnce(adminSelect)
    mockDbUpdate()

    const token = await jwtCallback()({
      token: { sub: 'admin-id', email: ADMIN_EMAIL },
      user: { id: 'admin-id', email: ADMIN_EMAIL },
      account: { provider: 'google' },
    })

    expect((token as Record<string, unknown>).isAdmin).toBe(true)
    expect(db.update).toHaveBeenCalled()
  })

  it('устанавливает provider из account', async () => {
    mockDbSelect([{ id: 'user-id', isAdmin: false }])

    const token = await jwtCallback()({
      token: { sub: 'user-id' },
      user: { id: 'user-id', email: 'u@t.com' },
      account: { provider: 'google' },
    })
    expect((token as Record<string, unknown>).provider).toBe('google')
  })

  it('возвращает null если пользователь удалён из DB (нет user, есть email)', async () => {
    delete process.env.NEXTAUTH_TEST_MODE
    mockDbSelect([]) // no user in DB

    const result = await jwtCallback()({
      token: { email: 'deleted@test.com' },
      user: undefined,
      account: null,
    })
    expect(result).toBeNull()
  })

  it('возвращает token если пользователь есть в DB', async () => {
    delete process.env.NEXTAUTH_TEST_MODE
    mockDbSelect([{ id: 'user-uuid', isAdmin: false }])

    const result = await jwtCallback()({
      token: { email: 'active@test.com' },
      user: undefined,
      account: null,
    })
    expect(result).not.toBeNull()
  })

  it('пропускает DB-проверку в NEXTAUTH_TEST_MODE', async () => {
    process.env.NEXTAUTH_TEST_MODE = 'true'

    const result = await jwtCallback()({
      token: { email: 'any@test.com' },
      user: undefined,
      account: null,
    })

    expect(db.select).not.toHaveBeenCalled()
    expect(result).not.toBeNull()
    delete process.env.NEXTAUTH_TEST_MODE
  })
})

// ── session callback ──────────────────────────────────────────────────────────

describe('session callback', () => {
  const sessionCallback = () => getConfig().callbacks.session

  it('проставляет user.id из token.sub', async () => {
    const session = { user: { email: 'u@t.com' } }
    const result = await sessionCallback()({
      session,
      token: { sub: 'user-uuid-123', isAdmin: false },
    })
    expect((result as { user: { id: string } }).user.id).toBe('user-uuid-123')
  })

  it('проставляет isAdmin из token', async () => {
    const session = { user: { email: 'u@t.com' } }
    const result = await sessionCallback()({
      session,
      token: { sub: 'uid', isAdmin: true },
    })
    expect((result as { user: { isAdmin: boolean } }).user.isAdmin).toBe(true)
  })

  it('проставляет provider из token', async () => {
    const session = { user: { email: 'u@t.com' } }
    const result = await sessionCallback()({
      session,
      token: { sub: 'uid', provider: 'telegram' },
    })
    expect((result as { user: { provider: string } }).user.provider).toBe('telegram')
  })

  it('не падает если session.user отсутствует', async () => {
    const session = {}
    const result = await sessionCallback()({ session, token: { sub: 'uid' } })
    expect(result).toEqual({}) // no user → session returned as-is
  })
})

