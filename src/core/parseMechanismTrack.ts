import type { Body, Segment } from './types'
import type { Reading } from './parseQuantities'
import { requireKnown } from './parseActors'

export const arcWords = /圆弧|弧形|弧线|圆形轨道|圆轨道|圆环轨道|圆管道|圆形导轨|圆形管道|圆形滑道|圆形轨迹/
export const rollWords = /纯滚动|无滑动滚动|无滑动地滚|滚动不打滑|滚动无滑动|滚动而不滑/
export const smoothWords = /光滑|无摩擦|忽略摩擦|不计摩擦/

export function localWords(reading: Reading) {
  return reading.before.split(/[,;。]/).at(-1)! + reading.after.split(/[,;。]/)[0]
}

export function ccw(value: number, words: string, name: string) {
  const positive = /逆时针|逆钟向/.test(words)
  const negative = /顺时针|顺钟向/.test(words)
  if ((positive && negative) || (positive && value < 0)) throw new Error(name + '的方向和符号矛盾。')
  return negative ? -Math.abs(value) : value
}

function flatDirection(words: string) {
  const right = /向右|朝右|往右|沿x正|正x|沿正方向/.test(words)
  const left = /向左|朝左|往左|沿x负|负x|沿负方向/.test(words)
  const up = /向上|朝上|沿y正|正y/.test(words)
  const down = /向下|朝下|沿y负|负y/.test(words)
  if ([right, left, up, down].filter(Boolean).length > 1)
    throw new Error('初始方向不唯一，请用从水平向右逆时针量起的角度表示。')
  return right ? 0 : left ? 180 : up ? 90 : down ? -90 : undefined
}

export function launchAngle(text: string, speed: number, a?: Reading) {
  if (a) {
    if (/与竖直|与y轴|法线|法向|偏角/.test(text)) throw new Error('请以水平向右为零度标明速度方向角。')
    if (!/方向|初速|发射|仰角|俯角|水平|夹角|速度角|抛出/.test(localWords(a)))
      throw new Error('请确认该角度表示初速度的方向角。')
    const value = /俯角|斜向下|向右下/.test(text) ? -Math.abs(a.value) : ccw(a.value, localWords(a), '方向角')
    if (/向左|朝左/.test(text)) throw new Error('斜向左的速度请直接给出从水平向右逆时针量起的角度。')
    return value
  }
  return speed === 0 ? 0 : requireKnown(flatDirection(text), '初速度方向，如“向右”或“方向角30°”')
}

function tangent(text: string, initial?: Reading) {
  if (initial) {
    if (!/切线|切向|切角|起点角|初始方向|初始角|轨道角|起始角/.test(localWords(initial)))
      throw new Error('请将起点切线角与每段圆弧的转角分别注明。')
    return ccw(initial.value, localWords(initial), '初始切线角')
  }
  const start = text.split(/(?:随后|接着|然后|再接|末端|转过|弯曲|转角|后接)/)[0]
  return requireKnown(flatDirection(start), '轨道起点切线方向，例如“水平向右”或“起点切线角−30°”')
}

/** Compile lengths and signed turns in reading order. The solver always follows the
 * centre of mass. A wheel radius is never added to an unlabelled rail radius. */
