import type { Adapter, AdapterAccount, AdapterUser } from '@auth/core/adapters'
import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { userIdentities, users, verificationTokens } from '@/lib/db/schema'
import { normalizeIdentityProvider } from '@/lib/user-identities'

type DbUserRow = typeof users.$inferSelect

function normalizeEmail(email?: string | null): string | null {
  const normalized = email?.trim().toLowerCase()
  return normalized || null
}

function toAdapterUser(user: DbUserRow): AdapterUser {
  return {
    id: user.id,
    name: user.name,
    email: user.contactEmail ?? null,
    emailVerified: user.emailVerified,
    image: user.image,
    contactEmail: user.contactEmail,
  } as AdapterUser
}

async function getUserById(userId: string): Promise<AdapterUser | null> {
  const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  return rows[0] ? toAdapterUser(rows[0]) : null
}

export async function loginOwner(provider: string, providerAccountId: string): Promise<string | null> {
  const [identity] = await db
    .select({ userId: userIdentities.userId })
    .from(userIdentities)
    .where(and(
      eq(userIdentities.provider, provider),
      eq(userIdentities.providerAccountId, providerAccountId)
    ))
    .limit(1)
  return identity?.userId ?? null
}

export function IdentityAwareDrizzleAdapter(): Adapter {
  return {
    // NextAuth требует этот метод. Даже если привязку удалили в процессе входа,
    // адаптер не должен создавать замену старому профилю.
    async createUser() {
      throw new Error('Registration requires Telegram')
    },
    getUser: getUserById,
    async getUserByEmail(email) {
      const address = normalizeEmail(email)
      if (!address) return null
      const id = await loginOwner('email', address)
      const user = id ? await getUserById(id) : null
      // NextAuth повторяет поиск по user.email при обработке ссылки.
      return user ? { ...user, email: address } : null
    },
    async getUserByAccount(account: Pick<AdapterAccount, 'provider' | 'providerAccountId'>) {
      const id = await loginOwner(account.provider, account.providerAccountId)
      return id ? getUserById(id) : null
    },
    async updateUser(data) {
      const { id, email, name, image, emailVerified } = data
      const contactEmail = normalizeEmail(email)
      const [updated] = await db
        .update(users)
        .set({
          ...(name !== undefined ? { name } : {}),
          ...(image !== undefined ? { image } : {}),
          ...(emailVerified !== undefined ? { emailVerified } : {}),
          ...(contactEmail !== null ? { contactEmail } : {}),
        })
        .where(eq(users.id, id))
        .returning()
      if (!updated) throw new Error('No user found.')
      return toAdapterUser(updated)
    },
    async linkAccount() {
      // Привязка доступна только через подтверждение в профиле.
      throw new Error('Link accounts from the profile')
    },
    async getAccount(providerAccountId, provider) {
      const normalizedProvider = normalizeIdentityProvider(provider)
      const rows = await db
        .select({ userId: userIdentities.userId })
        .from(userIdentities)
        .where(and(
          eq(userIdentities.provider, normalizedProvider),
          eq(userIdentities.providerAccountId, providerAccountId)
        ))
        .limit(1)
      if (!rows[0]?.userId) return null
      return {
        userId: rows[0].userId,
        type: normalizedProvider === 'google' ? 'oidc' : 'oauth',
        provider: normalizedProvider,
        providerAccountId,
      } as AdapterAccount
    },
    async unlinkAccount(account) {
      const provider = normalizeIdentityProvider(account.provider)
      await db
        .delete(userIdentities)
        .where(and(
          eq(userIdentities.provider, provider),
          eq(userIdentities.providerAccountId, account.providerAccountId)
        ))
      return undefined
    },
    async createVerificationToken(data) {
      const [created] = await db
        .insert(verificationTokens)
        .values(data)
        .returning()
      return created
    },
    async useVerificationToken(params) {
      const [used] = await db
        .delete(verificationTokens)
        .where(and(
          eq(verificationTokens.identifier, params.identifier),
          eq(verificationTokens.token, params.token)
        ))
        .returning()
      return used ?? null
    },
  }
}
