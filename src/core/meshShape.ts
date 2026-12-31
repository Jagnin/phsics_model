import { Box3, Vector3 as V } from 'three'
import { guard } from './modBase.ts'
import type { Body, Surface, XYZ } from './types'

type Face = { ids: number[]; n: V }
type Edge = { a: number; b: number; other: number[] }
export type Hull = {
  points: V[]
  faces: Face[]
  edges: Edge[]
  radius: number
  bounds: Box3
  planar: boolean
}
type Triangle = { ids: XYZ; n: V; area: number }
const key = (a: number, b: number) => (a < b ? a + ',' + b : b + ',' + a)
const sub = (a: V, b: V) => a.clone().sub(b)
export const triple = (a: V, b: V, c: V) =>
  a.x * (b.y * c.z - b.z * c.y) + a.y * (b.z * c.x - b.x * c.z) + a.z * (b.x * c.y - b.y * c.x)

function read(data: Body | Surface, solid: boolean) {
  const { vertices, triangles } = data
  const max = solid ? 64 : 2048,
    limit = solid ? 124 : 2048
  guard(
    vertices && Array.isArray(vertices) && vertices.length >= (solid ? 4 : 3) && vertices.length <= max,
    '请用 vertices 给出 ' + (solid ? '4 至 64' : '3 至 2048') + ' 个三维顶点。',
  )
  guard(
    triangles && Array.isArray(triangles) && triangles.length >= (solid ? 4 : 1) && triangles.length <= limit,
    '请用 triangles 给出 ' + (solid ? '4 至 124' : '1 至 2048') + ' 个三角面。',
  )
  const points: V[] = [],
    lookup = new Map<string, number>()
  const map = Array.from(vertices, (v) => {
    guard(
      Array.isArray(v) &&
        v.length === 3 &&
        Array.from(v).every((x) => Number.isFinite(x) && Math.abs(x) <= 1e5),
      '顶点需要三个有限坐标，绝对值不超过 10⁵ m。',
    )
    const id = v.join(',')
    const known = lookup.get(id)
    if (known !== undefined) {
      guard(!solid, '凸多面体顶点不能重复。')
      return known
    }
    lookup.set(id, points.length)
    points.push(new V(...v))
    return points.length - 1
  })
  const scale = Math.max(...points.map((p) => p.length()))
  const used = new Set<number>(),
    seen = new Set<string>(),
    faces: Triangle[] = []
  const adjacency = new Map<string, number[]>()
  for (const f of triangles) {
    guard(
      Array.isArray(f) &&
        f.length === 3 &&
        Array.from(f).every((k) => Number.isInteger(k) && k >= 0 && k < vertices.length),
      '三角面须由三个从 0 开始的有效顶点序号组成。',
    )
    const ids = f.map((k) => map[k]) as XYZ
    const label = ids
      .slice()
      .sort((a, b) => a - b)
      .join(',')
    guard(!seen.has(label), '网格中存在重复的三角面。')
    seen.add(label)
    const [a, b, c] = ids.map((i) => points[i]),
      ab = sub(b, a),
      ac = sub(c, a)
    const n = new V().crossVectors(ab, ac),
      area = n.length()
    guard(
      area > 1e-11 * Math.max(ab.lengthSq(), ac.lengthSq()) && area > 1e-16,
      '三角面顶点重合、共线或面积过小。',
    )
    n.divideScalar(area)
    if (solid) {
      if (n.dot(a) < 0) {
        n.negate()
        ;[ids[1], ids[2]] = [ids[2], ids[1]]
      }
      const height = n.dot(a)
      guard(
        height > 1e-10 * scale && points.every((p) => n.dot(p) <= height + 1e-10 * scale),
        '多面体必须为凸体，局部质心原点须严格位于内部。',
      )
    }
    ids.forEach((id, k) => {
      used.add(id)
      const e = key(id, ids[(k + 1) % 3])
      const group = adjacency.get(e) ?? []
      group.push(faces.length)
      adjacency.set(e, group)
    })
    faces.push({ ids, n, area })
  }
  if (solid) {
    guard(used.size === points.length, '凸多面体包含未使用的顶点。')
    for (const group of adjacency.values()) {
      guard(group.length === 2, '凸多面体的每条边必须恰好由两个三角面共享，不能开口。')
      const [a, b] = group.map((i) => faces[i].ids)
      guard(
        a.some((v, i) => b.some((w, j) => w === v && a[(i + 1) % 3] === b[(j + 2) % 3])),
        '凸多面体面片连接方向或拓扑不一致。',
      )
    }
    guard(used.size - adjacency.size + faces.length === 2, '凸多面体须构成单一闭合外壳。')
  }
  return { points, faces, adjacency }
}

