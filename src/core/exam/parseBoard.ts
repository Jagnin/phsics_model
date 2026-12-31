import { slopeBoard, wallBoard } from './board'
import type { ExamReport } from './types'

/**
 * Local reading for a sliding block and a finite board with end stops.
 * Bind quantities to the object in the same clause, not the order or M/m.
 * Questions select keys in the independent solver, never supply an answer.
 */
function need(condition: unknown, msg: string): asserts condition {
  if (!condition) throw Error(msg)
}
function clean(text: string) {
  return text
    .normalize('NFKC')
    .replace(/[\s\u200b-\u200d]+/g, '')
    .replace(/^第?\d+(?:题|[.、](?!\d))(?:\(\d+分\))?/, '')
    .replace(/^\(\d+分\)/, '')
    .replace(/[−–]/g, '-')
    .replace(/[⁄／]/g, '/')
    .replace(/m[·⋅]s-([12])/g, (_, n: string) => (n === '2' ? 'm/s2' : 'm/s'))
    .replace(/m\/s\^2/g, 'm/s2')
    .replace(/(?:小木块|木块|小物块|小滑块|滑块|方块)/g, '物块')
    .replace(/(?:长木板|薄木板|薄板)/g, '木板')
    .replace(/墙壁/g, '墙')
    .replace(/(?:v|V)_?0(?=[=为])/g, 'v')
    .replace(/第1次/g, '第一次')
    .replace(/第[一二三四五六七八九十\d]+问[:、]?/g, '§')
    .replace(/[(](?:[一二三四五六七八九十]|\d+)[)]/g, '§')
}
type Tag =
  | 'boardMass'
  | 'blockMass'
  | 'mu'
  | 'g'
  | 'speed'
  | 'distance'
  | 'angle'
  | 'length'
  | 'lightLength'
  | 'e'
  | 'sin'
  | 'cos'
