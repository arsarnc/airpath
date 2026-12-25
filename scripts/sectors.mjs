// Import VATGlasses Data Project (CC BY-NC-SA 4.0). See docs/guide.md for the pinned snapshot.
// Standalone data adaptation. The simulator never connects to VATSIM.
import { readdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
const root = process.argv[2] ?? '.cache/vg'
const read = (name) => JSON.parse(readFileSync(root + '/data/' + name + '.json', 'utf8'))
const sets = new Map()
for (const file of readdirSync(root + '/data').sort()) {
  const id = file.replace(/\.json$/, '')
  const data = file.endsWith('.json')
    ? read(id)
    : {
        ...read(id + '/airspace'),
        ...read(id + '/positions'),
        owners: read(id + '/ownership/default').airspace,
      }
  sets.set(id, data)
}
const clean = (s) =>
  String(s ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
function degrees(value) {
  const x = Math.abs(Number(value))
  return (
    Math.sign(Number(value)) *
    (Math.floor(x / 10000) * 3600 + (Math.floor(x / 100) % 100) * 60 + (x % 100))
  )
}
const result = []
for (const [id, d] of sets) {
  for (const [key, area] of Object.entries(d.airspace)) {
    if (area.fua?.length) continue
    const owners = d.owners?.[key] ?? area.owner
    const owner = Array.isArray(owners) ? owners[0] : owners
    if (!owner) continue
    const [region, position] = owner.includes('/') ? owner.split('/') : [id, owner]
    const p = sets.get(region)?.positions?.[position]
    if (!p || !['CTR', 'FSS', 'APP', 'DEP', 'RDO'].includes(p.type)) continue
    const coarse = id === 'nodata'
    const name = clean(p.callsign) || clean(d.groups?.[area.group]?.name) || position
    const frequency =
      !coarse && /^1[123]\d\.\d{1,3}$/.test(p.frequency) ? p.frequency.padEnd(7, '0') : ''
    const label = clean(area.id)
    for (const block of area.sectors) {
      if (block.runways?.length) continue
      const min = Number(block.min ?? 0),
        max = Number(block.max ?? 999)
      const points = block.points.flatMap(([lat, lon]) => [degrees(lon), degrees(lat)])
      if (
        points.length < 6 ||
        points.some((x, i) => !Number.isFinite(x) || Math.abs(x) > (i % 2 ? 90 : 180) * 3600) ||
        min > max
      )
        continue
      result.push([
        region + '/' + position,
        name,
        frequency,
        label,
        coarse ? 'FIR' : p.type,
        min,
        max,
        points,
      ])
    }
  }
}
const zipped = gzipSync(JSON.stringify(result), { level: 9 })
writeFileSync('public/data/sectors.json.gz', zipped)
copyFileSync(root + '/LICENSE', 'public/data/SECTORS-LICENSE.txt')
console.log(
  result.length,
  'blocks',
  new Set(result.map((v) => v[0])).size,
  'positions',
  zipped.length,
  'compressed bytes',
)
