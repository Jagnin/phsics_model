import { guard, close, val, tex } from './modBase'
import type { ExamReport, Working } from './exam/types'
import { circuit } from './modScience'
import type { Scene, Body } from './types'
const scalar = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?`
function clean(q: string) {
  return q
    .normalize('NFKC')
    .replace(/[−–]/g, '-')
    .replace(/\s/g, '')
    .replace(/^[0-9]+(?:、|\.(?!\d))(?:\(\d+分\))?/, '')
    .replace(/(\d)[×*]10\^?([+-]?\d+)/g, '$1e$2')
}
type Tree = { ohms: number } | { series: boolean; children: Tree[] }
function request(t: string) {
  const index = t.search(/求|问|计算/)
  if (index >= 0) return index
  if (/多少|几欧|多大|多长|几米|几秒|\?/.test(t)) {
    const i = Math.max(...['。', ',', ';'].map((x) => t.lastIndexOf(x)))
    const last = t.slice(i + 1)
    const target = last.search(/等效电阻|总电阻|总阻值|总电流|总功率|电源电流|回转半径|轨道半径|半径|周期/)
    return i + 1 + Math.max(target, 0)
  }
  return -1
}
function network(question: string, t: string): { scene: Scene; tree: Tree } {
  guard(
    !/电容|电感|电动机|灯泡|开关|变阻|短路|断路|内阻|电池|电压表|电流表|相同|均为|一样|各为|分别|支路|两组|交流|又将|改变|若|换成|未知|[()]/.test(
      t,
    ),
    '请按连接次序分别列出理想直流电源与各定值电阻。',
  )
  const ask = request(t)
  const given = ask < 0 ? t : t.slice(0, ask),
    query = ask < 0 ? '' : t.slice(ask)
  guard(
    !/支路|分压|电阻两端|并联部分|R\d|第[一二三四\d]|时间|热量|能量/.test(query),
    '请明确总电源电压和全电路的所求量。',
  )
  const voltage = Array.from(given.matchAll(new RegExp('(' + scalar + ')(m?V|伏特?|毫伏)', 'g')))
  guard(
    (voltage.length === 0 && /等效电阻|总电阻|总阻值/.test(query) && !/电流|功率|电压/.test(query)) ||
      (voltage.length === 1 &&
        /电源|总电压/.test(
          given.slice(Math.max(0, voltage[0].index! - 12), voltage[0].index! + voltage[0][0].length + 9),
        )),
    '请只给出一个总电源电压。',
  )
  const U = !voltage.length ? undefined : Number(voltage[0][1]) * (/m|毫/.test(voltage[0][2]) ? 0.001 : 1)
  const code = given
    .replace(voltage[0]?.[0] ?? '', '')
    .replace(
      /(并联|串联)(?:后)?[,;。]?(?:再|然后|接着)(?:把|将)?(?:这|该|上述|前述)(?:个|一)?(?:组)?(并联|串联)(?:部分|组合|整体|电路)(?:再)?(?:与|和|同)/g,
      (_, first: string, reference: string) => {
        guard(first === reference, '回指的连接方式与上一组电阻不一致。')
        return first + '再与'
      },
    )
    .replace(/再(?:把|将)(?:这|该|上述|前述)(?:一)?组(?:电阻|电路)?(?:再)?(?:与|和|同)/g, '再与')
    .replace(/R\d+[:=]/g, '')
  const re = new RegExp('(' + scalar + ')(kΩ|Ω|欧姆?|千欧姆?)|串联|并联', 'g')
  const sequence = Array.from(code.matchAll(re))
  const residue = code.replace(re, '').replace(/[两一二三四五六七八九]个/g, '')
  guard(
    !/[\d=Ω]|串入|并入|三角|不联|不串|不并|先后|再把|各自/.test(residue),
    '连接条件中存在歧义或未使用的数值。',
  )
  let pending: Tree[] = [],
    root: Tree | undefined,
    previous = -1
  for (const match of sequence) {
    if (match[1]) {
      const ohms = Number(match[1]) * (/k|千/.test(match[2]) ? 1000 : 1)
      guard(ohms > 0 && Number.isFinite(ohms), '阻值应为正数。')
      pending.push({ ohms })
    } else {
      const part = code.slice(previous + 1, match.index)
      if (root)
        guard(
          /再与|再和|后与|后和|接着与|然后与|再将|然后和|再同/.test(part),
          '请明确前一组电阻和后一组的连接次序。',
        )
      const count = part.match(/([一两二三四五六七八九])个(?:定值)?电阻/)
      if (count)
        guard(
          '零一二三四五六七八九'.indexOf(count[1].replace('两', '二')) === pending.length,
          '电阻个数与阻值数量不一致。',
        )
      const children: Tree[] = root ? [root, ...pending] : pending
      guard(children.length >= 2 && (!root || pending.length === 1), '每次合并后请说明再与哪一个电阻连接。')
      root = { children, series: match[0] === '串联' }
      pending = []
      previous = match.index! + 1
    }
  }
  guard(root && !pending.length, '请明确所有电阻的连接方式。')
  const bodies: Body[] = []
  let node = 0
  function wire(tree: Tree, from: string, to: string) {
    if ('ohms' in tree) {
      bodies.push({ id: 'R' + (bodies.length + 1), from, to, resistance: tree.ohms })
      return
    }
    let last = from
    for (const [j, c] of tree.children.entries()) {
      const next = tree.series && j + 1 !== tree.children.length ? 'J' + ++node : to
      wire(c, tree.series ? last : from, next)
      last = next
    }
  }
  wire(root, 'P', 'N')
  const targets: string[] = []
  if (/电流/.test(query)) targets.push('current')
  if (/电阻|阻值/.test(query)) targets.push('resistance')
  if (/功率/.test(query)) targets.push('power')
  guard(targets.length, '支持求总电阻、电源电流和总功率。')
  return {
    scene: { title: '逐级连接的电阻网络', question, domain: 'circuit', voltage: U, bodies, targets },
    tree: root,
  }
}

function cyclotron(question: string, t: string): Scene {
  const query = t.slice(request(t))
  guard(
    /忽略重力|不计重力|重力不计|[只仅](?:考虑|受)(?:到)?(?:磁场力|洛伦兹力)/.test(t) &&
      /垂直(?:于)?(?:匀强)?磁场|沿垂直.*?方向/.test(t) &&
      !/电场|阻力|边界|成角|非匀强|有界|圆形|正方形|半平面|碰撞|区域|偏转角|板|变速|交变|相反|两[颗个]|均为|不垂直|与.*?夹角|作用时间|以外|不忽略/.test(
        t,
      ),
    '请确认单个低速粒子垂直射入匀强磁场，忽略重力及其他作用。',
  )
  const table: Record<string, [string, number]> = {
    kg: ['m', 1],
    g: ['m', 0.001],
    mg: ['m', 1e-6],
    C: ['q', 1],
    μC: ['q', 1e-6],
    nC: ['q', 1e-9],
    T: ['b', 1],
    mT: ['b', 0.001],
    'm/s': ['v', 1],
    'km/s': ['v', 1e3],
  }
  const values: Record<string, number> = {}
  const pattern = new RegExp('(' + scalar + ')(kg|mg|g|μC|nC|C|mT|T|km/s|m/s)(?![A-Za-z/\\d])', 'g')
  const rest = t.replace(pattern, (_, a: string, u: string) => {
    const [key, k] = table[u]
    guard(!(key in values), '同一物理量给了多组数值，请分别描述不同粒子。')
    values[key] = Number(a) * k
    return ''
  })
  guard(
    !/\d/.test(rest) &&
      Object.values(values).every(Number.isFinite) &&
      values.m > 0 &&
      values.b > 0 &&
      Number.isFinite(values.q) &&
      values.q !== 0 &&
      values.v > 0 &&
      values.v < 3e7,
    '请给出质量、电荷、磁感应强度和低速初速，核对单位并去掉未使用参数。',
  )
  const electron = /电子|负离子|负电荷|带负电/.test(t) && !t.includes('正电子')
  guard(
    !(/质子|正离子|带正电|正电子|原子核|氦核|氘核|氚核|α粒子/.test(t) && (electron || values.q < 0)),
    '电性与电荷正负不一致。',
  )
  const targets: string[] = []
  if (/半径/.test(query)) targets.push('R')
  if (/周期/.test(query)) targets.push('T')
  guard(
    targets.length && !/速度|方向|时间|位移|距离|坐标|加速度|电量|频率|动量|力的/.test(query),
    '目前支持求回转半径和周期。',
  )
  const charge = electron ? -Math.abs(values.q) : values.q
  const title = '磁场中的圆周运动 · 以初速向右、磁场' + (/向里|向内/.test(t) ? '向里' : '向外') + '示意'
  return {
    domain: 'field',
    title,
    question,
    gravity: 0,
    duration: (2 * Math.PI * values.m) / (Math.abs(charge) * values.b),
    targets,
    bodies: [{ id: 'A', mass: values.m, charge, speed: values.v, angle: 0 }],
    fields: [{ kind: 'magnetic', bz: /向里|向内/.test(t) ? -values.b : values.b }],
  }
}
export function electrical(question: string): Scene | null {
  const t = clean(question)
  if (/串联/.test(t) && /并联/.test(t) && /Ω|欧姆/.test(t)) return network(question, t).scene
  if (
    /匀强磁场/.test(t) &&
    /粒子|质子|电子|离子|原子核|氦核|氘核|氚核|带电|电荷量/.test(t) &&
    /半径|周期/.test(t) &&
    /T/.test(t) &&
    !/多个|同时|[、和]B|分区|带电体/.test(t)
  )
    return cyclotron(question, t)
  return null
}
/** With no source we cannot report a current. Reduce the tree and verify
 * the result using an independent nodal solve with a 1 V test potential. */
export function resistanceOnly(question: string): ExamReport | null {
  const t = clean(question)
  if (
    !/串联|并联/.test(t) ||
    !/Ω|欧姆/.test(t) ||
    !/总电阻|等效电阻|总阻值/.test(t) ||
    /\d(?:m?V|伏)/.test(t)
  )
    return null
  const { scene, tree } = network(question, t)
  guard(scene.targets?.length === 1 && scene.targets[0] === 'resistance', '电压未知，只能求等效电阻。')
  const steps: Working[] = []
  function reduce(t: Tree): number {
    if ('ohms' in t) return t.ohms
    const list = t.children.map(reduce)
    const s = list.reduce((sum, x) => sum + (t.series ? x : 1 / x), 0)
    const R = t.series ? s : 1 / s
    const terms = list.map((x) => (t.series ? val(x) : tex`\frac1{${val(x)}}`)).join('+')
    steps.push({
      title: t.series ? '串联相加' : '并联时电导相加',
      detail: '各阻值以 Ω 为单位，化简后作为一个电阻参与下一步。',
      tex: 'R=' + (t.series ? terms : tex`\left(${terms}\right)^{-1}`) + tex`=${val(R)}\,\Omega`,
    })
    return R
  }
  const result = reduce(tree)
  const check = circuit({ ...scene, voltage: 1 }).metrics.find((m) => m.key === 'current')!.value
  close(result * check, 1, '电阻等效与节点电流')
  return {
    title: '等效电阻',
    conditions: ['电路中有 ' + scene.bodies.length + ' 个定值电阻。按成组连接的顺序化简。'],
    steps,
    answers: [{ key: 'resistance', label: '总电阻', value: result, unit: 'Ω' }],
    checks: ['用 1 V 测试电压独立列节点电流方程，等效结果一致。此测试电压不是题设电源电压。'],
    missing: [],
  }
}
