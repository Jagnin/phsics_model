import type { ReactNode } from 'react'
import type { Frame, Scene, Solution } from './types'

type DiagramProps = { scene: Scene; solution: Solution; frame?: Frame }
const ink = '#162849',
  steel = '#617695',
  blue = '#255bf5',
  teal = '#068973',
  orange = '#db641e'
const fmt = (value: number) => String(Number(value.toPrecision(4)))
const short = (x: string, n = 6) => (x.length > n ? x.slice(0, n - 1) + '…' : x)
const values = (solution: Solution) => Object.fromEntries(solution.metrics.map((m) => [m.key, m.value]))
const rad = Math.PI / 180

function Arrow({
  from: [x, y],
  to: [a, b],
  color,
  width = 3,
}: {
  from: number[]
  to: number[]
  color: string
  width?: number
}) {
  const length = Math.hypot(a - x, b - y)
  const head = Math.min(12, length / 2)
  return (
    <g transform={`translate(${x} ${y}) rotate(${Math.atan2(b - y, a - x) / rad})`}>
      <line x2={length - head / 2} stroke={color} strokeWidth={width} strokeLinecap="round" />
      <path d={`M${length} 0l-${head} -${head / 2}v${head}Z`} fill={color} />
    </g>
  )
}

function RayDiagram({ scene: s, solution }: DiagramProps) {
  const { refraction } = values(solution)
  const angle = s.angle!
  const same = s.bodies[0].index === s.bodies[1].index
  // Polar angle starts on the normal, positive towards the outgoing half-plane.
  const ray = (a: number, sign: number, color: string, incoming = false) => {
    const dx = Math.sin(a * rad),
      dy = sign * Math.cos(a * rad)
    const L = Math.min(270, (sign === -1 ? 118 : 145) / Math.max(0.001, Math.abs(dy)))
    const p = (t: number) => [t * dx, t * dy]
    return (
      <g>
        <line
          x2={L * dx}
          y2={L * dy}
          stroke={color}
          strokeWidth={3}
          strokeDasharray={angle === 0 && sign === -1 && !incoming ? '5 7' : undefined}
        />
        <Arrow from={p(L * (incoming ? 0.62 : 0.66))} to={p(L * (incoming ? 0.44 : 0.84))} color={color} />
        <path
          d={`M0 ${49 * sign} A49 49 0 0 ${dx * sign < 0 ? 1 : 0} ${49 * dx} ${49 * dy}`}
          fill="none"
          stroke={color}
          strokeWidth={2}
        />
      </g>
    )
  }
  return (
    <>
      <rect x={32} y={195} width={616} height={157} rx={8} fill="#d7e8ff" opacity={0.85} />
      <path d="M32 195H648" stroke="#7f9ac0" strokeWidth={2} />
      <path d="M340 32V355" stroke={steel} strokeWidth={2} strokeDasharray="7 7" />
      <g transform="translate(340 195)">
        {ray(-angle, -1, blue, true)}
        {!same && ray(angle, -1, orange)}
        {refraction !== undefined && ray(refraction, 1, teal)}
        <circle r={5} fill={ink} />
      </g>
      <text x={42} y={33} fill={blue} fontWeight="bold">
        入射 {fmt(angle)}°
      </text>
      {!same && (
        <text x={638} y={33} textAnchor="end" fill={orange} fontWeight="bold">
          反射 {fmt(angle)}°
        </text>
      )}
      <text x={353} y={32} fill={steel} fontSize={15}>
        法线
      </text>
      <text x={42} y={62} fill={steel}>
        {short(s.bodies[0].id)}　n₁ = {fmt(s.bodies[0].index!)}
      </text>
      <text x={42} y={292} fill={steel}>
        {short(s.bodies[1].id)}　n₂ = {fmt(s.bodies[1].index!)}
      </text>
      <text x={42} y={326} fill={teal} fontWeight="bold">
        {refraction === undefined ? '全反射' : '折射 ' + fmt(refraction) + '°'}
      </text>
    </>
  )
}

