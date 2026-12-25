import { along, distance, rad, route, type Geo, type Airport, type Network, type Plan } from './route.ts'

import type { Aircraft } from './fleet.ts'
import { fly } from './flight.ts'
import type { Runways } from './runways.ts'
import type { Procedures } from './procedures.ts'
export { fleet, type Aircraft } from './fleet.ts'
export const eligible = (a: Airport, aircraft: Aircraft) =>
  a.size < 2 && a.scheduled && a.runway >= aircraft.runway

// A nearest-neighbor search on unit vectors works across the date line and poles.
// Chord distance and great-circle distance order points identically.
function vector(p: Geo) {
  const r = Math.cos(p.lat * rad)
  return [r * Math.cos(p.lon * rad), r * Math.sin(p.lon * rad), Math.sin(p.lat * rad)]
}
type Entry = { xyz: number[]; airport: Airport }
type Tree = Entry & { axis: number; left?: Tree; right?: Tree }
function build(entries: Entry[], axis = 0): Tree | undefined {
  if (!entries.length) return
  entries.sort((a, b) => a.xyz[axis] - b.xyz[axis])
  const mid = entries.length >> 1,
    next = (axis + 1) % 3
  return {
    ...entries[mid],
    axis,
    left: build(entries.slice(0, mid), next),
    right: build(entries.slice(mid + 1), next),
  }
}

export function diversionModel(airports: Airport[], aircraft: Aircraft, limit: number) {
  const root = build(
    airports.filter((a) => eligible(a, aircraft)).map((airport) => ({ airport, xyz: vector(airport) })),
  )
  if (!root) throw new Error('No candidate diversion airports in the catalog.')
  const radius = (aircraft.diversion * limit) / 60
  function nearest(p: Geo) {
    const xyz = vector(p)
    let best = Infinity,
      airport = root!.airport
    function visit(t?: Tree) {
      if (!t) return
      const delta = xyz[t.axis] - t.xyz[t.axis]
      const d = (xyz[0] - t.xyz[0]) ** 2 + (xyz[1] - t.xyz[1]) ** 2 + (xyz[2] - t.xyz[2]) ** 2
      if (d < best) {
        best = d
        airport = t.airport
      }
      visit(delta < 0 ? t.left : t.right)
      if (delta * delta < best) visit(delta < 0 ? t.right : t.left)
    }
    visit(root)
    return { airport, nm: distance(p, airport) }
  }
  function allows(a: Geo, b: Geo) {
    const length = distance(a, b)
    const center = nearest(along(a, b, 0.5)).nm
    // A single airport covering the midpoint with half a leg to spare covers it all.
    if (center + length / 2 <= radius) return true
    if (center > radius) return false
    const count = sampleCount(length)
    for (let i = 0; i <= count; i++) if (nearest(along(a, b, i / count)).nm > radius) return false
    return true
  }
  return { nearest, allows, radius }
}

// Even subdivisions include the midpoint and space samples no more than 5 NM apart.
const sampleCount = (length: number) => Math.max(2, 2 * Math.ceil(length / 10))
type Model = ReturnType<typeof diversionModel>
function assess(plan: Plan, model: Model) {
  let peak = { point: plan.stops[0] as Geo, ...model.nearest(plan.stops[0]) }
  const gaps: { start: number; end: number }[] = []
  const candidates = new Set<Airport>()
  let previous = 0,
    uncovered = false
  for (let i = 1; i < plan.stops.length; i++) {
    const a = plan.stops[i - 1],
      b = plan.stops[i],
      length = b.nm - a.nm,
      count = sampleCount(length)
    for (let j = i === 1 ? 0 : 1; j <= count; j++) {
      const point = along(a, b, j / count)
      const near = model.nearest(point)
      const nm = a.nm + (length * j) / count
      candidates.add(near.airport)
      if (near.nm > peak.nm) peak = { point, ...near }
      if (near.nm > model.radius) {
        if (!uncovered) gaps.push({ start: previous, end: nm })
        gaps.at(-1)!.end = nm
        uncovered = true
      } else if (uncovered) {
        gaps.at(-1)!.end = nm
        uncovered = false
      }
      previous = nm
    }
  }
  return { peak, gaps, candidates }
}

