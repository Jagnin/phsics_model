import type { Vector3 } from 'three'
import type { Frame, Scene } from '../core/types'
import { angleOf, anchoredAt, centerOf, touching, type Mechanism, type Strip } from './mechanism'
import { axis, normal, plus, V } from './basis'

type P = { x: number; y: number }
type Paint = {
  c: CanvasRenderingContext2D
  view: Vector3
  px: number
  colors: string[]
  spin: boolean
  line: (ps: P[], color: string, weight?: number, dash?: number[]) => void
  poly: (ps: P[], fill: string | CanvasGradient, edge?: string, width?: number) => void
  disk: (p: P, r: number, fill: string | CanvasGradient, stroke?: string, weight?: number) => void
  gradient: (ps: P[], a: string, b: string) => CanvasGradient
  text: (p: P, label: string, color: string, font?: string, outline?: boolean) => void
  project: (p: Vector3) => P
  connection: (ps: Vector3[], spring: boolean, slack: number) => void
  ball: (center: Vector3, r: number, color: string) => void
}
const tau = Math.PI * 2
const Z = V(0, 0, 1)
const alongZ = (p: Vector3, z: number) => plus(p, Z, z)
const mid = (p: Vector3, q: Vector3) => p.clone().lerp(q, 0.5)

/** Track surfaces, couplings and rotating bodies share the same world-space orthographic camera. */
export function mechanismPainter(scene: Scene, apparatus: Mechanism, frame: Frame, paint: Paint) {
  const { c, px, view, project, line, disk, poly, gradient, text, colors } = paint
  const { radii, scale, strips } = apparatus
  const rig = apparatus.rig.at(frame)
  const contacts = touching(scene, frame, scale, apparatus.atImpact(frame))
  const front = view.z >= 0 ? 1 : -1
  function drawStrip(strip: Strip) {
    const { sections, thickness, width, material } = strip
    const wall = material === 'wall'
    const z = (front * width) / 2
    // Sweep the contact edge around the entire path, instead of drawing a chord between samples.
    const rings = sections.map(({ edge, n }) => {
      const base = plus(edge, n, -thickness)
      const corners = [alongZ(edge, z), alongZ(edge, -z), alongZ(base, z), alongZ(base, -z)].map(project)
      return { edge, n, corners }
    })
    const pieces = rings
      .slice(1)
      .map((b, index) => {
        const a = rings[index]
        return { a, b, depth: view.dot(mid(a.edge, b.edge)) }
      })
      .sort((a, b) => a.depth - b.depth)
    for (const { a, b } of pieces) {
      const n = mid(a.n, b.n).normalize()
      const above = n.dot(view) > 0
      const k = above ? 0 : 2
      const top = [a.corners[k], a.corners[k + 1], b.corners[k + 1], b.corners[k]]
      const side = [a.corners[0], b.corners[0], b.corners[2], a.corners[2]]
      const fill = above ? (wall ? '#d5dfed' : '#dce9fa') : '#a9bdd9'
      poly(top, fill, fill, 0.9)
      poly(side, wall ? '#7289a9' : '#91afd5', wall ? '#7289a9' : '#91afd5', 0.85)
      const count = Math.max(1, Math.min(48, Math.round((a.edge.distanceTo(b.edge) * px) / (wall ? 10 : 15))))
      if (wall || count > 1) {
        for (let j = 0; j < count; j++) {
          const t = j / count
          const tick = (d: number, f: number) => project(alongZ(a.edge.clone().lerp(b.edge, d), f * z))
          if (wall) {
            const p = a.edge.clone().lerp(b.edge, Math.min(1, t + 0.48 / count))
            line([tick(t, 1), project(alongZ(plus(p, n, -thickness), z))], '#d4e3fa', 1.2)
          } else if (above) line([tick(t, 0.9), tick(t, j % 5 ? 0.73 : 0.55)], '#8faeca', 1.1)
        }
      }
    }
    const outline = (i: number) => rings.map((r) => r.corners[i])
    line(outline(2), '#5d789f', 1.1)
    line(outline(1), '#728eb3', 1.1)
    line(outline(0), '#5b789e', 2.2)
    line(outline(0), '#edf7ff', 1)
    if (!strip.closed) {
      for (const [end, adjacent] of [
        [rings[0], rings[1]],
        [rings.at(-1)!, rings.at(-2)!],
      ]) {
        const { corners: p } = end
        if (end.edge.clone().sub(adjacent.edge).dot(view) > 0) poly([p[1], p[0], p[2], p[3]], '#96afce')
        line([p[1], p[0], p[2], p[3]], '#6c85a6', 1.35)
      }
    }
  }

  function shaft(p: Vector3, q: Vector3, width: number) {
    const path = [project(p), project(q)]
    line(path, '#4b668c', width + 2)
    line(path, '#b9cde6', width)
    line(path, '#e6f1ff', Math.max(1, width * 0.35))
  }

  function cylinder(center: Vector3, r: number, color: string, angle: number, ring = false, guide = false) {
    const count = 48
    const depth = (guide ? 0.2 : 0.26) * r
    const edge = (a: number, f = 1, side = 1) => alongZ(plus(center, axis(a), r * f), side * depth * front)
    const rim = (f: number, side = 1) =>
      Array.from({ length: count + 1 }, (_, j) => project(edge((j * tau) / count, f, side)))
    const inner = ring ? 0.63 : 0
    const outer = rim(1)
    const back = rim(1, -1)
    const colorDark = guide ? '#38537c' : '#203b70'
    for (let j = 0; j < count; j++) {
      const near = axis(((j + 0.5) * tau) / count).dot(view) > 0
      if (near) {
        poly([outer[j], outer[j + 1], back[j + 1], back[j]], colorDark, colorDark, 1)
      } else if (inner) {
        const pts = [
          edge((j * tau) / count, inner),
          edge(((j + 1) * tau) / count, inner),
          edge(((j + 1) * tau) / count, inner, -1),
          edge((j * tau) / count, inner, -1),
        ].map(project)
        poly(pts, colorDark, colorDark, 0.8)
      }
    }
    const frontColor = gradient(outer, color, guide ? '#516e99' : '#183969')
    if (inner) {
      const inside = rim(inner)
      c.beginPath()
      for (const loop of [outer, inside]) {
        c.moveTo(loop[0].x, loop[0].y)
        for (const p of loop.slice(1)) c.lineTo(p.x, p.y)
        c.closePath()
      }
      c.fillStyle = frontColor
      c.fill('evenodd')
      line(inside, '#dcecff', 1.1)
    } else poly(outer, frontColor)
    line(outer, '#314c74', 1.4)
    line(rim(0.91), '#dfedff', Math.min(2.4, r * px * 0.11))
    if (guide) {
      poly(rim(0.7), gradient(outer, '#f0f7ff', '#adc2df'))
      poly(rim(0.32), '#4c6489')
      poly(rim(0.16), '#f4f8ff')
      return
    }
    if (!ring) {
      for (let j = 0; j < 6; j++) {
        const a = angle + (j * tau) / 6
        line([project(edge(a, 0.23)), project(edge(a, 0.76))], '#ffffff47', Math.max(1, r * px * 0.065))
      }
      poly(rim(0.21), '#d5e8ff', '#344e74')
      poly(rim(0.095), '#3b5882')
    }
    // A material mark is tied to the solved angle, not to camera rotation or elapsed time.
    const mark = project(edge(angle, 0.79))
    line(
      [project(edge(angle, ring ? 0.64 : 0.24)), project(edge(angle, 0.91))],
      '#fff3a6',
      Math.max(2, r * px * 0.065),
    )
    disk(mark, Math.max(1.8, Math.min(5, 0.095 * r * px)), '#ffd451', '#714518', 0.7)
  }

  function sphere(center: Vector3, r: number, color: string, angle: number) {
    paint.ball(center, r, color)
    // Visible hemisphere of a rotating great circle through the material marker.
    const tangent = axis(angle)
    const start = Math.atan2(view.z, tangent.dot(view)) - Math.PI / 2
    const seam = Array.from({ length: 37 }, (_, j) => {
      const a = start + (Math.PI * j) / 36
      return project(alongZ(plus(center, tangent, r * Math.cos(a)), r * Math.sin(a)))
    })
    line(seam, '#e4f7ffbb', Math.max(0.8, Math.min(3.2, r * px * 0.11)))
    const mark = tangent.clone().multiplyScalar(0.82).addScaledVector(Z, 0.57236)
    if (mark.dot(view) > 0)
      disk(
        project(plus(center, mark, r)),
        Math.max(1.5, Math.min(5, r * px * 0.11)),
        '#ffd357',
        '#7f5929',
        0.8,
      )
  }

  function solid(center: Vector3, r: number, angle: number, i: number, rod: boolean) {
    const u = axis(angle),
      n = normal(angle)
    const color = colors[i % colors.length]
    const z = (rod ? 0.085 : 0.86) * r,
      h = (rod ? 0.078 : 1) * r,
      a = rod ? r : r * 1.12
    const ux = u.dot(view) > 0 ? 1 : -1,
      ny = n.dot(view) > 0 ? 1 : -1
    const point = (x: number, y: number, d = 1) =>
      alongZ(plus(plus(center, u, a * x), n, h * y), z * front * d)
    const top = [point(-1, ny), point(-1, ny, -1), point(1, ny, -1), point(1, ny)].map(project)
    const side = [point(ux, 1), point(ux, 1, -1), point(ux, -1, -1), point(ux, -1)].map(project)
    const face = [point(-1, 1), point(1, 1), point(1, -1), point(-1, -1)].map(project)
    poly(top, gradient(top, '#e3f0ff', color), '#2e527b99')
    poly(side, gradient(side, color, '#213c65'), '#223a62')
    poly(face, gradient(face, color, '#254579'), '#294d77')
    line(face.slice(0, 2), '#eeffffb3', 1.4)
    if (rod) {
      for (let j = -8; j <= 8; j++)
        line([project(point(j / 10, 0.9)), project(point(j / 10, j % 5 ? 0.4 : -0.15))], '#eff7ff9e', 1.1)
      disk(project(point(0.92, 0)), Math.max(2, r * px * 0.045), '#ffd45a', '#9c682b', 1)
      disk(project(point(-0.92, 0)), Math.max(2, r * px * 0.036), '#e8f0ff', '#264063', 1)
    }
  }

  function rotation(center: Vector3, r: number, angle: number, omega: number) {
    if (!paint.spin || Math.abs(omega) < 1e-9 || r * px < 6 || Math.abs(view.z) < 0.13) return
    const offset = Math.min(scale * 0.055, 13 / px)
    const radius = r + offset
    const start = angle + 0.35
    const arc = Array.from({ length: 27 }, (_, j) =>
      project(plus(center, axis(start + (j / 26) * 1.55 * Math.sign(omega)), radius)),
    )
    const tip = arc.at(-1)!,
      prior = arc.at(-2)!
    const dir = Math.atan2(tip.y - prior.y, tip.x - prior.x)
    const wings = [-1, 1].map((sign) => ({
      x: tip.x - 8 * Math.cos(dir + sign * 0.44),
      y: tip.y - 8 * Math.sin(dir + sign * 0.44),
    }))
    line(arc, '#f7fbff', 4.5)
    line(arc, '#8151d5', 2.1)
    poly([tip, ...wings], '#8151d5', '#8151d5')
  }

  function ground() {
    for (const strip of strips) drawStrip(strip)
    for (const b of scene.bodies)
      if (b.motion === 'pin') {
        const p = anchoredAt(b)
        const r = Math.min(scale * 0.035, (b.radius ?? scale * 0.1) * 0.3)
        const outline = [plus(p, V(-1, -1.45), r), plus(p, V(1, -1.45), r), plus(p, V(0, 0.25), r)].map(
          project,
        )
        poly(outline, '#91adcd', '#4f7099')
        line(outline.slice(0, 2), '#344c6c', 3)
      }
    for (const p of rig.anchors) {
      const q = project(p),
        half = Math.max(6, Math.min(12, 0.035 * px * scale))
      line(
        [
          { x: q.x - half, y: q.y },
          { x: q.x + half, y: q.y },
        ],
        '#405b7f',
        3.5,
      )
      for (let i = -1; i <= 1; i++) {
        const x = q.x + half * 0.68 * i
        line(
          [
            { x, y: q.y - 2 },
            { x: x + 3, y: q.y - 6 },
          ],
          '#728db1',
          1.4,
        )
      }
    }
    for (const segment of rig.parts) {
      const { from, to, kind, extra } = segment
      if (kind === 'joint' || kind === 'mount') shaft(from, to, kind === 'joint' ? 4.2 : 2.6)
      else paint.connection([from, to], kind === 'spring', extra)
    }
    for (const wheel of rig.wheels) {
      const { center, radius: r, moving, mount } = wheel
      if (mount) shaft(mount, center, 3.3)
      else {
        const anchor = plus(center, V(0, 1), r * 1.46)
        shaft(center, anchor, 3)
        line([project(plus(anchor, V(1), -0.9 * r)), project(plus(anchor, V(1), 0.9 * r))], '#3f5c83', 3.8)
      }
      cylinder(center, r, moving ? '#159d9c' : '#91aaca', 0, false, true)
    }
  }

  function body(i: number) {
    const source = scene.bodies[i],
      physical = frame.bodies[i]
    const center = centerOf(frame, i),
      r = radii[i]
    const angle = angleOf(source, frame, i),
      color = colors[i % colors.length]
    const shape =
      source.shape ??
      (source.inertia
        ? 'disk'
        : source.motion === 'plane' || source.radius || source.track?.some((t) => t.bend)
          ? 'sphere'
          : 'block')
    if (shape === 'sphere') {
      if (source.shape) sphere(center, r, color, angle)
      else paint.ball(center, r, color)
    } else if (shape === 'disk' || shape === 'ring') cylinder(center, r, color, angle, shape === 'ring')
    else solid(center, r, angle, i, shape === 'rod')
    const pivot = source.motion === 'pin' ? anchoredAt(source) : center
    if (source.motion === 'pin') {
      const p = project(pivot)
      const d = Math.max(3, Math.min(10, r * px * 0.13))
      disk(p, d, '#e1eefe', '#405c87', 1.5)
      disk(p, d * 0.52, '#344d72', '#f1f8ff', 0.65)
    }
    if (physical.spin !== undefined) rotation(pivot, r, angle, physical.spin)
    if (scene.bodies.length > 1) {
      const p = project(center)
      const label = physical.id.length > 7 ? physical.id.slice(0, 6) + '…' : physical.id
      const offset = Math.min(56, r * px) + 13
      text({ x: p.x - offset, y: p.y - offset * 0.72 }, label, color, '700 13px Arial', true)
    }
  }

  function highlights() {
    for (const { point, normal: n, tangentImpulse } of contacts) {
      const p = project(point)
      const tip = project(plus(point, n, scale * 0.075))
      const base = project(plus(point, n, -scale * 0.075))
      line([base, tip], '#f3a12d', 2, [3, 3])
      // Tangential impulse on the first participant. Only mark the instant of the hit.
      if (tangentImpulse) {
        const d = V(-n.y, n.x).multiplyScalar(Math.sign(tangentImpulse))
        const end = project(plus(point, d, Math.min(scale * 0.14, 65 / px)))
        if (Math.hypot(end.x - p.x, end.y - p.y) > 12) {
          const a = Math.atan2(end.y - p.y, end.x - p.x)
          const wings = [-1, 1].map((s) => ({
            x: end.x - 9 * Math.cos(a + s * 0.4),
            y: end.y - 9 * Math.sin(a + s * 0.4),
          }))
          line([p, end], '#f7fbff', 5)
          line([p, end], '#07856f', 2.6)
          poly([end, ...wings], '#07856f', '#07856f')
          text(
            { x: end.x + Math.cos(a) * 12, y: end.y + Math.sin(a) * 12 },
            'Jₜ',
            '#07856f',
            'italic bold 16px Georgia, serif',
            true,
          )
        }
      }
      disk(p, 5.8, '#fff3c5', '#cf690c', 1.6)
      disk(p, 2.6, '#e8810f')
    }
  }
  return { ground, body, highlights, contacts, rig }
}
