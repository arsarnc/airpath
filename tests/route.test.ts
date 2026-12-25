import { fly, flightState } from '../src/flight.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import {
  along,
  bearing,
  buildNetwork,
  distance,
  parseAirports,
  route,
} from '../src/route.ts'

const data = (file: string) => gunzipSync(readFileSync('public/data/' + file + '.gz')).toString('utf8')
const airports = parseAirports(data('airports.json'))
const network = buildNetwork(data('awy.dat'))
const get = (code: string) => airports.find((a) => a.icao === code || a.iata === code)!
test('airport lookup has IATA and ICAO pairs around the world', () => {
  assert.ok(airports.length > 11000)
  assert.equal(get('BKK'), get('VTBS'))
  assert.equal(get('KJFK'), get('JFK'))
  assert.equal(get('NRT'), get('RJAA'))
})
test('catalog lists scheduled service first, then larger fields', () => {
  for (let i = 1; i < airports.length; i++) {
    const a = airports[i - 1],
      b = airports[i]
    assert.ok(a.scheduled > b.scheduled || (a.scheduled === b.scheduled && a.size <= b.size))
  }
})
test('continental, Asian and Pacific routes follow dataset edges', () => {
  for (const [origin, dest] of [
    ['SFO', 'JFK'],
    ['BKK', 'NRT'],
    ['SIN', 'BKK'],
    ['SYD', 'AKL'],
    ['LAX', 'HND'],
  ]) {
    const a = get(origin),
      b = get(dest)
    const plan = route(network, a, b)
    assert.equal(plan.direct, false)
    assert.ok(plan.nm >= distance(a, b))
    assert.ok(plan.nm < 1.35 * distance(a, b))
    assert.equal(plan.stops[1].via, 'Direct')
    assert.equal(plan.stops.at(-1)!.via, 'Direct')
    for (let i = 2; i < plan.stops.length - 1; i++) {
      const start = plan.stops[i - 1],
        end = plan.stops[i]
      const j = network.fixes.findIndex(
        (p) => p.code === start.code && p.lat === start.lat && p.lon === start.lon,
      )
      assert.ok(
        network.edges[j].some((e) => e.via === end.via && distance(network.fixes[e.to], end) < 0.001),
      )
    }
  }
})
test('North Atlantic example tracks are directional', () => {
  const east = route(network, get('JFK'), get('LHR'))
  const west = route(network, get('LHR'), get('JFK'))
  assert.ok(east.nat && west.nat)
  assert.ok(east.stops.some((p) => p.via === 'NAT Z'))
  assert.ok(west.stops.some((p) => p.via === 'NAT D'))
})
test('direct fallback for no nearby airways and very short flights', () => {
  const a = get('HND'),
    b = get('SFO')
  const direct = route({ fixes: [], edges: [] }, a, b)
  assert.ok(direct.direct)
  assert.equal(direct.nm, distance(a, b))
  assert.equal(direct.stops.length, 2)
  assert.ok(route(network, get('SFO'), get('OAK')).direct)
})
test('great-circle interpolation crosses the date line along the short arc', () => {
  const a = { lat: 0, lon: 179 },
    b = { lat: 0, lon: -179 }
  assert.ok(Math.abs(distance(a, b) - 120) < 0.1)
  assert.equal(bearing(a, b), 90)
  assert.ok(Math.abs(along(a, b, 0.5).lon) > 179.9999)
})
test('playback starts and ends at rest and advances along the route', () => {
  const a = get('NRT'),
    b = get('LAX'),
    plan = route(network, a, b)
  let last = -1
  for (let k = 0; k <= 1000; k++) {
    const state = flightState(plan, k / 1000)
    assert.ok(state.nm >= last)
    assert.ok(Number.isFinite(state.heading) && state.speed >= 0 && state.altitude >= 0)
    if (k === 0 || k === 1000) {
      assert.ok(distance(state.point, k === 0 ? a : b) < 1e-6)
      assert.equal(state.speed, 0)
      assert.equal(state.altitude, 0)
    }
    last = state.nm
  }
  assert.ok(Math.abs(last - plan.nm) < 1e-6)
})
