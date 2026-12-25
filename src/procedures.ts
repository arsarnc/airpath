export type Point = [name: string, lat: number, lon: number]
// An empty runway list means the path serves every runway.
export type Procedure = { name: string; runways: string[]; points: Point[] }
export type AirportProcedures = {
  departures: Procedure[]
  arrivals: Procedure[]
  finals: Procedure[]
}
export type Procedures = Map<string, AirportProcedures>

// Published FAA paths near US airports. See scripts/procedures.ts.
export function parseProcedures(text: string): Procedures {
  type Row = [name: string, runways: string[], points: Point[]]
  const rows: Record<string, [Row[], Row[], Row[]]> = JSON.parse(text)
  const list = (paths: Row[]) => paths.map(([name, runways, points]) => ({ name, runways, points }))
  return new Map(
    Object.entries(rows).map(([code, [departures, arrivals, finals]]) => [
      code,
      { departures: list(departures), arrivals: list(arrivals), finals: list(finals) },
    ]),
  )
}
// "28" stands for both 28L and 28R.
export const serves = ({ runways }: Procedure, id: string) =>
  !runways.length || runways.some((r) => r === id || (r.length === 2 && id.startsWith(r)))
