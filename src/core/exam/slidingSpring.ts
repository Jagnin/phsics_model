import { close, guard, numberOf, positive, tex, val } from '../modBase'
import type { Answer, ExamReport, Working } from './types'

/** SI, angle in degrees, signed coordinates increasing downhill.
 * Compression is positive, extension negative. */
export interface SlidingSpringInput {
  massA: number
  massB: number
  massC: number
  angle: number
  mu: number
  gravity: number
  compression: number
  releaseDistance: number
  sin?: number
  cos?: number
}
function incline(p: SlidingSpringInput) {
  const angle = numberOf(p.angle, '倾角')
  guard(angle > 0 && angle < 90, '斜面倾角必须大于 0° 且小于 90°。')
  const rad = (angle * Math.PI) / 180
  const s = p.sin ?? (p.cos === undefined ? Math.sin(rad) : Math.sqrt(1 - p.cos ** 2))
  const c = p.cos ?? (p.sin === undefined ? Math.cos(rad) : Math.sqrt(1 - p.sin ** 2))
  guard(
    s > 0 &&
      s < 1 &&
      c > 0 &&
      c < 1 &&
      Math.abs(s - Math.sin(rad)) < 0.006 &&
      Math.abs(c - Math.cos(rad)) < 0.006 &&
      Math.abs(s * s + c * c - 1) < 0.002,
    '请核对题给正余弦和倾角。',
  )
  return { s, c }
}
export function stickImpact(a: number, c: number, incoming: number) {
  positive(a, '受撞质量')
  positive(c, '入射质量')
  positive(incoming, '碰前速率')
  const speed = (c / (a + c)) * incoming,
    loss = ((0.5 * a * c) / (a + c)) * incoming ** 2
  close(c * incoming, (a + c) * speed, '粘合碰撞动量')
  close(0.5 * c * incoming ** 2, 0.5 * (a + c) * speed ** 2 + loss, '粘合损失')
  return { speed, loss }
}

// Stable small-phase integrals of 1−cos and φ−sin.
function integrals(x: number) {
  const r = x * x
  return x < 0.05
    ? [
        x * r * (1 / 6 - r * (1 / 120 - r * (1 / 5040 - r / 362880))),
        r * r * (1 / 24 - r * (1 / 720 - r * (1 / 40320 - r / 3628800))),
      ]
    : [x - Math.sin(x), r / 2 - 2 * Math.sin(x / 2) ** 2]
}

/** Start exactly at the downhill threshold. Relative motion is
 * harmonic but the centre of mass need not be inertial. */
