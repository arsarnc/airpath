import { callTimes, flightState } from './flight.ts'
import { wrap, type Plan, type Geo } from './route.ts'

type Row = [string, string, string, string, string, number, number, number[]]
export type Sector = ReturnType<typeof sector>
function sector([id, name, frequency, label, type, min, max, points]: Row) {
  // Keep each outline continuous across the antimeridian.
  let west = Infinity,
    east = -Infinity,
    south = 90,
    north = -90,
    area = 0
  for (let i = 0; i < points.length; i += 2) {
    const lon = points[i] / 3600
    const x = (points[i] = i ? points[i - 2] + wrap(lon - points[i - 2]) : lon)
    const y = (points[i + 1] /= 3600)
    west = Math.min(west, x)
    east = Math.max(east, x)
    south = Math.min(south, y)
    north = Math.max(north, y)
    if (i) area += points[i - 2] * y - x * points[i - 1]
  }
  area += points.at(-2)! * points[1] - points[0] * points.at(-1)!
  const rank = type === 'FIR' ? 3 : type === 'APP' || type === 'DEP' ? 0 : type === 'CTR' ? 1 : 2
  return {
    id,
    name,
    frequency,
    label,
    type,
    min,
    max,
    points,
    west,
    east,
    south,
    north,
    rank,
    area: Math.abs(area) / 2,
  }
}
export function contains(s: Sector, p: Geo) {
  if (p.lat < s.south || p.lat > s.north) return false
  const mid = (s.west + s.east) / 2,
    x = mid + wrap(p.lon - mid)
  if (x < s.west || x > s.east) return false
  const a = s.points
  let hit = false
  for (let i = 0, j = a.length - 2; i < a.length; j = i, i += 2) {
    const y = a[i + 1],
      v = a[j + 1]
    if (y > p.lat !== v > p.lat && x < a[i] + ((a[j] - a[i]) * (p.lat - y)) / (v - y)) hit = !hit
  }
  return hit
}
export const level = (feet: number) => Math.floor(feet / 100)
export const fl = (n: number) => 'FL' + String(n).padStart(3, '0')
export const limits = (s: Sector) =>
  (s.min ? fl(s.min) : 'SFC') + ' – ' + (s.max >= 999 ? 'Open' : fl(s.max))
export const descriptor = (s: Sector) =>
  s.type === 'FIR' ? 'Region only · ' + s.id.split('/')[1] : s.label
export const sameRadio = (a?: Sector, b?: Sector) =>
  a === b || (!!a && !!b && a.name === b.name && a.frequency === b.frequency)
export class Airspace {
  blocks: Sector[]
  bands: Sector[][] = Array.from({ length: 181 }, () => [])
  constructor(json: string) {
    this.blocks = (JSON.parse(json) as Row[])
      .map(sector)
      .sort((a, b) => a.rank - b.rank || a.area - b.area)
    for (const s of this.blocks) {
      for (let y = Math.floor(s.south); y <= s.north; y++) this.bands[y + 90].push(s)
    }
  }
  at(p: Geo, altitude: number) {
    const h = level(altitude)
    return this.bands[90 + Math.floor(p.lat)]?.find((s) => s.min <= h && s.max >= h && contains(s, p))
  }
}
export type Visit = {
  start: number
  end: number
  leg: number
  sector?: Sector
  altitude: number
  trend: string
}
// Position samples every 10 simulated seconds, followed by bisection at changes.
// Split at refueling stops to prevent a controller transfer between flights.
export function track(plan: Plan, data: Airspace) {
  const visits: Visit[] = []
  let elapsed = 0
  for (const [leg, part] of (plan.legs ?? [plan]).entries()) {
    const state = (t: number) => flightState(part, t / part.minutes)
    function lookup(t: number) {
      const f = state(t)
      return data.at(f.point, f.altitude)
    }
    let last: Visit | undefined
    const steps = part.minutes * 6
    for (let i = 0; i <= steps; i++) {
      const s = lookup(i / 6)
      if (last && sameRadio(s, last.sector)) continue
      let low = Math.max(0, (i - 1) / 6),
        high = i / 6
      if (last) {
        for (let k = 0; k < 8; k++) {
          const mid = (low + high) / 2
          if (sameRadio(lookup(mid), last.sector)) low = mid
          else high = mid
        }
        last.end = elapsed + high
      }
      const altitude = state(high).altitude
      const diff = state(Math.min(part.minutes, high + 0.05)).altitude - altitude
      last = {
        start: elapsed + high,
        end: elapsed + part.minutes,
        sector: s,
        leg,
        altitude,
        trend: diff > 1 ? 'climbing' : diff < -1 ? 'descending' : 'level',
      }
      visits.push(last)
    }
    elapsed += part.minutes
  }
  return visits
}

export type Transfer = {
  minute: number
  leg: number
  visit: Visit & { sector: Sector }
  // The controller who issues the change. Undefined means Departure.
  from?: Sector
  // False after a long gap in coverage, when the pilot simply checks in.
  instructed: boolean
}
type Window = [start: number, end: number]
// Departure and Approach have their own calls, so only center sectors count here.
const usable = (visit: Visit): visit is Transfer['visit'] =>
  !!visit.sector?.frequency &&
  visit.sector.type === 'CTR' &&
  !/radio|oceanic/i.test(visit.sector.name)
// Minutes without coverage before a controller is out of contact, about 60 NM at cruise.
const contactGap = 8

// Times, relative to the leg, when a transfer would collide with the departure, descent or
// arrival calls in script.ts.
function scriptedWindows(plan: Plan): Window[] {
  const { handover, descent, approach } = callTimes(plan)
  return [
    [-Infinity, handover],
    [descent - 0.95, descent + 0.85],
    [approach - 0.95, Infinity],
  ]
}

// Follow one controller at a time, so nobody speaks before the flight is transferred to them.
// A change that collides with another call waits until the frequency is clear. A brief corner
// crossing is still shown on the map, but doesn't warrant an exchange. Never direct a change
// to an unknown channel.
export function findTransfers(plan: Plan, visits: Visit[]) {
  const result: Transfer[] = []
  let start = 0
  for (const [leg, part] of (plan.legs ?? [plan]).entries()) {
    const busy = part.minutes < 15 ? [] : scriptedWindows(part)
    let from: Sector | undefined
    let covered = start + (busy[0]?.[1] ?? 0)
    let free = start
    for (const visit of visits) {
      if (!busy.length || visit.leg !== leg) continue
      if (from && sameRadio(visit.sector, from)) {
        covered = visit.end
        continue
      }
      if (!usable(visit) || visit.end - visit.start < 2) continue
      if (visit.sector.frequency === from?.frequency) continue
      let minute = Math.max(visit.start, free)
      for (const [low, high] of busy)
        if (minute > start + low && minute < start + high) minute = start + high
      if (minute > visit.end - 1) continue
      result.push({ minute, leg, visit, from, instructed: minute - covered <= contactGap })
      from = visit.sector
      covered = visit.end
      free = minute + 1.1
    }
    start += part.minutes
  }
  return result
}

// The controller in contact at a given time, if any.
export function controllerAt(transfers: Transfer[], visits: Visit[], leg: number, minute: number) {
  const sector = transfers.findLast((t) => t.leg === leg && t.minute <= minute)?.visit.sector
  const last = visits.findLast(
    (v) => v.leg === leg && v.start <= minute && !!sector && sameRadio(v.sector, sector),
  )
  return last && minute - last.end <= contactGap ? sector : undefined
}
