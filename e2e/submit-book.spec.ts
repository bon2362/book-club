import { type Page, test, expect } from './fixtures'
import { waitForHydration } from './helpers'
import { epic, feature } from 'allure-js-commons'

const TEST_EMAIL = 'e2e-submit@test.invalid'
const TEST_NAME = 'E2E Submit User'
const ADMIN_EMAIL = 'e2e-submit-admin@test.invalid'

// Ждём гидрации React и закрываем ContactsForm, если появилась
async function waitAndCloseContactsForm(page: Page) {
  // AppProviders ставит data-hydrated на <html> через кадр после монтирования:
  // обработчики навешаны, эффект, открывающий форму контактов, успел отработать.
  await waitForHydration(page)
  const dialog = page.getByRole('dialog')
  if (await dialog.isVisible({ timeout: 1000 }).catch(() => false)) {
    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible({ timeout: 5000 })
  }
}

test.beforeEach(async () => {
  await epic('Каталог книг')
  await feature('Предложить книгу')
})

test.afterEach(async ({ page }) => {
  await page.request.delete('/api/test/session', {
    data: { email: TEST_EMAIL },
  })
  await page.request.delete('/api/test/session', {
    data: { email: ADMIN_EMAIL },
  })
})

// ─── Неавторизованный пользователь ────────────────────────────────────────────

test('неавторизованный: клик «Предложить книгу» открывает форму входа', async ({ page }) => {
  await page.goto('/')
  await page.waitForSelector('article, [aria-label="Предложить книгу"]', { timeout: 10000 }).catch(() => {})

  const btn = page.getByRole('button', { name: /предложить книгу/i }).first()
  await expect(btn).toBeVisible()
  await btn.click()

  // Должна открыться модалка авторизации, а не форма предложения
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('dialog').getByText(/войти|авторизац|вход/i).first()).toBeVisible()
  await expect(page.locator('#sb-title')).not.toBeVisible()
})

// ─── Открытие и закрытие формы ────────────────────────────────────────────────

// Открытие формы по кнопке + закрытие крестиком и кликом по оверлею.
// Порядок полей, плейсхолдеры, отсутствие «Темы», закрытие по Escape и вся
// валидация обязательных полей покрыты быстрым component-тестом
// components/nd/SubmitBookForm.test.tsx (jsdom) — здесь только то, что требует
// реального браузера: открытие из страницы и закрытие через оверлей.
test('авторизованный: форма открывается по кнопке и закрывается (крестик / оверлей)', async ({ page }) => {
  await page.request.post('/api/test/session', {
    data: { email: TEST_EMAIL, name: TEST_NAME },
  })
  await page.goto('/')
  await waitAndCloseContactsForm(page)

  const btn = page.getByRole('button', { name: /предложить книгу/i }).first()

  // Закрытие крестиком
  await btn.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.locator('#sb-title')).toBeVisible()
  await page.getByRole('button', { name: 'Закрыть', exact: true }).first().click()
  await expect(page.getByRole('dialog')).not.toBeVisible()

  // Закрытие кликом по оверлею (поведение, специфичное для браузера)
  await btn.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.mouse.click(5, 5)
  await expect(page.getByRole('dialog')).not.toBeVisible()
})

// ─── Успешная отправка ────────────────────────────────────────────────────────

