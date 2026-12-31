import { useState } from 'react'
import {
  ArrowUpRight,
  Atom,
  Blocks,
  ChevronRight,
  CircuitBoard,
  Eye,
  FlaskConical,
  Orbit,
  Search,
  ThermometerSun,
  Waves,
} from 'lucide-react'
import type { Scene } from './core/types'
import { examples } from './core/solve'
import { staged } from './core/stageSchema'
import { schemas } from './core/validate'

export type Loader = (scene: Scene, source: string) => void
const subjects = [
  '全部',
  '有限元',
  '空间绳路',
  '综合接触',
  '空间力学',
  '进阶力学',
  '多阶段',
  '力学',
  '电学',
  '光学',
  '热学',
]
const modules = [
  {
    name: '力学',
    icon: Orbit,
    domains: ['dynamics', 'spatial', 'fem', 'mechanism', 'collision', 'circular', 'lever', 'pulley', 'fluid'],
    available:
      '网格与凸多面体接触、不同厚度网格互撞、三维小应变有限元、弹塑性卸载与应力分布、球端局部压缩与回弹、滚阻、有限半径轮槽、弹性绳与关节、空间刚体转动、多点粗糙冲击、滑动与滚动切换、平面、球面、圆柱面、环面与旋转抛物面接触。分段曲轨与脱离、非匀速圆周、动滑轮与惯性卷筒、剪绳与绷紧、弹簧、传送带、连续碰撞、冲量、抛体、功与能量、动量、引力圆轨道、杠杆、压强与浮沉',
    todo: '零厚度双面网格间互撞、大变形与断裂、带惯量或打滑的三维绕线、椭圆轨道',
  },
  {
    name: '电学与磁学',
    icon: CircuitBoard,
    domains: ['circuit', 'field'],
    available: '理想直流电源、纯电阻网络、欧姆定律、电功率与电能、匀强电磁场中带电粒子的平面运动',
    todo: '非均匀场、电磁感应、交流电与非线性元件',
  },
  {
    name: '光学',
    icon: Eye,
    domains: ['optics'],
    available: '平面界面的反射、折射、临界角与全反射',
    todo: '透镜成像、光的干涉与衍射',
  },
  {
    name: '热学',
    icon: ThermometerSun,
    domains: ['thermal'],
    available: '无相变绝热混合、比热容、热传递与热平衡',
    todo: '物态变化、气体状态、内能变化与热力学过程',
  },
  {
    name: '声学与振动',
    icon: Waves,
    domains: ['dynamics'],
    available: '理想弹簧振子（使用力学模型）',
    todo: '声音传播、振动相位分析、机械波与干涉',
  },
  { name: '原子与近代物理', icon: Atom, domains: [], available: '', todo: '光电效应、原子结构、核反应' },
  {
    name: '实验探究',
    icon: FlaskConical,
    domains: [],
    available: '',
    todo: '常见仪器、实验操作、真实数据采集、图像拟合和误差分析',
  },
] as const
export function Knowledge({ load }: { load: Loader }) {
  return (
    <div className="knowledge">
      <p className="explain">
        按初高中课程整理。标为可用的范围有可核验的结构化模型和测试。文字识别覆盖其中一部分，AI
        接口需另行配置。
      </p>
      {modules.map(({ name, icon: Icon, domains, available, todo }) => (
        <section key={name}>
          <h3>
            <Icon size={19} />
            {name}
            <small>{available ? '部分可用' : '尚未支持'}</small>
          </h3>
          {available && (
            <>
              <p>{available}</p>
              <div className="tags">
                {domains.map((d) => (
                  <button
                    key={d}
                    onClick={() =>
                      load(
                        examples.find(
                          (e) => e.domain === d && (name !== '声学与振动' || e.title.includes('双滑块')),
                        )!,
                        '离线示例',
                      )
                    }
                  >
                    {name === '声学与振动' ? '双滑块振动' : schemas[d].title}
                    <ArrowUpRight size={13} />
                  </button>
                ))}
              </div>
            </>
          )}
          <p className="muted">待实现 · {todo}</p>
        </section>
      ))}
    </div>
  )
}
export function Library({
  load,
  items = examples,
  history = false,
}: {
  load: Loader
  items?: Scene[]
  history?: boolean
}) {
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('全部')
  const filtered = items.filter(
    (s) =>
      (group === '全部' ||
        schemas[s.domain].subject === group ||
        (group === '有限元' && s.domain === 'fem') ||
        (group === '空间绳路' && !!s.ropes?.length) ||
        (group === '综合接触' &&
          s.domain === 'spatial' &&
          (s.ropes?.length ||
            s.joints?.length ||
            s.surfaces?.some((r) => r.kind === 'mesh') ||
            s.bodies.some((b) => b.solid === 'polyhedron') ||
            s.pairs?.some((p) => p.material || p.rollingResistance))) ||
        (group === '空间力学' && s.domain === 'spatial') ||
        (group === '进阶力学' && s.domain === 'mechanism') ||
        (group === '多阶段' && s.domain === 'dynamics' && staged(s))) &&
      (s.title + s.question + schemas[s.domain].title).includes(q.trim()),
  )
  return (
    <>
      {history ? (
        <p className="explain">仅记录本次页面内打开的原始模型，刷新或关闭页面即清除。</p>
      ) : (
        <>
          <label className="search">
            <Search size={18} />
            <input placeholder="搜索模型、条件或知识点" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <div className="tags">
            {subjects.map((s) => (
              <button className={s === group ? 'active' : ''} key={s} onClick={() => setGroup(s)}>
                {s}
              </button>
            ))}
          </div>
          <p className="muted">{filtered.length} 个离线示例 · 参数可调，答案由求解器实时计算</p>
        </>
      )}
      <div className="library">
        {filtered.map((s, i) => (
          <button key={i} onClick={() => load(s, history ? '最近打开' : '离线示例')}>
            <div className={'lib-icon ' + s.domain}>
              {s.domain === 'optics' ? (
                <Eye />
              ) : s.domain === 'thermal' ? (
                <ThermometerSun />
              ) : s.domain === 'circuit' ? (
                <CircuitBoard />
              ) : s.domain === 'circular' ? (
                <Orbit />
              ) : (
                <Blocks />
              )}
            </div>
            <div>
              <h3>{s.title}</h3>
              <p>{s.question}</p>
            </div>
            <ChevronRight size={17} />
          </button>
        ))}
        {!filtered.length && <p>没有符合条件的模型。</p>}
      </div>
    </>
  )
}
