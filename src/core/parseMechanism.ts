import type { Body, Scene, Strike, Coupling } from './types'
import { Readings, type Reading } from './parseQuantities'
import { coefficient, requireKnown } from './parseActors'
import {
  arcWords,
  rollWords,
  smoothWords,
  makePath,
  launchAngle,
  localWords,
  ccw,
} from './parseMechanismTrack'
import { mechanismTargets } from './parseMechanismTargets'

const pinWords = /定轴|固定轴|固定转轴|铰接|绕(?:一端|端点|中心|质心|圆心|轴心)转动/
const strikeWords = /碰撞|相撞|斜碰|撞击|相碰|撞墙|斜撞|偏心碰|正碰/
const motionless = /从静止|由静止|初始静止|静止释放|静止开始/
const moving = /动滑轮/
const directions = /顺时针|逆时针/
const horizontalPlane = /水平面|水平台面|水平桌面|水平冰面/
const axisWords = /绕线|绕绳|缠绕|卷筒|绳绕|绳子绕|绕在|绕于/
const variableCurvature =
  /缓和曲线|变曲率|回旋线|曲率(?:渐变|连续|改变|变化|随)|(?:切线角|切向角).{0,16}(?:弧长|多项式|三次函数)/
const frictionalContact =
  /粗糙|碰撞摩擦|冲击摩擦|库仑摩擦|切向冲量|(?:考虑|受到|存在|具有|有)摩擦|摩擦.{0,4}(?:不能|不可)忽略|(?:不能|不可)忽略.{0,8}摩擦/

export function isMechanism(text: string, q: Readings) {
  return (
    q.has('torque') ||
    q.has('spin') ||
    q.has('inertia') ||
    variableCurvature.test(text) ||
    (strikeWords.test(text) && frictionalContact.test(text)) ||
    pinWords.test(text) ||
    rollWords.test(text) ||
    /刚体|圆弧|弧形|曲轨|曲线轨道|竖直.{0,8}圆(?:环)?轨道|圆形导轨|圆形管道|圆形滑道|圆环轨道|斜碰|偏心碰|斜撞|二维碰撞|平面碰撞/.test(
      text,
    ) ||
    (moving.test(text) && !/匀速|缓慢/.test(text)) ||
    (strikeWords.test(text) &&
      /平面内|圆盘|圆柱|半径|球心|自转|偏心|同时(?:发生)?碰撞|撞击.{0,4}端/.test(text))
  )
}

function bodyShape(text: string): Body['shape'] {
  const shapes: Body['shape'][] = []
  if (/圆盘|实心圆柱|实心轮|圆碟|圆饼/.test(text)) shapes.push('disk')
  if (/薄环|薄圆环|圆环(?!轨道)|薄壁圆筒|薄壁圆柱|圆圈/.test(text)) shapes.push('ring')
  if (/实心球|实心小球|均匀球|均质球/.test(text)) shapes.push('sphere')
  if (/细杆|直杆|细棒|直棒|刚杆|均匀杆|均质杆/.test(text)) shapes.push('rod')
  if (shapes.length > 1) throw new Error('请按物体分别描述刚体的形状。')
  return shapes[0]
}

function positiveRest(text: string, spin = false) {
  return (
    /(?<!非)静止|静止不动/.test(text.replace(/角速度为零|旋转静止|自转静止/g, '')) ||
    (spin && /无自转|不自转|无初始转动|初角速度为零|初始不转/.test(text))
  )
}
function rotationValue(r: Reading | undefined, text: string, still: boolean, spin = false) {
  if (!r) return still ? 0 : undefined
  if (still && r.value !== 0) throw new Error('静止与非零初速度不相容，须分别标明平动和转动的初始状态。')
  if (!spin) return r.value
  const context = localWords(r)
  if (!directions.test(context) && /顺时针|逆时针/.test(text) && !/力矩|扭矩|转矩/.test(text))
    return ccw(r.value, text, '角速度')
  return ccw(r.value, context, '角速度')
}

