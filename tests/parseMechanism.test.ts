import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseOffline } from '../src/core/parse'
import { solve } from '../src/core/solve'
import { prioritized } from '../src/core/targets'
import { instructions } from '../server/model'

const questions = [
  '质量 2 kg 的滑块从光滑双向导轨起点水平向右滑入，初速度 5 m/s。直线段长 1 m，圆弧半径 2 m，逆时针转过 90°，末端接直线。取 g=10，求 0.5 s 末的速度和法向加速度。',
  '理想动滑轮由两股轻绳承重，绳绷紧。负载 A 质量 4 kg 随动滑轮升降；自由端悬挂 B 质量 3 kg。系统从静止释放，取 g=10，求 1 s 末各物体速度和绳张力。',
  '光滑水平面上两圆盘斜碰。A 质量 1 kg，半径 0.5 m，x=0 m，y=0 m，初速度向右 3 m/s，无自转；B 质量 2 kg，半径 0.5 m，x=2 m，y=0.6 m，静止。完全弹性碰撞，观察 1 s，求第一次碰撞时刻和第一次碰撞后各物体速度。',
  '均匀实心圆盘质量2kg，半径50cm，绕中心固定轴，从静止开始受逆时针恒力矩2N·m。求1s末角速度和角加速度。',
  '均匀细杆质量3kg，杆长2m，绕一端定轴，初始杆角0°，由静止释放，g=10，求0.2s末的角速度。',
  '均匀实心球质量1kg，半径10cm，在倾角30°的斜面上从静止开始纯滚动，静摩擦因数0.4，g=10，求2s末速度、加速度和角速度。',
  '质量为1kg的滑块在光滑竖直圆轨道内侧运动，整圆半径1m，从最低点向右，初速度10m/s。求0.1s末速率和支持力。',
  '光滑水平面内，小球质量1kg，半径0.2m，x=0m，y=0m，初速度2m/s向右，无自转。右墙x=1m，撞墙恢复系数0.8，观察1s，求碰撞时刻和碰撞后速度。',
  '圆盘A质量2kg，半径0.2m，绕中心固定轴，轻绳绕在圆盘右侧，绳绷紧且不打滑；自由端悬挂B质量1kg。系统从静止释放，g=10，求1s末A的角速度、B的加速度和绳张力。',
  '光滑水平面内，均匀细杆A质量3kg，杆长2m，绕中点定轴，初始杆角0°，x=0m，y=0m，静止；小球B质量1kg，半径0.1m，x=1m，y=-1m，初速度向上2m/s，无自转。小球撞击杆正端，完全弹性碰撞。观察0.6s，求第一次碰撞时刻和第一次碰撞后A的角速度。',
  '光滑双向导轨上物块质量1kg，从起点水平向右，初速度3m/s，圆弧半径2m，顺时针转过30°，直线段长150cm，圆弧半径4m，逆时针转过15°，末端沿切线飞出。观察1s，求速度和位置。',
  '飞轮质量2kg，转动惯量0.1kg·m²，绕中心固定轴旋转，初角速度60转/分，受顺时针力矩100N·cm。求0.2s末角速度。',
  '理想动滑轮由3股轻质绳承重，绳绷紧，负载A质量1kg随动滑轮升降；自由端经右侧定滑轮连接光滑水平面上的小车B质量2kg，向右为正。由静止释放，g=10，求1s后绳张力和B的速度。',
  '理想动滑轮由两股轻绳承重，绳绷紧。负载A质量2kg随动滑轮升降；自由端经坡顶定滑轮连接均匀实心圆盘B质量4kg，半径0.2m，在倾角30°的斜面上纯滚动，沿坡向上为正。系统从静止释放，取g=10，求1s末B的角速度和张力。',
  '光滑水平面上，三圆盘发生平面碰撞。圆盘A质量1kg，半径10cm，x=-1m，y=0m，初速度向右2m/s，无自转；圆盘B质量1kg，半径10cm，x=0m，y=0m，静止；圆盘C质量1kg，半径10cm，x=1m，y=0m，初速度向左2m/s，无自转。所有碰撞均为完全弹性碰撞，观察1s，求各物体速度和碰撞次数。',
  '光滑水平面内，均匀圆盘A质量1kg，半径0.2m，x=-1m，y=0m，初速度1m/s，方向角30°，无自转；圆盘B质量3kg，半径0.2m，x=0m，y=0.5m，静止。斜碰恢复系数0.6。观察2s，求第一次碰撞后A的速度。',
  '均匀圆盘质量2kg，轮半径20cm，从最低点向右进入竖直圆弧轨道内侧，质心轨迹半径2m，逆时针转过45°，末端接直线。初速度4m/s，全程纯滚动，求0.2s末速度和角速度。',
]
function near(actual: number, expected: number, tolerance = 1e-7) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < tolerance, actual + ' ≠ ' + expected)
}
function result(i: number) {
  const scene = parseOffline(questions[i])
  assert.equal(scene.domain, 'mechanism')
  const solution = solve(scene)
  const metrics = prioritized(scene, solution.metrics)
  assert.deepEqual(
    metrics.map((m) => m.key),
    scene.targets,
  )
  const frames = solution.frames
  near(frames.at(-1)!.t, scene.duration!)
  for (const m of metrics) if (!m.key.includes('.')) near(frames.at(-1)!.values[m.key], m.value)
  return {
    scene,
    frames,
    q: Object.fromEntries(metrics.map((m) => [m.key, m.value])),
    end: frames.at(-1)!.values,
  }
}

