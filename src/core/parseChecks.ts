import type { Scene } from './types'

// Imperative and direct questions must give the same targets. Keep each request
// separate so the final check still sees additional or unsupported questions.
export function motionRequests(input: string) {
  const requests: string[] = []
  for (const sentence of input.split(/[。?]/)) {
    const explicit = sentence.split(/求|计算|问/)
    if (explicit.length > 1) {
      for (const part of explicit.slice(1)) requests.push(part.split(/[（(]/)[0])
    } else {
      requests.push(
        ...sentence
          .split(/[,;]/)
          .filter((p) => /多少|多大|几秒|多久|何时|多远|几[米秒]|几公里|多长时间/.test(p)),
      )
    }
  }
  if (!requests.length && input.includes('?'))
    requests.push(
      ...input
        .split('?')
        .slice(0, -1)
        .map((p) => p.split(/[,;。]/).at(-1)!),
    )
  return requests
}

export const pathLengthWords =
  /多远|(?:多少|几)(?:[千厘毫]?米|公里)(?!每|\/)|(?:行驶|行进|运动|滑行|经过|通过|走过)的?距离/

// The solver can produce useful metrics even if none answer the student's question.
// Reject ambiguous requests before the UI can display a plausible but unrelated result.
export function checkMotionQuestion(scene: Scene, input: string) {
  if (scene.domain !== 'dynamics' && scene.domain !== 'collision') return
  const drag = input.replace(/(?:不计|忽略|不考虑|无)(?:空气)?阻力|(?:空气)?阻力(?:可忽略|不计|忽略)/g, '')
  if (/阻力|风阻|空气阻尼/.test(drag) || /不(?:能|可|应|宜)?(?:忽略|不计|不考虑)(?:空气)?阻力/.test(input))
    throw new Error('本地解析暂不支持考虑空气阻力的运动。')
  if (/张力|绳子?的?拉力/.test(input) && !scene.links?.some((l) => l.kind === 'rope'))
    throw new Error('无法计算张力，请先明确绳的连接关系。')
  for (const request of motionRequests(input)) {
    if (
      scene.bodies.some((b) => b.mass === undefined) &&
      /动量|[动势]能|机械能|功|支持力|重力(?!加速度)|合力|摩擦力|受力|冲量|拉力|推力/.test(request)
    )
      throw new Error('计算力、动量或能量需要提供质量（kg）。')
    if (/弹性势能|弹簧弹力/.test(request) && !scene.links?.some((l) => l.kind === 'spring'))
      throw new Error('请先给出弹簧的连接关系及参数。')
    if (/支持力|摩擦力/.test(request) && scene.bodies.every((b) => b.kind === 'free'))
      throw new Error('自由飞行模型没有接触面，无法计算支持力或摩擦力。')
    for (const part of request.split(/[、和及与,]/)) {
      if (!part || /^(?:取)?(?:g|重力加速度)=|^(?:小车|滑块|物体)?[ABCDEFGH甲乙丙丁]$/.test(part)) continue
      const range =
        pathLengthWords.test(part) &&
        ((scene.ground && scene.targets?.includes('x')) || scene.targets?.includes('distance'))
      if (
        /角动量|角速度|角加速度|电势|角度|夹角|温度|电荷|转动惯量/.test(part) ||
        (!range &&
          !/速度|速率|初速|末速|位移|路程|距离|时间|多久|几秒|时刻|何时|用时|位置|坐标|高度|射程|动能|重力势能|弹性势能|机械能|功|动量|冲量|支持力|张力|弹力|摩擦力|拉力|重力|合力|受力|生热|热量|碰撞次数|损失|形变量/.test(
            part,
          ))
      )
        throw new Error('本地规则无法确认所求物理量，请逐项写明，例如“求末速度和总位移”。')
    }
  }
}
