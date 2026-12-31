import type { Actuation, Body, Scene, Surface, XYZ } from './types'
import { extract, type Readings } from './parseQuantities'
import { requireKnown } from './parseActors'
import { spatialExtras } from './parseSpatialExtras'
import { initialRopePath } from './ropePath'

export const slidingQuestion =
  '质量 1 kg、半径 0.2 m 的均匀实心球，在粗糙水平面上以 7 m/s 向右滑动，初始无自转。动摩擦因数 0.2，静摩擦因数 0.3，取 g=10 m/s²，观察 2 s。求开始纯滚动的时刻、末速率和角速度大小。'
const zero: XYZ = [0, 0, 0]
const ball = /实心球|实心小球|均匀球|小球|球体|球心/
const ground = /水平面|水平桌面|水平地面|水平地板|平地|水平地坪/
const sliding =
  /滑滚|滑动.{0,12}(?:纯滚动|无滑动|转为滚动|转入滚动)|边滑边滚|由滑到滚|开始纯滚动|滑动摩擦转|滑动停止|不再滑动|滑动到滚动/
export function isSpatialText(text: string) {
  return (
    /三维空间|空间刚体|空间力学|空间中|空间运动|三维刚体|空间碰撞|滑滚|环面|环形管道|滚阻力臂|滚动阻力臂|三角网格|凸多面体|赫兹压缩|绳路[：:]/.test(
      text,
    ) ||
    (ball.test(text) && ground.test(text) && (sliding.test(text) || /动摩擦(?:因数|系数)/.test(text))) ||
    /[(（\[［]\s*[-+−.０-９0-9][^()（）\[\]【】,，;；。]{0,18}[,，]\s*[-+−.０-９0-9][^()（）\[\]【】,，;；。]{0,18}[,，]\s*[-+−.０-９0-9][^()（）\[\]【】,，;；。]{0,18}[)）\]］]/.test(
      text,
    )
  )
}

// Replace tuples before scanning scalar units. Markers carry no digits so they
// cannot accidentally become an SI quantity or a numbered object reference.
const vectorKinds = [
  [
    'center',
    '初始质心位置|质心初始位置|初始球心|初始位置|初坐标|质心位置|质心坐标|球心位置|球心坐标|中心位置|质心|球心|中心坐标|位置',
    'm',
  ],
  ['angular', '初始角速度|初角速度|角速度|ω', 'rad/s'],
  ['linear', '质心初速度|初始速度|初速度|初速|线速度|速度|v', 'm/s'],
  ['size', '完整边长|三边长|边长|尺寸', 'm'],
  ['push', '恒外力|外力|恒力', 'N'],
  ['moment', '恒力矩|外力矩|力矩|转矩', 'N·m'],
  ['origin', '平面上一点|平面过点|经过点|面内点|面内一点|基准点', 'm'],
  ['axis', '正法向量|正法向|法向量|法线方向|法向', ''],
  ['impulse', '施加冲量|受到冲量|冲量', 'N·s'],
  ['local', '局部作用点', 'm'],
] as const
type VectorKey = (typeof vectorKinds)[number][0]
type Tuple = { key: VectorKey; value: XYZ; mark: string }
const factors: Record<string, Record<string, number>> = {
  m: { m: 1, cm: 0.01, mm: 0.001, 米: 1, 厘米: 0.01 },
  'm/s': { 'm/s': 1, 'cm/s': 0.01, 'km/h': 1 / 3.6, '米/秒': 1 },
  'rad/s': { 'rad/s': 1, '°/s': Math.PI / 180, '转/分': Math.PI / 30 },
  N: { N: 1, 牛: 1 },
  'N·m': { 'N·m': 1, 'N*m': 1, Nm: 1 },
  'N·s': { 'N·s': 1, 'N*s': 1, Ns: 1 },
  '': { '': 1 },
}
const vectorPattern = new RegExp(
  '(' +
    vectorKinds.map((v) => v[1]).join('|') +
    String.raw`)(?:矢量|向量)?(?:位于|在|为|是|=|:)*[(\[]([^()\[\]]+)[)\]]([A-Za-z0-9·*/°]+|厘米|米/秒|转/分|米|牛)?`,
  'g',
)
function tuples(raw: string) {
  const vectors: Tuple[] = []
  const clean = raw.replace(
    vectorPattern,
    (whole: string, label: string, components: string, unit: string | undefined, start: number) => {
      const [key, , required] = vectorKinds.find((v) => v[1].split('|').includes(label))!
      if ((whole.includes('(') && whole.includes(']')) || (whole.includes('[') && whole.includes(')')))
        throw Error('请用成对的括号表示向量。')
      if (
        /(?:末|最终|相对|碰后|后|终点|改变|改为|加)$/.test(raw.slice(Math.max(0, start - 2), start)) &&
        ['linear', 'angular', 'center'].includes(key)
      )
        throw Error('请明确给出质心初态，不能把末态或相对速度作为初速度。')
      const scale = factors[required][unit ?? '']
      if (typeof scale !== 'number')
        throw Error(
          label +
            '量纲不符。' +
            (required ? '请在向量括号后写 ' + required + '。' : '法线方向为无量纲向量。'),
        )
      const parts = components.split(/[,、]/)
      if (parts.length !== 3 || parts.some((p) => !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(p)))
        throw Error(label + '需要按 (X, Y, Z) 写出三个分量，单位统一放在括号后。')
      const mark = '【向量' + String.fromCharCode(0x3400 + vectors.length) + '】'
      vectors.push({ mark, key, value: parts.map((x) => Number(x) * scale) as XYZ })
      return mark
    },
  )
  if (/[(\[][^()[\]]*[,、][^()[\]]*[)\]]/.test(clean))
    throw Error('有未识别的向量，请在括号前注明质心位置、初速度、初角速度或作用力。')
  return { vectors, clean }
}

