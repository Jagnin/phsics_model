import test from 'node:test'
import assert from 'node:assert/strict'
import { parseOffline } from '../src/core/parse'
import { validate } from '../src/core/validate'
import type { Scene } from '../src/core/types'
import { slidingQuestion } from '../src/core/parseSpatial'
import { solve } from '../src/core/solve'
import { prioritized } from '../src/core/targets'
import { instructions } from '../server/model'
import { readObj, objText, maxObjBytes } from '../src/core/objInput'

const questions = [
  slidingQuestion,
  '三维空间中，均匀实心球A质量2kg，半径20cm，质心(1,2,-3)m，初速度(1,-2,3)m/s，初角速度(0,0,1)rad/s，外力(2,4,6)N，g=10，观察1s，求位置和速度。',
  '三维空间中，长方体质量3kg，边长(2,3,4)m，质心(0,0,0)m，初速度(1,1,1)m/s，无自转，忽略重力，观察2s，求质心坐标和动能。',
  '空间中，均匀圆柱质量2kg，半径0.2m，高度0.5m，质心(0,0,0)m，从静止开始，力矩(0,0.2,0)N·m，g=0，求1s末角速度和转动动能。',
  '空间中，实心球质量1kg，半径0.5m，球心(0,3,0)m，初速度(1,-5,-1)m/s，初始无自转。光滑平面过点(0,0,0)m，正法向(0,1,0)，恢复系数0.8，g=0，观察1s，求首次碰撞时刻和末速度。',
  '三维空间中，实心球A质量1kg，半径0.5m，球心(0,0,0)m，初速度(0,0,2)m/s，初始无自转；实心球B质量1kg，半径0.5m，球心(0,0,3)m，静止。两球光滑碰撞，恢复系数1，g=0，观察1.5s，求首次碰撞时刻和各球末速度。',
  '空间中，均匀实心球质量2kg，半径0.5m，初始位置(0,0,0)m，静止，忽略重力，0.5s时施加冲量(2,0,0)N·s，局部作用点(0,0.5,0)m，观察1.5s，求末速度和角速度。',
  '空间中，均匀实心球质量2kg，半径0.2m，在粗糙水平面上，初速度(3,0,4)m/s，初角速度(0,0,0)rad/s，动摩擦因数0.2，静摩擦因数0.4，g=10，观察2s。求首次纯滚动时刻、接触点滑速和摩擦生热。',
  '空间中，均匀实心球质量1kg，半径0.2m，初始质心(0,0.2,0)m，初速度(0,0,0)m/s，角速度(0,0,35)rad/s，在粗糙水平面上，动摩擦因数0.2，g=10，观察2s，求开始纯滚动的时刻和末速度。',
  '质量1kg，半径10cm的实心球在水平面上向左以14m/s滑动，初始不自转，动摩擦因数0.4，g=10，观察2s，求开始纯滚动的时刻和角速度。',
]
function near(actual: number, expected: number, tol = 1e-7) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < tol, actual + ' ≠ ' + expected)
}
function verify(source: number | string, wanted: Record<string, number>) {
  const s = parseOffline(typeof source === 'number' ? questions[source] : source)
  assert.equal(s.domain, 'spatial')
  const result = solve(s)
  const metrics = prioritized(s, result.metrics)
  assert.deepEqual(
    metrics.map((m) => m.key),
    Object.keys(wanted),
  )
  const end = result.frames.at(-1)!
  near(end.t, s.duration!)
  for (const m of metrics) {
    near(m.value, wanted[m.key])
    if (!m.key.includes('.')) near(m.value, end.values[m.key])
  }
  return { s, end, result }
}

