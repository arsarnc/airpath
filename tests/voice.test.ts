import test from 'node:test'
import assert from 'node:assert/strict'
import { speak } from '../src/voice.ts'

const realFetch = globalThis.fetch
const heard = async (url: string) => {
  const text = await (await realFetch(url)).text()
  URL.revokeObjectURL(url)
  return text
}
const missing = () => new Response('Not found', { status: 404 })

test('a failed download is retried, and a successful one is reused', async (t) => {
  let requests = 0
  t.mock.method(globalThis, 'fetch', async () => {
    requests++
    if (requests === 1) throw new TypeError('Failed to fetch')
    if (requests === 2) return new Response('', { status: 503 })
    return new Response('[roger]')
  })
  await assert.rejects(speak('controller', ['roger']))
  await assert.rejects(speak('controller', ['roger']))
  for (let i = 0; i < 2; i++) assert.equal(await heard(await speak('controller', ['roger'])), '[roger]')
  assert.equal(requests, 3)
})

test('phrases join in order, and an unrecorded frequency is read from digits', async (t) => {
  const files = ['contact-panama-control', 'airpath-four-two', 'one-two-three-point-four', 'one', 'two', 'point', 'niner']
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    requests.push(url)
    const file = url.match(/^\/radio\/pilot\/(.+)\.mp3$/)![1]
    if (files.includes(file)) return new Response('[' + file + ']')
    // A development server answers with a page instead of "not found".
    return file.includes('one-two') ? new Response('<html>', { headers: { 'content-type': 'text/html' } }) : missing()
  })
  const say = async (...words: string[]) => heard(await speak('pilot', words))
  assert.equal(
    await say('contact', 'name:Panamá', 'Control', ',', 'one', 'two', 'three', 'point', 'four', ',', 'Airpath', 'four', 'two'),
    '[contact-panama-control][one-two-three-point-four][airpath-four-two]',
  )
  assert.equal(await say('one', 'two', 'point', 'niner', ',', 'Airpath', 'four', 'two'), '[one][two][point][niner][airpath-four-two]')
  await assert.rejects(say('runway', 'seven'), /No recording of "runway seven"/)
  // Each file is requested once.
  assert.equal(new Set(requests).size, requests.length)
})
