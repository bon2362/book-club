import { test, expect } from './fixtures'
import { waitForHydration } from './helpers'
import { epic, feature } from 'allure-js-commons'

test.beforeEach(async () => {
  await epic('UI')
  await feature('Состояния интерфейса')
})

test.describe('Matching strip layout', () => {
  test('on mobile the strip fits the viewport, hides close and stays between header and intro', async ({
    page,
    createMatchingSession,
    loginAsUser,
  }) => {
    await createMatchingSession()
    await loginAsUser()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')

    const strip = page.locator('.nd-matching-strip')
    const close = strip.getByRole('button', { name: 'Скрыть полосу матчинга' })
    const cta = strip.getByRole('link', { name: /перейти в матчинг/i })
    const intro = page.getByRole('region', { name: 'Читательские круги' })
    const [headerBox, stripBox, ctaBox, introBox] = await Promise.all([
      page.locator('header').first().boundingBox(),
      strip.boundingBox(),
      cta.boundingBox(),
      intro.boundingBox(),
    ])

    expect(headerBox).not.toBeNull()
    expect(stripBox).not.toBeNull()
    expect(ctaBox).not.toBeNull()
    expect(introBox).not.toBeNull()
    await expect(close).toHaveCount(0)
    expect(ctaBox!.height).toBeGreaterThanOrEqual(44)
    expect(stripBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height - 1)
    expect(stripBox!.y + stripBox!.height).toBeLessThanOrEqual(introBox!.y + 1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  })
})

test('read results shortcut keeps catalog filters and counts matching books', async ({
  page,
  createTestBook,
  dbExec,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const author = `E2E Read Author ${Date.now()}`
  const query = 'Архив'
  const topic = 'Государство'
  const matchingBook = await createTestBook({ title: `${query} — нужная книга`, author, tags: [topic] })
  const otherTopic = await createTestBook({ title: `${query} — другая тема`, author, tags: ['Демократия'] })
  const otherTitle = await createTestBook({ title: 'Летопись — другое название', author, tags: [topic] })
  const otherAuthor = await createTestBook({ title: `${query} — другой автор`, author: 'Другой автор', tags: [topic] })

  await dbExec(
    'update books set reading_status = $1 where id in ($2, $3, $4, $5)',
    ['read', matchingBook.id, otherTopic.id, otherTitle.id, otherAuthor.id],
  )

  await page.goto('/')
  await waitForHydration(page)
  const search = page.getByPlaceholder('Поиск по названию или автору…')
  const authorFilter = page.locator('.filters-select-author')
  const topicFilter = page.locator('.filters-select-tag')
  const shortcut = page.getByRole('button', { name: /^Показать прочитанные/ })
  await authorFilter.selectOption(author)
  await topicFilter.selectOption(topic)
  await search.fill('Нет совпадений')
  await expect(page.getByText('Ничего не найдено')).toBeVisible()
  await expect(shortcut).toHaveCount(0)

  await search.fill(query)
  await expect(shortcut).toHaveText('Показать прочитанные (1)')
  const box = (await shortcut.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
  await shortcut.click()

  const mobileCatalog = page.getByTestId('catalog-mobile')
  await expect(mobileCatalog.getByRole('heading', { name: matchingBook.title })).toBeVisible()
  await expect(mobileCatalog.getByTestId('book-card-mobile')).toHaveCount(1)
  await expect(authorFilter).toHaveValue(author)
  await expect(topicFilter).toHaveValue(topic)
  await expect(search).toHaveValue(query)

  await page.reload()
  await expect(page.getByRole('button', { name: '✓ Прочитанные' })).toBeVisible()
})

test.describe('Home submit book CTA layout', () => {
  test('submit book button is compact on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await waitForHydration(page)

    // На мобильном видим именно мобильный каталог (десктоп-дерево скрыто
    // media-query, но присутствует в DOM) — скоупим на видимый контейнер.
    const box = await page.getByTestId('catalog-mobile').getByTestId('submit-book-card').boundingBox()
    expect(box).not.toBeNull()
    expect(box!.height).toBeLessThanOrEqual(96)
  })

  test('book search input uses iOS-safe font size on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await waitForHydration(page)

    const fontSize = await page.getByPlaceholder('Поиск по названию или автору…').evaluate((element) => (
      Number.parseFloat(window.getComputedStyle(element).fontSize)
    ))

    // iOS Safari auto-zooms focused form controls below 16px.
    expect(fontSize).toBeGreaterThanOrEqual(16)
  })

  test('submitted-by-member badge does not create horizontal overflow on mobile tap', async ({
    page,
    createTestBook,
    dbExec,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const book = await createTestBook({
      title: `UI Submitted ${Date.now()}`,
      author: 'Layout Author',
      description: 'A submitted book used to prove the source badge stays inside the mobile viewport.',
    })
    // Тег и статус «сейчас читаем» сдвигают бейдж в правую часть строки —
    // именно в этой позиции подсказка раньше уезжала за край экрана.
    await dbExec(
      'update books set source = $1, tags = $2::jsonb, reading_status = $3 where id = $4',
      ['submission', JSON.stringify(['Путинизм']), 'reading', book.id],
    )

    await page.goto('/')
    await waitForHydration(page)
    await page.getByPlaceholder('Поиск по названию или автору…').fill(book.title)
    await expect(page.getByRole('heading', { name: book.title })).toBeVisible()

    const submittedBadge = page.getByTestId('catalog-mobile').locator('[aria-label="Эта книга предложена участни:цей клуба"]')
    const badgeBox = await submittedBadge.boundingBox()
    expect(badgeBox).not.toBeNull()
    // Страховка от «зелёного по случайности»: если бейдж окажется у левого
    // края, тест перестанет проверять переполнение.
    expect(badgeBox!.x).toBeGreaterThan(page.viewportSize()!.width / 2)
    await submittedBadge.click()

    const tooltip = page.getByTestId('catalog-mobile').getByTestId('submitted-book-tooltip')
    await expect(tooltip).toBeVisible()
    await submittedBadge.click()
    await expect(tooltip).toBeVisible()

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)

    const tooltipBox = await tooltip.boundingBox()
    const viewport = page.viewportSize()!
    expect(tooltipBox).not.toBeNull()
    expect(tooltipBox!.x).toBeGreaterThanOrEqual(0)
    expect(tooltipBox!.x + tooltipBox!.width).toBeLessThanOrEqual(viewport.width)
  })
})

test.describe('BookCardMobile: responsive layout', () => {
  test('на мобильном (390×800) каталог-мобайл виден, каталог-десктоп и переключатель вида скрыты', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto('/')
    await waitForHydration(page)

    // catalog-mobile виден: boundingBox не null и в области просмотра
    const mobileBox = await page.getByTestId('catalog-mobile').boundingBox()
    expect(mobileBox).not.toBeNull()
    expect(mobileBox!.height).toBeGreaterThan(0)

    // catalog-desktop скрыт: display none → boundingBox null
    const desktopBox = await page.getByTestId('catalog-desktop').boundingBox()
    expect(desktopBox).toBeNull()

    // filters-view-toggle скрыт
    const toggleBox = await page.locator('.filters-view-toggle').boundingBox()
    expect(toggleBox).toBeNull()

    // В мобильном каталоге присутствует хотя бы одна мобильная карточка
    const cards = page.getByTestId('book-card-mobile')
    expect(await cards.count()).toBeGreaterThan(0)
  })

  test('на десктопе (1280×900) каталог-десктоп виден, каталог-мобайл скрыт', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/')
    await waitForHydration(page)

    // catalog-desktop виден
    const desktopBox = await page.getByTestId('catalog-desktop').boundingBox()
    expect(desktopBox).not.toBeNull()
    expect(desktopBox!.height).toBeGreaterThan(0)

    // catalog-mobile скрыт: display none → boundingBox null
    const mobileBox = await page.getByTestId('catalog-mobile').boundingBox()
    expect(mobileBox).toBeNull()

    // переключатель вида виден на десктопе
    const toggleBox = await page.locator('.filters-view-toggle').boundingBox()
    expect(toggleBox).not.toBeNull()
  })
})
