import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { apiHandler } from '../server/plugin'
import { parseAI } from '../src/core/parse'

const settings = {
  PHYSICS_AI_BASE_URL: 'https://provider.invalid/v1/',
  PHYSICS_AI_KEY: 'test-only-' + Math.random(),
  PHYSICS_AI_MODEL: 'demo-vision',
}
const scene = {
  domain: 'dynamics',
  title: '竖直下落',
  question: '小球自由下落 2 s。',
  duration: 2,
  bodies: [{ id: 'A', kind: 'free', speed: 0, angle: -90 }],
}
const img =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

async function fixture(env: Record<string, string> = settings) {
  const outgoing: { url: string; init: RequestInit }[] = []
  let reply: () => Response = () =>
    Response.json({ choices: [{ message: { content: JSON.stringify({ scene }) } }] })
  // Only the local middleware runs on a real socket. The provider transport is always in-memory.
  const handler = apiHandler(env, async (url, init) => {
    outgoing.push({ url: String(url), init: init! })
    return reply()
  })
  const server = createServer((req, res) => handler(req, res, () => res.end()))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw Error('test server failed')
  const base = 'http://127.0.0.1:' + addr.port
  return {
    outgoing,
    send: (response: () => Response) => {
      reply = response
    },
    close: () => {
      server.close()
      server.closeAllConnections()
    },
    status: () => fetch(base + '/api/status').then((res) => res.json()),
    parse: (input: object, headers?: object) =>
      fetch(base + '/api/parse', {
        method: 'POST',
        body: JSON.stringify(input),
        headers: { 'Content-Type': 'application/json', ...headers },
      }),
  }
}

test('无密钥、URL 含凭据或非本机明文 HTTP 均禁用 AI；不同意时客户端不发请求', async (t) => {
  for (const update of [
    { PHYSICS_AI_KEY: '' },
    { PHYSICS_AI_BASE_URL: 'http://provider.invalid/v1' },
    { PHYSICS_AI_BASE_URL: 'https://example:password@provider.invalid/v1' },
  ]) {
    const f = await fixture({ ...settings, ...update })
    t.after(f.close)
    assert.deepEqual(await f.status(), { enabled: false, host: '', model: '' })
    assert.equal((await f.parse({ text: '物理题', consent: true })).status, 503)
    assert.equal(f.outgoing.length, 0)
  }
  await assert.rejects(parseAI({ consent: false, image: img }), /同意/)
})

test('服务端拒绝跨站请求、未确认发送、伪装图片、空内容和超长输入', async (t) => {
  const f = await fixture()
  t.after(f.close)
  assert.deepEqual(await f.status(), { enabled: true, host: 'provider.invalid', model: 'demo-vision' })
  assert.equal(
    (await f.parse({ text: '物理题', consent: true }, { Origin: 'https://untrusted.invalid' })).status,
    403,
  )
  assert.equal((await f.parse({ text: '物理题', consent: 'yes' })).status, 403)
  assert.equal((await f.parse({ image: img, consent: false })).status, 403)
  for (const bad of [
    { image: 'https://untrusted.invalid/file.png' },
    { image: 'data:image/jpeg;base64,aaaa' },
    { text: ' ' },
    { text: 'x'.repeat(4001) },
    { text: 42 },
    { image: 'data:image/svg+xml;base64,aa' },
  ])
    assert.equal((await f.parse({ ...bad, consent: true })).status, 400)
  assert.equal(f.outgoing.length, 0)
})

test('本机模拟多模态协议：只发送指定题干和图片，服务商响应通过场景校验后返回', async (t) => {
  const f = await fixture()
  t.after(f.close)
  const response = await f.parse({
    text: '补充条件',
    image: img,
    consent: true,
    url: 'https://other.invalid',
  })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { scene })
  assert.equal(f.outgoing.length, 1)
  const { url, init } = f.outgoing[0]
  assert.equal(url, 'https://provider.invalid/v1/chat/completions')
  assert.equal(init.redirect, 'error')
  assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer ' + settings.PHYSICS_AI_KEY)
  const payload = JSON.parse(String(init.body))
  assert.equal(payload.model, 'demo-vision')
  assert.deepEqual(payload.messages[1].content, [
    { type: 'text', text: '补充条件' },
    { type: 'image_url', image_url: { url: img } },
  ])
  const textOnly = await f.parse({ text: '保留输入题干', consent: true })
  assert.equal((await textOnly.json()).scene.question, '保留输入题干')
})

test('拒绝模型输出答案、未识别字段、缺信息及服务商故障，错误不回传密钥', async (t) => {
  const f = await fixture()
  t.after(f.close)
  const ask = () => f.parse({ text: '题目', consent: true })
  const reply = (data: unknown) =>
    f.send(() => Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] }))
  reply({ needs: '图中的倾角不清楚' })
  const incomplete = await ask()
  assert.equal(incomplete.status, 422)
  assert.match((await incomplete.json()).error, /倾角/)
  for (const invalid of [
    { scene: { ...scene, answer: '42' } },
    { scene, answer: '42' },
    { scene: { ...scene, duration: '5s' } },
    { scene: {} },
    'text',
  ]) {
    reply(invalid)
    assert.equal((await ask()).status, 502)
  }
  f.send(() => new Response(settings.PHYSICS_AI_KEY, { status: 401 }))
  const failed = await ask()
  assert.equal(failed.status, 502)
  const error = await failed.text()
  assert.ok(!error.includes(settings.PHYSICS_AI_KEY))
  assert.match(error, /401/)
})

test('回环 HTTP 集成：本地模型端通过真实请求收到图片和题干，接收分块响应', async (t) => {
  let input = ''
  let route = ''
  let auth: string | undefined
  async function listen(server: ReturnType<typeof createServer>) {
    t.after(() => {
      server.close()
      server.closeAllConnections()
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const addr = server.address()
    assert.ok(addr && typeof addr !== 'string')
    return 'http://127.0.0.1:' + addr.port
  }
  const endpoint = await listen(
    createServer(async (req, res) => {
      route = req.url ?? ''
      auth = req.headers.authorization
      for await (const chunk of req) input += chunk
      const content = JSON.stringify({ scene })
      const body = JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.write(body.slice(0, 20))
      setImmediate(() => res.end(body.slice(20)))
    }),
  )
  const handler = apiHandler({ ...settings, PHYSICS_AI_BASE_URL: endpoint + '/v1' })
  const local = await listen(createServer((req, res) => handler(req, res, () => res.end())))
  const response = await fetch(local + '/api/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: local },
    body: JSON.stringify({ text: '合成测试题', image: img, consent: true }),
  })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { scene })
  assert.equal(route, '/v1/chat/completions')
  assert.equal(auth, 'Bearer ' + settings.PHYSICS_AI_KEY)
  assert.equal(JSON.parse(input).messages[1].content[1].image_url.url, img)
})