function one(items: Tuple[], key: VectorKey) {
  const found = items.filter((v) => v.key === key)
  if (found.length > 1) throw Error('同一个物体存在重复的向量，请把不同物体的条件用分号隔开。')
  return found[0]?.value
}
const norm = (v: XYZ) => Math.hypot(...v)
function spatialBody(clause: string, q: Readings, list: Tuple[], i: number, slide: boolean): Body {
  const names = clause.match(
    /(?:^|[。,:]|球|刚体|物体|长方体|圆柱)([A-J甲乙丙丁])(?=的?质量|[,。]|球|的?半径|初始|【向量)/,
  )
  const id = names?.[1] ?? String.fromCharCode(65 + i)
  const mass = requireKnown(q.take('mass'), id + '的质量（kg）')
  const size = one(list, 'size')
  const box = /长方体|正方体|方块/.test(clause),
    cylinder = /圆柱/.test(clause)
  if ([box, cylinder, ball.test(clause)].filter(Boolean).length !== 1)
    throw Error('请分别明确物体是均匀实心球、长方体还是圆柱。')
  const body: Body = { id, mass, solid: box ? 'box' : cylinder ? 'cylinder' : 'sphere' }
  if (box) body.size = requireKnown(size, '长方体完整边长向量（m）')
  else if (size) throw Error('只有长方体可用边长向量。')
  for (const l of q.all('length')) {
    if (!box && /半径$/.test(l.before) && body.radius === undefined) body.radius = l.value
    else if (cylinder && /(?:高|高度|轴长)$/.test(l.before) && body.height === undefined)
      body.height = l.value
    else throw Error('请逐项写明半径、圆柱高度或质心位置向量。')
  }
  if (!box) requireKnown(body.radius, id + '的半径（m）')
  if (cylinder) requireKnown(body.height, id + '的圆柱高度（m）')
  const center = one(list, 'center')
  const still = /(?<!非)静止|从静止/.test(clause)
  const noSpin = /无自转|不自转|初始不旋转|初始未旋转|不旋转|角速度为零/.test(clause)
  const linear = one(list, 'linear')
  let angular = one(list, 'angular')
  if (q.has('spin')) {
    if (angular || q.take('spin') !== 0) throw Error('三维角速度请按 (X,Y,Z) rad/s 填写方向分量。')
    angular = zero
  }
  const speed = q.take('speed')
  if (speed !== undefined && linear) throw Error('请只给出一种初速度条件。')
  if ((still && ((linear && norm(linear)) || speed)) || ((still || noSpin) && angular && norm(angular)))
    throw Error('静止或无自转条件与非零初速度不符。')
  if (slide) {
    if (box || cylinder) throw Error('滑滚文字题请使用均匀实心球。')
    body.center = center ?? [0, body.radius!, 0]
    const right = /向右|朝右|沿[+]?[xX]正|沿\+[xX]/.test(clause)
    const left = /向左|朝左|沿[xX]负|沿-[xX]/.test(clause)
    if (speed && (left === right || speed < 0)) throw Error('请说明初速向左或向右，或使用三维初速度向量。')
    if (linear && ((left && linear[0] >= 0) || (right && linear[0] <= 0)))
      throw Error('水平初速度的分量与文字方向矛盾。')
    if (Math.abs(body.center[1] - body.radius!) > 1e-8 || linear?.[1])
      throw Error('水平滑滚题须从接触地面开始，球心高度等于半径且初速度沿水平面。')
    if (speed !== undefined) body.linear = [left ? -speed : speed, 0, 0]
  } else {
    body.center = requireKnown(center, '初始质心位置，例如“质心(0,1,2)m”')
    if (speed !== undefined && speed !== 0) throw Error('空间运动请用初速度 (X,Y,Z) m/s 标明方向。')
  }
  body.linear ??= linear ?? (still || speed === 0 ? zero : undefined)
  body.angular = angular ?? (still || noSpin ? zero : undefined)
  requireKnown(body.linear, id + '的初速度，或明确从静止开始')
  requireKnown(body.angular, id + '的初角速度向量或无自转条件')
  body.push = one(list, 'push')
  body.moment = one(list, 'moment')
  q.done()
  return body
}

