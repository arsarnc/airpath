// Published tower, departure and approach frequencies, from scripts/frequencies.py.
export type Published = { towers: [frequency: string, ...runways: string[]][]; departure: string; approach: string }
export type Frequencies = Map<string, Published>

export function parseFrequencies(text: string): Frequencies {
  const rows: Record<string, [Published['towers'], string, string]> = JSON.parse(text)
  return new Map(
    Object.entries(rows).map(([code, [towers, departure, approach]]) => [
      code,
      { towers, departure, approach },
    ]),
  )
}

// Some airports list a tower frequency for each runway. Otherwise use the first one listed.
export function towerFrequency(published: Published | undefined, runway = '') {
  const towers = published?.towers ?? []
  const serves = (id: string) => towers.find(([, ...ids]) => ids.includes(id))
  const tower =
    (runway && (serves(runway) ?? serves(runway.replace(/\D/g, '')))) ||
    towers.find((t) => t.length === 1) ||
    towers[0]
  return tower?.[0] ?? ''
}
