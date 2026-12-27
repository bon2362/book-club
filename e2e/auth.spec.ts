import { test, expect } from './fixtures'
import { epic, feature } from 'allure-js-commons'

const TEST_EMAIL = 'e2e-auth@test.invalid'
const TEST_NAME = 'E2E Auth User'

test.beforeEach(async () => {
  await epic('Авторизация')
  await feature('Вход и выход')
})

test.afterEach(async ({ page }) => {
  await page.request.delete('/api/test/session', {
    data: { email: TEST_EMAIL },
  })
})

test('кнопка входа видна неавторизованному пользователю', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: /войти/i })).toBeVisible()
})

test('после логина пользователь авторизован — кнопки входа нет', async ({ page }) => {
  await page.request.post('/api/test/session', {
    data: { email: TEST_EMAIL, name: TEST_NAME },
  })

  await page.goto('/')
  // Сначала шапка вошедшего пользователя, иначе «кнопки входа нет» проходит до отрисовки.
  await expect(page.getByRole('button', { name: TEST_NAME })).toBeVisible()
  await expect(page.getByRole('button', { name: /войти/i })).not.toBeVisible()
})

test('ссылка из письма открывает только прежний профиль и сохраняет вход после перезагрузки', async ({ page, loginAsUser, dbExec }) => {
  const { createHash, randomUUID } = await import('node:crypto')
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET
  if (!secret) throw new Error('Missing E2E session secret')
  const { email, userId } = await loginAsUser()
  await page.context().clearCookies()

  // Воспроизводим переход по выданной до смены правил ссылке без реальной отправки.
  async function followLink(identifier: string) {
    const token = randomUUID()
    const hash = createHash('sha256').update(token + secret).digest('hex')
    dbExec.registerCleanup('delete from "verificationToken" where identifier=$1 and token=$2', [identifier, hash])
    await dbExec('insert into "verificationToken" (identifier, token, expires) values ($1, $2, now() + interval \'5 minutes\')', [identifier, hash])
    await page.goto('/api/auth/callback/resend?' + new URLSearchParams({ email: identifier, token }))
  }

  const unknown = `e2e-${randomUUID()}@test.invalid`
  await followLink(unknown)
  await expect(page.getByTestId('auth-error-banner')).toContainText('зарегистрируйтесь через Telegram')
  expect(await dbExec('select id from "user" where contact_email=$1', [unknown])).toHaveLength(0)
  expect((await (await page.request.get('/api/auth/session')).json())?.user).toBeUndefined()

  const contact = `e2e-${randomUUID()}@test.invalid`
  await dbExec('update "user" set contact_email=$1 where id=$2', [contact, userId])
  dbExec.registerCleanup('delete from "verificationToken" where identifier=$1', [email])
  const { csrfToken } = await (await page.request.get('/api/auth/csrf')).json()
  await page.request.post('/api/auth/signin/resend', {
    form: { csrfToken, email }, headers: { 'X-Auth-Return-Redirect': '1' },
  })
  expect(await dbExec('select identifier from "verificationToken" where identifier=$1', [email])).toHaveLength(1)
  await followLink(email)
  await page.reload()
  const session = await (await page.request.get('/api/auth/session')).json()
  expect(session.user).toMatchObject({ id: userId, provider: 'email', contactEmail: contact })
})
