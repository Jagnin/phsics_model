import { OrbitView } from './OrbitView'
import { useState, useRef, useLayoutEffect } from 'react'
import { ArrowLeft, CircleCheck, BookOpen, ChartNoAxesCombined } from 'lucide-react'
import katex from 'katex'
import type { ExamReport } from './core/exam/types'
import './exam.css'

function Equation({ source }: { source: string }) {
  const html = katex.renderToString(source, {
    displayMode: true,
    output: 'html',
    strict: false,
    trust: false,
    throwOnError: false,
    maxExpand: 400,
  })
  return <div className="equation" dangerouslySetInnerHTML={{ __html: html }} />
}
export function ExamView({ report: r, text, edit }: { report: ExamReport; text: string; edit: () => void }) {
  const structured = text.trimStart().startsWith('{')
  const [confirmed, show] = useState(false)
  const top = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    top.current?.closest('.modal-content')?.scrollTo(0, 0)
    top.current?.focus({ preventScroll: true })
  }, [confirmed])
  return (
    <div className="exam" ref={top} tabIndex={-1}>
      <header>
        <span>
          <BookOpen size={15} /> 本地推导 · {confirmed ? '分问解答' : '条件核对'}
        </span>
        <button className="link" onClick={edit}>
          <ArrowLeft size={14} /> {structured ? '返回修改模型' : '返回修改题干'}
        </button>
      </header>
      <h2>{r.title}</h2>
      <details open={!confirmed}>
        <summary>题目与已识别条件</summary>
        <p>{text}</p>
        <ul>
          {r.conditions.map((c, i) => (
            <li key={i}>{c}</li>
          ))}
        </ul>
      </details>
      {r.missing.length > 0 && (
        <section role="alert" className="error">
          <strong>部分问题未覆盖</strong>
          {r.missing.map((m, i) => (
            <p key={i}>{m}</p>
          ))}
        </section>
      )}
      {confirmed ? (
        <>
          <h3>
            <ChartNoAxesCombined size={18} /> {r.missing.length ? '已解决的部分' : '所求量'}
          </h3>
          <div className="exam-results">
            {r.answers.map((a) => (
              <div data-key={a.key} key={a.key}>
                <span>{a.label}</span>
                {a.value !== undefined && a.key !== 'returns' && a.key !== 'chargeSign' && (
                  <strong>
                    {Number(a.value.toPrecision(7))} <small>{a.unit}</small>
                  </strong>
                )}
                {a.key === 'chargeSign' && <strong>{a.value === -1 ? '负电' : '正电'}</strong>}
                {a.tex && <Equation source={a.tex} />}
              </div>
            ))}
          </div>
          {r.diagram && <OrbitView diagram={r.diagram} />}
          <h3>推导过程</h3>
          {r.steps.map((s, i) => (
            <section className="exam-step" key={i}>
              <b>{i + 1}</b>
              <div>
                <strong>{s.title}</strong>
                <p>{s.detail}</p>
                {s.tex && <Equation source={s.tex} />}
              </div>
            </section>
          ))}
          <h3>
            <CircleCheck size={17} /> 物理校验与适用范围
          </h3>
          <ul>
            {r.checks.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
          <button className="outline" onClick={edit}>
            调整条件重新计算
          </button>
        </>
      ) : (
        <>
          <p>已识别的所求量</p>
          <ul>
            {r.answers.map((a) => (
              <li key={a.key}>{a.key === 'returns' ? '是否再次撞墙' : a.label}</li>
            ))}
          </ul>
          <p>
            {structured
              ? '本次按模型字段计算，请检查单位、正负号与各层次序。'
              : '本次按文字条件推导，未识别图片。请对照原图检查几何、方向和物体编号。'}
          </p>
          <button className="primary" onClick={() => show(true)}>
            <CircleCheck size={17} />
            确认条件并查看推导
          </button>
        </>
      )}
    </div>
  )
}
