import type { Flight } from './flight.ts'

export type Geo = { lat: number; lon: number }
export type Airport = Geo & {
  code: string
  iata: string
  icao: string
  city: string
  name: string
  country: string
  size: number
  runway: number
  scheduled: boolean
  elevation: number
}
export type Fix = Geo & { code: string }
export type Stop = Fix & { via: string; nm: number }
export type Plan = {
  legs?: [Plan, Plan]
  stops: Stop[]
  nm: number
  // An estimate until the flight is modeled. See fly() in flight.ts.
  minutes: number
  flight?: Flight
  direct: boolean
  nat: boolean
}
type Edge = { to: number; via: string; cost: number; high: boolean }

export function parseAirports(text: string): Airport[] {
  return JSON.parse(text).map(
    ([iata, icao, city, name, country, lat, lon, size, runway, scheduled, elevation]: [
      string,
      string,
      string,
      string,
      string,
      number,
      number,
      number,
      number,
      boolean,
      number,
    ]) => ({
      iata,
      icao,
      city,
      name,
      country,
      lat,
      lon,
      size,
      runway,
      scheduled,
      elevation,
      code: iata || icao,
    }),
  )
}
export const rad = Math.PI / 180
export const wrap = (lon: number) => lon - 360 * Math.floor((lon + 180) / 360)
export function distance(a: Geo, b: Geo) {
  const h =
    Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((a.lon - b.lon) * rad) / 2) ** 2
  return 6880.13 * Math.asin(Math.sqrt(Math.min(h, 1)))
}
export function bearing(a: Geo, b: Geo) {
  const d = (b.lon - a.lon) * rad,
    p = a.lat * rad,
    q = b.lat * rad
  return (
    (Math.atan2(
      Math.sin(d) * Math.cos(q),
      Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(d),
    ) /
      rad +
      360) %
    360
  )
}
// Follow the great circle between consecutive fixes, including across the date line.
export function along(a: Geo, b: Geo, t: number): Geo {
  if (t <= 0) return a
  if (t >= 1) return b
  const d = (t * distance(a, b)) / 3440.065,
    br = bearing(a, b) * rad,
    p = a.lat * rad
  const q = Math.asin(
    Math.min(1, Math.max(-1, Math.sin(p) * Math.cos(d) + Math.cos(p) * Math.sin(d) * Math.cos(br))),
  )
  return {
    lat: q / rad,
    lon: wrap(
      a.lon +
        Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(p), Math.cos(d) - Math.sin(p) * Math.sin(q)) /
          rad,
    ),
  }
}

type Entry = { id: number; priority: number; cost: number }
class Queue {
  items: Entry[] = []
  push(e: Entry) {
    const a = this.items
    let i = a.length
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (a[parent].priority <= e.priority) break
      a[i] = a[parent]
      i = parent
    }
    a[i] = e
  }
  pop() {
    const a = this.items,
      result = a[0],
      last = a.pop()!
    if (a.length) {
      let i = 0
      while (i * 2 + 1 < a.length) {
        let j = i * 2 + 1
        if (a[j + 1]?.priority < a[j].priority) j++
        if (last.priority <= a[j].priority) break
        a[i] = a[j]
        i = j
      }
      a[i] = last
    }
    return result
  }
}

export function buildNetwork(text: string) {
  const fixes: Fix[] = [],
    edges: Edge[][] = [],
    lookup = new Map<string, number>()
  function index(code: string, lat: number, lon: number) {
    const key = code + ' ' + lat + ' ' + lon
    if (!lookup.has(key)) {
      lookup.set(key, fixes.length)
      fixes.push({ code, lat, lon })
      edges.push([])
    }
    return lookup.get(key)!
  }
  function link(a: number, b: number, via: string, weight: number, both = true) {
    const cost = distance(fixes[a], fixes[b]) * weight
    if (!Number.isFinite(cost) || cost > 1500) return
    edges[a].push({ to: b, via, cost, high: weight === 1 })
    if (both) edges[b].push({ to: a, via, cost, high: weight === 1 })
  }
  for (const row of text.split('\n')) {
    const f = row.trim().split(/\s+/)
    if (f.length < 10 || !['1', '2'].includes(f[6])) continue
    link(
      index(f[0], +f[1], +f[2]),
      index(f[3], +f[4], +f[5]),
      f.slice(9).join(' '),
      f[6] === '1' ? 1.13 : 1,
    )
  }
  // Only the oceanic portions of two illustrative tracks from ICAO NAT SPG/49.
  function track(name: string, coords: number[][], end: string) {
    const points = coords.map(([lat, w], i) =>
      index(i === coords.length - 1 ? end : '' + lat + w + 'N', lat, -w),
    )
    for (let i = 1; i < points.length; i++) {
      const [a, b] = points.slice(i - 1, i + 1)
      if (name === 'Z') link(a, b, 'NAT Z', 1, false)
      else link(b, a, 'NAT D', 1, false)
    }
  }
  track(
    'Z',
    [
      [50, 50],
      [52, 40],
      [54, 30],
      [54, 20],
      [53, 15],
    ],
    'MALOT',
  )
  track(
    'D',
    [
      [52, 50],
      [54, 40],
      [55, 30],
      [55, 20],
      [54, 15],
    ],
    'DOGAL',
  )
  return { fixes, edges }
}
export type Network = ReturnType<typeof buildNetwork>

