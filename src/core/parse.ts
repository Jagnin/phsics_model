import { electrical, resistanceOnly } from './parseElectrical'
import type { Scene } from './types'
import { validate } from './validate'
import { extract } from './parseQuantities'
import { asScene } from './parseScene'
import { checkMotionQuestion } from './parseChecks'
import { derive } from './exam'
import { parseFem } from './parseFem'
import { isSpatialText, parseSpatial } from './parseSpatial'

/** Shared entry for the offline text form and the independent exam runner. */
export function interpretOffline(text: string) {
  const report = derive(text.trim()) ?? resistanceOnly(text.trim())
  if (
    !report &&
    /(?:电场|磁场|电磁感应|电流|线圈)/.test(text) &&
    /(?:[（(]2[)）]|试证明|第[ⅠⅡⅢⅣ]+象限)/.test(text)
  ) {
    if (/有界|边界|象限|屏幕|区域|空间内/.test(text))
      throw Error(
        '题中有分区场或边界穿越。离线求解尚不能自动拼接这些轨迹。请标明各区边界与场方向，分段核对，无法可靠求出的分问已停止计算。',
      )
    throw Error('这道多问电磁题涉及尚未覆盖的连接或受力条件。请按阶段分开给出电路、力和所求量。')
  }
  return report
    ? { kind: 'derivation' as const, report }
    : { kind: 'scene' as const, scene: parseOffline(text) }
}

export function parseOffline(text: string): Scene {
  const question = text.trim()
  if (!question || question.length > 4000) throw new Error('请输入一段 4000 字以内、包含数值和单位的物理题。')
  const extra = electrical(question)
  if (extra) return validate(extra)
  const fem = parseFem(question)
  if (fem) return validate(fem)
  if (isSpatialText(question)) return validate(parseSpatial(question))
  const { input, quantities } = extract(question)
  const scene = validate(asScene(question, input, quantities))
  checkMotionQuestion(scene, input)
  return scene
}

export { aiStatus } from './aiStatus'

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
