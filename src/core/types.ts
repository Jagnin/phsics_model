/** Plain JSON, SI except angles in degrees and temperatures in °C. */
import type { FemModel, FemFrame } from './femTypes'
export type Domain =
  | 'fem'
  | 'spatial'
  | 'mechanism'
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
export type XYZ = [number, number, number]
export type Orientation = [number, number, number, number]
export type Probe = { local: XYZ; radius: number }
export interface Surface {
  body?: string
  thickness?: number
  id: string
  kind: 'plane' | 'sphere' | 'cylinder' | 'paraboloid' | 'torus' | 'mesh'
  vertices?: XYZ[]
  triangles?: XYZ[]
  origin: XYZ
  axis?: XYZ
  radius?: number
  majorRadius?: number
  inside?: boolean
}
export type Material3 = {
  law: 'linear' | 'hertz'
  stiffness: number
  damping: number
  maxCompression: number
}
export type Pair3 = {
  a: string
  b: string
  mu: number
  muStatic?: number
  restitution: number
  rollingResistance?: number
  material?: Material3
}
export type Joint3 = {
  id: string
  kind: 'ball' | 'hinge' | 'rod'
  a: string
  b?: string
  anchor?: XYZ
  localA?: XYZ
  localB?: XYZ
  axisA?: XYZ
  axisB?: XYZ
  length?: number
}
export type RopePoint = {
  body?: string
  local?: XYZ
  anchor?: XYZ
  radius?: number
  axis?: XYZ
  sense?: 1 | -1
}
export type Rope3 = { id: string; length: number; points: RopePoint[]; k?: number }
export type ConstraintImpulse = { id: string; body: string; point: XYZ; impulse: XYZ }
export type Actuation = {
  id: string
  time: number
  body: string
  push?: XYZ
  moment?: XYZ
  impulse?: XYZ
  angularImpulse?: XYZ
  local?: XYZ
}
export type Spring3 = {
  id: string
  a: string
  b?: string
  localA?: XYZ
  localB?: XYZ
  anchor?: XYZ
  k: number
  rest: number
}
export interface SpatialContact {
  pair: number
  point: XYZ
  normal: XYZ
  mode: 'slide' | 'stick' | 'roll' | 'impact' | 'smooth'
  force: XYZ
  impulse?: XYZ
  slip: number
  slipRate?: number
  compression?: number
  rollingTorque?: XYZ
}
export interface Body {
  solid?: 'sphere' | 'box' | 'cylinder' | 'polyhedron'
  vertices?: XYZ[]
  triangles?: XYZ[]
  center?: XYZ
  linear?: XYZ
  angular?: XYZ
  quaternion?: Orientation
  size?: XYZ
  height?: number
  principal?: XYZ
  push?: XYZ
  moment?: XYZ
  probes?: Probe[]
  motion?: 'path' | 'plane' | 'pin'
  track?: Segment[]
  support?: 'left' | 'right' | 'guide'
  exit?: 'fly' | 'straight' | 'repeat'
  shape?: 'disk' | 'ring' | 'sphere' | 'rod'
  inertia?: number
  rotation?: number
  spin?: number
  torque?: number
  rolling?: boolean
  offset?: number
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
  fx?: number
  fy?: number
  beltSpeed?: number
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
  /** Internal bilateral contact added by the event solver, never accepted as input. */
  weld?: boolean
  id?: string
  slack?: number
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
/** A contact pair is ordered along a common positive rail direction. separation = centre gap at contact. */
export interface Contact {
  stick?: boolean
  a: string
  b: string
  restitution: number
  separation?: number
}
export type Trigger =
  | { kind: 'time'; value: number }
  | {
      kind: 'x' | 'y' | 'speed' | 'distance' | 'displacement'
      body: string
      value: number
      direction?: -1 | 1
    }
  | { kind: 'stop'; body: string }
  | { kind: 'impact'; a: string; b: string }
export type Action =
  | {
      kind: 'set'
      body: string
      force?: number
      fx?: number
      fy?: number
      mu?: number
      muStatic?: number
      beltSpeed?: number
    }
  | { kind: 'cut'; link: string }
  | { kind: 'impulse'; body: string; impulse: number }
  | { kind: 'launch'; body: string }
  | { kind: 'turn'; body: string; angle: number; mu?: number; muStatic?: number }
  | { kind: 'bounce'; body: string; restitution: number }
  | { kind: 'end' }
export interface Rule {
  id: string
  after?: string
  when: Trigger
  actions: Action[]
}
export type Segment = { length: number; bend?: number; smooth?: boolean }
export type Term = { body: string; coefficient: number; angular?: boolean }
export type Coupling = {
  id: string
  kind: 'cable' | 'joint' | 'spring'
  terms: Term[]
  slack?: number
  k?: number
  extension?: number
}
export type Strike = {
  a: string
  b?: string
  wall?: { angle: number; distance: number }
  restitution: number
  friction?: number
  offsetA?: number
  offsetB?: number
  separation?: number
}
export interface Scene {
  fem?: FemModel
  joints?: Joint3[]
  ropes?: Rope3[]
  surfaces?: Surface[]
  pairs?: Pair3[]
  actuations?: Actuation[]
  springs?: Spring3[]
  couplings?: Coupling[]
  strikes?: Strike[]
  events?: Rule[]
  contacts?: Contact[]
  allowSlack?: boolean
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
  fz?: number
  at?: XYZ
  label: string
  fx: number
  fy: number
}
export interface State {
  z?: number
  vz?: number
  az?: number
  angular?: XYZ
  quaternion?: Orientation
  rotation?: number
  spin?: number
  tangent?: number
  released?: boolean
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
  ropePaths?: {
    id: string
    length: number
    segments: { a: XYZ; b: XYZ }[]
    arcs: { point: number; center: XYZ; axis: XYZ; radius: number; start: XYZ; end: XYZ; angle: number }[]
  }[]
  fem?: FemFrame
  spatialContacts?: SpatialContact[]
  constraintImpulses?: ConstraintImpulse[]
  phase?: number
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
export interface Stage {
  disabled?: string[]
  balance?: Step
  condition?: string
  ruleIds?: string[]
  equation?: string
  impulse?: number
  loss?: number
  kind?: 'initial' | 'rule' | 'impact' | 'loose' | 'taut' | 'landing' | 'sync' | 'press' | 'separate' | 'rest'
  start: number
  end: number
  label: string
  scene: Scene
  slack: string[]
  before?: Frame
  detail: string
}
export interface Solution {
  stages?: Stage[]
  frames: Frame[] // [] for static solutions
  metrics: Metric[] // primary answers first, keys match values where sampled
  steps: Step[]
  checks: Check[]
  notes?: string[]
}
