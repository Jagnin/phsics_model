import type { Body, Scene } from './types'
import type { Readings } from './parseQuantities'
import { collision, lever, mixture, pulley, railPair } from './parseGroups'
import { isStaged, parseStages } from './parseStages'
import { contactAtOrigin } from './parseStageShort'
import { motionRequests, pathLengthWords } from './parseChecks'
import { asMechanism, isMechanism } from './parseMechanism'

function need<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error('请补充' + what + '。')
  return value
}

function unsupported(reason: string): never {
  throw new Error(reason + '。请改用结构化输入，或补充条件后再试。')
}

function circuit(question: string, text: string, q: Readings): Scene {
  if (/混联|内阻|灯泡|电容|电感|开关|交流|电动机|变阻器|短路|断路|电池组|伏安/.test(text)) {
    unsupported('本地文字解析仅支持理想直流电源与定值电阻的简单串、并联')
  }
  const voltage = need(q.take('voltage'), '电源电压（V）')
  const rs = q.all('resistance')
  if (!rs.length) unsupported('请补充各电阻的阻值（Ω）')
  const series = text.includes('串联')
  const parallel = text.includes('并联')
  const count = question.replace(/两/g, '二').match(/([二三四五六七八九])个?电阻/)
  if (
    (rs.length > 1 && series === parallel) ||
    /相同|一样|均为|各为|等值|相等/.test(question) ||
    (count && '零一二三四五六七八九'.indexOf(count[1]) !== rs.length)
  ) {
    unsupported('请逐一写出各电阻的阻值，并指明串联或并联')
  }
  if (rs.length > 1 && /两端.*电压/.test(text) && !/电源电压|总电压/.test(text)) {
    unsupported('不能确定已知电压是否为电源总电压')
  }
  const bodies = rs.map(({ value }, i) => ({
    id: 'R' + (i + 1),
    resistance: value,
    from: series && i ? 'J' + i : 'P',
    to: series && i + 1 < rs.length ? 'J' + (i + 1) : 'N',
  }))
  const title = rs.length === 1 ? '欧姆定律' : series ? '串联电路' : '并联电路'
  return { domain: 'circuit', title, question, voltage, bodies, duration: q.take('time') }
}

function optics(question: string, text: string, q: Readings): Scene {
  if (!text.includes('入射角') || /界面夹角|与界面|镜面|平行玻璃|棱镜|透镜/.test(text)) {
    unsupported('请写出相对于法线的入射角，并确认光线只经过一个界面')
  }
  const angle = need(q.take('angle'), '入射角（°）')
  const indices = q.all('index').map((r) => r.value)
  if (indices.length !== 2) unsupported('请按光线传播顺序明确给出两种介质的折射率')
  return {
    domain: 'optics',
    title: '光线在界面处的折射',
    question,
    angle,
    bodies: [
      { id: 'A', index: indices[0] },
      { id: 'B', index: indices[1] },
    ],
  }
}

function fluid(question: string, text: string, q: Readings): Scene {
  const mass = need(q.take('mass'), '物体质量（kg）')
  const area = need(q.take('area'), '受力面积（m²）')
  const gravity = q.take('gravity')
  if (/斜面|加速|推力|拉力|叠放|浸没|完全浸|托住|绳|水压计|密闭|大气/.test(text)) {
    unsupported('本地文字解析仅支持水平面静压强和均匀直棱柱在液体中的自由浮沉')
  }
  if (/液体|浮力|浮沉|水中|水深|水里|液深|容器/.test(text)) {
    if (!/柱体|正方体|长方体|圆柱|棱柱/.test(text)) unsupported('请确认物体是横截面不变的直棱柱')
    const density = need(q.take('density'), '液体密度（kg/m³）')
    const depth = need(q.take('length'), '液体深度（m）')
    const volume = need(q.take('volume'), '物体体积（m³）')
    return {
      domain: 'fluid',
      title: '液体中的浮沉',
      question,
      density,
      depth,
      gravity,
      bodies: [{ id: 'A', mass, area, volume }],
    }
  }
  if (!/水平|平地|桌面|地面/.test(text)) unsupported('请明确物体静置在水平面上')
  return { domain: 'fluid', title: '水平面上的压强', question, gravity, bodies: [{ id: 'A', mass, area }] }
}

