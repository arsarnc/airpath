import type { Sector } from './sectors.ts'

// US center prefixes in the sector data. Names are unreliable: Jacksonville is spelled
// "Centre", and Gander, in Canada, also appears as "Center".
const usCenters = new Set(
  'zab zak zan zau zbw zdc zdv zfw zhn zhu zid zjx zkc zla zlc zma zme zmp zny zoa zob zse zsu ztl zua zwy'.split(
    ' ',
  ),
)
const canadianCenters = new Set('zeg zqm-zqx zul zvr zwg zyz'.split(' '))
const prefix = (sector: Sector) => sector.id.split('/')[0]
export const isUS = (sector: Sector) => usCenters.has(prefix(sector))

// The US drops digits after the second decimal place. Elsewhere all six digits are
// spoken, or four when the last two are both zero.
export function channel(frequency: string, us: boolean) {
  if (us) return frequency.slice(0, 6).replace(/(\.\d)0$/, '$1')
  return frequency.endsWith('00') ? frequency.slice(0, 5) : frequency
}

// Each phrase pairs the text on screen with the recorded words that speak it.
export type Phrase = { text: string; words: string[] }
export const phrase = (text: string): Phrase => ({ text, words: [text] })

// Flight levels start at the transition altitude. Only the North American value is sourced.
// Japan's is from memory, and 10,000 ft is a stand-in for countries where it varies.
export type Region = { us: boolean; transition: number }
const usCountries = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP'])
export function countryRegion(country: string): Region {
  const us = usCountries.has(country)
  return { us, transition: us || country === 'CA' ? 18000 : country === 'JP' ? 14000 : 10000 }
}
export function sectorRegion(sector: Sector): Region {
  const us = isUS(sector)
  return { us, transition: us || canadianCenters.has(prefix(sector)) ? 18000 : 10000 }
}

// Near a high airport, heights stay in feet well above the ground.
export const nearField = (region: Region, elevation: number): Region => ({
  ...region,
  transition: Math.max(region.transition, elevation + 6000),
})

const digitWords = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner']
const digits = (n: string | number) => [...String(n)].map((d) => digitWords[+d])

export const callsign = ({ us }: Region) => phrase(us ? 'Airpath forty-two' : 'Airpath four two')
export function frequencyPhrase(frequency: string, { us }: Region): Phrase {
  const text = channel(frequency, us)
  const [whole, decimals] = text.split('.')
  return { text, words: [...digits(whole), us ? 'point' : 'decimal', ...digits(decimals)] }
}
export function altitudePhrase(feet: number, { us, transition }: Region): Phrase {
  const rounded = Math.round(feet / 100) * 100
  if (rounded >= transition) {
    const level = String(rounded / 100).padStart(3, '0')
    return { text: 'flight level ' + level, words: ['flight level', ...digits(level)] }
  }
  const thousands = Math.floor(rounded / 1000),
    hundreds = (rounded % 1000) / 100
  const words = [
    ...(thousands ? [...digits(thousands), 'thousand'] : []),
    ...(hundreds || !thousands ? [...digits(hundreds), 'hundred'] : []),
  ]
  return us
    ? { text: rounded.toLocaleString('en-US'), words }
    : { text: rounded.toLocaleString('en-US') + ' feet', words: [...words, 'feet'] }
}
// US runway numbers have no leading zero.
export function runwayPhrase(id: string, { us }: Region): Phrase {
  const [, padded, side] = id.match(/^(\d+)([LCR]?)$/)!
  const number = us ? String(+padded) : padded
  const sides: Record<string, string[]> = { L: ['left'], C: ['center'], R: ['right'] }
  return { text: 'runway ' + number + side, words: ['runway', ...digits(number), ...(sides[side] ?? [])] }
}
// Record the place once and share the words Center, Control and Radar between facilities.
export function facilityPhrase(name: string): Phrase {
  const [, place, role] = name.match(/^(.+) (Center|Centre|Control|Radar)$/) ?? [, name, '']
  const words = ['name:' + place]
  if (role) words.push(role === 'Centre' ? 'Center' : role)
  return { text: name, words }
}
