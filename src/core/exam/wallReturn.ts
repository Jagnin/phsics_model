import { close, guard, tex, val } from '../modBase'
import type { Answer, ExamReport, Working } from './types'

/**
 * At first impact choose units m (board mass), v₀ and μg. The load has
 * mass R=M/m. Friction at the floor reverses when the board reverses.
 * Speeds, lengths and times below are coefficients in these units.
 */
export function wallReturnFactors(R: number, beta: number) {
  guard(Number.isFinite(R) && R > 1 && R <= 1e6, '单墙模型要求物块质量 M 大于板质量 m，且质量比不超过 10⁶。')
  guard(
    Number.isFinite(beta) && beta >= 0 && beta <= 1,
    '地面与板间的摩擦因数应在 0 到 μ 之间，才能保证碰墙前两者一起向右滑行。',
  )
  const clearance = 2 / (R + 1)
  const floor = beta * (1 + R),
    A = R + floor,
    B = R - floor
  const t1 = 1 / A,
    x1 = t1 / 2,
    u = (A - 1) / A
  const held = B <= 8 * Number.EPSILON * R
  const syncTime = held ? u : u / (1 + B)
  const xSync = held ? 0 : (B * syncTime ** 2) / 2
  const early = !held && xSync >= x1
  const t2 = early ? Math.sqrt((2 * x1) / B) : syncTime
  const x2 = early ? x1 : xSync,
    w = held ? 0 : B * t2
  const d = x1 - x2
  const square = w * w - 2 * beta * d
  const stalled = Math.abs(square) <= 32 * Number.EPSILON * Math.max(w * w, 2 * beta * d)
  const returns = !held && (early || (!stalled && square > 0))
  const returnSpeed = returns ? Math.sqrt(square) : 0
  const x3 = held ? 0 : returns || stalled ? d : (w * w) / (2 * beta)
  const finalGap = held ? x1 : returns || stalled ? 0 : -square / (2 * beta)
  const y1 = t1 * (1 - t1 / 2),
    y2 = t2 * (u - t2 / 2)
  const loss = R * (y1 + x1 + y2 - x2) + floor * (x1 + x2 + x3)
  const blockEnd = early ? u - t2 : returnSpeed
  close((1 + R) / 2, 0.5 * (returnSpeed ** 2 + R * blockEnd ** 2) + loss, '地面及板块两处摩擦耗能')
  close(x1, x2 + x3 + finalGap, '板的分段位移')
  close(R - 1 + floor * t1, R * u, '板左滑阶段的动量', R + 1)
  if (!held) close(R * u - floor * t2, R * (u - t2) + w, '板向右加速阶段的动量', R + 1)
  if (!early) close(w, u - t2, '板块共速条件', u)
  guard(
    finalGap >= 0 && Number.isFinite(finalGap) && Number.isFinite(returnSpeed),
    '回程的速度或间距校验失败。',
  )
  return { clearance, A, B, t1, x1, u, held, early, t2, x2, w, x3, returns, returnSpeed, finalGap }
}