function circular(question: string, text: string, q: Readings): Scene {
  if (
    !/匀速圆周|匀速.*圆轨道/.test(text) ||
    !/半径/.test(text) ||
    /变速|竖直|绳|张力|下落|摩擦|斜面/.test(text)
  ) {
    unsupported('请确认是匀速圆周运动并注明半径')
  }
  const mass = need(q.take('mass'), '运动物体质量（kg）')
  const radius = need(q.take('length'), '圆轨道半径（m）')
  const velocity = need(q.take('speed'), '线速度（m/s）')
  return {
    domain: 'circular',
    title: '匀速圆周运动',
    question,
    duration: q.take('time'),
    bodies: [{ id: 'A', mass, radius, velocity }],
  }
}

const horizontalLaunch =
  /平抛|水平(?:方向|向右)?(?:以[\d.]+(?:m\/s|米每秒)(?:的?速度)?)?(?:抛|射|飞出|滑出|击出|打出|踢出|掷出|投出)|水平(?:初)?速度.{0,14}(?:飞出|抛出|射出|击出|打出|踢出|掷出|投出)|水平初速度/

function ballistic(question: string, text: string, q: Readings, mass?: number, gravity?: number): Scene {
  const duration = q.take('time')
  const height = q.one('length')
  const fromGround = height && /(?:距|离)(?:水平)?地面(?:的?高度)?$/.test(height.before)
  if (height && !fromGround && /水平|位移|射程/.test(height.before.slice(-4)))
    unsupported('本地抛体解析仅支持已知初始高度')
  if (
    height &&
    !fromGround &&
    !/(高|离地|距地|上方|楼顶|距水平面)/.test(height.before.slice(-8) + height.after.slice(0, 6))
  ) {
    unsupported('请明确长度表示距地面的初始高度')
  }
  const y = height?.value
  if (y !== undefined && y < 0) unsupported('初始高度不能为负')
  let angle = q.take('angle')
  let speed = q.take('speed')
  const drop = /自由落体|静止.{0,6}(释放|落下|下落|放开)|自由下落|自由落下|松手/.test(text)
  const flat = horizontalLaunch.test(text)
  const up = /竖直.{0,4}上|竖直上抛|竖直向上/.test(text)
  const down = /竖直.{0,4}下|竖直下抛|竖直向下/.test(text)
  if (/左|风速|反弹|弹起|碰地后|落地后|上升阶段|火箭|加速发射/.test(text)) {
    unsupported('本地仅支持向右或竖直的单次无阻力抛体运动')
  }
  if (drop) {
    if (speed || angle !== undefined || flat || up)
      unsupported('自由落体应从静止开始，请核对初速度和抛出方向')
    speed = 0
    angle = -90
  } else if (flat || up || down) {
    if (angle !== undefined || [flat, up, down].filter(Boolean).length !== 1) unsupported('发射方向不唯一')
    angle = flat ? 0 : up ? 90 : -90
  } else {
    if (/竖直|垂直/.test(text)) unsupported('请换算为初速度相对于水平向右方向的角度')
    angle = need(angle, '初速度相对于水平线的角度（°）')
    if (angle < -90 || angle > 90) unsupported('请以向右为正给出发射角')
    if (/向下|下抛|俯角/.test(text)) angle = -Math.abs(angle)
    else if (!/向上|上抛|仰角|水平/.test(text)) unsupported('请说明发射角的参照方向')
  }
  speed = need(speed, '抛出时的初速度（m/s）')
  if (speed < 0) unsupported('请用非负速度大小和发射方向描述抛体')
  if (duration !== undefined && /(?:求|问|计算).{0,15}(落地|飞行时间|射程)/.test(text)) {
    unsupported('请区分指定时刻和落地终点，分别提问')
  }
  if (
    duration === undefined &&
    y === undefined &&
    !/从地面|由地面|在地面|自地面|回到原|同一高度|地面上/.test(text)
  ) {
    unsupported('请补充初始高度、明确从地面抛出，或给出观察时长')
  }
  if (duration === undefined && !y && angle <= 0) unsupported('请补充距地面的初始高度或观察时长')
  if (
    duration !== undefined &&
    (y !== undefined || /从地面|由地面|在地面|自地面|地面上/.test(text)) &&
    (y ?? 0) + speed * Math.sin((angle * Math.PI) / 180) * duration - ((gravity ?? 9.8) * duration ** 2) / 2 <
      -1e-7
  )
    unsupported('该时刻物体已落地，请缩短观察时长')
  const asked = motionRequests(text).join('、')
  const horizontalRange = /水平距离|水平位移|正下方.{0,10}(?:多远|距离)|水平.{0,6}多远/.test(asked)
  if (/多远/.test(asked) && !horizontalRange)
    unsupported('请明确是在求水平距离，还是抛出点与落点之间的直线距离')
  return {
    domain: 'dynamics',
    title: drop ? '自由落体' : flat ? '平抛运动' : up || down ? '竖直抛体' : '斜抛运动',
    ...(duration === undefined &&
    horizontalRange &&
    !/时间|速度|速率|用时|高度|动能|动量|功|多久|几秒|何时/.test(asked)
      ? { targets: ['x'] }
      : {}),
    question,
    gravity,
    duration,
    ground: duration === undefined,
    bodies: [{ id: 'A', kind: 'free', speed, angle, mass, y }],
  }
}