test('滑动转纯滚动时刻由接触点速度决定，球心速度和自转同时变化', () => {
  const { s, end, result } = verify(0, { 'at.roll1': 1, v: 5, omega: 25 })
  assert.deepEqual(s.bodies[0].center, [0, 0.2, 0])
  assert.deepEqual(s.pairs, [{ a: 'A', b: '地面', mu: 0.2, muStatic: 0.3, restitution: 0 }])
  near(end.values.Q, 7)
  near(end.values.wz, -25)
  for (const f of result.frames) {
    near(f.values.vx, 7 - 2 * Math.min(f.t, 1))
    near(f.values.wz, -25 * Math.min(f.t, 1))
    near(f.values.slip1, Math.max(0, 7 - 7 * f.t))
  }
})
test('三轴恒力叠加重力，按每个分量核对位置与速度', () => {
  const { s } = verify(1, { x: 2.5, y: -4, z: 1.5, vx: 2, vy: -10, vz: 6 })
  assert.equal(s.bodies[0].radius, 0.2)
  assert.deepEqual(s.bodies[0].push, [2, 4, 6])
})
test('矢量位移和加速度独立于初始位置', () => {
  verify(questions[1].replace('位置和速度', '位移和加速度'), {
    dx: 1.5,
    dy: -6,
    dz: 4.5,
    ax: 1,
    ay: -8,
    az: 3,
  })
})
test('完整边长和质心位置分开，长方体自由平动', () => {
  const { s } = verify(2, { x: 2, y: 2, z: 2, K: 4.5 })
  assert.deepEqual(s.bodies[0].size, [2, 3, 4])
})
test('均匀圆柱绕局部 Y 主轴受恒力矩', () => {
  verify(3, { wx: 0, wy: 5, wz: 0, Kr: 0.5 })
})
test('球与光滑平面碰撞，切向分量不变', () => {
  verify(4, { 'at.impact1': 0.5, vx: 1, vy: 4, vz: -1 })
})
test('Z 轴上的两球碰撞后交换速度，按物体顺序解释下标', () => {
  verify(5, { 'at.impact1': 1, vx: 0, vy: 0, vz: 0, vx2: 0, vy2: 0, vz2: 2 })
})
test('首次冲击前后分别选择各球不同的读数', () => {
  verify(questions[5].replace('各球末速度', '首次碰撞前A的Z速度和首次碰撞后B的Z速度'), {
    'at.impact1': 1,
    'before.impact1.vz': 2,
    'after.impact1.vz2': 2,
  })
})
test('偏心冲量改变角动量，各帧位置保持连续', () => {
  const { s, end } = verify(6, { vx: 1, vy: 0, vz: 0, wx: 0, wy: 0, wz: -5 })
  assert.deepEqual(s.actuations?.[0], {
    id: 'P',
    body: 'A',
    time: 0.5,
    impulse: [2, 0, 0],
    local: [0, 0.5, 0],
  })
  near(end.values.x, 1)
})
test('水平面任意斜向速度，滚动后两方向均无相对滑动', () => {
  const { end } = verify(7, { 'at.roll1': 5 / 7, slip1: 0, Q: 50 / 7 })
  near(end.values.vx, 15 / 7)
  near(end.values.vz, 20 / 7)
})
test('球心从零速度开始，初始自转使球向负 X 移动', () => {
  verify(8, { 'at.roll1': 1, vx: -2, vy: 0, vz: 0 })
})
test('反向滑动自转符号改变，厘米换成米', () => {
  verify(9, { 'at.roll1': 1, wx: 0, wy: 0, wz: 100 })
})
test('此时指向进入纯滚动后的数据，末速度恢复终点范围', () => {
  verify(slidingQuestion.replace('末速率和角速度大小', '此时速率、角速度大小及末速度'), {
    'at.roll1': 1,
    'after.roll1.v': 5,
    'after.roll1.omega': 25,
    vx: 5,
    vy: 0,
    vz: 0,
  })
})
test('角速度和速度向量整组按单位换算', () => {
  const q = questions[1]
    .replace('(1,-2,3)m/s', '(3.6,-7.2,10.8)km/h')
    .replace('(0,0,1)rad/s', '(0,0,60)转/分')
  const s = parseOffline(q)
  s.bodies[0].linear!.forEach((v, i) => near(v, [1, -2, 3][i]))
  near(s.bodies[0].angular![2], 2 * Math.PI)
})
const negative: [number, string, string, RegExp][] = [
  [0, '初始无自转', '', /自转/],
  [0, '动摩擦因数 0.2，', '', /动摩擦/],
  [0, '半径 0.2 m', '', /半径/],
  [0, '向右', '', /向右/],
  [0, '观察 2 s。', '', /时长/],
  [0, '粗糙', '光滑', /光滑/],
  [0, '静摩擦因数 0.3', '静摩擦因数 0.1', /静摩擦/],
  [0, '初始无自转', '初始无自转，受空气阻力', /恒力/],
  [0, '末速率', '最大速度', /观察终点/],
  [0, '角速度大小', '角动量', /观察终点/],
  [0, '向右滑动', '向右滑动且0.5s撤去外力', /定时作用/],
  [1, '(1,-2,3)m/s', '(1,-2,3)kg', /量纲/],
  [1, '(1,-2,3)m/s', '(1,-2,3)', /量纲/],
  [1, '(1,-2,3)m/s', '(1,-2)m/s', /三个分量/],
  [1, '(1,-2,3)m/s', '(1,-2,3]m/s', /括号/],
  [1, '初速度', '末速度', /末态/],
  [1, '质心(1,2,-3)m，', '', /质心位置/],
  [1, '初速度(1,-2,3)m/s', '初速度3m/s', /方向/],
  [1, '初角速度', '角速度(0,0,0)rad/s，初角速度', /重复/],
  [1, '实心球', '空心球', /恒力/],
  [1, '外力', '0.2s时外力', /定时作用/],
  [1, '外力', '周期性外力', /受力/],
  [1, '外力(2,4,6)N', '受向左的拉力', /受力/],
  [1, '外力(2,4,6)N', '受弹力作用', /受力/],
  [2, '忽略重力', '初始倾斜，忽略重力', /姿态/],
  [2, '边长(2,3,4)m，', '', /完整边长/],
  [2, '忽略重力', '忽略重力，g=10', /忽略重力/],
  [3, '高度0.5m，', '', /高度/],
  [4, '正法向(0,1,0)', '正法向(0,0,0)', /零向量/],
  [4, '恢复系数0.8，', '', /恢复系数/],
  [4, '正法向(0,1,0)，', '', /法向量/],
  [5, '首次碰撞时刻', '第二次碰撞时刻', /首次/],
  [5, '各球末速度', 'C的速度', /未声明/],
  [6, '0.5s时', '', /触发时刻/],
  [6, '0.5s时', '3s时', /观察终点/],
  [7, '初速度(3,0,4)', '初速度(3,1,4)', /水平/],
  [7, '初速度(3,0,4)', '初速度(3,0,4)m/s，向左初速度(3,0,4)', /重复/],
  [8, '0,0.2,0', '0,0,0', /球心高度/],
]
for (const [n, from, to, error] of negative) {
  const q = questions[n].replace(from, to)
  test('缺少或矛盾条件 · ' + q, () => assert.throws(() => parseOffline(q), error))
}
test('观察时长过短时不把终点冒充滑滚转换', () => {
  assert.throws(() => solve(parseOffline(slidingQuestion.replace('观察 2 s', '观察 0.1 s'))), /未发生/)
})
test('保留原有斜面纯滚动和直线运动入口', () => {
  assert.equal(
    parseOffline('质量为2kg的小车在光滑水平面上以1m/s运动，求2s后的速度（g=10，空气阻力不计，方向向右）。')
      .domain,
    'dynamics',
  )
  assert.equal(
    parseOffline(
      '均匀实心球质量1kg，半径10cm，在倾角30°的斜面上从静止开始纯滚动，静摩擦因数0.4，g=10，求2s末速度和角速度。',
    ).domain,
    'mechanism',
  )
  assert.equal(
    parseOffline('质量1kg的小车在光滑水平轨道上以2m/s匀速直线运动，求3s末速度。').domain,
    'dynamics',
  )
})
test('环形管道不能在文字提取中当作自由空间或平面', () => {
  assert.throws(() => parseOffline(questions[1].replace('三维空间中', '环形管道中')), /环面/)
})
test('服务端候选提取协议涵盖三维坐标、形状和接触', () => {
  for (const word of [
    'domain=spatial',
    'center',
    'linear',
    'angular',
    'principal',
    'quaternion',
    'paraboloid',
    'torus',
    'majorRadius',
    '侧放圆柱',
    'pairs',
    'probes',
    'actuations',
    'angularImpulse',
    'springs',
    'at.roll1',
    'vertices',
    'triangles',
    'polyhedron',
    'mesh',
    'rollingResistance',
    'maxCompression',
    'hertz',
    'joints',
    'axisA',
    'ropes',
    'tension1',
    'jointF1',
    'rollingM1',
    'compression1',
  ])
    assert.ok(instructions.includes(word))
})

