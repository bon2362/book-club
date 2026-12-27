import NextAuth from 'next-auth'
import Google from 'next-auth/providers/google'
import Resend from 'next-auth/providers/resend'
import { db } from '@/lib/db'
import { userIdentities, users } from '@/lib/db/schema'
import { and, eq, or } from 'drizzle-orm'
import { Resend as ResendClient } from 'resend'
import { IdentityAwareDrizzleAdapter, loginOwner } from '@/lib/auth-adapter'
import { bestEffortRecordUserActivity } from '@/lib/user-activity'
import { withAuditContext } from '@/lib/audit/with-audit-context'
import { captureServerEvent } from '@/lib/posthog-server'
import { isTestEndpointAllowed } from '@/lib/test-mode'
import { loadLoginPersonProperties } from '@/lib/user-identities'
import { applyLoginPersonProperties, trackAuthFailed, trackAuthSucceeded } from '@/lib/auth-analytics'

const FROM = 'Долгое наступление <noreply@slowreading.club>'

async function bootstrapAdminFromEnv(userId: string, email?: string | null) {
  if (!email || email !== process.env.ADMIN_EMAIL) return false

  const existingAdmins = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.isAdmin, true))
    .limit(1)

  if (existingAdmins.length > 0) return false

  await db.update(users).set({ isAdmin: true }).where(eq(users.id, userId))
  return true
}

// Через адаптер входят только существующие пользователи.
async function reportAdapterSignIn(userId: string, provider: string): Promise<void> {
  try {
    const person = await loadLoginPersonProperties(userId)
    await trackAuthSucceeded(userId, provider, false, 'adapter')
    await applyLoginPersonProperties(userId, person)
  } catch (error) {
    console.error('Failed to report adapter sign-in to analytics', error)
  }
}

function normalizeAuthProvider(provider: string) {
  if (provider === 'telegram-preauth') return 'telegram'
  if (provider === 'google-one-tap') return 'google'
  return provider === 'resend' ? 'email' : provider
}