// A distance to a landmark equals the path length only if the timing starts
// at that very landmark and the object has not reversed direction.
function startsAtReference(text: string, target: string) {
  if (
    /回头|返回|折返|往回|后退|回到|反向|倒退|折回|掉头|调头|转身|向后|改变方向|另一个|另一处|第二个|前方|后方/.test(
      text,
    )
  )
    return false
  const name = target.match(/(?:距离|离|距)([^,;。?、]{1,16}?)(?:还)?(?:有|为|是)?(?:多远|几米|多少米)/)?.[1]
  if (!name || /终点|还剩|剩余|还需/.test(name)) return false
  const origins = [
    ...text.matchAll(
      /(?:驶过|路过|经过|途经|越过|穿过|通过|跑过|跨过|骑过|滑过)([^,;。?\d]{1,22}?)(?:时|算起|开始计时)/g,
    ),
  ]
  if (origins.length !== 1) return false
  const place = origins[0][1]
  return place === name || place.endsWith('的' + name) || place === '一个' + name || place === '一处' + name
}

function rail(question: string, text: string, q: Readings, mass?: number, gravity?: number): Scene {
  const sloping = /斜面|斜坡|坡道|山坡|坡角/.test(text)
  const horizontal = /水平|平直|直线|直道|直轨|小车|汽车|列车|火车|高铁|平地|平路|冰面|匀加速|匀减速/.test(
    text,
  )
  if (!sloping && !horizontal) unsupported('请注明运动方向和轨道类型，例如水平直线或倾斜轨道')
  if (!sloping && /斜拉|斜向|仰角|俯角|向上拉|向下压|恒力.*改变方向/.test(text))
    unsupported('有垂直于轨道的额外分力，需要重新计算支持力，当前仅支持沿轨道的恒力')
  if (
    /竖直|左|悬挂|抬起|刹车|停车|停止后|停下后|转弯|撤去|撤销|分段|先.{0,30}再|同时施|第.+(?:秒|s)内/.test(
      text,
    )
  ) {
    unsupported('文字输入仅支持单一直线、恒定受力阶段')
  }
  const slope = sloping ? need(q.take('angle'), '斜面倾角（°）') : 0
  if (sloping && (slope <= 0 || slope >= 90)) unsupported('斜面倾角应在 0° 和 90° 之间')
  let speed = q.take('speed')
  const rest = /由静止|从静止|初始静止|静止.{0,6}(释放|开始|放开)|静止的|初速(?:度)?=零/.test(text)
  if (rest && speed) unsupported('同时出现静止与非零速度，请说明哪一个是初始状态')
  if (rest) speed = 0
  const mu = q.take('mu')
  const muStatic = q.take('muStatic')
  const onlyNormal =
    /(?:只|仅)(?:受到?|考虑)重力(?:与|和|、|及)(?:斜面(?:给.{1,5})?的?)?(?:支持力|法向力|弹力)(?:的?作用)?(?=[,;。]|$)/.test(
      text,
    )
  const smooth = onlyNormal || /光滑|无摩擦|不计摩擦|忽略摩擦|摩擦.{0,4}(不计|忽略)/.test(text)
  const uniform = /匀速直线|匀速运动|保持匀速/.test(text)
  let acceleration = q.take('acceleration')
  const forceInfo = q.one('force')
  const force = forceInfo?.value
  const net =
    /合力|合外力/.test(forceInfo?.before.slice(-6) ?? '') || /^的?合(?:外)?力/.test(forceInfo?.after ?? '')
  if (smooth && (mu || muStatic || /粗糙/.test(text))) unsupported('光滑条件与摩擦信息不一致')
  if (!smooth && mu === undefined && (sloping || /摩擦|粗糙/.test(text) || (force !== undefined && !net))) {
    unsupported('请补充动摩擦因数，或明确表面光滑、可忽略摩擦')
  }
  if (uniform && (force || acceleration || mu || sloping)) unsupported('无法确认匀速条件与受力是否一致')
  if (
    !sloping &&
    !uniform &&
    !smooth &&
    mu === undefined &&
    acceleration === undefined &&
    force === undefined
  ) {
    unsupported('请注明是否匀速、表面是否光滑或补充受力条件')
  }
  if (force !== undefined && mass === undefined) unsupported('已给外力，请补充物体质量（kg）')
  if (net && (sloping || mu)) unsupported('请分别提供沿轨道的外力和摩擦条件，避免重复计力')
  if (acceleration !== undefined) {
    if (sloping || force !== undefined || mu !== undefined || muStatic !== undefined)
      unsupported('请分别给出受力或运动学条件，避免重复指定加速度')
    if (/减速|反向/.test(text)) acceleration = -Math.abs(acceleration)
  } else if (!sloping && !force && !mu && /匀[加减]速|[加减]速运动/.test(text)) {
    unsupported('请给出加速度的大小和方向，或提供具体外力条件')
  }
  const uphill = /上滑(?!块)|上冲|上行|滑上|冲上|向上|沿坡上/.test(text)
  const downhill = /下滑|下行|滑下|向下|沿坡下/.test(text)
  if (sloping && speed && (uphill === downhill || speed < 0)) unsupported('请明确物体沿斜面向上还是向下运动')
  if (sloping && forceInfo) {
    if (/水平拉|水平推|水平恒|水平方向/.test(text) || !/沿斜面|沿坡/.test(text) || uphill === downhill) {
      unsupported('请用结构化输入区分外力方向和运动方向')
    }
  }
  if (forceInfo && /阻力|摩擦力|反向/.test(text.replace(/(?:忽略|不计|无)(?:空气)?阻力/g, ''))) {
    unsupported('请明确摩擦因数，其他反向恒力请在结构化输入中给出带符号的数值')
  }
  const duration = q.take('time')
  const target = motionRequests(text).join('、')
  const pathLength =
    pathLengthWords.test(target) &&
    !/速度|速率|位移|能量|动量|动能|功|力|时间|多久|何时|几秒|高度/.test(target)
  const referenced = /相距|相隔|距(?!离)|离.{1,20}(?:多远|多少米|几米)|终点|还剩|剩余|还需|落后|相对/.test(
    target,
  )
  if (
    pathLength &&
    referenced &&
    (sloping ||
      force !== undefined ||
      mu ||
      speed === undefined ||
      speed < 0 ||
      !duration ||
      speed + (acceleration ?? 0) * duration < 0 ||
      !startsAtReference(text, target))
  )
    unsupported('路程与距某点的距离含义不同，请给出参考位置与运动方向')
  const initial =
    duration === undefined &&
    /加速度|支持力|摩擦力|合力/.test(target) &&
    !/位移|路程|时间|多久|速率|(?<!加)速度|能量|动能|功|多远|距离|几米|多少米/.test(target)
  // The downhill acceleration is independent of speed while kinetic friction acts.
  // The zero-speed limit is only equivalent if the same downhill motion would begin at rest.
  const limit =
    speed === undefined &&
    sloping &&
    initial &&
    downhill &&
    !uphill &&
    force === undefined &&
    !/停下|停止|将要|刚好|恰好|静止|减速|匀速|推力|拉力|外力/.test(text) &&
    Math.tan((slope * Math.PI) / 180) > (muStatic ?? mu ?? 0) + 1e-9
  if (sloping && /(?:只|仅)(?:受到?|考虑)重力(?:的?作用)?(?=[,。;]|$)/.test(text))
    unsupported('沿固定斜面滑动时还应受斜面的支持力，请核对受力条件')
  speed = limit ? 0 : need(speed, '初速度（m/s），或注明“从静止开始”')
  if (!initial) need(duration, '运动时长（s）')
  if (acceleration && duration && /减速/.test(text) && speed + acceleration * duration < 0) {
    unsupported('在指定时刻之前已减速到零，需明确之后的受力')
  }
  const body: Body = {
    id: 'A',
    kind: 'rail',
    speed,
    angle: uphill ? slope : -slope,
    mass,
    mu,
    muStatic,
    force,
    acceleration,
  }
  const title = sloping ? '斜面上的运动' : '水平直线运动'
  return {
    domain: 'dynamics',
    title:
      title +
      (/(?:sin|cos)/i.test(question) ? ' · 按题给三角值换算倾角' : '') +
      (limit ? ' · 初速未知，动画用零初速极限示意（1 s）' : initial ? ' · 初态分析（观察 1 s）' : ''),
    ...(initial
      ? {
          targets: [
            ...(/加速度/.test(target) ? ['initial.a'] : []),
            ...(/支持力/.test(target) ? ['initial.N'] : []),
            ...(/摩擦力/.test(target) ? ['initial.f'] : []),
            ...(/合力/.test(target) ? ['initial.F'] : []),
          ],
        }
      : pathLength
        ? { targets: ['distance'] }
        : {}),
    question,
    duration: initial ? 1 : duration,
    gravity,
    bodies: [body],
  }
}

