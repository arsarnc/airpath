// Build a page for reviewing the runways, calls and flight paths of each airport.
//   node scripts/phrases.ts && node scripts/review.ts      writes public/review/index.html
// Needs .cache/approaches.json.gz. See docs/guide.md.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'
import { build } from 'vite'
import { callTimes, flightState, fly } from '../src/flight.ts'
import { fleet } from '../src/fleet.ts'
import { countryRegion } from '../src/phraseology.ts'
import { parseProcedures, type Point, type Procedure } from '../src/procedures.ts'
import { distance, parseAirports, type Plan } from '../src/route.ts'
import { parseFrequencies } from '../src/frequencies.ts'
import { parseRunways } from '../src/runways.ts'
import { radioScript } from '../src/script.ts'
import { Airspace } from '../src/sectors.ts'
import { csv, listPhrases, read } from './phrases.ts'
import { flight as nearAirport } from './review-path.ts'

const airports = parseAirports(read('airports.json')),
  airspace = new Airspace(read('sectors.json')),
  runways = parseRunways(read('runways.json')),
  procedures = parseProcedures(read('procedures.json')),
  frequencies = parseFrequencies(read('frequencies.json'))
const estimated: Record<string, { estimated: boolean }[]> = JSON.parse(
  gunzipSync(readFileSync('.cache/approaches.json.gz')).toString(),
)

const jet = fleet.find((f) => f.name === 'Boeing 787-9')!,
  narrow = fleet.find((f) => f.name === 'Airbus A320neo')!,
  prop = fleet.find((f) => f.name === 'ATR 72-600')!
const directions = [0, 45, 90, 135, 180, 225, 270, 315]
const turn = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)
const rows = airports
  .filter((a) => a.scheduled)
  .sort((a, b) => a.size - b.size || a.code.localeCompare(b.code))
  .map((airport) => {
    const key = airport.icao || airport.iata
    const known = (runways.get(key) ?? []).filter((r) => r.paved)
    const longest = Math.max(0, ...known.map((r) => r.length))
    const aircraft = longest >= jet.runway ? jet : longest >= narrow.runway ? narrow : prop
    const calls: Record<string, [who: string, text: string, when: string][]> = {}
    const real = procedures.get(key)
    const chosen = directions.map((heading) => {
      const flight = (arriving: boolean) => {
        const plan = nearAirport(airport, heading, arriving, aircraft, known, real)
        const far = { ...airport, ...plan.stops[arriving ? 0 : 1], code: 'FAR', iata: 'FAR', icao: 'FAR' }
        const ends = arriving ? [far, airport] : [airport, far]
        const all = radioScript(plan, [], airspace, ends, runways, aircraft.runway, frequencies)
        const mine = arriving
          ? all.filter((c) => c.sector === airport.code)
          : all.filter((c) => c.exchange <= 2)
        const id = mine.map((c) => c.text.match(/runway (\d+[LCR]?)/i)?.[1]).find(Boolean)
        const runway = id ? id.padStart(/\d\d/.test(id) ? 0 : id.length + 1, '0') : ''
        calls[(arriving ? 'A' : 'D') + runway] ??= mine.map((c) => {
          const { altitude, speed, remaining } = flightState(plan, c.minute / plan.minutes)
          const height = (Math.round(altitude / 10) * 10).toLocaleString('en-US')
          const place = arriving ? ', ' + Math.round(remaining) + ' NM to go' : ''
          return [c.speaker, c.text, height + ' ft, ' + Math.round(speed) + ' kt' + place]
        })
        return runway
      }
      return [flight(false), flight(true)]
    })
    const unit = airspace.at(airport, Math.max(4000, airport.elevation + 3000))
    const listed = frequencies.get(key)?.approach
    const approach =
      unit?.type === 'APP' && unit.frequency ? unit.name + ' ' + unit.frequency : listed ? 'Approach ' + listed : ''
    const course = (id: string) => known.find((r) => r.id === id)?.course
    const elevation = airport.elevation
    const issues: string[] = []
    if (!known.length) issues.push('No runway data, so the calls leave out the runway.')
    else {
      const landings = [...new Set(chosen.map((c) => c[1]))]
      const ils = (id: string) => runways.get(key)?.find((r) => r.id === id)?.ils
      if (airport.size === 0 && !known.some((r) => ils(r.id)))
        issues.push('Large airport with no ILS in the data, so it gets a satellite (RNAV or RNP) approach instead.')
      else if (airport.size === 0 && landings.some((id) => !ils(id)))
        issues.push('Some directions get a satellite approach because the runway has no ILS in the data.')
      const flows = chosen.filter(([out, back]) => turn(course(out) ?? 0, course(back) ?? 0) > 120).length
      if (flows)
        issues.push(
          'Takeoffs and landings use opposite ends for ' + flows + ' of 8 directions. Real airports use one flow at a time.',
        )
      const steep = chosen.filter(([out], i) => turn(course(out) ?? 0, directions[i]) > 90).length
      if (steep) issues.push('Takeoff faces away from the route for ' + steep + ' of 8 directions.')
      if (estimated[key]?.some((r) => r.estimated)) issues.push('Some runway positions are estimates.')
    }
    if (airport.size === 0 && !approach) issues.push('No approach frequency in the data.')
    const pack = (list: Procedure[] = []) => list.map((p): [string, string[], Point[]] => [p.name, p.runways, p.points])
    return {
      code: airport.code,
      icao: airport.icao,
      city: airport.city,
      name: airport.name,
      country: airport.country,
      us: countryRegion(airport.country).us,
      size: airport.size,
      lat: airport.lat,
      lon: airport.lon,
      elevation,
      aircraft: [aircraft.name, aircraft.cruise, aircraft.ceiling, aircraft.runway],
      approach,
      runways: known.map((r) => [r.id, r.lat, r.lon, Math.round(r.course), r.length, r.ils ? 1 : 0, r.elevation]),
      chosen,
      calls,
      finals: pack(real?.finals),
      departures: pack(real?.departures),
      arrivals: pack(real?.arrivals),
      issues,
    }
  })

