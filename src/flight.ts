import { along, bearing, distance, type Airport, type Geo, type Plan, type Stop } from './route.ts'
import { buildProfile, rollout, type Performer, type Profile } from './profile.ts'
import { corner, link, offset, outward, turnAt } from './terminal.ts'
import { legRunways, type Runway, type Runways } from './runways.ts'
import type { Procedures } from './procedures.ts'

// Where the flight goes, runway to runway. "s" is the distance actually flown. "nm" is the
// matching distance along the planned route, which the map, range and diversions use.
export type TrackPoint = Geo & { s: number; nm: number }
export type Flight = Profile & {
  track: TrackPoint[]
  distance: number
  // Distance flown at each stop of the plan
  marks: number[]
  // Stops the path passes, by index. It skips those beside an airport or that double back.
  passes: number[]
  departure: string
  arrival: string
  elevations: [number, number]
}
export type FlightState = {
  point: Geo
  nm: number
  speed: number
  altitude: number
  i: number
  heading: number
  // Distance left to fly, and to stop i
  remaining: number
  next: number
}
export type Ends = { from: Airport; to: Airport; runways: Runways; procedures: Procedures }
const jet: Performer = { cruise: 450, ceiling: 35000, runway: 7000 }
const feet = 1 / 6076

// Without airport data the flight goes straight from one airport to the other.
export function fly(plan: Plan, aircraft: Performer = jet, ends?: Ends): Flight {
  const { stops } = plan,
    last = stops.length - 1,
    middle = stops.slice(1, -1)
  const { from, to, procedures } = ends ?? {}
  const chosen = ends && legRunways(plan, ends.from, ends.to, ends.runways, aircraft.runway)
  const total = distance(stops[0], stops[last])
  const own = (a?: Airport) => (a && procedures?.get(a.icao || a.iata)) || undefined
  // Leave very short flights room to turn.
  const clear = Math.min(15, total * 0.3)

  let vertices: Geo[] = stops,
    rooms = [1.2, 1.2],
    names = ['', '']
  let fixed: Geo[] = []
  if (chosen && (chosen.takeoff || chosen.landing)) {
    // An airport without a listed runway gets one in line with the route.
    const aligned = (i: number, neighbor: number): Runway => {
      const course = i ? bearing(stops[neighbor], stops[i]) : bearing(stops[i], stops[neighbor])
      const point = offset(stops[i], course + 180, 0.5)
      return { ...point, course, id: '', length: 6000, elevation: 0, ils: false, paved: true }
    }
    const away = (list: Geo[], base: Geo) => list.findIndex((p) => distance(base, p) > clear)
    const outer = away(middle, stops[0]),
      inner = away([...middle].reverse(), stops[last])
    const takeoff = chosen.takeoff ?? aligned(0, outer < 0 ? last : outer + 1),
      landing = chosen.landing ?? aligned(last, inner < 0 ? 0 : last - 1 - inner)

    const climbout = offset(
      takeoff,
      takeoff.course,
      takeoff.length * feet + 3,
    )
    const out = outward(
      [takeoff, climbout],
      own(from)?.departures ?? [],
      takeoff.id,
      middle,
      stops[last],
      clear,
    )
    // The published final if there is one, or a straight line of up to 10 NM.
    const size = Math.max(7, Math.min(10, total * 0.2))
    const published = own(to)?.finals.find((p) => p.runways[0] === landing.id)
    const fixes = (total > 60 && published ? [...published.points].reverse() : [])
      .map(([, lat, lon]) => ({ lat, lon }))
      .filter((p) => distance(landing, p) > 1.5 && distance(landing, p) < 14)
    const straight = [landing, ...fixes]
    if (distance(landing, straight.at(-1)!) < Math.min(8, size))
      straight.push(offset(landing, landing.course + 180, size))
    const inbound = outward(
      straight,
      (own(to)?.arrivals ?? []).map((p) => ({ ...p, points: [...p.points].reverse() })),
      landing.id,
      [...middle].reverse(),
      stops[0],
      clear,
    )
    let start = out.points,
      end = inbound.points
    const a = out.join,
      b = inbound.join < 0 ? -1 : middle.length - 1 - inbound.join
    let between = middle.slice(a, b + 1)
    if (a < 0 || b < 0 || a > b) {
      // No stop is clear of both airports, so go from one path to the other.
      between = []
      start = link([takeoff, climbout], straight.at(-1)!)
      end = link(straight, start.at(-1)!)
    } else {
      names = [out.procedure, inbound.procedure]
    }
    const touchdown = Math.min(1000 * feet, landing.length * feet * 0.2)
    rooms = [takeoff.length * feet, (landing.length * feet - touchdown) * 0.85]
    const stop = offset(landing, landing.course, touchdown + rollout(aircraft, rooms[1]))
    // The airway route can bend sharply between two fixes side by side, or double back to
    // change airways. Cut those corners.
    fixed = between.reduce<Geo[]>(
      (kept, p) => (kept.length && distance(kept.at(-1)!, p) < 4 ? kept : [...kept, p]),
      [],
    )
    for (let i = 1; i < fixed.length - 1; i++)
      if (turnAt(fixed[i - 1], fixed[i], fixed[i + 1]) > 120) fixed.splice(i--, 1)
    vertices = [...start, ...fixed, ...[...end].reverse(), stop]
    if (published && fixes.length) names[1] = [names[1], published.name].filter(Boolean).join(' ')
  } else {
    fixed = middle
  }

  // Round the corners, and note how far the flight has gone at each stop.
  const track: TrackPoint[] = []
  const passed = new Map<Geo, number>()
  let s = 0
  const add = (p: Geo) => {
    if (track.length) s += distance(track.at(-1)!, p)
    track.push({ lat: p.lat, lon: p.lon, s, nm: 0 })
  }
  vertices.forEach((p, i) => {
    if (!i || i === vertices.length - 1) return add(p)
    const near = Math.min(distance(p, stops[0]), distance(p, stops[last]))
    const points = corner(vertices[i - 1], p, vertices[i + 1], near < 30 ? 1.7 : 5)
    points.forEach((q, j) => {
      add(q)
      if (j === points.length >> 1) passed.set(p, s)
    })
  })
  // Match the distance flown to the planned route at each stop, and evenly between them.
  const anchors = [
    [0, 0],
    ...fixed.map((p) => [passed.get(p)!, (p as Stop).nm]),
    [s, plan.nm],
  ]
  let k = 1
  for (const p of track) {
    while (k < anchors.length - 1 && anchors[k][0] < p.s) k++
    const [a, x] = anchors[k - 1],
      [b, y] = anchors[k]
    p.nm = x + ((y - x) * (p.s - a)) / (b - a || 1)
  }
  const marks = stops.map((stop) => {
    const i = Math.max(1, anchors.findIndex((a) => a[1] >= stop.nm - 1e-9))
    const [a, x] = anchors[i - 1],
      [b, y] = anchors[i]
    return a + ((b - a) * (stop.nm - x)) / (y - x || 1)
  })
  const elevations: [number, number] = [
    chosen?.takeoff?.elevation ?? from?.elevation ?? 0,
    chosen?.landing?.elevation ?? to?.elevation ?? 0,
  ]
  const east = bearing(stops[0], stops[last]) < 180
  const profile = buildProfile(
    aircraft,
    s,
    east,
    { elevation: elevations[0], room: rooms[0] },
    { elevation: elevations[1], room: rooms[1] },
  )
  plan.minutes = profile.rows.at(-1)![0]
  return (plan.flight = {
    ...profile,
    track,
    distance: s,
    marks,
    passes: fixed.map((p) => stops.indexOf(p as Stop)),
    departure: names[0],
    arrival: names[1],
    elevations,
  })
}

