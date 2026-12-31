import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeftRight,
  Boxes,
  ChevronDown,
  CircleAlert,
  CodeXml,
  History,
  LayoutDashboard,
  Network,
  Plus,
  RotateCcw,
  Settings2,
  X,
} from 'lucide-react'
import { intro, solve, nearest } from './core/solve'
import { schemas } from './core/validate'
import { aiStatus } from './core/aiStatus'
import type { Scene } from './core/types'
import Analysis from './Analysis'
import { Parameters } from './Parameters'
import FitPanel from './FitPanel'
import SceneView from './SceneView'
import type { Status } from './Input'
import { Knowledge, Library } from './Library'
const ProblemInput = lazy(() => import('./Input').then(({ ProblemInput }) => ({ default: ProblemInput })))

type Page = '模型库' | '知识地图' | '最近打开' | '新题求解' | '编辑模型' | '解析设置'
function Modal({ name, close, children }: { name: Page; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      aria-label={name}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div className="modal-shell">
        <div className="modal-head">
          <h2>{name}</h2>
          <button title="关闭" onClick={close}>
            <X size={21} />
          </button>
        </div>
        <div className="modal-content">{children}</div>
      </div>
    </dialog>
  )
}

function Settings({ status }: { status: Status }) {
  return (
    <div className="settings">
      <div className="notice">
        {status.enabled
          ? '已配置模型 ' + status.model + ' · ' + status.host
          : '当前使用离线模式。没有连接外部 AI 服务。'}
      </div>
      <h3>离线求解</h3>
      <p>
        文字输入使用本地规则。也可以打开模型库，或直接编辑 JSON
        结构化模型。计算、绘图和参数调节均在浏览器内完成。
      </p>
      <h3>连接多模态模型</h3>
      <p>
        在项目根目录将 <code>.env.example</code> 复制为 <code>.env.local</code>。填写兼容 Chat Completions
        的基址、模型名与密钥，保存后重启本机服务。
      </p>
      <pre>
        PHYSICS_AI_BASE_URL=https://…/v1{'\n'}PHYSICS_AI_MODEL=…{'\n'}PHYSICS_AI_KEY=…
      </pre>
      <p>
        接口必须支持图文输入才能识别题图。每次发送前需单独同意，使用服务可能产生费用。题目原图、密钥不会写入解题历史。
      </p>
    </div>
  )
}

