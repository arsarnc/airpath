import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fleet } from '../src/fleet.ts'
import { rating, ratingNote } from '../src/etops.ts'

const plane = (name: string) => fleet.find((a) => a.name === name)!
const options = [
  ...readFileSync('index.html', 'utf8')
    .match(/<select id="etops"[\s\S]*?<\/select>/)![0]
    .matchAll(/value="(\d+)"/g),
].map((m) => Number(m[1]))

test('every aircraft has an ETOPS default and maximum that can be selected', () => {
  for (const a of fleet) {
    const { standard, max } = rating(a)
    assert.ok(options.includes(standard) && options.includes(max), a.name)
    assert.ok(standard <= max, a.name)
    assert.equal(ratingNote(a, standard).over, false, a.name)
  }
})
test('types without a confirmed approval are the ones listed in the guide', () => {
  const kinds = (kind: string) => fleet.filter((a) => rating(a).kind === kind).map((a) => a.name)
  assert.deepEqual(kinds('uncertified'), ['Boeing 777-8', 'Boeing 777-9'])
  assert.equal(kinds('four').length, 7)
  assert.deepEqual(kinds('none'), [
    'Boeing 717-200',
    'Boeing 737-7',
    'Boeing 737-10',
    'COMAC C909',
    'COMAC C919',
    'Embraer ERJ135',
    'Embraer ERJ145 LR',
    'Embraer ERJ145 XR',
    'Embraer E170',
    'Embraer E175',
    'Embraer E195',
    'CRJ200',
    'CRJ700',
    'CRJ900',
    'CRJ1000',
    'Dash 8-400',
  ])
  assert.equal(kinds('rated').length, 47)
})
test('the note warns only above the highest published limit', () => {
  assert.equal(ratingNote(plane('Boeing 787-9'), 330).over, false)
  assert.deepEqual(ratingNote(plane('Airbus A320neo'), 240), {
    text: 'Above this aircraft’s 180 min limit',
    over: true,
  })
  assert.equal(ratingNote(plane('Airbus A380-800'), 180).over, false)
  assert.equal(ratingNote(plane('Airbus A380-800'), 240).over, true)
  assert.equal(ratingNote(plane('CRJ900'), 120).over, true)
})
