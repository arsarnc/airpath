import { callTimes, flightState } from './flight.ts'
import { towerFrequency, type Frequencies } from './frequencies.ts'
import type { Airport, Plan } from './route.ts'
import {
  controllerAt,
  findTransfers,
  type Airspace,
  type Sector,
  type Visit,
} from './sectors.ts'
import {
  altitudePhrase,
  callsign,
  countryRegion,
  facilityPhrase,
  frequencyPhrase,
  nearField,
  phrase,
  runwayPhrase,
  sectorRegion,
  type Phrase,
  type Region,
} from './phraseology.ts'
import { legRunways, type Runways } from './runways.ts'

// The simulated radio calls, with regional wording and runways.
export type Call = {
  minute: number
  sector: string
  speaker: string
  text: string
  // The recorded words that speak the text. See voice.ts.
  words: string[]
  // Calls that share an exchange belong together: an instruction and its reply.
  exchange: number
}
type Line = [speaker: string, ...parts: Phrase[][]]
type Contact = { name: string; phrase: Phrase; region: Region; generic: boolean }

const pilot = 'Pilot'
// Minutes between calls in an exchange. The player queues the few calls that run longer.
const gap = 0.135
const thousand = (feet: number, round = Math.ceil) => round(feet / 1000) * 1000