function requestKeys(s: Scene, input: string) {
  const query =
    input
      .split(/求|计算|问|试确定/)
      .slice(1)
      .join('、') ||
    input
      .split(/[,。]/)
      .filter((c) => /多少|多大|多久|何时|\?/.test(c))
      .join('、')
  if (!query) return
  const wanted = new Set<string>()
  const all = s.bodies.map((b) => b.id)
  let ids = all
  const pair = s.pairs?.length
  let event: string | undefined
  let scope = ''
  for (const part of query.split(/[、,;及和与。?]/)) {
    if (!part || /^(?:取)?(?:g|重力加速度)=/.test(part)) continue
    if (s.pairs?.[0]?.material) {
      if (/^(?:首次|第1次)(?:最大压缩量|压缩峰值)(?:多大)?$/.test(part)) {
        wanted.add('after.peak1.compression1')
        continue
      }
      if (/^(?:首次|第1次)?(?:压缩峰值|压缩极值|最大压缩|最大压缩量)时刻$/.test(part)) {
        wanted.add('at.peak1')
        continue
      }
      if (/^(?:首次|第1次)?(?:开始压缩|材料分离|分离)时刻$/.test(part)) {
        wanted.add(/分离/.test(part) ? 'at.recover1' : 'at.compress1')
        continue
      }
      if (/碰撞时刻|碰前|碰后|碰撞前|碰撞后/.test(part))
        throw Error('材料形变有接触时长，请区分开始压缩、压缩峰值和分离时刻。')
    }
    if (s.ropes?.length === 1 && /^(?:首次|第1次)?(?:绳子?|轻绳)?(?:绷紧|卸载)时刻$/.test(part)) {
      wanted.add(/绷紧/.test(part) ? 'at.tight1' : 'at.loose1')
      continue
    }
    if (s.ropes?.length === 1 && /^(?:最近|末次)?(?:绳)?张力冲量$/.test(part)) {
      if (s.ropes[0].k) throw Error('弹性绳的张力连续变化，不提供瞬时张力冲量。')
      wanted.add('ropeJ1')
      continue
    }
    if (s.pairs?.[0]?.rollingResistance && /^(?:首次|第1次)?(?:滚动停止|停止滚动)时刻$/.test(part)) {
      wanted.add('at.stop1')
      continue
    }
    if (
      /最大|最小|临界|相对|平均|方向角|反求|初始|初速度|初角速度|转角|角位移|动量|冲量|能量变化|第(?!一|1).{1,3}次|(?:碰撞|滚动)后\d/.test(
        part,
      )
    )
      throw Error('文字解析只支持观察终点的空间运动读数、首次滚动和首次碰撞时刻。')
    if (/各|两球|两物体|全部/.test(part)) ids = all
    const labels = part.match(/[A-J甲乙丙丁]/g)
    if (labels) {
      if (labels.some((id) => !all.includes(id))) throw Error('所求量引用了未声明的物体。')
      ids = labels
    }
    if (/末|最终|全程|总计|\d(?:s|秒)/.test(part)) scope = ''
    if (pair && /滚动|滑滚|不再滑动|滑动停止/.test(part) && /时刻|时间|何时|多久/.test(part)) {
      wanted.add('at.roll1')
      event = 'roll1'
      continue
    }
    if (pair && /碰撞|相撞/.test(part) && /时刻|时间|何时/.test(part)) {
      wanted.add('at.impact1')
      event = 'impact1'
      continue
    }
    if (/滚动(?:时|后|前)/.test(part)) event = 'roll1'
    else if (/(?:碰|碰撞|相撞)(?:前|后)/.test(part)) event = 'impact1'
    if (/滚动(?:时|后|前)|(?:碰|碰撞|相撞)(?:前|后)|此时|该时刻/.test(part)) {
      if (!event || !pair || (/此时|该时刻/.test(part) && event === 'impact1'))
        throw Error('请明确首次事件名称和前、后读数。')
      scope = (/前/.test(part) ? 'before.' : 'after.') + event + '.'
    } else if (/碰撞时|发生冲击|第.+次/.test(part)) throw Error('请明确询问首次碰撞前或后的读数。')
    if (pair && /滑速|滑动速度/.test(part)) {
      wanted.add(scope + 'slip1')
      continue
    }
    if (s.pairs?.[0]?.rollingResistance !== undefined && /滚阻力矩|滚动阻力矩|滚阻耗散|滚阻损耗/.test(part)) {
      wanted.add(scope + (/力矩/.test(part) ? 'rollingM1' : 'Qr'))
      continue
    }
    if (s.pairs?.[0]?.material && /材料势能|材料耗散|压缩量/.test(part)) {
      wanted.add(scope + (/势能/.test(part) ? 'Uc' : /耗散/.test(part) ? 'Qd' : 'compression1'))
      continue
    }
    if (
      s.ropes?.length === 1 &&
      /^(?:末态?|最终)?(?:弹性绳|绳子?|轻绳)?(?:的)?(?:张力|拉力|松弛量|余绳长度|总包角|包角|伸长量|弹性势能|路长度?|路径长度?|实际路径长|几何长度)(?:大小)?$/.test(
        part,
      )
    ) {
      const r = s.ropes[0]
      if (/伸长量|势能/.test(part) && !r.k) throw Error('计算绳的伸长和储能需要给出原长、劲度系数。')
      if (/包角/.test(part)) {
        const count = r.points.filter((p) => p.radius).length
        if (!count || (count > 1 && !/总包角/.test(part)))
          throw Error('请注明滑轮的几何与绕向。多轮文字题可查询总包角。')
      }
      wanted.add(
        scope +
          (/松弛|余绳/.test(part)
            ? 'slack1'
            : /包角/.test(part)
              ? 'wrap1'
              : /伸长/.test(part)
                ? 'stretch1'
                : /势能/.test(part)
                  ? 'ropeU1'
                  : /长/.test(part)
                    ? 'path1'
                    : 'tension1'),
      )
      continue
    }
    if (s.ropes?.some((r) => r.k) && /^(?:绳的|绳索|弹性绳)?总弹性势能$/.test(part)) {
      wanted.add(scope + 'Urope')
      continue
    }
    if (s.joints?.length === 1 && /关节力|约束力|铰链力|连杆力/.test(part)) {
      if (/力矩/.test(part) && s.joints[0].kind !== 'hinge') throw Error('仅铰链可查询约束力矩。')
      wanted.add(scope + (/力矩/.test(part) ? 'jointM1' : 'jointF1'))
      continue
    }
    if (pair && /摩擦力/.test(part)) {
      wanted.add(scope + 'f1')
      continue
    }
    if (pair && /支持力|正压力/.test(part)) {
      wanted.add(scope + 'N1')
      continue
    }
    if (pair && /摩擦生热|摩擦热/.test(part)) {
      wanted.add(scope + 'Q')
      continue
    }
    if (pair && /碰撞损失|冲击损失/.test(part)) {
      wanted.add(scope + 'loss')
      continue
    }
    if (/总动能/.test(part)) {
      wanted.add(scope + 'Ktotal')
      continue
    }
    let keys: string[]
    const axis = part.match(/[xXyYzZ]/)?.[0].toLowerCase()
    if (/转动动能/.test(part)) keys = ['Kr']
    else if (/动能/.test(part)) keys = ['K']
    else if (/角加速度/.test(part))
      keys = axis ? ['alpha' + axis] : /大小/.test(part) ? ['alpha'] : ['alphax', 'alphay', 'alphaz']
    else if (/加速度/.test(part)) keys = axis ? ['a' + axis] : /大小/.test(part) ? ['a'] : ['ax', 'ay', 'az']
    else if (/位移/.test(part)) keys = axis ? ['d' + axis] : ['dx', 'dy', 'dz']
    else if (/角速度/.test(part))
      keys = axis ? ['w' + axis] : /大小/.test(part) ? ['omega'] : ['wx', 'wy', 'wz']
    else if (/速率|速度大小/.test(part)) keys = ['v']
    else if (/(?<!加)速度/.test(part)) keys = axis ? ['v' + axis] : ['vx', 'vy', 'vz']
    else if (/位置|坐标/.test(part)) keys = axis ? [axis] : ['x', 'y', 'z']
    else throw Error('请明确可核对的所求量，例如“求末速率和角速度大小”。')
    for (const id of ids)
      for (const key of keys) wanted.add(scope + key + (all.indexOf(id) ? all.indexOf(id) + 1 : ''))
  }
  if (wanted.size) s.targets = [...wanted]
}