const experiments = [
  '空间中，质量1kg，半径0.2m的实心球在粗糙水平面上，初速度(2,0,0)m/s，初角速度(0,0,-10)rad/s，动摩擦因数0.2，滚阻力臂2mm，g=10，观察1s。求末速率、滚阻力矩和滚阻耗散。',
  '空间中，实心球A质量1kg，半径0.2m，球心(0,0.2,0)m，初速度(0,-1,0)m/s，初始无自转。光滑平面过点(0,0,0)m，正法向(0,1,0)，线性压缩，刚度10000N/m，阻尼系数0s/m，压缩上限2cm，g=0，观察0.01s。求末压缩量、材料势能和材料耗散。',
  '空间中，实心球A质量1kg，半径0.2m，质心(0,0,0)m，静止。绳路：A质心→固定点(0,1,0)m，绳长1m。g=10，观察1s。求绳张力和松弛量。',
  '空间中，实心球A质量1kg，半径0.2m，质心(0,0,0)m，静止。铰链连接A质心与固定点(0,0,0)m，铰轴(0,0,1)。g=10，观察1s。求关节力和约束力矩。',
  '空间中，实心球A质量1kg，半径0.2m，质心(0,0,0)m，静止；实心球B质量2kg，半径0.2m，质心(0,2,0)m，静止。定长连杆连接A质心和B质心，杆长2m。球铰连接B质心与固定点(0,2,0)m。g=10，观察1s。求各球末速度。',
  '空间中，实心球A质量1kg，半径0.2m，质心(0,0,0)m，静止；实心球B质量2kg，半径0.2m，质心(0,2,0)m，静止。绳路：A质心→B质心，绳长2m。球铰连接B质心与固定点(0,2,0)m。g=10，观察1s。求绳张力和关节力。',
]
test('有量纲的滚阻力臂按毫米换算，滚阻力矩和能耗可独立复算', () => {
  // 对均匀实心球，a=−(5/7)g b/r，滚动流失能为始末平动与转动动能之差。
  const speed = 2 - 1 / 14
  const { s } = verify(experiments[0], { v: speed, rollingM1: 0.02, Qr: 0.7 * (4 - speed ** 2) })
  assert.equal(s.pairs![0].rollingResistance, 0.002)
})
test('线性压缩不使用刚体恢复系数，短时解与无阻尼简谐近似对照', () => {
  const { s } = verify(experiments[1], {
    compression1: 0.01 * Math.sin(1),
    Uc: 0.5 * Math.sin(1) ** 2,
    Qd: 0,
  })
  assert.deepEqual(s.pairs![0].material, {
    law: 'linear',
    stiffness: 10000,
    damping: 0,
    maxCompression: 0.02,
  })
  assert.equal(s.pairs![0].restitution, 0)
})
test('赫兹压缩的刚度量纲为 N/m^1.5，毫米换算和原有法向载荷分开', () => {
  const s = parseOffline(
    experiments[1]
      .replace('线性压缩', '赫兹压缩')
      .replace('10000N/m', '200000N/m^1.5')
      .replace('2cm', '20mm'),
  )
  assert.deepEqual(s.pairs![0].material, {
    law: 'hertz',
    stiffness: 200000,
    damping: 0,
    maxCompression: 0.02,
  })
  const end = solve(s).frames.at(-1)!
  near(end.values.Uc, (200000 * end.values.compression1 ** 2.5) / 2.5, 1e-6)
})
test('绷紧的单绳和有固定导向点的绳路都平衡重力', () => {
  verify(experiments[2], { tension1: 10, slack1: 0 })
  const { s } = verify(experiments[2].replace('，绳长1m', '→固定点(100,100,0)cm，绳长2m'), {
    tension1: 10,
    slack1: 0,
  })
  assert.equal(s.ropes?.[0].points.length, 3)
})
test('过质心的固定铰链只需约束力，无约束力矩', () => void verify(experiments[3], { jointF1: 10, jointM1: 0 }))
test('两个刚体用定长连杆联接，球铰将上端固定', () => {
  const { s } = verify(experiments[4], { vx: 0, vy: 0, vz: 0, vx2: 0, vy2: 0, vz2: 0 })
  assert.deepEqual(
    s.joints?.map((j) => j.kind),
    ['rod', 'ball'],
  )
})
test('轻绳连接两球，固定球铰合力等于两个重力之和', () =>
  void verify(experiments[5], { tension1: 10, jointF1: 30 }))