function Circuit({ scene: { bodies, voltage }, solution }: DiagramProps) {
  const m = values(solution)
  const inside = [...new Set(bodies.flatMap((b) => [b.from!, b.to!]))].filter((x) => x !== 'P' && x !== 'N')
  const nodes = ['P', ...inside, 'N']
  const gap = Math.max(104, 376 / (nodes.length - 1))
  const X = (index: number) => 58 + index * gap
  const x = (name: string) => X(nodes.indexOf(name))
  const mid = (x('P') + x('N')) / 2
  const first = 142
  const step = Math.min(90, Math.max(52, 178 / Math.max(1, bodies.length - 1)))
  const y = (i: number) => first + i * step
  // Node buses end at their last connection. Only solid dots join crossing wires.
  return (
    <>
      <g stroke={ink} strokeWidth={2.5} fill="none">
        <path d={`M58 55H${mid - 7}m14 0H${x('N')}`} />
        <path d={`M${mid - 7} 38V72M${mid + 7} 45V65`} strokeWidth={4} />
        {nodes.map((node, i) => {
          const connects = bodies.flatMap((b, j) => (b.from === node || b.to === node ? [y(j)] : []))
          return (
            <line
              key={node}
              x1={X(i)}
              y1={i === 0 || i === nodes.length - 1 ? 55 : Math.min(...connects)}
              x2={X(i)}
              y2={Math.max(...connects)}
            />
          )
        })}
      </g>
      <text x={mid} y={29} textAnchor="middle" fontWeight="bold" fill={blue}>
        {voltage} V
      </text>
      <text x={mid - 30} y={46} textAnchor="middle">
        +
      </text>
      <text x={mid + 30} y={46} textAnchor="middle">
        −
      </text>
      {nodes.map((node, i) => (
        <text key={node} x={X(i) + 12} y={98} fontWeight={600} fill={steel}>
          {short(node, 5)}
        </text>
      ))}
      {bodies.map((b, i) => {
        const a = x(b.from!),
          z = x(b.to!)
        const center = Math.min(a, z) + gap / 2
        const current = m['i' + i]
        return (
          <g key={b.id} transform={`translate(0 ${y(i)})`}>
            <line x1={a} x2={z} stroke={ink} strokeWidth={2.5} />
            <circle cx={a} r={5} fill={ink} />
            <circle cx={z} r={5} fill={ink} />
            <rect
              x={center - 34}
              y={-12}
              width={68}
              height={24}
              rx={2}
              stroke={blue}
              strokeWidth={2.7}
              fill="#f5f9ff"
            />
            <text x={center} y={6} fill={blue} textAnchor="middle" fontSize={16} fontWeight={600}>
              {short(b.id)}
            </text>
            <text x={center} y={-20} fill={ink} textAnchor="middle" fontSize={16}>
              {fmt(b.resistance!)} Ω
            </text>
            <text x={x('N') + 32} y={6} fill={teal} fontWeight={600}>
              {current === 0 ? '—' : (z - a) * current > 0 ? '→' : '←'} {fmt(Math.abs(current))} A
            </text>
          </g>
        )
      })}
      <text x={58} y={y(bodies.length - 1) + 54} fontSize={15} fill={steel}>
        实心圆点表示导线相连　·　箭头表示实际电流方向
      </text>
    </>
  )
}

