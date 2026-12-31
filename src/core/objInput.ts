import { ShapeUtils, Vector2, Vector3 } from 'three'
import type { XYZ } from './types'

export type GeometryInput = { vertices: XYZ[]; triangles: XYZ[] }
export const maxObjBytes = 1024 * 1024
const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i
const reference = /^([+-]?\d+)(?:\/(?:[+-]?\d+)?(?:\/[+-]?\d+)?)?$/

// Wavefront files count from 1, negative indices are relative to the last
// vertex at this line. Ignore appearance records. Never resolve mtllib or URLs.
export function readObj(source: string, scale = 1, convex = false): GeometryInput {
  if (source.length > maxObjBytes) throw Error('OBJ 文字超过 1 MiB，请先精简网格。')
  if (![1, 0.01, 0.001].includes(scale)) throw Error('请指定顶点单位为 m、cm 或 mm。')
  const vertices: XYZ[] = [],
    triangles: XYZ[] = []
  const vMax = convex ? 64 : 2048,
    tMax = convex ? 124 : 2048
  const seen = new Set<string>()
  const lines = source.split(/\r\n?|\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].split('#', 1)[0].trim()
    if (!line) continue
    const [kind, ...items] = line.split(/\s+/)
    const location = 'OBJ 第 ' + (i + 1) + ' 行，'
    if (['o', 'g', 's', 'vt', 'vn', 'mtllib', 'usemtl'].includes(kind)) continue
    if (kind === 'v') {
      if (vertices.length >= vMax) throw Error(location + '顶点数不能超过 ' + vMax + '。')
      if (items.length === 4 && Number(items[3]) === 1) items.pop()
      if (items.length !== 3 || items.some((x) => !decimal.test(x) || !(Math.abs(Number(x) * scale) <= 1e5)))
        throw Error(location + '请写 v x y z，坐标须为有限数字且绝对值不超过 100000 m。')
      vertices.push(items.map((x) => Number(x) * scale) as XYZ)
      continue
    }
    if (kind !== 'f') throw Error(location + '仅导入顶点 v 和面 f，暂不支持 ' + kind.slice(0, 20) + '。')
    if (items.length < 3 || items.length > 128)
      throw Error(location + '每个面应有 3 到 128 个顶点，过大的面请先三角化。')
    if (triangles.length + items.length - 2 > tMax)
      throw Error(location + '三角面总数不能超过 ' + tMax + '。')
    const ids = items.map((token) => {
      const n = Number(token.match(reference)?.[1])
      const id = n < 0 ? vertices.length + n : n - 1
      if (!Number.isInteger(id) || id < 0 || id >= vertices.length)
        throw Error(location + '面的顶点编号无效，请先定义顶点并从 1 开始编号。')
      return id
    })
    if (new Set(ids).size !== ids.length) throw Error(location + '同一面不能重复引用一个顶点。')
    const points = ids.map((j) => new Vector3(...vertices[j]))
    const base = points[0]
    const rel = points.map((p) => p.clone().sub(base))
    const size = Math.max(...rel.map((p) => p.length()))
    const normal = new Vector3()
    rel.forEach((p, j) => normal.add(new Vector3().crossVectors(p, rel[(j + 1) % rel.length])))
    if (!(normal.length() > size * size * 1e-12))
      throw Error(location + '面退化或自交，请核对面积和顶点顺序。')
    normal.normalize()
    if (rel.some((p) => Math.abs(p.dot(normal)) > size * 1e-7))
      throw Error(location + '多边形不共面，请先拆成三角面。')
    const axis = normal.toArray().map(Math.abs)
    const u = (axis.indexOf(Math.max(...axis)) + 1) % 3,
      v = (u + 1) % 3
    const projected = rel.map((p) => new Vector2(p.getComponent(u), p.getComponent(v)))
    // Test nonadjacent edges before triangulation. A self-intersection can
    // otherwise be silently interpreted as a different simple polygon.
    const orientation = (p: Vector2, q: Vector2, r: Vector2) =>
      Math.sign((q.x - p.x) * (r.y - p.y) - (r.x - p.x) * (q.y - p.y))
    const next = (j: number) => projected[(j + 1) % projected.length]
    for (let j = 0; j < ids.length; j++)
      for (let k = j + 2; k < ids.length; k++) {
        if (!j && k === ids.length - 1) continue
        const a = projected[j],
          b = next(j),
          c = projected[k],
          d = next(k)
        if (
          ['x', 'y'].some((key) => {
            const t = key as 'x' | 'y'
            return Math.max(a[t], b[t]) < Math.min(c[t], d[t]) || Math.max(c[t], d[t]) < Math.min(a[t], b[t])
          })
        )
          continue
        if (
          orientation(a, b, c) * orientation(a, b, d) <= 0 &&
          orientation(c, d, a) * orientation(c, d, b) <= 0
        )
          throw Error(location + '多边形自交，请调整顶点顺序。')
      }
    const faces = ids.length === 3 ? [[0, 1, 2]] : ShapeUtils.triangulateShape(projected, [])
    if (faces.length !== ids.length - 2)
      throw Error(location + '无法完整三角化，请检查顶点、共线边或交叉边。')
    for (const face of faces) {
      const t = face.map((j) => ids[j]) as XYZ
      const key = [...t].sort((a, b) => a - b).join()
      if (seen.has(key)) throw Error(location + '有重复三角面。')
      seen.add(key)
      triangles.push(t)
    }
  }
  if (vertices.length < (convex ? 4 : 3) || triangles.length < (convex ? 4 : 1))
    throw Error(convex ? '凸多面体至少需要 4 个顶点和 4 个三角面。' : '请先给出至少 3 个顶点和 1 个面。')
  return { vertices, triangles }
}

export function objText(data: GeometryInput) {
  return [
    ...data.vertices.map((v) => 'v ' + v.join(' ')),
    ...data.triangles.map((f) => 'f ' + f.map((i) => i + 1).join(' ')),
  ].join('\n')
}
