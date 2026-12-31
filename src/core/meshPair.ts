import { Box3, Matrix4, Vector3 as V } from 'three'
import { guard } from './modBase.ts'
import { manifold, pose, sat, type Geometry, type Pose } from './meshSat'
import type { MeshShape } from './meshShape'
import type { Phase3 } from './spatialGeometry'

type Region = MeshShape['tree']
type Bounds = (box: Box3) => Box3
const scale = new V(1, 1, 1)
const identity: Bounds = (box) => box

// Transform whole BVH regions, never replacing the geometry in a leaf
// by its box. Expansion bounds the deviation between endpoint poses.
function transform(index: number, start: Phase3, end?: Phase3, padding = 0): Bounds {
  if (index < 0) return identity
  const matrix = (z: Phase3) => new Matrix4().compose(z.b[index].p, z.b[index].q, scale)
  const first = matrix(start),
    last = end && matrix(end)
  const boxes = new Map<Box3, Box3>()
  return (box) => {
    let result = boxes.get(box)
    if (!result) {
      result = box.clone().applyMatrix4(first)
      if (last) result.union(box.clone().applyMatrix4(last)).expandByScalar(padding)
      boxes.set(box, result)
    }
    return result
  }
}

function distance(a: Box3, b: Box3) {
  return Math.hypot(
    Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x),
    Math.max(0, a.min.y - b.max.y, b.min.y - a.max.y),
    Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z),
  )
}

// Visit the nearest branch first. The admissible radius can shrink
// whenever a closer separating feature or a touching pair is found.
function* matches(A: MeshShape, B: MeshShape, left: Bounds, right: Bounds, range: () => number) {
  const cost = (a: Region, b: Region) => distance(left(a.bounds), right(b.bounds))
  const stack: [Region, Region][] = [[A.tree, B.tree]]
  let count = 0
  while (stack.length) {
    const [a, b] = stack.pop()!
    if (cost(a, b) > range()) continue
    if ('ids' in a && 'ids' in b) {
      for (const i of a.ids)
        for (const j of b.ids) {
          if (distance(left(A.parts[i].bounds), right(B.parts[j].bounds)) > range()) continue
          guard(++count <= 32768, '双网格候选面片过多，请简化网格或缩小相邻重叠区域。')
          yield [i, j] as const
        }
    } else if (
      'left' in a &&
      ('ids' in b ||
        a.bounds.min.distanceToSquared(a.bounds.max) >= b.bounds.min.distanceToSquared(b.bounds.max))
    ) {
      const l = a.left,
        r = a.right
      if (cost(l, b) < cost(r, b)) stack.push([r, b], [l, b])
      else stack.push([l, b], [r, b])
    } else if ('left' in b) {
      const l = b.left,
        r = b.right
      if (cost(a, l) < cost(a, r)) stack.push([a, r], [a, l])
      else stack.push([a, l], [a, r])
    }
  }
}

export function panelContacts(
  A: MeshShape,
  B: MeshShape,
  i: number,
  j: number,
  z: Phase3,
  w: V[],
  touch: number,
) {
  const left: Pose[] = [],
    right: Pose[] = []
  let closest: Geometry[] | undefined
  const active: { a: number; b: number; contacts: Geometry[] }[] = []
  // Euclidean distance between any two actual points bounds the
  // nearest distance above, even for edge/edge separating axes.
  let bound = Infinity
  for (const [a, b] of matches(A, B, transform(i, z), transform(j, z), () => bound)) {
    const x = (left[a] ??= pose(A.parts[a], z.b[i], w[i]))
    const y = (right[b] ??= pose(B.parts[b], z.b[j], w[j]))
    const axis = sat(x, y)
    if (axis.gap > touch && closest && axis.gap >= closest[0].gap) continue
    const contacts = manifold(x, y, axis)
    if (axis.gap <= touch) {
      bound = touch
      active.push({ a, b, contacts })
    } else bound = Math.min(bound, x.points[axis.ia].distanceTo(y.points[axis.ib]))
    if (!closest || axis.gap < closest[0].gap) closest = contacts
  }
  guard(closest, '无法建立双网格接触，请检查板厚和载体位置。')
  if (!active.length) return closest
  const points: Geometry[] = []
  for (const { contacts } of active.sort((u, v) => u.a - v.a || u.b - v.b))
    for (const c of contacts) {
      if (points.some((p) => p.point.distanceToSquared(c.point) < 1e-16 && p.n.dot(c.n) > 1 - 1e-10)) continue
      points.push(c)
    }
  return points
}

export function sweptPanels(
  A: MeshShape,
  B: MeshShape,
  i: number,
  j: number,
  start: Phase3,
  end: Phase3,
  rotation: (i: number) => number,
  speedChange: number,
  touch: number,
) {
  const region = (m: MeshShape, k: number) => {
    if (k < 0) return identity
    const radius = Math.max(...m.parts.map((p) => p.radius))
    return transform(k, start, end, speedChange + radius * rotation(k))
  }
  return matches(A, B, region(A, i), region(B, j), () => touch)
}