function Balance({ scene: s, solution }: DiagramProps) {
  const m = values(solution)
  const max = Math.max(1e-10, ...s.bodies.map((b) => Math.abs(b.x!)))
  const maxMass = Math.max(...s.bodies.map((b) => b.mass ?? m.mass))
  const levels = Array<number>(s.bodies.length).fill(-Infinity)
  return (
    <>
      <text x={340} y={48} textAnchor="middle" fontWeight="bold">
        {m.torque === 0 ? '水平平衡' : m.torque > 0 ? '左侧有下沉趋势' : '右侧有下沉趋势'}
      </text>
      <path d="M340 167L315 215H365Z" fill="#d1deed" stroke={steel} strokeWidth={2} />
      <path d="M302 216H378" stroke={steel} strokeWidth={4} strokeLinecap="round" />
      <rect x={48} y={146} width={584} height={19} rx={4} fill="#a9c5f7" stroke={blue} strokeWidth={2} />
      {Array.from({ length: 21 }, (_, i) => (
        <path key={i} d={`M${340 + (i - 10) * 24.5} 146v${i % 5 ? 6 : 11}`} stroke={blue} strokeWidth={2} />
      ))}
      <circle cx={340} cy={156} r={6} fill={ink} />
      <text x={340} y={136} textAnchor="middle" fill={steel}>
        O
      </text>
      {[...s.bodies]
        .sort((a, b) => a.x! - b.x!)
        .map((b) => {
          const x = 340 + (245 * b.x!) / max
          const level = levels.findIndex((prev) => x - prev > 105)
          const row = level < 0 ? 0 : level
          levels[row] = x
          const mass = b.mass ?? m.mass
          const color = b.mass === undefined ? teal : blue
          const len = 34 + (42 * mass) / maxMass
          const y = 246 + row * 40
          return (
            <g key={b.id}>
              <Arrow from={[x, 165]} to={[x, 165 + len]} color={color} />
              <path d={`M${x} ${165 + len}V${y}`} stroke={color} strokeDasharray="2 4" />
              <text x={x} y={y + 17} fontSize={16} textAnchor="middle" fontWeight="bold" fill={color}>
                {short(b.id, 3)} · {fmt(mass)} kg
              </text>
              <text x={x} y={y + 36} fontSize={15} textAnchor="middle" fill={steel}>
                {fmt(b.x!)} m
              </text>
            </g>
          )
        })}
      <text x={40} y={96} fill={steel}>
        左　{fmt(m.left)} N·m
      </text>
      <text x={640} y={96} textAnchor="end" fill={steel}>
        右　{fmt(m.right)} N·m
      </text>
    </>
  )
}

function Pulley({ scene: s, solution }: DiagramProps) {
  const n = s.strands!,
    m = values(solution)
  const gap = Math.min(72, 350 / n)
  const radius = gap / 2
  const X = (i: number) => 275 + (i - n / 2) * gap
  const upper = 105,
    lower = 220
  const hook = (X(0) + X(n - 1)) / 2
  const firstBottom = n % 2 === 1
  const fixed = firstBottom ? lower : upper
  return (
    <>
      <rect x={X(0) - 40} y={48} width={n * gap + 80} height={12} fill={steel} rx={3} />
      <path d={`M${hook} ${lower + 46}V285`} stroke={ink} strokeWidth={3} />
      <rect x={hook - 60} y={283} width={120} height={49} rx={6} fill={blue} />
      <text x={hook} y={314} fill="white" textAnchor="middle" fontWeight="bold">
        {fmt(s.bodies[0].mass!)} kg
      </text>
      <path d={`M${X(0)} ${fixed}V${firstBottom ? 266 : 60}`} stroke={steel} strokeWidth={3} />
      <path d={`M${X(0) - 4} 266H${X(n - 1) + 4}`} stroke={steel} strokeWidth={5} strokeLinecap="round" />
      {Array.from({ length: n }, (_, i) => {
        const top = (n - i) % 2 === 1
        const y = top ? upper : lower
        const x = X(i) + radius
        return (
          <g key={i}>
            <line x1={X(i)} y1={upper} x2={X(i)} y2={lower} stroke={blue} strokeWidth={3} />
            <circle cx={x} cy={y} r={radius - 2} fill="#dce7fb" stroke={steel} strokeWidth={2} />
            <line x1={x} y1={y} x2={x} y2={top ? 60 : 266} stroke={steel} strokeWidth={3} />
            <path
              d={`M${X(i)} ${y}a${radius} ${radius} 0 0 ${top ? 1 : 0} ${gap} 0`}
              stroke={blue}
              fill="none"
              strokeWidth={3}
            />
            <circle cx={x} cy={y} r={5} fill={steel} />
          </g>
        )
      })}
      <circle cx={X(0)} cy={fixed} r={5} fill={ink} />
      <line x1={X(n)} y1={upper} x2={X(n)} y2={182} stroke={blue} strokeWidth={3} />
      <Arrow from={[X(n), 183]} to={[X(n), 257]} color={orange} />
      <text x={X(n) + 20} y={208} fill={orange} fontWeight="bold">
        F = {fmt(m.force)} N
      </text>
      <text x={X(n) + 20} y={236} fill={steel}>
        s = {fmt(m.distance)} m
      </text>
      <Arrow from={[hook - 82, 334]} to={[hook - 82, 277]} color={teal} />
      <text x={hook - 96} y={314} textAnchor="end" fill={teal}>
        h = {fmt(s.height!)} m
      </text>
      <text x={275} y={365} textAnchor="middle" fill={steel}>
        承重绳段 {n}　·　机械效率 {fmt(s.efficiency! * 100)}%
      </text>
    </>
  )
}