// The last index whose value is no more than x
function search<T>(list: T[], value: (item: T) => number, x: number) {
  let low = 0,
    high = list.length - 1
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (value(list[mid]) <= x) low = mid
    else high = mid - 1
  }
  return low
}

export function flightState(plan: Plan, progress: number): FlightState {
  if (plan.legs) {
    const [first, second] = plan.legs
    const elapsed = progress * plan.minutes
    if (elapsed <= first.minutes) {
      const state = flightState(first, elapsed / first.minutes)
      return { ...state, remaining: state.remaining + second.flight!.distance }
    }
    const state = flightState(second, (elapsed - first.minutes) / second.minutes)
    return { ...state, nm: first.nm + state.nm, i: first.stops.length - 1 + state.i }
  }
  const { rows, track, marks, distance: total } = plan.flight ?? fly(plan)
  const t = Math.max(0, Math.min(1, progress)) * plan.minutes
  const j = Math.min(rows.length - 2, search(rows, (r) => r[0], t))
  const a = rows[j],
    b = rows[j + 1],
    part = Math.min(1, (t - a[0]) / (b[0] - a[0] || 1))
  const mix = (k: 1 | 2 | 3) => a[k] + (b[k] - a[k]) * part
  const s = progress >= 1 ? total : Math.min(total, mix(1))

  const k = Math.min(track.length - 2, search(track, (p) => p.s, s))
  const p = track[k],
    q = track[k + 1],
    share = (s - p.s) / (q.s - p.s || 1)
  const point = along(p, q, share)
  let i = 1
  while (i < plan.stops.length - 1 && marks[i] <= s) i++
  return {
    point,
    nm: p.nm + (q.nm - p.nm) * Math.min(1, share),
    speed: mix(3),
    altitude: mix(2),
    i,
    heading: q.s - s < 0.001 ? (bearing(q, p) + 180) % 360 : bearing(point, q),
    remaining: total - s,
    next: Math.max(0, marks[i] - s),
  }
}

