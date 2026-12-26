import { test, expect } from './fixtures'
import { waitForHydration } from './helpers'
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

test('вкладка, открытая до входа, не стирает список книг', async ({ page, createTestBook }) => {
  const book = await createTestBook({ title: `E2E Stale Tab Book ${test.info().testId}` })
  const login = () => page.request.post('/api/test/session', { data: { email: TEST_EMAIL, name: TEST_NAME } })
  await login()
  const saved = await page.request.post('/api/signup', {
    data: { name: TEST_NAME, contacts: '@e2e_auth', selectedBookIds: [book.id] },
  })
  expect(saved.ok(), await saved.text()).toBe(true)

  await page.context().clearCookies()
  await page.goto('/')
  await waitForHydration(page)
  await expect(page.getByRole('button', { name: /войти/i })).toBeVisible()

  // Вход в другой вкладке, как по ссылке из письма. Когда она загружается,
  // next-auth сообщает о сессии остальным вкладкам сайта.
  await login()
  const newTab = await page.context().newPage()
  await newTab.goto('/')
  await expect(newTab.getByRole('button', { name: TEST_NAME })).toBeVisible()

  await expect(page.getByRole('button', { name: TEST_NAME })).toBeVisible()
  await expect(page.locator('article').filter({ hasText: book.title }).getByRole('button', { name: /в вашем списке/i })).toBeVisible()
  await expect(page.getByText('Расскажите о себе')).toHaveCount(0)
})
