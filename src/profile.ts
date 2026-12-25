import type { Aircraft } from './fleet.ts'

// Height and speed along a flight, from typical airliner figures. There is no wind, weight or
// weather, so this is a plausible flight rather than a performance calculation.
export type Performer = Pick<Aircraft, 'cruise' | 'ceiling' | 'runway'>
export type Row = [minute: number, nm: number, altitude: number, speed: number]
export type Profile = {
  rows: Row[]
  // Minutes when the climb ends and the descent begins.
  climbed: number
  descent: number
  cruise: number
}
type Schedule = [height: number, knots: number][]

const step = 1 / 30
// Turn indicated airspeed into true airspeed in a standard atmosphere.
const thin = (feet: number) => 1 / Math.sqrt((1 - 6.8756e-6 * Math.max(0, Math.min(feet, 36089))) ** 4.2559)
const lerp = (table: Schedule, x: number) => {
  let i = 1
  while (i < table.length - 1 && table[i][0] < x) i++
  const [a, v] = table[i - 1],
    [b, w] = table[i]
  return v + (w - v) * Math.max(0, Math.min(1, (x - a) / (b - a)))
}
export const isProp = (a: Performer) => a.ceiling <= 25000
const rotation = (a: Performer) => (isProp(a) ? 112 : 128 + ((a.runway - 5000) / 4500) * 37)
const landing = (a: Performer) => (isProp(a) ? 108 : 126 + ((a.runway - 5000) / 4500) * 24)

function cruiseSpeed(a: Performer, level: number, field: number) {
  const low = level - field < 4500 ? 200 : level <= 10000 ? 250 : Infinity
  return Math.min(a.cruise, Math.min(low, isProp(a) ? 215 : 290) * thin(level))
}

// Feet per minute
function climbRate(a: Performer, h: number) {
  if (isProp(a)) return h < 10000 ? 1400 : h < 18000 ? 1000 : 700
  return h < 10000 ? 2500 : h < 24000 ? 2100 : h < 31000 ? 1500 : 1000
}
function climb(a: Performer, field: number, level: number, room: number): Row[] {
  const rows: Row[] = [[0, 0, field, 0]],
    lift = rotation(a),
    top = cruiseSpeed(a, level, field)
  // Knots per second, enough to lift off in the first three quarters of the runway.
  const thrust = Math.max(3.7, lift ** 2 / (2 * 3600 * room * 0.75))
  let t = 0,
    s = 0,
    h = field,
    v = 0
  while (h < level || v < top - 0.5) {
    const before = v
    if (v < lift && h === field) v = Math.min(lift, v + thrust * step * 60)
    else {
      const agl = h - field
      const slow = h < 10000 || agl < 5000
      const knots = agl < 1500 ? lift + 15 : slow ? (isProp(a) ? 170 : 250) : isProp(a) ? 215 : 290
      const target = h >= level ? top : Math.min(top, knots * thin(h))
      v += Math.max(-1, Math.min(1, (target - v) / (step * 60))) * step * 60
      // Ease into level flight.
      const rate = Math.min(climbRate(a, h), 300 + (level - h) * 1.5)
      h = Math.min(level, h + rate * step)
    }
    t += step
    s += (((before + v) / 2) * step) / 60
    rows.push([t, s, h, v])
  }
  return rows
}

// Worked backward from the end of the landing roll, down a three-degree path.
function descend(a: Performer, field: number, level: number, room: number) {
  const rows: Row[] = [[0, 0, field, 0]],
    touch = landing(a),
    top = cruiseSpeed(a, level, field)
  const brakes = Math.max(3, touch ** 2 / (2 * 3600 * room))
  const speeds: Schedule = isProp(a)
    ? [
        [1200, touch],
        [3000, 150],
        [6000, 190],
        [9000, 200],
      ]
    : [
        [1200, touch],
        [2200, 165],
        [3500, 190],
        [6000, 220],
        [9000, 250],
      ]
  let t = 0,
    s = 0,
    h = field,
    v = 0,
    start = 0
  while (h < level || v < top - 0.5) {
    const before = v
    if (v < touch && h === field) v = Math.min(touch, v + brakes * step * 60)
    else {
      const knots = h < 10000 || h - field < 9000 ? lerp(speeds, h - field) : isProp(a) ? 215 : 290
      const target = h >= level ? top : Math.min(top, knots * thin(h))
      v += Math.max(-0.8, Math.min(0.8, (target - v) / (step * 60))) * step * 60
      const run = (((before + v) / 2) * step) / 60
      if (h < level) start = t + step
      h = Math.min(level, h + run * 318)
    }
    t += step
    s += (((before + v) / 2) * step) / 60
    rows.push([t, s, h, v])
  }
  return { rows, start }
}
// The landing roll in NM, on a runway with this much room after touchdown.
export const rollout = (a: Performer, room: number) => Math.min(room, landing(a) ** 2 / (2 * 3600 * 3))

// Eastbound flights use odd thousands and westbound flights use even. Above 41,000 ft the
// levels are 4,000 ft apart.
function levels(ceiling: number, floor: number, east: boolean) {
  const own = [],
    other = []
  for (let n = Math.floor(ceiling / 1000); n * 1000 >= floor; n--) {
    const eastern = n > 41 ? (n - 41) % 4 === 0 : n % 2 === 1
    const western = n > 41 ? (n - 43) % 4 === 0 : n % 2 === 0
    if (east ? eastern : western) own.push(n * 1000)
    else if (n < 41) other.push(n * 1000)
  }
  return [...own, ...other]
}

export function buildProfile(
  a: Performer,
  nm: number,
  east: boolean,
  from: { elevation: number; room: number },
  to: { elevation: number; room: number },
): Profile {
  const high = Math.max(from.elevation, to.elevation)
  const options = [
    ...levels(a.ceiling, high + 1500, east),
    // Tiny hops stay lower.
    ...[1500, 1000, 600].map((h) => high + h),
  ]
  for (const [i, level] of options.entries()) {
    const up = climb(a, from.elevation, level, from.room),
      { rows: down, start } = descend(a, to.elevation, level, to.room)
    const climbing = up.at(-1)!,
      descending = down.at(-1)!
    let used = climbing[1] + descending[1]
    if (used > nm * 0.9 && i < options.length - 1) continue
    // Two fields almost side by side: keep the shape, but cover less ground.
    const squeeze = Math.min(1, (nm * 0.95) / used)
    used *= squeeze
    const speed = climbing[3] * squeeze
    const cruising = climbing[0] + ((nm - used) / speed) * 60,
      minutes = cruising + descending[0]
    return {
      rows: [
        ...up.map(([t, s, h, v]): Row => [t, s * squeeze, h, v * squeeze]),
        ...down.reverse().map(([t, s, h, v]): Row => [minutes - t, nm - s * squeeze, h, v * squeeze]),
      ],
      climbed: up.find((r) => r[2] === level)![0],
      descent: minutes - start,
      cruise: level,
    }
  }
  throw new Error('No cruise level')
}
