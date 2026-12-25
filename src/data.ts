export async function readData(file: string) {
  const response = await fetch('/data/' + file + '.gz')
  if (!response.ok) throw new Error('Missing ' + file)
  const data = await response.arrayBuffer()
  if (new Uint8Array(data)[0] === 31) {
    return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
  }
  return new TextDecoder().decode(data)
}