function directionAngle(clause: string, angles: Reading[], needs: boolean) {
  const rotation = angles.find((r) =>
    /初始姿态|初始朝向|初始方位|初始方向角|初始转角|初始夹角|杆角|杆与水平|姿态角|初始角度|杆的方向角/.test(
      localWords(r),
    ),
  )
  if (rotation) {
    angles.splice(angles.indexOf(rotation), 1)
    if (/与竖直|与y轴/.test(localWords(rotation))) throw new Error('杆角应从水平向右逆时针量起。')
    return ccw(rotation.value, localWords(rotation), '初始姿态')
  }
  if (!needs) return
  if (/水平向右|指向右|正向朝右/.test(clause)) return 0
  if (/水平向左|指向左|正向朝左/.test(clause)) return 180
  if (/竖直向上|指向上/.test(clause)) return 90
  if (/竖直向下|指向下/.test(clause)) return -90
  throw new Error('请注明刚体初始姿态，例如“初始杆角30°”，从水平向右逆时针计。')
}

type Setup = {
  collision: boolean
  commonShape?: Body['shape']
  commonSmooth: boolean
  commonRest: boolean
  pulley: boolean
  winch: boolean
  wall?: Strike['wall']
}

function actor(clause: string, q: Readings, setup: Setup, index: number): Body {
  const id =
    clause.match(
      /(?:^|[,;。:]|小球|小车|物体|物块|滑块|重物|圆盘|圆环|细杆|负载|悬挂|砝码|小盘|球|盘|杆|轮)([A-L甲乙丙丁戊己庚辛])(?:的)?(?=质量|初始|半径|球|车|块|位于|初速|[,。]|$)/,
    )?.[1] ?? String.fromCharCode(65 + index)
  const mass = requireKnown(q.take('mass'), id + '的质量（kg），用分号隔开各物体的条件')
  const rolling = rollWords.test(clause)
  const pin = pinWords.test(clause)
  const arc = arcWords.test(clause)
  const hanging = /悬挂|悬吊|吊着|悬着|竖直挂/.test(clause)
  const load =
    setup.pulley &&
    !/自由端|另一端|绳端|绳的末端/.test(clause) &&
    /负载|随.{0,4}动滑轮|与动滑轮|动滑轮下|动滑轮上|承重物/.test(clause)
  const vertical = load || (hanging && (setup.pulley || setup.winch))
  const plane =
    !pin && setup.collision && !arc && !rolling && !vertical && !/直线轨道|直轨|一维直线/.test(clause)
  const body: Body = { id, mass, motion: pin ? 'pin' : plane ? 'plane' : 'path' }
  let shape = bodyShape(clause) ?? setup.commonShape
  if (!shape && plane && /小球|球体|球心|球面/.test(clause)) shape = 'sphere'
  const still = positiveRest(clause) || setup.commonRest
  const spinToken = q.one('spin')
  const spin = rotationValue(spinToken, clause, positiveRest(clause, true) || setup.commonRest, true)
  const speedToken = q.one('speed')
  const speed = rotationValue(speedToken, clause, still)
  const torque = q.one('torque')
  const f = q.one('force')
  const inertiaToken = q.one('inertia')
  const inertia = inertiaToken?.value
  const muStatic = q.take('muStatic')
  if (muStatic !== undefined && !rolling) throw new Error('仅纯滚动模型可用静摩擦因数验证不打滑。')
  if (!shape && (rolling || (pin ? inertia === undefined : !!torque || inertia !== undefined || !!spinToken)))
    throw new Error('请说明是均匀圆盘、薄圆环、实心球或均匀细杆，定轴刚体也可以直接给出质心转动惯量。')
  const values: Reading[] = []
  for (const r of q.drain()) {
    if (r.dim === 'angle') {
      values.push(r)
      continue
    }
    if (r.dim !== 'length')
      throw new Error('无法把“' + r.before.slice(-7) + '”对应的已知量用于当前的刚体或约束模型。')
    const before = r.before.split(/[,;。]/).at(-1)!
    if (/(?:^|[^A-Za-z])x$|横坐标$/.test(before)) {
      if (body.x !== undefined) throw new Error(id + ' 的横坐标不唯一。')
      body.x = r.value
    } else if (/(?:^|[^A-Za-z])y$|纵坐标$|初始高度$|离地高度$/.test(before)) {
      if (body.y !== undefined) throw new Error(id + ' 的纵坐标不唯一。')
      body.y = r.value
    } else if (/偏心距$|轴心到质心距离$|轴到质心距离$/.test(before)) {
      if (!pin || body.offset !== undefined || r.value < 0)
        throw new Error('固定轴与质心间的偏心距应是唯一的非负长度。')
      body.offset = r.value
    } else if (
      shape &&
      ((/半径$/.test(before) && (!arc || /轮半径|盘半径|球半径|环半径|刚体半径|圆柱半径/.test(before))) ||
        (shape === 'rod' && /杆(?:的)?长(?:度)?$|棒长$|全长$/.test(before)))
    ) {
      if (body.radius !== undefined) throw new Error(id + ' 的半径或杆长不唯一。')
      if (shape === 'rod' && /半径$/.test(before)) throw new Error('请给出细杆的全长，用“杆长”标明。')
      body.radius = shape === 'rod' ? r.value / 2 : r.value
    } else values.push(r)
  }
  if (shape || inertia !== undefined) {
    if (shape) requireKnown(body.radius, shape === 'rod' ? id + '的杆长' : id + '的半径')
    body.shape = shape
    body.inertia = inertia
    if (rolling) {
      if (smoothWords.test(clause.replace(/光滑(?:定|动)滑轮/g, '')))
        throw new Error('光滑面没有维持纯滚动的静摩擦，请核对接触条件。')
      if (shape === 'rod' || pin || spinToken || (speed && positiveRest(clause, true)))
        throw new Error('请将纯滚动初态写成轮心速度，角速度由无滑动约束决定。')
      body.rolling = true
      body.muStatic = muStatic
    } else body.spin = requireKnown(spin, id + '的初角速度，或注明无自转、静止')
    if (torque) {
      if (/阻力矩|制动力矩|阻转/.test(localWords(torque)))
        throw new Error('请给出带方向的恒力矩；反向制动到停止需单列事件。')
      body.torque = ccw(torque.value, localWords(torque), '力矩')
    }
    if (pin) {
      if (/绕一端|一端.{0,4}铰接|端点定轴|绕端点|一端固定/.test(clause)) {
        if (shape !== 'rod' || body.offset !== undefined) throw new Error('仅均匀细杆可由端点确定偏心距。')
        body.offset = body.radius
      } else if (body.offset === undefined && !/中心|圆心|质心|中点|轴心/.test(clause))
        throw new Error('请注明定轴经过质心、细杆端点或给出偏心距。')
      if (body.offset && inertiaToken && !/质心(?:的)?转动惯量/.test(localWords(inertiaToken)))
        throw new Error('偏心转轴请明确给出质心转动惯量，避免重复计入平行轴项。')
    }
    body.rotation = directionAngle(clause, values, shape === 'rod' || !!body.offset)
  }
  if (setup.collision && (body.x === undefined || (body.y === undefined && (plane || pin))))
    throw new Error('碰撞题请逐个标出初始坐标 x、y（m），定轴物体给出轴的位置。')
  if (pin) {
    if (values.length || f || speedToken)
      throw new Error('定轴转动请给出初始姿态、角速度和力矩，不能给质心独立初速度或未定位的外力。')
    return body
  }
  body.speed = requireKnown(speed, id + '的初速度或“从静止释放”')
  if (plane) {
    if (body.speed < 0 || values.length > 1 || values.some((r) => r.dim !== 'angle') || f)
      throw new Error('平面运动需非负初速及方向角，额外外力或长度请用结构化模型。')
    body.angle = launchAngle(clause, body.speed, values[0])
  } else if (vertical) {
    if (values.length || body.speed !== 0 || /斜面|倾斜|平面|水平拉/.test(clause))
      throw new Error('竖直绳端需从静止释放，请把斜面等条件放在对应滑块的段落中。')
    body.angle = load ? 90 : -90
  } else {
    if (setup.pulley && !/斜面|斜坡|水平/.test(clause))
      throw new Error('请确认动滑轮的自由端竖直悬挂重物，或经右侧、坡顶定滑轮连接物体。')
    const smooth = setup.commonSmooth || smoothWords.test(clause.replace(/光滑(?:定|动)滑轮/g, ''))
    Object.assign(body, makePath(clause, body.speed, values, rolling, smooth))
  }
  if (f) {
    const words = localWords(f)
    if (/合力|重力|张力|支持力|绳子?的?拉力|绳端/.test(words))
      throw new Error('请单列外施恒力，绳张力由约束求出。')
    if (/斜向|斜拉|斜上|斜下/.test(words) || (/向上|向下|向左|向右/.test(words) && f.value < 0))
      throw new Error('请用正数和唯一的水平或竖直方向描述外力。')
    if (/向上|向下/.test(words)) body.fy = /向下/.test(words) ? -Math.abs(f.value) : Math.abs(f.value)
    else if (/向左|向右/.test(words)) body.fx = /向左/.test(words) ? -Math.abs(f.value) : Math.abs(f.value)
    else if (/沿切线|切向|沿轨道/.test(words)) body.force = f.value
    else throw new Error('请写出恒力方向，例如“竖直向下的外力6N”或“切向恒力3N”。')
  }
  return body
}