export type Ground = { runways: Runways; procedures: Procedures }
const bare: Ground = { runways: new Map(), procedures: new Map() }
export function simulate(
  network: Network,
  airports: Airport[],
  from: Airport,
  to: Airport,
  aircraft: Aircraft,
  limit: number,
  ground = bare,
) {
  const model = diversionModel(airports, aircraft, limit)
  const original = route(network, from, to)
  let plan = original,
    coverage = assess(plan, model)
  const trigger = coverage.gaps.length ? 'ETOPS' : 'range'
  if ((coverage.gaps.length || original.nm > aircraft.range) && distance(from, to) <= aircraft.range) {
    const retry = route(network, from, to, { range: aircraft.range, allows: model.allows })
    if (retry) {
      plan = retry
      coverage = assess(plan, model)
    }
  }
  const rerouted = plan !== original
  const overRange = plan.nm > aircraft.range
  const withinLimits = !overRange && coverage.gaps.length === 0
  const worstMinutes = Math.ceil((60 * coverage.peak.nm) / aircraft.diversion)
  fly(plan, aircraft, { from, to, ...ground })
  return {
    aircraft,
    limit,
    radius: model.radius,
    plan,
    original,
    rerouted,
    trigger,
    overRange,
    withinLimits,
    worstMinutes,
    ...coverage,
  }
}
export type Simulation = ReturnType<typeof simulate>

// Prefer small detours, balanced stages and large scheduled airports.
// Return the first verified option from a bounded shortlist, never a direct fallback.
export async function recommendStop(
  network: Network,
  airports: Airport[],
  from: Airport,
  to: Airport,
  base: Simulation,
  cancelled = () => false,
  ground = bare,
) {
  const { aircraft, limit } = base
  const total = distance(from, to)
  if (total > 2 * aircraft.range) return null
  const candidates = []
  for (const airport of airports) {
    if (!eligible(airport, aircraft)) continue
    const a = distance(from, airport),
      b = distance(airport, to)
    if (
      Math.max(a, b) > aircraft.range ||
      Math.min(a, b) < Math.min(100, total * 0.15) ||
      a + b > 1.5 * total
    )
      continue
    candidates.push({
      airport,
      score: a + b + 0.2 * Math.abs(a - b) + airport.size * Math.min(80, total * 0.06),
    })
  }
  candidates.sort((a, b) => a.score - b.score)
  const model = diversionModel(airports, aircraft, limit)
  const limits = { range: aircraft.range, allows: model.allows }
  for (const { airport } of candidates.slice(0, 24)) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    if (cancelled()) return null
    const first = route(network, from, airport, limits)
    if (!first || first.nm > aircraft.range) continue
    const second = route(network, airport, to, limits)
    if (!second || second.nm > aircraft.range || first.nm + second.nm > 1.5 * total) continue
    fly(first, aircraft, { from, to: airport, ...ground })
    fly(second, aircraft, { from: airport, to, ...ground })
    const plan: Plan = {
      legs: [first, second],
      stops: [
        ...first.stops,
        ...second.stops.slice(1).map((stop) => ({ ...stop, nm: stop.nm + first.nm })),
      ],
      nm: first.nm + second.nm,
      minutes: first.minutes + second.minutes,
      direct: false,
      nat: first.nat || second.nat,
    }
    const coverage = assess(plan, model)
    if (coverage.gaps.length) continue
    const simulation: Simulation = {
      ...base,
      ...coverage,
      plan,
      rerouted: false,
      overRange: false,
      withinLimits: true,
      worstMinutes: Math.ceil((60 * coverage.peak.nm) / aircraft.diversion),
    }
    return { airport, simulation }
  }
  return null
}
