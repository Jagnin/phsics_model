import { Buffer } from 'node:buffer'
import { loadEnv, type Connect, type Plugin, type PreviewServer, type ViteDevServer } from 'vite'
import { validate } from '../src/core/validate.ts'
import { instructions } from './model.ts'

const limit = 7 * 1024 * 1024
const local = new Set(['127.0.0.1', '::1', '[::1]', '::ffff:127.0.0.1', 'localhost'])

function configuration(env: Record<string, string | undefined>) {
  const key = env.PHYSICS_AI_KEY?.trim()
  const model = env.PHYSICS_AI_MODEL?.trim()
  const base = env.PHYSICS_AI_BASE_URL?.trim()
  if (!key || !model || !base) return
  try {
    const url = new URL(base)
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local.has(url.hostname))) return
    if (url.username || url.password || url.search || url.hash) return
    url.pathname = url.pathname.replace(/\/+$/, '') + '/chat/completions'
    return { key, model, url }
  } catch {
    return
  }
}

function sameOrigin(req: Connect.IncomingMessage) {
  if (!local.has(req.socket.remoteAddress ?? '')) return false
  const { host, origin, 'sec-fetch-site': site } = req.headers
  if (!host || (site && site !== 'same-origin' && site !== 'none')) return false
  try {
    return (
      local.has(new URL('http://' + host).hostname) &&
      (!origin || origin === 'http://' + host || origin === 'https://' + host)
    )
  } catch {
    return false
  }
}

function validImage(url: unknown) {
  if (typeof url !== 'string') return false
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url)
  if (!match) return false
  const bytes = Buffer.from(match[2], 'base64')
  if (bytes.length > 5 * 1024 * 1024 || bytes.length < 12) return false
  switch (match[1]) {
    case 'png':
      return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    case 'jpeg':
      return bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
    case 'webp':
      return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
    default:
      return false
  }
}

async function readCompletion(reply: Response) {
  if (!reply.body) throw Error()
  const reader = reply.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if ((size += value.length) > 128 * 1024) {
      await reader.cancel()
      throw Error()
    }
    chunks.push(value)
  }
  const choice = JSON.parse(Buffer.concat(chunks).toString('utf8')).choices?.[0]
  const content = choice?.message?.content
  if (typeof content !== 'string' || (choice.finish_reason && choice.finish_reason !== 'stop')) throw Error()
  const result = JSON.parse(
    content
      .trim()
      .replace(/^\x60{3}(?:json)?\s*/i, '')
      .replace(/\s*\x60{3}$/, ''),
  )
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw Error()
  return result
}

/** Local middleware only. No input, credentials or provider error bodies are logged or persisted. */
export function apiHandler(
  env: Record<string, string | undefined>,
  request: typeof fetch = fetch,
): Connect.NextHandleFunction {
  const config = configuration(env)
  return async (req, res, next) => {
    const path = req.url?.split('?')[0]
    if (path !== '/api/parse' && path !== '/api/status') return next()
    const respond = (status: number, body: object) => {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(JSON.stringify(body))
    }
    const fail = (status: number, error: string) => respond(status, { error })
    if (!sameOrigin(req)) return fail(403, '请从本机网站访问解析服务。')
    if (path === '/api/status' && req.method === 'GET') {
      return respond(200, { enabled: !!config, model: config?.model ?? '', host: config?.url.host ?? '' })
    }
    if (path !== '/api/parse' || req.method !== 'POST') return fail(405, '请求方法不匹配。')
    if (!config) return fail(503, 'AI 接口未配置。请使用本地文字识别规则、结构化输入或离线示例。')
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json')
      return fail(415, '仅接受 JSON。')
    if (Number(req.headers['content-length']) > limit) return fail(413, '图片过大，请压缩后重试。')
    let input
    try {
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        if ((size += chunk.length) > limit) return fail(413, '图片过大，请压缩后重试。')
        chunks.push(chunk)
      }
      input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      return fail(400, '无法读取输入。')
    }
    if (input?.consent !== true) return fail(403, '请先确认同意将本次题目发送给配置的 AI 服务。')
    if (input.text != null && (typeof input.text !== 'string' || input.text.length > 4000)) {
      return fail(400, '请输入不超过 4000 字的题目。')
    }
    const text = input.text?.trim()
    const image = input.image
    if (image != null && !validImage(image)) return fail(400, '请提供 5 MiB 以内的 PNG、JPEG 或 WebP 图片。')
    if (!text && !image) return fail(400, '请先填写题干或添加图片。')
    const content = image
      ? [
          { type: 'text', text: text || '请读取图中物理题。' },
          { type: 'image_url', image_url: { url: image } },
        ]
      : text
    const cancel = new AbortController()
    res.once('close', () => cancel.abort())
    try {
      const reply = await request(config.url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(60000)]),
        headers: { Authorization: 'Bearer ' + config.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.model,
          messages: [
            { role: 'system', content: instructions },
            { role: 'user', content },
          ],
        }),
      })
      if (!reply.ok) {
        await reply.body?.cancel()
        return fail(502, '模型服务返回 HTTP ' + reply.status + '，请检查配置、授权及图片支持。')
      }
      const result = await readCompletion(reply)
      if (typeof result.needs === 'string' && result.needs.trim()) {
        return fail(422, '模型提示需核对题目：' + result.needs.slice(0, 300))
      }
      if (Object.keys(result).length !== 1) throw Error()
      const scene = validate(result.scene)
      if (!image) scene.question = text
      return respond(200, { scene })
    } catch (e) {
      if (res.destroyed) return
      if (e instanceof Error && e.name === 'TimeoutError')
        return fail(504, 'AI 解析超时。请重试或使用结构化输入。')
      return fail(502, '无法获得有效的物理模型。请检查服务配置、补充条件或使用结构化输入。')
    }
  }
}

export function physicsApi(): Plugin {
  const setup = (server: ViteDevServer | PreviewServer) => {
    const { mode, envDir } = server.config
    server.middlewares.use(apiHandler(loadEnv(mode, envDir, 'PHYSICS_AI_')))
  }
  return { name: 'physics-api', configureServer: setup, configurePreviewServer: setup }
}