function coupling(bodies: Body[], text: string, settings: Setup, strands?: number): Coupling | undefined {
  if (!settings.pulley && !settings.winch) {
    if (/绳|滑轮|相连/.test(text)) throw new Error('请用结构化模型补充连接方式及广义位移系数。')
    return
  }
  if (
    !/轻绳|轻质绳|理想绳|细绳/.test(text) ||
    !/绷紧|拉紧|不可伸长|不可伸缩/.test(text) ||
    bodies.length !== 2 ||
    bodies.some((b) => b.speed || b.spin)
  )
    throw new Error('请给出绷紧的轻绳和两物体各自的质量，从静止释放，每个物体用分号隔开。')
  const other = requireKnown(
    bodies.find((b) => (settings.winch ? b.motion === 'pin' : b.motion === 'path' && b.angle === 90)),
    settings.winch ? '绕中心转动的定轴物体' : '随动滑轮升降的负载',
  )
  const free = bodies.find((b) => b !== other)!
  const hanging = free.motion === 'path' && free.angle === -90
  if (
    !hanging &&
    (settings.winch ||
      free.motion !== 'path' ||
      free.track ||
      free.angle! < 0 ||
      free.angle! >= 90 ||
      !(free.angle === 0
        ? /右侧定滑轮|向右为正|右端定滑轮/.test(text)
        : /坡顶定滑轮|斜面顶端|斜面上端|沿坡向上为正/.test(text)))
  )
    throw new Error('请注明自由端竖直悬挂，或经右侧、坡顶定滑轮连接正方向指向滑轮的滑块。')
  const term = { body: free.id, coefficient: hanging ? -1 : 1 }
  if (settings.winch) {
    if (
      other.motion !== 'pin' ||
      other.offset ||
      other.shape === 'rod' ||
      !other.radius ||
      !/不打滑|无相对滑动|无滑动/.test(text)
    )
      throw new Error('请确认绕中心定轴的圆轮与绳无相对滑动。')
    const right = /右侧|右端切线/.test(text)
    const left = /左侧|左端切线/.test(text)
    if (right === left) throw new Error('请写明轻绳从轮的左侧还是右侧竖直引出。')
    return {
      id: 'L1',
      kind: 'cable',
      terms: [{ body: other.id, angular: true, coefficient: right ? -other.radius : other.radius }, term],
    }
  }
  if (
    !/理想动滑轮|理想的动滑轮|轻质动滑轮|动滑轮.{0,5}理想/.test(text) ||
    other.angle !== 90 ||
    !/自由端|另一端|绳端|绳的末端/.test(text) ||
    strands === undefined ||
    !Number.isInteger(strands) ||
    strands < 2
  )
    throw new Error('请明确理想动滑轮的承重股数、随动滑轮升降的负载，以及自由端悬挂物。')
  return { id: 'L1', kind: 'cable', terms: [{ body: other.id, coefficient: strands }, term] }
}