function makePlan(path: (Fix & { via: string })[]): Plan {
  let nm = 0
  const stops = path.map(({ lat, lon, code, via }, i) => {
    if (i) nm += distance(path[i - 1], path[i])
    return { lat, lon, code, via, nm }
  })
  return {
    stops,
    nm,
    minutes: Math.max(1, Math.round((nm / 450) * 60 + Math.min(21, Math.sqrt(nm)))),
    direct: path.length === 2,
    nat: path.some((s) => s.via.startsWith('NAT ')),
  }
}

// Multi-source A*. Penalize long airport connectors and prefer high airways.
// The source snapshot doesn't encode current directional or airspace constraints.
// A constrained retry uses true distance so airway preferences cannot consume the range budget.
export type RouteLimits = { range: number; allows: (a: Fix, b: Fix) => boolean }
export function route(network: Network, from: Fix, to: Fix): Plan
export function route(network: Network, from: Fix, to: Fix, limits: RouteLimits): Plan | null
export function route({ fixes, edges }: Network, from: Fix, to: Fix, limits?: RouteLimits): Plan | null {
  const direct = distance(from, to)
  const fallback = () =>
    limits
      ? null
      : makePlan([
          { ...from, via: '' },
          { ...to, via: 'Direct' },
        ])
  if (limits && direct > limits.range) return null
  if (direct < 15) return fallback()
  const radius = Math.min(110, direct * 0.36)
  const n = fixes.length,
    queue = new Queue()
  const costs = new Float64Array(n).fill(Infinity),
    prev = new Int32Array(n).fill(-1)
  const via: string[] = [],
    goal = new Map<number, number>()
  function visit(id: number, cost: number, parent: number, airway: string) {
    if (cost >= costs[id]) return
    if (
      limits &&
      (cost + distance(fixes[id], to) > limits.range ||
        !limits.allows(parent === -1 ? from : fixes[parent], fixes[id]))
    )
      return
    costs[id] = cost
    prev[id] = parent
    via[id] = airway
    queue.push({ id, cost, priority: cost + distance(fixes[id], to) })
  }
  for (let i = 0; i < n; i++) {
    const fix = fixes[i]
    if (Math.abs(fix.lat - from.lat) <= radius / 60) {
      const d = distance(from, fix)
      if (d <= radius) visit(i, limits ? d : d * 1.35, -1, 'Direct')
    }
    if (Math.abs(fix.lat - to.lat) <= radius / 60) {
      const d = distance(to, fix)
      if (d <= radius) goal.set(i, limits ? d : d * 1.35)
    }
  }
  if (!goal.size) return fallback()
  let best = limits ? limits.range + 1e-7 : direct * 1.5 + 30,
    end = -1
  while (queue.items.length) {
    const { id, priority, cost } = queue.pop()
    if (priority >= best) break
    if (cost > costs[id]) continue
    const arrival = goal.get(id)
    if (arrival !== undefined && cost + arrival < best && (!limits || limits.allows(fixes[id], to))) {
      best = cost + arrival
      end = id
    }
    for (const edge of edges[id])
      visit(edge.to, cost + (limits ? distance(fixes[id], fixes[edge.to]) : edge.cost), id, edge.via)
  }
  if (end === -1) return fallback()
  const path = []
  for (let i = end; i !== -1; i = prev[i]) path.push({ ...fixes[i], via: via[i] })
  const plan = makePlan([{ ...from, via: '' }, ...path.reverse(), { ...to, via: 'Direct' }])
  return !limits && plan.nm > direct * 1.35 + 10 ? fallback() : plan
}
