import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { buildNetwork, parseAirports, type Airport } from '../src/route.ts'
import { fleet, simulate } from '../src/performance.ts'
import { Airspace, track } from '../src/sectors.ts'
import { parseRunways } from '../src/runways.ts'
import { parseProcedures } from '../src/procedures.ts'
import { parseFrequencies } from '../src/frequencies.ts'

export const data = (name: string) => gunzipSync(readFileSync('public/data/' + name + '.gz')).toString()
export const airports = parseAirports(data('airports.json')),
  network = buildNetwork(data('awy.dat')),
  airspace = new Airspace(data('sectors.json')),
  runways = parseRunways(data('runways.json')),
  procedures = parseProcedures(data('procedures.json')),
  frequencies = parseFrequencies(data('frequencies.json'))
const large = airports.filter((a) => a.size === 0 && a.scheduled)
export const airport = (code: string) => airports.find((a) => a.iata === code)!
// A repeatable spread of routes, aircraft and regions.
const flights: [Airport, Airport, (typeof fleet)[number]][] = Array.from({ length: 120 }, (_, i) => [
  large[(i * 397) % large.length],
  large[(i * 211 + 57) % large.length],
  fleet[(i * 7) % fleet.length],
])
for (const [a, b] of [
  ['SFO', 'JFK'],
  ['LHR', 'FRA'],
  ['DEN', 'SLC'],
  ['JFK', 'LHR'],
  ['BKK', 'SIN'],
  ['SFO', 'OAK'],
])
  flights.push([airport(a), airport(b), fleet.find((f) => f.name === 'Boeing 787-9')!])
export const flown = flights
  .filter(([a, b]) => a !== b)
  .map(([a, b, aircraft]) => {
    const { plan } = simulate(network, airports, a, b, aircraft, 180, { runways, procedures })
    return { a, b, aircraft, plan, visits: track(plan, airspace) }
  })