export function parseSpatial(question: string): Scene {
  if (/环面|环形管道/.test(question))
    throw Error('请在空间模型的曲面中选择环面，填入中心、对称轴、大圆半径和小管半径，并指定内外侧。')
  if (/网格|多面体|三角面|模型文件|\bOBJ\b/i.test(question))
    throw Error('请用空间模型表单导入本地 OBJ 或输入顶点及面，凸多面体还须给主惯量。')
  const { raw, rollingResistance, material, ropes, joints, fit } = spatialExtras(
    question.normalize('NFKC').replace(/\s+/g, '').replace(/[−–]/g, '-'),
  )
  const { vectors, clean } = tuples(raw)
  const { input, quantities: q } = extract(clean)
  const text = input.split(/求|问|计算|试确定/)[0]
  const stripped = text.replace(/(?:忽略|不计|无|不考虑)空气阻力/g, '')
  if (/撤去|撤力|持续施加后|改为|作用力变化|先后|停止施力|分阶段/.test(text))
    throw Error('变力或多阶段作用请在空间模型中用定时作用设置。')
  // Only supported forces have been consumed by the vector scanner above.
  // Do not treat an unquantified force, a timed drive or an unknown pose as zero.
  if (
    /周期性|正弦|交变|随时间|变力|时变|变化的力|拉力|推力|弹力|牵引力|浮力|恒力|力矩|转矩|张力|驱动力|向心力|扭矩|电磁力|升力|初始倾斜|初态倾斜|倾斜放置|初始朝向|任意姿态/.test(
      stripped,
    ) ||
    /外力/.test(stripped.replace(/不受(?:其他|额外)?外力|无(?:其他|额外)?外力/g, ''))
  )
    throw Error('请核对初始姿态和受力。文字入口仅支持轴对齐的初态、给出向量的恒力或恒力矩，以及单次线冲量。')
  if (
    /如图|图中|见图|如右|如下图|下图|示意图|多选|弹簧|滑轮|约束绳|轻绳|阻力|风阻|磁场|电场|滚动摩擦|阻尼|空气|缆绳|柔性|非均匀|空心|薄壳|斜面|坡道|翻滚|传送带|初始姿态|初始旋转角|铰链|自旋轴|转轴|粗糙墙|引力|月球|火星/.test(
      stripped,
    ) ||
    /不(?:能|可)?忽略(?:空气阻力|重力)/.test(text)
  )
    throw Error('文字解析仅处理明确的空间初态、恒力、单次定时冲量和简单接触，请用空间模型表单核对其余条件。')
  if (vectors.some((v) => !text.includes(v.mark))) throw Error('请将已知向量写在所求问题前。')
  const ignore = /不计重力|忽略重力|失重|无重力/.test(text)
  const g = q.take('gravity')
  if (ignore && g) throw Error('忽略重力与指定非零重力加速度互相矛盾。')
  const gravity = ignore ? 0 : g
  const impulse = one(vectors, 'impulse')
  const local = one(vectors, 'local')
  if (local && !impulse) throw Error('局部作用点需要与冲量同时给出。')
  const times = q.all('time')
  const impulseMark = vectors.find((v) => v.key === 'impulse')?.mark
  if (
    times.some(
      (t) => /^(?:时|末|后)(?:立即)?【向量/.test(t.after) && !(impulseMark && t.after.includes(impulseMark)),
    )
  )
    throw Error('请在空间模型的定时作用中设置中途改变的条件。')
  let action: Actuation | undefined
  if (impulse) {
    const index = times.findIndex(
      (t) => /^(?:时|末|后)(?:立即)?【向量/.test(t.after) && t.after.includes(impulseMark!),
    )
    if (index === -1) throw Error('冲量前须写明一个绝对触发时刻，例如“0.5s时施加冲量(1,0,0)N·s”。')
    const time = times.splice(index, 1)[0].value
    action = { id: 'P', body: 'A', time, impulse, local }
  }
  if (times.length !== 1) throw Error('请补充唯一的总观察时长，例如“观察 2 s”。')
  const duration = times[0].value
  if (action && action.time > duration) throw Error('冲量触发时刻不能晚于观察终点。')
  const mu = q.take('mu'),
    muStatic = q.take('muStatic'),
    e = q.take('restitution')
  const origin = one(vectors, 'origin'),
    axis = one(vectors, 'axis')
  const slide =
    ground.test(text) && ball.test(text) && !axis && !origin && !/碰撞|相撞|反弹|抛出|下落/.test(text)
  const collision = /碰撞|相撞|相碰|撞击/.test(text)
  const multi = q.list().filter((r) => r.dim === 'mass').length > 1
  if (multi && ((!collision && !ropes.length && !joints.length) || slide || origin || axis || action))
    throw Error('多物体文字题支持两球相撞和显式绳路、关节连接，其他组合请在空间模型中组装。')
  const parts = multi ? q.groups(text) : [{ clause: text, fields: q }]
  const bodies = parts.map(({ clause, fields }, i) =>
    spatialBody(
      clause,
      fields,
      vectors.filter((v) => clause.includes(v.mark)),
      i,
      slide,
    ),
  )
  if (action) action.body = bodies[0].id
  if (bodies.some((b) => b.solid === 'cylinder') && (axis || origin || collision))
    throw Error('请在空间模型表单中明确圆柱相对平面的姿态。端面着地或非平面接触还需指定局部探针。')
  let surface: Surface | undefined
  if (slide) surface = { id: '地面', kind: 'plane', origin: zero, axis: [0, 1, 0] }
  else if (origin || axis || /平面|地板|地面|墙面|墙壁|挡板/.test(text))
    surface = {
      id: '平面',
      kind: 'plane',
      origin: requireKnown(origin, '面内点向量（m）'),
      axis: requireKnown(axis, '平面正法向量'),
    }
  if (collision && !surface && (bodies.length !== 2 || bodies.some((b) => b.solid !== 'sphere')))
    throw Error('请给出两球初态或注明碰撞平面的基准点、法向。')
  if (
    !surface &&
    !collision &&
    (mu !== undefined ||
      rollingResistance !== undefined ||
      material ||
      muStatic !== undefined ||
      e !== undefined ||
      /滑动|滚动|摩擦|接触|曲面|球面|圆柱面|抛物面/.test(text))
  )
    throw Error('给出的接触条件缺少接触对象。')
  const scene: Scene = {
    domain: 'spatial',
    title: slide ? '水平面上的滑动与滚动' : collision || surface ? '空间接触与碰撞' : '空间刚体的运动',
    question,
    gravity,
    duration,
    bodies,
  }
  if (surface) scene.surfaces = [surface]
  if (ropes.length) scene.ropes = ropes
  for (const i of fit) ropes[i].length = initialRopePath(scene, ropes[i]).length
  if (joints.length) scene.joints = joints
  if (surface || collision) {
    const smooth = /光滑|无摩擦|忽略摩擦|不计摩擦/.test(text)
    if (smooth && (mu || muStatic || /粗糙/.test(text))) throw Error('光滑接触与摩擦条件矛盾。')
    const m = mu ?? (smooth ? 0 : undefined)
    if (m === undefined) throw Error('请给出动摩擦因数，或明确接触面光滑。')
    if (material && (e || (muStatic !== undefined && m !== muStatic)))
      throw Error('材料压缩模型要求恢复系数为零，且静摩擦因数等于动摩擦因数。')
    const rest =
      material || (slide && !action && !bodies[0].push && !ropes.length && !joints.length)
        ? (e ?? 0)
        : requireKnown(e, '接触的法向恢复系数')
    scene.pairs = [
      {
        a: bodies[0].id,
        b: surface?.id ?? bodies[1].id,
        mu: m,
        muStatic,
        restitution: rest,
        rollingResistance,
        material,
      },
    ]
  }
  if (action) scene.actuations = [action]
  requestKeys(scene, input)
  return JSON.parse(JSON.stringify(scene))
}