test('直轨与上弯圆弧按书写顺序组合，法向加速度和机械能与轨迹一致', () => {
  const { scene, frames, q } = result(0)
  assert.deepEqual(scene.bodies[0].track, [
    { length: 1, bend: 0 },
    { length: Math.PI, bend: 90 },
  ])
  near(q.an, q.v ** 2 / 2)
  for (const {
    bodies: [p],
  } of frames) {
    near(p.vx ** 2 + p.vy ** 2 + 20 * p.y, 25)
    if (p.x > 1) near((p.x - 1) ** 2 + (p.y - 2) ** 2, 4)
  }
})
test('动滑轮两股承重，两物体分别满足牛顿第二定律', () => {
  const { scene, frames, q } = result(1)
  assert.deepEqual(scene.couplings?.[0].terms, [
    { body: 'A', coefficient: 2 },
    { body: 'B', coefficient: -1 },
  ])
  near(q.T1, 22.5)
  near(q.v, (2 * q.T1 - 40) / 4)
  near(q.v2, (30 - q.T1) / 3)
  for (const { values: y } of frames) near(2 * y.dy + y.dy2, 0)
})
test('斜碰中心连线为(0.8,0.6)，碰后冲量不改变切向速度', () => {
  const { q } = result(2)
  near(q['at.impact1'], 0.4)
  near(q['after.impact1.vx'], 0.44)
  near(q['after.impact1.vy'], -1.92)
  near(q['after.impact1.vx2'], 1.28)
  near(q['after.impact1.vy2'], 0.96)
})
test('定轴圆盘由半径得到转动惯量并响应恒力矩', () => {
  const { q, end } = result(3)
  near(end.I, 0.25)
  near(q.alpha, 8)
  near(q.omega, 8)
})
test('端点铰接均匀杆的初角加速度和平行轴定理', () => {
  const { scene, frames, q } = result(4)
  assert.equal(scene.bodies[0].offset, 1)
  near(frames[0].values.I, 4)
  near(frames[0].values.alpha, -7.5)
  assert.ok(q.omega < 0)
})
test('纯滚动实心球在斜面上下行，从摩擦系数验证无滑动', () => {
  const { frames, q } = result(5)
  near(q.a, 25 / 7)
  near(q.v, 50 / 7)
  for (const { values: m } of frames) near(m.v + m.omega * 0.1, 0)
})
test('从最低点向右进入内侧整圆，闭合圆弧的法向支持力', () => {
  const { scene, q, end } = result(6)
  assert.equal(scene.bodies[0].exit, 'repeat')
  assert.equal(scene.bodies[0].support, 'left')
  near(q.N, q.speed ** 2 + 9.8 * (1 - end.y))
})
test('碰右墙使用内法向和负的有向距离', () => {
  const { scene, q } = result(7)
  assert.deepEqual(scene.strikes![0].wall, { angle: 180, distance: -1 })
  near(q['at.impact1'], 0.4)
  near(q['after.impact1.vx'], -1.6)
})
test('右侧出绳的轮轴按负力臂传递张力', () => {
  const { scene, q } = result(8)
  assert.deepEqual(scene.couplings![0].terms[0], { body: 'A', coefficient: -0.2, angular: true })
  near(q.omega, -25)
  near(q.a2, 5)
  near(q.T1, 5)
})
test('均匀杆正端受碰，接触瞬间杆端等效质量为 1 kg', () => {
  const { scene, q } = result(9)
  near(scene.strikes![0].offsetA!, 1)
  near(q['at.impact1'], 0.45)
  near(q['after.impact1.omega'], 2)
})
test('双向约束允许曲率反号，沿末端切线飞出后只受重力', () => {
  const { scene, end, frames } = result(10)
  assert.deepEqual(
    scene.bodies[0].track?.map((t) => t.bend),
    [-30, 0, 15],
  )
  assert.equal(scene.bodies[0].exit, 'fly')
  assert.ok(frames.at(-1)!.bodies[0].released)
  near(end.ay, -9.8)
  near(end.ax, 0)
})
test('转每分、牛厘米与 kg·m² 按各自量纲换算', () => {
  const { q, scene } = result(11)
  near(scene.bodies[0].torque!, -1)
  near(q.omega, 2 * Math.PI - 2)
})
test('水平自由端和竖直自由端的位移系数符号不同', () => {
  const { q, end } = result(12)
  near(q.T1, 60 / 19)
  near(q.v2, 30 / 19)
  near(3 * end.s + end.s2, 0)
})
test('沿斜面纯滚动的轮心牵引动滑轮，张力与静摩擦力同时出现', () => {
  const { q, end } = result(13)
  near(q.omega2, 100 / 13)
  near(q.T1, 140 / 13)
  near(end.v2 + 0.2 * end.omega2, 0)
  near(2 * end.v + end.v2, 0)
})
test('三圆盘同时接触用一次联合碰撞处理', () => {
  const { scene, q } = result(14)
  assert.equal(scene.strikes?.length, 3)
  near(q.vx, -2)
  near(q.vx2, 0)
  near(q.vx3, 2)
  near(q.impacts, 1)
})
test('斜入射方向角结合恢复系数，校验二维动量', () => {
  const { scene, end } = result(15)
  assert.equal(scene.bodies[0].angle, 30)
  near(end.vx + 3 * end.vx2, Math.sqrt(3) / 2)
  near(end.vy + 3 * end.vy2, 0.5)
})
test('圆弧上的纯滚动分别使用轮半径和质心轨迹半径', () => {
  const { scene, q } = result(16)
  near(scene.bodies[0].radius!, 0.2)
  near(scene.bodies[0].track![0].length, Math.PI / 2)
  near(q.omega, -q.v / 0.2)
})