// Реальная отправка из браузера (без мока fetch, как в component-тесте):
// заполнить обязательные + опциональные поля → подтверждение → «Закрыть».
// Покрывает прежние «подтверждение», «кнопка Закрыть в success» и
// «полностью заполненная заявка».
test('успешная отправка: полная заявка → подтверждение → закрытие', async ({ page, dbExec }) => {
  const sessionRes = await page.request.post('/api/test/session', {
    data: { email: TEST_EMAIL, name: TEST_NAME },
  })
  expect(sessionRes.ok()).toBeTruthy()
  const { userId } = await sessionRes.json()
  await dbExec('UPDATE "user" SET contacts = $1 WHERE id = $2', ['@e2e_submit', userId])
  await page.goto('/')
  await waitForHydration(page)

  const title = `Мастер и Маргарита ${Date.now()}`
  const recommendation = 'Почему стоит читать роман https://example.com/review'
  const btn = page.getByRole('button', { name: /предложить книгу/i }).first()
  await btn.click()
  await expect(page.locator('#sb-title')).toBeVisible()

  // Обязательные поля
  await page.fill('#sb-title', title)
  await page.fill('#sb-author', 'Михаил Булгаков')
  await page.fill('#sb-why-read', 'Классика русской литературы, фантастика и сатира')

  // Опциональные поля
  await page.fill('#sb-pages', '480')
  await page.fill('#sb-published-date', '1967')
  await page.fill('#sb-description', 'Роман о визите дьявола в Москву 1930-х годов')
  await page.getByLabel('Ссылка на рекомендацию').fill(recommendation)

  const form = page.getByRole('dialog', { name: 'Предложить книгу' })
  await form.getByRole('button', { name: 'Отправить заявку' }).click()

  // Подтверждение
  await expect(page.getByText('Заявка принята!')).toBeVisible({ timeout: 10000 })
  await expect(page.getByText(/рассмотрим/i)).toBeVisible()

  // Кнопка «Закрыть» в success-стейте закрывает диалог
  await form.getByRole('button', { name: 'Закрыть', exact: true }).filter({ hasText: 'Закрыть' }).click()
  await expect(form).not.toBeVisible()

  const adminSession = await page.request.post('/api/test/session', {
    data: { email: ADMIN_EMAIL, name: 'E2E Submit Admin', isAdmin: true },
  })
  expect(adminSession.ok()).toBeTruthy()
  await page.goto('/admin?tab=submissions')
  const row = page.getByRole('row').filter({ hasText: title })
  await row.click()
  const recommendationField = page.getByLabel('Ссылка на рекомендацию')
  await expect(recommendationField).toHaveValue(recommendation)
  const edited = 'Обновлённая рекомендация https://example.com/review'
  await recommendationField.fill(edited)
  const save = page.getByRole('button', { name: 'Сохранить', exact: true })
  const [saved] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'PATCH'
      && new URL(response.url()).pathname.startsWith('/api/admin/submissions/')),
    save.click(),
  ])
  expect(saved.ok()).toBeTruthy()
  await expect(save).not.toBeVisible()

  await page.reload()
  await row.click()
  await expect(recommendationField).toHaveValue(edited)
})

