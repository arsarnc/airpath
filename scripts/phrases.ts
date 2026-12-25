// List every phrase the radio script can say, for whole-phrase recordings.
//   node scripts/phrases.ts      writes docs/review/phrases.csv
// Phrases come from the data and from running the script itself, not from sample routes.
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { fleet } from '../src/fleet.ts'
import {
  altitudePhrase,
  countryRegion,
  facilityPhrase,
  frequencyPhrase,
  isUS,
  nearField,
  phrase,
  runwayPhrase,
  sectorRegion,
  type Phrase,
  type Region,
} from '../src/phraseology.ts'
import { fly } from '../src/flight.ts'
import { parseFrequencies, type Frequencies } from '../src/frequencies.ts'
import { parseAirports, route, type Airport } from '../src/route.ts'
import { chooseRunway, parseRunways, type Runway, type Runways } from '../src/runways.ts'
import { radioScript, type Call } from '../src/script.ts'
import { Airspace, type Sector } from '../src/sectors.ts'

export type Entry = { voice: 'controller' | 'pilot'; type: string; text: string; spoken: string }
type Voice = Entry['voice']

// The comma-separated parts of a call, each of which would be one recording.
export function parts(call: Call) {
  const spoken = call.words.join(' ').split(' , ')
  return call.text
    .slice(0, -1)
    .split(', ')
    .map((text, i) => ({
      voice: (call.speaker === 'Pilot' ? 'pilot' : 'controller') as Voice,
      // Undo the capital at the start of a sentence.
      text: /^[a-z]/.test(spoken[i]) && !/^\d/.test(text) ? text[0].toLowerCase() + text.slice(1) : text,
      spoken: spoken[i].replaceAll('name:', ''),
    }))
}