export default function App() {
  const [page, setPage] = useState<Page>()
  const [status, setStatus] = useState<Status>({ enabled: false, model: '', host: '' })
  const [base, setBase] = useState<Scene>(intro)
  const [scene, setScene] = useState<Scene>(intro)
  const [source, setSource] = useState('离线示例')
  const [history, setHistory] = useState([intro])
  const [stamp, setStamp] = useState(0)
  const [progress, setProgress] = useState(0.6)
  const [playing, setPlaying] = useState(false)
  const state = useMemo(() => {
    try {
      return { result: solve(scene) }
    } catch (e) {
      return { error: e instanceof Error ? e.message : '求解失败，请检查模型。' }
    }
  }, [scene])
  const result = state.result
  const last = Math.max(0, (result?.frames.length ?? 1) - 1)
  const end = result?.frames[last]?.t ?? 0
  const index = result && end ? nearest(result.frames, progress * end) : 0
  function seek(i: number) {
    setProgress(result && end ? result.frames[i].t / end : 0)
  }
  function select(i: number) {
    setPlaying(false)
    seek(i)
  }
  function open(name: Page) {
    setPlaying(false)
    setPage(name)
  }
  function load(s: Scene, label: string) {
    setBase(s)
    setScene(s)
    setSource(label)
    setProgress(0.6)
    setPlaying(false)
    setPage(undefined)
    setStamp((n) => n + 1)
    setHistory((h) => [s, ...h.filter((item) => item !== s)].slice(0, 18))
    window.scrollTo(0, 0)
  }
  function update(s: Scene) {
    setPlaying(false)
    setScene(s)
  }
  const edit = () => open('编辑模型')
  const info = schemas[scene.domain]
  const changed = base !== scene
  useEffect(() => {
    aiStatus().then(setStatus)
  }, [page])
  return (
    <>
      <header className="site-header">
        <div className="wrap navbar">
          <div className="brand">
            <img src="/orbit.svg" alt="" />
            知衡物理
          </div>
          <nav>
            <button className="active" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
              <LayoutDashboard />
              解题工作台
            </button>
            <button onClick={() => open('模型库')}>
              <Boxes />
              模型库
            </button>
            <button onClick={() => open('知识地图')}>
              <Network />
              知识地图
            </button>
          </nav>
          <div className="tools">
            <button className="mode" title="解析设置" onClick={() => open('解析设置')}>
              <span />
              {status.enabled ? 'AI 已配置' : '离线模式'}
              <ChevronDown size={13} />
            </button>
            <i />
            <button title="最近打开" onClick={() => open('最近打开')}>
              <History />
            </button>
            <button title="设置" onClick={() => open('解析设置')}>
              <Settings2 />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <article className="panel problem">
          <div className="titlebar">
            <div className="title-line">
              <span className="topic">{info.subject}</span>
              <h1>{scene.title}</h1>
              <small>{source}</small>
            </div>
            <div className="btns">
              <button className="outline" onClick={() => open('模型库')}>
                <ArrowLeftRight />
                切换例题
              </button>
              <button className="primary" onClick={() => open('新题求解')}>
                <Plus />
                新题求解
              </button>
            </div>
          </div>
          <p>{scene.question}</p>
          {changed && (
            <div className="modified">
              已修改参数，以上保留原题。场景和解析以当前参数为准。
              <button onClick={() => update(base)}>还原原题</button>
            </div>
          )}
        </article>
        <div className="workspace" key={stamp}>
          <div className="left">
            {result ? (
              <SceneView
                scene={scene}
                result={result}
                index={index}
                seek={seek}
                playing={playing}
                setPlaying={setPlaying}
              />
            ) : (
              <div className="panel invalid" role="alert">
                <CircleAlert />
                <h2>当前条件无法可靠求解</h2>
                <p>{state.error}</p>
                <div className="btns">
                  <button className="outline" onClick={edit}>
                    <CodeXml />
                    编辑模型
                  </button>
                  <button className="primary" onClick={() => update(base)}>
                    <RotateCcw />
                    还原原题
                  </button>
                </div>
              </div>
            )}
            <Parameters scene={scene} base={base} update={update} edit={edit} />
            {result &&
              (scene.domain === 'collision' ||
                scene.domain === 'mechanism' ||
                scene.domain === 'spatial' ||
                (scene.domain === 'dynamics' &&
                  scene.finalSpeed === undefined &&
                  scene.displacement === undefined)) && (
                <FitPanel scene={scene} metrics={result.metrics} update={update} />
              )}
          </div>
          {result ? (
            <Analysis scene={scene} result={result} index={index} seek={select} edit={edit} />
          ) : (
            <div className="panel invalid">
              <p>请调整条件后重新计算。旧的解答与画面已隐藏。</p>
            </div>
          )}
        </div>
      </main>
      {page && (
        <Modal name={page} close={() => setPage(undefined)}>
          {page === '模型库' ? (
            <Library load={load} />
          ) : page === '知识地图' ? (
            <Knowledge load={load} />
          ) : page === '最近打开' ? (
            <Library history items={history} load={load} />
          ) : page === '解析设置' ? (
            <Settings status={status} />
          ) : (
            <Suspense fallback={<p role="status">正在加载本地编辑器…</p>}>
              <ProblemInput status={status} initial={scene} json={page === '编辑模型'} load={load} />
            </Suspense>
          )}
        </Modal>
      )}
    </>
  )
}