test('одобрение заявки автоматически записывает автора на предложенную книгу', async ({ page, createTestBook, dbExec, auditCleanup }) => {
  test.setTimeout(120_000)
  const unique = Date.now()
  const title = `E2E Auto Signup ${unique}`
  const userEmail = `e2e-submit-auto-${unique}@test.invalid`
  const userName = `E2E Submit Auto ${unique}`

  const existingBook = await createTestBook()
  dbExec.registerCleanup('DELETE FROM books WHERE title = $1 AND source = $2', [title, 'submission'])

  try {
    const userSession = await page.request.post('/api/test/session', {
      data: { email: userEmail, name: userName },
    })
    auditCleanup.trackUser((await userSession.json()).userId)
    const seedRes = await page.request.post('/api/test/signup', {
      data: { email: userEmail, name: userName, contacts: '', selectedBookIds: [existingBook.id] },
    })
    expect(seedRes.ok()).toBeTruthy()

    const submitRes = await page.request.post('/api/submissions', {
      data: {
        title,
        author: 'E2E Автор',
        whyRead: 'Проверяем автозапись автора заявки после одобрения',
        recommendationLink: 'Комментарий эксперта https://example.com/review',
      },
    })
    expect(submitRes.ok()).toBeTruthy()
    const submitData = await submitRes.json()

    const adminSession = await page.request.post('/api/test/session', {
      data: { email: ADMIN_EMAIL, name: 'E2E Submit Admin', isAdmin: true },
    })
    auditCleanup.trackUser((await adminSession.json()).userId)
    const approveRes = await page.request.patch(`/api/admin/submissions/${submitData.data.id}`, {
      data: { status: 'approved' },
    })
    expect(approveRes.ok()).toBeTruthy()

    await page.request.post('/api/test/session', {
      data: { email: userEmail, name: userName },
    })
    await page.goto('/')
    await waitAndCloseContactsForm(page)

    const book = page.locator('article').filter({ hasText: title })
    await expect(book.getByRole('button', { name: /в вашем списке/i })).toBeVisible({ timeout: 10000 })

    await page.reload()
    await waitForHydration(page)
    await expect(book.getByRole('button', { name: /в вашем списке/i })).toBeVisible({ timeout: 10000 })
    await expect(book.getByRole('link', { name: 'Комментарий эксперта' }))
      .toHaveAttribute('href', 'https://example.com/review')

    const userState = await (await page.request.get(`/api/test/user?email=${encodeURIComponent(userEmail)}`)).json()
    expect(userState.signupBooks).toContain(title)
    const priorities = await (await page.request.get('/api/priorities')).json()
    expect(priorities.map((row: { bookName: string; rank: number }) => [row.bookName, row.rank]))
      .toEqual([[existingBook.title, 1], [title, 2]])
    const publishedBook = priorities.find((row: { bookName: string }) => row.bookName === title)
    expect(publishedBook).toBeTruthy()
    // A stale tab can save the old list after the approval completed.
    expect((await page.request.put('/api/priorities', {
      data: { bookIds: [existingBook.id] },
    })).ok()).toBeTruthy()
    const afterStaleSave = await (await page.request.get('/api/priorities')).json()
    expect(afterStaleSave.map((row: { bookName: string; rank: number }) => [row.bookName, row.rank]))
      .toEqual([[existingBook.title, 1], [title, 2]])
    expect((await page.request.put('/api/priorities', {
      data: { bookIds: [publishedBook.bookId, existingBook.id] },
    })).ok()).toBeTruthy()

    // Editing an already approved submission must preserve a manual order.
    await page.goto('about:blank')
    await page.request.post('/api/test/session', {
      data: { email: ADMIN_EMAIL, name: 'E2E Submit Admin', isAdmin: true },
    })
    expect((await page.request.patch(`/api/admin/submissions/${submitData.data.id}`, {
      data: { whyRead: 'Обновлённое описание' },
    })).ok()).toBeTruthy()
    await page.request.post('/api/test/session', { data: { email: userEmail, name: userName } })
    const reordered = await (await page.request.get('/api/priorities')).json()
    expect(reordered.map((row: { bookName: string; rank: number }) => [row.bookName, row.rank]))
      .toEqual([[title, 1], [existingBook.title, 2]])

    // A book already marked as reading must not be put back in the wishlist.
    expect((await page.request.patch(`/api/signup-books/${publishedBook.bookId}/status`, {
      data: { status: 'reading' },
    })).ok()).toBeTruthy()
    await page.request.post('/api/test/session', {
      data: { email: ADMIN_EMAIL, name: 'E2E Submit Admin', isAdmin: true },
    })
    expect((await page.request.patch(`/api/admin/submissions/${submitData.data.id}`, {
      data: { whyRead: 'Ещё одно изменение' },
    })).ok()).toBeTruthy()
    await page.request.post('/api/test/session', { data: { email: userEmail, name: userName } })
    await page.goto('/')
    await page.reload()
    const afterReading = await (await page.request.get('/api/priorities')).json()
    expect(afterReading.map((row: { bookName: string }) => row.bookName)).toEqual([existingBook.title])
    const afterReadingState = await (await page.request.get(`/api/test/user?email=${encodeURIComponent(userEmail)}`)).json()
    expect(afterReadingState.signups).toContainEqual({ bookId: publishedBook.bookId, personalStatus: 'reading' })
  } finally {
    await page.request.delete('/api/test/session', {
      data: { email: userEmail },
    }).catch(() => {})
  }
})
// «кнопка Закрыть в success» и «полностью заполненная заявка» объединены
// в тест «успешная отправка: полная заявка → подтверждение → закрытие» выше.