function inverseMotion(question: string, text: string, q: Readings, mass?: number, gravity?: number): Scene {
  if (
    !/匀(?:变|加|减)?速|加速度恒定|恒定加速度/.test(text) ||
    !/水平|直线|平直/.test(text) ||
    /斜面|坡道|撤去|分段|第.+(?:秒|s)内|竖直|自由落|抛|力|摩擦|向左|反向|停下|刹车|路程/.test(
      text.replace(/重力加速度/g, ''),
    )
  ) {
    unsupported('反求运动量时，请确认沿同一直线匀变速运动，使用初速度、末速度、有向位移等明确条件')
  }
  const displacement = q.one('length')
  if (displacement && !/位移$/.test(displacement.before)) unsupported('请明确长度是有方向的总位移')
  const finalSpeed = q.take('finalSpeed')
  const initial = q.one('speed')
  if (initial && !/初速(?:度)?$/.test(initial.before)) unsupported('反求运动量时请明确区分初速度与末速度')
  const fromRest = /从静止|由静止|初始静止/.test(text)
  if (fromRest && initial?.value) unsupported('从静止出发的初速度须为零')
  const speed = fromRest ? 0 : initial?.value
  let acceleration = q.take('acceleration')
  if (/匀速直线|直线匀速/.test(text)) {
    if (acceleration) unsupported('匀速运动的加速度应为零')
    acceleration = 0
  }
  if (/匀减速/.test(text) && acceleration !== undefined) acceleration = -Math.abs(acceleration)
  const duration = q.take('time')
  if ([acceleration, displacement, finalSpeed, speed, duration].filter((x) => x !== undefined).length < 3)
    unsupported('初速度、加速度、末速度、位移、时间至少要给出三个独立的条件')
  return {
    domain: 'dynamics',
    title: '匀变速直线运动的反求',
    question,
    gravity,
    duration,
    displacement: displacement?.value,
    finalSpeed,
    bodies: [{ id: 'A', kind: 'rail', angle: 0, mass, speed, acceleration }],
  }
}