function geometry(text: string, readings: Reading[], rolling: boolean) {
  const segments: Segment[] = []
  let angle: Reading | undefined
  for (let i = 0; i < readings.length; i++) {
    const r = readings[i]
    if (r.dim === 'angle') {
      if (angle || segments.length) throw new Error('每段圆弧请按半径、转角的顺序描述。')
      angle = r
      continue
    }
    const label = r.before.split(/[;。]/).at(-1)!.slice(-14)
    if (/直(?:线|轨)(?:段|道)?(?:的)?(?:长度|长)$/.test(label)) {
      if (!(r.value > 0)) throw new Error('直线段长度应为正数。')
      segments.push({ length: r.value, bend: 0 })
      continue
    }
    if (!/半径$/.test(label) || !(r.value > 0)) throw new Error('请区分直线段长度与圆弧半径，均用正数表示。')
    if (rolling && !/质心|中心轨迹/.test(label))
      throw new Error('纯滚动的圆弧须给质心轨迹半径，另用“轮半径”标出刚体半径。')
    let bend: number
    const next = readings[i + 1]
    if (next?.dim === 'angle') {
      if (!/转角|转过|转弯|转向|圆心角|弯曲|偏转|弧度角/.test(localWords(next)))
        throw new Error('请在圆弧半径后写明转角和方向。')
      const words = next.before.slice(-Math.max(1, next.start - r.end)) + next.after.split(/[,;。]/)[0]
      if (!/顺时针|逆时针|转角|带符号/.test(words) && next.value > 0)
        throw new Error('圆心角不能确定弯向，请注明逆时针或顺时针。')
      bend = ccw(next.value, words, '转角')
      i++
    } else {
      if (segments.length || next || !/整圆|一整圈|闭合|完整圆|半圆|四分之一圆/.test(text))
        throw new Error('请在每个圆弧半径后给出带方向的转角，例如“逆时针转过90°”。')
      const size = /半圆/.test(text) ? 180 : /四分之一圆/.test(text) ? 90 : 360
      if (/顺时针|逆时针/.test(text)) bend = ccw(size, text, '转向')
      else {
        const direction = tangent(text, angle)
        if (!/最低点|最高点/.test(text) || Math.abs(Math.sin((direction * Math.PI) / 180)) > 1e-10)
          throw new Error('请明确圆轨道绕行方向。')
        bend = size * (/最低点/.test(text) ? 1 : -1) * Math.sign(Math.cos((direction * Math.PI) / 180))
      }
    }
    if (bend === 0 || Math.abs(bend) > 360) throw new Error('单段圆弧的转角大小须大于0°且不超过360°。')
    segments.push({ length: (r.value * Math.abs(bend) * Math.PI) / 180, bend })
  }
  const bends = segments.map((s) => s.bend || 0).filter(Boolean)
  if (!bends.length) throw new Error('请给出圆弧半径及有向转角。')
  const inward = /内侧|内壁|内轨/.test(text),
    outward = /外侧|外壁|外轨/.test(text)
  const guide = /双向|双侧|双边约束|套在|管道|管内|封闭槽|穿在/.test(text)
  const left = /左侧支撑|左侧支持|支撑面在左/.test(text)
  const right = /右侧支撑|右侧支持|支撑面在右/.test(text)
  if ([inward, outward, guide, left, right].filter(Boolean).length !== 1)
    throw new Error('请明确轨道为双向约束、圆弧内侧或外侧，或指明切线左侧或右侧支撑。')
  if ((inward || outward) && bends.some((b) => b * bends[0] < 0))
    throw new Error('变向圆弧请明确同一侧支撑或双向约束。')
  const support = guide
    ? 'guide'
    : left || (inward && bends[0] > 0) || (outward && bends[0] < 0)
      ? 'left'
      : 'right'
  const full = segments.length === 1 && Math.abs(bends[0]) === 360
  const fly = /飞出|末端抛出|沿切线抛出/.test(text)
  if ((full && fly) || (/闭合|循环/.test(text) && !full))
    throw new Error('闭合圆轨道需单段整圆且不能同时指定末端飞出。')
  if (!full && !fly && !/末端接直|切线延伸|继续直线|直线延伸|沿切线继续|接直轨|接直线/.test(text))
    throw new Error('请注明有限轨道末端接直线还是沿切线飞出。')
  const result: Partial<Body> = {
    track: segments,
    angle: tangent(text, angle),
    support,
    exit: full ? 'repeat' : fly ? 'fly' : 'straight',
  }
  return result
}

export function makePath(
  text: string,
  speed: number,
  readings: Reading[],
  rolling: boolean,
  smooth: boolean,
): Partial<Body> {
  if (!rolling && !smooth) throw new Error('请说明轨道光滑，或给出纯滚动约束。')
  if (rolling && /打滑后|滑动摩擦|滚滑/.test(text)) throw new Error('纯滚动要求全过程不打滑。')
  if (arcWords.test(text)) return geometry(text, readings, rolling)
  if (readings.length > 1 || readings.some((r) => r.dim !== 'angle'))
    throw new Error('直轨请只给轨道倾角，不要混入其他长度或角度。')
  if (/斜面|斜坡|坡道/.test(text)) {
    const tilt = requireKnown(readings[0]?.value, '斜面倾角')
    if (!(tilt > 0 && tilt < 90)) throw new Error('斜面倾角须介于0°与90°之间。')
    const up = /上坡|上行|向上|滚上|上滚|上滑(?!块)|右端高/.test(text)
    const down = /下坡|下行|向下|滚下|下滚|下滑|右端低/.test(text)
    if ((up && down) || (speed !== 0 && !up && !down) || /向左/.test(text))
      throw new Error('请明确物体沿坡向上或向下初动。')
    return { angle: up ? tilt : -tilt, support: 'left' }
  }
  if (!/水平|平地|桌面|地面/.test(text) || readings.length) throw new Error('请明确水平直线或给出斜面倾角。')
  if (/向左|朝左/.test(text)) throw new Error('水平轨道请采用向右为正的有向初速度。')
  return { angle: 0, support: 'left' }
}