function slip(D: number, b: number, k: number, G: number, F: number, trigger: number, v2: number) {
  const total = D + b
  const omega = Math.sqrt(k * (1 / D + 1 / b))
  const P = (D * v2) / total
  const residual = total * G - F
  const acceleration = Math.abs(residual) <= 32 * Number.EPSILON * (total * G + F) ? 0 : residual / total
  const z = acceleration / omega,
    beta = z / P
  guard(
    Number.isFinite(omega + P + beta) && Math.abs(beta) < 1e8,
    '速度或加速度的量级差过大，滑动极值无法可靠判定。',
  )
  const speed = (phi: number) => P * 2 * Math.sin(phi / 2) ** 2 + z * integrals(phi)[0]
  const peakPhase = 2 * Math.atan2(1, -beta)
  let endPhase: number | undefined
  if (acceleration === 0) endPhase = 2 * Math.PI
  if (acceleration < 0) {
    let left = peakPhase,
      right = 2 * Math.PI
    for (let i = 0; i < 90; i++) {
      const mid = (left + right) / 2
      if (speed(mid) > 0) left = mid
      else right = mid
    }
    endPhase = (left + right) / 2
  }
  const t1 = endPhase === undefined ? undefined : endPhase / omega
  const peakTime = peakPhase / omega
  function at(time: number) {
    guard(
      Number.isFinite(time) && time >= 0 && (t1 === undefined || time <= t1),
      '时刻超出 B 的首次同向滑动区间。',
    )
    const phi = time * omega
    const [arc, area] = integrals(phi)
    const deltaX = (b / k) * (P * omega * Math.sin(phi) + acceleration * 2 * Math.sin(phi / 2) ** 2)
    const x = trigger + deltaX,
      vB = speed(phi)
    const relativeSpeed = v2 * Math.cos(phi) + ((b * acceleration * omega) / k) * Math.sin(phi)
    const vA = vB + relativeSpeed
    const sB = (P * arc + z * area) / omega,
      sA = sB + deltaX
    const heat = F * sB
    const K0 = (D * v2 * v2) / 2,
      K = (D * vA * vA + b * vB * vB) / 2
    const dU = (k * deltaX * (trigger + x)) / 2,
      W = G * (D * sA + b * sB)
    close(
      D * vA + b * vB,
      D * v2 + total * acceleration * time,
      '合外力冲量和总动量变化',
      D * v2 + Math.abs(total * acceleration * time),
    )
    close(
      D * sA + b * sB,
      D * v2 * time + (total * acceleration * time ** 2) / 2,
      '质心位移',
      D * v2 * time + Math.abs(total * acceleration * time ** 2),
    )
    close(
      K0 + W,
      K + dU + heat,
      '滑动阶段的动能、弹性势能、重力功和摩擦热',
      K0 + Math.abs(W) + Math.abs(dU) + heat,
    )
    guard(vB >= -1e-10 * P && heat >= 0, '此时摩擦方向或滑动区间不再成立。')
    return { x, sB, sA, vA, vB: time === t1 ? 0 : vB, heat }
  }
  const peak = at(peakTime)
  close(k * peak.x + b * G, F, 'B 速率取极大时的平衡')
  const end = t1 === undefined ? undefined : at(t1)
  if (endPhase !== undefined) close(speed(endPhase), 0, 'B 首次停止', P + Math.abs(z))
  // H = K + k/2 (x−DG/k)^2, dH/dt = (D+b)G vB − F |vB|.
  // When H is below the reverse-slip barrier, B can only start downhill
  // at the same threshold, with no larger v2 than on the first slip.
  const H0 = (D * v2 ** 2) / 2 + (F - total * G) ** 2 / (2 * k),
    reverseBarrier = (F + total * G) ** 2 / (2 * k)
  const remaining = end ? H0 + residual * end.sB : undefined
  if (end && remaining !== undefined)
    close(remaining, (D * end.vA ** 2) / 2 + (k * (end.x - (D * G) / k) ** 2) / 2, '相对平衡位置的能量', H0)
  const globalPeak =
    acceleration === 0 || (remaining !== undefined && remaining < reverseBarrier * (1 - 1e-10))
  return {
    P,
    acceleration,
    omega,
    beta,
    peakPhase,
    peakTime,
    firstPeak: peak.vB,
    globalPeak,
    endPhase,
    t1,
    Q: end?.heat,
    at,
    remaining,
    reverseBarrier,
  }
}

export function solveSlidingSpring(p: SlidingSpringInput) {
  const a = positive(p.massA, 'A 的质量'),
    b = positive(p.massB, 'B 的质量'),
    c = positive(p.massC, 'C 的质量')
  const g = positive(p.gravity, '重力加速度'),
    X = positive(p.compression, '初始压缩量'),
    L = positive(p.releaseDistance, '释放距离')
  const mu = positive(p.mu, '动摩擦因数')
  const { s, c: cos } = incline(p)
  const G = g * s,
    F = b * mu * g * cos
  const D = a + c,
    k = (a * G) / X
  guard(
    Number.isFinite(k + G + F + D) && (a + b) * G <= F * (1 + 32 * Number.EPSILON),
    'B 的最大静摩擦力不足以维持碰前平衡，请核对质量、倾角和摩擦因数。',
  )
  close(k * X, a * G, 'A 的初始平衡')
  const incoming = Math.sqrt(2 * G * L)
  const { speed: v1, loss } = stickImpact(a, c, incoming)
  const trigger = Math.max(X, (F - b * G) / k),
    travel = trigger - X
  close(k * trigger + b * G, F, 'B 的滑动阈值')
  const square = v1 ** 2 + travel * (2 * G - (k * (trigger + X)) / D)
  const base = { k, F, G, trigger, incoming, v1, loss }
  if (square <= 32 * Number.EPSILON * (v1 * v1 + 2 * G * travel))
    return { ...base, motion: undefined, v2: undefined }
  const v2 = Math.sqrt(square)
  close(
    D * (v1 ** 2 / 2 + G * travel),
    (D * square) / 2 + (k * travel * (trigger + X)) / 2,
    'B 静止阶段的机械能',
  )
  return { ...base, v2, motion: slip(D, b, k, G, F, trigger, v2) }
}

