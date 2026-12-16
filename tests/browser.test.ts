import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serve } from '../src/server.ts'
import { localHost } from '../src/host/local.ts'
import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import { browserPath, openExample, settled } from './browser-driver.ts'
import { until } from './helpers.ts'

const browser = {
  skip: !browserPath && 'Set DUGOUT_BROWSER to a Chromium executable to run UI tests',
  timeout: 30000,
}
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const click = (p: Page, name: string) => button(p, name).click()

async function layout(page: Page) {
  await settled(page)
  const clipped = await page.evaluate(() => {
    const controls = [
      ...document.querySelectorAll(
        '.work,.topbar,.scroller,.composer,.toolbar,.lineup,.modal,.lab,.timeline,.rail',
      ),
    ]
    return controls.filter((el) => el.scrollWidth - el.clientWidth > 2).map((e) => e.className)
  })
  assert.deepEqual(clipped, [])
}

test(
  'model picker suggests unique names, respects edits and never starts a turn',
  browser,
  async (t) => {
    const fixture = await openExample()
    t.after(() => fixture.close())
    for (const mobile of [false, true]) {
      const page = await fixture.open(mobile ? 390 : 1280, mobile ? 844 : 720, mobile)
      if (mobile) await click(page, 'Show rooms')
      await click(page, 'New room')
      await page.getByLabel('Room name').fill('Models ' + mobile)
      await click(page, 'Codex')
      await click(page, 'Browse Codex models')
      await page.getByText('Spruce 2.0').waitFor()
      await layout(page)
      const filter = page.getByLabel('Filter models')
      await filter.fill('spruce')
      await filter.press('Enter')
      const handle = page.getByLabel('Handle', { exact: true })
      assert.equal(await handle.inputValue(), 'spruce')
      await click(page, 'Codex')
      await button(page, 'Browse Codex models').last().click()
      await page.getByText('Spruce 2.0').click()
      assert.equal(await handle.last().inputValue(), 'spruce-2')
      await handle.last().fill('echo')
      await button(page, 'Browse Codex models').last().click()
      await page.getByText('Reef 2.0').click()
      assert.equal(await handle.last().inputValue(), 'echo')
      await layout(page)
      await click(page, 'Create room')
      await page.getByRole('heading', { name: 'Models ' + mobile }).waitFor()
      const created = Array.from(fixture.app.engine.ledger.rooms.values()).find(
        (r) => r.name === 'Models ' + mobile,
      )!
      assert.deepEqual(
        created.seats.map((s) => s.model),
        ['gpt-2.0-spruce', 'gpt-2.0-reef'],
      )
      assert.equal(created.turns.length, 0)
      assert.deepEqual(fixture.errors, [])
    }
  },
)

for (const mobile of [false, true]) {
  test(
    'interactive practice handoff, selective routing and late join at ' + (mobile ? '390px' : '1280px'),
    browser,
    async (t) => {
      const fixture = await openExample()
      t.after(() => fixture.close())
      const page = await fixture.open(mobile ? 390 : 1280, mobile ? 844 : 720, mobile)
      const room = fixture.app.engine.snapshot().room!
      await layout(page)
      assert.equal(await page.locator('.scroller').evaluate((el) => el.scrollTop), 0)
      for (let i = 0; i < 5; i++) {
        await click(page, 'Shuffle')
        const n = (await page.locator('.lab .sr').innerText()).match(/\d/g)!
        assert.notEqual(n[0], n[1])
      }
      await click(page, 'Pause room')
      await click(page, 'Keep looping')
      await page.locator('.answered').waitFor()
      assert.equal(room.turns.length, 3)
      await click(page, 'Step')
      await page.getByText(/function nextQueue/).waitFor()
      assert.equal(room.turns.at(-1)?.handle, 'atlas')
      assert.ok(room.paused)
      await click(page, 'Step')
      await page.getByText(/The swap looks right/).waitFor()
      assert.equal(room.turns.at(-1)?.handle, 'moss')
      const editor = page.getByLabel('Write a message')
      await editor.fill('@moss What did you see?')
      await click(page, 'Send message')
      await until(() => room.messages.at(-1)?.body === '@moss What did you see?')
      assert.deepEqual(room.messages.at(-1)!.recipients, ['moss'])
      if (mobile) await click(page, 'Toggle lineup')
      await click(page, 'Add participant')
      await click(page, 'Practice agent')
      await page.getByLabel('Share earlier messages').selectOption('selected')
      await page.locator('.seed-list input').first().check()
      await page.getByText(/1 earlier message available/).waitFor()
      await layout(page)
      await click(page, 'Add to room')
      await page.getByTitle('Inspect kit inbox').click()
      await page.getByText(/Next background · 1/).waitFor()
      assert.deepEqual(room.seats.at(-1)?.seed, [1])
      assert.equal(room.turns.length, 5)
      await layout(page)
      if (mobile) await click(page, 'Close lineup')
      await click(page, 'Resume room')
      await page
        .getByRole('main')
        .getByText(/This turn received/)
        .waitFor()
      await page.reload()
      await page
        .getByRole('main')
        .getByText(/This turn received/)
        .waitFor()
      await layout(page)
      assert.deepEqual(fixture.errors, [])
    },
  )
}

