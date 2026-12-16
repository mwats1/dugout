import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright-core'
import { serve } from '../src/server.ts'
import type { Runner } from '../src/runner.ts'

export const browserPath = [
  process.env.DUGOUT_BROWSER,
  chromium.executablePath(),
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium-browser',
].find((path) => path && existsSync(path))

export async function openExample(runner?: Runner) {
  const home = await mkdtemp(join(tmpdir(), 'dugout-ui-'))
  const local: Runner = runner ?? {
    info: {
      name: 'local',
      providers: ['codex', 'claude', 'agy'],
      projects: [{ path: '/sample/project', git: true, branch: 'main' }],
    },
    models: async () => [
      { id: 'example-1', label: 'Example One' },
      { id: 'gpt-2.0-spruce', label: 'Spruce 2.0' },
      { id: 'gpt-2.0-reef', label: 'Reef 2.0' },
    ],
    run: async () => {
      throw new Error('Only practice turns are allowed.')
    },
  }
  const app = await serve({ home, local, port: 0 })
  const example = app.engine.snapshot().room!.id
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  const errors: string[] = []
  async function open(width: number, height: number, touch = false) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
      reducedMotion: 'reduce',
      locale: 'en-US',
    })
    page.setDefaultTimeout(4000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    await page.goto(app.url + '/?room=' + example + '#' + app.token)
    await page.getByRole('heading', { name: 'Smarter shuffle' }).waitFor()
    await settled(page)
    return page
  }
  return {
    open,
    app,
    errors,
    close: async () => {
      await browser.close()
      await app.close()
      await rm(home, { recursive: true, force: true })
    },
  }
}
export async function settled(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
}
