import type { Fix, Geo, Network } from './route.ts'

export type Waypoint = Fix & { index?: number }

// Coordinates disambiguate repeated identifiers. Keep standalone fixes out of the routing graph.
export function collectWaypoints(network: Network, text: string): Waypoint[] {
  const points: Waypoint[] = []
  const seen = new Set<string>()
  function add(fix: Waypoint) {
    const key = fix.code + ' ' + fix.lat + ' ' + fix.lon
    if (seen.has(key)) return
    seen.add(key)
    points.push(fix)
  }
  network.fixes.forEach((fix, index) => {
    if (network.edges[index].some((edge) => !edge.via.startsWith('NAT '))) add({ ...fix, index })
  })
  for (const line of text.split('\n')) {
    const [lat, lon, code] = line.trim().split(/\s+/)
    if (code && Math.abs(+lat) <= 90 && Math.abs(+lon) <= 180) add({ code, lat: +lat, lon: +lon })
  }
  return points
}

export function coordinates({ lat, lon }: Geo, digits = 4) {
  const show = (n: number, pos: string, neg: string) =>
    Math.abs(n).toFixed(digits) + '°' + (n < 0 ? neg : pos)
  return show(lat, 'N', 'S') + '  ' + show(lon, 'E', 'W')
}
export function waypointDetails(point: Waypoint, network: Network) {
  const edges = point.index === undefined ? [] : network.edges[point.index]
  const names = edges.flatMap((edge) => (edge.via.startsWith('NAT ') ? [] : edge.via.split('-')))
  return {
    coordinates: coordinates(point),
    airways: [...new Set(names)].sort(),
  }
}