test(
  'independent replies can be compared, edited and given back to an original seat',
  browser,
  async (t) => {
    const fixture = await openExample()
    t.after(() => fixture.close())
    const page = await fixture.open(1440, 900)
    const room = fixture.app.engine.snapshot().room!
    await click(page, 'Visibility · room')
    await page.getByText('Independent replies', { exact: false }).first().click()
    await page.getByLabel('Write a message').fill('Think independently')
    await click(page, 'Send message')
    await page.getByText(/Compare replies · 3\/3/).waitFor()
    await click(page, 'Visibility · room')
    await page
      .locator('.menu')
      .getByRole('button', { name: /^Direct/ })
      .click()
    await page.getByLabel('Write a message').fill('@atlas Unsent private note')
    await page.locator('.compare-link').click()
    await page.getByRole('dialog').getByText('Atlas', { exact: true }).click()
    await click(page, 'Draft comparison')
    const text = await page.getByLabel('Write a message').inputValue()
    assert.ok(text.includes('Nova') && text.includes('Moss') && !text.includes('Atlas'))
    assert.ok(!text.includes('Unsent private note'))
    await page.getByText('Previous draft saved').waitFor()
    await click(page, 'Recipients · Everyone')
    await page.locator('.menu').getByText('@nova', { exact: true }).click()
    await click(page, 'Done')
    await click(page, 'Send message')
    await until(() => room.turns.length === 7)
    assert.equal(room.turns.at(-1)?.handle, 'nova')
    assert.deepEqual(room.messages.at(-1)?.recipients, ['nova'])
    assert.equal(room.seats[0].session, 'practice-nova')
    await button(page, 'Visibility · direct').waitFor()
    assert.equal(await page.getByLabel('Write a message').inputValue(), '@atlas Unsent private note')
    await button(page, 'Recipients · @atlas').waitFor()
    await page.locator('.compare-link').click()
    await click(page, 'Follow up with Moss')
    await button(page, 'Recipients · @moss').waitFor()
    await button(page, 'Visibility · direct').waitFor()
    const draft = page.getByLabel('Write a message')
    assert.equal(await draft.inputValue(), '')
    await draft.fill('Try the two-track test.')
    await click(page, 'Send message')
    await until(() =>
      room.turns.some(
        (t) =>
          t.handle === 'moss' &&
          t.inbox.some((id) => room.messages[id - 1].body === 'Try the two-track test.'),
      ),
    )
    const follow = room.messages.find((m) => m.body === 'Try the two-track test.')!
    assert.deepEqual(follow.recipients, ['moss'])
    assert.equal(room.messages[follow.replyTo! - 1].from, 'moss')
    assert.equal(room.seats[1].session, 'practice-moss')
    await button(page, 'Recipients · @atlas').waitFor()
    await click(page, 'Dugout guide')
    await click(page, 'Fresh example')
    await page.locator('.compare-link').waitFor({ state: 'detached' })
    assert.equal(await page.getByLabel('Write a message').inputValue(), '')
    await button(page, 'Recipients · Everyone').waitFor()
    assert.deepEqual(fixture.errors, [])
  },
)

test(
  'a reply to a question addresses the asker and resolves the pending decision',
  browser,
  async (t) => {
    const fixture = await openExample()
    t.after(() => fixture.close())
    const page = await fixture.open(1280, 720)
    const room = fixture.app.engine.snapshot().room!
    await click(page, 'Pause room')
    const question = page.locator('#m4')
    await question.hover()
    await question.getByRole('button', { name: 'Reply', exact: true }).click()
    await button(page, 'Visibility · direct').waitFor()
    await page.getByLabel('Write a message').fill('One play only')
    await click(page, 'Send message')
    await question.getByText('Answered').waitFor()
    assert.equal(room.messages[3].answer, 5)
    assert.deepEqual(room.messages[4].recipients, ['atlas'])
    assert.deepEqual(fixture.errors, [])
  },
)

