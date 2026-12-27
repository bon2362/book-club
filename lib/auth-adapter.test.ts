/**
 * @jest-environment node
 */

jest.mock('@/lib/db', () => ({
  db: {
    select: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
}))

import { db } from '@/lib/db'
import { userIdentities, verificationTokens } from '@/lib/db/schema'
import { IdentityAwareDrizzleAdapter } from './auth-adapter'

function selectChain(rows: unknown[]) {
  return {
    from: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    limit: jest.fn().mockResolvedValue(rows),
  }
}

function insertChain(row: unknown) {
  return {
    values: jest.fn().mockReturnThis(),
    onConflictDoUpdate: jest.fn().mockReturnThis(),
    returning: jest.fn().mockResolvedValue([row]),
  }
}

function updateChain(row: unknown) {
  return {
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    returning: jest.fn().mockResolvedValue([row]),
  }
}

function deleteChain(row: unknown) {
  return {
    where: jest.fn().mockReturnThis(),
    returning: jest.fn().mockResolvedValue(row ? [row] : []),
  }
}

describe('IdentityAwareDrizzleAdapter', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('не создаёт аккаунты даже при прямом вызове адаптера', async () => {
    await expect(IdentityAwareDrizzleAdapter().createUser!({
      id: 'new-user', email: 'new@test.com', emailVerified: new Date(),
    })).rejects.toThrow('Telegram')
    expect(db.insert).not.toHaveBeenCalled()
  })

  it('не использует контактный адрес для входа', async () => {
    const lookup = selectChain([])
    ;(db.select as jest.Mock).mockReturnValue(lookup)
    expect(await IdentityAwareDrizzleAdapter().getUserByEmail!('contact@test.com')).toBeNull()
    expect(lookup.from).toHaveBeenCalledTimes(1)
    expect(lookup.from).toHaveBeenCalledWith(userIdentities)
  })

  it('возвращает адрес входа независимо от контактного адреса', async () => {
    ;(db.select as jest.Mock)
      .mockReturnValueOnce(selectChain([{ userId: 'identity-user' }]))
      .mockReturnValueOnce(selectChain([{ id: 'identity-user', contactEmail: 'contact@test.com' }]))
    const user = await IdentityAwareDrizzleAdapter().getUserByEmail!('Identity@test.com')
    expect(user).toMatchObject({ id: 'identity-user', email: 'identity@test.com', contactEmail: 'contact@test.com' })
  })

  it('getUserByAccount resolves by user identity and returns null on miss', async () => {
    ;(db.select as jest.Mock)
      .mockReturnValueOnce(selectChain([{ userId: 'identity-user' }]))
      .mockReturnValueOnce(selectChain([{
        id: 'identity-user',
        name: 'Identity User',
        contactEmail: 'identity@test.com',
        emailVerified: null,
        image: null,
      }]))
      .mockReturnValueOnce(selectChain([]))

    const adapter = IdentityAwareDrizzleAdapter()
    const user = await adapter.getUserByAccount!({ provider: 'google', providerAccountId: 'google-sub' })
    const missing = await adapter.getUserByAccount!({ provider: 'google', providerAccountId: 'missing-sub' })

    expect(user?.id).toBe('identity-user')
    expect(missing).toBeNull()
  })

  it('updateUser maps email changes to contactEmail', async () => {
    const updated = {
      id: 'user-id',
      name: 'User',
      contactEmail: 'new@test.com',
      emailVerified: null,
      image: null,
    }
    const chain = updateChain(updated)
    ;(db.update as jest.Mock).mockReturnValue(chain)

    const adapter = IdentityAwareDrizzleAdapter()
    await adapter.updateUser!({ id: 'user-id', email: 'New@Test.com' })

    expect(chain.set).toHaveBeenCalledWith(expect.objectContaining({ contactEmail: 'new@test.com' }))
    expect(chain.set).toHaveBeenCalledWith(expect.not.objectContaining({ email: expect.anything() }))
  })

  it('не создаёт привязки через OAuth-вход', async () => {
    await expect(IdentityAwareDrizzleAdapter().linkAccount!({
      userId: 'user-id', provider: 'google', providerAccountId: 'google-sub', type: 'oidc',
    })).rejects.toThrow('profile')
    expect(db.insert).not.toHaveBeenCalled()
  })

  it('getAccount reads from user identities', async () => {
    ;(db.select as jest.Mock)
      .mockReturnValueOnce(selectChain([{ userId: 'user-id' }]))
      .mockReturnValueOnce(selectChain([]))

    const adapter = IdentityAwareDrizzleAdapter()
    const account = await adapter.getAccount!('google-sub', 'google')
    const missing = await adapter.getAccount!('missing-sub', 'google')

    expect(account).toEqual(expect.objectContaining({
      userId: 'user-id',
      type: 'oidc',
      provider: 'google',
      providerAccountId: 'google-sub',
    }))
    expect(missing).toBeNull()
  })

  it('unlinkAccount deletes the identity row', async () => {
    const chain = deleteChain(undefined)
    ;(db.delete as jest.Mock).mockReturnValue(chain)

    const adapter = IdentityAwareDrizzleAdapter()
    await adapter.unlinkAccount!({ provider: 'google', providerAccountId: 'google-sub' })

    expect(db.delete).toHaveBeenCalledWith(userIdentities)
    expect(chain.where).toHaveBeenCalled()
  })

  it('stores and consumes magic-link verification tokens', async () => {
    const token = { identifier: 'user@test.com', token: 'hashed-token', expires: new Date('2026-01-01T00:00:00Z') }
    ;(db.insert as jest.Mock).mockReturnValue(insertChain(token))
    ;(db.delete as jest.Mock).mockReturnValue(deleteChain(token))

    const adapter = IdentityAwareDrizzleAdapter()
    await expect(adapter.createVerificationToken!(token)).resolves.toEqual(token)
    await expect(adapter.useVerificationToken!({ identifier: token.identifier, token: token.token })).resolves.toEqual(token)

    expect(db.insert).toHaveBeenCalledWith(verificationTokens)
    expect(db.delete).toHaveBeenCalledWith(verificationTokens)
  })
})
