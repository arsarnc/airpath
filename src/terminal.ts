import { along, bearing, distance, rad, wrap, type Geo, type Stop } from './route.ts'
import { serves, type Procedure } from './procedures.ts'

// Paths between a runway and the route. Both directions are built outward from the runway, so
// an arrival is the reverse of what this returns.
export type Outward = {
  points: Geo[]
  // The route stop where the path joins, or -1 if it joins the other airport's path.
  join: number
  procedure: string
}
export function offset(p: Geo, course: number, nm: number): Geo {
  const a = p.lat * rad,
    d = nm / 3440.065,
    c = course * rad
  const lat = Math.asin(Math.sin(a) * Math.cos(d) + Math.cos(a) * Math.sin(d) * Math.cos(c))
  const lon = Math.atan2(Math.sin(c) * Math.sin(d) * Math.cos(a), Math.cos(d) - Math.sin(a) * Math.sin(lat))
  return { lat: lat / rad, lon: wrap(p.lon + lon / rad) }
}
// Signed turn in degrees, positive to the right
export const turn = (from: number, to: number) => ((to - from + 540) % 360) - 180
export const length = (points: Geo[]) =>
  points.reduce((sum, p, i) => sum + (i ? distance(points[i - 1], p) : 0), 0)

// Break a turn of more than 100 degrees into two, like a downwind and base leg.
export function link(points: Geo[], target: Geo): Geo[] {
  const last = points.at(-1)!,
    course = (bearing(last, points.at(-2)!) + 180) % 360
  const angle = turn(course, bearing(last, target))
  if (Math.abs(angle) <= 100 || distance(last, target) < 1) return points
  return [...points, offset(last, course + Math.sign(angle) * 90, 4)]
}
// The change of course at a point. The course on arrival differs from the course at the start of
// a long leg, so measure it backward.
export const turnAt = (before: Geo, at: Geo, after: Geo) =>
  Math.abs(turn(bearing(at, before) + 180, bearing(at, after)))
const sharpest = (points: Geo[]) =>
  Math.max(0, ...points.slice(2).map((p, i) => turnAt(points[i], points[i + 1], p)))

// Choose a published path when one leads toward the route without a long detour.
export function outward(
  // The runway end the path leaves from, then its straight section.
  straight: Geo[],
  procedures: Procedure[],
  runway: string,
  // Route stops in outward order, without either airport.
  stops: Stop[],
  // The far end of the route, for when there is no stop to join.
  end: Geo,
  clear: number,
): Outward {
  const base = straight[0],
    first = straight.at(-1)!
  // Join at the first stop with some room, unless it's nearby and would mean turning back.
  const next = (radius: number) =>
    stops.findIndex((p, i) => {
      const away = distance(base, p)
      return away > radius && (away > 60 || turnAt(base, p, stops[i + 1] ?? end) <= 90)
    })
  const target = (i: number) => (i < 0 ? end : stops[i])
  // What is left of the route after joining at a stop.
  const rest = (i: number) => (i < 0 ? 0 : length([...stops.slice(i), end]))
  const join = next(clear)
  const estimate = link(straight, target(join))
  const usual = length([...estimate, target(join)]) + rest(join)
  let best: Outward = { points: estimate, join, procedure: '' },
    covered = 0
  for (const procedure of procedures) {
    if (!serves(procedure, runway)) continue
    const fixes = procedure.points
      .map(([, lat, lon]) => ({ lat, lon }))
      .filter((p) => distance(base, p) > distance(base, first) + 1.5)
    for (let n = 1; n <= fixes.length; n++) {
      const used = fixes.slice(0, n),
        last = used[n - 1],
        reach = distance(base, last)
      if (reach <= covered || reach > distance(base, end) * 0.4) continue
      const path = [...link(straight, used[0]), ...used]
      const i = next(Math.max(clear, reach + 2))
      const joined = [...path, target(i)]
      if (sharpest(joined) > 100.5) continue
      if (length(joined) + rest(i) > usual + Math.min(15, 5 + reach * 0.25)) continue
      best = { points: path, join: i, procedure: procedure.name }
      covered = reach
    }
  }
  return best
}

// Round each corner the way an aircraft turns.
export function corner(before: Geo, at: Geo, after: Geo, radius: number): Geo[] {
  const a = distance(before, at),
    b = distance(at, after)
  if (a < 0.05 || b < 0.05) return [at]
  const angle = turnAt(before, at, after)
  if (angle < 2) return [at]
  const cut = Math.min(radius * Math.tan((Math.min(angle, 170) * rad) / 2), a * 0.48, b * 0.48)
  const start = along(at, before, cut / a),
    finish = along(at, after, cut / b)
  const count = Math.max(2, 2 * Math.ceil(angle / 14))
  return Array.from({ length: count + 1 }, (_, i) =>
    along(along(start, at, i / count), along(at, finish, i / count), i / count),
  )
}
