import type { Vector3 } from 'three'
import type { Frame, Scene } from '../core/types'
import { V, plus } from './basis'
import {
  coil,
  pose,
  spatialArrows,
  springSites,
  tangentBasis,
  type Pose,
  type SpatialGeometry,
  type SurfacePatch,
} from './spatial'

type P = { x: number; y: number }
type Painting = {
  c: CanvasRenderingContext2D
  view: Vector3
  px: number
  colors: string[]
  line: (ps: P[], color: string, weight?: number, dash?: number[]) => void
  poly: (ps: P[], fill: string | CanvasGradient, edge?: string, width?: number) => void
  disk: (p: P, r: number, fill: string | CanvasGradient, stroke?: string, weight?: number) => void
  gradient: (ps: P[], a: string, b: string) => CanvasGradient
  text: (p: P, label: string, color: string, font?: string, outline?: boolean) => void
  project: (p: Vector3) => P
  ball: (center: Vector3, r: number, color: string) => void
}
const TAU = Math.PI * 2
const circle = (n: number, f: (angle: number) => Vector3) =>
  Array.from({ length: n + 1 }, (_, i) => f((TAU * i) / n))
function mix(rgb: string, end: string, ratio: number) {
  const weight = Math.max(0, Math.min(1, ratio))
  const channels = [1, 3, 5].map((i) =>
    Math.round(parseInt(rgb.slice(i, i + 2), 16) * (1 - weight) + parseInt(end.slice(i, i + 2), 16) * weight),
  )
  return 'rgb(' + channels.join(',') + ')'
}
const accent = '#ffd76b'
const ink = '#29466f'

