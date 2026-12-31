import { quantities } from './core/validate'
import { vec, xyz, surfaceDistance } from './core/spatialGeometry'
import type { Scene } from './core/types'

export type Field = {
  label: string
  symbol: string
  unit: string
  path: string
  value: number
  min: number
  max: number
  step: number
  factor: number
}
const ranges: Record<string, [number, number, number]> = {
  torque: [-20, 20, 0.1],
  spin: [-30, 30, 0.1],
  rotation: [-180, 180, 1],
  offset: [-2, 2, 0.01],
  bend: [-360, 360, 1],
  length: [0.01, 10, 0.01],
  mass: [0.1, 10, 0.1],
  angle: [0, 89, 1],
  mu: [0, 1, 0.01],
  friction: [0, 1, 0.01],
  muStatic: [0, 1, 0.01],
  gravity: [1, 20, 0.1],
  duration: [0.1, 8, 0.1],
  speed: [0, 20, 0.1],
  velocity: [-10, 10, 0.1],
  voltage: [0, 36, 0.1],
  resistance: [0.1, 30, 0.1],
  index: [1, 2.5, 0.01],
  temperature: [-20, 120, 1],
  efficiency: [0.01, 1, 0.01],
  strands: [1, 10, 1],
  restitution: [0, 1, 0.01],
  force: [-50, 50, 0.5],
  fx: [-50, 50, 0.1],
  fy: [-50, 50, 0.1],
  beltSpeed: [-10, 10, 0.1],
  impulse: [-20, 20, 0.1],
  slack: [0, 5, 0.05],
  separation: [0, 5, 0.05],
  k: [1, 50, 0.1],
  extension: [-1, 1, 0.01],
  density: [1, 2000, 1],
  specificHeat: [1, 5000, 1],
  acceleration: [-10, 10, 0.1],
}
export function fields(scene: Scene, base: Scene) {
  const list: Field[] = []
  if (scene.domain === 'fem') {
    const f = scene.fem!,
      ref = base.fem!
    const add = (
      path: string,
      label: string,
      symbol: string,
      unit: string,
      n: number,
      original: number,
      factor = 1,
      signed = false,
    ) => {
      const magnitude = Math.abs(original / factor) || 1
      const step = 10 ** Math.floor(Math.log10(magnitude) - 2)
      list.push({
        path: 'fem.' + path,
        label,
        symbol,
        unit,
        value: n / factor,
        factor,
        min: signed ? -2 * magnitude : 0,
        max: 2 * magnitude,
        step,
      })
    }
    f.history.forEach((p, i) => {
      if (i)
        add(
          'history.' + i + '.factor',
          p.t + ' s · 加载系数',
          'λ',
          '',
          p.factor,
          ref.history[i].factor,
          1,
          true,
        )
    })
    f.materials.forEach((m, i) => {
      for (const k of ['young', 'yield', 'hardening', 'poisson'] as const) {
        if (m[k] === undefined) continue
        const [label, symbol] = quantities[k]
        add(
          'materials.' + i + '.' + k,
          m.id + ' · ' + label,
          symbol,
          k === 'poisson' ? '' : k === 'yield' ? 'MPa' : 'GPa',
          m[k]!,
          ref.materials[i][k]!,
          k === 'poisson' ? 1 : k === 'yield' ? 1e6 : 1e9,
        )
        const field = list.at(-1)!
        if (k === 'poisson') Object.assign(field, { min: -0.95, max: 0.49, step: 0.01 })
        else if (k !== 'hardening') field.min = field.step
      }
    })
    for (const name of ['loads', 'tractions', 'constraints'] as const) {
      const key = name === 'loads' ? 'force' : name === 'tractions' ? 'traction' : 'displacement'
      const label = name === 'loads' ? '节点力' : name === 'tractions' ? '面牵引' : '指定位移'
      f[name]?.forEach((p, i) => {
        const v = (p as unknown as Record<string, number[]>)[key],
          initial = (ref[name]![i] as unknown as Record<string, number[]>)[key]
        v?.forEach((n, k) => {
          if (initial[k] === 0 && key === 'displacement') return
          add(
            name + '.' + i + '.' + key + '.' + k,
            label + (i + 1) + ' · ' + 'XYZ'[k],
            quantities[key][1],
            name === 'loads' ? 'N' : name === 'tractions' ? 'MPa' : 'mm',
            n,
            initial[k],
            name === 'loads' ? 1 : name === 'tractions' ? 1e6 : 0.001,
            true,
          )
        })
      })
    }
    return list
  }
  function read(item: object, initial: object, prefix: string, tag: string) {
    const original = initial as Record<string, number>
    for (const [key, raw] of Object.entries(item)) {
      const q = quantities[key]
      if (
        scene.domain === 'spatial' &&
        q &&
        Array.isArray(raw) &&
        raw.length === 3 &&
        raw.every(Number.isFinite)
      ) {
        const [label, symbol, unit] = q
        const pos = key === 'size' || key === 'principal'
        const origin = (initial as Record<string, number[]>)[key]
        raw.forEach((v: number, k: number) => {
          const abs = Math.abs(origin[k])
          const reach = Math.max(
            abs * 2,
            key === 'size' ? 2 : key === 'principal' ? 1 : key === 'angular' ? 30 : 10,
          )
          const step = abs > 0 && abs < 0.1 ? 10 ** Math.floor(Math.log10(abs) - 1) : pos ? 0.01 : 0.05
          list.push({
            label: tag + label + ' ' + 'xyz'[k],
            symbol: symbol + 'xyz'[k],
            unit,
            path: prefix + key + '.' + k,
            value: v,
            min: pos ? Math.min(step, abs) : -reach,
            max: reach,
            step,
            factor: 1,
          })
        })
        continue
      }
      if (typeof raw !== 'number' || !q || key === 'ratio') continue
      if (
        'material' in item &&
        item.material &&
        ['restitution', 'muStatic', 'rollingResistance'].includes(key)
      )
        continue
      if (key === 'restitution' && 'stick' in item && item.stick) continue
      const linked = !!scene.links?.length,
        rail = 'kind' in item && item.kind === 'rail'
      if (linked && !prefix.startsWith('events.') && ['angle', 'x', 'y'].includes(key)) continue
      if (key === 'angle' && (scene.displacement !== undefined || scene.finalSpeed !== undefined)) continue
      if (key === 'duration' && scene.ground && scene.domain !== 'mechanism') continue
      if (key === 'spin' && 'rolling' in item && item.rolling) continue
      let [label, symbol, unit] = q
      if (key === 'stiffness' && 'law' in item && item.law === 'hertz') unit = 'N/m¹·⁵'
      if (key === 'length' && prefix.startsWith('ropes.')) label = 'k' in item ? '绳原长' : '绳长'
      if (key === 'k' && prefix.startsWith('ropes.')) label = '绳劲度系数'
      if (scene.domain === 'spatial' && key === 'height') label = '圆柱高度'
      if (key === 'angle') label = rail ? '斜面倾角' : scene.domain === 'optics' ? '入射角' : '发射角'
      if (key === 'angle' && prefix.startsWith('events.')) label = '转轨角度'
      if (key === 'speed' && rail) label = '初速度'
      if (scene.domain === 'mechanism') {
        if (key === 'angle') label = '方向角'
        if (key === 'radius' && 'shape' in item && item.shape === 'rod') label = '杆半长'
        if (key === 'speed') label = '初速度'
      }
      if (key === 'x' && scene.domain === 'lever') label = '有向力臂'
      const factor = key === 'angle' && rail && original[key] < 0 ? -1 : 1
      const value = raw * factor
      const start = original[key] * factor
      const power = 10 ** Math.floor(Math.log10(Math.abs(start) || 1))
      let [min, max, step] = ranges[key] ?? [
        start < 0 ? start * 2 : 0,
        Math.max(1, Math.abs(start) / power) * power * 2,
        power / 100,
      ]
      if (key === 'angle' && !rail && scene.domain !== 'optics') min = -90
      if (scene.domain === 'spatial' && key === 'gravity') min = 0
      if (['stiffness', 'maxCompression'].includes(key)) min = step
      if (key === 'k' && prefix.startsWith('ropes.')) {
        min = Math.min(step, start / 10)
        max = Math.max(200, start * 2)
      }
      if (key === 'thickness') {
        min = Math.max(1e-5, step)
        max = Math.min(100, max)
      }
      if (key === 'rollingResistance' && !start) {
        max = 0.05
        step = 0.0001
      }
      if (scene.domain === 'spatial' && key === 'radius') {
        min = 0.001
        step = Math.min(0.005, start / 10)
      }
      if (key === 'velocity' && scene.domain === 'circular') min = 0.1
      if (key === 'speed' && rail) min = -10
      if (scene.domain === 'mechanism' && key === 'angle') {
        min = -180
        max = 180
      }
      if (key === 'speed' && 'motion' in item && item.motion === 'path') min = -20
      if (['ex', 'ey', 'bz', 'charge'].includes(key)) {
        min = -max
        step = power / 100
      }
      if (Math.abs(start) > max || (Math.abs(start) < step && start !== 0)) {
        if (min < 0) min = -2 * Math.abs(start)
        else if (min > 0) min = power / 100
        step = power / 100
        max = 2 * Math.abs(start)
      }
      if (key === 'mass' && start < 0.1) {
        min = power / 100
        max = start * 3
        step = power / 100
      }
      if (key === 'angle' && rail) max = 'mu' in item && item.mu ? 89 : 90
      const path = prefix + key
      list.push({
        label: tag + label,
        path,
        value,
        min: Math.min(min, start),
        max: Math.max(max, start),
        step,
        factor,
        unit: unit === '1' ? '' : unit,
        symbol,
      })
    }
  }
  scene.bodies.forEach((b, i) =>
    read(b, base.bodies[i], 'bodies.' + i + '.', scene.bodies.length > 1 ? b.id + ' · ' : ''),
  )
  scene.links?.forEach((b, i) => read(b, base.links![i], 'links.' + i + '.', ''))
  scene.fields?.forEach((b, i) => read(b, base.fields![i], 'fields.' + i + '.', ''))
  scene.bodies.forEach((b, i) =>
    b.track?.forEach((s, j) =>
      read(s, base.bodies[i].track![j], 'bodies.' + i + '.track.' + j + '.', b.id + ' 段 ' + (j + 1) + ' · '),
    ),
  )
  scene.couplings?.forEach((l, i) => read(l, base.couplings![i], 'couplings.' + i + '.', l.id + ' · '))
  scene.strikes?.forEach((c, i) =>
    read(c, base.strikes![i], 'strikes.' + i + '.', c.a + '–' + (c.b ?? '挡板') + ' · '),
  )
  scene.contacts?.forEach((b, i) =>
    read(b, base.contacts![i], 'contacts.' + i + '.', b.a + '–' + b.b + ' · '),
  )
  scene.events?.forEach((rule, i) => {
    const prefix = 'events.' + i + '.',
      tag = rule.id + ' · ',
      g = rule.when
    if ('value' in g) {
      const descriptor = {
        time: [rule.after ? '间隔' : '触发时刻', 't', 's'],
        speed: ['触发速度', 'v', 'm/s'],
        x: ['触发横坐标', 'x', 'm'],
        y: ['触发高度', 'y', 'm'],
        distance: ['触发路程', 'ℓ', 'm'],
        displacement: ['触发位移', 's', 'm'],
      }[g.kind]
      const [label, symbol, unit] = descriptor
      const bound = Math.max(5, Math.abs((base.events![i].when as { value: number }).value) * 2)
      list.push({
        path: prefix + 'when.value',
        value: g.value,
        label: tag + label,
        symbol,
        unit,
        min: g.kind === 'time' ? 0.001 : g.kind === 'distance' ? 0 : -bound,
        max: bound,
        step: g.kind === 'time' ? 0.001 : 0.01,
        factor: 1,
      })
    }
    rule.actions.forEach((a, j) => read(a, base.events![i].actions[j], prefix + 'actions.' + j + '.', tag))
  })
  read(scene, base, '', '')
  if (scene.domain === 'spatial') {
    scene.pairs?.forEach((p, i) => {
      const label = p.a + '–' + p.b + ' · ',
        path = 'pairs.' + i + '.'
      read(p, base.pairs![i], path, label)
      if (p.material) read(p.material, base.pairs![i].material!, path + 'material.', label)
    })
    scene.ropes?.forEach((r, i) => {
      read(r, base.ropes![i], 'ropes.' + i + '.', r.id + ' · ')
      r.points.forEach((p, j) => {
        if (p.radius !== undefined)
          read(
            { radius: p.radius },
            base.ropes![i].points[j],
            'ropes.' + i + '.points.' + j + '.',
            r.id + ' · 槽轮 ' + (j + 1) + ' ',
          )
      })
    })
    scene.surfaces?.forEach((s, i) => read(s, base.surfaces![i], 'surfaces.' + i + '.', s.id + ' · '))
    scene.springs?.forEach((s, i) => read(s, base.springs![i], 'springs.' + i + '.', s.id + ' · '))
    scene.actuations?.forEach((a, i) => read(a, base.actuations![i], 'actuations.' + i + '.', a.id + ' · '))
    const priority = (f: Field) => {
      const origin = Number(
        f.path.split('.').reduce((o, key) => (o as Record<string, unknown>)[key], base as unknown),
      )
      if (/\.(thickness|stiffness|damping|rollingResistance)$/.test(f.path) || f.path.startsWith('ropes.'))
        return -1
      if (f.path.endsWith('.mu')) return 0
      if (/\.(linear|angular|push|moment|impulse|angularImpulse)\./.test(f.path) && origin) return 1
      if (/\.(mass|time|restitution|k)$/.test(f.path)) return 2
      return 3
    }
    list.sort((a, b) => priority(a) - priority(b))
  }
  return list
}
export function patch(scene: Scene, field: Field, value: number) {
  const next = structuredClone(scene)
  const keys = field.path.split('.')
  let node = next as unknown as Record<string, unknown>
  for (const key of keys.slice(0, -1)) node = node[key] as Record<string, unknown>
  node[keys.at(-1)!] = Number((value * field.factor).toPrecision(12))
  if (scene.domain === 'spatial') {
    if (keys[0] === 'pairs' && keys[2] === 'mu') {
      const p = scene.pairs![+keys[1]],
        updated = next.pairs![+keys[1]]
      if (p.muStatic === p.mu) updated.muStatic = updated.mu
    }
    if (keys[0] === 'bodies' && keys[2] === 'radius') {
      const b = scene.bodies[+keys[1]],
        c = next.bodies[+keys[1]]
      const pairs = scene.pairs?.filter((p) => p.a === b.id || p.b === b.id)
      const surface = scene.surfaces?.find((s) => s.id === pairs?.[0]?.b)
      if (b.solid === 'sphere' && !b.probes && surface && !surface.body && pairs?.length === 1) {
        const p = vec(b.center),
          d = surfaceDistance(surface, p, vec())
        if (Math.abs(d.gap - b.radius!) < 1e-9) c.center = xyz(p.addScaledVector(d.n, c.radius! - b.radius!))
      }
    }
  }
  if (scene.domain === 'mechanism' && keys[0] === 'bodies') {
    const b = next.bodies[+keys[1]],
      old = scene.bodies[+keys[1]]
    if (b.rolling) delete b.spin
    if (keys[2] === 'radius' && old.radius) {
      for (const l of next.couplings ?? [])
        for (const term of l.terms)
          if (term.body === b.id && term.angular && Math.abs(Math.abs(term.coefficient) - old.radius) < 1e-10)
            term.coefficient = Math.sign(term.coefficient) * b.radius!
    }
  }
  if (keys[2] === 'speed' && next.links?.length) {
    const pending = [next.bodies[+keys[1]]]
    const visited = new Set<string>()
    while (pending.length) {
      const b = pending.pop()!
      if (visited.has(b.id)) continue
      visited.add(b.id)
      for (const l of next.links) {
        if (l.kind !== 'rope' || l.slack || (l.a !== b.id && l.b !== b.id)) continue
        const other = next.bodies.find((a) => a.id === (l.a === b.id ? l.b : l.a))
        if (other && !visited.has(other.id)) {
          other.speed = b.speed! * (l.ratio ?? 1)
          pending.push(other)
        }
      }
    }
  }
  return next
}
