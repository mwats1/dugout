import { test } from 'node:test'
import assert from 'node:assert/strict'
import axe from 'axe-core'
import { browserPath, openExample, settled } from './browser-driver.ts'

test(
  'WCAG A and AA automated checks on the timeline, dark theme and room creation',
  {
    skip: !browserPath && 'No Chromium browser available',
    timeout: 25000,
  },
  async (t) => {
    const fixture = await openExample()
    t.after(() => fixture.close())
    const page = await fixture.open(1366, 780)
    await page.evaluate(axe.source)
    const issues: unknown[] = []
    async function check(screen: string) {
      await settled(page)
      const violations = await page.evaluate(async () => {
        const audit = (window as unknown as { axe: typeof axe }).axe
        const { violations } = await audit.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        })
        return violations.map((v) => [
          v.id,
          v.nodes.slice(0, 6).map((n) => [n.target, n.failureSummary]),
        ])
      })
      if (violations.length) issues.push({ screen, violations })
    }
    await check('timeline')
    await page.getByRole('button', { name: 'Dark theme' }).click()
    await check('night')
    await page.getByRole('button', { name: 'Light theme' }).click()
    await page.getByRole('button', { name: 'New room' }).click()
    await page.getByRole('button', { name: 'Codex' }).click()
    await check('create')
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.getByTitle('Inspect atlas inbox').click()
    await check('inbox')
    await page.getByRole('button', { name: 'Settings' }).click()
    await check('settings')
    await page.getByRole('button', { name: 'Room options' }).click()
    await check('room options')
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 390, height: 844 })
    await check('mobile')
    await page.getByRole('button', { name: 'Show rooms' }).click()
    await check('mobile navigation')
    assert.equal(issues.length, 0, JSON.stringify(issues, null, 2))
  },
)