function strikes(bodies: Body[], text: string, setup: Setup, e?: number): Strike[] {
  if (!setup.collision) {
    if (e !== undefined) throw new Error('恢复系数需要对应的碰撞关系。')
    return []
  }
  if (!setup.commonSmooth || /粘|黏|摩擦碰撞|非光滑|粘合|粘住/.test(text))
    throw new Error('请确认碰撞光滑、无切向冲量且碰后不粘连。')
  if (bodies.length > 2 && !/任意|全部|均为|均按|所有|各次|两两/.test(text))
    throw new Error('多物体请说明所有碰撞共用同一恢复系数。')
  if (bodies.length > 1 && setup.wall) throw new Error('物体间碰撞和墙面同时存在时请在结构化模型中逐对说明。')
  const { restitution } = coefficient(text, e)
  const result: Strike[] = []
  const offset = (b: Body) => {
    if (b.shape !== 'rod') return
    const opposite = /负端|负向端/.test(text),
      forward = /正端|正向端|自由端/.test(text)
    if (forward === opposite || bodies.filter((item) => item.shape === 'rod').length > 1)
      throw new Error('请明确碰撞点是杆的正端还是负端，或用结构化模型指定偏移。')
    return (opposite ? -1 : 1) * b.radius!
  }
  for (const [i, a] of bodies.entries()) {
    if (setup.wall) result.push({ a: a.id, wall: setup.wall, offsetA: offset(a), restitution })
    for (const b of bodies.slice(i + 1)) {
      const separation = (a.shape === 'rod' ? 0 : (a.radius ?? 0)) + (b.shape === 'rod' ? 0 : (b.radius ?? 0))
      if (
        !separation &&
        (a.motion !== 'path' || b.motion !== 'path' || a.track || b.track || a.angle !== 0 || b.angle !== 0)
      )
        throw new Error('平面碰撞请注明物体半径，质点间碰撞仅支持共线直轨。')
      if (!separation && a.x! >= b.x!) throw new Error('同一直线上请按从左至右的顺序描述质点初始位置。')
      result.push({ a: a.id, b: b.id, offsetA: offset(a), offsetB: offset(b), restitution })
    }
  }
  if (!result.length) throw new Error('请补充另一个碰撞物体或指定墙面位置。')
  return result
}

