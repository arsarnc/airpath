import type { Aircraft } from './fleet.ts'

// Published ETOPS type approvals, in minutes. `standard` is the usual limit and `max` the highest
// the manufacturer offers. Sources and gaps are in docs/guide.md. An airline needs its own approval,
// which can be lower.
export type Rating = { kind: 'rated' | 'four' | 'none' | 'uncertified'; standard: number; max: number }
const table: [standard: number, max: number, models: string[]][] = [
  [180, 180, ['Airbus A220-100', 'Airbus A220-300', 'Airbus A318', 'Airbus A319', 'Airbus A319neo']],
  [180, 180, ['Airbus A320', 'Airbus A320neo', 'Airbus A321', 'Airbus A321neo', 'Airbus A321LR']],
  [180, 180, ['Airbus A321XLR', 'Airbus A300-600R', 'Airbus A310-300']],
  [180, 240, ['Airbus A330-200', 'Airbus A330-300']],
  [180, 285, ['Airbus A330-800', 'Airbus A330-900']],
  [180, 370, ['Airbus A350-900', 'Airbus A350-900ULR', 'Airbus A350-1000']],
  [120, 120, ['Boeing 737-300', 'Boeing 737-400', 'Boeing 737-500']],
  [180, 180, ['Boeing 737-600', 'Boeing 737-700', 'Boeing 737-800', 'Boeing 737-900ER']],
  [180, 180, ['Boeing 737-8', 'Boeing 737-9', 'Boeing 757-200', 'Boeing 757-300']],
  [180, 180, ['Boeing 767-200ER', 'Boeing 767-300ER', 'Boeing 767-400ER']],
  [180, 180, ['Boeing 777-200', 'Boeing 777-300']],
  [180, 330, ['Boeing 777-200ER', 'Boeing 777-200LR', 'Boeing 777-300ER']],
  [180, 330, ['Boeing 787-8', 'Boeing 787-9', 'Boeing 787-10']],
  [120, 120, ['Embraer E190', 'Embraer E190-E2', 'Embraer E195-E2', 'ATR 42-600', 'ATR 72-600']],
]
const ratings = new Map(
  table.flatMap(([standard, max, models]) => models.map((name) => [name, { standard, max }] as const)),
)
const uncertified = new Set(['Boeing 777-8', 'Boeing 777-9'])

export function rating(aircraft: Aircraft): Rating {
  // The limits for twins do not apply. US rules ask for approval beyond 180 minutes.
  if (aircraft.engines > 2) return { kind: 'four', standard: 180, max: 180 }
  const known = ratings.get(aircraft.name)
  if (known) return { kind: 'rated', ...known }
  // Without an approval, a twin stays within 60 minutes of an airport.
  return { kind: uncertified.has(aircraft.name) ? 'uncertified' : 'none', standard: 60, max: 60 }
}

export function ratingNote(aircraft: Aircraft, limit: number) {
  const { kind, standard, max } = rating(aircraft)
  const over = limit > max
  const text = {
    rated: over
      ? `Above this aircraft’s ${max} min limit`
      : max > standard
        ? `Standard ${standard} min · up to ${max} as an option`
        : `Certified up to ${max} min`,
    four: over
      ? 'Four engines · US rules need approval above 180 min'
      : 'Four engines · twin-engine limits do not apply',
    none: over ? 'No ETOPS approval confirmed above 60 min' : 'No ETOPS approval confirmed',
    uncertified: over ? 'Not certified yet · above 60 min' : 'Not certified yet',
  }[kind]
  return { text, over }
}
