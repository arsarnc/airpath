// List the published FAA departures, arrivals and final approaches near each US airport.
//   node scripts/procedures.ts      writes public/data/procedures.json.gz
// Needs .cache/FAACIFP18 and .cache/approaches.json.gz. See docs/guide.md.
import { createReadStream, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { gunzipSync, gzipSync } from 'node:zlib'
import { distance, parseAirports } from '../src/route.ts'
import type { Point } from '../src/procedures.ts'

export type Path = { name: string; runways: string[]; points: Point[] }
export type Strip = {
  id: string
  lat: number
  lon: number
  course: number
  length: number
  elev: number
  paved: boolean
  estimated: boolean
  procedures: { code: string; fixes: Point[]; via: Record<string, Point[]> }[]
  aid?: object
}
export const strips: Record<string, Strip[]> = JSON.parse(
  gunzipSync(readFileSync('.cache/approaches.json.gz')).toString(),
)
// One published final per runway, ILS first.
export const bestFinal = (strip: Strip) =>
  strip.procedures.find((p) => p.code.startsWith('I')) ?? strip.procedures[0]

// Published departures (SIDs) and arrivals (STARs) from the FAA file. Legs without a fix, such
// as "fly heading 050", are left out, so these are simplified paths.
const fixes = new Map<string, [number, number]>()
const legs = new Map<string, string[]>()
const degrees = (s: string) =>
  ('SW'.includes(s[0]) ? -1 : 1) * (+s.slice(1, -6) + +s.slice(-6, -4) / 60 + +s.slice(-4) / 360000)
for await (const r of createInterface({ input: createReadStream('.cache/FAACIFP18', 'latin1') })) {
  if (r[0] !== 'S') continue
  const type = r[4] === 'P' ? r[4] + r[12] : r.slice(4, 6),
    airport = r.slice(6, 10).trim()
  if (['PC', 'EA', 'D '].includes(type) && '01'.includes(r[21]) && 'NS'.includes(r[32])) {
    const key = [type === 'PC' ? airport : '', r.slice(13, 18).trim(), r.slice(19, 21), type].join()
    fixes.set(key, [degrees(r.slice(32, 41)), degrees(r.slice(41, 51))])
  }
  if ((type === 'PD' || type === 'PE') && '01'.includes(r[38])) {
    const key = [airport, type, r.slice(13, 19).trim(), r[19], r.slice(20, 25).trim()].join()
    if (!legs.has(key)) legs.set(key, [])
    legs.get(key)!.push(r)
  }
}
export const published = new Map<string, { departures: Path[]; arrivals: Path[] }>()
{
  const procedures = new Map<string, { common: Point[]; runways: Map<string, Point[]> }>()
  for (const [key, rows] of legs) {
    const [airport, type, name, route, transition] = key.split(',')
    const points = rows.flatMap((r): Point[] => {
      const section = r.slice(36, 38),
        fix = r.slice(29, 34).trim()
      const at = fixes.get([section === 'PC' ? airport : '', fix, r.slice(34, 36), section].join())
      return at ? [[fix, +at[0].toFixed(4), +at[1].toFixed(4)]] : []
    })
    const id = [airport, type, name].join()
    if (!procedures.has(id)) procedures.set(id, { common: [], runways: new Map() })
    const procedure = procedures.get(id)!
    if ('258'.includes(route)) procedure.common.push(...points)
    else if (transition.startsWith('RW')) procedure.runways.set(transition.slice(2), points)
  }
  for (const [id, { common, runways }] of procedures) {
    const [airport, type, name] = id.split(',')
    if (!published.has(airport)) published.set(airport, { departures: [], arrivals: [] })
    const list = published.get(airport)![type === 'PD' ? 'departures' : 'arrivals']
    const branches = runways.size ? [...runways] : ([['', []]] as [string, Point[]][])
    for (const [runway, own] of branches) {
      const joined = type === 'PD' ? [...own, ...common] : [...common, ...own]
      const points = joined.filter((p, i) => !i || p[0] !== joined[i - 1][0])
      // "28B" means both 28L and 28R.
      const ends = !runway ? [] : runway.endsWith('B') ? [runway.slice(0, 2)] : [runway]
      const same = list.find((p) => p.name === name && JSON.stringify(p.points) === JSON.stringify(points))
      if (same) same.runways.push(...ends)
      else list.push({ name, runways: ends, points })
    }
  }
}

if (import.meta.main) {
  const airports = parseAirports(gunzipSync(readFileSync('public/data/airports.json.gz')).toString())
  const out: Record<string, unknown> = {}
  for (const airport of airports) {
    const near = (points: Point[]) =>
      points
        .filter(([, lat, lon]) => distance(airport, { lat, lon }) < 60)
        .map(([name, lat, lon]) => [name, +lat.toFixed(4), +lon.toFixed(4)])
    const own = published.get(airport.icao)
    const list = (paths: Path[] = []) =>
      paths.map((p) => [p.name, p.runways, near(p.points)] as const).filter((p) => p[2].length)
    const finals = (strips[airport.icao || airport.iata] ?? []).flatMap((strip) => {
      const best = bestFinal(strip)
      return best ? [[best.code, [strip.id], near(best.fixes)]] : []
    })
    const row = [list(own?.departures), list(own?.arrivals), finals]
    if (row.some((paths) => paths.length)) out[airport.icao || airport.iata] = row
  }
  writeFileSync('public/data/procedures.json.gz', gzipSync(JSON.stringify(out), { level: 9 }))
  console.log(Object.keys(out).length, 'airports with published paths')
}
