import { test, expect } from './fixtures'

const url = '/prototypes/reading-circles.html'

test('Вступление к кругам открывается по общей ссылке и ведёт к макетам', async ({ page }) => {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 820 })
    await page.goto(url)
    const pitch = page.locator('.pitch')
    for (let slide = 1; slide <= 4; slide++) {
      await expect(pitch.locator('.pitch-top')).toContainText(slide + ' / 4')
      const box = await pitch.boundingBox()
      expect(box!.x).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width).toBeLessThanOrEqual(width)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      if (slide < 4) await pitch.getByText('Дальше', { exact: false }).click()
    }
    await pitch.getByRole('button', { name: 'Собрать круг' }).click()
    await expect(pitch).toContainText('Круг собран!')
    await pitch.getByRole('link', { name: /Открыть прототип/ }).click()
    await expect(page.locator('#who')).toBeVisible()
    await page.goBack()
    await expect(pitch).toContainText('Двое готовы')
    if (width === 375) await page.getByRole('button', { name: /Все макеты/ }).click()
    await page.getByRole('button', { name: 'Коротко о решении' }).click()
    await expect(page).toHaveURL(/#0$/)
    await expect(page.locator('#main')).toContainText('Путь читателя')
    await page.goto(url + '#6')
    await expect(page.locator('#main h2')).toHaveText('Старые ответы не считаются')
  }
})
