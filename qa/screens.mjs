import { browser, close, wait } from './browser.mjs'
import { launch } from '../server.mjs'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const server = launch({
  test: true,
  seed: {
    ...globalThis.patternModel.patches.Pad,
    lead: 12,
    instrument: 12,
    length: 8,
    p0: true,
    p4: true,
    p10: true,
    p14: true,
    p16: true,
    p19: true,
    p21: true,
    p23: true,
    p24: true,
    c0: 1,
    c1: -1,
    c2: -1,
    c3: -1,
    c4: 6,
    c5: -1,
    c6: 5,
    c7: -1,
    n64_0: 3,
    n67_4: 2,
    n69_6: 2,
    n71_8: 2,
    n67_12: 3,
  },
})
await once(server, 'listening')
try {
  for (const width of [1440, 375]) {
    const b = await browser(server.address().port, width, width === 375 ? 812 : 960)
    await wait(300)
    assert(
      await b.js(
        'document.documentElement.scrollWidth<=innerWidth && ready && loaded && activeHits().length>0 && state.c_0 && state.n64_0>0',
      ),
    )
    assert.deepEqual(b.errors, [])
    await b.shot('pattern-' + width)
    await b.click('#tab-synth')
    await b.click('#more')
    await b.mouse('mouseMoved',{x:1,y:1},0)
    await wait(150)
    const clip = await b.js(`(()=>{
      const r=$('panel').getBoundingClientRect()
      // Capturing beyond the viewport removes the scrollbar on desktop.
      const x=r.x+(r.x?innerWidth-document.documentElement.clientWidth:0)
      return {x,y:r.y+scrollY,width:r.width,height:r.height,scale:1}
    })()`)
    const {data} = await b.send('Page.captureScreenshot',{captureBeyondViewport:true,clip})
    writeFileSync('evidence/synth-'+width+'.png',Buffer.from(data,'base64'))
    assert.deepEqual(b.errors,[])
    await close()
  }
} finally {
  await close()
  server.close()
}
