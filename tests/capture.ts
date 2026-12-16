import { mkdir } from 'node:fs/promises'
import { openExample, settled } from './browser-driver.ts'

const fixture=await openExample()
await mkdir('.scratch',{recursive:true})
try {
  for (const [name,width,height,touch] of [
    ['wide',1440,920,false],['laptop',1280,720,false],['tablet',860,1000,false],['mobile',390,844,true],['small',320,580,true],
  ] as const) {
    const page=await fixture.open(width,height,touch)
    const save=async (n:string)=>{
      await settled(page)
      await page.screenshot({path:'.scratch/'+n+'.png'})
    }
    await save(name)
    if(name==='wide'){
      await page.getByRole('button',{name:'Dark theme'}).click()
      await save('dark')
      await page.getByRole('button',{name:'Light theme'}).click()
      await page.getByRole('button',{name:'Inspect moss inbox'}).click()
      await save('inbox')
      await page.getByRole('button',{name:'New room'}).click()
      await page.getByRole('button',{name:'Codex'}).click()
      await page.getByRole('button',{name:'Claude Code'}).click()
      await save('create')
    }
  }
  console.log(fixture.errors)
}finally{await fixture.close()}