function Pressure({ scene: s, solution }: DiagramProps) {
  const m = values(solution)
  const label = s.density === undefined ? '接触面压强' : '池底液体表压'
  if (s.density === undefined) {
    const h = Math.min(72, 205 / s.bodies.length)
    return (
      <>
        <rect x={86} y={273} width={508} height={16} rx={4} fill={steel} />
        {s.bodies.map((b, i) => (
          <g key={b.id} transform={`translate(340 ${273 - (i + 1) * h})`}>
            <rect x={-102 + i * 2} width={204 - i * 4} height={h - 2} rx={4} fill={i % 2 ? teal : blue} />
            <text
              y={h / 2}
              dominantBaseline="middle"
              fill="white"
              textAnchor="middle"
              fontSize={Math.min(18, h - 1)}
            >
              {short(b.id)} · {fmt(b.mass!)} kg
            </text>
          </g>
        ))}
        {[270, 305, 340, 375, 410].map((x) => (
          <Arrow key={x} from={[x, 274]} to={[x, 315]} color={orange} />
        ))}
        <text x={340} y={352} textAnchor="middle" fontWeight="bold">
          {label}　{fmt(m.pressure)} Pa
        </text>
      </>
    )
  }
  const b = s.bodies[0],
    height = b.volume! / b.area!,
    depth = s.depth!
  const scale = 220 / (depth + height - m.immersion)
  const water = 292 - scale * depth
  const tolerance = 8 * Number.EPSILON
  const suspension =
    Math.abs(b.mass! / s.density - b.volume!) <= tolerance * b.volume! &&
    depth * b.area! > b.volume! * (1 + tolerance)
  // A supported prism touches the floor even if the water is deeper than its height.
  const bottom =
    m.support > 0 ? 292 : suspension ? (water + 292 + height * scale) / 2 : water + scale * m.immersion
  const top = bottom - height * scale
  const center = (bottom + top) / 2
  const arrow = Math.min(68, 318 - center, center - 35)
  return (
    <>
      <rect x={92} y={water} width={496} height={292 - water} fill="#b2d8ff" opacity={0.66} />
      <rect
        x={259}
        y={top}
        width={144}
        height={height * scale}
        fill="#9dbaff"
        stroke={blue}
        strokeWidth={2.5}
        rx={4}
      />
      <path d={`M92 ${water}H588`} stroke="#528fc9" strokeWidth={2} strokeDasharray="7 4" />
      <path d="M92 50V292H588V50" fill="none" stroke={steel} strokeWidth={5} strokeLinejoin="round" />
      <Arrow from={[308, center]} to={[308, center + arrow]} color={orange} />
      <Arrow from={[354, center]} to={[354, center - (arrow * m.buoyancy) / m.weight]} color={teal} />
      {m.support > 0 && (
        <Arrow from={[381, bottom]} to={[381, bottom - (arrow * m.support) / m.weight]} color={blue} />
      )}
      <text x={120} y={Math.abs(water - 150) < 20 ? 184 : 153} fill={orange} fontWeight="bold">
        G = {fmt(m.weight)} N
      </text>
      <text x={422} y={Math.abs(water - 119) < 20 ? 96 : 119} fill={teal} fontWeight="bold">
        F浮 = {fmt(m.buoyancy)} N
      </text>
      {m.support > 0 && (
        <text x={422} y={Math.abs(water - 156) < 20 ? 188 : 156} fill={blue}>
          N = {fmt(m.support)} N
        </text>
      )}
      <text x={340} y={340} textAnchor="middle" fontWeight="bold">
        {label}　{fmt(m.pressure)} Pa
      </text>
    </>
  )
}

