import { fieldPathReport } from './core/exam/fieldPath'
import { useMemo, useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Camera,
  Check,
  CodeXml,
  ImageUp,
  LoaderCircle,
  Pencil,
  ScanText,
  Sparkles,
  TextCursorInput,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import type { Scene } from './core/types'
import { ExamView } from './ExamView'
import type { ExamReport } from './core/exam/types'
import { aiStatus, parseAI, interpretOffline } from './core/parse'
import { solve } from './core/solve'
import { validate } from './core/validate'
import { EventBuilder } from './EventBuilder'
import { MechanismEditor } from './MechanismEditor'
import { TrackEditor } from './TrackEditor'
import { ObservationEditor } from './ObservationEditor'
import { BodyEditor } from './BodyEditor'
import { SpatialEditor, spatialStart } from './SpatialEditor'
import { FemEditor, blankSpecimen } from './FemEditor'
import { slidingQuestion } from './core/parseSpatial'
export type Status = Awaited<ReturnType<typeof aiStatus>>
type Props = { status: Status; initial: Scene; json: boolean; load: (scene: Scene, source: string) => void }
const compound =
  'A质量2kg，在倾角30°的斜面上，动摩擦因数0.2，连接固定在斜面底端的弹簧，劲度系数20N/m，初始伸长10cm；B质量3kg，竖直悬挂。轻绳跨过理想定滑轮连接两物体，从静止释放。取g=10，求0.5s后速度和张力。'
const demo = '小球从 20 m 高处以 5 m/s 水平抛出，g = 10 m/s²，求落地时间和水平位移。'
const multi =
  '质量2kg的小车从静止在光滑水平轨道上受向右6N拉力，2s后撤去拉力，3s时受到向左4N·s的冲量，求5s末速度和总位移。'
const modes = [
  ['文字输入', TextCursorInput],
  ['上传图片', ImageUp],
  ['手写题目', Pencil],
  ['结构化模型', CodeXml],
] as const
function Ink({ change }: { change: (image: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [stack, setStack] = useState<ImageData[]>([])
  function pen() {
    return canvas.current!.getContext('2d', { willReadFrequently: true })!
  }
  function reset() {
    const c = pen()
    c.fillStyle = 'white'
    c.fillRect(0, 0, 1200, 580)
    setStack([])
    change('')
  }
  useEffect(reset, [])
  function point(e: React.PointerEvent) {
    const r = e.currentTarget.getBoundingClientRect()
    return [((e.clientX - r.left) * 1200) / r.width, ((e.clientY - r.top) * 580) / r.height] as const
  }
  function stop() {
    if (drawing.current) {
      drawing.current = false
      change(canvas.current!.toDataURL())
    }
  }
  return (
    <div>
      <canvas
        ref={canvas}
        className="ink"
        width={1200}
        height={580}
        aria-label="手写区域"
        onPointerDown={(e) => {
          if (drawing.current) return
          drawing.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          const c = pen()
          setStack([...stack.slice(-14), c.getImageData(0, 0, 1200, 580)])
          c.strokeStyle = '#192942'
          c.lineWidth = 4
          c.lineJoin = 'round'
          c.lineCap = 'round'
          c.beginPath()
          c.moveTo(...point(e))
          c.lineTo(...point(e))
          c.stroke()
        }}
        onPointerMove={(e) => {
          if (drawing.current) {
            const c = pen()
            c.lineTo(...point(e))
            c.stroke()
          }
        }}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
      />
      <div className="actions">
        <button
          disabled={!stack.length}
          onClick={() => {
            pen().putImageData(stack.at(-1)!, 0, 0)
            setStack(stack.slice(0, -1))
            change(stack.length > 1 ? canvas.current!.toDataURL() : '')
          }}
        >
          <Undo2 />
          撤回
        </button>
        <button onClick={reset}>
          <Trash2 />
          清空
        </button>
      </div>
    </div>
  )
}
export function ProblemInput({ initial, json, status, load }: Props) {
  const [mode, setMode] = useState(json ? 3 : 0)
  const [text, setText] = useState('')
  const [report, setReport] = useState<ExamReport | null>(null)
  const [model, setModel] = useState(JSON.stringify(initial, null, 2))
  const [image, setImage] = useState('')
  const [ink, setInk] = useState('')
  const [useAI, setAI] = useState(false)
  const [accept, setAccept] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [review, setReview] = useState('')
  const [editingSpatial, setEditingSpatial] = useState(false)
  const [raw, setRaw] = useState(false)
  const spatial = mode === 3 && /"domain"\s*:\s*"spatial"/.test(model)
  const fem = mode === 3 && /"domain"\s*:\s*"fem"/.test(model)
  const specimen = useMemo(() => {
    if (!fem) return null
    try {
      const scene = validate(JSON.parse(model))
      return scene.domain === 'fem' ? scene : null
    } catch {
      return null
    }
  }, [fem, model])
  const file = useRef<HTMLInputElement>(null)
  const visual = mode === 1 || mode === 2
  function build() {
    const blank: Scene = {
      domain: 'mechanism',
      title: '自建力学实验',
      question: text.trim() || '根据设定的初态和约束，观察各物体的受力与运动。',
      duration: 2,
      gravity: 9.8,
      bodies: [{ id: 'A', motion: 'path', mass: 1, angle: 0, speed: 0, x: 0, y: 0 }],
    }
    setModel(JSON.stringify(blank, null, 2))
    setReview('')
    pick(3)
  }
  const online = mode !== 3 && (useAI || visual)
  const attachment = mode === 2 ? ink : image
  function pick(m: number) {
    setMode(m)
    setRaw(false)
    setEditingSpatial(false)
    setError('')
    setAccept(false)
    if (m !== 3) setReview('')
  }
  function photo(input?: File) {
    if (!input || busy) return
    setAccept(false)
    setImage('')
    if (input.size > 5 * 1024 ** 2 || !['image/png', 'image/jpeg', 'image/webp'].includes(input.type)) {
      setError('请选择 5 MiB 以内的 PNG、JPEG 或 WebP 图片。')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setImage(String(reader.result))
      setError('')
    }
    reader.onerror = () => setError('无法读取文件，请换一张图片。')
    reader.readAsDataURL(input)
  }
  async function submit() {
    setBusy(true)
    setError('')
    try {
      if (mode === 3) {
        const candidate = JSON.parse(model)
        if (candidate?.domain === 'fieldPath') {
          setReport(fieldPathReport(candidate))
          return
        }
        const data = validate(candidate)
        solve(data)
        load(data, review || '结构化输入')
      } else {
        if (visual && !attachment) throw Error('请先上传或手写题目。')
        const local = online ? null : interpretOffline(text)
        if (local?.kind === 'derivation') {
          setReport(local.report)
          return
        }
        const data = !local
          ? await parseAI({ text, image: visual ? attachment : undefined, consent: accept })
          : local.scene
        setReview(online ? 'AI 提取 · 已核对' : '离线文字解析')
        setModel(JSON.stringify(data, null, 2))
        pick(3)
      }
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? 'JSON 格式有误。请检查双引号、逗号和括号。'
          : e instanceof Error
            ? e.message
            : '无法建立模型。',
      )
    } finally {
      setBusy(false)
      setAccept(false)
    }
  }
  if (report)
    return <ExamView text={mode === 3 ? model : text} report={report} edit={() => setReport(null)} />
  const changeText = (s: string) => {
    setText(s)
    setAccept(false)
    setReview('')
  }
  return (
    <div className="input-modal">
      <div className="switcher">
        {modes.map(([title, Icon], m) => (
          <button
            key={m}
            disabled={busy || editingSpatial}
            className={mode === m ? 'active' : ''}
            onClick={() => pick(m)}
          >
            <Icon />
            {title}
          </button>
        ))}
      </div>
      <div hidden={mode !== 1}>
        <input
          type="file"
          ref={file}
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(e) => {
            photo(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {image ? (
          <div className="preview">
            <img alt="本机预览" src={image} />
            <button
              onClick={() => {
                setImage('')
                setAccept(false)
              }}
              title="删除图片"
            >
              <X size={16} />
            </button>
          </div>
        ) : (
          <button
            className="upload"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              photo(e.dataTransfer.files[0])
            }}
            onClick={() => file.current?.click()}
          >
            <Camera size={30} />
            <strong>选择或拖入题目照片</strong>
            <span>支持 PNG、JPEG、WebP，最大 5 MiB</span>
          </button>
        )}
      </div>
      <div hidden={mode !== 2}>
        <Ink
          change={(s) => {
            setInk(s)
            setAccept(false)
          }}
        />
      </div>
      {mode === 3 ? (
        <div>
          {review ? (
            <p className="notice">
              {review.startsWith('AI')
                ? '模型已返回候选条件，请对照题干和图示逐项核对。'
                : '已按本地规则提取条件，请核对方向、数值和所求量。'}
              确认后将由本机求解器计算。
            </p>
          ) : fem ? (
            <p className="explain">
              三维小应变准静态模型。请核对网格、材料和边界。手动创建的草稿采用默认试件，题目文字保留供参考。
            </p>
          ) : spatial ? (
            <p className="explain">
              按物体、曲面与接触条件搭建实验。每次保存后可继续编辑，确认后在本机计算。
            </p>
          ) : (
            <p className="explain">
              以当前模型为起点，编辑或粘贴完整
              JSON。题干只用作记录，计算以字段数值为准，修改后请同步更新题干。
            </p>
          )}
          {(image || ink) && (
            <details>
              <summary>对照原图</summary>
              {[image, ink].filter(Boolean).map((url, i) => (
                <img className="ref-image" alt="题目原图" key={i} src={url} />
              ))}
            </details>
          )}
          <BodyEditor json={model} update={setModel} />
          <TrackEditor json={model} update={setModel} />
          <MechanismEditor json={model} update={setModel} />
          <EventBuilder json={model} update={setModel} />
          <ObservationEditor json={model} update={setModel} />
          {spatial && (
            <>
              <SpatialEditor
                json={model}
                update={(value) => {
                  setModel(value)
                  setError('')
                }}
                onEditing={setEditingSpatial}
              />
              <button
                className="space-code"
                aria-expanded={raw}
                disabled={editingSpatial}
                onClick={() => setRaw(!raw)}
              >
                <CodeXml size={15} />
                {raw ? '收起' : '编辑'}空间模型 JSON
              </button>
            </>
          )}
          {fem && (
            <>
              <FemEditor
                model={specimen}
                update={(v) => {
                  setModel(v)
                  setError('')
                }}
                editing={editingSpatial}
                onEditing={setEditingSpatial}
              />
              <button
                className="space-code"
                aria-expanded={raw}
                disabled={editingSpatial}
                onClick={() => setRaw(!raw)}
              >
                <CodeXml size={15} />
                {raw ? '收起' : '编辑'}有限元模型 JSON
              </button>
            </>
          )}
          {((!spatial && !fem) || raw || (fem && !editingSpatial && !specimen)) && (
            <textarea
              className="code"
              aria-label="结构化模型 JSON"
              rows={13}
              spellCheck={false}
              value={model}
              readOnly={editingSpatial}
              onChange={(e) => setModel(e.target.value)}
            />
          )}
          <details className="guide">
            <summary>模型字段与单位</summary>
            <p>
              分层场模型 fieldPath 中，chargeMass 为带符号比荷（C/kg），speed 为初速（m/s），angle 为与 +x
              轴夹角（度）。layers 按穿越顺序排列，每层给出 width（m）和 electric（沿 x 的电场，V/m）或
              magnetic（起止磁感应强度，T，向外为正）。
            </p>
            <button
              className="link"
              disabled={editingSpatial}
              onClick={() => {
                setError('')
                setReview('')
                setRaw(false)
                setModel(
                  JSON.stringify(
                    {
                      domain: 'fieldPath',
                      chargeMass: -1,
                      speed: 2,
                      angle: 0,
                      layers: [
                        { width: 1, electric: -2 },
                        { width: 1, magnetic: [2, 2] },
                        { width: 1, magnetic: [0, -2] },
                      ],
                    },
                    null,
                    2,
                  ),
                )
              }}
            >
              填入分层场例题
            </button>
            <p>
              使用 SI 数值。运动模型的 angle 从水平向右起算，光学的 angle 从法线起算（度），温度用
              °C。轨道向右下倾斜 30° 写作 -30。物体 id 不可重复。
            </p>
            <p>
              在 dynamics 中，rail 表示直线约束，free 表示抛体。mass 为质量，speed 为初速度，force
              为沿轴力，mu 与 muStatic 分别为动、静摩擦因数。若已知水平加速度可用
              acceleration。匀变速直线运动中，已知位移或末速度可在顶层添加
              displacement、finalSpeed，再给足三个独立条件。
            </p>
            <p>
              在 links 中添加 rope 或 spring。a、b 为连接的物体 id，ratio 为方向系数 ±1。k
              为劲度系数，extension 为初始形变量，x、y 为锚点或定滑轮坐标。电路节点 P、N
              分别为电源正、负极。可从模型库选择实例后修改。
            </p>
            <p>
              多阶段力学使用 events 描述触发与动作，after 引用前置规则。contacts 中 a 在 b 的后方，restitution
              为恢复系数，stick 表示永久粘连。allowSlack 开启松绳计算。传送带速度用 beltSpeed，世界坐标分力用
              fx、fy。
            </p>
            <p>
              进阶力学使用 mechanism。path 表示质心沿轨道运动，plane 表示平面自由运动，pin
              表示绕固定轴转动。track 可拼接直线、圆弧与缓和曲线。couplings 组合绳、传动或弹簧，strikes
              指定接触对与恢复系数。可在观察设置中选择所求量。
            </p>
            <p>
              空间力学使用 spatial。center、linear、angular 依次为质心坐标、速度和角速度，均按 X、Y、Z
              给出。surfaces 描述静止曲面，pairs 指定接触双方，actuations 指定定时作用。
              网格导入、空间绳路、关节和弹簧可用表单添加。局部球形探针 probes 通过 JSON 添加。
            </p>
          </details>
        </div>
      ) : (
        <>
          <div className="split input-label">
            {visual ? '补充题干或图中条件（选填）' : '输入题目'}
            {!visual && (
              <div className="btns">
                <button
                  className="link"
                  onClick={() =>
                    changeText(
                      '两侧足够长的导轨倾角均为30°，最低点平滑连接。导轨间距L=50cm，上端接电容C=500mF的电容器。金属棒质量m=1kg，两侧动摩擦因数0.2。匀强磁场垂直导轨平面，B=2T，电阻不计。左侧由静止释放，首次过谷底速率2m/s，g=10m/s²。求首次到达时间、电压、电荷量、电场能及全程运动时间。',
                    )
                  }
                >
                  综合推导例题
                </button>
                <button
                  className="link"
                  onClick={() =>
                    changeText(
                      '同心圆a、b半径依次为R和3R，圆心O，分出Ⅰ、Ⅱ、Ⅲ区。内区Ⅰ和外区Ⅲ均为垂直纸面向里的匀强磁场，内区磁感应强度为B。Ⅱ区有沿半径向外的辐向电场。带电粒子从P点沿半径方向以速度v₀射入Ⅰ区，从K点离开Ⅰ区，∠POK=72°，穿过Ⅱ区后进入Ⅲ区时速率v₀/2，不计重力。（1）求电性和比荷。（2）求电势差Uab。（3）第三次进入Ⅲ区前经过P点，求Ⅲ区磁感应强度。',
                    )
                  }
                >
                  跨区轨迹例题
                </button>
                <button className="link" onClick={() => changeText(demo)}>
                  平抛例题
                </button>
                <button className="link" onClick={() => changeText(compound)}>
                  组合例题
                </button>
                <button className="link" onClick={() => changeText(multi)}>
                  多阶段例题
                </button>
                <button
                  className="link"
                  onClick={() =>
                    changeText(
                      '理想动滑轮由两股轻绳承重，绳绷紧。负载 A 质量 4 kg 随动滑轮升降；自由端悬挂 B 质量 3 kg。系统从静止释放，取 g=10，求 1 s 末各物体速度和绳张力。',
                    )
                  }
                >
                  动滑轮例题
                </button>
                <button className="link" onClick={() => changeText(slidingQuestion)}>
                  滑滚例题
                </button>
                <button
                  className="link"
                  onClick={() =>
                    changeText(
                      '空间中，实心球A质量1kg，半径0.14m，质心(-0.5,0,0)m，静止；实心球B质量3kg，半径0.14m，质心(0.5,0,0)m，静止。绳路：A质心→固定轮(0,2,0)m[半径0.5m，轴向(0,0,1)，反绕]→B质心，初始刚好绷紧。g=10，观察0.5s，求包角、绳路长度、绳张力和各球Y速度。',
                    )
                  }
                >
                  绕绳例题
                </button>
                <button
                  className="link"
                  onClick={() =>
                    changeText(
                      '有限元：长方体尺寸100×20×20mm，网格4×1×1，弹性模量200GPa，泊松比0.3，初始屈服应力300MPa，等向硬化模量10GPa。三个坐标零面约束法向位移。右端沿+X均布拉力136kN，2s内线性加载，保持1s，再用2s完全卸载。求首次屈服时刻、残余伸长和最大累积塑性应变。',
                    )
                  }
                >
                  有限元例题
                </button>
              </div>
            )}
          </div>
          <textarea
            aria-label="题目文字"
            rows={visual ? 2 : 6}
            value={text}
            maxLength={4000}
            placeholder={visual ? '例如，图中斜面为光滑斜面。' : demo}
            onChange={(e) => changeText(e.target.value)}
          />
          {!visual && (
            <label className="confirm">
              <input
                type="checkbox"
                checked={useAI}
                disabled={!status.enabled}
                onChange={(e) => {
                  setAI(e.target.checked)
                  setAccept(false)
                }}
              />
              用 AI 提取物理模型{!status.enabled && '（未配置）'}
            </label>
          )}
          {online ? (
            status.enabled ? (
              <label className="confirm">
                <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
                本次同意将{visual ? '题图和文字' : '文字'}发送到 {status.host}，使用 {status.model}{' '}
                解析。请移除姓名等隐私信息。
              </label>
            ) : (
              <p className="notice">
                当前离线，图片仅在本机预览。识别图片及手写题目需要配置多模态
                AI。也可转到文字输入，或对照原图手动编辑模型。
              </p>
            )
          ) : (
            <p className="explain">
              本地规则支持部分多阶段、板块、平抛入轨、导体棒与回旋共振问题。请用文字给出图中的几何条件，空间向量按
              (X, Y, Z) 标明单位。
            </p>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="submit">
        {mode === 0 && !online && (
          <button
            className="outline"
            onClick={() => {
              setModel(JSON.stringify(spatialStart(text.trim()), null, 2))
              setReview('')
              pick(3)
            }}
          >
            手动搭建空间模型
          </button>
        )}
        {mode === 0 && !online && (
          <button className="outline" onClick={build}>
            手动搭建力学模型
          </button>
        )}
        {mode === 0 && !online && (
          <button
            className="outline"
            onClick={() => {
              setModel(JSON.stringify(blankSpecimen(text.trim()), null, 2))
              setReview('')
              pick(3)
            }}
          >
            搭建有限元试件
          </button>
        )}
        {online && !status.enabled ? (
          <button className="primary" onClick={() => pick(0)}>
            改用文字输入 <ArrowRight size={16} />
          </button>
        ) : (
          <button
            className="primary"
            disabled={busy || editingSpatial || (online && !accept)}
            onClick={submit}
          >
            {busy ? (
              <LoaderCircle className="spin" />
            ) : mode === 3 ? (
              <Check />
            ) : online ? (
              <Sparkles />
            ) : (
              <ScanText />
            )}
            {busy ? '正在解析…' : mode === 3 ? '确认模型并求解' : online ? 'AI 解析题目' : '本地提取条件'}
          </button>
        )}
      </div>
    </div>
  )
}