const negative: [number, string, string, RegExp][] = [
  [0, '逆时针转过', '圆心角', /弯向/],
  [0, '圆弧半径', '缓和曲线局部圆弧半径', /smooth/],
  [0, '逆时针转过', '转弯方向未知，转角', /未确定/],
  [0, '末端接直线', '', /末端/],
  [0, '双向', '', /支撑/],
  [0, '5 m/s', '5 kg', /量纲/],
  [0, '5 m/s', '5 m/s，受空气阻力', /额外作用/],
  [1, '两股', '', /承重/],
  [1, '悬挂', '', /悬挂/],
  [1, '绳张力', 'B的支持力', /接触面/],
  [1, '绷紧', '松弛', /约束/],
  [1, '绳绷紧', '绳绷紧，滑轮有摩擦', /轴摩擦/],
  [1, '1 s 末', '', /时长/],
  [2, '完全弹性碰撞', '碰撞', /恢复系数/],
  [2, '完全弹性碰撞', '两盘边缘粗糙，恢复系数为0.7，斜碰', /friction/],
  [2, '完全弹性碰撞', '碰撞摩擦因数0.2，恢复系数为0.7，斜碰', /friction/],
  [2, 'y=0.6 m，', '', /坐标/],
  [2, '向右', '', /方向/],
  [2, '光滑水平面', '水平面', /光滑/],
  [3, '2N·m', '2N', /量纲/],
  [3, '从静止开始', '', /初角速度/],
  [3, '从静止开始', '从静止开始，转轴有摩擦，', /轴摩擦/],
  [3, '角加速度', '位置变化量', /临界条件/],
  [4, '初始杆角0°，', '', /姿态/],
  [4, '初始杆角', '转动惯量2kg·m²，初始杆角', /质心转动惯量/],
  [4, '末的角速度', '末的角位移', /临界条件/],
  [4, '绕一端定轴', '绕固定轴', /定轴/],
  [5, '纯滚动', '纯滚动，初始角速度3rad/s', /静止/],
  [5, '纯滚动', '先纯滚动，再打滑', /打滑转换/],
  [5, '的斜面', '的光滑斜面', /静摩擦/],
  [7, '右墙x', '右墙y', /坐标/],
  [7, '右墙x', '粗糙右墙x', /friction/],
  [8, '右侧', '', /左侧/],
  [9, '杆正端', '杆', /碰撞点/],
  [11, 'kg·m²', 'kg', /量纲/],
  [11, '60转/分', '60m/s', /量纲/],
  [14, '所有碰撞均为', '', /共用/],
  [16, '质心轨迹半径', '圆弧半径', /质心轨迹半径/],
]
for (const [i, before, after, why] of negative) {
  const q = questions[i].replace(before, after)
  test('条件核对 · ' + q, () => assert.throws(() => parseOffline(q), why))
}
test('题意可提取但静摩擦不足时，拒绝展示纯滚动结果', () => {
  assert.throws(() => solve(parseOffline(questions[5].replace('0.4', '0.001'))), /静摩擦不足/)
})
test('未发生的斜碰不能读出碰后速度', () => {
  assert.throws(() => solve(parseOffline(questions[2].replace('x=2 m', 'x=20 m'))), /未发生/)
})
test('多模态提取说明覆盖轨道、刚体、绳与偏心接触', () => {
  for (const word of [
    'domain=mechanism',
    'track',
    'couplings',
    'angular',
    'strikes',
    'offsetA',
    'spin',
    'rolling',
    'inertia',
    'smooth:true',
    '3u²−2u³',
    'friction',
    'Jt1',
    'terms',
    'needs',
  ])
    assert.ok(instructions.includes(word))
})

const examples = Array.from(
  readFileSync(new URL('../docs/mechanism-input.md', import.meta.url), 'utf8').matchAll(
    /```json\s*([\s\S]*?)```/g,
  ),
  (m) => JSON.parse(m[1]),
)
test('输入文档中的粗糙挡板示例满足切向冲量上限', () => {
  const scene = examples.find((s) => s.strikes?.[0].friction)
  assert.ok(scene)
  const end = solve(scene).frames.at(-1)!.values
  near(end.Jn1, 12)
  near(end.Jt1, 0.1 * end.Jn1)
  near(end.omega, -3)
  near(end.loss, 14.52)
})
test('输入文档中的两段缓和曲线按三次切线角计算曲率', () => {
  const scene = examples.find((s) => s.bodies[0].track?.[0].smooth)
  assert.ok(scene)
  const end = solve(scene).frames.at(-1)!.values
  const u = (end.s - 3) / 3
  assert.ok(u > 0 && u < 1)
  near(end.an, (6 * ((40 * Math.PI) / 180) * u * (1 - u) * end.speed ** 2) / 3)
  near(end.speed, 4.71928, 0.00001)
  near(end.omega, -end.speed / 0.15)
})