const number = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:\/\d+(?:\.\d+)?)?`
const units: Record<string, number> = {
  kg: 1,
  千克: 1,
  公斤: 1,
  g: 0.001,
  克: 0.001,
  m: 1,
  cm: 0.01,
  mm: 0.001,
  米: 1,
  厘米: 0.01,
  毫米: 0.001,
  'm/s': 1,
  'km/h': 1 / 3.6,
  'cm/s': 0.01,
  米每秒: 1,
  '米/秒': 1,
  'm/s2': 1,
  '米/秒2': 1,
  米每二次方秒: 1,
  'N/kg': 1,
  '°': 1,
  度: 1,
}
const byUnit = Object.keys(units)
  .sort((a, b) => b.length - a.length)
  .join('|')
function ratio(raw: string) {
  const [a, b = '1'] = raw.split('/')
  const value = Number(a) / Number(b)
  need(Number.isFinite(value), '数值超出范围或分母为零。')
  return value
}
function values(given: string, alternative: string) {
  const data: Partial<Record<Tag, number>> = {}
  function put(key: Tag, v: number) {
    need(data[key] === undefined, '同一物理量有多个数值，请区分原板和换板后的条件。')
    data[key] = v
  }
  const angles: number[] = []
  const main = given.replace(
    new RegExp(
      '(sin|cos|正弦|余弦)(?:(' + number + ')(?:°|度)|θ)[=为](' + number + ')(?![.a-zA-Z\\d°])',
      'gi',
    ),
    (_, name: string, a: string, v: string) => {
      if (a) angles.push(ratio(a))
      put(/sin|正弦/i.test(name) ? 'sin' : 'cos', ratio(v))
      return ''
    },
  )
  function read(source: string, light: boolean) {
    const scan = new RegExp('(' + number + ')(' + byUnit + ')?', 'g')
    for (const hit of source.matchAll(scan)) {
      const [raw, token, u] = hit
      const before = source
        .slice(0, hit.index)
        .split(/[,。;、:]/)
        .at(-1)!
        .replace(/(?:约|是|为|=|取)+$/, '')
      const after = source.slice(hit.index! + raw.length).split(/[,。;、:]/)[0]
      const value = ratio(token) * (u ? units[u] : 1)
      need(!/^[a-zA-Z\d^/·*°%]/.test(after), '请检查数值 ' + token + ' 的单位和量纲。')
      const gravity = /(?:重力加速度|(?:^|[^A-Za-z])g)$/.test(before)
      const friction = /(?:摩擦(?:因数|系数)|μ|mu)$/.test(before)
      const restitution = /(?:恢复系数|(?:^|[^A-Za-z])e)$/.test(before)
      if (light) {
        need(/^(?:米|厘米|毫米|[cm]?m)$/.test(u) && /长|L/.test(before), '换板时仅可指定轻板长度（m）。')
        put('lightLength', value)
      } else if (gravity) {
        need(!u || /^(m\/s2|米\/秒2|米每二次方秒|N\/kg)$/.test(u), '重力加速度应使用 m/s²。')
        put('g', value)
      } else if (friction || restitution) {
        need(!u, '摩擦因数与恢复系数均为无量纲。')
        put(friction ? 'mu' : 'e', value)
      } else if (/^(kg|g|千克|公斤|克)$/.test(u)) {
        need(!/速度|倾角|距离|长|系数/.test(before.slice(-4)), '请检查质量单位。')
        const right = after.match(/^的?(?:小)?(木板|物块)/)?.[1]
        const named = before.match(/(?:木板|物块)(?!.*(?:木板|物块))/)?.[0]
        const left =
          named ||
          (/^质量/.test(before)
            ? source
                .slice(0, hit.index)
                .split(/[,。;、:]/)
                .at(-2)
                ?.match(/(木板|物块)[A-Z]?$/)?.[1]
            : undefined)
        const role = right ?? left
        need(role, '质量必须明确属于木板或物块。')
        put(role === '木板' ? 'boardMass' : 'blockMass', value)
      } else if (/^(?:[ck]?m\/[sh]|米每秒|米\/秒)$/.test(u)) {
        need(
          !/质量|距离|长度|倾角/.test(before.slice(-4)) &&
            /物块|初速|给块|块速/.test(before + after) &&
            !/木板(?:的)?(?:初速度|速度)/.test(before),
          '请明确物块的初速度（m/s）。',
        )
        put('speed', value)
      } else if (/^(?:米|厘米|毫米|[cm]?m)$/.test(u)) {
        if (/距|间隔|间距|距离/.test(before)) put('distance', value)
        else if (/板长|木板.{0,5}长|^L$/.test(before)) put('length', value)
        else throw Error('请指明长度是板长，还是木板前端与挡板的间距。')
      } else if (u === '°' || u === '度') {
        need(/倾角|坡角|θ/.test(before) || /斜面/.test(after), '请标明斜面倾角。')
        put('angle', value)
      } else throw Error('未能确认数值 ' + token + ' 的含义或单位，请核对所有已知量。')
    }
  }
  read(main, false)
  read(alternative, true)
  need(
    (data.sin === undefined) === (data.cos === undefined) && angles.every((a) => a === data.angle),
    '请同时给出该斜面角度的正弦和余弦，或省略两项。',
  )
  return data
}

function splitQuery(text: string) {
  const marker = /(?:试求|求出|求解|求|计算|试问|问|§):?/.exec(text)
  const boundary = marker?.index ?? -1
  need(boundary >= 0, '请用“求”引出要计算的物理量，并逐项列明。')
  const given = text.slice(0, boundary)
  const query = text.slice(boundary + (marker?.[0].length ?? 0)).replace(/§/g, ';')
  need(query.length, '请写清各小问的所求量。')
  return { given, query }
}
function collision(given: string, data: Partial<Record<Tag, number>>) {
  const elastic =
    /无(?:机械)?能(?:量)?损失|不损失(?:机械)?能|机械能(?:守恒|不变)|等速(?:率)?(?:反弹|弹回|返回)|完全弹性|速率不变.*(?:反向|反弹)/.test(
      given,
    )
  need(
    !/非弹性|不完全弹性|不守恒|有(?:机械)?能损失|不反弹|粘连|粘在/.test(given),
    '请用明确恢复系数说明碰撞，不要同时指定有矛盾的能量条件。',
  )
  need(elastic || data.e !== undefined, '请注明板与挡板或墙的碰撞条件，例如完全弹性或给恢复系数。')
  need(!elastic || data.e === undefined || data.e === 1, '完全弹性碰撞的恢复系数必须为 1。')
  return data.e ?? 1
}
function bookmarks(query: string, slope: boolean, light: boolean) {
  const requested = new Set<string>(),
    missing: string[] = []
  let stopping = false
  // Retain the condition in the same clause as the requested rebound height.
  const clauses = light ? query.replace(/(轻质?板),求/g, '$1求') : query
  for (const item of clauses.split(
    /[;。?]|(?<!不计)、|以及|及|(?<!物块|物块[A-Z])和(?=总|木板|最|此|过程|相对|摩擦|达到|动能|功率|平均|碰撞|位移|冲量|速度|动量|加速度)|并求|,?再求|,(?=求|木板.{0,3}最|总|相对|第一次|首次|此过程|这段)/,
  )) {
    const q = item
      .replace(/^(?:求解?|计算|试问|问|[:,])+/, '')
      .replace(/[,.:]+$/, '')
      .replace(/\((?:设|假设|已知)?物块.{0,6}(?:未|不)(?:滑离|滑出|离开)木板\)/g, '')
    if (!q) continue
    let key: string | undefined
    if (!slope) {
      if (
        /(?:首次|第一次)/.test(q) &&
        /冲量/.test(q) &&
        /墙|木板/.test(q) &&
        !/物块|木板对墙|平均|时间|方向|最[大小]|第[二三四五六七八九十\d]次/.test(q)
      )
        key = 'impulse'
      else if (
        /最短|至少|最小/.test(q) &&
        /板.{0,5}长|长度|板长/.test(q) &&
        !/时间|距离|速度|冲量|功|热量/.test(q)
      )
        key = 'minLength'
      else if (
        /相对(?:运动|滑动)|滑动/.test(q) &&
        /总|之和|合计|累计/.test(q) &&
        /时间|时长|历时|多久|用时/.test(q) &&
        !/第|碰前|碰后|距离|路程/.test(q)
      )
        key = 'totalSlipTime'
    } else {
      if (
        /(?:最大高度|最高点|最高高度|上升.{0,3}高度)/.test(q) &&
        /物块/.test(q) &&
        /碰|返|弹/.test(q) &&
        light
      )
        key = 'maxHeight'
      else if (
        /热量|摩擦热|生热/.test(q) &&
        stopping &&
        /过程|期间|这段|此|摩擦/.test(q) &&
        !/总|全程|碰前/.test(q)
      )
        key = 'heat'
      else if (
        /(?:时间|多久|用时|几秒)/.test(q) &&
        /速度.{0,5}(?:零|0)|停止|静止|停下/.test(q) &&
        /木板|板碰|板撞/.test(q) &&
        /碰|撞|反弹/.test(q) &&
        !/物块|再次|第[二三四五六七八九十\d]次/.test(q)
      ) {
        key = 'stopTime'
        stopping = true
      } else if (
        /木板|板碰|板撞/.test(q) &&
        /首次|第一次|初次/.test(q) &&
        /碰|撞/.test(q) &&
        /速度|速率/.test(q) &&
        !/后|物块|时间|距离|加速度|零|变化|方向/.test(q)
      )
        key = 'impactSpeed'
    }
    if (
      /方向|证明|判断|是否|动能|势能|冲力|功率|加速度|位移|路程|动量|比较|画出|图像|[作做]功|支持力|摩擦力|摩擦因数|机械能|碰撞次数|角度/.test(
        q,
      )
    )
      key = undefined
    if (key) requested.add(key)
    else missing.push('未能可靠对应所求量：' + q.slice(0, 60))
  }
  need(requested.size, '请明确所求量和事件。例如首次碰撞对木板的冲量大小，或木板首次碰挡板时的速率。')
  return { requested, missing }
}
function select(report: ExamReport, query: ReturnType<typeof bookmarks>) {
  const answers = Array.from(query.requested).flatMap((key) => {
    const answer = report.answers.find((a) => a.key === key)
    if (!answer && key === 'maxHeight' && report.missing.length) return []
    need(answer, '缺少该小问的求解条件，请核对板和物块的参数。')
    return [answer]
  })
  need(answers.length, report.missing[0] ?? '没有找到所求量。')
  const { title, steps, checks, conditions } = report
  return { title, steps, checks, conditions, answers, missing: [...report.missing, ...query.missing] }
}

export function parseBoard(text: string): ExamReport | null {
  const input = clean(text)
  if (!/木板/.test(input) || !/物块/.test(input) || !/墙|挡板/.test(input)) return null
  const slope = /斜面/.test(input)
  if (!slope && !/墙/.test(input)) return null
  need(input.length <= 4000, '请将题干和各小问控制在4000字内。')
  const { given, query } = splitQuery(input)
  need(
    !/弹簧|磁场|电场|牵引|拉力|推力|恒力|冲量作用|绳|粗糙(?:的)?(?:斜面|水平|地面)|风阻|阻力|传送带|斜拉|变速|多块|两个物块|两物块|另一个|再加|随时间|可移动|不固定|不光滑|墙.{0,4}运动|碰撞.{0,4}时间.{0,3}(?:较长|不短)|不(?:能|可)忽略/.test(
      given,
    ),
    '只支持光滑支承面及单一板块系统，墙和挡板须固定，无其他外力。',
  )
  const alternative =
    query.match(/(?:若|如果|现将|改用|换成)[^;。?]*(?:轻质板|轻板|质量不计)[^;。?]*/)?.[0] ?? ''
  need(
    !/若|如果|改为|改变|换成|增大|减小|保持不变/.test(query.replace(alternative, '')),
    '变更条件的分问需要另建模型，仅支持明确把原板换成轻质板。',
  )
  need(
    !alternative || (slope && !/摩擦|角度|倾角|速度|质量变为|改为|外力|拉力/.test(alternative)),
    '轻板分问应只替换板的质量和长度，其他条件不变。',
  )
  need(
    !/\d/.test(query.replace(alternative, '').replace(/减为0/g, '')),
    '所求中含未分配的数值或事件序号，无法可靠读取各小问。',
  )
  const data = values(given, alternative)
  const { boardMass, blockMass, g, mu } = data
  need(boardMass && blockMass, '请分别给出木板与物块质量（kg）。')
  need(g && g > 0, '请给出重力加速度 g（m/s²）。')
  need(
    mu !== undefined && /动摩擦|摩擦因数|摩擦系数|μ/.test(given) && !/静摩擦/.test(given),
    '请明确物块与木板间的动摩擦因数。',
  )
  const restitution = collision(given, data)
  const common = { boardMass, blockMass, mu, g, restitution }
  const asks = bookmarks(query, slope, !!alternative)
  if (slope) {
    need(
      /光滑.{0,8}斜面|斜面.{0,6}光滑/.test(given) &&
        /底(?:部|端)|下端|坡底/.test(given) &&
        /挡板/.test(given),
      '请明确光滑斜面底部设有固定挡板。',
    )
    need(
      /(?:从|由)静止|静止.{0,5}释放/.test(given) &&
        /一起|同时|共同|两者|二者|均/.test(given) &&
        data.speed === undefined,
      '请说明物块与木板同时从静止释放。',
    )
    need(
      /上端|顶端|最高端/.test(given) && /前端|下端|板头/.test(given) && data.distance,
      '请明确物块在板的上端，给出板前端到挡板的初始间距。',
    )
    need(data.angle, '请明确斜面倾角（°）。')
    if (asks.requested.has('stopTime') || asks.requested.has('heat'))
      need(
        data.length || /(?:未|不|不会)(?:滑离|离开|滑出|脱离|掉下)|木板.{0,3}足够长|始终在板上/.test(input),
        '请注明木板足够长或物块未滑离木板，或给出原板长度。',
      )
    if (alternative) {
      need(
        data.lightLength && /轻板|轻质板|质量不计/.test(alternative),
        '请注明换成质量可忽略的轻质板，并给出轻板长度。',
      )
      need(
        /物块.{0,12}(?:撞|碰)|板块.{0,12}(?:撞|碰)|(?:二者|两者).{0,12}(?:撞|碰)/.test(given) &&
          restitution === 1,
        '轻板分问还需要物块与挡板等速率反弹。',
      )
    }
    return select(
      slopeBoard({
        ...common,
        distance: data.distance,
        angle: data.angle,
        length: data.length,
        lightLength: data.lightLength,
        sin: data.sin,
        cos: data.cos,
      }),
      asks,
    )
  }
  need(
    data.angle === undefined &&
      data.distance === undefined &&
      data.length === undefined &&
      data.cos === undefined,
    '两墙模型不使用给定板长、墙距或夹角，请核对条件。',
  )
  need(
    /光滑.{0,6}水平|水平.{0,6}光滑/.test(given) &&
      /(?:两侧|两面|左右|两堵|两道|两墙)/.test(given) &&
      /固定/.test(given),
    '请明确木板在光滑水平面上，两侧均有固定墙。',
  )
  need(
    /左端/.test(given) &&
      /左(?:侧|边)?墙/.test(given) &&
      /静止|静靠|静置/.test(given.replace(/相对静止/g, '')),
    '请说明木板起初静靠左墙、物块在板的左端。',
  )
  need(data.speed && /向右|朝右/.test(given) && !/向左/.test(given), '请给出物块向右的水平初速度（m/s）。')
  need(
    /(?:每次|每回|各次|均|总是|都)/.test(given) &&
      /(?:碰撞|撞墙|碰墙|撞到墙|撞击)前.{0,20}(?:共速|同速|相对静止|速度相同|速度相等)|(?:共速|同速|相对静止).{0,10}(?:碰墙|撞墙)/.test(
        given,
      ) &&
      !/(?:不|未|没有)(?:能|会)?(?:达到|实现)?(?:共速|同速|相对静止)/.test(given),
    '请核对木板每次碰墙前，板块都已具有相同速度。',
  )
  need(
    /物块[^。;]{0,18}(?:不(?:发生|会)?|未)(?:碰撞|碰|撞)/.test(given) &&
      /未滑离|不(?:会)?(?:滑离|滑出|离开|掉|脱离)|没有.{0,8}掉下|始终.{0,6}板上/.test(given),
    '请注明物块一直留在板上，且不与墙碰撞。',
  )
  return select(wallBoard({ ...common, blockSpeed: data.speed }), asks)
}