// Prefer an exact small fraction in a symbolic answer. Long decimal
// coefficients carry an explicit approximation sign.
function fraction(x: number) {
  for (let d = 1; d <= 10000; d++) {
    const n = Math.round(x * d)
    if (Number.isSafeInteger(n) && Math.abs(n / d - x) <= 1e-12 * Math.abs(x)) {
      return d === 1 ? String(n) : tex`\frac{${n}}{${d}}`
    }
  }
}
const lengthUnit = tex`\frac{v_0^2}{\mu g}`
function expression(x: number, speed = false) {
  const unit = speed ? 'v_0' : lengthUnit
  const exact = fraction(x)
  if (exact !== undefined) return x === 0 ? '=0' : tex`=${exact === '1' ? '' : exact}${unit}`
  if (speed) {
    const squared = fraction(x * x)
    if (squared) return tex`=\sqrt{${squared}}v_0`
  }
  return tex`\approx ${val(x)}${unit}`
}
export function wallReturn(R: number, beta: number): ExamReport {
  const p = wallReturnFactors(R, beta)
  const { A, B, t1, x1, u, held, early, t2, x2, w, x3, returns, returnSpeed, finalGap } = p
  const answers: Answer[] = [
    {
      key: 'clearance',
      label: '光滑地面时的最小初始间距',
      tex: tex`\ell_{\min}=\frac{2m v_0^2}{(M+m)\mu g}`,
    },
    {
      key: 'returns',
      label: returns ? '会再次撞墙' : finalGap === 0 ? '恰好到墙时停下，无第二次撞击' : '不会再次撞墙',
      value: Number(returns),
    },
    returns
      ? {
          key: 'returnSpeed',
          label: '再次撞墙前板的速度（向右）',
          tex: tex`v_{\rm hit}${expression(returnSpeed, true)}`,
        }
      : { key: 'finalGap', label: '板停下后的右端间距', tex: tex`d_{\rm f}${expression(finalGap)}` },
  ]
  const steps: Working[] = [
    {
      title: '先看光滑地面',
      detail:
        '向右为正。首碰只改变板速，板由向右变成等速向左。物块相对板向右滑动，直到二者以正速度一起向右。',
      tex: tex`v_{\rm rel,0}=2v_0,\quad a_{\rm rel}=-\mu g(1+M/m),\quad v_c=\frac{M-m}{M+m}v_0>0`,
    },
    {
      title: '初始间距须容下全部滑移',
      detail: '共速后板块一起返回墙边，物块与右端的距离保持不变。用相对速度降到零之前的滑移量确定下限。',
      tex: tex`\ell_{\min}=\frac{(2v_0)^2}{2\mu g(1+M/m)}=\frac{2mv_0^2}{(M+m)\mu g}`,
    },
    {
      title: '换成粗糙地面，先统一单位',
      detail:
        '以下小写时间、速度、位移依次以 v₀/(μg)、v₀、v₀²/(μg) 为单位。板左滑时上下两处摩擦都向右，物块则向右减速。',
      tex: tex`R=M/m=${val(R)},\quad \beta=\mu_{\rm floor}/\mu=${val(beta)},\quad A=R+\beta(1+R)=${val(A)}`,
    },
    {
      title: '求板向左退到最远处的距离',
      detail: '板速度由 −1 增至 0 时，物块仍向右运动。记板左移的距离为 x₁，物块此时的速度为 u。',
      tex: tex`t_1=1/A=${val(t1)},\quad x_1=t_1/2=${val(x1)},\quad u=1-t_1=${val(u)}`,
    },
  ]
  if (held) {
    steps.push({
      title: '地面静摩擦足以抵住板',
      detail: '物块在静止的板上继续向右滑至停下，板不再靠近墙。',
      tex: tex`B=R-\beta(1+R)=${val(B)}\le0,\quad d_{\rm f}=x_1${lengthUnit}${expression(finalGap)}`,
    })
  } else {
    steps.push({
      title: '比较再次碰墙与共速的先后',
      detail:
        '板开始右移，地面对板的摩擦随之向左。先假设没有墙，求共速时板向右走过的距离，再与左退距离相比。',
      tex: tex`B=R-\beta(1+R)=${val(B)},\quad t_c=\frac{u}{1+B},\quad x_c=\tfrac12 B t_c^2 ${early ? '\\ge' : '<'} x_1`,
    })
    if (early)
      steps.push({
        title: '板在共速之前或恰好共速时撞墙',
        detail: '板从最左点到墙始终向右加速，直接由位移求速度。',
        tex: tex`v_{\rm hit}=v_0\sqrt{2B x_1}${expression(returnSpeed, true)}`,
      })
    else {
      steps.push({
        title: '先达到共同速度',
        detail:
          '之后板块的总动量只受地面摩擦影响。板块间静摩擦足以使物块和板保持共同速度，比较到墙所需的动能和剩余动能。',
        tex: tex`t_2=${val(t2)},\quad x_2=x_c=${val(x2)},\quad w=B t_2=${val(w)},\quad D=x_1-x_2=${val(x1 - x2)}`,
      })
      steps.push(
        returns
          ? {
              title: '到墙时仍有正速度',
              detail: '共速后一起右行至墙。代回速度单位得到撞墙前板的速度。',
              tex: tex`v_{\rm hit}=v_0\sqrt{w^2-2\beta D}${expression(returnSpeed, true)}`,
            }
          : {
              title: finalGap > 0 ? '停止时仍有间距' : '恰在墙边停止',
              detail: '将板向左的位移大小减去向右两段的路程，并恢复长度单位。',
              tex: tex`x_3=\frac{w^2}{2\beta}=${val(x3)},\quad d_{\rm f}=(D-x_3)${lengthUnit}${expression(finalGap)}`,
            },
      )
    }
  }
  return {
    title: '板块弹性撞墙后的回程',
    conditions: [
      '木板质量 m，物块质量 M > m，板块间动摩擦因数 μ > 0',
      '板块共速向右，板首碰固定墙时速率为 v₀，碰撞瞬间块速不变',
      '粗糙地面情形按最大静摩擦力等于滑动摩擦力计算，板足够长',
    ],
    answers,
    steps,
    missing: [],
    checks: ['已核对板的总位移、分段动量变化和两处摩擦的耗能。'],
  }
}

