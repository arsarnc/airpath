import { Airspace, track, findTransfers } from '../src/sectors.ts'
import { rangeBands, radialPoint } from '../src/range.ts'
import { flightState } from '../src/flight.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { buildNetwork, parseAirports, route, distance } from '../src/route.ts'
import { diversionModel, eligible, fleet, simulate, recommendStop } from '../src/performance.ts'

const data = (name: string) => gunzipSync(readFileSync('public/data/' + name + '.gz')).toString()
const airports = parseAirports(data('airports.json')),
  network = buildNetwork(data('awy.dat'))
const airport = (code: string) => airports.find((a) => a.iata === code)!
const dreamliner = fleet.find((a) => a.name === 'Boeing 787-9')!
const neo = fleet.find((a) => a.name === 'Airbus A320neo')!
const flight = (a: string, b: string, limit: number, aircraft = dreamliner) =>
  simulate(network, airports, airport(a), airport(b), aircraft, limit)

test('airport metadata and profile-specific diversion filters', () => {
  const jfk = airport('JFK')
  assert.ok(jfk.runway > 12000)
  assert.ok(eligible(jfk, dreamliner))
  assert.ok(!eligible({ ...jfk, scheduled: false }, dreamliner))
  assert.ok(!eligible({ ...jfk, runway: 7000 }, dreamliner))
  assert.ok(eligible({ ...jfk, runway: 7000 }, neo))
  assert.ok(!eligible({ ...jfk, size: 2 }, neo))
})
test('only the middle of an ocean leg can exceed the limit, including across the date line', () => {
  const a = { ...airport('JFK'), lat: 0, lon: 170 },
    b = { ...airport('LHR'), lat: 0, lon: -170 }
  const short = diversionModel([a, b], dreamliner, 60)
  assert.equal(short.radius, 420)
  assert.equal(short.nearest({ lat: 0, lon: -179 }).airport, b)
  assert.equal(short.nearest(a).nm, 0)
  assert.equal(short.nearest(b).nm, 0)
  assert.equal(short.allows(a, b), false)
  assert.equal(diversionModel([a, b], dreamliner, 90).allows(a, b), true)
})
test('an ETOPS retry changes the Atlantic route and checks every leg including connectors', () => {
  const original = flight('JFK', 'LHR', 180),
    limited = flight('JFK', 'LHR', 90)
  assert.ok(original.withinLimits && !original.rerouted)
  assert.ok(original.worstMinutes > 90)
  assert.ok(limited.rerouted && limited.withinLimits && limited.worstMinutes <= 90)
  assert.ok(limited.plan.nm > original.plan.nm)
  assert.ok(limited.plan.nm <= dreamliner.range)
  const model = diversionModel(airports, dreamliner, 90)
  limited.plan.stops.slice(1).forEach((p, i) => assert.ok(model.allows(limited.plan.stops[i], p)))
})
test('uncovered ocean segments stay flagged instead of bypassing the limit with a direct route', () => {
  const fail = flight('SFO', 'HNL', 120),
    pass = flight('SFO', 'HNL', 180)
  assert.ok(!fail.withinLimits && !fail.overRange && fail.gaps.length > 0)
  assert.equal(fail.plan, fail.original)
  assert.ok(fail.gaps[0].start > 0 && fail.gaps[0].end < fail.plan.nm)
  assert.ok(pass.withinLimits)
  assert.equal(
    route({ fixes: [], edges: [] }, airport('SFO'), airport('HNL'), {
      range: 3000,
      allows: () => false,
    }),
    null,
  )
})
test('aircraft changes flight time and range, with no unnecessary reroute on covered flights', () => {
  const short = flight('SFO', 'JFK', 60, neo),
    long = flight('SFO', 'JFK', 180)
  assert.ok(short.withinLimits && long.withinLimits)
  assert.equal(short.plan.nm, long.plan.nm)
  assert.ok(short.plan.minutes > long.plan.minutes)
  assert.ok(flight('LAX', 'NRT', 180, neo).overRange)
  assert.ok(flight('LAX', 'NRT', 180).withinLimits)
})

