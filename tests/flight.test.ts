import test from 'node:test'
import assert from 'node:assert/strict'
import { callTimes, flightState, flightTrack, waypointProgress } from '../src/flight.ts'
import { fleet, simulate } from '../src/performance.ts'
import { bearing, distance, type Airport } from '../src/route.ts'
import { legRunways } from '../src/runways.ts'
import { turn, turnAt } from '../src/terminal.ts'
import { airport, airports, flown, network, procedures, runways } from './flights.ts'

const flight = (from: Airport, to: Airport, name = 'Boeing 787-9') => {
  const aircraft = fleet.find((f) => f.name === name)!
  const { plan } = simulate(network, airports, from, to, aircraft, 180, { runways, procedures })
  return { plan, chosen: legRunways(plan, from, to, runways, aircraft.runway) }
}
test('every flight climbs, cruises and descends like an airliner', () => {
  for (const { a, b, aircraft, plan } of flown) {
    const route = a.code + '-' + b.code + ' ' + aircraft.name,
      { rows, cruise, elevations } = plan.flight!
    assert.ok(cruise <= aircraft.ceiling, route)
    for (const [i, [minute, nm, altitude, speed]] of rows.entries()) {
      assert.ok(Number.isFinite(altitude) && speed >= 0 && speed <= aircraft.cruise + 1, route)
      assert.ok(altitude >= Math.min(...elevations) && altitude <= cruise, route)
      if (!i) continue
      const [before, passed, height] = rows[i - 1]
      assert.ok(minute >= before && nm >= passed, route)
      if (minute - before > 0.01)
        assert.ok(Math.abs(altitude - height) / (minute - before) < 4500, route + ' climb rate')
      // No airliner is in the air this slowly.
      if (altitude > Math.max(...elevations) + 50) assert.ok(speed > 90, route + ' ' + speed)
    }
    const start = flightState(plan, 0),
      end = flightState(plan, 1)
    assert.deepEqual([start.altitude, start.speed], [elevations[0], 0], route)
    assert.deepEqual([end.altitude, end.speed, end.remaining], [elevations[1], 0, 0], route)
    if (plan.minutes < 15) continue
    // The calls come at the height they talk about.
    const times = callTimes(plan),
      height = (t: number) => flightState(plan, t / plan.minutes).altitude
    assert.ok(height(times.approach) >= times.target - 1, route)
    assert.ok(height(times.clearance) >= times.platform - 1, route)
    const landing = height(times.tower + 0.4) - elevations[1]
    assert.ok(landing > 300 && landing < 2600, route + ' cleared to land at ' + landing)
  }
})
test('cruise levels follow the direction of flight', () => {
  assert.equal(flight(airport('SFO'), airport('JFK')).plan.flight!.cruise, 35000)
  assert.equal(flight(airport('JFK'), airport('SFO')).plan.flight!.cruise, 34000)
  assert.ok(flight(airport('SFO'), airport('OAK')).plan.flight!.cruise < 5000)
})
test('paths follow the runways at both ends without sharp corners', () => {
  for (const { a, b, aircraft, plan } of flown) {
    const route = a.code + '-' + b.code
    const { takeoff, landing } = legRunways(plan, a, b, runways, aircraft.runway)
    const track = flightTrack(plan)
    if (takeoff) {
      assert.ok(distance(track[0], takeoff) < 0.01, route)
      assert.ok(Math.abs(turn(bearing(track[0], track[1]), takeoff.course)) < 1, route)
    }
    if (landing) {
      assert.ok(Math.abs(turn(bearing(track.at(-2)!, track.at(-1)!), landing.course)) < 4, route)
      assert.ok(distance(track.at(-1)!, landing) * 6076 < landing.length, route + ' stops on the runway')
    }
    for (let i = 2; i < track.length; i++) {
      const [p, q, r] = track.slice(i - 2, i + 1)
      assert.ok(q.nm >= p.nm - 1e-6, route)
      if (distance(p, q) > 0.02 && distance(q, r) > 0.02)
        assert.ok(turnAt(p, q, r) < 45, route + ' turns ' + Math.round(turnAt(p, q, r)))
    }
    assert.ok(Math.abs(track.at(-1)!.nm - plan.nm) < 1e-6, route)
  }
})
test('US airports use published paths and high airports start at their own height', () => {
  const { plan, chosen } = flight(airport('SFO'), airport('JFK'))
  assert.ok(plan.flight!.departure)
  assert.match(plan.flight!.arrival, new RegExp(chosen.landing!.id))
  assert.equal(flightState(flight(airport('DEN'), airport('SFO')).plan, 0).altitude > 5000, true)
})
test('waypoint progress counts up to the destination', () => {
  const { plan } = flight(airport('SFO'), airport('JFK'))
  let last = 0
  for (let k = 0; k <= 500; k++) {
    const p = waypointProgress(plan, k / 500)
    assert.ok(p.done >= last && p.done <= p.total && p.nm >= 0 && p.fraction >= 0 && p.fraction <= 1)
    last = p.done
  }
  assert.equal(waypointProgress(plan, 0).previous, 'SFO')
  const end = waypointProgress(plan, 1)
  assert.deepEqual([end.next, end.done, end.nm], ['JFK', end.total, 0])
})
