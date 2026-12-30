import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const clients = []
function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
      .filter(Boolean)
      .map((root) => resolve(root, 'Google/Chrome/Application/chrome.exe')),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ]
  const exe = candidates.find((path) => path && existsSync(path))
  if (!exe) throw Error('Install Chrome or Chromium or set CHROME_PATH to its executable.')
  return exe
}
export async function close() {
  while (clients.length) {
    const { dir, p, ws } = clients.pop()
    if (ws?.readyState === 1) ws.send(JSON.stringify({ id: 99999, method: 'Browser.close' }))
    for (let i = 0; i < 40 && p.pid && p.exitCode === null && p.signalCode === null; i++)
      await wait(100)
    if (p.exitCode === null && p.signalCode === null && p.pid) {
      p.kill()
      await new Promise((resolve) => p.once('close', resolve))
    }
    ws?.close()
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 })
    } catch {
      console.error('Could not remove a temporary Chrome profile under evidence/')
      process.exitCode = 1
    }
  }
}
export async function browser(port, width, height, hash = '', { lessons = false } = {}) {
  const chrome = findChrome()
  mkdirSync('evidence', { recursive: true })
  const dir = mkdtempSync(resolve('evidence/profile-'))
  const p = spawn(
    chrome,
    [
      '--headless=new',
      '--disable-background-networking',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-sync',
      '--disable-extensions',
      '--mute-audio',
      '--remote-debugging-port=0',
      '--user-data-dir=' + dir,
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: true },
  )
  const client = { dir, p }
  clients.push(client)
  let failed = false
  p.on('error', () => {
    failed = true
  })
  let page
  for (let i = 0; i < 120 && !page && !failed && p.exitCode === null; i++) {
    await wait(100)
    try {
      const debug = Number(readFileSync(dir + '/DevToolsActivePort', 'utf8').split('\n')[0])
      page = (await (await fetch('http://127.0.0.1:' + debug + '/json/list')).json()).find(
        (x) => x.type === 'page',
      )
    } catch {}
  }
  if (!page) throw Error('Chrome did not start. Check CHROME_PATH.')
  const ws = (client.ws = new WebSocket(page.webSocketDebuggerUrl))
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = () => reject(Error('Chrome connection failed'))
  })
  const requests = new Map(),
    errors = [],
    posts = []
  let id = 0,
    reloading = false
  ws.onmessage = (e) => {
    const { id, method, params, result, error } = JSON.parse(e.data)
    if (id && requests.has(id)) {
      const [resolve, reject] = requests.get(id)
      requests.delete(id)
      error ? reject(Error(error.message)) : resolve(result)
    }
    if (method === 'Runtime.exceptionThrown')
      errors.push(params.exceptionDetails.exception?.description)
    // A reload cuts off whatever the old page was still asking for.
    if (method === 'Network.loadingFailed' && !(reloading && params.canceled)) errors.push(params.errorText)
    if (
      method === 'Network.responseReceived' &&
      params.response.status >= 400 &&
      params.response.status !== 409
    )
      errors.push([params.response.url, params.response.status])
    if (method === 'Network.requestWillBeSent' && params.request.method === 'POST')
      posts.push(params.request.url)
  }
  ws.onclose = () => {
    for (const [, reject] of requests.values()) reject(Error('Chrome disconnected'))
    requests.clear()
  }
  const send = (method, params = {}) =>
    new Promise((r, j) => {
      requests.set(++id, [r, j])
      ws.send(JSON.stringify({ method, params, id }))
    })
  for (const method of ['Runtime.enable', 'Page.enable', 'Network.enable']) await send(method)
  // The lessons have a suite of their own. Everywhere else they would sit on top of what is tested.
  if (!lessons)
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try{localStorage.setItem('beatfarmer.lessons','{"done":["first"],"off":true}')}catch{}`,
    })
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 600,
  })
  if (width < 600) {
    await send('Emulation.setTouchEmulationEnabled', { enabled: true })
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
  }
  const url = 'http://127.0.0.1:' + port + '/' + hash
  await send('Page.navigate', { url })
  const js = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      userGesture: true,
      returnByValue: true,
      awaitPromise: true,
    })
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception.description)
    return result.result.value
  }
  const check = async (expr) => {
    for (let i = 0; i < 180; i++) {
      // The page can change while it is being asked. Then ask the new one.
      const met = await js(expr).catch((e) => {
        if (!/target navigated/.test(e.message)) throw e
      })
      if (met) return
      await wait(80)
    }
    throw Error(expr + ' failed ' + (await js('document.body.innerText.slice(0,160)')) + errors)
  }
  const connected = "document.querySelector('#status')?.textContent==='Connected'"
  await check(connected)
  // The old page still answers for a moment after a reload, so wait for one without the mark.
  const reload = async () => {
    await js('window.stale=true')
    reloading = true
    await send('Page.reload')
    await check('!window.stale&&' + connected)
    reloading = false
  }
  const shot = async (name, full = true) => {
    await wait(130)
    writeFileSync(
      'evidence/' + name + '.png',
      Buffer.from(
        (
          await send(
            'Page.captureScreenshot',
            full
              ? {
                  captureBeyondViewport: true,
                  clip: {
                    x: 0,
                    y: 0,
                    width,
                    height: await js('Math.max(innerHeight,document.documentElement.scrollHeight)'),
                    scale: 1,
                  },
                }
              : {},
          )
        ).data,
        'base64',
      ),
    )
  }
  const pos = async (s, fx = 0.5, fy = 0.5, scroll = true) =>
    js(
      `(()=>{const b=document.querySelector(${JSON.stringify(s)});if(!b)throw Error('Missing '+${JSON.stringify(s)});if(${scroll})b.scrollIntoView({block:'center',inline:'nearest'});const r=b.getBoundingClientRect();return {x:r.x+r.width*${fx},y:r.y+r.height*${fy}}})()`,
    )
  const mouse = (type, xy, buttons = 1) =>
    send('Input.dispatchMouseEvent', {
      type,
      ...xy,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : buttons,
      clickCount: 1,
    })
  const touch = (type, xy) =>
    send('Input.dispatchTouchEvent', {
      type,
      touchPoints: /End|Cancel/.test(type) ? [] : [{ ...xy, id: 1 }],
    })
  const click = async (s) => {
    const xy = await pos(s)
    await mouse('mousePressed', xy)
    await mouse('mouseReleased', xy)
  }
  const key = async (key, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp'])
      await send('Input.dispatchKeyEvent', {
        type,
        key,
        modifiers,
        code: key === ' ' ? 'Space' : key.length === 1 ? 'Key' + key.toUpperCase() : key,
        windowsVirtualKeyCode: { Enter: 13, ' ': 32, Escape: 27 }[key],
      })
  }
  return { js, send, check, reload, shot, click, touch, mouse, key, pos, errors, posts, url }
}
