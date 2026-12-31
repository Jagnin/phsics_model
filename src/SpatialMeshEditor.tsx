import { useState, useMemo } from 'react'
import { FileUp } from 'lucide-react'
import type { XYZ } from './core/types'
import { maxObjBytes, objText, readObj, type GeometryInput } from './core/objInput'

const floor = 'v -3 0 -3\nv -3 0 3\nv 3 0 3\nv 3 0 -3\nf 1 2 3\nf 1 3 4'
const crystal =
  'v 0.25 0 0\nv -0.25 0 0\nv 0 0.25 0\nv 0 -0.25 0\nv 0 0 0.25\nv 0 0 -0.25\nf 1 3 5\nf 5 3 2\nf 2 3 6\nf 6 3 1\nf 5 4 1\nf 2 4 5\nf 6 4 2\nf 1 4 6'

function Preview({ data }: { data: GeometryInput }) {
  const [angle, turn] = useState(25)
  const a = (angle * Math.PI) / 180
  const world = data.vertices.map(([x, y, z]) => [
    x * Math.cos(a) - z * Math.sin(a),
    -y * 0.88 + (x * Math.sin(a) + z * Math.cos(a)) * 0.475,
  ])
  const ranges = [0, 1].map((i) => {
    const coords = world.map((v) => v[i])
    const min = Math.min(...coords),
      max = Math.max(...coords)
    return { center: (max + min) / 2, span: max - min }
  })
  const scale = Math.min(214 / (ranges[0].span || 1e-12), 108 / (ranges[1].span || 1e-12))
  const points = world.map(([x, y]) => [
    (120 + scale * (x - ranges[0].center)).toFixed(2),
    (66 + scale * (y - ranges[1].center)).toFixed(2),
  ])
  return (
    <div className="space-preview">
      <svg viewBox="0 0 240 132" aria-label="网格线框预览" role="img">
        <path
          d={data.triangles.map((f) => 'M' + f.map((i) => points[i].join(',')).join('L') + 'Z').join(' ')}
          fill="#5a9fed"
          fillOpacity=".12"
          stroke="#397dc3"
          strokeWidth=".85"
          strokeLinejoin="round"
        />
        {points.length <= 24 &&
          points.map(([x, y], i) => (
            <g key={i}>
              <circle cx={x} cy={y} r="2.6" fill="#215e9f" />
              <text
                x={x}
                y={Number(y) - 4}
                textAnchor="middle"
                fontSize="10"
                fill="#153b65"
                stroke="white"
                strokeWidth="2.5"
                paintOrder="stroke"
              >
                {i + 1}
              </text>
            </g>
          ))}
      </svg>
      <input
        type="range"
        min="-180"
        max="180"
        value={angle}
        onChange={(e) => turn(Number(e.target.value))}
        aria-label="旋转网格预览"
      />
      <b>
        {points.length} 个顶点 · {data.triangles.length} 个三角面
      </b>
    </div>
  )
}

type Record3 = { vertices?: XYZ[]; triangles?: XYZ[]; principal?: XYZ }
export function MeshEditor({ record, convex = false }: { record?: Record3; convex?: boolean }) {
  const initial =
    record?.vertices && record.triangles
      ? objText({ vertices: record.vertices, triangles: record.triangles })
      : convex
        ? crystal
        : floor
  const [source, write] = useState(initial),
    [scale, unit] = useState(1),
    [status, report] = useState(''),
    [busy, lock] = useState(false)
  const { data, error } = useMemo(() => {
    try {
      return { data: readObj(source, scale, convex) }
    } catch (error) {
      return { error: (error as Error).message }
    }
  }, [source, scale, convex])
  async function importFile(file: File) {
    if (file.size > maxObjBytes) {
      report('文件超过 1 MiB。请先精简网格，或继续编辑原有数据。')
      return
    }
    lock(true)
    report('')
    try {
      write(await file.text())
    } catch {
      report('无法读取文件，原有数据未变。')
    } finally {
      lock(false)
    }
  }
  const message = busy ? '正在本机读取 OBJ 文件…' : status || error
  return (
    <div className="space-mesh">
      <div className="space-fields">
        <label className="space-import">
          <FileUp size={15} />
          本地导入 OBJ
          <input
            type="file"
            accept=".obj,text/plain"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void importFile(file)
            }}
          />
        </label>
        <label>
          顶点单位
          <select value={scale} onChange={(e) => unit(Number(e.target.value))}>
            <option value={1}>米 m</option>
            <option value={0.01}>厘米 cm</option>
            <option value={0.001}>毫米 mm</option>
          </select>
        </label>
      </div>
      <div className="space-polygon">
        <label>
          顶点和面 · OBJ
          <textarea
            aria-label="顶点和面 · OBJ"
            rows={8}
            spellCheck={false}
            value={source}
            disabled={busy}
            maxLength={maxObjBytes}
            onChange={(e) => {
              report('')
              write(e.target.value)
            }}
          />
        </label>
        {!message && data ? (
          <Preview data={data} />
        ) : (
          <p role="alert" className="error">
            {message}
          </p>
        )}
      </div>
      <input type="hidden" name="mesh" value={message ? '' : JSON.stringify(data)} />
      <div className="space-tools">
        <span>{convex ? '最多 64 点、124 面' : '最多 2048 点、2048 面'}</span>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            write(initial)
            unit(1)
            report('')
          }}
        >
          还原网格
        </button>
      </div>
      <p>
        每行一个顶点 v X Y Z 或一个面 f 1 2 3，编号从 1
        开始。可直接增删行，共面多边形会拆成三角面。文件仅在本机读取，限 1 MiB。
      </p>
      {convex ? (
        <>
          <p>
            使用闭合凸壳，原点须为内部质心，轴沿惯量主轴。请按质量和尺寸填写主惯量。示例正八面体质量 1
            kg、顶点距质心 0.25 m 时，各轴取 0.0125。
          </p>
          <fieldset className="space-vector">
            <legend>质心主惯量 (kg·m²)</legend>
            {[0, 1, 2].map((i) => (
              <label key={i}>
                <span>{'XYZ'[i]}</span>
                <input
                  type="number"
                  step="any"
                  name={'principal' + i}
                  aria-label={'质心主惯量 ' + 'XYZ'[i]}
                  defaultValue={record?.principal?.[i]}
                  required
                />
              </label>
            ))}
          </fieldset>
        </>
      ) : (
        <p>双面网格两侧均可接触。顶点坐标相对下方的网格原点。</p>
      )}
    </div>
  )
}
export function meshData(form: FormData): GeometryInput {
  const raw = form.get('mesh')
  if (!raw) throw Error('网格未就绪，请先核对顶点和面。')
  return JSON.parse(String(raw))
}
