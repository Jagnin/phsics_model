import type { Vector3 } from 'three'
import { V, axis, normal, plus, hangingRope, ropeSlack } from './geometry'
import type { Geometry, Rail } from './geometry'
import { fmt } from '../core/solve'
import { mechanismPainter } from './mechanismDraw'
import { applicationPoints } from './mechanism'
import { spatialPainter } from './spatialDraw'

export type Camera = { yaw: number; pitch: number; zoom: number; follow?: number }
export type Layers = {
  force: boolean
  velocity: boolean
  acceleration: boolean
  path: boolean
  axes: boolean
  spin?: boolean
}
type Point = { x: number; y: number }
const colors = ['#235df2', '#f38435', '#04a883', '#844bdf', '#da5175']
const forceColor: Record<string, string> = {
  电场力: '#ed7620',
  磁场力: '#8d46db',
  G: '#ef454f',
  N: '#009c7c',
  f: '#ec8013',
  T: '#7d50dd',
  F: '#d244a0',
  Fₛ: '#8546c7',
  轴力: '#059578',
  接触力: '#c5670e',
}
export const home: Camera = { yaw: 0.38, pitch: 0.24, zoom: 1 }

/** Orthographic camera, back-face culling, and a depth-sorted software renderer.
 * Drawing vector geometry directly avoids a dependency on WebGL drivers in school devices.
 */