type Key = 'v1' | 'v2' | 'v3' | 'Q' | 'k' | 'trigger' | 't1'
type Normalized = Omit<SlidingSpringInput, 'gravity' | 'compression'>
const decimal = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`
const coeff = tex`(?:${decimal}(?:/${decimal})?)?`
function scalar(txt: string) {
  if (!txt) return 1
  const m = txt.match(new RegExp(tex`^(${decimal})?(?:√(${decimal}))?(?:/(${decimal}))?$`))
  guard(m && (m[1] || m[2]), '请用正数、分数或根式表示参数。')
  return positive((+(m[1] || 1) * Math.sqrt(+(m[2] || 1))) / +(m[3] || 1), '数值倍数')
}
function roles(s: string) {
  const masses = new Map<string, number>()
  function set(id: string, n: string) {
    const v = scalar(n)
    guard(!masses.has(id) || masses.get(id) === v, id + ' 的质量给定不一致。')
    masses.set(id, v)
  }
  const pair =
    s.match(
      new RegExp(tex`A和B[^C。;]{0,25}?质量(?:依次|分别)?(?:为|是|=)?(${coeff})m和(${coeff})m(?![\d/])`),
    ) ?? s.match(new RegExp(tex`质量(?:分别|依次)?(?:为|是|=)?(${coeff})m和(${coeff})m的?A和B`))
  if (pair) {
    set('A', pair[1])
    set('B', pair[2])
    s = s.replace(pair[0], ' ')
  }
  for (const m of s.matchAll(new RegExp(tex`质量(?:也)?(?:为|是|=)?(${coeff})m的([ABC])`, 'g')))
    set(m[2], m[1])
  for (const m of s.matchAll(
    new RegExp(tex`(?:([ABC])的?质量(?:也)?(?:为|是|=)?|m([ABC])=)(${coeff})m(?![/\d])`, 'g'),
  ))
    set(m[1] ?? m[2], m[3])
  const massA = masses.get('A'),
    massB = masses.get('B'),
    massC = masses.get('C')
  guard(massA && massB && massC, '请分别给出 A、B、C 的质量，用 m 的正数倍表示。')
  return { massA, massB, massC }
}

function parseData(given: string) {
  guard(
    !/(?:m|g|[xXlLdD]0?|k)=[+\-\d]|初速(?:度)?(?:为|=)?[1-9]|碰前已有速度/.test(given) &&
      (given.match(/μ=/g) ?? []).length <= 1,
    '符号推导请保留 m、初始压缩量和 g，不要同时赋值或重复指定摩擦因数。',
  )
  guard(
    !/非光滑的?A|B上方释放|下往上|由下至上|下到上|A在B下|B在A上|电场|磁场|外力|绳|拉力|推力|弹性碰撞|弹性正碰|反弹|非轻质|两根|不可忽略|静摩擦因数|不忽略|高度为|竖直高度|斜面可|[不未]粘|重力不计|忽略重力|不计重力/.test(
      given,
    ),
    '存在不相容的排列、外力、碰撞或接触条件，不能使用该弹簧模型。',
  )
  guard(
    /固定/.test(given) &&
      /(?:上往下|上至下|上到下|A在B上|B在A下|A上B下)/.test(given) &&
      /A和B|A在B|B在A|A上B下/.test(given),
    '请核对斜面固定，且 A 位于 B 的上方。',
  )
  guard(
    /轻(?:质)?弹簧/.test(given) &&
      /静止|静平衡|处于平衡/.test(given.replace(/(?:由|从)?静止(?:开始|释放)/g, '')) &&
      !/非静止|不静止|初速(?:度)?不为0/.test(given),
    '需要 A、B 先静止，并用轻弹簧相连。',
  )
  guard(
    /(?:A和C|C和A|AC)(?:两者|均|都)?[^B。;]{0,15}(?:无摩擦|光滑|摩擦(?:力)?不计)|(?:不计|忽略)(?:A和C|C和A)[^B。;]{0,12}摩擦/.test(
      given,
    ),
    '需说明 A、C 与斜面间无摩擦。',
  )
  guard(
    /B[^AC。;]{0,20}动摩擦因数/.test(given) &&
      /最大静摩擦力(?:大小)?(?:等于|=)(?:其|所受的?)?滑动摩擦力|最大静摩擦力和滑动摩擦力(?:大小)?(?:相等|相同)|滑动摩擦力(?:大小)?(?:等于|=)最大静摩擦力/.test(
        given,
      ) &&
      !/最大静摩擦力[^。;]{0,12}(?:不等|不同|较大|较小)/.test(given),
    '请说明 B 与斜面间的动摩擦因数，以及最大静摩擦力等于滑动摩擦力。',
  )
  guard(
    /C[^B。;]{0,28}(?:静止释放|静止开始|无初速释放|由静止)/.test(given) &&
      /(?:A(?:的)?上方|A上侧)/.test(given) &&
      /(?:碰|撞)[^B。;]{0,10}A[^B。;]{0,9}粘|(?:C和A|A和C)[^B。;]{0,12}粘/.test(given),
    'C 应从 A 上方由静止释放，沿斜面与 A 碰后粘合。',
  )
  guard(
    !/碰撞(?:历时|时间)(?:为|很长|较长)|碰撞过程.{0,8}不可忽略/.test(given),
    '请确认碰撞可近似看成瞬时完成。',
  )
  const angle = given.match(new RegExp(tex`(?:倾角|夹角|θ)(?:θ)?(?:为|是|=)?(${decimal})°`))
  const mu = given.match(
    new RegExp(
      tex`动摩擦因数(?:为|是|=)?(?:μ(?:为|是|=)?)?((?:${decimal})?(?:√${decimal})?(?:/${decimal})?)(?![\w./√+\-])`,
    ),
  )
  guard(angle && mu && mu[1], '请用度数给出倾角，给出 B 的正动摩擦因数。')
  const X = given.match(/(?:压缩|压短)(?:了|量|长度|形变量)?(?:为|是|=)?([xXlLdD]0?)(?![A-Za-z0-9/*])/)
  guard(X && !/(?:不|未)压缩|(?:弹簧|初始)伸长/.test(given), '请用 x₀ 等符号表示 A、B 静止时的初始压缩量。')
  const length = given.match(
    new RegExp(tex`(?:相距|相隔|距A|距离(?:为|是)?|上方|上侧)(${coeff})${X[1]}(?![\w/+\-])`),
  )
  guard(length, '请给出 C 从释放处到 A 的沿斜面距离，并用初始压缩量的倍数表示。')
  const trig = (key: string) => {
    const found = given.match(
      new RegExp(tex`${key}(θ|${decimal}°)(?:为|=)((?:${decimal})?(?:√${decimal})?(?:/${decimal})?)`),
    )
    if (!found) return
    guard(
      found[2] && (found[1] === 'θ' || Number(found[1].slice(0, -1)) === +angle[1]),
      '给定三角函数值和倾角不一致。',
    )
    return scalar(found[2])
  }
  const p: Normalized = {
    ...roles(given),
    angle: +angle[1],
    mu: scalar(mu[1]),
    releaseDistance: scalar(length[1]),
    sin: trig('sin'),
    cos: trig('cos'),
  }
  return { p, length: X[1] }
}
function questions(given: string, asks: string[]) {
  const keys = new Set<Key>()
  let firstOnly = false
  for (const a of asks) {
    let matched = false
    const add = (key: Key) => {
      keys.add(key)
      matched = true
    }
    guard(
      !/若|改为|变为|证明|功率|加速度|路程|机械能|损失|动量|冲量|弹性势能|第二次|第2次|全过程|碰撞前|撞前|比值|多远|高度|周期|反弹/.test(
        a,
      ),
      '请分别给出相同条件下的速度、触发压缩量、劲度系数、首次停止时间或摩擦热。',
    )
    const speed = /速[度率]|多快|v[123]/.test(a)
    const activation = /B(?:刚|恰|即将|刚要)?(?:开始|将要)?(?:滑动|运动|启动|起动|起滑)/.test(a)
    guard(
      !/(?:A|C|粘合体)(?:的)?(?:最大|峰值)|最大(?:速度|速率)时|(?:碰撞后|粘合后)B的?速/.test(a),
      '请核对所求速度的物体和时刻。',
    )
    if (speed && /(?:共同|粘|碰后|碰撞后|撞后|撞上)/.test(a) && !activation && !/最大/.test(a)) add('v1')
    if (speed && activation && /A|粘/.test(a)) add('v2')
    if (speed && /B/.test(a) && /最大|最快|峰值/.test(a)) {
      guard(!/A的?最大|C的?最大/.test(a), '当前只求 B 的最大速率。')
      add('v3')
      firstOnly = /首次滑动|第一段|首次停止前|0到t1|0至t1|0[~～-]t1/.test(a)
    }
    if (/热量|摩擦热|生热|内能/.test(a)) {
      guard(
        /首次滑动|第一次滑动|首次停止|第一次停止|再次静止|此段|该时段|0到t1|0至t1|0[~～-]t1|t1(?:时|内|期间)/.test(
          a,
        ),
        '请明确只求 B 首次滑动到再次静止期间的摩擦热。',
      )
      if (/t1|此段|该时段/.test(a))
        guard(
          /B[^。;]{0,8}(?:开始运动|启动|开始滑动|起动)[^。;]{0,10}(?:t=0|零时刻|计时)/.test(given) &&
            /(?:再次|又|首次|第一次|重新)[^。;]{0,16}(?:零|0|静止|停)[^。;]{0,12}t1/.test(given),
          '请说明 t=0 为 B 开始运动，t₁ 为其速度再次降为零的时刻。',
        )
      add('Q')
    }
    if (/持续时间|滑动时间|多长时间|多久|t1(?:是多少|多大)|求t1/.test(a)) add('t1')
    if (/劲度系数/.test(a)) add('k')
    if (/压缩量|形变量/.test(a) && /B.{0,6}(?:启动|运动|滑动)/.test(a)) add('trigger')
    guard(matched, '此分问未识别，请明确所求物体、事件与物理量。')
  }
  guard(keys.size, '请至少给出一个明确的所求量。')
  return { keys, firstOnly }
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a
}
function fraction(x: number) {
  for (let d = 1; d <= 2048; d++) {
    const n = Math.round(x * d)
    if (Math.abs(n) <= 1e6 && Math.abs(n / d - x) <= 1e-11 * Math.abs(x)) return { n, d }
  }
}
const one = (x: number) => (x === 1 ? '' : String(x))
const divide = (top: string, bottom: string) => (bottom ? tex`\frac{${top}}{${bottom}}` : top)
function scaled(x: number, unit: string, den = '') {
  const p = fraction(Math.abs(x))
  if (!p) return tex`\approx ${divide(val(x) + unit, den)}`
  return '=' + (x < 0 ? '-' : '') + divide(x === 0 ? '0' : one(p.n) + unit, one(p.d) + den)
}
// x is the dimensionless squared coefficient. Clear square factors of
// numerator and denominator together; retain ≈ for numerical roots.
function radical(x: number, inside: string, outside = '', exact = true) {
  const p = exact ? fraction(x) : undefined
  if (!p) return tex`\approx ${val(Math.sqrt(x))}${inside ? tex`\sqrt{${inside}}` : ''}${outside}`
  let a = p.n * p.d,
    b = 1
  for (let i = 2; i * i <= a; i++)
    while (a % (i * i) === 0) {
      a /= i * i
      b *= i
    }
  const common = gcd(p.d, b)
  const root = a === 1 && !inside ? '' : tex`\sqrt{${one(a)}${inside}}`
  return '=' + divide(one(b / common) + root + outside, one(p.d / common))
}

function build(p: Normalized, symbol: string, query: ReturnType<typeof questions>): ExamReport {
  // Work in units m, X and g. Restoring units gives √(gX) for speed,
  // √(X/g) for time and mgX for heat.
  const r = solveSlidingSpring({ ...p, gravity: 1, compression: 1 })
  const { keys, firstOnly } = query
  const X = symbol.replace('0', '_0'),
    V = 'g' + X,
    T = tex`${X}/g`
  const answers: Answer[] = [],
    missing: string[] = [],
    steps: Working[] = []
  const add = (key: Key, label: string, formula: string) => {
    if (keys.has(key)) answers.push({ key, label, tex: formula })
  }
  const { massA: a, massB: b, massC: c } = p
  const conditions = [
    `A、B、C 的质量分别为 ${one(a)}m、${one(b)}m、${one(c)}m。`,
    `倾角 ${p.angle}°，初始压缩量为 ${symbol}，C 沿斜面滑过 ${one(p.releaseDistance)}${symbol} 后和 A 粘合。`,
    `只有 B 与斜面间有摩擦，μ ≈ ${+p.mu.toPrecision(7)}，最大静摩擦力等于滑动摩擦力。`,
  ]
  const checks = ['已核对初始平衡、碰撞动量与碰撞损失。']
  const finish = (): ExamReport => {
    guard(answers.length, missing.join('') || '请核对各问的计算条件。')
    return { title: '斜面上粘合碰撞与弹簧带动滑块', conditions, answers, steps, checks, missing }
  }
  const k = tex`k${scaled(r.k, 'mg', X)}`
  steps.push({
    title: '从静平衡确定弹簧',
    detail:
      '沿斜面向下为正，弹簧压缩量为正。记沿面重力加速度为 G，B 的最大静摩擦力为 F。A 的重力分量与弹力平衡。',
    tex: tex`G=g\sin\theta,\quad F=\mu m_Bg\cos\theta,\quad k${X}=m_A G,\quad ${k}`,
  })
  add('k', '弹簧劲度系数', k)
  const v1 = tex`v_1${radical(r.v1 ** 2, V)}`
  steps.push({
    title: '先求 C 入射速度，再按动量求粘合速度',
    detail:
      '用 ℓ 表示 C 沿斜面滑过的距离，M 为粘合后的总质量。按瞬时碰撞处理，仅在碰撞时忽略沿斜面的外力冲量。',
    tex: tex`u=\sqrt{2G\ell},\quad M=m_A+m_C,\quad Mv_1=m_Cu,\quad ${v1}`,
  })
  add('v1', '碰撞后的共同速率', v1)
  if ([...keys].every((k) => k === 'v1' || k === 'k')) return finish()
  const trigger = tex`x_c${scaled(r.trigger, X)}`
  steps.push({
    title: '判断 B 何时开始滑动',
    detail: 'B 静止时摩擦力向上。压缩增加到重力分量与弹力之和恰好达到最大静摩擦力时，B 才可能下滑。',
    tex: tex`m_B G+k${X}\le F,\quad m_B G+kx_c=F,\quad ${trigger}`,
  })
  add('trigger', 'B 启动的临界压缩量', trigger)
  const energy = tex`\tfrac12 Mv_2^2=\tfrac12 Mv_1^2+MG(x_c-${X})-\tfrac12 k(x_c^2-${X}^2)`
  if (!r.motion) {
    steps.push({
      title: '核对启动条件',
      detail: '在临界压缩量处，右侧可用动能不为正。弹簧达不到或不能越过该阈值，B 不会启动。',
      tex: energy,
    })
    missing.push('B 不会开始下滑，题设的启动和再停止时刻不存在。')
    return finish()
  }
  checks.push('已核对 B 静止时的弹簧储能和粘合体机械能。')
  const v2 = tex`v_2${radical(r.v2 ** 2, V)}`
  steps.push({
    title: '从碰后到 B 启动，用功和能量求速度',
    detail: 'B 还没有位移，静摩擦不做功。粘合体减少的重力势能分给了弹簧和粘合体的动能。',
    tex: energy + tex`,\quad ${v2}`,
  })
  add('v2', 'B 启动时 A 的速度（沿斜面向下）', v2)
  if (!['v3', 't1', 'Q'].some((key) => keys.has(key as Key))) return finish()
  const s = r.motion
  const balanced = s.acceleration === 0
  const v3 = tex`v_3${radical(s.firstPeak ** 2, V, '', balanced)}`
  const period = balanced
    ? radical((s.t1! / Math.PI) ** 2, T, tex`\pi`)
    : s.t1 !== undefined
      ? radical(s.t1 ** 2, T, '', false)
      : ''
  steps.push(
    {
      title: '拆开质心和相对运动',
      detail: `B 开始下滑后，弹簧力为内力。质心${balanced ? '匀速运动' : s.acceleration > 0 ? '向下加速' : '加速度沿斜面向上'}。用 P 表示启动瞬间的质心速度。`,
      tex: tex`P=\frac{Mv_2}{M+m_B},\quad a_0=G-\frac F{M+m_B}${scaled(s.acceleration, 'g')},\quad V_{\rm cm}=P+a_0t`,
    },
    {
      title: '用相对位移求弹簧振动',
      detail: '令 x 为弹簧的压缩量，两物体的加速度相减，重力项抵消。启动时 x 等于临界压缩量，相对速度为 v₂。',
      tex: tex`\ddot x+\omega^2 x=\frac F{m_B},\quad \omega^2=k\left(\frac1M+\frac1{m_B}\right)${scaled(s.omega ** 2, 'g', X)}`,
    },
    {
      title: '求振动中的相对速度',
      detail: '把压缩量的平衡位置移到方程的常数特解。结合 B 启动的临界平衡，可直接写出简谐运动的速度。',
      tex: tex`x_c-\frac F{m_B\omega^2}=-\frac{m_Ba_0}k,\quad\dot x=v_2\cos(\omega t)+\frac{m_Ba_0\omega}{k}\sin(\omega t)`,
    },
    {
      title: '合成 B 的速度',
      detail: '减去质心速度中由相对运动贡献的部分。代入临界平衡式，B 的速度和加速度在启动时均为零。',
      tex: tex`\phi=\omega t,\quad v_B=V_{\rm cm}-\frac{M\dot x}{M+m_B}=P(1-\cos\phi)+\frac{a_0}{\omega}(\phi-\sin\phi)`,
    },
  )
  checks.push('已用有量纲的运动方程核对滑动段的外力冲量、质心位移和能量收支。')
  if (s.acceleration > 0) {
    steps.push({
      title: '检查再次停止是否存在',
      detail:
        '任意正时间内第二项恒正，且随时间无界增长。足够长的理想斜面上，速度不再为零，也没有全程最大值。',
      tex: tex`a_0>0,\quad \phi-\sin\phi>0\quad(\phi>0)`,
    })
    missing.push('质心持续加速，B 启动后没有再次停止的时刻，无法按所给区间求最大速率或热量。')
    return finish()
  }
  if (keys.has('v3')) {
    steps.push({
      title: '定位第一次滑动中的速度峰值',
      detail: balanced
        ? '质心匀速，半个振动周期时余弦取最小值。一个周期后位置平移、速度和弹簧状态复原，峰值逐周期相同。'
        : '求速度导数第一次由正变负时的相位。此后速度严格下降，直到 B 首次停止。',
      tex: balanced
        ? tex`\phi_*= \pi,\quad v_{\max}=2P,\quad ${v3}`
        : tex`\beta=\frac{a_0}{P\omega},\quad \phi_*=\pi+2\arctan\beta,\quad v_{\rm peak}=P(2+\beta\phi_*)\approx ${val(s.firstPeak)}\sqrt{${V}}`,
    })
    if (!balanced && !firstOnly && s.globalPeak)
      steps.push({
        title: '说明后续速度不会超过首峰',
        detail:
          '把弹性势能零点移到 B 锁定时粘合体的平衡位置，K 表示总动能。此能量不增，首次停下后已不足以触发上滑。以后每次下滑都从同一压缩量出发，启动速度不会更大。',
        tex: tex`H=K+\tfrac12 k(x-MG/k)^2,\quad \dot H=(M+m_B)Gv_B-F|v_B|\le0,\quad H(t_1)<\frac{[F+(M+m_B)G]^2}{2k}`,
      })
    if (firstOnly || s.globalPeak) add('v3', firstOnly ? '首次滑动期间 B 的最大速率' : 'B 的最大速率', v3)
    else missing.push('可以确定首次下滑的峰值，但不能排除后续反向滑动，尚不能断言它是全程最大速率。')
  }
  if (keys.has('Q') || keys.has('t1')) {
    const time = tex`t_1${period}`
    steps.push({
      title: '确定首次停止时刻',
      detail: balanced
        ? '速度第一次重新为零发生在相位 2π。'
        : '从速度峰值到相位 2π，速度表达式单调下降且端点异号，在这一段二分求唯一零点。',
      tex: balanced
        ? tex`t_1=\frac{2\pi}{\omega},\quad ${time}`
        : tex`v_B(t_1)=0,\quad \omega t_1\approx ${val(s.endPhase!)},\quad ${time}`,
    })
    add('t1', 'B 首次滑动的持续时间', time)
    if (keys.has('Q')) {
      const heat = tex`Q${balanced ? radical((r.F * s.P) ** 2, V, 'mgt_1') : ''}${radical((s.Q! / (balanced ? Math.PI : 1)) ** 2, '', (balanced ? tex`\pi ` : '') + 'mg' + X, balanced)}`
      steps.push({
        title: '积分速度求滑距，再乘摩擦力',
        detail: balanced
          ? 'B 全程向下滑动，一个周期内余弦项的积分恰为零，故滑距为 P 乘以周期。'
          : '首次下滑期间速度非负，对两项分别积分得到滑距。摩擦热不包含粘合碰撞的损失。',
        tex: balanced
          ? tex`Q=F\int_0^{t_1}v_B\,dt=FPt_1,\quad ${heat}`
          : tex`Q=\frac F\omega\left[P(\phi-\sin\phi)+\frac{a_0}\omega\left(\frac{\phi^2}{2}+\cos\phi-1\right)\right]_{\phi=\omega t_1}`,
      })
      add('Q', '首次滑动至再次停止产生的摩擦热', heat)
    }
  }
  return finish()
}

export function parseSlidingSpring(text: string): ExamReport | null {
  const s = text
    .normalize('NFKC')
    .replace(/[\s_$]/g, '')
    .replace(/[−–]/g, '-')
    .replace(/[⁄／]/g, '/')
    .replace(/(?:小物块|物块|木块|滑块|质点)/g, '')
    .replace(/、|与|及/g, '和')
    .replace(/黏/g, '粘')
    .replace(/摩擦系数/g, '摩擦因数')
  if (
    !s.includes('斜面') ||
    !s.includes('弹簧') ||
    !/粘|碰撞|撞上|正碰/.test(s) ||
    !['A', 'B', 'C'].every((id) => s.includes(id))
  )
    return null
  const index = s.search(/\(1\)|求|计算|问[:：]/)
  guard(index > 0, '请分开写明初始条件和各问。')
  const given = s.slice(0, index)
  const asks = s
    .slice(index)
    .split(/\(\d+\)/)
    .map((x) => x.replace(/^[,。:;]+|[,。:;]+$/g, ''))
    .filter((x) => x && !/^(?:求|计算|问)$/.test(x))
  const { p, length } = parseData(given)
  return build(p, length, questions(given, asks))
}