/** A 2D monotone chain in the face frame. Internal triangulation edges
 * must never become separating axes or extra friction-bearing contacts. */
export function outline(ids: number[], points: V[], normal: V) {
  if (ids.length < 3) return ids.slice()
  const a = points[ids[0]],
    x = sub(points[ids[1]], a).normalize(),
    y = new V().crossVectors(normal, x)
  const order = ids.map((i) => {
    const d = sub(points[i], a)
    return { i, x: d.dot(x), y: d.dot(y) }
  })
  order.sort((a, b) => a.x - b.x || a.y - b.y)
  const chain = (p: typeof order) => {
    const list: typeof p = []
    for (const c of p) {
      while (list.length >= 2) {
        const a = list[list.length - 2],
          b = list[list.length - 1]
        const q = (b.x - a.x) * (c.y - a.y),
          r = (b.y - a.y) * (c.x - a.x)
        if (q - r > 1e-12 * (Math.abs(q) + Math.abs(r))) break
        list.pop()
      }
      list.push(c)
    }
    list.pop()
    return list.map((v) => v.i)
  }
  return chain(order).concat(chain(order.reverse()))
}
function combine(data: ReturnType<typeof read>, solid: boolean) {
  const { points, faces, adjacency } = data
  const groups: Face[] = [],
    seen = new Set<number>()
  for (const [i, face] of faces.entries()) {
    if (seen.has(i)) continue
    const walk = [i],
      vertices = new Set<number>()
    let area = 0
    seen.add(i)
    for (const f of walk) {
      const t = faces[f]
      area += t.area
      t.ids.forEach((a, k) => {
        vertices.add(a)
        for (const j of adjacency.get(key(a, t.ids[(k + 1) % 3]))!) {
          if (seen.has(j)) continue
          const n = faces[j].n
          if (Math.min(n.distanceToSquared(face.n), n.clone().negate().distanceToSquared(face.n)) > 1e-20)
            continue
          seen.add(j)
          walk.push(j)
        }
      })
    }
    const ids = outline(Array.from(vertices), points, face.n)
    const origin = points[ids[0]]
    const actual = ids.reduce(
      (s, v, j) => s + triple(face.n, sub(points[v], origin), sub(points[ids[(j + 1) % ids.length]], origin)),
      0,
    )
    // Reject a coincidental area match (a hole plus an overlapping patch).
    // After directing every triangle the same way, internal edges cancel.
    // A convex tiling has only the perimeter of its convex outline left.
    let filled = Math.abs(actual - area) < 1e-10 * area
    if (filled && walk.length > 1) {
      const balance = new Map<string, number>()
      let perimeter = 0
      for (const i of walk) {
        const t = faces[i],
          sign = Math.sign(t.n.dot(face.n))
        t.ids.forEach((a, k) => {
          const b = t.ids[(k + 1) % 3],
            id = key(a, b)
          balance.set(id, (balance.get(id) ?? 0) + sign * (a < b ? 1 : -1) * points[a].distanceTo(points[b]))
        })
      }
      for (const d of balance.values()) perimeter += Math.abs(d)
      const boundary = ids.reduce((l, i, k) => l + points[i].distanceTo(points[ids[(k + 1) % ids.length]]), 0)
      filled = Math.abs(perimeter - boundary) < 1e-10 * boundary
    }
    if (filled) groups.push({ ids, n: face.n })
    else {
      guard(!solid, '凸体表面存在重叠或缺口。')
      for (const j of walk) groups.push(faces[j])
    }
  }
  return groups
}
function hull(points: V[], faces: Face[], planar = false): Hull {
  const edges = new Map<string, Edge>()
  for (const face of faces)
    face.ids.forEach((a, k) => {
      const b = face.ids[(k + 1) % face.ids.length],
        id = key(a, b)
      const e = edges.get(id) ?? { a, b, other: [] as number[] }
      e.other.push(face.ids[(k + 2) % face.ids.length])
      edges.set(id, e)
    })
  return {
    points,
    faces,
    edges: Array.from(edges.values()),
    planar,
    radius: Math.max(...points.map((v) => v.length())),
    bounds: new Box3().setFromPoints(points),
  }
}
export function convexShape(b: Body): Hull {
  if (b.solid === 'box') {
    const points = Array.from(
      { length: 8 },
      (_, i) => new V(...b.size!.map((l, k) => l * ((i >> k) & 1 ? 0.5 : -0.5))),
    )
    const faces: Face[] = []
    for (let k = 0; k < 3; k++)
      for (const sign of [-1, 1]) {
        const n = new V().setComponent(k, sign)
        const ids = points.flatMap((v, i) => (v.dot(n) > 0 ? [i] : []))
        faces.push({ n, ids: outline(ids, points, n) })
      }
    return hull(points, faces)
  }
  const raw = read(b, true)
  return hull(raw.points, combine(raw, true))
}

