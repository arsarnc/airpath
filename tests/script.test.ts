import test from 'node:test'
import assert from 'node:assert/strict'
import {
  altitudePhrase,
  channel,
  facilityPhrase,
  frequencyPhrase,
  isUS,
  runwayPhrase,
} from '../src/phraseology.ts'
import { towerFrequency } from '../src/frequencies.ts'
import { recommendStop, simulate, fleet } from '../src/performance.ts'
import { chooseRunway, type Runway } from '../src/runways.ts'
import { radioScript, type Call } from '../src/script.ts'
import { track, type Sector } from '../src/sectors.ts'
import { airport, airports, airspace, flown, frequencies, network, runways } from './flights.ts'

const us = { us: true, transition: 18000 },
  other = { us: false, transition: 10000 }

test('channels follow US and international number rules', () => {
  assert.equal(channel('126.475', true), '126.47')
  assert.equal(channel('133.450', true), '133.45')
  assert.equal(channel('123.400', true), '123.4')
  assert.equal(channel('132.000', true), '132.0')
  assert.equal(channel('123.950', false), '123.950')
  assert.equal(channel('118.005', false), '118.005')
  assert.equal(channel('120.500', false), '120.5')
  assert.equal(channel('118.000', false), '118.0')
  const named = (name: string, prefix: string) =>
    airspace.blocks.find((s) => s.name === name && s.id.startsWith(prefix)) as Sector
  assert.ok(isUS(named('Jacksonville Centre', 'zjx/')))
  assert.ok(!isUS(named('Gander Center', 'zqm-zqx/')))
})
test('numbers follow regional wording', () => {
  assert.equal(frequencyPhrase('133.450', us).words.join(' '), 'one three three point four five')
  assert.equal(frequencyPhrase('123.950', other).words.join(' '), 'one two three decimal niner five zero')
  assert.equal(altitudePhrase(10000, us).words.join(' '), 'one zero thousand')
  assert.equal(altitudePhrase(10000, us).text, '10,000')
  assert.equal(altitudePhrase(12549, us).words.join(' '), 'one two thousand five hundred')
  assert.equal(altitudePhrase(12700, other).text, 'flight level 127')
  assert.equal(altitudePhrase(3000, other).words.join(' '), 'three thousand feet')
  assert.equal(altitudePhrase(18000, us).words.join(' '), 'flight level one eight zero')
  assert.equal(runwayPhrase('04L', us).words.join(' '), 'runway four left')
  assert.equal(runwayPhrase('04L', other).words.join(' '), 'runway zero four left')
  assert.deepEqual(facilityPhrase('Jacksonville Centre').words, ['name:Jacksonville', 'Center'])
  assert.deepEqual(facilityPhrase('Centro Recife').words, ['name:Centro Recife'])
})
test('runways suit the direction and aircraft, and arrivals prefer an ILS', () => {
  const field = { ...airport('SFO'), icao: 'TEST' }
  const list = new Map<string, Runway[]>([
    [
      'TEST',
      [
        { id: '09', course: 90, length: 9000, elevation: 0, ils: false, paved: true, lat: 0, lon: 0 },
        { id: '27', course: 270, length: 9000, elevation: 0, ils: false, paved: true, lat: 0, lon: 0 },
        { id: '12', course: 120, length: 8000, elevation: 0, ils: true, paved: true, lat: 0, lon: 0 },
        { id: '36', course: 360, length: 4000, elevation: 0, ils: true, paved: true, lat: 0, lon: 0 },
      ],
    ],
  ])
  assert.equal(chooseRunway(list, field, 85, 7000, false)?.id, '09')
  assert.equal(chooseRunway(list, field, 85, 7000, true)?.id, '12')
  assert.equal(chooseRunway(list, field, 355, 7000, false)?.id, '27')
  assert.equal(chooseRunway(list, field, 355, 3000, false)?.id, '36')
  assert.equal(chooseRunway(list, field, 355, 20000, false)?.id, '36')
  assert.equal(chooseRunway(new Map(), field, 85, 7000, true), undefined)
  assert.ok(runways.get('KSFO')!.some((r) => r.id === '28R' && r.ils && r.length > 11000))
})