function motion(question: string, text: string, q: Readings): Scene {
  const gravity = q.take('gravity')
  const mass = q.take('mass')
  if (gravity === undefined && /月球|火星|水星|星球|失重|外太空|宇宙/.test(text))
    unsupported('请明确该环境的重力加速度')
  if (
    q.has('finalSpeed') ||
    (q.has('length') &&
      /位移/.test(text) &&
      !/抛|自由落体|下落|落下|落地|飞出/.test(text) &&
      !horizontalLaunch.test(text))
  ) {
    if (!mass && /(?:求|计算|问).*(?:动量|动能|力|功|冲量)/.test(text)) unsupported('请补充质量')
    return inverseMotion(question, text, q, mass, gravity)
  }
  if (
    /求.{0,8}(?:初速|质量|动摩擦因数|倾角)/.test(text) ||
    (/平均速度|平均速率|路程/.test(text) && /抛|落体|下落|落下/.test(text))
  ) {
    unsupported('本地运动学解析仅支持由已知初始条件求末状态')
  }
  if (
    !mass &&
    /(?:求|计算|问).*(?:动量|[动势]能|机械能|功|支持力|重力(?!加速度)|合力|摩擦力|受力|冲量)/.test(text)
  ) {
    unsupported('计算力、动量或能量需要提供质量（kg）')
  }
  if (
    /阻力|有风|风力/.test(
      text.replace(/(?:忽略|不计|无|不考虑)(?:空气)?阻力|(?:空气)?阻力(?:可忽略|不计|忽略)/g, ''),
    )
  ) {
    unsupported('当前不处理阻力随速度变化的情形')
  }
  if (/抛|自由落体|自由下落|竖直|松手|下落|落下|落地|飞出/.test(text) || horizontalLaunch.test(text)) {
    return ballistic(question, text, q, mass, gravity)
  }
  return rail(question, text, q, mass, gravity)
}

