import { test, expect } from './fixtures'
import { waitForHydration } from './helpers'

test.setTimeout(120_000)

test('после закрытия сессии книга удаляется из личного списка и не возвращается после перезагрузки', async ({ matchingBooksFixture, openMatchingPage }) => {
  const { session, books, participantA, admin } = matchingBooksFixture
  const state = await participantA.request.get(`/api/matching/state?session=${session.id}`)
  const { session: current } = await state.json()
  const closed = await admin.request.post(`/api/admin/matching/sessions/${session.id}/book-admin-actions`, {
    data: { action: 'closeSession', expectedStateVersion: current.stateVersion },
  })
  expect(closed.ok(), await closed.text()).toBeTruthy()

  const page = await openMatchingPage(participantA)
  await page.goto('/')
  await waitForHydration(page)
  await page.getByRole('button', { name: participantA.name }).click()
  const dialog = page.getByRole('dialog')
  const row = dialog.locator(`[data-book-id="${books[0].id}"]`)
  await expect(row).toBeVisible()
  const saved = page.waitForResponse(response => response.url().endsWith('/api/signup') && response.request().method() === 'POST')
  await row.getByTitle('Отписаться').click()
  expect((await saved).ok()).toBeTruthy()
  await expect(row).toHaveCount(0)
  await page.reload()
  await waitForHydration(page)
  await page.getByRole('button', { name: participantA.name }).click()
  await expect(page.getByRole('dialog').locator(`[data-book-id="${books[0].id}"]`)).toHaveCount(0)
  await expect(page.getByRole('dialog').locator(`[data-book-id="${books[1].id}"]`)).toBeVisible()
})

test('при ошибке удаления книга возвращается на прежнее место с номером', async ({ matchingBooksFixture, openMatchingPage }) => {
  const { books, participantA } = matchingBooksFixture
  const page = await openMatchingPage(participantA)
  await page.goto('/')
  await waitForHydration(page)
  await page.getByRole('button', { name: participantA.name }).click()
  const dialog = page.getByRole('dialog')
  const rows = dialog.getByTestId('priority-book-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toHaveAttribute('data-book-id', books[0].id)
  await expect(rows.first()).toContainText('🏆')
  await page.route('**/api/signup', route => route.fulfill({ status: 500, json: { error: 'test' } }))
  await rows.first().getByTitle('Отписаться').click()
  await expect(page.getByText('Не удалось убрать книгу')).toBeVisible()
  await expect(rows.first()).toHaveAttribute('data-book-id', books[0].id)
  await expect(rows.first()).toContainText('🏆')
  await expect(rows.nth(1)).toHaveAttribute('data-book-id', books[1].id)
})