test(
  'create a practice room, choose two copies, persist a draft, then archive and restore',
  browser,
  async (t) => {
    const fixture = await openExample()
    t.after(() => fixture.close())
    const page = await fixture.open(1280, 720)
    await click(page, 'New room')
    await page.getByLabel('Room name').fill('Duplicate providers')
    await click(page, 'Codex')
    await click(page, 'Codex')
    assert.deepEqual(
      await page
        .getByLabel('Handle')
        .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value)),
      ['codex', 'codex-2'],
    )
    const action = await button(page, 'Create room').boundingBox()
    assert.ok(action && action.y + action.height < 720)
    await page.getByRole('dialog').getByRole('button', { name: 'Practice', exact: true }).click()
    await click(page, 'Practice agent')
    await click(page, 'Practice agent')
    await click(page, 'Create room')
    await page.getByRole('heading', { name: 'Duplicate providers' }).waitFor()
    const draft = page.getByLabel('Write a message')
    await draft.fill('Hold this thought')
    await page.reload()
    assert.equal(await draft.inputValue(), 'Hold this thought')
    await click(page, 'Room options')
    await click(page, 'Archive room')
    await page.getByRole('dialog').getByRole('button', { name: 'Archive room' }).click()
    await click(page, 'Restore')
    await button(page, 'Resume room').waitFor()
    assert.equal(await draft.inputValue(), 'Hold this thought')
    assert.deepEqual(fixture.errors, [])
  },
)

test(
  'standalone playground works from a file without a network and keeps the current tab across reloads',
  browser,
  async (t) => {
    const client = await chromium.launch({ executablePath: browserPath, headless: true })
    t.after(() => client.close())
    const page = await client.newPage({ offline: true, reducedMotion: 'reduce' })
    const unexpected: string[] = []
    page.on('request', (r) => {
      if (!r.url().startsWith('file:')) unexpected.push(r.url().slice(0, 100))
    })
    page.on('pageerror', (e) => unexpected.push(e.message))
    page.setDefaultTimeout(6000)
    await page.goto(pathToFileURL('artifacts/Dugout.html').href)
    await click(page, 'Pause room')
    await click(page, 'Stop after one')
    await click(page, 'Step')
    await page.getByText(/function nextQueue/).waitFor()
    await page.reload()
    await click(page, 'Step')
    await page.getByText(/The swap looks right/).waitFor()
    await click(page, 'Resume room')
    await click(page, 'Visibility · room')
    await page.getByText('Independent replies', { exact: false }).first().click()
    await page.getByLabel('Write a message').fill('Think independently')
    await click(page, 'Send message')
    await page.getByText(/Compare replies · 3\/3/).waitFor()
    await click(page, 'New room')
    assert.equal(await button(page, 'Live agents').count(), 0)
    await page.getByLabel('Room name').fill('Play it again')
    await click(page, 'Practice agent')
    await click(page, 'Create room')
    await page.getByRole('heading', { name: 'Play it again' }).waitFor()
    assert.deepEqual(unexpected, [])
  },
)

test(
  'workspace diff, manual routing and a real approval dialog work with an in-process fixture',
  browser,
  async (t) => {
    const fixture = await openExample({
      info: { name: 'local', providers: ['codex'], projects: [{ path: '/sample', git: true }] },
      async run(job, io) {
        io.ready(job.session || job.handle, '/sample')
        const approved = await io.permission('Allow sample operation?', 'Placeholder command')
        return approved ? 'Approved test' : 'Declined test'
      },
      async inspect() {
        return {
          cwd: '/sample',
          status: [' M index.ts', '?? plan.md'],
          diff: '-old\n+new',
          truncated: false,
          head: '123abc',
          branch: 'feature',
        }
      },
    })
    t.after(() => fixture.close())
    const page = await fixture.open(1280, 720)
    await click(page, 'New room')
    await page.getByLabel('Room name').fill('Local work')
    await click(page, 'Codex')
    await click(page, 'Codex')
    await page.getByLabel('Duties').last().fill('review')
    await click(page, 'Create room')
    await page.getByRole('heading', { name: 'Local work' }).waitFor()
    await click(page, 'Recipients · Everyone')
    await page.locator('.menu').getByText('@codex', { exact: true }).click()
    await click(page, 'Done')
    await page.getByLabel('Write a message').fill('@codex-2 is mentioned here as context.')
    await click(page, 'Send message')
    await click(page, 'Allow once')
    await page.getByText('Approved test').waitFor()
    assert.equal(fixture.app.engine.snapshot().room!.turns[0].handle, 'codex')
    await click(page, 'Room options')
    await click(page, 'View changes')
    await page.getByText('+new', { exact: true }).waitFor()
    await layout(page)
    await click(page, 'Draft review request')
    await button(page, 'Recipients · @codex-2').waitFor()
    assert.match(await page.getByLabel('Write a message').inputValue(), /123abc/)
    assert.deepEqual(fixture.errors, [])
  },
)

