import { bearing, type Airport, type Geo, type Plan } from './route.ts'

export type Runway = Geo & {
  id: string
  course: number
  length: number
  elevation: number
  ils: boolean
  paved: boolean
}
export type Runways = Map<string, Runway[]>

export function parseRunways(text: string): Runways {
  type Row = [string, number, number, number, number, number, number, number]
  const rows: Record<string, Row[]> = JSON.parse(text)
  return new Map(
    Object.entries(rows).map(([code, list]) => [
      code,
      list.map(([id, course, length, elevation, ils, lat, lon, paved]) => ({
        id,
        course,
        length,
        elevation,
        ils: !!ils,
        lat,
        lon,
        paved: !!paved,
      })),
    ]),
  )
}

// There is no weather, so choose by direction of flight. Arrivals strongly prefer an ILS, and a
// longer runway wins between similar directions. If none meets the aircraft's cutoff, use any.
export function chooseRunway(
  runways: Runways,
  airport: Airport,
  heading: number,
  minimum: number,
  arriving: boolean,
): Runway | undefined {
  const known = runways.get(airport.icao || airport.iata) ?? [],
    paved = known.filter((r) => r.paved)
  const all = paved.length ? paved : known
  const long = all.filter((r) => r.length >= minimum)
  const score = (r: Runway) =>
    Math.abs(((Math.round(r.course) - heading + 540) % 360) - 180) +
    (arriving && !r.ils ? 60 : 0) -
    r.length / 1000
  let best: Runway | undefined
  for (const r of long.length ? long : all) if (!best || score(r) < score(best)) best = r
  return best
}

// The runways for one leg. The flight path and the radio calls both use these.
export function legRunways(
  { stops }: Plan,
  from: Airport,
  to: Airport,
  runways: Runways,
  minimum: number,
) {
  const last = stops.length - 1
  return {
    takeoff: chooseRunway(
      runways,
      from,
      bearing(stops[0], stops[Math.min(3, last)]),
      minimum,
      false,
    ),
    landing: chooseRunway(
      runways,
      to,
      bearing(stops[Math.max(0, last - 3)], stops[last]),
      minimum,
      true,
    ),
  }
}
