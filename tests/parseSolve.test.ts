import test from 'node:test'
import assert from 'node:assert/strict'
import { parseOffline } from '../src/core/parse'
import { solve } from '../src/core/solve'
import type { Domain } from '../src/core/types'

function close(value: number | undefined, expected: number, key: string) {
  assert.ok(
    value !== undefined && Math.abs(value - expected) < 1e-6 * Math.max(1, Math.abs(expected)),
    key + ': expected ' + expected + ', got ' + value,
  )
}

// References computed independently of the scene compiler. Each test starts with student text.
const cases: [string, Domain, Record<string, number>][] = [
  [
    '小推车初速度36km/h，做加速度为1.5m/s²的匀加速直线运动，求4秒后的速度和位移。',
    'dynamics',
    { a: 1.5, v: 16, s: 52 },
  ],
  [
    '250g的橡皮在倾角30°的斜面上从静止下滑，动摩擦因数0.2，g=10，求1.5s后的速度。',
    'dynamics',
    { a: 5 - Math.sqrt(3), v: (5 - Math.sqrt(3)) * 1.5, s: (5 - Math.sqrt(3)) * 1.125 },
  ],
  [
    '标记球从80m高的平台以4m/s水平抛出，g=10m/s²，求落地瞬间的速率和水平位移。',
    'dynamics',
    { t: 4, x: 16, y: 0, v: Math.sqrt(1616) },
  ],
  [
    '电源电压为18伏，电阻1.5kΩ和750Ω并联，通电2分钟，求电流与电能。',
    'circuit',
    { current: 0.036, resistance: 500, energy: 77.76 },
  ],
  [
    '光从折射率为1的空气进入折射率为1.5的玻璃，入射角30°，求折射角。',
    'optics',
    { reflection: 30, refraction: (Math.asin(1 / 3) * 180) / Math.PI },
  ],
  [
    '一枚质量50g的配重绕半径40cm的圆做匀速圆周运动，线速度4m/s，求向心力。',
    'circular',
    { F: 2, a: 40, omega: 10 },
  ],
  [
    '一个直立圆柱体质量0.12kg、体积200cm³、底面积20cm²，置于密度1g/cm³的水中，水深0.3m，g=10，求浮力和底部压强。',
    'fluid',
    { buoyancy: 1.2, immersion: 0.06, pressure: 3000 },
  ],
  [
    '一只重物质量24kg，滑轮组由3段绳承重，机械效率80%，匀速竖直提升2m，取g=10N/kg，求拉力和总功。',
    'pulley',
    { force: 100, distance: 6, useful: 480, total: 600 },
  ],
  [
    '轻质杠杆在水平位置平衡。A在支点左侧30cm，质量2kg；B在支点右侧20cm，质量未知。求B的质量。',
    'lever',
    { mass: 3, torque: 0 },
  ],
  [
    '绝热容器中，甲的质量100g，初温80℃，比热容4000J/(kg·℃)；乙的质量400g，初温20℃，比热容2kJ/(kg·K)。求平衡温度。',
    'thermal',
    { temperature: 40, heat: 16000 },
  ],
  [
    '光滑水平轨道上，A质量2kg，初位置0m，初速度4m/s；B质量1kg，初位置6m，初速度1m/s。发生完全弹性碰撞，求碰后速度。',
    'collision',
    { v1: 2, v2: 5, time: 2, loss: 0 },
  ],
  [
    '光滑水平轨道上，甲车质量1kg，初位置0m，以5m/s向右运动；乙车质量4kg，初位置10m，静止。两车相撞后粘在一起，求动能损失。',
    'collision',
    { v1: 1, v2: 1, loss: 10 },
  ],
]
for (const [question, domain, values] of cases) {
  test('文字建模到计算：' + question, () => {
    const scene = parseOffline(question)
    assert.equal(scene.domain, domain)
    const result = solve(scene)
    for (const [key, expected] of Object.entries(values)) {
      close(result.metrics.find((m) => m.key === key)?.value, expected, key)
      const last = result.frames.at(-1)?.values
      if (last && Object.hasOwn(last, key)) close(last[key], expected, 'last.' + key)
    }
  })
}

test('轻绳约束：水平气垫导轨上的滑块和悬挂砝码按相同位移运动', () => {
  const scene = parseOffline(
    'A质量3kg，放在光滑水平导轨；B质量2kg，竖直悬挂。轻绳跨过理想定滑轮连接两物体，从静止释放。g=10，求1s后绳张力和速度。',
  )
  assert.equal(scene.links?.[0].kind, 'rope')
  assert.match(scene.title, /示意/)
  const { frames } = solve(scene)
  for (const { t, bodies, values } of frames) {
    close(bodies[0].vx, 4 * t, 'A speed')
    close(bodies[1].vy, -4 * t, 'B speed')
    close(bodies[0].x, 2 * t * t, 'A displacement')
    close(bodies[1].y, -2 * t * t, 'B displacement')
    close(values.T1, 12, 'tension')
  }
})

test('从文字组合倾角、摩擦、弹簧、滑轮与两个质量，逐帧核对解析解', () => {
  const scene = parseOffline(
    'A质量2kg，在倾角30°的斜面上，动摩擦因数0.2，连接固定在斜面底端的弹簧，劲度系数20N/m，初始伸长10cm；B质量3kg，竖直悬挂。轻绳跨过理想定滑轮连接两物体，从静止释放。取g=10，求0.5s后速度和张力。',
  )
  assert.deepEqual(
    scene.links?.map((l) => l.kind),
    ['rope', 'spring'],
  )
  close(scene.links?.[1].extension, 0.1, 'extension')
  const { frames } = solve(scene)
  // 5s'' + 20s = 30 - 2·10·sin(30°) - 0.2·2·10·cos(30°) - 20·0.1.
  const d = (18 - 2 * Math.sqrt(3)) / 20
  for (const { t, bodies, values } of frames) {
    const travel = d * (1 - Math.cos(2 * t))
    close(bodies[0].x, (travel * Math.sqrt(3)) / 2, 'A x')
    close(bodies[1].y, -travel, 'B y')
    close(bodies[1].vy, -2 * d * Math.sin(2 * t), 'B vy')
    close(values.T1, 3 * (10 - 4 * d * Math.cos(2 * t)), 'tension')
  }
})

for (const question of [
  'A质量3kg在倾角30°的斜面上；B质量2kg竖直悬挂。轻绳跨过理想定滑轮连接两物体，由静止释放2s。',
  'A质量3kg在光滑水平面上，弹簧劲度系数4N/m；B质量2kg竖直悬挂。轻绳跨过理想定滑轮连接两物体，由静止释放2s。',
  'A质量3kg在光滑水平面上；B质量2kg竖直悬挂。轻绳跨过理想定滑轮连接两物体，由静止释放2s后剪断。',
  '光滑水平面，A质量2kg，初位置0m，初速度4m/s；B质量1kg，初位置6m，初速度1m/s。发生碰撞，求碰后速度。',
  '绝热混合，甲质量1kg，温度20℃；乙质量2kg，温度80℃。求平衡温度。',
  '轻质杠杆平衡，左侧距离2m；右侧距离3m。求质量。',
  '滑轮组3段绳承重，重物质量5kg，匀速提升3m，求拉力。',
])
  test('多对象条件不全：' + question, () => assert.throws(() => parseOffline(question)))
