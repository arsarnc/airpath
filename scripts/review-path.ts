// The path that the app flies near one airport. scripts/review.ts bundles this into the page.
import { fly } from '../src/flight.ts'
import { distance, type Airport, type Geo, type Plan } from '../src/route.ts'
import type { Performer } from '../src/profile.ts'
import type { AirportProcedures } from '../src/procedures.ts'
import type { Runway } from '../src/runways.ts'
import { offset } from '../src/terminal.ts'

export function flight(
  airport: Airport,
  heading: number,
  arriving: boolean,
  aircraft: Performer,
  runways: Runway[],
  procedures?: AirportProcedures,
): Plan {
  // The other end of the flight is a point 400 NM away.
  const far = { ...airport, ...offset(airport, heading, 400), code: 'FAR', iata: 'FAR', icao: 'FAR', elevation: 0 }
  const [from, to] = arriving ? [far, airport] : [airport, far]
  const nm = distance(from, to)
  const stops = [from, to].map((p, i) => ({ lat: p.lat, lon: p.lon, code: p.code, via: '', nm: i * nm }))
  const plan: Plan = { stops, nm, minutes: 0, direct: true, nat: false }
  const key = airport.icao || airport.iata
  fly(plan, aircraft, {
    from,
    to,
    runways: new Map(runways.length ? [[key, runways]] : []),
    procedures: new Map(procedures ? [[key, procedures]] : []),
  })
  return plan
}
export function nearby(airport: Airport, plan: Plan, nm: number): Geo[] {
  return plan.flight!.track.filter((p, i, all) =>
    [all[i - 1], p, all[i + 1]].some((q) => q && distance(airport, q) < nm),
  )
}
