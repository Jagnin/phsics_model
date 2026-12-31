import { Vector3 as V, Box3 } from 'three'
import type { FemModel, FemFrame, FemResult } from '../core/femTypes'
import type { Solution, XYZ } from '../core/types'
import type { Camera } from './draw'

export const palettes = {
  positive: ['#2148aa', '#137ecd', '#00afae', '#a8d677', '#ffc452', '#ef693c', '#c22854'],
  signed: ['#2447a5', '#3089ce', '#79cce4', '#eef0e8', '#fcca83', '#f3784a', '#bf2444'],
}
export const channels = {
  mises: ['等效应力', 'MPa'],
  plastic: ['累积塑性应变', '%'],
  sxx: ['轴向应力 σₓ', 'MPa'],
  syy: ['正应力 σᵧ', 'MPa'],
  szz: ['正应力 σz', 'MPa'],
  sxy: ['剪应力 τₓᵧ', 'MPa'],
  exx: ['轴向应变 εₓ', '%'],
  exy: ['剪应变 εₓᵧ', '%'],
  pxx: ['塑性应变 εₓᵖ', '%'],
}
export type Channel = keyof typeof channels
export function sample(e: FemResult, k: Channel) {
  if (k === 'mises') return e.mises / 1e6
  if (k === 'plastic') return e.eqPlastic * 100
  const i = ['xx', 'yy', 'zz', 'xy', 'yz', 'zx'].indexOf(k.slice(1))
  return k[0] === 's' ? e.stress[i] / 1e6 : 100 * (k === 'pxx' ? e.plasticStrain[i] : e.strain[i])
}
type Face = { ids: number[]; owner: number; opposite: number }
function outer(f: FemModel) {
  const map = new Map<string, Face>()
  f.elements.forEach(({ nodes }, owner) =>
    nodes.forEach((opposite, k) => {
      const ids = nodes.filter((_, j) => j !== k)
      const key = ids
        .slice()
        .sort((a, b) => a - b)
        .join('/')
      if (map.has(key)) map.delete(key)
      else map.set(key, { ids, owner, opposite })
    }),
  )
  return [...map.values()]
}
export function femGeometry(model: FemModel, result: Solution) {
  const base = model.nodes.map((p) => new V(...p)),
    bounds = new Box3().setFromPoints(base)
  const span = bounds.getSize(new V()).length()
  const faces = outer(model)
  const max: Record<string, number> = {}
  for (const key of Object.keys(channels)) max[key] = 0
  let scale = 100,
    forceMax = 0
  for (const frame of result.frames) {
    const f = frame.fem!
    // If a ||sym(grad u)|| < 1, I + a grad u cannot invert even a thin tetrahedron.
    if (frame.values.strainMax > 0) scale = Math.min(scale, 0.32 / frame.values.strainMax)
    for (const [i, e] of f.elements.entries()) {
      for (const key of Object.keys(channels) as Channel[])
        max[key] = Math.max(max[key], Math.abs(sample(e, key)))
      const nodes = model.elements[i].nodes
      // Keep relative changes of every edge small at the illustrative scale.
      for (let j = 0; j < 4; j++)
        for (let l = j + 1; l < 4; l++) {
          const a = nodes[j],
            b = nodes[l],
            delta = new V(...f.displacements[a]).sub(new V(...f.displacements[b])).length()
          if (delta > 0) scale = Math.min(scale, (0.32 * base[a].distanceTo(base[b])) / delta)
        }
    }
    for (const p of f.displacements)
      if (Math.hypot(...p) > 0) scale = Math.min(scale, (0.135 * span) / Math.hypot(...p))
    for (const p of [...f.forces, ...f.reactions]) forceMax = Math.max(forceMax, Math.hypot(...p))
  }
  const auto = Math.max(1, Math.floor(scale))
  // Include movement over the whole experiment, keeping the camera still while scrubbing.
  const v = new V()
  for (const frame of result.frames) {
    frame.fem!.displacements.forEach((d, i) =>
      bounds.expandByPoint(
        v
          .set(...d)
          .multiplyScalar(auto)
          .add(base[i]),
      ),
    )
  }
  const center = bounds.getCenter(new V()),
    extent = bounds.getSize(new V()).multiplyScalar(0.5)
  return { base, center, extent, span, faces, auto, max, forceMax, model }
}
export type FemGeometry = ReturnType<typeof femGeometry>
export function displace(g: FemGeometry, f: FemFrame, scale: number) {
  return g.base.map((p, i) => p.clone().addScaledVector(new V(...f.displacements[i]), scale))
}
export function legend(g: FemGeometry, k: Channel) {
  const top = g.max[k],
    signed = k !== 'mises' && k !== 'plastic'
  return { lo: signed ? -top : 0, hi: top, colors: signed ? palettes.signed : palettes.positive }
}
type P = { x: number; y: number }
export type Painted = { owner: number; points: P[] }
export function pickFace(faces: Painted[], cursor: P) {
  for (let i = faces.length - 1; i >= 0; i--) {
    const f = faces[i],
      s = f.points.map((p, j) => {
        const q = f.points[(j + 1) % 3]
        return (q.x - p.x) * (cursor.y - p.y) - (q.y - p.y) * (cursor.x - p.x)
      })
    if ((s.every((x) => x >= -1e-6) || s.every((x) => x <= 1e-6)) && s.some((x) => Math.abs(x) > 1e-6))
      return f.owner
  }
  return -1
}
export type FemOptions = {
  channel: Channel
  amplify: boolean
  wire: boolean
  vectors: boolean
  reference: boolean
  selected: number
}
export const defaults: FemOptions = {
  channel: 'mises',
  amplify: true,
  wire: true,
  vectors: true,
  reference: true,
  selected: -1,
}
export function paintFem(
  canvas: HTMLCanvasElement,
  g: FemGeometry,
  f: FemFrame,
  cam: Camera,
  o: FemOptions,
): Painted[] {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    dpr = Math.min(devicePixelRatio || 1, 2.5)
  if (!w || !h) return []
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  const c = canvas.getContext('2d')!
  c.setTransform(dpr, 0, 0, dpr, 0, 0)
  c.clearRect(0, 0, w, h)
  c.lineCap = 'round'
  c.lineJoin = 'round'
  const cy = Math.cos(cam.yaw),
    sy = Math.sin(cam.yaw),
    cp = Math.cos(cam.pitch),
    sp = Math.sin(cam.pitch)
  const right = new V(cy, 0, -sy),
    up = new V(-sy * sp, cp, -cy * sp),
    eye = new V(sy * cp, sp, cy * cp)
  const pts = displace(g, f, o.amplify ? g.auto : 1)
  const half = (axis: V) => g.extent.dot(new V(Math.abs(axis.x), Math.abs(axis.y), Math.abs(axis.z)))
  const dx = half(right),
    dy = half(up)
  const fit =
    cam.zoom *
    Math.min(
      (w * 0.74) / (2 * dx + 0.07 * g.span),
      ((h - 130) * 0.8) / (2 * dy + 0.1 * g.span),
      (1.7 * Math.min(w, h)) / g.span,
    )
  const project = (p: V) => ({
    x: w / 2 + fit * (p.dot(right) - g.center.dot(right)),
    y: h * 0.5 + 7 - fit * (p.dot(up) - g.center.dot(up)),
  })
  function path(points: P[], color: string, width = 1, fill?: string) {
    c.beginPath()
    points.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)))
    if (fill) {
      c.closePath()
      c.fillStyle = fill
      c.fill()
    }
    c.strokeStyle = color
    c.lineWidth = width
    c.stroke()
  }
  const screen = pts.map(project),
    rest = g.base.map(project)
  const light = new V(0.2, 0.65, 0.74).normalize()
  const shades = legend(g, o.channel)
  const tint = (value: number, fac: number) => {
    const ramp = shades.colors,
      r = shades.hi - shades.lo
    const t =
      (r ? Math.max(0, Math.min(1, (value - shades.lo) / r)) : shades.colors === palettes.signed ? 0.5 : 0) *
      (ramp.length - 1)
    const j = Math.min(ramp.length - 2, Math.floor(t))
    const rgb = [1, 3, 5]
      .map((k) => [ramp[j], ramp[j + 1]].map((color) => parseInt(color.slice(k, k + 2), 16)))
      .map(([a, b]) => Math.round(fac * (a + (t - j) * (b - a))))
    return 'rgb(' + rgb.join(',') + ')'
  }
  const visible = g.faces
    .flatMap(({ ids, opposite, owner }) => {
      const [a, b, d] = ids.map((i) => pts[i])
      const n = b.clone().sub(a).cross(d.clone().sub(a)).normalize()
      if (n.dot(pts[opposite].clone().sub(a)) > 0) n.negate()
      if (n.dot(eye) <= 1e-10) return []
      const color = tint(sample(f.elements[owner], o.channel), 0.87 + 0.13 * Math.max(0, n.dot(light)))
      return [
        { owner, points: ids.map((i) => screen[i]), depth: eye.dot(a.clone().add(b).add(d)), color, ids },
      ]
    })
    .sort((a, b) => a.depth - b.depth)
  for (const face of visible) {
    path(face.points, face.color, 1.1, face.color)
    if (o.wire) path([...face.points, face.points[0]], '#10285175', 0.95)
  }
  if (o.reference) {
    c.setLineDash([3, 4])
    for (const { ids } of visible)
      path(
        [...ids, ids[0]].map((i) => rest[i]),
        '#40527265',
        0.85,
      )
    c.setLineDash([])
  }
  const element = g.model.elements[o.selected]
  if (element) {
    for (const i of element.nodes)
      for (const j of element.nodes)
        if (i < j) {
          path([screen[i], screen[j]], '#162843c9', 3.5)
          path([screen[i], screen[j]], '#fff1a2', 1.8)
        }
  }
  const mark = (p: P, a: number, color: string) => {
    c.beginPath()
    c.arc(p.x, p.y, a, 0, Math.PI * 2)
    c.fillStyle = color
    c.fill()
    c.strokeStyle = 'white'
    c.lineWidth = 1
    c.stroke()
  }
  if (o.wire) for (const i of new Set(visible.flatMap((face) => face.ids))) mark(screen[i], 2.25, '#193e6b')
  function arrow(a: P, b: P, color: string) {
    const t = Math.atan2(b.y - a.y, b.x - a.x)
    path([a, b], '#ffffffce', 4)
    path([a, b], color, 2.3)
    path(
      [b, ...[-0.42, 0.42].map((d) => ({ x: b.x - 7 * Math.cos(t + d), y: b.y - 7 * Math.sin(t + d) }))],
      color,
      1,
      color,
    )
  }
  if (o.vectors) {
    const paint = (p: XYZ, i: number, color: string) => {
      const v = new V(...p),
        l = v.length()
      if (!l || l < g.forceMax * 1e-6) return
      const start = screen[i],
        r = (12 + 32 * Math.sqrt(l / g.forceMax)) / l
      const b = { x: start.x + r * v.dot(right), y: start.y - r * v.dot(up) }
      if (Math.hypot(start.x - b.x, start.y - b.y) > 7) arrow(start, b, color)
      else mark(start, 3, color)
    }
    f.reactions.forEach((p, i) => paint(p, i, '#007e75'))
    f.forces.forEach((p, i) => paint(p, i, '#e05419'))
  }
  const origin = { x: 43, y: h - 53 }
  c.font = 'bold 11px system-ui'
  c.textAlign = 'center'
  for (let i = 0; i < 3; i++) {
    const x = right.getComponent(i),
      y = -up.getComponent(i),
      color = ['#ce5155', '#07876b', '#345ce6'][i]
    if (Math.hypot(x, y) < 0.22) continue
    const tip = { x: origin.x + 24 * x, y: origin.y + 24 * y }
    arrow(origin, tip, color)
    c.fillStyle = color
    c.fillText('xyz'[i], origin.x + 34 * x, origin.y + 34 * y + 3)
  }
  canvas.dataset.faces = String(g.faces.length)
  canvas.dataset.channel = o.channel
  canvas.dataset.scale = String(o.amplify ? g.auto : 1)
  return visible
}
