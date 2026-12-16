import { mkdir } from 'node:fs/promises'
import { openExample, settled } from './browser-driver.ts'

const fixture = await openExample()
await mkdir('.scratch', { recursive: true })
try {
  for (const [name, width, height, touch] of [
    ['wide', 1440, 840, false],
    ['laptop', 1280, 720, false],
    ['tablet', 860, 1000, false],
    ['mobile', 390, 844, true],
    ['small', 320, 580, true],
  ] as const) {
    const page = await fixture.open(width, height, touch)
    const save = async (n: string) => {
      await settled(page)
      await page.screenshot({ path: '.scratch/' + n + '.png' })
    }
    await save(name)
    if (name === 'mobile') {
      await page.getByRole('button', { name: 'Show rooms' }).click()
      await page.getByRole('button', { name: 'New room' }).click()
      await page.getByRole('button', { name: 'Codex' }).click()
      await page.getByRole('button', { name: 'Browse Codex models' }).click()
      await page.getByText('Spruce 2.0').waitFor()
      await save('mobile-models')
    }
    if (name === 'wide') {
      await page.getByRole('button', { name: 'Dark theme' }).click()
      await save('dark')
      await page.getByRole('button', { name: 'Light theme' }).click()
      await page.getByTitle('Inspect moss inbox').click()
      await save('inbox')
      await page.getByRole('button', { name: 'New room' }).click()
      await page.getByRole('button', { name: 'Codex' }).click()
      await page.getByRole('button', { name: 'Claude Code' }).click()
      await save('create')
      await page.getByRole('button', { name: 'Browse Codex models' }).click()
      await page.getByText('Spruce 2.0').waitFor()
      await save('models')
    }
  }
  const page = await fixture.open(1440, 840)
  await page.getByRole('button', { name: 'Visibility · room' }).click()
  await page.getByText('Independent replies', { exact: false }).first().click()
  await page
    .getByLabel('Write a message')
    .fill('How would you fix the repeat without biasing the shuffle?')
  await page.getByRole('button', { name: 'Send message' }).click()
  await page.getByText(/Compare replies · 3\/3/).waitFor()
  await page.locator('.compare-link').click()
  await settled(page)
  await page.screenshot({ path: '.scratch/compare.png' })
  console.log(fixture.errors)
} finally {
  await fixture.close()
}