const wrongData: [number, string, string, RegExp][] = [
  [0, '2mm', '0.002', /滚阻力臂/],
  [0, '滚阻力臂', '滚动摩擦因数', /滚阻力臂/],
  [0, '滚阻力臂2mm', '滚阻力臂2mm，滚阻力臂1mm', /重复/],
  [1, 'N/m', 'N/m^1.5', /刚度/],
  [1, '0s/m', '0N·s\/m', /阻尼/],
  [1, '压缩上限2cm', '压缩上限25cm', /压缩/],
  [1, '压缩上限2cm', '压缩上限2cm，恢复系数0.8', /恢复系数/],
  [1, '线性压缩', '线性压缩，滚阻力臂1mm', /同时/],
  [1, '光滑平面', '光滑三角网格平面', /OBJ/],
  [2, '绳长1m', '绳长1s', /长度/],
  [2, 'A质心', 'C质心', /物体/],
  [2, '绳长1m', '', /绳长/],
  [2, '固定点(0,1,0)m', '固定点(0,1,0)', /坐标/],
  [3, '，铰轴(0,0,1)', '', /铰轴/],
  [3, '铰轴(0,0,1)', '铰轴(0,0,0)', /零/],
  [4, '杆长2m', '杆长2kg', /长度/],
  [4, '球铰连接B质心', '球铰连接C质心', /物体/],
]
for (const [i, from, to, expected] of wrongData) {
  const text = experiments[i].replace(from, to)
  test('检查高级接触与连接 · ' + text, () => assert.throws(() => parseOffline(text), expected))
}