type Region = { bounds: Box3; ids: number[] } | { bounds: Box3; left: Region; right: Region }
function partition(parts: Hull[], ids: number[]): Region {
  const bounds = new Box3()
  for (const i of ids) bounds.union(parts[i].bounds)
  if (ids.length <= 6) return { bounds, ids }
  const widths = bounds.getSize(new V()).toArray(),
    axis = widths.indexOf(Math.max(...widths))
  const middle = (i: number) =>
    parts[i].bounds.max.getComponent(axis) + parts[i].bounds.min.getComponent(axis)
  ids.sort((i, j) => middle(i) - middle(j))
  const half = ids.length >> 1
  return { bounds, left: partition(parts, ids.slice(0, half)), right: partition(parts, ids.slice(half)) }
}
export type MeshShape = { parts: Hull[]; neighbours: Map<V, Hull[]>; tree: Region }
// Search nearer regions first. The caller can tighten the bound as
// nearer features are discovered, without rescanning the entire mesh.
export function* nearby(mesh: MeshShape, intersects: (bounds: Box3) => boolean, p?: V) {
  const stack = [mesh.tree]
  while (stack.length) {
    const node = stack.pop()!
    if (!intersects(node.bounds)) continue
    if ('ids' in node) {
      for (const i of node.ids) if (intersects(mesh.parts[i].bounds)) yield i
    } else if (p && node.left.bounds.distanceToPoint(p) < node.right.bounds.distanceToPoint(p))
      stack.push(node.right, node.left)
    else stack.push(node.left, node.right)
  }
}
export function staticMesh(s: Surface): MeshShape {
  const data = read(s, false),
    groups = combine(data, false)
  for (const p of data.points) p.add(new V(...s.origin))
  const neighbours = new Map<V, Hull[]>()
  const parts = groups.map(({ ids, n }) => {
    const item = hull(
      ids.map((i) => data.points[i]),
      [{ ids: ids.map((_, i) => i), n }],
      true,
    )
    for (const v of item.points) {
      const list = neighbours.get(v) ?? []
      list.push(item)
      neighbours.set(v, list)
    }
    return item
  })
  return {
    parts,
    neighbours,
    tree: partition(
      parts,
      parts.map((_, i) => i),
    ),
  }
}

/** Closed prisms centred on the input mesh. Retain arbitrary disjoint
 * patches and holes. Extrude both ways, independently of OBJ winding. */