test('each profile has distinct identity and positive performance defaults', () => {
  assert.equal(new Set(fleet.map((a) => a.name)).size, fleet.length)
  assert.ok(fleet.length >= 70)
  for (const a of fleet) {
    assert.ok(a.range > 0 && a.diversion > 0 && a.cruise > a.diversion && a.runway > 0)
    assert.ok(a.ceiling > 0 && a.engines >= 2)
  }
})
test('range boundaries across the poles, date line and far hemisphere stay at the given distance', () => {
  for (const origin of [airport('SFO'), airport('AKL'), airport('KEF'), airport('SIN')]) {
    for (const nm of [724, 3400, 5400, 8300, 9700]) {
      const disk = rangeBands(origin, nm)
      for (const { lat, span } of disk.bands) {
        for (const sign of [-1, 1])
          assert.ok(Math.abs(distance(origin, { lat, lon: origin.lon + sign * span }) - nm) < 1e-4)
      }
      for (const theta of [0, 1, 2, 3, 4, 5]) {
        const p = radialPoint(origin, Math.cos(theta) * nm, Math.sin(theta) * nm)
        assert.ok(Math.abs(distance(origin, p) - nm) < 1e-6)
      }
    }
  }
})
test('a Pacific refueling stop has separately verified legs and flight states', async () => {
  const base = flight('NRT', 'LAX', 180, neo)
  const result = await recommendStop(network, airports, airport('NRT'), airport('LAX'), base)
  assert.ok(result)
  const { simulation, airport: via } = result
  assert.ok(eligible(via, neo))
  const { plan } = simulation
  const [a, b] = plan.legs!
  assert.ok(simulation.withinLimits && simulation.worstMinutes <= 180)
  assert.ok(plan.nm > neo.range && a.nm <= neo.range && b.nm <= neo.range)
  assert.equal(plan.minutes, a.minutes + b.minutes)
  const stop = flightState(plan, a.minutes / plan.minutes)
  assert.ok(distance(stop.point, via) < 1e-6)
  assert.equal(stop.altitude, via.elevation)
  assert.equal(stop.speed, 0)
  assert.ok(flightState(plan, (a.minutes + 10) / plan.minutes).altitude > 10000)
  assert.equal(flightState(plan, 1).nm, plan.nm)
  assert.equal(flightState(plan, 1).altitude, airport('LAX').elevation)
})
test('no impossible two-leg or ETOPS-incompatible stop suggested', async () => {
  const tiny = fleet.find((a) => a.name === 'ATR 72-600')!
  for (const [x, y, model, limit] of [
    ['NRT', 'LAX', tiny, 180],
    ['SFO', 'HNL', dreamliner, 120],
  ] as const) {
    const result = await recommendStop(
      network,
      airports,
      airport(x),
      airport(y),
      flight(x, y, limit, model),
    )
    assert.equal(result, null)
  }
})

const atc = new Airspace(data('sectors.json'))
test('sector bands respect the vertical boundary, region fallback and date line', () => {
  const shape = [179, -2, -179, -2, -179, 2, 179, 2].map((x) => x * 3600)
  const data = new Airspace(
    JSON.stringify([
      ['low', 'Low', '122.300', 'Low', 'CTR', 0, 289, shape],
      ['high', 'High', '122.450', 'High', 'CTR', 290, 410, shape],
      ['region', 'Region', '', 'Region', 'FIR', 0, 999, shape],
    ]),
  )
  const p = { lat: 0, lon: -179.7 }
  assert.equal(data.at(p, 28999)?.id, 'low')
  assert.equal(data.at(p, 29000)?.id, 'high')
  assert.equal(data.at({ ...p, lon: 179.8 }, 42000)?.id, 'region')
  assert.equal(data.at({ ...p, lon: 0 }, 35000), undefined)
})
test('Bangkok to Singapore uses controller changes with verified channels', () => {
  const { plan } = flight('BKK', 'SIN', 180)
  const visits = track(plan, atc)
  const changes = findTransfers(plan, visits)
  assert.ok(changes.length >= 4)
  const transfer = changes.find((t) => t.visit.sector.frequency === '123.950')!
  assert.ok(transfer)
  assert.equal(transfer.visit.sector.name, 'Bangkok Control')
})
test('radio stays quiet for same-channel blocks and broad regions, and splits at refueling', async () => {
  const { plan } = flight('SFO', 'JFK', 180)
  const visits = track(plan, atc)
  const coarse = visits.find((v) => v.sector?.id === 'nodata/KZDV')!
  assert.equal(coarse.sector?.frequency, '')
  assert.ok(!findTransfers(plan, visits).some((t) => t.visit === coarse))
  const pair = [
    { ...visits[1], start: 20, end: 35 },
    { ...visits[1], start: 35, end: 55 },
  ]
  assert.equal(findTransfers(plan, pair).length, 1)
  const via = await recommendStop(
    network,
    airports,
    airport('NRT'),
    airport('LAX'),
    flight('NRT', 'LAX', 180, neo),
  )
  const joined = via!.simulation.plan,
    chain = track(joined, atc)
  const start = joined.legs![0].minutes
  assert.equal(chain.find((v) => v.leg === 1)!.start, start)
  assert.ok(!findTransfers(joined, chain).some((t) => Math.abs(t.minute - start) < 1))
})