// Cable constraints act on changes in generalized coordinates, so only diagrams
// need an origin. Never infer an unknown absolute position from the illustration.
function layout(bodies: Body[], cable: Coupling, duration: number) {
  if (bodies.some((b) => b.x !== undefined || b.y !== undefined)) return false
  const [drive, free] = cable.terms
  const load = bodies.find((b) => b.id === free.body)!
  const axle = bodies.find((b) => b.id === drive.body)!
  axle.x = 0
  axle.y = 0
  load.x = drive.angular ? -drive.coefficient : free.coefficient < 0 ? 2 : -2
  load.y = 0
  if (drive.angular) {
    const lift = Math.max(0, (load.fy ?? 0) - (load.force ?? 0) - (axle.torque ?? 0) / drive.coefficient)
    load.y = -Math.max(1, 3 * axle.radius!) - (0.5 * lift * duration ** 2) / load.mass!
  }
  return true
}

function splitWall(text: string, q: Readings) {
  const wall = q
    .list()
    .filter(
      (r) => r.dim === 'length' && /(?:左墙|右墙|地面|天花板|上墙|下墙)(?:位于|坐标|在)?[xy]$/.test(r.before),
    )
  if (!wall.length) return
  const r = wall[0]
  const angle = /左墙/.test(r.before)
    ? 0
    : /右墙/.test(r.before)
      ? 180
      : /天花板|上墙/.test(r.before)
        ? -90
        : 90
  if (wall.length !== 1 || (angle % 180 === 0) !== /x$/.test(r.before) || !strikeWords.test(text))
    throw new Error('请只给出一面墙及对应坐标，例如“右墙x=3m”。')
  return { reading: r, wall: { angle, distance: r.value * (angle === 180 || angle === -90 ? -1 : 1) } }
}