export function radioScript(
  plan: Plan,
  visits: Visit[],
  airspace: Airspace | undefined,
  // Origin, refueling stop if any, and destination.
  airports: Airport[],
  runways: Runways,
  minimumRunway: number,
  frequencies: Frequencies = new Map(),
): Call[] {
  const transfers = findTransfers(plan, visits)
  const calls: Call[] = []
  let start = 0,
    exchange = 0
  for (const [index, leg] of (plan.legs ?? [plan]).entries()) {
    const from = airports[index],
      to = airports[index + 1]
    const ground = leg.flight!.elevations
    const origin = nearField(countryRegion(from.country), ground[0]),
      destination = nearField(countryRegion(to.country), ground[1])
    const short = leg.minutes < 15
    const times = callTimes(leg)
    const { departure, handover, climbed, descent, approach, target, platform } = times
    const altitude = (t: number) => flightState(leg, t / leg.minutes).altitude
    const { cruise } = leg.flight!
    const place = (t: number) =>
      t < handover ? from.code : t >= approach ? to.code : from.code + '–' + to.code

    function say(t: number, lines: Line[]) {
      exchange++
      lines.forEach(([speaker, ...parts], i) => {
        const text = parts.map((part) => part.map((p) => p.text).join(' ')).join(', ')
        calls.push({
          minute: start + t + i * gap,
          sector: place(t),
          speaker,
          text: text[0].toUpperCase() + text.slice(1) + '.',
          // A comma is a short pause.
          words: parts.flatMap((part, i) => [...(i ? [','] : []), ...part.flatMap((p) => p.words)]),
          exchange,
        })
      })
    }
    const climb = (feet: number, region: Region) => [
      phrase(region.us ? 'climb and maintain' : 'climb to'),
      altitudePhrase(feet, region),
    ]
    const descend = (feet: number, region: Region) => [
      phrase(region.us ? 'descend and maintain' : 'descend to'),
      altitudePhrase(feet, region),
    ]
    // US pilots add "level" to an altitude, but a flight level speaks for itself.
    const level = (feet: number, region: Region) => {
      const height = altitudePhrase(feet, region)
      return region.us && feet < region.transition ? [phrase('level'), height] : [height]
    }
    const generic = (region: Region): Contact => {
      const name = region.us ? 'Center' : 'Control'
      return { name, phrase: phrase(name), region, generic: true }
    }

    // Takeoff
    const chosen = legRunways(leg, from, to, runways, minimumRunway)
    // The radio only names paved runways.
    const takeoff = chosen.takeoff?.paved ? chosen.takeoff : undefined,
      landing = chosen.landing?.paved ? chosen.landing : undefined
    const own = callsign(origin),
      arriving = callsign(destination)
    const takeoffRunway = takeoff ? [[runwayPhrase(takeoff.id, origin)]] : []
    const landingRunway = landing ? [runwayPhrase(landing.id, destination)] : []
    const published = (airport: Airport) => frequencies.get(airport.icao || airport.iata)
    // "Contact Tower", with the frequency if known. The pilot reads back just the frequency.
    const contactUnit = (unit: string, frequency: string, region: Region): [Phrase[][], Phrase] => {
      const contact = phrase('contact ' + unit),
        channel = frequency && frequencyPhrase(frequency, region)
      return channel ? [[[contact], [channel]], channel] : [[[contact]], contact]
    }
    const cleared = [...takeoffRunway, [phrase('cleared for takeoff')]]
    say(0, [
      ['Tower', [own], ...cleared],
      [pilot, ...cleared, [own]],
    ])

    if (!short) {
      const [elevation, field] = ground
      const changes = transfers.filter((t) => t.leg === index)
      // Where the data only outlines a region, hand over to a center without a frequency.
      const unnamed = !changes[0]?.instructed
      const firstContact = unnamed ? handover + 0.6 : changes[0].minute - start

      // Departure
      const passing = altitude(departure + 2 * gap)
      const initial = Math.min(cruise, thousand(Math.max(elevation, passing) + 3000))
      let limit = Math.min(cruise, 23000)
      if (altitude(firstContact) > limit - 1500) limit = cruise
      const leaving = phrase(origin.us ? 'leaving' : 'passing')
      const [toDeparture, departureReadback] = contactUnit(
        'Departure',
        published(from)?.departure ?? '',
        origin,
      )
      say(departure, [
        ['Tower', [own], ...toDeparture],
        [pilot, [departureReadback], [own]],
        [
          pilot,
          [phrase('Departure')],
          [own],
          [leaving, altitudePhrase(passing, origin)],
          [phrase('climbing to'), altitudePhrase(initial, origin)],
        ],
        [
          'Departure',
          [own],
          [phrase('Departure')],
          [phrase(origin.us ? 'radar contact' : 'identified')],
          climb(limit, origin),
        ],
        [pilot, climb(limit, origin), [own]],
      ])

      // En route
      let contact: Contact = {
        name: 'Departure',
        phrase: phrase('Departure'),
        region: origin,
        generic: true,
      }
      function transfer(t: number, next: Contact, assigned = '', instructed = true) {
        const { region } = next,
          sign = callsign(region)
        const height = altitudePhrase(altitude(t), region)
        const vacating = phrase(region.us ? 'leaving' : 'passing')
        const report =
          t < climbed
            ? [
                [vacating, height],
                [phrase('climbing to'), altitudePhrase(limit, region)],
              ]
            : t > descent
              ? [
                  [vacating, height],
                  [phrase('descending to'), altitudePhrase(target, nearField(region, ground[1]))],
                ]
              : [level(altitude(t), region)]
        if (instructed) {
          // The controller giving the transfer uses their own region's wording.
          const change = [phrase('contact'), next.phrase],
            current = callsign(contact.region)
          const frequency = assigned && frequencyPhrase(assigned, contact.region)
          say(t - 2 * gap, [
            [contact.name, [current], change, ...(frequency ? [[frequency]] : [])],
            [pilot, frequency ? [frequency] : change, [current]],
          ])
        }
        const higher = t < climbed && limit < cruise
        if (higher) limit = cruise
        say(t, [
          [pilot, [next.phrase], [sign], ...report],
          [next.name, [sign], [next.phrase], higher ? climb(cruise, region) : [phrase('roger')]],
          ...(higher ? [[pilot, climb(cruise, region), [sign]] as Line] : []),
        ])
        contact = next
      }
      if (unnamed) transfer(firstContact, generic(origin))
      const named = (sector: Sector): Contact => ({
        name: sector.name,
        phrase: facilityPhrase(sector.name),
        region: sectorRegion(sector),
        generic: false,
      })
      // An unnamed center only knows the frequencies nearby. Much later, the pilot checks in.
      const local = (t: number) => contact.generic && t - firstContact < 75
      const follow = (low: number, high: number) => {
        for (const { minute, visit, instructed } of changes) {
          const t = minute - start
          if (t < low || t >= high) continue
          transfer(t, named(visit.sector), visit.sector.frequency, instructed || local(t))
        }
      }
      follow(0, descent)

      // Descent. After a long gap in coverage, the pilot has to check in first.
      const lost =
        !contact.generic && !controllerAt(transfers, visits, index, start + descent)
      if (lost) contact = generic(destination)
      const sign = callsign(contact.region),
        down = descend(target, nearField(contact.region, ground[1]))
      say(descent, [
        ...(lost
          ? [
              [
                pilot,
                [contact.phrase],
                [sign],
                level(altitude(descent), contact.region),
              ] as Line,
            ]
          : []),
        [contact.name, [sign], ...(lost ? [[contact.phrase]] : []), down],
        [pilot, down, [sign]],
      ])
      follow(descent, approach)

      // Approach
      const unit = airspace?.at(to, Math.max(4000, field + 3000))
      const known = unit?.type === 'APP' && unit.frequency ? unit : undefined
      // Prefer the frequency shown on the map.
      const [toApproach, approachReadback] = contactUnit(
        'Approach',
        known?.frequency ?? published(to)?.approach ?? '',
        contact.region,
      )
      // Some approach units are listed under names such as "Posada Tower".
      const name = known && /approach|arrival|director|radar/i.test(known.name) ? known.name : 'Approach'
      const lower = platform < target ? [descend(platform, destination)] : []
      // The data lists few ILSs outside the US. Large airports without one get a satellite
      // approach, which most of them have.
      const kind = landing?.ils
        ? 'ILS'
        : landing && to.size === 0
          ? destination.us
            ? 'RNAV'
            : 'RNP'
          : ''
      // The US names the runway before the word "approach". Elsewhere it comes last.
      const type = (verb: string) =>
        !kind
          ? [phrase(verb + ' visual approach'), ...landingRunway]
          : destination.us
            ? [phrase(verb + ' ' + kind), ...landingRunway, phrase('approach')]
            : [phrase(verb + ' ' + kind + ' approach'), ...landingRunway]
      const expect = type('expect')
      const leaveSign = callsign(contact.region)
      say(approach, [
        [contact.name, [leaveSign], ...toApproach],
        [pilot, [approachReadback], [leaveSign]],
        [
          pilot,
          [phrase('Approach')],
          [arriving],
          [phrase('descending to'), altitudePhrase(target, destination)],
        ],
        [name, [arriving], [phrase('Approach')], ...lower, expect],
        [pilot, ...lower, expect, [arriving]],
      ])
      const clearance = type('cleared')
      say(times.clearance, [
        [name, [arriving], clearance],
        [pilot, clearance, [arriving]],
      ])
      const [toTower, towerReadback] = contactUnit(
        'Tower',
        towerFrequency(published(to), landing?.id),
        destination,
      )
      say(times.tower, [
        [name, [arriving], ...toTower],
        [pilot, [towerReadback], [arriving]],
        [pilot, [phrase('Tower')], [arriving], ...(landing ? [landingRunway] : [])],
        ['Tower', [arriving], ...(landing ? [landingRunway] : []), [phrase('cleared to land')]],
        [pilot, ...(landing ? [landingRunway] : []), [phrase('cleared to land')], [arriving]],
      ])
    } else {
      const clearance = [...(landing ? [landingRunway] : []), [phrase('cleared to land')]]
      say(times.landing, [
        ['Tower', [arriving], ...clearance],
        [pilot, ...clearance, [arriving]],
      ])
    }
    start += leg.minutes
  }
  return calls.sort((a, b) => a.minute - b.minute)
}