function Thermal({ scene: s, solution }: DiagramProps) {
  const m = values(solution)
  const lo = Math.min(...s.bodies.map((b) => b.temperature!)),
    hi = Math.max(...s.bodies.map((b) => b.temperature!))
  const X = (T: number) => (hi === lo ? 354 : 186 + (334 * (T - lo)) / (hi - lo))
  const x = X(m.temperature)
  const dy = Math.min(102, Math.max(64, 200 / s.bodies.length))
  const end = 106 + dy * s.bodies.length
  return (
    <>
      <text x={x} y={65} textAnchor="middle" fill={ink} fontWeight="bold">
        平衡温度　{fmt(m.temperature)} °C
      </text>
      <path d={`M${x} 80V${end}`} stroke={steel} strokeDasharray="6 6" strokeWidth={2} />
      {s.bodies.map((b, i) => {
        const q = m['heat' + i]
        const c = q > 0 ? orange : q < 0 ? teal : steel
        return (
          <g transform={`translate(0 ${102 + (i + 0.5) * dy})`} key={b.id}>
            <text x={150} y={-6} textAnchor="end" fill={ink}>
              {short(b.id)}
            </text>
            <text x={150} y={18} textAnchor="end" fill={steel} fontSize={16}>
              {fmt(b.temperature!)} °C
            </text>
            <line x1={186} x2={520} stroke="#cbd9eb" strokeWidth={6} strokeLinecap="round" />
            <Arrow from={[X(b.temperature!), 0]} to={[x, 0]} color={c} width={5} />
            <circle cx={X(b.temperature!)} r={7} stroke={c} strokeWidth={4} fill="white" />
            <text x={553} y={-6} fill={c}>
              {q > 0 ? '吸热' : q < 0 ? '放热' : '无净热量'}
            </text>
            <text x={553} y={18} fill={steel} fontSize={16}>
              {fmt(Math.abs(q))} J
            </text>
          </g>
        )
      })}
      <text x={340} y={end + 39} textAnchor="middle" fontSize={16} fill={steel}>
        初温与终温对比　·　横轴为温度
      </text>
    </>
  )
}

export function ModuleDiagram(props: DiagramProps) {
  const { scene: s } = props
  let content: ReactNode = null
  let W = 680,
    H = 390
  const n = s.bodies.length
  switch (s.domain) {
    case 'circuit':
      W = Math.max(W, 280 + 104 * (new Set(s.bodies.flatMap((b) => [b.from, b.to])).size - 1))
      H = Math.max(H, 228 + 52 * (n - 1))
      content = <Circuit {...props} />
      break
    case 'lever':
      H = Math.max(H, 298 + 40 * (n - 1))
      content = <Balance {...props} />
      break
    case 'pulley':
      content = <Pulley {...props} />
      break
    case 'fluid':
      content = <Pressure {...props} />
      break
    case 'optics':
      content = <RayDiagram {...props} />
      break
    case 'thermal':
      H = Math.max(H, 178 + 64 * n)
      content = <Thermal {...props} />
      break
  }
  return (
    <div style={{ width: '100%', height: '100%', overflow: 'auto' }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={s.title + ' 示意图'}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          minWidth: W > 680 ? W * 0.78 : 0,
          minHeight: H > 390 ? H * 0.78 : 0,
        }}
        fill={ink}
        fontFamily="inherit"
        fontSize={18}
        fontWeight={500}
      >
        <title>{s.title}</title>
        {content}
      </svg>
    </div>
  )
}