export function render(canvas: HTMLCanvasElement, g: Geometry, index: number, cam: Camera, layers: Layers) {
  const c = canvas.getContext('2d')!
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    ratio = Math.min(devicePixelRatio || 1, 2.5)
  if (!w || !h || !g.frames[index]) return
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
  }
  c.setTransform(ratio, 0, 0, ratio, 0, 0)
  c.clearRect(0, 0, w, h)
  c.lineJoin = 'round'
  c.lineCap = 'round'
  const { frames, span, center, floor, displayPaths: paths, rails, sizes } = g
  const frame = frames[index]
  const phase = g.phases[g.phaseOf[index]]
  const { angles, joins } = phase
  const { yaw, pitch, zoom } = cam,
    sy = Math.sin(yaw),
    cy = Math.cos(yaw),
    sp = Math.sin(pitch),
    cp = Math.cos(pitch)
  const right = V(cy, 0, -sy),
    up = V(-sy * sp, cp, -cy * sp),
    view = V(sy * cp, sp, cy * cp)
  const narrow = w < 520
  const single = frame.bodies.length === 1
  // Framing must not jump when a slider turns a corner or leaves a track.
  const angled = single && !!rails.length && !!g.angles[0] && g.phases.length === 1
  const follow = g.spatial && cam.follow !== undefined ? paths[cam.follow]?.[index] : undefined
  const rightMid = right.dot(center),
    upMid = up.dot(center)
  const right0 = follow ? right.dot(follow) : rightMid,
    up0 = follow ? up.dot(follow) : upMid
  let u = 0,
    v = 0
  for (const p of g.bounds) {
    u = Math.max(u, Math.abs(p.dot(right) - rightMid))
    v = Math.max(v, Math.abs(p.dot(up) - upMid))
  }
  const fit = Math.min(
    (w * (narrow ? 0.87 : 0.79)) / (2 * u + span * 0.065),
    (h * (angled ? 0.805 : 0.74)) / (2 * v + span * 0.115),
    (0.93 * w) / span,
    ((g.spatial ? 1.5 : g.apparatus ? 1.28 : 0.98) * h) / span,
  )
  const close = follow ? (Math.min(w, h) * 0.34) / sizes[cam.follow!] : fit
  const px = Math.max(fit, Math.min(fit * 5000, close)) * zoom
  const unit = px * span
  const ox = w * 0.5 + (narrow ? 5 : 8),
    oy = h * (angled ? 0.559 : 0.53)
  const projectInto = (p: Vector3, out: Point) => {
    out.x = ox + (p.dot(right) - right0) * px
    out.y = oy - (p.dot(up) - up0) * px
    return out
  }
  const project = (p: Vector3) => projectInto(p, { x: 0, y: 0 })
  const solid: number[] = []
  const line = (p: Point[], color: string, weight = 1, dash: number[] = solid) => {
    if (!p.length) return
    c.beginPath()
    c.moveTo(p[0].x, p[0].y)
    for (let i = 1; i < p.length; i++) c.lineTo(p[i].x, p[i].y)
    c.strokeStyle = color
    c.lineWidth = weight
    if (dash.length) c.setLineDash(dash)
    c.stroke()
    if (dash.length) c.setLineDash(solid)
  }
  function poly(ps: Point[], fill: string | CanvasGradient, edge?: string, width = 1) {
    c.beginPath()
    ps.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)))
    c.closePath()
    c.fillStyle = fill
    c.fill()
    if (edge) {
      c.lineWidth = width
      c.strokeStyle = edge
      c.stroke()
    }
  }
  function disk(p: Point, r: number, fill: string | CanvasGradient, stroke?: string, weight = 1) {
    c.beginPath()
    c.arc(p.x, p.y, r, 0, Math.PI * 2)
    c.fillStyle = fill
    c.fill()
    if (stroke) {
      c.strokeStyle = stroke
      c.lineWidth = weight
      c.stroke()
    }
  }
  function text(
    p: Point,
    label: string,
    color: string,
    font = '500 13px "Segoe UI", sans-serif',
    outline = false,
  ) {
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = font
    if (outline) {
      c.lineWidth = 3.5
      c.strokeStyle = 'rgba(249,252,255,.95)'
      c.strokeText(label, p.x, p.y)
    }
    c.fillStyle = color
    c.fillText(label, p.x, p.y)
  }
  function gradient(ps: Point[], a: string, b: string) {
    const xs = ps.map((p) => p.x),
      ys = ps.map((p) => p.y)
    const fill = c.createLinearGradient(
      Math.min(...xs),
      Math.min(...ys),
      Math.max(...xs) * 0.65 + Math.min(...xs) * 0.35,
      Math.max(...ys),
    )
    fill.addColorStop(0, a)
    fill.addColorStop(1, b)
    return fill
  }
  function grid() {
    c.save()
    const mid = V(center.x, floor, g.spatial ? center.z : 0)
    const step = span * 0.124
    const fp = project(mid)
    c.translate(fp.x, fp.y)
    if (Math.abs(sp) < 0.08) {
      c.transform(unit * 0.12, 0, 0, unit * 0.12, 0, 0)
    } else c.transform(cy * px * step, sy * sp * px * step, -sy * px * step, cy * sp * px * step, 0, 0)
    const count = Math.min(150, Math.ceil((w + h) / (unit * 0.12 * Math.max(Math.abs(sp), 0.09))))
    for (let i = -count; i <= count; i++) {
      c.lineWidth = (i % 5 === 0 ? 1.2 : 0.82) / (unit * 0.12 * Math.max(Math.abs(sp), 0.38))
      c.strokeStyle = i % 5 === 0 ? '#98b1ce66' : '#9cb6d54a'
      c.beginPath()
      c.moveTo(i, -count)
      c.lineTo(i, count)
      c.moveTo(-count, i)
      c.lineTo(count, i)
      c.stroke()
    }
    c.restore()
    const fade = c.createLinearGradient(0, 0, 0, h)
    fade.addColorStop(0, '#f3f7fd')
    fade.addColorStop(0.25, '#f3f7fde8')
    fade.addColorStop(0.9, '#f3f7fd2c')
    fade.addColorStop(1, '#eff5fd55')
    c.fillStyle = fade
    c.fillRect(0, 0, w, h)
  }
  function rail({ left: L, right: R, width, a, owner }: Rail) {
    const front = cy >= 0 ? 1 : -1
    const face = (p: Vector3, s = 1) => V(p.x, p.y, s * front * width * 0.5)
    const D = Math.min(L.y, R.y) - 0.022 * span
    const la = V(L.x, D),
      ra = V(R.x, D)
    const top = [face(L), face(R), face(R, -1), face(L, -1)].map(project)
    const base = [face(la), face(ra), face(ra, -1), face(la, -1)].map(project)
    const frontFace = [face(L), face(R), face(ra), face(la)].map(project)
    if (
      g.scene.ground &&
      Math.abs(a) < 1e-6 &&
      D > span * 0.08 &&
      g.phases.some((phase) => phase.scene.bodies[owner].kind === 'free')
    ) {
      // A raised tabletop needs visible support, with a clear gap for the falling body.
      const r = Math.min(span * 0.013, width * 0.11)
      for (const d of [-0.72, 0.72])
        for (const fraction of [0.1, 0.9]) {
          const mount = face(la.clone().lerp(ra, fraction), d)
          const foot = V(mount.x, floor, mount.z)
          const outline = [
            plus(mount, V(1), -r),
            plus(mount, V(1), r),
            plus(foot, V(1), r),
            plus(foot, V(1), -r),
          ].map(project)
          poly(outline, d < 0 ? '#94aac6' : '#bccfe6', '#7f9abc')
          line([outline[2], outline[3]], '#526e99', 2.5)
        }
    }
    c.save()
    c.shadowColor = '#34508455'
    c.shadowBlur = unit * 0.061
    c.shadowOffsetY = 7
    poly(base, '#6d85ac88')
    c.restore()
    const side = sy > 0 ? R : L,
      end = sy > 0 ? ra : la
    poly([face(side), face(side, -1), face(end, -1), face(end)].map(project), '#a0b5d2', '#829fc4')
    poly(frontFace, gradient(frontFace, '#e0ebfa', '#b2c7e3'), '#8ca8cb', 1.2)
    line([frontFace[2], frontFace[3]], '#879fbe', 2.4)
    const n = normal(a)
    if (n.dot(view) > 0) {
      poly(top, gradient(top, '#ffffff', '#c9d8ec'), '#89a2c2', 1.15)
      const strip = (d: number) => [L, R].map((p) => project(face(p, d)))
      line(strip(-0.98), '#a0b7d3', 1.6)
      line(strip(-0.91), '#fff', 1)
      line(strip(0.92), '#a3bada', 1.2)
      line(strip(0.99), '#fff', 1.5)
      const count = g.phases.length > 1 ? Math.max(8, Math.round((50 * L.distanceTo(R)) / span)) : 50
      for (let i = 0; i <= count; i++) {
        const p = L.clone().lerp(R, i / count)
        line([project(face(p, 0.97)), project(face(p, i % 5 ? 0.91 : 0.83))], '#738dad', i % 5 ? 0.8 : 1.35)
      }
      const prior = g.phases.findLast(
        (other) =>
          other.first <= index &&
          other.scene.bodies[owner].kind === 'rail' &&
          Math.abs(other.angles[owner] - a) < 1e-9,
      )
      const beltStage =
        prior ??
        g.phases.find(
          (other) => other.scene.bodies[owner].kind === 'rail' && Math.abs(other.angles[owner] - a) < 1e-9,
        ) ??
        phase
      const belt = beltStage.belts[owner]
      if (belt.present && Math.abs(a - beltStage.angles[owner]) < 1e-9) {
        const length = L.distanceTo(R)
        const shift = belt.offset + belt.speed * (frame.t - beltStage.start)
        const gap = span * 0.091
        const pos = (s: number, d: number) => project(face(L.clone().lerp(R, s / length), d))
        poly([pos(0, -0.82), pos(length, -0.82), pos(length, 0.82), pos(0, 0.82)], '#516d91', '#3a5980')
        const tip = Math.sign(belt.speed) * gap * 0.19
        for (let i = ((shift % gap) + gap) % gap; i < length; i += gap) {
          if (i + tip < 0 || i + tip > length) continue
          line([pos(i, -0.64), pos(i + tip, 0), pos(i, 0.64)], '#d7f6ff', 1.9)
        }
      }
    }
    const edge = [L, R].map((p) => project(face(p)))
    line(edge, '#637fa8', 1.6)
    line(
      edge.map((p) => ({ x: p.x, y: p.y + 2 })),
      '#f6faff',
      1.3,
    )
    if (Math.abs(a) > 0.09 && Math.abs(cy) > 0.26 && L.distanceTo(R) > 0.15 * span) {
      const low = face(a < 0 ? R : L)
      const arc = (r: number) => {
        const p: Point[] = []
        for (let i = 0; i <= 28; i++)
          p.push(
            project(
              plus(
                low,
                axis(a < 0 ? Math.PI + (a * i) / 28 : (a * i) / 28),
                r * Math.min(span, L.distanceTo(R) * 2),
              ),
            ),
          )
        return p
      }
      const pts = arc(single ? 0.16 : 0.093)
      line([project(low), pts[0]], '#465f88', 1.1)
      line(pts, '#486690', 1.4)
      const pos = arc(single ? 0.245 : 0.166)[14]
      text(
        pos,
        fmt((Math.abs(a) * 180) / Math.PI, 1) + '°',
        '#264367',
        'italic 600 ' + (narrow || !single ? 13 : 16) + 'px Georgia, serif',
      )
    }
  }
  function ball(p: Vector3, r: number, color: string) {
    const pt = project(p),
      rpx = r * px
    const grad = c.createRadialGradient(pt.x - rpx * 0.4, pt.y - rpx * 0.45, 0, pt.x, pt.y, rpx)
    grad.addColorStop(0, '#edfaff')
    grad.addColorStop(0.34, color)
    grad.addColorStop(0.84, color)
    grad.addColorStop(1, '#183361')
    disk(pt, rpx, grad)
  }
  function block(i: number, p: Vector3) {
    const a = angles[i],
      u = axis(a),
      n = normal(a),
      z = V(0, 0, 1),
      s = sizes[i]
    const box = (x: number, y: number, d: number) =>
      plus(plus(plus(p, u, s * x * 0.55), n, s * y * 0.5), z, s * d * 0.5)
    const face = (ps: Vector3[], light: string, dark: string) => {
      const pts = ps.map(project)
      poly(pts, gradient(pts, light, dark), '#243c6055', 1)
      line([pts[0], pts[1]], '#ffffff77', 1.55)
    }
    const color = colors[i % colors.length]
    const side = u.dot(view) > 0 ? 1 : -1,
      front = cy >= 0 ? 1 : -1
    const pad = [box(-1, -1, -1), box(-1, -1, 1), box(1, -1, 1), box(1, -1, -1)]
    c.save()
    c.shadowColor = '#163e76aa'
    c.shadowBlur = 14
    c.shadowOffsetY = 6
    poly(pad.map(project), '#20355980')
    c.restore()
    const blue = i % colors.length === 0
    face(
      [box(side, 1, front), box(side, 1, -front), box(side, -1, -front), box(side, -1, front)],
      blue ? '#2253c9' : color,
      blue ? '#0b2f97' : '#20253c',
    )
    const top = n.dot(view) > 0 ? 1 : -1
    face(
      [box(-1, top, -front), box(1, top, -front), box(1, top, front), box(-1, top, front)],
      blue ? '#92baff' : '#ffffffe0',
      blue ? '#417cfd' : color,
    )
    face(
      [box(-1, 1, front), box(1, 1, front), box(1, -1, front), box(-1, -1, front)],
      blue ? '#4286ff' : color,
      blue ? '#1249e7' : color,
    )
    line([box(-1, 1, front), box(1, 1, front), box(1, -1, front)].map(project), '#ffffff75', 1.45)
    if (!single || (!layers.force && !layers.velocity && !layers.acceleration)) {
      const label = frame.bodies[i].id
      const q = project(box(single ? 0 : -0.3, single ? 0 : -0.42, front))
      text(q, label, '#fff', '600 ' + Math.max(11, Math.min(23, s * px * 0.38)) + 'px Arial')
    }
  }
  function connection(ps: Vector3[], isSpring: boolean, slack: number) {
    if (isSpring) {
      const p = ps[0],
        q = ps[1],
        d = q.clone().sub(p).normalize(),
        n = V(-d.y, d.x)
      const points = [p]
      for (let i = 0; i <= 180; i++) {
        const t = i / 180,
          omega = t * 20 * Math.PI
        const r = 0.022 * span
        points.push(
          plus(
            plus(p.clone().lerp(q, 0.1 + 0.8 * t), n, Math.sin(omega) * r),
            V(0, 0, 1),
            Math.cos(omega) * r,
          ),
        )
      }
      points.push(...ps.slice(1))
      line(points.map(project), '#243d67', 2.6)
      line(points.map(project), '#92a7c3', 1)
    } else if (slack > 0) {
      const curve = hangingRope(ps, slack).map(project)
      line(curve, '#ffffffbb', 4.5)
      line(curve, '#c76813', 2.5, [6, 3])
    } else line(ps.map(project), '#425d83', 2.7)
  }
  const labels: { p: Point; name: string; color: string; font: string; half: number }[] = []
  function vector(
    p: Point,
    dx: number,
    dy: number,
    len: number,
    color: string,
    label: string,
    offset = 0,
    dz = 0,
  ) {
    const dx2 = dx * cy - dz * sy,
      dy2 = dx * sp * sy - dy * cp + dz * cy * sp,
      norm = Math.hypot(dx2, dy2)
    if (g.spatial && norm < 0.08) {
      const q = { x: p.x + offset, y: p.y }
      disk(q, 6.5, '#ffffffed', color, 1.7)
      if (view.dot(V(dx, dy, dz)) > 0) disk(q, 2.6, color)
      else
        for (const sign of [-1, 1])
          line(
            [
              { x: q.x - 3, y: q.y + 3 * sign },
              { x: q.x + 3, y: q.y - 3 * sign },
            ],
            color,
            1.5,
          )
      text({ x: q.x + 12, y: q.y - 12 }, label, color, 'italic 700 14px Georgia,serif', true)
      return
    }
    if (!norm) return
    const u = dx2 / norm,
      v = dy2 / norm
    const start = { x: p.x - offset * v, y: p.y + offset * u }
    const x = Math.max(14, Math.min(w - 14, start.x + len * u)),
      y = Math.max(14, Math.min(h - 14, start.y + len * v))
    const clipped = Math.min(
      len,
      Math.abs(u) > 0.0001 ? (x - start.x) / u : len,
      Math.abs(v) > 0.0001 ? (y - start.y) / v : len,
    )
    if (clipped < 8) return
    const pt = (a: number, b = 0) => ({
      x: start.x + (clipped + a) * u - b * v,
      y: start.y + (clipped + a) * v + b * u,
    })
    const arr = [pt(0), pt(-13, 5.4), pt(-11), pt(-13, -5.4)]
    line([start, pt(-6)], 'rgba(255,255,255,.93)', 5.2)
    poly(arr, color, 'rgba(255,255,255,.93)', 2.1)
    line([start, pt(-7)], color, 3.1)
    poly(arr, color, color, 0.9)
    const labelPos = pt(
      12,
      offset ? Math.sign(offset) * 9 : Math.abs(v) > 0.84 ? (v > 0 ? 15 : -15) : u > 0 ? -11 : 10,
    )
    labelPos.y = Math.max(13, Math.min(h - 12, labelPos.y))
    labelPos.x = Math.max(17, Math.min(w - 17, labelPos.x))
    const font = 'italic 700 ' + (single ? (narrow ? 16 : 20) : narrow ? 14 : 17) + 'px Georgia, serif'
    if (single && g.phases.length === 1 && !g.apparatus && !g.spatial)
      text(labelPos, label, color, font, true)
    else {
      c.font = font
      const half = c.measureText(label).width / 2 + 2
      const candidates = [
        labelPos,
        pt(14, -17),
        pt(14, 17),
        pt(30, -8),
        pt(30, 8),
        pt(-20, 16),
        pt(-20, -16),
        pt(-8, -25),
        pt(-8, 25),
      ]
      const at = candidates.find(
        (q) =>
          q.x > half &&
          q.x < w - half &&
          q.y > 10 &&
          q.y < h - 10 &&
          labels.every(
            (t) => Math.abs(t.p.x - q.x) >= t.half + half || Math.abs(t.p.y - q.y) >= (narrow ? 16 : 19),
          ),
      )
      labels.push({ p: at ?? labelPos, name: label, color, font, half })
    }
  }
  const apparatus = g.apparatus
    ? mechanismPainter(g.scene, g.apparatus, frame, {
        c,
        px,
        view,
        project,
        colors,
        line,
        disk,
        poly,
        gradient,
        text,
        connection,
        ball,
        spin: layers.spin !== false,
      })
    : undefined
  const space = g.spatial
    ? spatialPainter(phase.scene, g.spatial, frame, {
        c,
        px,
        view,
        project,
        projectInto,
        colors,
        line,
        disk,
        poly,
        gradient,
        text,
        ball,
      })
    : undefined
  grid()
  apparatus?.ground()
  space?.ground()
  for (const field of g.scene.fields ?? []) {
    const electric = field.kind === 'electric'
    const length = electric ? Math.hypot(field.ex, field.ey) : Math.abs(field.bz)
    if (!length) continue
    const dir = electric ? V(field.ex / length, field.ey / length, 0) : V()
    const dx = dir.dot(right),
      dy = -dir.dot(up)
    for (let x = 34; x < w; x += 66)
      for (let y = 68; y < h; y += 56) {
        const col = electric ? '#2a7cc252' : '#8742d64a'
        if (electric) {
          const q = (k: number, m = 0) => ({ x: x + k * dx - m * dy, y: y + k * dy + m * dx })
          line([q(-12), q(12)], col, 1.3)
          line([q(6, -3), q(12), q(6, 3)], col, 1.3)
        } else {
          disk({ x, y }, 6, 'transparent', col)
          if (field.bz * view.z > 0) disk({ x, y }, 1.8, col)
          else
            for (const k of [-1, 1])
              line(
                [
                  { x: x - 4, y: y - 4 * k },
                  { x: x + 4, y: y + 4 * k },
                ],
                col,
              )
        }
      }
  }
  rails
    .slice()
    .sort((a, b) => view.dot(a.left) - view.dot(b.left))
    .forEach(rail)
  const points = paths.map((path) => path[index])
  if (g.circular) {
    ball(V(), span * 0.046, '#ffb330')
    line([V(), points[0]].map(project), '#849ab8', 1.6, [6, 4])
  }
  if (layers.path) {
    for (const [i, path] of paths.entries()) {
      const color = colors[i % colors.length]
      line(path.map(project), color + '80', 1.65, [5, 6])
      line(path.slice(0, index + 1).map(project), color + 'cf', 2)
      disk(project(path[0]), 3.6, '#fff', color, 1.5)
    }
  }
  for (const l of joins) {
    const path = [points[l.i], ...l.via, ...(l.anchor ? [] : [points[l.j]])]
    connection(path, l.spring, ropeSlack(l, frame))
    for (const p of l.via) {
      const q = project(p),
        r = span * px * 0.034
      if (l.anchor) {
        c.save()
        c.translate(q.x, q.y)
        c.rotate(
          Math.atan2(
            sy * sp * Math.cos(angles[l.i]) - cp * Math.sin(angles[l.i]),
            cy * Math.cos(angles[l.i]),
          ),
        )
        c.fillStyle = '#344d72'
        c.fillRect(-r * 0.28, -r * 1.65, r * 0.56, 3.3 * r)
        c.restore()
      } else {
        disk(q, r, '#55749e', '#273e64', 1.2)
        disk(q, r * 0.7, '#cfddf0')
        disk(q, r * 0.31, '#456185')
      }
    }
  }
  const depthOrder = points.map((_, i) => i).sort((a, b) => points[a].dot(view) - points[b].dot(view))
  for (const i of depthOrder) {
    const pos = points[i]
    if (space) space.body(i)
    else if (apparatus) apparatus.body(i)
    else if (g.circular || g.scene.domain === 'field' || g.scene.bodies[i].kind === 'free')
      ball(pos, sizes[i] * 0.68, colors[i % colors.length])
    else block(i, pos)
  }
  if (space) {
    space.fastenings()
    const active = space.arrows.filter(
      (a) => layers[a.category === 'impulse' || a.category === 'moment' ? 'force' : a.category],
    )
    const maxima = new Map<string, number>([
      ['velocity', Math.max(...g.vmax)],
      ['acceleration', Math.max(...g.amax)],
    ])
    const vectors = active.map((a) => {
      const size = a.direction.length()
      maxima.set(a.category, Math.max(maxima.get(a.category) ?? 0, size))
      const d = a.direction.clone().normalize()
      const projected = V(d.dot(right), -d.dot(up))
      return { a, size, d, p: project(a.at), fraction: projected.length(), direction: projected.normalize() }
    })
    vectors.forEach(({ a, size, d, p, fraction, direction }, j) => {
      const same = vectors.flatMap((b, k) =>
        Math.hypot(p.x - b.p.x, p.y - b.p.y) < 10 &&
        (direction.dot(b.direction) > 0.965 || (fraction < 0.08 && b.fraction < 0.08))
          ? [k]
          : [],
      )
      const lane = same.length ? same.indexOf(j) - (same.length - 1) / 2 : 0
      const bound = Math.min(narrow ? 82 : 122, Math.max(narrow ? 58 : 85, unit * 0.22))
      const length = bound * (0.48 + 0.52 * (size / maxima.get(a.category)!)) * (0.38 + 0.62 * fraction)
      vector(p, d.x, d.y, length, a.color, a.label, lane * (narrow ? 13 : 16), d.z)
    })
    if (vectors.length) for (const p of points) disk(project(p), 3.1, '#fff', '#24416a', 1.6)
    space.marks()
  } else
    for (const [i, b] of frame.bodies.entries()) {
      const p = project(points[i])
      const maxForce = Math.max(1e-30, ...b.forces.map((f) => Math.hypot(f.fx, f.fy)))
      const arrow = Math.max(
        32,
        Math.min(125, unit * (single ? (g.phases.length > 1 || apparatus ? 0.23 : 0.32) : 0.18)),
      )
      const vectors: Array<[number, number, number, string, string, Point?]> = []
      const origins = apparatus && layers.force ? applicationPoints(g.scene, frame, i) : []
      if (layers.force)
        for (const [k, f] of b.forces.entries()) {
          const origin = origins[k]
          const size = Math.hypot(f.fx, f.fy)
          if (size > (apparatus ? maxForce * 1e-12 : 0))
            vectors.push([
              f.fx / size,
              f.fy / size,
              arrow * (0.59 + (0.41 * size) / maxForce),
              forceColor[f.label] || '#8647e1',
              origin?.name ??
                (({ G: 'mg', N: 'Fₙ', 结合力: 'F粘' } as Record<string, string>)[f.label] || f.label),
              origin?.at ? project(origin.at) : undefined,
            ])
        }
      const speed = Math.hypot(b.vx, b.vy),
        acc = Math.hypot(b.ax, b.ay)
      if (layers.velocity && speed > 1e-10)
        vectors.push([b.vx, b.vy, arrow * (0.55 + (0.58 * speed) / g.vmax[i]), colors[0], 'v'])
      if (layers.acceleration && acc > 1e-10)
        vectors.push([b.ax, b.ay, arrow * (0.54 + (0.29 * acc) / g.amax[i]), '#9638d2', 'a'])
      // Place neighbouring vectors in separate lanes, retaining the exact direction.
      vectors.forEach(([x, y, len, color, name, origin], j) => {
        const q = origin ?? p
        const same = vectors.flatMap(([dx, dy, , , , start], k) =>
          x * dx + y * dy > 0.98 * Math.hypot(x, y) * Math.hypot(dx, dy) &&
          Math.hypot(q.x - (start ?? p).x, q.y - (start ?? p).y) < 10
            ? [k]
            : [],
        )
        let lane = same.indexOf(j) - (same.length - 1) / 2
        if (!single && name === 'v' && same.length === 1) {
          const d = V(x, y).normalize()
          const peers = frame.bodies.flatMap((other, k) => {
            const dir = V(other.vx, other.vy).normalize()
            const delta = points[k].clone().sub(points[i])
            return d.dot(dir) > 0.98 &&
              delta.length() * px < arrow * 1.4 &&
              Math.abs(delta.x * d.y - delta.y * d.x) * px < 12
              ? [k]
              : []
          })
          lane = peers.indexOf(i) - (peers.length - 1) / 2
        }
        vector(q, x, y, len, color, name, -lane * (narrow ? 12 : 17))
      })
      if (vectors.length) disk(p, single ? 4.2 : 3, '#fff', '#1c3960', 1.8)
    }
  apparatus?.highlights()
  for (const l of labels) text(l.p, l.name, l.color, l.font, true)
  if (layers.axes) {
    const o = { x: 41, y: h - 42 }
    for (const [d, name, color] of [
      [V(1), 'x', '#d75353'],
      [V(0, 1), 'y', '#079e79'],
      [V(0, 0, 1), 'z', '#316adb'],
    ] as const) {
      const p = { x: o.x + right.dot(d) * 25, y: o.y - up.dot(d) * 25 }
      line([o, p], color, 1.8)
      disk(p, 2.7, color)
      text({ x: o.x + (p.x - o.x) * 1.45, y: o.y + (p.y - o.y) * 1.45 + 1 }, name, color, '600 12px Arial')
    }
    disk(o, 3, '#fff', '#758aa3', 1)
  }
  canvas.dataset.frame = String(index)
  canvas.dataset.t = String(frame.t)
  canvas.dataset.phase = String(g.phaseOf[index])
  canvas.dataset.links = String(
    space
      ? space.springs.length + space.joints.length + space.ropes.length
      : (apparatus?.rig.count ?? joins.length),
  )
  canvas.dataset.slack = String(
    space
      ? space.ropes.filter((r) => r.loose).length
      : apparatus
        ? new Set(apparatus.rig.parts.filter((p) => p.extra > 0).map((p) => p.id)).size
        : joins.filter((l) => ropeSlack(l, frame) > 0).length,
  )
  if (space) {
    canvas.dataset.contacts = String(space.contacts.length)
    canvas.dataset.surfaces = String(g.spatial!.surfaces.length)
    canvas.dataset.z = frame.bodies.map((b) => b.z).join(',')
    canvas.dataset.rotation = frame.bodies.map((b) => b.quaternion?.join(',')).join(';')
    canvas.dataset.impulses = String(space.arrows.filter((a) => a.category === 'impulse').length)
    canvas.dataset.meshFaces = String(g.spatial!.surfaces.reduce((n, s) => n + (s.facets?.length ?? 0), 0))
    canvas.dataset.hullFaces = String(g.scene.bodies.reduce((n, b) => n + (b.triangles?.length ?? 0), 0))
    canvas.dataset.compression = String(Math.max(0, ...space.compressed.map((s) => s.delta)))
    canvas.dataset.rollingMoments = String(space.arrows.filter((a) => a.label.startsWith('Mᵣ')).length)
    canvas.dataset.joints = String(space.joints.length)
    canvas.dataset.ropes = String(space.ropes.length)
    for (const key of ['wheels', 'tracks']) delete canvas.dataset[key]
  } else
    for (const key of [
      'surfaces',
      'z',
      'impulses',
      'meshFaces',
      'hullFaces',
      'compression',
      'rollingMoments',
      'joints',
      'ropes',
    ])
      delete canvas.dataset[key]
  if (apparatus) {
    canvas.dataset.contacts = String(apparatus.contacts.length)
    canvas.dataset.wheels = String(apparatus.rig.wheels.filter((w) => w.moving).length)
    canvas.dataset.rotation = frame.bodies.map((b) => b.rotation ?? '').join(',')
    canvas.dataset.tracks = String(g.apparatus?.strips.length)
  } else if (!space) {
    for (const key of ['contacts', 'wheels', 'rotation', 'tracks']) delete canvas.dataset[key]
  }
}
