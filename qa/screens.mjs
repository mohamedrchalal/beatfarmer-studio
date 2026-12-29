import { browser, close, wait } from './browser.mjs'
import { launch } from '../server.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const server = launch({
  test: true,
  seed: {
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
    await close()
  }
} finally {
  await close()
  server.close()
}