// Progress between the stops the path passes, counting the airport at the end of the leg.
export function waypointProgress(plan: Plan, progress: number) {
  const elapsed = Math.max(0, Math.min(1, progress)) * plan.minutes
  const second = !!plan.legs && elapsed > plan.legs[0].minutes
  const leg = plan.legs ? plan.legs[second ? 1 : 0] : plan
  const t = elapsed - (second ? plan.legs![0].minutes : 0)
  const { marks, distance: total } = leg.flight ?? fly(leg)
  const s = total - flightState(leg, t / leg.minutes).remaining
  const passed = flown(leg),
    last = passed.length - 1
  // The path ends on the runway, a little past the airport's own mark.
  const mark = (i: number) => (i === last ? total : marks[passed[i]])
  let next = 1
  while (next < last && mark(next) <= s) next++
  const from = mark(next - 1),
    to = mark(next)
  return {
    previous: leg.stops[passed[next - 1]].code,
    next: leg.stops[passed[next]].code,
    done: next === last && s >= total - 1e-6 ? last : next - 1,
    total: last,
    nm: Math.max(0, to - s),
    fraction: Math.max(0, Math.min(1, (s - from) / (to - from || 1))),
  }
}
// The stops of one leg that the path passes, with both airports.
export function flown(leg: Plan) {
  return [0, ...(leg.flight ?? fly(leg)).passes, leg.stops.length - 1]
}

// The path in drawing order, with route distances that continue across a refueling stop.
export function flightTrack(plan: Plan) {
  let before = 0
  return (plan.legs ?? [plan]).flatMap((leg) => {
    const points = (leg.flight ?? fly(leg)).track.map((p) => ({ ...p, nm: before + p.nm }))
    before += leg.nm
    return points
  })
}

const thousand = (value: number, round = Math.ceil) => round(value / 1000) * 1000
// When the radio calls happen, in minutes after takeoff begins, and the heights they use.
// The script and the controller changes must agree on these.
export function callTimes(plan: Plan) {
  const flight = plan.flight ?? fly(plan),
    { rows, cruise, climbed, distance: total } = flight,
    { minutes } = plan
  const [origin, field] = flight.elevations
  const climbing = (h: number) => rows.find((r) => r[2] >= h)?.[0] ?? climbed
  const descending = (h: number) => rows.findLast((r) => r[2] >= h)?.[0] ?? flight.descent
  const touchdown = rows.findLast((r) => r[2] > field)?.[1] ?? total
  const toGo = (nm: number) => rows.findLast((r) => touchdown - r[1] >= nm)?.[0] ?? 0
  const platform = Math.min(cruise, thousand(field + 2500))
  const target = Math.max(
    platform,
    Math.min(Math.max(10000, thousand(field + 4500)), Math.max(1000, thousand(cruise * 0.5, Math.floor))),
  )
  const departure = Math.max(0.8, climbing(Math.min(cruise, origin + 1500)))
  // The earliest a center can take over from Departure
  const handover = Math.max(departure + 1.35, climbing(origin + (cruise - origin) * 0.3))
  // Working back from the landing keeps the last exchanges apart on short flights.
  const tower = Math.min(minutes - 1.3, toGo(6.5))
  const clearance = Math.min(tower - 0.6, toGo(13))
  const approach = Math.min(clearance - 1, descending(Math.min(target + 2500, cruise)))
  const descent = Math.min(approach - 2, Math.max(climbed, flight.descent - 0.4))
  return {
    departure,
    handover,
    climbed,
    descent,
    approach,
    clearance,
    tower,
    landing: minutes - Math.min(minutes * 0.2, minutes - toGo(4)),
    target,
    platform,
  }
}