export function listPhrases(
  airports: Airport[],
  airspace: Airspace,
  runways: Runways,
  frequencies: Frequencies,
) {
  const list = new Map<string, Entry>()
  const add = (type: string, voices: Voice[], ...phrases: Phrase[]) => {
    const text = phrases.map((p) => p.text).join(' ')
    const spoken = phrases.flatMap((p) => p.words).join(' ').replaceAll('name:', '')
    for (const voice of voices) {
      const key = voice + ' ' + spoken
      if (!list.has(key)) list.set(key, { voice, type, text, spoken })
    }
  }
  const both: Voice[] = ['controller', 'pilot']

  // Run the script on a few flights to find the fixed phrases.
  const place = (country: string, code: string, size: number) =>
    ({ code, iata: code, icao: code, country, lat: 0, lon: code === 'A' ? 0 : 20, elevation: 0, size }) as Airport
  for (const country of ['US', 'FR'])
    for (const size of [0, 1])
      for (const ils of [true, false, undefined]) {
        // Undefined stands for an airport that is missing from the runway data.
        const field = (code: string): Runway[] =>
          ils === undefined
            ? []
            : [{ id: '09', course: 90, length: 9999, elevation: 0, ils, lat: 0, lon: code === 'A' ? 0 : 20, paved: true }]
        const strips: Runways = new Map(['A', 'B'].map((code) => [code, field(code)]))
        const from = place(country, 'A', size),
          to = place(country, 'B', size)
        const plan = route({ fixes: [], edges: [] }, from, to)
        fly(plan, fleet[0], { from, to, runways: strips, procedures: new Map() })
        for (const { voice, text, spoken } of radioScript(plan, [], undefined, [from, to], strips, 0).flatMap(parts))
          if (!/runway|\d{3}/.test(text)) {
            const key = voice + ' ' + spoken
            if (!list.has(key)) list.set(key, { voice, type: 'Standard phrase', text, spoken })
          }
      }

  add('Standard phrase', ['controller'], phrase('roger'))

  // A check-in can come at any height in the climb or descent. Assigned altitudes are whole
  // thousands: up to the highest cruise level, and down to the approach at the highest airport.
  const top = Math.max(...fleet.map((f) => f.ceiling))
  const range = (low: number, high: number, step: number) =>
    Array.from({ length: (high - low) / step + 1 }, (_, i) => low + i * step)
  const altitudes = new Map([
    ['pilot|leaving', range(1000, top, 100)],
    ['pilot|climbing to', range(3000, top, 1000)],
    ['pilot|climb to', range(3000, top, 1000)],
    ['controller|climb to', range(3000, top, 1000)],
    ['pilot|descending to', range(2000, 19000, 1000)],
    ['pilot|descend to', range(2000, 19000, 1000)],
    ['controller|descend to', range(2000, 19000, 1000)],
    ['pilot|', range(3000, top, 1000)],
  ])
  // Every combination of units: US, Canada, Japan, elsewhere, and near a high airport.
  const regions = [...['US', 'CA', 'JP', 'FR'].map(countryRegion), nearField(countryRegion('FR'), 14500)]
  for (const [key, values] of altitudes) {
    const [voice, verb] = key.split('|') as [Voice, string]
    for (const region of regions)
      for (const feet of values) {
        const local = region.us
          ? verb.replace(/^(climb|descend) to$/, '$1 and maintain') || (feet < region.transition ? 'level' : '')
          : verb.replace('leaving', 'passing')
        add('Altitude: ' + (local || 'level'), [voice], ...(local ? [phrase(local)] : []), altitudePhrase(feet, region))
      }
  }

  // Facilities and frequencies
  const usable = airspace.blocks.filter((s) => s.frequency && ['CTR', 'APP'].includes(s.type))
  const near = (a: Sector, b: Sector) =>
    a.west < b.east + 1 && b.west < a.east + 1 && a.south < b.north + 1 && b.south < a.north + 1
  // Include areas without a frequency, where the controller has no name.
  const american = airspace.blocks.filter(isUS),
    foreign = airspace.blocks.filter((s) => !isUS(s))
  for (const sector of usable) {
    const region = sectorRegion(sector)
    add('Frequency', both, frequencyPhrase(sector.frequency, region))
    // Near a border, the neighbor reads the frequency in their own style.
    if ((region.us ? foreign : american).some((s) => near(s, sector)))
      add('Frequency', both, frequencyPhrase(sector.frequency, { ...region, us: !region.us }))
    if (sector.type !== 'CTR' || /radio|oceanic/i.test(sector.name)) continue
    add('Facility name', both, facilityPhrase(sector.name))
    add('Contact facility', ['controller'], phrase('contact'), facilityPhrase(sector.name))
  }
  // Published frequencies at airports with scheduled flights. The few others are read digit by digit.
  for (const airport of airports) {
    const published = frequencies.get(airport.icao || airport.iata)
    if (!airport.scheduled || !published) continue
    const region = countryRegion(airport.country)
    const { towers, departure, approach } = published
    for (const frequency of [...towers.map((t) => t[0]), departure, approach])
      if (frequency) add('Airport frequency', both, frequencyPhrase(frequency, region))
    // A neighbor across a border can hand the flight to approach.
    const { lat, lon } = airport
    const beside = (s: Sector) => lon > s.west - 1 && lon < s.east + 1 && lat > s.south - 1 && lat < s.north + 1
    if (approach && (region.us ? foreign : american).some(beside))
      add('Airport frequency', both, frequencyPhrase(approach, { ...region, us: !region.us }))
  }
  for (const name of ['Center', 'Control']) {
    add('Contact facility', both, phrase('contact'), phrase(name))
    add('Facility name', both, phrase(name))
  }

  // Every runway that can be chosen, for any aircraft and direction
  const minimums = [...new Set(fleet.map((f) => f.runway))]
  for (const airport of airports) {
    // Only paved runways are named.
    if (!runways.get(airport.icao || airport.iata)?.some((r) => r.paved)) continue
    const region: Region = countryRegion(airport.country)
    const takeoff = new Set<string>(),
      landing = new Set<string>()
    for (const minimum of minimums)
      for (let heading = 0; heading < 360; heading += 5) {
        takeoff.add(chooseRunway(runways, airport, heading, minimum, false)!.id)
        const arrival = chooseRunway(runways, airport, heading, minimum, true)!
        landing.add(arrival.id + (arrival.ils ? ' ILS' : ''))
      }
    for (const id of takeoff) add('Runway', both, runwayPhrase(id, region))
    for (const entry of landing) {
      const [id, ils] = entry.split(' ')
      const strip = runwayPhrase(id, region)
      add('Runway', both, strip)
      const kind = ils || (airport.size ? '' : region.us ? 'RNAV' : 'RNP')
      for (const verb of ['expect', 'cleared']) {
        const title = verb === 'expect' ? 'Expect approach' : 'Approach clearance'
        if (!kind) add(title, both, phrase(verb + ' visual approach'), strip)
        else if (region.us) add(title, both, phrase(verb + ' ' + kind), strip, phrase('approach'))
        else add(title, both, phrase(verb + ' ' + kind + ' approach'), strip)
      }
    }
  }
  return list
}

export const read = (name: string) => gunzipSync(readFileSync('public/data/' + name + '.gz')).toString()
export const csv = (rows: (string | number)[][]) =>
  rows.map((row) => row.map((v) => (/[",\n]/.test(String(v)) ? '"' + String(v).replaceAll('"', '""') + '"' : v)).join(',')).join('\n') + '\n'

if (import.meta.main) {
  const list = listPhrases(
    parseAirports(read('airports.json')),
    new Airspace(read('sectors.json')),
    parseRunways(read('runways.json')),
    parseFrequencies(read('frequencies.json')),
  )
  const rows = [...list.values()].sort(
    (a, b) =>
      a.voice.localeCompare(b.voice) ||
      a.type.localeCompare(b.type) ||
      a.text.localeCompare(b.text, 'en', { numeric: true }),
  )
  writeFileSync(
    'docs/review/phrases.csv',
    csv([
      ['Number', 'Voice', 'Type', 'On screen', 'Spoken'],
      ...rows.map((r, i) => [i + 1, r.voice, r.type, r.text, r.spoken]),
    ]),
  )
  const counts: Record<string, Record<string, number>> = {}
  for (const { voice, type } of rows) ((counts[type] ??= { controller: 0, pilot: 0 })[voice] as number)++
  console.table(counts)
  console.log(rows.length, 'phrases')
}
