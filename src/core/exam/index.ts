import { parseTriangleField } from './triangleField'
import { parseSlidingSpring } from './slidingSpring'
import { parseLayers } from './layers'
import { parseVelocityLoop } from './velocityLoop'
import { parseSector } from './sector'
import { parseSpringChain } from './springChain'
import { parseRegions } from './regions'
import { parseBoard } from './parseBoard'
import { parseWallReturn } from './wallReturn'
import { parseTransfer } from './transfer'
import { parseResonance } from './resonance'
import { parseOscillation } from './oscillation'
import { guard } from '../modBase'
import type { ExamReport } from './types'

/** A symbolic answer or a limiting sum has no time cursor. Never fabricate a Scene for it. */
export function derive(text: string): ExamReport | null {
  guard(text.length <= 4000, '请控制在 4000 字以内。')
  const r =
    parseSlidingSpring(text) ??
    parseWallReturn(text) ??
    parseBoard(text) ??
    parseTransfer(text) ??
    parseOscillation(text) ??
    parseTriangleField(text) ??
    parseLayers(text) ??
    parseResonance(text) ??
    parseSpringChain(text) ??
    parseVelocityLoop(text) ??
    parseSector(text) ??
    parseRegions(text)
  if (!r) return null
  guard(
    r.answers.length && r.steps.length && r.conditions.length && r.checks.length,
    '推导不完整，请核对已知条件和所求量。',
  )
  const keys = new Set<string>()
  for (const a of r.answers) {
    guard(
      a.label && !keys.has(a.key) && (a.value === undefined ? !!a.tex : Number.isFinite(a.value)),
      '读数重复或无效，请拆开各问。',
    )
    keys.add(a.key)
  }
  return r
}
