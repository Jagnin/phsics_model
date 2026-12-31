import type { Scene } from './types'
import { validate } from './validate'
import { extract } from './parseQuantities'
import { asScene } from './parseScene'
import { checkMotionQuestion } from './parseChecks'

export function parseOffline(text: string): Scene {
  const question = text.trim()
  if (!question || question.length > 4000) throw new Error('请输入一段 4000 字以内、包含数值和单位的物理题。')
  const { input, quantities } = extract(question)
  const scene = validate(asScene(question, input, quantities))
  checkMotionQuestion(scene, input)
  return scene
}

type Status = { enabled: boolean; model: string; host: string }
export async function aiStatus(): Promise<Status> {
  const offline = { enabled: false, model: '', host: '' }
  try {
    const res = await fetch('/api/status', { cache: 'no-store' })
    if (!res.ok) return offline
    const info = await res.json()
    if (info.enabled === true && typeof info.model === 'string' && typeof info.host === 'string') return info
  } catch {
    /* A static offline build has no API. */
  }
  return offline
}

export async function parseAI(input: { text?: string; image?: string; consent: boolean }): Promise<Scene> {
  if (!input.consent) throw new Error('请先确认同意将本次题目发送给配置的 AI 服务。')
  const res = await fetch('/api/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  }).catch(() => {
    throw new Error('本机解析服务不可用，请检查服务是否已启动。')
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || !body.scene) throw new Error(body.error || '解析服务不可用，请检查模型配置。')
  return validate(body.scene)
}
