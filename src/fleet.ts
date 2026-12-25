// Passenger configurations, not ferry ranges. All speeds and runway cutoffs are
// simulation defaults. See docs/guide.md for range references and their limitations.
export type Aircraft = {
  name: string
  family: string
  range: number
  cruise: number
  diversion: number
  runway: number
  ceiling: number
  engines: number
}
function group(
  family: string,
  cruise: number,
  diversion: number,
  runway: number,
  models: [string, number][],
  engines = 2,
  ceiling = 35000,
): Aircraft[] {
  return models.map(([name, range]) => ({
    family,
    name,
    range,
    cruise,
    diversion,
    runway,
    engines,
    ceiling,
  }))
}
export const fleet: Aircraft[] = [
  ...group('Airbus · Single aisle', 440, 375, 5500, [
    ['Airbus A220-100', 3600],
    ['Airbus A220-300', 3400],
    ['Airbus A318', 3100],
    ['Airbus A319', 3750],
    ['Airbus A319neo', 3700],
  ]),
  ...group('Airbus · Single aisle', 450, 390, 6000, [
    ['Airbus A320', 3200],
    ['Airbus A320neo', 3400],
  ]),
  ...group('Airbus · Single aisle', 455, 400, 6500, [
    ['Airbus A321', 3200],
    ['Airbus A321neo', 4000],
    ['Airbus A321LR', 4000],
    ['Airbus A321XLR', 4700],
  ]),
  ...group('Airbus · Widebody', 460, 400, 7000, [
    ['Airbus A300-600R', 4050],
    ['Airbus A310-300', 5150],
    ['Airbus A330-200', 7250],
    ['Airbus A330-300', 6350],
    ['Airbus A330-800', 8150],
    ['Airbus A330-900', 7200],
  ]),
  ...group(
    'Airbus · Widebody',
    475,
    445,
    8000,
    [
      ['Airbus A340-200', 7600],
      ['Airbus A340-300', 7180],
      ['Airbus A340-500', 9000],
      ['Airbus A340-600', 7900],
    ],
    4,
  ),
  ...group('Airbus · Widebody', 490, 425, 8000, [
    ['Airbus A350-900', 8600],
    ['Airbus A350-900ULR', 9700],
    ['Airbus A350-1000', 9100],
  ]),
  ...group('Airbus · Widebody', 490, 450, 9500, [['Airbus A380-800', 8000]], 4),
  ...group('Boeing · Single aisle', 435, 365, 5500, [
    ['Boeing 717-200', 1310],
    ['Boeing 737-300', 2250],
    ['Boeing 737-400', 2110],
    ['Boeing 737-500', 2500],
  ]),
  ...group('Boeing · Single aisle', 450, 385, 6000, [
    ['Boeing 737-600', 3235],
    ['Boeing 737-700', 2900],
    ['Boeing 737-800', 2800],
    ['Boeing 737-900ER', 2700],
  ]),
  ...group('Boeing · Single aisle', 455, 395, 6000, [
    ['Boeing 737-7', 3800],
    ['Boeing 737-8', 3500],
    ['Boeing 737-9', 3300],
    ['Boeing 737-10', 3100],
  ]),
  ...group('Boeing · Single aisle', 460, 400, 6500, [
    ['Boeing 757-200', 3900],
    ['Boeing 757-300', 3400],
  ]),
  ...group(
    'Boeing · Widebody',
    490,
    445,
    9000,
    [
      ['Boeing 747-400', 7235],
      ['Boeing 747-8I', 7990],
    ],
    4,
  ),
  ...group('Boeing · Widebody', 460, 400, 7000, [
    ['Boeing 767-200ER', 6600],
    ['Boeing 767-300ER', 6155],
    ['Boeing 767-400ER', 5625],
  ]),
  ...group('Boeing · Widebody', 485, 420, 8000, [
    ['Boeing 777-200', 5185],
    ['Boeing 777-200ER', 7500],
    ['Boeing 777-200LR', 8500],
    ['Boeing 777-300', 5940],
    ['Boeing 777-300ER', 7500],
    ['Boeing 777-8', 9500],
    ['Boeing 777-9', 8000],
  ]),
  ...group('Boeing · Widebody', 485, 420, 7500, [
    ['Boeing 787-8', 8000],
    ['Boeing 787-9', 8300],
    ['Boeing 787-10', 7500],
  ]),
  ...group('COMAC', 440, 370, 6000, [
    ['COMAC C909', 1998],
    ['COMAC C919', 3000],
  ]),
  ...group('Embraer', 420, 335, 5000, [
    ['Embraer ERJ135', 1750],
    ['Embraer ERJ145 LR', 1190],
    ['Embraer ERJ145 XR', 2000],
  ]),
  ...group('Embraer', 440, 360, 5500, [
    ['Embraer E170', 2105],
    ['Embraer E175', 2200],
    ['Embraer E190', 2375],
    ['Embraer E195', 2320],
    ['Embraer E190-E2', 2950],
    ['Embraer E195-E2', 3000],
  ]),
  ...group('Bombardier · CRJ', 435, 340, 5000, [
    ['CRJ200', 1550],
    ['CRJ700', 1400],
    ['CRJ900', 1550],
    ['CRJ1000', 1650],
  ]),
  ...group(
    'Regional turboprops',
    270,
    190,
    4000,
    [
      ['ATR 42-600', 747],
      ['ATR 72-600', 724],
    ],
    2,
    23000,
  ),
  ...group('Regional turboprops', 350, 225, 4500, [['Dash 8-400', 1100]], 2, 25000),
]