export function spatialPainter(scene: Scene, space: SpatialGeometry, frame: Frame, paint: Painting) {
  const { view, px, colors, line, poly, disk, gradient, text, project, ball, c } = paint
  const { surfaces, scale } = space
  const light = V(-0.35, 0.88, 0.35).addScaledVector(view, 0.35).normalize()
  const bodies = frame.bodies.map((state, i) => pose(scene.bodies[i], state))
  const springs = springSites(scene, frame)
  const contacts = frame.spatialContacts ?? []
  const projectAll = (points: Vector3[]) => points.map(project)
  const shade = (color: string, n: Vector3) => {
    const h = n.dot(light)
    return h < 0.25 ? mix(color, '#0d244c', 0.48 * (0.25 - h)) : mix(color, '#ecf8ff', 0.52 * (h - 0.25))
  }
  function plane(patch: SurfacePatch) {
    const { rows, columns, axis, origin } = patch
    const a = rows[0],
      b = rows.at(-1)!
    const outer = [a[0], a.at(-1)!, b.at(-1)!, b[0]]
    const outline = projectAll(outer)
    const offset = axis.clone().multiplyScalar(-scale * 0.016)
    // Draw just the slab below the contact plane. Its upper face is exactly the input plane.
    for (let i = 0; i < 4; i++) {
      const p = outer[i],
        q = outer[(i + 1) % 4]
      const normal = q.clone().sub(p).cross(axis)
      if (normal.dot(view) > 0) {
        const wall = [p, q, q.clone().add(offset), p.clone().add(offset)]
        poly(projectAll(wall), '#87a8cf88', '#6186b1a1', 0.8)
      }
    }
    poly(outline, gradient(outline, '#fcffffcf', '#b3d1f6ad'), '#738fb9', 1.1)
    for (const runs of [rows, columns]) {
      runs.slice(1, -1).forEach((run, j) => {
        const pts = projectAll(run)
        line(pts, (j + 1) % 5 ? '#6e99cc42' : '#6188bc70', 0.8)
        const a = pts.at(-1)!,
          b = pts[0]
        line([a, { x: a.x + 0.035 * (b.x - a.x), y: a.y + 0.035 * (b.y - a.y) }], '#5c7fa8', 1)
      })
    }
    line([...outline, outline[0]], '#688eb1', 1.1)
    // Elliptical contact shadows on the actual plane, independent of camera yaw.
    const { u, v } = tangentBasis(axis)
    for (const pose of bodies) {
      const dist = pose.center.clone().sub(origin).dot(axis)
      const r = Math.max(pose.span.x, pose.span.y, pose.span.z)
      if (dist < 0 || dist > r * 4) continue
      const foot = plus(pose.center, axis, -dist)
      c.save()
      c.globalAlpha = Math.max(0.025, 0.22 - (0.052 * dist) / r)
      c.shadowColor = '#163e76'
      c.shadowBlur = 8
      poly(
        projectAll(
          circle(32, (a) => plus(foot, u, 0.85 * r * Math.cos(a)).addScaledVector(v, 0.85 * r * Math.sin(a))),
        ),
        '#2a436e',
      )
      c.restore()
    }
  }
  function shell(patch: SurfacePatch) {
    const { rows, columns, origin, source, axis } = patch
    if (source.kind === 'sphere') {
      const center = project(origin),
        r = source.radius! * px
      const fill = c.createRadialGradient(center.x, center.y, 0, center.x, center.y, r)
      fill.addColorStop(0, '#deefff16')
      fill.addColorStop(0.8, '#aed8f340')
      fill.addColorStop(1, '#7babdc75')
      disk(center, r, fill, '#4685ab', 1.35)
    } else {
      // Project a translucent shell, kept behind the moving solids for an unobstructed view inside.
      for (let j = 0; j < rows.length - 1; j++) {
        const outer = projectAll(rows[j + 1])
        const inner = projectAll(rows[j])
        poly(
          [...outer, ...inner.reverse()],
          source.inside || source.kind === 'paraboloid' ? '#72bfce1b' : '#6da2e22d',
        )
      }
    }
    const normalAt = (p: Vector3) => {
      const radial = p.clone().sub(origin)
      if (source.kind === 'sphere') return radial
      radial.projectOnPlane(axis)
      if (source.kind === 'torus') return p.clone().sub(origin).sub(radial.setLength(source.majorRadius!))
      if (source.kind === 'paraboloid') radial.addScaledVector(axis, -source.radius!)
      return radial
    }
    const stroke = (path: Vector3[], rim: boolean) => {
      let run: P[] = []
      let facing = false
      const flush = () => {
        if (run.length > 1)
          line(
            run,
            rim ? '#477ca4dc' : facing ? '#467fb880' : '#4a91bd47',
            rim ? 1.7 : facing ? 1 : 0.8,
            rim || facing ? [] : [3, 3],
          )
      }
      for (const p of path) {
        const near = normalAt(p).dot(view) >= 0
        if (near !== facing && run.length) {
          flush()
          run = [run.at(-1)!]
        }
        run.push(project(p))
        facing = near
      }
      flush()
    }
    if (source.kind === 'torus') {
      // For each cross-section, the silhouette normal is perpendicular to
      // both its centreline tangent and the view. Do not bridge a cusp.
      for (const side of [-1, 1]) {
        let run: P[] = []
        let prior: Vector3 | undefined
        const flush = () => {
          if (run.length > 1) line(run, '#487fa4d9', 1.3)
          run = []
        }
        for (const p of rows[0]) {
          const radial = p.clone().sub(origin).setLength(source.majorRadius!)
          const tangent = axis.clone().cross(radial).normalize()
          const outward = tangent.cross(view).normalize()
          if (prior && prior.dot(outward) < 0.5) flush()
          if (outward.lengthSq()) {
            const centre = radial.add(origin)
            run.push(project(plus(centre, outward, side * source.radius!)))
          }
          prior = outward
        }
        flush()
      }
      rows.slice(0, -1).forEach((row, j) => {
        if (j % 3 === 0) stroke(row, false)
      })
    } else {
      rows.forEach((row, j) => stroke(row, j === rows.length - 1 || (j === 0 && source.kind === 'cylinder')))
    }
    columns.forEach((column) => stroke(column, false))
  }
  function ground() {
    for (const surface of surfaces)
      if (surface.closed) shell(surface)
      else plane(surface)
    for (const s of springs) {
      const chain = projectAll(coil(s.from, s.to, scale * 0.02))
      line(chain, '#21476b', 3.2)
      line(chain, '#bccde4', 1.2)
      if (s.fixed) {
        const p = project(s.to)
        disk(p, 6, '#edf5ff', '#476182', 1.5)
        disk(p, 2.8, '#476182')
      }
    }
  }
  function sphere(p: Pose, color: string) {
    const R = p.span.x
    ball(p.center, R, color)
    // Two great circles fixed in material coordinates, clipped to the visible hemisphere.
    for (const [u, v, width] of [
      [p.u, p.v, 1],
      [p.w, p.u, 0.55],
    ] as const) {
      const start = Math.atan2(view.dot(v), view.dot(u)) - Math.PI / 2
      const seam = Array.from({ length: 41 }, (_, j) => {
        const angle = start + (Math.PI * j) / 40
        return project(plus(p.center, u, R * Math.cos(angle)).addScaledVector(v, R * Math.sin(angle)))
      })
      line(seam, '#2d4a884f', Math.min(7, Math.max(2, R * px * 0.14 * width)))
      line(seam, '#e3f2ffda', Math.min(5, Math.max(0.8, R * px * 0.084 * width)))
    }
    const marker = p.u.dot(view) > 0 ? p.u : p.u.clone().negate()
    disk(
      project(plus(p.center, marker, R)),
      Math.min(6, Math.max(2, R * px * 0.11)),
      marker === p.u ? accent : '#eefaff',
      '#244775',
      1,
    )
  }
  function box(p: Pose, color: string) {
    const faces = [
      { axis: p.u, point: (x: number, y: number, k: number) => p.point(k, x, y) },
      { axis: p.v, point: (x: number, y: number, k: number) => p.point(y, k, x) },
      { axis: p.w, point: (x: number, y: number, k: number) => p.point(x, y, k) },
    ]
    for (const [i, face] of faces.entries()) {
      const sign = Math.sign(face.axis.dot(view))
      if (!sign) continue
      const point = (x: number, y: number) => project(face.point(x, y, sign))
      const facePoints = (f: number) => [point(-f, -f), point(f, -f), point(f, f), point(-f, f)]
      const points = facePoints(1)
      const normal = face.axis.clone().multiplyScalar(sign)
      const bright = shade(color, normal),
        dark = mix(color, '#102555', 0.36 - 0.28 * normal.dot(light))
      poly(points, gradient(points, bright, dark), ink, 1)
      const trim = facePoints(0.91)
      line([...trim, trim[0]], '#deecff70', 0.85)
      // An asymmetric fiducial identifies the same face after a tumble.
      if (Math.abs(face.axis.dot(view)) > 0.13) {
        const a = point(-0.72, 0.72),
          b = point(-0.26, 0.72)
        line(
          [a, b],
          sign > 0 ? accent : '#e0f0ff',
          Math.max(1, Math.min(4, Math.hypot(a.x - b.x, a.y - b.y) * 0.25)),
        )
        for (let j = 0; j <= i; j++) {
          const x = 0.64 - j * 0.17
          line([point(x, -0.68), point(x, -0.48)], '#dcecffc9', 1.35)
        }
      }
    }
  }
  function cylinder(p: Pose, color: string) {
    const side = p.v.dot(view) >= 0 ? 1 : -1
    const onCap = (theta: number, r = 1, h = side) => p.point(Math.cos(theta) * r, h, Math.sin(theta) * r)
    const samples = 64
    const rim = (r: number, h = side) => projectAll(circle(samples, (t) => onCap(t, r, h)))
    const far = rim(1, -side),
      near = rim(1)
    for (let j = 0; j < samples; j++) {
      const t = ((j + 0.5) * TAU) / samples
      const normal = p.u.clone().multiplyScalar(Math.cos(t)).addScaledVector(p.w, Math.sin(t))
      if (view.dot(normal) <= 0) continue
      const fill = shade(color, normal)
      poly([far[j], far[j + 1], near[j + 1], near[j]], fill, fill, 1)
      line([far[j], far[j + 1]], ink, 1.1)
      for (const h of [-0.8, 0.8])
        line(
          [project(onCap((j * TAU) / samples, 1, h)), project(onCap(((j + 1) * TAU) / samples, 1, h))],
          '#e0f4ff90',
          1.5,
        )
    }
    const fill = shade(color, p.v.clone().multiplyScalar(side))
    poly(near, gradient(near, fill, color), ink, 1.2)
    line(rim(0.87), '#eef8ff', Math.min(2, Math.max(0.8, p.span.x * px * 0.06)))
    poly(rim(0.2), '#cfdef7', ink, 0.8)
    poly(rim(0.105), '#385679')
    for (let j = 0; j < 12; j++) {
      const angle = (j * TAU) / 12
      line([project(onCap(angle, j % 3 ? 0.72 : 0.61)), project(onCap(angle, 0.79))], '#eef6ffc9', 1.15)
    }
    // Follow one material line on the cylindrical surface and its two neighbouring caps.
    const theta = p.u.dot(view) >= 0 ? 0 : Math.PI
    const mark = theta === 0 ? accent : '#e1edff'
    line([project(onCap(theta, 0.28)), project(onCap(theta, 1)), project(onCap(theta, 1, -side))], mark, 2.3)
    disk(project(onCap(theta, 0.72)), Math.max(1.8, Math.min(4, p.span.x * px * 0.1)), mark, ink, 0.8)
  }
  function body(i: number) {
    const m = scene.bodies[i],
      p = bodies[i],
      color = colors[i % colors.length]
    const outside = (point: Vector3) => {
      const d = point.clone().sub(p.center)
      return m.solid === 'sphere'
        ? d.length() > p.span.x
        : m.solid === 'cylinder'
          ? Math.abs(d.dot(p.v)) > p.span.y || d.clone().projectOnPlane(p.v).length() > p.span.x
          : Math.abs(d.dot(p.u)) > p.span.x ||
            Math.abs(d.dot(p.v)) > p.span.y ||
            Math.abs(d.dot(p.w)) > p.span.z
    }
    for (const probe of p.probes)
      if (outside(probe.at)) {
        line(projectAll([p.center, probe.at]), '#627fa2', 3.2)
        line(projectAll([p.center, probe.at]), '#dbeeff', 1.1)
      }
    const probeBall = ({ at, radius }: Pose['probes'][number]) => {
      if (radius > 0) ball(at, radius, '#efa43d')
      if (radius * px < 2.5) disk(project(at), 2.3, accent, ink, 0.8)
    }
    const near = (probe: Pose['probes'][number]) => probe.at.clone().sub(p.center).dot(view) >= 0
    for (const q of p.probes) if (!near(q)) probeBall(q)
    if (m.solid === 'box') box(p, color)
    else if (m.solid === 'cylinder') cylinder(p, color)
    else sphere(p, color)
    for (const q of p.probes) if (near(q)) probeBall(q)
    if (bodies.length > 1) {
      const pos = project(p.center),
        r = Math.max(11, Math.min(48, Math.max(p.span.x, p.span.y, p.span.z) * px * 0.83 + 8))
      text(
        { x: pos.x - r, y: pos.y - r * 0.9 },
        m.id.length > 6 ? m.id.slice(0, 5) + '…' : m.id,
        color,
        'bold 13px Arial',
        true,
      )
    }
  }
  function springEnds() {
    for (const s of springs)
      for (const joint of s.fixed ? [s.from] : [s.from, s.to]) {
        disk(project(joint), 3.5, '#eef7ff', '#365375', 1.25)
      }
  }
  function marks() {
    for (const hit of contacts) {
      const p = project(V(...hit.point))
      const impact = hit.mode === 'impact'
      const color = impact ? '#dd6309' : '#008977'
      disk(p, impact ? 6.5 : 4.5, '#fff', color, 1.6)
      disk(p, impact ? 3.3 : 2.1, color)
    }
  }
  return { ground, body, springEnds, marks, contacts, springs, arrows: spatialArrows(scene, frame) }
}
