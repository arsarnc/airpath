// Each recorded phrase is a small MP3 made by scripts/voices.ts. The files have no headers, so
// joining the bytes joins the speech, and each file's short lead-in becomes the pause at a comma.
export type Role = 'controller' | 'pilot'
export const clipFile = (spoken: string) =>
  spoken
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-') + '.mp3'

// Download each file once. Forget a failure so the next call can retry it.
const downloads = new Map<string, Promise<ArrayBuffer | undefined>>()
function download(file: string) {
  const saved = downloads.get(file)
  if (saved) return saved
  const request = fetch('/radio/' + file).then((r) => {
    // A development server can answer with a web page instead of "not found".
    if (r.status === 404 || r.headers.get('content-type')?.includes('text/html')) return undefined
    if (!r.ok) throw new Error('Voice clip unavailable')
    return r.arrayBuffer()
  })
  downloads.set(file, request)
  request.catch(() => {
    if (downloads.get(file) === request) downloads.delete(file)
  })
  return request
}

// The words of a call, with commas between its phrases
export async function speak(role: Role, words: string[]) {
  const phrases = words.join(' ').replaceAll('name:', '').split(' , ')
  const parts = await Promise.all(
    phrases.map(async (phrase) => {
      const clip = await download(role + '/' + clipFile(phrase))
      if (clip) return [clip]
      // A few rare frequencies are read out from single digits.
      return Promise.all(
        phrase.split(' ').map(async (word) => {
          const clip = await download(role + '/' + clipFile(word))
          if (!clip) throw new Error('No recording of "' + phrase + '"')
          return clip
        }),
      )
    }),
  )
  return URL.createObjectURL(new Blob(parts.flat(), { type: 'audio/mpeg' }))
}
