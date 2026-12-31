import type { Vector3 } from 'three'
import type { Surface, XYZ } from '../core/types'
import { panelMesh } from '../core/meshShape'
import { V } from './basis'

export type Facet = {
  corners: Vector3[]
  normal: Vector3
  center: Vector3
  edges: ('rim' | 'bend' | 'seam')[]
}

/** Static meshes are two-sided. For a convex solid the mass centre lies strictly
 * inside the hull, so it also resolves the winding of each input triangle. */
export function facets(vertices: Vector3[], indices: XYZ[], interior?: Vector3): Facet[] {
  const edges = new Map<string, { face: Facet; index: number }>()
  return indices.map((t) => {
    const corners = t.map((i) => vertices[i])
    const [a, b, c] = corners
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
    const center = V()
      .add(a)
      .add(b)
      .add(c)
      .multiplyScalar(1 / 3)
    if (interior && normal.dot(center.clone().sub(interior)) < 0) normal.negate()
    const face: Facet = { corners, center, normal, edges: ['rim', 'rim', 'rim'] }
    for (let i = 0; i < 3; i++) {
      const j = t[i],
        k = t[(i + 1) % 3],
        key = Math.min(j, k) + ':' + Math.max(j, k)
      const neighbor = edges.get(key)
      if (neighbor) {
        const seam = Math.abs(normal.dot(neighbor.face.normal)) > 1 - 1e-9
        neighbor.face.edges[neighbor.index] = face.edges[i] = seam ? 'seam' : 'bend'
      } else edges.set(key, { face, index: i })
    }
    return face
  })
}

/** One world-space vertex and one screen-space point per index. Facet
 * adjacency and all typed buffers are shared by the entire animation. */
export function triangleBuffer(points: Vector3[], input: XYZ[], moving: boolean) {
  // Imported triangle soups often repeat identical coordinates. Merge them
  // for edge classification and omit unreferenced points from camera fitting.
  const used = new Set(input.flat())
  const byPosition = new Map<string, number>()
  const local: Vector3[] = []
  const remap = points.map((p, index) => {
    if (!used.has(index)) return -1
    const key = p.x + ',' + p.y + ',' + p.z
    const known = byPosition.get(key)
    if (known !== undefined) return known
    byPosition.set(key, local.length)
    return local.push(p) - 1
  })
  const indices = input.map((t) => t.map((i) => remap[i]) as XYZ)
  const world = moving ? local.map((p) => p.clone()) : local
  const panels = facets(world, indices)
  const normals = moving ? panels.map((f) => f.normal.clone()) : []
  const screen = world.map(() => ({ x: 0, y: 0 }))
  const depth = new Float64Array(panels.length)
  const order = panels.map((_, i) => i)
  return { local, world, panels, normals, screen, depth, order, indices }
}
export type TriangleBuffer = ReturnType<typeof triangleBuffer>

/** Use the solver's convex pieces: their two caps are already at ±t/2
 * and already include the local origin. A fan covers each convex face.
 * Opposed coincident sides inside a coplanar sheet are not exterior walls. */
export function plateBuffer(source: Surface) {
  const vertices: Vector3[] = []
  const faces = new Map<string, { ids: number[]; normal: Vector3 }>()
  for (const piece of panelMesh(source).parts) {
    const offset = vertices.length
    vertices.push(...piece.points)
    const codes = piece.points.map((p) => p.toArray().join(','))
    for (const face of piece.faces) {
      const key = face.ids
        .map((j) => codes[j])
        .sort()
        .join('|')
      const existing = faces.get(key)
      if (existing && existing.normal.dot(face.n) < 0) faces.delete(key)
      else faces.set(key, { ids: face.ids.map((i) => offset + i), normal: face.n })
    }
  }
  const triangles: XYZ[] = []
  const u = V(),
    v = V()
  for (const { ids, normal } of faces.values()) {
    for (let i = 1; i + 1 < ids.length; i++) {
      const a = ids[0],
        b = ids[i],
        c = ids[i + 1]
      u.subVectors(vertices[b], vertices[a])
      v.subVectors(vertices[c], vertices[a])
      triangles.push(u.cross(v).dot(normal) < 0 ? [a, c, b] : [a, b, c])
    }
  }
  return triangleBuffer(vertices, triangles, true)
}
