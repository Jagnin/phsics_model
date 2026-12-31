export type Answer = { key: string; label: string; value?: number; unit?: string; tex?: string }
export type Working = { title: string; detail: string; tex?: string }
export interface ExamReport {
  title: string
  conditions: string[]
  answers: Answer[]
  steps: Working[]
  missing: string[]
  checks: string[]
}
