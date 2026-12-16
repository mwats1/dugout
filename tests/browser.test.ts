import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import { browserPath, openExample, settled } from './browser-driver.ts'
import { until } from './helpers.ts'

const browser={skip:!browserPath && 'Set DUGOUT_BROWSER to a Chromium executable to run UI tests',timeout:30000}
const button=(p:Page,name:string)=>p.getByRole('button',{name,exact:true})
const click=(p:Page,name:string)=>button(p,name).click()

async function layout(page:Page) {
  await settled(page)
  const clipped=await page.evaluate(()=>{
    const controls=[...document.querySelectorAll('.work,.topbar,.scroller,.composer,.toolbar,.lineup,.modal,.lab,.timeline,.rail')]
    return controls.filter(el=>el.scrollWidth-el.clientWidth>2).map(e=>e.className)
  })
  assert.deepEqual(clipped,[])
}

for(const mobile of [false,true]) {
  test('interactive practice handoff, selective routing and late join at '+(mobile?'390px':'1280px'),browser,async t=>{
    const fixture=await openExample()
    t.after(()=>fixture.close())
    const page=await fixture.open(mobile?390:1280,mobile?844:720,mobile)
    const room=fixture.app.engine.snapshot().room!
    await layout(page)
    assert.equal(await page.locator('.scroller').evaluate(el=>el.scrollTop),0)
    for(let i=0;i<5;i++){
      await click(page,'Shuffle')
      const n=(await page.locator('.lab .sr').innerText()).match(/\d/g)!
      assert.notEqual(n[0],n[1])
    }
    await click(page,'Pause room')
    await click(page,'Keep looping')
    await page.locator('.answered').waitFor()
    assert.equal(room.turns.length,3)
    await click(page,'Step')
    await page.getByText(/function nextQueue/).waitFor()
    assert.equal(room.turns.at(-1)?.handle,'atlas')
    assert.ok(room.paused)
    await click(page,'Step')
    await page.getByText(/The swap looks right/).waitFor()
    assert.equal(room.turns.at(-1)?.handle,'moss')
    const editor=page.getByLabel('Write a message')
    await editor.fill('@moss What did you see?')
    await click(page,'Send message')
    await until(()=>room.messages.at(-1)?.body==='@moss What did you see?')
    assert.deepEqual(room.messages.at(-1)!.recipients,['moss'])
    if(mobile) await click(page,'Toggle lineup')
    await click(page,'Add participant')
    await click(page,'Practice agent')
    await page.getByLabel('Share earlier messages').selectOption('selected')
    await page.locator('.seed-list input').first().check()
    await page.getByText(/1 earlier message available/).waitFor()
    await layout(page)
    await click(page,'Add to room')
    await click(page,'Inspect kit inbox')
    await page.getByText(/Next background · 1/).waitFor()
    assert.deepEqual(room.seats.at(-1)?.seed,[1])
    assert.equal(room.turns.length,5)
    await layout(page)
    if(mobile) await click(page,'Close lineup')
    await click(page,'Resume room')
    await page.getByRole('main').getByText(/This turn received/).waitFor()
    await page.reload()
    await page.getByRole('main').getByText(/This turn received/).waitFor()
    await layout(page)
    assert.deepEqual(fixture.errors,[])
  })
}

test('independent replies can be compared, edited and given back to an original seat',browser,async t=>{
  const fixture=await openExample()
  t.after(()=>fixture.close())
  const page=await fixture.open(1440,900)
  const room=fixture.app.engine.snapshot().room!
  await click(page,'Visibility · room')
  await page.getByText('Independent replies',{exact:false}).first().click()
  await page.getByLabel('Write a message').fill('Think independently')
  await click(page,'Send message')
  await page.getByText(/Compare replies · 3\/3/).waitFor()
  await page.locator('.compare-link').click()
  await page.getByRole('dialog').getByText('Atlas',{exact:true}).click()
  await click(page,'Draft comparison')
  const text=await page.getByLabel('Write a message').inputValue()
  assert.ok(text.includes('Nova')&&text.includes('Moss')&&!text.includes('Atlas'))
  await click(page,'Recipients · Everyone')
  await page.locator('.menu').getByText('@nova',{exact:true}).click()
  await click(page,'Done')
  await click(page,'Send message')
  await until(()=>room.turns.length===7)
  assert.equal(room.turns.at(-1)?.handle,'nova')
  assert.deepEqual(room.messages.at(-1)?.recipients,['nova'])
  assert.equal(room.seats[0].session,'practice-nova')
  assert.deepEqual(fixture.errors,[])
})

test('create a practice room, choose two copies, persist a draft, then archive and restore',browser,async t=>{
  const fixture=await openExample()
  t.after(()=>fixture.close())
  const page=await fixture.open(1280,720)
  await click(page,'New room')
  await page.getByLabel('Room name').fill('Duplicate providers')
  await click(page,'Codex')
  await click(page,'Codex')
  assert.deepEqual(await page.getByLabel('Handle').evaluateAll(els=>els.map(e=>(e as HTMLInputElement).value)),['codex','codex-2'])
  const action=await button(page,'Create room').boundingBox()
  assert.ok(action&&action.y+action.height<720)
  await page.getByRole('dialog').getByRole('button',{name:'Practice',exact:true}).click()
  await click(page,'Practice agent')
  await click(page,'Practice agent')
  await click(page,'Create room')
  await page.getByRole('heading',{name:'Duplicate providers'}).waitFor()
  const draft=page.getByLabel('Write a message')
  await draft.fill('Hold this thought')
  await page.reload()
  assert.equal(await draft.inputValue(),'Hold this thought')
  await click(page,'Room options')
  await click(page,'Archive room')
  await page.getByRole('dialog').getByRole('button',{name:'Archive room'}).click()
  await click(page,'Restore')
  await button(page,'Resume room').waitFor()
  assert.equal(await draft.inputValue(),'Hold this thought')
  assert.deepEqual(fixture.errors,[])
})