const feet = (text: string) =>
  text.startsWith('flight level ') ? 100 * +text.slice(13) : +text.replace(/,| feet/g, '')
const height = '(flight level \\d+|[\\d,]+(?: feet)?)'
const words = new Set<string>()
function check(route: string, calls: Call[], legs = 1) {
  let contact = 'Tower',
    called = ''
  assert.equal(calls.filter((c) => /cleared for takeoff/.test(c.text) && c.speaker === 'Tower').length, legs)
  assert.equal(calls.filter((c) => /cleared to land/.test(c.text) && c.speaker === 'Tower').length, legs)
  for (const [i, call] of calls.entries()) {
    const { speaker, text } = call,
      previous = calls[i - 1]
    const at = route + ' ' + call.minute.toFixed(1) + ' ' + speaker + ': ' + text
    for (const word of call.words) words.add((speaker === 'Pilot' ? 'pilot ' : 'controller ') + word)
    assert.ok(!/undefined|NaN/.test(text + call.words), at)
    if (previous) {
      assert.ok(call.minute > previous.minute, at)
      if (call.exchange !== previous.exchange)
        assert.ok(!calls.slice(i).some((c) => c.exchange === previous.exchange), at)
    }
    // Only the controller in contact speaks. The pilot changes that by calling the next one.
    if (speaker === 'Pilot') {
      const reply = previous?.exchange === call.exchange && previous.speaker !== 'Pilot'
      if (!reply) called = text.match(/^(.+?), Airpath/)![1]
    } else if (called) {
      const approach = called === 'Approach' && /approach|arrival|director|radar/i.test(speaker)
      assert.ok(speaker === called || approach, at)
      contact = speaker
      called = ''
    } else assert.equal(speaker, contact, at)
    // Every instruction is read back in the same words.
    if (speaker !== 'Pilot' && !/roger\.$/.test(text)) {
      const reply = calls[i + 1]
      assert.equal(reply.speaker, 'Pilot', at)
      const instruction = text.match(new RegExp('(?:climb|descend)(?: to| and maintain) ' + height, 'i'))
      if (instruction) assert.ok(reply.text.toLowerCase().includes(instruction[0].toLowerCase()), at)
      const frequency = text.match(/\d{3}\.\d+(?=\.$)/)
      if (frequency) assert.ok(reply.text.startsWith(frequency[0] + ','), at)
      const runway = text.match(/runway \d+[LCR]?/i)
      if (runway) assert.ok(reply.text.toLowerCase().includes(runway[0].toLowerCase()), at)
    }
    const report = text.match(
      new RegExp('(?:leaving|passing) ' + height + ', (climbing|descending) to ' + height),
    )
    if (report) {
      const [, now, direction, next] = report
      assert.ok(direction === 'climbing' ? feet(next) >= feet(now) : feet(next) <= feet(now), at)
    }
  }
}
test('the script is consistent on every route', () => {
  for (const { a, b, aircraft, plan, visits } of flown)
    check(
      a.code + '-' + b.code,
      radioScript(plan, visits, airspace, [a, b], runways, aircraft.runway, frequencies),
    )
})
test('each controller uses the wording of their own region', () => {
  const { a, b, aircraft, plan, visits } = flown.find((f) => f.a.code === 'JFK' && f.b.code === 'LHR')!
  const calls = radioScript(plan, visits, airspace, [a, b], runways, aircraft.runway, frequencies)
  const change = calls.findIndex((c) => /contact Moncton Centre/.test(c.text))
  assert.equal(calls[change].speaker, 'Center')
  assert.match(calls[change].text, /^Airpath forty-two/)
  assert.ok(calls[change].words.includes('point'))
  assert.match(calls[change + 1].text, /Airpath forty-two\.$/)
  assert.match(calls[change + 2].text, /^Moncton Centre, Airpath four two/)
})
test('Bangkok to Singapore gives and reads back a six-digit channel', () => {
  const { a, b, aircraft, plan, visits } = flown.find((f) => f.a.code === 'BKK' && f.b.code === 'SIN')!
  const calls = radioScript(plan, visits, airspace, [a, b], runways, aircraft.runway, frequencies)
  const index = calls.findIndex((c) => /contact Bangkok Control, 123\.950/.test(c.text))
  assert.equal(calls[index + 1].text, '123.950, Airpath four two.')
  assert.equal(calls[index + 2].text, 'Bangkok Control, Airpath four two, flight level 350.')
  assert.equal(calls[index + 3].speaker, 'Bangkok Control')
})
test('the pilot checks in without an instruction after a long gap in coverage', () => {
  const { a, b, aircraft, plan, visits } = flown.find((f) => f.a.code === 'JFK' && f.b.code === 'LHR')!
  const calls = radioScript(plan, visits, airspace, [a, b], runways, aircraft.runway, frequencies)
  const index = calls.findIndex((c) => /^Shannon Control, Airpath/.test(c.text))
  assert.match(calls[index - 1].text, /roger\.$/)
  assert.ok(calls[index].minute - calls[index - 1].minute > 8)
})
test('the script still works without sector or runway data', () => {
  const { a, b, aircraft, plan } = flown.find((f) => f.a.code === 'JFK' && f.b.code === 'LHR')!
  const calls = radioScript(plan, [], undefined, [a, b], new Map(), aircraft.runway)
  check('JFK-LHR without data', calls)
  assert.ok(!calls.some((c) => /runway|\d{3}\.\d/i.test(c.text)))
})
test('a refueling stop gives two complete flights', async () => {
  const neo = fleet.find((f) => f.name === 'Airbus A320neo')!
  const a = airport('NRT'),
    b = airport('LAX')
  const stop = await recommendStop(network, airports, a, b, simulate(network, airports, a, b, neo, 180))
  const { plan } = stop!.simulation
  const calls = radioScript(plan, track(plan, airspace), airspace, [a, stop!.airport, b], runways, neo.runway, frequencies)
  check('NRT-LAX', calls, 2)
  assert.ok(calls.some((c) => c.sector === stop!.airport.code + '–LAX'))
  assert.equal(calls.filter((c) => c.minute === plan.legs![0].minutes)[0].speaker, 'Tower')
})
test('tower, departure and approach frequencies are given and read back', () => {
  const calls = (from: string, to: string) => {
    const { a, b, aircraft, plan, visits } = flown.find((f) => f.a.code === from && f.b.code === to)!
    return radioScript(plan, visits, airspace, [a, b], runways, aircraft.runway, frequencies)
  }
  const sfo = calls('SFO', 'JFK')
  const departure = sfo.findIndex((c) => /contact Departure/.test(c.text))
  assert.equal(sfo[departure].text, 'Airpath forty-two, contact Departure, 120.9.')
  assert.equal(sfo[departure + 1].text, '120.9, Airpath forty-two.')
  const tower = sfo.findIndex((c) => /contact Tower/.test(c.text))
  assert.equal(sfo[tower].text, 'Airpath forty-two, contact Tower, 119.1.')
  assert.equal(sfo[tower + 1].text, '119.1, Airpath forty-two.')
  // Heathrow has no departure frequency in the data, so the call leaves it out.
  assert.ok(calls('LHR', 'FRA').some((c) => c.text === 'Airpath four two, contact Departure.'))
})
test('the tower frequency suits the runway', () => {
  const bangkok = frequencies.get('VTBS'),
    frankfurt = frequencies.get('EDDF')
  assert.equal(towerFrequency(bangkok, '19L'), '118.200')
  assert.equal(towerFrequency(bangkok, '01L'), '119.000')
  assert.equal(towerFrequency(frankfurt, '18'), '124.855')
  assert.equal(towerFrequency(frankfurt, '07C'), '119.905')
  assert.equal(towerFrequency(undefined, '18'), '')
  for (const [code, { towers, departure, approach }] of frequencies)
    for (const f of [...towers.map((t) => t[0]), departure, approach])
      assert.ok(!f || (/^1[123]\d\.\d{3}$/.test(f) && +f >= 118 && +f < 137), code + ' ' + f)
})
