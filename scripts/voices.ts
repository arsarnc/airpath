// Record every radio phrase with Soniox text to speech and save the clips for the app.
//   node --env-file=.env.local scripts/voices.ts            record what is missing, then export
//   node --env-file=.env.local scripts/voices.ts '^expect'  only phrases that match
// Needs ffmpeg, and SONIOX_API_KEY in .env.local. Finished recordings are kept in
// .cache/soniox-phrases, so running this again only pays for new ones.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { clipFile } from '../src/voice.ts'
import { parseFrequencies } from '../src/frequencies.ts'
import { parseAirports } from '../src/route.ts'
import { parseRunways } from '../src/runways.ts'
import { Airspace } from '../src/sectors.ts'
import { listPhrases, read } from './phrases.ts'

export type Clip = { voice: 'controller' | 'pilot'; spoken: string }
const model = 'tts-rt-v2',
  speed = 1.3,
  rate = 16000
const voices = { controller: 'Adrian', pilot: 'Claire' }
const cache = '.cache/soniox-phrases',
  out = 'public/radio'
// Stop once everything ever recorded here adds up to 5.7 hours, about $4 at $0.70 an hour.
const limit = 5.7 * 3600

// Single words speak the few frequencies that are not on the list.
export const spare = 'zero one two three four five six seven eight niner point decimal'.split(' ')
export function clips(): Clip[] {
  const list = listPhrases(
    parseAirports(read('airports.json')),
    new Airspace(read('sectors.json')),
    parseRunways(read('runways.json')),
    parseFrequencies(read('frequencies.json')),
  )
  const all = new Map([...list.values()].map(({ voice, spoken }) => [voice + ' ' + spoken, { voice, spoken }]))
  for (const voice of ['controller', 'pilot'] as const)
    for (const spoken of spare) all.set(voice + ' ' + spoken, { voice, spoken })
  // Frequencies come last: the app can read those out digit by digit if any are missing.
  const last = (c: Clip) => Number(/ (point|decimal) /.test(c.spoken))
  return [...all.values()].sort((a, b) => last(a) - last(b))
}
// Spellings that the voices read correctly. Corrections for single phrases go in respell.json.
const respell: Record<string, string> = JSON.parse(readFileSync(new URL('./respell.json', import.meta.url), 'utf8'))
export function script({ voice, spoken }: Clip) {
  const own = respell[voice + ' ' + spoken]
  if (own) return own
  return Object.entries(respell).reduce(
    (text, [from, to]) => (/^(controller|pilot) /.test(from) ? text : text.replace(new RegExp('\\b' + from + '\\b', 'g'), to)),
    spoken,
  )
}
export const recording = (clip: Clip) =>
  join(
    cache,
    createHash('sha256')
      .update(JSON.stringify([model, voices[clip.voice], speed, rate, script(clip)]))
      .digest('hex')
      .slice(0, 24) + '.pcm',
  )

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
// The service allows 100 requests a minute and 3 at once.
let slot = 0
export async function request(clip: Clip) {
  for (let attempt = 1; ; attempt++) {
    const start = Math.max(Date.now(), slot)
    slot = start + 620
    await wait(Math.max(0, start - Date.now()))
    let problem: string
    try {
      const response = await fetch('https://tts-rt.soniox.com/tts', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + process.env.SONIOX_API_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          language: 'en',
          voice: voices[clip.voice],
          text: script(clip),
          speed,
          audio_format: 'pcm_s16le',
          sample_rate: rate,
        }),
        signal: AbortSignal.timeout(30000),
      })
      if (response.ok) return Buffer.from(await response.arrayBuffer())
      const { error_message } = await response.json().catch(() => ({}))
      problem = response.status + ' ' + (error_message ?? response.statusText)
      // Other errors, such as a wrong key or no credit, won't fix themselves.
      if (response.status !== 408 && response.status !== 429 && response.status < 500) attempt = 6
    } catch (e) {
      problem = (e as Error).message
    }
    if (attempt >= 6) throw new Error('Soniox: ' + problem)
    await wait(attempt * 4000)
  }
}

const samples = (pcm: Buffer) =>
  new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1)) as ArrayBuffer)
