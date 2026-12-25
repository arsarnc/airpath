import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { clips, script, spare, trim } from '../scripts/voices.ts'
import { clipFile } from '../src/voice.ts'

// Frames of an MP3 without headers: 24 kbps, 16 kHz, mono, each complete by itself.
function frames(file: Buffer) {
  let count = 0
  for (let i = 0; i < file.length; i += 108, count++) {
    // MPEG-2 layer 3, no checksum, then bitrate and sample rate, then mono
    if (file[i] !== 0xff || file[i + 1] !== 0xf3 || (file[i + 2] & 0xfc) !== 0x38 || file[i + 3] >> 6 !== 3)
      return 0
    // The first 8 bits after the header say how much of the frame before is needed.
    if (file[i + 4] !== 0) return 0
  }
  return file.length % 108 ? 0 : count
}
test('every phrase the script can say has its own clip in the app', () => {
  const wanted = new Map<string, string>()
  for (const { voice, spoken } of clips()) {
    const file = voice + '/' + clipFile(spoken)
    assert.ok(!wanted.has(file), wanted.get(file) + ' and ' + spoken + ' share a file')
    wanted.set(file, spoken)
  }
  const files = ['controller', 'pilot'].flatMap((v) => readdirSync('public/radio/' + v).map((f) => v + '/' + f))
  assert.deepEqual(files.sort(), [...wanted.keys()].sort())
  for (const file of files) {
    const seconds = frames(readFileSync('public/radio/' + file)) * 0.036
    assert.ok(seconds > 0.2 && seconds < 8, file + ' lasts ' + seconds)
  }
  for (const word of spare) assert.ok(wanted.has('pilot/' + word + '.mp3') && wanted.has('controller/' + word + '.mp3'))
})
test('phrases are respelled only as whole words', () => {
  const spoken = (words: string) => script({ voice: 'pilot', spoken: words })
  assert.equal(spoken('expect ILS approach runway one'), 'expect I-L-S approach runway one')
  assert.equal(spoken('Rhein Radar'), 'Rhine Radar')
  assert.equal(spoken('Malecon Radar'), 'Malecon Radar')
})
test('recordings lose their silence but keep their speech', () => {
  const pcm = new Int16Array(16000)
  pcm.fill(9000, 4000, 12000)
  const cut = trim(Buffer.from(pcm.buffer))
  assert.ok(cut.length >= 8000 && cut.length < 9000)
  assert.throws(() => trim(Buffer.alloc(32000)), /silent/)
})
