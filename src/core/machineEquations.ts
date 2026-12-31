import type { Scene, Frame, Step } from './types'
import { inertia } from './mechanismSchema'
import { sigma } from './machine'
import { tex, val } from './modBase'
import { suffix } from './stageSchema'

type Term = [number, string]
const sum = (terms: Term[]) =>
  terms
    .filter(([x]) => Math.abs(x) > 1e-10)
    .map(
      ([x, name], i) =>
        (x < 0 ? '-' : i ? '+' : '') + (Math.abs(x) === 1 && name ? '' : val(Math.abs(x))) + name,
    )
    .join('') || '0'
const aligned = (rows: string[]) => tex`\begin{aligned}${rows.join(tex`\\`)}\end{aligned}`
const num = (v: number) => Number(v.toPrecision(6))
/** Assemble equations from coordinates and signed incidence coefficients.
 * Inactive ropes contribute no load; spin terms use the radius as a lever arm. */
export function equations(s: Scene, f: Frame, original: Scene): Step[] {
  const ordinal = (id: string) => original.couplings!.findIndex((l) => l.id === id)
  const rows: string[] = [],
    constraints: string[] = [],
    result: string[] = []
  const g = s.gravity ?? 9.8
  const id = (key: string, i: number) => key + '_{' + (i + 1) + '}'
  const description = s.bodies.map((p, i) => i + 1 + ' 对应 ' + p.id).join('，')
  for (const [i, b] of s.bodies.entries()) {
    const p = f.bodies[i],
      m = b.mass!,
      sub = suffix(i),
      friction = id('f', i)
    const a = id('a', i),
      alpha = id(tex`\alpha`, i)
    const linkTerms = (angular: boolean): Term[] =>
      s.couplings?.flatMap((l) =>
        l.terms
          .filter((t) => t.body === b.id && !!t.angular === angular)
          .map((t) => [t.coefficient, id('T', ordinal(l.id))] as Term),
      ) ?? []
    const hasFriction = !!(b.mu || b.muStatic || b.rolling)
    if (b.motion === 'path') {
      const u = Math.cos(p.tangent!),
        w = Math.sin(p.tangent!)
      const forcing = (b.force ?? 0) + (b.fx ?? 0) * u + ((b.fy ?? 0) - m * g) * w
      const load: Term[] = [[forcing, ''], ...linkTerms(false)]
      if (hasFriction) load.push([1, friction])
      const other = p.forces
        .filter((force) => force.label === '接触力')
        .reduce((v, x) => v + x.fx * u + x.fy * w, 0)
      if (other) load.push([other, ''])
      rows.push(sum([[m, a]]) + '&=' + sum(load))
      result.push(a + '&=' + val(f.values['a' + sub]) + tex`\;\mathrm{m/s^2}`)
      if (b.rolling)
        constraints.push(
          sum([
            [1, a],
            [sigma(b) * b.radius!, alpha],
          ]) + '&=0',
        )
      if (hasFriction) result.push(friction + '&=' + val(f.values['f' + sub]) + tex`\;\mathrm N`)
    }
    if (inertia(b)) {
      const phi = p.rotation!
      const torque =
        (b.torque ?? 0) +
        (b.offset ?? 0) * (((b.fy ?? 0) - m * g) * Math.cos(phi) - (b.fx ?? 0) * Math.sin(phi))
      const load: Term[] = [[torque, ''], ...linkTerms(true)]
      if (b.rolling) load.push([sigma(b) * b.radius!, friction])
      // A sustained point contact may also supply a moment about the pivot.
      if (p.forces.some((force) => force.label === '接触力')) continue
      rows.push(sum([[f.values['I' + sub], alpha]]) + '&=' + sum(load))
      result.push(alpha + '&=' + val(f.values['alpha' + sub]) + tex`\;\mathrm{rad/s^2}`)
    }
  }
  for (const l of s.couplings ?? []) {
    const j = ordinal(l.id)
    const T = id('T', j)
    const terms = l.terms.map(
      (t) =>
        [
          t.coefficient,
          id(
            t.angular ? tex`\alpha` : 'a',
            s.bodies.findIndex((p) => p.id === t.body),
          ),
        ] as Term,
    )
    const force = f.values['T' + (j + 1)]
    if (l.kind === 'spring')
      constraints.push(T + '&=' + val(l.k!) + tex`\cdot(${val(f.values['e' + (j + 1)])})`)
    else if (l.kind === 'cable' && !force) constraints.push(T + '&=0')
    else constraints.push(sum(terms) + '&=0')
    result.push(T + '&=' + val(force) + tex`\;\mathrm{N}`)
  }
  if (!rows.length) return []
  if (!constraints.length) {
    const k = s.bodies.findIndex((b) => b.motion === 'path')
    if (k < 0) return []
    const p = f.bodies[k],
      b = s.bodies[k],
      sub = suffix(k),
      an = f.values['an' + sub]
    const other = p.forces
      .filter((v) => v.label !== 'N')
      .reduce((v, x) => v + x.fy * Math.cos(p.tangent!) - x.fx * Math.sin(p.tangent!), 0)
    const projection = aligned([
      tex`m a_n&=F_{n,\text{其余}}+N_n`,
      tex`N_n&=${val(b.mass!)}\cdot(${val(an)})-(${val(other)})`,
      tex`&\approx ${val(b.mass! * an - other)}\,\mathrm N`,
    ])
    return [
      {
        time: f.t,
        title: '沿切线列出牛顿第二定律',
        text:
          description + '。将重力和其他外力投影到各自的轨道切线。下式取本段起点瞬时值，转弯时投影会改变。',
        formula: aligned(rows),
      },
      {
        time: f.t,
        title: '检查 ' + b.id + ' 的支持力',
        text:
          '取切线逆时针旋转 90° 为法向正向。法向加速度由轨道曲率与速率决定，支持力大小为 ' +
          num(f.values['N' + sub]) +
          ' N。' +
          (b.support && b.support !== 'guide' ? '单侧支持力只能推，不能拉。' : ''),
        formula: projection,
      },
    ]
  }
  return [
    {
      time: f.t,
      title: '联立平动与转动方程',
      text:
        description +
        '。沿各轨道正方向投影，逆时针力矩取正。T 的下标按连接顺序编号，负号表示方向相反。下式代入本段起点的外力、重力分量和惯量。',
      formula: aligned(rows),
    },
    {
      time: f.t,
      title: '代入约束条件',
      text: [
        s.couplings?.some((l) => l.kind !== 'spring')
          ? '绷紧绳或双向传动的各端加速度按有向倍率相加为零。'
          : '',
        s.bodies.some((b) => b.rolling) ? '纯滚动时，接触点相对轨道的切向速度为零。' : '',
        s.couplings?.some((l) => l.kind === 'spring') ? '弹簧力由当前形变量计算。' : '',
      ].join(''),
      formula: aligned(constraints),
    },
    {
      time: f.t,
      title: '核对本段加速度和反力',
      text:
        '将本段起点的解代回各物体的受力与力矩方程。' +
        (s.couplings?.some((l) => l.kind === 'cable') ? '若某绳需要负张力，则允许该绳松弛。' : ''),
      formula: aligned(result),
    },
  ]
}
export function intervalStep(s: Scene, first: Frame, last: Frame, time: number): Step {
  const dt = last.t - first.t
  const lines = s.bodies.map((b, j) => {
    const k = suffix(j)
    if (b.motion === 'pin')
      return (
        b.id + ' 角速度 ' + num(first.values['omega' + k]) + ' → ' + num(last.values['omega' + k]) + ' rad/s'
      )
    return (
      b.id +
      (b.motion === 'path' ? ' 沿轨速度 ' : ' 速率 ') +
      num(first.values['v' + k]) +
      ' → ' +
      num(last.values['v' + k]) +
      ' m/s'
    )
  })
  const curve = s.bodies.findIndex((b) => b.track && b.motion === 'path')
  const flight = s.bodies.findIndex((b) => b.motion === 'plane')
  let formula = tex`K=\sum\left(\tfrac12 m v_C^2+\tfrac12 I_C\omega^2\right)\approx ${val(last.values.Ktotal)}\,\mathrm J`
  if (curve !== -1) {
    const sub = suffix(curve)
    lines.push(
      '以 ' +
        s.bodies[curve].id +
        ' 为例，起点沿法向投影，支持力大小为 ' +
        num(first.values['N' + sub]) +
        ' N',
    )
    formula = tex`a_n=\kappa v^2\approx ${val(first.values['an' + sub])}\,\mathrm{m/s^2}`
  } else if (flight !== -1 && !first.bodies[flight].forces.some((f) => f.label === '接触力')) {
    const p = first.bodies[flight],
      end = last.bodies[flight]
    lines.push('取 ' + p.id + ' 的质心，分解水平与竖直运动')
    formula = aligned([
      tex`\Delta x&=v_{0x}t+\tfrac12 a_xt^2\approx ${val(end.x - p.x)}\,\mathrm m`,
      tex`\Delta y&=v_{0y}t+\tfrac12 a_yt^2\approx ${val(end.y - p.y)}\,\mathrm m`,
    ])
  }
  return { title: '推进 ' + num(dt) + ' s', time, text: lines.join('。') + '。', formula }
}
