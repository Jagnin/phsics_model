export type Answer = { key: string; label: string; value?: number; unit?: string; tex?: string }
export type Working = { title: string; detail: string; tex?: string }
export interface OrbitDiagram {
  unit: string
  guides: { label: string; points: [number, number][] }[]
  paths: { label: string; points: [number, number][]; stops: { index: number; label: string }[] }[]
}
export interface ExamReport {
  diagram?: OrbitDiagram
  title: string
  conditions: string[]
  answers: Answer[]
  steps: Working[]
  missing: string[]
  checks: string[]
}