async function sendMagicLinkEmail(email: string, url: string) {
  const client = new ResendClient(process.env.RESEND_API_KEY!)
  const html = `<!DOCTYPE html>
<html lang="ru">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F5F5F0;font-family:system-ui,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F5F0;padding:40px 16px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border:1px solid #E5E5E5;border-top:3px solid #111;">
        <tr><td style="padding:36px 36px 0">
          <p style="margin:0 0 4px;font-size:11px;text-transform:uppercase;letter-spacing:0.12em;color:#999;">Читательские круги</p>
          <h1 style="margin:0 0 24px;font-family:Georgia,serif;font-size:26px;font-weight:700;color:#111;letter-spacing:-0.02em;">Долгое наступление</h1>
          <p style="margin:0 0 28px;font-size:15px;line-height:1.6;color:#444;">
            Вы запросили ссылку для входа в читательские круги. Нажмите кнопку ниже — она действует <strong>24 часа</strong>.
          </p>
          <table cellpadding="0" cellspacing="0" style="margin-bottom:28px;">
            <tr><td style="background:#111;">
              <a href="${url}" style="display:inline-block;padding:14px 32px;font-size:13px;font-family:system-ui,sans-serif;text-transform:uppercase;letter-spacing:0.1em;color:#fff;text-decoration:none;">
                Войти в круг
              </a>
            </td></tr>
          </table>
          <p style="margin:0 0 8px;font-size:13px;color:#999;line-height:1.5;">
            Если кнопка не работает, скопируйте и вставьте эту ссылку в браузер:
          </p>
          <p style="margin:0 0 32px;font-size:12px;word-break:break-all;">
            <a href="${url}" style="color:#555;text-decoration:none;border-bottom:1px solid #ccc;">${url}</a>
          </p>
        </td></tr>
        <tr><td style="padding:20px 36px;border-top:1px solid #E5E5E5;">
          <p style="margin:0;font-size:12px;color:#bbb;line-height:1.5;">
            Если вы не запрашивали этот email — просто проигнорируйте его.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`

  const text = `Долгое наступление — читательские круги\n\nВойти: ${url}\n\nСсылка действует 24 часа. Если вы не запрашивали этот email — просто проигнорируйте его.`

  const { error } = await client.emails.send({
    from: FROM,
    to: email,
    subject: 'Ссылка для входа в читательские круги',
    html,
    text,
  })
  if (error) throw new Error('Could not send sign-in email')
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  adapter: IdentityAwareDrizzleAdapter(),
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
    Resend({
      apiKey: process.env.RESEND_API_KEY!,
      from: FROM,
      sendVerificationRequest: async ({ identifier, url }) => {
        if (isTestEndpointAllowed()) return
        const owner = await loginOwner('email', identifier)
        if (!owner) return
        await sendMagicLinkEmail(identifier, url)
        await captureServerEvent(owner, 'auth_email_link_sent', {})
      },
    }),
  ],
  session: { strategy: 'jwt' },
  events: {
    async signIn({ user, account }) {
      const provider = account?.provider ? normalizeAuthProvider(account.provider) : 'email'
      if (account?.provider !== 'google' && provider !== 'email') return
      const userId = user.id
      if (!userId) return
      const now = new Date()
      await bestEffortRecordUserActivity(userId, 'sign_in', {
        occurredAt: now,
        source: 'auth',
        sourceId: provider,
        metadata: { provider },
      })
      // Повторный вход не должен создавать привязку или менять контакты.
      if (account?.providerAccountId) {
        try {
          await withAuditContext({ source: 'auth', actorUserId: userId }, async tx => {
            await tx.update(userIdentities).set({ lastSeenAt: now }).where(and(
              eq(userIdentities.userId, userId),
              eq(userIdentities.provider, provider),
              eq(userIdentities.providerAccountId, account.providerAccountId)
            ))
          })
        } catch (error) {
          console.error('Failed to record last sign-in', error)
        }
      }
      await reportAdapterSignIn(userId, provider)
    },
  },
  callbacks: {
    async signIn({ user, account, email }) {
      const provider = account?.provider ? normalizeAuthProvider(account.provider) : 'email'
      if (provider !== 'email' && provider !== 'google') return false
      const key = provider === 'email' ? user.email?.trim().toLowerCase() : account?.providerAccountId
      // NextAuth выдаёт временный id даже незнакомому человеку. Проверяем
      // владельца привязки до отправки письма и повторно при переходе по ссылке.
      const owner = key ? await loginOwner(provider, key) : null
      if (!owner || !key || owner !== user.id) {
        // Такой же ответ, как при отправке, без письма и одноразового токена.
        return email?.verificationRequest
          ? '/api/auth/verify-request?provider=resend&type=email'
          : '/?auth=telegram-required'
      }
      return true
    },
    async jwt({ token, user, account }) {
      if (user) {
        token.provider = account?.provider ? normalizeAuthProvider(account.provider) : token.provider
        token.contactEmail = user.contactEmail ?? token.contactEmail
      }

      if (process.env.NEXTAUTH_TEST_MODE === 'true') {
        if (user && token.isAdmin === undefined) token.isAdmin = false
        return token
      }

      const userId = (user?.id ?? token.sub) as string | undefined
      const email = (user?.email ?? token.email) as string | undefined
      if (userId || email) {
        const existing = await db
          .select({ id: users.id, isAdmin: users.isAdmin, contactEmail: users.contactEmail })
          .from(users)
          .where(userId ? eq(users.id, userId) : eq(users.contactEmail, email!))
          .limit(1)
        if (existing.length === 0 && email) {
          const identityRows = await db
            .select({ userId: userIdentities.userId })
            .from(userIdentities)
            .where(or(eq(userIdentities.email, email), eq(userIdentities.providerAccountId, email)))
            .limit(1)
          if (identityRows[0]?.userId) {
            const identityUserRows = await db
              .select({ id: users.id, isAdmin: users.isAdmin, contactEmail: users.contactEmail })
              .from(users)
              .where(eq(users.id, identityRows[0].userId))
              .limit(1)
            existing.push(...identityUserRows)
          }
        }
        if (existing.length === 0) {
          // Сессия ссылается на пользователя, которого нет в БД (удалён/не создан) — вход не состоится.
          void trackAuthFailed(userId, (token.provider as string | undefined) ?? 'unknown', 'user_not_found')
          return null
        }
        token.isAdmin = existing[0].isAdmin
        token.contactEmail = existing[0].contactEmail
        const contactEmail = existing[0].contactEmail ?? email
        if (!token.isAdmin) {
          token.isAdmin = await bootstrapAdminFromEnv(existing[0].id, contactEmail)
        }
      }
      return token
    },
    async session({ session, token }) {
      if (session.user) {
        if (token.sub) session.user.id = token.sub
        session.user.isAdmin = token.isAdmin as boolean | undefined
        session.user.provider = token.provider
        session.user.contactEmail = token.contactEmail ?? null
      }
      return session
    },
  },
  pages: {
    signIn: '/',
  },
})
