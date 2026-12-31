/** Plain JSON, SI except angles in degrees and temperatures in °C. */
export type Domain =
  | 'field'
  | 'dynamics'
  | 'collision'
  | 'lever'
  | 'pulley'
  | 'fluid'
  | 'circular'
  | 'circuit'
  | 'optics'
  | 'thermal'
export interface Body {
  id: string
  kind?: 'rail' | 'free'
  mass?: number
  angle?: number
  charge?: number
  acceleration?: number
  speed?: number
  x?: number
  y?: number
  mu?: number
  muStatic?: number
  force?: number
  velocity?: number
  volume?: number
  area?: number
  radius?: number
  resistance?: number
  from?: string
  to?: string
  index?: number
  specificHeat?: number
  temperature?: number
}
export interface Link {
  kind: 'rope' | 'spring'
  a: string
  b?: string
  ratio?: 1 | -1
  k?: number
  extension?: number
  x?: number
  y?: number
}
export type Field = { kind: 'electric'; ex: number; ey: number } | { kind: 'magnetic'; bz: number }
export interface Scene {
  fields?: Field[]
  domain: Domain
  title: string
  question: string
  targets?: string[]
  gravity?: number
  duration?: number
  displacement?: number
  finalSpeed?: number
  bodies: Body[]
  links?: Link[]
  ground?: boolean
  restitution?: number
  strands?: number
  height?: number
  efficiency?: number
  density?: number
  depth?: number
  centralMass?: number
  voltage?: number
  angle?: number
  /** Optional declarations checked against the solver's canonical input units. */
  units?: Record<string, string>
}
export interface Force {
  label: string
  fx: number
  fy: number
}
export interface State {
  id: string
  x: number
  y: number
  vx: number
  vy: number
  ax: number
  ay: number
  forces: Force[]
}
export interface Frame {
  t: number
  bodies: State[]
  values: Record<string, number>
}
export interface Metric {
  key: string
  label: string
  symbol: string // plain Unicode
  unit: string
  value: number
}
export interface Step {
  title: string
  text: string
  formula?: string // LaTeX, no dollar signs
  time?: number // optional seconds to seek
}
export interface Check {
  label: string
  detail: string
}
export interface Solution {
  frames: Frame[] // [] for static solutions
  metrics: Metric[] // primary answers first, keys match values where sampled
  steps: Step[]
  checks: Check[]
  notes?: string[]
}