const square = 'v 0 0 0\nv 1 0 0\nv 1 0 1\nv 0 0 1\n'
test('OBJ 导入负索引和纹理引用，厘米单位，回写后几何一致', () => {
  const shape = readObj('mtllib external.mtl\no 底板\n' + square + 'f -4/1/1 -3/2/1 -2/3/1 -1/4/1 # 面', 0.01)
  assert.equal(shape.triangles.length, 2)
  assert.deepEqual(shape.vertices[2], [0.01, 0, 0.01])
  assert.deepEqual(readObj(objText(shape)), shape)
})
test('OBJ 共面凹多边形的一处凹口得以保留，三角化面积守恒', () => {
  const data = readObj('v 0 0 0\nv 3 0 0\nv 3 2 0\nv 1.5 1 0\nv 0 2 0\nf 1 2 3 4 5')
  assert.equal(data.triangles.length, 3)
  const area = data.triangles.reduce((sum, t) => {
    const [a, b, c] = t.map((i) => data.vertices[i])
    return sum + 0.5 * Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
  }, 0)
  near(area, 4.5)
})
test('OBJ 凸体保留局部坐标和零基面编号，正负号和科学记数法有效', () => {
  const data = readObj('v 1 0 0\nv 0 1e0 0\nv 0 0 1\nv -1 -1 -1\nf 1 2 3\nf 1 4 2\nf 3 4 1\nf 4 2 3', 1, true)
  assert.deepEqual(data.triangles[0], [0, 1, 2])
  assert.deepEqual(data.vertices[3], [-1, -1, -1])
})
test('OBJ 拒绝越界、重复、退化、自交、不共面和超限输入', () => {
  assert.throws(() => readObj(square + 'f 0 2 3'), /编号/)
  assert.throws(() => readObj(square + 'f 1 2 5'), /编号/)
  assert.throws(() => readObj(square + 'f 1 1 3'), /重复/)
  assert.throws(() => readObj(square + 'f 1 2 3\nf 3 2 1'), /重复/)
  assert.throws(() => readObj(square + 'v 2 0 0\nf 1 2 5'), /退化/)
  assert.throws(() => readObj(square + 'f 1 3 2 4'), /自交/)
  assert.throws(() => readObj(square.replace('1 0 1', '1 1 1') + 'f 1 2 3 4'), /共面/)
  assert.throws(() => readObj(square + 'f 1 2 3', 1, true), /凸多面体/)
  assert.throws(() => readObj(square + 'v Infinity 0 0\nf 1 2 3'), /有限/)
  assert.throws(() => readObj(square + 'curv 1 2'), /不支持/)
  assert.throws(() => readObj('v 1 0 0\n'.repeat(2049)), /2048/)
  assert.throws(() => readObj('v 1 0 0\n'.repeat(65), 1, true), /64/)
  assert.throws(() => readObj(' '.repeat(maxObjBytes + 1)), /1 MiB/)
})

