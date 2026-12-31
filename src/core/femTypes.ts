import type { XYZ } from './types'

/** Components xx, yy, zz, xy, yz, zx. Shear strain is tensorial (γxy / 2). */
export type FemTensor = [number, number, number, number, number, number]
export type FemMaterial = {
  id: string
  young: number
  poisson: number
  /** Absent for a purely elastic solid. */
  yield?: number
  /** Slope of the yield stress with respect to accumulated plastic strain. */
  hardening?: number
}
export type FemElement = { nodes: [number, number, number, number]; material: string }
export type FemModel = {
  nodes: XYZ[]
  elements: FemElement[]
  materials: FemMaterial[]
  /** Index sets are zero-based. Prescribed displacement is zero if omitted. */
  constraints: { nodes: number[]; axes: string; displacement?: XYZ }[]
  /** force in N per selected node. traction in Pa per selected triangle. */
  loads?: { nodes: number[]; force: XYZ }[]
  tractions?: { faces: [number, number, number][]; traction: XYZ }[]
  history: { t: number; factor: number }[]
  steps?: number
}
export type FemResult = {
  stress: FemTensor
  strain: FemTensor
  plasticStrain: FemTensor
  mises: number
  eqPlastic: number
}
export type FemFrame = {
  displacements: XYZ[]
  forces: XYZ[]
  reactions: XYZ[]
  elements: FemResult[]
}