export function asScene(question: string, text: string, q: Readings): Scene {
  if (/如图|见图|图示|图中|下图|如右|多选|正确的是|错误的是/.test(text)) {
    unsupported('本地文字规则无法读取示意图或选项，请写明几何、连接和全部已知量')
  }
  let scene: Scene
  if (/磁场|电场|带电|波长|核反应/.test(text)) unsupported('本地文字规则暂不支持该类物理现象')
  if (isMechanism(text, q)) scene = asMechanism(question, text, q)
  else if (isStaged(text, q)) scene = parseStages(question, text, q)
  else if (/定滑轮/.test(text) && /悬挂|悬吊/.test(text)) scene = railPair(question, text, q)
  else if (/滑轮/.test(text)) scene = pulley(question, text, q)
  else if (/碰撞|相撞|正碰|撞上|碰后|撞后|撞在一起/.test(text))
    scene = q.has('length') ? collision(question, text, q) : contactAtOrigin(question, text, q)
  else if (/杠杆/.test(text)) scene = lever(question, text, q)
  else if (/吸热|比热|温度|绝热|混合/.test(text)) scene = mixture(question, text, q)
  else if (/电阻|电路|串联|并联|电压|电流/.test(text)) scene = circuit(question, text, q)
  else if (/折射|入射角|全反射/.test(text)) scene = optics(question, text, q)
  else if (/压强|浮力|浮沉/.test(text)) scene = fluid(question, text, q)
  else if (/圆周|圆轨道|向心/.test(text)) scene = circular(question, text, q)
  else if (/弹簧|轻绳|细绳|绳子|相连|木板|小球和|两物体|两个|两辆|两块|两球|小车和|甲乙/.test(text))
    unsupported('本地文字规则暂不支持这个模型或多物体连接关系')
  else scene = motion(question, text, q)
  q.done()
  // Discard optional fields absent from the text before submitting the ordinary JSON schema.
  return JSON.parse(JSON.stringify(scene))
}