// Parse a numeric multiplier of a named quantity, with optional fractions
// on either side of that quantity (e.g. 3m/2 or 2/5 μ).
const decimal = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`
function multiplier(text: string, start: string, symbol: string, name: string) {
  const re = new RegExp(
    tex`(?:${start})(?:[（(])?(${decimal})?(?:([/:])(${decimal}))?(?:[）)])?[×*·]?${symbol}(?:/(${decimal}))?(?![\d.\wμ+×*/:倍的-])`,
    'g',
  )
  const matches = Array.from(text.matchAll(re))
  guard(matches.length === 1, '请唯一给出' + name + '。')
  const [, a, , b, c] = matches[0]
  guard(!b || a, '请补全' + name + '的分数。')
  return Number(a ?? 1) / Number(b ?? 1) / Number(c ?? 1)
}

export function parseWallReturn(text: string): ExamReport | null {
  const s = text
    .normalize('NFKC')
    .replace(/[\s\u200b-\u200d]/g, '')
    .replace(/[⁄／]/g, '/')
    .replace(/(?:墙壁|墙面)/g, '墙')
    .replace(/(?:水平地面|水平面)/g, '地面')
    .replace(/(?:长木板|平板|薄板)/g, '木板')
    .replace(/(?:小物块|小木块|小滑块|滑块|木块)/g, '物块')
    .replace(/v_?0/g, 'v0')
    .replace(/第2次/g, '第二次')
  if (
    !/墙/.test(s) ||
    !/木板/.test(s) ||
    !/物块/.test(s) ||
    !/光滑/.test(s) ||
    !/粗糙/.test(s) ||
    !/再次|第二次|再碰|再撞/.test(s)
  )
    return null
  guard(
    !/弹簧|斜面|绳|非弹性|不完全弹性|磁场|电场|挡板|墙[向以]|外力|拉力|推力|阻力|两墙|两面墙|移动.{0,3}墙|墙.{0,3}移动|可移动|不光滑|向左|静摩擦(?:因数|系数)|恢复系数|不(?:够长|足够长|一起|共同|共速|同速)|未共速/.test(
      s,
    ),
    '检测到其他作用、非弹性碰撞或运动条件，单墙模型不能直接计算。',
  )
  guard(
    /(?:质量为?m的?木板|木板(?:的)?质量为?m)/.test(s) &&
      /(?:质量为?M的?物块|物块(?:的)?质量为?M)/.test(s) &&
      /M>m|m<M|物块(?:质量)?比木板重/.test(s),
    '请注明木板质量 m、物块质量 M 且 M 大于 m。',
  )
  guard(
    /(?:物块.{0,5}板|板.{0,5}物块|板块|(?:两者|二者)间).{0,5}摩擦(?:因数|系数)(?:为|取|是|=)?μ(?![\d=])/.test(
      s,
    ) && /(?:共速|同速|一起|共同|相同.{0,5}速度).{0,8}向右|向右.{0,10}(?:共速|同速|一起|共同)/.test(s),
    '需要板块间的动摩擦因数 μ，以及首碰前两者一起向右运动的条件。',
  )
  guard(
    /弹性碰撞|弹性正碰|等速(?:率)?反弹/.test(s) &&
      /v0.{0,18}(?:墙|碰撞)|(?:墙|碰撞).{0,12}v0/.test(s) &&
      !/(?:μ|v0)=\d|[\d×*/]v0|v0[\d×*/]/.test(s.split(/粗糙/)[0]),
    '请用 v₀ 表示板与固定墙弹性碰撞前的速率。',
  )
  const rough = s.indexOf('粗糙'),
    smooth = s.slice(0, rough),
    second = s.slice(rough)
  guard(
    /地面.{0,4}光滑|光滑.{0,3}地面/.test(smooth) &&
      /右端/.test(smooth) &&
      /最小|至少|不小于/.test(smooth) &&
      /地面.{0,4}粗糙|粗糙.{0,3}地面/.test(s) &&
      /足够长|够长|很长/.test(second) &&
      /第二次|再撞|再碰|再次/.test(second) &&
      /速[度率]/.test(second) &&
      /距离|间距/.test(second),
    '请核对光滑地面的右端最小间距，以及粗糙地面上长板能否回撞、速度和最终间距等所求。',
  )
  guard(
    !/时间|冲量|能量|生热|做功|功率|加速度大小|第三次|第3次|摩擦热|动量|位移|路程|第[三四五六]问|\([3-9]\)/.test(
      s,
    ),
    '当前入口只计算最小间距、是否回撞、回撞速度或停止间距。',
  )
  const ratioSource = second.replace(
    new RegExp(tex`M(?:/m=|:m=)(${decimal})(?:[/:](${decimal}))?(?![\w./:])`, 'g'),
    (_, a: string, b?: string) => `M=${a}${b ? '/' + b : ''}m`,
  )
  const R = multiplier(ratioSource, 'M=', 'm', '物块与板的质量比 M/m')
  const ground = second
    .replace(/(?:为|是|取)?μ_?(?:地|2|['′])=/g, '为')
    .replace(new RegExp(tex`μ的(${decimal}(?:/${decimal})?)倍`, 'g'), '$1μ')
    .replace(/([\d.])倍μ/g, '$1μ')
  const beta = multiplier(
    ground,
    '(?:木板.{0,3}地面|地面.{0,3}木板|地面)(?:之间|间|的|与|上){0,3}(?:动)?摩擦(?:因数|系数)(?:为|取|是|=)?',
    'μ',
    '地面动摩擦因数相对于 μ 的倍数',
  )
  return wallReturn(R, beta)
}