export function asMechanism(question: string, input: string, q: Readings): Scene {
  const text = input.split(/求|计算|试确定|问/)[0]
  if (variableCurvature.test(text))
    throw new Error(
      '变曲率轨道请改用结构化输入。只有切线角按 3u²−2u³ 变化时才可设置 smooth=true，并给出质心弧长与有向转角。',
    )
  if (strikeWords.test(text) && frictionalContact.test(text.replace(/无切向冲量|没有摩擦|不考虑摩擦/g, '')))
    throw new Error(
      '请区分台面摩擦与碰撞摩擦。平面圆形刚体的单点粗糙冲击请在结构化输入中明确恢复系数和 strikes 的 friction。',
    )
  if (/(?:方向|转向|弯向|角速度|初速度|质量|半径)(?:尚未给出|不明|未知|待定|不确定)/.test(text))
    throw new Error('请补全未确定的已知条件，尤其是速度方向和轨道弯向。')
  if (
    /(?<!不)打滑|(?:转轴|轮轴|轴承|滑轮|铰链).{0,6}(?:存在摩擦|有摩擦|粗糙)|(?:不能|不可)忽略.{0,8}摩擦/.test(
      text,
    )
  )
    throw new Error('离线规则不处理打滑转换和轴摩擦，请核对理想约束。')
  const clean = text.replace(/(?:不计|忽略|无|不考虑)(?:空气)?阻力/g, '')
  if (
    /阻力|风阻|气流|阻尼|摩擦力矩|动摩擦|滚动摩擦|粗糙碰撞|偏转磁|爆炸|传送带|电机|变力|离开轨道后|先后施加|剪断|撤去|弹簧|绳松|松弛|脱离后|落地后|反复|不光滑|非均匀|不均匀|非理想|斜拉|突然/.test(
      clean,
    ) ||
    /不(?:能|可)?忽略(?:空气阻力|阻力|重力)|没有绷紧|不绷紧/.test(text)
  )
    throw new Error('请用结构化模型分别说明额外作用和约束变化，文字解析只处理恒力、理想约束与光滑碰撞。')
  const duration = requireKnown(q.take('time'), '从开始计的总观察时长（s）')
  const gravity = q.take('gravity')
  const e = q.take('restitution')
  const strands = q.take('strands')
  const wall = splitWall(text, q)
  const collision = strikeWords.test(text)
  const horizontal = collision && horizontalPlane.test(text) && !/竖直面|竖直平面/.test(text)
  const ignoreGravity = /忽略重力|不计重力|无重力|失重/.test(text)
  if (ignoreGravity && gravity) throw new Error('忽略重力时请勿再指定非零重力加速度。')
  const pulley = moving.test(text)
  const winch = !pulley && pinWords.test(text) && axisWords.test(text) && /绳/.test(text)
  if (strands !== undefined && !pulley) throw new Error('承重股数需要对应的动滑轮。')
  if (pulley && !/承重|承受|承担|支承|支撑/.test(text)) throw new Error('请明确承重绳的股数。')
  const globalShape =
    collision && /两(?:个|块|只)?(?:圆盘|实心球|小球)|多(?:个|块|只)?(?:圆盘|实心球|小球)/.test(text)
  const settings: Setup = {
    commonShape: globalShape ? (/小球|实心球/.test(text) ? 'sphere' : 'disk') : undefined,
    commonSmooth: smoothWords.test(text.replace(/光滑(?:定|动)滑轮/g, '')),
    commonRest: (pulley || winch) && motionless.test(text),
    collision,
    wall: wall?.wall,
    pulley,
    winch,
  }
  const remaining = new Readings(q.drain().filter((r) => r !== wall?.reading))
  if (remaining.list().some((r) => r.start >= text.length))
    throw new Error('请把所给数值写在题干中，仅将观察时长或重力加速度放在问题中。')
  const multi = remaining.list().filter((r) => r.dim === 'mass').length > 1
  const parts = multi ? remaining.groups(text) : [{ clause: text, fields: remaining }]
  const bodies = parts.map(({ clause, fields }, i) => actor(clause, fields, settings, i))
  if (
    bodies.some((b) => b.motion === 'plane') &&
    !horizontal &&
    !ignoreGravity &&
    gravity === undefined &&
    !/竖直面|竖直平面|抛体|自由落体/.test(text)
  )
    throw new Error('请确认在水平面、竖直平面内碰撞，或明确给出重力加速度。')
  if (!collision && !pulley && !winch && bodies.length > 1) throw new Error('请补充物体间的连接或碰撞关系。')
  const cable = coupling(bodies, text, settings, strands)
  const pairs = strikes(bodies, text, settings, e)
  const illustrative = cable && !pairs.length && layout(bodies, cable, duration)
  if (illustrative && /(?:求|问|计算).*(?:位置|坐标|高度)/.test(input))
    throw new Error('请给出初始坐标，未标明位置的绳索布局仅作示意。')
  const title = pulley
    ? '动滑轮的绳长约束'
    : winch
      ? '绳与定轴转轮'
      : collision
        ? '平面冲量与碰撞'
        : bodies[0].track
          ? '组合曲线轨道'
          : bodies[0].rolling
            ? '无滑动滚动'
            : '定轴刚体的转动'
  const scene: Scene = {
    domain: 'mechanism',
    title: title + (illustrative ? ' · 布局示意' : ''),
    question,
    duration,
    gravity: horizontal || ignoreGravity ? 0 : gravity,
    bodies,
    couplings: cable ? [cable] : undefined,
    strikes: pairs.length ? pairs : undefined,
  }
  mechanismTargets(scene, input)
  return scene
}