// The same moments as before the flight model changed, for a direct flight from SFO to JFK.
const [sfo, jfk] = ['SFO', 'JFK'].map((code) => airports.find((a) => a.iata === code)!)
const nm = distance(sfo, jfk)
const example: Plan = {
  stops: [sfo, jfk].map((a, i) => ({ lat: a.lat, lon: a.lon, code: a.code, via: '', nm: i * nm })),
  nm,
  minutes: 0,
  direct: true,
  nat: false,
}
fly(example, jet, { from: sfo, to: jfk, runways, procedures })
const at = (minute: number, toGo = true) => {
  const { altitude, speed, remaining } = flightState(example, minute / example.minutes)
  const height = (Math.round(altitude / 10) * 10).toLocaleString('en-US')
  return height + ' ft at ' + Math.round(speed) + ' kt' + (toGo ? ', ' + Math.round(remaining) + ' NM to go' : '')
}
const times = callTimes(example)
const moments = [
  ['1 minute after takeoff begins', '1,460 ft at 20 kt', at(1, false), 'About 1,000 ft at 160 kt'],
  ['Contact Approach', '18,200 ft, 27 NM to go', at(times.approach), 'About 11,000 ft, 40 NM to go'],
  ['Cleared for the approach', '11,550 ft at 162 kt, 11 NM to go', at(times.clearance), 'About 3,000 to 4,000 ft at 180 kt, 11 to 15 NM to go'],
  ['Cleared to land', '6,400 ft at 90 kt, 3 NM to go', at(times.tower + 0.4), 'About 1,000 to 2,000 ft at 140 to 160 kt, 3 to 6 NM to go'],
]
// Bundle the app's own flight code, so the page draws what the app flies.
const bundle = await build({
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  build: { write: false, lib: { entry: 'scripts/review-path.ts', formats: ['iife'], name: 'path' } },
})
const code = ([bundle].flat()[0] as { output: { code: string }[] }).output[0].code
const phrases = [...listPhrases(airports, airspace, runways, frequencies).values()].map((p) => [p.voice, p.type, p.text, p.spoken])
const packed = gzipSync(JSON.stringify({ airports: rows, phrases }), { level: 9 }).toString('base64')
mkdirSync('public/review', { recursive: true })
writeFileSync(
  'public/review/index.html',
  readFileSync(new URL('./review.html', import.meta.url), 'utf8')
    .replace('__MOMENTS__', moments.map((m) => '    <tr><td>' + m.join('</td><td>') + '</td></tr>').join('\n'))
    .replace('__CODE__', () => code)
    .replace('__DATA__', () => packed),
)
writeFileSync(
  'docs/review/airports.csv',
  csv([
    ['Code', 'ICAO', 'City', 'Country', 'Size', 'Elevation ft', 'Runways', 'Takeoff N/NE/E/SE/S/SW/W/NW', 'Landing from N/NE/E/SE/S/SW/W/NW', 'Approach unit', 'Published paths', 'To check'],
    ...rows.map((a) => [
      a.code,
      a.icao,
      a.city,
      a.country,
      ['Large', 'Medium', 'Small'][a.size],
      a.elevation,
      a.runways.map((r) => r[0] + (r[5] ? ' ILS' : '')).join(' '),
      a.chosen.map((c) => c[0] || '-').join('/'),
      a.chosen.map((c) => c[1] || '-').join('/'),
      a.approach,
      a.finals.length || a.departures.length || a.arrivals.length ? 'FAA' : '',
      a.issues.join(' '),
    ]),
  ]),
)
const count = (f: (a: (typeof rows)[number]) => unknown) => rows.filter(f).length
console.log({
  airports: rows.length,
  large: count((a) => !a.size),
  withRunways: count((a) => a.runways.length),
  withFaaPaths: count((a) => a.finals.length || a.departures.length || a.arrivals.length),
  largeWithoutIls: count((a) => a.issues.some((i) => i.startsWith('Large airport'))),
  oppositeFlow: count((a) => a.issues.some((i) => i.startsWith('Takeoffs'))),
  phrases: phrases.length,
  pageMB: (packed.length / 1e6).toFixed(1),
})