// Remove silence at both ends.
export function trim(pcm: Buffer) {
  const all = samples(pcm)
  const peak = all.reduce((max, v) => Math.max(max, Math.abs(v)), 0)
  const loud = (v: number) => Math.abs(v) > peak * 0.01
  const margin = rate / 50
  const cut = all.slice(Math.max(0, all.findIndex(loud) - margin), all.findLastIndex(loud) + margin)
  if (peak < 500 || cut.length < rate * 0.15) throw new Error('is silent')
  return cut.map((v) => (v * 24000) / peak)
}
const raw = ['-f', 's16le', '-ar', String(rate), '-ac', '1']
const ffmpeg = (args: string[], input: Int16Array) =>
  new Promise<Buffer>((resolve, reject) => {
    const child = execFile(
      'ffmpeg',
      ['-v', 'error', ...raw, '-i', '-', ...args, '-'],
      { encoding: 'buffer', maxBuffer: 1 << 26 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    )
    child.stdin!.end(new Uint8Array(input.buffer, input.byteOffset, input.byteLength))
  })
const effect =
  'highpass=f=350:p=2,lowpass=f=3250:p=2,acompressor=threshold=0.05:ratio=4:attack=5:release=60:makeup=2,alimiter=limit=0.9'
// Add the radio sound, match loudness, and encode so that files can simply be joined: every
// frame stands alone, with no headers.
export async function encode(pcm: Buffer) {
  const sound = samples(await ffmpeg(['-af', effect, ...raw], trim(pcm)))
  const rms = Math.sqrt(sound.reduce((sum, v) => sum + v * v, 0) / sound.length) || 1
  const peak = sound.reduce((max, v) => Math.max(max, Math.abs(v)), 1)
  const gain = Math.min(3300 / rms, 29000 / peak),
    fade = rate / 200
  const level = sound.map((v, i) => v * gain * Math.min(1, i / fade, (sound.length - 1 - i) / fade))
  const mp3 = ['-c:a', 'libmp3lame', '-b:a', '24k', '-reservoir', '0', '-write_xing', '0', '-id3v2_version', '0']
  return ffmpeg([...mp3, '-f', 'mp3'], level)
}

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
  const queue = [...items]
  let failure: unknown
  await Promise.all(
    Array.from({ length: size }, async () => {
      for (let next; !failure && (next = queue.shift()); )
        await work(next).catch((e) => {
          failure ??= e
        })
    }),
  )
  if (failure) throw failure
}

if (import.meta.main) {
  const filter = process.argv[2] && new RegExp(process.argv[2])
  const wanted = clips().filter((c) => !filter || filter.test(c.voice + ' ' + c.spoken) || filter.test(c.spoken))
  mkdirSync(cache, { recursive: true })
  const missing = wanted.filter((c) => !existsSync(recording(c)))
  if (missing.length && !process.env.SONIOX_API_KEY) throw new Error('Add SONIOX_API_KEY to .env.local first.')
  const before = readdirSync(cache).reduce((sum, f) => sum + statSync(join(cache, f)).size, 0) / rate / 2
  let seconds = 0,
    done = 0
  await pool(missing, 3, async (clip) => {
    if (before + seconds > limit) throw new Error('Stopped at the spending limit. Run again to continue.')
    const pcm = await request(clip)
    seconds += pcm.length / rate / 2
    trim(pcm)
    writeFileSync(recording(clip), pcm)
    if (++done % 250 === 0) console.log(done + ' of ' + missing.length + ', ' + Math.round(seconds / 60) + ' min of speech')
  })
  console.log(done + ' new recordings, ' + (seconds / 60).toFixed(1) + ' min of speech, about $' + ((seconds / 3600) * 0.7).toFixed(2))
  if (!filter) {
    const files = new Set(wanted.map((c) => c.voice + '/' + clipFile(c.spoken)))
    for (const voice of Object.keys(voices)) {
      mkdirSync(join(out, voice), { recursive: true })
      for (const file of readdirSync(join(out, voice)))
        if (!files.has(voice + '/' + file)) rmSync(join(out, voice, file))
    }
    await pool(wanted, 6, async (clip) =>
      writeFileSync(join(out, clip.voice, clipFile(clip.spoken)), await encode(readFileSync(recording(clip)))),
    )
    console.log(files.size + ' clips in ' + out)
  }
}
