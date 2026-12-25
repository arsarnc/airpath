import test from 'node:test'
import assert from 'node:assert/strict'
import { listPhrases, parts } from '../scripts/phrases.ts'
import { channel } from '../src/phraseology.ts'
import { radioScript } from '../src/script.ts'
import { airports, airspace, flown, frequencies, runways } from './flights.ts'

test('the phrase list covers every call, apart from rare handoffs to distant countries', () => {
  const list = listPhrases(airports, airspace, runways, frequencies)
  // A generic Center or Control can hand over to another continent, reading the frequency in
  // its own style. The script should not do that, so those few are not worth recording.
  const channels = new Set(airspace.blocks.flatMap((s) => [true, false].map((us) => channel(s.frequency, us))))
  let count = 0,
    distant = 0
  for (const { a, b, aircraft, plan, visits } of flown)
    for (const call of radioScript(plan, visits, airspace, [a, b], runways, aircraft.runway, frequencies))
      for (const { voice, text, spoken } of parts(call)) {
        count++
        if (list.has(voice + ' ' + spoken)) continue
        assert.ok(channels.has(text), a.code + '-' + b.code + ' ' + voice + ': ' + spoken)
        distant++
      }
  assert.ok(count > 10000)
  assert.ok(distant < count / 1000, distant + ' of ' + count)
})