export function panelMesh(s: Surface): MeshShape {
  const sheet = staticMesh(s)
  const parts = sheet.parts.map(({ points, faces: [face] }) => {
    const { n, ids } = face
    const count = points.length
    const vertices = [-1, 1].flatMap((sign) =>
      points.map((p) => p.clone().addScaledVector(n, (sign * s.thickness!) / 2)),
    )
    const faces: Face[] = [
      { ids: ids.slice().reverse(), n: n.clone().negate() },
      { ids: ids.map((i) => i + count), n },
    ]
    ids.forEach((a, k) => {
      const b = ids[(k + 1) % count]
      faces.push({ ids: [a, b, b + count, a + count], n: sub(points[b], points[a]).cross(n).normalize() })
    })
    return hull(vertices, faces)
  })
  return {
    parts,
    neighbours: new Map(),
    tree: partition(
      parts,
      parts.map((_, i) => i),
    ),
  }
}

export type Distance3 = { gap: number; n: V; nd: V }
export function polygonDistance(h: Hull, f: Face, p: V, v: V, mesh?: MeshShape) {
  const { ids, n } = f,
    points = h.points
  const height = n.dot(sub(p, points[ids[0]]))
  let interior = true,
    best = Infinity,
    foot = new V(),
    edge: V | undefined,
    adjacent: V[] = []
  for (let k = 0; k < ids.length; k++) {
    const a = points[ids[k]],
      b = points[ids[(k + 1) % ids.length]]
    const d = sub(b, a),
      u = sub(p, a)
    if (triple(n, d, u) < -1e-12 * d.length()) interior = false
    const t = u.dot(d) / d.lengthSq()
    const q = a.clone().addScaledVector(d, Math.max(0, Math.min(1, t))),
      distance = q.distanceToSquared(p)
    if (distance < best) {
      best = distance
      foot = q
      edge = t > 0 && t < 1 ? d.normalize() : undefined
      adjacent = edge ? [a, b] : [t <= 0 ? a : b]
    }
  }
  if (interior || best < 1e-28) {
    const sign = height === 0 ? (n.dot(v) > 0 ? -1 : 1) : Math.sign(height)
    return { gap: Math.abs(height), n: n.clone().multiplyScalar(sign), nd: new V(), local: true }
  }
  const gap = Math.sqrt(best),
    dir = sub(p, foot).divideScalar(gap)
  const rate = v.clone()
  if (edge) rate.addScaledVector(edge, -edge.dot(v))
  const nd = rate.addScaledVector(dir, -rate.dot(dir)).divideScalar(gap)
  // A seam approached through the neighbouring face is not an additional
  // local minimum. Distinct minima in a concave mesh remain independent.
  const local =
    !mesh ||
    !mesh.neighbours
      .get(adjacent[0])!
      .some(
        (other) =>
          other !== h &&
          (adjacent.length === 1 || other.points.includes(adjacent[1])) &&
          other.points.some((x) => dir.dot(sub(x, foot)) > 1e-10),
      )
  return { gap, n: dir, nd, local }
}
export function polyDistance(h: Hull, p: V, v: V): Distance3 {
  let depth = -Infinity,
    normal = h.faces[0].n
  for (const f of h.faces) {
    const d = f.n.dot(sub(p, h.points[f.ids[0]]))
    if (d > depth) {
      depth = d
      normal = f.n
    }
  }
  if (depth <= 0) return { gap: depth, n: normal.clone(), nd: new V() }
  let best: Distance3 | undefined
  for (const f of h.faces) {
    const r = polygonDistance(h, f, p, v)
    if (!best || r.gap < best.gap) best = r
  }
  return best!
}

/** A nearby prism can conceal the side of its neighbour, particularly
 * at seams between coplanar triangles. Retain distinct local minima of
 * the union, not one normal per prism containing the projected point. */
export function panelDistance(mesh: MeshShape, h: Hull, p: V, v: V) {
  const result = polyDistance(h, p, v)
  const { gap, n } = result
  if (gap > 0 && mesh.parts.length > 1) {
    const foot = p.clone().addScaledVector(n, -gap)
    const eps = 2e-10
    for (const k of nearby(mesh, (b) => b.distanceToPoint(foot) <= eps)) {
      const other = mesh.parts[k]
      if (other === h) continue
      if (other.faces.some((f) => f.n.dot(sub(foot, other.points[f.ids[0]])) > eps)) continue
      if (other.points.some((x) => n.dot(sub(x, foot)) > eps)) return { ...result, local: false }
    }
  }
  return { ...result, local: true }
}
