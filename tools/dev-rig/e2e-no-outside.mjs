// Nobody outside hears of a start (0.8.1): the app, and the mini player with
// it, ask only the user's own server. Until 0.8.0 Chromium asked Google for a
// spelling dictionary at every start until it had one. A proxy in here writes
// down whoever is asked.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-no-outside.mjs
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { launch, RIG, sleep } from './perf/lib.mjs'

let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const asked = []
const proxy = http.createServer((req, res) => {
  asked.push(req.url.slice(0, 90))
  res.writeHead(403).end()
})
proxy.on('connect', (req, socket) => {
  asked.push(req.url)
  socket.end('HTTP/1.1 403 No\r\n\r\n')
})
await new Promise((r) => proxy.listen(0, '127.0.0.1', r))
for (const k of ['https_proxy', 'HTTPS_PROXY', 'http_proxy', 'HTTP_PROXY'])
  process.env[k] = `http://127.0.0.1:${proxy.address().port}`

const userData = path.join(RIG, 'userdata-no-outside')
const old = path.join(userData, 'Dictionaries')
for (const start of ['the first start', 'the second start']) {
  const s = await launch({ size: [1300, 820], userData, fresh: start === 'the first start' })
  await sleep(6000)
  check(`${start}: nobody outside is asked`, asked.length === 0, asked.splice(0).join(', '))
  if (start === 'the second start') {
    check('a dictionary from before is gone', !fs.existsSync(old))
    await s.win.keyboard.press('Control+m')
    await sleep(6000)
    check('with the mini player: nobody', asked.length === 0, asked.splice(0).join(', '))
  }
  await s.close()
  fs.mkdirSync(old, { recursive: true })
  fs.writeFileSync(path.join(old, 'en-US-10-1.bdic'), 'x')
}
proxy.close()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