test(
  'live text streams without reloading the room transcript and vanishes on completion',
  browser,
  async (t) => {
    const start = Promise.withResolvers<(text: string) => void>()
    const finish = Promise.withResolvers<string>()
    const fixture = await openExample({
      info: { name: 'local', providers: ['codex'], projects: [{ path: '/sample', git: true }] },
      async run(job, io) {
        io.ready(job.handle, '/sample')
        io.signal.addEventListener('abort', () => finish.resolve('Stopped'))
        start.resolve(io.preview)
        return finish.promise
      },
    })
    t.after(() => fixture.close())
    const page = await fixture.open(1280, 720)
    let snapshots = 0
    page.on('request', (r) => {
      if (r.url().includes('/api/snapshot')) snapshots++
    })
    await click(page, 'New room')
    await page.getByLabel('Room name').fill('Stream')
    await click(page, 'Codex')
    await click(page, 'Create room')
    await page.getByRole('heading', { name: 'Stream', exact: true }).waitFor()
    await page.getByLabel('Write a message').fill('Start')
    await click(page, 'Send message')
    const preview = await start.promise
    preview('First response')
    await page.getByText('First response', { exact: true }).waitFor()
    // The first preview may have ridden along in the POST refresh. Let the
    // initial turn-start notification flush before measuring live-only changes.
    preview('First update')
    await page.getByText('First update', { exact: true }).waitFor()
    const baseline = snapshots
    for (let i = 1; i <= 4; i++) {
      preview('Stream chunk ' + i)
      await page.getByText('Stream chunk ' + i, { exact: true }).waitFor()
    }
    assert.equal(snapshots, baseline)
    finish.resolve('All done')
    await page.getByText('All done', { exact: true }).waitFor()
    assert.equal(await page.locator('.preview').count(), 0)
    assert.deepEqual(fixture.errors, [])
  },
)

test(
  'server restart rotates the private link and can reconnect in the original tab',
  browser,
  async () => {
    const home = await mkdtemp(join(tmpdir(), 'dugout-restart-'))
    const client = await chromium.launch({ headless: true, executablePath: browserPath })
    const local = localHost('local', home, [], {})
    let app: Awaited<ReturnType<typeof serve>> | undefined
    try {
      app = await serve({ home, local, port: 0 })
      const page = await client.newPage()
      page.setDefaultTimeout(6000)
      await page.goto(app.url + '/#' + app.token)
      await click(page, 'Pause room')
      await button(page, 'Resume room').waitFor()
      assert.equal(new URL(page.url()).hash, '')
      await page.getByLabel('Write a message').fill('Keep this draft')
      const port = Number(new URL(app.url).port)
      await app.close()
      app = undefined
      app = await serve({ home, local, port })
      await page.getByRole('heading', { name: 'Open your private link' }).waitFor()
      await page.goto(app.url + '/#' + app.token)
      await button(page, 'Resume room').waitFor()
      assert.equal(new URL(page.url()).hash, '')
      assert.equal(await page.getByLabel('Write a message').inputValue(), 'Keep this draft')
    } finally {
      await client.close()
      await app?.close()
      await rm(home, { recursive: true, force: true, maxRetries: 5 })
    }
  },
)

test(
  'a benched participant can return with an intact session and a corrected inbox',
  browser,
  async (t) => {
    const fixture = await openExample()
    t.after(() => fixture.close())
    const page = await fixture.open(1366, 800)
    await click(page, 'Pause room')
    await page.getByLabel('Write a message').fill('@moss Old plan')
    await click(page, 'Send message')
    await page.getByTitle('Inspect moss inbox').click()
    await click(page, 'Dismiss request 5')
    await page.locator('summary').filter({ hasText: 'Dismissed' }).click()
    await click(page, 'Restore request 5')
    await click(page, 'Settings')
    await click(page, 'Bench participant')
    await button(page, 'Return to lineup').waitFor()
    await page.getByLabel('Write a message').fill('For the active lineup')
    await click(page, 'Send message')
    await page.getByText('For the active lineup', { exact: true }).waitFor()
    const room = fixture.app.engine.snapshot().room!
    assert.deepEqual(room.messages.at(-1)?.recipients, ['nova', 'atlas'])
    await click(page, 'Return to lineup')
    await click(page, 'Resume')
    await click(page, 'Inbox')
    await click(page, 'Step @moss')
    await until(() => room.turns.at(-1)?.status === 'done')
    assert.equal(room.seats[1].session, 'practice-moss')
    assert.deepEqual(room.turns.at(-1)?.inbox, [5])
    assert.deepEqual(fixture.errors, [])
  },
)
