import { coefficient, signed } from './parseActors'
import { Readings } from './parseQuantities'
import { motionRequests } from './parseChecks'
import type { Scene } from './types'

// Axis conventions belong to the whole problem, not to the nearest moving body.
// Keep offsets unchanged because quantities retain their original text positions.
function referenceAxis(text: string) {
  const choices = new Set<number>()
  const words = text.replace(
    /(?:规定|取|选|设|以)?(?:水平)?(?:向|朝|往)?([左右])(?:方向|方)?(?:为|作为|是)([正负])(?:方向|向)?/g,
    (token, side, sign) => {
      choices.add((side === '右') === (sign === '正') ? 1 : -1)
      return ' '.repeat(token.length)
    },
  )
  if (choices.size > 1) throw Error('水平方向的正负规定相互矛盾。')
  return { words, leftPositive: choices.has(-1) }
}

// At a specified impact the collision itself defines the space and time origins.
// No inference about the separation or approach duration is possible.
export function contactAtOrigin(question: string, text: string, q: Readings): Scene {
  const { words, leftPositive } = referenceAxis(text)
  const isolated =
    /光滑|无摩擦|不计摩擦|忽略摩擦|无外力|不受(?:水平(?:方向)?的?)?外力|(?:忽略|不计|不考虑)(?:系统所受的?)?(?:水平(?:方向|向)?(?:上)?的?)?(?:合)?外力|(?:外力|外力的?冲量|外力的?影响)(?:均)?(?:可以?|能)?(?:忽略|不计|为零)/.test(
      words,
    )
  if (
    !/水平|一维|直线|直轨/.test(words) ||
    !isolated ||
    /非正碰|斜面|斜碰|弹簧|分离|推力|牵引|粗糙|反弹|墙|引力|阻尼|变速|加速|减速|转动|绳|电场|磁场|爆炸|第三|另有|初位置|初始位置|[不未](?:会|再|能)?[黏粘]|不光滑|不(?:可|能|应|宜)?(?:忽略|不计|不考虑)|(?:有|受到)(?:水平(?:方向)?的?)?外力|有摩擦/.test(
      words,
    )
  )
    throw Error('未给初位置时，请确认两物体在光滑直线上无外力正碰。')
  const target = motionRequests(words).join('、')
  if (
    !/速度|速率/.test(target) ||
    /时间|时刻|多久|何时|位置|距离|位移|动能|动量|损失|冲量|加速度|初速|碰(?:撞)?前|平均|相对|热量|功|力/.test(
      target,
    )
  )
    throw Error('只知道碰前速度时，当前仅支持求碰后共同速度或速率。求相遇时刻或位置需补充初位置。')
  const { restitution } = coefficient(text.replace(/粘合|黏合|合为一体/g, '粘连'), q.take('restitution'))
  if (restitution !== 0) throw Error('求共同速度须说明两物体碰后粘连，或恢复系数为零。')
  const masses = q.list().filter((r) => r.dim === 'mass')
  if (masses.length !== 2) throw Error('请分别给出碰撞两物体的质量。')
  const before = text.slice(0, masses[1].start)
  const split = Math.max(...[',', ';', '。'].map((c) => before.lastIndexOf(c)))
  if (split < masses[0].end) throw Error('请分句描述两个物体各自的质量、速度和方向。')
  const readings = q.drain()
  const bodies = [0, 1]
    .map((i) => {
      const part =
        i === 0
          ? words.slice(0, split)
          : words
              .slice(split + 1)
              .split(
                /求|问|计算|(?:两|二|双方)[^,;。]{0,8}(?=碰后|撞后|碰撞|正碰|相撞)|[A-H甲乙丙丁][与和]?[A-H甲乙丙丁]|[碰撞]后/,
              )[0]
      const names = [...new Set(part.match(/[A-H甲乙丙丁戊己庚辛]/g))]
      if (names.length > 1) throw Error('请将物体名称、质量与速度写在同一分句。')
      const fields = new Readings(readings.filter((r) => (i === 0 ? r.start < split : r.start > split)))
      const mass = fields.take('mass')
      const speed = fields.take('speed')
      fields.done()
      const still = /静止|速度为零/.test(part)
      if (!mass || (!still && speed === undefined) || (still && speed))
        throw Error('请为每个物体给出唯一的质量和碰前速度，或明确静止。')
      if (speed && !/(向|朝|往)[左右]|正向|负向|[正负]方向/.test(part))
        throw Error('请明确每个运动物体的速度方向。')
      const direction = leftPositive
        ? part.replace(/正向|正方向|负向|负方向/g, (ref) => (ref.startsWith('正') ? '向左' : '向右'))
        : part
      return { id: names[0] ?? (i ? 'B' : 'A'), mass, x: 0, velocity: signed(speed ?? 0, direction) }
    })
    .sort((a, b) => b.velocity - a.velocity)
  if (
    bodies[0].id === bodies[1].id ||
    (target.match(/[A-H甲乙丙丁戊己庚辛]/g) ?? []).some((id) => !bodies.some((b) => b.id === id)) ||
    bodies[0].velocity === bodies[1].velocity ||
    (/迎面|相向/.test(text) && bodies[0].velocity * bodies[1].velocity >= 0)
  )
    throw Error('请核对两个物体的名称与碰撞前运动方向。')
  return {
    domain: 'collision',
    title: '一维粘连碰撞 · 以碰撞点和碰撞瞬间为原点',
    question,
    restitution,
    bodies,
    targets: [
      /速率|速度的?大小/.test(target)
        ? 'commonSpeed'
        : leftPositive
          ? 'commonVelocityLeft'
          : 'commonVelocity',
    ],
  }
}
