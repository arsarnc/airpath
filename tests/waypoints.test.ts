import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { buildNetwork } from '../src/route.ts'
import { collectWaypoints, waypointDetails } from '../src/waypoints.ts'
const data = (name: string) => gunzipSync(readFileSync('public/data/' + name + '.dat.gz')).toString()
const network = buildNetwork(data('awy'))
const points = collectWaypoints(network, data('fix'))
test('all high and low segments are represented, including multipart airway names', () => {
  const edges = network.edges.flat().filter((e) => !e.via.startsWith('NAT '))
  assert.equal(edges.filter((e) => e.high).length / 2, 33096)
  assert.equal(edges.filter((e) => !e.high).length / 2, 37195)
  assert.ok(edges.some((e) => e.via === 'M871-MT E-MT W-N4'))
})
test('catalog adds standalone fixes, deduplicates matches, and leaves routing unchanged', () => {
  assert.equal(points.length, 130651)
  assert.equal(points.filter((p) => p.index !== undefined).length, 30130)
  assert.ok(points.every((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)))
  const testNet = buildNetwork('FOO 1 2 BAR 3 4 1 100 200 Q1-V7\nFOO 1 2 XYZ 3 7 2 200 400 Q1')
  const fixes = collectWaypoints(testNet, '1 2 FOO\n1 2 FOO\n-5 -6 FOO\n99')
  const match = fixes.filter((f) => f.code === 'FOO')
  assert.equal(match.length, 2)
  assert.deepEqual(waypointDetails(match[0], testNet).airways, ['Q1', 'V7'])
  assert.deepEqual(waypointDetails(match[1], testNet), {
    airways: [],
    coordinates: '5.0000°S  6.0000°W',
  })
  assert.ok(!testNet.fixes.some((f) => f.lat === -5))
})