test('线性压缩的首次接触、峰值和分离时刻可区分，峰值不是末态', () => {
  verify(
    experiments[1]
      .replace('观察0.01s', '观察0.05s')
      .replace(
        '末压缩量、材料势能和材料耗散',
        '首次开始压缩时刻、首次压缩峰值、压缩峰值时刻、首次材料分离时刻和末压缩量',
      ),
    {
      'at.compress1': 0,
      'after.peak1.compression1': 0.01,
      'at.peak1': Math.PI / 200,
      'at.recover1': Math.PI / 100,
      compression1: 0,
    },
  )
})
test('余绳 20 cm 时自由下落 0.2 s 后绷紧，张力冲量等于竖直动量变化量', () => {
  verify(
    experiments[2]
      .replace('绳长1m', '绳长1.2m')
      .replace('绳张力和松弛量', '首次绷紧时刻、最近张力冲量和松弛量'),
    {
      'at.tight1': 0.2,
      ropeJ1: 2,
      slack1: 0,
    },
  )
})

const platform: Scene = {
  domain: 'spatial',
  title: '移动网格',
  question: '上升平台推动球。',
  duration: 0.5,
  gravity: 0,
  bodies: [
    {
      id: 'A',
      solid: 'sphere',
      mass: 1,
      radius: 0.25,
      center: [0, 0.25, 0],
      linear: [0, 0, 0],
      angular: [0, 0, 0],
    },
    {
      id: 'B',
      solid: 'sphere',
      mass: 1,
      radius: 0.25,
      center: [0, -0.75, 0],
      linear: [0, 1, 0],
      angular: [0, 0, 0],
      principal: [0.05, 0.05, 0.05],
    },
  ],
  surfaces: [
    {
      id: '板',
      kind: 'mesh',
      body: 'B',
      origin: [0, 0.5, 0],
      vertices: [
        [-3, 0, -3],
        [-3, 0, 3],
        [3, 0, 3],
        [3, 0, -3],
      ],
      triangles: [
        [0, 1, 2],
        [0, 2, 3],
      ],
    },
  ],
  pairs: [{ a: 'A', b: '板', mu: 0, restitution: 1 }],
  targets: ['at.impact1', 'vy', 'vy2'],
}
test('随动网格用载体局部坐标，转动坐标系后同一平台仍于 0.25 s 碰球并交换速度', () => {
  for (const rotate of [false, true]) {
    const s = structuredClone(platform)
    if (rotate) {
      s.bodies[1].quaternion = [0, 0, 1, 0]
      s.surfaces![0].origin[1] = -0.5
    }
    const solution = solve(validate(s))
    const readings = prioritized(s, solution.metrics)
    assert.deepEqual(
      readings.map((m) => m.key),
      s.targets,
    )
    readings.forEach((m, i) => near(m.value, [0.25, 1, 0][i]))
  }
})
test('网格载体可以使用均质默认惯量，名称须存在，不能与自身配对，其他曲面不能搭载', () => {
  const s = structuredClone(platform)
  delete s.bodies[1].principal
  assert.equal(validate(s).surfaces![0].body, 'B')
  s.surfaces![0].body = 'A'
  assert.throws(() => validate(s), /自身|载体/)
  s.surfaces![0].body = 'C'
  assert.throws(() => validate(s), /刚体|载体/)
  s.surfaces![0] = { id: '板', body: 'B', kind: 'plane', origin: [0, 0, 0], axis: [0, 1, 0] }
  assert.throws(() => validate(s), /三角网格|网格载体/)
  assert.match(instructions, /组合体/)
  assert.match(instructions, /载体字段 body/)
})
